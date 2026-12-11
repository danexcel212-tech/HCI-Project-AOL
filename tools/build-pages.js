// Generates the static HTML pages so every page shares the exact same shell.
// Usage: node pages.js /path/to/repo
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2];
if (!ROOT) throw new Error('repo path required');

const seedSrc = fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8');
const win = { Findit: {} };
new Function('window', seedSrc)(win);
const { categories, awards } = win.Findit.seed;

/*
 * Brand icons: two-tone SVG symbols (an outline plus a soft fill) drawn for Findit,
 * used for navigation and categories. They live in a sprite at the top of every
 * page; ui.js's icon() and i() below reference them with <use>. The colour comes
 * from `color`, the fill from --bi-fill / --bi-o (see css/main.css).
 * Everything else uses the small CSS-mask icons in css/main.css.
 */
const BRAND_ICONS = {
  // Home is a feed: a stack of post cards.
  'nav-home': ['<rect x="3" y="9" width="15.5" height="11" rx="1.8"/>',
    '<rect x="3" y="9" width="15.5" height="11" rx="1.8"/><path d="M6.5 5.5h12A2.5 2.5 0 0 1 21 8v8.5M6.5 13h8M6.5 16.5h5"/>'],
  'nav-saved': ['<path d="M6.5 4.8A1.8 1.8 0 0 1 8.3 3h7.4a1.8 1.8 0 0 1 1.8 1.8V21L12 17.2 6.5 21z"/>',
    '<path d="M6.5 4.8A1.8 1.8 0 0 1 8.3 3h7.4a1.8 1.8 0 0 1 1.8 1.8V21L12 17.2 6.5 21z"/>'],
  'nav-sandbox': ['<path d="M3 6.5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2V8H3z"/>',
    '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 8h18M7 11.5l2.8 2.3L7 16.1M12.5 16.2h4.5"/>'],
  'nav-profile': ['<circle cx="12" cy="8.5" r="3.8"/>',
    '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.8 20.2c.9-3.6 3.7-5.7 7.2-5.7s6.3 2.1 7.2 5.7"/>'],
  // Guidelines: a signpost.
  'nav-guidelines': ['<path d="M5 5h10.6l2.6 2.6-2.6 2.6H5zM19 13H8.4l-2.6 2.6 2.6 2.6H19z"/>',
    '<path d="M12 2.5V5M12 10.2V13M12 18.2v3.3M5 5h10.6l2.6 2.6-2.6 2.6H5zM19 13H8.4l-2.6 2.6 2.6 2.6H19z"/>'],
  // Help & FAQ: a lifebuoy.
  'nav-help': ['<circle cx="12" cy="12" r="8.5"/>',
    '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.6"/><path d="M6 6l3.45 3.45M14.55 14.55 18 18M18 6l-3.45 3.45M9.45 14.55 6 18"/>'],
  // Admin panel: a shield with a tick.
  'nav-admin': ['<path d="M12 3 4.8 5.8v5.6c0 4.5 3 8.1 7.2 9.6 4.2-1.5 7.2-5.1 7.2-9.6V5.8z"/>',
    '<path d="M12 3 4.8 5.8v5.6c0 4.5 3 8.1 7.2 9.6 4.2-1.5 7.2-5.1 7.2-9.6V5.8zM8.9 12.1l2.2 2.2 4.1-4.5"/>'],
  'nav-bell': ['<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.6 2.2H4.4z"/>',
    '<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.6 2.2H4.4zM9.8 21a2.3 2.3 0 0 0 4.4 0"/>'],
  // Help Needed: a question in a speech bubble (the logo's bubble shape).
  'cat-help': ['<path d="M5.5 3.8h13a2.5 2.5 0 0 1 2.5 2.5v8.4a2.5 2.5 0 0 1-2.5 2.5H11l-4.6 3.5v-3.5h-.9A2.5 2.5 0 0 1 3 14.7V6.3a2.5 2.5 0 0 1 2.5-2.5z"/>',
    '<path d="M5.5 3.8h13a2.5 2.5 0 0 1 2.5 2.5v8.4a2.5 2.5 0 0 1-2.5 2.5H11l-4.6 3.5v-3.5h-.9A2.5 2.5 0 0 1 3 14.7V6.3a2.5 2.5 0 0 1 2.5-2.5zM9.7 8.6a2.4 2.4 0 0 1 4.6.6c0 1.6-2.3 1.8-2.3 3.3"/><circle cx="12" cy="14.6" r="1.05" fill="currentColor" stroke="none"/>'],
  // Challenge: [ ✓ ], a passing test.
  'cat-challenge': ['<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
    '<path d="M8 3.8H5.3a1.5 1.5 0 0 0-1.5 1.5v13.4a1.5 1.5 0 0 0 1.5 1.5H8M16 3.8h2.7a1.5 1.5 0 0 1 1.5 1.5v13.4a1.5 1.5 0 0 1-1.5 1.5H16M8.6 12.3l2.3 2.3 4.6-5"/>'],
  'cat-idea': ['<path d="M12 3.2a5.8 5.8 0 0 0-3.5 10.4c.6.5 1 1.2 1 2v.4h5v-.4c0-.8.4-1.5 1-2A5.8 5.8 0 0 0 12 3.2z"/>',
    '<path d="M12 3.2a5.8 5.8 0 0 0-3.5 10.4c.6.5 1 1.2 1 2v.4h5v-.4c0-.8.4-1.5 1-2A5.8 5.8 0 0 0 12 3.2zM9.5 18.5h5M10.5 21h3M10.5 10.8l1.5 1.5 1.5-1.5M12 12.3V16"/>'],
  // Project: a git branch.
  'cat-project': ['<circle cx="7" cy="5.5" r="2.2"/><circle cx="7" cy="18.5" r="2.2"/><circle cx="17" cy="8" r="2.2"/>',
    '<circle cx="7" cy="5.5" r="2.2"/><circle cx="7" cy="18.5" r="2.2"/><circle cx="17" cy="8" r="2.2"/><path d="M7 7.7v8.6M17 10.2c0 3.3-2.8 4.4-5.9 5-1.6.3-3 .8-3.9 1.5"/>'],
  // Discussion: a bubble with // (a code comment).
  'cat-discussion': ['<path d="M18.5 3.8h-13A2.5 2.5 0 0 0 3 6.3v8.4a2.5 2.5 0 0 0 2.5 2.5H13l4.6 3.5v-3.5h.9a2.5 2.5 0 0 0 2.5-2.5V6.3a2.5 2.5 0 0 0-2.5-2.5z"/>',
    '<path d="M18.5 3.8h-13A2.5 2.5 0 0 0 3 6.3v8.4a2.5 2.5 0 0 0 2.5 2.5H13l4.6 3.5v-3.5h.9a2.5 2.5 0 0 0 2.5-2.5V6.3a2.5 2.5 0 0 0-2.5-2.5zM10.6 7.8 8.8 13.2M15.2 7.8l-1.8 5.4"/>'],
  'cat-resource': ['<path d="M12 6.8c2.7-1.9 5.7-2.2 8.5-1.3V19c-2.8-.9-5.8-.6-8.5 1.3z"/>',
    '<path d="M3.5 5.5c2.8-.9 5.8-.6 8.5 1.3 2.7-1.9 5.7-2.2 8.5-1.3V19c-2.8-.9-5.8-.6-8.5 1.3-2.7-1.9-5.7-2.2-8.5-1.3zM12 6.8v13.5"/>'],
};

