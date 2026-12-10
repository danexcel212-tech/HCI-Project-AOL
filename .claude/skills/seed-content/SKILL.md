---
name: seed-content
description: Add or change Findit's built-in content in js/data.js — posts, comments, demo users, accepted answers, coding challenges with tests, categories or languages. Use whenever asked for more example posts, showcase content, a new challenge, or a fix to existing seed text or code.
---

# Seed content (js/data.js)

`js/data.js` is the "database" every visitor starts with. It's merged with the visitor's own data at runtime (never copied into storage), so edits reach everyone on their next load. It's what graders and classmates see first: every post should read like a real, thoughtful student or educator wrote it, and every piece of code in it must be correct.

## Shapes

```js
// users: sorted by rep, descending
{ username: 'sekar.ui', role: 'student' | 'educator' | 'developer', rep: 655, joinedDaysAgo: 210, bio: '…', solved: ['challenge-islands'],
  staff: 'admin' | 'moderator' /* optional: shows a staff badge; an admin can change it locally */ }

// awards: tracks with five thresholds each (bronze → diamond), shown on profiles and in the guidelines
{ id: 'helper', label: 'Helper', icon: 'check-circle', unit: ['best answer', 'best answers'], steps: [1, 3, 10, 25, 50], desc: '…' }

// posts: ageMin = minutes ago (use the H = 60 and D = 24 * H constants)
{ id: 'kebab-id', author, category: 'help' | 'challenge' | 'idea' | 'project' | 'discussion' | 'resource',
  score, ageMin, languages: ['python'], tags: ['kebab-tag'], accepted: 'c-xx-1' /* optional */,
  title: '…', body: `Markdown…` }

// comments: parentId null for top level
{ id: 'c-xx-1', postId, parentId, author, score, ageMin, body: '…' }
```

Challenges also have `challenge: { difficulty, solvedBy, params, fn: { python, javascript }, tests: [{ args: [...], expected }] }`. Copy an existing challenge and keep its structure.

## Rules for good seed content

- **Run or compile every snippet** before adding it, and make sure the post's claims about output match: `node` for JavaScript, `python3` for Python, `g++`/`go`/`javac` where available. Python and JavaScript blocks get a Run button, so make them self-contained (define what they use, print something).
- **Every new challenge** needs reference solutions in both languages added to `REFS` in `tools/test/refs.js`, and `npm --prefix tools test -- refs` must pass. Include edge cases in the tests (empty input, one element, duplicates).
- **Facts must be true**: library names, flags, versions, error codes. If unsure, leave it out.
- **Spread it out**: mix categories, languages, ages (minutes to weeks) and authors. Give some posts accepted answers, some none. Replies come after what they reply to.
- **Voice**: plain, specific, friendly. Questions show what was tried and what happened. Answers explain *why*, then show the fix. No filler, no fake drama, nothing that impersonates a real person.
- **Markdown inside template literals**: use `~~~lang` fences, escape backticks as `` \` ``, never write `${`, and double backslashes in code (`"\\n"` shows `\n`).
- Use only languages from the `languages` list and existing authors (or add a user first).

## Check

```bash
node tools/check-seed.js                  # ids, authors, categories, languages, comment order, accepted answers, refs, ${
npm --prefix tools test -- smoke refs     # pages still render; challenges solvable
```

The PostToolUse hook runs `check-seed.js` after every edit to `js/data.js`. Then open a couple of the new posts (`post.html?id=…`) in screenshots or the `features` suite to see they render well.
