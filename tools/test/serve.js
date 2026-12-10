#!/usr/bin/env node
/*
 * Serves the site locally for manual testing:
 *
 *   npm --prefix tools run serve            http://localhost:8080
 *   PORT=3000 npm --prefix tools run serve
 *
 * Opening index.html straight from disk also works (the site supports file://),
 * but a server is closer to how GitHub Pages serves it.
 */
'use strict';
const { serve } = require('./lib');

const port = Number(process.env.PORT) || 8080;
serve(port).then(() => {
  console.log('Findit is running at http://localhost:' + port + '/  (Ctrl+C to stop)');
});
