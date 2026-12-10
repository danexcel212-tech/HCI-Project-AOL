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
    if (key === 'session' || key === 'users' || key === 'accounts' || key === 'media' || key === 'staff' || key === 'sanctions') events.emit('auth');
    if (key === 'notifications') events.emit('notifications');
    if (MODERATION_KEYS.includes(key)) events.emit('moderation');
    if (key === 'site') events.emit('site');
    if (key === 'messages') events.emit('messages');
  });
  const MODERATION_KEYS = ['reports', 'removed', 'sanctions', 'staff', 'modlog', 'helpful', 'acceptedBy'];

  /* ======================================================================
   * Taxonomy lookups
   * ==================================================================== */

  const categoryById = new Map(seed.categories.map((c) => [c.id, c]));
  const languageById = new Map(seed.languages.map((l) => [l.id, l]));
  const roleById = new Map(seed.roles.map((r) => [r.id, r]));
  const seedUserByName = new Map(seed.users.map((u) => [u.username, u]));

  /* Why something was reported, removed or led to a sanction (the community rules). */
  const REPORT_REASONS = [
    { id: 'spam', label: 'Spam or advertising', desc: 'Selling something, or links that have nothing to do with the discussion.' },
    { id: 'harassment', label: 'Harassment or hate', desc: 'Insults, threats or attacks on a person or a group.' },
    { id: 'harmful', label: 'Harmful code', desc: 'Malware, attacks on other sites, or code meant to trick people.' },
    { id: 'cheating', label: 'Academic dishonesty', desc: 'Questions from a running exam, or doing someone’s graded work for them.' },
    { id: 'privacy', label: 'Private information', desc: 'Passwords, API keys, student IDs or someone’s personal details.' },
    { id: 'offtopic', label: 'Off-topic or low effort', desc: 'Not about programming or CS, or not a real question or answer.' },
    { id: 'other', label: 'Something else', desc: 'Tell the moderators what’s wrong.' },
  ];
  const reasonById = new Map(REPORT_REASONS.map((r) => [r.id, r]));

  const MESSAGE_TOPICS = [
    { id: 'question', label: 'A question about Findit' },
    { id: 'problem', label: 'Something isn’t working' },
    { id: 'account', label: 'My account' },
    { id: 'appeal', label: 'Appeal a moderation decision' },
    { id: 'feedback', label: 'Feedback or an idea' },
  ];

  /* Award tiers, lowest first. Every award track has one threshold per tier. */
  const TIERS = [
    { id: 'bronze', label: 'Bronze' },
    { id: 'silver', label: 'Silver' },
    { id: 'gold', label: 'Gold' },
    { id: 'platinum', label: 'Platinum' },
    { id: 'diamond', label: 'Diamond' },
  ];

  const taxonomy = {
    categories: seed.categories,
    languages: seed.languages,
    roles: seed.roles,
    reportReasons: REPORT_REASONS,
    messageTopics: MESSAGE_TOPICS,
    tiers: TIERS,
    staffRoles: { admin: { label: 'Admin' }, moderator: { label: 'Moderator' } },
    suspendDays: [1, 3, 7, 30],
    penaltyPoints: [10, 25, 50, 100],
    category: (id) => categoryById.get(id),
    language: (id) => languageById.get(id),
    role: (id) => roleById.get(id),
    reason: (id) => reasonById.get(id),
    messageTopic: (id) => MESSAGE_TOPICS.find((t) => t.id === id),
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

  const REP = { postUp: 5, postDown: -2, commentUp: 10, commentDown: -2, accepted: 15, helpful: 15 };
  const seedPostById = new Map(seed.posts.map((p) => [p.id, p]));

  /* Award tracks (in js/data.js): five thresholds each, one per tier, so an award keeps upgrading. */
  const AWARD_TRACKS = seed.awards;

  /* ---------- staff, sanctions and blocks (shared by db and auth) ---------- */

  const STAFF_RANK = { moderator: 1, admin: 2 };

  /** 'admin', 'moderator' or null. Local changes override the seed (where 'member' demotes). */
  function staffRole(username) {
    if (!username) return null;
    const local = store.get('staff', {});
    let role;
    if (Object.prototype.hasOwnProperty.call(local, username)) role = local[username];
    else {
      const s = seedUserByName.get(username);
      role = s && s.staff;
    }
    return STAFF_RANK[role] ? role : null;
  }

  function staffRank(username) {
    return STAFF_RANK[staffRole(username)] || 0;
  }

  /** The ban, or the longest running suspension, that applies to a member right now (or null). */
  function restriction(username) {
    if (!username) return null;
    const now = Date.now();
    const active = store.get('sanctions', []).filter((s) => s.username === username && !s.liftedAt &&
      (s.type === 'ban' || (s.type === 'suspension' && s.until > now)));
    return active.find((s) => s.type === 'ban') ||
      active.sort((a, b) => b.until - a.until)[0] || null;
  }

  function blockedBy(owner, target) {
    return !!owner && !!target && (store.get('blocks', {})[owner] || []).includes(target);
  }

  function localAdminExists() {
    return store.get('users', []).some((u) => staffRole(u.username) === 'admin');
  }

  /* Moderator and admin actions, newest last; admins read it as the activity log. */
  const LOG_MAX = 500;
  function log(entry) {
    store.update('modlog', [], (list) => {
      list.push(Object.assign({ id: util.uid('l'), actor: currentUsername(), at: Date.now() }, entry));
      return list.length > LOG_MAX ? list.slice(list.length - LOG_MAX) : list;
    });
  }

  function removedMap(kind) {
    return (store.get('removed', {}) || {})[kind] || {};
  }

  /** A post or comment as stored, even if a moderator removed it (for the admin panel). */
  function rawPost(id) {
    return store.get('posts', []).find((p) => p.id === id) || seedPosts().find((p) => p.id === id) || null;
  }
  function rawComment(id) {
    return store.get('comments', []).find((c) => c.id === id) || seedComments().find((c) => c.id === id) || null;
  }

  /** What a report or log entry points at: { kind, id, postId, author, title, excerpt, removed, exists }. */
  function contentInfo(kind, id) {
    if (kind === 'p') {
      const p = rawPost(id);
      if (!p) return null;
      return { kind, id, postId: p.id, author: p.author, title: p.title, excerpt: util.excerpt(p.body, 240), category: p.category, removed: !!removedMap('p')[id] };
    }
    const c = rawComment(id);
    if (!c || (c.deleted && !removedMap('c')[id])) return null;
    const p = rawPost(c.postId);
    return {
      kind, id, postId: c.postId, author: c.author, title: p ? p.title : 'a deleted post', excerpt: util.excerpt(c.body, 240),
      category: p && p.category, removed: !!removedMap('c')[id], postRemoved: !p || !!removedMap('p')[c.postId],
    };
  }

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
    if (data.actor && blockedBy(to, data.actor)) return; // blocked members can't reach you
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
          staff: staffRole(username), restriction: restriction(username),
        };
      }
      const local = store.get('users', []).find((u) => u.username === username);
      if (!local) return null;
      const media = db.media(username);
      return {
        username: local.username, role: local.role, bio: local.bio || '', baseRep: 1, isSeed: false,
        joinedAt: local.joinedAt, solved: [],
        avatar: media.avatar, banner: media.banner, bannerPreset: media.bannerPreset,
        staff: staffRole(username), restriction: restriction(username),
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

    /** Every post, except ones a moderator removed. */
    posts() {
      const totals = voteTotals();
      const counts = db.commentCounts();
      const accepted = store.get('accepted', {});
      const acceptedBy = store.get('acceptedBy', {});
      const removedP = removedMap('p');
      const removedC = removedMap('c');
      return store.get('posts', []).concat(seedPosts()).filter((p) => !removedP[p.id]).map((p) => {
        let acceptedId = Object.prototype.hasOwnProperty.call(accepted, p.id) ? accepted[p.id] : p.accepted || null;
        if (acceptedId && removedC[acceptedId]) acceptedId = null;
        return Object.assign({}, p, {
          score: (p.isSeed ? p.score : 0) + (totals.p[p.id] || 0),
          commentCount: counts[p.id] || 0,
          acceptedId,
          acceptedBy: acceptedId && acceptedBy[p.id] ? acceptedBy[p.id] : null,
        });
      });
    },

    post(id) {
      return db.posts().find((p) => p.id === id) || null;
    },

    createPost(data) {
      const author = currentUsername();
      if (!author) throw new Error('Not logged in');
      if (restriction(author)) throw new Error('Account suspended');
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

    /**
     * Every comment. One a moderator removed stays as an empty "removed" placeholder
     * while it has replies (so the thread still reads), and disappears otherwise.
     */
    allComments() {
      const totals = voteTotals();
      const raw = store.get('comments', []).concat(seedComments());
      const removedC = removedMap('c');
      const kids = new Map();
      raw.forEach((c) => { if (c.parentId) (kids.get(c.parentId) || kids.set(c.parentId, []).get(c.parentId)).push(c); });
      const memo = new Map();
      const visible = (c) => {
        if (!removedC[c.id]) return true;
        if (!memo.has(c.id)) {
          memo.set(c.id, false);
          memo.set(c.id, (kids.get(c.id) || []).some(visible));
        }
        return memo.get(c.id);
      };
      return raw.filter(visible).map((c) => {
        const out = Object.assign({}, c, { score: (c.isSeed ? c.score : 0) + (totals.c[c.id] || 0) });
        if (removedC[c.id]) Object.assign(out, { deleted: true, removed: true, body: '', isSolution: false });
        return out;
      });
    },

    comments(postId) {
      return db.allComments().filter((c) => c.postId === postId);
    },

    commentCounts() {
      const counts = {};
      const removedC = removedMap('c');
      store.get('comments', []).concat(seedComments()).forEach((c) => {
        if (!c.deleted && !removedC[c.id]) counts[c.postId] = (counts[c.postId] || 0) + 1;
      });
      return counts;
    },

    addComment({ postId, parentId, body, isSolution }) {
      const author = currentUsername();
      if (!author) throw new Error('Not logged in');
      if (restriction(author)) throw new Error('Account suspended');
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
      if (restriction(user)) return db.myVote(kind, id);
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

    /**
     * Accept an answer (or clear it with a null commentId). The author of a post can do
     * this on their own Help Needed post; moderators and admins on any Help Needed post.
     */
    setAccepted(postId, commentId) {
      const post = db.post(postId);
      const me = currentUsername();
      if (!post || !me) return false;
      const asAuthor = post.author === me && !post.isSeed;
      const asStaff = !asAuthor && !!staffRole(me) && post.category === 'help';
      if (!asAuthor && !asStaff) return false;
      const before = post.acceptedId;
      store.update('accepted', {}, (a) => { a[postId] = commentId || null; return a; });
      store.update('acceptedBy', {}, (a) => {
        if (asStaff && commentId) a[postId] = me;
        else delete a[postId];
        return a;
      });
      events.emit('comments', postId);
      const answer = commentId && db.allComments().find((c) => c.id === commentId);
      const already = answer && store.get('notifications', []).some((n) => n.type === 'accepted' && n.commentId === commentId);
      if (answer && !already) notify(answer.author, { type: 'accepted', actor: me, postId, commentId, byStaff: asStaff });
      if (asStaff) {
        const target = commentId || before;
        const c = target && rawComment(target);
        log({ action: commentId ? 'accept' : 'unaccept', kind: 'c', targetId: target, postId, user: c ? c.author : null });
        events.emit('moderation');
      }
      return true;
    },

    /** Moderators can mark a comment on a challenge as a helpful solution (+15 for its author). */
    isHelpful(commentId) {
      return !!store.get('helpful', {})[commentId];
    },

    setHelpful(commentId, on) {
      const me = currentUsername();
      const c = db.allComments().find((x) => x.id === commentId);
      const post = c && db.post(c.postId);
      if (!staffRole(me) || !c || c.deleted || !post || post.category !== 'challenge' || c.author === me) return false;
      store.update('helpful', {}, (h) => {
        if (on) h[commentId] = { by: me, at: Date.now() };
        else delete h[commentId];
        return h;
      });
      if (on) notify(c.author, { type: 'helpful', actor: me, postId: post.id, commentId });
      log({ action: on ? 'helpful' : 'unhelpful', kind: 'c', targetId: commentId, postId: post.id, user: c.author });
      events.emit('comments', post.id);
      events.emit('moderation');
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
      if (!user || db.hasSolved(challengeId, user) || restriction(user)) return false;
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
      const comments = db.allComments().filter((c) => !c.removed); // removed content earns nothing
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

      // Answers accepted in this browser (seed accepts are already in baseRep).
      const accepted = store.get('accepted', {});
      Object.keys(accepted).forEach((postId) => {
        const seedPost = seedPostById.get(postId);
        if (seedPost && seedPost.accepted === accepted[postId]) return;
        if (accepted[postId] && postAuthor.has(postId) && commentAuthor.get(accepted[postId]) === username) rep += REP.accepted;
      });

      // Solutions a moderator marked as helpful.
      const helpful = store.get('helpful', {});
      Object.keys(helpful).forEach((id) => {
        if (commentAuthor.get(id) === username) rep += REP.helpful;
      });

      // Challenges solved in this browser.
      const solves = store.get('solves', {})[username] || {};
      Object.keys(solves).forEach((id) => {
        const post = posts.find((p) => p.id === id);
        const diff = post && post.challenge && taxonomy.difficulty[post.challenge.difficulty];
        rep += diff ? diff.points : 0;
      });

      // Reputation a moderator took away.
      rep -= db.penaltyPoints(username);
      return Math.max(1, rep);
    },

    /** Upvotes on a member's posts and comments (seed scores count as upvotes). */
    upvotesReceived(username) {
      const ups = {};
      const votes = store.get('votes', {});
      Object.keys(votes).forEach((voter) => ['p', 'c'].forEach((k) => {
        const map = (votes[voter] && votes[voter][k]) || {};
        Object.keys(map).forEach((id) => { if (map[id] > 0) ups[k + id] = (ups[k + id] || 0) + 1; });
      }));
      const removedP = removedMap('p');
      const removedC = removedMap('c');
      let n = 0;
      store.get('posts', []).concat(seedPosts()).forEach((p) => {
        if (p.author === username && !removedP[p.id]) n += (p.isSeed ? Math.max(0, p.score) : 0) + (ups['p' + p.id] || 0);
      });
      store.get('comments', []).concat(seedComments()).forEach((c) => {
        if (c.author === username && !c.deleted && !removedC[c.id]) n += (c.isSeed ? Math.max(0, c.score) : 0) + (ups['c' + c.id] || 0);
      });
      return n;
    },

    stats(username) {
      const posts = db.posts().filter((p) => p.author === username);
      const comments = db.allComments().filter((c) => c.author === username && !c.deleted);
      const mine = new Set(comments.map((c) => c.id));
      const allPosts = db.posts();
      const acceptedAnswers = allPosts.filter((p) => p.acceptedId && mine.has(p.acceptedId)).length;
      const helpful = Object.keys(store.get('helpful', {})).filter((id) => mine.has(id)).length;
      return {
        posts: posts.length,
        comments: comments.length,
        challengesCreated: posts.filter((p) => p.category === 'challenge').length,
        solved: db.solvedChallenges(username).length,
        acceptedAnswers,
        helpful,
        topScore: posts.reduce((m, p) => Math.max(m, p.score), 0),
      };
    },

    /**
     * Award tracks with the member's progress: { id, label, icon, desc, unit, steps, value,
     * tier (0 = not earned yet … 5 = diamond), tierInfo, next (threshold or null), nextTier }.
     */
    awards(username) {
      const user = db.user(username);
      if (!user) return [];
      const s = db.stats(username);
      const values = {
        reputation: db.reputation(username),
        upvotes: db.upvotesReceived(username),
        helper: s.acceptedAnswers + s.helpful,
        challenger: s.solved,
        setter: s.challengesCreated,
        writer: s.posts,
        commentator: s.comments,
        veteran: Math.max(0, Math.floor((Date.now() - user.joinedAt) / DAY)),
      };
      return AWARD_TRACKS.map((t) => {
        const value = values[t.id] || 0;
        let tier = 0;
        while (tier < t.steps.length && value >= t.steps[tier]) tier++;
        return Object.assign({}, t, {
          value,
          tier,
          tierInfo: tier ? TIERS[tier - 1] : null,
          next: tier < t.steps.length ? t.steps[tier] : null,
          nextTier: TIERS[tier] || null,
          prev: tier ? t.steps[tier - 1] : 0,
        });
      });
    },

    /**
     * Awards the logged-in member reached since we last looked: [{ award, tier }].
     * The first look only records where they are, so nobody gets a flood of old news.
     */
    checkAwards() {
      const user = currentUsername();
      if (!user || !isLocalUser(user)) return [];
      const seen = store.get('awardsSeen', {})[user];
      const now = db.awards(user);
      const record = {};
      now.forEach((a) => { record[a.id] = a.tier; });
      const gained = seen ? now.filter((a) => a.tier > (seen[a.id] || 0)) : [];
      if (!seen || gained.length) store.update('awardsSeen', {}, (all) => { all[user] = Object.assign({}, all[user], record); return all; });
      return gained;
    },
  };

  /* ======================================================================
   * Moderation, safety and site settings
   *   staff roles · reports · removing content · sanctions · activity log
   *   blocks · saved-post privacy · contact messages · announcement · insights
   * Every staff action checks the role itself, so a page can't skip the check.
   * ==================================================================== */

  function requireStaff() {
    const me = currentUsername();
    return me && staffRole(me) && !restriction(me) ? me : null;
  }

  function requireAdmin() {
    const me = requireStaff();
    return me && staffRole(me) === 'admin' ? me : null;
  }

  const NOT_STAFF = { ok: false, error: 'Only moderators and admins can do that.' };
  const NOT_ADMIN = { ok: false, error: 'Only admins can do that.' };

  /** Close the open reports on a post or comment and let the people who reported it know. */
  function resolveReports(kind, id, outcome) {
    const me = currentUsername();
    const now = Date.now();
    const reporters = new Set();
    store.update('reports', [], (list) => {
      list.forEach((r) => {
        if (r.kind !== kind || r.targetId !== id || r.status !== 'open') return;
        Object.assign(r, { status: outcome === 'dismissed' ? 'dismissed' : 'actioned', outcome, reviewedBy: me, reviewedAt: now });
        reporters.add(r.reporter);
      });
      return list;
    });
    const info = contentInfo(kind, id);
    reporters.forEach((name) => notify(name, {
      type: 'report-update', actor: null, outcome, kind,
      postId: info ? info.postId : null, commentId: kind === 'c' ? id : null, title: info ? info.title : '',
    }));
    return reporters.size;
  }

  Object.assign(db, {
    staffRole,
    contentInfo,

    isStaff(username) {
      return !!staffRole(username || currentUsername());
    },

    isAdmin(username) {
      return staffRole(username || currentUsername()) === 'admin';
    },

    /** Staff can act on members ranked below them (moderators < admins), never on themselves. */
    canModerate(target) {
      const me = currentUsername();
      return !!requireStaff() && !!target && target !== me && !!db.user(target) && staffRank(me) > staffRank(target);
    },

    restriction,

    /* ---------- staff roles (admins) ---------- */

    setStaffRole(username, role) {
      const me = requireAdmin();
      if (!me) return NOT_ADMIN;
      if (username === me) return { ok: false, error: 'You can’t change your own role. Ask another admin.' };
      if (!db.user(username)) return { ok: false, error: 'There’s no member called @' + username + '.' };
      if (!['admin', 'moderator', 'member'].includes(role)) return { ok: false, error: 'Unknown role.' };
      if ((staffRole(username) || 'member') === role) return { ok: true };
      store.update('staff', {}, (s) => { s[username] = role; return s; });
      notify(username, { type: 'role', actor: null, role });
      log({ action: 'role', user: username, detail: role });
      events.emit('moderation');
      events.emit('auth');
      return { ok: true };
    },

    staffMembers() {
      return db.users().filter((u) => u.staff);
    },

    /* ---------- reports ---------- */

    /** Report a post ('p') or comment ('c'). reason: an id from taxonomy.reportReasons. */
    report({ kind, id, reason, details }) {
      const me = currentUsername();
      if (!me) return { ok: false, error: 'Log in to report posts and comments.' };
      if (!reasonById.has(reason)) return { ok: false, error: 'Choose a reason for your report.' };
      const text = String(details || '').trim().slice(0, 500);
      if (reason === 'other' && !text) return { ok: false, error: 'Tell the moderators what’s wrong, so they know what to look for.', field: 'details' };
      const info = contentInfo(kind, id);
      if (!info || info.removed) return { ok: false, error: 'This has already been removed.' };
      if (info.author === me) return { ok: false, error: 'You can’t report your own post or comment.' };
      if (db.myOpenReport(kind, id)) return { ok: false, error: 'You’ve already reported this. A moderator will look at it soon.' };
      const r = { id: util.uid('r'), kind, targetId: id, postId: info.postId, author: info.author, reporter: me, reason, details: text, at: Date.now(), status: 'open' };
      store.update('reports', [], (list) => { list.push(r); return list; });
      events.emit('moderation');
      return { ok: true, report: r };
    },

    myOpenReport(kind, id) {
      const me = currentUsername();
      return store.get('reports', []).find((r) => r.reporter === me && r.kind === kind && r.targetId === id && r.status === 'open') || null;
    },

    openReportCount() {
      const keys = new Set();
      store.get('reports', []).forEach((r) => { if (r.status === 'open') keys.add(r.kind + r.targetId); });
      return keys.size;
    },

    /**
     * Reports grouped by what they point at. 'open': one group per post or comment, most
     * reported first. 'closed': one group per review, newest first.
     */
    reportGroups(which) {
      const open = which === 'open';
      const groups = new Map();
      store.get('reports', []).forEach((r) => {
        if ((r.status === 'open') !== open) return;
        const key = r.kind + ':' + r.targetId + (open ? '' : ':' + r.reviewedAt);
        if (!groups.has(key)) {
          groups.set(key, { key, kind: r.kind, targetId: r.targetId, postId: r.postId, author: r.author, reports: [], status: r.status, outcome: r.outcome, reviewedBy: r.reviewedBy, reviewedAt: r.reviewedAt });
        }
        groups.get(key).reports.push(r);
      });
      const list = Array.from(groups.values()).map((g) => {
        const counts = {};
        g.reports.forEach((r) => { counts[r.reason] = (counts[r.reason] || 0) + 1; });
        g.reasons = Object.keys(counts).map((id) => ({ id, label: reasonById.get(id).label, count: counts[id] })).sort((a, b) => b.count - a.count);
        g.latestAt = Math.max.apply(null, g.reports.map((r) => r.at));
        g.reports.sort((a, b) => b.at - a.at);
        g.info = contentInfo(g.kind, g.targetId);
        return g;
      });
      return open
        ? list.sort((a, b) => b.reports.length - a.reports.length || b.latestAt - a.latestAt)
        : list.sort((a, b) => b.reviewedAt - a.reviewedAt);
    },

    /** No rule broken: close the reports without touching the content. */
    dismissReports(kind, id) {
      if (!requireStaff()) return NOT_STAFF;
      const info = contentInfo(kind, id);
      if (!resolveReports(kind, id, 'dismissed')) return { ok: false, error: 'Those reports were already reviewed.' };
      log({ action: 'dismiss', kind, targetId: id, postId: info && info.postId, user: info && info.author });
      events.emit('moderation');
      return { ok: true };
    },

    /* ---------- removing content ---------- */

    removal(kind, id) {
      return removedMap(kind)[id] || null;
    },

    /** Hide a post or comment from everyone. Reversible with restoreContent(). */
    removeContent(kind, id, { reason, note } = {}) {
      if (!requireStaff()) return NOT_STAFF;
      if (!reasonById.has(reason)) return { ok: false, error: 'Choose the rule it breaks.' };
      const info = contentInfo(kind, id);
      if (!info) return { ok: false, error: 'That post or comment no longer exists.' };
      if (info.removed) return { ok: true };
      const text = String(note || '').trim().slice(0, 500);
      store.update('removed', {}, (r) => {
        r[kind] = r[kind] || {};
        r[kind][id] = { by: currentUsername(), at: Date.now(), reason, note: text };
        return r;
      });
      if (kind === 'p' && (store.get('site', {}) || {}).pinned === id) store.update('site', {}, (s) => { s.pinned = null; return s; });
      resolveReports(kind, id, 'removed');
      notify(info.author, { type: 'removed', actor: null, kind, postId: info.postId, title: info.title, reason, note: text });
      log({ action: 'remove', kind, targetId: id, postId: info.postId, user: info.author, reason, note: text });
      events.emit(kind === 'p' ? 'posts' : 'comments', info.postId);
      events.emit('moderation');
      return { ok: true };
    },

    restoreContent(kind, id) {
      if (!requireStaff()) return NOT_STAFF;
      const info = contentInfo(kind, id);
      if (!info || !info.removed) return { ok: false, error: 'That isn’t removed.' };
      store.update('removed', {}, (r) => { delete (r[kind] || {})[id]; return r; });
      log({ action: 'restore', kind, targetId: id, postId: info.postId, user: info.author });
      events.emit(kind === 'p' ? 'posts' : 'comments', info.postId);
      events.emit('moderation');
      return { ok: true };
    },

    /* ---------- sanctions: warning, reputation penalty, suspension (soft ban), ban ---------- */

    sanctions(username) {
      return store.get('sanctions', []).filter((s) => s.username === username).sort((a, b) => b.at - a.at);
    },

    penaltyPoints(username) {
      return store.get('sanctions', []).reduce((n, s) => n + (s.username === username && s.type === 'penalty' && !s.liftedAt ? s.points : 0), 0);
    },

    /**
     * type: 'warning' | 'penalty' (with points) | 'suspension' (with days) | 'ban'.
     * report: { kind, id } closes the reports that led here.
     */
    sanction(username, { type, points, days, reason, note, report } = {}) {
      const me = requireStaff();
      if (!me) return NOT_STAFF;
      if (!db.canModerate(username)) return { ok: false, error: 'You can’t moderate @' + username + '. Moderators can only act on members, and admins on members and moderators.' };
      if (!reasonById.has(reason)) return { ok: false, error: 'Choose the rule they broke.' };
      if (!['warning', 'penalty', 'suspension', 'ban'].includes(type)) return { ok: false, error: 'Choose what to do.' };
      const current = restriction(username);
      if (current && current.type === 'ban' && type !== 'warning') return { ok: false, error: '@' + username + ' is already banned. Lift the ban first to choose something else.' };
      const now = Date.now();
      const s = { id: util.uid('s'), username, type, reason, note: String(note || '').trim().slice(0, 500), by: me, at: now };
      if (type === 'penalty') {
        if (!taxonomy.penaltyPoints.includes(+points)) return { ok: false, error: 'Choose how much reputation to take away.' };
        s.points = +points;
      }
      if (type === 'suspension') {
        if (!taxonomy.suspendDays.includes(+days)) return { ok: false, error: 'Choose how long the suspension lasts.' };
        s.days = +days;
        s.until = now + s.days * DAY;
      }
      store.update('sanctions', [], (list) => {
        // A new suspension or ban replaces a running suspension.
        if (type === 'suspension' || type === 'ban') {
          list.forEach((x) => {
            if (x.username === username && x.type === 'suspension' && !x.liftedAt && x.until > now) Object.assign(x, { liftedAt: now, liftedBy: me, replaced: true });
          });
        }
        list.push(s);
        return list;
      });
      if (type === 'ban') {
        // A banned account is signed out of this device's account switcher.
        store.update('accounts', [], (list) => list.filter((n) => n !== username));
      }
      notify(username, { type: 'sanction', actor: null, sanction: type, points: s.points, until: s.until, reason, note: s.note });
      log({ action: type, user: username, reason, note: s.note, points: s.points, days: s.days });
      if (report) resolveReports(report.kind, report.id, 'sanctioned');
      events.emit('moderation');
      events.emit('auth');
      return { ok: true, sanction: s };
    },

    /** Lift a suspension or ban (no id), or undo one sanction such as a reputation penalty (id). */
    liftSanction(username, id) {
      const me = requireStaff();
      if (!me) return NOT_STAFF;
      if (!db.canModerate(username)) return { ok: false, error: 'You can’t moderate @' + username + '.' };
      const now = Date.now();
      const lifted = [];
      store.update('sanctions', [], (list) => {
        list.forEach((x) => {
          if (x.username !== username || x.liftedAt) return;
          const match = id ? x.id === id : (x.type === 'ban' || (x.type === 'suspension' && x.until > now));
          if (match && x.type !== 'warning') { Object.assign(x, { liftedAt: now, liftedBy: me }); lifted.push(x); }
        });
        return list;
      });
      if (!lifted.length) return { ok: false, error: 'There’s nothing to lift.' };
      lifted.forEach((x) => notify(username, { type: 'lifted', actor: null, sanction: x.type, points: x.points }));
      log({ action: 'lift', user: username, detail: lifted.map((x) => x.type).join(',') });
      events.emit('moderation');
      events.emit('auth');
      return { ok: true };
    },

    /* ---------- activity log (admins) ---------- */

    modlog() {
      return store.get('modlog', []).slice().sort((a, b) => b.at - a.at);
    },

    /* ---------- blocking ---------- */

    blocked(username) {
      const user = username || currentUsername();
      return user ? (store.get('blocks', {})[user] || []).slice() : [];
    },

    isBlocked(target) {
      return blockedBy(currentUsername(), target);
    },

    /** Blocking hides someone's posts and comments from you and stops their notifications. */
    setBlocked(target, on) {
      const me = currentUsername();
      if (!me) return { ok: false, error: 'Log in to block members.' };
      if (target === me) return { ok: false, error: 'You can’t block yourself.' };
      if (!db.user(target)) return { ok: false, error: 'There’s no member called @' + target + '.' };
      store.update('blocks', {}, (all) => {
        const list = (all[me] || []).filter((n) => n !== target);
        all[me] = on ? list.concat(target) : list;
        return all;
      });
      events.emit('blocks', target);
      return { ok: true };
    },

    /* ---------- privacy ---------- */

    savedPublic(username) {
      const p = store.get('privacy', {})[username || currentUsername()];
      return !!(p && p.savedPublic);
    },

    setSavedPublic(on) {
      const me = currentUsername();
      if (!me) return false;
      store.update('privacy', {}, (all) => { all[me] = Object.assign({}, all[me], { savedPublic: !!on }); return all; });
      events.emit('profile', me);
      return true;
    },

    /* ---------- contact messages ---------- */

    /** From the contact form. Visitors who aren't logged in give a name and an email. */
    sendMessage({ name, email, topic, body }) {
      const me = currentUsername();
      const errors = {};
      const text = String(body || '').trim();
      if (!me) {
        if (!String(name || '').trim()) errors.name = 'Enter your name.';
        const eErr = auth.emailError(email);
        if (eErr) errors.email = eErr;
      }
      if (!MESSAGE_TOPICS.some((t) => t.id === topic)) errors.topic = 'Choose what your message is about.';
      if (text.length < 10) errors.body = text ? 'Write a little more, so we know how to help (at least 10 characters).' : 'Write your message.';
      else if (text.length > 2000) errors.body = 'Messages can be at most 2,000 characters.';
      if (Object.keys(errors).length) return { ok: false, errors };
      const msg = {
        id: util.uid('m'), from: me, name: me ? null : String(name).trim().slice(0, 60), email: me ? null : String(email).trim().toLowerCase(),
        topic, body: text, at: Date.now(), status: 'open', read: false, replies: [],
      };
      store.update('messages', [], (list) => { list.push(msg); return list; });
      events.emit('messages');
      return { ok: true, message: msg };
    },

    messages() {
      if (!requireStaff()) return [];
      return store.get('messages', []).slice().sort((a, b) => b.at - a.at);
    },

    myMessages() {
      const me = currentUsername();
      return me ? store.get('messages', []).filter((m) => m.from === me).sort((a, b) => b.at - a.at) : [];
    },

    unreadMessageCount() {
      return requireStaff() ? store.get('messages', []).filter((m) => !m.read && m.status === 'open').length : 0;
    },

    markMessagesRead() {
      if (!requireStaff()) return;
      if (!store.get('messages', []).some((m) => !m.read)) return;
      store.update('messages', [], (list) => { list.forEach((m) => { m.read = true; }); return list; });
      events.emit('messages');
    },

    /** Replies reach the sender as a notification, so only messages from local accounts can be answered. */
    replyMessage(id, body) {
      const me = requireStaff();
      if (!me) return NOT_STAFF;
      const text = String(body || '').trim();
      if (!text) return { ok: false, error: 'Write a reply first.' };
      if (text.length > 2000) return { ok: false, error: 'Replies can be at most 2,000 characters.' };
      const msg = store.get('messages', []).find((m) => m.id === id);
      if (!msg) return { ok: false, error: 'That message no longer exists.' };
      if (!msg.from || !isLocalUser(msg.from)) return { ok: false, error: 'This visitor wasn’t logged in, so there’s no way to send them a reply.' };
      store.update('messages', [], (list) => {
        const m = list.find((x) => x.id === id);
        m.replies = (m.replies || []).concat({ by: me, body: text, at: Date.now() });
        m.status = 'answered';
        m.read = true;
        return list;
      });
      notify(msg.from, { type: 'message-reply', actor: null, messageId: id, excerpt: util.excerpt(text, 140) });
      log({ action: 'reply', user: msg.from, detail: util.excerpt(text, 80) });
      events.emit('messages');
      return { ok: true };
    },

    setMessageStatus(id, status) {
      const me = requireStaff();
      if (!me) return NOT_STAFF;
      if (!['open', 'closed'].includes(status)) return { ok: false, error: 'Unknown status.' };
      let msg = null;
      store.update('messages', [], (list) => {
        msg = list.find((x) => x.id === id);
        if (msg) {
          msg.status = status === 'open' ? (msg.replies && msg.replies.length ? 'answered' : 'open') : 'closed';
          msg.read = true;
        }
        return list;
      });
      if (!msg) return { ok: false, error: 'That message no longer exists.' };
      log({ action: status === 'closed' ? 'close-message' : 'reopen-message', user: msg.from || null, detail: msg.from ? '' : msg.name });
      events.emit('messages');
      return { ok: true };
    },

    /* ---------- site settings: announcement and pinned post ---------- */

    site() {
      const s = store.get('site', {}) || {};
      const pinned = s.pinned && db.post(s.pinned) ? s.pinned : null;
      return { announcement: s.announcement && s.announcement.text ? s.announcement : null, pinned };
    },

    setAnnouncement({ text, tone }) {
      const me = requireAdmin();
      if (!me) return NOT_ADMIN;
      const t = String(text || '').trim().replace(/\s+/g, ' ');
      if (!t) return { ok: false, error: 'Write the announcement first.' };
      if (t.length > 240) return { ok: false, error: 'Announcements can be at most 240 characters.' };
      const toneOk = ['info', 'warning', 'success'].includes(tone) ? tone : 'info';
      store.update('site', {}, (s) => { s.announcement = { id: util.uid('a'), text: t, tone: toneOk, by: me, at: Date.now() }; return s; });
      log({ action: 'announce', detail: t });
      events.emit('site');
      return { ok: true };
    },

    clearAnnouncement() {
      const me = requireAdmin();
      if (!me) return NOT_ADMIN;
      store.update('site', {}, (s) => { s.announcement = null; return s; });
      log({ action: 'announce-clear' });
      events.emit('site');
      return { ok: true };
    },

    /** Pin one post to the top of the home feed (null unpins). */
    setPinned(postId) {
      if (!requireStaff()) return NOT_STAFF;
      const before = db.site().pinned;
      if (postId && !db.post(postId)) return { ok: false, error: 'That post doesn’t exist.' };
      store.update('site', {}, (s) => { s.pinned = postId || null; return s; });
      log({ action: postId ? 'pin' : 'unpin', kind: 'p', targetId: postId || before, postId: postId || before });
      events.emit('site');
      return { ok: true };
    },

    /* ---------- insights (admins) ---------- */

    insights(days = 14) {
      const posts = db.posts();
      const comments = db.allComments().filter((c) => !c.deleted);
      const users = db.users();
      const DAY0 = new Date();
      DAY0.setHours(0, 0, 0, 0);
      const first = DAY0.getTime() - (days - 1) * DAY;
      const perDay = [];
      for (let i = 0; i < days; i++) {
        const d = new Date(first);
        d.setDate(d.getDate() + i);
        perDay.push({ at: d.getTime(), posts: 0, comments: 0 });
      }
      const bucket = (ts) => {
        if (ts < first) return null;
        for (let i = perDay.length - 1; i >= 0; i--) if (ts >= perDay[i].at) return perDay[i];
        return null;
      };
      posts.forEach((p) => { const b = bucket(p.createdAt); if (b) b.posts++; });
      comments.forEach((c) => { const b = bucket(c.createdAt); if (b) b.comments++; });

      const count = (list, keyFn) => {
        const m = {};
        list.forEach((x) => [].concat(keyFn(x)).forEach((k) => { if (k) m[k] = (m[k] || 0) + 1; }));
        return m;
      };
      const byCat = count(posts, (p) => p.category);
      const byLang = count(posts, (p) => p.languages || []);
      const byTag = count(posts, (p) => p.tags || []);
      const reports = store.get('reports', []);
      const byReason = count(reports, (r) => r.reason);
      const votes = store.get('votes', {});
      let voteCount = 0;
      Object.keys(votes).forEach((u) => ['p', 'c'].forEach((k) => { voteCount += Object.keys((votes[u] && votes[u][k]) || {}).length; }));
      const challenges = posts.filter((p) => p.challenge);
      const top = (m, n) => Object.keys(m).sort((a, b) => m[b] - m[a] || a.localeCompare(b)).slice(0, n).map((k) => ({ id: k, count: m[k] }));
      return {
        totals: {
          members: users.length,
          localMembers: users.filter((u) => !u.isSeed).length,
          posts: posts.length,
          comments: comments.length,
          challenges: challenges.length,
          solves: challenges.reduce((n, p) => n + db.solveCount(p.id), 0),
          votes: voteCount,
          openReports: db.openReportCount(),
          reports: reports.length,
          restricted: users.filter((u) => u.restriction).length,
          openMessages: store.get('messages', []).filter((m) => m.status === 'open').length,
        },
        perDay,
        categories: taxonomy.categories.map((c) => ({ id: c.id, label: c.label, count: byCat[c.id] || 0 })),
        languages: top(byLang, 8).map((x) => Object.assign(x, { label: (taxonomy.language(x.id) || { label: x.id }).label })),
        tags: top(byTag, 10),
        reasons: REPORT_REASONS.map((r) => ({ id: r.id, label: r.label, count: byReason[r.id] || 0 })).filter((r) => r.count),
      };
    },
  });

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
  let bannedNotice = null;

  /**
   * Browsers that had accounts before admins existed: the oldest local account
   * becomes the admin, so every device with accounts has someone to run it.
   */
  function ensureAdmin() {
    const users = store.get('users', []);
    if (!users.length || localAdminExists()) return;
    const first = users.slice().sort((a, b) => a.joinedAt - b.joinedAt)[0];
    store.update('staff', {}, (s) => { s[first.username] = 'admin'; return s; });
    notify(first.username, { type: 'role', actor: null, role: 'admin', first: true });
    events.emit('auth');
  }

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
      if (user.restriction && user.restriction.type === 'ban') {
        // Banned while signed in (in another tab, or by another account on this device).
        // Like logging out: carry on with another account on this device, if there is one.
        bannedNotice = name;
        const rest = store.update('accounts', [], (list) => list.filter((n) => n !== name && isLocalUser(n)));
        if (rest.length) {
          store.set('session', { username: rest[rest.length - 1] });
          return auth.current();
        }
        store.remove('session');
        return null;
      }
      return user;
    },

    /** The account that was just signed out because it's banned (once), for a message. */
    takeBanNotice() {
      const name = bannedNotice;
      bannedNotice = null;
      return name;
    },

    /** The current member's suspension or ban, or null. */
    restriction() {
      return restriction(currentUsername());
    },

    banMessage(username) {
      const r = restriction(username);
      if (!r || r.type !== 'ban') return '';
      const reason = reasonById.get(r.reason);
      return '@' + username + ' was banned by a moderator on ' + new Date(r.at).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' }) +
        (reason ? ' (' + reason.label.toLowerCase() + ')' : '') + '. If you think this is a mistake, use the contact form on the Help page.';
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
      // There's no server to appoint anyone, so the first account in a browser runs it.
      const admin = !localAdminExists();
      store.update('users', [], (users) => { users.push(user); return users; });
      if (admin) store.update('staff', {}, (s) => { s[user.username] = 'admin'; return s; });
      store.update('awardsSeen', {}, (all) => { all[user.username] = {}; return all; });
      signIn(user.username);
      notify(user.username, admin ? { type: 'welcome', actor: null, admin: true } : { type: 'welcome', actor: null });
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
      if (auth.banMessage(user.username)) return { ok: false, error: auth.banMessage(user.username), banned: true };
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
      if (auth.banMessage(username)) return false;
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
      if (auth.banMessage(user.username)) return { ok: false, error: auth.banMessage(user.username) };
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
      ensureAdmin();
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
      ensureAdmin();
    },
  };

  Object.assign(F, { util, events, store, taxonomy, db, search, auth });
})();
