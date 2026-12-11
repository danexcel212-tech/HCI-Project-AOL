// Post page flows: comments, save, code blocks, challenges.
const path = require('path');
const { OUT, serve, launch, newPage } = require('./lib');

let failures = 0;
function check(cond, msg, extra) {
  if (!cond) failures++;
  console.log((cond ? '  ok  ' : '  XX  ') + msg + (extra !== undefined && !cond ? '  → ' + JSON.stringify(extra).slice(0, 600) : ''));
}

async function signup(page, name) {
  await page.click('.auth-tabs [data-auth-view="signup"]');
  await page.fill('#su-username', name);
  await page.fill('#su-email', name + '@example.com');
  await page.fill('#su-pw', 'password1');
  await page.fill('#su-pw2', 'password1');
  await page.click('form[data-view="signup"] button[type="submit"]');
  await page.waitForFunction(() => document.documentElement.dataset.auth === 'in');
  await page.waitForTimeout(150);
}

async function setCode(page, code) {
  await page.evaluate((c) => {
    const ta = document.querySelector('#challenge-editor textarea');
    ta.value = c;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }, code);
}

(async () => {
  const srv = await serve();
  const browser = await launch();
  const page = await newPage(browser);
  const B = 'http://localhost:8790/';

  console.log('Comment while logged out → login → comment posted');
  await page.goto(B + 'post.html?id=recursion-return');
  check(await page.textContent('#jump-comments') === 'Comments' || /comment/.test(await page.textContent('#jump-comments')), 'comment count label shows', await page.textContent('#jump-comments'));
  await page.fill('#composer-slot textarea', 'Each call gets its **own stack frame**:\n\n~~~python\nprint("hi")\n~~~');
  await page.waitForTimeout(500);
  await page.reload();
  check((await page.inputValue('#composer-slot textarea')).includes('own stack frame'), 'comment draft survives reload');
  await page.click('#composer-slot [data-composer-act="preview"]');
  check(await page.isVisible('#composer-slot .composer-preview strong'), 'preview renders markdown');
  await page.click('#composer-slot [data-composer-act="preview"]');
  await page.click('#composer-slot button[type="submit"]');
  await page.waitForTimeout(150);
  check(await page.isVisible('dialog.auth-dialog'), 'login requested');
  await signup(page, 'alice');
  await page.waitForTimeout(300);
  const mine = await page.$$eval('.comment', (cs) => cs.filter((c) => c.querySelector('.author-link') && c.querySelector('.author-link').textContent === 'alice').length);
  check(mine === 1, 'comment posted after signup', mine);
  check(await page.inputValue('#composer-slot textarea') === '', 'composer cleared');
  check(await page.evaluate(() => document.activeElement.classList.contains('comment')), 'focus moved to the new comment');
  check(/1 comment/.test(await page.textContent('#jump-comments')), 'count updated', await page.textContent('#jump-comments'));
  const codeRunnable = await page.$$eval('.comment .code-block[data-runnable="python"]', (b) => b.length);
  check(codeRunnable === 1, 'python block in comment is runnable');

  console.log('Reply, edit, delete');
  const myId = await page.$eval('.comment:last-of-type', (c) => c.dataset.commentId);
  await page.click('.comment[data-comment-id="' + myId + '"] [data-act="reply"]');
  check(await page.evaluate(() => document.activeElement.matches('form[data-composer="reply"] textarea')), 'reply box focused');
  await page.keyboard.type('Thanks, that helped!');
  await page.keyboard.press('Control+Enter');
  await page.waitForTimeout(200);
  check(await page.$$eval('.comment[data-comment-id="' + myId + '"] .replies .comment', (r) => r.length) === 1, 'reply nested under comment');
  await page.click('.comment[data-comment-id="' + myId + '"] > .comment-main [data-act="edit"]');
  await page.fill('.comment[data-comment-id="' + myId + '"] form[data-composer="edit"] textarea', 'Edited body text');
  await page.click('.comment[data-comment-id="' + myId + '"] form[data-composer="edit"] button[type="submit"]');
  await page.waitForTimeout(200);
  check((await page.textContent('.comment[data-comment-id="' + myId + '"] > .comment-main > .comment-body')).includes('Edited body text'), 'edit saved');
  check(await page.isVisible('.comment[data-comment-id="' + myId + '"] > .comment-main .edited'), 'edited marker');
  await page.click('.comment[data-comment-id="' + myId + '"] > .comment-main [data-act="delete"]');
  check(await page.isVisible('dialog[role="alertdialog"]'), 'confirm dialog');
  await page.click('dialog[role="alertdialog"] [data-confirm]');
  await page.waitForTimeout(200);
  check(await page.$eval('.comment[data-comment-id="' + myId + '"]', (c) => c.classList.contains('is-deleted')), 'comment with replies becomes [deleted]');
  check(await page.$$eval('.comment[data-comment-id="' + myId + '"] .replies .comment', (r) => r.length) === 1, 'reply kept');

  console.log('Collapse thread');
  await page.click('.comment[data-comment-id="' + myId + '"] [data-act="collapse"]');
  check(!(await page.isVisible('.comment[data-comment-id="' + myId + '"] .replies')), 'replies hidden when collapsed');
  check(await page.evaluate(() => document.activeElement.dataset.act === 'collapse'), 'focus kept on collapse button');
  await page.click('.comment[data-comment-id="' + myId + '"] [data-act="collapse"]');

  console.log('Save + undo');
  await page.click('#save-btn');
  await page.waitForTimeout(100);
  check(await page.$eval('#save-btn', (b) => b.getAttribute('aria-pressed')) === 'true', 'saved');
  await page.click('#save-btn');
  await page.waitForTimeout(100);
  check(await page.$eval('#save-btn', (b) => b.getAttribute('aria-pressed')) === 'false', 'unsaved');
  await page.click('.toast .btn:not(.btn-icon)');
  await page.waitForTimeout(100);
  check(await page.$eval('#save-btn', (b) => b.getAttribute('aria-pressed')) === 'true', 'undo re-saves');
  await page.goto(B + 'index.html?saved=1');
  check(await page.$$eval('.post-card', (c) => c.length) === 1, 'saved view lists the post');

  console.log('Linked comment flashes (jQuery UI highlight)');
  const flashBg = () => page.$eval('#comment-c-fp-1 > .comment-main', (m) => getComputedStyle(m).backgroundColor);
  await page.goto(B + 'post.html?id=float-precision#comment-c-fp-1');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => document.activeElement.id) === 'comment-c-fp-1', 'the linked comment gets focus');
  check(await flashBg() !== 'rgba(0, 0, 0, 0)', 'and its background flashes', await flashBg());
  await page.waitForTimeout(1800);
  check(await flashBg() === 'rgba(0, 0, 0, 0)', 'then fades back', await flashBg());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(B + 'post.html?id=float-precision#comment-c-fp-1');
  await page.waitForTimeout(150);
  check(await flashBg() === 'rgba(0, 0, 0, 0)', 'no flash when the visitor asks for less motion', await flashBg());
  await page.emulateMedia({ reducedMotion: null });

  console.log('Run a JavaScript code block');
  await page.goto(B + 'post.html?id=float-precision');
  await page.click('.post-body .code-block[data-runnable="javascript"] [data-code-action="try"]');
  await page.waitForSelector('.post-body .code-block .console:not([hidden])', { timeout: 10000 });
  const out = await page.textContent('.post-body .code-block .console');
  check(out.includes('0.30000000000000004') && out.includes('false'), 'JS output shown', out);
  check(await page.isVisible('.post-body .code-block textarea'), 'block became editable');
  await page.evaluate(() => {
    const ta = document.querySelector('.post-body .code-block textarea');
    ta.value = 'while (true) {}';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  check(await page.isVisible('.post-body .code-block .btn:has-text("Reset")'), 'Reset appears after editing');
  const t0 = Date.now();
  await page.click('.post-body .code-block [data-code-action="try"]');
  await page.waitForFunction(() => /Stopped after/.test(document.querySelector('.post-body .code-block .console').textContent), null, { timeout: 15000 });
  check(Date.now() - t0 < 9000, 'infinite loop stopped (~5 s)', Date.now() - t0);
  await page.screenshot({ path: path.join(OUT, 'flow-codeblock.png') });

  console.log('Challenge in JavaScript');
  await page.goto(B + 'post.html?id=challenge-balanced-brackets');
  check(await page.isVisible('.comment .spoiler.is-hidden'), 'solution comment hidden before solving');
  await page.click('[data-ch-lang="javascript"]');
  check((await page.inputValue('#challenge-editor textarea')).startsWith('function isBalanced(s)'), 'JS starter code');
  await setCode(page, 'function isBalanced(s) {\n  return s.length % 2 === 0;\n}\n');
  await page.click('[data-ch="test"]');
  await page.waitForSelector('#challenge-results .test-summary', { timeout: 10000 });
  check(/of 9 tests passed/.test(await page.textContent('#challenge-results .test-summary')), 'partial pass summary', await page.textContent('#challenge-results .test-summary'));
  check(await page.$$eval('#challenge-results .test.fail', (t) => t.length) > 0, 'failing tests listed with expected/got');
  await setCode(page, 'function isBalanced(s) {\n  console.log("checking", s);\n}\n');
  await page.click('[data-ch="test"]');
  await page.waitForTimeout(800);
  check(/forget a/.test(await page.textContent('#challenge-results')), 'missing return hint');
  check(/checking/.test(await page.textContent('#challenge-results .console')), 'console output shown during tests');
  await setCode(page, 'function nope() {}');
  await page.click('[data-ch="test"]');
  await page.waitForTimeout(800);
  check(/doesn’t define isBalanced/.test(await page.textContent('#challenge-results')), 'missing function explained', await page.textContent('#challenge-results'));
  await setCode(page, 'function isBalanced(s) {\n  const pairs = { ")": "(", "]": "[", "}": "{" };\n  const st = [];\n  for (const c of s) {\n    if ("([{".includes(c)) st.push(c);\n    else if (st.pop() !== pairs[c]) return false;\n  }\n  return st.length === 0;\n}\n');
  await page.click('[data-ch="test"]');
  await page.waitForSelector('#challenge-results .test-summary.pass', { timeout: 10000 });
  await page.waitForTimeout(200);
  check(await page.isVisible('#solved-banner'), 'solved banner');
  check(!(await page.isVisible('.comment .spoiler.is-hidden')), 'solutions revealed after solving');
  check(/42 solved/.test(await page.textContent('#solve-count')), 'solve count incremented', await page.textContent('#solve-count'));
  await page.screenshot({ path: path.join(OUT, 'flow-challenge-js.png'), fullPage: true });
  await page.click('[data-ch="share"]');
  check((await page.inputValue('#composer-slot textarea')).includes('~~~javascript'), 'share solution fills the composer');
  check(await page.isChecked('#composer-slot input[name="solution"]'), 'solution checkbox ticked');
  await page.reload();
  check((await page.inputValue('#challenge-editor textarea')).includes('const pairs'), 'code draft kept after reload');

  console.log('Challenge in Python (Pyodide from CDN)');
  await page.click('[data-ch-lang="python"]');
  await setCode(page, 'def is_balanced(s):\n    pairs = {")": "(", "]": "[", "}": "{"}\n    st = []\n    for c in s:\n        if c in "([{":\n            st.append(c)\n        elif not st or st.pop() != pairs[c]:\n            return False\n    print("ok", s)\n    return not st\n');
  const tp = Date.now();
  await page.click('[data-ch="test"]');
  const loading = await page.waitForFunction(() => /Loading Python/.test(document.querySelector('#challenge-status').textContent), null, { timeout: 5000 }).then(() => true).catch(() => false);
  check(loading, 'loading message while Python downloads');
  await page.waitForSelector('#challenge-results .test-summary', { timeout: 120000 });
  check(await page.isVisible('#challenge-results .test-summary.pass'), 'Python solution passes (' + (Date.now() - tp) + ' ms incl. download)', await page.textContent('#challenge-results'));
  await setCode(page, 'def is_balanced(s):\n    return 1 / 0\n');
  await page.click('[data-ch="test"]');
  await page.waitForFunction(() => !document.querySelector('[data-ch="test"]').disabled && /passed/.test(document.querySelector('#challenge-status').textContent), null, { timeout: 30000 });
  const err = await page.textContent('#challenge-results');
  check(/ZeroDivisionError/.test(err), 'Python exception shown per test', err.slice(0, 200));
  await setCode(page, 'def is_balanced(s)\n    return True\n');
  await page.click('[data-ch="test"]');
  await page.waitForFunction(() => /error/i.test(document.querySelector('#challenge-results').textContent), null, { timeout: 30000 });
  const syn = await page.textContent('#challenge-results .console');
  check(/SyntaxError/.test(syn) && /main\.py/.test(syn) && !/pyodide/.test(syn), 'syntax error is clean (no Pyodide internals)', syn);
  check(/line 1/.test(await page.textContent('#challenge-status')), 'status shows error line', await page.textContent('#challenge-status'));
  await setCode(page, 'def is_balanced(s):\n    while True:\n        pass\n');
  const tl = Date.now();
  await page.click('[data-ch="test"]');
  await page.waitForFunction(() => /Stopped after/.test(document.querySelector('#challenge-results').textContent), null, { timeout: 30000 });
  check(Date.now() - tl < 16000, 'Python infinite loop stopped', Date.now() - tl);
  await setCode(page, 'import urllib.request\nurllib.request.urlopen("https://example.com")\ndef is_balanced(s):\n    return True\n');
  await page.click('[data-ch="test"]');
  await page.waitForFunction(() => !document.querySelector('[data-ch="test"]').disabled && document.querySelector('#challenge-results .test-summary'), null, { timeout: 120000 });
  const net = await page.textContent('#challenge-results');
  check(!/All 9 tests passed/.test(net), 'network access from Python blocked', net.slice(0, 300));

  console.log(page.errors.length ? 'CONSOLE:\n' + page.errors.join('\n') : 'no console errors');
  await browser.close();
  srv.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  if (failures) process.exitCode = 1;
})();
