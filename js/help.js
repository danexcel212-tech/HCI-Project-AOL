/*
 * Help & FAQ page: searching the questions, the contact form (messages go to the
 * staff's inbox in the admin panel) and, for members, the messages they sent with
 * the staff's replies.
 */
(function () {
  'use strict';

  const F = window.Findit;
  const { util, db, taxonomy, auth, events, ui } = F;
  const { $, $$, icon } = ui;
  const esc = util.esc;

  const MAX = 2000;
  const params = new URLSearchParams(location.search);
  let sent = null; // the message just sent, while its confirmation shows

  /* ---------------------------------------------------------------- FAQ search */

  const filter = $('#faq-filter');
  const items = $$('.faq-item');
  const groups = $$('.faq-group');

  function runFilter() {
    const terms = util.normalize(filter.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    items.forEach((d) => {
      const text = util.normalize(d.textContent);
      const match = terms.every((t) => text.includes(t));
      d.hidden = !match;
      if (match) shown++;
      // Open what matches while searching; close it again when the search is cleared.
      if (terms.length && match && !d.open) { d.open = true; d.dataset.autoOpen = '1'; }
      if (!terms.length && d.dataset.autoOpen) { d.open = false; delete d.dataset.autoOpen; }
    });
    groups.forEach((g) => { g.hidden = !$$('.faq-item', g).some((d) => !d.hidden); });
    $('#faq-empty').hidden = shown > 0;
    $('#faq-status').textContent = terms.length ? util.plural(shown, 'question') + ' found' : '';
  }

  if (filter) {
    filter.addEventListener('input', util.debounce(runFilter, 120));
    filter.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && filter.value) {
        e.preventDefault();
        filter.value = '';
        runFilter();
      }
    });
  }

  /* ---------------------------------------------------------------- contact form */

  function fieldError(id, msg) {
    const input = $('#' + id);
    const err = $('#' + id + '-error');
    if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (err) err.innerHTML = msg ? icon('alert-circle') + '<span>' + esc(msg) + '</span>' : '';
  }

  function renderContact() {
    const root = $('#contact-root');
    const me = auth.current();
    if (sent) {
      root.innerHTML = '<div class="notice success contact-sent" tabindex="-1">' + icon('check-circle') + '<span><strong>Message sent.</strong> ' +
        (sent.from
          ? 'Findit’s moderators and admins will read it soon. Their reply will arrive in your notifications, and you can find it below.'
          : 'Findit’s moderators and admins will read it soon. You weren’t logged in, so they can’t send you a reply here: log in before you write if you’d like one.') +
        '</span></div>' +
        '<div class="form-actions" style="margin-top:14px"><button type="button" class="btn btn-secondary" data-new-message>Write another message</button></div>';
      return;
    }
    const topic = taxonomy.messageTopic(params.get('topic')) ? params.get('topic') : '';
    const keep = (id) => { const el = $('#' + id); return el ? el.value : ''; };
    const values = { name: keep('ct-name'), email: keep('ct-email'), topic: keep('ct-topic') || topic, body: keep('ct-body') };
    root.innerHTML =
      '<form id="contact-form" novalidate>' +
        (me
          ? '<p class="contact-from">' + ui.avatar(me.username) + '<span>Sending as <strong>@' + esc(me.username) + '</strong>. Replies arrive in your notifications.</span></p>'
          : '<p class="notice">' + icon('info') + '<span>You’re not logged in. You can still send a message, but replies only reach accounts. ' +
            '<button type="button" class="link-btn" data-login>Log in</button> first if you’d like an answer.</span></p>' +
            '<div class="field-row">' +
              '<div class="field"><label class="label" for="ct-name">Your name</label>' +
                '<input class="input" id="ct-name" autocomplete="name" maxlength="60" aria-describedby="ct-name-error" value="' + esc(values.name) + '">' +
                '<p class="error-text" id="ct-name-error"></p></div>' +
              '<div class="field"><label class="label" for="ct-email">Email</label>' +
                '<input class="input" id="ct-email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" aria-describedby="ct-email-error" value="' + esc(values.email) + '">' +
                '<p class="error-text" id="ct-email-error"></p></div>' +
            '</div>') +
        '<div class="field"><label class="label" for="ct-topic">What’s it about?</label>' +
          '<select class="select" id="ct-topic" aria-describedby="ct-topic-error"><option value="">Choose a topic…</option>' +
            taxonomy.messageTopics.map((t) => '<option value="' + t.id + '"' + (t.id === values.topic ? ' selected' : '') + '>' + esc(t.label) + '</option>').join('') +
          '</select><p class="error-text" id="ct-topic-error"></p></div>' +
        '<div class="field"><div class="label-row"><label class="label" for="ct-body">Message</label><span class="counter" id="ct-count" aria-hidden="true">' + values.body.length + ' / ' + MAX.toLocaleString('en') + '</span></div>' +
          '<textarea class="textarea" id="ct-body" rows="6" maxlength="' + MAX + '" aria-describedby="ct-body-hint ct-body-error" placeholder="Tell us what happened, or what you’d like to know">' + esc(values.body) + '</textarea>' +
          '<p class="hint" id="ct-body-hint">For an appeal, include a link to the post or comment.</p>' +
          '<p class="error-text" id="ct-body-error"></p></div>' +
        '<div class="form-actions" style="margin-top:16px"><button type="submit" class="btn btn-primary">' + icon('send') + 'Send message</button></div>' +
      '</form>';
  }

  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'contact-form') return;
    e.preventDefault();
    const me = auth.current();
    const data = {
      name: me ? '' : $('#ct-name').value,
      email: me ? '' : $('#ct-email').value,
      topic: $('#ct-topic').value,
      body: $('#ct-body').value,
    };
    const res = db.sendMessage(data);
    ['ct-name', 'ct-email', 'ct-topic', 'ct-body'].forEach((id) => fieldError(id, ''));
    if (!res.ok) {
      const map = { name: 'ct-name', email: 'ct-email', topic: 'ct-topic', body: 'ct-body' };
      let first = null;
      Object.keys(res.errors).forEach((k) => {
        fieldError(map[k], res.errors[k]);
        if (!first) first = map[k];
      });
      // Focus the first field with a problem, in the order they appear.
      const order = ['ct-name', 'ct-email', 'ct-topic', 'ct-body'].filter((id) => Object.keys(res.errors).some((k) => map[k] === id));
      const target = $('#' + (order[0] || first));
      if (target) target.focus();
      return;
    }
    sent = res.message;
    renderContact();
    renderMine();
    $('.contact-sent').focus();
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'ct-body') $('#ct-count').textContent = e.target.value.length + ' / ' + MAX.toLocaleString('en');
    if (/^ct-/.test(e.target.id) && e.target.getAttribute('aria-invalid') === 'true' && e.target.value.trim()) fieldError(e.target.id, '');
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'ct-topic' && e.target.value) fieldError('ct-topic', '');
  });
  document.addEventListener('focusout', (e) => {
    if (e.target.id === 'ct-email' && e.target.value) fieldError('ct-email', auth.emailError(e.target.value));
  });

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('#contact-root [data-login]')) {
      ui.openAuth('login');
      return;
    }
    if (t.closest('[data-new-message]')) {
      sent = null;
      renderContact();
      $('#ct-topic').focus();
    }
  });

  /* ---------------------------------------------------------------- your messages */

  const STATUS = { open: 'Waiting for a reply', answered: 'Answered', closed: 'Closed' };

  function renderMine() {
    const root = $('#your-messages-root');
    const list = db.myMessages();
    if (!auth.current() || !list.length) {
      root.innerHTML = '';
      return;
    }
    root.innerHTML = '<section class="your-messages" id="your-messages" aria-labelledby="your-messages-title">' +
      '<div class="section-head"><h2 class="section-title" id="your-messages-title">Your messages</h2><span class="muted">' + util.plural(list.length, 'message') + '</span></div>' +
      '<ul class="message-list" role="list">' + list.map((m) => {
        const topic = taxonomy.messageTopic(m.topic);
        return '<li class="card message-card">' +
          '<div class="message-head"><span class="pill pill-lang">' + esc(topic ? topic.label : m.topic) + '</span>' +
            '<span class="status-chip is-' + esc(m.status) + '">' + esc(STATUS[m.status] || m.status) + '</span>' +
            '<span class="muted">' + ui.timeHtml(m.at) + '</span></div>' +
          '<p class="message-body">' + esc(m.body) + '</p>' +
          (m.replies || []).map((r) =>
            '<div class="message-reply">' + icon('reply') + '<div><p class="message-reply-head"><strong>Findit team</strong> <span class="muted">· ' + ui.timeHtml(r.at) + '</span></p>' +
            '<p>' + esc(r.body) + '</p></div></div>').join('') +
        '</li>';
      }).join('') + '</ul></section>';
  }

  /* ---------------------------------------------------------------- start */

  renderContact();
  renderMine();
  if (location.hash === '#your-messages') {
    const el = $('#your-messages');
    if (el) setTimeout(() => el.scrollIntoView(), 0);
  }

  const refresh = () => {
    renderContact();
    renderMine();
  };
  events.on('auth', () => { sent = null; refresh(); });
  events.on('messages', renderMine);
  events.on('external-change', renderMine);
})();
