/*
 * Findit core: utilities, storage, data model, search and accounts.
 * No DOM code lives here. Every page loads this file after js/data.js.
 */
(function () {
  'use strict';

  const F = (window.Findit = window.Findit || {});
  const seed = F.seed;

  /* ======================================================================
   * Utilities
   * ==================================================================== */

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  const util = {
    /** Escape text for safe use inside HTML (content and attribute values). */
    esc(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ESCAPES[c]);
    },

    escapeRegExp(s) {
      return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    },

    /** Lower-case and strip accents, for forgiving comparisons. */
    normalize(s) {
      return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    },

    uid(prefix) {
      return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    },

    hash(s) {
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    },

    plural(n, word, pluralWord) {
      return n + ' ' + (n === 1 ? word : pluralWord || word + 's');
    },

    /** 1240 → "1.2k", 12500 → "13k" */
    compact(n) {
      const abs = Math.abs(n);
      if (abs < 1000) return String(n);
      if (abs < 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
      if (abs < 1e6) return Math.round(n / 1000) + 'k';
      return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    },

    timeAgo(ts, now) {
      const diff = (now || Date.now()) - ts;
      if (diff < 45 * 1000) return 'just now';
      if (diff < HOUR) return Math.max(1, Math.round(diff / MINUTE)) + 'm ago';
      if (diff < DAY) return Math.round(diff / HOUR) + 'h ago';
      if (diff < 7 * DAY) return Math.round(diff / DAY) + 'd ago';
      const d = new Date(ts);
      const sameYear = d.getFullYear() === new Date(now || Date.now()).getFullYear();
      return d.toLocaleDateString('en', sameYear
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', day: 'numeric', year: 'numeric' });
    },

    fullDate(ts) {
      return new Date(ts).toLocaleString('en', {
        weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      });
    },

    debounce(fn, ms) {
      let t;
      return function (...args) {
        clearTimeout(t);
        t = setTimeout(() => fn.apply(this, args), ms);
      };
    },

    /** Strip Markdown down to readable plain text (for excerpts and search). */
    toPlainText(md, { keepCode = false, dropTables = false } = {}) {
      let s = String(md || '');
      s = s.replace(/^(~~~|```)[^\n]*\n([\s\S]*?)^\1[ \t]*$/gm, (m, fence, code) => (keepCode ? ' ' + code + ' ' : ' '));
      // A flattened table reads as noise ("Input Output 1 2 …"), so previews can leave tables out.
      if (dropTables) s = s.replace(/^[ \t]*\|.*\|[ \t]*$/gm, '');
      s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
      s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
      s = s.replace(/`([^`]+)`/g, '$1');
      s = s.replace(/^\s{0,3}#{1,6}\s+/gm, '');
      s = s.replace(/^\s{0,3}>\s?/gm, '');
      s = s.replace(/^\s*[-*+]\s+/gm, '');
      s = s.replace(/^\s*\d+[.)]\s+/gm, '');
      s = s.replace(/^\s*\|?\s*:?-{3,}.*$/gm, '');
      s = s.replace(/\|/g, ' ');
      s = s.replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g, '$2');
      return s.replace(/\s+/g, ' ').trim();
    },

    /** Shortens plain text to at most `max` characters, at a word boundary when possible. */
    clip(text, max = 220) {
      if (text.length <= max) return text;
      const cut = text.slice(0, max);
      return cut.slice(0, cut.lastIndexOf(' ') > max * 0.6 ? cut.lastIndexOf(' ') : max).replace(/[\s,.;:–-]+$/, '') + '…';
    },

    excerpt(md, max = 220) {
      return util.clip(util.toPlainText(md, { dropTables: true }), max);
    },

    /** Text → URL-safe base64 (UTF-8), for putting code in a link. */
    packText(text) {
      const bytes = new TextEncoder().encode(String(text));
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },

    /** The reverse of packText; null if the text is damaged. */
    unpackText(packed) {
      try {
        const bin = atob(String(packed).replace(/-/g, '+').replace(/_/g, '/'));
        return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
      } catch (e) {
        return null;
      }
    },

    isIdentifier(s) {
      return /^[A-Za-z_][A-Za-z0-9_]*$/.test(s || '');
    },

    snakeToCamel(s) {
      return s.replace(/_+([a-z0-9])/g, (m, c) => c.toUpperCase());
    },

    camelToSnake(s) {
      return s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    },

    /** Structural equality for JSON-like values; numbers compare with a tiny tolerance. */
    deepEqual(a, b) {
      if (typeof a === 'number' && typeof b === 'number') {
        if (Number.isNaN(a) && Number.isNaN(b)) return true;
        return a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
      }
      if (a === b) return true;
      if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
      if (Array.isArray(a) !== Array.isArray(b)) return false;
      if (Array.isArray(a)) {
        return a.length === b.length && a.every((v, i) => util.deepEqual(v, b[i]));
      }
      const ka = Object.keys(a);
      const kb = Object.keys(b);
      return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && util.deepEqual(a[k], b[k]));
    },

    MINUTE, HOUR, DAY,
  };

  /* ======================================================================
   * Events (tiny pub/sub so pages can react to data changes)
   * ==================================================================== */

  const listeners = {};
  const events = {
    on(name, fn) {
      (listeners[name] = listeners[name] || []).push(fn);
      return () => { listeners[name] = listeners[name].filter((f) => f !== fn); };
    },
    emit(name, detail) {
      (listeners[name] || []).slice().forEach((fn) => {
        try { fn(detail); } catch (err) { console.error(err); }
      });
    },
  };

  /* ======================================================================
   * Storage: namespaced localStorage with an in-memory fallback, so the site
   * still works (for the current visit) if storage is blocked or full.
   * ==================================================================== */

  const PREFIX = 'findit.v1.';
  const memory = new Map();
  const cache = new Map();

  const store = {
    get(key, fallback) {
      if (cache.has(key)) return cache.get(key);
      let value = fallback;
      try {
        const raw = localStorage.getItem(PREFIX + key);
        if (raw != null) value = JSON.parse(raw);
        else if (memory.has(key)) value = memory.get(key);
      } catch (e) {
        if (memory.has(key)) value = memory.get(key);
      }
      cache.set(key, value);
      return value;
    },
    set(key, value) {
      cache.set(key, value);
      memory.set(key, value);
      try {
        localStorage.setItem(PREFIX + key, JSON.stringify(value));
        return true;
      } catch (e) {
        events.emit('storage-error', e);
        return false;
      }
    },
    remove(key) {
      cache.delete(key);
      memory.delete(key);
      try { localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ }
    },
    /**
     * Like set(), but only keeps the new value if the browser actually stored it
     * (used for images, which can hit the storage limit). Returns true on success.
     */
    setStrict(key, value) {
      try {
        localStorage.setItem(PREFIX + key, JSON.stringify(value));
      } catch (e) {
        return false;
      }
      cache.set(key, value);
      memory.set(key, value);
      return true;
    },
    /** Read-modify-write helper. */
    update(key, fallback, fn) {
      const current = store.get(key, fallback);
      const copy = JSON.parse(JSON.stringify(current));
      const next = fn(copy);
      store.set(key, next === undefined ? copy : next);
      return next === undefined ? copy : next;
    },
  };

  // Keep tabs in sync: another tab logging in/out or voting updates this one.
  window.addEventListener('storage', (e) => {
    if (!e.key || !e.key.startsWith(PREFIX)) return;
    const key = e.key.slice(PREFIX.length);
    cache.delete(key);
    memory.delete(key);
    events.emit('external-change', key);
    if (key === 'session' || key === 'users' || key === 'accounts' || key === 'media') events.emit('auth');
    if (key === 'notifications') events.emit('notifications');
  });

  /* ======================================================================
   * Taxonomy lookups
   * ==================================================================== */

  const categoryById = new Map(seed.categories.map((c) => [c.id, c]));
  const languageById = new Map(seed.languages.map((l) => [l.id, l]));
  const roleById = new Map(seed.roles.map((r) => [r.id, r]));
  const seedUserByName = new Map(seed.users.map((u) => [u.username, u]));

  const taxonomy = {
    categories: seed.categories,
    languages: seed.languages,
    roles: seed.roles,
    category: (id) => categoryById.get(id),
    language: (id) => languageById.get(id),
    role: (id) => roleById.get(id),
    /** Map a code-fence name like "py" or "c++" to a language id. */
    languageFromAlias(name) {
      const n = util.normalize(name).trim();
      if (!n) return null;
      if (languageById.has(n)) return n;
      const hit = seed.languages.find((l) => l.label.toLowerCase() === n || l.aliases.includes(n));
      return hit ? hit.id : null;
    },
    difficulty: {
      easy: { label: 'Easy', points: 5 },
      medium: { label: 'Medium', points: 10 },
      hard: { label: 'Hard', points: 20 },
    },
  };

  /* ======================================================================
   * Data model
   * ==================================================================== */

  const REP = { postUp: 5, postDown: -2, commentUp: 10, commentDown: -2, accepted: 15 };

  /** Seed times are relative to the visitor's first visit. */
  function epoch() {
    let e = store.get('epoch', null);
    if (!e) {
      e = Date.now();
      store.set('epoch', e);
    }
    return e;
  }

  let seedPostsCache = null;
  let seedCommentsCache = null;

  function seedPosts() {
    if (!seedPostsCache) {
      const e = epoch();
      seedPostsCache = seed.posts.map((p) => Object.assign({}, p, { createdAt: e - p.ageMin * MINUTE, isSeed: true }));
    }
    return seedPostsCache;
  }

  function seedComments() {
    if (!seedCommentsCache) {
      const e = epoch();
      seedCommentsCache = seed.comments.map((c) => Object.assign({}, c, { createdAt: e - c.ageMin * MINUTE, isSeed: true }));
    }
    return seedCommentsCache;
  }

  function currentUsername() {
    const s = store.get('session', null);
    return s && s.username ? s.username : null;
  }

  function isLocalUser(username) {
    return !!username && store.get('users', []).some((u) => u.username === username);
  }

  /* Profile pictures and banners: data: URLs produced by the browser (re-encoded
     through a canvas), kept apart from the account records. */
  const SAFE_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/; // checked when saving
  const IMAGE_PREFIX = /^data:image\/(png|jpeg|webp);base64,/; // cheap check when reading
  const BANNER_PRESETS = ['dusk', 'circuit', 'grid', 'aurora', 'ember', 'paper'];

  /* Notifications go to local accounts only: demo accounts can't log in to read them. */
  const NOTIFY_MAX = 300;
  function notify(to, data) {
    if (!to || to === data.actor || !isLocalUser(to)) return;
    store.update('notifications', [], (list) => {
      list.push(Object.assign({ id: util.uid('n'), to, at: Date.now(), read: false }, data));
      return list.length > NOTIFY_MAX ? list.slice(list.length - NOTIFY_MAX) : list;
    });
    events.emit('notifications', to);
  }

  /** Sum of every local account's votes, per post and per comment. */
  function voteTotals() {
    const all = store.get('votes', {});
    const totals = { p: {}, c: {} };
    Object.keys(all).forEach((user) => {
      ['p', 'c'].forEach((kind) => {
        const map = (all[user] && all[user][kind]) || {};
        Object.keys(map).forEach((id) => {
          totals[kind][id] = (totals[kind][id] || 0) + map[id];
        });
      });
    });
    return totals;
  }

  const db = {
    epoch,

    /* ---------- users ---------- */

    /** Public profile: never includes email or password data. */
    user(username) {
      if (!username) return null;
      const s = seedUserByName.get(username);
      if (s) {
        return {
          username: s.username, role: s.role, bio: s.bio, baseRep: s.rep, isSeed: true,
          joinedAt: epoch() - s.joinedDaysAgo * DAY, solved: s.solved || [],
        };
      }
      const local = store.get('users', []).find((u) => u.username === username);
      if (!local) return null;
      const media = db.media(username);
      return {
        username: local.username, role: local.role, bio: local.bio || '', baseRep: 1, isSeed: false,
        joinedAt: local.joinedAt, solved: [],
        avatar: media.avatar, banner: media.banner, bannerPreset: media.bannerPreset,
      };
    },

    /** { avatar, banner, bannerPreset } for a local account (nulls when unset or invalid). */
    media(username) {
      const m = (store.get('media', {}) || {})[username] || {};
      return {
        avatar: typeof m.avatar === 'string' && IMAGE_PREFIX.test(m.avatar) ? m.avatar : null,
        banner: typeof m.banner === 'string' && IMAGE_PREFIX.test(m.banner) ? m.banner : null,
        bannerPreset: BANNER_PRESETS.includes(m.bannerPreset) ? m.bannerPreset : null,
      };
    },

    bannerPresets: BANNER_PRESETS,

    /**
     * Change the logged-in user's picture or banner. patch: { avatar?, banner?, bannerPreset? },
     * where null removes. Returns { ok } or { ok: false, error }.
     */
    setMedia(patch) {
      const user = currentUsername();
      if (!user || !isLocalUser(user)) return { ok: false, error: 'Log in to change your profile.' };
      for (const k of ['avatar', 'banner']) {
        if (patch[k] != null && !(typeof patch[k] === 'string' && SAFE_IMAGE.test(patch[k]))) {
          return { ok: false, error: 'That file isn’t a supported image. Use a PNG, JPEG or WebP.' };
        }
      }
      if (patch.bannerPreset != null && !BANNER_PRESETS.includes(patch.bannerPreset)) return { ok: false, error: 'Unknown banner.' };
      const all = JSON.parse(JSON.stringify(store.get('media', {}) || {}));
      const mine = Object.assign({}, all[user]);
      ['avatar', 'banner', 'bannerPreset'].forEach((k) => {
        if (!(k in patch)) return;
        if (patch[k] == null) delete mine[k];
        else mine[k] = patch[k];
      });
      if (patch.banner) delete mine.bannerPreset;
      if (patch.bannerPreset) delete mine.banner;
      all[user] = mine;
      if (!store.setStrict('media', all)) {
        return { ok: false, error: 'Your browser’s storage for this site is full, so the image couldn’t be saved. Try a smaller image.' };
      }
      events.emit('profile', user);
      return { ok: true };
    },

    users() {
      const names = seed.users.map((u) => u.username).concat(store.get('users', []).map((u) => u.username));
      return names.map((n) => db.user(n)).filter(Boolean);
    },

    updateProfile(username, { bio, role }) {
      store.update('users', [], (users) => {
        const u = users.find((x) => x.username === username);
        if (u) {
          if (bio !== undefined) u.bio = String(bio).slice(0, 160);
          if (role !== undefined && roleById.has(role)) u.role = role;
        }
        return users;
      });
      events.emit('profile', username);
    },

    /* ---------- posts ---------- */

    posts() {
      const totals = voteTotals();
      const counts = db.commentCounts();
      const accepted = store.get('accepted', {});
      return store.get('posts', []).concat(seedPosts()).map((p) => {
        const acceptedId = Object.prototype.hasOwnProperty.call(accepted, p.id) ? accepted[p.id] : p.accepted || null;
        return Object.assign({}, p, {
          score: (p.isSeed ? p.score : 0) + (totals.p[p.id] || 0),
          commentCount: counts[p.id] || 0,
          acceptedId,
        });
      });
    },

    post(id) {
      return db.posts().find((p) => p.id === id) || null;
    },

    createPost(data) {
      const author = currentUsername();
      if (!author) throw new Error('Not logged in');
      const post = {
        id: util.uid('p'),
        author,
        category: data.category,
        title: data.title.trim(),
        body: data.body.trim(),
        languages: data.languages || [],
        tags: data.tags || [],
        createdAt: Date.now(),
      };
      if (data.challenge) post.challenge = data.challenge;
      store.update('posts', [], (posts) => { posts.unshift(post); return posts; });
      events.emit('posts');
      return post;
    },

    updatePost(id, data) {
      const user = currentUsername();
      let updated = null;
      store.update('posts', [], (posts) => {
        const p = posts.find((x) => x.id === id);
        if (p && p.author === user) {
          Object.assign(p, {
            category: data.category,
            title: data.title.trim(),
            body: data.body.trim(),
            languages: data.languages || [],
            tags: data.tags || [],
            editedAt: Date.now(),
          });
          if (data.challenge) p.challenge = data.challenge;
          else delete p.challenge;
          updated = p;
        }
        return posts;
      });
      events.emit('posts');
      return updated;
    },

    deletePost(id) {
      const user = currentUsername();
      const post = store.get('posts', []).find((p) => p.id === id);
      if (!post || post.author !== user) return false;
      store.update('posts', [], (posts) => posts.filter((p) => p.id !== id));
      store.update('comments', [], (list) => list.filter((c) => c.postId !== id));
      store.update('saved', {}, (saved) => {
        Object.keys(saved).forEach((u) => { saved[u] = saved[u].filter((x) => x !== id); });
        return saved;
      });
      events.emit('posts');
      return true;
    },

    canEditPost(post) {
      return !!post && !post.isSeed && post.author === currentUsername();
    },

    /* ---------- comments ---------- */

    allComments() {
      const totals = voteTotals();
      return store.get('comments', []).concat(seedComments()).map((c) => Object.assign({}, c, {
        score: (c.isSeed ? c.score : 0) + (totals.c[c.id] || 0),
      }));
    },

    comments(postId) {
      return db.allComments().filter((c) => c.postId === postId);
    },

    commentCounts() {
      const counts = {};
      store.get('comments', []).concat(seedComments()).forEach((c) => {
        if (!c.deleted) counts[c.postId] = (counts[c.postId] || 0) + 1;
      });
      return counts;
    },

    addComment({ postId, parentId, body, isSolution }) {
      const author = currentUsername();
      if (!author) throw new Error('Not logged in');
      const comment = {
        id: util.uid('c'), postId, parentId: parentId || null, author,
        body: body.trim(), createdAt: Date.now(),
      };
      if (isSolution) comment.isSolution = true;
      store.update('comments', [], (list) => { list.push(comment); return list; });
      events.emit('comments', postId);
      const post = db.post(postId);
      const parent = parentId ? db.allComments().find((c) => c.id === parentId) : null;
      const base = { actor: author, postId, commentId: comment.id };
      if (parent && !parent.deleted) notify(parent.author, Object.assign({ type: 'reply' }, base));
      if (post && (!parent || parent.author !== post.author)) {
        notify(post.author, Object.assign({ type: isSolution ? 'solution' : 'comment' }, base));
      }
      return comment;
    },

    updateComment(id, body) {
      const user = currentUsername();
      store.update('comments', [], (list) => {
        const c = list.find((x) => x.id === id);
        if (c && c.author === user && !c.deleted) {
          c.body = body.trim();
          c.editedAt = Date.now();
        }
        return list;
      });
      events.emit('comments');
    },

    /** Comments with replies become "[deleted]" so the thread stays readable. */
    deleteComment(id) {
      const user = currentUsername();
      const all = db.allComments();
      const target = all.find((c) => c.id === id);
      if (!target || target.isSeed || target.author !== user) return false;
      const hasReplies = all.some((c) => c.parentId === id);
      store.update('comments', [], (list) => {
        if (hasReplies) {
          const c = list.find((x) => x.id === id);
          c.deleted = true;
          c.body = '';
          delete c.isSolution;
          return list;
        }
        return list.filter((c) => c.id !== id);
      });
      const accepted = store.get('accepted', {});
      if (accepted[target.postId] === id) {
        store.update('accepted', {}, (a) => { a[target.postId] = null; return a; });
      }
      events.emit('comments', target.postId);
      return true;
    },

    /* ---------- votes ---------- */

    myVote(kind, id) {
      const user = currentUsername();
      if (!user) return 0;
      const votes = store.get('votes', {});
      return (votes[user] && votes[user][kind] && votes[user][kind][id]) || 0;
    },

    /** kind: 'p' (post) or 'c' (comment); dir: 1 or -1. Clicking the same arrow again removes the vote. */
    vote(kind, id, dir) {
      const user = currentUsername();
      if (!user) return 0;
      let next = 0;
      store.update('votes', {}, (votes) => {
        votes[user] = votes[user] || { p: {}, c: {} };
        votes[user][kind] = votes[user][kind] || {};
        const current = votes[user][kind][id] || 0;
        next = current === dir ? 0 : dir;
        if (next === 0) delete votes[user][kind][id];
        else votes[user][kind][id] = next;
        return votes;
      });
      events.emit('votes', { kind, id });
      return next;
    },

    /* ---------- saved posts ---------- */

    savedIds(username) {
      const user = username || currentUsername();
      if (!user) return [];
      return (store.get('saved', {})[user] || []).slice();
    },

    isSaved(id) {
      return db.savedIds().includes(id);
    },

    toggleSave(id) {
      const user = currentUsername();
      if (!user) return false;
      let saved = false;
      store.update('saved', {}, (all) => {
        const list = all[user] || [];
        if (list.includes(id)) {
          all[user] = list.filter((x) => x !== id);
        } else {
          all[user] = [id].concat(list);
          saved = true;
        }
        return all;
      });
      events.emit('saved', id);
      return saved;
    },

    /* ---------- accepted answers ---------- */

    setAccepted(postId, commentId) {
      const post = db.post(postId);
      if (!post || post.author !== currentUsername() || post.isSeed) return false;
      store.update('accepted', {}, (a) => { a[postId] = commentId || null; return a; });
      events.emit('comments', postId);
      const answer = commentId && db.allComments().find((c) => c.id === commentId);
      const already = answer && store.get('notifications', []).some((n) => n.type === 'accepted' && n.commentId === commentId);
      if (answer && !already) notify(answer.author, { type: 'accepted', actor: post.author, postId, commentId });
      return true;
    },

    /* ---------- challenges ---------- */

    hasSolved(challengeId, username) {
      const user = username || currentUsername();
      if (!user) return false;
      const u = seedUserByName.get(user);
      if (u && (u.solved || []).includes(challengeId)) return true;
      const solves = store.get('solves', {});
      return !!(solves[user] && solves[user][challengeId]);
    },

    /** Returns true the first time a user solves a challenge. */
    recordSolve(challengeId, language) {
      const user = currentUsername();
      if (!user || db.hasSolved(challengeId, user)) return false;
      store.update('solves', {}, (s) => {
        s[user] = s[user] || {};
        s[user][challengeId] = { language, at: Date.now() };
        return s;
      });
      events.emit('solves', challengeId);
      const post = db.post(challengeId);
      if (post) notify(post.author, { type: 'solved', actor: user, postId: challengeId });
      return true;
    },

    solveCount(challengeId) {
      const post = db.post(challengeId);
      const base = post && post.challenge && post.isSeed ? post.challenge.solvedBy || 0 : 0;
      const solves = store.get('solves', {});
      const local = Object.keys(solves).filter((u) => solves[u][challengeId]).length;
      return base + local;
    },

    solvedChallenges(username) {
      const u = seedUserByName.get(username);
      const ids = new Set(u ? u.solved || [] : []);
      const solves = store.get('solves', {});
      Object.keys(solves[username] || {}).forEach((id) => ids.add(id));
      return Array.from(ids);
    },

    codeDraft(challengeId, lang) {
      const key = currentUsername() || 'guest';
      const drafts = store.get('codeDrafts', {});
      return (drafts[key] && drafts[key][challengeId + ':' + lang]) || null;
    },

    saveCodeDraft(challengeId, lang, code) {
      const key = currentUsername() || 'guest';
      store.update('codeDrafts', {}, (d) => {
        d[key] = d[key] || {};
        if (code == null) delete d[key][challengeId + ':' + lang];
        else d[key][challengeId + ':' + lang] = code;
        return d;
      });
    },

    /* ---------- notifications ---------- */

    /** Newest first. */
    notifications(username) {
      const user = username || currentUsername();
      if (!user) return [];
      return store.get('notifications', []).filter((n) => n.to === user).sort((a, b) => b.at - a.at);
    },

    unreadCount(username) {
      const user = username || currentUsername();
      return store.get('notifications', []).filter((n) => n.to === user && !n.read).length;
    },

    /** Mark some (ids) or all of the current user's notifications as read. */
    markRead(ids) {
      const user = currentUsername();
      if (!user) return;
      let changed = false;
      store.update('notifications', [], (list) => {
        list.forEach((n) => {
          if (n.to === user && !n.read && (!ids || ids.includes(n.id))) {
            n.read = true;
            changed = true;
          }
        });
        return list;
      });
      if (changed) events.emit('notifications', user);
    },

    /* ---------- reputation & badges ---------- */

    reputation(username) {
      const user = db.user(username);
      if (!user) return 0;
      let rep = user.baseRep;
      const posts = db.posts();
      const comments = db.allComments();
      const postAuthor = new Map(posts.map((p) => [p.id, p.author]));
      const commentAuthor = new Map(comments.map((c) => [c.id, c.author]));

      // Votes cast by local accounts.
      const votes = store.get('votes', {});
      Object.keys(votes).forEach((voter) => {
        const v = votes[voter] || {};
        Object.keys(v.p || {}).forEach((id) => {
          if (postAuthor.get(id) === username) rep += v.p[id] > 0 ? REP.postUp : REP.postDown;
        });
        Object.keys(v.c || {}).forEach((id) => {
          if (commentAuthor.get(id) === username) rep += v.c[id] > 0 ? REP.commentUp : REP.commentDown;
        });
      });

      // Answers accepted on posts created in this browser (seed accepts are already in baseRep).
      const accepted = store.get('accepted', {});
      Object.keys(accepted).forEach((postId) => {
        if (accepted[postId] && commentAuthor.get(accepted[postId]) === username) rep += REP.accepted;
      });

      // Challenges solved in this browser.
      const solves = store.get('solves', {})[username] || {};
      Object.keys(solves).forEach((id) => {
        const post = posts.find((p) => p.id === id);
        const diff = post && post.challenge && taxonomy.difficulty[post.challenge.difficulty];
        rep += diff ? diff.points : 0;
      });
      return Math.max(1, rep);
    },

    stats(username) {
      const posts = db.posts().filter((p) => p.author === username);
      const comments = db.allComments().filter((c) => c.author === username && !c.deleted);
      const allPosts = db.posts();
      const acceptedAnswers = allPosts.filter((p) => p.acceptedId && comments.some((c) => c.id === p.acceptedId)).length;
      return {
        posts: posts.length,
        comments: comments.length,
        challengesCreated: posts.filter((p) => p.category === 'challenge').length,
        solved: db.solvedChallenges(username).length,
        acceptedAnswers,
        topScore: posts.reduce((m, p) => Math.max(m, p.score), 0),
      };
    },

    badges(username) {
      const s = db.stats(username);
      const all = [
        { id: 'first-post', label: 'First Post', icon: 'edit', desc: 'Published a first post', earned: s.posts >= 1 },
        { id: 'helper', label: 'Helper', icon: 'check-circle', desc: 'Had an answer accepted', earned: s.acceptedAnswers >= 1 },
        { id: 'challenger', label: 'Challenger', icon: 'target', desc: 'Solved a coding challenge', earned: s.solved >= 1 },
        { id: 'problem-setter', label: 'Problem Setter', icon: 'award', desc: 'Created a coding challenge', earned: s.challengesCreated >= 1 },
        { id: 'popular', label: 'Popular', icon: 'flame', desc: 'Wrote a post with 100+ points', earned: s.topScore >= 100 },
        { id: 'commentator', label: 'Commentator', icon: 'messages', desc: 'Left 5 or more comments', earned: s.comments >= 5 },
      ];
      return all;
    },
  };

  /* ======================================================================
   * Search
   * ==================================================================== */

  const search = {
    /** Split a query into terms; "quoted phrases" stay together. */
    terms(query) {
      const out = [];
      const re = /"([^"]+)"|(\S+)/g;
      let m;
      while ((m = re.exec(query || ''))) {
        const t = util.normalize(m[1] || m[2]).trim();
        if (t) out.push(t);
      }
      return out;
    },

    fields(post) {
      if (post._search) return post._search;
      const cat = taxonomy.category(post.category);
      const langs = (post.languages || []).map((id) => {
        const l = taxonomy.language(id);
        return l ? [l.label, l.id].concat(l.aliases).join(' ') : id;
      }).join(' ');
      const tags = (post.tags || []).map((t) => t + ' ' + t.replace(/-/g, ' ')).join(' ');
      const f = {
        title: util.normalize(post.title),
        meta: util.normalize([langs, tags, cat ? cat.label : '', post.author].join(' ')),
        body: util.normalize(util.toPlainText(post.body, { keepCode: true })),
      };
      Object.defineProperty(post, '_search', { value: f, enumerable: false });
      return f;
    },

    /** Returns a relevance score, or 0 when the post doesn't match every term. */
    score(post, terms) {
      if (!terms.length) return 1;
      const f = search.fields(post);
      let total = 0;
      for (const t of terms) {
        let s = 0;
        if (f.title.includes(t)) s += 3;
        if (f.meta.includes(t)) s += 2;
        if (f.body.includes(t)) s += 1;
        if (!s) return 0;
        total += s;
      }
      if (terms.length > 1 && f.title.includes(terms.join(' '))) total += 3;
      return total;
    },
  };

  /* ======================================================================
   * Accounts (stored only in this browser; passwords are salted + hashed)
   * ==================================================================== */

  const PBKDF2_ITERATIONS = 120000;

  function bytesToB64(bytes) {
    let s = '';
    bytes.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s);
  }

  function b64ToBytes(b64) {
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  }

  async function hashPassword(password, saltB64) {
    const salt = saltB64 ? b64ToBytes(saltB64) : crypto.getRandomValues(new Uint8Array(16));
    if (window.crypto && crypto.subtle) {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, key, 256);
      return { algo: 'pbkdf2-sha256', salt: bytesToB64(salt), hash: bytesToB64(new Uint8Array(bits)) };
    }
    // Non-secure contexts (plain http on a LAN) have no WebCrypto: fall back to a weak hash.
    const saltStr = bytesToB64(salt);
    let h = saltStr + password;
    for (let i = 0; i < 2000; i++) h = util.hash(h + password).toString(36) + h.length;
    return { algo: 'fnv-fallback', salt: saltStr, hash: h };
  }

  async function verifyPassword(password, pw) {
    if (!pw) return false;
    const attempt = await hashPassword(password, pw.salt);
    return attempt.algo === pw.algo && attempt.hash === pw.hash;
  }

  const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  /** Make `username` the active account and remember it in the account switcher. */
  function signIn(username) {
    const previous = currentUsername(); // stays available in the switcher
    store.update('accounts', [], (list) => {
      const rest = list.filter((n) => n !== username);
      if (previous && previous !== username && !rest.includes(previous) && isLocalUser(previous)) rest.push(previous);
      return rest.concat(username);
    });
    store.set('session', { username });
    events.emit('auth');
  }

  const auth = {
    passwordRules(pw) {
      return [
        { id: 'length', label: 'At least 8 characters', ok: pw.length >= 8 },
        { id: 'mix', label: 'A letter and a number', ok: /[A-Za-z]/.test(pw) && /\d/.test(pw) },
        { id: 'spaces', label: 'No spaces', ok: pw.length > 0 && !/\s/.test(pw) },
      ];
    },

    passwordOk(pw) {
      return auth.passwordRules(pw).every((r) => r.ok);
    },

    usernameError(name) {
      const n = (name || '').trim().toLowerCase();
      if (!n) return 'Choose a username.';
      if (n.length < 3) return 'Usernames need at least 3 characters.';
      if (n.length > 20) return 'Usernames can be at most 20 characters.';
      if (!USERNAME_RE.test(n)) return 'Use only letters, numbers, underscores (_) and periods (.).';
      if (auth.usernameTaken(n)) return 'That username is taken. Try another one.';
      return '';
    },

    emailError(email) {
      const e = (email || '').trim();
      if (!e) return 'Enter your email address.';
      if (!EMAIL_RE.test(e)) return 'Enter an email like name@example.com.';
      return '';
    },

    usernameTaken(name) {
      const n = (name || '').trim().toLowerCase();
      return seedUserByName.has(n) || store.get('users', []).some((u) => u.username === n);
    },

    emailTaken(email) {
      const e = (email || '').trim().toLowerCase();
      return store.get('users', []).some((u) => u.email === e);
    },

    current() {
      const name = currentUsername();
      if (!name) return null;
      const user = db.user(name);
      if (!user || user.isSeed) {
        store.remove('session');
        return null;
      }
      return user;
    },

    async signup({ username, email, password, role }) {
      const errors = {};
      const uErr = auth.usernameError(username);
      if (uErr) errors.username = uErr;
      const eErr = auth.emailError(email);
      if (eErr) errors.email = eErr;
      else if (auth.emailTaken(email)) errors.email = 'An account with this email already exists.';
      if (!auth.passwordOk(password)) errors.password = "Your password doesn't meet all the requirements yet.";
      if (Object.keys(errors).length) return { ok: false, errors };

      const user = {
        username: username.trim().toLowerCase(),
        email: email.trim().toLowerCase(),
        role: roleById.has(role) ? role : 'student',
        bio: '',
        joinedAt: Date.now(),
        pw: await hashPassword(password),
      };
      store.update('users', [], (users) => { users.push(user); return users; });
      signIn(user.username);
      notify(user.username, { type: 'welcome', actor: null });
      return { ok: true, user: db.user(user.username) };
    },

    /** identifier = email or username */
    async login(identifier, password) {
      const id = (identifier || '').trim().toLowerCase();
      const user = store.get('users', []).find((u) => u.email === id || u.username === id);
      if (!user || !(await verifyPassword(password, user.pw))) {
        if (!user && seedUserByName.has(id)) {
          return { ok: false, error: `@${id} is a demo account and can't be logged into. Create your own account instead.` };
        }
        return { ok: false, error: 'That email/username and password combination is incorrect.' };
      }
      signIn(user.username);
      return { ok: true, user: db.user(user.username) };
    },

    /**
     * Accounts signed in on this device, current one first (like an email app's
     * account switcher). Switching between them doesn't ask for the password again.
     */
    accounts() {
      const current = currentUsername();
      const names = store.get('accounts', []).filter((n) => n !== current);
      if (current) names.unshift(current);
      return names.map((n) => db.user(n)).filter((u) => u && !u.isSeed);
    },

    switchTo(username) {
      if (!store.get('accounts', []).includes(username) || !isLocalUser(username)) return false;
      store.set('session', { username });
      events.emit('auth');
      return true;
    },

    /** Log out of the current account; returns the account switched to, if another is signed in. */
    logout() {
      const current = currentUsername();
      const rest = store.get('accounts', []).filter((n) => n !== current && isLocalUser(n));
      store.set('accounts', rest);
      if (rest.length) store.set('session', { username: rest[0] });
      else store.remove('session');
      events.emit('auth');
      return rest.length ? db.user(rest[0]) : null;
    },

    logoutAll() {
      store.set('accounts', []);
      store.remove('session');
      events.emit('auth');
    },

    /** Demo-only recovery: there's no email server, so we verify username + email instead. */
    async resetPassword({ email, username, password }) {
      const e = (email || '').trim().toLowerCase();
      const n = (username || '').trim().toLowerCase();
      const users = store.get('users', []);
      const user = users.find((u) => u.email === e && u.username === n);
      if (!user) return { ok: false, error: "We couldn't find an account with that email and username." };
      if (!auth.passwordOk(password)) return { ok: false, error: "Your new password doesn't meet all the requirements yet." };
      const pw = await hashPassword(password);
      store.update('users', [], (list) => {
        const u = list.find((x) => x.username === user.username);
        u.pw = pw;
        return list;
      });
      signIn(user.username);
      return { ok: true, user: db.user(user.username) };
    },

    /**
     * The previous version of the site stored accounts under `users` with
     * plain-text passwords. Move them to the new format (hashed) once.
     */
    async migrateLegacy() {
      let legacy;
      try { legacy = JSON.parse(localStorage.getItem('users') || 'null'); } catch (e) { legacy = null; }
      if (!Array.isArray(legacy)) return;
      for (const old of legacy) {
        if (!old || !old.email || typeof old.pass !== 'string') continue;
        const email = String(old.email).trim().toLowerCase();
        if (auth.emailTaken(email)) continue;
        let base = util.normalize(old.name || email.split('@')[0]).replace(/[^a-z0-9_.]/g, '').slice(0, 16);
        if (base.length < 3) base = 'user' + base;
        let name = base;
        let i = 2;
        while (auth.usernameTaken(name)) name = base + i++;
        const pw = await hashPassword(old.pass);
        store.update('users', [], (users) => {
          users.push({ username: name, email, role: 'student', bio: '', joinedAt: Date.now(), pw });
          return users;
        });
      }
      try {
        localStorage.removeItem('users');
        localStorage.removeItem('currentUser');
      } catch (e) { /* ignore */ }
    },
  };

  Object.assign(F, { util, events, store, taxonomy, db, search, auth });
})();
