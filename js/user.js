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
    const savedVisible = own || db.savedPublic(user.username);
    if (!savedVisible && tab === 'saved') tab = 'posts';
    document.title = (own ? 'Your profile' : '@' + user.username) + ' · Findit';

    const stats = db.stats(user.username);
    const rep = db.reputation(user.username);
    const awards = db.awards(user.username);
    const joined = new Date(user.joinedAt).toLocaleDateString('en', { month: 'long', year: 'numeric' });

    const tile = (n, label) => '<div class="stat-tile"><strong>' + util.compact(n) + '</strong><span>' + label + '</span></div>';

    const counts = tabCounts(user.username, savedVisible);
    const tabLabels = { posts: 'Posts', comments: 'Comments', solved: 'Solved challenges', saved: 'Saved' };
    const blocked = !own && db.isBlocked(user.username);
    const canMod = !own && db.canModerate(user.username);

    // Your own profile: Edit. Someone else's: Moderate (staff) and Block / Unblock.
    const actions = !me ? '' : own
      ? '<button type="button" class="btn btn-secondary" data-edit-profile aria-expanded="' + editingProfile + '" aria-controls="profile-form">' + icon('edit') + 'Edit profile</button>'
      : (canMod ? '<button type="button" class="btn btn-secondary" data-moderate>' + icon('shield') + 'Moderate</button>' : '') +
        '<button type="button" class="btn btn-ghost" data-block aria-pressed="' + blocked + '">' + icon('ban') + (blocked ? 'Unblock' : 'Block') + '</button>';

    root.innerHTML =
      '<section class="card profile-head" aria-labelledby="profile-name">' +
        bannerHtml(user) +
        '<div class="profile-top">' +
          '<span class="profile-avatar">' + face(user.username, mediaOf(user).avatar, 'xl') + '</span>' +
          '<div>' +
            '<h1 class="profile-name" id="profile-name">' + esc(user.username) + '</h1>' +
            '<div class="profile-sub">' + ui.roleBadge(user.role, { always: true }) + ui.staffBadge(user.username, { long: true }) + ui.statusPill(user) +
              '<span>' + icon('calendar') + ' Joined ' + esc(joined) + '</span>' +
              (own ? '<span class="pill pill-success">This is you</span>' : '') +
            '</div>' +
            awardRow(awards) +
          '</div>' +
          (actions ? '<div class="profile-actions">' + actions + '</div>' : '') +
        '</div>' +
        (blocked ? '<p class="notice blocked-notice">' + icon('ban') + '<span>You blocked @' + esc(user.username) + '. Their posts and comments are hidden from you elsewhere on Findit.</span></p>' : '') +
        '<p class="profile-bio"' + (editingProfile ? ' hidden' : '') + '>' + (user.bio ? esc(user.bio) : own ? '<span class="muted">Add a short bio so people know what you study or build.</span>' : '<span class="muted">No bio yet.</span>') + '</p>' +
        (own ? profileForm(user) : '') +
        '<div class="profile-stats">' +
          tile(rep, 'Reputation') + tile(stats.posts, stats.posts === 1 ? 'Post' : 'Posts') +
          tile(stats.comments, stats.comments === 1 ? 'Comment' : 'Comments') + tile(stats.solved, 'Challenges solved') +
        '</div>' +
      '</section>' +

      awardsHtml(awards, own) +

      '<div class="tab-bar" role="tablist" aria-label="Activity">' +
        TABS.filter((t) => t !== 'saved' || savedVisible).map((t) =>
          '<button type="button" role="tab" id="tab-' + t + '" aria-controls="tab-panel" aria-selected="' + (t === tab) + '" tabindex="' + (t === tab ? 0 : -1) + '" data-tab="' + t + '">' +
          tabLabels[t] + ' <span class="count">' + counts[t] + '</span></button>'
        ).join('') +
      '</div>' +
      '<div id="tab-panel" role="tabpanel" aria-labelledby="tab-' + tab + '" tabindex="0"></div>';

    const form = $('#profile-form');
    if (form) {
      // Checked by the jQuery Validation Plugin (see js/validation.js). Pictures are
      // checked as soon as they're chosen, before they're resized (onImagePicked).
      F.validation.validate(form, {
        rules: {
          avatar: { imageFile: 20 },
          'banner-file': { imageFile: 20 },
          bio: { maxlength: 160 },
        },
        messages: { bio: 'Keep your bio to 160 characters or fewer.' },
        fields: { avatar: { message: '#pf-media-error' }, 'banner-file': { message: '#pf-media-error' } },
        submitHandler: saveProfile,
      });
    }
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
    const file = (id, name, label, hint) =>
      '<label class="btn btn-secondary btn-sm file-btn">' + icon('upload') + '<span data-file-label>' + label + '</span>' +
        '<input type="file" id="' + id + '" name="' + name + '" accept="image/png,image/jpeg,image/webp,image/gif" aria-describedby="' + hint + '"></label>';
    return '<form class="profile-form" id="profile-form" novalidate' + (editingProfile ? '' : ' hidden') + '>' +
      '<div class="field"><span class="label">Profile picture</span>' +
        '<div class="media-row"><span id="pf-avatar-preview">' + face(user.username, m.avatar, 'md') + '</span>' +
          file('pf-avatar', 'avatar', m.avatar ? 'Change picture' : 'Upload a picture', 'pf-avatar-hint') +
          '<button type="button" class="btn btn-ghost btn-sm" data-remove-avatar' + (m.avatar ? '' : ' hidden') + '>' + icon('trash') + 'Remove</button>' +
        '</div>' +
        '<p class="hint" id="pf-avatar-hint">It’s cropped to a square. Without a picture, your initials are shown.</p></div>' +
      '<fieldset class="field"><legend class="label">Banner</legend>' +
        '<div class="banner-options">' + ['auto'].concat(db.bannerPresets, 'custom').map(option).join('') + '</div>' +
        '<div class="media-row">' + file('pf-banner', 'banner-file', 'Upload a banner', 'pf-banner-hint') + '</div>' +
        '<p class="hint" id="pf-banner-hint">Wide images work best (about 3 : 1). The bottom fades into the page.</p></fieldset>' +
      '<p class="error-text" id="pf-media-error" role="alert"></p>' +
      '<div class="field"><div class="label-row"><label class="label" for="pf-bio">Bio</label><span class="counter" id="pf-count" aria-hidden="true">' + (user.bio || '').length + ' / 160</span></div>' +
        '<textarea class="textarea" id="pf-bio" name="bio" maxlength="160" rows="3" aria-describedby="pf-bio-error" placeholder="e.g. Second-year CS student. Into Python and game dev.">' + esc(user.bio || '') + '</textarea>' +
        '<p class="error-text" id="pf-bio-error"></p></div>' +
      '<div class="field"><label class="label" for="pf-role">I am a…</label><select class="select" id="pf-role" name="role">' +
        taxonomy.roles.map((r) => '<option value="' + r.id + '"' + (r.id === user.role ? ' selected' : '') + '>' + esc(r.label) + '</option>').join('') +
      '</select></div>' +
      '<div class="form-actions" style="margin-top:14px"><button type="button" class="btn btn-ghost" data-cancel-profile>Cancel</button><button type="submit" class="btn btn-primary">Save profile</button></div>' +
    '</form>';
  }

  function tabCounts(name, savedVisible) {
    const posts = db.posts();
    return {
      posts: posts.filter((p) => p.author === name).length,
      comments: db.allComments().filter((c) => c.author === name && !c.deleted).length,
      solved: db.solvedChallenges(name).filter((id) => posts.some((p) => p.id === id)).length,
      saved: savedVisible ? db.savedIds(name).filter((id) => posts.some((p) => p.id === id)).length : 0,
    };
  }

  /* ---------------------------------------------------------------- awards */

  const TIER_COUNT = taxonomy.tiers.length;

  /** Small medals next to the name for every award earned (like badges on a gaming profile). */
  function awardRow(awards) {
    const earned = awards.filter((a) => a.tier).sort((a, b) => b.tier - a.tier);
    if (!earned.length) return '';
    return '<ul class="award-row" aria-label="Awards">' + earned.map((a) =>
      '<li><span class="award-medal sm" data-tier="' + a.tierInfo.id + '" title="' + esc(a.label + ' · ' + a.tierInfo.label) + '">' + icon(a.icon) + '</span>' +
      '<span class="sr-only">' + esc(a.label) + ', ' + esc(a.tierInfo.label) + '</span></li>').join('') + '</ul>';
  }

  function awardValue(a) {
    if (a.id === 'veteran') return a.value < 1 ? 'Joined today' : 'Member for ' + util.plural(a.value, 'day');
    return util.compact(a.value) + ' ' + (a.value === 1 ? a.unit[0] : a.unit[1]);
  }

  function awardNext(a) {
    if (!a.next) return 'Highest tier reached';
    const at = a.stepLabels ? a.stepLabels[a.tier] : util.compact(a.next);
    return (a.tier ? 'Next: ' : 'Earn ') + a.nextTier.label + ' at ' + at;
  }

  /**
   * Award tracks that upgrade through bronze, silver, gold, platinum and diamond as the
   * member reaches each milestone. Earned ones first, highest tier first.
   */
  function awardsHtml(awards, own) {
    const earned = awards.filter((a) => a.tier).length;
    const order = awards.map((a, i) => ({ a, i })).sort((x, y) => y.a.tier - x.a.tier || x.i - y.i).map((x) => x.a);
    return '<section aria-labelledby="awards-title" id="awards">' +
      '<div class="section-head"><h2 class="section-title" id="awards-title">Awards</h2>' +
        '<span class="muted">' + earned + ' of ' + awards.length + ' earned · each one upgrades from bronze to diamond</span></div>' +
      '<ul class="badge-grid award-grid" role="list">' + order.map((a) => {
        const pct = a.next ? Math.max(0, Math.min(1, (a.value - a.prev) / (a.next - a.prev))) : 1;
        const tierId = a.tierInfo ? a.tierInfo.id : 'none';
        return '<li class="badge-card award-card' + (a.tier ? '' : ' locked') + '" data-tier="' + tierId + '">' +
          '<span class="award-medal" data-tier="' + tierId + '">' + icon(a.icon) + '</span>' +
          '<span class="award-body">' +
            '<span class="award-name"><strong>' + esc(a.label) + '</strong>' +
              (a.tier ? '<span class="tier-label" data-tier="' + tierId + '">' + esc(a.tierInfo.label) + '</span>' : '<span class="sr-only"> (not earned yet)</span>') + '</span>' +
            '<span class="award-desc">' + esc(a.desc) + '</span>' +
            '<span class="award-meta"><span>' + esc(awardValue(a)) + '</span>' +
              '<span class="tier-pips" aria-hidden="true">' + taxonomy.tiers.map((t, i) => '<span' + (i < a.tier ? ' class="on"' : '') + '></span>').join('') + '</span></span>' +
            '<span class="award-bar" aria-hidden="true"><span style="width:' + Math.round(pct * 100) + '%"></span></span>' +
            '<span class="award-next">' + esc(awardNext(a)) + (a.tier ? '<span class="sr-only">. Level ' + a.tier + ' of ' + TIER_COUNT + '.</span>' : '') + '</span>' +
          '</span></li>';
      }).join('') + '</ul>' +
      (own ? '<p class="hint awards-hint">You’ll get a message when an award upgrades. <a href="guidelines.html#reputation">How awards work</a></p>' : '') +
    '</section>';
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
      const saved = db.savedIds(name);
      const list = saved.map((id) => posts.find((p) => p.id === id)).filter(Boolean);
      const isPublic = db.savedPublic(name);
      // Your own list says who can see it, with a switch right there.
      const note = own
        ? '<div class="notice privacy-note">' + icon(isPublic ? 'eye' : 'lock') + '<span>' +
          (isPublic ? 'Your saved posts are <strong>public</strong>: anyone who visits your profile can see this list.' : 'Your saved posts are <strong>private</strong>: only you can see this list.') +
          ' <button type="button" class="link-btn" data-saved-privacy="' + (isPublic ? 'private' : 'public') + '">' + (isPublic ? 'Make them private' : 'Show them on my profile') + '</button></span></div>'
        : '';
      html = note + (list.length
        ? '<div class="post-list">' + list.map((p) => ui.postCard(p)).join('') + '</div>'
        : ui.emptyState({ iconName: 'bookmark', title: own ? 'No saved posts yet' : '@' + name + ' hasn’t saved any posts yet', text: own ? 'Press Save on any post to keep it here.' : '' }));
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

  function rerender(focusSelector) {
    render();
    const el = focusSelector && $(focusSelector, root);
    if (el) el.focus();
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
    if (!F.validation.check(input)) { // not a picture, or too big
      input.value = '';
      return;
    }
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
    if (t.closest('[data-block]')) {
      F.mod.toggleBlock(username()).then(() => rerender('[data-block]'));
      return;
    }
    if (t.closest('[data-moderate]')) {
      F.mod.openModerate(username(), { then: () => rerender('[data-moderate]') });
      return;
    }
    const privacy = t.closest('[data-saved-privacy]');
    if (privacy) {
      const pub = privacy.dataset.savedPrivacy === 'public';
      db.setSavedPublic(pub);
      selectTab('saved', false);
      const again = $('[data-saved-privacy]', root);
      if (again) again.focus();
      ui.toast(pub ? 'Your saved posts now show on your profile.' : 'Your saved posts are private again.', { type: 'success' });
      return;
    }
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

  /* Called by the jQuery Validation Plugin once the form's rules pass. */
  function saveProfile() {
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
    ui.highlight($('.profile-head')); // jQuery UI's highlight effect shows what changed
    ui.toast('Profile saved', { type: 'success' });
  }

  const refresh = () => {
    editingProfile = false;
    draft = null;
    render();
  };
  events.on('auth', refresh);
  events.on('external-change', refresh);
  events.on('moderation', refresh);
  events.on('blocks', refresh);

  render();
})();
