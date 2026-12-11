---
name: site-shell
description: Change what every Findit page shares, or add a page. Use when changing the header (search, Create post, theme toggle, bell, account menu), the sidebar navigation or categories, the <head> (title, meta, scripts), the brand icon sprite or any icon, page-level layout (main / aside), or when adding a new HTML page. These all live in tools/build-pages.js, which generates the HTML files.
---

# The site shell and tools/build-pages.js

The HTML pages are generated. `tools/build-pages.js` writes `index.html`, `post.html`, `submit.html`, `user.html`, `guidelines.html`, `sandbox.html`, `help.html`, `settings.html`, `admin.html` and `landing_page.html` (a redirect to `index.html`). A hook blocks direct edits to those files, and editing the generator makes the PostToolUse hook regenerate them, so after an edit just review `git diff -- '*.html'`. To regenerate by hand: `node tools/build-pages.js .`.

## What lives where

| In `tools/build-pages.js` | Purpose |
|---|---|
| `BRAND_ICONS` → `SPRITE` | Two-tone SVG icons for nav, categories, bell. Each entry is `[fillShapes, lineShapes]` on a 24×24 grid, stroke width 1.75. |
| `i(name)` | Icon markup at build time (same output as `ui.icon()` at runtime). |
| `SCRIPTS` | Which scripts each page loads, in order. |
| `head()`, `HEADER`, `sidebar()` | `<head>`, the top bar, the left navigation + category list. |
| `page({ file, page, title, description, main, aside, shellClass, mainClass })` | One call per page; `page` becomes `<body data-page>`. |

Runtime behaviour of the shell (menus, auth dialog, notifications, current-nav highlighting, theme) is in `js/ui.js`. It initialises itself from `<body data-page>` when it loads; page scripts only render their own content.

## Add a page

1. Add a `page({...})` call (copy the sandbox one) with a unique `file` and `page` name, a title like `"Thing · Findit"`, a one-sentence description, `main` holding `<div id="<page>-root"></div>` plus `${NOSCRIPT}`, and an `aside` if it has one.
2. Add `SCRIPTS.<page>`: always `...JQUERY, 'data', 'core'`, then what it needs (`'markdown', 'editor', 'runner'` for code; `'vendor/marked.umd'` first if it renders Markdown), then `'validation', 'ui'`, then `'<page>'`.
3. Create `js/<page>.js` as an IIFE: `'use strict'; const F = window.Findit; const { util, db, ui } = F;`. Render into the root and set `document.title` if it depends on data.
4. Navigation: add an `<li data-nav="<page>">` to the sidebar list, and make `initShell` in `js/ui.js` mark it current (see how `guidelines` and `sandbox` are handled).
5. Add the page to `PAGES` in `tools/test/smoke.js` and `tools/test/a11y.js`, then run the `verify` skill.

## Icons

- Small UI icon (button, status, menu item): add a `.i-name` rule in section 3 of `css/main.css`, using an outline SVG with `stroke='black'`, URL-encoded like its neighbours. Use it with `ui.icon('name')` (runtime) or `i('name')` (generator).
- Navigation, category or other identity icon: add it to `BRAND_ICONS`. The first string is the soft fill (drawn at `--bi-o` opacity in `--bi-fill`, default `currentColor`), the second the outline. Keep the style: rounded joins, 1.75 stroke, one idea per glyph, no text.
- A category's icon name is set in `js/data.js` (`categories[].icon`).
- Check new icons in both themes at 20 px in the sidebar and at 15 px in pills.

## Don't

- Don't hand-edit the generated `.html` files, and don't add inline `<script>` or `<style>` to them.
- Don't use absolute `/` URLs, ES modules or `fetch()` of local files: the site must work from `file://`.
- Don't add third-party scripts or fonts beyond the ones in `js/vendor/` (jQuery, the jQuery Validation Plugin, jQuery UI effects, marked).