const SPRITE = `<svg class="sprite" aria-hidden="true" focusable="false"><defs>${Object.entries(BRAND_ICONS).map(([name, [fill, line]]) =>
  `<symbol id="bi-${name}" viewBox="0 0 24 24"><g stroke="none" style="fill:var(--bi-fill,currentColor);opacity:var(--bi-o,.2)">${fill}</g>` +
  `<g fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${line}</g></symbol>`).join('')}</defs></svg>`;

const i = (name, cls) => BRAND_ICONS[name]
  ? `<svg class="i bi${cls ? ' ' + cls : ''}" aria-hidden="true" focusable="false"><use href="#bi-${name}"/></svg>`
  : `<span class="i i-${name}${cls ? ' ' + cls : ''}" aria-hidden="true"></span>`;

const LOGO = `<svg class="brand-logo" viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path class="logo-bubble" stroke-width="3.4" d="M36 20.5V13a7 7 0 0 0-7-7H11a7 7 0 0 0-7 7v12a7 7 0 0 0 7 7h1.5v7.5L22 32h1.5"/><path class="logo-blue" stroke-width="3.2" d="M13.5 15 9.5 19l4 4M26.5 15l4 4-4 4M21.5 12.5l-3 13"/><circle class="logo-blue" stroke-width="3.4" cx="34" cy="32" r="7"/><path class="logo-blue" stroke-width="3.8" d="m39.2 37.2 5.3 5.3"/><path class="logo-blue" stroke-width="1.8" opacity=".7" d="M31 29.6a3.6 3.6 0 0 1 2.6-1.2"/></svg>`;

const BRAND = `<a class="brand" href="index.html">${LOGO}<span class="brand-name">Find<span>it</span></span><span class="sr-only"> home</span></a>`;

// Runs before first paint: applies the saved theme and login state so nothing flashes or shifts.
const BOOT = `(function(){var d=document.documentElement;try{var g=function(k){return JSON.parse(localStorage.getItem('findit.v1.'+k))};if(g('theme')==='light'){d.setAttribute('data-theme','light');document.querySelector('meta[name="theme-color"]').content='#f3f5f9'}var s=g('session');if(s&&s.username)d.setAttribute('data-auth','in');if(g('heroHidden')||/[?&](q|cat|lang|tag|saved)=/.test(location.search))d.setAttribute('data-hero','off')}catch(e){}})();`;

// jQuery, the jQuery Validation Plugin and jQuery UI's effects come first on every page:
// the sign-in dialog, which every page has, validates its forms with the plugin.
// validation.js (Findit's rules and error display for the plugin) loads before ui.js.
const JQUERY = ['vendor/jquery.min', 'vendor/jquery.validate.min', 'vendor/jquery-ui.effects'];

