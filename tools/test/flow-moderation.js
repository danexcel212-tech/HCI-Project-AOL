// Moderation and the features around it: password field fixes, reports, the admin
// panel (reports, members, messages, insights, activity log, site settings), sanctions
// (suspension, ban), blocking, saved-posts privacy, the contact form, FAQ search,
// best answers by staff, pinned posts, announcements and tiered awards.
const path = require('path');
const { OUT, serve, launch, newPage } = require('./lib');

let failures = 0;
function check(cond, msg, extra) {
  if (!cond) failures++;
  console.log((cond ? '  ok  ' : '  XX  ') + msg + (extra !== undefined && !cond ? '  → ' + JSON.stringify(extra).slice(0, 600) : ''));
}

const B = 'http://localhost:8790/';

/** Sign up through the API (the first account in a browser becomes its admin). */
async function signupApi(page, name) {
  await page.evaluate(async (n) => {
    const res = await Findit.auth.signup({ username: n, email: n + '@example.com', password: 'password1', role: 'student' });
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
  }, name);
}

async function as(page, name, url) {
  await page.evaluate((n) => Findit.auth.switchTo(n), name);
  if (url) await page.goto(B + url);
}

async function menuItem(page, label) {
  await page.click('#popup-menu [role="menuitem"]:has-text("' + label + '")');
}

