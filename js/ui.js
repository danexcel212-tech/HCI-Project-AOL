/*
 * Shared UI: header, navigation, theme, auth dialog, toasts, post cards, votes.
 * This file sets up the shell itself (initShell, from <body data-page>), so each
 * page script only renders its own content.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { esc, util, db, auth, taxonomy, store, events } = { esc: window.Findit.util.esc, ...window.Findit };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* ======================================================================
   * Small HTML helpers
   * ==================================================================== */

  /* Navigation and category icons are two-tone SVG symbols from the sprite at the
     top of each page (see tools/build-pages.js); the rest are small CSS-mask icons. */
  const brandIcons = new Map();
  function icon(name, cls) {
    if (!brandIcons.has(name)) brandIcons.set(name, !!document.getElementById('bi-' + name));
    if (brandIcons.get(name)) {
      return '<svg class="i bi' + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false"><use href="#bi-' + name + '"/></svg>';
    }
    return '<span class="i i-' + name + (cls ? ' ' + cls : '') + '" aria-hidden="true"></span>';
  }

  /* Uploaded pictures are stored as data: URLs. Each one becomes a short blob: URL
     once, so a face that appears twenty times on a page isn't twenty copies. */
  const imageUrls = new Map();
  function imageUrl(dataUrl) {
    if (!dataUrl) return '';
    if (!imageUrls.has(dataUrl)) {
      let url = '';
      try {
        const comma = dataUrl.indexOf(',');
        const type = dataUrl.slice(5, dataUrl.indexOf(';'));
        const bin = atob(dataUrl.slice(comma + 1));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        url = URL.createObjectURL(new Blob([bytes], { type }));
      } catch (e) { url = ''; }
      imageUrls.set(dataUrl, url);
    }
    return imageUrls.get(dataUrl);
  }

  /**
   * Turn an uploaded file into a small, re-encoded image: cropped to fill w×h
   * (never enlarged), as WebP (JPEG where WebP can't be made). Re-drawing through
   * a canvas also drops metadata such as GPS location. Resolves to a data: URL.
   */
  async function processImage(file, w, h, maxBytes) {
    if (!file || !/^image\/(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.type)) {
      throw new Error('Choose a PNG, JPEG, WebP or GIF image.');
    }
    if (file.size > 20 * 1024 * 1024) throw new Error('That image is over 20 MB. Choose a smaller one.');
    let img;
    try {
      img = await createImageBitmap(file);
    } catch (e) {
      img = await new Promise((resolve, reject) => {
        const el = new Image();
        const url = URL.createObjectURL(file);
        el.onload = () => { URL.revokeObjectURL(url); resolve(el); };
        el.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That image couldn’t be opened.')); };
        el.src = url;
      });
    }
    const iw = img.width;
    const ih = img.height;
    if (!iw || !ih) throw new Error('That image couldn’t be opened.');
    const scale = Math.min(1, Math.max(w / iw, h / ih)); // fill the frame, but don't upscale
    const cw = Math.max(1, Math.round(Math.min(w, iw * scale)));
    const ch = Math.max(1, Math.round(Math.min(h, ih * scale)));
    const sw = cw / scale;
    const sh = ch / scale;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, cw, ch);
    if (img.close) img.close();
    let out = '';
    for (const q of [0.86, 0.78, 0.68, 0.56]) {
      out = canvas.toDataURL('image/webp', q);
      if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', q);
      if (!maxBytes || out.length * 0.75 <= maxBytes) break;
    }
    return out;
  }

  const AVATAR_HUES = [212, 252, 280, 318, 345, 14, 162, 188, 232, 298, 200, 268];
  function initials(name) {
    const parts = String(name).split(/[_.\-\s]+/).filter(Boolean);
    const s = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || '?')[0];
    return s.toUpperCase();
  }
  function avatarHue(username) {
    return AVATAR_HUES[util.hash(username || '?') % AVATAR_HUES.length];
  }
  /** Avatar with a given picture (a data: URL, or null for initials), e.g. one not saved yet. */
  function avatarWith(username, dataUrl, cls) {
    const src = dataUrl ? imageUrl(dataUrl) : '';
    return '<span class="avatar' + (src ? ' has-img' : '') + (cls ? ' ' + cls : '') + '" style="--h:' + avatarHue(username) + '" aria-hidden="true">' +
      (src ? '<img src="' + esc(src) + '" alt="" decoding="async">' : esc(initials(username))) + '</span>';
  }
  function avatar(username, cls) {
    const user = username ? db.user(username) : null;
    return avatarWith(username, user && user.avatar, cls);
  }

  function roleBadge(roleId, { always = false } = {}) {
    if (!roleId || (!always && roleId === 'student')) return '';
    const role = taxonomy.role(roleId);
    if (!role) return '';
    const ic = roleId === 'educator' ? icon('cap') : roleId === 'developer' ? icon('code') : '';
    return '<span class="role-badge ' + esc(roleId) + '">' + ic + esc(role.label) + '</span>';
  }

  /** "Admin" / "Mod" next to a name, for members of staff. */
  function staffBadge(username, { long = false } = {}) {
    const role = db.staffRole(username);
    if (!role) return '';
    const label = role === 'admin' ? 'Admin' : long ? 'Moderator' : 'Mod';
    return '<span class="role-badge staff ' + role + '"' + (long ? '' : ' title="' + (role === 'admin' ? 'Findit admin' : 'Findit moderator') + '"') + '>' +
      icon('shield') + label + '</span>';
  }

  /** "Suspended until …" or "Banned", for anyone with a running sanction. */
  function statusPill(user) {
    const r = user && user.restriction;
    if (!r) return '';
    if (r.type === 'ban') return '<span class="pill pill-danger">' + icon('ban') + 'Banned</span>';
    return '<span class="pill pill-warning" title="' + esc(util.fullDate(r.until)) + '">' + icon('clock') + 'Suspended until ' +
      esc(new Date(r.until).toLocaleDateString('en', { month: 'short', day: 'numeric' })) + '</span>';
  }

  /** Copy text to the clipboard, keeping the keyboard focus (and selection) where it was. */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const active = document.activeElement;
      const sel = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      (active && active.closest('dialog') || document.body).appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      if (active && active.focus) {
        active.focus({ preventScroll: true });
        if (sel) try { active.setSelectionRange(sel[0], sel[1]); } catch (err) { /* not a text field */ }
      }
      return ok;
    }
  }

  function timeHtml(ts) {
    const d = new Date(ts);
    return '<time datetime="' + d.toISOString() + '" title="' + esc(util.fullDate(ts)) + '">' + esc(util.timeAgo(ts)) + '</time>';
  }

  function feedUrl(params) {
    const q = new URLSearchParams();
    Object.keys(params).forEach((k) => { if (params[k]) q.set(k, params[k]); });
    const s = q.toString();
    return 'index.html' + (s ? '?' + s : '');
  }

  function catPill(catId, { link = true, active = false } = {}) {
    const c = taxonomy.category(catId);
    if (!c) return '';
    const inner = icon(c.icon) + esc(c.label);
    if (!link) return '<span class="pill pill-cat" data-cat="' + c.id + '">' + inner + '</span>';
    return '<a class="pill pill-cat" data-cat="' + c.id + '" data-filter-cat="' + c.id + '" href="' + feedUrl({ cat: c.id }) + '"' +
      (active ? ' aria-current="true"' : '') + ' title="Show all ' + esc(c.label) + ' posts">' + inner + '</a>';
  }

  function langPill(langId, { link = true } = {}) {
    const l = taxonomy.language(langId);
    if (!l) return '';
    const inner = '<span class="lang-dot" style="--dot:' + l.color + '"></span>' + esc(l.label);
    if (!link) return '<span class="pill pill-lang">' + inner + '</span>';
    return '<a class="pill pill-lang" data-filter-lang="' + l.id + '" href="' + feedUrl({ lang: l.id }) + '" title="Show all ' + esc(l.label) + ' posts">' + inner + '</a>';
  }

  function tagPill(tag, { link = true, terms = null } = {}) {
    const text = '#' + highlightText(tag, terms);
    if (!link) return '<span class="pill pill-tag">' + text + '</span>';
    return '<a class="pill pill-tag" data-filter-tag="' + esc(tag) + '" href="' + feedUrl({ tag }) + '" title="Show posts tagged ' + esc(tag) + '">' + text + '</a>';
  }

  function diffPill(difficulty) {
    const d = taxonomy.difficulty[difficulty];
    return d ? '<span class="pill pill-diff ' + difficulty + '">' + esc(d.label) + '</span>' : '';
  }

  /** Wrap matches of the search terms in <mark>, escaping everything else. */
  function highlightText(text, terms) {
    const str = String(text || '');
    if (!terms || !terms.length) return esc(str);
    const re = new RegExp('(' + terms.map(util.escapeRegExp).sort((a, b) => b.length - a.length).join('|') + ')', 'gi');
    return str.split(re).map((part, i) => (i % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part))).join('');
  }

  /** Excerpt of a post body; when searching, start it near the first match so people see why it matched. */
  function snippet(md, terms, max) {
    if (!terms || !terms.length) return util.excerpt(md, max);
    const firstMatch = (text) => {
      const lower = text.toLowerCase();
      let idx = -1;
      terms.forEach((t) => {
        const i = lower.indexOf(String(t).toLowerCase());
        if (i !== -1 && (idx === -1 || i < idx)) idx = i;
      });
      return idx;
    };
    // Prefer the text without tables; fall back to it only if the match is inside a table.
    let text = util.toPlainText(md, { dropTables: true });
    let idx = firstMatch(text);
    if (idx === -1) {
      const full = util.toPlainText(md);
      const j = firstMatch(full);
      if (j !== -1) { text = full; idx = j; }
    }
    if (idx < max * 0.6) return util.clip(text, max);
    return '…' + util.clip(text.slice(text.lastIndexOf(' ', Math.max(0, idx - 70)) + 1), max);
  }

  /* ======================================================================
   * Votes
   * ==================================================================== */

  function voteHtml(kind, id, score, authorName, { horizontal = false, label = 'post' } = {}) {
    const mine = db.myVote(kind, id);
    const own = authorName && authorName === (auth.current() || {}).username;
    const scoreCls = mine > 0 ? ' up' : mine < 0 ? ' down' : '';
    const dis = own ? ' aria-disabled="true"' : '';
    return '<div class="vote' + (horizontal ? ' horizontal' : '') + '" data-vote-kind="' + kind + '" data-vote-id="' + esc(id) + '" data-author="' + esc(authorName || '') + '" role="group" aria-label="Vote on this ' + label + '">' +
      '<button type="button" class="vote-btn up" data-dir="1" aria-pressed="' + (mine > 0) + '" aria-label="Upvote"' + dis + '>' + icon('arrow-up') + '</button>' +
      '<span class="vote-score' + scoreCls + '" aria-live="polite"><span class="sr-only">Score: </span>' + score + '</span>' +
      '<button type="button" class="vote-btn down" data-dir="-1" aria-pressed="' + (mine < 0) + '" aria-label="Downvote"' + dis + '>' + icon('arrow-down') + '</button>' +
      '</div>';
  }

  function currentScore(kind, id) {
    const item = kind === 'p' ? db.post(id) : db.allComments().find((c) => c.id === id);
    return item ? item.score : 0;
  }

  function syncVoteControls(kind, id) {
    const mine = db.myVote(kind, id);
    const score = currentScore(kind, id);
    $$('.vote[data-vote-kind="' + kind + '"]').filter((el) => el.dataset.voteId === id).forEach((el) => {
      const s = $('.vote-score', el);
      s.className = 'vote-score' + (mine > 0 ? ' up' : mine < 0 ? ' down' : '');
      s.innerHTML = '<span class="sr-only">Score: </span>' + score;
      $('.vote-btn.up', el).setAttribute('aria-pressed', mine > 0);
      $('.vote-btn.down', el).setAttribute('aria-pressed', mine < 0);
      const me = auth.current();
      $$('.vote-btn', el).forEach((b) => {
        if (me && me.username === el.dataset.author) b.setAttribute('aria-disabled', 'true');
        else b.removeAttribute('aria-disabled');
      });
    });
  }

  function bindVotes(root) {
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('.vote-btn');
      if (!btn || !root.contains(btn)) return;
      e.preventDefault();
      const group = btn.closest('.vote');
      const { voteKind: kind, voteId: id, author } = group.dataset;
      const dir = +btn.dataset.dir;
      const what = kind === 'p' ? 'post' : 'comment';
      requireAuth('vote', () => {
        const me = auth.current();
        if (me && author === me.username) {
          toast("You can't vote on your own " + what + '.', { type: 'info' });
          return;
        }
        db.vote(kind, id, dir);
        syncVoteControls(kind, id);
      });
    });
  }

  /* ======================================================================
   * Post card (feed, profile, saved)
   * ==================================================================== */

  function postCard(post, { terms = [] } = {}) {
    const author = db.user(post.author);
    const href = 'post.html?id=' + encodeURIComponent(post.id);
    const pills = [catPill(post.category)]
      .concat(post.challenge ? [diffPill(post.challenge.difficulty)] : [])
      .concat((post.languages || []).map((l) => langPill(l)))
      .concat((post.tags || []).slice(0, 3).map((t) => tagPill(t, { terms })))
      .join('');

    let stats = '';
    if (post.challenge) {
      const solvedByMe = db.hasSolved(post.id);
      stats += solvedByMe
        ? '<span class="stat solved">' + icon('check-circle') + 'You solved it</span>'
        : '<span class="stat" title="People who solved this challenge">' + icon('users') + db.solveCount(post.id) + ' solved</span>';
    } else if (post.acceptedId) {
      stats += '<span class="stat solved">' + icon('check-circle') + 'Answered</span>';
    }
    stats += '<span class="stat" title="' + util.plural(post.commentCount, 'comment') + '">' + icon('message') + '<span class="sr-only">Comments: </span>' + post.commentCount + '</span>';

    return '<article class="post-card" data-post-id="' + esc(post.id) + '" aria-labelledby="t-' + esc(post.id) + '">' +
      voteHtml('p', post.id, post.score, post.author) +
      '<div class="post-card-body">' +
        '<div class="post-meta">' +
          '<a class="author-link" href="user.html?u=' + encodeURIComponent(post.author) + '">' + avatar(post.author) + esc(post.author) + '</a>' +
          roleBadge(author && author.role) + staffBadge(post.author) +
          '<span class="dot-sep">' + timeHtml(post.createdAt) + '</span>' +
        '</div>' +
        '<h2 class="post-title"><a class="stretched" id="t-' + esc(post.id) + '" href="' + href + '">' + highlightText(post.title, terms) + '</a></h2>' +
        '<p class="post-excerpt">' + highlightText(snippet(post.body, terms, 220), terms) + '</p>' +
        '<div class="post-foot"><div class="pill-row">' + pills + '</div><div class="post-stats">' + stats + '</div></div>' +
      '</div>' +
    '</article>';
  }

  function emptyState({ iconName = 'inbox', title, text, actions = '' }) {
    return '<div class="empty"><div class="empty-icon">' + icon(iconName) + '</div><h2>' + esc(title) + '</h2>' +
      (text ? '<p>' + text + '</p>' : '') + (actions ? '<div class="empty-actions">' + actions + '</div>' : '') + '</div>';
  }

  /* ======================================================================
   * Toasts
   * ==================================================================== */

  let toastRoot = null;
  function toast(message, { type = 'info', action = null, duration = 4500 } = {}) {
    if (!toastRoot) {
      toastRoot = document.createElement('div');
      toastRoot.className = 'toasts';
      toastRoot.setAttribute('role', 'status');
      toastRoot.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastRoot);
    }
    while (toastRoot.children.length >= 3) toastRoot.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    const ic = type === 'success' ? 'check-circle' : type === 'error' ? 'alert-circle' : 'info';
    el.innerHTML = icon(ic) + '<span class="toast-msg">' + esc(message) + '</span>' +
      (action ? '<button type="button" class="btn btn-ghost btn-sm">' + esc(action.label) + '</button>' : '') +
      '<button type="button" class="btn-icon sm" aria-label="Dismiss">' + icon('x') + '</button>';
    let timer;
    const close = () => {
      clearTimeout(timer);
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 180);
    };
    if (action) {
      el.querySelector('.btn').addEventListener('click', () => { close(); action.onClick(); });
    }
    el.querySelector('.btn-icon').addEventListener('click', close);
    el.addEventListener('mouseenter', () => clearTimeout(timer));
    el.addEventListener('mouseleave', () => { timer = setTimeout(close, 2000); });
    toastRoot.appendChild(el);
    timer = setTimeout(close, action ? Math.max(duration, 7000) : duration);
    return close;
  }

  /* ======================================================================
   * Dialog helpers (native <dialog>: focus trapping and Esc come for free)
   * ==================================================================== */

  function makeDialog(html, cls) {
    const d = document.createElement('dialog');
    d.className = 'dialog' + (cls ? ' ' + cls : '');
    d.innerHTML = html;
    document.body.appendChild(d);
    // Close when clicking the backdrop (but not when a text selection drag ends there).
    let downOnBackdrop = false;
    d.addEventListener('mousedown', (e) => { downOnBackdrop = e.target === d; });
    d.addEventListener('click', (e) => {
      if (e.target === d && downOnBackdrop) d.close('cancel');
      downOnBackdrop = false;
    });
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) d.close('cancel');
    });
    let returnFocus = null;
    d._open = () => {
      returnFocus = document.activeElement;
      if (!d.open) d.showModal();
    };
    d.addEventListener('close', () => {
      if (returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
    });
    return d;
  }

  let confirmDialog = null;
  function confirm({ title, text, confirmLabel = 'Confirm', danger = false }) {
    if (!confirmDialog) {
      confirmDialog = makeDialog(
        '<div class="dialog-head"><h2 class="dialog-title" id="confirm-title"></h2></div>' +
        '<div class="dialog-body"><p class="dialog-text" id="confirm-text"></p></div>' +
        '<div class="dialog-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn" data-confirm></button></div>'
      );
      confirmDialog.setAttribute('aria-labelledby', 'confirm-title');
      confirmDialog.setAttribute('aria-describedby', 'confirm-text');
      confirmDialog.setAttribute('role', 'alertdialog');
      $('[data-confirm]', confirmDialog).addEventListener('click', () => confirmDialog.close('confirm'));
    }
    $('#confirm-title', confirmDialog).textContent = title;
    $('#confirm-text', confirmDialog).textContent = text;
    const btn = $('[data-confirm]', confirmDialog);
    btn.textContent = confirmLabel;
    btn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
    return new Promise((resolve) => {
      confirmDialog.addEventListener('close', () => resolve(confirmDialog.returnValue === 'confirm'), { once: true });
      confirmDialog.returnValue = '';
      confirmDialog._open();
      $('[data-close]', confirmDialog).focus();
    });
  }

  /* ======================================================================
   * Auth dialog: log in / sign up / reset password
   * ==================================================================== */

  const REASONS = {
    vote: 'Log in to vote on posts and comments.',
    comment: 'Log in to join the discussion. Your comment is kept while you do.',
    save: 'Log in to save posts and find them later.',
    post: 'Log in to publish. Your draft is saved, so nothing is lost.',
    solve: 'Log in to save your progress and share your solution.',
    saved: 'Log in to see the posts you saved.',
    accept: 'Log in to manage your post.',
    report: 'Log in to report posts and comments to the moderators.',
    block: 'Log in to block members.',
    'add-account': 'Log in to another account or create a new one. You can switch between them from the account menu.',
  };

  let authDialog = null;
  let pendingAction = null;

  /**
   * Label + password input with a show/hide button. The caller wraps it in a .field.
   * New passwords can be copied while hidden (`copy`: also a Copy button), since you
   * may want to paste one into the confirm box or a password manager.
   */
  function pwField(id, label, autocomplete, extra, { copy = false } = {}) {
    const isNew = autocomplete === 'new-password';
    return '<label class="label" for="' + id + '">' + label + '</label>' +
      '<div class="input-wrap' + (copy ? ' has-copy' : '') + '">' +
        '<input class="input" id="' + id + '" type="password" autocomplete="' + autocomplete + '" required' + (isNew ? ' data-copyable' : '') + (extra || '') + '>' +
        (copy ? '<button type="button" class="btn-icon sm input-action input-copy" data-copy-pw="' + id + '" aria-label="Copy password" title="Copy password">' + icon('copy') + '</button>' : '') +
        '<button type="button" class="btn-icon sm input-action" data-toggle-pw="' + id + '" aria-label="Show password" aria-pressed="false">' + icon('eye') + '</button>' +
      '</div>';
  }

  function rulesList(id) {
    return '<ul class="pw-rules" id="' + id + '" aria-label="Password requirements">' +
      auth.passwordRules('').map((r) => '<li data-rule="' + r.id + '">' + icon('circle') + '<span>' + esc(r.label) + '</span><span class="sr-only rule-state"> (not met yet)</span></li>').join('') +
      '</ul>';
  }

  function buildAuthDialog() {
    const roles = taxonomy.roles.map((r, i) =>
      '<label class="role-option"><input type="radio" name="role" value="' + r.id + '"' + (i === 0 ? ' checked' : '') + '><span>' +
      (r.id === 'student' ? icon('book') : r.id === 'educator' ? icon('cap') : icon('code')) + esc(r.label) + '</span></label>'
    ).join('');

    authDialog = makeDialog(
      '<div class="dialog-head"><h2 class="dialog-title" id="auth-title">Welcome to Find<span class="accent-it">it</span></h2>' +
        '<button type="button" class="btn-icon sm" data-close aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="dialog-body">' +
        '<p class="notice auth-reason" id="auth-reason" hidden>' + icon('info') + '<span class="reason-text"></span></p>' +
        '<div class="seg block auth-tabs" role="group" aria-label="Choose">' +
          '<button type="button" data-auth-view="login" aria-pressed="true">Log in</button>' +
          '<button type="button" data-auth-view="signup" aria-pressed="false">Sign up</button>' +
        '</div>' +

        // ---- Log in
        '<form class="auth-form" data-view="login" novalidate>' +
          '<div class="field"><label class="label" for="login-id">Email or username</label>' +
            '<input class="input" id="login-id" name="identifier" autocomplete="username" autocapitalize="off" spellcheck="false" required></div>' +
          '<div class="field">' + pwField('login-pw', 'Password', 'current-password') + '</div>' +
          '<div class="forgot-row"><button type="button" class="link-btn" data-auth-view="forgot">Forgot password?</button></div>' +
          '<p class="error-text" id="login-error" role="alert"></p>' +
          '<button class="btn btn-primary btn-lg btn-block" type="submit">Log in</button>' +
          '<p class="auth-switch">New to Findit? <button type="button" class="link-btn" data-auth-view="signup">Create an account</button></p>' +
        '</form>' +

        // ---- Sign up
        '<form class="auth-form" data-view="signup" novalidate hidden>' +
          '<div class="field"><label class="label" for="su-username">Username</label>' +
            '<input class="input" id="su-username" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="20" required aria-describedby="su-username-msg">' +
            '<p class="hint" id="su-username-msg">3–20 characters: letters, numbers, _ and .</p></div>' +
          '<div class="field"><label class="label" for="su-email">Email</label>' +
            '<input class="input" id="su-email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" required aria-describedby="su-email-error">' +
            '<p class="error-text" id="su-email-error"></p></div>' +
          '<fieldset class="field"><legend class="label">I am a…</legend><div class="role-options">' + roles + '</div></fieldset>' +
          '<div class="field">' + pwField('su-pw', 'Password', 'new-password', ' aria-describedby="su-rules"', { copy: true }) + rulesList('su-rules') + '</div>' +
          '<div class="field">' + pwField('su-pw2', 'Confirm password', 'new-password', ' aria-describedby="su-match"') + '<p id="su-match" class="hint" aria-live="polite"></p></div>' +
          '<p class="error-text" id="signup-error" role="alert"></p>' +
          '<button class="btn btn-primary btn-lg btn-block" type="submit">Create account</button>' +
          '<p class="legal">By signing up you agree to the <a href="guidelines.html">community guidelines</a>. Your account is stored only in this browser.</p>' +
          '<p class="auth-switch">Already have an account? <button type="button" class="link-btn" data-auth-view="login">Log in</button></p>' +
        '</form>' +

        // ---- Forgot password
        '<form class="auth-form" data-view="forgot" novalidate hidden>' +
          '<p class="notice">' + icon('info') + '<span>Findit has no email server in this demo, so confirm your email <em>and</em> username to choose a new password.</span></p>' +
          '<div class="field" style="margin-top:16px"><label class="label" for="fp-email">Email</label>' +
            '<input class="input" id="fp-email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" required aria-describedby="fp-email-error">' +
            '<p class="error-text" id="fp-email-error"></p></div>' +
          '<div class="field"><label class="label" for="fp-username">Username</label>' +
            '<input class="input" id="fp-username" autocomplete="username" autocapitalize="off" spellcheck="false" required></div>' +
          '<div class="field">' + pwField('fp-pw', 'New password', 'new-password', ' aria-describedby="fp-rules"', { copy: true }) + rulesList('fp-rules') + '</div>' +
          '<div class="field">' + pwField('fp-pw2', 'Confirm new password', 'new-password', ' aria-describedby="fp-match"') + '<p id="fp-match" class="hint" aria-live="polite"></p></div>' +
          '<p class="error-text" id="forgot-error" role="alert"></p>' +
          '<button class="btn btn-primary btn-lg btn-block" type="submit">Reset password and log in</button>' +
          '<p class="auth-switch"><button type="button" class="link-btn" data-auth-view="login">' + icon('arrow-left') + ' Back to log in</button></p>' +
        '</form>' +
        '<p class="sr-only" role="status" id="auth-live"></p>' +
      '</div>',
      'auth-dialog'
    );
    authDialog.setAttribute('aria-labelledby', 'auth-title');
    const d = authDialog;

    // Switch views
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-auth-view]');
      if (b) setAuthView(b.dataset.authView, { focus: true, animate: true });
    });

    // Show / hide password (one button per field)
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-toggle-pw]');
      if (!b) return;
      const input = $('#' + b.dataset.togglePw, d);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.setAttribute('aria-pressed', show);
      b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      b.innerHTML = icon(show ? 'eye-off' : 'eye');
    });

    // Copying a new password. Browsers refuse to copy from a hidden password field,
    // so Ctrl/⌘ + C (and X) copy the selection here, and the Copy button copies it all.
    const live = $('#auth-live', d);
    const copied = (msg) => {
      live.textContent = '';
      setTimeout(() => { live.textContent = msg; }, 30);
    };
    d.addEventListener('keydown', (e) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement) || !input.hasAttribute('data-copyable') || input.type !== 'password') return;
      const key = (e.key || '').toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'c' && key !== 'x')) return;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      if (start === end) return;
      e.preventDefault();
      const text = input.value.slice(start, end);
      copyText(text).then((ok) => {
        if (!ok) return;
        if (key === 'x') {
          input.setRangeText('', start, end, 'start');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        copied(key === 'x' ? 'Password cut to the clipboard' : 'Password copied');
      });
    });
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-copy-pw]');
      if (!b) return;
      const input = $('#' + b.dataset.copyPw, d);
      if (!input.value) {
        copied('Type a password first, then copy it.');
        input.focus();
        return;
      }
      const ok = await copyText(input.value);
      copied(ok ? 'Password copied' : 'Couldn’t copy the password. Show it with the eye button and copy it from there.');
      if (!ok) return;
      b.innerHTML = icon('check');
      b.classList.add('is-done');
      clearTimeout(b._timer);
      b._timer = setTimeout(() => { b.innerHTML = icon('copy'); b.classList.remove('is-done'); }, 1600);
    });

    const setError = (input, errorEl, msg) => {
      input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      if (errorEl) errorEl.innerHTML = msg ? icon('alert-circle') + '<span>' + esc(msg) + '</span>' : '';
    };

    // Live password rules (visible before typing)
    const updateRules = (input, listId) => {
      const touched = input.dataset.touched === '1';
      auth.passwordRules(input.value).forEach((r) => {
        const li = $('#' + listId + ' [data-rule="' + r.id + '"]', d);
        li.classList.toggle('ok', r.ok);
        li.classList.toggle('bad', !r.ok && touched && input.value.length > 0);
        li.querySelector('.i').className = 'i i-' + (r.ok ? 'check-circle' : (touched && input.value ? 'x-circle' : 'circle'));
        li.querySelector('.rule-state').textContent = r.ok ? ' (met)' : ' (not met yet)';
      });
    };

    // Live confirmation match
    const updateMatch = (pw, pw2, msgEl, force) => {
      const a = pw.value;
      const b = pw2.value;
      if (!b) { msgEl.className = 'hint'; msgEl.textContent = ''; pw2.removeAttribute('aria-invalid'); return true; }
      if (a === b) {
        msgEl.className = 'success-text';
        msgEl.innerHTML = icon('check-circle') + 'Passwords match';
        pw2.setAttribute('aria-invalid', 'false');
        return true;
      }
      if (force || !a.startsWith(b) || b.length >= a.length) {
        msgEl.className = 'error-text';
        msgEl.innerHTML = icon('alert-circle') + "<span>Passwords don't match. Tap the eye icon to check what you typed.</span>";
        pw2.setAttribute('aria-invalid', 'true');
        return false;
      }
      msgEl.className = 'hint';
      msgEl.textContent = 'Keep typing…';
      return false;
    };

    // ---- Sign up wiring
    const su = $('form[data-view="signup"]', d);
    const suUser = $('#su-username', su);
    const suUserMsg = $('#su-username-msg', su);
    const suEmail = $('#su-email', su);
    const suPw = $('#su-pw', su);
    const suPw2 = $('#su-pw2', su);
    const suMatch = $('#su-match', su);

    const checkUsername = () => {
      const v = suUser.value.trim();
      if (!v) {
        suUserMsg.className = 'hint';
        suUserMsg.textContent = '3–20 characters: letters, numbers, _ and .';
        suUser.removeAttribute('aria-invalid');
        return false;
      }
      const err = auth.usernameError(v);
      if (err) {
        suUserMsg.className = 'error-text';
        suUserMsg.innerHTML = icon('alert-circle') + '<span>' + esc(err) + '</span>';
        suUser.setAttribute('aria-invalid', 'true');
        return false;
      }
      suUserMsg.className = 'success-text';
      suUserMsg.innerHTML = icon('check-circle') + '@' + esc(v.toLowerCase()) + ' is available';
      suUser.setAttribute('aria-invalid', 'false');
      return true;
    };
    suUser.addEventListener('input', util.debounce(checkUsername, 200));
    suEmail.addEventListener('blur', () => { if (suEmail.value) setError(suEmail, $('#su-email-error', su), auth.emailError(suEmail.value)); });
    suEmail.addEventListener('input', () => {
      if (suEmail.getAttribute('aria-invalid') === 'true') setError(suEmail, $('#su-email-error', su), auth.emailError(suEmail.value));
    });
    suPw.addEventListener('input', () => { updateRules(suPw, 'su-rules'); updateMatch(suPw, suPw2, suMatch); });
    suPw.addEventListener('blur', () => { suPw.dataset.touched = '1'; updateRules(suPw, 'su-rules'); });
    suPw2.addEventListener('input', () => updateMatch(suPw, suPw2, suMatch));
    suPw2.addEventListener('blur', () => updateMatch(suPw, suPw2, suMatch, true));

    su.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('#signup-error', su);
      errBox.textContent = '';
      suPw.dataset.touched = '1';
      updateRules(suPw, 'su-rules');
      const userOk = checkUsername() && !!suUser.value.trim();
      if (!suUser.value.trim()) {
        suUserMsg.className = 'error-text';
        suUserMsg.innerHTML = icon('alert-circle') + '<span>Choose a username.</span>';
        suUser.setAttribute('aria-invalid', 'true');
      }
      const emailErr = auth.emailError(suEmail.value) || (auth.emailTaken(suEmail.value) ? 'An account with this email already exists. Log in instead?' : '');
      setError(suEmail, $('#su-email-error', su), emailErr);
      const pwOk = auth.passwordOk(suPw.value);
      suPw.setAttribute('aria-invalid', pwOk ? 'false' : 'true');
      const matchOk = suPw2.value ? updateMatch(suPw, suPw2, suMatch, true) : false;
      if (!suPw2.value) {
        suMatch.className = 'error-text';
        suMatch.innerHTML = icon('alert-circle') + '<span>Type your password again to confirm it.</span>';
        suPw2.setAttribute('aria-invalid', 'true');
      }
      const firstBad = [[suUser, userOk], [suEmail, !emailErr], [suPw, pwOk], [suPw2, matchOk]].find((x) => !x[1]);
      if (firstBad) {
        firstBad[0].focus();
        return;
      }
      const btn = $('button[type="submit"]', su);
      btn.setAttribute('aria-busy', 'true');
      const role = ($('input[name="role"]:checked', su) || {}).value;
      const res = await auth.signup({ username: suUser.value, email: suEmail.value, password: suPw.value, role });
      btn.removeAttribute('aria-busy');
      if (!res.ok) {
        const first = Object.values(res.errors)[0];
        errBox.innerHTML = icon('alert-circle') + '<span>' + esc(first) + '</span>';
        return;
      }
      authSucceeded('Account created. Welcome to Findit, @' + res.user.username + '!');
    });

    // ---- Log in wiring
    const li = $('form[data-view="login"]', d);
    li.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#login-id', li);
      const pw = $('#login-pw', li);
      const err = $('#login-error', li);
      err.textContent = '';
      id.setAttribute('aria-invalid', id.value.trim() ? 'false' : 'true');
      pw.setAttribute('aria-invalid', pw.value ? 'false' : 'true');
      if (!id.value.trim() || !pw.value) {
        err.innerHTML = icon('alert-circle') + '<span>Enter your email or username and your password.</span>';
        (id.value.trim() ? pw : id).focus();
        return;
      }
      const btn = $('button[type="submit"]', li);
      btn.setAttribute('aria-busy', 'true');
      const res = await auth.login(id.value, pw.value);
      btn.removeAttribute('aria-busy');
      if (!res.ok) {
        err.innerHTML = icon('alert-circle') + '<span>' + esc(res.error) + '</span>';
        pw.setAttribute('aria-invalid', 'true');
        pw.focus();
        pw.select();
        return;
      }
      authSucceeded('Welcome back, @' + res.user.username + '!');
    });

    // ---- Forgot password wiring
    const fp = $('form[data-view="forgot"]', d);
    const fpEmail = $('#fp-email', fp);
    const fpEmailErr = $('#fp-email-error', fp);
    const fpPw = $('#fp-pw', fp);
    const fpPw2 = $('#fp-pw2', fp);
    const fpMatch = $('#fp-match', fp);
    // Same email check as signing up: red border and a hint once you leave the field.
    fpEmail.addEventListener('blur', () => { if (fpEmail.value) setError(fpEmail, fpEmailErr, auth.emailError(fpEmail.value)); });
    fpEmail.addEventListener('input', () => {
      if (fpEmail.getAttribute('aria-invalid') === 'true') setError(fpEmail, fpEmailErr, auth.emailError(fpEmail.value));
    });
    fpPw.addEventListener('input', () => { updateRules(fpPw, 'fp-rules'); updateMatch(fpPw, fpPw2, fpMatch); });
    fpPw.addEventListener('blur', () => { fpPw.dataset.touched = '1'; updateRules(fpPw, 'fp-rules'); });
    fpPw2.addEventListener('input', () => updateMatch(fpPw, fpPw2, fpMatch));
    fpPw2.addEventListener('blur', () => updateMatch(fpPw, fpPw2, fpMatch, true));
    fp.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#forgot-error', fp);
      err.textContent = '';
      const email = fpEmail;
      const user = $('#fp-username', fp);
      fpPw.dataset.touched = '1';
      updateRules(fpPw, 'fp-rules');
      const emailErr = auth.emailError(email.value);
      setError(email, fpEmailErr, emailErr);
      user.setAttribute('aria-invalid', user.value.trim() ? 'false' : 'true');
      if (emailErr) {
        email.focus();
        return;
      }
      if (!user.value.trim()) {
        err.innerHTML = icon('alert-circle') + '<span>Enter your username too.</span>';
        user.focus();
        return;
      }
      if (!auth.passwordOk(fpPw.value)) { fpPw.focus(); return; }
      if (!updateMatch(fpPw, fpPw2, fpMatch, true) || !fpPw2.value) {
        if (!fpPw2.value) {
          fpMatch.className = 'error-text';
          fpMatch.innerHTML = icon('alert-circle') + '<span>Type the new password again to confirm it.</span>';
        }
        fpPw2.focus();
        return;
      }
      const btn = $('button[type="submit"]', fp);
      btn.setAttribute('aria-busy', 'true');
      const res = await auth.resetPassword({ email: email.value, username: user.value, password: fpPw.value });
      btn.removeAttribute('aria-busy');
      if (!res.ok) {
        err.innerHTML = icon('alert-circle') + '<span>' + esc(res.error) + '</span>';
        return;
      }
      authSucceeded('Password updated. You’re logged in as @' + res.user.username + '.');
    });

    d.addEventListener('close', () => {
      if (d.returnValue !== 'success') pendingAction = null;
      // Hide any revealed passwords when the dialog closes.
      $$('[data-toggle-pw]', d).forEach((b) => {
        const input = $('#' + b.dataset.togglePw, d);
        if (input.type === 'text') b.click();
      });
    });
  }

  /* Switching between log in / sign up / reset: the old form slides out, the new one
     slides in from the side you're heading to, and the dialog grows or shrinks to fit. */
  const VIEW_ORDER = { login: 0, signup: 1, forgot: 1 };
  let authView = 'login';
  let viewAnims = [];
  let viewCleanup = null;

  function setAuthView(view, { focus = false, animate = false } = {}) {
    const d = authDialog;
    // A switch while the last one is still moving: settle everything at once.
    viewAnims.forEach((a) => a.cancel());
    viewAnims = [];
    if (viewCleanup) viewCleanup();
    const body = $('.dialog-body', d);
    const from = $('.auth-form[data-view="' + authView + '"]', d);
    const to = $('.auth-form[data-view="' + view + '"]', d);
    const motion = animate && view !== authView && d.open && !reducedMotion();
    const h0 = motion ? body.getBoundingClientRect().height : 0;
    const fromTop = motion ? from.offsetTop : 0;
    const dir = VIEW_ORDER[view] > VIEW_ORDER[authView] ? 1 : -1;
    authView = view;

    $$('.auth-form', d).forEach((f) => { f.hidden = f !== to; });
    $('.auth-tabs', d).hidden = view === 'forgot';
    $$('.auth-tabs button', d).forEach((b) => b.setAttribute('aria-pressed', b.dataset.authView === view));
    const titles = { login: 'Welcome back', signup: 'Join Find<span class="accent-it">it</span>', forgot: 'Reset your password' };
    $('#auth-title', d).innerHTML = titles[view];

    if (motion) {
      const h1 = body.getBoundingClientRect().height;
      const ease = 'cubic-bezier(0.3, 0.7, 0.2, 1)';
      body.classList.add('is-switching');
      // Keep the old form on screen (inert, out of the flow) while it slides away.
      from.hidden = false;
      from.inert = true;
      Object.assign(from.style, { position: 'absolute', top: fromTop + 'px', left: to.offsetLeft + 'px', width: to.offsetWidth + 'px' });
      const out = from.animate(
        [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(' + (-dir * 36) + 'px)' }],
        { duration: 180, easing: 'ease-in', fill: 'forwards' });
      const grow = body.animate([{ height: h0 + 'px' }, { height: h1 + 'px' }], { duration: 300, easing: ease });
      const enter = to.animate(
        [{ opacity: 0, transform: 'translateX(' + (dir * 36) + 'px)' }, { opacity: 1, transform: 'none' }],
        { duration: 300, delay: 60, easing: ease, fill: 'backwards' });
      const title = $('#auth-title', d).animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
      viewAnims = [out, grow, enter, title];
      const cleanup = () => {
        if (viewCleanup !== cleanup) return;
        viewCleanup = null;
        out.cancel();
        from.hidden = from !== $('.auth-form[data-view="' + authView + '"]', d);
        from.inert = false;
        from.removeAttribute('style');
        body.classList.remove('is-switching');
      };
      viewCleanup = cleanup;
      grow.onfinish = cleanup;
    }

    if (focus) {
      const first = $('input:not([type=radio])', to);
      if (first) first.focus({ preventScroll: true });
    }
  }

  function openAuth(view, { reason, onSuccess } = {}) {
    if (!authDialog) buildAuthDialog();
    pendingAction = onSuccess || null;
    const r = $('#auth-reason', authDialog);
    r.hidden = !reason;
    if (reason) $('.reason-text', r).textContent = REASONS[reason] || reason;
    $$('.error-text[role="alert"]', authDialog).forEach((e) => { e.textContent = ''; });
    setAuthView(view || 'login');
    authDialog.returnValue = '';
    authDialog._open();
    const first = $('.auth-form:not([hidden]) input:not([type=radio])', authDialog);
    if (first) first.focus();
  }

  function authSucceeded(message) {
    $$('form', authDialog).forEach((f) => f.reset());
    $$('.pw-rules li', authDialog).forEach((l) => { l.className = ''; l.querySelector('.i').className = 'i i-circle'; });
    $$('#su-match, #fp-match', authDialog).forEach((m) => { m.className = 'hint'; m.textContent = ''; });
    $$('input', authDialog).forEach((i) => { i.removeAttribute('aria-invalid'); delete i.dataset.touched; });
    const msg = $('#su-username-msg', authDialog);
    msg.className = 'hint';
    msg.textContent = '3–20 characters: letters, numbers, _ and .';
    const action = pendingAction;
    pendingAction = null;
    authDialog.close('success');
    toast(message, { type: 'success' });
    if (action) setTimeout(action, 0);
  }

  /* What a suspended member can't do, as in "so you can't vote right now". */
  const PARTICIPATION = { vote: 'vote', comment: 'comment', post: 'post', solve: 'save solutions' };

  function suspendedText(r, verb) {
    return 'Your account is suspended until ' + util.fullDate(r.until) + ', so you can’t ' + verb + ' right now. You can still read posts.';
  }

  /**
   * Run `fn` now if logged in; otherwise ask the visitor to log in first, then run it.
   * Suspended members are stopped (with a message) from voting, commenting and posting.
   */
  function requireAuth(reason, fn) {
    const me = auth.current();
    if (me) {
      if (PARTICIPATION[reason] && me.restriction) {
        toast(suspendedText(me.restriction, PARTICIPATION[reason]), { type: 'error', duration: 7000 });
        return false;
      }
      fn();
      return true;
    }
    openAuth('login', { reason, onSuccess: () => requireAuth(reason, fn) });
    return false;
  }

  /* ======================================================================
   * Shell: header, theme, navigation, user menu
   * ==================================================================== */

  function currentTheme() {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }

  function applyThemeButtons() {
    const t = currentTheme();
    $$('.theme-toggle').forEach((b) => {
      b.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      b.setAttribute('title', t === 'dark' ? 'Light theme' : 'Dark theme');
      const label = b.querySelector('.btn-label');
      b.querySelector('.i').className = 'i i-' + (t === 'dark' ? 'sun' : 'moon');
      if (label) label.textContent = t === 'dark' ? 'Light theme' : 'Dark theme';
    });
  }

  function toggleTheme() {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    // Switch instantly instead of animating every colour transition on the page.
    const root = document.documentElement;
    root.classList.add('no-transitions');
    root.dataset.theme = next;
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('no-transitions')));
    store.set('theme', next);
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = next === 'dark' ? '#0b1220' : '#f3f5f9';
    applyThemeButtons();
  }

  /** Category links in the left sidebar, with post counts. `counts` defaults to all posts. */
  function renderCategoryNav(counts, activeCat) {
    const list = $('#category-nav');
    if (!list) return;
    let all = counts;
    if (!all) {
      all = {};
      db.posts().forEach((p) => { all[p.category] = (all[p.category] || 0) + 1; });
    }
    list.innerHTML = taxonomy.categories.map((c) => {
      const count = all[c.id] || 0;
      return '<li><a class="nav-link' + (count === 0 ? ' is-empty' : '') + '" href="' + feedUrl({ cat: c.id }) + '" data-nav-cat="' + c.id + '"' +
        (activeCat === c.id ? ' aria-current="page"' : '') + '>' +
        '<span class="cat-icon" data-cat="' + c.id + '">' + icon(c.icon) + '</span><span class="label-text">' + esc(c.label) + '</span>' +
        '<span class="nav-count"><span class="sr-only">(</span>' + count + '<span class="sr-only"> ' + (count === 1 ? 'post' : 'posts') + ')</span></span></a></li>';
    }).join('');
  }

  /** Mark one sidebar link as the current page ('home', 'saved', 'profile', 'guidelines' or null). */
  function setCurrentNav(key) {
    $$('#sidebar [data-nav] > a').forEach((a) => {
      if (a.parentElement.dataset.nav === key) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  /** A toast that survives a page navigation (e.g. "Post deleted" → back to the feed). */
  function flash(message, type) {
    try { sessionStorage.setItem('findit.flash', JSON.stringify({ message, type })); } catch (e) { /* ignore */ }
  }
  function showFlash() {
    let f = null;
    try {
      f = JSON.parse(sessionStorage.getItem('findit.flash') || 'null');
      sessionStorage.removeItem('findit.flash');
    } catch (e) { f = null; }
    if (f && f.message) toast(f.message, { type: f.type || 'info' });
  }

  /** Open reports plus unread contact messages: what's waiting for the staff. */
  function staffQueue() {
    return db.isStaff() ? db.openReportCount() + db.unreadMessageCount() : 0;
  }

  function renderUserArea() {
    const user = auth.current();
    const banned = auth.takeBanNotice();
    if (banned) {
      toast('@' + banned + ' was banned by a moderator, so it was logged out' + (user ? '. You’re now using @' + user.username + '.' : '.'), { type: 'error', duration: 8000 });
    }
    document.documentElement.dataset.auth = user ? 'in' : 'out';
    const btn = $('.user-menu-btn');
    const menu = $('#user-menu');
    $$('[data-nav="profile"]').forEach((li) => { li.hidden = !user; });
    const staff = !!user && db.isStaff();
    const queue = staff ? staffQueue() : 0;
    $$('[data-nav="admin"]').forEach((li) => {
      li.hidden = !staff;
      const count = $('.nav-count', li);
      if (count) count.innerHTML = queue ? queue + '<span class="sr-only"> waiting for review</span>' : '';
    });
    renderBanners();
    if (!user || !btn) return;
    // The name comes from hidden text rather than aria-label, so it can't disagree with what's visible.
    btn.innerHTML = avatar(user.username) + icon('chevron-down') + '<span class="sr-only">Account menu for @' + esc(user.username) + '</span>';
    btn.removeAttribute('aria-label');
    $$('[data-nav="profile"] a').forEach((a) => { a.href = 'user.html?u=' + encodeURIComponent(user.username); });
    const others = auth.accounts().filter((a) => a.username !== user.username);
    const switcher = others.map((a) => {
      const unread = db.unreadCount(a.username);
      return '<button type="button" class="menu-item account-item" role="menuitem" data-switch="' + esc(a.username) + '">' +
        avatar(a.username) + '<span class="account-name">Switch to @' + esc(a.username) + '</span>' +
        (unread ? '<span class="menu-badge">' + (unread > 9 ? '9+' : unread) + '<span class="sr-only"> unread notifications</span></span>' : '') +
        '</button>';
    }).join('');
    const staffLabel = user.staff ? taxonomy.staffRoles[user.staff].label : '';
    menu.innerHTML =
      '<div class="menu-head">' + avatar(user.username) + '<div><strong>@' + esc(user.username) + '</strong><span>' +
        util.compact(db.reputation(user.username)) + ' reputation · ' + esc(staffLabel || taxonomy.role(user.role).label) + '</span></div></div>' +
      '<a class="menu-item" role="menuitem" href="user.html?u=' + encodeURIComponent(user.username) + '">' + icon('nav-profile') + 'Your profile</a>' +
      '<a class="menu-item" role="menuitem" href="index.html?saved=1">' + icon('nav-saved') + 'Saved posts</a>' +
      '<a class="menu-item" role="menuitem" href="sandbox.html">' + icon('nav-sandbox') + 'Code sandbox</a>' +
      '<a class="menu-item" role="menuitem" href="settings.html">' + icon('settings') + 'Settings</a>' +
      (staff
        ? '<a class="menu-item" role="menuitem" href="admin.html">' + icon('nav-admin') + 'Admin panel' +
          (queue ? '<span class="menu-badge">' + (queue > 9 ? '9+' : queue) + '<span class="sr-only"> waiting for review</span></span>' : '') + '</a>'
        : '') +
      '<div class="menu-sep" role="separator"></div>' +
      (others.length ? '<div role="group" aria-label="Other accounts on this device"><div class="menu-label" aria-hidden="true">Other accounts</div>' + switcher + '</div>' : '') +
      '<button type="button" class="menu-item" role="menuitem" data-action="add-account">' + icon('user-plus') + 'Add another account</button>' +
      '<div class="menu-sep" role="separator"></div>' +
      '<button type="button" class="menu-item" role="menuitem" data-action="logout">' + icon('logout') +
        (others.length ? 'Log out of @' + esc(user.username) : 'Log out') + '</button>' +
      (others.length ? '<button type="button" class="menu-item" role="menuitem" data-action="logout-all">' + icon('logout') + 'Log out of all accounts</button>' : '');
    renderNotifBadge();
  }

  /* ======================================================================
   * Notifications: a bell in the header with an unread count and a panel.
   * ==================================================================== */

  /* Notifications about something on a post, which vanish if the post does. */
  const POST_NOTIFS = ['comment', 'reply', 'solution', 'accepted', 'solved', 'helpful'];
  const MOD_NOTIFS = ['removed', 'sanction', 'lifted', 'role', 'report-update', 'message-reply'];

  function reasonText(id) {
    const r = taxonomy.reason(id);
    return r ? ' (' + esc(r.label.toLowerCase()) + ')' : '';
  }

  function notifText(n, post) {
    const who = '<strong>@' + esc(n.actor || '') + '</strong>';
    const title = '<strong>' + esc(post ? post.title : n.title || 'a post') + '</strong>';
    const what = n.kind === 'c' ? 'comment' : 'post';
    switch (n.type) {
      case 'comment': return who + ' commented on your post ' + title;
      case 'reply': return who + ' replied to your comment on ' + title;
      case 'solution': return who + ' shared a solution to your challenge ' + title;
      case 'accepted': return n.byStaff
        ? who + ', a moderator, marked your answer on ' + title + ' as the best answer'
        : who + ' accepted your answer on ' + title;
      case 'helpful': return who + ', a moderator, marked your solution to ' + title + ' as a helpful solution';
      case 'solved': return who + ' solved your challenge ' + title;
      case 'removed': return 'A moderator removed your ' + what + (n.kind === 'c' ? ' on ' : ' ') + title + reasonText(n.reason) +
        '. If you think this is a mistake, contact us.';
      case 'sanction':
        if (n.sanction === 'warning') return 'A moderator sent you a <strong>warning</strong>' + reasonText(n.reason) + '. Please read the community guidelines.';
        if (n.sanction === 'penalty') return 'A moderator took away <strong>' + esc(n.points) + ' reputation</strong>' + reasonText(n.reason) + '.';
        if (n.sanction === 'suspension') return 'Your account is <strong>suspended until ' + esc(util.fullDate(n.until)) + '</strong>' + reasonText(n.reason) + '. You can read posts, but you can’t post, comment or vote until then.';
        return 'Your account was <strong>banned</strong>' + reasonText(n.reason) + '.';
      case 'lifted':
        if (n.sanction === 'penalty') return 'A moderator gave back the <strong>' + esc(n.points) + ' reputation</strong> they took away.';
        return 'A moderator lifted your ' + (n.sanction === 'ban' ? 'ban' : 'suspension') + '. Welcome back!';
      case 'role':
        if (n.role === 'admin') return n.first
          ? 'Findit now has moderators and admins. As the oldest account in this browser, <strong>you’re its admin</strong>.'
          : 'You’re now an <strong>admin</strong> of Findit. The admin panel is in your account menu.';
        if (n.role === 'moderator') return 'You’re now a <strong>moderator</strong>. Reports and moderation tools are in the admin panel.';
        return 'You’re no longer a moderator or admin of Findit. Thanks for your help!';
      case 'report-update': return n.outcome === 'dismissed'
        ? 'A moderator reviewed the ' + what + ' you reported on ' + title + ' and found it doesn’t break the rules.'
        : 'Thanks for your report. A moderator reviewed the ' + what + ' you reported on ' + title + ' and took action.';
      case 'message-reply': return 'The Findit team replied to your message.';
      default: return n.admin
        ? 'Welcome to Findit! You’re the first account in this browser, so you’re also its <strong>admin</strong>: the admin panel has reports, members and insights.'
        : 'Welcome to Findit! Read the community guidelines to see how things work, or try a coding challenge.';
    }
  }

  function notifHref(n, post) {
    if (post === undefined) post = n.postId ? db.post(n.postId) : null;
    const postLink = post
      ? 'post.html?id=' + encodeURIComponent(n.postId) + (n.commentId ? '#comment-' + encodeURIComponent(n.commentId) : '')
      : '';
    switch (n.type) {
      case 'welcome': return n.admin ? 'admin.html' : 'guidelines.html';
      case 'role': return n.role === 'member' ? 'guidelines.html#moderation' : 'admin.html';
      case 'removed': return 'help.html#contact';
      case 'sanction': case 'lifted': return 'guidelines.html#moderation';
      case 'report-update': return postLink || 'guidelines.html#moderation';
      case 'message-reply': return 'help.html#your-messages';
      default: return postLink;
    }
  }

  function notifItems() {
    const comments = new Map(db.allComments().map((c) => [c.id, c]));
    return db.notifications().map((n) => {
      const post = n.postId ? db.post(n.postId) : null;
      if (POST_NOTIFS.includes(n.type) && !post) return ''; // the post was deleted
      const c = n.commentId ? comments.get(n.commentId) : null;
      let excerpt = c && !c.deleted && POST_NOTIFS.includes(n.type) && !['solution', 'accepted', 'helpful'].includes(n.type) ? util.excerpt(c.body, 110) : '';
      if (n.type === 'message-reply') excerpt = n.excerpt || '';
      if ((n.type === 'removed' || n.type === 'sanction') && n.note) excerpt = '“' + n.note + '”';
      const brand = MOD_NOTIFS.includes(n.type) ? 'shield' : 'nav-bell';
      return '<li><a class="notif-item' + (n.read ? '' : ' is-unread') + '" href="' + notifHref(n, post) + '" data-notif="' + esc(n.id) + '">' +
        (n.actor ? avatar(n.actor) : '<span class="avatar notif-brand" aria-hidden="true">' + icon(brand) + '</span>') +
        '<span class="notif-body">' + (n.read ? '' : '<span class="sr-only">New: </span>') +
          '<span class="notif-text">' + notifText(n, post) + '</span>' +
          (excerpt ? '<span class="notif-excerpt">' + esc(excerpt) + '</span>' : '') +
          '<span class="notif-time">' + util.timeAgo(n.at) + '</span>' +
        '</span>' +
        (n.read ? '' : '<span class="notif-dot" aria-hidden="true"></span>') +
        '</a></li>';
    }).join('');
  }

  function renderNotifPanel() {
    const panel = $('#notif-panel');
    if (!panel || !auth.current()) return;
    const items = notifItems();
    const unread = db.unreadCount();
    panel.innerHTML =
      '<div class="notif-head"><h2 class="notif-title" id="notif-title" tabindex="-1">Notifications</h2>' +
        (unread ? '<button type="button" class="link-btn" data-notif-read-all>Mark all as read</button>' : '') + '</div>' +
      (items
        ? '<ul class="notif-list" aria-labelledby="notif-title">' + items + '</ul>'
        : '<div class="notif-empty">' + icon('nav-bell') + '<p><strong>No notifications yet</strong></p><p>When someone comments on your posts, replies to you or solves your challenges, you’ll see it here.</p></div>');
  }

  let lastUnread = null;
  function renderNotifBadge() {
    const btn = $('.notif-btn');
    if (!btn) return;
    const user = auth.current();
    const unread = user ? db.unreadCount() : 0;
    const badge = $('.notif-count', btn);
    badge.hidden = !unread;
    badge.textContent = unread > 9 ? '9+' : String(unread);
    btn.setAttribute('aria-label', unread ? 'Notifications, ' + unread + ' unread' : 'Notifications');
    const panel = $('#notif-panel');
    if (panel && !panel.hidden) renderNotifPanel();
    lastUnread = user ? unread : null;
  }

  function setupNotifications() {
    const btn = $('.notif-btn');
    const panel = $('#notif-panel');
    if (!btn || !panel) return;
    const open = () => {
      renderNotifPanel();
      panel.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      $('#notif-title', panel).focus();
    };
    const close = (refocus) => {
      if (panel.hidden) return;
      panel.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      if (refocus) btn.focus();
    };
    btn.addEventListener('click', () => (panel.hidden ? open() : close()));
    document.addEventListener('click', (e) => {
      if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) close();
    });
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
    });
    // It's a non-modal panel: tabbing out of it closes it.
    panel.addEventListener('focusout', (e) => {
      if (e.relatedTarget && !panel.contains(e.relatedTarget) && e.relatedTarget !== btn) close();
    });
    panel.addEventListener('click', (e) => {
      if (e.target.closest('[data-notif-read-all]')) {
        db.markRead();
        $('#notif-title', panel).focus();
        return;
      }
      const item = e.target.closest('[data-notif]');
      if (item) {
        db.markRead([item.dataset.notif]);
        close();
        // Same post, different comment: the page won't reload, so jump there ourselves.
        const url = new URL(item.href, location.href);
        if (url.pathname === location.pathname && url.search === location.search && url.hash) {
          e.preventDefault();
          history.replaceState(null, '', url.hash);
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        }
      }
    });

    events.on('notifications', (recipient) => {
      const before = lastUnread;
      renderNotifBadge();
      renderUserArea();
      // Something new arrived from another tab (core sends no recipient then): say so.
      if (recipient === undefined && before !== null && lastUnread > before && panel.hidden) {
        const n = db.notifications().find((x) => !x.read);
        const post = n && n.postId ? db.post(n.postId) : null;
        if (n) {
          const tmp = document.createElement('div');
          tmp.innerHTML = notifText(n, post);
          toast(tmp.textContent, { type: 'info', action: { label: 'View', onClick: () => { location.href = notifHref(n); } } });
        }
      }
    });
  }

  function setupUserMenu() {
    const btn = $('.user-menu-btn');
    const menu = $('#user-menu');
    if (!btn || !menu) return;
    const items = () => $$('.menu-item', menu);
    const open = () => {
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      const first = items()[0];
      if (first) first.focus();
    };
    const close = (refocus) => {
      if (menu.hidden) return;
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      if (refocus) btn.focus();
    };
    btn.addEventListener('click', () => (menu.hidden ? open() : close()));
    document.addEventListener('click', (e) => {
      if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) close();
    });
    menu.addEventListener('keydown', (e) => {
      const list = items();
      const i = list.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
      else if (e.key === 'Tab') close();
    });
    menu.addEventListener('click', (e) => {
      const sw = e.target.closest('[data-switch]');
      if (sw) {
        close(true);
        const name = sw.dataset.switch;
        if (auth.switchTo(name)) {
          const unread = db.unreadCount(name);
          toast('Switched to @' + name + (unread ? '. You have ' + util.plural(unread, 'unread notification') + '.' : '.'), { type: 'success' });
        }
        return;
      }
      if (e.target.closest('[data-action="add-account"]')) {
        close(true);
        openAuth('login', { reason: 'add-account' });
        return;
      }
      if (e.target.closest('[data-action="logout"]')) {
        close();
        const was = auth.current();
        const next = auth.logout();
        if (next) {
          btn.focus();
          toast('Logged out of @' + was.username + '. You’re now using @' + next.username + '.', { type: 'info' });
        } else toast("You've been logged out.", { type: 'info' });
        return;
      }
      if (e.target.closest('[data-action="logout-all"]')) {
        close();
        auth.logoutAll();
        toast("You've been logged out of all accounts.", { type: 'info' });
      }
    });
  }

  function setupDrawer() {
    const toggle = $('.nav-toggle');
    const sidebar = $('#sidebar');
    if (!toggle || !sidebar) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop';
    document.body.appendChild(backdrop);
    const outside = () => $$('.topbar, .main, .aside');
    const open = () => {
      sidebar.classList.add('is-open');
      backdrop.classList.add('is-open');
      toggle.setAttribute('aria-expanded', 'true');
      outside().forEach((el) => { el.inert = true; });
      document.body.style.overflow = 'hidden';
      const first = $('a, button', sidebar);
      if (first) first.focus();
    };
    const close = (refocus) => {
      if (!sidebar.classList.contains('is-open')) return;
      sidebar.classList.remove('is-open');
      backdrop.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      outside().forEach((el) => { el.inert = false; });
      document.body.style.overflow = '';
      if (refocus) toggle.focus();
    };
    toggle.addEventListener('click', open);
    backdrop.addEventListener('click', () => close(true));
    $$('[data-drawer-close]', sidebar).forEach((b) => b.addEventListener('click', () => close(true)));
    sidebar.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(true); });
    sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) close(false); });
    const mq = window.matchMedia('(min-width: 800px)');
    const onChange = () => { if (mq.matches) close(false); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    F.ui.closeDrawer = close;
  }

  function setupSearch(page) {
    const form = $('#search-form');
    const input = $('#search-input');
    const clear = $('.search-clear');
    const topbar = $('.topbar');
    if (!form || !input) return;
    const syncClear = () => { if (clear) clear.hidden = !input.value; };
    input.addEventListener('input', syncClear);
    if (clear) {
      clear.addEventListener('click', () => {
        input.value = '';
        syncClear();
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    form.addEventListener('submit', (e) => {
      if (page === 'home') {
        e.preventDefault();
        input.blur();
        return;
      }
      if (!input.value.trim()) {
        e.preventDefault();
        input.focus();
      }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (input.value) {
          input.value = '';
          syncClear();
          input.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          input.blur();
          topbar.classList.remove('search-open');
        }
      }
    });
    // "/" focuses search from anywhere (except while typing).
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (window.matchMedia('(max-width: 799px)').matches) topbar.classList.add('search-open');
      input.focus();
      input.select();
    });
    const toggle = $('.search-toggle');
    if (toggle) {
      toggle.addEventListener('click', () => {
        topbar.classList.add('search-open');
        toggle.setAttribute('aria-expanded', 'true');
        input.focus();
      });
    }
    const closeBtn = $('.search-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        topbar.classList.remove('search-open');
        if (toggle) {
          toggle.setAttribute('aria-expanded', 'false');
          toggle.focus();
        }
      });
    }
    syncClear();
  }

  /* ======================================================================
   * Banners at the top of every page: the admins' announcement, and a note
   * for a suspended member about what they can't do and until when.
   * ==================================================================== */

  function renderBanners() {
    const main = $('#main');
    if (!main) return;
    let box = $('#site-banners');
    if (!box) {
      box = document.createElement('div');
      box.id = 'site-banners';
      box.className = 'site-banners';
      main.prepend(box);
    }
    const me = auth.current();
    const r = me && me.restriction;
    let html = '';
    if (r && r.type === 'suspension') {
      const reason = taxonomy.reason(r.reason);
      html += '<div class="notice warning account-notice">' + icon('lock') + '<span><strong>Your account is suspended until ' + esc(util.fullDate(r.until)) + '.</strong> ' +
        'You can read posts, but you can’t post, comment or vote until then' + (reason ? ' (' + esc(reason.label.toLowerCase()) + ')' : '') + '. ' +
        '<a href="help.html#contact">Contact us</a> if you think this is a mistake.</span></div>';
    }
    const a = db.site().announcement;
    if (a && store.get('dismissedAnnouncement', '') !== a.id) {
      const ic = a.tone === 'warning' ? 'alert-circle' : a.tone === 'success' ? 'check-circle' : 'info';
      html += '<section class="announcement tone-' + esc(a.tone) + '" aria-label="Announcement from the Findit team">' + icon(ic) +
        '<p><strong>Announcement</strong> ' + esc(a.text) + '</p>' +
        '<button type="button" class="btn-icon sm" data-dismiss-announcement="' + esc(a.id) + '" aria-label="Dismiss announcement">' + icon('x') + '</button></section>';
    }
    box.innerHTML = html;
    box.hidden = !html;
  }

  function setupBanners() {
    document.addEventListener('click', (e) => {
      const b = e.target instanceof Element && e.target.closest('[data-dismiss-announcement]');
      if (!b) return;
      store.set('dismissedAnnouncement', b.dataset.dismissAnnouncement);
      renderBanners();
      const main = $('#main');
      if (main) main.focus({ preventScroll: true });
    });
    events.on('site', renderBanners);
  }

  /* ======================================================================
   * Awards: a toast when the logged-in member reaches a new tier.
   * ==================================================================== */

  const checkAwards = util.debounce(() => {
    const gained = db.checkAwards();
    if (!gained.length) return;
    const name = (a) => a.label + ' (' + a.tierInfo.label + ')';
    toast(gained.length === 1
      ? 'New award: ' + name(gained[0]) + '. You’ll find it on your profile.'
      : 'You earned ' + gained.length + ' new awards: ' + gained.map(name).join(', ') + '. See them on your profile.',
    { type: 'success', duration: 6000 });
  }, 400);

  /* ======================================================================
   * Popup menus: the "⋯" (More actions) menus on posts and comments.
   * items: [{ label, icon, onSelect, danger }] and { separator: true }.
   * The button sits in a positioned wrapper (.more-wrap); the menu opens under it.
   * ==================================================================== */

  let popup = null;

  function closePopup(refocus) {
    if (!popup) return;
    const { menu, button } = popup;
    popup = null;
    menu.remove();
    button.setAttribute('aria-expanded', 'false');
    if (refocus && document.contains(button)) button.focus();
  }

  function openPopup(button, items) {
    const again = popup && popup.button === button;
    closePopup();
    if (again) return; // a second click closes it
    const wrap = button.parentElement;
    const menu = document.createElement('div');
    menu.className = 'menu popup-menu';
    menu.id = 'popup-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', button.getAttribute('aria-label') || 'Actions');
    menu.innerHTML = items.map((it, i) => (it.separator
      ? '<div class="menu-sep" role="separator"></div>'
      : '<button type="button" class="menu-item' + (it.danger ? ' is-danger' : '') + '" role="menuitem" data-i="' + i + '">' + icon(it.icon) + '<span>' + esc(it.label) + '</span></button>')).join('');
    wrap.appendChild(menu);
    button.setAttribute('aria-expanded', 'true');
    button.setAttribute('aria-controls', 'popup-menu');
    popup = { menu, button, items };

    // Keep it on screen: shift it sideways, and open upwards when there's no room below.
    const vw = document.documentElement.clientWidth;
    const wr = wrap.getBoundingClientRect();
    let r = menu.getBoundingClientRect();
    if (r.left < 8 || r.right > vw - 8) {
      const left = Math.max(8, Math.min(vw - 8 - r.width, wr.right - r.width));
      menu.style.right = 'auto';
      menu.style.left = (left - wr.left) + 'px';
    }
    r = menu.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8 && wr.top > r.height + 16) {
      menu.style.top = 'auto';
      menu.style.bottom = 'calc(100% + 6px)';
    }

    const list = () => $$('.menu-item', menu);
    list()[0].focus();
    menu.addEventListener('keydown', (e) => {
      const all = list();
      const i = all.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePopup(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); all[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); all[all.length - 1].focus(); }
      else if (e.key === 'Tab') closePopup();
    });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      const item = items[+b.dataset.i];
      closePopup(true);
      item.onSelect();
    });
  }

  document.addEventListener('click', (e) => {
    if (popup && !popup.menu.contains(e.target) && !popup.button.contains(e.target)) closePopup();
  });

  /* ======================================================================
   * Segmented controls: one highlight ("thumb") slides to the pressed option.
   * Works for every .seg on the page, including ones rendered later, because it
   * follows aria-pressed / aria-selected instead of needing extra calls.
   * ==================================================================== */

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function placeThumb(seg, animate) {
    const thumb = seg._thumb;
    if (!seg.contains(thumb)) seg.prepend(thumb); // the seg's buttons were re-rendered
    const on = $$('button', seg).find((b) => !b.hidden &&
      (b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true'));
    if (!on || !on.offsetWidth) {
      thumb.classList.remove('is-on');
      return;
    }
    // Appearing (or resizing) jumps straight into place; only a change of option slides.
    const slide = animate && thumb.classList.contains('is-on') && !reducedMotion();
    if (!slide) thumb.classList.remove('is-ready');
    thumb.style.setProperty('--thumb-x', on.offsetLeft + 'px');
    thumb.style.setProperty('--thumb-y', on.offsetTop + 'px');
    thumb.style.setProperty('--thumb-w', on.offsetWidth + 'px');
    thumb.style.setProperty('--thumb-h', on.offsetHeight + 'px');
    thumb.classList.add('is-on');
    if (!slide) {
      void thumb.offsetWidth; // apply the jump before turning transitions back on
      thumb.classList.add('is-ready');
    }
  }

  function enhanceSeg(seg) {
    const thumb = document.createElement('span');
    thumb.className = 'seg-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    seg._thumb = thumb;
    seg.prepend(thumb);
    seg.classList.add('has-thumb');
    new MutationObserver(() => placeThumb(seg, true))
      .observe(seg, { attributes: true, subtree: true, attributeFilter: ['aria-pressed', 'aria-selected', 'hidden'] });
    if ('ResizeObserver' in window) new ResizeObserver(() => placeThumb(seg, false)).observe(seg);
    placeThumb(seg, false);
  }

  function setupSegs() {
    const scan = () => $$('.seg:not(.has-thumb)').forEach(enhanceSeg);
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; scan(); });
    }).observe(document.body, { childList: true, subtree: true });
    scan();
  }

  function initShell({ page }) {
    setupSegs();
    applyThemeButtons();
    $$('.theme-toggle').forEach((b) => b.addEventListener('click', toggleTheme));
    $$('[data-auth-open]').forEach((b) => b.addEventListener('click', () => openAuth(b.dataset.authOpen)));
    $$('[data-nav="saved"] a').forEach((a) => {
      a.addEventListener('click', (e) => {
        if (auth.current()) return;
        e.preventDefault();
        openAuth('login', { reason: 'saved', onSuccess: () => { location.href = 'index.html?saved=1'; } });
      });
    });
    setupSearch(page);
    setupDrawer();
    setupUserMenu();
    setupNotifications();
    setupBanners();
    renderUserArea();
    if (page !== 'home') renderCategoryNav(null, null);
    if (page === 'guidelines' || page === 'sandbox' || page === 'help' || page === 'admin') setCurrentNav(page);
    showFlash();

    events.on('auth', renderUserArea);
    // The staff's queue (reports, messages) and sanctions change the menu, the sidebar and the banners.
    events.on('moderation', renderUserArea);
    events.on('messages', renderUserArea);
    ['auth', 'votes', 'comments', 'posts', 'solves', 'moderation', 'external-change'].forEach((name) => events.on(name, checkAwards));
    setTimeout(checkAwards, 600);
    let warned = false;
    events.on('storage-error', () => {
      if (warned) return;
      warned = true;
      toast("Your browser isn't letting Findit save data, so changes will be lost when you leave.", { type: 'error', duration: 8000 });
    });
    auth.migrateLegacy().catch(() => {});
    bindVotes(document);
  }

  // Shortcut hints: ⌘ on Apple devices, Ctrl elsewhere (both keys work everywhere).
  const modKey = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';

  F.ui = {
    modKey, $, $$, icon, avatar, avatarWith, avatarHue, imageUrl, processImage, roleBadge, staffBadge, statusPill, timeHtml, feedUrl, catPill, langPill, tagPill, diffPill, highlightText,
    voteHtml, syncVoteControls, postCard, emptyState, toast, flash, confirm, makeDialog, copyText, openPopup, closePopup,
    openAuth, requireAuth, renderCategoryNav, setCurrentNav, renderUserArea, reducedMotion,
  };

  // Every page has <body data-page="…">; set up the shared header and sidebar.
  initShell({ page: document.body.dataset.page || '' });
})();
