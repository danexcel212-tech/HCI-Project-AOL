/*
 * Code sandbox (sandbox.html): write and run Python or JavaScript outside of a
 * challenge. Code is saved in this browser as you type, can be shared as a link
 * (the code travels in the part of the URL after #, so it never reaches a server),
 * and can be turned into a Help Needed post.
 *
 * Links: sandbox.html#lang=python&code=<packed>&input=<packed>
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, store, ui, runner } = F;
  const { $, $$, icon } = ui;
  const esc = util.esc;

  const root = $('#sandbox-root');
  const aside = $('#sandbox-aside');
  const LANGS = { python: 'Python', javascript: 'JavaScript' };
  const MAX_LINK = 12000; // characters of code we're happy to put in a link

  const EXAMPLES = {
    python: [
      { id: 'hello', label: 'Hello, world', code: 'name = "Findit"\nprint(f"Hello, {name}!")\n\nfor i in range(1, 4):\n    print(i, "squared is", i * i)\n' },
      { id: 'input', label: 'Reading input', stdin: 'Ada\n3', code: '# Each input() reads the next line of the Input box below.\nname = input("What is your name? ")\ntimes = int(input("How many times? "))\n\nfor _ in range(times):\n    print(f"Hi, {name}!")\n' },
      { id: 'fib', label: 'Fibonacci (memoised)', code: 'from functools import lru_cache\n\n@lru_cache(maxsize=None)\ndef fib(n):\n    return n if n < 2 else fib(n - 1) + fib(n - 2)\n\nprint([fib(i) for i in range(15)])\nprint("fib(90) =", fib(90))\n' },
      { id: 'sort', label: 'Sorting with a key', code: 'students = [\n    {"name": "Bima", "score": 82},\n    {"name": "Citra", "score": 95},\n    {"name": "Dewi", "score": 82},\n    {"name": "Arif", "score": 71},\n]\n\n# Highest score first; ties broken by name.\nranked = sorted(students, key=lambda s: (-s["score"], s["name"]))\nfor place, s in enumerate(ranked, start=1):\n    print(place, s["name"], s["score"])\n' },
      { id: 'class', label: 'Classes', code: 'class Stack:\n    def __init__(self):\n        self._items = []\n\n    def push(self, item):\n        self._items.append(item)\n\n    def pop(self):\n        if not self._items:\n            raise IndexError("pop from an empty stack")\n        return self._items.pop()\n\n    def __len__(self):\n        return len(self._items)\n\n\ns = Stack()\nfor ch in "abc":\n    s.push(ch)\nprint(len(s), s.pop(), s.pop())\n' },
    ],
    javascript: [
      { id: 'hello', label: 'Hello, world', code: 'const name = "Findit";\nconsole.log(`Hello, ${name}!`);\n\nfor (let i = 1; i <= 3; i++) {\n  console.log(i, "squared is", i * i);\n}\n' },
      { id: 'input', label: 'Reading input', stdin: 'Ada\n3', code: '// prompt() and readline() read the next line of the Input box below.\nconst name = prompt("What is your name? ");\nconst times = Number(prompt("How many times? "));\n\nfor (let i = 0; i < times; i++) {\n  console.log(`Hi, ${name}!`);\n}\n' },
      { id: 'array', label: 'Array methods', code: 'const scores = [82, 95, 82, 71, 64];\n\nconst passed = scores.filter((s) => s >= 70);\nconst average = scores.reduce((sum, s) => sum + s, 0) / scores.length;\nconst curved = scores.map((s) => Math.min(100, s + 5));\n\nconsole.log("passed:", passed);\nconsole.log("average:", average.toFixed(1));\nconsole.log("curved:", curved);\n' },
      { id: 'async', label: 'Promises and timers', code: 'const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));\n\nasync function main() {\n  console.log("Starting…");\n  await wait(300);\n  console.log("300 ms later");\n  const results = await Promise.all([1, 2, 3].map(async (n) => {\n    await wait(n * 100);\n    return n * n;\n  }));\n  console.log("Squares:", results);\n}\n\nmain();\n' },
      { id: 'class', label: 'Classes', code: 'class Stack {\n  #items = [];\n\n  push(item) {\n    this.#items.push(item);\n  }\n\n  pop() {\n    if (!this.#items.length) throw new Error("pop from an empty stack");\n    return this.#items.pop();\n  }\n\n  get size() {\n    return this.#items.length;\n  }\n}\n\nconst s = new Stack();\nfor (const ch of "abc") s.push(ch);\nconsole.log(s.size, s.pop(), s.pop());\n' },
    ],
  };

  const STARTER = { python: EXAMPLES.python[0].code, javascript: EXAMPLES.javascript[0].code };

  /* ---------------------------------------------------------------- saved state */

  // { lang, code: { python, javascript }, input: { python, javascript } }
  function load() {
    const s = store.get('sandbox', null) || {};
    return {
      lang: LANGS[s.lang] ? s.lang : 'python',
      code: Object.assign({ python: STARTER.python, javascript: STARTER.javascript }, s.code),
      input: Object.assign({ python: '', javascript: '' }, s.input),
    };
  }
  let state = load();
  const save = () => store.set('sandbox', state);
  const saveLater = util.debounce(save, 400);
  window.addEventListener('pagehide', save);

  /* ---------------------------------------------------------------- links */

  function linkFor(lang, code, input) {
    let hash = 'lang=' + lang + '&code=' + util.packText(code);
    if (input) hash += '&input=' + util.packText(input);
    return location.href.split('#')[0] + '#' + hash;
  }

  /** Code passed in the URL (a shared link, or "Open in sandbox" on a post). */
  function fromHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    const lang = p.get('lang');
    const code = p.get('code');
    if (!LANGS[lang] || !code) return null;
    const text = util.unpackText(code);
    if (text == null) return { broken: true };
    const input = p.get('input') ? util.unpackText(p.get('input')) : '';
    return { lang, code: text, input: input || '' };
  }

  /* ---------------------------------------------------------------- page */

  let editor = null;
  let running = false;
  let previous = null; // what the editor held before code was loaded from a link

  function render() {
    root.innerHTML =
      '<div class="page-head"><div>' +
        '<h1 class="page-title">Code sandbox</h1>' +
        '<p class="page-sub">Write and run Python or JavaScript right here. Your code runs in your own browser and is saved as you type.</p>' +
      '</div></div>' +
      '<p class="notice" id="sb-notice" hidden></p>' +
      '<section class="card sandbox" aria-labelledby="sb-title">' +
        '<h2 class="sr-only" id="sb-title">Editor</h2>' +
        '<div class="sandbox-bar">' +
          '<div class="seg" role="group" aria-label="Language">' +
            Object.keys(LANGS).map((l) => '<button type="button" data-sb-lang="' + l + '" aria-pressed="' + (l === state.lang) + '">' + LANGS[l] + '</button>').join('') +
          '</div>' +
          '<label class="sr-only" for="sb-example">Load an example</label>' +
          '<select class="select sort-select" id="sb-example"></select>' +
          '<span class="spacer"></span>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-sb="share" aria-label="Copy link">' + icon('link') + '<span class="btn-label">Copy link</span></button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-sb="ask" aria-label="Ask about this code">' + icon('cat-help') + '<span class="btn-label">Ask about this code</span></button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-sb="reset" aria-label="Reset">' + icon('reset') + '<span class="btn-label">Reset</span></button>' +
        '</div>' +
        '<div id="sb-editor"></div>' +
        '<div class="sandbox-input">' +
          '<label class="label" for="sb-input">Input <span class="muted">(optional)</span></label>' +
          '<textarea class="textarea mono" id="sb-input" rows="2" spellcheck="false" autocapitalize="off" aria-describedby="sb-input-hint"></textarea>' +
          '<p class="hint" id="sb-input-hint"></p>' +
        '</div>' +
        '<div class="playground-bar">' +
          '<button type="button" class="btn btn-primary" data-sb="run">' + icon('play') + 'Run</button>' +
          '<span class="playground-hint"><kbd>' + ui.modKey + '</kbd> + <kbd>Enter</kbd> runs your code</span>' +
          '<span class="spacer"></span>' +
          '<span class="run-status" id="sb-status" role="status"></span>' +
        '</div>' +
        '<div class="console sandbox-output" id="sb-output" aria-live="polite">' +
          '<div class="console-title">' + icon('terminal') + 'Output<button type="button" class="link-btn" data-sb="clear" hidden>Clear</button></div>' +
          '<div class="console-body" id="sb-output-body"><div class="ln-empty">Press Run to see what your code prints.</div></div>' +
        '</div>' +
      '</section>';

    editor = F.editor.create($('#sb-editor'), {
      value: state.code[state.lang],
      language: state.lang,
      label: LANGS[state.lang] + ' code',
      minLines: 14,
      maxLines: 32,
      onRun: run,
      onChange: (v) => {
        state.code[state.lang] = v;
        saveLater();
      },
      onFocus: () => runner.warmUp(state.lang),
    });
    syncLang();
  }

  function syncLang() {
    const lang = state.lang;
    $$('[data-sb-lang]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sbLang === lang));
    $('#sb-example').innerHTML = '<option value="">Load an example…</option>' +
      EXAMPLES[lang].map((x) => '<option value="' + x.id + '">' + esc(x.label) + '</option>').join('');
    $('#sb-input').value = state.input[lang];
    $('#sb-input-hint').innerHTML = lang === 'python'
      ? 'Each <code>input()</code> reads the next line.'
      : 'Each <code>prompt()</code> or <code>readline()</code> reads the next line.';
    if (lang === 'python') runner.warmUp('python');
  }

  function setLang(lang) {
    if (!LANGS[lang] || lang === state.lang) return;
    state.code[state.lang] = editor.getValue();
    state.lang = lang;
    editor.setLanguage(lang, LANGS[lang] + ' code');
    editor.setValue(state.code[lang]);
    syncLang();
    save();
  }

  function setOutput(html) {
    $('#sb-output-body').innerHTML = html;
    $('[data-sb="clear"]').hidden = false;
  }

  async function run() {
    if (running) return;
    running = true;
    const lang = state.lang;
    const btn = $('[data-sb="run"]');
    const status = $('#sb-status');
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    status.className = 'run-status';
    state.code[lang] = editor.getValue();
    save();
    const result = await runner.run({
      language: lang,
      code: state.code[lang],
      stdin: $('#sb-input').value,
      onStatus: (phase) => { status.innerHTML = runner.loadingHtml(phase, lang); },
    });
    const s = runner.statusFor(result);
    status.className = 'run-status ' + s.cls;
    status.innerHTML = runner.statusHtml(s);
    setOutput(runner.consoleHtml(result));
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    running = false;
  }

  function notice(html) {
    const box = $('#sb-notice');
    box.hidden = !html;
    box.innerHTML = html ? icon('info') + '<span>' + html + '</span>' : '';
  }

  /* ---------------------------------------------------------------- aside */

  function renderAside() {
    aside.innerHTML =
      '<section class="card card-pad tips" aria-labelledby="sb-how">' +
        '<h2 class="card-title" id="sb-how">' + icon('nav-sandbox') + 'How the sandbox works</h2>' +
        '<ul>' +
          '<li>Your code runs in an isolated worker in this browser. It can’t reach the internet, the page or your data.</li>' +
          '<li>Python loads the first time you run it (about 10 MB), then it’s instant.</li>' +
          '<li>Runs stop after ' + runner.TIMEOUT.python / 1000 + ' s (Python) or ' + runner.TIMEOUT.javascript / 1000 + ' s (JavaScript), so an infinite loop can’t freeze the page.</li>' +
          '<li>Your code is saved in this browser as you type, separately for each language.</li>' +
        '</ul>' +
      '</section>' +
      '<section class="card card-pad tips" aria-labelledby="sb-keys">' +
        '<h2 class="card-title" id="sb-keys">' + icon('code') + 'Keyboard</h2>' +
        '<dl class="key-list">' +
          '<dt><kbd>' + ui.modKey + '</kbd> + <kbd>Enter</kbd></dt><dd>Run</dd>' +
          '<dt><kbd>Tab</kbd> / <kbd>Shift</kbd> + <kbd>Tab</kbd></dt><dd>Indent / outdent</dd>' +
          '<dt><kbd>Esc</kbd> then <kbd>Tab</kbd></dt><dd>Leave the editor</dd>' +
        '</dl>' +
      '</section>' +
      '<section class="card card-pad tips" aria-labelledby="sb-share">' +
        '<h2 class="card-title" id="sb-share">' + icon('link') + 'Sharing</h2>' +
        '<p><strong>Copy link</strong> puts your code in the link itself, so whoever opens it sees exactly what you wrote. Nothing is uploaded.</p>' +
        '<p style="margin-top:8px"><strong>Ask about this code</strong> starts a Help Needed post with your code already in it.</p>' +
      '</section>';
  }

  /* ---------------------------------------------------------------- events */

  root.addEventListener('click', async (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const langBtn = t.closest('[data-sb-lang]');
    if (langBtn) { setLang(langBtn.dataset.sbLang); return; }
    const act = t.closest('[data-sb]');
    if (!act) return;
    const what = act.dataset.sb;
    const lang = state.lang;
    const code = editor.getValue();

    if (what === 'run') run();
    else if (what === 'clear') {
      $('#sb-output-body').innerHTML = '<div class="ln-empty">Press Run to see what your code prints.</div>';
      $('#sb-status').innerHTML = '';
      act.hidden = true;
      $('[data-sb="run"]').focus();
    } else if (what === 'reset') {
      const ok = await ui.confirm({
        title: 'Reset the ' + LANGS[lang] + ' code?',
        text: 'Your ' + LANGS[lang] + ' code will be replaced with the starter example.',
        confirmLabel: 'Reset code',
        danger: true,
      });
      if (!ok) return;
      editor.setValue(STARTER[lang]);
      state.input[lang] = '';
      $('#sb-input').value = '';
      save();
      editor.focus();
    } else if (what === 'share') {
      if (code.length > MAX_LINK) {
        ui.toast('This code is too long to share as a link. Use “Ask about this code”, or copy the code instead.', { type: 'error' });
        return;
      }
      const ok = await F.md.copyText(linkFor(lang, code, $('#sb-input').value));
      ui.toast(ok ? 'Link copied. Anyone who opens it sees this code.' : 'Couldn’t copy the link.', { type: ok ? 'success' : 'error' });
    } else if (what === 'ask') {
      if (!code.trim()) {
        ui.toast('Write some code first.', { type: 'info' });
        return;
      }
      save();
      const input = $('#sb-input').value.trim();
      const body = 'Here’s my code:\n\n```' + lang + '\n' + code.replace(/\s+$/, '') + '\n```\n' +
        (input ? '\nInput I used:\n\n```\n' + input + '\n```\n' : '') +
        '\n**What I expected:** \n\n**What happened instead:** \n';
      try {
        sessionStorage.setItem('findit.prefill', JSON.stringify({ category: 'help', body, languages: [lang] }));
      } catch (err) { /* the post will just start empty */ }
      location.href = 'submit.html?cat=help';
    } else if (what === 'restore' && previous) {
      state.lang = previous.lang;
      state.code[previous.lang] = previous.code;
      state.input[previous.lang] = previous.input;
      previous = null;
      editor.setLanguage(state.lang, LANGS[state.lang] + ' code');
      editor.setValue(state.code[state.lang]);
      syncLang();
      save();
      notice('');
      editor.focus();
    }
  });

  root.addEventListener('change', (e) => {
    if (e.target.id !== 'sb-example' || !e.target.value) return;
    const ex = EXAMPLES[state.lang].find((x) => x.id === e.target.value);
    e.target.value = '';
    if (!ex) return;
    const before = { code: editor.getValue(), input: $('#sb-input').value, lang: state.lang };
    editor.setValue(ex.code);
    state.input[state.lang] = ex.stdin || '';
    $('#sb-input').value = state.input[state.lang];
    save();
    ui.toast('Loaded “' + ex.label + '”.', {
      type: 'info',
      action: {
        label: 'Undo',
        onClick: () => {
          if (state.lang !== before.lang) setLang(before.lang);
          editor.setValue(before.code);
          state.input[before.lang] = before.input;
          $('#sb-input').value = before.input;
          save();
        },
      },
    });
  });

  root.addEventListener('input', (e) => {
    if (e.target.id !== 'sb-input') return;
    state.input[state.lang] = e.target.value;
    saveLater();
  });

  // Ctrl/Cmd+Enter in the Input box runs too.
  root.addEventListener('keydown', (e) => {
    if (e.target.id === 'sb-input' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      run();
    }
  });

  /* ---------------------------------------------------------------- start */

  function importFromHash() {
    const incoming = fromHash();
    if (!incoming) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (incoming.broken) {
      render();
      notice('That link’s code looks damaged, so it couldn’t be loaded. Ask for the link again.');
      return;
    }
    const mine = state.code[incoming.lang];
    if (mine.trim() && mine !== incoming.code && mine !== STARTER[incoming.lang]) {
      previous = { lang: incoming.lang, code: mine, input: state.input[incoming.lang] };
    }
    state.lang = incoming.lang;
    state.code[incoming.lang] = incoming.code;
    state.input[incoming.lang] = incoming.input;
    save();
    render();
    notice('Loaded ' + LANGS[incoming.lang] + ' code from a link. ' +
      (previous ? '<button type="button" class="link-btn" data-sb="restore">Bring back the code you had before</button>' : 'Press Run to try it.'));
  }

  renderAside();
  if (location.hash) importFromHash();
  if (!editor) render();
  window.addEventListener('hashchange', () => {
    if (fromHash()) importFromHash();
  });
})();
