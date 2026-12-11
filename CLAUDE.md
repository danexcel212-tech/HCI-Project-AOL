# Findit

A forum for CS students and educators (BINUS HCI group project): Help Needed questions, ideas, projects, discussions, resources, and coding **challenges solved in the browser**. Plus a code sandbox, profiles with tiered awards, notifications, multiple accounts, reporting and blocking, a Help & FAQ page with a contact form, settings, and an admin panel for moderators and admins.

**It is a static site with no backend.** Plain HTML, CSS and classic JS files, served as-is (GitHub Pages, any static host, or opened straight from disk via `file://`). All "server" data lives in the visitor's `localStorage`. There is no build step for the site itself.

## Hard rules

- **No backend, no frameworks, no bundler.** Don't add npm packages to the site. The only third-party code the site loads is what the course's frontend checklist names, kept in `js/vendor/`: jQuery 4.1.0, the jQuery Validation Plugin 1.22.1, a jQuery UI 1.14.2 effects-only build (`jquery-ui.effects.js`), plus `marked.umd.js`, and Pyodide from jsDelivr (for Python).
- **Never edit the generated HTML pages** (`index.html`, `post.html`, `submit.html`, `user.html`, `guidelines.html`, `sandbox.html`, `help.html`, `settings.html`, `admin.html`, `landing_page.html`). They come from `tools/build-pages.js`. A hook blocks direct edits, and editing the generator regenerates them. See the `site-shell` skill.
- **Everything must work in both themes (dark default, light), on phone (390 px) to desktop, by keyboard, with a screen reader, and with `prefers-reduced-motion`.** The axe audit must stay at zero violations.
- **Must keep working from `file://`**: no ES modules, no `fetch()` of local files, no absolute `/` URLs.
- **Seed content must be correct.** Any code in `js/data.js` is run or compiled before it's added, and every challenge has reference solutions that pass (see the `seed-content` skill).
- **Don't commit or push unless asked.** Never commit `tools/node_modules/`, `tools/test/out/` or `.claude/settings.local.json`.
- **Finish by verifying**: run the relevant tests (see the `verify` skill) and look at screenshots of anything visual, in both themes, before saying it's done.

## Map

