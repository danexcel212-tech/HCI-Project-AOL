#!/usr/bin/env node
/*
 * PostToolUse hook (Edit / Write / MultiEdit). Fast checks on the file just written:
 *   - any .js file: `node --check` (syntax)
 *   - js/data.js: tools/check-seed.js (ids, authors, comment order, `${` …)
 *   - tools/build-pages.js: regenerates the HTML pages
 *   - any .json file: must parse (a broken .claude/settings.json disables every setting in it)
 * A problem exits with code 2, which shows Claude the message so it can fix it.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function fail(msg) {
  process.stderr.write(msg.trim() + '\n');
  process.exit(2);
}

function node(args) {
  return spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 50000 });
}

let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  let file;
  try { file = JSON.parse(input).tool_input.file_path; } catch (e) { process.exit(0); }
  if (!file) process.exit(0);
  const abs = path.resolve(ROOT, file);
  const rel = path.relative(ROOT, abs).split(path.sep).join('/');
  if (rel.startsWith('..') || rel.includes('node_modules/') || !fs.existsSync(abs)) process.exit(0);

  if (rel.endsWith('.json')) {
    try { JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { fail(rel + ' is not valid JSON: ' + e.message); }
    process.exit(0);
  }
  if (!rel.endsWith('.js')) process.exit(0);

  const syntax = node(['--check', abs]);
  if (syntax.status !== 0) fail('Syntax error in ' + rel + ':\n' + syntax.stderr);

  if (rel === 'js/data.js') {
    const seed = node(['tools/check-seed.js']);
    if (seed.status !== 0) fail(seed.stderr || seed.stdout);
  }

  if (rel === 'tools/build-pages.js') {
    const build = node(['tools/build-pages.js', '.']);
    if (build.status !== 0) fail('tools/build-pages.js failed, so the pages were not regenerated:\n' + (build.stderr || build.stdout));
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: 'The HTML pages were regenerated from tools/build-pages.js (' +
          (build.stdout.match(/^wrote /gm) || []).length + ' files). Review them with git diff.',
      },
    }));
  }
  process.exit(0);
});
