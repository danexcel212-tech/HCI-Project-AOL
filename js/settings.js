/*
 * Settings page: who can see your saved posts, and the members you blocked.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, db, taxonomy, auth, events, ui } = F;
  const { $, icon } = ui;
  const esc = util.esc;

  const root = $('#settings-root');

  function render() {
    const me = auth.current();
    if (!me) {
      document.title = 'Settings · Findit';
      root.innerHTML = '<h1 class="sr-only">Settings</h1>' + ui.emptyState({
        iconName: 'settings',
        title: 'Log in to change your settings',
        text: 'Settings are kept with your account: who can see your saved posts, and the members you blocked.',
        actions: '<button type="button" class="btn btn-primary" data-login>Log in</button><button type="button" class="btn btn-secondary" data-signup>Create an account</button>',
      });
      return;
    }
    document.title = 'Settings · Findit';
    const isPublic = db.savedPublic(me.username);
    const blocked = db.blocked().map((n) => db.user(n)).filter(Boolean);
    const staff = me.staff ? taxonomy.staffRoles[me.staff].label : '';

    root.innerHTML =
      '<div class="page-head"><div><h1 class="page-title">Settings</h1>' +
        '<p class="page-sub">For @' + esc(me.username) + '. Changes are saved straight away.</p></div></div>' +

      '<section class="card form-card settings-card" id="privacy" aria-labelledby="privacy-title">' +
        '<h2 class="form-card-title" id="privacy-title">' + icon('lock') + 'Privacy</h2>' +
        '<fieldset class="field"><legend class="label">Who can see your saved posts?</legend>' +
          '<div class="reason-list choice-list">' +
            '<label class="reason-option"><input type="radio" name="saved-privacy" value="private"' + (isPublic ? '' : ' checked') + '>' +
              '<span><strong>Only me</strong><small>Your saved posts stay private.</small></span></label>' +
            '<label class="reason-option"><input type="radio" name="saved-privacy" value="public"' + (isPublic ? ' checked' : '') + '>' +
              '<span><strong>Anyone who visits my profile</strong><small>A Saved tab appears on your profile, so others can see what you found useful.</small></span></label>' +
          '</div></fieldset>' +
        '<p class="hint"><a href="user.html?u=' + encodeURIComponent(me.username) + '&amp;tab=saved">See your saved posts</a></p>' +
      '</section>' +

      '<section class="card form-card settings-card" id="blocked" aria-labelledby="blocked-title">' +
        '<h2 class="form-card-title" id="blocked-title">' + icon('ban') + 'Blocked members</h2>' +
        '<p class="form-card-sub">You don’t see posts and comments from members you blocked, and they can’t send you notifications. They aren’t told.</p>' +
        (blocked.length
          ? '<ul class="member-list" role="list">' + blocked.map((u) =>
            '<li class="member-row"><a class="person" href="user.html?u=' + encodeURIComponent(u.username) + '">' + ui.avatar(u.username) +
              '<span><span class="person-name">' + esc(u.username) + '</span><br><span class="person-sub">' + esc(taxonomy.role(u.role).label) + '</span></span></a>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-unblock="' + esc(u.username) + '" aria-label="Unblock @' + esc(u.username) + '">Unblock</button></li>').join('') + '</ul>'
          : '<p class="muted settings-empty">You haven’t blocked anyone. To block someone, open their profile and choose <strong>Block</strong>.</p>') +
      '</section>' +

      '<section class="card form-card settings-card" aria-labelledby="account-title">' +
        '<h2 class="form-card-title" id="account-title">' + icon('user') + 'Your account</h2>' +
        '<ul class="settings-links">' +
          '<li><a href="user.html?u=' + encodeURIComponent(me.username) + '">Edit your profile picture, banner and bio</a></li>' +
          (staff ? '<li>You’re ' + (me.staff === 'admin' ? 'an' : 'a') + ' <strong>' + esc(staff.toLowerCase()) + '</strong>. <a href="admin.html">Open the admin panel</a></li>' : '') +
          '<li><a href="help.html#contact">Contact the Findit team</a></li>' +
        '</ul>' +
      '</section>';
  }

  root.addEventListener('change', (e) => {
    if (e.target.name !== 'saved-privacy') return;
    const pub = e.target.value === 'public';
    db.setSavedPublic(pub);
    ui.toast(pub ? 'Your saved posts now show on your profile.' : 'Your saved posts are private.', { type: 'success' });
  });

  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-login]')) { ui.openAuth('login'); return; }
    if (t.closest('[data-signup]')) { ui.openAuth('signup'); return; }
    const un = t.closest('[data-unblock]');
    if (un) {
      const name = un.dataset.unblock;
      db.setBlocked(name, false);
      render();
      ui.toast('Unblocked @' + name + '.', {
        type: 'info',
        action: { label: 'Undo', onClick: () => { db.setBlocked(name, true); render(); } },
      });
      const next = $('[data-unblock]', root) || $('#blocked-title', root);
      if (next) {
        if (!next.matches('button')) next.tabIndex = -1;
        next.focus();
      }
    }
  });

  events.on('auth', render);
  events.on('external-change', render);
  render();

  // Jump to #privacy or #blocked once the content exists.
  if (location.hash) {
    const target = document.getElementById(location.hash.slice(1));
    if (target) setTimeout(() => target.scrollIntoView(), 0);
  }
})();
