#!/usr/bin/env node
/*
 * Runs every check, one after another (the browser suites share port 8790).
 *
 *   npm --prefix tools test            all suites
 *   npm --prefix tools test -- smoke a11y   only these
 *
 * Each suite prints its own "ok / XX" lines; this prints a summary at the end
 * and exits non-zero if anything failed.
 */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');

const SUITES = [
  ['seed', '../check-seed.js', 'seed data is consistent'],
  ['syntax', null, 'every script parses'],
  ['smoke', 'smoke.js', 'every page loads at 3 sizes without errors'],
  ['home', 'flow-home.js', 'feed, search, filters, auth'],
  ['post', 'flow-post.js', 'comments, saving, code runs, challenges (needs internet for Python)'],
  ['submit', 'flow-submit.js', 'creating and editing posts, challenges, profile, XSS'],
  ['features', 'flow-features.js', 'notifications, accounts, profile media, editor, sandbox'],
  ['moderation', 'flow-moderation.js', 'reports, admin panel, sanctions, blocking, privacy, contact, awards'],
  ['refs', 'refs.js', 'reference solutions pass every challenge in both languages'],
  ['file', 'file-proto.js', 'the site works opened straight from disk (file://)'],
  ['a11y', 'a11y.js', 'axe accessibility audit, both themes, desktop + phone'],
];

const only = process.argv.slice(2);
const pick = only.length ? SUITES.filter(([name]) => only.includes(name)) : SUITES;
if (only.length && pick.length !== only.length) {
  console.error('Unknown suite. Choose from: ' + SUITES.map((s) => s[0]).join(', '));
  process.exit(2);
}

function syntaxCheck() {
  const fs = require('fs');
  const root = path.resolve(__dirname, '..', '..');
  const files = [];
  for (const dir of ['js', 'tools', 'tools/test', '.claude/hooks']) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs)) if (f.endsWith('.js')) files.push(path.join(abs, f));
  }
  let failed = 0;
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    if (r.status !== 0) { failed++; process.stdout.write(r.stderr); }
  }
  console.log(failed ? failed + ' file(s) failed to parse' : files.length + ' files parse');
  return failed === 0;
}

const results = [];
for (const [name, file, what] of pick) {
  console.log('\n━━ ' + name + ': ' + what);
  const started = Date.now();
  let ok;
  if (name === 'syntax') ok = syntaxCheck();
  else {
    const r = spawnSync(process.execPath, [path.join(__dirname, file)], { stdio: 'inherit', cwd: __dirname });
    ok = r.status === 0;
  }
  results.push([name, ok, ((Date.now() - started) / 1000).toFixed(0) + 's']);
}

console.log('\n━━ Summary');
for (const [name, ok, time] of results) console.log((ok ? '  ok  ' : '  XX  ') + name.padEnd(12) + time);
const failed = results.filter((r) => !r[1]).length;
console.log(failed ? '\n' + failed + ' suite(s) failed' : '\nEverything passed');
process.exitCode = failed ? 1 : 0;