| Path | What it is |
|---|---|
| `js/data.js` | Seed "database": categories, languages, roles, award tracks, users (some with a `staff` role), posts, comments, challenges. Merged with local data at runtime, never written to storage, so edits reach every visitor. |
| `js/core.js` | No DOM. `util`, `events`, `store` (localStorage), `taxonomy`, `db` (posts, comments, votes, notifications, media, awards; moderation: staff roles, reports, removals, sanctions, activity log, blocks, saved-posts privacy, contact messages, announcement, pinned post, insights), `search`, `auth` (accounts, switching, bans). |
| `js/validation.js` | Form validation with the jQuery Validation Plugin: `validation.validate(form, { rules, messages, fields, submitHandler })` shows messages in Findit's style; shared methods (`usernameOk`, `emailFree`, `strongPassword`, `imageFile`, and Findit's `email`). |
| `js/ui.js` | Shared UI: `initShell({ page })`, header, nav, theme, auth dialog, menus and popup menus, notifications panel, toasts, announcement/suspension banners, award toasts, post cards, avatars, staff badges, `icon()`, `highlight()` (jQuery UI's highlight effect). |
| `js/moderation.js` | Shared moderation UI (post, user, settings, admin pages): the ⋯ menus on posts and comments, report dialog, blocking, the staff's remove and moderate dialogs. |
| `js/markdown.js` | Safe Markdown (marked + sanitising) and syntax highlighting; code-block actions (Copy, Run, Sandbox). |
| `js/editor.js` | Code editor (a real textarea with a highlighted layer) + Markdown keys (Tab indents, lists continue, Esc then Tab leaves). |
| `js/runner.js` | Runs code: JavaScript in a Web Worker, Python via Pyodide in a worker; timeouts, stdin, tests for challenges, playgrounds. |
| `js/home.js`, `post.js`, `submit.js`, `user.js`, `sandbox.js`, `help.js`, `settings.js`, `admin.js` | One script per page. |
| `css/main.css` | All styles, numbered sections (1 tokens & themes … 15 responsive & motion). |
| `tools/build-pages.js` | Generates the HTML pages: `<head>`, header, sidebar, icon sprite, script tags per page. |
| `tools/check-seed.js` | Fast consistency check of `js/data.js`. |
| `tools/test/` | Playwright + axe test suites, `run-all.js`, `screenshots.js`, `serve.js`. |
| `.claude/` | Shared Claude Code settings, hooks and skills (this setup). |

## Code conventions

- **Scripts** are classic `defer` scripts, each an IIFE with `'use strict'`, sharing one namespace: `const F = window.Findit;`. Load order is set per page in `SCRIPTS` in `tools/build-pages.js` (`data → core → [markdown, editor, runner] → ui → page`).
- **Storage**: only through `F.store` (`get`, `set`, `setStrict`, `update`, `remove`). Keys are prefixed `findit.v1.` automatically. Use `setStrict` when a failed write (quota) must be reported, e.g. uploaded images. Other tabs are kept in sync via the `storage` event → `events.emit(...)`.
- **Events**: `F.events.on/emit` with `posts`, `comments`, `votes`, `saved`, `solves`, `auth`, `profile`, `notifications`, `moderation`, `messages`, `site`, `blocks`, `external-change`, `storage-error`. Re-render from events instead of reaching into other pages' code.
- **State in the URL** where it should be shareable (home filters, `post.html?id=`, `user.html?u=`, sandbox code in `#lang=&code=`).
- **Forms**: every form a member fills in validates with the jQuery Validation Plugin through `F.validation.validate` (see `js/validation.js`). Give each field a `name`, put its message in `<p class="error-text" id="<field id>-error">` (linked with `aria-describedby`), and keep core.js checking the same things. Inside page scripts `$` is the local `querySelector` helper, so call jQuery as `jQuery(...)`.
- **HTML from strings**: always escape user text with `util.esc`. User Markdown only through `F.md.render`. Never put user data in `innerHTML` unescaped (`flow-submit` has XSS tests).
- **Icons**: `ui.icon('name')`. Small UI icons are CSS masks (`.i.i-name` in section 3 of `main.css`). Navigation, category and bell icons are two-tone SVG "brand icons" (`BRAND_ICONS` in `tools/build-pages.js`, `<use href="#bi-name">`). `icon()` picks the right kind automatically. Icon spans are `span.i`, so style a component's own spans with child combinators (`.x > span`), or you'll hit the icon too.
- **CSS**: use the tokens (`--surface`, `--text-2`, `--accent-text`, `--c-help`…) defined for both themes in section 1; never hard-code a colour that only works in one theme. Breakpoints: 1359, 1199 (aside folds into a sheet), 799 (phone: sidebar becomes a drawer), 380.
- **Motion**: short (≤ 250 ms), and none under `prefers-reduced-motion` (CSS media query; in JS `matchMedia('(prefers-reduced-motion: reduce)')`, as `reducedMotion()` in ui.js does; ui.js also sets `jQuery.fx.off` to match, which turns jQuery UI effects off).

## UI writing style

Plain, friendly sentences in sentence case. Say what happened and what to do next ("Couldn't load Python. Check your internet connection and try again."). Use typographic apostrophes and quotes (’ “ ”) in UI text. Buttons are verbs ("Save profile", "Mark all as read"). No "Oops", no exclamation-mark error messages, no jargon a first-year student wouldn't know.

## Commands

```bash
npm --prefix tools run setup      # once per device: dev deps + Chromium for the tests
node tools/build-pages.js .       # regenerate the HTML pages (the hook does this on edit)
node tools/check-seed.js          # seed data sanity check (seconds)
npm --prefix tools test           # every suite, about 5 minutes (Python tests need internet)
npm --prefix tools test -- smoke a11y   # just some suites: seed syntax smoke home post submit features refs file a11y
npm --prefix tools run shots      # screenshots of key screens → tools/test/out/
npm --prefix tools run serve      # local server on http://localhost:8080
```

## Gotchas learned the hard way

- `js/data.js` bodies are template literals: `${` interpolates (check-seed catches it), and backslashes need doubling: write `printf("%d\\n")` to show `\n`.
- Seed comment `ageMin` must be smaller than its post's (and a reply's smaller than its parent's).
- Uploaded pictures are stored as compressed data URLs in localStorage (about 5 MB total per site). Keep budgets small and handle a failed write.
- Notifications only reach accounts created in this browser. Demo (seed) accounts can't log in.
- There's no server to appoint staff, so the **first account created in a browser becomes its admin** (`auth.signup`); admins appoint moderators in the admin panel. Staff permissions are checked in `core.js` (`requireStaff`/`requireAdmin`), not just hidden in the UI.
- `store.get(key, fallback)` caches the fallback it was first called with, so always use the same fallback for a key (`{}` for `staff`, `[]` for `reports`…).
- Award thresholds live in `js/data.js` (`awards`); the guidelines table is generated from them, so change them there only.
- The tests use port 8790; stop a stray server if a suite can't start.
- On Windows, Claude Code's hooks need Git Bash (they run `node "$CLAUDE_PROJECT_DIR/…"`).
