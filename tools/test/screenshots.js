// Screenshots of key screens (menus open, profile, sandbox, code blocks, signup) in
// both themes, desktop and phone, saved to tools/test/out/ for a visual review.
const path = require('path');
const { OUT, serve, launch, newPage } = require('./lib');
const B = 'http://localhost:8790/';

async function setup(page, theme) {
  await page.goto(B + 'index.html');
  await page.evaluate((theme) => {
    localStorage.clear();
    localStorage.setItem('findit.v1.theme', JSON.stringify(theme));
  }, theme);
  await page.reload();
  await page.evaluate(async () => {
    const { auth, db } = Findit;
    await auth.signup({ username: 'alice', email: 'alice@example.com', password: 'password1', role: 'student' });
    const p = db.createPost({ title: 'How do I read a CSV file without pandas?', body: 'I only need two columns.', category: 'help', languages: ['python'], tags: ['csv'] });
    await auth.signup({ username: 'bob', email: 'bob@example.com', password: 'password1', role: 'developer' });
    db.addComment({ postId: p.id, parentId: null, body: 'Use the `csv` module from the standard library: `csv.DictReader` gives you each row as a dict.' });
    const c = db.addComment({ postId: p.id, parentId: null, body: 'Seconding csv.DictReader. Watch out for the encoding on Windows.' });
    auth.switchTo('alice');
  });
}

(async () => {
  const srv = await serve();
  const browser = await launch();
  for (const theme of ['dark', 'light']) {
    for (const [size, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
      const page = await newPage(browser, { viewport, deviceScaleFactor: size === 'phone' ? 2 : 1 });
      await setup(page, theme);
      const tag = theme + '-' + size;

      await page.goto(B + 'index.html');
      await page.waitForSelector('.post-card');
      await page.click('.notif-btn');
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT, 'n-' + tag + '-notif.png') });
      const box = await page.$eval('#notif-panel', (p) => { const r = p.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, hidden: p.hidden, vis: getComputedStyle(p).visibility, disp: getComputedStyle(p).display }; });
      console.log(tag, 'notif panel', JSON.stringify(box));
      await page.keyboard.press('Escape');

      await page.click('.user-menu-btn');
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT, 'n-' + tag + '-menu.png') });
      await page.keyboard.press('Escape');

      if (size === 'phone') {
        await page.click('.nav-toggle');
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, 'n-' + tag + '-drawer.png') });
        await page.keyboard.press('Escape');
      }

      await page.goto(B + 'user.html');
      await page.waitForSelector('.profile-banner');
      await page.screenshot({ path: path.join(OUT, 'n-' + tag + '-profile.png') });
      await page.click('[data-edit-profile]');
      await page.waitForTimeout(100);
      await page.$eval('#profile-form', (f) => f.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: path.join(OUT, 'n-' + tag + '-profile-form.png') });
      for (const b of ['dusk', 'circuit', 'grid', 'ember', 'paper']) {
        await page.check('input[name="pf-banner"][value="' + b + '"]', { force: true });
      }
      await page.goto(B + 'user.html?u=prof_satria');
      await page.waitForSelector('.profile-banner');

      await page.goto(B + 'sandbox.html');
      await page.waitForSelector('#sb-editor textarea');
      await page.click('[data-sb="run"]');
      await page.waitForFunction(() => /Finished|Error/.test(document.querySelector('#sb-status').textContent), null, { timeout: 90000 }).catch(() => {});
      await page.screenshot({ path: path.join(OUT, 'n-' + tag + '-sandbox.png'), fullPage: size === 'phone' });

      await page.goto(B + 'post.html?id=sudoku-visualizer');
      await page.waitForSelector('.code-block');
      await page.$eval('.code-block', (b) => b.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: path.join(OUT, 'n-' + tag + '-codeblock.png') });

      await page.evaluate(() => Findit.auth.logoutAll());
      await page.goto(B + 'index.html');
      await page.click('[data-auth-open="signup"], .auth-out [data-auth-open="login"]');
      await page.waitForSelector('dialog.auth-dialog[open]');
      await page.click('.auth-tabs [data-auth-view="signup"]');
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(OUT, 'n-' + tag + '-signup.png') });
      console.log(tag, page.errors.length ? page.errors.join('\n') : 'no errors');
      await page.context().close();
    }
  }
  await browser.close();
  srv.close();
})();
