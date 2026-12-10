#!/usr/bin/env node
/*
 * SessionStart hook. Prints a short note (added to Claude's context) when this
 * device isn't set up yet, so a fresh clone on a new machine gets set up first.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const notes = [];

if (!fs.existsSync(path.join(ROOT, 'tools', 'node_modules', 'playwright'))) {
  notes.push('The dev tools are not installed on this device yet, so the browser tests cannot run. ' +
    'Before running tests, run: npm --prefix tools run setup (installs Playwright + Chromium, about 150 MB).');
}

const [major] = process.versions.node.split('.').map(Number);
if (major < 18) notes.push('Node ' + process.versions.node + ' is too old for the tools here; install Node 18 or newer.');

if (notes.length) process.stdout.write('Findit setup check:\n- ' + notes.join('\n- ') + '\n');
