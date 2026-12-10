// Notifications, account switching, profile picture + banner, Markdown editor keys,
// preview clicks, the auth dialog animation, the search sort menu and the sandbox.
const path = require('path');
const sharp = require('sharp');
const { OUT, serve, launch, newPage } = require('./lib');

let failures = 0;
function check(cond, msg, extra) {
  if (!cond) failures++;
  console.log((cond ? '  ok  ' : '  XX  ') + msg + (extra !== undefined && !cond ? '  → ' + JSON.stringify(extra).slice(0, 600) : ''));
}

const B = 'http://localhost:8790/';

async function signup(page, name) {
  await page.click('.auth-tabs [data-auth-view="signup"]');
  await page.waitForTimeout(350);
  await page.fill('#su-username', name);
  await page.fill('#su-email', name + '@example.com');
  await page.fill('#su-pw', 'password1');
  await page.fill('#su-pw2', 'password1');
  await page.click('form[data-view="signup"] button[type="submit"]');
  await page.waitForFunction((n) => document.documentElement.dataset.auth === 'in' && Findit.auth.current() && Findit.auth.current().username === n, name);
  await page.waitForTimeout(200);
}

async function openMenu(page) {
  if ((await page.getAttribute('.user-menu-btn', 'aria-expanded')) !== 'true') await page.click('.user-menu-btn');
  await page.waitForSelector('#user-menu:not([hidden])');
}

