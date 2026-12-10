// axe-core audit (WCAG 2.1 A/AA + best practices) across pages, themes, viewports and open dialogs.
const fs = require('fs');
const { serve, launch, newPage } = require('./lib');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const B = 'http://localhost:8790/';

const PAGES = [
  ['home', 'index.html'],
  ['home-filtered', 'index.html?cat=challenge&lang=python&q=string'],
  ['home-empty', 'index.html?q=zzzzqqq'],
  ['post', 'post.html?id=float-precision'],
  ['challenge', 'post.html?id=challenge-balanced-brackets'],
  ['submit', 'submit.html'],
  ['user', 'user.html?u=prof_satria'],
  ['guidelines', 'guidelines.html'],
  ['sandbox', 'sandbox.html'],
  ['post-new', 'post.html?id=stack-array'],
  ['notfound', 'post.html?id=nope'],
];

const STATES = {
  async signup(page) { await page.goto(B + 'index.html'); await page.click('[data-auth-open="signup"]'); await page.waitForSelector('dialog[open]'); },
  async login(page) { await page.goto(B + 'index.html'); await page.click('[data-auth-open="login"]'); await page.waitForSelector('dialog[open]'); },
  async submitErrors(page) { await page.goto(B + 'submit.html'); await page.click('#publish-btn'); await page.waitForSelector('#form-errors:not([hidden])'); },
  async challengeSubmitForm(page) { await page.goto(B + 'submit.html?cat=challenge'); await page.waitForSelector('#challenge-card:not([hidden])'); },
  async challengeResults(page) {
    await page.goto(B + 'post.html?id=challenge-rle');
    await page.waitForSelector('#challenge-editor textarea');
    await page.click('[data-ch-lang="javascript"]');
    await page.evaluate(() => {
      const ta = document.querySelector('#challenge-editor textarea');
      ta.value = 'function encode(s) {\n  console.log("checking", s);\n  return s.length ? s[0] + "1" : "";\n}\n';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.click('[data-ch="test"]');
    await page.waitForSelector('#challenge-results .test-summary', { timeout: 10000 }).catch(() => {});
  },
  async loggedIn(page) {
    await page.goto(B + 'index.html');
    await page.evaluate(async () => { await Findit.auth.signup({ username: 'axe_user', email: 'axe@example.com', password: 'Str0ng!pass', role: 'student' }).catch(() => Findit.auth.login('axe_user', 'Str0ng!pass')); });
    await page.goto(B + 'user.html');
    await page.waitForSelector('h1');
  },
  async profileEdit(page) { await page.click('[data-edit-profile]'); await page.waitForTimeout(300); },
  async notifPanel(page) { await page.goto(B + 'index.html'); await page.click('.notif-btn'); await page.waitForSelector('#notif-panel:not([hidden])'); },
  async sandboxRun(page) {
    await page.goto(B + 'sandbox.html');
    await page.click('[data-sb-lang="javascript"]');
    await page.click('[data-sb="run"]');
    await page.waitForFunction(() => /Finished|Error/.test(document.querySelector('#sb-status').textContent));
  },
  async userMenu(page) { await page.goto(B + 'index.html'); await page.click('.user-menu-btn'); await page.waitForSelector('#user-menu:not([hidden])'); },
  async commentPreview(page) {
    await page.goto(B + 'post.html?id=float-precision');
    await page.fill('.composer textarea', 'Try **this**:\n\n```js\nconsole.log(Math.round((0.1 + 0.2) * 100) / 100);\n```');
    await page.click('[data-composer-act="preview"]');
  },
};
const PHONE_STATES = {
  async drawer(page) { await page.goto(B + 'index.html'); await page.click('.nav-toggle'); await page.waitForTimeout(400); },
  async sheet(page) { await page.goto(B + 'index.html?cat=challenge'); await page.click('.filter-toggle'); await page.waitForSelector('dialog[open]'); },
  async phoneNotif(page) {
    await page.goto(B + 'index.html');
    await page.evaluate(async () => { await Findit.auth.signup({ username: 'axe_phone', email: 'axep@example.com', password: 'Str0ng!pass', role: 'student' }).catch(() => Findit.auth.login('axe_phone', 'Str0ng!pass')); });
    await page.click('.notif-btn');
    await page.waitForSelector('#notif-panel:not([hidden])');
  },
  async phoneSearch(page) { await page.goto(B + 'index.html'); await page.click('.search-toggle'); await page.waitForTimeout(300); },
};

async function audit(page, label) {
  await page.addScriptTag({ content: AXE });
  const res = await page.evaluate(async () => {
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, nodes: v.nodes.slice(0, 3).map((x) => x.target.join(' ') + ' :: ' + (x.failureSummary || '').split('\n').slice(1, 2).join(' ')) }));
  });
  console.log((res.length ? 'XX ' : 'ok ') + label + (res.length ? '' : ''));
  for (const v of res) console.log('   - [' + v.impact + '] ' + v.id + ' (' + v.n + '): ' + v.help + '\n       ' + v.nodes.join('\n       '));
  return res.length;
}

(async () => {
  const srv = await serve();
  const browser = await launch();
  let bad = 0;
  for (const theme of ['dark', 'light']) {
    for (const [vpName, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
      const page = await newPage(browser, { viewport: vp, colorScheme: theme });
      await page.addInitScript((t) => localStorage.setItem('findit.v1.theme', JSON.stringify(t)), theme);
      for (const [name, url] of PAGES) {
        await page.goto(B + url);
        await page.waitForTimeout(500);
        bad += await audit(page, theme + ' ' + vpName + ' ' + name);
      }
      for (const [name, fn] of Object.entries(vpName === 'desktop' ? STATES : PHONE_STATES)) {
        try {
          await fn(page);
        } catch (e) {
          bad++;
          console.log('XX ' + theme + ' ' + vpName + ' ' + name + ' could not be set up: ' + e.message.split('\n')[0]);
          continue;
        }
        await page.waitForTimeout(400);
        bad += await audit(page, theme + ' ' + vpName + ' ' + name);
      }
      if (page.errors.length) console.log(page.errors.join('\n'));
      await page.context().close();
    }
  }
  console.log(bad ? bad + ' VIOLATION GROUPS' : 'NO AXE VIOLATIONS');
  if (bad) process.exitCode = 1;
  await browser.close();
  srv.close();
})();
