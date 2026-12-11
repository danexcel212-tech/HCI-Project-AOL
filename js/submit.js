/*
 * Create / edit a post (submit.html, submit.html?edit=<id>).
 * New posts are saved as a draft while you type, so nothing is lost if you
 * leave the page or need to log in first.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, db, taxonomy, auth, events, store, search, ui, md, runner } = F;
  const { $, $$, icon } = ui;
  const esc = util.esc;

  const params = new URLSearchParams(location.search);
  const editId = params.get('edit');
  const root = $('#submit-root');
  const aside = $('#submit-aside');

  const LIMITS = { title: 150, titleMin: 10, body: 20000, bodyMin: 20, langs: 5, tags: 5, tag: 24, tests: 20 };
  const RESERVED = new Set('and as assert async await break case catch class const continue def default del delete do elif else enum except export extends false finally for from function global if import in instanceof is lambda let new none nonlocal not null or pass raise return self super switch this throw true try typeof var void while with yield'.split(' '));
  const STOP = new Set('the a an and or of to in on for with my is it how why what when does do i can not this that from into using use get vs are be'.split(' '));

  let mode = editId ? 'edit' : 'new';
  let editing = null; // the post being edited
  let langs = [];
  let tags = [];
  let difficulty = 'easy';
  let dirty = false;
  /* Errors appear when someone tries to publish. From then on they are re-checked
     as the form changes, so each message disappears as soon as it's fixed. */
  let attempted = false;
  const revalidate = util.debounce(() => {
    if (attempted && $('#post-form')) renderSummary(validate().problems);
  }, 250);
  let verifyEditor = null;
  let verifyLang = 'python';
  let verifyTouched = false;

  md.enhance($('#main'));

  /* ======================================================================
   * Edit mode guards
   * ==================================================================== */

  function editGuard() {
    if (mode !== 'edit') return true;
    editing = db.post(editId);
    const user = auth.current();
    if (!editing) {
      renderBlocked('This post doesn’t exist', 'It may have been deleted.', '<a class="btn btn-primary" href="index.html">Go to the home page</a>');
      return false;
    }
    if (!user) {
      renderBlocked('Log in to edit your post', 'Only the author of a post can edit it.',
        '<button type="button" class="btn btn-primary" data-login>Log in</button><a class="btn btn-secondary" href="post.html?id=' + encodeURIComponent(editId) + '">Back to the post</a>');
      $('[data-login]', root).addEventListener('click', () => ui.openAuth('login', { reason: 'accept' }));
      return false;
    }
    if (!db.canEditPost(editing)) {
      renderBlocked('You can’t edit this post', 'Only the person who wrote a post can edit it.',
        '<a class="btn btn-primary" href="post.html?id=' + encodeURIComponent(editId) + '">Back to the post</a>');
      return false;
    }
    return true;
  }

  function renderBlocked(title, text, actions) {
    document.title = 'Edit post · Findit';
    aside.hidden = true;
    root.innerHTML = '<h1 class="sr-only">Edit post</h1>' + ui.emptyState({ iconName: 'lock', title, text, actions });
  }

  /* ======================================================================
   * Form markup
   * ==================================================================== */

  function categoryOptions() {
    return taxonomy.categories.map((c) =>
      '<label class="cat-option" data-cat="' + c.id + '"><input type="radio" name="category" value="' + c.id + '">' +
      '<span class="cat-option-card"><span class="cat-icon" data-cat="' + c.id + '">' + icon(c.icon) + '</span>' +
      '<strong>' + esc(c.label) + '</strong><small>' + esc(c.desc) + '</small></span></label>'
    ).join('');
  }

  function langOptions() {
    return taxonomy.languages.map((l) =>
      '<button type="button" class="lang-chip" data-lang="' + l.id + '" aria-pressed="false">' +
      '<span class="lang-dot" style="--dot:' + l.color + '"></span>' + icon('check', 'check') + esc(l.label) + '</button>'
    ).join('');
  }

  function renderForm() {
    const isEdit = mode === 'edit';
    document.title = (isEdit ? 'Edit post' : 'Create a post') + ' · Findit';
    const loggedOut = !auth.current();
    root.innerHTML =
      '<div class="page-head"><div>' +
        '<h1 class="page-title">' + (isEdit ? 'Edit your post' : 'Create a post') + '</h1>' +
        '<p class="page-sub">' + (isEdit ? 'Update your post. Readers will see that it was edited.' : 'Ask for help, share an idea or project, or set a coding challenge.') + '</p>' +
      '</div></div>' +
      '<p class="notice" id="login-notice"' + (loggedOut && !isEdit ? '' : ' hidden') + '>' + icon('info') +
        '<span>You can start writing now. You’ll be asked to log in or sign up when you publish, and your draft is saved in this browser meanwhile.</span></p>' +
      '<p class="notice warning" id="draft-notice" hidden></p>' +

      '<form id="post-form" novalidate>' +
        '<p class="notice danger" id="form-errors" role="alert" tabindex="-1" hidden></p>' +

        // 1. Category
        '<section class="card form-card">' +
          '<fieldset id="cat-field" aria-describedby="cat-error">' +
            '<legend class="form-card-title">What kind of post is this?</legend>' +
            '<p class="form-card-sub">Pick the category that fits best, so the right people find your post.</p>' +
            '<div class="cat-options">' + categoryOptions() + '</div>' +
            '<p class="error-text" id="cat-error"></p>' +
          '</fieldset>' +
        '</section>' +

        // 2. Title & body
        '<section class="card form-card" aria-labelledby="details-title">' +
          '<h2 class="form-card-title" id="details-title">Details</h2>' +
          '<p class="form-card-sub">A clear title and enough context get you faster, better answers.</p>' +
          '<div class="field">' +
            '<div class="label-row"><label class="label" for="f-title">Title</label><span class="counter" id="title-counter" aria-hidden="true"></span></div>' +
            '<input class="input" id="f-title" name="title" maxlength="' + LIMITS.title + '" autocomplete="off" aria-describedby="title-hint title-error">' +
            '<p class="hint" id="title-hint">Be specific, as if you were asking a classmate. At least ' + LIMITS.titleMin + ' characters.</p>' +
            '<p class="error-text" id="title-error"></p>' +
            '<div class="notice similar" id="similar" hidden></div>' +
          '</div>' +
          '<div class="field">' +
            '<div class="label-row"><label class="label" for="f-body">Body</label><span class="counter" id="body-counter" aria-hidden="true"></span></div>' +
            '<div class="md-editor" id="md-editor">' +
              '<div class="md-toolbar">' +
                '<div class="md-tools" role="toolbar" aria-label="Formatting" aria-controls="f-body">' +
                  '<button type="button" class="btn-icon" data-md="bold" aria-label="Bold" title="Bold (' + ui.modKey + '+B)">' + icon('bold') + '</button>' +
                  '<button type="button" class="btn-icon" data-md="italic" aria-label="Italic" title="Italic (' + ui.modKey + '+I)">' + icon('italic') + '</button>' +
                  '<button type="button" class="btn-icon" data-md="code" aria-label="Inline code" title="Inline code">' + icon('code') + '</button>' +
                  '<button type="button" class="btn-icon" data-md="block" aria-label="Code block" title="Code block">' + icon('file-code') + '</button>' +
                  '<button type="button" class="btn-icon" data-md="link" aria-label="Link" title="Link (' + ui.modKey + '+K)">' + icon('link') + '</button>' +
                  '<button type="button" class="btn-icon" data-md="list" aria-label="Bulleted list" title="Bulleted list">' + icon('list') + '</button>' +
                  '<button type="button" class="btn-icon" data-md="outdent" aria-label="Outdent" title="Outdent (Shift+Tab)">' + icon('outdent') + '</button>' +
                  '<button type="button" class="btn-icon" data-md="indent" aria-label="Indent" title="Indent (Tab)">' + icon('indent') + '</button>' +
                '</div>' +
                '<div class="seg" role="group" aria-label="Editor view">' +
                  '<button type="button" data-view="write" aria-pressed="true">Write</button>' +
                  '<button type="button" data-view="preview" aria-pressed="false">Preview</button>' +
                '</div>' +
              '</div>' +
              '<textarea id="f-body" name="body" maxlength="' + LIMITS.body + '" aria-describedby="body-hint body-error"></textarea>' +
              '<div class="md-preview prose" id="md-preview" hidden></div>' +
            '</div>' +
            '<p class="hint" id="body-hint">Markdown works. Put code between two lines of <code>~~~python</code> and <code>~~~</code> (or <code>```</code>) to highlight it. Python and JavaScript blocks get a Run button. <kbd>Tab</kbd> indents; press <kbd>Esc</kbd> then <kbd>Tab</kbd> to move on.</p>' +
            '<p class="error-text" id="body-error"></p>' +
          '</div>' +
        '</section>' +

        // 3. Languages & tags
        '<section class="card form-card" aria-labelledby="meta-title">' +
          '<h2 class="form-card-title" id="meta-title">Languages and tags <span class="optional">(optional)</span></h2>' +
          '<p class="form-card-sub">These power the filters on the home page.</p>' +
          '<fieldset class="field">' +
            '<legend class="label">Programming languages <span class="optional">· up to ' + LIMITS.langs + '</span></legend>' +
            '<div class="toggle-chips" id="lang-options">' + langOptions() + '</div>' +
            '<p class="error-text" id="lang-error" role="alert"></p>' +
          '</fieldset>' +
          '<div class="field">' +
            '<label class="label" for="f-tag">Tags <span class="optional">· up to ' + LIMITS.tags + '</span></label>' +
            '<div class="tag-input" id="tag-input"><span id="tag-chips" class="chip-row"></span>' +
              '<input id="f-tag" list="tag-suggestions" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. recursion" aria-describedby="tag-hint tag-error" maxlength="' + LIMITS.tag + '">' +
            '</div>' +
            '<datalist id="tag-suggestions"></datalist>' +
            '<p class="hint" id="tag-hint">Press Enter or comma to add a tag.</p>' +
            '<p class="error-text" id="tag-error" role="alert"></p>' +
          '</div>' +
        '</section>' +

        // 4. Challenge setup
        '<section class="card form-card" id="challenge-card" aria-labelledby="challenge-setup-title" hidden>' +
          '<h2 class="form-card-title" id="challenge-setup-title">' + icon('cat-challenge') + ' Challenge setup</h2>' +
          '<p class="form-card-sub">People solve your challenge in Python or JavaScript right on the page. Describe the task in the body above, then define the function and its tests here.</p>' +
          '<div class="field"><span class="label" id="diff-label">Difficulty</span>' +
            '<div class="seg diff-options" role="group" aria-labelledby="diff-label">' +
              Object.keys(taxonomy.difficulty).map((d) => '<button type="button" data-diff="' + d + '" aria-pressed="' + (d === difficulty) + '">' + taxonomy.difficulty[d].label + ' · +' + taxonomy.difficulty[d].points + '</button>').join('') +
            '</div></div>' +
          '<div class="field">' +
            '<label class="label" for="f-fn">Function name</label>' +
            '<input class="input mono" id="f-fn" name="fn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. is_balanced" maxlength="40" aria-describedby="fn-names fn-error">' +
            '<p class="fn-names" id="fn-names">Solvers write <code>python_name</code> in Python and <code>jsName</code> in JavaScript.</p>' +
            '<p class="error-text" id="fn-error"></p>' +
          '</div>' +
          '<div class="field">' +
            '<label class="label" for="f-params">Parameters</label>' +
            '<input class="input mono" id="f-params" name="params" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. nums, target" maxlength="80" aria-describedby="params-hint params-error">' +
            '<p class="hint" id="params-hint">Separate them with commas.</p>' +
            '<p class="error-text" id="params-error"></p>' +
          '</div>' +
          '<div class="field">' +
            '<span class="label" id="tests-label">Test cases</span>' +
            '<p class="hint">Write values as JSON: <code>"text"</code>, <code>[1, 2, 3]</code>, <code>true</code>, <code>null</code>. Separate several arguments with commas, e.g. <code>[2, 7, 11], 9</code>.</p>' +
            '<div class="test-row-head" aria-hidden="true"><span>#</span><span>Arguments</span><span class="expected-head">Expected result</span><span></span></div>' +
            '<div class="test-rows" id="test-rows" role="list" aria-labelledby="tests-label"></div>' +
            '<div><button type="button" class="btn btn-secondary btn-sm" id="add-test">' + icon('plus') + 'Add test</button></div>' +
            '<p class="error-text" id="tests-error"></p>' +
          '</div>' +
          '<div class="field verify">' +
            '<div class="label-row"><span class="label" id="verify-label">Check your tests <span class="optional">(recommended, not published)</span></span></div>' +
            '<p class="hint">Write a working solution and run it, so you know every expected result is right before people try your challenge.</p>' +
            '<div class="playground">' +
              '<div class="playground-bar"><div class="seg" role="group" aria-label="Language for your solution">' +
                '<button type="button" data-verify-lang="python" aria-pressed="true">Python</button>' +
                '<button type="button" data-verify-lang="javascript" aria-pressed="false">JavaScript</button>' +
              '</div></div>' +
              '<div id="verify-editor"></div>' +
              '<div class="playground-bar"><button type="button" class="btn btn-secondary" id="verify-run">' + icon('play') + 'Run my tests</button>' +
                '<span class="spacer"></span><span class="run-status" id="verify-status" role="status"></span></div>' +
              '<div id="verify-results" class="playground"></div>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<div class="form-actions">' +
          '<span class="draft-status" id="draft-status" aria-live="polite"></span>' +
          '<a class="btn btn-ghost" href="' + (mode === 'edit' ? 'post.html?id=' + encodeURIComponent(editId) : 'index.html') + '" id="cancel-btn">Cancel</a>' +
          '<button type="submit" class="btn btn-primary btn-lg" id="publish-btn">' + (mode === 'edit' ? 'Save changes' : 'Publish post') + '</button>' +
        '</div>' +
      '</form>';

    const allTags = new Set();
    db.posts().forEach((p) => (p.tags || []).forEach((t) => allTags.add(t)));
    $('#tag-suggestions').innerHTML = Array.from(allTags).sort().map((t) => '<option value="' + esc(t) + '"></option>').join('');
  }

  /* ======================================================================
   * Field helpers
   * ==================================================================== */

  const f = {
    form: () => $('#post-form'),
    title: () => $('#f-title'),
    body: () => $('#f-body'),
    tag: () => $('#f-tag'),
    fn: () => $('#f-fn'),
    params: () => $('#f-params'),
  };

  function category() {
    const r = $('input[name="category"]:checked');
    return r ? r.value : '';
  }

  function setError(id, input, msg) {
    const el = $('#' + id);
    el.innerHTML = msg ? icon('alert-circle') + '<span>' + esc(msg) + '</span>' : '';
    if (input) {
      if (msg) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }

  function updateCounters() {
    const t = f.title().value.length;
    const b = f.body().value.length;
    const tc = $('#title-counter');
    tc.textContent = t + ' / ' + LIMITS.title;
    tc.classList.toggle('over', t >= LIMITS.title);
    const bc = $('#body-counter');
    bc.textContent = b > LIMITS.body * 0.8 ? b.toLocaleString() + ' / ' + LIMITS.body.toLocaleString() : '';
    bc.classList.toggle('over', b >= LIMITS.body);
  }

  function onCategoryChange() {
    const cat = taxonomy.category(category());
    $('#challenge-card').hidden = category() !== 'challenge';
    f.title().placeholder = cat ? 'e.g. ' + cat.example : 'e.g. Why does my binary search loop forever on [1, 2]?';
    f.body().placeholder = category() === 'challenge'
      ? 'Describe the task: what the function receives, what it returns, and a few examples. Mention edge cases (empty input, duplicates…).'
      : category() === 'help'
        ? 'What are you trying to do? Paste the smallest piece of code that shows the problem, the full error message, and what you have tried.'
        : 'Write your post here…';
    $('#publish-btn').textContent = mode === 'edit' ? 'Save changes' : category() === 'help' ? 'Post your question' : category() === 'challenge' ? 'Publish challenge' : 'Publish post';
    if (category()) setError('cat-error', null, '');
    renderAside();
    if (category() === 'challenge') ensureVerifyEditor();
  }

  /* ---------------------------------------------------------------- similar posts */

  const findSimilar = util.debounce(() => {
    const box = $('#similar');
    if (!box || mode === 'edit') return;
    const title = f.title().value.trim();
    const words = Array.from(new Set(search.terms(title).map((w) => w.replace(/[^a-z0-9+#]/g, ''))))
      .filter((w) => w.length > 2 && !STOP.has(w));
    if (title.length < 12 || !words.length) { box.hidden = true; return; }
    // Rare words ("indexerror") say more than common ones ("loop"), so weight each word by rarity.
    const docs = db.posts().map((p) => {
      const fl = search.fields(p);
      return { p, head: fl.title + ' ' + fl.meta, body: fl.body };
    });
    const idf = {};
    words.forEach((w) => {
      const df = docs.filter((d) => d.head.includes(w) || d.body.includes(w)).length;
      idf[w] = df ? Math.log((docs.length + 1) / df) : 0;
    });
    const ranked = docs.map((d) => {
      let s = 0;
      words.forEach((w) => {
        if (d.head.includes(w)) s += idf[w];
        else if (d.body.includes(w)) s += idf[w] * 0.4;
      });
      return { p: d.p, s };
    }).filter((x) => x.s >= 2.5).sort((a, b) => b.s - a.s || b.p.score - a.p.score).slice(0, 3);
    if (!ranked.length) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = icon('search') + '<div><strong>Similar posts already exist.</strong> One of them might answer your question:' +
      '<ul class="similar-list">' + ranked.map(({ p }) =>
        '<li><a href="post.html?id=' + encodeURIComponent(p.id) + '" target="_blank" rel="noopener">' + esc(p.title) + '</a> <span class="muted">· ' + util.plural(p.commentCount, 'comment') + (p.acceptedId ? ' · answered' : '') + '</span></li>'
      ).join('') + '</ul></div>';
  }, 350);

  /* ---------------------------------------------------------------- Markdown toolbar */

  function insertText(ta, text, selectFrom, selectTo) {
    ta.focus();
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok) {
      ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (selectFrom != null) ta.setSelectionRange(selectFrom, selectTo);
  }

  function format(kind) {
    const ta = f.body();
    if (ta.hidden) setView('write');
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const sel = ta.value.slice(start, end);
    const wrap = (left, right, placeholder) => {
      const text = sel || placeholder;
      insertText(ta, left + text + right, start + left.length, start + left.length + text.length);
    };
    if (kind === 'indent' || kind === 'outdent') {
      F.editor.markdownIndent(ta, kind === 'outdent');
      return;
    }
    if (kind === 'bold') wrap('**', '**', 'bold text');
    else if (kind === 'italic') wrap('_', '_', 'italic text');
    else if (kind === 'code') {
      if (sel.includes('\n')) format('block');
      else wrap('`', '`', 'code');
    } else if (kind === 'block') {
      const lang = langs[0] || 'python';
      const before = start > 0 && ta.value[start - 1] !== '\n' ? '\n' : '';
      const text = sel || 'your code here';
      const open = before + '~~~' + lang + '\n';
      insertText(ta, open + text + '\n~~~\n', start + open.length, start + open.length + text.length);
    } else if (kind === 'link') {
      const text = sel || 'link text';
      const md0 = '[' + text + '](https://)';
      insertText(ta, md0, start + text.length + 3, start + text.length + 11);
    } else if (kind === 'list') {
      const lineStart = ta.value.lastIndexOf('\n', start - 1) + 1;
      const block = ta.value.slice(lineStart, end) || '';
      const listed = (block || 'List item').split('\n').map((l) => (/^\s*[-*] /.test(l) ? l : '- ' + l)).join('\n');
      ta.setSelectionRange(lineStart, end);
      insertText(ta, listed, lineStart + listed.length, lineStart + listed.length);
    }
  }

  function setView(view) {
    const ta = f.body();
    const preview = $('#md-preview');
    const on = view === 'preview';
    $$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === view));
    $$('.md-tools button').forEach((b) => { b.disabled = on; });
    if (on) {
      preview.style.minHeight = ta.offsetHeight + 'px';
      preview.innerHTML = ta.value.trim() ? md.render(ta.value) : '<p class="muted">Nothing to preview yet.</p>';
    }
    preview.hidden = !on;
    ta.hidden = on;
    if (!on) ta.focus();
  }

  /* ---------------------------------------------------------------- languages & tags */

  function renderLangs() {
    $$('#lang-options [data-lang]').forEach((b) => b.setAttribute('aria-pressed', langs.includes(b.dataset.lang)));
  }

  function toggleLang(id) {
    if (langs.includes(id)) langs = langs.filter((l) => l !== id);
    else if (langs.length >= LIMITS.langs) {
      setError('lang-error', null, 'You can pick up to ' + LIMITS.langs + ' languages. Remove one first.');
      return;
    } else langs = langs.concat(id);
    setError('lang-error', null, '');
    renderLangs();
    changed();
  }

  function normalizeTag(raw) {
    return util.normalize(raw).trim().replace(/^#/, '').replace(/[\s_]+/g, '-').replace(/[^a-z0-9+#.-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, LIMITS.tag);
  }

  function renderTags() {
    $('#tag-chips').innerHTML = tags.map((t) =>
      '<span class="chip">#' + esc(t) + '<button type="button" class="chip-remove" data-remove-tag="' + esc(t) + '" aria-label="Remove tag ' + esc(t) + '">' + icon('x') + '</button></span>'
    ).join('');
    f.tag().placeholder = tags.length ? '' : 'e.g. recursion';
  }

  function addTags(raw) {
    const parts = String(raw).split(/[,\n]/).map(normalizeTag).filter(Boolean);
    let msg = '';
    parts.forEach((t) => {
      if (tags.includes(t)) return;
      if (tags.length >= LIMITS.tags) { msg = 'You can add up to ' + LIMITS.tags + ' tags.'; return; }
      tags.push(t);
    });
    setError('tag-error', null, msg);
    renderTags();
    changed();
  }

  /* ---------------------------------------------------------------- challenge fields */

  function fnNames() {
    const raw = f.fn().value.trim();
    if (!raw) return null;
    const python = util.camelToSnake(raw);
    const javascript = util.snakeToCamel(raw.replace(/^_+/, ''));
    return { python, javascript };
  }

  function fnError() {
    const raw = f.fn().value.trim();
    if (!raw) return 'Give the function a name, e.g. is_balanced.';
    if (!util.isIdentifier(raw)) return 'Use only letters, numbers and underscores, and don’t start with a number.';
    const n = fnNames();
    if (RESERVED.has(n.python) || RESERVED.has(n.javascript)) return '“' + raw + '” is a reserved word in Python or JavaScript. Pick another name.';
    return '';
  }

  function paramList() {
    return f.params().value.split(',').map((p) => p.trim()).filter(Boolean);
  }

  function paramsError() {
    const list = paramList();
    const bad = list.find((p) => !util.isIdentifier(p) || RESERVED.has(p.toLowerCase()));
    if (bad) return '“' + bad + '” isn’t a valid parameter name.';
    if (new Set(list).size !== list.length) return 'Each parameter needs a different name.';
    return '';
  }

  function updateFnNames() {
    const n = fnNames();
    const err = f.fn().value.trim() ? fnError() : '';
    $('#fn-names').innerHTML = n && !err
      ? 'Solvers write <code>' + esc(n.python) + '(' + esc(paramList().map(util.camelToSnake).join(', ')) + ')</code> in Python and <code>' + esc(n.javascript) + '(' + esc(paramList().map(util.snakeToCamel).join(', ')) + ')</code> in JavaScript.'
      : 'Write it in either style (<code>is_balanced</code> or <code>isBalanced</code>); the other language’s name is created for you.';
    if (verifyEditor && !verifyTouched) verifyEditor.setValue(starterFor(verifyLang));
  }

  /** Accept Python-style literals too: 'single quotes', True / False / None. */
  function toJson(text) {
    let out = '';
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        let content = '';
        while (j < text.length && text[j] !== ch) {
          if (text[j] === '\\' && j + 1 < text.length) { content += text[j] + text[j + 1]; j += 2; continue; }
          content += text[j];
          j++;
        }
        if (j >= text.length) throw new Error('unterminated string');
        if (ch === '"') out += '"' + content + '"';
        else out += JSON.stringify(content.replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
        i = j + 1;
        continue;
      }
      const word = /^[A-Za-z_]+/.exec(text.slice(i));
      if (word) {
        out += word[0] === 'True' ? 'true' : word[0] === 'False' ? 'false' : word[0] === 'None' ? 'null' : word[0];
        i += word[0].length;
        continue;
      }
      out += ch;
      i++;
    }
    return out;
  }

  function parseArgs(text) {
    const t = text.trim();
    if (!t) return { ok: true, value: [] };
    try { return { ok: true, value: JSON.parse('[' + toJson(t) + ']') }; } catch (e) { return { ok: false }; }
  }

  function parseValue(text) {
    const t = text.trim();
    if (!t) return { ok: false, empty: true };
    try { return { ok: true, value: JSON.parse(toJson(t)) }; } catch (e) { return { ok: false }; }
  }

  function testRowHtml(args, expected) {
    return '<div class="test-row" role="listitem">' +
      '<span class="num" aria-hidden="true"></span>' +
      '<input class="input args-input" autocomplete="off" spellcheck="false" value="' + esc(args || '') + '" placeholder=\'"()[]{}"\'>' +
      '<input class="input expected-input" autocomplete="off" spellcheck="false" value="' + esc(expected || '') + '" placeholder="true">' +
      '<button type="button" class="btn-icon sm" data-remove-test>' + icon('trash') + '</button>' +
      '</div>';
  }

  function renumberTests() {
    $$('#test-rows .test-row').forEach((row, idx) => {
      const n = idx + 1;
      $('.num', row).textContent = n;
      $('.args-input', row).setAttribute('aria-label', 'Test ' + n + ' arguments');
      $('.expected-input', row).setAttribute('aria-label', 'Test ' + n + ' expected result');
      $('[data-remove-test]', row).setAttribute('aria-label', 'Remove test ' + n);
    });
    $('#add-test').disabled = $$('#test-rows .test-row').length >= LIMITS.tests;
  }

  function addTestRow(args, expected, focus) {
    $('#test-rows').insertAdjacentHTML('beforeend', testRowHtml(args, expected));
    renumberTests();
    if (focus) $('#test-rows .test-row:last-child .args-input').focus();
  }

  function rawTests() {
    return $$('#test-rows .test-row').map((row) => ({ args: $('.args-input', row).value, expected: $('.expected-input', row).value }));
  }

  /** Returns { tests, errors } where errors point at the first broken input. */
  function collectTests() {
    const n = paramList().length;
    const tests = [];
    let error = null;
    $$('#test-rows .test-row').forEach((row, idx) => {
      const a = $('.args-input', row);
      const e = $('.expected-input', row);
      a.removeAttribute('aria-invalid');
      e.removeAttribute('aria-invalid');
      if (!a.value.trim() && !e.value.trim()) return; // ignore empty rows
      const args = parseArgs(a.value);
      const exp = parseValue(e.value);
      if (!args.ok) {
        a.setAttribute('aria-invalid', 'true');
        error = error || { input: a, msg: 'Test ' + (idx + 1) + ': the arguments aren’t valid. Put text in "quotes" and lists in [brackets].' };
        return;
      }
      if (args.value.length !== n) {
        a.setAttribute('aria-invalid', 'true');
        error = error || { input: a, msg: 'Test ' + (idx + 1) + ' has ' + util.plural(args.value.length, 'argument') + ', but the function takes ' + n + (n ? ' (' + paramList().join(', ') + ')' : '') + '.' };
        return;
      }
      if (!exp.ok) {
        e.setAttribute('aria-invalid', 'true');
        error = error || { input: e, msg: 'Test ' + (idx + 1) + ': ' + (exp.empty ? 'add the expected result.' : 'the expected result isn’t valid. Put text in "quotes".') };
        return;
      }
      tests.push({ args: args.value, expected: exp.value });
    });
    if (!error && !tests.length) error = { input: $('#test-rows .args-input'), msg: 'Add at least one test case.' };
    return { tests, error };
  }

  /* ---------------------------------------------------------------- verify with a reference solution */

  function starterFor(l) {
    const n = fnNames() || { python: 'solve', javascript: 'solve' };
    const ps = paramList();
    return l === 'python'
      ? 'def ' + n.python + '(' + ps.map(util.camelToSnake).join(', ') + '):\n    # Your reference solution\n    pass\n'
      : 'function ' + n.javascript + '(' + ps.map(util.snakeToCamel).join(', ') + ') {\n  // Your reference solution\n}\n';
  }

  function ensureVerifyEditor() {
    if (verifyEditor) return;
    verifyEditor = F.editor.create($('#verify-editor'), {
      value: starterFor(verifyLang),
      language: verifyLang,
      label: 'Reference solution in Python',
      minLines: 6,
      maxLines: 20,
      onRun: runVerify,
      onChange: (v) => { if (v !== starterFor(verifyLang)) verifyTouched = true; },
      onFocus: () => runner.warmUp(verifyLang),
    });
  }

  async function runVerify() {
    const fnErr = fnError();
    const pErr = paramsError();
    const { tests, error } = collectTests();
    const out = $('#verify-results');
    const status = $('#verify-status');
    if (fnErr || pErr || error) {
      status.className = 'run-status error';
      status.innerHTML = runner.statusHtml({ icon: 'alert-circle', text: 'Fix the setup first' });
      out.innerHTML = '<p class="notice danger">' + icon('alert-circle') + '<span>' + esc(fnErr || pErr || error.msg) + '</span></p>';
      return;
    }
    const btn = $('#verify-run');
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    const l = verifyLang;
    const fn = fnNames()[l];
    const result = await runner.run({
      language: l, code: verifyEditor.getValue(), fn, tests,
      onStatus: (phase) => { status.className = 'run-status'; status.innerHTML = runner.loadingHtml(phase, l); },
    });
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    const s = runner.testsStatus(result, tests.length);
    status.className = 'run-status ' + s.cls;
    status.innerHTML = runner.statusHtml(s);
    out.innerHTML = runner.testsHtml(result, { fn, tests, lang: l }) +
      (result.allPassed ? '' : '<p class="hint">If your solution is right, check the expected results of the failing tests.</p>');
  }

  function switchVerifyLang(l) {
    if (l === verifyLang) return;
    verifyLang = l;
    $$('[data-verify-lang]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.verifyLang === l));
    verifyTouched = false;
    verifyEditor.setLanguage(l, 'Reference solution in ' + (l === 'python' ? 'Python' : 'JavaScript'));
    verifyEditor.setValue(starterFor(l));
    $('#verify-results').innerHTML = '';
    $('#verify-status').innerHTML = '';
    runner.warmUp(l);
  }

  /* ======================================================================
   * Draft
   * ==================================================================== */

  function snapshot() {
    return {
      category: category(),
      title: f.title().value,
      body: f.body().value,
      languages: langs.slice(),
      tags: tags.slice(),
      challenge: { difficulty, fn: f.fn().value, params: f.params().value, tests: rawTests() },
    };
  }

  function isEmpty(s) {
    return !s.title.trim() && !s.body.trim() && !s.tags.length && !s.languages.length &&
      !s.challenge.fn.trim() && s.challenge.tests.every((t) => !t.args.trim() && !t.expected.trim());
  }

  function saveDraftNow() {
    // `dirty` is cleared on publish, so a late timer can't re-create the draft.
    if (mode !== 'new' || !dirty || !$('#post-form')) return;
    const s = snapshot();
    if (isEmpty(s)) {
      store.remove('postDraft');
      $('#draft-status').textContent = '';
      return;
    }
    s.savedAt = Date.now();
    const ok = store.set('postDraft', s);
    $('#draft-status').innerHTML = ok ? icon('check') + 'Draft saved' : '';
  }
  const saveDraft = util.debounce(saveDraftNow, 500);
  window.addEventListener('pagehide', () => { if (dirty) saveDraftNow(); });

  function changed() {
    dirty = true;
    saveDraft();
    revalidate();
  }

  function fill(data) {
    const radio = data.category && $('input[name="category"][value="' + data.category + '"]');
    $$('input[name="category"]').forEach((r) => { r.checked = false; });
    if (radio) radio.checked = true;
    f.title().value = data.title || '';
    f.body().value = data.body || '';
    langs = (data.languages || []).filter((l) => taxonomy.language(l)).slice(0, LIMITS.langs);
    tags = (data.tags || []).map(normalizeTag).filter(Boolean).slice(0, LIMITS.tags);
    const ch = data.challenge || {};
    difficulty = taxonomy.difficulty[ch.difficulty] ? ch.difficulty : 'easy';
    $$('[data-diff]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.diff === difficulty));
    f.fn().value = ch.fn || '';
    f.params().value = ch.params || '';
    $('#test-rows').innerHTML = '';
    const rows = ch.tests && ch.tests.length ? ch.tests : [{ args: '', expected: '' }, { args: '', expected: '' }, { args: '', expected: '' }];
    rows.forEach((t) => addTestRow(t.args, t.expected, false));
    renderLangs();
    renderTags();
    updateCounters();
    updateFnNames();
    onCategoryChange();
  }

  /** Turn a stored post back into form values (for editing). */
  function fromPost(p) {
    const ch = p.challenge;
    const fmt = (v) => JSON.stringify(v);
    return {
      category: p.category,
      title: p.title,
      body: p.body,
      languages: p.languages,
      tags: p.tags,
      challenge: ch ? {
        difficulty: ch.difficulty,
        fn: ch.fn.python,
        params: (ch.params || []).join(', '),
        tests: ch.tests.map((t) => ({ args: t.args.map(fmt).join(', '), expected: fmt(t.expected) })),
      } : null,
    };
  }

  /* ======================================================================
   * Validation & publishing
   * ==================================================================== */

  /* The jQuery Validation Plugin checks the category, title and body, and for a
     challenge its function name and parameters (rules in setUpValidation). The test
     rows are checked by collectTests, because each row is a pair of inputs. */
  let validator = null;

  function setUpValidation() {
    const isChallenge = () => category() === 'challenge';
    jQuery.validator.addMethod('functionName', () => !fnError(), () => fnError());
    jQuery.validator.addMethod('parameterList', () => !paramsError(), () => paramsError());
    validator = F.validation.validate(f.form(), {
      // Problems show when someone tries to publish (publish → validate), then update as
      // they type, so nothing turns red while the form is first being filled in.
      onsubmit: false,
      onfocusout: false,
      rules: {
        category: { required: true },
        title: { required: true, normalizer: F.validation.trim, minlength: LIMITS.titleMin },
        body: { required: true, normalizer: F.validation.trim, minlength: LIMITS.bodyMin },
        fn: { functionName: { depends: isChallenge } },
        params: { parameterList: { depends: isChallenge } },
      },
      messages: {
        category: 'Choose a category.',
        title: { required: 'Add a title.', minlength: 'Make the title a little more specific (at least ' + LIMITS.titleMin + ' characters).' },
        body: { required: 'Add some details in the body.', minlength: 'Add a bit more detail (at least ' + LIMITS.bodyMin + ' characters).' },
      },
      fields: {
        category: { message: '#cat-error' },
        title: { message: '#title-error' },
        body: { message: '#body-error', onCheck: (el, msg) => $('#md-editor').classList.toggle('invalid', !!msg) },
        fn: { message: '#fn-error' },
        params: { message: '#params-error' },
      },
    });
  }

  function validate() {
    validator.form(); // checks every rule and shows each field's message
    const problems = validator.errorList.map((e) => ({ input: e.element, msg: e.message }));

    let challenge = null;
    if (category() === 'challenge') {
      const { tests, error } = collectTests();
      setError('tests-error', null, error ? error.msg : '');
      if (error) problems.push({ input: error.input, msg: error.msg });
      if (!fnError() && !paramsError() && !error) {
        challenge = { difficulty, params: paramList(), fn: fnNames(), tests };
      }
    }
    return { problems, challenge };
  }

  function renderSummary(problems) {
    const box = $('#form-errors');
    const key = problems.map((p) => p.msg).join('\n');
    if (box.dataset.key === key) return; // unchanged: don't make screen readers repeat it
    box.dataset.key = key;
    box.hidden = !problems.length;
    box.innerHTML = problems.length
      ? icon('alert-circle') + '<span><strong>' + (problems.length === 1 ? 'One thing needs fixing' : problems.length + ' things need fixing') + ' before you can publish:</strong> ' +
        problems.map((p) => esc(p.msg)).join(' ') + '</span>'
      : '';
  }

  function showProblems(problems) {
    renderSummary(problems);
    if (!problems.length) return;
    attempted = true;
    const first = problems[0].input;
    if (first) {
      if (first === f.body() && first.hidden) setView('write');
      first.focus();
      first.scrollIntoView({ block: 'center' });
    }
  }

  function publish() {
    const { problems, challenge } = validate();
    showProblems(problems);
    if (problems.length) return;

    let languages = langs.slice();
    if (category() === 'challenge' && !languages.length) languages = ['python', 'javascript'];
    const data = {
      category: category(),
      title: f.title().value,
      body: f.body().value,
      languages,
      tags: tags.slice(),
      challenge: category() === 'challenge' ? challenge : null,
    };

    ui.requireAuth('post', () => {
      const btn = $('#publish-btn');
      btn.setAttribute('aria-busy', 'true');
      let id;
      if (mode === 'edit') {
        const updated = db.updatePost(editId, data);
        if (!updated) {
          btn.removeAttribute('aria-busy');
          ui.toast('Couldn’t save your changes. Make sure you’re logged in as the author.', { type: 'error' });
          return;
        }
        id = editId;
        ui.flash('Your changes were saved.', 'success');
      } else {
        id = db.createPost(data).id;
        store.remove('postDraft');
        ui.flash(category() === 'help' ? 'Your question is live. You’ll see answers here.' : 'Your post is live!', 'success');
      }
      dirty = false;
      location.href = 'post.html?id=' + encodeURIComponent(id);
    });
  }

  /* ======================================================================
   * Right sidebar
   * ==================================================================== */

  function renderAside() {
    const cat = category();
    const tips = {
      help: ['Say what you are trying to do, not only what is broken.', 'Paste the smallest piece of code that shows the problem, in a code block.', 'Include the full error message.', 'Say what you already tried.'],
      challenge: ['State exactly what the function receives and returns.', 'Show two or three examples in the body.', 'Include edge cases in the tests: empty input, one element, duplicates.', 'Run your tests with a reference solution before publishing.'],
      idea: ['Explain the problem your idea solves and who it helps.', 'Say what kind of feedback you want.', 'Mention the tech you plan to use.'],
      project: ['Link to the code or a demo.', 'Explain what it does and what you learned.', 'Say what feedback or help you are looking for.'],
      discussion: ['Ask a clear, open question.', 'Share your own view and why.', 'Keep it respectful: there is rarely one right answer.'],
      resource: ['Link the resource and say who it is for.', 'Explain why it helped you.', 'Say whether it is free.'],
    }[cat] || ['Pick a category first. Each one has its own tips.', 'Use a specific title.', 'Add languages and tags so people can find your post.'];
    const cats = taxonomy.category(cat);
    aside.innerHTML =
      '<section class="card card-pad tips" aria-labelledby="tips-title">' +
        '<h2 class="card-title" id="tips-title">' + icon('cat-idea') + (cats ? 'Tips for a great ' + esc(cats.label.toLowerCase()) + ' post' : 'Writing a great post') + '</h2>' +
        '<ol>' + tips.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ol>' +
      '</section>' +
      '<section class="card card-pad tips" aria-labelledby="md-title">' +
        '<h2 class="card-title" id="md-title">' + icon('file-code') + 'Formatting</h2>' +
        '<ul class="md-help">' +
          '<li><code>**bold**</code> → <strong>bold</strong></li>' +
          '<li><code>_italic_</code> → <em>italic</em></li>' +
          '<li><code>`code`</code> → inline code</li>' +
          '<li><code>~~~python</code> … <code>~~~</code> → code block</li>' +
          '<li><code>[text](https://…)</code> → link</li>' +
          '<li><code>- item</code> → bulleted list</li>' +
        '</ul>' +
      '</section>' +
      '<p class="muted" style="font-size:13px;padding:0 4px">Please follow the <a href="guidelines.html">community guidelines</a>. Never post passwords, API keys or harmful code.</p>';
  }

  /* ======================================================================
   * Events
   * ==================================================================== */

  function bind() {
    const form = f.form();
    setUpValidation();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      publish();
    });

    form.addEventListener('change', (e) => {
      if (e.target.name === 'category') {
        onCategoryChange();
        changed();
      }
    });

    form.addEventListener('input', (e) => {
      const t = e.target;
      // Fields with a problem are re-checked as you type by the Validation Plugin.
      if (t === f.title()) {
        updateCounters();
        findSimilar();
      } else if (t === f.body()) {
        updateCounters();
      } else if (t === f.fn() || t === f.params()) {
        updateFnNames();
      } else if (t.closest('.test-row')) {
        t.removeAttribute('aria-invalid');
      }
      if (t !== f.tag()) changed();
    });

    form.addEventListener('click', (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      const md0 = t.closest('[data-md]');
      if (md0) { format(md0.dataset.md); return; }
      const view = t.closest('[data-view]');
      if (view) { setView(view.dataset.view); return; }
      const lang = t.closest('#lang-options [data-lang]');
      if (lang) { toggleLang(lang.dataset.lang); return; }
      const rmTag = t.closest('[data-remove-tag]');
      if (rmTag) {
        tags = tags.filter((x) => x !== rmTag.dataset.removeTag);
        renderTags();
        setError('tag-error', null, '');
        f.tag().focus();
        changed();
        return;
      }
      if (t.closest('#tag-input') && !t.closest('button')) { f.tag().focus(); return; }
      const diff = t.closest('[data-diff]');
      if (diff) {
        difficulty = diff.dataset.diff;
        $$('[data-diff]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.diff === difficulty));
        changed();
        return;
      }
      if (t.closest('#add-test')) { addTestRow('', '', true); changed(); return; }
      const rmTest = t.closest('[data-remove-test]');
      if (rmTest) {
        const row = rmTest.closest('.test-row');
        const next = row.nextElementSibling || row.previousElementSibling;
        row.remove();
        if (!$$('#test-rows .test-row').length) addTestRow('', '', false);
        renumberTests();
        const focusTarget = next ? $('.args-input', next) : $('#add-test');
        focusTarget.focus();
        changed();
        return;
      }
      const vl = t.closest('[data-verify-lang]');
      if (vl) { switchVerifyLang(vl.dataset.verifyLang); return; }
      if (t.closest('#verify-run')) runVerify();
    });

    // Tab indents and Enter continues lists, like a code editor.
    F.editor.markdownKeys(f.body());

    // Keyboard shortcuts in the body editor.
    f.body().addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i' || k === 'k') {
        e.preventDefault();
        format(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'link');
      } else if (k === 'enter') {
        e.preventDefault();
        publish();
      }
    });

    // Tags: Enter or comma adds, Backspace on an empty input removes the last one.
    const tagInput = f.tag();
    tagInput.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ',') && !e.isComposing) {
        e.preventDefault();
        if (tagInput.value.trim()) {
          addTags(tagInput.value);
          tagInput.value = '';
        }
      } else if (e.key === 'Backspace' && !tagInput.value && tags.length) {
        tags.pop();
        renderTags();
        changed();
      }
    });
    tagInput.addEventListener('input', () => {
      // Picking a suggestion from the list, or pasting "a, b", adds tags right away.
      if (/,/.test(tagInput.value)) {
        addTags(tagInput.value);
        tagInput.value = '';
      }
    });
    tagInput.addEventListener('change', () => {
      if (tagInput.value.trim()) {
        addTags(tagInput.value);
        tagInput.value = '';
      }
    });

    // Warn before leaving with unsaved edits (new posts are saved as drafts instead).
    window.addEventListener('beforeunload', (e) => {
      if (mode === 'edit' && dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    $('#cancel-btn').addEventListener('click', async (e) => {
      if (mode === 'edit' && dirty) {
        e.preventDefault();
        const ok = await ui.confirm({ title: 'Discard your changes?', text: 'Your edits to this post will be lost.', confirmLabel: 'Discard changes', danger: true });
        if (ok) {
          dirty = false;
          location.href = 'post.html?id=' + encodeURIComponent(editId);
        }
      }
    });
  }

  function showDraftNotice(draft) {
    const box = $('#draft-notice');
    box.hidden = false;
    box.innerHTML = icon('info') + '<span>We restored the draft you started ' + esc(util.timeAgo(draft.savedAt)) + '. ' +
      '<button type="button" class="link-btn" id="discard-draft">Discard it and start over</button></span>';
    $('#discard-draft').addEventListener('click', async () => {
      const ok = await ui.confirm({ title: 'Discard this draft?', text: 'Everything you wrote will be deleted.', confirmLabel: 'Discard draft', danger: true });
      if (!ok) return;
      store.remove('postDraft');
      verifyTouched = false;
      fill({ category: params.get('cat') || '' });
      box.hidden = true;
      $('#draft-status').textContent = '';
      $('#similar').hidden = true;
      f.title().focus();
      ui.toast('Draft discarded', { type: 'info' });
    });
  }

  /* ======================================================================
   * Start
   * ==================================================================== */

  function start() {
    if (!editGuard()) return;
    aside.hidden = false;
    renderForm();
    bind();
    // "Ask about this code" in the sandbox hands over a post to start from.
    let prefill = null;
    try {
      prefill = JSON.parse(sessionStorage.getItem('findit.prefill') || 'null');
      sessionStorage.removeItem('findit.prefill');
    } catch (e) { prefill = null; }

    if (mode === 'edit') {
      fill(fromPost(editing));
    } else if (prefill && prefill.body) {
      const draft = store.get('postDraft', null);
      const base = draft && !isEmpty(Object.assign({ challenge: { fn: '', tests: [] }, languages: [], tags: [], title: '', body: '' }, draft)) ? draft : null;
      fill(Object.assign({}, base || { category: prefill.category || 'help' }, {
        body: base && base.body ? base.body.replace(/\s+$/, '') + '\n\n' + prefill.body : prefill.body,
        languages: Array.from(new Set(((base && base.languages) || []).concat(prefill.languages || []))),
      }));
      const box = $('#draft-notice');
      box.hidden = false;
      box.innerHTML = icon('info') + '<span>' + (base ? 'Your sandbox code was added to the end of the draft you started.' : 'Your sandbox code is in the post below.') +
        ' Add a title and say what you expected to happen and what happened instead.</span>';
      dirty = true;
      saveDraftNow();
      f.title().focus();
      return;
    } else {
      const draft = store.get('postDraft', null);
      if (draft && !isEmpty(Object.assign({ challenge: { fn: '', tests: [] }, languages: [], tags: [], title: '', body: '' }, draft))) {
        fill(draft);
        showDraftNotice(draft);
      } else {
        let cat = params.get('cat') || '';
        if (cat === 'problem' || cat === 'question') cat = 'help';
        fill({ category: taxonomy.category(cat) ? cat : '', title: (params.get('title') || '').slice(0, LIMITS.title) });
        if (f.title().value) findSimilar();
      }
    }
    dirty = false;
  }

  start();

  events.on('auth', () => {
    const notice = $('#login-notice');
    if (notice) notice.hidden = !!auth.current() || mode === 'edit';
    if (mode === 'edit' && !$('#post-form')) start();
  });
})();
