#!/usr/bin/env node
/*
 * Sanity checks for the seed data in js/data.js. No dependencies; runs in a second.
 *
 *   node tools/check-seed.js
 *
 * Catches the mistakes that are easy to make when adding posts by hand:
 * duplicate ids, unknown authors / categories / languages, an accepted answer
 * that isn't a comment on that post, replies older than what they reply to,
 * challenges without a reference solution in tools/test/refs.js, and `${`
 * inside a template literal (it silently interpolates).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const file = path.join(ROOT, 'js', 'data.js');
const src = fs.readFileSync(file, 'utf8');
const problems = [];
const bad = (msg) => problems.push(msg);

if (src.includes('${')) {
  const line = src.slice(0, src.indexOf('${')).split('\n').length;
  bad('js/data.js:' + line + ' contains "${", which interpolates inside a template literal. Write \\${ instead.');
}

const sandbox = { window: {} };
try {
  vm.runInNewContext(src, sandbox, { filename: file });
} catch (e) {
  console.error('js/data.js does not run: ' + e.message);
  process.exit(1);
}
const seed = sandbox.window.Findit && sandbox.window.Findit.seed;
if (!seed) {
  console.error('js/data.js did not define window.Findit.seed');
  process.exit(1);
}

const { categories, languages, users, posts, comments, awards } = seed;
const cats = new Set(categories.map((c) => c.id));
const langs = new Set(languages.map((l) => l.id));
const names = new Set();
for (const u of users) {
  if (names.has(u.username)) bad('duplicate user ' + u.username);
  names.add(u.username);
  if (!/^[a-z0-9_.]{3,20}$/.test(u.username)) bad('user ' + u.username + ': usernames are 3–20 of a-z 0-9 _ .');
  if (u.staff !== undefined && !['admin', 'moderator'].includes(u.staff)) bad('user ' + u.username + ': staff must be \'admin\' or \'moderator\'');
}

const awardIds = new Set();
for (const a of awards || []) {
  const at = 'award ' + a.id + ': ';
  if (awardIds.has(a.id)) bad(at + 'duplicate id');
  awardIds.add(a.id);
  if (!a.label || !a.desc || !a.icon) bad(at + 'needs a label, desc and icon');
  if (!Array.isArray(a.unit) || a.unit.length !== 2) bad(at + 'unit is [singular, plural]');
  if (!Array.isArray(a.steps) || a.steps.length !== 5) bad(at + 'needs 5 steps (bronze, silver, gold, platinum, diamond)');
  else if (a.steps.some((n, i) => !(n > 0) || (i && n <= a.steps[i - 1]))) bad(at + 'steps must be positive and increasing');
  if (a.stepLabels && a.stepLabels.length !== 5) bad(at + 'stepLabels needs one label per step');
}
if (!awards || !awards.length) bad('seed.awards is missing');

const postIds = new Set();
for (const p of posts) {
  const at = 'post ' + p.id + ': ';
  if (postIds.has(p.id)) bad(at + 'duplicate id');
  postIds.add(p.id);
  if (!names.has(p.author)) bad(at + 'unknown author ' + p.author);
  if (!cats.has(p.category)) bad(at + 'unknown category ' + p.category);
  for (const l of p.languages || []) if (!langs.has(l)) bad(at + 'unknown language ' + l);
  if (!p.title || !p.body) bad(at + 'needs a title and a body');
  if (typeof p.ageMin !== 'number' || p.ageMin <= 0) bad(at + 'ageMin must be a positive number of minutes');
  if (p.category === 'challenge' && !p.challenge) bad(at + 'challenge posts need a challenge object');
  if (p.challenge) {
    const ch = p.challenge;
    if (!ch.fn || !ch.fn.python || !ch.fn.javascript) bad(at + 'challenge.fn needs python and javascript names');
    if (!Array.isArray(ch.tests) || !ch.tests.length) bad(at + 'challenge needs tests');
  }
}

const byId = new Map(comments.map((c) => [c.id, c]));
const postById = new Map(posts.map((p) => [p.id, p]));
const commentIds = new Set();
for (const c of comments) {
  const at = 'comment ' + c.id + ': ';
  if (commentIds.has(c.id)) bad(at + 'duplicate id');
  commentIds.add(c.id);
  const p = postById.get(c.postId);
  if (!p) { bad(at + 'unknown post ' + c.postId); continue; }
  if (!names.has(c.author)) bad(at + 'unknown author ' + c.author);
  if (c.ageMin >= p.ageMin) bad(at + 'is older than its post (ageMin ' + c.ageMin + ' ≥ ' + p.ageMin + ')');
  if (c.parentId) {
    const parent = byId.get(c.parentId);
    if (!parent || parent.postId !== c.postId) bad(at + 'parent ' + c.parentId + ' is not a comment on the same post');
    else if (c.ageMin >= parent.ageMin) bad(at + 'reply is older than the comment it answers');
  }
}
for (const p of posts) {
  if (p.accepted && !(byId.get(p.accepted) && byId.get(p.accepted).postId === p.id)) {
    bad('post ' + p.id + ': accepted answer ' + p.accepted + ' is not a comment on this post');
  }
}

// Every challenge needs verified reference solutions, run by `npm test` (refs).
const refsFile = path.join(__dirname, 'test', 'refs.js');
if (fs.existsSync(refsFile)) {
  const refs = fs.readFileSync(refsFile, 'utf8');
  for (const p of posts) {
    if (p.challenge && !refs.includes("'" + p.id + "'")) bad('post ' + p.id + ': no reference solutions in tools/test/refs.js');
  }
}

const count = {};
posts.forEach((p) => { count[p.category] = (count[p.category] || 0) + 1; });
if (problems.length) {
  console.error('Seed data problems (' + problems.length + '):\n  - ' + problems.join('\n  - '));
  process.exit(1);
}
console.log('Seed data OK: ' + users.length + ' users, ' + posts.length + ' posts, ' + comments.length + ' comments ' + JSON.stringify(count));
