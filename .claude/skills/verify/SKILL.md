---
name: verify
description: Test and visually check Findit after a change, before calling it done. Use after editing anything in js/, css/, tools/ or js/data.js, when asked to run the tests, when a test fails, or when setting the project up on a new device. Covers which test suites to run for which change, the screenshot review in both themes and on phone, adding new checks, and reading failures.
---

# Verify a change

The site has no type checker or build, so the browser suites in `tools/test/` are the safety net. Run what covers your change, look at it, then report honestly what ran and what it showed.

## 0. Once per device

```bash
npm --prefix tools run setup     # npm install + Playwright's Chromium
```

If `tools/node_modules` is missing, every browser suite fails at `require('playwright')`. Node 18+ is needed.

## 1. Pick the suites

The fast checks (`seed`, `syntax`) take seconds; the hooks already run them on each edited file. Browser suites take 20 s to 2 min each.

| You changed | Run |
|---|---|
| anything | `smoke` (every page × desktop / tablet / phone, no console errors, no sideways scroll, one `h1`) |
| home feed, search, filters, auth dialog | `home` |
| post page, comments, code blocks, runner, challenges | `post` (+ `refs` if challenge or runner code changed) |
| create/edit post, Markdown editor, profile | `submit` |
| notifications, accounts, profile picture/banner, editor keys, sandbox | `features` |
| reports, ⋯ menus, admin panel, sanctions, blocking, saved privacy, help/contact, settings, awards, password fields | `moderation` |
| `js/data.js` challenges | `refs` |
| loading, paths, workers | `file` (the site opened from `file://`) |
| any markup, colours, dialogs, menus | `a11y` (must report `NO AXE VIOLATIONS`) |

```bash
npm --prefix tools test -- smoke home a11y   # chosen suites
npm --prefix tools test                      # everything (~5 min); do this before a commit
```

`post`, `refs` and `features` run Python through Pyodide from the jsDelivr CDN, so they need internet. A Python timeout with no other failures is usually the network: rerun before debugging.

## 2. Look at it

Tests don't see ugly. For anything visual, take screenshots and open them with the Read tool:

```bash
npm --prefix tools run shots     # → tools/test/out/n-{dark,light}-{desktop,phone}-*.png
```

`smoke` also leaves `tools/test/out/{desktop,tablet,phone}-<page>.png`. For a screen these don't cover, write a short Playwright script in the scratchpad using `tools/test/lib.js` (`serve`, `launch`, `newPage`) and set the theme with `localStorage.setItem('findit.v1.theme', '"light"')` before reload.

Check every screenshot for: both themes readable (icons and muted text too), nothing clipped or overflowing at 390 px, consistent spacing with neighbours, focus and hover states, empty and error states.

## 3. Add a check for what you built

New behaviour gets an assertion in the matching suite (`flow-*.js`), using its `check(condition, 'what should be true', actualValueForTheLog)` helper. Prefer user-visible facts (text, visibility, URL, focus) over internals. A new suite file must set `process.exitCode = 1` on failure and be added to `SUITES` in `tools/test/run-all.js`.

## 4. When something fails

- **Stale selector** (the UI changed on purpose): update the test, and say so.
- **Real bug**: fix the code, not the test. Rerun the suite.
- **`EADDRINUSE` on 8790**: a previous run is still alive; stop it.
- `requestfailed … pyodide.asm.wasm net::ERR_ABORTED` after a navigation is harmless (a load cancelled by leaving the page) unless a check failed too.

Report the suites you ran and their result lines. Never say "all tests pass" after running only some.
