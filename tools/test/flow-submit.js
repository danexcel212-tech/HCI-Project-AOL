// Create / edit posts, challenge authoring, profile, and XSS hardening.
const path = require('path');
const { OUT, serve, launch, newPage } = require('./lib');

let failures = 0;
function check(cond, msg, extra) {
  if (!cond) failures++;
  console.log((cond ? '  ok  ' : '  XX  ') + msg + (extra !== undefined && !cond ? '  → ' + JSON.stringify(extra).slice(0, 600) : ''));
}

(async () => {
  const srv = await serve();
  const browser = await launch();
  const page = await newPage(browser);
  let dialogs = 0;
  page.on('dialog', (d) => { dialogs++; d.dismiss(); });
  const B = 'http://localhost:8790/';

  console.log('Validation');
  await page.goto(B + 'submit.html');
  check(await page.isVisible('#login-notice'), 'logged-out notice shown');
  await page.click('#publish-btn');
  check(await page.isVisible('#form-errors'), 'error summary shown');
  check(/3 things need fixing/.test(await page.textContent('#form-errors')), 'summary counts problems', await page.textContent('#form-errors'));
  check(await page.evaluate(() => document.activeElement.name === 'category'), 'focus on first problem (category)');
  await page.screenshot({ path: path.join(OUT, 'flow-submit-errors.png') });
  await page.check('input[name="category"][value="idea"]');
  await page.waitForTimeout(400);
  check(/2 things need fixing/.test(await page.textContent('#form-errors')), 'summary updates live as problems are fixed', await page.textContent('#form-errors'));
  check((await page.textContent('#cat-error')).trim() === '', 'category error cleared');
  check(await page.evaluate(() => document.activeElement.name === 'category'), 'live update does not steal focus');
  await page.check('input[name="category"][value="idea"]');
  await page.waitForTimeout(400);
  check(/2 things need fixing/.test(await page.textContent('#form-errors')), 'summary updates live as problems are fixed', await page.textContent('#form-errors'));
  check((await page.textContent('#cat-error')).trim() === '', 'category error cleared');
  check(await page.evaluate(() => document.activeElement.name === 'category'), 'live update does not steal focus');

  console.log('Category changes the form');
  await page.check('input[name="category"][value="help"]');
  check(/Why does my binary search/.test(await page.getAttribute('#f-title', 'placeholder')), 'title placeholder from category example');
  check(await page.textContent('#publish-btn') === 'Post your question', 'button label adapts');
  check(/Tips for a great help needed post/i.test(await page.textContent('#submit-aside')), 'tips adapt');

  console.log('Similar posts');
  await page.fill('#f-title', 'binary search loop forever');
  await page.waitForTimeout(500);
  check(await page.isVisible('#similar'), 'similar posts suggested', await page.textContent('#similar').catch(() => ''));
  await page.fill('#f-title', 'IndexError in my pair sums loop');
  await page.waitForTimeout(500);
  check(await page.isVisible('#similar') && /IndexError/.test(await page.textContent('#similar')), 'finds the pair sums post', await page.textContent('#similar').catch(() => ''));

  console.log('Toolbar, languages, tags');
  await page.fill('#f-body', 'Here is my code');
  await page.click('#f-body');
  await page.keyboard.press('End');
  await page.click('[data-md="block"]');
  check((await page.inputValue('#f-body')).includes('~~~python\nyour code here\n~~~'), 'code block inserted', await page.inputValue('#f-body'));
  await page.keyboard.type('print(1)');
  await page.click('[data-view="preview"]');
  check(await page.isVisible('#md-preview .code-block'), 'preview renders a code block');
  await page.click('[data-view="write"]');
  for (const l of ['python', 'javascript', 'c', 'cpp', 'java']) await page.click('#lang-options [data-lang="' + l + '"]');
  await page.click('#lang-options [data-lang="go"]');
  check(/up to 5/.test(await page.textContent('#lang-error')), 'max 5 languages enforced');
  await page.click('#lang-options [data-lang="java"]');
  await page.fill('#f-tag', 'Recursion');
  await page.press('#f-tag', 'Enter');
  await page.fill('#f-tag', 'big o, stack overflow,');
  await page.waitForTimeout(50);
  const tagTexts = await page.$$eval('#tag-chips .chip', (c) => c.map((x) => x.textContent));
  check(JSON.stringify(tagTexts) === JSON.stringify(['#recursion', '#big-o', '#stack-overflow']), 'tags normalised and split', tagTexts);
  await page.focus('#f-tag');
  await page.keyboard.press('Backspace');
  check((await page.$$eval('#tag-chips .chip', (c) => c.length)) === 2, 'Backspace removes last tag');

  console.log('Draft survives reload');
  await page.waitForTimeout(700);
  await page.reload();
  check(await page.inputValue('#f-title') === 'IndexError in my pair sums loop', 'title restored');
  check(await page.isVisible('#draft-notice'), 'restored-draft notice');
  check((await page.$$eval('#lang-options [aria-pressed="true"]', (b) => b.length)) === 4, 'languages restored');

  console.log('Publish while logged out → sign up → post created');
  await page.click('#publish-btn');
  await page.waitForTimeout(150);
  check(await page.isVisible('dialog.auth-dialog'), 'login requested on publish');
  check(/draft is saved/.test(await page.textContent('#auth-reason')), 'reassures draft is saved');
  await page.click('.auth-tabs [data-auth-view="signup"]');
  await page.fill('#su-username', 'bob');
  await page.fill('#su-email', 'bob@example.com');
  await page.fill('#su-pw', 'password1');
  await page.fill('#su-pw2', 'password1');
  await page.click('form[data-view="signup"] button[type="submit"]');
  await page.waitForURL(/post\.html\?id=p-/, { timeout: 10000 });
  check(true, 'redirected to the new post');
  check(await page.textContent('h1') === 'IndexError in my pair sums loop', 'post title shown');
  check(await page.isVisible('.toast'), 'flash toast shown', await page.textContent('.toasts').catch(() => ''));
  check(await page.isVisible('#owner-tools a'), 'author sees Edit');
  const draft = await page.evaluate(() => localStorage.getItem('findit.v1.postDraft'));
  check(draft === null, 'draft cleared after publishing', draft);

  console.log('Edit post');
  const postUrl = page.url();
  await page.click('#owner-tools a');
  await page.waitForURL(/submit\.html\?edit=/);
  check(await page.textContent('h1') === 'Edit your post', 'edit mode');
  check(await page.inputValue('#f-title') === 'IndexError in my pair sums loop', 'fields prefilled');
  await page.fill('#f-title', 'IndexError in my pair sums loop (Python)');
  await page.click('#publish-btn');
  await page.waitForURL(/post\.html/);
  check(/\(Python\)/.test(await page.textContent('h1')), 'edit saved');
  check(await page.isVisible('.post-meta .edited'), 'edited marker');

  console.log('Accept an answer on own post');
  await page.fill('#composer-slot textarea', 'Self note: maybe off by one?');
  await page.click('#composer-slot button[type="submit"]');
  await page.waitForTimeout(200);
  check((await page.$$eval('[data-act="accept"]', (b) => b.length)) === 0, 'cannot accept own comment');
  // Another account answers
  await page.click('.user-menu-btn');
  await page.click('[data-action="logout"]');
  await page.click('.auth-out [data-auth-open="signup"]');
  await page.fill('#su-username', 'carol');
  await page.fill('#su-email', 'carol@example.com');
  await page.fill('#su-pw', 'password1');
  await page.fill('#su-pw2', 'password1');
  await page.click('form[data-view="signup"] button[type="submit"]');
  await page.waitForTimeout(800);
  await page.fill('#composer-slot textarea', 'Your loop goes to len(nums) inclusive. Use range(len(nums) - 1).');
  await page.click('#composer-slot button[type="submit"]');
  await page.waitForTimeout(200);
  const own = await page.$$eval('.post-card .vote-btn, .post-full .vote-btn', (b) => b.length);
  await page.click('.user-menu-btn');
  await page.click('[data-action="logout"]');
  await page.click('.auth-out [data-auth-open="login"]');
  await page.fill('#login-id', 'bob');
  await page.fill('#login-pw', 'password1');
  await page.click('form[data-view="login"] button[type="submit"]');
  await page.waitForTimeout(800);
  check((await page.$$eval('[data-act="accept"]', (b) => b.length)) === 1, 'author can accept the other answer');
  await page.click('[data-act="accept"]');
  await page.waitForTimeout(200);
  check(await page.isVisible('.comment.is-accepted .accepted-label'), 'accepted answer marked');
  check(await page.$eval('.post-full .vote-btn.up', (b) => b.getAttribute('aria-disabled')) === 'true', 'own post vote marked disabled');
  await page.click('.post-full .vote-btn.up', { force: true });
  await page.waitForTimeout(150);
  check(/can't vote on your own/.test(await page.textContent('.toasts')), 'cannot vote own post');
  await page.goto(B + 'user.html?u=carol');
  check(/Helper/.test(await page.textContent('.badge-grid')), 'badges render');
  check(await page.$eval('.badge-card:first-child', (b) => !b.classList.contains('locked') && /Helper/.test(b.textContent)), 'carol earned Helper (accepted answer)', await page.$eval('.badge-card:first-child', (b) => b.textContent));
  const rep = await page.$eval('.profile-stats .stat-tile strong', (s) => s.textContent);
  check(rep === '16', 'reputation = 1 + 15 for accepted answer', rep);

  console.log('Profile tabs + edit');
  await page.goto(B + 'user.html');
  check(await page.textContent('h1') === 'bob', 'own profile without ?u=');
  check(await page.$eval('[data-nav="profile"] a', (a) => a.getAttribute('aria-current')) === 'page', 'Your profile nav current');
  await page.click('[data-edit-profile]');
  await page.fill('#pf-bio', 'First-year student <script>alert(1)</script>');
  await page.selectOption('#pf-role', 'developer');
  await page.click('#profile-form button[type="submit"]');
  await page.waitForTimeout(150);
  check((await page.textContent('.profile-bio')).includes('<script>'), 'bio shown as text, not HTML');
  check(/Developer/.test(await page.textContent('.profile-sub')), 'role updated');
  await page.focus('#tab-posts');
  await page.keyboard.press('ArrowRight');
  check(await page.evaluate(() => document.activeElement.id) === 'tab-comments', 'arrow keys move between tabs');
  check(/tab=comments/.test(page.url()), 'tab in URL');

  console.log('Create a challenge with tests + verify');
  await page.goto(B + 'submit.html');
  await page.check('input[name="category"][value="challenge"]');
  check(await page.isVisible('#challenge-card'), 'challenge setup appears');
  await page.fill('#f-title', 'Challenge: Sum of Two Numbers');
  await page.fill('#f-body', 'Return the sum of a and b. Example: add(2, 3) returns 5.');
  await page.fill('#f-fn', 'addNumbers');
  await page.fill('#f-params', 'a, b');
  check(/add_numbers\(a, b\)/.test(await page.textContent('#fn-names')) && /addNumbers\(a, b\)/.test(await page.textContent('#fn-names')), 'both names derived', await page.textContent('#fn-names'));
  const rows = await page.$$('#test-rows .test-row');
  await rows[0].$('.args-input').then((i) => i.fill('2, 3'));
  await rows[0].$('.expected-input').then((i) => i.fill('5'));
  await rows[1].$('.args-input').then((i) => i.fill('-1, 1'));
  await rows[1].$('.expected-input').then((i) => i.fill('0'));
  await rows[2].$('.args-input').then((i) => i.fill("'abc, 2"));
  await rows[2].$('.expected-input').then((i) => i.fill('True'));
  await page.click('#publish-btn');
  check(/Test 3: the arguments aren’t valid/.test(await page.textContent('#tests-error')), 'invalid JSON explained', await page.textContent('#tests-error'));
  check(await page.evaluate(() => document.activeElement.classList.contains('args-input')), 'focus on broken test input');
  await rows[2].$('.args-input').then((i) => i.fill('10'));
  await page.click('#publish-btn');
  check(/Test 3 has 1 argument, but the function takes 2/.test(await page.textContent('#tests-error')), 'argument count mismatch explained', await page.textContent('#tests-error'));
  await rows[2].$('.args-input').then((i) => i.fill('10, 20'));
  await page.waitForTimeout(400);
  check((await page.textContent('#tests-error')).trim() === '', 'test error clears once fixed', await page.textContent('#tests-error'));
  check(await page.isHidden('#form-errors'), 'error summary disappears once everything is fixed', await page.textContent('#form-errors'));
  check(await page.evaluate(() => !document.querySelector('#test-rows [aria-invalid="true"]')), 'no test input still marked invalid');
  await rows[2].$('.expected-input').then((i) => i.fill('31'));
  await page.evaluate(() => {
    const ta = document.querySelector('#verify-editor textarea');
    ta.value = 'function addNumbers(a, b) {\n  return a + b;\n}\n';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('[data-verify-lang="javascript"]');
  check((await page.inputValue('#verify-editor textarea')).startsWith('function addNumbers(a, b)'), 'JS reference starter');
  await page.evaluate(() => {
    const ta = document.querySelector('#verify-editor textarea');
    ta.value = 'function addNumbers(a, b) {\n  return a + b;\n}\n';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('#verify-run');
  await page.waitForSelector('#verify-results .test-summary', { timeout: 10000 });
  check(/2 of 3 tests passed/.test(await page.textContent('#verify-results')), 'verify catches the wrong expected value', await page.textContent('#verify-results .test-summary'));
  await rows[2].$('.expected-input').then((i) => i.fill('30'));
  await page.click('#verify-run');
  await page.waitForSelector('#verify-results .test-summary.pass', { timeout: 10000 });
  check(true, 'all tests pass after fixing');
  await page.screenshot({ path: path.join(OUT, 'flow-submit-challenge.png'), fullPage: true });
  await page.click('#publish-btn');
  await page.waitForURL(/post\.html/);
  check(await page.isVisible('#challenge'), 'challenge panel on new post');
  check((await page.inputValue('#challenge-editor textarea')).startsWith('def add_numbers(a, b):'), 'python starter from authored challenge');
  await page.evaluate(() => {
    const ta = document.querySelector('#challenge-editor textarea');
    ta.value = 'def add_numbers(a, b):\n    return a + b\n';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('[data-ch-lang="javascript"]');
  await page.evaluate(() => {
    const ta = document.querySelector('#challenge-editor textarea');
    ta.value = 'function addNumbers(a, b) { return a + b; }';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('[data-ch="test"]');
  await page.waitForSelector('#challenge-results .test-summary.pass', { timeout: 10000 });
  check(/doesn’t earn reputation/.test(await page.textContent('#challenge-results')), 'own challenge: no reputation');

  console.log('XSS hardening');
  await page.goto(B + 'submit.html');
  await page.check('input[name="category"][value="discussion"]');
  await page.fill('#f-title', '<img src=x onerror=alert(1)> title test');
  await page.fill('#f-body', [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(2)>',
    '[click me](javascript:alert(3))',
    '[data](data:text/html,<script>alert(4)</script>)',
    '![img](javascript:alert(5))',
    '<a href="javascript:alert(6)">raw</a>',
    '[ok link](https://example.com "t\\" onmouseover=alert(7) x=\\"")',
    '~~~python" onmouseover="alert(8)',
    'x',
    '~~~',
    '<iframe src="https://example.com"></iframe>',
    '<svg onload=alert(9)>',
    '| a | b |',
    '|---|---|',
    '| <img src=x onerror=alert(10)> | 2 |',
  ].join('\n\n'));
  await page.fill('#f-tag', '"><img src=x onerror=alert(11)>');
  await page.press('#f-tag', 'Enter');
  await page.click('#publish-btn');
  await page.waitForURL(/post\.html/);
  await page.waitForTimeout(300);
  const xss = await page.evaluate(() => {
    const main = document.querySelector('#main');
    const bad = [];
    main.querySelectorAll('*').forEach((el) => {
      for (const a of el.attributes) {
        if (/^on/i.test(a.name)) bad.push(el.tagName + ' ' + a.name);
        if ((a.name === 'href' || a.name === 'src') && /^\s*(javascript|data|vbscript):/i.test(a.value)) bad.push(el.tagName + ' ' + a.name + '=' + a.value);
      }
      if (['SCRIPT', 'IFRAME', 'SVG', 'OBJECT', 'EMBED'].includes(el.tagName.toUpperCase()) && el.closest('.prose')) bad.push('element ' + el.tagName);
    });
    return { bad, imgs: main.querySelectorAll('.prose img').length, h1: document.querySelector('h1').textContent, tags: Array.from(document.querySelectorAll('.pill-tag')).map((t) => t.textContent) };
  });
  check(xss.bad.length === 0, 'no event handlers / dangerous URLs / elements in rendered post', xss.bad);
  check(xss.imgs === 0, 'no images injected', xss.imgs);
  check(xss.h1.startsWith('<img'), 'title shown literally', xss.h1);
  check(dialogs === 0, 'no alert() ever ran', dialogs);
  await page.fill('#composer-slot textarea', '<img src=x onerror=alert(12)> [x](javascript:alert(13))');
  await page.click('#composer-slot button[type="submit"]');
  await page.waitForTimeout(300);
  await page.goto(B + 'index.html');
  await page.waitForTimeout(200);
  const feedBad = await page.evaluate(() => Array.from(document.querySelectorAll('#post-list *')).filter((el) => Array.from(el.attributes).some((a) => /^on/i.test(a.name))).length);
  check(feedBad === 0 && dialogs === 0, 'feed safe too');
  await page.screenshot({ path: path.join(OUT, 'flow-xss-feed.png') });

  console.log(page.errors.length ? 'CONSOLE:\n' + page.errors.join('\n') : 'no console errors');
  await browser.close();
  srv.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  if (failures) process.exitCode = 1;
})();