(async () => {
  const srv = await serve();
  const browser = await launch();
  const page = await newPage(browser, { permissions: ['clipboard-read', 'clipboard-write'] });

  /* ------------------------------------------------------------------ password fields */
  console.log('Sign up and reset password: copying a hidden password, email hint');
  await page.goto(B + 'index.html');
  await page.click('[data-auth-open="signup"]');
  await page.waitForSelector('dialog.auth-dialog[open]');
  await page.waitForTimeout(350);
  await page.fill('#su-pw', 'Copy-me-123');
  check(await page.getAttribute('#su-pw', 'type') === 'password', 'new password starts hidden');
  await page.evaluate(() => navigator.clipboard.writeText('nothing'));
  await page.focus('#su-pw');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+c');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => navigator.clipboard.readText()) === 'Copy-me-123', 'Ctrl+C copies the selected password while it is hidden');
  await page.evaluate(() => navigator.clipboard.writeText('nothing'));
  await page.click('[data-copy-pw="su-pw"]');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => navigator.clipboard.readText()) === 'Copy-me-123', 'the Copy button copies the hidden password');
  check(await page.$eval('[data-copy-pw="su-pw"]', (b) => b.classList.contains('is-done')), 'the Copy button confirms with a tick');
  check(/copied/i.test(await page.textContent('#auth-live')), 'screen readers hear that it was copied', await page.textContent('#auth-live'));
  check(await page.getAttribute('#su-pw', 'type') === 'password', 'and it stays hidden');

  await page.click('.auth-tabs [data-auth-view="login"]');
  await page.waitForTimeout(350);
  await page.click('[data-auth-view="forgot"]');
  await page.waitForSelector('form[data-view="forgot"]:not([hidden])');
  await page.fill('#fp-email', 'not-an-email');
  await page.focus('#fp-username');
  check(await page.getAttribute('#fp-email', 'aria-invalid') === 'true', 'a bad reset email turns red when you leave the field');
  check(/name@example\.com/.test(await page.textContent('#fp-email-error')), 'and says what an email looks like', await page.textContent('#fp-email-error'));
  await page.fill('#fp-email', 'someone@example.com');
  await page.waitForTimeout(100);
  check(await page.getAttribute('#fp-email', 'aria-invalid') !== 'true', 'fixing it clears the error');
  check(await page.$('#fp-pw[data-copyable]') && await page.$('[data-copy-pw="fp-pw"]'), 'the new password in the reset form can be copied too');
  await page.keyboard.press('Escape');

  /* ------------------------------------------------------------------ accounts and roles */
  console.log('First account becomes admin; others are members');
  await signupApi(page, 'ada_admin');
  await page.goto(B + 'index.html');
  check(await page.evaluate(() => Findit.db.isAdmin('ada_admin')), 'the first account in this browser is the admin');
  check(await page.isVisible('[data-nav="admin"]'), 'the admin panel link appears in the sidebar');
  check(await page.evaluate(() => Findit.db.notifications().length) === 1, 'one welcome notification (which mentions being admin)');
  await signupApi(page, 'max_member');
  await signupApi(page, 'mia_mod');
  await page.goto(B + 'index.html');
  check(await page.evaluate(() => !Findit.db.isStaff('max_member')), 'later accounts are members');
  check(!(await page.isVisible('[data-nav="admin"]')), 'members don’t see the admin panel link');
  await page.goto(B + 'admin.html');
  check(/for moderators and admins/.test(await page.textContent('#admin-root')), 'members who open the admin panel get an explanation');

  /* ------------------------------------------------------------------ reporting */
  console.log('Reporting a comment');
  await as(page, 'max_member', 'post.html?id=float-precision');
  await page.click('#comment-c-fp-2 [data-more]');
  await page.waitForSelector('#popup-menu');
  check(await page.getAttribute('#comment-c-fp-2 [data-more]', 'aria-expanded') === 'true', 'the ⋯ button says the menu is open');
  const memberItems = await page.$$eval('#popup-menu [role="menuitem"]', (b) => b.map((x) => x.textContent.trim()));
  check(memberItems.some((t) => /^Report/.test(t)) && memberItems.some((t) => /^Block @byte_bard/.test(t)), 'members see Report and Block', memberItems);
  check(!memberItems.some((t) => /Remove|Moderate/.test(t)), 'but no staff tools', memberItems);
  await page.keyboard.press('ArrowDown');
  check(await page.evaluate(() => document.activeElement.getAttribute('role')) === 'menuitem', 'arrow keys move through the menu');
  await menuItem(page, 'Report');
  await page.waitForSelector('.report-dialog[open]');
  await page.click('#report-form [type="submit"]');
  check(/Choose/.test(await page.textContent('#report-reason-error')), 'sending without a reason explains what’s missing');
  await page.check('input[name="report-reason"][value="other"]');
  await page.click('#report-form [type="submit"]');
  check(await page.getAttribute('#report-details', 'aria-invalid') === 'true', '“Other” needs details');
  await page.fill('#report-details', '<img src=x onerror="window.__xss=1"> copied answer');
  await page.click('#report-form [type="submit"]');
  await page.waitForSelector('#report-done:not([hidden])');
  check(await page.evaluate(() => document.activeElement.id) === 'report-done-title', 'focus moves to the confirmation');
  check(/Block @byte_bard/.test(await page.textContent('[data-report-block]')), 'the confirmation offers to block the author');
  await page.click('#report-done [data-close]:has-text("Done")');
  const dup = await page.evaluate(() => Findit.db.report({ kind: 'c', id: 'c-fp-2', reason: 'spam' }));
  check(!dup.ok && /already reported/.test(dup.error), 'reporting the same thing twice is refused', dup);
  const own = await page.evaluate(async () => {
    const p = Findit.db.createPost({ title: 'My own question about loops in C', body: 'Why does my for loop never stop running? I tried changing the condition.', category: 'help', languages: ['c'], tags: ['loops'] });
    return Findit.db.report({ kind: 'p', id: p.id, reason: 'spam' });
  });
  check(!own.ok, 'you can’t report your own post', own);

  /* ------------------------------------------------------------------ contact form */
  console.log('Contact form and FAQ');
  await page.goto(B + 'help.html');
  await page.fill('#faq-filter', 'password');
  await page.waitForTimeout(250);
  const faq = await page.evaluate(() => ({
    shown: [...document.querySelectorAll('.faq-item')].filter((d) => !d.hidden).length,
    all: document.querySelectorAll('.faq-item').length,
    open: [...document.querySelectorAll('.faq-item')].filter((d) => !d.hidden && d.open).length,
  }));
  check(faq.shown > 0 && faq.shown < faq.all && faq.open === faq.shown, 'FAQ search filters and opens the matches', faq);
  await page.fill('#faq-filter', 'zzqqxx');
  await page.waitForTimeout(250);
  check(await page.isVisible('#faq-empty'), 'no matches shows a message');
  await page.fill('#faq-filter', '');
  await page.waitForTimeout(250);
  check(await page.evaluate(() => [...document.querySelectorAll('.faq-item')].every((d) => !d.hidden && !d.open)), 'clearing the search shows everything again, closed');
  check(/Sending as/.test(await page.textContent('#contact-root')), 'logged-in members send as themselves');
  await page.click('#contact-form [type="submit"]');
  check(await page.evaluate(() => document.activeElement.id) === 'ct-topic', 'errors focus the first problem');
  check(await page.getAttribute('#ct-body', 'aria-invalid') === 'true', 'an empty message is flagged');
  check(/Write your message/.test(await page.textContent('#ct-body-error')), 'with a message under the field (jQuery Validation Plugin)', await page.textContent('#ct-body-error'));
  await page.fill('#ct-body', 'Too short');
  await page.waitForTimeout(50);
  check(/at least 10 characters/.test(await page.textContent('#ct-body-error')), 'the message updates as you type', await page.textContent('#ct-body-error'));
  await page.selectOption('#ct-topic', 'appeal');
  await page.fill('#ct-body', 'Hello <b>team</b>, I’d like to appeal a decision on my post.');
  await page.click('#contact-form [type="submit"]');
  await page.waitForSelector('.contact-sent');
  check(await page.isVisible('#your-messages'), 'the message appears under “Your messages”');

  /* ------------------------------------------------------------------ blocking & privacy */
  console.log('Blocking and saved-posts privacy');
  await page.goto(B + 'user.html?u=byte_bard');
  await page.click('[data-block]');
  await page.waitForSelector('dialog[open] [data-confirm]');
  await page.click('dialog[open] [data-confirm]');
  await page.waitForSelector('.blocked-notice');
  check(await page.evaluate(() => Findit.db.isBlocked('byte_bard')), 'blocking from the profile works');
  await page.goto(B + 'post.html?id=float-precision');
  check(await page.isVisible('#comment-c-fp-2 .blocked-note'), 'their comments are hidden behind a note');
  await page.click('#comment-c-fp-2 [data-act="show-blocked"]');
  check(!(await page.$('#comment-c-fp-2 .blocked-note')), '“Show it” reveals the comment');
  await page.goto(B + 'index.html');
  const feedAuthors = await page.$$eval('.post-card .author-link', (a) => a.map((x) => x.textContent.trim()));
  check(!feedAuthors.includes('byte_bard'), 'their posts leave the feed', feedAuthors);
  check(/hidden from members you blocked/.test(await page.textContent('#feed-summary')), 'and the feed says some posts are hidden');
  await page.goto(B + 'settings.html#blocked');
  check(await page.isVisible('[data-unblock="byte_bard"]'), 'Settings lists the blocked member');
  await page.click('[data-unblock="byte_bard"]');
  check(await page.evaluate(() => !Findit.db.isBlocked('byte_bard')), 'and can unblock them');

  await page.evaluate(() => { Findit.db.toggleSave('float-precision'); });
  check(await page.evaluate(() => !Findit.db.savedPublic('max_member')), 'saved posts are private by default');
  await page.check('input[name="saved-privacy"][value="public"]');
  check(await page.evaluate(() => Findit.db.savedPublic('max_member')), 'Settings makes them public');

  /* ------------------------------------------------------------------ admin: reports */
  console.log('Admin panel: reports, removing content, notifying reporters');
  await as(page, 'ada_admin', 'admin.html');
  await page.waitForSelector('.report-card');
  check(/^2\b/.test(await page.textContent('[data-nav="admin"] .nav-count')), 'the sidebar counts 1 report + 1 unread message', await page.textContent('[data-nav="admin"] .nav-count'));
  check(await page.evaluate(() => window.__xss === undefined) && /&lt;img|<img src=x/.test(await page.textContent('.reporter-note')), 'report details are shown as text, never run', await page.textContent('.reporter-note'));
  check(await page.$('.reporter-note img') === null, 'no HTML from the report gets in');
  await page.click('.report-card [data-act="remove"]');
  await page.waitForSelector('.remove-dialog[open]');
  await page.selectOption('#remove-reason', 'cheating');
  await page.fill('#remove-note', 'Please write your own answers.');
  await page.click('#remove-submit');
  await page.waitForSelector('.remove-dialog', { state: 'hidden' });
  await page.waitForTimeout(150);
  check(/No reports waiting/.test(await page.textContent('#admin-panel')), 'removing resolves the report');
  check(await page.evaluate(() => !!Findit.db.removal('c', 'c-fp-2')), 'the comment is removed');
  check(await page.evaluate(() => !Findit.db.allComments().some((c) => c.id === 'c-fp-2')), 'and hidden from everyone (it had no replies)');
  check(await page.evaluate(() => Findit.db.notifications('max_member').some((n) => n.type === 'report-update')), 'the reporter is told');
  await page.click('[data-act="view"][data-key="closed"]');
  check(/Removed by @ada_admin/.test(await page.textContent('#admin-panel')), 'reviewed reports say what happened');

  console.log('Staff tools on posts: best answer, pin');
  await page.goto(B + 'post.html?id=lis-tle');
  await page.click('#comment-c-lis-4 [data-more]');
  const staffItems = await page.$$eval('#popup-menu [role="menuitem"]', (b) => b.map((x) => x.textContent.trim()));
  check(staffItems.includes('Mark as best answer') && staffItems.some((t) => /^Remove/.test(t)), 'staff get best answer and remove in the menu', staffItems);
  await menuItem(page, 'Mark as best answer');
  await page.waitForTimeout(200);
  const acc = await page.evaluate(() => { const p = Findit.db.post('lis-tle'); return { id: p.acceptedId, by: p.acceptedBy }; });
  check(acc.id === 'c-lis-4' && acc.by === 'ada_admin', 'a moderator can pick the best answer on someone else’s question', acc);
  check(/picked by a moderator/.test(await page.textContent('#comment-c-lis-4')), 'and the label says a moderator picked it');
  await page.click('#more-tools [data-more]');
  await menuItem(page, 'Pin to the home page');
  await page.waitForTimeout(150);
  await page.goto(B + 'index.html');
  check(await page.$eval('#post-list > :first-child', (el) => el.classList.contains('pinned-post') && /Pinned/.test(el.textContent)), 'the pinned post leads the feed');

  /* ------------------------------------------------------------------ admin: members & sanctions */
  console.log('Sanctions: suspension blocks taking part, ban blocks logging in');
  await page.goto(B + 'admin.html?tab=members');
  await page.fill('#member-q', 'max');
  await page.waitForTimeout(100);
  check(await page.$$eval('.member-table tbody tr', (r) => r.length) === 1, 'member search filters the table');
  await page.click('[data-act="moderate-user"][data-key="max_member"]');
  await page.waitForSelector('.mod-dialog[open]');
  await page.check('input[name="mod-action"][value="suspension"]');
  check(await page.isVisible('[data-for="suspension"]'), 'choosing a suspension asks how long');
  await page.selectOption('#mod-days', '3');
  await page.click('#mod-submit');
  check(/Choose/.test(await page.textContent('#mod-reason-error')), 'a rule must be chosen');
  await page.selectOption('#mod-reason', 'harassment');
  await page.click('#mod-submit');
  await page.waitForSelector('.mod-dialog', { state: 'hidden' });
  check(await page.evaluate(() => (Findit.db.user('max_member').restriction || {}).type) === 'suspension', 'max is suspended');

  await as(page, 'max_member', 'post.html?id=float-precision');
  check(await page.isVisible('.account-notice'), 'a suspended member sees a notice on every page');
  const before = await page.evaluate(() => Findit.db.post('float-precision').score);
  await page.click('[data-vote-kind="p"][data-vote-id="float-precision"] .vote-btn.up');
  await page.waitForTimeout(200);
  check(await page.evaluate(() => Findit.db.post('float-precision').score) === before, 'votes don’t count while suspended');
  check(/suspended/.test(await page.textContent('.toasts')), 'and a message explains why');
  const blockedPost = await page.evaluate(() => { try { Findit.db.createPost({ title: 'Trying to post while suspended here', body: 'This should not be allowed while suspended at all.', category: 'discussion' }); return false; } catch (e) { return true; } });
  check(blockedPost, 'posting is refused while suspended');

  await as(page, 'ada_admin', 'admin.html?tab=members');
  await page.click('[data-act="lift"][data-key="max_member"]');
  await page.click('dialog[open] [data-confirm]');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => !Findit.db.user('max_member').restriction), 'admins can lift a suspension');

  // Penalty, then ban.
  const pen = await page.evaluate(() => {
    const r0 = Findit.db.reputation('max_member');
    Findit.db.sanction('max_member', { type: 'penalty', points: 10, reason: 'spam' });
    return { r0, r1: Findit.db.reputation('max_member') };
  });
  check(pen.r1 === Math.max(1, pen.r0 - 10), 'a penalty takes reputation away', pen);
  await page.evaluate(() => Findit.db.replyMessage(Findit.db.messages()[0].id, 'We had a look and restored it. Thanks for writing.'));
  check(await page.evaluate(() => Findit.db.notifications('max_member').some((n) => n.type === 'message-reply')), 'replies to messages reach the sender');
  await page.evaluate(() => Findit.db.sanction('max_member', { type: 'ban', reason: 'harassment' }));
  check(await page.evaluate(() => !Findit.auth.accounts().some((u) => u.username === 'max_member')), 'a banned account is signed out of this device');
  const login = await page.evaluate(() => Findit.auth.login('max_member', 'password1'));
  check(!login.ok && /banned/.test(login.error), 'and can’t log in again', login);

  /* ------------------------------------------------------------------ roles */
  console.log('Roles: appointing a moderator');
  await page.goto(B + 'admin.html?tab=members');
  await page.selectOption('#role-mia_mod', 'moderator');
  await page.click('dialog[open] [data-confirm]');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => Findit.db.staffRole('mia_mod')) === 'moderator', 'admins can make someone a moderator');
  await as(page, 'mia_mod', 'admin.html');
  const modTabs = await page.$$eval('[role="tab"]', (t) => t.map((x) => x.dataset.tab));
  check(modTabs.join() === 'reports,members,messages', 'moderators don’t get insights, the log or site settings', modTabs);
  check(await page.evaluate(() => !Findit.db.canModerate('ada_admin')), 'moderators can’t moderate admins');
  check(await page.evaluate(() => !Findit.db.setAnnouncement({ text: 'Hello' }).ok), 'or change site settings');

  /* ------------------------------------------------------------------ admin: insights, log, site */
  console.log('Insights, activity log, announcement');
  await as(page, 'ada_admin', 'admin.html?tab=insights');
  check(await page.$$eval('.col-chart .col', (c) => c.length) === 14, 'the activity chart shows 14 days');
  await page.click('[data-act="range"][data-key="7"]');
  check(await page.$$eval('.col-chart .col', (c) => c.length) === 7, 'the range buttons change it');
  await page.focus('.col-chart');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(50);
  check(/: \d+ posts?, \d+ comments?/.test(await page.textContent('[data-chart-live]')), 'arrow keys read each day aloud', await page.textContent('[data-chart-live]'));
  check(await page.isVisible('.chart-tip'), 'and show the tooltip');
  check(await page.$$eval('.chart-table tbody tr', (r) => r.length) === 7, 'the table view has every day');
  check(await page.$$eval('.kpi', (k) => k.length) >= 5, 'stat tiles show the totals');

  await page.goto(B + 'admin.html?tab=log');
  const log = await page.$$eval('.log-item', (l) => l.map((x) => x.textContent));
  for (const [re, what] of [[/removed a comment/, 'removal'], [/suspended @max_member/, 'suspension'], [/lifted/, 'lift'], [/banned @max_member/, 'ban'], [/made @mia_mod a moderator/, 'role'], [/pinned/, 'pin'], [/best answer/, 'best answer'], [/replied/, 'reply']]) {
    check(log.some((t) => re.test(t)), 'the activity log records the ' + what, log.slice(0, 12));
  }
  await page.selectOption('#log-filter', 'members');
  check(await page.$$eval('.log-item', (l) => l.every((x) => /warned|reputation|suspended|banned|lifted/.test(x.textContent))), 'the log can be filtered');
  await page.click('.log-item [data-act="restore"]').catch(() => {});

  await page.goto(B + 'admin.html?tab=site');
  await page.click('#announce-form [type="submit"]');
  check(await page.getAttribute('#announce-text', 'aria-invalid') === 'true', 'an empty announcement is refused');
  await page.fill('#announce-text', 'Challenge week <script>window.__xss2=1</script> starts Monday.');
  await page.check('input[name="announce-tone"][value="warning"]');
  await page.click('#announce-form [type="submit"]');
  await page.goto(B + 'index.html');
  check(await page.isVisible('.site-banners .announcement.tone-warning'), 'the announcement shows on every page');
  check(await page.evaluate(() => window.__xss2 === undefined), 'announcement text is never run');
  await page.click('[data-dismiss-announcement]');
  await page.reload();
  check(!(await page.isVisible('.site-banners .announcement')), 'dismissing it keeps it away');

  /* ------------------------------------------------------------------ awards */
  console.log('Awards upgrade through tiers');
  await page.goto(B + 'user.html?u=prof_satria');
  const awards = await page.$$eval('.award-card', (c) => c.map((x) => ({ tier: x.dataset.tier, text: x.querySelector('strong').textContent })));
  check(awards.length === 8, 'eight award tracks on a profile', awards);
  check(awards[0].tier !== 'none', 'earned awards come first', awards[0]);
  check(await page.$$eval('.award-row li', (l) => l.length) === awards.filter((a) => a.tier !== 'none').length, 'medals for every earned award next to the name');
  await page.goto(B + 'index.html');
  const tierUp = await page.evaluate(async () => {
    const before = Findit.db.awards('ada_admin').find((a) => a.id === 'writer').tier;
    for (let i = 0; i < 3; i++) Findit.db.createPost({ title: 'Award test post number ' + (i + 1) + ' about arrays', body: 'Writing a few posts to check the writer award upgrades as expected.', category: 'discussion' });
    return { before, after: Findit.db.awards('ada_admin').find((a) => a.id === 'writer').tier };
  });
  check(tierUp.after > tierUp.before, 'writing posts upgrades the Writer award', tierUp);
  await page.waitForSelector('.toast:has-text("New award")', { timeout: 3000 }).catch(() => {});
  check(/New award: Writer \((Silver|Bronze)\)/.test(await page.textContent('.toasts')), 'a toast celebrates the upgrade', await page.textContent('.toasts'));

  await page.screenshot({ path: path.join(OUT, 'moderation-final.png') });
  if (page.errors.filter((e) => !/favicon|pyodide/i.test(e)).length) {
    check(false, 'no console errors', page.errors);
  }
  await browser.close();
  srv.close();
  console.log(failures ? failures + ' FAILED' : 'all passed');
  if (failures) process.exitCode = 1;
})();
