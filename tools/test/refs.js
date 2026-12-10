// Runs a reference solution for every seeded challenge, in both languages, through the real runner.
const { serve, launch, newPage } = require('./lib');

const REFS = {
  'challenge-balanced-brackets': {
    python: `def is_balanced(s):
    pairs = {")": "(", "]": "[", "}": "{"}
    st = []
    for c in s:
        if c in "([{":
            st.append(c)
        elif not st or st.pop() != pairs[c]:
            return False
    return not st`,
    javascript: `function isBalanced(s) {
  const pairs = { ")": "(", "]": "[", "}": "{" };
  const st = [];
  for (const c of s) {
    if ("([{".includes(c)) st.push(c);
    else if (st.pop() !== pairs[c]) return false;
  }
  return st.length === 0;
}`,
  },
  'challenge-lis': {
    python: `from bisect import bisect_left
def length_of_lis(nums):
    tails = []
    for x in nums:
        i = bisect_left(tails, x)
        if i == len(tails):
            tails.append(x)
        else:
            tails[i] = x
    return len(tails)`,
    javascript: `function lengthOfLis(nums) {
  const tails = [];
  for (const x of nums) {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < x) lo = m + 1; else hi = m; }
    tails[lo] = x;
  }
  return tails.length;
}`,
  },
  'challenge-rle': {
    python: `def encode(s):
    out = []
    i = 0
    while i < len(s):
        j = i
        while j < len(s) and s[j] == s[i]:
            j += 1
        out.append(s[i] + str(j - i))
        i = j
    return "".join(out)`,
    javascript: `function encode(s) {
  let out = "";
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j < s.length && s[j] === s[i]) j++;
    out += s[i] + (j - i);
    i = j;
  }
  return out;
}`,
  },
  'challenge-merge-intervals': {
    python: `def merge_intervals(intervals):
    out = []
    for s, e in sorted(intervals):
        if out and s <= out[-1][1]:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out`,
    javascript: `function mergeIntervals(intervals) {
  const out = [];
  for (const [s, e] of [...intervals].sort((a, b) => a[0] - b[0])) {
    if (out.length && s <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], e);
    else out.push([s, e]);
  }
  return out;
}`,
  },
  'challenge-islands': {
    python: `def count_islands(grid):
    seen = set()
    n = 0
    for r in range(len(grid)):
        for c in range(len(grid[r])):
            if grid[r][c] == 1 and (r, c) not in seen:
                n += 1
                stack = [(r, c)]
                seen.add((r, c))
                while stack:
                    y, x = stack.pop()
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = y + dy, x + dx
                        if 0 <= ny < len(grid) and 0 <= nx < len(grid[ny]) and grid[ny][nx] == 1 and (ny, nx) not in seen:
                            seen.add((ny, nx))
                            stack.append((ny, nx))
    return n`,
    javascript: `function countIslands(grid) {
  const seen = new Set();
  let n = 0;
  for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid[r].length; c++) {
    if (grid[r][c] !== 1 || seen.has(r + ',' + c)) continue;
    n++;
    const stack = [[r, c]];
    seen.add(r + ',' + c);
    while (stack.length) {
      const [y, x] = stack.pop();
      for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ny = y + dy, nx = x + dx;
        if (ny >= 0 && ny < grid.length && nx >= 0 && nx < grid[ny].length && grid[ny][nx] === 1 && !seen.has(ny + ',' + nx)) {
          seen.add(ny + ',' + nx);
          stack.push([ny, nx]);
        }
      }
    }
  }
  return n;
}`,
  },
  'challenge-edit-distance': {
    python: `def edit_distance(a, b):
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1]))
        prev = cur
    return prev[len(b)]`,
    javascript: `function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
    prev = cur;
  }
  return prev[b.length];
}`,
  },
};

(async () => {
  const srv = await serve();
  const browser = await launch();
  const page = await newPage(browser);
  await page.goto('http://localhost:8790/post.html?id=challenge-lis');
  let bad = 0;
  const ids = await page.evaluate(() => Findit.db.posts().filter((p) => p.challenge).map((p) => p.id));
  for (const id of ids) {
    for (const lang of ['javascript', 'python']) {
      if (!REFS[id]) { console.log('XX no reference for', id); bad++; continue; }
      const r = await page.evaluate(async ({ id, lang, code }) => {
        const p = Findit.db.post(id);
        const res = await Findit.runner.run({ language: lang, code, fn: p.challenge.fn[lang], tests: p.challenge.tests });
        return { status: res.status, passed: res.passed, total: p.challenge.tests.length, fails: res.tests && res.tests.filter((t) => t.status !== 'pass'), error: res.error };
      }, { id, lang, code: REFS[id][lang] });
      const ok = r.status === 'ok' && r.passed === r.total;
      if (!ok) bad++;
      console.log((ok ? 'ok ' : 'XX ') + id.padEnd(28) + lang.padEnd(11) + r.passed + '/' + r.total + (ok ? '' : ' ' + JSON.stringify(r)));
    }
  }
  console.log(page.errors.length ? page.errors.join('\n') : 'no console errors');
  console.log(bad ? bad + ' FAILED' : 'ALL REFERENCE SOLUTIONS PASS');
  if (bad) process.exitCode = 1;
  await browser.close();
  srv.close();
})();
