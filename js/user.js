/*
 * Profile page (user.html?u=<username>): reputation, badges and activity.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, db, taxonomy, auth, events, ui } = F;
  const { $, $$, icon } = ui;
  const esc = util.esc;

  const root = $('#user-root');
  const params = new URLSearchParams(location.search);
  const TABS = ['posts', 'comments', 'solved', 'saved'];
  let tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'posts';
  let editingProfile = false;
  // While editing: the picture and banner being tried out ({ avatar, banner, kind }).
  let draft = null;

  const BANNER_LABELS = { auto: 'Your colour', dusk: 'Dusk', circuit: 'Circuit', grid: 'Blueprint', aurora: 'Aurora', ember: 'Ember', paper: 'Paper', custom: 'Your image' };
  const AVATAR_SIZE = 320;
  const BANNER_SIZE = [1500, 500];

  function username() {
    const u = (params.get('u') || '').trim().toLowerCase();
    if (u) return u;
    const me = auth.current();
    return me ? me.username : '';
  }

  function mediaOf(user) {
    return draft || { avatar: user.avatar || null, banner: user.banner || null, kind: user.banner ? 'custom' : user.bannerPreset || 'auto' };
  }

  /** The profile banner: an uploaded image, a preset, or a gradient in the member's own colour. */
  function bannerHtml(user) {
    const m = mediaOf(user);
    const kind = m.kind === 'custom' && !m.banner ? 'auto' : m.kind;
    return '<div class="profile-banner" data-banner="' + kind + '" style="--h:' + ui.avatarHue(user.username) + '" aria-hidden="true">' +
      (kind === 'custom' ? '<img src="' + esc(ui.imageUrl(m.banner)) + '" alt="" decoding="async">' : '') + '</div>';
  }

  /** Avatar markup for a picture that may not be saved yet. */
  const face = (name, src, cls) => ui.avatarWith(name, src, cls);

  /* ---------------------------------------------------------------- page */

  function render() {
    const name = username();
    const me = auth.current();
    ui.setCurrentNav(me && name === me.username ? 'profile' : null);

    if (!name) {
      document.title = 'Your profile · Findit';
      root.innerHTML = '<h1 class="sr-only">Your profile</h1>' + ui.emptyState({
        iconName: 'user',
        title: 'Log in to see your profile',
        text: 'Your profile shows your posts, answers, solved challenges and badges.',
        actions: '<button type="button" class="btn btn-primary" data-login>Log in</button><button type="button" class="btn btn-secondary" data-signup>Create an account</button>',
      });
      return;
    }

    const user = db.user(name);
    if (!user) {
      document.title = 'Member not found · Findit';
      root.innerHTML = '<h1 class="sr-only">Member not found</h1>' + ui.emptyState({
        iconName: 'search',
        title: 'There’s no member called @' + name,
        text: 'Check the spelling of the username, or find people through their posts.',
        actions: '<a class="btn btn-primary" href="index.html">Go to the home page</a>',
      });
      return;
    }

    const own = !!me && me.username === user.username;
    if (!own && tab === 'saved') tab = 'posts';
    document.title = (own ? 'Your profile' : '@' + user.username) + ' · Findit';

    const stats = db.stats(user.username);
    const rep = db.reputation(user.username);
    const role = taxonomy.role(user.role);
    const badges = db.badges(user.username).sort((a, b) => b.earned - a.earned);
    const earned = badges.filter((b) => b.earned).length;
    const joined = new Date(user.joinedAt).toLocaleDateString('en', { month: 'long', year: 'numeric' });

    const tile = (n, label) => '<div class="stat-tile"><strong>' + util.compact(n) + '</strong><span>' + label + '</span></div>';

    const counts = tabCounts(user.username, own);
    const tabLabels = { posts: 'Posts', comments: 'Comments', solved: 'Solved challenges', saved: 'Saved' };

    root.innerHTML =
      '<section class="card profile-head" aria-labelledby="profile-name">' +
        bannerHtml(user) +
        '<div class="profile-top">' +
          '<span class="profile-avatar">' + face(user.username, mediaOf(user).avatar, 'xl') + '</span>' +
          '<div>' +
            '<h1 class="profile-name" id="profile-name">' + esc(user.username) + '</h1>' +
            '<div class="profile-sub">' + ui.roleBadge(user.role, { always: true }) +
              '<span>' + icon('calendar') + ' Joined ' + esc(joined) + '</span>' +
              (own ? '<span class="pill pill-success">This is you</span>' : '') +
            '</div>' +
          '</div>' +
          (own ? '<div class="profile-actions"><button type="button" class="btn btn-secondary" data-edit-profile aria-expanded="' + editingProfile + '" aria-controls="profile-form">' + icon('edit') + 'Edit profile</button></div>' : '') +
        '</div>' +
        '<p class="profile-bio"' + (editingProfile ? ' hidden' : '') + '>' + (user.bio ? esc(user.bio) : own ? '<span class="muted">Add a short bio so people know what you study or build.</span>' : '<span class="muted">No bio yet.</span>') + '</p>' +
        (own ? profileForm(user) : '') +
        '<div class="profile-stats">' +
          tile(rep, 'Reputation') + tile(stats.posts, stats.posts === 1 ? 'Post' : 'Posts') +
          tile(stats.comments, stats.comments === 1 ? 'Comment' : 'Comments') + tile(stats.solved, 'Challenges solved') +
        '</div>' +
      '</section>' +

      '<section aria-labelledby="badges-title">' +
        '<div class="section-head"><h2 class="section-title" id="badges-title">Badges</h2><span class="muted">' + earned + ' of ' + badges.length + ' earned</span></div>' +
        '<ul class="badge-grid" role="list">' + badges.map((b) =>
          '<li class="badge-card' + (b.earned ? '' : ' locked') + '"><span class="badge-icon">' + icon(b.earned ? b.icon : 'lock') + '</span>' +
          '<span><strong>' + esc(b.label) + '</strong><span>' + esc(b.desc) + (b.earned ? '' : '<span class="sr-only"> (not earned yet)</span>') + '</span></span></li>'
        ).join('') + '</ul>' +
      '</section>' +

      '<div class="tab-bar" role="tablist" aria-label="Activity">' +
        TABS.filter((t) => t !== 'saved' || own).map((t) =>
          '<button type="button" role="tab" id="tab-' + t + '" aria-controls="tab-panel" aria-selected="' + (t === tab) + '" tabindex="' + (t === tab ? 0 : -1) + '" data-tab="' + t + '">' +
          tabLabels[t] + ' <span class="count">' + counts[t] + '</span></button>'
        ).join('') +
      '</div>' +
      '<div id="tab-panel" role="tabpanel" aria-labelledby="tab-' + tab + '" tabindex="0"></div>';

    renderTab(user.username, own);
  }

  function profileForm(user) {
    const m = mediaOf(user);
    const hue = ui.avatarHue(user.username);
    const option = (id) =>
      '<label class="banner-option"' + (id === 'custom' && !m.banner ? ' hidden' : '') + '>' +
        '<input type="radio" name="pf-banner" value="' + id + '"' + (m.kind === id ? ' checked' : '') + '>' +
        '<span class="banner-swatch" data-banner="' + id + '" style="--h:' + hue + '">' +
          (id === 'custom' && m.banner ? '<img src="' + esc(ui.imageUrl(m.banner)) + '" alt="">' : '') + '</span>' +
        '<span class="banner-name">' + BANNER_LABELS[id] + '</span></label>';
    const file = (id, label, hint) =>
      '<label class="btn btn-secondary btn-sm file-btn">' + icon('upload') + '<span data-file-label>' + label + '</span>' +
        '<input type="file" id="' + id + '" accept="image/png,image/jpeg,image/webp,image/gif" aria-describedby="' + hint + '"></label>';
    return '<form class="profile-form" id="profile-form" novalidate' + (editingProfile ? '' : ' hidden') + '>' +
      '<div class="field"><span class="label">Profile picture</span>' +
        '<div class="media-row"><span id="pf-avatar-preview">' + face(user.username, m.avatar, 'md') + '</span>' +
          file('pf-avatar', m.avatar ? 'Change picture' : 'Upload a picture', 'pf-avatar-hint') +
          '<button type="button" class="btn btn-ghost btn-sm" data-remove-avatar' + (m.avatar ? '' : ' hidden') + '>' + icon('trash') + 'Remove</button>' +
        '</div>' +
        '<p class="hint" id="pf-avatar-hint">It’s cropped to a square. Without a picture, your initials are shown.</p></div>' +
      '<fieldset class="field"><legend class="label">Banner</legend>' +
        '<div class="banner-options">' + ['auto'].concat(db.bannerPresets, 'custom').map(option).join('') + '</div>' +
        '<div class="media-row">' + file('pf-banner', 'Upload a banner', 'pf-banner-hint') + '</div>' +
        '<p class="hint" id="pf-banner-hint">Wide images work best (about 3 : 1). The bottom fades into the page.</p></fieldset>' +
      '<p class="error-text" id="pf-media-error" role="alert"></p>' +
      '<div class="field"><div class="label-row"><label class="label" for="pf-bio">Bio</label><span class="counter" id="pf-count" aria-hidden="true">' + (user.bio || '').length + ' / 160</span></div>' +
        '<textarea class="textarea" id="pf-bio" maxlength="160" rows="3" placeholder="e.g. Second-year CS student. Into Python and game dev.">' + esc(user.bio || '') + '</textarea></div>' +
      '<div class="field"><label class="label" for="pf-role">I am a…</label><select class="select" id="pf-role">' +
        taxonomy.roles.map((r) => '<option value="' + r.id + '"' + (r.id === user.role ? ' selected' : '') + '>' + esc(r.label) + '</option>').join('') +
      '</select></div>' +
      '<div class="form-actions" style="margin-top:14px"><button type="button" class="btn btn-ghost" data-cancel-profile>Cancel</button><button type="submit" class="btn btn-primary">Save profile</button></div>' +
    '</form>';
  }

  function tabCounts(name, own) {
    const posts = db.posts();
    return {
      posts: posts.filter((p) => p.author === name).length,
      comments: db.allComments().filter((c) => c.author === name && !c.deleted).length,
      solved: db.solvedChallenges(name).filter((id) => posts.some((p) => p.id === id)).length,
      saved: own ? db.savedIds().filter((id) => posts.some((p) => p.id === id)).length : 0,
    };
  }

  function renderTab(name, own) {
    const panel = $('#tab-panel');
    panel.setAttribute('aria-labelledby', 'tab-' + tab);
    const posts = db.posts();
    let html = '';
    if (tab === 'posts') {
      const list = posts.filter((p) => p.author === name).sort((a, b) => b.createdAt - a.createdAt);
      html = list.length
        ? '<div class="post-list">' + list.map((p) => ui.postCard(p)).join('') + '</div>'
        : ui.emptyState({
          iconName: 'edit',
          title: own ? 'You haven’t posted yet' : '@' + name + ' hasn’t posted yet',
          text: own ? 'Ask a question, share a project, or set a challenge for others.' : '',
          actions: own ? '<a class="btn btn-primary" href="submit.html">' + icon('plus') + 'Create a post</a>' : '',
        });
    } else if (tab === 'comments') {
      const byId = new Map(posts.map((p) => [p.id, p]));
      const list = db.allComments().filter((c) => c.author === name && !c.deleted && byId.has(c.postId)).sort((a, b) => b.createdAt - a.createdAt);
      html = list.length
        ? '<ul class="post-list" role="list">' + list.map((c) => {
          const p = byId.get(c.postId);
          const accepted = p.acceptedId === c.id;
          return '<li><a class="comment-ref" href="post.html?id=' + encodeURIComponent(p.id) + '#comment-' + encodeURIComponent(c.id) + '">' +
            '<span class="muted">' + (c.parentId ? 'Replied' : 'Commented') + ' on </span><strong>' + esc(p.title) + '</strong>' +
            '<p>' + esc(util.excerpt(c.body, 260)) + '</p>' +
            '<span class="muted">' + util.plural(c.score, 'point') + ' · ' + ui.timeHtml(c.createdAt) +
            (accepted ? ' · <span class="accepted-label">' + icon('check-circle') + 'Accepted answer</span>' : '') + '</span></a></li>';
        }).join('') + '</ul>'
        : ui.emptyState({ iconName: 'message', title: own ? 'No comments yet' : '@' + name + ' hasn’t commented yet', text: own ? 'Answer a question or join a discussion. Helpful answers earn reputation.' : '' });
    } else if (tab === 'solved') {
      const ids = new Set(db.solvedChallenges(name));
      const list = posts.filter((p) => ids.has(p.id));
      html = list.length
        ? '<div class="post-list">' + list.map((p) => ui.postCard(p)).join('') + '</div>'
        : ui.emptyState({
          iconName: 'target', title: own ? 'No challenges solved yet' : '@' + name + ' hasn’t solved a challenge yet',
          text: own ? 'Challenges run right in your browser, in Python or JavaScript.' : '',
          actions: own ? '<a class="btn btn-primary" href="index.html?cat=challenge">' + icon('cat-challenge') + 'Browse challenges</a>' : '',
        });
    } else if (tab === 'saved') {
      const saved = db.savedIds();
      const list = saved.map((id) => posts.find((p) => p.id === id)).filter(Boolean);
      html = list.length
        ? '<div class="post-list">' + list.map((p) => ui.postCard(p)).join('') + '</div>'
        : ui.emptyState({ iconName: 'bookmark', title: 'No saved posts yet', text: 'Press Save on any post to keep it here.' });
    }
    panel.innerHTML = html;
  }

  function selectTab(next, focus) {
    tab = next;
    const p = new URLSearchParams(location.search);
    if (tab === 'posts') p.delete('tab');
    else p.set('tab', tab);
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
    $$('[role="tab"]', root).forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    const me = auth.current();
    const name = username();
    renderTab(name, !!me && me.username === name);
  }

  /** Show the draft picture and banner without re-rendering the form. */
  function updatePreview(user) {
    const m = mediaOf(user);
    const banner = $('.profile-banner', root);
    if (banner) banner.outerHTML = bannerHtml(user);
    $('.profile-avatar', root).innerHTML = face(user.username, m.avatar, 'xl');
    $('#pf-avatar-preview').innerHTML = face(user.username, m.avatar, 'md');
    $('[data-remove-avatar]', root).hidden = !m.avatar;
    $('#pf-avatar', root).closest('label').querySelector('[data-file-label]').textContent = m.avatar ? 'Change picture' : 'Upload a picture';
    const custom = $('input[name="pf-banner"][value="custom"]', root).closest('label');
    custom.hidden = !m.banner;
    $('.banner-swatch', custom).innerHTML = m.banner ? '<img src="' + esc(ui.imageUrl(m.banner)) + '" alt="">' : '';
    $$('input[name="pf-banner"]', root).forEach((r) => { r.checked = r.value === m.kind; });
  }

  async function onImagePicked(input) {
    const me = auth.current();
    const file = input.files && input.files[0];
    if (!me || !file || !draft) return;
    const err = $('#pf-media-error');
    err.textContent = '';
    const label = input.closest('label');
    label.setAttribute('aria-busy', 'true');
    try {
      if (input.id === 'pf-avatar') {
        draft.avatar = await ui.processImage(file, AVATAR_SIZE, AVATAR_SIZE, 120 * 1024);
      } else {
        draft.banner = await ui.processImage(file, BANNER_SIZE[0], BANNER_SIZE[1], 400 * 1024);
        draft.kind = 'custom';
      }
      updatePreview(me);
      ui.toast(input.id === 'pf-avatar' ? 'Picture ready. Save your profile to keep it.' : 'Banner ready. Save your profile to keep it.', { type: 'info' });
    } catch (e) {
      err.innerHTML = icon('alert-circle') + '<span>' + esc(e.message || 'That image couldn’t be used.') + '</span>';
    }
    label.removeAttribute('aria-busy');
    input.value = '';
  }

  /* ---------------------------------------------------------------- events */

  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-login]')) { ui.openAuth('login'); return; }
    if (t.closest('[data-signup]')) { ui.openAuth('signup'); return; }
    const tabBtn = t.closest('[role="tab"]');
    if (tabBtn) { selectTab(tabBtn.dataset.tab, false); return; }
    if (t.closest('[data-remove-avatar]')) {
      const me = auth.current();
      if (!me || !draft) return;
      draft.avatar = null;
      updatePreview(me);
      $('#pf-avatar').focus();
      return;
    }
    if (t.closest('[data-edit-profile]')) {
      const me = auth.current();
      editingProfile = true;
      draft = Object.assign({}, mediaOf(me));
      $('#profile-form').hidden = false;
      $('.profile-bio').hidden = true;
      t.closest('[data-edit-profile]').setAttribute('aria-expanded', 'true');
      $('#pf-bio').focus();
      return;
    }
    if (t.closest('[data-cancel-profile]')) {
      editingProfile = false;
      draft = null;
      render();
      $('[data-edit-profile]').focus();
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

  root.addEventListener('input', (e) => {
    if (e.target.id === 'pf-bio') $('#pf-count').textContent = e.target.value.length + ' / 160';
  });

  root.addEventListener('change', (e) => {
    const me = auth.current();
    if (!me || !draft) return;
    if (e.target.type === 'file') onImagePicked(e.target);
    else if (e.target.name === 'pf-banner') {
      draft.kind = e.target.value;
      updatePreview(me);
    }
  });

  root.addEventListener('submit', (e) => {
    if (e.target.id !== 'profile-form') return;
    e.preventDefault();
    const me = auth.current();
    if (!me) return;
    const m = draft || mediaOf(me);
    const patch = {};
    if ((m.avatar || null) !== (me.avatar || null)) patch.avatar = m.avatar;
    if (m.kind === 'custom' && m.banner) {
      if (m.banner !== me.banner) patch.banner = m.banner;
    } else if (m.kind === 'auto') {
      if (me.banner || me.bannerPreset) Object.assign(patch, { banner: null, bannerPreset: null });
    } else if (m.kind !== me.bannerPreset || me.banner) {
      Object.assign(patch, { banner: null, bannerPreset: m.kind });
    }
    if (Object.keys(patch).length) {
      const res = db.setMedia(patch);
      if (!res.ok) {
        $('#pf-media-error').innerHTML = icon('alert-circle') + '<span>' + esc(res.error) + '</span>';
        return;
      }
    }
    db.updateProfile(me.username, { bio: $('#pf-bio').value.trim(), role: $('#pf-role').value });
    editingProfile = false;
    draft = null;
    render();
    ui.renderUserArea();
    $('[data-edit-profile]').focus();
    ui.toast('Profile saved', { type: 'success' });
  });

  const refresh = () => {
    editingProfile = false;
    draft = null;
    render();
  };
  events.on('auth', refresh);
  events.on('external-change', refresh);

  render();
})();
