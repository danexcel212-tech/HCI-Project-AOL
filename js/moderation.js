/*
 * Shared moderation UI: the report dialog, the "⋯" (More actions) menus on posts and
 * comments, blocking, and the staff's dialogs for removing content and moderating a
 * member (warning, reputation penalty, suspension, ban). Loaded after ui.js on the
 * pages that need it (post, user, admin); the rules themselves live in core.js.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, db, taxonomy, auth, ui } = F;
  const { $, $$, icon } = ui;
  const esc = util.esc;

  const WHAT = { p: 'post', c: 'comment' };

  function errorHtml(msg) {
    return icon('alert-circle') + '<span>' + esc(msg) + '</span>';
  }

  /** <option>s for "which rule was broken". */
  function reasonOptions(selected) {
    return '<option value="">Choose a rule…</option>' + taxonomy.reportReasons.map((r) =>
      '<option value="' + r.id + '"' + (r.id === selected ? ' selected' : '') + '>' + esc(r.label) + '</option>').join('');
  }

  /** A short quote of what a report, removal or log entry is about. */
  function targetQuote(info) {
    if (!info) return '<p class="muted">This post or comment no longer exists.</p>';
    return '<blockquote class="target-quote">' +
      '<span class="target-quote-head">' + (info.kind === 'p' ? 'Post' : 'Comment') + ' by ' + ui.avatar(info.author) + '<strong>@' + esc(info.author) + '</strong>' +
        (info.kind === 'c' ? ' on “' + esc(info.title) + '”' : '') + '</span>' +
      (info.kind === 'p' ? '<strong class="target-quote-title">' + esc(info.title) + '</strong>' : '') +
      '<span class="target-quote-text">' + esc(info.excerpt || '(no text)') + '</span>' +
    '</blockquote>';
  }

  /* ======================================================================
   * Report a post or comment
   * ==================================================================== */

  let reportDialog = null;
  let reporting = null; // { kind, id, info }

  function buildReportDialog() {
    reportDialog = ui.makeDialog(
      '<div class="dialog-head"><h2 class="dialog-title" id="report-title">Report</h2>' +
        '<button type="button" class="btn-icon sm" data-close aria-label="Close">' + icon('x') + '</button></div>' +
      '<form class="dialog-form" id="report-form" novalidate>' +
        '<div class="dialog-body">' +
          '<div id="report-target"></div>' +
          '<fieldset class="field" aria-describedby="report-reason-error"><legend class="label">What’s wrong with it?</legend>' +
            '<div class="reason-list">' + taxonomy.reportReasons.map((r) =>
              '<label class="reason-option"><input type="radio" name="report-reason" value="' + r.id + '">' +
              '<span><strong>' + esc(r.label) + '</strong><small>' + esc(r.desc) + '</small></span></label>').join('') +
            '</div>' +
            '<p class="error-text" id="report-reason-error"></p>' +
          '</fieldset>' +
          '<div class="field"><div class="label-row"><label class="label" for="report-details">Details <span class="optional" id="report-optional">(optional)</span></label>' +
            '<span class="counter" id="report-count" aria-hidden="true">0 / 500</span></div>' +
            '<textarea class="textarea" id="report-details" rows="3" maxlength="500" aria-describedby="report-details-error" placeholder="Anything that helps the moderators decide"></textarea>' +
            '<p class="error-text" id="report-details-error"></p></div>' +
          '<p class="error-text" id="report-error" role="alert"></p>' +
          '<p class="hint report-privacy">' + icon('lock') + '<span>Only moderators see who sent a report. The author isn’t told.</span></p>' +
        '</div>' +
        '<div class="dialog-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Send report</button></div>' +
      '</form>' +
      '<div class="report-done" id="report-done" hidden>' +
        '<div class="dialog-body"><div class="done-mark">' + icon('check-circle') + '</div>' +
          '<p class="done-title" id="report-done-title" tabindex="-1">Thanks for letting us know</p>' +
          '<p class="dialog-text" id="report-done-text"></p></div>' +
        '<div class="dialog-foot"><button type="button" class="btn btn-secondary" data-report-block></button><button type="button" class="btn btn-primary" data-close>Done</button></div>' +
      '</div>',
      'report-dialog'
    );
    reportDialog.setAttribute('aria-labelledby', 'report-title');
    const d = reportDialog;
    const details = $('#report-details', d);

    d.addEventListener('change', (e) => {
      if (e.target.name !== 'report-reason') return;
      $('#report-reason-error', d).innerHTML = '';
      const other = e.target.value === 'other';
      $('#report-optional', d).textContent = other ? '(required)' : '(optional)';
      details.placeholder = other ? 'Tell the moderators what’s wrong' : 'Anything that helps the moderators decide';
    });
    details.addEventListener('input', () => {
      $('#report-count', d).textContent = details.value.length + ' / 500';
      if (details.value.trim()) {
        details.removeAttribute('aria-invalid');
        $('#report-details-error', d).innerHTML = '';
      }
    });

    $('#report-form', d).addEventListener('submit', (e) => {
      e.preventDefault();
      const picked = $('input[name="report-reason"]:checked', d);
      const err = $('#report-error', d);
      err.innerHTML = '';
      if (!picked) {
        $('#report-reason-error', d).innerHTML = errorHtml('Choose what’s wrong with it.');
        $('input[name="report-reason"]', d).focus();
        return;
      }
      const res = db.report({ kind: reporting.kind, id: reporting.id, reason: picked.value, details: details.value });
      if (!res.ok) {
        if (res.field === 'details') {
          details.setAttribute('aria-invalid', 'true');
          $('#report-details-error', d).innerHTML = errorHtml(res.error);
          details.focus();
        } else err.innerHTML = errorHtml(res.error);
        return;
      }
      showReportDone();
    });

    $('[data-report-block]', d).addEventListener('click', async () => {
      const name = reporting.info.author;
      d.close();
      await toggleBlock(name);
    });
  }

  function showReportDone() {
    const d = reportDialog;
    const { kind, info } = reporting;
    $('#report-form', d).hidden = true;
    $('#report-done', d).hidden = false;
    $('#report-title', d).textContent = 'Report sent';
    $('#report-done-text', d).textContent = 'A moderator will review the ' + WHAT[kind] + ' soon. You’ll get a notification when they do.';
    const blockBtn = $('[data-report-block]', d);
    blockBtn.hidden = db.isBlocked(info.author);
    blockBtn.innerHTML = icon('ban') + 'Block @' + esc(info.author);
    $('#report-done-title', d).focus();
  }

  function openReport(kind, id) {
    ui.requireAuth('report', () => {
      const info = db.contentInfo(kind, id);
      const me = auth.current();
      if (!info || info.removed) {
        ui.toast('This ' + WHAT[kind] + ' was already removed.', { type: 'info' });
        return;
      }
      if (me && info.author === me.username) {
        ui.toast('You can’t report your own ' + WHAT[kind] + '.', { type: 'info' });
        return;
      }
      if (db.myOpenReport(kind, id)) {
        ui.toast('You already reported this ' + WHAT[kind] + '. A moderator will look at it soon.', { type: 'info' });
        return;
      }
      if (!reportDialog) buildReportDialog();
      const d = reportDialog;
      reporting = { kind, id, info };
      $('#report-form', d).reset();
      $('#report-form', d).hidden = false;
      $('#report-done', d).hidden = true;
      $('#report-title', d).textContent = 'Report this ' + WHAT[kind];
      $('#report-target', d).innerHTML = targetQuote(info);
      $('#report-count', d).textContent = '0 / 500';
      $('#report-optional', d).textContent = '(optional)';
      $$('.error-text', d).forEach((x) => { x.innerHTML = ''; });
      $('#report-details', d).removeAttribute('aria-invalid');
      d._open();
      $('input[name="report-reason"]', d).focus();
    });
  }

  /* ======================================================================
   * Blocking
   * ==================================================================== */

  /** Block (after a confirmation) or unblock a member. Resolves to the new state. */
  function toggleBlock(username) {
    return new Promise((resolve) => {
      ui.requireAuth('block', async () => {
        if (db.isBlocked(username)) {
          db.setBlocked(username, false);
          ui.toast('Unblocked @' + username + '. You’ll see their posts and comments again.', { type: 'info' });
          resolve(false);
          return;
        }
        const ok = await ui.confirm({
          title: 'Block @' + username + '?',
          text: 'You won’t see their posts and comments (you can still choose to show one), and they can’t send you notifications. They aren’t told. You can unblock them any time in Settings.',
          confirmLabel: 'Block @' + username,
          danger: true,
        });
        if (!ok) { resolve(db.isBlocked(username)); return; }
        const res = db.setBlocked(username, true);
        if (!res.ok) {
          ui.toast(res.error, { type: 'error' });
          resolve(false);
          return;
        }
        ui.toast('Blocked @' + username + '.', {
          type: 'success',
          action: { label: 'Undo', onClick: () => { db.setBlocked(username, false); ui.toast('Unblocked @' + username + '.', { type: 'info' }); } },
        });
        resolve(true);
      });
    });
  }

  /* ======================================================================
   * Remove a post or comment (staff)
   * ==================================================================== */

  let removeDialog = null;
  let removing = null; // { kind, id, info, then }

  function buildRemoveDialog() {
    removeDialog = ui.makeDialog(
      '<div class="dialog-head"><h2 class="dialog-title" id="remove-title">Remove</h2>' +
        '<button type="button" class="btn-icon sm" data-close aria-label="Close">' + icon('x') + '</button></div>' +
      '<form class="dialog-form" id="remove-form" novalidate>' +
        '<div class="dialog-body">' +
          '<div id="remove-target"></div>' +
          '<p class="dialog-text" id="remove-text"></p>' +
          '<div class="field"><label class="label" for="remove-reason">Rule it breaks</label>' +
            '<select class="select" id="remove-reason" required aria-describedby="remove-reason-error"></select>' +
            '<p class="error-text" id="remove-reason-error"></p></div>' +
          '<div class="field"><label class="label" for="remove-note">Note to the author <span class="optional">(optional)</span></label>' +
            '<textarea class="textarea" id="remove-note" rows="2" maxlength="500" placeholder="They’ll see this in their notification"></textarea></div>' +
          '<label class="check-label" id="remove-then-wrap"><input type="checkbox" id="remove-then"> <span id="remove-then-label"></span></label>' +
          '<p class="error-text" id="remove-error" role="alert"></p>' +
        '</div>' +
        '<div class="dialog-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-danger" id="remove-submit"></button></div>' +
      '</form>',
      'remove-dialog'
    );
    removeDialog.setAttribute('aria-labelledby', 'remove-title');
    const d = removeDialog;
    $('#remove-reason', d).addEventListener('change', () => {
      $('#remove-reason', d).removeAttribute('aria-invalid');
      $('#remove-reason-error', d).innerHTML = '';
    });
    $('#remove-form', d).addEventListener('submit', (e) => {
      e.preventDefault();
      const reason = $('#remove-reason', d).value;
      if (!reason) {
        $('#remove-reason', d).setAttribute('aria-invalid', 'true');
        $('#remove-reason-error', d).innerHTML = errorHtml('Choose the rule it breaks.');
        $('#remove-reason', d).focus();
        return;
      }
      const { kind, id, info } = removing;
      const res = db.removeContent(kind, id, { reason, note: $('#remove-note', d).value });
      if (!res.ok) {
        $('#remove-error', d).innerHTML = errorHtml(res.error);
        return;
      }
      const then = $('#remove-then', d).checked && db.canModerate(info.author);
      const after = removing.then;
      d.close();
      ui.toast((kind === 'p' ? 'Post' : 'Comment') + ' removed.', {
        type: 'success',
        action: { label: 'Undo', onClick: () => { db.restoreContent(kind, id); ui.toast('Restored.', { type: 'info' }); } },
      });
      if (after) after();
      if (then) setTimeout(() => openModerate(info.author, { reason }), 0);
    });
  }

  function openRemove(kind, id, { then } = {}) {
    const info = db.contentInfo(kind, id);
    if (!info) return;
    if (!removeDialog) buildRemoveDialog();
    const d = removeDialog;
    removing = { kind, id, info, then };
    $('#remove-form', d).reset();
    $('#remove-title', d).textContent = 'Remove this ' + WHAT[kind] + '?';
    $('#remove-target', d).innerHTML = targetQuote(info);
    $('#remove-text', d).textContent = (kind === 'p'
      ? 'The post and its comments disappear for everyone. '
      : 'The comment disappears for everyone (replies to it stay). ') + '@' + info.author + ' gets a notification. You can restore it from the admin panel.';
    $('#remove-reason', d).innerHTML = reasonOptions('');
    $('#remove-reason', d).removeAttribute('aria-invalid');
    $$('.error-text', d).forEach((x) => { x.innerHTML = ''; });
    const canMod = db.canModerate(info.author);
    $('#remove-then-wrap', d).hidden = !canMod;
    $('#remove-then-label', d).textContent = 'Then moderate @' + info.author + ' (warning, reputation, suspension or ban)';
    $('#remove-submit', d).textContent = 'Remove ' + WHAT[kind];
    d._open();
    $('#remove-reason', d).focus();
  }

  /* ======================================================================
   * Moderate a member (staff): warning, reputation penalty, suspension, ban
   * ==================================================================== */

  const ACTIONS = [
    { id: 'warning', label: 'Send a warning', desc: 'They get a notification. Nothing else changes.', button: 'Send warning' },
    { id: 'penalty', label: 'Take away reputation', desc: 'Points come off their reputation total.', button: 'Take away reputation' },
    { id: 'suspension', label: 'Suspend (soft ban)', desc: 'For a while they can read, but can’t post, comment or vote.', button: 'Suspend' },
    { id: 'ban', label: 'Ban permanently', desc: 'They can’t log in any more. Their posts stay unless you remove them.', button: 'Ban' },
  ];
  const DAY_LABELS = { 1: '1 day', 3: '3 days', 7: '1 week', 30: '30 days' };

  let modDialog = null;
  let moderating = null; // { username, report, then }

  function sanctionSummary(s) {
    const r = taxonomy.reason(s.reason);
    const what = s.type === 'warning' ? 'Warning'
      : s.type === 'penalty' ? '−' + s.points + ' reputation'
        : s.type === 'suspension' ? 'Suspended for ' + (DAY_LABELS[s.days] || s.days + ' days')
          : 'Banned';
    const lifted = s.liftedAt ? (s.replaced ? ' · replaced' : s.type === 'penalty' ? ' · given back' : ' · lifted') : '';
    return what + (r ? ' · ' + r.label : '') + ' · ' + util.timeAgo(s.at) + ' by @' + s.by + lifted;
  }

  function buildModDialog() {
    modDialog = ui.makeDialog(
      '<div class="dialog-head"><h2 class="dialog-title" id="mod-title">Moderate</h2>' +
        '<button type="button" class="btn-icon sm" data-close aria-label="Close">' + icon('x') + '</button></div>' +
      '<form class="dialog-form" id="mod-form" novalidate>' +
        '<div class="dialog-body">' +
          '<div class="member-summary" id="mod-member"></div>' +
          '<div id="mod-status"></div>' +
          '<fieldset class="field"><legend class="label">What do you want to do?</legend>' +
            '<div class="reason-list action-list">' + ACTIONS.map((a, i) =>
              '<label class="reason-option' + (a.id === 'ban' ? ' is-danger' : '') + '"><input type="radio" name="mod-action" value="' + a.id + '"' + (i === 0 ? ' checked' : '') + '>' +
              '<span><strong>' + esc(a.label) + '</strong><small>' + esc(a.desc) + '</small></span></label>').join('') +
            '</div></fieldset>' +
          '<div class="field" data-for="penalty" hidden><label class="label" for="mod-points">How much reputation</label>' +
            '<select class="select" id="mod-points">' + taxonomy.penaltyPoints.map((p) => '<option value="' + p + '"' + (p === 25 ? ' selected' : '') + '>' + p + ' reputation points</option>').join('') + '</select></div>' +
          '<div class="field" data-for="suspension" hidden><label class="label" for="mod-days">How long</label>' +
            '<select class="select" id="mod-days">' + taxonomy.suspendDays.map((n) => '<option value="' + n + '"' + (n === 3 ? ' selected' : '') + '>' + DAY_LABELS[n] + '</option>').join('') + '</select></div>' +
          '<div class="field"><label class="label" for="mod-reason">Rule they broke</label>' +
            '<select class="select" id="mod-reason" required aria-describedby="mod-reason-error"></select>' +
            '<p class="error-text" id="mod-reason-error"></p></div>' +
          '<div class="field"><label class="label" for="mod-note">Message to the member <span class="optional">(optional)</span></label>' +
            '<textarea class="textarea" id="mod-note" rows="2" maxlength="500" placeholder="They’ll see this in their notification"></textarea></div>' +
          '<div id="mod-history"></div>' +
          '<p class="error-text" id="mod-error" role="alert"></p>' +
        '</div>' +
        '<div class="dialog-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary" id="mod-submit"></button></div>' +
      '</form>',
      'mod-dialog'
    );
    modDialog.setAttribute('aria-labelledby', 'mod-title');
    const d = modDialog;
    d.addEventListener('change', (e) => {
      if (e.target.name === 'mod-action') syncModForm();
      if (e.target.id === 'mod-reason') {
        e.target.removeAttribute('aria-invalid');
        $('#mod-reason-error', d).innerHTML = '';
      }
    });
    d.addEventListener('click', (e) => {
      const lift = e.target.closest('[data-lift]');
      if (!lift) return;
      const res = db.liftSanction(moderating.username, lift.dataset.lift || undefined);
      if (!res.ok) { $('#mod-error', d).innerHTML = errorHtml(res.error); return; }
      ui.toast(lift.dataset.lift ? 'Reputation given back to @' + moderating.username + '.' : 'Lifted. @' + moderating.username + ' can take part again.', { type: 'success' });
      const after = moderating.then;
      d.close();
      if (after) after();
    });
    $('#mod-form', d).addEventListener('submit', (e) => {
      e.preventDefault();
      const type = $('input[name="mod-action"]:checked', d).value;
      const reason = $('#mod-reason', d).value;
      if (!reason) {
        $('#mod-reason', d).setAttribute('aria-invalid', 'true');
        $('#mod-reason-error', d).innerHTML = errorHtml('Choose the rule they broke.');
        $('#mod-reason', d).focus();
        return;
      }
      const name = moderating.username;
      const res = db.sanction(name, {
        type, reason, note: $('#mod-note', d).value,
        points: $('#mod-points', d).value, days: $('#mod-days', d).value, report: moderating.report,
      });
      if (!res.ok) {
        $('#mod-error', d).innerHTML = errorHtml(res.error);
        return;
      }
      const s = res.sanction;
      const after = moderating.then;
      d.close();
      ui.toast(type === 'warning' ? 'Warning sent to @' + name + '.'
        : type === 'penalty' ? 'Took ' + s.points + ' reputation from @' + name + '.'
          : type === 'suspension' ? '@' + name + ' is suspended for ' + DAY_LABELS[s.days] + '.'
            : '@' + name + ' is banned.', { type: 'success' });
      if (after) after();
    });
  }

  function syncModForm() {
    const d = modDialog;
    const type = $('input[name="mod-action"]:checked', d).value;
    $$('[data-for]', d).forEach((f) => { f.hidden = f.dataset.for !== type; });
    const a = ACTIONS.find((x) => x.id === type);
    const btn = $('#mod-submit', d);
    btn.textContent = type === 'ban' ? 'Ban @' + moderating.username : a.button;
    btn.className = 'btn ' + (type === 'ban' || type === 'suspension' ? 'btn-danger' : 'btn-primary');
  }

  /**
   * Open the "Moderate @name" dialog. opts.report = { kind, id } closes those reports too;
   * opts.reason preselects a rule; opts.then runs after a change.
   */
  function openModerate(username, { report = null, reason = '', then = null } = {}) {
    const user = db.user(username);
    if (!user) return;
    if (!db.canModerate(username)) {
      ui.toast(user.staff ? 'Only an admin can moderate another member of staff.' : 'You can’t moderate @' + username + '.', { type: 'info' });
      return;
    }
    if (!modDialog) buildModDialog();
    const d = modDialog;
    moderating = { username, report, then };
    $('#mod-form', d).reset();
    $('#mod-title', d).textContent = 'Moderate @' + username;
    $('#mod-member', d).innerHTML = ui.avatar(username, 'md') +
      '<span><strong>@' + esc(username) + '</strong>' + ui.staffBadge(username) + '<br><span class="muted">' + esc(taxonomy.role(user.role).label) + ' · ' +
      util.compact(db.reputation(username)) + ' reputation' + (user.isSeed ? ' · demo account' : '') + '</span></span>';
    const r = user.restriction;
    $('#mod-status', d).innerHTML = r
      ? '<div class="notice warning">' + icon('lock') + '<span>' + (r.type === 'ban' ? 'Banned ' + esc(util.timeAgo(r.at)) : 'Suspended until ' + esc(util.fullDate(r.until))) +
        '. <button type="button" class="link-btn" data-lift="">' + (r.type === 'ban' ? 'Lift the ban' : 'Lift the suspension') + '</button></span></div>'
      : '';
    // A banned member can only be warned (or have the ban lifted).
    $$('input[name="mod-action"]', d).forEach((input) => {
      const off = !!r && r.type === 'ban' && input.value !== 'warning';
      input.disabled = off;
      input.closest('.reason-option').classList.toggle('is-disabled', off);
    });
    $('#mod-reason', d).innerHTML = reasonOptions(reason);
    $('#mod-reason', d).removeAttribute('aria-invalid');
    $$('.error-text', d).forEach((x) => { x.innerHTML = ''; });
    const history = db.sanctions(username);
    $('#mod-history', d).innerHTML = history.length
      ? '<details class="mod-history"><summary>Moderation history (' + history.length + ')</summary><ul>' + history.map((s) =>
        '<li>' + esc(sanctionSummary(s)) + (s.type === 'penalty' && !s.liftedAt ? ' <button type="button" class="link-btn" data-lift="' + esc(s.id) + '">Give back</button>' : '') + '</li>').join('') + '</ul></details>'
      : '';
    syncModForm();
    d._open();
    $('input[name="mod-action"]:checked', d).focus();
  }

  /* ======================================================================
   * "⋯" menus on posts and comments
   * ==================================================================== */

  /**
   * The actions for a post ('p') or comment ('c'). ctx.refresh re-renders the page after
   * a change. An empty list means the ⋯ button isn't needed (your own comment, say).
   */
  function menuItems(kind, id, ctx = {}) {
    const info = db.contentInfo(kind, id);
    if (!info || info.removed) return [];
    const me = auth.current();
    const own = !!me && me.username === info.author;
    const refresh = ctx.refresh || (() => {});
    const items = [];
    if (!own) {
      items.push({ label: 'Report ' + WHAT[kind], icon: 'flag', onSelect: () => openReport(kind, id) });
      const blocked = db.isBlocked(info.author);
      items.push({ label: (blocked ? 'Unblock @' : 'Block @') + info.author, icon: 'ban', onSelect: () => toggleBlock(info.author).then(refresh) });
    }
    if (!me || !db.isStaff() || me.restriction) return items;

    const staff = [];
    const post = db.post(info.postId);
    if (kind === 'p') {
      const pinned = db.site().pinned === id;
      staff.push({
        label: pinned ? 'Unpin from the home page' : 'Pin to the home page', icon: 'pin',
        onSelect: () => {
          const res = db.setPinned(pinned ? null : id);
          ui.toast(res.ok ? (pinned ? 'Unpinned from the home page.' : 'Pinned to the top of the home page.') : res.error, { type: res.ok ? 'success' : 'error' });
          refresh();
        },
      });
    } else if (post && !own) {
      const c = db.allComments().find((x) => x.id === id);
      if (post.category === 'help' && c && !c.parentId && c.author !== post.author && post.author !== me.username) {
        const best = post.acceptedId === id;
        staff.push({
          label: best ? 'Remove best answer mark' : 'Mark as best answer', icon: 'check-circle',
          onSelect: () => {
            db.setAccepted(post.id, best ? null : id);
            ui.toast(best ? 'Best answer mark removed.' : 'Marked as the best answer.', { type: best ? 'info' : 'success' });
            refresh();
          },
        });
      }
      if (post.category === 'challenge') {
        const helpful = db.isHelpful(id);
        staff.push({
          label: helpful ? 'Remove helpful mark' : 'Mark as a helpful solution', icon: 'award',
          onSelect: () => {
            db.setHelpful(id, !helpful);
            ui.toast(helpful ? 'Helpful mark removed.' : 'Marked as a helpful solution. @' + info.author + ' gets +15 reputation.', { type: helpful ? 'info' : 'success' });
            refresh();
          },
        });
      }
    }
    if (!own) staff.push({ label: 'Remove ' + WHAT[kind] + '…', icon: 'trash', danger: true, onSelect: () => openRemove(kind, id, { then: ctx.afterRemove || refresh }) });
    if (db.canModerate(info.author)) staff.push({ label: 'Moderate @' + info.author + '…', icon: 'shield', onSelect: () => openModerate(info.author, { then: refresh }) });
    if (staff.length) {
      if (items.length) items.push({ separator: true });
      items.push.apply(items, staff);
    }
    return items;
  }

  /**
   * The ⋯ button (in its positioned wrapper), or '' when its menu would be empty: on
   * your own comment, and on your own post unless you're staff (who can pin it).
   */
  function moreButton(kind, id, author, label) {
    const me = auth.current();
    const staff = !!me && db.isStaff() && !me.restriction;
    if (me && me.username === author && !(staff && kind === 'p')) return '';
    return '<span class="more-wrap"><button type="button" class="btn btn-ghost btn-sm more-btn" data-more="' + kind + '" data-id="' + esc(id) + '" ' +
      'aria-haspopup="menu" aria-expanded="false" aria-label="' + esc(label || 'More actions for this ' + WHAT[kind]) + '">' + icon('more') + '</button></span>';
  }

  function openMoreMenu(button, ctx) {
    const items = menuItems(button.dataset.more, button.dataset.id, ctx);
    if (items.length) ui.openPopup(button, items);
  }

  F.mod = { openReport, toggleBlock, openRemove, openModerate, menuItems, moreButton, openMoreMenu, reasonOptions, targetQuote, sanctionSummary, DAY_LABELS };
})();
