/*
 * Admin panel. Moderators and admins review reports, moderate members and answer
 * messages from the contact form. Admins also see insights (charts), the activity
 * log of every staff action, and site settings (announcement, pinned post).
 * Everything is local: the "server" is this browser's storage (see core.js).
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, db, taxonomy, auth, events, ui } = F;
  const { $, $$, icon } = ui;
  const esc = util.esc;

  const root = $('#admin-root');
  const params = new URLSearchParams(location.search);

  const TABS = [
    { id: 'reports', label: 'Reports', icon: 'flag' },
    { id: 'members', label: 'Members', icon: 'users' },
    { id: 'messages', label: 'Messages', icon: 'inbox' },
    { id: 'insights', label: 'Insights', icon: 'trending', admin: true },
    { id: 'log', label: 'Activity log', icon: 'list', admin: true },
    { id: 'site', label: 'Site', icon: 'sliders', admin: true },
  ];

  let tab = params.get('tab') || 'reports';
  let reportView = params.get('view') === 'closed' ? 'closed' : 'open';
  let memberQuery = '';
  let memberFilter = 'all';
  let logFilter = 'all';
  let logLimit = 40;
  let range = 14; // insights: days shown in the activity chart
  const replying = new Set(); // messages with an open reply box
  const opened = new Set(); // reviewed-report groups expanded

  const visibleTabs = () => TABS.filter((t) => !t.admin || db.isAdmin());

  function setUrl() {
    const p = new URLSearchParams();
    if (tab !== 'reports') p.set('tab', tab);
    if (tab === 'reports' && reportView === 'closed') p.set('view', 'closed');
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  /** Keep focus on "the same" control across a re-render. */
  function keepFocus(fn) {
    const a = document.activeElement;
    let sel = null;
    if (a && root.contains(a) && a !== document.body) {
      if (a.id) sel = '#' + CSS.escape(a.id);
      else if (a.dataset.act) sel = '[data-act="' + a.dataset.act + '"]' + (a.dataset.key ? '[data-key="' + CSS.escape(a.dataset.key) + '"]' : '');
    }
    fn();
    const back = sel && $(sel, root);
    if (back) back.focus();
    else if (sel) {
      const panel = $('#admin-panel');
      if (panel) panel.focus();
    }
  }

  /* ---------------------------------------------------------------- shell */

  function render() {
    const me = auth.current();
    if (!me) {
      document.title = 'Admin panel · Findit';
      root.innerHTML = '<h1 class="sr-only">Admin panel</h1>' + ui.emptyState({
        iconName: 'shield',
        title: 'Log in to open the admin panel',
        text: 'The admin panel is where moderators and admins review reports and messages.',
        actions: '<button type="button" class="btn btn-primary" data-login>Log in</button>',
      });
      return;
    }
    if (!me.staff) {
      document.title = 'Admin panel · Findit';
      root.innerHTML = '<h1 class="sr-only">Admin panel</h1>' + ui.emptyState({
        iconName: 'lock',
        title: 'This page is for moderators and admins',
        text: 'If something on Findit breaks the rules, use Report in its ⋯ menu and a moderator will look at it.',
        actions: '<a class="btn btn-primary" href="index.html">Go to the home page</a><a class="btn btn-secondary" href="help.html#contact">Contact us</a>',
      });
      return;
    }
    if (me.restriction) {
      document.title = 'Admin panel · Findit';
      root.innerHTML = '<h1 class="sr-only">Admin panel</h1>' + ui.emptyState({
        iconName: 'lock',
        title: 'You can’t moderate while your account is suspended',
        text: 'Another admin can lift the suspension. Until then the admin panel is closed for you.',
        actions: '<a class="btn btn-secondary" href="help.html#contact">Contact us</a>',
      });
      return;
    }

    const tabs = visibleTabs();
    if (!tabs.some((t) => t.id === tab)) tab = 'reports';
    document.title = TABS.find((t) => t.id === tab).label + ' · Admin panel · Findit';
    const isAdmin = me.staff === 'admin';
    const counts = { reports: db.openReportCount(), messages: db.unreadMessageCount() };

    root.innerHTML =
      '<div class="page-head admin-head"><div>' +
        '<h1 class="page-title">Admin panel</h1>' +
        '<p class="page-sub">You’re ' + (isAdmin ? 'an <strong>admin</strong>: you can do everything moderators can, appoint moderators and change site settings.' : 'a <strong>moderator</strong>: review reports, moderate members and answer messages.') + '</p>' +
      '</div></div>' +
      '<div class="tab-bar admin-tabs" role="tablist" aria-label="Admin panel sections">' + tabs.map((t) =>
        '<button type="button" role="tab" id="atab-' + t.id + '" aria-controls="admin-panel" aria-selected="' + (t.id === tab) + '" tabindex="' + (t.id === tab ? 0 : -1) + '" data-tab="' + t.id + '">' +
          icon(t.icon) + '<span>' + t.label + '</span>' +
          (counts[t.id] ? ' <span class="count">' + counts[t.id] + '<span class="sr-only"> ' + (t.id === 'reports' ? 'open' : 'unread') + '</span></span>' : '') +
        '</button>').join('') +
      '</div>' +
      '<div id="admin-panel" role="tabpanel" aria-labelledby="atab-' + tab + '" tabindex="-1"></div>';
    renderPanel();
  }

  function renderPanel() {
    const panel = $('#admin-panel');
    if (!panel) return;
    const fn = { reports: renderReports, members: renderMembers, messages: renderMessages, insights: renderInsights, log: renderLog, site: renderSite }[tab];
    if (tab === 'messages') {
      // Opening the inbox marks everything read (the sidebar count updates from the event).
      quiet = true;
      db.markMessagesRead();
      quiet = false;
    }
    panel.innerHTML = fn();
    if (tab === 'insights') wireCharts(panel);
  }
  let quiet = false;

  /** Update the tab counters without rebuilding the panel (keeps focus and typing). */
  function updateCounts() {
    const counts = { reports: db.openReportCount(), messages: db.unreadMessageCount() };
    ['reports', 'messages'].forEach((id) => {
      const b = $('#atab-' + id);
      if (!b) return;
      const old = $('.count', b);
      if (old) old.remove();
      if (counts[id]) b.insertAdjacentHTML('beforeend', ' <span class="count">' + counts[id] + '<span class="sr-only"> ' + (id === 'reports' ? 'open' : 'unread') + '</span></span>');
    });
  }

  function selectTab(next, focus) {
    if (next === tab) return;
    tab = next;
    setUrl();
    document.title = TABS.find((t) => t.id === tab).label + ' · Admin panel · Findit';
    $$('[role="tab"]', root).forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    $('#admin-panel').setAttribute('aria-labelledby', 'atab-' + tab);
    renderPanel();
  }

  const who = (name) => name
    ? '<a class="author-link" href="user.html?u=' + encodeURIComponent(name) + '">' + ui.avatar(name) + esc(name) + '</a>'
    : '<span class="muted">a visitor</span>';

  const contentHref = (info) => info
    ? 'post.html?id=' + encodeURIComponent(info.postId) + (info.kind === 'c' ? '#comment-' + encodeURIComponent(info.id) : '')
    : null;

  /* ---------------------------------------------------------------- reports */

  const OUTCOME = {
    removed: (by) => 'Removed by @' + by,
    dismissed: (by) => 'Dismissed by @' + by + ' (no rule broken)',
    sanctioned: (by) => 'Member moderated by @' + by,
  };

  function renderReports() {
    const groups = db.reportGroups(reportView);
    const toggle = '<div class="seg" role="group" aria-label="Which reports">' +
      '<button type="button" data-act="view" data-key="open" aria-pressed="' + (reportView === 'open') + '">Waiting for review <span class="count">' + db.openReportCount() + '</span></button>' +
      '<button type="button" data-act="view" data-key="closed" aria-pressed="' + (reportView === 'closed') + '">Reviewed</button>' +
    '</div>';
    if (!groups.length) {
      return toggle + ui.emptyState(reportView === 'open'
        ? { iconName: 'check-circle', title: 'No reports waiting', text: 'When someone reports a post or comment, it shows up here. Nice and quiet for now.' }
        : { iconName: 'inbox', title: 'No reviewed reports yet', text: 'Reports you and the other moderators handle are kept here.' });
    }
    return toggle + '<ul class="report-list" role="list">' + groups.map((g) => reportCard(g)).join('') + '</ul>';
  }

  function reportCard(g) {
    const info = g.info;
    const open = g.status === 'open';
    const href = contentHref(info);
    const author = db.user(g.author);
    const n = g.reports.length;
    const canMod = info && db.canModerate(g.author);
    const removal = info && info.removed ? db.removal(g.kind, g.targetId) : null;
    const expanded = open || opened.has(g.key);

    const head = '<div class="report-head">' +
      '<span class="report-count' + (n > 2 ? ' is-many' : '') + '">' + icon('flag') + util.plural(n, 'report') + '</span>' +
      g.reasons.map((r) => '<span class="pill">' + esc(r.label) + (r.count > 1 ? ' ×' + r.count : '') + '</span>').join('') +
      '<span class="muted report-when">' + (open ? 'Last report ' + ui.timeHtml(g.latestAt) : esc(OUTCOME[g.outcome] ? OUTCOME[g.outcome](g.reviewedBy) : 'Reviewed') + ' · ' + ui.timeHtml(g.reviewedAt)) + '</span>' +
    '</div>';

    const quote = F.mod.targetQuote(info) +
      (author ? '<p class="report-author">' + ui.staffBadge(g.author) + ui.statusPill(author) +
        (db.sanctions(g.author).length ? '<span class="muted">' + util.plural(db.sanctions(g.author).length, 'earlier action') + ' on this account</span>' : '') + '</p>' : '');

    const reporters = '<details class="report-detail"' + (open && n <= 3 ? ' open' : '') + '><summary>' + (n === 1 ? 'The report' : 'All ' + n + ' reports') + '</summary>' +
      '<ul class="reporter-list" role="list">' + g.reports.map((r) =>
        '<li><span class="reporter">' + who(r.reporter) + '</span> <span class="pill">' + esc(taxonomy.reason(r.reason).label) + '</span> <span class="muted">' + ui.timeHtml(r.at) + '</span>' +
        (r.details ? '<p class="reporter-note">“' + esc(r.details) + '”</p>' : '') + '</li>').join('') +
      '</ul></details>';

    let actions = '';
    if (open) {
      actions = '<div class="report-actions">' +
        (href ? '<a class="btn btn-ghost btn-sm" href="' + href + '">' + icon('external') + 'View in context</a>' : '') +
        '<span class="spacer"></span>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-act="dismiss" data-key="' + esc(g.key) + '" data-kind="' + g.kind + '" data-id="' + esc(g.targetId) + '">' + icon('check') + 'Dismiss</button>' +
        (info && !info.removed ? '<button type="button" class="btn btn-secondary btn-sm" data-act="remove" data-key="' + esc(g.key) + '" data-kind="' + g.kind + '" data-id="' + esc(g.targetId) + '">' + icon('trash') + 'Remove ' + (g.kind === 'p' ? 'post' : 'comment') + '</button>' : '') +
        (canMod ? '<button type="button" class="btn btn-primary btn-sm" data-act="moderate" data-key="' + esc(g.key) + '" data-kind="' + g.kind + '" data-id="' + esc(g.targetId) + '" data-user="' + esc(g.author) + '">' + icon('shield') + 'Moderate @' + esc(g.author) + '</button>' : '') +
      '</div>';
    } else {
      actions = '<div class="report-actions">' +
        (href && (!info.removed || db.isStaff()) ? '<a class="btn btn-ghost btn-sm" href="' + href + '">' + icon('external') + 'View</a>' : '') +
        '<span class="spacer"></span>' +
        (removal ? '<button type="button" class="btn btn-secondary btn-sm" data-act="restore" data-key="' + esc(g.key) + '" data-kind="' + g.kind + '" data-id="' + esc(g.targetId) + '">' + icon('reset') + 'Restore</button>' : '') +
      '</div>';
    }

    return '<li class="card report-card' + (open ? '' : ' is-closed') + '" data-key="' + esc(g.key) + '">' + head +
      (expanded ? quote + reporters : '<button type="button" class="link-btn" data-act="expand" data-key="' + esc(g.key) + '">Show details</button>') +
      actions + '</li>';
  }

  /* ---------------------------------------------------------------- members */

  const MEMBER_FILTERS = [
    { id: 'all', label: 'Everyone' },
    { id: 'staff', label: 'Moderators and admins' },
    { id: 'restricted', label: 'Suspended or banned' },
    { id: 'local', label: 'Created in this browser' },
  ];

  function renderMembers() {
    return '<div class="admin-toolbar">' +
        '<div class="field grow"><label class="label" for="member-q">Find a member</label>' +
          '<input class="input" id="member-q" type="search" autocomplete="off" placeholder="Search by username or bio" value="' + esc(memberQuery) + '"></div>' +
        '<div class="field"><label class="label" for="member-filter">Show</label>' +
          '<select class="select" id="member-filter">' + MEMBER_FILTERS.map((f) => '<option value="' + f.id + '"' + (f.id === memberFilter ? ' selected' : '') + '>' + f.label + '</option>').join('') + '</select></div>' +
      '</div>' +
      '<div id="member-results">' + memberList() + '</div>';
  }

  function memberList() {
    const me = auth.current();
    const isAdmin = db.isAdmin();
    const q = util.normalize(memberQuery.trim());
    const rank = (u) => (u.staff === 'admin' ? 0 : u.staff === 'moderator' ? 1 : 2);
    const users = db.users()
      .filter((u) => memberFilter === 'all' || (memberFilter === 'staff' && u.staff) || (memberFilter === 'restricted' && u.restriction) || (memberFilter === 'local' && !u.isSeed))
      .filter((u) => !q || util.normalize(u.username + ' ' + (u.bio || '')).includes(q))
      .sort((a, b) => rank(a) - rank(b) || a.username.localeCompare(b.username));
    const status = '<p class="sr-only" role="status">' + util.plural(users.length, 'member') + ' found</p>';
    if (!users.length) return status + ui.emptyState({ iconName: 'search', title: 'No members match', text: 'Try another name, or show everyone.' });

    return status + '<div class="table-wrap admin-table-wrap"><table class="admin-table member-table">' +
      '<caption class="sr-only">Members</caption>' +
      '<thead><tr><th scope="col">Member</th><th scope="col">Role</th><th scope="col" class="num">Reputation</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
      users.map((u) => {
        const self = me.username === u.username;
        // Admins pick a role for anyone but themselves. Seed (demo) members can be promoted too.
        const roleCell = isAdmin && !self
          ? '<label class="sr-only" for="role-' + esc(u.username) + '">Role for @' + esc(u.username) + '</label>' +
            '<select class="select select-sm" id="role-' + esc(u.username) + '" data-role-for="' + esc(u.username) + '">' +
              [['member', 'Member'], ['moderator', 'Moderator'], ['admin', 'Admin']].map(([v, l]) => '<option value="' + v + '"' + ((u.staff || 'member') === v ? ' selected' : '') + '>' + l + '</option>').join('') +
            '</select>'
          : (u.staff ? ui.staffBadge(u.username, { long: true }) : '<span class="muted">Member</span>') + (self ? ' <span class="muted">(you)</span>' : '');
        const canMod = db.canModerate(u.username);
        return '<tr>' +
          '<td><a class="person" href="user.html?u=' + encodeURIComponent(u.username) + '">' + ui.avatar(u.username) +
            '<span><span class="person-name">' + esc(u.username) + '</span><br><span class="person-sub">' + esc(taxonomy.role(u.role).label) + (u.isSeed ? ' · demo account' : '') + '</span></span></a></td>' +
          '<td>' + roleCell + '</td>' +
          '<td class="num">' + util.compact(db.reputation(u.username)) + '</td>' +
          '<td>' + (ui.statusPill(u) || '<span class="muted">Active</span>') + '</td>' +
          '<td class="row-actions">' +
            (canMod && u.restriction ? '<button type="button" class="btn btn-ghost btn-sm" data-act="lift" data-key="' + esc(u.username) + '">' + (u.restriction.type === 'ban' ? 'Lift ban' : 'Lift suspension') + '</button>' : '') +
            (canMod ? '<button type="button" class="btn btn-secondary btn-sm" data-act="moderate-user" data-key="' + esc(u.username) + '" aria-label="Moderate @' + esc(u.username) + '">' + icon('shield') + '<span class="btn-label">Moderate</span></button>' : '') +
          '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (isAdmin ? '<p class="hint">Moderators can remove content and moderate members. Admins can also appoint staff, see insights and the activity log, and change site settings. Staff can only moderate people ranked below them.</p>' : '');
  }

  /* ---------------------------------------------------------------- messages */

  const STATUS_LABEL = { open: 'Waiting for a reply', answered: 'Answered', closed: 'Closed' };

  function renderMessages() {
    const list = db.messages();
    if (!list.length) {
      return ui.emptyState({ iconName: 'inbox', title: 'No messages yet', text: 'Messages from the contact form on the Help page arrive here.', actions: '<a class="btn btn-secondary" href="help.html#contact">See the contact form</a>' });
    }
    const open = list.filter((m) => m.status === 'open').length;
    return '<p class="muted admin-summary">' + util.plural(list.length, 'message') + (open ? ' · ' + open + ' waiting for a reply' : '') + '</p>' +
      '<ul class="message-list" role="list">' + list.map((m) => {
        const topic = taxonomy.messageTopic(m.topic);
        const canReply = !!m.from && !!db.user(m.from) && !db.user(m.from).isSeed;
        const from = m.from ? who(m.from) : '<span><strong>' + esc(m.name) + '</strong> <span class="muted">· ' + esc(m.email) + ' · not logged in</span></span>';
        return '<li class="card message-card' + (m.status === 'closed' ? ' is-closed' : '') + '">' +
          '<div class="message-head">' + from +
            '<span class="pill pill-lang">' + esc(topic ? topic.label : m.topic) + '</span>' +
            '<span class="status-chip is-' + esc(m.status) + '">' + esc(STATUS_LABEL[m.status]) + '</span>' +
            '<span class="muted">' + ui.timeHtml(m.at) + '</span></div>' +
          '<p class="message-body">' + esc(m.body) + '</p>' +
          (m.replies || []).map((r) => '<div class="message-reply">' + icon('reply') + '<div><p class="message-reply-head"><strong>@' + esc(r.by) + '</strong> <span class="muted">replied ' + ui.timeHtml(r.at) + '</span></p><p>' + esc(r.body) + '</p></div></div>').join('') +
          (replying.has(m.id)
            ? '<form class="reply-form" data-reply-form="' + esc(m.id) + '" novalidate>' +
                '<label class="label" for="reply-' + esc(m.id) + '">Reply to ' + (m.from ? '@' + esc(m.from) : esc(m.name)) + '</label>' +
                '<textarea class="textarea" id="reply-' + esc(m.id) + '" rows="3" maxlength="2000" aria-describedby="reply-' + esc(m.id) + '-hint reply-' + esc(m.id) + '-error"></textarea>' +
                '<p class="hint" id="reply-' + esc(m.id) + '-hint">They’ll get it as a notification, signed “Findit team”.</p>' +
                '<p class="error-text" id="reply-' + esc(m.id) + '-error"></p>' +
                '<div class="form-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="cancel-reply" data-key="' + esc(m.id) + '">Cancel</button>' +
                '<button type="submit" class="btn btn-primary btn-sm">' + icon('send') + 'Send reply</button></div></form>'
            : '<div class="report-actions">' +
                (canReply ? '<button type="button" class="btn btn-secondary btn-sm" data-act="reply" data-key="' + esc(m.id) + '">' + icon('reply') + 'Reply</button>'
                  : '<span class="muted small-note">' + (m.from ? 'Demo accounts can’t receive replies.' : 'Sent without an account, so it can’t be answered here.') + '</span>') +
                '<span class="spacer"></span>' +
                (m.status === 'closed'
                  ? '<button type="button" class="btn btn-ghost btn-sm" data-act="reopen" data-key="' + esc(m.id) + '">Reopen</button>'
                  : '<button type="button" class="btn btn-ghost btn-sm" data-act="close" data-key="' + esc(m.id) + '">' + icon('check') + 'Close</button>') +
              '</div>') +
        '</li>';
      }).join('') + '</ul>';
  }

  /* ---------------------------------------------------------------- insights (admins) */

  const RANGES = [7, 14, 30];

  function fmtDay(ts, long) {
    return new Date(ts).toLocaleDateString('en', long ? { weekday: 'long', month: 'long', day: 'numeric' } : { month: 'short', day: 'numeric' });
  }

  /** Clean axis ticks: 0 and 3–5 round steps up to at least max. */
  function ticks(max) {
    const target = Math.max(max, 1);
    const raw = target / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
    const top = Math.ceil(target / step) * step;
    const out = [];
    for (let v = 0; v <= top + 1e-9; v += step) out.push(Math.round(v));
    return out;
  }

  function statTile(value, label, note) {
    return '<div class="kpi"><span class="kpi-label">' + label + '</span><strong class="kpi-value">' + util.compact(value) + '</strong>' +
      (note ? '<span class="kpi-note">' + note + '</span>' : '') + '</div>';
  }

  /** Ranked horizontal bars, one hue, the value at each bar's tip. */
  function rankedBars(id, title, rows, caption) {
    const max = Math.max(1, ...rows.map((r) => r.count));
    const total = rows.reduce((n, r) => n + r.count, 0);
    return '<figure class="card chart-card" aria-labelledby="' + id + '-title">' +
      '<figcaption class="chart-head"><h3 class="chart-title" id="' + id + '-title">' + title + '</h3>' + (caption ? '<p class="chart-sub">' + caption + '</p>' : '') + '</figcaption>' +
      (rows.length
        ? '<ul class="hbar-list" role="list">' + rows.map((r) =>
          '<li class="hbar-row"><span class="hbar-label">' + esc(r.label) + '</span>' +
            '<span class="hbar-track"><span class="hbar" style="--w:' + (r.count ? Math.max(0.015, r.count / max).toFixed(4) : 0) + '"></span>' +
            '<span class="hbar-value">' + r.count.toLocaleString('en') +
              '<span class="sr-only"> (' + (total ? Math.round((r.count / total) * 100) : 0) + '%)</span></span></span></li>').join('') + '</ul>'
        : '<p class="muted chart-empty">Nothing to show yet.</p>') +
    '</figure>';
  }

  /** Posts and comments per day: stacked columns with a hover/focus readout and a table view. */
  function activityChart(perDay) {
    const totals = perDay.map((d) => d.posts + d.comments);
    const tickVals = ticks(Math.max(...totals));
    const top = tickVals[tickVals.length - 1];
    const sumP = perDay.reduce((n, d) => n + d.posts, 0);
    const sumC = perDay.reduce((n, d) => n + d.comments, 0);
    const every = perDay.length > 14 ? 5 : perDay.length > 7 ? 2 : 1; // x labels that fit, counted back from today
    const peak = totals.indexOf(Math.max(...totals));

    const cols = perDay.map((d, i) => {
      const hp = top ? (d.posts / top) * 100 : 0;
      const hc = top ? (d.comments / top) * 100 : 0;
      const label = fmtDay(d.at, true) + ': ' + util.plural(d.posts, 'post') + ', ' + util.plural(d.comments, 'comment');
      return '<div class="col" data-i="' + i + '" data-label="' + esc(label) + '">' +
        '<div class="col-area"><div class="col-stack">' +
          (d.comments ? '<span class="bar-seg bar-2" style="height:' + hc + '%"></span>' : '') +
          (d.posts ? '<span class="bar-seg bar-1" style="height:' + hp + '%"></span>' : '') +
        '</div>' +
        (i === peak && totals[i] ? '<span class="col-peak" style="bottom:' + ((totals[i] / (top || 1)) * 100) + '%">' + totals[i] + '</span>' : '') +
        '</div>' +
        '<span class="col-x' + ((perDay.length - 1 - i) % every ? ' is-quiet' : '') + '" aria-hidden="true">' + esc(fmtDay(d.at)) + '</span>' +
      '</div>';
    }).join('');

    return '<figure class="card chart-card chart-wide" aria-labelledby="activity-title">' +
      '<figcaption class="chart-head"><h3 class="chart-title" id="activity-title">Posts and comments per day</h3>' +
        '<p class="chart-sub">Last ' + perDay.length + ' days · ' + util.plural(sumP, 'post') + ' and ' + util.plural(sumC, 'comment') + '</p></figcaption>' +
      '<ul class="chart-legend" aria-hidden="true"><li><span class="key key-1"></span>Posts</li><li><span class="key key-2"></span>Comments</li></ul>' +
      '<div class="col-chart" tabindex="0" role="group" aria-roledescription="chart" aria-label="Posts and comments per day. Use the left and right arrow keys to read each day, or open the table below." data-chart="activity">' +
        '<div class="col-grid" aria-hidden="true">' + tickVals.slice().reverse().map((v) => '<span class="grid-line"><span class="grid-tick">' + v.toLocaleString('en') + '</span></span>').join('') + '</div>' +
        '<div class="col-plot" aria-hidden="true">' + cols + '</div>' +
        '<div class="chart-tip" role="tooltip" hidden></div>' +
      '</div>' +
      '<p class="sr-only" role="status" data-chart-live></p>' +
      '<details class="chart-table"><summary>Show as a table</summary>' +
        '<div class="table-wrap" tabindex="0" role="region" aria-label="Posts and comments per day, as a table"><table class="admin-table"><caption class="sr-only">Posts and comments per day</caption>' +
          '<thead><tr><th scope="col">Day</th><th scope="col" class="num">Posts</th><th scope="col" class="num">Comments</th></tr></thead><tbody>' +
          perDay.map((d) => '<tr><th scope="row">' + esc(fmtDay(d.at, true)) + '</th><td class="num">' + d.posts + '</td><td class="num">' + d.comments + '</td></tr>').join('') +
        '</tbody></table></div></details>' +
    '</figure>';
  }

  function renderInsights() {
    if (!db.isAdmin()) return '';
    const s = db.insights(range);
    const t = s.totals;
    return '<div class="admin-toolbar insights-toolbar">' +
        '<div class="seg" role="group" aria-label="Time range">' + RANGES.map((r) =>
          '<button type="button" data-act="range" data-key="' + r + '" aria-pressed="' + (r === range) + '">Last ' + r + ' days</button>').join('') + '</div>' +
        '<p class="muted insights-note">' + icon('info') + 'Counted from the posts, comments and accounts in this browser, including the demo content.</p>' +
      '</div>' +
      '<h2 class="sr-only">Totals</h2>' +
      '<div class="kpi-row">' +
        statTile(t.members, 'Members', t.localMembers + ' created here') +
        statTile(t.posts, 'Posts', t.challenges + ' challenges') +
        statTile(t.comments, 'Comments') +
        statTile(t.solves, 'Challenge solves') +
        statTile(t.votes, 'Votes cast here') +
        statTile(t.openReports, 'Open reports', t.reports + ' in total') +
      '</div>' +
      '<h2 class="sr-only">Charts</h2>' +
      '<div class="chart-grid">' +
        activityChart(s.perDay) +
        rankedBars('cat-chart', 'Posts by category', s.categories.slice().sort((a, b) => b.count - a.count), 'All time') +
        rankedBars('lang-chart', 'Most used languages', s.languages, 'Posts tagged with each language') +
        rankedBars('reason-chart', 'Reports by reason', s.reasons.sort((a, b) => b.count - a.count), s.reasons.length ? 'All reports, open and reviewed' : 'No reports yet') +
        '<section class="card chart-card" aria-labelledby="tags-title"><div class="chart-head"><h3 class="chart-title" id="tags-title">Popular tags</h3><p class="chart-sub">Number of posts</p></div>' +
          (s.tags.length ? '<ul class="tag-counts" role="list">' + s.tags.map((x) => '<li>' + ui.tagPill(x.id) + '<span class="muted">' + x.count + '</span></li>').join('') + '</ul>' : '<p class="muted chart-empty">No tags yet.</p>') +
        '</section>' +
      '</div>';
  }

  /* The activity chart's readout: hover a column, or focus the chart and use the arrow keys. */
  function wireCharts(panel) {
    const chart = $('[data-chart="activity"]', panel);
    if (!chart) return;
    const cols = $$('.col', chart);
    const tip = $('.chart-tip', chart);
    const live = $('[data-chart-live]', panel);
    let active = -1;

    function show(i, announce) {
      active = i;
      cols.forEach((c, j) => c.classList.toggle('is-active', j === i));
      if (i < 0) { tip.hidden = true; return; }
      const c = cols[i];
      const d = db.insights(range).perDay[i];
      tip.textContent = '';
      const day = document.createElement('p');
      day.className = 'tip-day';
      day.textContent = fmtDay(d.at, true);
      tip.appendChild(day);
      [['1', d.posts, 'Posts'], ['2', d.comments, 'Comments']].forEach(([k, v, name]) => {
        const row = document.createElement('p');
        row.className = 'tip-row';
        const key = document.createElement('span');
        key.className = 'tip-key key-' + k;
        const val = document.createElement('strong');
        val.textContent = v.toLocaleString('en');
        const lab = document.createElement('span');
        lab.textContent = name;
        row.append(key, val, lab);
        tip.appendChild(row);
      });
      tip.hidden = false;
      // Sit beside the column (never over its neighbours' bars), on the side with more room.
      const box = chart.getBoundingClientRect();
      const cb = c.getBoundingClientRect();
      const w = tip.offsetWidth;
      const right = cb.left - box.left + cb.width / 2 < box.width / 2;
      const x = right ? cb.right - box.left + 4 : cb.left - box.left - w - 4;
      tip.style.left = Math.max(0, Math.min(box.width - w, x)) + 'px';
      if (announce) live.textContent = c.dataset.label;
    }

    chart.addEventListener('pointermove', (e) => {
      const c = e.target.closest && e.target.closest('.col');
      if (c) show(+c.dataset.i, false);
    });
    chart.addEventListener('pointerleave', () => { if (document.activeElement !== chart) show(-1); });
    chart.addEventListener('focus', () => show(active >= 0 ? active : cols.length - 1, true));
    chart.addEventListener('blur', () => show(-1));
    chart.addEventListener('keydown', (e) => {
      let i = active;
      if (e.key === 'ArrowRight') i = Math.min(cols.length - 1, i + 1);
      else if (e.key === 'ArrowLeft') i = Math.max(0, i - 1);
      else if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = cols.length - 1;
      else if (e.key === 'Escape') { show(-1); return; }
      else return;
      e.preventDefault();
      show(i, true);
    });
  }

  /* ---------------------------------------------------------------- activity log (admins) */

  const LOG_FILTERS = [
    { id: 'all', label: 'All actions' },
    { id: 'content', label: 'Removals and restores', actions: ['remove', 'restore', 'dismiss'] },
    { id: 'members', label: 'Warnings, penalties and bans', actions: ['warning', 'penalty', 'suspension', 'ban', 'lift'] },
    { id: 'answers', label: 'Best answers and pins', actions: ['accept', 'unaccept', 'helpful', 'unhelpful', 'pin', 'unpin'] },
    { id: 'admin', label: 'Roles, messages and site', actions: ['role', 'announce', 'announce-clear', 'reply', 'close-message', 'reopen-message'] },
  ];

  const LOG_ICON = {
    remove: 'trash', restore: 'reset', dismiss: 'check', warning: 'alert-circle', penalty: 'minus', suspension: 'clock', ban: 'ban', lift: 'check-circle',
    accept: 'check-circle', unaccept: 'x-circle', helpful: 'award', unhelpful: 'x-circle', pin: 'pin', unpin: 'pin',
    role: 'shield', announce: 'info', 'announce-clear': 'x', reply: 'reply', 'close-message': 'check', 'reopen-message': 'inbox',
  };

  /** One sentence per log entry. Returns HTML (user text escaped). */
  function logText(e) {
    const u = e.user ? '<a href="user.html?u=' + encodeURIComponent(e.user) + '">@' + esc(e.user) + '</a>' : '';
    const info = e.targetId ? db.contentInfo(e.kind, e.targetId) : null;
    const what = e.kind === 'p' ? 'a post' : 'a comment';
    const target = info ? (info.removed ? what + ' (“' + esc(util.excerpt(info.title, 60)) + '”)' : '<a href="' + contentHref(info) + '">' + what + '</a> (“' + esc(util.excerpt(info.title, 60)) + '”)') : what;
    const reason = e.reason && taxonomy.reason(e.reason) ? ' for ' + esc(taxonomy.reason(e.reason).label.toLowerCase()) : '';
    switch (e.action) {
      case 'remove': return 'removed ' + target + ' by ' + u + reason;
      case 'restore': return 'restored ' + target + ' by ' + u;
      case 'dismiss': return 'dismissed the reports on ' + target + ' by ' + u;
      case 'warning': return 'warned ' + u + reason;
      case 'penalty': return 'took ' + e.points + ' reputation from ' + u + reason;
      case 'suspension': return 'suspended ' + u + ' for ' + esc(F.mod.DAY_LABELS[e.days] || e.days + ' days') + reason;
      case 'ban': return 'banned ' + u + reason;
      case 'lift': return 'lifted ' + (e.detail === 'penalty' ? 'a reputation penalty' : e.detail === 'ban' ? 'the ban' : e.detail === 'suspension' ? 'the suspension' : 'a sanction') + ' on ' + u;
      case 'accept': return 'marked the best answer on ' + target;
      case 'unaccept': return 'unmarked the best answer on ' + target;
      case 'helpful': return 'marked a helpful solution on ' + target;
      case 'unhelpful': return 'unmarked a helpful solution on ' + target;
      case 'pin': return 'pinned ' + target;
      case 'unpin': return 'unpinned ' + target;
      case 'role': return e.detail === 'member' ? 'removed ' + u + ' from the staff' : 'made ' + u + ' ' + (e.detail === 'admin' ? 'an admin' : 'a moderator');
      case 'announce': return 'posted an announcement: “' + esc(util.excerpt(e.detail || '', 90)) + '”';
      case 'announce-clear': return 'took down the announcement';
      case 'reply': return 'replied to a message from ' + u;
      case 'close-message': return 'closed a message from ' + (u || esc(e.detail || 'a visitor'));
      case 'reopen-message': return 'reopened a message from ' + (u || esc(e.detail || 'a visitor'));
      default: return esc(e.action);
    }
  }

  function renderLog() {
    if (!db.isAdmin()) return '';
    const f = LOG_FILTERS.find((x) => x.id === logFilter) || LOG_FILTERS[0];
    const all = db.modlog();
    const list = f.actions ? all.filter((e) => f.actions.includes(e.action)) : all;
    const toolbar = '<div class="admin-toolbar">' +
      '<div class="field"><label class="label" for="log-filter">Show</label><select class="select" id="log-filter">' +
        LOG_FILTERS.map((x) => '<option value="' + x.id + '"' + (x.id === logFilter ? ' selected' : '') + '>' + x.label + '</option>').join('') + '</select></div>' +
      '<p class="muted insights-note">' + icon('info') + 'Every action by moderators and admins in this browser, newest first.</p>' +
    '</div>';
    if (!list.length) return toolbar + ui.emptyState({ iconName: 'list', title: all.length ? 'No actions of this kind' : 'Nothing logged yet', text: 'When staff remove content, moderate members or change settings, it’s recorded here.' });
    return toolbar + '<ol class="log-list" role="list">' + list.slice(0, logLimit).map((e) => {
      const removedNow = e.action === 'remove' && db.removal(e.kind, e.targetId);
      return '<li class="log-item"><span class="log-icon' + (['remove', 'ban', 'suspension', 'penalty'].includes(e.action) ? ' is-danger' : '') + '">' + icon(LOG_ICON[e.action] || 'activity') + '</span>' +
        '<div class="log-main"><p><strong>@' + esc(e.actor || 'unknown') + '</strong> ' + logText(e) + '</p>' +
          (e.note ? '<p class="log-note">Note: ' + esc(e.note) + '</p>' : '') +
          '<p class="muted log-time">' + ui.timeHtml(e.at) + '</p></div>' +
        (removedNow ? '<button type="button" class="btn btn-ghost btn-sm" data-act="restore" data-key="' + esc(e.id) + '" data-kind="' + e.kind + '" data-id="' + esc(e.targetId) + '">' + icon('reset') + 'Restore</button>' : '') +
      '</li>';
    }).join('') + '</ol>' +
    (list.length > logLimit ? '<div class="load-more"><button type="button" class="btn btn-secondary" data-act="more-log">Show older actions (' + (list.length - logLimit) + ' more)</button></div>' : '');
  }

  /* ---------------------------------------------------------------- site settings (admins) */

  const TONES = [
    { id: 'info', label: 'Information', icon: 'info' },
    { id: 'success', label: 'Good news', icon: 'check-circle' },
    { id: 'warning', label: 'Warning', icon: 'alert-circle' },
  ];

  function renderSite() {
    if (!db.isAdmin()) return '';
    const site = db.site();
    const a = site.announcement;
    const pinned = site.pinned ? db.post(site.pinned) : null;
    const candidates = db.posts().slice().sort((x, y) => y.createdAt - x.createdAt).slice(0, 60);
    return '<section class="card form-card" aria-labelledby="announce-title">' +
        '<h2 class="form-card-title" id="announce-title">' + icon('info') + 'Announcement</h2>' +
        '<p class="form-card-sub">A short message shown at the top of every page, for everyone. People can dismiss it.</p>' +
        (a ? '<div class="announce-preview"><p class="label">Showing now</p><div class="announcement tone-' + esc(a.tone) + '">' + icon(TONES.find((x) => x.id === a.tone).icon) + '<p>' + esc(a.text) + '</p></div>' +
          '<p class="muted">Posted by @' + esc(a.by) + ' ' + ui.timeHtml(a.at) + '</p></div>' : '') +
        '<form id="announce-form" novalidate>' +
          '<div class="field"><div class="label-row"><label class="label" for="announce-text">' + (a ? 'Replace it with' : 'Message') + '</label><span class="counter" id="announce-count" aria-hidden="true">0 / 240</span></div>' +
            '<textarea class="textarea" id="announce-text" rows="2" maxlength="240" aria-describedby="announce-text-error" placeholder="e.g. The coding challenge week starts on Monday."></textarea>' +
            '<p class="error-text" id="announce-text-error"></p></div>' +
          '<fieldset class="field"><legend class="label">Style</legend><div class="tone-options">' + TONES.map((t, i) =>
            '<label class="tone-option"><input type="radio" name="announce-tone" value="' + t.id + '"' + ((a ? a.tone === t.id : i === 0) ? ' checked' : '') + '><span class="announcement tone-' + t.id + '">' + icon(t.icon) + t.label + '</span></label>').join('') + '</div></fieldset>' +
          '<div class="form-actions">' +
            (a ? '<button type="button" class="btn btn-ghost" data-act="clear-announcement">Take it down</button>' : '') +
            '<button type="submit" class="btn btn-primary">' + icon('send') + (a ? 'Replace announcement' : 'Post announcement') + '</button></div>' +
        '</form>' +
      '</section>' +
      '<section class="card form-card" aria-labelledby="pin-title">' +
        '<h2 class="form-card-title" id="pin-title">' + icon('pin') + 'Pinned post</h2>' +
        '<p class="form-card-sub">One post can sit at the top of the home feed, above everything else. Moderators can pin posts too, from a post’s ⋯ menu.</p>' +
        (pinned ? '<div class="pinned-now">' + ui.postCard(pinned) + '<div class="form-actions"><button type="button" class="btn btn-secondary" data-act="unpin">Unpin it</button></div></div>' : '<p class="muted">Nothing is pinned.</p>') +
        '<form id="pin-form" class="pin-form" novalidate><div class="field grow"><label class="label" for="pin-post">' + (pinned ? 'Pin another post instead' : 'Pin a post') + '</label>' +
          '<select class="select" id="pin-post"><option value="">Choose a post…</option>' + candidates.filter((p) => !pinned || p.id !== pinned.id).map((p) =>
            '<option value="' + esc(p.id) + '">' + esc(util.excerpt(p.title, 80)) + ' · ' + esc(taxonomy.category(p.category).label) + '</option>').join('') + '</select></div>' +
          '<button type="submit" class="btn btn-primary">' + icon('pin') + 'Pin post</button></form>' +
      '</section>';
  }

  /* ---------------------------------------------------------------- events */

  function done(res, message, focusSel) {
    if (!res.ok) {
      ui.toast(res.error, { type: 'error' });
      return false;
    }
    if (message) ui.toast(message, { type: 'success' });
    keepFocus(renderPanel);
    updateCounts();
    if (focusSel) {
      const el = $(focusSel, root);
      if (el) el.focus();
    }
    return true;
  }

  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-login]')) { ui.openAuth('login'); return; }

    const tabBtn = t.closest('[role="tab"]');
    if (tabBtn) { selectTab(tabBtn.dataset.tab, false); return; }

    const b = t.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const key = b.dataset.key;
    const refresh = () => { keepFocus(renderPanel); updateCounts(); };

    if (act === 'view') {
      reportView = key;
      setUrl();
      keepFocus(renderPanel);
    } else if (act === 'expand') {
      opened.add(key);
      renderPanel();
      const q = $('.report-card[data-key="' + CSS.escape(key) + '"] .target-quote, .report-card[data-key="' + CSS.escape(key) + '"] .muted', root);
      if (q) { q.tabIndex = -1; q.focus(); }
    } else if (act === 'dismiss') {
      done(db.dismissReports(b.dataset.kind, b.dataset.id), 'Reports dismissed. The reporters will be told it didn’t break the rules.', '.report-card [data-act="dismiss"], #admin-panel');
    } else if (act === 'remove') {
      F.mod.openRemove(b.dataset.kind, b.dataset.id, { then: refresh });
    } else if (act === 'moderate') {
      F.mod.openModerate(b.dataset.user, { report: { kind: b.dataset.kind, id: b.dataset.id }, then: refresh });
    } else if (act === 'restore') {
      done(db.restoreContent(b.dataset.kind, b.dataset.id), (b.dataset.kind === 'p' ? 'Post' : 'Comment') + ' restored.');
    } else if (act === 'moderate-user') {
      F.mod.openModerate(key, { then: refresh });
    } else if (act === 'lift') {
      ui.confirm({ title: 'Lift the restriction on @' + key + '?', text: 'They’ll be able to post, comment and vote again, and they’ll get a notification.', confirmLabel: 'Lift it' }).then((ok) => {
        if (ok) done(db.liftSanction(key), 'Restriction lifted for @' + key + '.', '[data-act="moderate-user"][data-key="' + CSS.escape(key) + '"]');
      });
    } else if (act === 'reply') {
      replying.add(key);
      renderPanel();
      $('#reply-' + CSS.escape(key)).focus();
    } else if (act === 'cancel-reply') {
      replying.delete(key);
      renderPanel();
      const again = $('[data-act="reply"][data-key="' + CSS.escape(key) + '"]', root);
      if (again) again.focus();
    } else if (act === 'close' || act === 'reopen') {
      done(db.setMessageStatus(key, act === 'close' ? 'closed' : 'open'), null, '[data-act="' + (act === 'close' ? 'reopen' : 'close') + '"][data-key="' + CSS.escape(key) + '"]');
    } else if (act === 'range') {
      range = +key;
      keepFocus(renderPanel);
    } else if (act === 'more-log') {
      const before = $$('.log-item', root).length;
      logLimit += 40;
      renderPanel();
      const next = $$('.log-item', root)[before];
      if (next) { next.tabIndex = -1; next.focus(); }
    } else if (act === 'clear-announcement') {
      done(db.clearAnnouncement(), 'Announcement taken down.', '#announce-text');
    } else if (act === 'unpin') {
      done(db.setPinned(null), 'Post unpinned.', '#pin-post');
    }
  });

  root.addEventListener('submit', (e) => {
    const form = e.target;
    e.preventDefault();
    if (form.dataset.replyForm) {
      const id = form.dataset.replyForm;
      const res = db.replyMessage(id, $('textarea', form).value);
      if (!res.ok) {
        const err = $('#reply-' + CSS.escape(id) + '-error');
        err.innerHTML = icon('alert-circle') + '<span>' + esc(res.error) + '</span>';
        $('textarea', form).setAttribute('aria-invalid', 'true');
        $('textarea', form).focus();
        return;
      }
      replying.delete(id);
      done(res, 'Reply sent.', '[data-act="close"][data-key="' + CSS.escape(id) + '"]');
    } else if (form.id === 'announce-form') {
      const text = $('#announce-text').value;
      const tone = (form.querySelector('[name="announce-tone"]:checked') || {}).value;
      const res = db.setAnnouncement({ text, tone });
      if (!res.ok) {
        $('#announce-text-error').innerHTML = icon('alert-circle') + '<span>' + esc(res.error) + '</span>';
        $('#announce-text').setAttribute('aria-invalid', 'true');
        $('#announce-text').focus();
        return;
      }
      done(res, 'Announcement posted. Everyone sees it at the top of the page.', '#announce-text');
    } else if (form.id === 'pin-form') {
      const id = $('#pin-post').value;
      if (!id) {
        ui.toast('Choose a post to pin first.', { type: 'error' });
        $('#pin-post').focus();
        return;
      }
      done(db.setPinned(id), 'Post pinned to the top of the home feed.', '[data-act="unpin"]');
    }
  });

  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'member-q') {
      memberQuery = t.value;
      $('#member-results').innerHTML = memberList();
    } else if (t.id === 'announce-text') {
      $('#announce-count').textContent = t.value.length + ' / 240';
      if (t.getAttribute('aria-invalid') === 'true') { t.setAttribute('aria-invalid', 'false'); $('#announce-text-error').textContent = ''; }
    } else if (t.matches('.reply-form textarea') && t.getAttribute('aria-invalid') === 'true') {
      t.setAttribute('aria-invalid', 'false');
      $('#' + CSS.escape(t.id) + '-error').textContent = '';
    }
  });

  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'member-filter') {
      memberFilter = t.value;
      $('#member-results').innerHTML = memberList();
    } else if (t.id === 'log-filter') {
      logFilter = t.value;
      logLimit = 40;
      keepFocus(renderPanel);
    } else if (t.dataset.roleFor) {
      const name = t.dataset.roleFor;
      const role = t.value;
      const label = { member: 'a member (not staff)', moderator: 'a moderator', admin: 'an admin' }[role];
      const before = (db.user(name).staff || 'member');
      ui.confirm({
        title: 'Make @' + name + ' ' + label + '?',
        text: role === 'admin' ? 'Admins can do everything, including changing other staff members’ roles and site settings.'
          : role === 'moderator' ? 'Moderators can remove posts and comments, and warn, suspend or ban members.'
            : 'They’ll lose access to the admin panel.',
        confirmLabel: role === 'member' ? 'Remove from staff' : 'Make ' + role,
        danger: role === 'member',
      }).then((ok) => {
        if (!ok) { t.value = before; t.focus(); return; }
        const res = db.setStaffRole(name, role);
        if (!res.ok) { t.value = before; ui.toast(res.error, { type: 'error' }); return; }
        ui.toast('@' + name + ' is now ' + label + '.', { type: 'success' });
        $('#member-results').innerHTML = memberList();
        const again = $('#role-' + CSS.escape(name));
        if (again) again.focus();
      });
    }
  });

  root.addEventListener('keydown', (e) => {
    const tabBtn = e.target.closest && e.target.closest('[role="tab"]');
    if (!tabBtn) return;
    const tabs = $$('[role="tab"]', root);
    const i = tabs.indexOf(tabBtn);
    let next = null;
    if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
    else if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
    else if (e.key === 'Home') next = tabs[0];
    else if (e.key === 'End') next = tabs[tabs.length - 1];
    if (next) {
      e.preventDefault();
      selectTab(next.dataset.tab, true);
    }
  });

  /* Changes from other tabs or other parts of the page: refresh what's shown, without
     throwing away a reply or announcement being typed. */
  function busy() {
    const a = document.activeElement;
    return !!a && root.contains(a) && (a.matches('textarea') || (a.matches('input') && a.type !== 'radio') || a.matches('select'));
  }
  function softRefresh() {
    if (!$('#admin-panel')) { render(); return; }
    updateCounts();
    if (!busy() && !replying.size) keepFocus(renderPanel);
  }

  events.on('auth', render);
  events.on('moderation', softRefresh);
  events.on('messages', () => { if (!quiet) softRefresh(); });
  events.on('site', softRefresh);
  events.on('external-change', softRefresh);

  render();
})();
