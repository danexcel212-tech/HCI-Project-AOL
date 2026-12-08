/*
 * Safe Markdown rendering + syntax highlighting.
 *
 * Posts and comments are written by users, so the output must never contain
 * their raw HTML: we render with marked (js/vendor/marked.umd.js) and override
 * the renderer so that HTML is shown as text, and links/images only allow
 * safe URLs.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { esc } = F.util;

  /* ======================================================================
   * Syntax highlighting (small regex tokenizer, good enough for a forum)
   * ==================================================================== */

  const words = (s) => new Set(s.split(/\s+/).filter(Boolean));

  const PY_KW = words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case');
  const PY_LIT = words('True False None self cls');
  const PY_TYPE = words('print len range int str float list dict set tuple bool sorted enumerate zip map filter sum min max abs open input isinstance type super reversed any all round repr ord chr iter next object Exception ValueError TypeError IndexError KeyError');
  const GD_KW = words('extends class_name func var const signal enum static if elif else for while match break continue pass return and or not in is await preload load onready export tool self super');
  const GD_TYPE = words('Vector2 Vector3 Node Node2D CharacterBody2D Area2D Input float int String bool Array Dictionary delta');

  const JS_KW = words('break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new of return super switch this throw try typeof var void while with yield async await static get set from as interface type enum implements readonly keyof declare namespace abstract private public protected');
  const JS_LIT = words('true false null undefined NaN Infinity');
  const JS_TYPE = words('console Math JSON Array Object String Number Boolean Promise Map Set Date Error RegExp Symbol BigInt window document string number boolean any unknown never object');

  const C_KW = words([
    'auto break case catch char class const continue default delete do double else enum extern float for friend goto if inline int long namespace new operator private protected public register return short signed sizeof static struct switch template this throw try typedef typename union unsigned using virtual void volatile while bool',
    'abstract boolean byte extends final finally implements import instanceof interface native package super synchronized throws transient var record',
    'readonly override out ref params foreach in is as base event delegate decimal object string internal sealed async await get set lock',
    'func go defer chan select range map type fallthrough',
    'fn let mut impl trait pub use mod crate Self match loop where dyn move unsafe',
    'guard extension protocol fun val when companion data open lateinit echo require',
  ].join(' '));
  const C_LIT = words('true false null nullptr NULL nil None Some Ok Err self');
  const C_TYPE = words('i8 i16 i32 i64 u8 u16 u32 u64 usize isize f32 f64 str String Vec Box Option Result HashMap size_t uint8_t int32_t int64_t vector std cout cin endl printf scanf malloc free System Scanner Integer List ArrayList Duration Instant');

  const SQL_KW = words('select from where join left right inner outer full cross on and or not null is in as group by order having limit offset insert into values update set delete create table index primary key foreign references distinct union all case when then else end exists like between count sum avg min max with asc desc drop alter add column default');
  const SH_KW = words('if then else elif fi for while do done case esac function in return export local echo cd sudo git npm pip python node');

  const NUM = /\b0[xX][\da-fA-F_]+\b|\b\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[a-zA-Z]*\b/;
  const IDENT = /[A-Za-z_$][\w$]*/;
  const C_COMMENT = /\/\/.*|\/\*[\s\S]*?(?:\*\/|$)/;
  const HASH_COMMENT = /#.*/;

  const LANGS = {
    python: {
      comment: HASH_COMMENT,
      string: /(?:\b[rRbBuUfF]{1,2})?(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)/,
      kw: PY_KW, lit: PY_LIT, type: PY_TYPE,
    },
    gdscript: {
      comment: HASH_COMMENT,
      string: /"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/,
      kw: GD_KW, lit: PY_LIT, type: GD_TYPE,
    },
    javascript: {
      comment: C_COMMENT,
      string: /"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|`(?:\\[\s\S]|[^`\\])*`?/,
      kw: JS_KW, lit: JS_LIT, type: JS_TYPE,
    },
    clike: {
      comment: C_COMMENT,
      meta: /#\s*(?:include|define|ifdef|ifndef|endif|if|else|elif|pragma|undef)\b/,
      string: /"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])'/,
      kw: C_KW, lit: C_LIT, type: C_TYPE,
    },
    sql: {
      comment: /--.*|\/\*[\s\S]*?(?:\*\/|$)/,
      string: /'(?:''|[^'])*'?|"[^"]*"?/,
      kw: SQL_KW, lit: words('null true false'), type: new Set(), ci: true,
    },
    shell: {
      comment: HASH_COMMENT,
      string: /"(?:\\.|[^"\\])*"?|'[^']*'?/,
      kw: SH_KW, lit: new Set(), type: new Set(),
    },
  };

  const ALIASES = {
    py: 'python', python: 'python', python3: 'python',
    gd: 'gdscript', gdscript: 'gdscript',
    js: 'javascript', javascript: 'javascript', jsx: 'javascript', mjs: 'javascript', node: 'javascript',
    ts: 'javascript', typescript: 'javascript', tsx: 'javascript', json: 'javascript',
    c: 'clike', h: 'clike', cpp: 'clike', 'c++': 'clike', cc: 'clike', hpp: 'clike', java: 'clike', cs: 'clike', csharp: 'clike',
    go: 'clike', golang: 'clike', rust: 'clike', rs: 'clike', swift: 'clike', kotlin: 'clike', kt: 'clike', php: 'clike', dart: 'clike', scala: 'clike',
    sql: 'sql', postgres: 'sql', mysql: 'sql', sqlite: 'sql',
    bash: 'shell', sh: 'shell', shell: 'shell', zsh: 'shell', console: 'shell',
  };

  const compiled = {};
  function regexFor(name) {
    if (compiled[name]) return compiled[name];
    const L = LANGS[name];
    const parts = [L.comment.source, L.string.source, (L.meta || /(?!)/).source, NUM.source, IDENT.source];
    compiled[name] = new RegExp(parts.map((p) => '(' + p + ')').join('|'), 'g');
    return compiled[name];
  }

  function highlight(code, lang) {
    const name = ALIASES[String(lang || '').toLowerCase()];
    if (!name) return esc(code);
    const L = LANGS[name];
    const re = regexFor(name);
    re.lastIndex = 0;
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(code))) {
      if (m[0] === '') { re.lastIndex++; continue; }
      out += esc(code.slice(last, m.index));
      const text = m[0];
      let cls = null;
      if (m[1] !== undefined) cls = 'com';
      else if (m[2] !== undefined) cls = 'str';
      else if (m[3] !== undefined) cls = 'kw';
      else if (m[4] !== undefined) cls = 'num';
      else {
        const key = L.ci ? text.toLowerCase() : text;
        if (L.kw.has(key)) cls = 'kw';
        else if (L.lit.has(key)) cls = 'lit';
        else if (L.type.has(key)) cls = 'type';
        else if (/^\s*\(/.test(code.slice(re.lastIndex, re.lastIndex + 40))) cls = 'fn';
      }
      out += cls ? '<span class="tok-' + cls + '">' + esc(text) + '</span>' : esc(text);
      last = re.lastIndex;
    }
    return out + esc(code.slice(last));
  }

  /* ======================================================================
   * Markdown
   * ==================================================================== */

  /** Only http(s), mailto and same-site relative links are allowed. */
  function safeUrl(href, { images = false } = {}) {
    if (!href) return null;
    const cleaned = String(href).replace(/[\u0000-\u0020\u007f]+/g, '');
    if (/^https?:/i.test(cleaned)) return cleaned;
    if (images) return null;
    if (/^mailto:/i.test(cleaned)) return cleaned;
    if (/^[a-z][a-z0-9+.-]*:/i.test(cleaned)) return null; // javascript:, data:, vbscript: …
    if (cleaned.startsWith('//')) return null;
    return cleaned;
  }

  function isExternal(url) {
    return /^https?:/i.test(url) && !url.startsWith(location.origin);
  }

  function languageLabel(lang) {
    const id = F.taxonomy.languageFromAlias(lang);
    const l = id && F.taxonomy.language(id);
    return l ? l.label : lang;
  }

  function codeBlockHtml(code, lang) {
    const clean = String(lang || '').trim().split(/\s+/)[0].toLowerCase();
    const langId = F.taxonomy.languageFromAlias(clean);
    const runnable = !!(langId && F.taxonomy.language(langId).runnable);
    const label = clean ? languageLabel(clean) : '';
    return '<div class="code-block" data-lang="' + esc(clean) + '"' + (runnable ? ' data-runnable="' + esc(langId) + '"' : '') + '>' +
      '<div class="code-head"><span class="code-lang">' + esc(label) + '</span><div class="code-actions">' +
      (runnable
        ? '<button type="button" class="btn btn-ghost btn-sm" data-code-action="sandbox" aria-label="Open in sandbox" title="Open in the code sandbox"><svg class="i bi" aria-hidden="true" focusable="false"><use href="#bi-nav-sandbox"/></svg><span class="btn-label">Sandbox</span></button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-code-action="try"><span class="i i-play" aria-hidden="true"></span>Run</button>'
        : '') +
      '<button type="button" class="btn btn-ghost btn-sm" data-code-action="copy"><span class="i i-copy" aria-hidden="true"></span>Copy</button>' +
      '</div></div>' +
      '<pre><code>' + highlight(code.replace(/\n$/, ''), clean) + '</code></pre></div>';
  }

  const instances = {};
  function getMarked(headingOffset) {
    if (instances[headingOffset]) return instances[headingOffset];
    if (!window.marked || !window.marked.Marked) return null;
    const m = new window.marked.Marked({ gfm: true, breaks: true, async: false });
    m.use({
      renderer: {
        html(token) {
          return token.block ? '<p>' + esc(token.text) + '</p>' : esc(token.text);
        },
        heading(token) {
          const level = Math.min(6, token.depth + headingOffset);
          return '<h' + level + '>' + this.parser.parseInline(token.tokens) + '</h' + level + '>';
        },
        link(token) {
          const text = this.parser.parseInline(token.tokens);
          const href = safeUrl(token.href);
          if (!href) return text;
          const title = token.title ? ' title="' + esc(token.title) + '"' : '';
          const ext = isExternal(href) ? ' target="_blank" rel="noopener noreferrer nofollow ugc"' : '';
          return '<a href="' + esc(href) + '"' + title + ext + '>' + text + '</a>';
        },
        image(token) {
          const src = safeUrl(token.href, { images: true });
          if (!src) return esc(token.text || '');
          return '<img src="' + esc(src) + '" alt="' + esc(token.text || '') + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
        },
        code(token) {
          return codeBlockHtml(token.text, token.lang);
        },
        table(token) {
          // Render with the default renderer, then wrap so wide tables scroll.
          const html = window.marked.Renderer.prototype.table.call(this, token);
          return '<div class="table-wrap">' + html + '</div>';
        },
      },
    });
    instances[headingOffset] = m;
    return m;
  }

  function render(markdown, { headingOffset = 2 } = {}) {
    const m = getMarked(headingOffset);
    if (!m) {
      // marked failed to load: fall back to escaped text with line breaks.
      return '<p>' + esc(markdown).replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>') + '</p>';
    }
    try {
      return m.parse(String(markdown || ''));
    } catch (err) {
      console.error(err);
      return '<p>' + esc(markdown) + '</p>';
    }
  }

  /* ======================================================================
   * Code block behaviour: copy, and "Run" (turns the block into a playground)
   * ==================================================================== */

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  /* Code wider than its box scrolls sideways. Those blocks (and only those) get a
     tab stop, so keyboard users can reach them and scroll with the arrow keys. */
  function markScrollable(root) {
    root.querySelectorAll('.code-block > pre').forEach((pre) => {
      if (pre.scrollWidth > pre.clientWidth + 1) pre.setAttribute('tabindex', '0');
      else pre.removeAttribute('tabindex');
    });
  }

  function enhance(root) {
    if (root.dataset.codeEnhanced) return;
    root.dataset.codeEnhanced = '1';
    let queued = false;
    const queue = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; markScrollable(root); });
    };
    new MutationObserver(queue).observe(root, { childList: true, subtree: true });
    window.addEventListener('resize', queue);
    queue();
    root.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-code-action]');
      if (!btn || !root.contains(btn)) return;
      const block = btn.closest('.code-block');
      if (!block) return;
      const action = btn.dataset.codeAction;
      if (action === 'copy') {
        const code = block._playground ? block._playground.getCode() : block.querySelector('pre').textContent;
        const ok = await copyText(code);
        F.ui.toast(ok ? 'Code copied to clipboard' : "Couldn't copy. Select the code and copy it manually.", { type: ok ? 'success' : 'error' });
      } else if (action === 'sandbox' && block.dataset.runnable) {
        // The code travels in the link's #fragment, so the sandbox opens with it loaded.
        const code = block._playground ? block._playground.getCode() : block.querySelector('pre').textContent;
        const url = 'sandbox.html#lang=' + block.dataset.runnable + '&code=' + F.util.packText(code.replace(/\n$/, ''));
        // While writing a post, keep the editor open: use a new tab.
        if (document.body.dataset.page === 'submit') window.open(url, '_blank', 'noopener');
        else location.href = url;
      } else if (action === 'try' && F.playground) {
        if (!block._playground) {
          const code = block.querySelector('pre').textContent;
          block._playground = F.playground.fromCodeBlock(block, block.dataset.runnable, code);
        }
        block._playground.run();
      }
    });
  }

  F.md = { render, highlight, enhance, copyText, safeUrl };
})();