const SCRIPTS = {
  home: [...JQUERY, 'data', 'core', 'validation', 'ui', 'home'],
  post: [...JQUERY, 'vendor/marked.umd', 'data', 'core', 'markdown', 'editor', 'runner', 'validation', 'ui', 'moderation', 'post'],
  submit: [...JQUERY, 'vendor/marked.umd', 'data', 'core', 'markdown', 'editor', 'runner', 'validation', 'ui', 'submit'],
  user: [...JQUERY, 'data', 'core', 'validation', 'ui', 'moderation', 'user'],
  guidelines: [...JQUERY, 'data', 'core', 'validation', 'ui'],
  sandbox: [...JQUERY, 'data', 'core', 'markdown', 'editor', 'runner', 'validation', 'ui', 'sandbox'],
  help: [...JQUERY, 'data', 'core', 'validation', 'ui', 'help'],
  settings: [...JQUERY, 'data', 'core', 'validation', 'ui', 'moderation', 'settings'],
  admin: [...JQUERY, 'data', 'core', 'validation', 'ui', 'moderation', 'admin'],
};

function head({ page, title, description }) {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="#0b1220">
<link rel="icon" href="asset/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="asset/apple-touch-icon.png">
<link rel="stylesheet" href="css/main.css">
<script>${BOOT}</script>
${SCRIPTS[page].map((s) => `<script defer src="js/${s}.js"></script>`).join('\n')}
</head>`;
}

const HEADER = `<a class="skip-link" href="#main">Skip to content</a>
<header class="topbar">
  <div class="topbar-inner">
    <div class="topbar-start">
      <button type="button" class="btn-icon nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="sidebar">${i('menu')}</button>
      ${BRAND}
    </div>
    <form class="search" id="search-form" role="search" action="index.html" method="get">
      <button type="button" class="btn-icon search-close" aria-label="Close search">${i('arrow-left')}</button>
      ${i('search', 'search-icon')}
      <label class="sr-only" for="search-input">Search posts</label>
      <input class="search-input" id="search-input" name="q" type="search" placeholder="Search posts, languages, tags…" autocomplete="off" enterkeyhint="search" maxlength="200">
      <kbd class="search-kbd" aria-hidden="true">/</kbd>
      <button type="button" class="btn-icon sm search-clear" aria-label="Clear search" hidden>${i('x')}</button>
    </form>
    <div class="topbar-end">
      <button type="button" class="btn-icon search-toggle" aria-label="Search" aria-expanded="false">${i('search')}</button>
      <a class="btn btn-primary btn-create" href="submit.html" aria-label="Create post">${i('plus')}<span class="btn-label">Create post</span></a>
      <button type="button" class="btn-icon theme-toggle" aria-label="Switch to light theme">${i('sun')}</button>
      <div class="auth-out">
        <button type="button" class="btn btn-ghost" data-auth-open="login">Log in</button>
        <button type="button" class="btn btn-secondary btn-signup" data-auth-open="signup">Sign up</button>
      </div>
      <div class="auth-in notif">
        <button type="button" class="btn-icon notif-btn" aria-haspopup="true" aria-expanded="false" aria-controls="notif-panel" aria-label="Notifications">${i('nav-bell')}<span class="notif-count" hidden></span></button>
        <div class="menu notif-panel" id="notif-panel" role="region" aria-label="Notifications" hidden></div>
      </div>
      <div class="auth-in user-menu">
        <button type="button" class="user-menu-btn" aria-haspopup="true" aria-expanded="false" aria-controls="user-menu" aria-label="Account menu"><span class="avatar" aria-hidden="true"></span>${i('chevron-down')}</button>
        <div class="menu" id="user-menu" role="menu" aria-label="Account" hidden></div>
      </div>
    </div>
  </div>
</header>`;

function sidebar() {
  const cats = categories.map((c) =>
    `<li><a class="nav-link" href="index.html?cat=${c.id}" data-nav-cat="${c.id}"><span class="cat-icon" data-cat="${c.id}">${i(c.icon)}</span><span class="label-text">${c.label}</span><span class="nav-count"></span></a></li>`
  ).join('\n        ');
  return `<nav class="sidebar" id="sidebar" aria-label="Main">
    <div class="sidebar-inner">
      <div class="sidebar-head">
        ${BRAND}
        <button type="button" class="btn-icon" data-drawer-close aria-label="Close menu">${i('x')}</button>
      </div>
      <ul class="nav-list">
        <li data-nav="home"><a class="nav-link" href="index.html">${i('nav-home')}<span class="label-text">Home</span></a></li>
        <li data-nav="saved"><a class="nav-link" href="index.html?saved=1">${i('nav-saved')}<span class="label-text">Saved posts</span></a></li>
        <li data-nav="sandbox"><a class="nav-link" href="sandbox.html">${i('nav-sandbox')}<span class="label-text">Code sandbox</span></a></li>
        <li data-nav="profile" hidden><a class="nav-link" href="user.html">${i('nav-profile')}<span class="label-text">Your profile</span></a></li>
        <li data-nav="guidelines"><a class="nav-link" href="guidelines.html">${i('nav-guidelines')}<span class="label-text">Guidelines</span></a></li>
        <li data-nav="help"><a class="nav-link" href="help.html">${i('nav-help')}<span class="label-text">Help &amp; FAQ</span></a></li>
        <li data-nav="admin" hidden><a class="nav-link" href="admin.html">${i('nav-admin')}<span class="label-text">Admin panel</span><span class="nav-count"></span></a></li>
      </ul>
      <h2 class="nav-heading" id="cat-heading">Categories</h2>
      <ul class="nav-list" id="category-nav" aria-labelledby="cat-heading">
        ${cats}
      </ul>
      <div class="sidebar-foot">
        <div class="theme-row"><span>Theme</span><button type="button" class="btn btn-ghost btn-sm theme-toggle">${i('sun')}<span class="btn-label">Light theme</span></button></div>
        <p><a href="help.html">Help &amp; FAQ</a> · <a href="help.html#contact">Contact us</a> · <a href="guidelines.html#privacy">Privacy</a> · <a href="guidelines.html#terms">Terms</a></p>
        <p>Findit, an HCI project at BINUS University.</p>
      </div>
    </div>
  </nav>`;
}

const NOSCRIPT = `<noscript><div class="empty"><h2>Findit needs JavaScript</h2><p>Turn on JavaScript in your browser to read and write posts.</p></div></noscript>`;

function page({ file, page, title, description, shellClass = '', main, aside = '', mainClass = '' }) {
  const html = `${head({ page, title, description })}
<body data-page="${page}">
${SPRITE}
${HEADER}
<div class="shell${shellClass ? ' ' + shellClass : ''}">
  ${sidebar()}
  <main class="main${mainClass ? ' ' + mainClass : ''}" id="main" tabindex="-1">
${main}
  </main>${aside ? `
  ${aside}` : ''}
</div>
</body>
</html>
`;
  fs.writeFileSync(path.join(ROOT, file), html);
  console.log('wrote', file, html.length, 'bytes');
}

/* ---------------------------------------------------------------- home */

page({
  file: 'index.html',
  page: 'home',
  title: 'Findit · Forum for CS students and educators',
  description: 'Findit is a forum where computer science students and educators ask for help, share ideas and projects, and solve coding challenges in Python and JavaScript right in the browser.',
  main: `    <section class="hero" aria-label="Welcome">
      <p class="hero-title">Find<span>it</span></p>
      <p>A forum for CS students and educators to get unstuck, share ideas, and solve coding challenges right in the browser.</p>
      <div class="hero-actions">
        <a class="btn btn-primary btn-lg" href="submit.html">${i('plus')}Ask a question</a>
        <a class="btn btn-secondary btn-lg" href="index.html?cat=challenge" data-nav-cat="challenge">${i('cat-challenge')}Try a challenge</a>
      </div>
      <button type="button" class="btn-icon sm hero-close" aria-label="Hide this introduction">${i('x')}</button>
    </section>

    <div class="feed-head">
      <span class="cat-icon" id="feed-icon" hidden></span>
      <div>
        <h1 class="feed-title" id="feed-title">All posts</h1>
        <p class="feed-sub" id="feed-sub">Questions, ideas, projects and challenges from the community</p>
      </div>
    </div>

    <div class="feed-toolbar">
      <div class="seg" role="group" aria-label="Sort posts" id="feed-sort">
        <button type="button" data-sort="latest" aria-pressed="true">${i('clock')}Latest</button>
        <button type="button" data-sort="top" aria-pressed="false">${i('trending')}Top</button>
        <button type="button" data-sort="hot" aria-pressed="false">${i('flame')}Hot</button>
      </div>
      <div class="search-sort" id="search-sort-wrap" hidden>
        <label for="search-sort">Sort by</label>
        <select class="select sort-select" id="search-sort">
          <option value="relevance">Best match</option>
          <option value="latest">Newest</option>
          <option value="top">Most votes</option>
        </select>
      </div>
      <button type="button" class="btn btn-secondary filter-toggle" aria-haspopup="dialog">${i('sliders')}Filters<span class="badge-count" hidden></span></button>
    </div>

    <div class="feed-summary" id="feed-summary"></div>
    <p class="sr-only" id="feed-status" role="status"></p>
    <div class="post-list" id="post-list"></div>
    <button type="button" class="btn btn-secondary btn-block show-more" id="show-more" hidden></button>
    ${NOSCRIPT}`,
  aside: `<aside class="aside" aria-label="Community">
    <section class="card card-pad about-card" aria-labelledby="about-title">
      <div class="card-head"><h2 class="card-title" id="about-title">About Findit</h2><a class="card-link" href="guidelines.html">Guidelines</a></div>
      <p>Ask for help, share what you're building, and practise with challenges from lecturers. Python and JavaScript run right on the page.</p>
      <div class="stat-row" id="site-stats"></div>
    </section>
    <section class="card card-pad" aria-labelledby="lang-title">
      <div class="card-head"><h2 class="card-title" id="lang-title">Filter by language</h2><button type="button" class="link-btn" data-clear-langs hidden>Clear</button></div>
      <div class="lang-filter" id="lang-filter" role="group" aria-labelledby="lang-title"></div>
    </section>
    <section class="card card-pad" aria-labelledby="tags-title">
      <div class="card-head"><h2 class="card-title" id="tags-title">Popular tags</h2></div>
      <div class="pill-row" id="tag-cloud"></div>
    </section>
    <section class="card card-pad" aria-labelledby="people-title">
      <div class="card-head"><h2 class="card-title" id="people-title">Top contributors</h2></div>
      <ol class="person-list" id="top-users"></ol>
    </section>
    <section class="card card-pad" aria-labelledby="activity-title">
      <div class="card-head"><h2 class="card-title" id="activity-title">Recent activity</h2></div>
      <ul class="activity-list" id="activity"></ul>
    </section>
  </aside>`,
});

/* ---------------------------------------------------------------- post */

page({
  file: 'post.html',
  page: 'post',
  title: 'Post · Findit',
  description: 'Read the post and join the discussion on Findit, the forum for CS students and educators.',
  main: `    <div id="post-root"></div>
    ${NOSCRIPT}`,
  aside: `<aside class="aside" id="post-aside" aria-label="About this post"></aside>`,
});

/* ---------------------------------------------------------------- submit */

page({
  file: 'submit.html',
  page: 'submit',
  title: 'Create a post · Findit',
  description: 'Ask a question, share an idea or project, or create a coding challenge on Findit.',
  main: `    <div id="submit-root"></div>
    ${NOSCRIPT}`,
  aside: `<aside class="aside" id="submit-aside" aria-label="Writing tips"></aside>`,
});

/* ---------------------------------------------------------------- sandbox */

page({
  file: 'sandbox.html',
  page: 'sandbox',
  title: 'Code sandbox · Findit',
  description: 'Write and run Python or JavaScript in your browser: try ideas, test snippets from posts and share them with a link.',
  main: `    <div id="sandbox-root"></div>
    ${NOSCRIPT}`,
  aside: `<aside class="aside" id="sandbox-aside" aria-label="Sandbox help"></aside>`,
});

/* ---------------------------------------------------------------- user */

page({
  file: 'user.html',
  page: 'user',
  title: 'Profile · Findit',
  description: 'Posts, answers, solved challenges and badges of a Findit member.',
  shellClass: 'no-aside',
  mainClass: 'narrow',
  main: `    <div id="user-root"></div>
    ${NOSCRIPT}`,
});

/* ---------------------------------------------------------------- guidelines */

// The award tracks and their thresholds, from js/data.js.
const AWARD_ROWS = awards.map((a) => {
  const steps = (a.stepLabels || a.steps.map((n) => n.toLocaleString('en'))).join(' · ');
  return `<tr><td><strong>${a.label}</strong><br><span class="muted">${a.desc}</span></td><td>${steps}</td></tr>`;
}).join('\n          ');

const catRows = categories.map((c) =>
  `<div class="cat-row"><span class="cat-icon" data-cat="${c.id}">${i(c.icon)}</span><strong>${c.label}</strong><span>${c.desc}</span></div>`
).join('\n          ');

page({
  file: 'guidelines.html',
  page: 'guidelines',
  title: 'Guidelines, privacy and terms · Findit',
  description: 'How Findit works: community guidelines, categories, reputation, running code safely, privacy and terms.',
  main: `    <article class="card doc prose">
      <h1>Community guidelines</h1>
      <p class="lead">Findit is a place for computer science students and educators to learn from each other. These short rules keep it useful and friendly. Please read them before you post.</p>

      <h2 id="rules">The rules</h2>
      <ol>
        <li><strong>Be kind and assume good intent.</strong> Everyone was a beginner once. Criticise code, never people.</li>
        <li><strong>Help people learn.</strong> For homework, explain the idea or give a hint rather than a finished answer.</li>
        <li><strong>Stay on topic.</strong> Posts should be about programming, computer science or studying them.</li>
        <li><strong>No spam or self-promotion</strong> without context. Sharing your own project is fine in the <em>Project</em> category.</li>
        <li><strong>Never post harmful code.</strong> Malware, scripts that attack other sites, or code meant to trick people are removed.</li>
        <li><strong>Protect privacy.</strong> Don't share passwords, API keys, student IDs or other people's personal information.</li>
        <li><strong>No academic dishonesty.</strong> Don't post exam questions while an exam is running, or ask others to do graded work for you.</li>
      </ol>

      <h2 id="good-post">Writing a post that gets answers</h2>
      <ul>
        <li>Use a specific title: “IndexError in my bubble sort on the last pass” beats “Help pls”.</li>
        <li>Paste the <strong>smallest piece of code</strong> that shows the problem, in a code block, plus the full error message.</li>
        <li>Say what you expected, what happened instead, and what you have already tried.</li>
        <li>Add the right language and a few tags so people who know the topic can find your post.</li>
        <li>When an answer solves your problem, <strong>accept it</strong> so others with the same problem can find it.</li>
      </ul>

      <h2 id="categories">Categories</h2>
      <p>Every post belongs to exactly one category:</p>
      <div class="cat-table">
          ${catRows}
      </div>

      <h2 id="reputation">Votes, reputation and awards</h2>
      <p>Upvote posts and answers that are clear, correct and helpful; downvote ones that are wrong or off-topic. You can't vote on your own posts. Reputation shows how much the community has valued your help:</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Event</th><th>Reputation</th></tr></thead>
        <tbody>
          <tr><td>Your post is upvoted</td><td>+5</td></tr>
          <tr><td>Your comment or answer is upvoted</td><td>+10</td></tr>
          <tr><td>Your answer is accepted, or a moderator marks it as the best answer or a helpful solution</td><td>+15</td></tr>
          <tr><td>You solve a challenge (easy / medium / hard)</td><td>+5 / +10 / +20</td></tr>
          <tr><td>Your post or comment is downvoted</td><td>−2</td></tr>
          <tr><td>A moderator takes reputation away for breaking the rules</td><td>−10 to −100</td></tr>
        </tbody>
      </table></div>
      <p>Everyone starts with 1 reputation, and it never drops below 1. Posts and comments a moderator removes stop earning reputation.</p>
      <p><strong>Awards</strong> mark milestones, and each one upgrades as you go: <span class="tier-word" data-tier="bronze">Bronze</span>, <span class="tier-word" data-tier="silver">Silver</span>, <span class="tier-word" data-tier="gold">Gold</span>, <span class="tier-word" data-tier="platinum">Platinum</span> and finally <span class="tier-word" data-tier="diamond">Diamond</span>. You’ll find them on your profile, with how far you are from the next tier.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Award</th><th>Bronze → Diamond</th></tr></thead>
        <tbody>
          ${AWARD_ROWS}
        </tbody>
      </table></div>

      <h2 id="moderation">Reporting, blocking and moderation</h2>
      <p>If a post or comment breaks these rules, open its <strong>⋯</strong> menu and choose <strong>Report</strong>. Pick the rule it breaks and add details if they help. Only moderators see who sent a report, and you’ll get a notification when they’ve looked at it.</p>
      <p>Members with a <strong>Mod</strong> or <strong>Admin</strong> badge look after Findit. Depending on what happened, a moderator can:</p>
      <ul>
        <li><strong>Remove</strong> the post or comment (moderators can restore it if it was a mistake).</li>
        <li>Send a <strong>warning</strong>.</li>
        <li><strong>Take away reputation</strong> (10 to 100 points).</li>
        <li><strong>Suspend</strong> the account for 1 to 30 days (a “soft ban”): you can still read, but not post, comment or vote.</li>
        <li><strong>Ban</strong> the account, so it can’t log in any more.</li>
      </ul>
      <p>Moderators can also mark the best answer on a Help Needed post, or a helpful solution on a challenge. Admins can do everything moderators can, appoint moderators, post announcements and see the site’s insights and the moderators’ activity log. If you think a decision was wrong, <a href="help.html#contact">contact us</a> and choose “Appeal a moderation decision”.</p>
      <p>Don’t want to see someone? Open their profile and choose <strong>Block</strong>. Their posts and comments are hidden from you (you can still open one if you want), and they can’t send you notifications. They aren’t told, and you can unblock them in <a href="settings.html#blocked">Settings</a>.</p>

      <h2 id="code">Challenges and running code</h2>
      <p>Python and JavaScript code blocks have a <strong>Run</strong> button, and every challenge has an editor with tests. Your code runs inside your own browser, in an isolated sandbox:</p>
      <ul>
        <li>It can't read this page, your account, cookies or saved data.</li>
        <li>It has no network access, so it can't send anything anywhere.</li>
        <li>It is stopped automatically after a few seconds, so an infinite loop can't freeze your browser.</li>
      </ul>
      <p>Python is provided by <a href="https://pyodide.org/" target="_blank" rel="noopener noreferrer">Pyodide</a> and is downloaded (about 10&nbsp;MB) the first time you run Python code. Only the standard library is available.</p>

      <h2 id="privacy">Privacy</h2>
      <p>This version of Findit is a prototype without a server. That means:</p>
      <ul>
        <li><strong>Everything you create stays in this browser</strong> (in local storage): your account, posts, comments, votes, saved posts, reports and messages. Nothing is sent to us or anyone else.</li>
        <li>Because there’s no server, <strong>the first account created in a browser becomes its admin</strong>, so there’s always someone to review reports. Admins can appoint moderators.</li>
        <li>Your saved posts are private unless you choose to show them on your profile. Your list of blocked members is only visible to you.</li>
        <li>Your password is never stored as typed. It is salted and hashed with PBKDF2 (SHA-256) before it is saved.</li>
        <li>Other people can't see your posts, because they are only stored on your device.</li>
        <li>Clearing your browser data deletes your account and everything you posted.</li>
        <li>We don't use cookies, analytics or trackers. The only outside request is the Python runtime, loaded from the jsDelivr CDN when you run Python code.</li>
      </ul>

      <h2 id="terms">Terms of use</h2>
      <ul>
        <li>You keep the rights to what you post, and you allow others to read and learn from it. Code in posts may be reused for learning.</li>
        <li>Follow the rules above. Content that breaks them may be removed and accounts may be suspended.</li>
        <li>Answers come from community members. Check important information yourself before relying on it.</li>
        <li>Findit is a student project provided as is, without warranties.</li>
      </ul>
      <p class="muted">Questions, or a problem to report? See <a href="help.html">Help &amp; FAQ</a> or <a href="help.html#contact">contact us</a>.</p>
    </article>`,
  aside: `<aside class="aside" aria-label="On this page">
    <nav class="card card-pad" aria-labelledby="toc-title">
      <h2 class="card-title" id="toc-title" style="margin-bottom:8px">On this page</h2>
      <ul class="toc">
        <li><a href="#rules">The rules</a></li>
        <li><a href="#good-post">Writing a good post</a></li>
        <li><a href="#categories">Categories</a></li>
        <li><a href="#reputation">Reputation and awards</a></li>
        <li><a href="#moderation">Reporting and moderation</a></li>
        <li><a href="#code">Challenges and running code</a></li>
        <li><a href="#privacy">Privacy</a></li>
        <li><a href="#terms">Terms of use</a></li>
      </ul>
    </nav>
  </aside>`,
});

/* ---------------------------------------------------------------- help & FAQ */

// Questions are grouped; each answer is trusted HTML written here.
const FAQ = [
  { id: 'faq-start', title: 'Getting started', items: [
    ['What is Findit?', '<p>A forum for computer science students and educators. Ask for help when you’re stuck, share ideas and projects, discuss, swap resources, and solve coding challenges that run right in your browser.</p>'],
    ['Do I need an account?', '<p>Not to read, search or run code. You need one to post, comment, vote, save posts or report something. Signing up takes a minute: choose <strong>Sign up</strong> at the top of the page.</p>'],
    ['Why can’t I log in on another device?', '<p>This version of Findit has no server, so your account lives only in the browser you created it in. Clearing your browser data deletes it.</p>'],
    ['Can I use more than one account?', '<p>Yes. Open the account menu (your picture, top right) and choose <strong>Add another account</strong>. You can then switch between them from the same menu without typing your password again.</p>'],
  ] },
  { id: 'faq-posting', title: 'Asking and answering', items: [
    ['How do I get a good answer quickly?', '<p>Use a specific title, paste the smallest piece of code that shows the problem plus the full error message, and say what you expected and what you already tried. Add the language and a few tags. The <a href="guidelines.html#good-post">guidelines</a> have more tips.</p>'],
    ['What does accepting an answer do?', '<p>It marks your question as answered so others with the same problem can find the fix, and gives the person who answered +15 reputation. Moderators can also mark the best answer on any Help Needed post.</p>'],
    ['How do I put code in a post?', '<p>Wrap it in a code block: a line with <code>~~~python</code> (or another language), your code, then a line with <code>~~~</code>. Python and JavaScript blocks get a <strong>Run</strong> button.</p>'],
    ['Can I edit or delete what I wrote?', '<p>Yes. Your own posts have <strong>Edit</strong> and <strong>Delete</strong> buttons, and so do your comments. A deleted comment that has replies shows as “deleted” so the conversation still makes sense.</p>'],
  ] },
  { id: 'faq-code', title: 'Challenges and code', items: [
    ['How do challenges work?', '<p>Write the function the challenge asks for and press <strong>Run tests</strong>. When every test passes, the challenge counts as solved and you earn 5, 10 or 20 reputation depending on its difficulty. Solutions other people shared stay hidden until you solve it yourself.</p>'],
    ['Is it safe to run code here?', '<p>Yes. Code runs in an isolated sandbox in your browser: it can’t read the page or your account, has no network access, and is stopped after a few seconds. Python downloads once (about 10&nbsp;MB) the first time you run it.</p>'],
  ] },
  { id: 'faq-awards', title: 'Reputation and awards', items: [
    ['How do I earn reputation?', '<p>When people upvote your posts (+5) and comments (+10), when your answer is accepted (+15) and when you solve challenges. Downvotes cost 2. The full table is in the <a href="guidelines.html#reputation">guidelines</a>.</p>'],
    ['How do awards work?', '<p>There are eight awards, such as <em>Helper</em>, <em>Well liked</em> and <em>Veteran</em>. Each one upgrades as you reach milestones: <span class="tier-word" data-tier="bronze">Bronze</span>, <span class="tier-word" data-tier="silver">Silver</span>, <span class="tier-word" data-tier="gold">Gold</span>, <span class="tier-word" data-tier="platinum">Platinum</span> and <span class="tier-word" data-tier="diamond">Diamond</span>. For example, <em>Well liked</em> upgrades at 10, 50, 100, 250 and 500 upvotes. Your profile shows each award and how close the next tier is.</p>'],
  ] },
  { id: 'faq-safety', title: 'Safety and moderation', items: [
    ['How do I report a post or comment?', '<p>Open its <strong>⋯</strong> menu and choose <strong>Report</strong>, then pick the rule it breaks. Only moderators see who sent a report; the author isn’t told. You’ll get a notification once a moderator has reviewed it.</p>'],
    ['What can moderators do?', '<p>Remove posts and comments, send warnings, take away reputation, suspend an account for 1 to 30 days (a “soft ban”: you can read but not post, comment or vote) or ban it. They can also mark best answers and helpful solutions. Admins can do all of that, appoint moderators, and post announcements.</p>'],
    ['How do I block someone?', '<p>Open their profile and choose <strong>Block</strong>, or use <strong>Block</strong> in the <strong>⋯</strong> menu on one of their comments. Their posts and comments are hidden from you and they can’t send you notifications. They aren’t told. Unblock them any time in <a href="settings.html#blocked">Settings</a>.</p>'],
    ['I think a moderator made a mistake. What can I do?', '<p>Send us a message with the form below and choose <strong>Appeal a moderation decision</strong>. Another member of staff will look at it.</p>'],
    ['Who are the moderators and admins?', '<p>They have a <strong>Mod</strong> or <strong>Admin</strong> badge next to their name. Because this demo has no server, the first account created in a browser becomes that browser’s admin, and admins can appoint moderators from the admin panel.</p>'],
  ] },
  { id: 'faq-account', title: 'Account and privacy', items: [
    ['Can other people see my saved posts?', '<p>Not unless you want them to. Saved posts are private by default. To show them on your profile, open the <strong>Saved</strong> tab on your profile or go to <a href="settings.html#privacy">Settings</a>.</p>'],
    ['I forgot my password.', '<p>Choose <strong>Log in</strong>, then <strong>Forgot password?</strong>. There’s no email server in this demo, so you confirm your email address and username, then choose a new password.</p>'],
    ['Where is my data stored?', '<p>Only in this browser’s local storage. Passwords are salted and hashed before they’re saved. See <a href="guidelines.html#privacy">Privacy</a> for details.</p>'],
  ] },
];

const faqHtml = FAQ.map((g) => `      <section class="faq-group" aria-labelledby="${g.id}">
        <h2 id="${g.id}">${g.title}</h2>
${g.items.map(([q, a]) => `        <details class="faq-item"><summary>${q}</summary><div class="faq-answer">${a}</div></details>`).join('\n')}
      </section>`).join('\n');

page({
  file: 'help.html',
  page: 'help',
  title: 'Help and FAQ · Findit',
  description: 'Answers to common questions about Findit, and a form to contact the Findit team.',
  main: `    <article class="card doc prose help-doc">
      <h1>Help and FAQ</h1>
      <p class="lead">Answers to the questions people ask most. Can’t find yours? <a href="#contact">Send us a message</a>.</p>
      <div class="faq-search" role="search" aria-label="Questions">
        <label class="sr-only" for="faq-filter">Search the questions</label>
        ${i('search', 'faq-search-icon')}
        <input class="input" id="faq-filter" type="search" placeholder="Search the questions, e.g. password, report, awards" autocomplete="off" maxlength="80">
      </div>
      <p class="sr-only" id="faq-status" role="status"></p>
      <div class="empty faq-empty" id="faq-empty" hidden><h2>No questions match</h2><p>Try another word, or <a href="#contact">ask us directly</a>.</p></div>
${faqHtml}
    </article>
    <section class="card form-card contact-card" id="contact" aria-labelledby="contact-title">
      <h2 class="form-card-title" id="contact-title">Contact us</h2>
      <p class="form-card-sub">Questions, problems, ideas or an appeal: messages go to Findit’s moderators and admins, who read them in the admin panel.</p>
      <div id="contact-root"></div>
    </section>
    <div id="your-messages-root"></div>
    ${NOSCRIPT}`,
  aside: `<aside class="aside" aria-label="On this page">
    <nav class="card card-pad" aria-labelledby="toc-title">
      <h2 class="card-title" id="toc-title" style="margin-bottom:8px">On this page</h2>
      <ul class="toc">
${FAQ.map((g) => `        <li><a href="#${g.id}">${g.title}</a></li>`).join('\n')}
        <li><a href="#contact">Contact us</a></li>
      </ul>
    </nav>
    <section class="card card-pad" aria-labelledby="more-help-title">
      <h2 class="card-title" id="more-help-title" style="margin-bottom:8px">More help</h2>
      <ul class="toc">
        <li><a href="guidelines.html">Community guidelines</a></li>
        <li><a href="guidelines.html#moderation">Reporting and moderation</a></li>
        <li><a href="guidelines.html#privacy">Privacy</a></li>
      </ul>
    </section>
  </aside>`,
});

/* ---------------------------------------------------------------- settings */

page({
  file: 'settings.html',
  page: 'settings',
  title: 'Settings · Findit',
  description: 'Choose who can see your saved posts and manage the members you blocked.',
  shellClass: 'no-aside',
  mainClass: 'narrow',
  main: `    <div id="settings-root"></div>
    ${NOSCRIPT}`,
});

/* ---------------------------------------------------------------- admin panel */

page({
  file: 'admin.html',
  page: 'admin',
  title: 'Admin panel · Findit',
  description: 'Review reports, moderate members, read messages and see how Findit is doing.',
  shellClass: 'no-aside',
  main: `    <div id="admin-root"></div>
    ${NOSCRIPT}`,
});

/* ---------------------------------------------------------------- old landing page */

fs.writeFileSync(path.join(ROOT, 'landing_page.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Findit</title>
<meta http-equiv="refresh" content="0; url=index.html">
<link rel="canonical" href="index.html">
<link rel="icon" href="asset/favicon.svg" type="image/svg+xml">
</head>
<body>
<p>Findit has moved to the <a href="index.html">home page</a>.</p>
</body>
</html>
`);
console.log('wrote landing_page.html');
