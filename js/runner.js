/*
 * Runs user code safely in the browser.
 *
 *  - JavaScript runs in a fresh Web Worker per run.
 *  - Python runs in a Web Worker with Pyodide (CPython compiled to WebAssembly),
 *    downloaded from the jsDelivr CDN the first time someone presses Run.
 *
 * Workers have no access to the page, cookies or localStorage. We also remove
 * network APIs before user code runs, cap the amount of output, and terminate
 * the worker if it runs too long (e.g. an infinite loop).
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { esc, isIdentifier, deepEqual } = F.util;

  const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v0.29.5/full/';
  const TIMEOUT = { javascript: 5000, python: 10000 };
  const PY_LOAD_TIMEOUT = 90000;
  const MAX_LINES = 1000;

  /* ---------------------------------------------------------------------
   * Worker sources. These functions are stringified into Blob URLs, so they
   * must not reference anything outside themselves.
   * ------------------------------------------------------------------- */

  function jsWorkerMain(MAX_LINES) {
    let lines = 0;
    let truncated = false;

    function fmt(v, depth) {
      depth = depth || 0;
      if (typeof v === 'string') return depth ? JSON.stringify(v) : v;
      if (typeof v === 'function') return '[Function: ' + (v.name || 'anonymous') + ']';
      if (typeof v === 'undefined') return 'undefined';
      if (typeof v === 'bigint') return v + 'n';
      if (typeof v === 'symbol') return v.toString();
      if (v === null || typeof v !== 'object') return String(v);
      if (v instanceof Error) return v.name + ': ' + v.message;
      if (depth > 4) return Array.isArray(v) ? '[Array]' : '[Object]';
      if (Array.isArray(v)) return '[' + v.map((x) => fmt(x, depth + 1)).join(', ') + ']';
      if (v instanceof Map) return 'Map(' + v.size + ') {' + Array.from(v).map((e) => fmt(e[0], depth + 1) + ' => ' + fmt(e[1], depth + 1)).join(', ') + '}';
      if (v instanceof Set) return 'Set(' + v.size + ') {' + Array.from(v).map((x) => fmt(x, depth + 1)).join(', ') + '}';
      const keys = Object.keys(v);
      if (!keys.length) return '{}';
      return '{ ' + keys.map((k) => k + ': ' + fmt(v[k], depth + 1)).join(', ') + ' }';
    }

    function log(type, args) {
      if (truncated) return;
      if (lines >= MAX_LINES) {
        truncated = true;
        postMessage({ t: 'truncated' });
        return;
      }
      lines++;
      postMessage({ t: 'log', type, text: args.map((a) => fmt(a)).join(' ') });
    }

    function errInfo(err) {
      const name = (err && err.name) || 'Error';
      const msg = err && err.message !== undefined ? err.message : String(err);
      let line = null;
      // Chrome/Edge: "…<anonymous>:LINE:COL". User code starts on line 3 of the generated function.
      const m = err && typeof err.stack === 'string' && /<anonymous>:(\d+):\d+/.exec(err.stack);
      if (m && +m[1] >= 3) line = +m[1] - 2;
      return { text: name + ': ' + msg, line };
    }

    self.console = {
      log: (...a) => log('log', a),
      info: (...a) => log('log', a),
      debug: (...a) => log('log', a),
      table: (...a) => log('log', a),
      dir: (...a) => log('log', a),
      warn: (...a) => log('warn', a),
      error: (...a) => log('error', a),
    };

    // Track timers so a run finishes after its setTimeout callbacks.
    const realSetTimeout = setTimeout;
    const realClearTimeout = clearTimeout;
    const realSetInterval = setInterval;
    const realClearInterval = clearInterval;
    const timers = new Set();
    let idleResolve = null;
    function checkIdle() {
      if (idleResolve && timers.size === 0) {
        const r = idleResolve;
        idleResolve = null;
        r();
      }
    }
    function reportError(err) {
      const info = errInfo(err);
      log('error', ['Uncaught ' + info.text]);
    }
    self.setTimeout = function (cb, ms, ...args) {
      const id = realSetTimeout(() => {
        timers.delete(id);
        try { if (typeof cb === 'function') cb(...args); } catch (err) { reportError(err); }
        realSetTimeout(checkIdle, 0);
      }, ms);
      timers.add(id);
      return id;
    };
    self.clearTimeout = function (id) {
      realClearTimeout(id);
      timers.delete(id);
      realSetTimeout(checkIdle, 0);
    };
    self.setInterval = function (cb, ms, ...args) {
      const id = realSetInterval(() => {
        try { if (typeof cb === 'function') cb(...args); } catch (err) { reportError(err); }
      }, ms);
      timers.add(id);
      return id;
    };
    self.clearInterval = function (id) {
      realClearInterval(id);
      timers.delete(id);
      realSetTimeout(checkIdle, 0);
    };
    function idle() {
      return new Promise((resolve) => {
        idleResolve = resolve;
        realSetTimeout(checkIdle, 0);
      });
    }
    self.addEventListener('unhandledrejection', (e) => {
      e.preventDefault();
      reportError(e.reason);
    });

    // No network, storage or nested workers for user code.
    ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'Worker', 'SharedWorker', 'indexedDB', 'caches', 'BroadcastChannel'].forEach((name) => {
      try { self[name] = undefined; } catch (e) { /* ignore */ }
    });

    self.onmessage = async (e) => {
      const { code, fn, tests } = e.data;
      // Program input: prompt() and readline() return the next line (null when it runs out).
      // prompt() echoes like a terminal, so the output reads "Enter n: 5".
      const input = String(e.data.stdin || '').replace(/\r\n?/g, '\n').split('\n');
      if (input[input.length - 1] === '') input.pop();
      self.readline = () => (input.length ? input.shift() : null);
      self.prompt = (message) => {
        const line = input.length ? input.shift() : null;
        log('log', [(message == null ? '' : String(message)) + (line == null ? '' : line)]);
        return line;
      };
      const safeFn = fn && /^[A-Za-z_$][\w$]*$/.test(fn) ? fn : null;
      const AsyncFunction = (async () => {}).constructor;
      let fnRef;
      try {
        const tail = safeFn ? '\n;return (typeof ' + safeFn + " === 'function' ? " + safeFn + ' : undefined);' : '\n;return undefined;';
        const run = new AsyncFunction(code + tail);
        fnRef = await run();
      } catch (err) {
        postMessage(Object.assign({ t: 'error' }, errInfo(err)));
        if (!tests) await idle();
        postMessage({ t: 'done', fatal: !!tests });
        return;
      }
      if (tests) {
        if (typeof fnRef !== 'function') {
          postMessage({ t: 'error', text: 'Define a function named ' + safeFn + '(…) so the tests can call it.', line: null, missingFn: true });
          postMessage({ t: 'done', fatal: true });
          return;
        }
        for (let i = 0; i < tests.length; i++) {
          const args = JSON.parse(JSON.stringify(tests[i].args));
          try {
            const actual = await fnRef(...args);
            let json;
            try { json = JSON.stringify(actual); } catch (err) { json = undefined; }
            postMessage({ t: 'test', i, json, text: fmt(actual, 1), isNone: actual === undefined || actual === null });
          } catch (err) {
            postMessage(Object.assign({ t: 'test', i, threw: true }, errInfo(err)));
          }
        }
      } else {
        await idle();
      }
      postMessage({ t: 'done' });
    };
  }

  function pyWorkerMain(PYODIDE_URL, MAX_LINES) {
    let py = null;
    let lines = 0;
    let truncated = false;

    function out(type, text) {
      if (truncated) return;
      if (lines >= MAX_LINES) {
        truncated = true;
        postMessage({ t: 'truncated' });
        return;
      }
      lines++;
      postMessage({ t: 'log', type, text });
    }

    /** Hide Pyodide's internal frames; keep only the user's own code. */
    function cleanTraceback(msg) {
      const all = msg.replace(/\s+$/, '').split('\n');
      const first = all.findIndex((l) => l.indexOf('File "main.py"') !== -1);
      if (first === -1) return all.slice(-1)[0] || msg;
      return ['Traceback (most recent call last):'].concat(all.slice(first).filter((l) => l.indexOf('File "<stdin>"') === -1)).join('\n');
    }
    function errLine(msg) {
      const re = /File "main\.py", line (\d+)/g;
      let m;
      let line = null;
      while ((m = re.exec(msg))) line = +m[1];
      return line;
    }
    function lastLine(msg) {
      const all = msg.replace(/\s+$/, '').split('\n');
      return all[all.length - 1] || msg;
    }

    const ready = (async () => {
      importScripts(PYODIDE_URL + 'pyodide.js');
      const p = await loadPyodide({ indexURL: PYODIDE_URL });
      p.setStdout({ batched: (s) => out('log', s) });
      p.setStderr({ batched: (s) => out('error', s) });
      p.setStdin({ stdin: () => null });
      // Nothing else needs the network once Pyodide has loaded.
      ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts'].forEach((name) => {
        try { self[name] = undefined; } catch (e) { /* ignore */ }
      });
      py = p;
    })();
    ready.then(
      () => postMessage({ t: 'ready', version: py.version }),
      (err) => postMessage({ t: 'load-error', text: String((err && err.message) || err) })
    );

    const HARNESS =
      'import json as __findit_json\n' +
      'def __findit_default(o):\n' +
      '    if isinstance(o, (set, frozenset)):\n' +
      '        try:\n' +
      '            return sorted(o)\n' +
      '        except TypeError:\n' +
      '            return list(o)\n' +
      '    return repr(o)\n' +
      'def __findit_call(__name, __args):\n' +
      '    __r = globals()[__name](*__findit_json.loads(__args))\n' +
      '    try:\n' +
      '        __d = __findit_json.dumps(__r, default=__findit_default, allow_nan=False)\n' +
      '    except (TypeError, ValueError):\n' +
      '        __d = None\n' +
      '    return __findit_json.dumps([__d, repr(__r), __r is None])\n';

    // input() reads the next line of the Input box and echoes it like a terminal
    // ("Enter n: 5"); running out raises EOFError with a hint.
    const STDIN =
      'import sys as __s, io as __io, builtins as __b\n' +
      '__s.stdin = __io.StringIO(__findit_stdin)\n' +
      'def __findit_input(prompt=""):\n' +
      '    __s.stdout.write(str(prompt))\n' +
      '    line = __s.stdin.readline()\n' +
      '    if not line:\n' +
      '        __s.stdout.write("\\n")\n' +
      '        raise EOFError("input() ran out of lines. Add more lines to the Input box.")\n' +
      '    line = line.rstrip("\\r\\n")\n' +
      '    __s.stdout.write(line + "\\n")\n' +
      '    return line\n' +
      '__b.input = __findit_input\n';

    self.onmessage = async (e) => {
      const { code, fn, tests } = e.data;
      try { await ready; } catch (err) { return; }
      lines = 0;
      truncated = false;
      postMessage({ t: 'started' });
      const setup = py.globals.get('dict')();
      setup.set('__findit_stdin', String(e.data.stdin || ''));
      py.runPython(STDIN, { globals: setup, filename: '<stdin>' });
      setup.destroy();
      const ns = py.globals.get('dict')();
      ns.set('__name__', '__main__');
      try {
        await py.runPythonAsync(code, { globals: ns, filename: 'main.py' });
      } catch (err) {
        const msg = String((err && err.message) || err);
        postMessage({ t: 'error', text: cleanTraceback(msg), line: errLine(msg) });
        ns.destroy();
        postMessage({ t: 'done', fatal: !!tests });
        return;
      }
      if (tests) {
        const safeFn = fn && /^[A-Za-z_]\w*$/.test(fn) ? fn : null;
        const exists = safeFn && py.runPython('callable(globals().get(' + JSON.stringify(safeFn) + '))', { globals: ns });
        if (!exists) {
          postMessage({ t: 'error', text: 'Define a function named ' + safeFn + '(…) so the tests can call it.', line: null, missingFn: true });
          ns.destroy();
          postMessage({ t: 'done', fatal: true });
          return;
        }
        py.runPython(HARNESS, { globals: ns, filename: '<tests>' });
        const call = ns.get('__findit_call');
        for (let i = 0; i < tests.length; i++) {
          try {
            const res = JSON.parse(call(safeFn, JSON.stringify(tests[i].args)));
            postMessage({ t: 'test', i, json: res[0] === null ? undefined : res[0], text: res[1], isNone: res[2] });
          } catch (err) {
            const msg = String((err && err.message) || err);
            postMessage({ t: 'test', i, threw: true, text: lastLine(msg), line: errLine(msg) });
          }
        }
        call.destroy();
      }
      ns.destroy();
      postMessage({ t: 'done' });
    };
  }

  function workerFrom(fn, args) {
    const src = '(' + fn.toString() + ')(' + args.map((a) => JSON.stringify(a)).join(',') + ');';
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const worker = new Worker(url);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return worker;
  }

  /* ---------------------------------------------------------------------
   * Running code
   * ------------------------------------------------------------------- */

  let py = null; // { worker, ready: Promise }
  let pyQueue = Promise.resolve();

  function pythonWorker(onStatus) {
    if (py) return py;
    const worker = workerFrom(pyWorkerMain, [PYODIDE_URL, MAX_LINES]);
    const state = { worker, loaded: false };
    state.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), PY_LOAD_TIMEOUT);
      const onMsg = (e) => {
        if (e.data.t === 'ready') {
          clearTimeout(timer);
          state.loaded = true;
          worker.removeEventListener('message', onMsg);
          resolve();
        } else if (e.data.t === 'load-error') {
          clearTimeout(timer);
          reject(new Error(e.data.text));
        }
      };
      worker.addEventListener('message', onMsg);
      worker.addEventListener('error', (e) => {
        clearTimeout(timer);
        reject(new Error(e.message || 'Worker error'));
      });
    });
    state.ready.catch(() => {
      if (py === state) py = null;
      worker.terminate();
    });
    py = state;
    if (onStatus) onStatus('loading');
    return state;
  }

  /** Start downloading Python early (e.g. when someone focuses a Python editor). */
  function warmUp(language) {
    if (language !== 'python' || py) return;
    const c = navigator.connection;
    if (c && (c.saveData || /2g/.test(c.effectiveType || ''))) return;
    pythonWorker().ready.catch(() => {});
  }

  function collect(worker, { language, tests, timeout, onStarted }) {
    return new Promise((resolve) => {
      const result = { language, status: 'ok', logs: [], error: null, truncated: false, tests: null, ms: 0 };
      if (tests) result.tests = tests.map(() => ({ ran: false }));
      let start = performance.now();
      let timer = null;
      const arm = () => {
        start = performance.now();
        timer = setTimeout(() => {
          result.status = 'timeout';
          result.ms = performance.now() - start;
          cleanup();
          worker.terminate();
          resolve(result);
        }, timeout);
      };
      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener('message', onMsg);
        worker.removeEventListener('error', onErr);
      };
      const onMsg = (e) => {
        const m = e.data;
        if (m.t === 'started') { if (onStarted) onStarted(); }
        else if (m.t === 'log') result.logs.push({ type: m.type, text: m.text });
        else if (m.t === 'truncated') result.truncated = true;
        else if (m.t === 'error') { result.status = 'error'; result.error = { text: m.text, line: m.line, missingFn: !!m.missingFn }; }
        else if (m.t === 'test') result.tests[m.i] = Object.assign({ ran: true }, m);
        else if (m.t === 'done') {
          result.ms = performance.now() - start;
          cleanup();
          resolve(result);
        }
      };
      const onErr = (e) => {
        e.preventDefault();
        result.status = 'error';
        result.error = { text: e.message || 'The code could not be run.', line: null };
        result.ms = performance.now() - start;
        cleanup();
        resolve(result);
      };
      worker.addEventListener('message', onMsg);
      worker.addEventListener('error', onErr);
      if (language === 'python') {
        // The timer starts when Python actually begins running, not while it loads.
        const startedOnce = onStarted;
        onStarted = () => { arm(); if (startedOnce) startedOnce(); };
      } else {
        arm();
      }
    });
  }

  /**
   * Run code. Options: { language: 'python'|'javascript', code, fn?, tests?, stdin?, onStatus? }
   * onStatus receives 'loading' (first Python run) and 'running'.
   * Resolves with { status: 'ok'|'error'|'timeout'|'load-error', logs, error, tests, truncated, ms }.
   */
  function run(opts) {
    const { language, code, tests } = opts;
    const fn = opts.fn && isIdentifier(opts.fn) ? opts.fn : null;
    const onStatus = opts.onStatus || (() => {});
    const payload = { code, fn, tests: tests ? tests.map((t) => ({ args: t.args })) : null, stdin: opts.stdin || '' };

    if (language === 'javascript') {
      onStatus('running');
      const worker = workerFrom(jsWorkerMain, [MAX_LINES]);
      worker.postMessage(payload);
      return collect(worker, { language, tests, timeout: TIMEOUT.javascript }).then((r) => {
        worker.terminate();
        return finish(r, opts);
      });
    }

    if (language === 'python') {
      const job = pyQueue.then(async () => {
        const state = pythonWorker(onStatus);
        if (!state.loaded) onStatus('loading');
        try {
          await state.ready;
        } catch (err) {
          return finish({ language, status: 'load-error', logs: [], error: { text: String(err.message || err) }, tests: null, ms: 0 }, opts);
        }
        onStatus('running');
        state.worker.postMessage(payload);
        const r = await collect(state.worker, { language, tests, timeout: TIMEOUT.python });
        if (r.status === 'timeout' && py === state) py = null; // terminated; next run reloads
        return finish(r, opts);
      });
      pyQueue = job.catch(() => {});
      return job;
    }

    return Promise.resolve({ language, status: 'error', logs: [], error: { text: 'Running ' + language + " isn't supported yet." }, tests: null, ms: 0 });
  }

  /** Compare test outputs with the expected values. */
  function finish(result, opts) {
    if (opts.tests && result.tests) {
      result.tests = result.tests.map((r, i) => {
        const t = opts.tests[i];
        if (!r.ran) return { args: t.args, expected: t.expected, status: 'skip' };
        if (r.threw) return { args: t.args, expected: t.expected, status: 'error', error: r.text, line: r.line };
        let actual;
        let parsed = false;
        if (typeof r.json === 'string') {
          try { actual = JSON.parse(r.json); parsed = true; } catch (e) { parsed = false; }
        }
        const pass = parsed && deepEqual(actual, t.expected);
        return { args: t.args, expected: t.expected, status: pass ? 'pass' : 'fail', actual, actualText: r.text, parsed, isNone: r.isNone };
      });
      result.passed = result.tests.filter((t) => t.status === 'pass').length;
      result.allPassed = result.status === 'ok' && result.passed === result.tests.length;
    }
    return result;
  }

  /* ---------------------------------------------------------------------
   * Formatting results
   * ------------------------------------------------------------------- */

  function formatValue(v, lang) {
    const py = lang === 'python';
    if (v === null || v === undefined) return py ? 'None' : String(v);
    if (typeof v === 'boolean') return py ? (v ? 'True' : 'False') : String(v);
    if (typeof v === 'string') {
      if (!py) return JSON.stringify(v);
      const q = v.includes("'") && !v.includes('"') ? '"' : "'";
      return q + v.replace(/\\/g, '\\\\').replace(new RegExp(q, 'g'), '\\' + q).replace(/\n/g, '\\n') + q;
    }
    if (Array.isArray(v)) return '[' + v.map((x) => formatValue(x, lang)).join(', ') + ']';
    if (typeof v === 'object') {
      const entries = Object.keys(v).map((k) => (py ? formatValue(k, lang) : k) + ': ' + formatValue(v[k], lang));
      return py ? '{' + entries.join(', ') + '}' : '{ ' + entries.join(', ') + ' }';
    }
    return String(v);
  }

  function callText(fn, args, lang) {
    return fn + '(' + args.map((a) => formatValue(a, lang)).join(', ') + ')';
  }

  function hintFor(text, lang) {
    if (!text) return '';
    if (/EOFError/.test(text) || /prompt is not defined/.test(text)) {
      return 'Reading keyboard input isn’t supported here. Put test values directly in your code instead.';
    }
    if (/(document|window|alert) is not defined/.test(text)) {
      return 'Code runs in an isolated sandbox without access to the web page.';
    }
    if (/RecursionError|Maximum call stack/.test(text)) {
      return 'Your recursion never stops. Check the base case.';
    }
    if (/ModuleNotFoundError/.test(text) && lang === 'python') {
      return 'Only the Python standard library is available here.';
    }
    return '';
  }

  /** HTML for the output console of a plain run. */
  function consoleHtml(result) {
    const lang = result.language;
    let html = '';
    result.logs.forEach((l) => {
      html += '<div class="' + (l.type === 'error' ? 'ln-error' : l.type === 'warn' ? 'ln-warn' : '') + '">' + (esc(l.text) || '&nbsp;') + '</div>';
    });
    if (result.truncated) html += '<div class="ln-info">Output was cut off after ' + MAX_LINES.toLocaleString() + ' lines.</div>';
    if (result.status === 'error' && result.error) {
      html += '<div class="ln-error">' + esc(result.error.text) + '</div>';
      const hint = hintFor(result.error.text, lang);
      if (hint) html += '<div class="ln-info">' + esc(hint) + '</div>';
    } else if (result.status === 'timeout') {
      html += '<div class="ln-error">Stopped after ' + TIMEOUT[lang] / 1000 + ' seconds. Is there an infinite loop?</div>';
    } else if (result.status === 'load-error') {
      html += '<div class="ln-error">Couldn’t load the Python runtime. Check your internet connection and try again.</div>';
    } else if (!result.logs.length) {
      html += '<div class="ln-empty">No output. Use ' + (lang === 'python' ? 'print()' : 'console.log()') + ' to show values.</div>';
    }
    return html;
  }

  function statusFor(result) {
    if (result.status === 'timeout') return { cls: 'error', icon: 'clock', text: 'Timed out' };
    if (result.status === 'load-error') return { cls: 'error', icon: 'alert-circle', text: 'Couldn’t start Python' };
    if (result.status === 'error') {
      return { cls: 'error', icon: 'x-circle', text: result.error && result.error.line ? 'Error on line ' + result.error.line : 'Error' };
    }
    return { cls: 'success', icon: 'check-circle', text: 'Finished in ' + Math.max(1, Math.round(result.ms)) + ' ms' };
  }

  function statusHtml(s) {
    return '<span class="i i-' + s.icon + '" aria-hidden="true"></span>' + esc(s.text);
  }

  function loadingHtml(phase, lang) {
    if (phase === 'loading') {
      return '<span class="i i-spinner i-spin" aria-hidden="true"></span>Loading Python (first run only, about 10 MB)…';
    }
    return '<span class="i i-spinner i-spin" aria-hidden="true"></span>Running ' + (lang === 'python' ? 'Python' : 'JavaScript') + '…';
  }

  function icon(name) {
    return '<span class="i i-' + name + '" aria-hidden="true"></span>';
  }

  /** Summary + per-test results + output console for a test run. */
  function testsHtml(result, { fn, tests, lang }) {
    const total = tests.length;
    if (result.status === 'load-error') {
      return '<p class="notice danger">' + icon('alert-circle') + '<span>Couldn’t load Python. Check your internet connection and try again, or switch to JavaScript.</span></p>';
    }
    const allSkipped = !result.tests || result.tests.every((t) => t.status === 'skip');
    let summary;
    if (result.status === 'timeout') {
      summary = '<div class="test-summary fail">' + icon('clock') + 'Stopped after ' + TIMEOUT[lang] / 1000 + ' seconds. Is there an infinite loop?</div>';
    } else if (result.status === 'error' && allSkipped) {
      summary = '<div class="test-summary fail">' + icon('x-circle') +
        (result.error && result.error.missingFn ? 'Your code doesn’t define ' + esc(fn) + '()' : 'Your code has an error, so the tests couldn’t run') + '</div>';
    } else {
      const passed = result.passed || 0;
      summary = result.allPassed
        ? '<div class="test-summary pass">' + icon('check-circle') + 'All ' + total + ' tests passed!</div>'
        : '<div class="test-summary fail">' + icon('x-circle') + passed + ' of ' + total + ' tests passed</div>';
    }

    let list = '';
    if (!allSkipped) {
      const value = (t) => (t.parsed ? formatValue(t.actual, lang) : t.actualText || (lang === 'python' ? 'None' : 'undefined'));
      list = '<ol class="tests" aria-label="Test results">' + result.tests.map((t, idx) => {
        let detail = '';
        let ic = 'check-circle';
        let label = 'Passed';
        if (t.status === 'fail') {
          ic = 'x-circle';
          label = 'Failed';
          detail = '<div class="test-detail"><span>Expected</span><code>' + esc(formatValue(t.expected, lang)) + '</code>' +
            '<span>Got</span><code class="bad">' + esc(value(t)) + '</code>' +
            (t.isNone ? '<span class="hint-row">Your function returned ' + (lang === 'python' ? 'None' : 'undefined') + '. Did you forget a <code>return</code>?</span>' : '') +
            '</div>';
        } else if (t.status === 'error') {
          ic = 'alert-circle';
          label = 'Error';
          const hint = hintFor(t.error, lang);
          detail = '<div class="test-detail"><span>Error</span><code class="bad">' + esc(t.error || 'Error') + '</code>' +
            (hint ? '<span class="hint-row">' + esc(hint) + '</span>' : '') + '</div>';
        } else if (t.status === 'skip') {
          ic = 'minus';
          label = 'Not run';
        }
        return '<li class="test ' + t.status + '">' + icon(ic) + '<div><span class="sr-only">Test ' + (idx + 1) + ': ' + label + '. </span>' +
          '<div class="test-call">' + esc(callText(fn, t.args, lang)) + '</div>' + detail + '</div></li>';
      }).join('') + '</ol>';
    }

    let out = '';
    if (result.logs.length || result.truncated || result.status === 'error') {
      // The timeout message is already in the summary.
      const shown = result.status === 'timeout' ? Object.assign({}, result, { status: 'ok' }) : result;
      out = '<div class="console"><div class="console-title">' + icon('terminal') + 'Output</div>' + consoleHtml(shown) + '</div>';
    }
    return summary + list + out;
  }

  /** Short status text for the run-status line after a test run. */
  function testsStatus(result, total) {
    if (result.status === 'load-error') return statusFor(result);
    if (result.allPassed) return { cls: 'success', icon: 'check-circle', text: 'All tests passed' };
    if (result.status === 'timeout') return { cls: 'error', icon: 'clock', text: 'Timed out' };
    if (result.status === 'error' && (!result.tests || result.tests.every((t) => t.status === 'skip'))) return statusFor(result);
    return { cls: 'error', icon: 'x-circle', text: (result.passed || 0) + '/' + total + ' passed' };
  }

  /* ---------------------------------------------------------------------
   * Playground: turns a static code block into an editable, runnable one.
   * ------------------------------------------------------------------- */

  function fromCodeBlock(block, language, original) {
    const pre = block.querySelector('pre');
    const head = block.querySelector('.code-head');
    const actions = head.querySelector('.code-actions');
    const runBtn = actions.querySelector('[data-code-action="try"]');

    const status = document.createElement('span');
    status.className = 'run-status';
    status.setAttribute('role', 'status');
    head.querySelector('.code-lang').after(status);

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-ghost btn-sm';
    resetBtn.innerHTML = '<span class="i i-reset" aria-hidden="true"></span>Reset';
    resetBtn.hidden = true;
    actions.insertBefore(resetBtn, runBtn);

    const host = document.createElement('div');
    pre.replaceWith(host);
    const label = (language === 'python' ? 'Python' : 'JavaScript') + ' code (editable)';
    const editor = F.editor.create(host, {
      value: original.replace(/\n$/, ''),
      language,
      label,
      minLines: 3,
      maxLines: 24,
      onRun: () => api.run(),
      onChange: (v) => { resetBtn.hidden = v === original.replace(/\n$/, ''); },
    });
    block.classList.add('is-live');

    const out = document.createElement('div');
    out.className = 'console';
    out.setAttribute('aria-live', 'polite');
    out.hidden = true;
    block.appendChild(out);

    resetBtn.addEventListener('click', () => {
      editor.setValue(original.replace(/\n$/, ''));
      editor.focus();
    });

    let running = false;
    const api = {
      getCode: () => editor.getValue(),
      async run() {
        if (running) return;
        running = true;
        runBtn.setAttribute('aria-busy', 'true');
        runBtn.disabled = true;
        status.className = 'run-status';
        const result = await run({
          language,
          code: editor.getValue(),
          onStatus: (phase) => { status.innerHTML = loadingHtml(phase, language); },
        });
        const s = statusFor(result);
        status.className = 'run-status ' + s.cls;
        status.innerHTML = statusHtml(s);
        out.innerHTML = '<div class="console-title"><span class="i i-terminal" aria-hidden="true"></span>Output</div>' + consoleHtml(result);
        out.hidden = false;
        runBtn.removeAttribute('aria-busy');
        runBtn.disabled = false;
        runBtn.innerHTML = '<span class="i i-play" aria-hidden="true"></span>Run again';
        running = false;
      },
    };
    return api;
  }

  F.runner = { run, warmUp, formatValue, callText, hintFor, consoleHtml, statusFor, statusHtml, loadingHtml, testsHtml, testsStatus, TIMEOUT, MAX_LINES };
  F.playground = { fromCodeBlock };
})();