(async () => {
  const srv = await serve();
  const browser = await launch();
  const page = await newPage(browser, { permissions: ['clipboard-read', 'clipboard-write'] });

  /* ------------------------------------------------------------------ auth dialog */
  console.log('Auth dialog: sliding tabs, animated height, readable icons');
  await page.goto(B + 'index.html');
  await page.click('[data-auth-open="login"]');
  await page.waitForSelector('dialog.auth-dialog[open]');
  await page.waitForTimeout(300);
  const h0 = await page.$eval('dialog.auth-dialog', (d) => d.getBoundingClientRect().height);
  await page.click('.auth-tabs [data-auth-view="signup"]');
  const heights = [];
  for (let i = 0; i < 8; i++) {
    heights.push(await page.$eval('dialog.auth-dialog', (d) => Math.round(d.getBoundingClientRect().height)));
    await page.waitForTimeout(35);
  }
  await page.waitForTimeout(300);
  const h1 = await page.$eval('dialog.auth-dialog', (d) => d.getBoundingClientRect().height);
  const between = heights.filter((h) => h > h0 + 2 && h < h1 - 2).length;
  check(h1 > h0 + 40, 'signup view is taller than login', [h0, h1]);
  check(between > 0, 'height animates through values in between', { h0, h1, heights });
  check(await page.isVisible('form[data-view="signup"]') && !(await page.isVisible('form[data-view="login"]')), 'signup form shown after the switch');
  const thumb = await page.evaluate(() => {
    const t = document.querySelector('.auth-tabs .seg-thumb, .auth-tabs [class*="thumb"]');
    const sel = document.querySelector('.auth-tabs [data-auth-view="signup"]');
    if (!t) return null;
    const a = t.getBoundingClientRect(), b = sel.getBoundingClientRect();
    return Math.abs(a.left - b.left) < 3 && Math.abs(a.width - b.width) < 3;
  });
  check(thumb === true, 'tab highlight slides under the selected tab', thumb);
  const roleIcons = await page.$$eval('dialog.auth-dialog .role-option .i', (els) => els.map((e) => {
    const cs = getComputedStyle(e);
    return { w: e.getBoundingClientRect().width, bg: cs.backgroundColor, mask: cs.maskImage || cs.webkitMaskImage };
  }));
  check(roleIcons.length === 3 && roleIcons.every((r) => r.w >= 14 && r.bg !== 'rgba(0, 0, 0, 0)' && r.mask && r.mask !== 'none'), 'role icons on the signup form are drawn', roleIcons);
  await page.screenshot({ path: path.join(OUT, 'new-auth-signup.png') });
  await page.click('.auth-tabs [data-auth-view="login"]');
  await page.waitForTimeout(400);
  check(await page.isVisible('form[data-view="login"]'), 'back to login');
  await page.keyboard.press('Escape');

  /* ------------------------------------------------------------------ search sort */
  console.log('Search: sort menu instead of Latest/Top/Hot');
  await page.fill('#search-input', 'python');
  await page.waitForTimeout(450);
  check(await page.isVisible('#search-sort') && !(await page.isVisible('#feed-sort')), 'sort menu replaces the tabs');
  await page.selectOption('#search-sort', 'top');
  await page.waitForTimeout(200);
  check(page.url().includes('sort=top'), 'sort is in the URL', page.url());
  const scores = await page.$$eval('.post-card .vote-score, .post-card [data-score]', (els) => els.map((e) => parseInt(e.textContent.replace(/[^0-9-]/g, ''), 10)).filter((n) => !isNaN(n)));
  check(scores.length > 1 && scores.every((s, i) => i === 0 || scores[i - 1] >= s), 'results ordered by score', scores);
  check(/Most upvoted/.test(await page.textContent('#feed-sub')), 'subtitle explains the order', await page.textContent('#feed-sub'));
  await page.fill('#search-input', '');
  await page.waitForTimeout(450);
  check(await page.isVisible('#feed-sort') && !(await page.isVisible('#search-sort')), 'tabs come back without a search');

  /* ------------------------------------------------------------------ accounts + notifications */
  console.log('Accounts and notifications');
  await page.goto(B + 'index.html');
  await page.click('[data-auth-open="signup"]');
  await signup(page, 'alice');
  check(await page.isVisible('.notif-btn'), 'bell shown when logged in');
  check(await page.textContent('.notif-count') === '1', 'welcome notification counted', await page.textContent('.notif-count'));
  const postId = await page.evaluate(() => {
    const r = Findit.db.createPost({ title: 'Alice asks about recursion depth in Python', body: 'Why does Python stop at about 1000 recursive calls? I thought recursion was unlimited.', category: 'help', languages: ['python'], tags: ['recursion'] });
    return (r && (r.id || (r.post && r.post.id))) || Findit.db.posts().find((p) => p.author === 'alice').id;
  });
  check(!!postId, 'alice has a post', postId);

  await openMenu(page);
  await page.click('[data-action="add-account"]');
  await page.waitForSelector('dialog.auth-dialog[open]');
  await signup(page, 'bob');
  await openMenu(page);
  check(await page.isVisible('[data-switch="alice"]'), 'alice listed under other accounts');
  await page.keyboard.press('Escape');

  await page.goto(B + 'post.html?id=' + postId);
  await page.fill('#composer-slot textarea', 'It is a safety limit. See `sys.getrecursionlimit()`.');
  await page.click('#composer-slot button[type="submit"]');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => Findit.db.unreadCount('alice')) === 2, 'alice gets a notification for the comment', await page.evaluate(() => Findit.db.unreadCount('alice')));
  check(await page.textContent('.notif-count') === '1', 'bob sees only his own count (welcome)');

  await openMenu(page);
  const badge = await page.textContent('[data-switch="alice"] .menu-badge').catch(() => '');
  check(/^2/.test(badge), 'switcher shows alice has 2 unread', badge);
  await page.click('[data-switch="alice"]');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => Findit.auth.current().username) === 'alice', 'switched to alice without a password');
  check(await page.textContent('.notif-count') === '2', 'bell shows 2', await page.textContent('.notif-count'));
  await page.click('.notif-btn');
  await page.waitForSelector('#notif-panel:not([hidden])');
  check(await page.evaluate(() => document.activeElement.id) === 'notif-title', 'focus moves into the panel');
  const first = await page.textContent('#notif-panel .notif-item');
  check(/@bob commented on your post/.test(first), 'newest notification describes the comment', first);
  await page.screenshot({ path: path.join(OUT, 'new-notifications.png') });
  await page.keyboard.press('Escape');
  check(await page.isHidden('#notif-panel') && await page.evaluate(() => document.activeElement.classList.contains('notif-btn')), 'Escape closes and returns focus');
  await page.click('.notif-btn');
  await page.click('#notif-panel .notif-item');
  await page.waitForTimeout(500);
  check(/#comment-/.test(page.url()), 'notification jumps to the comment', page.url());
  check(await page.evaluate(() => Findit.db.unreadCount()) === 1, 'opened notification marked read');
  await page.click('.notif-btn');
  await page.click('[data-notif-read-all]');
  await page.waitForTimeout(150);
  check(await page.isHidden('.notif-count'), 'mark all read clears the badge');
  await page.keyboard.press('Escape');

  console.log('Cross-tab notification');
  const page2 = await page.context().newPage();
  page2.errors = [];
  page2.on('pageerror', (e) => page2.errors.push(e.message));
  await page2.goto(B + 'index.html');
  await page.evaluate((id) => {
    // Simulate bob replying from another device-less tab: write as bob, then restore alice.
    Findit.auth.switchTo('bob');
    Findit.db.addComment({ postId: id, parentId: null, body: 'Also: deep recursion is usually a sign to use a loop.' });
    Findit.auth.switchTo('alice');
  }, postId);
  await page2.waitForTimeout(500);
  check(await page2.textContent('.notif-count') === '1', 'other open tab updates its bell', await page2.textContent('.notif-count').catch(() => null));
  await page2.close();

  console.log('Log out of one account, then all');
  await openMenu(page);
  await page.click('[data-action="logout"]');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => Findit.auth.current() && Findit.auth.current().username) === 'bob', 'logging out of alice falls back to bob');
  await openMenu(page);
  check(await page.isVisible('[data-switch="alice"]') === false, 'alice no longer listed after logging out');
  await page.keyboard.press('Escape');

  /* ------------------------------------------------------------------ profile media */
  console.log('Profile picture and banner');
  await page.goto(B + 'user.html');
  await page.waitForSelector('.profile-banner');
  check(await page.getAttribute('.profile-banner', 'data-banner') === 'auto', 'default banner uses the member colour');
  const mask = await page.$eval('.profile-banner', (b) => getComputedStyle(b).maskImage || getComputedStyle(b).webkitMaskImage);
  check(/gradient/.test(mask), 'banner fades out (mask gradient)', mask);
  const tabs = await page.$eval('.tab-bar', (t) => ({ sh: t.scrollHeight, ch: t.clientHeight, oy: getComputedStyle(t).overflowY }));
  check(tabs.sh <= tabs.ch + 1 || tabs.oy === 'hidden', 'profile tabs do not scroll vertically', tabs);
  await page.click('[data-edit-profile]');
  const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 210, g: 90, b: 40 } } }).png().toBuffer();
  await page.setInputFiles('#pf-avatar', { name: 'me.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('#pf-avatar-preview .avatar.has-img img');
  check(true, 'picture preview appears');
  await page.check('input[name="pf-banner"][value="aurora"]', { force: true });
  await page.waitForTimeout(100);
  check(await page.getAttribute('.profile-banner', 'data-banner') === 'aurora', 'banner preset previews immediately');
  await page.click('#profile-form button[type="submit"]');
  await page.waitForTimeout(300);
  check(await page.isVisible('.profile-avatar .avatar.has-img img'), 'saved picture shows on the profile');
  check(await page.isVisible('.user-menu-btn .avatar.has-img img'), 'saved picture shows in the header');
  check(await page.getAttribute('.profile-banner', 'data-banner') === 'aurora', 'banner preset saved');
  await page.reload();
  await page.waitForSelector('.profile-banner');
  check(await page.getAttribute('.profile-banner', 'data-banner') === 'aurora' && await page.isVisible('.profile-avatar img'), 'survives reload');
  await page.click('[data-edit-profile]');
  const wide = await sharp({ create: { width: 1800, height: 600, channels: 3, background: { r: 30, g: 120, b: 200 } } }).jpeg().toBuffer();
  await page.setInputFiles('#pf-banner', { name: 'banner.jpg', mimeType: 'image/jpeg', buffer: wide });
  await page.waitForSelector('.profile-banner[data-banner="custom"] img');
  await page.click('#profile-form button[type="submit"]');
  await page.waitForTimeout(300);
  check(await page.isVisible('.profile-banner[data-banner="custom"] img'), 'uploaded banner saved');
  await page.setInputFiles('#pf-avatar', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') }).catch(() => {});
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, 'new-profile.png'), fullPage: false });

  /* ------------------------------------------------------------------ editor indent + preview */
  console.log('Post editor: Tab indents, preview clicks');
  await page.goto(B + 'submit.html?cat=help');
  await page.waitForSelector('#f-body');
  await page.click('#f-body');
  await page.keyboard.type('- first');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('nested');
  let v = await page.inputValue('#f-body');
  check(v === '- first\n  - nested', 'Enter continues the list, Tab indents it', v);
  await page.keyboard.press('Shift+Tab');
  v = await page.inputValue('#f-body');
  check(v === '- first\n- nested', 'Shift+Tab outdents', v);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  check(await page.evaluate(() => document.activeElement.id) !== 'f-body', 'Esc then Tab leaves the box');
  await page.fill('#f-body', 'Code:\n\n```python\nprint("hi")\n```');
  const langBefore = await page.$$eval('#lang-options [aria-pressed="true"]', (b) => b.map((x) => x.dataset.lang));
  await page.click('[data-view="preview"]');
  await page.click('#md-preview .code-block pre');
  await page.click('#md-preview .code-block .code-lang');
  await page.click('#md-preview .code-block');
  const langAfter = await page.$$eval('#lang-options [aria-pressed="true"]', (b) => b.map((x) => x.dataset.lang));
  check(JSON.stringify(langBefore) === JSON.stringify(langAfter), 'clicking a code block in the preview leaves the language chips alone', { langBefore, langAfter });
  check(await page.isVisible('#md-preview .code-block [data-code-action="sandbox"]'), 'preview code block offers Sandbox');

  /* ------------------------------------------------------------------ sandbox */
  console.log('Sandbox');
  await page.goto(B + 'sandbox.html');
  await page.waitForSelector('#sb-editor textarea');
  check(await page.getAttribute('[data-nav="sandbox"] .nav-link', 'aria-current') === 'page', 'nav marks the sandbox as current');
  await page.click('[data-sb-lang="javascript"]');
  await page.evaluate(() => { const ta = document.querySelector('#sb-editor textarea'); ta.value = 'const n = Number(prompt("n?"));\nconsole.log("double:", n * 2);'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.fill('#sb-input', '21');
  await page.click('[data-sb="run"]');
  await page.waitForFunction(() => /double: 42/.test(document.querySelector('#sb-output-body').textContent), null, { timeout: 10000 }).catch(() => {});
  check(/double: 42/.test(await page.textContent('#sb-output-body')), 'JS reads input with prompt()', await page.textContent('#sb-output-body'));
  check(/Finished/.test(await page.textContent('#sb-status')), 'status says finished', await page.textContent('#sb-status'));

  await page.click('[data-sb-lang="python"]');
  await page.evaluate(() => { const ta = document.querySelector('#sb-editor textarea'); ta.value = 'name = input("Name? ")\nprint(f"Hi {name}!")\nprint(input())'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.fill('#sb-input', 'Ada');
  await page.click('[data-sb="run"]');
  await page.waitForFunction(() => /EOFError|Hi Ada/.test(document.querySelector('#sb-output-body').textContent) && /Error|Finished/.test(document.querySelector('#sb-status').textContent), null, { timeout: 90000 }).catch(() => {});
  const pyOut = await page.textContent('#sb-output-body');
  check(/Name\? Ada/.test(pyOut) && /Hi Ada!/.test(pyOut), 'Python input() reads the Input box (and echoes)', pyOut);
  check(/ran out of lines/.test(pyOut), 'running out of input explains itself', pyOut);
  await page.reload();
  await page.waitForSelector('#sb-editor textarea');
  check((await page.inputValue('#sb-editor textarea')).includes('Hi {name}'), 'code is saved across reloads');
  check(await page.inputValue('#sb-input') === 'Ada', 'input is saved too');

  await page.click('[data-sb="share"]');
  await page.waitForTimeout(200);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  check(/sandbox\.html#lang=python&code=/.test(link), 'Copy link puts the code in the link', link);
  const page3 = await newPage(browser);
  await page3.goto(B + 'sandbox.html');
  await page3.waitForSelector('#sb-editor textarea');
  await page3.evaluate(() => { const ta = document.querySelector('#sb-editor textarea'); ta.value = 'print("my own work")'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
  await page3.waitForTimeout(500);
  await page3.goto(link);
  await page3.waitForTimeout(300);
  check((await page3.inputValue('#sb-editor textarea')).includes('Hi {name}'), 'opening the link loads the shared code');
  check(await page3.isVisible('#sb-notice [data-sb="restore"]'), 'offers to bring back the code you had');
  check(!page3.url().includes('#'), 'hash removed so a reload keeps your edits', page3.url());
  await page3.click('#sb-notice [data-sb="restore"]');
  check((await page3.inputValue('#sb-editor textarea')) === 'print("my own work")', 'restore brings it back');
  await page3.context().close();

  await page.click('[data-sb="ask"]');
  await page.waitForURL(/submit\.html/);
  await page.waitForSelector('#f-body');
  await page.waitForTimeout(200);
  const body = await page.inputValue('#f-body');
  check(/```python\n[\s\S]*Hi \{name\}[\s\S]*```/.test(body) && /Input I used/.test(body), '"Ask about this code" starts a post with the code', body);
  check(await page.$eval('#lang-options [data-lang="python"]', (b) => b.getAttribute('aria-pressed')) === 'true', 'Python language preselected');
  check(await page.$eval('input[name="category"][value="help"]', (i) => i.checked).catch(() => null) !== false, 'Help Needed category', null);

  console.log('Open in sandbox from a post');
  await page.goto(B + 'post.html?id=mutable-default');
  await page.waitForSelector('.code-block [data-code-action="sandbox"]');
  await page.click('.code-block [data-code-action="sandbox"]');
  await page.waitForURL(/sandbox\.html/);
  await page.waitForSelector('#sb-editor textarea');
  check((await page.inputValue('#sb-editor textarea')).startsWith('def add_student(name, roster=[])'), 'sandbox opens with the post’s code');
  check(await page.$eval('[data-sb-lang="python"]', (b) => b.getAttribute('aria-pressed')) === 'true', 'in the right language');
  await page.screenshot({ path: path.join(OUT, 'new-sandbox-from-post.png') });

  console.log(page.errors.length ? page.errors.join('\n') : 'no console errors');
  if (page.errors.length) failures++;
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  if (failures) process.exitCode = 1;
  await browser.close();
  srv.close();
})();
