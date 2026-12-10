// Opens the site straight from disk (file://) and checks the main paths still work.
const path = require('path');
const { ROOT, OUT, launch, newPage } = require('./lib');

const url = (p) => 'file://' + path.join(ROOT, p);
let bad = 0;
const check = (ok, label, extra) => { if (!ok) bad++; console.log((ok ? '  ok  ' : '  XX  ') + label + (ok || extra === undefined ? '' : ' ' + JSON.stringify(extra))); };

(async () => {
  const browser = await launch();
  const page = await newPage(browser);

  console.log('Home');
  await page.goto(url('index.html'));
  await page.waitForSelector('.post-card');
  check((await page.$$('.post-card')).length > 0, 'feed renders');
  await page.fill('#search-input', 'brackets');
  await page.waitForTimeout(400);
  check(/brackets/i.test(await page.textContent('#post-list')), 'search works');
  check(page.url().includes('q=brackets'), 'URL updated', page.url());

  console.log('Post page + code block');
  await page.goto(url('post.html') + '?id=float-precision');
  await page.waitForSelector('h1');
  const runBtn = await page.$('.code-block [data-code-action="try"]');
  check(!!runBtn, 'runnable code block present');
  if (runBtn) {
    await runBtn.click();
    await page.waitForSelector('.code-block .console', { timeout: 10000 });
    await page.waitForTimeout(800);
    const out = await page.textContent('.code-block .console');
    check(/0\.3/.test(out), 'JS ran in worker under file://', out);
  }

  console.log('Challenge (JS + Python)');
  await page.goto(url('post.html') + '?id=challenge-rle');
  await page.waitForSelector('.challenge-card, #challenge');
  await page.evaluate(() => {
    const cm = document.querySelector('#challenge textarea, .challenge textarea');
    return !!cm;
  });
  const passJs = await page.evaluate(async () => {
    const p = Findit.db.post('challenge-rle');
    const r = await Findit.runner.run({ language: 'javascript', fn: p.challenge.fn.javascript, tests: p.challenge.tests,
      code: 'function encode(s){let o="";for(let i=0;i<s.length;){let j=i;while(j<s.length&&s[j]===s[i])j++;o+=s[i]+(j-i);i=j}return o}' });
    return r.passed + '/' + p.challenge.tests.length + ' ' + r.status;
  });
  check(/^6\/6 ok/.test(passJs), 'JS challenge passes', passJs);
  const passPy = await page.evaluate(async () => {
    const p = Findit.db.post('challenge-rle');
    const r = await Findit.runner.run({ language: 'python', fn: p.challenge.fn.python, tests: p.challenge.tests,
      code: 'from itertools import groupby\ndef encode(s):\n    return "".join(k + str(len(list(g))) for k, g in groupby(s))' });
    return r.passed + '/' + p.challenge.tests.length + ' ' + r.status + (r.error ? ' ' + JSON.stringify(r.error) : '');
  });
  check(/^6\/6 ok/.test(passPy), 'Python challenge passes', passPy);

  console.log('Other pages');
  console.log('Sandbox');
  await page.goto(url('sandbox.html'));
  await page.waitForSelector('#sb-editor textarea');
  await page.click('[data-sb-lang="javascript"]');
  await page.evaluate(() => { const ta = document.querySelector('#sb-editor textarea'); ta.value = 'console.log(prompt("n?") * 2)'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.fill('#sb-input', '21');
  await page.click('[data-sb="run"]');
  await page.waitForFunction(() => /42/.test(document.querySelector('#sb-output-body').textContent), null, { timeout: 10000 }).catch(() => {});
  check(/42/.test(await page.textContent('#sb-output-body')), 'sandbox runs JS with input under file://', await page.textContent('#sb-output-body'));

  for (const p of ['submit.html', 'user.html?u=prof_satria', 'guidelines.html', 'sandbox.html', 'landing_page.html']) {
    await page.goto(url(p.split('?')[0]) + (p.includes('?') ? '?' + p.split('?')[1] : ''));
    await page.waitForTimeout(600);
    const h1 = await page.$$eval('h1', (els) => els.map((e) => e.textContent.trim()));
    check(h1.length === 1, p + ' renders one h1', h1);
  }
  check(page.url().endsWith('index.html'), 'landing_page redirects to index', page.url());

  // file:// navigations log a harmless "Not allowed to load local resource" only for blocked things; show everything.
  console.log(page.errors.length ? page.errors.join('\n') : 'no console errors');
  console.log(bad ? bad + ' FAILED' : 'ALL PASSED');
  if (bad) process.exitCode = 1;
  await page.screenshot({ path: path.join(OUT, 'file-proto.png') });
  await browser.close();
})();
