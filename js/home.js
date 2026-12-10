/*
 * Home feed: search, category / language / tag filters, sorting and paging.
 * The whole filter state lives in the URL (?q=&cat=&lang=a,b&tag=&sort=&saved=1),
 * so results can be bookmarked and shared, and Back/Forward work as expected.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, db, search, taxonomy, store, events, ui } = F;
  const { $, $$, icon } = ui;
  const esc = util.esc;

  const PAGE_SIZE = 12;
  const SORTS = ['relevance', 'latest', 'top', 'hot'];
  const DEFAULT_TITLE = document.title;

  const els = {
    title: $('#feed-title'),
    sub: $('#feed-sub'),
    icon: $('#feed-icon'),
    summary: $('#feed-summary'),
    status: $('#feed-status'),
    list: $('#post-list'),
    more: $('#show-more'),
    input: $('#search-input'),
    filterToggle: $('.filter-toggle'),
    langFilter: $('#lang-filter'),
  };

  let state = readState();
  let limit = PAGE_SIZE;
  let last = null; // result of the latest compute()
  let sheet = null;

  /* ---------------------------------------------------------------- state & URL */

  function readState() {
    const p = new URLSearchParams(location.search);
    let cat = p.get('cat') || '';
    if (cat === 'problem' || cat === 'question') cat = 'help'; // links from the old site
    const langs = [];
    (p.get('lang') || '').split(',').forEach((id) => {
      const lid = taxonomy.languageFromAlias(id);
      if (lid && !langs.includes(lid)) langs.push(lid);
    });
    const sort = p.get('sort') || '';
    return {
      q: (p.get('q') || '').trim().slice(0, 200),
      cat: taxonomy.category(cat) ? cat : '',
      langs,
      tag: (p.get('tag') || '').trim().toLowerCase().slice(0, 40),
      sort: SORTS.includes(sort) ? sort : '',
      saved: p.get('saved') === '1',
    };
  }

  /* Sorting means different things in the feed (Latest / Top / Hot tabs) and in search results
     (a "Sort by" menu: Best match / Newest / Most votes). Starting a search switches to Best match
     and remembers the feed's tab; clearing the search goes back to that tab. */
  let feedSort = '';
  function searchPatch(q) {
    if (q && !state.q) {
      feedSort = state.sort;
      return { q, sort: '' };
    }
    if (!q && state.q) {
      const sort = feedSort;
      feedSort = '';
      return { q: '', sort };
    }
    return { q };
  }

  function urlOf(s) {
    const p = new URLSearchParams();
    if (s.saved) p.set('saved', '1');
    if (s.q) p.set('q', s.q);
    if (s.cat) p.set('cat', s.cat);
    if (s.langs.length) p.set('lang', s.langs.join(','));
    if (s.tag) p.set('tag', s.tag);
    if (sortOf(s) !== defaultSort(s)) p.set('sort', sortOf(s));
    const qs = p.toString().replace(/%2C/gi, ',');
    return location.pathname + (qs ? '?' + qs : '');
  }

  function defaultSort(s) {
    return s.q ? 'relevance' : 'latest';
  }

  function sortOf(s) {
    if (s.q) return s.sort === 'latest' || s.sort === 'top' ? s.sort : 'relevance';
    return s.sort === 'top' || s.sort === 'hot' ? s.sort : 'latest';
  }

  function filterCount(s) {
    return (s.cat ? 1 : 0) + s.langs.length + (s.tag ? 1 : 0);
  }

  function isFiltered(s) {
    return !!(s.q || s.saved || filterCount(s));
  }

  function setState(patch, { push = true, scroll = true } = {}) {
    state = Object.assign({}, state, patch);
    limit = PAGE_SIZE;
    const url = urlOf(state);
    if (url !== location.pathname + location.search) {
      history[push ? 'pushState' : 'replaceState'](null, '', url);
    }
    render();
    if (scroll) scrollToFeed();
  }

  function scrollToFeed() {
    const head = $('.feed-head');
    if (head && head.getBoundingClientRect().top < 0) head.scrollIntoView({ block: 'start' });
  }

  /* ---------------------------------------------------------------- data */

  function hotness(p, now) {
    const hours = Math.max(0, (now - p.createdAt) / util.HOUR);
    return (Math.max(p.score, 0) + p.commentCount * 2 + 1) / Math.pow(hours + 2, 1.5);
  }

  function compute() {
    const blocked = new Set(db.blocked());
    const all = db.posts();
    const saved = state.saved ? new Set(db.savedIds()) : null;
    const terms = search.terms(state.q);
    const relevance = new Map();
    let hiddenBlocked = 0;

    // Posts matching the search (and the saved view); the facets are counted from these.
    // Posts by members the visitor blocked are left out (and counted, so the feed can say so).
    const base = all.filter((p) => {
      if (saved && !saved.has(p.id)) return false;
      if (blocked.has(p.author)) {
        if (search.score(p, terms)) hiddenBlocked++;
        return false;
      }
      const s = search.score(p, terms);
      if (!s) return false;
      relevance.set(p.id, s);
      return true;
    });

    const passes = (p, skip) =>
      (skip === 'cat' || !state.cat || p.category === state.cat) &&
      (skip === 'lang' || !state.langs.length || (p.languages || []).some((l) => state.langs.includes(l))) &&
      (skip === 'tag' || !state.tag || (p.tags || []).includes(state.tag));

    const results = base.filter((p) => passes(p));
    const catCounts = {};
    const langCounts = {};
    base.forEach((p) => {
      if (passes(p, 'cat')) catCounts[p.category] = (catCounts[p.category] || 0) + 1;
      if (passes(p, 'lang')) (p.languages || []).forEach((l) => { langCounts[l] = (langCounts[l] || 0) + 1; });
    });

    const now = Date.now();
    const byNew = (a, b) => b.createdAt - a.createdAt;
    const sort = sortOf(state);
    if (sort === 'hot') {
      const h = new Map(results.map((p) => [p.id, hotness(p, now)]));
      results.sort((a, b) => h.get(b.id) - h.get(a.id) || byNew(a, b));
    } else if (sort === 'top') {
      results.sort((a, b) => b.score - a.score || b.commentCount - a.commentCount || byNew(a, b));
    } else if (sort === 'relevance') {
      results.sort((a, b) => relevance.get(b.id) - relevance.get(a.id) || b.score - a.score || byNew(a, b));
    } else {
      results.sort(byNew);
    }
    // A pinned post leads the unfiltered feed instead of taking its usual place.
    const pinnedId = db.site().pinned;
    const pinned = !isFiltered(state) && pinnedId ? results.find((p) => p.id === pinnedId) || null : null;
    const listed = pinned ? results.filter((p) => p !== pinned) : results;
    return { all, results: listed, pinned, terms, catCounts, langCounts, sort, hiddenBlocked, total: results.length };
  }

  /* ---------------------------------------------------------------- rendering */

  function render() {
    last = compute();
    const { results } = last;
    document.documentElement.dataset.hero = store.get('heroHidden', false) || isFiltered(state) ? 'off' : 'on';
    renderHead();
    renderToolbar();
    renderSummary(last.total);
    renderList(results);
    updateCategoryNav(last.catCounts);
    $$('.lang-filter').forEach((c) => updateLangChips(c, last.langCounts));
    const clearLangs = $('[data-clear-langs]');
    if (clearLangs) clearLangs.hidden = !state.langs.length;
    $$('#tag-cloud [data-filter-tag]').forEach((a) => {
      if (a.dataset.filterTag === state.tag) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
    ui.setCurrentNav(state.saved ? 'saved' : isFiltered(state) ? null : 'home');
    if (sheet && sheet.open) renderSheet();
  }

  function renderHead() {
    const cat = taxonomy.category(state.cat);
    let title = 'All posts';
    let sub = 'Questions, ideas, projects and challenges from the community';
    let ic = '';
    let catAttr = '';
    if (state.saved) {
      title = 'Saved posts';
      sub = 'Posts you bookmarked to come back to later';
      ic = 'bookmark';
    } else if (cat) {
      title = cat.label;
      sub = cat.desc;
      ic = cat.icon;
      catAttr = cat.id;
    } else if (state.q) {
      title = 'Search results';
      sub = { relevance: 'Best matches first', latest: 'Newest first', top: 'Most upvoted first' }[sortOf(state)] +
        '. Put "quotes" around words to search for an exact phrase.';
      ic = 'search';
    }
    els.title.textContent = title;
    els.sub.textContent = sub;
    els.icon.hidden = !ic;
    els.icon.innerHTML = ic ? icon(ic) : '';
    if (catAttr) els.icon.dataset.cat = catAttr;
    else delete els.icon.dataset.cat;
    document.title = isFiltered(state) ? (state.q ? '“' + state.q + '” · ' : '') + title + ' · Findit' : DEFAULT_TITLE;
  }

  function renderToolbar() {
    const sort = last.sort;
    $('#feed-sort').hidden = !!state.q;
    $('#search-sort-wrap').hidden = !state.q;
    $$('[data-sort]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sort === sort));
    if (state.q) $('#search-sort').value = sort;
    const n = filterCount(state);
    const badge = $('.badge-count', els.filterToggle);
    badge.hidden = !n;
    badge.innerHTML = n ? n + '<span class="sr-only"> active</span>' : '';
  }

  function chip(label, removeKey, removeLabel, { iconHtml = '', cat = '' } = {}) {
    return '<span class="chip"' + (cat ? ' data-cat="' + cat + '"' : '') + '>' + iconHtml + '<span>' + label + '</span>' +
      '<button type="button" class="chip-remove" data-remove="' + esc(removeKey) + '" aria-label="' + esc(removeLabel) + '">' + icon('x') + '</button></span>';
  }

  function renderSummary(total) {
    const n = total;
    const noun = state.q ? (n === 1 ? 'result' : 'results') : (n === 1 ? 'post' : 'posts');
    let html = '<span><strong>' + n + '</strong> ' + noun + '</span>';
    const chips = [];
    if (state.q) chips.push(chip('“' + esc(state.q) + '”', 'q', 'Clear search “' + state.q + '”', { iconHtml: icon('search') }));
    if (state.cat) {
      const c = taxonomy.category(state.cat);
      chips.push(chip(esc(c.label), 'cat', 'Remove filter: ' + c.label, { iconHtml: icon(c.icon), cat: c.id }));
    }
    state.langs.forEach((id) => {
      const l = taxonomy.language(id);
      chips.push(chip(esc(l.label), 'lang:' + id, 'Remove filter: ' + l.label, { iconHtml: '<span class="lang-dot" style="--dot:' + l.color + '"></span>' }));
    });
    if (state.tag) chips.push(chip('#' + esc(state.tag), 'tag', 'Remove filter: tag ' + state.tag, { iconHtml: '' }));
    if (chips.length) {
      html += '<span class="sr-only">Active filters:</span>' + chips.join('');
      if (chips.length > 1) html += '<button type="button" class="link-btn" data-clear-all>Clear all</button>';
    }
    if (last.hiddenBlocked) {
      html += '<span class="muted blocked-count">' + icon('ban') + util.plural(last.hiddenBlocked, 'post') + ' hidden from members you blocked · <a href="settings.html#blocked">Manage</a></span>';
    }
    els.summary.innerHTML = html;

    // Screen readers hear the new count after each change.
    const what = [];
    if (state.q) what.push('for ' + state.q);
    els.status.textContent = n + ' ' + noun + (what.length ? ' ' + what.join(' ') : '') + (state.langs.length || state.cat || state.tag ? ' with the current filters' : '');
  }

  function renderList(results) {
    const pinned = last.pinned ? '<div class="pinned-post"><p class="pinned-label">' + icon('pin') + 'Pinned by the moderators</p>' + ui.postCard(last.pinned) + '</div>' : '';
    if (!results.length && pinned) {
      els.list.innerHTML = pinned;
      els.more.hidden = true;
      return;
    }
    if (!results.length) {
      els.list.innerHTML = emptyHtml();
      els.more.hidden = true;
      return;
    }
    // Highlight the words the visitor searched for (original spelling, not normalised).
    const terms = [];
    const re = /"([^"]+)"|(\S+)/g;
    let m;
    while ((m = re.exec(state.q))) terms.push(m[1] || m[2]);
    els.list.innerHTML = pinned + results.slice(0, limit).map((p) => ui.postCard(p, { terms })).join('');
    const rest = results.length - limit;
    els.more.hidden = rest <= 0;
    if (rest > 0) els.more.textContent = 'Show ' + Math.min(rest, PAGE_SIZE) + ' more (' + rest + ' remaining)';
  }

  function emptyHtml() {
    const loggedIn = !!F.auth.current();
    if (state.saved && !loggedIn) {
      return ui.emptyState({
        iconName: 'bookmark',
        title: 'Log in to see your saved posts',
        text: 'Saved posts are kept with your account, so you can find them again later.',
        actions: '<button type="button" class="btn btn-primary" data-action="login">Log in</button><a class="btn btn-secondary" href="index.html" data-action="home">Browse posts</a>',
      });
    }
    if (state.saved && !isFilteredBeyondSaved()) {
      return ui.emptyState({
        iconName: 'bookmark',
        title: 'No saved posts yet',
        text: 'Press <strong>Save</strong> on any post to keep it here for later.',
        actions: '<a class="btn btn-primary" href="index.html" data-action="home">Browse posts</a>',
      });
    }
    const filters = filterCount(state);
    const clear = '<button type="button" class="btn btn-secondary" data-clear-all>' + (state.q && !filters ? 'Clear search' : 'Clear ' + (state.q ? 'search and filters' : filters > 1 ? 'all filters' : 'filter')) + '</button>';
    if (state.q) {
      const ask = 'submit.html?title=' + encodeURIComponent(state.q);
      return ui.emptyState({
        iconName: 'search',
        title: 'No posts match “' + state.q + '”',
        text: 'Check the spelling or try fewer, more general words' + (filters ? ', or remove some filters' : '') + '. Still stuck? Ask the community.',
        actions: clear + '<a class="btn btn-primary" href="' + esc(ask) + '">' + icon('plus') + 'Ask a question</a>',
      });
    }
    return ui.emptyState({
      iconName: 'inbox',
      title: 'No posts match these filters',
      text: 'Try removing a filter, or be the first to post about this.',
      actions: clear + '<a class="btn btn-primary" href="submit.html' + (state.cat ? '?cat=' + state.cat : '') + '">' + icon('plus') + 'Create a post</a>',
    });
  }

  function isFilteredBeyondSaved() {
    return !!(state.q || filterCount(state));
  }

  /* ---------------------------------------------------------------- facets */

  function updateCategoryNav(counts) {
    $$('#category-nav [data-nav-cat]').forEach((a) => {
      const id = a.dataset.navCat;
      const n = counts[id] || 0;
      a.classList.toggle('is-empty', n === 0);
      if (id === state.cat) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
      $('.nav-count', a).innerHTML = '<span class="sr-only">(</span>' + n + '<span class="sr-only"> ' + (n === 1 ? 'post' : 'posts') + ')</span>';
    });
  }

  // Languages keep a fixed order (by total posts) so chips don't jump around while filtering.
  let langOrder = null;
  function languageOrder() {
    if (!langOrder) {
      const totals = {};
      db.posts().forEach((p) => (p.languages || []).forEach((l) => { totals[l] = (totals[l] || 0) + 1; }));
      langOrder = taxonomy.languages.filter((l) => totals[l.id]).sort((a, b) => totals[b.id] - totals[a.id]).map((l) => l.id);
    }
    return langOrder;
  }

  function buildLangChips(container) {
    const order = languageOrder().slice();
    state.langs.forEach((id) => { if (!order.includes(id)) order.push(id); });
    container.innerHTML = order.map((id) => {
      const l = taxonomy.language(id);
      return '<button type="button" class="lang-chip" data-lang-toggle="' + id + '" aria-pressed="false">' +
        '<span class="lang-dot" style="--dot:' + l.color + '"></span>' + icon('check', 'check') + esc(l.label) +
        ' <span class="count"></span></button>';
    }).join('');
  }

  function updateLangChips(container, counts) {
    if (!container.childElementCount || state.langs.some((id) => !container.querySelector('[data-lang-toggle="' + id + '"]'))) {
      buildLangChips(container);
    }
    $$('[data-lang-toggle]', container).forEach((b) => {
      const id = b.dataset.langToggle;
      const on = state.langs.includes(id);
      const n = counts[id] || 0;
      b.setAttribute('aria-pressed', on);
      b.classList.toggle('is-empty', n === 0);
      $('.count', b).innerHTML = n + '<span class="sr-only"> ' + (n === 1 ? 'post' : 'posts') + '</span>';
    });
  }

  /* ---------------------------------------------------------------- right sidebar */

  function renderAside() {
    const posts = db.posts();
    const stats = $('#site-stats');
    if (stats) {
      const tile = (n, label) => '<div class="stat-tile"><strong>' + util.compact(n) + '</strong><span>' + label + '</span></div>';
      stats.innerHTML = tile(posts.length, 'Posts') + tile(db.users().length, 'Members') + tile(posts.filter((p) => p.challenge).length, 'Challenges');
    }

    const cloud = $('#tag-cloud');
    if (cloud) {
      const counts = {};
      posts.forEach((p) => (p.tags || []).forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
      const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b)).slice(0, 12);
      cloud.innerHTML = top.map((t) => ui.tagPill(t)).join('');
    }

    const people = $('#top-users');
    if (people) {
      const ranked = db.users().map((u) => ({ u, rep: db.reputation(u.username) })).sort((a, b) => b.rep - a.rep).slice(0, 5);
      people.innerHTML = ranked.map(({ u, rep }, idx) =>
        '<li><a class="person" href="user.html?u=' + encodeURIComponent(u.username) + '">' +
        '<span class="rank" aria-hidden="true">' + (idx + 1) + '</span>' + ui.avatar(u.username) +
        '<span><span class="person-name">' + esc(u.username) + '</span><br><span class="person-sub">' + esc(taxonomy.role(u.role).label) + '</span></span>' +
        '<span class="rep" title="Reputation">' + util.compact(rep) + '<span class="sr-only"> reputation</span></span></a></li>'
      ).join('');
    }

    const activity = $('#activity');
    if (activity) {
      const blocked = new Set(db.blocked());
      const byId = new Map(posts.filter((p) => !blocked.has(p.author)).map((p) => [p.id, p]));
      const items = Array.from(byId.values()).map((p) => ({ at: p.createdAt, user: p.author, post: p, verb: p.challenge ? 'posted a challenge' : 'posted' }))
        .concat(db.allComments().filter((c) => !c.deleted && byId.has(c.postId) && !blocked.has(c.author)).map((c) => {
          const p = byId.get(c.postId);
          return { at: c.createdAt, user: c.author, post: p, comment: c, verb: c.parentId ? 'replied in' : p.category === 'help' ? 'answered' : 'commented on' };
        }))
        .sort((a, b) => b.at - a.at)
        .slice(0, 6);
      activity.innerHTML = items.map((it) =>
        '<li><a class="activity" href="post.html?id=' + encodeURIComponent(it.post.id) + (it.comment ? '#comment-' + encodeURIComponent(it.comment.id) : '') + '">' +
        ui.avatar(it.user) + '<span><strong>' + esc(it.user) + '</strong> ' + it.verb + ' <span class="title-ref">' + esc(it.post.title) + '</span>' +
        ui.timeHtml(it.at) + '</span></a></li>'
      ).join('');
    }
  }

  /* ---------------------------------------------------------------- filter sheet (tablet & phone) */

  function openSheet() {
    if (!sheet) {
      sheet = ui.makeDialog(
        '<div class="dialog-head"><h2 class="dialog-title" id="sheet-title">Filters</h2>' +
          '<button type="button" class="btn-icon sm" data-close aria-label="Close">' + icon('x') + '</button></div>' +
        '<div class="dialog-body">' +
          '<section class="sheet-section" aria-labelledby="sheet-cat"><h3 class="sheet-label" id="sheet-cat">Category</h3><ul class="nav-list" id="sheet-cats"></ul></section>' +
          '<section class="sheet-section" aria-labelledby="sheet-lang"><h3 class="sheet-label" id="sheet-lang">Languages</h3><div class="lang-filter" id="sheet-langs" role="group" aria-labelledby="sheet-lang"></div></section>' +
          '<section class="sheet-section" aria-labelledby="sheet-tags"><h3 class="sheet-label" id="sheet-tags">Popular tags</h3><div class="pill-row" id="sheet-tag-list"></div></section>' +
        '</div>' +
        '<div class="dialog-foot"><button type="button" class="btn btn-ghost" data-clear-all>Clear all</button><button type="button" class="btn btn-primary" data-close id="sheet-done"></button></div>',
        'sheet'
      );
      sheet.setAttribute('aria-labelledby', 'sheet-title');
      $('#sheet-cats', sheet).innerHTML = taxonomy.categories.map((c) =>
        '<li><button type="button" class="nav-link" data-nav-cat="' + c.id + '" aria-pressed="false"><span class="cat-icon" data-cat="' + c.id + '">' + icon(c.icon) + '</span>' +
        '<span class="label-text">' + esc(c.label) + '</span><span class="nav-count"></span></button></li>'
      ).join('');
      const cloud = $('#tag-cloud');
      $('#sheet-tag-list', sheet).innerHTML = cloud ? cloud.innerHTML : '';
    }
    renderSheet();
    sheet._open();
  }

  function renderSheet() {
    $$('#sheet-cats [data-nav-cat]', sheet).forEach((b) => {
      const n = last.catCounts[b.dataset.navCat] || 0;
      b.setAttribute('aria-pressed', b.dataset.navCat === state.cat);
      b.classList.toggle('is-empty', n === 0);
      $('.nav-count', b).innerHTML = n + '<span class="sr-only"> ' + (n === 1 ? 'post' : 'posts') + '</span>';
    });
    updateLangChips($('#sheet-langs', sheet), last.langCounts);
    $$('#sheet-tag-list [data-filter-tag]', sheet).forEach((a) => {
      if (a.dataset.filterTag === state.tag) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
    const n = last.total;
    $('#sheet-done', sheet).textContent = 'Show ' + n + ' ' + (n === 1 ? 'post' : 'posts');
    $('[data-clear-all]', sheet).disabled = !filterCount(state);
  }

  /* ---------------------------------------------------------------- interaction */

  function plainClick(e) {
    return !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0);
  }

  function focusAfterRemove(index) {
    const btns = $$('.chip-remove', els.summary);
    const target = btns[index] || btns[btns.length - 1];
    if (target) target.focus();
    else {
      els.title.tabIndex = -1;
      els.title.focus();
    }
  }

  function clearAll() {
    els.input.value = '';
    $('.search-clear').hidden = true;
    setState(Object.assign({ cat: '', langs: [], tag: '' }, searchPatch('')));
  }

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;

    const sortBtn = t.closest('[data-sort]');
    if (sortBtn) {
      setState({ sort: sortBtn.dataset.sort }, { push: false, scroll: false });
      return;
    }

    const remove = t.closest('[data-remove]');
    if (remove) {
      const idx = $$('.chip-remove', els.summary).indexOf(remove);
      const key = remove.dataset.remove;
      if (key === 'q') {
        els.input.value = '';
        $('.search-clear').hidden = true;
        setState(searchPatch(''), { scroll: false });
      } else if (key === 'cat') setState({ cat: '' }, { scroll: false });
      else if (key === 'tag') setState({ tag: '' }, { scroll: false });
      else if (key.startsWith('lang:')) setState({ langs: state.langs.filter((l) => l !== key.slice(5)) }, { scroll: false });
      focusAfterRemove(idx);
      return;
    }

    if (t.closest('[data-clear-all]')) {
      clearAll();
      if (sheet && sheet.open) renderSheet();
      else {
        els.title.tabIndex = -1;
        els.title.focus({ preventScroll: true });
      }
      return;
    }

    if (t.closest('[data-clear-langs]')) {
      setState({ langs: [] }, { scroll: false });
      return;
    }

    const langBtn = t.closest('[data-lang-toggle]');
    if (langBtn) {
      const id = langBtn.dataset.langToggle;
      const langs = state.langs.includes(id) ? state.langs.filter((l) => l !== id) : state.langs.concat(id);
      setState({ langs }, { scroll: !(sheet && sheet.open) && !langBtn.closest('.aside') });
      return;
    }

    if (t.closest('[data-action="login"]')) {
      ui.openAuth('login', { reason: 'saved' });
      return;
    }

    // Category buttons inside the filter sheet toggle the category.
    const catBtn = t.closest('button[data-nav-cat]');
    if (catBtn) {
      const id = catBtn.dataset.navCat;
      setState({ cat: state.cat === id ? '' : id, saved: false }, { scroll: false });
      return;
    }

    const link = t.closest('a');
    if (!link || !plainClick(e) || e.defaultPrevented) return;

    const navCat = link.closest('[data-nav-cat]');
    if (navCat) {
      e.preventDefault();
      const id = navCat.dataset.navCat;
      setState({ cat: state.cat === id && link.closest('#category-nav') ? '' : id, saved: false });
      if (F.ui.closeDrawer) F.ui.closeDrawer(false);
      return;
    }
    if (link.dataset.filterCat) {
      e.preventDefault();
      setState({ cat: link.dataset.filterCat });
      return;
    }
    if (link.dataset.filterLang) {
      e.preventDefault();
      const id = link.dataset.filterLang;
      if (!state.langs.includes(id)) setState({ langs: state.langs.concat(id) });
      return;
    }
    if (link.dataset.filterTag) {
      e.preventDefault();
      const tag = link.dataset.filterTag;
      setState({ tag: state.tag === tag && link.closest('#tag-cloud, #sheet-tag-list') ? '' : tag }, { scroll: !(sheet && sheet.open) });
      return;
    }
    const nav = link.closest('[data-nav]');
    if (nav && nav.dataset.nav === 'home') {
      e.preventDefault();
      els.input.value = '';
      $('.search-clear').hidden = true;
      setState({ q: '', cat: '', langs: [], tag: '', sort: '', saved: false });
      return;
    }
    if (nav && nav.dataset.nav === 'saved') {
      e.preventDefault();
      setState({ saved: true, q: '', cat: '', langs: [], tag: '' });
      els.input.value = '';
      return;
    }
    if (link.dataset.action === 'home') {
      e.preventDefault();
      setState(Object.assign({ cat: '', langs: [], tag: '', saved: false }, searchPatch('')));
    }
  });

  // Live search: results update as you type (the URL is updated without adding history entries).
  const onSearch = () => {
    const q = els.input.value.trim().slice(0, 200);
    if (q === state.q) return;
    setState(searchPatch(q), { push: !state.q && !!q, scroll: false });
  };
  els.input.addEventListener('input', util.debounce(onSearch, 160));
  $('#search-form').addEventListener('submit', () => {
    onSearch();
    scrollToFeed();
  });

  els.more.addEventListener('click', () => {
    const before = $$('.post-card', els.list).length;
    limit += PAGE_SIZE;
    renderList(last.results);
    const next = $$('.post-card .stretched', els.list)[before];
    if (next) next.focus();
  });

  els.filterToggle.addEventListener('click', openSheet);
  $('#search-sort').addEventListener('change', (e) => setState({ sort: e.target.value }, { push: false, scroll: false }));

  $('.hero-close').addEventListener('click', () => {
    store.set('heroHidden', true);
    document.documentElement.dataset.hero = 'off';
    els.title.tabIndex = -1;
    els.title.focus({ preventScroll: true });
  });

  window.addEventListener('popstate', () => {
    state = readState();
    limit = PAGE_SIZE;
    els.input.value = state.q;
    $('.search-clear').hidden = !state.q;
    render();
  });

  // Logging in/out changes vote states and the saved view; other tabs can change data too.
  const refresh = () => { render(); renderAside(); };
  events.on('auth', refresh);
  events.on('external-change', refresh);
  events.on('blocks', refresh);
  events.on('site', refresh);
  events.on('moderation', refresh);

  /* ---------------------------------------------------------------- start */

  els.input.value = state.q;
  $('.search-clear').hidden = !state.q;
  ui.renderCategoryNav({}, state.cat);
  renderAside();
  render();
})();
