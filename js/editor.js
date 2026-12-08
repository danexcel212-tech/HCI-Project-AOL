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

  /* ---------------------------------------------------------------------
   * Text helpers shared by the code editor and the Markdown text boxes.
   * ------------------------------------------------------------------- */

  /** Insert text at the selection, keeping the browser's native undo history when possible. */
  function insertText(ta, text) {
    ta.focus();
    let ok = false;
    try {
      ok = text || ta.selectionStart === ta.selectionEnd
        ? document.execCommand('insertText', false, text)
        : document.execCommand('delete', false);
    } catch (e) { ok = false; }
    if (!ok) {
      ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function lineStartOf(value, pos) {
    return value.lastIndexOf('\n', pos - 1) + 1;
  }

  /** Tab / Shift+Tab: indent or outdent the current line, or every line in the selection. */
  /** Tab / Shift+Tab. With no selection, Tab types an indent at the caret unless
      wholeLine is set (a Markdown list item moves as a whole, to nest it). */
  function indentLines(ta, unit, outdent, wholeLine) {
    const value = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const multi = value.slice(start, end).includes('\n');

    if (!multi && !outdent && !wholeLine) {
      insertText(ta, unit);
      return;
    }
    const from = lineStartOf(value, start);
    let to = end;
    if (to > from && value[to - 1] === '\n') to -= 1;
    if (!multi) {
      const eol = value.indexOf('\n', from);
      to = eol === -1 ? value.length : eol;
    }
    const block = value.slice(from, to);
    const changed = block.split('\n').map((line) => {
      if (!outdent) return unit + line;
      if (line.startsWith(unit)) return line.slice(unit.length);
      if (line.startsWith('\t')) return line.slice(1);
      return line.replace(/^ {1,4}/, '');
    }).join('\n');
    if (changed === block) return;
    ta.setSelectionRange(from, to);
    insertText(ta, changed);
    if (multi) ta.setSelectionRange(from, from + changed.length);
    else {
      const pos = Math.max(from, start + changed.length - block.length);
      ta.setSelectionRange(pos, pos);
    }
  }

  /** Language of the fenced code block the cursor is in ('' if unnamed), or null outside code. */
  function fenceAt(value, pos) {
    let open = null;
    value.slice(0, lineStartOf(value, pos)).split('\n').forEach((line) => {
      const m = line.match(/^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/);
      if (!m) return;
      if (!open) open = { marker: m[1][0], lang: m[2].toLowerCase() };
      else if (m[1][0] === open.marker && !m[2]) open = null;
    });
    return open ? open.lang : null;
  }

  function codeLang(alias) {
    const id = F.taxonomy.languageFromAlias(alias || '');
    return id === 'python' || id === 'javascript' ? id : '';
  }

  /** Enter in Markdown: continue lists and keep code indentation. Returns true if it handled the key. */
  function markdownNewline(ta) {
    const value = ta.value;
    const start = ta.selectionStart;
    if (start !== ta.selectionEnd) return false;
    const from = lineStartOf(value, start);
    const before = value.slice(from, start);
    const eol = value.indexOf('\n', start);
    const after = value.slice(start, eol === -1 ? value.length : eol);

    const fence = fenceAt(value, start);
    if (fence !== null) {
      const lang = codeLang(fence);
      let indent = (before.match(/^[ \t]*/) || [''])[0];
      if (lang && OPENERS[lang].test(before)) indent += INDENT[lang];
      if (!indent) return false;
      insertText(ta, '\n' + indent);
      return true;
    }

    const item = before.match(/^(\s*)([-*+]|\d{1,9}[.)])(\s+)(\[[ xX]\]\s+)?/);
    if (item) {
      if (!before.slice(item[0].length).trim() && !after.trim()) {
        // Enter on an empty item ends the list.
        ta.setSelectionRange(from, start);
        insertText(ta, '');
        return true;
      }
      let marker = item[2];
      if (/^\d/.test(marker)) marker = (parseInt(marker, 10) + 1) + marker.slice(-1);
      insertText(ta, '\n' + item[1] + marker + item[3] + (item[4] ? '[ ] ' : ''));
      return true;
    }

    const quote = before.match(/^(\s*>\s?)/);
    if (quote) {
      if (!before.slice(quote[0].length).trim() && !after.trim()) {
        ta.setSelectionRange(from, start);
        insertText(ta, '');
        return true;
      }
      insertText(ta, '\n' + quote[1]);
      return true;
    }
    return false;
  }

  /** Indent in Markdown: two spaces for lists, the language's own indent inside code blocks. */
  const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])(?:\s|$)/;

  function markdownIndent(ta, outdent) {
    const value = ta.value;
    const fence = fenceAt(value, ta.selectionStart);
    if (fence !== null) {
      indentLines(ta, INDENT[codeLang(fence)] || '    ', outdent);
      return;
    }
    const from = lineStartOf(value, ta.selectionStart);
    const eol = value.indexOf('\n', from);
    const line = value.slice(from, eol === -1 ? value.length : eol);
    indentLines(ta, '  ', outdent, LIST_ITEM.test(line));
  }

  /**
   * Markdown text boxes (post body, comments): Tab / Shift+Tab indent and outdent,
   * Enter continues lists and keeps indentation in code blocks.
   * Esc then Tab still moves focus on, so keyboard users are never trapped.
   */
  function markdownKeys(ta) {
    if (ta.dataset.mdKeys) return;
    ta.dataset.mdKeys = '1';
    // Screen readers hear how to get out, since Tab no longer moves focus here.
    let hint = document.getElementById('md-keys-hint');
    if (!hint) {
      hint = document.createElement('p');
      hint.id = 'md-keys-hint';
      hint.className = 'sr-only';
      hint.textContent = 'Tab indents. To leave this box with the keyboard, press Escape, then Tab.';
      (ta.closest('main') || document.querySelector('main') || document.body).appendChild(hint);
    }
    const ids = (ta.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    if (!ids.includes(hint.id)) ta.setAttribute('aria-describedby', ids.concat(hint.id).join(' '));
    let escaped = false;
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        escaped = true;
        return;
      }
      if (e.key === 'Tab' && !escaped && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        markdownIndent(ta, e.shiftKey);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
        if (markdownNewline(ta)) e.preventDefault();
        return;
      }
      if (e.key !== 'Tab' && e.key !== 'Shift') escaped = false;
    });
    ta.addEventListener('blur', () => { escaped = false; });
  }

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

    const insert = (text) => insertText(ta, text);
    const indentSelection = (outdent) => indentLines(ta, INDENT[language] || '    ', outdent);

    function newline() {
      const value = ta.value;
      const start = ta.selectionStart;
      const from = lineStartOf(value, start);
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

  F.editor = { create, markdownKeys, markdownIndent, insertText, indentLines };
})();
