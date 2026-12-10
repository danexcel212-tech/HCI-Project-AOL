/*
 * Post page: the post, its challenge (if any) and the comment threads.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, db, taxonomy, auth, events, store, ui, md, runner } = F;
  const { $, $$, icon } = ui;
  const esc = util.esc;

  const root = $('#post-root');
  const aside = $('#post-aside');
  const postId = new URLSearchParams(location.search).get('id') || '';
  const MAX_COMMENT = 5000;
  const LANG_LABEL = { python: 'Python', javascript: 'JavaScript' };

  let post = db.post(postId);
  let commentSort = store.get('commentSort', 'best');
  const revealed = new Set(); // solution comments the visitor chose to reveal
  const collapsed = new Set(); // threads the visitor collapsed
  const shownBlocked = new Set(); // comments by blocked members the visitor chose to see
  let showBlockedPost = false; // the post itself is by someone the visitor blocked

  md.enhance($('#main'));

  if (!post) {
    renderNotFound();
    return;
  }
  renderSkeleton();

  /** The post's author is blocked and the visitor hasn't asked to see it anyway. */
  function gated() {
    return !showBlockedPost && db.isBlocked(post.author);
  }

  /* ======================================================================
   * Helpers
   * ==================================================================== */

  function me() {
    return auth.current();
  }

  /** Re-render part of the page without losing the visitor's keyboard focus. */
  function keepFocus(container, fn) {
    const active = document.activeElement;
    let selector = null;
    if (active && container.contains(active)) {
      if (active.id) selector = '#' + CSS.escape(active.id);
      else if (active.dataset.more) selector = '[data-more="' + active.dataset.more + '"][data-id="' + CSS.escape(active.dataset.id) + '"]';
      else if (active.dataset.act) selector = '[data-act="' + active.dataset.act + '"]' + (active.dataset.id ? '[data-id="' + CSS.escape(active.dataset.id) + '"]' : '');
      else if (active.classList.contains('vote-btn')) {
        const v = active.closest('.vote');
        selector = '.vote[data-vote-id="' + CSS.escape(v.dataset.voteId) + '"] .vote-btn.' + (active.classList.contains('up') ? 'up' : 'down');
      }
    }
    fn();
    if (selector) {
      const el = container.querySelector(selector);
      if (el) el.focus({ preventScroll: true });
    }
  }

  function errorHtml(msg) {
    return icon('alert-circle') + '<span>' + esc(msg) + '</span>';
  }

  /* ======================================================================
   * Not found
   * ==================================================================== */

  function renderNotFound() {
    const removed = db.removal('p', postId);
    const crumb = '<nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">' + icon('arrow-left') + 'All posts</a></nav>';
    aside.hidden = true;
    if (removed) {
      // Removed by a moderator: say so, and let staff put it back.
      const reason = taxonomy.reason(removed.reason);
      const staff = db.isStaff();
      document.title = 'Post removed · Findit';
      root.innerHTML = crumb + '<h1 class="sr-only">Post removed</h1>' +
        ui.emptyState({
          iconName: 'shield',
          title: 'This post was removed by a moderator',
          text: 'It broke the community guidelines' + (reason ? ' (' + esc(reason.label.toLowerCase()) + ')' : '') + '. ' +
            (staff ? 'Only you and other moderators can bring it back.' : 'If it’s yours and you think this is a mistake, <a href="help.html#contact">contact us</a>.'),
          actions: (staff ? '<button type="button" class="btn btn-primary" data-restore-post>' + icon('reset') + 'Restore post</button><a class="btn btn-secondary" href="admin.html?tab=reports&amp;view=closed">Open the admin panel</a>' : '') +
            '<a class="btn ' + (staff ? 'btn-ghost' : 'btn-primary') + '" href="index.html">Go to the home page</a>',
        });
      const btn = $('[data-restore-post]', root);
      if (btn) btn.addEventListener('click', () => {
        const res = db.restoreContent('p', postId);
        if (res.ok) {
          ui.flash('Post restored.', 'success');
          location.reload();
        } else ui.toast(res.error, { type: 'error' });
      });
      return;
    }
    document.title = 'Post not found · Findit';
    root.innerHTML = crumb +
      '<h1 class="sr-only">Post not found</h1>' +
      ui.emptyState({
        iconName: 'search',
        title: 'This post doesn’t exist',
        text: 'It may have been deleted, or the link may be incomplete. Try searching for it instead.',
        actions: '<a class="btn btn-primary" href="index.html">Go to the home page</a><a class="btn btn-secondary" href="submit.html">' + icon('plus') + 'Create a post</a>',
      });
  }

  /* ======================================================================
   * Article
   * ==================================================================== */

  function renderSkeleton() {
    root.innerHTML =
      '<div id="article-slot"></div>' +
      (post.challenge ? '<section class="card challenge-panel" id="challenge" aria-labelledby="challenge-title"></section>' : '') +
      '<section id="comments" aria-labelledby="comments-title">' +
        '<div class="section-head"><h2 class="section-title" id="comments-title" tabindex="-1"></h2>' +
          '<div><label class="sr-only" for="comment-sort">Sort comments</label>' +
          '<select class="select sort-select" id="comment-sort">' +
            '<option value="best">Best first</option><option value="new">Newest first</option><option value="old">Oldest first</option>' +
          '</select></div></div>' +
        '<div id="composer-slot"></div>' +
        '<div class="comment-list" id="comment-list"></div>' +
      '</section>';
    $('#comment-sort').value = commentSort;
    $('#comment-sort').addEventListener('change', (e) => {
      commentSort = e.target.value;
      store.set('commentSort', commentSort);
      renderComments();
    });
  }

  /** What the article's markup depends on besides the post: blocked, pinned, the author's staff role. */
  let shownArticleKey = '';
  function articleKey() {
    return [gated(), db.site().pinned === postId, db.staffRole(post.author) || ''].join('|');
  }

  function renderArticle() {
    post = db.post(postId);
    shownArticleKey = articleKey();
    const cat = taxonomy.category(post.category);
    const author = db.user(post.author);
    const crumb = '<nav class="breadcrumb" aria-label="Breadcrumb">' +
        '<a href="index.html">' + icon('arrow-left') + 'All posts</a><span aria-hidden="true">/</span>' +
        '<a href="index.html?cat=' + cat.id + '">' + esc(cat.label) + '</a>' +
      '</nav>';

    const isGated = gated();
    $$('#challenge, #comments').forEach((el) => { el.hidden = isGated; });
    aside.hidden = isGated;
    if (isGated) {
      document.title = 'Post from a blocked member · Findit';
      $('#article-slot').innerHTML = crumb + '<h1 class="sr-only">Post from a blocked member</h1>' +
        ui.emptyState({
          iconName: 'ban',
          title: 'This post is from @' + post.author + ', who you blocked',
          text: 'You don’t see posts and comments from members you blocked. You can still read this one if you want to.',
          actions: '<button type="button" class="btn btn-secondary" data-gate="show">' + icon('eye') + 'Show the post</button>' +
            '<button type="button" class="btn btn-ghost" data-gate="unblock">Unblock @' + esc(post.author) + '</button>',
        });
      return;
    }
    document.title = post.title + ' · Findit';

    const pills = [ui.catPill(post.category)]
      .concat(post.challenge ? [ui.diffPill(post.challenge.difficulty)] : [])
      .concat(db.site().pinned === post.id ? ['<span class="pill pill-pin">' + icon('pin') + 'Pinned</span>'] : [])
      .concat((post.languages || []).map((l) => ui.langPill(l)))
      .concat((post.tags || []).map((t) => ui.tagPill(t)))
      .join('');

    $('#article-slot').innerHTML =
      crumb +
      '<article class="card post-full" aria-labelledby="post-title">' +
        '<header class="post-full-head">' +
          '<div class="post-meta">' +
            '<a class="author-link" href="user.html?u=' + encodeURIComponent(post.author) + '">' + ui.avatar(post.author) + esc(post.author) + '</a>' +
            ui.roleBadge(author && author.role) + ui.staffBadge(post.author) +
            '<span class="dot-sep">' + ui.timeHtml(post.createdAt) + '</span>' +
            (post.editedAt ? '<span class="dot-sep edited" title="' + esc(util.fullDate(post.editedAt)) + '">edited</span>' : '') +
          '</div>' +
          '<h1 id="post-title">' + esc(post.title) + '</h1>' +
          '<div class="pill-row">' + pills + '</div>' +
        '</header>' +
        '<div class="post-body prose">' + md.render(post.body) + '</div>' +
        '<div class="post-actions">' +
          ui.voteHtml('p', post.id, post.score, post.author, { horizontal: true }) +
          '<a class="btn btn-ghost btn-sm" href="#comments" id="jump-comments">' + icon('message') + '<span class="jump-count"></span></a>' +
          '<button type="button" class="btn btn-ghost btn-sm" id="save-btn" aria-pressed="false"></button>' +
          '<button type="button" class="btn btn-ghost btn-sm" id="share-btn" aria-label="Copy link to this post">' + icon('link') + '<span class="btn-label">Copy link</span></button>' +
          '<span class="spacer"></span>' +
          '<span id="owner-tools" class="code-actions"></span>' +
          '<span id="more-tools"></span>' +
        '</div>' +
      '</article>';
    updateArticleState();
  }

  /** The parts of the article that depend on who is logged in. */
  function updateArticleState() {
    post = db.post(postId);
    if (!$('#save-btn')) return; // gated: the article isn't shown
    ui.syncVoteControls('p', post.id);
    const saved = db.isSaved(post.id);
    const save = $('#save-btn');
    save.setAttribute('aria-pressed', saved);
    save.classList.toggle('is-active', saved);
    save.innerHTML = icon(saved ? 'bookmark-filled' : 'bookmark') + (saved ? 'Saved' : 'Save');
    const n = post.commentCount;
    // Phones show just the number (the label is hidden there), so the link carries the full name.
    $('#jump-comments .jump-count').innerHTML = n + '<span class="btn-label"> ' + (n === 1 ? 'comment' : 'comments') + '</span>';
    $('#jump-comments').setAttribute('aria-label', util.plural(n, 'comment') + ', jump to the discussion');
    $('#owner-tools').innerHTML = db.canEditPost(post)
      ? '<a class="btn btn-ghost btn-sm" href="submit.html?edit=' + encodeURIComponent(post.id) + '">' + icon('edit') + 'Edit</a>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="delete-post">' + icon('trash') + 'Delete</button>'
      : '';
    keepFocus($('#more-tools'), () => {
      $('#more-tools').innerHTML = F.mod.moreButton('p', post.id, post.author, 'More actions for this post');
    });
  }

  /* Staff removing the post they're reading: the page becomes the "removed" notice. */
  const afterPostRemoved = () => {
    ui.flash('Post removed. You can restore it from this page or the admin panel.', 'success');
    location.reload();
  };

  root.addEventListener('click', async (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;

    const more = t.closest('[data-more]');
    if (more) {
      F.mod.openMoreMenu(more, { refresh, afterRemove: more.dataset.more === 'p' ? afterPostRemoved : refresh });
      return;
    }

    const gate = t.closest('[data-gate]');
    if (gate) {
      if (gate.dataset.gate === 'show') {
        showBlockedPost = true;
        refresh();
        const h = $('#post-title');
        if (h) { h.tabIndex = -1; h.focus(); }
      } else {
        F.mod.toggleBlock(post.author);
      }
      return;
    }

    if (t.closest('#save-btn')) {
      ui.requireAuth('save', () => {
        const saved = db.toggleSave(post.id);
        updateArticleState();
        ui.toast(saved ? 'Saved. You’ll find it under Saved posts.' : 'Removed from your saved posts.', {
          type: saved ? 'success' : 'info',
          action: saved ? null : { label: 'Undo', onClick: () => { db.toggleSave(post.id); updateArticleState(); } },
        });
      });
      return;
    }

    if (t.closest('#share-btn')) {
      const url = location.href.split('#')[0];
      const ok = await md.copyText(url);
      ui.toast(ok ? 'Link copied to clipboard' : 'Couldn’t copy the link. Copy it from the address bar instead.', { type: ok ? 'success' : 'error' });
      return;
    }

    if (t.closest('[data-act="delete-post"]')) {
      const ok = await ui.confirm({
        title: 'Delete this post?',
        text: 'The post and all of its comments will be removed. This can’t be undone.',
        confirmLabel: 'Delete post',
        danger: true,
      });
      if (ok && db.deletePost(post.id)) {
        ui.flash('Your post was deleted.', 'info');
        location.href = 'index.html';
      }
    }
  });

  /* ======================================================================
   * Challenge
   * ==================================================================== */

  const challenge = (function () {
    if (!post.challenge) return null;
    const ch = post.challenge;
    const langs = ['python', 'javascript'].filter((l) => ch.fn && ch.fn[l]);
    if (!langs.length) return null;
    let lang = store.get('challengeLang', 'python');
    if (!langs.includes(lang)) lang = langs[0];
    let editor = null;
    let busy = false;
    const points = (taxonomy.difficulty[ch.difficulty] || { points: 0 }).points;
    const params = (ch.params || []).join(', ');

    const starter = (l) => (l === 'python'
      ? 'def ' + ch.fn.python + '(' + params + '):\n    # Write your solution here.\n    pass\n'
      : 'function ' + ch.fn.javascript + '(' + params + ') {\n  // Write your solution here.\n}\n');

    let panel = null;
    const saveDraftNow = (l, code) => db.saveCodeDraft(post.id, l, code === starter(l) ? null : code);
    const saveDraftLater = util.debounce(saveDraftNow, 400);
    const flushDraft = () => { if (editor) saveDraftNow(lang, editor.getValue()); };
    window.addEventListener('pagehide', flushDraft);

    function build() {
      panel = $('#challenge');
      panel.innerHTML =
        '<div class="challenge-head">' +
          '<h2 id="challenge-title">' + icon('cat-challenge') + 'Solve this challenge</h2>' +
          '<div class="challenge-meta">' + ui.diffPill(ch.difficulty) +
            '<span class="stat" id="solve-count"></span>' +
            '<span class="stat">' + icon('award') + '+' + points + ' reputation</span></div>' +
        '</div>' +
        '<p class="notice success solved-banner" id="solved-banner" hidden>' + icon('check-circle') + '<span>You solved this challenge. Solutions in the comments are now visible.</span></p>' +
        '<div class="playground">' +
          '<div class="playground-bar">' +
            '<div class="seg" role="group" aria-label="Programming language">' +
              langs.map((l) => '<button type="button" data-ch-lang="' + l + '" aria-pressed="' + (l === lang) + '">' + LANG_LABEL[l] + '</button>').join('') +
            '</div>' +
            '<span class="spacer"></span>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-ch="reset">' + icon('reset') + 'Reset code</button>' +
          '</div>' +
          '<p class="challenge-sig" id="challenge-sig"></p>' +
          '<div id="challenge-editor"></div>' +
          '<div class="playground-bar">' +
            '<button type="button" class="btn btn-primary" data-ch="test">' + icon('play') + 'Run tests</button>' +
            '<button type="button" class="btn btn-secondary" data-ch="run">' + icon('terminal') + 'Run code</button>' +
            '<span class="playground-hint"><kbd>' + ui.modKey + '</kbd> + <kbd>Enter</kbd> runs the tests</span>' +
            '<span class="spacer"></span>' +
            '<span class="run-status" id="challenge-status" role="status"></span>' +
          '</div>' +
          '<div id="challenge-results" class="playground"></div>' +
        '</div>';

      editor = F.editor.create($('#challenge-editor'), {
        value: db.codeDraft(post.id, lang) || starter(lang),
        language: lang,
        label: 'Your ' + LANG_LABEL[lang] + ' solution',
        minLines: 8,
        maxLines: 26,
        onRun: runTests,
        onChange: (code) => saveDraftLater(lang, code),
        onFocus: () => runner.warmUp(lang),
      });
      updateSig();
      updateSolved();

      panel.addEventListener('click', onClick);
    }

    function updateSig() {
      const name = ch.fn[lang];
      $('#challenge-sig').innerHTML = 'Write a function <code>' + esc(name) + '(' + esc(params) + ')</code> that returns the answer. ' +
        'The tests call it with each input; anything you ' + (lang === 'python' ? '<code>print()</code>' : '<code>console.log()</code>') + ' is shown below.';
    }

    function updateSolved() {
      const solved = db.hasSolved(post.id);
      $('#solved-banner').hidden = !solved;
      const n = db.solveCount(post.id);
      $('#solve-count').innerHTML = icon('users') + n + ' solved';
    }

    function setBusy(on) {
      busy = on;
      $$('[data-ch="test"], [data-ch="run"]', panel).forEach((b) => {
        b.disabled = on;
        if (on) b.setAttribute('aria-busy', 'true');
        else b.removeAttribute('aria-busy');
      });
    }

    async function switchLang(next) {
      if (next === lang || busy) return;
      db.saveCodeDraft(post.id, lang, editor.getValue() === starter(lang) ? null : editor.getValue());
      lang = next;
      store.set('challengeLang', lang);
      $$('[data-ch-lang]', panel).forEach((b) => b.setAttribute('aria-pressed', b.dataset.chLang === lang));
      editor.setLanguage(lang, 'Your ' + LANG_LABEL[lang] + ' solution');
      editor.setValue(db.codeDraft(post.id, lang) || starter(lang));
      updateSig();
      $('#challenge-results').innerHTML = '';
      $('#challenge-status').innerHTML = '';
      runner.warmUp(lang);
    }

    async function onClick(e) {
      const t = e.target;
      if (!(t instanceof Element)) return;
      const langBtn = t.closest('[data-ch-lang]');
      if (langBtn) { switchLang(langBtn.dataset.chLang); return; }
      const act = t.closest('[data-ch]');
      if (!act) return;
      const what = act.dataset.ch;
      if (what === 'test') runTests();
      else if (what === 'run') runCode();
      else if (what === 'reset') {
        if (editor.getValue() === starter(lang)) { editor.focus(); return; }
        const ok = await ui.confirm({
          title: 'Reset your code?',
          text: 'Your ' + LANG_LABEL[lang] + ' code for this challenge will be replaced with the starter code.',
          confirmLabel: 'Reset code',
          danger: true,
        });
        if (ok) {
          editor.setValue(starter(lang));
          db.saveCodeDraft(post.id, lang, null);
          $('#challenge-results').innerHTML = '';
          $('#challenge-status').innerHTML = '';
          editor.focus();
        }
      } else if (what === 'save-solve') {
        ui.requireAuth('solve', () => recordSolve(act.dataset.lang));
      } else if (what === 'share') {
        shareSolution(act.dataset.lang);
      }
    }

    function statusLoading(phase) {
      $('#challenge-status').className = 'run-status';
      $('#challenge-status').innerHTML = runner.loadingHtml(phase, lang);
    }

    async function runCode() {
      if (busy) return;
      flushDraft();
      setBusy(true);
      const result = await runner.run({ language: lang, code: editor.getValue(), onStatus: statusLoading });
      setBusy(false);
      const s = runner.statusFor(result);
      $('#challenge-status').className = 'run-status ' + s.cls;
      $('#challenge-status').innerHTML = runner.statusHtml(s);
      $('#challenge-results').innerHTML = '<div class="console"><div class="console-title">' + icon('terminal') + 'Output</div>' + runner.consoleHtml(result) + '</div>';
    }

    async function runTests() {
      if (busy) return;
      flushDraft();
      setBusy(true);
      const usedLang = lang;
      const code = editor.getValue();
      const result = await runner.run({ language: usedLang, code, fn: ch.fn[usedLang], tests: ch.tests, onStatus: statusLoading });
      setBusy(false);
      renderResults(result, usedLang);
      if (result.allPassed) onAllPassed(usedLang);
    }

    function renderResults(result, l) {
      const s = runner.testsStatus(result, ch.tests.length);
      $('#challenge-status').className = 'run-status ' + s.cls;
      $('#challenge-status').innerHTML = runner.statusHtml(s);
      $('#challenge-results').innerHTML = runner.testsHtml(result, { fn: ch.fn[l], tests: ch.tests, lang: l });
    }

    function onAllPassed(l) {
      const out = $('#challenge-results');
      const user = me();
      const shareBtn = '<button type="button" class="btn btn-secondary btn-sm" data-ch="share" data-lang="' + l + '">' + icon('message') + 'Share your solution</button>';
      if (user && user.username === post.author) {
        out.insertAdjacentHTML('beforeend', '<p class="notice">' + icon('info') + '<span>Your own tests pass with this code. (Solving your own challenge doesn’t earn reputation.)</span></p>');
        return;
      }
      if (user && user.restriction) {
        out.insertAdjacentHTML('beforeend', '<p class="notice warning">' + icon('lock') + '<span>All tests pass, but your account is suspended, so this solve isn’t saved.</span></p>');
        return;
      }
      if (!user) {
        out.insertAdjacentHTML('beforeend',
          '<div class="notice success">' + icon('check-circle') + '<span>Nice work! Log in to save your progress and earn +' + points + ' reputation. ' +
          '<button type="button" class="link-btn" data-ch="save-solve" data-lang="' + l + '">Log in to save</button></span></div>');
        return;
      }
      recordSolve(l);
      out.insertAdjacentHTML('beforeend', '<div class="playground-bar">' + shareBtn + '<span class="playground-hint">Post your code as a hidden solution so others can compare once they solve it.</span></div>');
    }

    function recordSolve(l) {
      const first = db.recordSolve(post.id, l);
      updateSolved();
      if (first) {
        ui.toast('Challenge solved! +' + points + ' reputation', { type: 'success' });
        renderComments();
      }
    }

    function shareSolution(l) {
      const code = editor.getValue().replace(/\s+$/, '');
      const form = $('#composer-slot form');
      const ta = $('textarea', form);
      const block = 'My ' + LANG_LABEL[l] + ' solution:\n\n~~~' + l + '\n' + code + '\n~~~\n';
      ta.value = ta.value.trim() ? ta.value.replace(/\s+$/, '') + '\n\n' + block : block;
      const box = $('input[name="solution"]', form);
      if (box) box.checked = true;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.scrollIntoView({ block: 'center' });
      ta.focus();
    }

    return { build, updateSolved };
  })();

  /* ======================================================================
   * Comments
   * ==================================================================== */

  function composerHtml({ kind, parentId = '', commentId = '', value = '', solution = false }) {
    const uid = 'cmp-' + kind + '-' + (parentId || commentId || 'top');
    const placeholder = kind === 'reply' ? 'Write a reply…' : kind === 'edit' ? '' : (post.category === 'help' ? 'Write an answer or ask for details…' : 'Add a comment…');
    const submitLabel = kind === 'reply' ? 'Reply' : kind === 'edit' ? 'Save changes' : 'Post comment';
    const solutionBox = post.challenge && kind !== 'edit'
      ? '<label class="check-label"><input type="checkbox" name="solution"' + (solution ? ' checked' : '') + '> Contains a solution (hidden until people solve it)</label>'
      : '';
    return '<form class="composer' + (kind !== 'top' ? ' is-reply' : '') + '" data-composer="' + kind + '"' +
      (parentId ? ' data-parent="' + esc(parentId) + '"' : '') + (commentId ? ' data-id="' + esc(commentId) + '"' : '') + ' novalidate>' +
      '<label class="sr-only" for="' + uid + '">' + (kind === 'reply' ? 'Your reply' : kind === 'edit' ? 'Edit your comment' : 'Your comment') + '</label>' +
      '<textarea id="' + uid + '" rows="' + (kind === 'top' ? 4 : 3) + '" maxlength="' + MAX_COMMENT + '" placeholder="' + esc(placeholder) + '">' + esc(value) + '</textarea>' +
      '<div class="composer-preview prose compact" hidden></div>' +
      '<p class="error-text" role="alert"></p>' +
      '<div class="composer-foot">' +
        '<span class="hint">' + icon('info') + '<span>Markdown and <code>~~~</code> code blocks work · <kbd>Tab</kbd> indents · <kbd>' + ui.modKey + '</kbd> + <kbd>Enter</kbd> to post</span></span>' +
        solutionBox +
        '<div class="composer-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-composer-act="preview" aria-pressed="false">Preview</button>' +
          (kind !== 'top' ? '<button type="button" class="btn btn-ghost btn-sm" data-composer-act="cancel">Cancel</button>' : '') +
          '<button type="submit" class="btn btn-primary btn-sm">' + submitLabel + '</button>' +
        '</div>' +
      '</div>' +
    '</form>';
  }

  function renderTopComposer() {
    const drafts = store.get('commentDrafts', {});
    $('#composer-slot').innerHTML = composerHtml({ kind: 'top', value: drafts[postId] || '' });
  }

  const saveDraftNow = (value) => {
    store.update('commentDrafts', {}, (d) => {
      if (value.trim()) d[postId] = value;
      else delete d[postId];
      return d;
    });
  };
  const saveDraft = util.debounce(saveDraftNow, 400);
  window.addEventListener('pagehide', () => {
    const ta = $('#composer-slot textarea');
    if (ta) saveDraftNow(ta.value);
  });

  function tree() {
    const all = db.comments(postId);
    const ids = new Set(all.map((c) => c.id));
    const children = new Map();
    all.forEach((c) => {
      const key = c.parentId && ids.has(c.parentId) ? c.parentId : '';
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(c);
    });
    return { all, children };
  }

  function sortTop(list) {
    const acc = post.acceptedId;
    const byOld = (a, b) => a.createdAt - b.createdAt;
    if (commentSort === 'new') return list.sort((a, b) => b.createdAt - a.createdAt);
    if (commentSort === 'old') return list.sort(byOld);
    return list.sort((a, b) => (b.id === acc) - (a.id === acc) || b.score - a.score || byOld(a, b));
  }

  function countReplies(id, t) {
    const kids = t.children.get(id) || [];
    return kids.reduce((n, k) => n + 1 + countReplies(k.id, t), 0);
  }

  function commentHtml(c, depth, t, ctx) {
    const replies = (t.children.get(c.id) || []).slice().sort((a, b) => a.createdAt - b.createdAt);
    const accepted = post.acceptedId === c.id && !c.deleted;
    const mine = !!ctx.user && ctx.user.username === c.author;
    const author = db.user(c.author);
    const isCollapsed = collapsed.has(c.id);
    const hidden = c.isSolution && post.challenge && !c.deleted && !ctx.solved && !mine && !revealed.has(c.id);
    const replyCount = countReplies(c.id, t);
    const blocked = !c.deleted && !mine && ctx.blocked.has(c.author) && !shownBlocked.has(c.id);
    const helpful = !c.deleted && post.challenge && db.isHelpful(c.id);

    let body = c.removed ? '<p>This comment was removed by a moderator.</p>'
      : c.deleted ? '<p>This comment was deleted.</p>' : md.render(c.body, { headingOffset: 3 });
    if (blocked) {
      body = '<p class="blocked-note">' + icon('ban') + '<span>You blocked @' + esc(c.author) + ', so this comment is hidden.</span> ' +
        '<button type="button" class="link-btn" data-act="show-blocked" data-id="' + esc(c.id) + '">Show it</button></p>';
    } else if (hidden) {
      body = '<div class="spoiler is-hidden"><div class="spoiler-content" aria-hidden="true" inert>' + body + '</div>' +
        '<div class="spoiler-cover">' + icon('lock') + '<span>This comment contains a solution. Solve the challenge to see it, or</span>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-act="reveal" data-id="' + esc(c.id) + '">Show solution anyway</button></div></div>';
    }

    const head = '<div class="comment-head">' +
      (c.deleted
        ? '<span class="muted">' + (c.removed ? '[removed]' : '[deleted]') + '</span>'
        : '<a class="author-link" href="user.html?u=' + encodeURIComponent(c.author) + '">' + esc(c.author) + '</a>' +
          (c.author === post.author ? '<span class="role-badge op-badge" title="Original poster">OP</span>' : '') +
          ui.roleBadge(author && author.role) + ui.staffBadge(c.author)) +
      '<a class="muted" href="#comment-' + esc(c.id) + '" title="Link to this comment">' + ui.timeHtml(c.createdAt) + '</a>' +
      (c.editedAt && !c.deleted ? '<span class="muted edited" title="' + esc(util.fullDate(c.editedAt)) + '">edited</span>' : '') +
      (accepted && !blocked ? '<span class="accepted-label"' + (post.acceptedBy ? ' title="Marked by @' + esc(post.acceptedBy) + ', a moderator"' : '') + '>' + icon('check-circle') +
        (post.acceptedBy ? 'Best answer' + '<span class="accepted-by"> · picked by a moderator</span>' : 'Accepted answer') + '</span>' : '') +
      (helpful && !blocked ? '<span class="pill pill-success" title="Marked by a moderator">' + icon('award') + 'Helpful solution</span>' : '') +
      (c.isSolution && post.challenge && !c.deleted && !blocked ? '<span class="pill pill-success">' + icon('cat-challenge') + 'Solution</span>' : '') +
      (isCollapsed ? '<span class="collapsed-note">' + util.plural(replyCount, 'reply', 'replies') + ' hidden</span>' : '') +
      (replyCount
        ? '<button type="button" class="btn btn-ghost btn-sm collapse-btn" data-act="collapse" data-id="' + esc(c.id) + '" aria-expanded="' + !isCollapsed + '" aria-label="' +
          (isCollapsed ? 'Expand thread' : 'Collapse thread') + ' (' + util.plural(replyCount, 'reply', 'replies') + ')">' + icon(isCollapsed ? 'plus' : 'minus') + '</button>'
        : '') +
      '</div>';

    let tools = '';
    if (!c.deleted && !blocked) {
      const canAccept = depth === 0 && ctx.user && post.category === 'help' && !post.isSeed && ctx.user.username === post.author && c.author !== post.author;
      tools = '<div class="comment-tools">' +
        ui.voteHtml('c', c.id, c.score, c.author, { horizontal: true, label: 'comment' }) +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="reply" data-id="' + esc(c.id) + '" aria-label="Reply to ' + esc(c.author) + '">' + icon('reply') + '<span class="btn-label">Reply</span></button>' +
        (canAccept
          ? '<button type="button" class="btn btn-ghost btn-sm" data-act="accept" data-id="' + esc(c.id) + '" aria-label="' + (accepted ? 'Unaccept this answer' : 'Accept this answer') + '">' + icon('check-circle') + '<span class="btn-label">' + (accepted ? 'Unaccept' : 'Accept answer') + '</span></button>'
          : '') +
        (mine && !c.isSeed
          ? '<button type="button" class="btn btn-ghost btn-sm" data-act="edit" data-id="' + esc(c.id) + '" aria-label="Edit comment">' + icon('edit') + '<span class="btn-label">Edit</span></button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-act="delete" data-id="' + esc(c.id) + '" aria-label="Delete comment">' + icon('trash') + '<span class="btn-label">Delete</span></button>'
          : '') +
        F.mod.moreButton('c', c.id, c.author, 'More actions for the comment by ' + c.author) +
        '</div>';
    }

    // Deep threads stop indenting so they stay readable on small screens.
    const repliesHtml = replies.length
      ? '<div class="replies' + (depth >= 3 ? ' flat' : '') + '">' + replies.map((r) => commentHtml(r, depth + 1, t, ctx)).join('') + '</div>'
      : '';

    return '<article class="comment' + (accepted ? ' is-accepted' : '') + (c.deleted ? ' is-deleted' : '') + (isCollapsed ? ' is-collapsed' : '') + '" id="comment-' + esc(c.id) + '" data-comment-id="' + esc(c.id) + '" tabindex="-1" aria-label="Comment by ' + esc(c.deleted ? 'deleted user' : c.author) + '">' +
      (c.deleted ? '<span class="avatar" aria-hidden="true">?</span>' : ui.avatar(c.author)) +
      '<div class="comment-main">' + head + '<div class="comment-body prose compact">' + body + '</div>' + tools + '</div>' +
      repliesHtml +
    '</article>';
  }

  /** Remember open reply/edit boxes so a re-render (e.g. after logging in) doesn't lose typing. */
  function snapshotComposers() {
    return $$('#comment-list form.composer').map((f) => ({
      kind: f.dataset.composer, parent: f.dataset.parent, id: f.dataset.id, value: $('textarea', f).value,
      focused: f.contains(document.activeElement),
    }));
  }

  function restoreComposers(snaps) {
    snaps.forEach((s) => {
      if (s.kind === 'reply') openReply(s.parent, s.value, s.focused);
      else if (s.kind === 'edit') openEdit(s.id, s.value, s.focused);
    });
  }

  function renderComments({ focusId = null } = {}) {
    post = db.post(postId);
    const t = tree();
    const visible = t.all.filter((c) => !c.deleted).length;
    $('#comments-title').textContent = visible ? util.plural(visible, 'comment') : 'Comments';
    const list = $('#comment-list');
    const ctx = { user: me(), solved: db.hasSolved(postId), blocked: new Set(db.blocked()) };
    const snaps = snapshotComposers();
    keepFocus(list, () => {
      const top = sortTop((t.children.get('') || []).slice());
      list.innerHTML = top.length
        ? top.map((c) => commentHtml(c, 0, t, ctx)).join('')
        : '<p class="muted no-comments">' + (post.category === 'help' ? 'No answers yet. If you know the answer, help ' + esc(post.author) + ' out!' : 'No comments yet. Start the discussion!') + '</p>';
      restoreComposers(snaps);
    });
    if (focusId) highlightComment(focusId);
    updateArticleState();
  }

  function highlightComment(id) {
    const el = document.getElementById('comment-' + id);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
    el.classList.remove('is-highlighted');
    void el.offsetWidth; // restart the animation
    el.classList.add('is-highlighted');
  }

  function closeInline(kind) {
    $$('#comment-list form[data-composer="' + kind + '"]').forEach((f) => {
      if (kind === 'edit') {
        const c = f.closest('.comment');
        $(':scope > .comment-main > .comment-body', c).hidden = false;
        const tools = $(':scope > .comment-main > .comment-tools', c);
        if (tools) tools.hidden = false;
      }
      f.remove();
    });
  }

  function openReply(parentId, value, focus = true) {
    const c = document.getElementById('comment-' + parentId);
    if (!c) return;
    closeInline('reply');
    const main = $(':scope > .comment-main', c);
    main.insertAdjacentHTML('beforeend', composerHtml({ kind: 'reply', parentId, value: value || '' }));
    if (focus) $('textarea', main.lastElementChild).focus();
  }

  function openEdit(id, value, focus = true) {
    const c = document.getElementById('comment-' + id);
    const comment = db.allComments().find((x) => x.id === id);
    if (!c || !comment) return;
    closeInline('edit');
    const main = $(':scope > .comment-main', c);
    $(':scope > .comment-body', main).hidden = true;
    const tools = $(':scope > .comment-tools', main);
    if (tools) tools.hidden = true;
    main.insertAdjacentHTML('beforeend', composerHtml({ kind: 'edit', commentId: id, value: value != null ? value : comment.body }));
    const ta = $('textarea', main.lastElementChild);
    if (focus) {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }
  }

  function submitComposer(form) {
    const ta = $('textarea', form);
    const err = $('.error-text', form);
    const body = ta.value.trim();
    err.innerHTML = '';
    ta.removeAttribute('aria-invalid');
    if (!body) {
      err.innerHTML = errorHtml(form.dataset.composer === 'edit' ? 'A comment can’t be empty. Delete it instead?' : 'Write something before posting.');
      ta.setAttribute('aria-invalid', 'true');
      ta.focus();
      return;
    }
    if (body.length > MAX_COMMENT) {
      err.innerHTML = errorHtml('Comments can be at most ' + MAX_COMMENT.toLocaleString() + ' characters.');
      ta.focus();
      return;
    }
    // Capture everything now: logging in re-renders the comments.
    const kind = form.dataset.composer;
    const parentId = form.dataset.parent || null;
    const editId = form.dataset.id;
    const box = $('input[name="solution"]', form);
    const isSolution = !!(box && box.checked);

    ui.requireAuth('comment', () => {
      if (kind === 'edit') {
        db.updateComment(editId, body);
        closeInline('edit');
        renderComments({ focusId: editId });
        ui.toast('Comment updated', { type: 'success' });
        return;
      }
      const c = db.addComment({ postId, parentId, body, isSolution });
      if (kind === 'top') {
        store.update('commentDrafts', {}, (d) => { delete d[postId]; return d; });
        renderTopComposer();
      } else {
        closeInline('reply');
      }
      renderComments({ focusId: c.id });
      ui.toast(kind === 'reply' ? 'Reply posted' : 'Comment posted', { type: 'success' });
    });
  }

  const comments = $('#comments');

  comments.addEventListener('submit', (e) => {
    const form = e.target.closest('form.composer');
    if (!form) return;
    e.preventDefault();
    submitComposer(form);
  });

  // Tab indents and Enter continues lists in comment boxes (they're re-rendered, so attach on first focus).
  comments.addEventListener('focusin', (e) => {
    if (e.target.matches('.composer textarea')) F.editor.markdownKeys(e.target);
  });

  comments.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.matches('.composer textarea')) {
      e.preventDefault();
      submitComposer(e.target.closest('form'));
    }
    if (e.key === 'Escape' && e.target.matches('.composer textarea')) {
      const form = e.target.closest('form');
      if (form.dataset.composer !== 'top' && !e.target.value.trim()) {
        e.preventDefault();
        $('[data-composer-act="cancel"]', form).click();
      }
    }
  });

  comments.addEventListener('input', (e) => {
    if (!e.target.matches('.composer textarea')) return;
    const form = e.target.closest('form');
    if (e.target.getAttribute('aria-invalid') === 'true' && e.target.value.trim()) {
      e.target.removeAttribute('aria-invalid');
      $('.error-text', form).innerHTML = '';
    }
    if (form.dataset.composer === 'top') saveDraft(e.target.value);
  });

  comments.addEventListener('click', async (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;

    const cAct = t.closest('[data-composer-act]');
    if (cAct) {
      const form = cAct.closest('form');
      const ta = $('textarea', form);
      const preview = $('.composer-preview', form);
      if (cAct.dataset.composerAct === 'preview') {
        const on = cAct.getAttribute('aria-pressed') !== 'true';
        cAct.setAttribute('aria-pressed', on);
        cAct.textContent = on ? 'Write' : 'Preview';
        preview.hidden = !on;
        ta.hidden = on;
        preview.innerHTML = on ? (ta.value.trim() ? md.render(ta.value, { headingOffset: 3 }) : '<p class="muted">Nothing to preview yet.</p>') : '';
        if (!on) ta.focus();
      } else if (cAct.dataset.composerAct === 'cancel') {
        const kind = form.dataset.composer;
        const id = kind === 'reply' ? form.dataset.parent : form.dataset.id;
        closeInline(kind);
        const back = $('[data-act="' + (kind === 'reply' ? 'reply' : 'edit') + '"][data-id="' + CSS.escape(id) + '"]');
        if (back) back.focus();
      }
      return;
    }

    const btn = t.closest('[data-act]');
    if (!btn || !btn.dataset.id) return;
    const id = btn.dataset.id;
    const act = btn.dataset.act;

    if (act === 'reply') {
      const existing = $('#comment-' + CSS.escape(id) + ' > .comment-main > form[data-composer="reply"]');
      if (existing) $('textarea', existing).focus();
      else openReply(id);
    } else if (act === 'edit') {
      openEdit(id);
    } else if (act === 'delete') {
      const t2 = tree();
      const hasReplies = (t2.children.get(id) || []).length > 0;
      const ok = await ui.confirm({
        title: 'Delete this comment?',
        text: hasReplies ? 'The replies will stay, and your comment will show as deleted.' : 'This can’t be undone.',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return;
      db.deleteComment(id);
      renderComments();
      $('#comments-title').focus();
      ui.toast('Comment deleted', { type: 'info' });
    } else if (act === 'accept') {
      const accepted = post.acceptedId === id;
      db.setAccepted(postId, accepted ? null : id);
      renderComments();
      ui.toast(accepted ? 'Answer unaccepted' : 'Answer accepted. Thanks for closing the loop!', { type: accepted ? 'info' : 'success' });
    } else if (act === 'show-blocked') {
      shownBlocked.add(id);
      renderComments();
      const el = document.getElementById('comment-' + id);
      if (el) el.focus();
    } else if (act === 'reveal') {
      revealed.add(id);
      renderComments();
      const el = document.getElementById('comment-' + id);
      if (el) el.focus();
    } else if (act === 'collapse') {
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      renderComments();
    }
  });

  /* ======================================================================
   * Right sidebar
   * ==================================================================== */

  function renderAside() {
    const author = db.user(post.author);
    const stats = author ? db.stats(post.author) : null;
    const rep = author ? db.reputation(post.author) : 0;
    let html = '';
    if (author) {
      html += '<section class="card card-pad author-card" aria-labelledby="author-title">' +
        '<h2 class="card-title" id="author-title" style="margin-bottom:12px">Posted by</h2>' +
        '<a class="person" href="user.html?u=' + encodeURIComponent(author.username) + '">' + ui.avatar(author.username, 'md') +
          '<span><span class="person-name">' + esc(author.username) + '</span><br><span class="person-sub">' +
          esc(taxonomy.role(author.role).label) + ' · ' + util.compact(rep) + ' reputation</span></span></a>' +
        (author.bio ? '<p>' + esc(author.bio) + '</p>' : '') +
        '<div class="mini-stats"><span><strong>' + stats.posts + '</strong> ' + (stats.posts === 1 ? 'post' : 'posts') + '</span>' +
          '<span><strong>' + stats.acceptedAnswers + '</strong> accepted ' + (stats.acceptedAnswers === 1 ? 'answer' : 'answers') + '</span></div>' +
        '</section>';
    }

    const related = db.posts().filter((p) => p.id !== post.id).map((p) => {
      let s = p.category === post.category ? 1 : 0;
      (p.languages || []).forEach((l) => { if ((post.languages || []).includes(l)) s += 1; });
      (p.tags || []).forEach((tg) => { if ((post.tags || []).includes(tg)) s += 3; });
      return { p, s };
    }).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s || b.p.score - a.p.score).slice(0, 5);

    if (related.length) {
      html += '<section class="card card-pad" aria-labelledby="related-title">' +
        '<h2 class="card-title" id="related-title" style="margin-bottom:8px">Related posts</h2>' +
        '<ul class="related-list">' + related.map(({ p }) =>
          '<li><a href="post.html?id=' + encodeURIComponent(p.id) + '">' + esc(p.title) +
          '<span class="muted">' + util.plural(p.score, 'point') + ' · ' + util.plural(p.commentCount, 'comment') + '</span></a></li>'
        ).join('') + '</ul></section>';
    }

    html += '<section class="card card-pad" aria-labelledby="etiquette-title">' +
      '<h2 class="card-title" id="etiquette-title" style="margin-bottom:8px">Good answers…</h2>' +
      '<div class="tips"><ul style="margin-top:0"><li>explain <em>why</em>, not just what to change</li><li>include a small code example</li><li>give hints for homework instead of full solutions</li></ul></div>' +
      '<p style="margin-top:10px;font-size:13px"><a href="guidelines.html">Read the community guidelines</a></p>' +
      '</section>';
    aside.innerHTML = html;
  }

  /* ======================================================================
   * Start
   * ==================================================================== */

  renderArticle();
  if (challenge) challenge.build();
  renderTopComposer();
  renderComments();
  renderAside();

  // Jump to a linked comment (e.g. from "Recent activity").
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash.startsWith('comment-')) {
    setTimeout(() => highlightComment(hash.slice(8)), 0);
  } else if (hash === 'comments' || hash === 'challenge') {
    setTimeout(() => { const el = document.getElementById(hash); if (el) el.scrollIntoView(); }, 0);
  }

  const refresh = () => {
    if (!db.post(postId)) {
      location.reload();
      return;
    }
    // Rebuilding the article resets its code playgrounds, so only do it when it shows something new.
    if (articleKey() !== shownArticleKey) renderArticle();
    else updateArticleState();
    renderComments();
    if (challenge) challenge.updateSolved();
    renderAside();
  };
  events.on('auth', refresh);
  events.on('external-change', refresh);
  // Moderation (removals, best answers, sanctions), blocks and pinning change what's shown.
  events.on('moderation', refresh);
  events.on('blocks', refresh);
  events.on('site', refresh);
})();
