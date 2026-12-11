// Loads every page at desktop / tablet / phone sizes, reports errors, saves screenshots.
const path = require('path');
const { OUT, serve, launch, newPage } = require('./lib');

const PAGES = [
  ['home', 'index.html'],
  ['home-search', 'index.html?q=recursion'],
  ['home-filter', 'index.html?cat=help&lang=python,cpp'],
  ['post', 'post.html?id=lis-tle'],
  ['challenge', 'post.html?id=challenge-balanced-brackets'],
  ['submit', 'submit.html'],
  ['user', 'user.html?u=prof_satria'],
  ['guidelines', 'guidelines.html'],
  ['sandbox', 'sandbox.html'],
  ['sandbox-link', 'sandbox.html#lang=javascript&code=Y29uc29sZS5sb2coMSk'],
  ['notfound', 'post.html?id=nope'],
  ['help', 'help.html'],
  ['settings', 'settings.html'],
  ['admin', 'admin.html'],
];
const SIZES = { desktop: { width: 1440, height: 900 }, tablet: { width: 900, height: 1100 }, phone: { width: 390, height: 844 } };

(async () => {
  const srv = await serve();
  const browser = await launch();
  const only = process.argv[2];
  let problems = 0;
  for (const [sizeName, viewport] of Object.entries(SIZES)) {
    for (const [name, url] of PAGES) {
      if (only && !name.startsWith(only)) continue;
      const page = await newPage(browser, { viewport, deviceScaleFactor: 1 });
      await page.goto('http://localhost:8790/' + url, { waitUntil: 'load' });
      await page.waitForTimeout(250);
      const info = await page.evaluate(() => ({
        title: document.title,
        h1: Array.from(document.querySelectorAll('h1')).map((h) => h.textContent.trim()),
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        cards: document.querySelectorAll('.post-card').length,
        // The course checklist: jQuery, the jQuery Validation Plugin and jQuery UI effects on every page.
        jquery: typeof window.jQuery === 'function' && typeof jQuery.fn.validate === 'function' && typeof jQuery.fn.effect === 'function',
      }));
      await page.screenshot({ path: path.join(OUT, sizeName + '-' + name + '.png'), fullPage: false });
      const bad = page.errors.length || info.overflowX || info.h1.length !== 1 || !info.jquery;
      if (bad) problems++;
      console.log((bad ? 'XX ' : 'ok ') + sizeName.padEnd(8) + name.padEnd(13) + JSON.stringify(info) + (page.errors.length ? '\n   ' + page.errors.join('\n   ') : ''));
      await page.context().close();
    }
  }
  await browser.close();
  srv.close();
  console.log(problems ? problems + ' page(s) with problems' : 'all clean');
  if (problems) process.exitCode = 1;
})();
