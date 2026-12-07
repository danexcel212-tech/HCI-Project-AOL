/*
 * Lightweight code editor: a real <textarea> (so typing, undo, screen readers
 * and mobile keyboards all work natively) with a highlighted copy underneath.
 *
 * Keys: Tab / Shift+Tab indent, Enter keeps indentation, Ctrl/Cmd+Enter runs,
 * Esc then Tab moves focus out of the editor (so keyboard users aren't trapped).
 */
(function () {
  'use strict';

  const F = window.Findit;

  const INDENT = { python: '    ', javascript: '  ' };
  const OPENERS = { python: /:\s*(#.*)?$/, javascript: /[{[(]\s*$/ };

  function create(host, opts) {
    const options = Object.assign({ value: '', language: 'python', label: 'Code editor', minLines: 6, maxLines: 22 }, opts);
    let language = options.language;
    let escaped = false;

    host.classList.add('editor');
    host.innerHTML =
      '<div class="editor-gutter" aria-hidden="true"><span class="lines"></span></div>' +
      '<div class="editor-main">' +
      '<pre class="editor-highlight" aria-hidden="true"><code></code></pre>' +
      '<textarea class="editor-input" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea>' +
      '</div>';

    const gutter = host.querySelector('.editor-gutter');
    const lines = host.querySelector('.lines');
    const pre = host.querySelector('.editor-highlight');
    const code = pre.querySelector('code');
    const ta = host.querySelector('textarea');
    ta.setAttribute('aria-label', options.label);
    if (options.describedBy) ta.setAttribute('aria-describedby', options.describedBy);
    ta.value = options.value;

    let frame = 0;
    let lineCount = 0;
    function paint() {
      frame = 0;
      const text = ta.value;
      // A trailing newline needs a character after it, or the last line collapses.
      code.innerHTML = F.md.highlight(text, language) + (text.endsWith('\n') || !text ? ' ' : '');
      const count = text.split('\n').length;
      if (lineCount !== count) {
        lineCount = count;
        let s = '';
        for (let i = 1; i <= count; i++) s += i + '\n';
        lines.textContent = s;
      }
      resize(count);
      syncScroll();
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(paint);
    }

    function resize(count) {
      const style = getComputedStyle(ta);
      const lh = parseFloat(style.lineHeight) || 21;
      const pad = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const visible = Math.min(Math.max(count, options.minLines), options.maxLines);
      // Leave room for a horizontal scrollbar when lines are long.
      const scrollbar = ta.scrollWidth > ta.clientWidth ? 14 : 0;
      ta.style.height = Math.ceil(visible * lh + pad + scrollbar) + 'px';
    }

    function syncScroll() {
      code.style.transform = 'translate(' + -ta.scrollLeft + 'px,' + -ta.scrollTop + 'px)';
      lines.style.transform = 'translateY(' + -ta.scrollTop + 'px)';
    }

    /** Insert text keeping the browser's native undo history when possible. */
    function insert(text) {
      ta.focus();
      let ok = false;
      try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
      if (!ok) {
        ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    function lineStart(pos) {
      return ta.value.lastIndexOf('\n', pos - 1) + 1;
    }

    function indentSelection(outdent) {
      const unit = INDENT[language] || '    ';
      const value = ta.value;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const multi = value.slice(start, end).includes('\n');

      if (!multi && !outdent) {
        insert(unit);
        return;
      }
      const from = lineStart(start);
      let to = end;
      if (to > from && value[to - 1] === '\n') to -= 1;
      const block = value.slice(from, to);
      const changed = block.split('\n').map((line) => {
        if (!outdent) return unit + line;
        if (line.startsWith(unit)) return line.slice(unit.length);
        if (line.startsWith('\t')) return line.slice(1);
        return line.replace(/^ {1,4}/, '');
      }).join('\n');
      ta.setSelectionRange(from, to);
      insert(changed);
      if (multi) ta.setSelectionRange(from, from + changed.length);
      else {
        const delta = changed.length - block.length;
        ta.setSelectionRange(Math.max(from, start + delta), Math.max(from, start + delta));
      }
    }

    function newline() {
      const value = ta.value;
      const start = ta.selectionStart;
      const from = lineStart(start);
      const before = value.slice(from, start);
      let indent = (before.match(/^[ \t]*/) || [''])[0];
      const opener = OPENERS[language];
      if (opener && opener.test(before)) indent += INDENT[language] || '    ';
      const nextChar = value[ta.selectionEnd];
      if (language === 'javascript' && /[{[(]\s*$/.test(before) && /[}\])]/.test(nextChar || '')) {
        const base = (before.match(/^[ \t]*/) || [''])[0];
        insert('\n' + indent + '\n' + base);
        const pos = start + 1 + indent.length;
        ta.setSelectionRange(pos, pos);
        return;
      }
      insert('\n' + indent);
    }

    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        escaped = true;
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (options.onRun) options.onRun();
        return;
      }
      if (e.key === 'Tab' && !escaped && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        indentSelection(e.shiftKey);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.isComposing) {
        e.preventDefault();
        newline();
        return;
      }
      if (e.key !== 'Tab' && e.key !== 'Shift') escaped = false;
    });
    ta.addEventListener('blur', () => { escaped = false; });
    ta.addEventListener('input', () => {
      schedule();
      if (options.onChange) options.onChange(ta.value);
    });
    ta.addEventListener('scroll', syncScroll, { passive: true });
    if (options.onFocus) ta.addEventListener('focus', options.onFocus, { once: true });

    // Re-measure if fonts or layout change size.
    if ('ResizeObserver' in window) new ResizeObserver(() => schedule()).observe(host);
    paint();

    return {
      el: host,
      textarea: ta,
      getValue: () => ta.value,
      setValue(value) {
        ta.value = value;
        paint();
        if (options.onChange) options.onChange(ta.value);
      },
      setLanguage(lang, label) {
        language = lang;
        if (label) ta.setAttribute('aria-label', label);
        paint();
      },
      focus: () => ta.focus(),
    };
  }

  F.editor = { create };
})();
