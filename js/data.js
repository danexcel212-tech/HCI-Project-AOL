/*
 * Findit seed data.
 *
 * There is no back-end: this file is the "database" every visitor starts with.
 * Anything a visitor creates (accounts, posts, comments, votes…) is stored in
 * their browser's localStorage and merged with this data by js/core.js.
 *
 * Times are relative: `ageMin` is "minutes before the visitor's first visit",
 * so the demo always looks alive.
 *
 * Writing posts: bodies are Markdown inside JS template literals.
 *   - Use ~~~ for code fences (``` would need escaping).
 *   - Escape inline code backticks as \`like this\`.
 */
(function () {
  'use strict';

  const categories = [
    {
      id: 'help', label: 'Help Needed', icon: 'lifebuoy',
      desc: "You're stuck on a bug, an error, or a concept.",
      example: 'Why does my binary search loop forever on [1, 2]?',
    },
    {
      id: 'challenge', label: 'Challenge', icon: 'target',
      desc: 'A coding problem with tests that people solve in the browser.',
      example: 'Challenge: Merge Overlapping Intervals',
    },
    {
      id: 'idea', label: 'Idea', icon: 'bulb',
      desc: 'A project or feature idea you want feedback on.',
      example: 'Idea: an app that matches students into study groups',
    },
    {
      id: 'project', label: 'Project', icon: 'rocket',
      desc: 'Show something you built, ask for a review, or find teammates.',
      example: 'I built a Pomodoro timer in Rust — code review welcome',
    },
    {
      id: 'discussion', label: 'Discussion', icon: 'messages',
      desc: 'Open-ended talk: opinions, study habits, careers, comparisons.',
      example: 'Python or C++ as a first language?',
    },
    {
      id: 'resource', label: 'Resource', icon: 'book',
      desc: 'Share a tutorial, book, tool, or cheat sheet that helped you.',
      example: 'Free tools for visualising algorithms',
    },
  ];

  // Colours are GitHub Linguist's, so they look familiar to developers.
  const languages = [
    { id: 'python', label: 'Python', color: '#3572A5', aliases: ['py', 'python3'], runnable: true },
    { id: 'javascript', label: 'JavaScript', color: '#f1e05a', aliases: ['js', 'node', 'nodejs'], runnable: true },
    { id: 'typescript', label: 'TypeScript', color: '#3178c6', aliases: ['ts'] },
    { id: 'java', label: 'Java', color: '#b07219', aliases: [] },
    { id: 'c', label: 'C', color: '#555555', aliases: [] },
    { id: 'cpp', label: 'C++', color: '#f34b7d', aliases: ['c++', 'cxx'] },
    { id: 'csharp', label: 'C#', color: '#178600', aliases: ['c#', 'cs', 'dotnet'] },
    { id: 'go', label: 'Go', color: '#00ADD8', aliases: ['golang'] },
    { id: 'rust', label: 'Rust', color: '#dea584', aliases: ['rs'] },
    { id: 'php', label: 'PHP', color: '#4F5D95', aliases: [] },
    { id: 'ruby', label: 'Ruby', color: '#701516', aliases: ['rb'] },
    { id: 'swift', label: 'Swift', color: '#F05138', aliases: [] },
    { id: 'kotlin', label: 'Kotlin', color: '#A97BFF', aliases: ['kt'] },
    { id: 'sql', label: 'SQL', color: '#e38c00', aliases: ['postgres', 'mysql', 'sqlite'] },
    { id: 'gdscript', label: 'GDScript', color: '#355570', aliases: ['godot'] },
    { id: 'perl', label: 'Perl', color: '#0298c3', aliases: [] },
  ];

  const roles = [
    { id: 'student', label: 'Student' },
    { id: 'educator', label: 'Educator' },
    { id: 'developer', label: 'Developer' },
  ];

  const users = [
    { username: 'prof_satria', role: 'educator', rep: 8930, joinedDaysAgo: 712, bio: 'Lecturer, Algorithms & Data Structures. I post a new challenge most weeks.', solved: [] },
    { username: 'byte_bard', role: 'developer', rep: 5020, joinedDaysAgo: 690, bio: 'Systems programmer. C, Rust, and too many side projects.', solved: ['challenge-lis', 'challenge-edit-distance'] },
    { username: 'raven', role: 'developer', rep: 3412, joinedDaysAgo: 655, bio: 'Backend engineer. Python, Go, Postgres.', solved: ['challenge-merge-intervals'] },
    { username: 'nadia.k', role: 'educator', rep: 2650, joinedDaysAgo: 498, bio: 'Teaching assistant for Intro to Programming. Ask me about debugging.', solved: [] },
    { username: 'dimas.dev', role: 'developer', rep: 2105, joinedDaysAgo: 604, bio: 'Front-end developer and alumnus. Happy to review your projects.', solved: ['challenge-balanced-brackets'] },
    { username: 'kairu', role: 'student', rep: 1240, joinedDaysAgo: 401, bio: 'Second-year CS. Competitive programming, slowly.', solved: ['challenge-balanced-brackets', 'challenge-lis'] },
    { username: 'mizu_', role: 'student', rep: 774, joinedDaysAgo: 298, bio: 'Third-year. Systems and databases.', solved: ['challenge-rle'] },
    { username: 'leafy', role: 'student', rep: 486, joinedDaysAgo: 151, bio: 'Game dev hobbyist (Godot). Pixel art enjoyer.', solved: [] },
    { username: 'arif_h', role: 'student', rep: 395, joinedDaysAgo: 243, bio: 'Final-year student. Machine learning and computer vision.', solved: ['challenge-rle'] },
    { username: 'zenith_cs', role: 'student', rep: 312, joinedDaysAgo: 61, bio: 'First-year CS. Learning Python and asking lots of questions.', solved: ['challenge-balanced-brackets'] },
    { username: 'tara_codes', role: 'student', rep: 88, joinedDaysAgo: 32, bio: 'Learning C and Python. Professional bug collector.', solved: ['challenge-rle'] },
    { username: 'yoga.p', role: 'student', rep: 41, joinedDaysAgo: 12, bio: 'Web dev student, currently learning TypeScript.', solved: [] },
  ];

  const H = 60;
  const D = 24 * H;

  const posts = [
    // ---------------------------------------------------------------- fresh / unanswered
    {
      id: 'big-o-halving', author: 'yoga.p', category: 'help', score: 12, ageMin: 25,
      languages: ['cpp'], tags: ['complexity', 'big-o'],
      title: "What's the time complexity of a loop whose inner loop halves each time?",
      body: `My friend says this is O(n log n) because the outer loop runs log n times. I think it's O(n). Who's right, and how do you work it out?

~~~cpp
int count = 0;
for (int i = n; i > 0; i /= 2) {
    for (int j = 0; j < i; j++) {
        count++;
    }
}
~~~`,
    },
    {
      id: 'recursion-return', author: 'tara_codes', category: 'help', score: 7, ageMin: 45,
      languages: ['python'], tags: ['recursion'],
      title: 'How does recursion "remember" where to go back to?',
      body: `I understand the factorial example, but I don't get *how* the program knows where to continue after the inner call returns:

~~~python
def countdown(n):
    if n == 0:
        print("Liftoff!")
        return
    print(n)
    countdown(n - 1)
    print("back in", n)

countdown(3)
~~~

Why does it print \`back in 1\`, \`back in 2\`, \`back in 3\` at the end, in that order? Where is that information stored?`,
    },

    // ---------------------------------------------------------------- today
    {
      id: 'lis-tle', author: 'kairu', category: 'help', score: 128, ageMin: 2 * H,
      languages: ['cpp'], tags: ['dynamic-programming', 'algorithms'], accepted: 'c-lis-1',
      title: 'Need help with a DP approach for Longest Increasing Subsequence (getting TLE)',
      body: `I'm trying to solve the classic **Longest Increasing Subsequence** problem, but my approach is giving TLE (time limit exceeded) on the bigger tests. The limits are \`n ≤ 200,000\` and 1 second.

~~~cpp
int lis(const vector<int>& a) {
    int n = a.size(), best = 0;
    vector<int> dp(n, 1);            // dp[i] = LIS ending at index i
    for (int i = 0; i < n; i++) {
        for (int j = 0; j < i; j++)
            if (a[j] < a[i]) dp[i] = max(dp[i], dp[j] + 1);
        best = max(best, dp[i]);
    }
    return best;
}
~~~

It's correct on the samples, so I think the logic is fine. It's just too slow. Is there a more efficient approach, or can someone explain why this one is too slow?`,
    },
    {
      id: 'ts-string-or-array', author: 'yoga.p', category: 'help', score: 5, ageMin: 3 * H + 10,
      languages: ['typescript'], tags: ['types'],
      title: 'TypeScript: how do I type a function that takes a string or an array of strings?',
      body: `I want \`normalize("a")\` and \`normalize(["a", "b"])\` to both work and always return \`string[]\`:

~~~typescript
function normalize(input) {
  return Array.isArray(input) ? input : [input];
}
~~~

What's the right type for \`input\`? I tried \`any\` but my lecturer said that's cheating 😄`,
    },
    {
      id: 'study-group-matching', author: 'prof_satria', category: 'idea', score: 89, ageMin: 4 * H,
      languages: [], tags: ['web-dev', 'product'],
      title: 'Project idea: campus study-group matching system',
      body: `Every semester I see the same thing: students who want a study group can't find one, and the groups that do form are usually just friends from the same class.

**The idea:** a small web app where students enter

- the courses they're taking this semester,
- when they're free during the week,
- how they like to study (quiet problem-solving, explaining to each other, exam cramming…),

and the app suggests groups of 3–5 people with overlapping courses and free time.

I'd like this to become a semester project for my web-dev class, so I'm collecting feedback before writing the brief:

1. What would make *you* actually use it instead of a group chat?
2. How should we handle privacy? Should schedules be visible to everyone?
3. Any matching approach you'd recommend for a first version?`,
    },
    {
      id: 'pair-sums-index-error', author: 'zenith_cs', category: 'help', score: 56, ageMin: 6 * H,
      languages: ['python'], tags: ['lists', 'errors'], accepted: 'c-pe-1',
      title: 'How do I fix "IndexError: list index out of range"?',
      body: `I'm writing a function that adds each number to the one after it, and I keep getting this error. The list isn't empty, so I don't understand why the index is out of range.

~~~python
def pair_sums(nums):
    result = []
    for i in range(len(nums)):
        result.append(nums[i] + nums[i + 1])
    return result

print(pair_sums([3, 1, 4, 1, 5]))
~~~

~~~text
Traceback (most recent call last):
  File "main.py", line 7, in <module>
    print(pair_sums([3, 1, 4, 1, 5]))
  File "main.py", line 4, in pair_sums
    result.append(nums[i] + nums[i + 1])
                            ~~~~^^^^^^^
IndexError: list index out of range
~~~

Any help would be appreciated!`,
    },
    {
      id: 'godot-collision', author: 'leafy', category: 'help', score: 143, ageMin: 8 * H,
      languages: ['gdscript'], tags: ['game-dev', 'godot'], accepted: 'c-gd-1',
      title: 'First 2D game in Godot: my player walks straight through walls',
      body: `I'm a beginner making a small top-down game in Godot 4. I'm following a tutorial, but I'm stuck on movement and collision: the player moves fine, but walks straight through the walls.

~~~gdscript
extends CharacterBody2D

@export var speed := 200.0

func _physics_process(delta):
    var direction := Input.get_vector("move_left", "move_right", "move_up", "move_down")
    position += direction * speed * delta
~~~

The walls are a \`TileMapLayer\` I painted. Any tips? And is there anything else I should set up early so I don't have to redo it later?`,
    },
    {
      id: 'comp-arch-resources', author: 'mizu_', category: 'resource', score: 76, ageMin: 10 * H,
      languages: ['c'], tags: ['computer-architecture', 'books'],
      title: 'Computer architecture resources that finally made it click for me',
      body: `I'm taking Computer Architecture next semester and spent the break getting ahead. These are the resources that actually helped, roughly in the order I'd recommend them.

**Beginner-friendly**

- **Nand2Tetris** ([nand2tetris.org](https://www.nand2tetris.org)): you build a computer from NAND gates up to a working CPU, assembler and compiler. Free, project-based, and the biggest "aha" I've had in CS.
- **Ben Eater's 8-bit breadboard computer** ([eater.net/8bit](https://eater.net/8bit)): a video series where he builds a CPU on breadboards. Great for *seeing* buses and control signals.
- ***Code* by Charles Petzold**: a very readable book that goes from Morse code to a working computer.

**Course level**

- ***Computer Organization and Design*** (Patterson & Hennessy, RISC-V edition): the standard textbook, with clear chapters on pipelining and caches.
- ***Computer Systems: A Programmer's Perspective*** (Bryant & O'Hallaron): how C maps to assembly and memory. Pairs well with the CMU 15-213 lectures.

**Tools**

- **Compiler Explorer** ([godbolt.org](https://godbolt.org)): paste C code and see the assembly side by side. Try \`-O0\` vs \`-O2\`.

Anything you'd add? I'm especially looking for good material on caches and virtual memory.`,
    },
    {
      id: 'rust-backend', author: 'raven', category: 'discussion', score: 34, ageMin: 12 * H,
      languages: ['rust', 'python'], tags: ['backend', 'web-dev'],
      title: 'Thoughts on using Rust for backend development?',
      body: `I've mostly used Python (FastAPI) and a bit of C++. I'm curious whether Rust is a good choice for backend work, especially for performance and the learning curve.

For context: it's a side project, a REST API with Postgres and maybe a few thousand users. Is Rust worth it at that scale, or does it only pay off for big systems?`,
    },
    {
      id: 'float-precision', author: 'arif_h', category: 'help', score: 61, ageMin: 17 * H,
      languages: ['javascript'], tags: ['floating-point', 'numbers'], accepted: 'c-fp-1',
      title: 'Why is 0.1 + 0.2 !== 0.3 in JavaScript?',
      body: `I was writing a shopping-cart total for a class project and this check failed:

~~~javascript
const total = 0.1 + 0.2;
console.log(total);
console.log(total === 0.3);
~~~

Is this a bug in JavaScript? How am I supposed to compare money amounts?`,
    },

    // ---------------------------------------------------------------- this week
    {
      id: 'challenge-balanced-brackets', author: 'prof_satria', category: 'challenge', score: 76, ageMin: D + 3 * H,
      languages: ['python', 'javascript'], tags: ['stacks', 'strings'],
      title: 'Challenge: Balanced Brackets',
      body: `Given a string \`s\` containing only the characters \`()[]{}\`, return **true** if every bracket is closed by the same type of bracket, in the correct order.

| Input | Output |
|---|---|
| \`"()[]{}"\` | \`true\` |
| \`"([{}])"\` | \`true\` |
| \`"(]"\` | \`false\` |
| \`"([)]"\` | \`false\` |

An empty string counts as balanced.

**Hint:** which data structure lets you check the *most recent* unmatched opening bracket?`,
      challenge: {
        difficulty: 'easy', solvedBy: 41, params: ['s'],
        fn: { python: 'is_balanced', javascript: 'isBalanced' },
        tests: [
          { args: ['()'], expected: true },
          { args: ['()[]{}'], expected: true },
          { args: ['([{}])'], expected: true },
          { args: ['(]'], expected: false },
          { args: ['([)]'], expected: false },
          { args: [''], expected: true },
          { args: ['(('], expected: false },
          { args: ['}{'], expected: false },
          { args: ['{[]}()'], expected: true },
        ],
      },
    },
    {
      id: 'c-dangling-pointer', author: 'tara_codes', category: 'help', score: 38, ageMin: D + 12 * H,
      languages: ['c'], tags: ['pointers', 'memory'], accepted: 'c-dp-1',
      title: 'Segmentation fault when returning an array from a function in C',
      body: `This compiles (with a warning I ignored 😅) but crashes or prints garbage:

~~~c
#include <stdio.h>

int *make_array(void) {
    int arr[5] = {1, 2, 3, 4, 5};
    return arr;
}

int main(void) {
    int *nums = make_array();
    for (int i = 0; i < 5; i++)
        printf("%d ", nums[i]);
    return 0;
}
~~~

Why doesn't returning the array work?`,
    },
    {
      id: 'sql-left-join', author: 'mizu_', category: 'help', score: 44, ageMin: 2 * D,
      languages: ['sql'], tags: ['databases', 'joins'], accepted: 'c-sql-1',
      title: 'SQL: why does my LEFT JOIN return the same rows as an INNER JOIN?',
      body: `I want to list **all** students, with their grade for course \`CS101\` if they have one. Students without a grade should still appear, with \`NULL\`.

~~~sql
SELECT s.name, g.grade
FROM students s
LEFT JOIN grades g ON g.student_id = s.id
WHERE g.course_code = 'CS101';
~~~

But students without a CS101 grade disappear. It behaves exactly like an INNER JOIN. What am I doing wrong?`,
    },
    {
      id: 'interview-burnout', author: 'arif_h', category: 'discussion', score: 92, ageMin: 2 * D + 8 * H,
      languages: [], tags: ['career', 'interviews'],
      title: 'How do you practise for technical interviews without burning out?',
      body: `Internship applications open soon and I've been doing 3–4 LeetCode-style problems a day. After two weeks I'm exhausted and honestly not sure I'm improving. I forget solutions a few days later.

How do you structure practice so it actually sticks? Do you focus on patterns, specific topics, mock interviews…?`,
    },
    {
      id: 'algo-visualizers', author: 'dimas.dev', category: 'resource', score: 115, ageMin: 3 * D,
      languages: [], tags: ['algorithms', 'tools'],
      title: 'Free interactive tools for understanding algorithms and code',
      body: `A list of tools I keep recommending to juniors. All free, all in the browser:

- **[VisuAlgo](https://visualgo.net)**: animations of sorting, graphs, trees and more, built at NUS. You can step through every operation.
- **[Python Tutor](https://pythontutor.com)**: paste code (Python, Java, C, C++, JavaScript) and watch the stack and heap change line by line. Perfect for understanding references and recursion.
- **[Data Structure Visualizations](https://www.cs.usfca.edu/~galles/visualization/Algorithms.html)** by David Galles: insert into AVL trees, heaps and hash tables and watch them rebalance.
- **[regex101](https://regex101.com)**: explains a regular expression piece by piece and lets you test it live.
- **[Compiler Explorer](https://godbolt.org)**: see the assembly your C, C++ or Rust compiles to.

What's missing from this list?`,
    },
    {
      id: 'challenge-lis', author: 'prof_satria', category: 'challenge', score: 58, ageMin: 3 * D + 5 * H,
      languages: ['python', 'javascript'], tags: ['dynamic-programming', 'binary-search'],
      title: 'Challenge: Longest Increasing Subsequence',
      body: `Given an array of integers \`nums\`, return the length of the longest **strictly increasing** subsequence.

A *subsequence* keeps the original order but may skip elements: \`[3, 6, 2, 7]\` is a subsequence of \`[0, 3, 1, 6, 2, 2, 7]\`.

**Example:** \`[10, 9, 2, 5, 3, 7, 101, 18]\` → \`4\` (for example \`[2, 3, 7, 101]\`).

An O(n²) solution passes the tests here, but try to find the **O(n log n)** one. It's what you'd need for \`n = 200,000\`.`,
      challenge: {
        difficulty: 'medium', solvedBy: 23, params: ['nums'],
        fn: { python: 'length_of_lis', javascript: 'lengthOfLis' },
        tests: [
          { args: [[10, 9, 2, 5, 3, 7, 101, 18]], expected: 4 },
          { args: [[0, 1, 0, 3, 2, 3]], expected: 4 },
          { args: [[7, 7, 7, 7, 7]], expected: 1 },
          { args: [[]], expected: 0 },
          { args: [[5]], expected: 1 },
          { args: [[1, 2, 3, 4, 5]], expected: 5 },
          { args: [[5, 4, 3, 2, 1]], expected: 1 },
          { args: [[3, 10, 2, 1, 20]], expected: 3 },
        ],
      },
    },
    {
      id: 'rust-pomodoro', author: 'byte_bard', category: 'project', score: 47, ageMin: 4 * D,
      languages: ['rust'], tags: ['cli', 'code-review'],
      title: 'I built a terminal Pomodoro timer in Rust (code review welcome)',
      body: `A small weekend project to practise Rust: a Pomodoro timer that runs in the terminal, with a progress bar and a desktop notification when a session ends.

- \`clap\` for command-line arguments (\`pomo --work 25 --break 5\`)
- \`crossterm\` for drawing the progress bar and reading keys (\`p\` pauses, \`q\` quits)
- \`notify-rust\` for the notification

The main loop looks like this, and I'm not sure it's idiomatic:

~~~rust
loop {
    if event::poll(Duration::from_millis(200))? {
        if let Event::Key(key) = event::read()? {
            match key.code {
                KeyCode::Char('p') => paused = !paused,
                KeyCode::Char('q') => break,
                _ => {}
            }
        }
    }
    if !paused {
        remaining = remaining.saturating_sub(last_tick.elapsed());
    }
    last_tick = Instant::now();
    draw(&mut stdout, remaining, total)?;
    if remaining.is_zero() {
        break;
    }
}
~~~

Is polling every 200 ms reasonable, or is there a cleaner pattern?`,
    },
    {
      id: 'java-string-equals', author: 'leafy', category: 'help', score: 29, ageMin: 4 * D + 10 * H,
      languages: ['java'], tags: ['strings', 'oop'], accepted: 'c-js-1',
      title: 'Java: why does == sometimes work for comparing Strings?',
      body: `My teacher said to always use \`.equals()\` for Strings, but this prints \`true\`:

~~~java
String a = "hello";
String b = "hello";
System.out.println(a == b); // true
~~~

…while comparing a String read with \`Scanner\` using \`==\` gives \`false\`, even when I type \`hello\`. Why the difference?`,
    },
    {
      id: 'bisindo-teammates', author: 'arif_h', category: 'project', score: 38, ageMin: 5 * D,
      languages: ['python'], tags: ['machine-learning', 'computer-vision', 'teammates'],
      title: 'Looking for teammates: BISINDO sign-language recognition app',
      body: `I'm starting my final-year project: an app that recognises **BISINDO** (Indonesian Sign Language) alphabet signs from a webcam and turns them into text.

**Plan so far**

- MediaPipe Hands to extract 21 hand landmarks per frame
- A small classifier (starting with a random forest, maybe an LSTM later for moving signs)
- A simple web front end for the demo

I'm looking for **1–2 teammates**, ideally someone comfortable with front-end work, or someone who has collected an ML dataset before. Recording the dataset (lots of people signing each letter) is the biggest job.

Reply here if you're interested or have advice on dataset collection!`,
    },
    {
      id: 'rubber-duck-mode', author: 'kairu', category: 'idea', score: 51, ageMin: 6 * D,
      languages: [], tags: ['learning', 'ai'],
      title: 'Idea: a "rubber duck" mode that asks guiding questions instead of giving answers',
      body: `A lot of my classmates paste every error into an AI chatbot and copy the fix. It works, but a week later they can't solve the same kind of bug on their own.

What if a forum like this had a **rubber duck mode** for Help Needed posts? Before posting, it walks you through questions like:

1. What did you expect to happen, and what actually happened?
2. What's the smallest input that reproduces the problem?
3. What have you already tried?

Half the time you'd find the bug yourself while answering. And if not, your post ends up much easier for others to answer.

Would you use something like this, or would it just be annoying?`,
    },

    // ---------------------------------------------------------------- older
    {
      id: 'git-cheatsheet', author: 'dimas.dev', category: 'resource', score: 83, ageMin: 7 * D,
      languages: [], tags: ['git', 'teamwork'],
      title: "Git cheat sheet for group projects (the commands you'll actually use)",
      body: `Every group project hits the same Git problems. Here's the workflow that saves us the most pain:

~~~bash
# Start a feature on its own branch
git switch -c feature/login-form

# Review changes piece by piece, then commit
git add -p
git commit -m "Add login form validation"

# Get your teammates' latest work without a messy merge commit
git pull --rebase origin main

# Share your branch, then open a pull request
git push -u origin feature/login-form
~~~

**Oops, I…**

| Situation | Command |
|---|---|
| need to switch branches but have unfinished work | \`git stash\`, later \`git stash pop\` |
| want to throw away my changes to one file | \`git restore path/to/file\` |
| committed with the wrong message (not pushed yet) | \`git commit --amend\` |
| want to see what happened | \`git log --oneline --graph --all\` |

**Golden rule:** never rewrite history (\`rebase\`, \`--amend\`, \`push --force\`) on a branch someone else is also using.`,
    },
    {
      id: 'challenge-rle', author: 'nadia.k', category: 'challenge', score: 33, ageMin: 8 * D,
      languages: ['python', 'javascript'], tags: ['strings'],
      title: 'Challenge: Run-Length Encoding',
      body: `Compress a string by replacing each run of repeated characters with the character followed by the length of the run.

| Input | Output |
|---|---|
| \`"aaabccdddd"\` | \`"a3b1c2d4"\` |
| \`"abc"\` | \`"a1b1c1"\` |
| \`""\` | \`""\` |

Every run gets a count, even runs of length 1. The input contains only lowercase letters.`,
      challenge: {
        difficulty: 'easy', solvedBy: 57, params: ['s'],
        fn: { python: 'encode', javascript: 'encode' },
        tests: [
          { args: ['aaabccdddd'], expected: 'a3b1c2d4' },
          { args: ['abc'], expected: 'a1b1c1' },
          { args: [''], expected: '' },
          { args: ['a'], expected: 'a1' },
          { args: ['zzzzzzzzzzzz'], expected: 'z12' },
          { args: ['aabbaa'], expected: 'a2b2a2' },
        ],
      },
    },
    {
      id: 'first-language-debate', author: 'prof_satria', category: 'discussion', score: 67, ageMin: 9 * D,
      languages: ['python', 'cpp'], tags: ['teaching', 'beginners'],
      title: 'Python or C++ as the first language for CS freshmen?',
      body: `Our department is reviewing the intro programming course and the debate is heating up.

- **Python:** students spend their energy on *problem solving* instead of syntax and memory errors.
- **C++:** students learn how memory, types and compilation work from day one, and Python feels easy afterwards.

Students and graduates: which did you start with, and what would you choose looking back?`,
    },
    {
      id: 'challenge-merge-intervals', author: 'prof_satria', category: 'challenge', score: 49, ageMin: 10 * D,
      languages: ['python', 'javascript'], tags: ['sorting', 'arrays'],
      title: 'Challenge: Merge Overlapping Intervals',
      body: `You get a list of intervals \`[start, end]\`, not necessarily sorted. Merge all overlapping intervals and return the result **sorted by start**.

Intervals that only *touch* also merge: \`[1, 4]\` and \`[4, 5]\` become \`[1, 5]\`.

**Example:** \`[[1, 3], [2, 6], [8, 10], [15, 18]]\` → \`[[1, 6], [8, 10], [15, 18]]\``,
      challenge: {
        difficulty: 'medium', solvedBy: 19, params: ['intervals'],
        fn: { python: 'merge_intervals', javascript: 'mergeIntervals' },
        tests: [
          { args: [[[1, 3], [2, 6], [8, 10], [15, 18]]], expected: [[1, 6], [8, 10], [15, 18]] },
          { args: [[[1, 4], [4, 5]]], expected: [[1, 5]] },
          { args: [[]], expected: [] },
          { args: [[[5, 7], [1, 2]]], expected: [[1, 2], [5, 7]] },
          { args: [[[1, 10], [2, 3], [4, 5]]], expected: [[1, 10]] },
          { args: [[[2, 3]]], expected: [[2, 3]] },
        ],
      },
    },
    {
      id: 'challenge-islands', author: 'nadia.k', category: 'challenge', score: 41, ageMin: 12 * D,
      languages: ['python', 'javascript'], tags: ['graphs', 'bfs', 'dfs'],
      title: 'Challenge: Count the Islands',
      body: `You get a grid of \`0\`s (water) and \`1\`s (land). An **island** is a group of land cells connected horizontally or vertically (not diagonally). Return the number of islands.

~~~text
1 1 0 0
1 0 0 1
0 0 1 1
~~~

This grid has **2** islands.`,
      challenge: {
        difficulty: 'medium', solvedBy: 15, params: ['grid'],
        fn: { python: 'count_islands', javascript: 'countIslands' },
        tests: [
          { args: [[[1, 1, 0, 0], [1, 0, 0, 1], [0, 0, 1, 1]]], expected: 2 },
          { args: [[]], expected: 0 },
          { args: [[[0]]], expected: 0 },
          { args: [[[1]]], expected: 1 },
          { args: [[[1, 0, 1], [0, 1, 0], [1, 0, 1]]], expected: 5 },
          { args: [[[1, 1, 1], [1, 0, 1], [1, 1, 1]]], expected: 1 },
        ],
      },
    },
    {
      id: 'challenge-edit-distance', author: 'prof_satria', category: 'challenge', score: 37, ageMin: 14 * D,
      languages: ['python', 'javascript'], tags: ['dynamic-programming', 'strings'],
      title: 'Challenge: Edit Distance',
      body: `Return the minimum number of single-character **insertions**, **deletions** or **substitutions** needed to turn string \`a\` into string \`b\` (the *Levenshtein distance*).

**Example:** \`"kitten"\` → \`"sitting"\` takes **3** edits: k→s, e→i, then insert g.`,
      challenge: {
        difficulty: 'hard', solvedBy: 9, params: ['a', 'b'],
        fn: { python: 'edit_distance', javascript: 'editDistance' },
        tests: [
          { args: ['kitten', 'sitting'], expected: 3 },
          { args: ['', 'abc'], expected: 3 },
          { args: ['abc', ''], expected: 3 },
          { args: ['flaw', 'lawn'], expected: 2 },
          { args: ['intention', 'execution'], expected: 5 },
          { args: ['same', 'same'], expected: 0 },
        ],
      },
    },
  ];

  const comments = [
    // lis-tle
    {
      id: 'c-lis-1', postId: 'lis-tle', parentId: null, author: 'prof_satria', score: 64, ageMin: 95,
      body: `Your DP is correct, but it's O(n²). For n = 200,000 that's about 2·10¹⁰ comparisons, and a judge does roughly 10⁸ simple operations per second.

The standard fix is the O(n log n) "patience sorting" idea. Keep an array \`tails\` where \`tails[k]\` is the **smallest possible last element** of an increasing subsequence of length \`k + 1\`. For each number, binary-search the first tail that is \`>= x\` and replace it, or append if there isn't one:

~~~cpp
int lis(const vector<int>& a) {
    vector<int> tails;
    for (int x : a) {
        auto it = lower_bound(tails.begin(), tails.end(), x);
        if (it == tails.end()) tails.push_back(x);
        else *it = x;
    }
    return tails.size();
}
~~~

\`tails\` stays sorted, so each step is one binary search. Note that \`tails\` is **not** the subsequence itself; only its length is guaranteed to be right.`,
    },
    {
      id: 'c-lis-2', postId: 'lis-tle', parentId: 'c-lis-1', author: 'byte_bard', score: 21, ageMin: 80,
      body: 'Small gotcha: `lower_bound` gives a *strictly* increasing subsequence. If the problem asks for non-decreasing, switch to `upper_bound`.',
    },
    {
      id: 'c-lis-3', postId: 'lis-tle', parentId: 'c-lis-1', author: 'kairu', score: 9, ageMin: 70,
      body: "That makes sense, thank you! Passed all tests in 0.08 s. I didn't realise `tails` wasn't the actual subsequence, which explains why my debug prints looked weird.",
    },
    {
      id: 'c-lis-4', postId: 'lis-tle', parentId: null, author: 'zenith_cs', score: 6, ageMin: 40,
      body: 'If you want to practise this, prof_satria posted it as a challenge you can solve right here: [Longest Increasing Subsequence](post.html?id=challenge-lis)',
    },

    // study-group-matching
    {
      id: 'c-sg-1', postId: 'study-group-matching', parentId: null, author: 'mizu_', score: 18, ageMin: 200,
      body: "I'd use it if it suggested a *time and place* too, not just people. The hardest part of a study group isn't finding people, it's agreeing on when to meet.",
    },
    {
      id: 'c-sg-2', postId: 'study-group-matching', parentId: null, author: 'raven', score: 15, ageMin: 180,
      body: `For v1 I'd skip anything clever. Group by course, then within a course score each pair by the number of overlapping free hours and greedily build groups from the highest-scoring pairs. It's easy to explain to users ("you both have Tuesday afternoons free"), which matters more than an optimal match.

On privacy: show availability only as overlap ("3 shared hours") rather than exposing anyone's full schedule.`,
    },
    {
      id: 'c-sg-3', postId: 'study-group-matching', parentId: 'c-sg-2', author: 'prof_satria', score: 7, ageMin: 150,
      body: 'Showing the overlap instead of the raw schedule is a great idea. Adding that to the brief.',
    },
    {
      id: 'c-sg-4', postId: 'study-group-matching', parentId: null, author: 'leafy', score: 4, ageMin: 90,
      body: "Cold-start problem though: it's useless until lots of people from the same course sign up. Maybe launch it one course at a time, starting with the big first-year classes?",
    },

    // pair-sums-index-error
    {
      id: 'c-pe-1', postId: 'pair-sums-index-error', parentId: null, author: 'raven', score: 31, ageMin: 330,
      body: `The list is fine. The problem is the **last** iteration: with 5 items, \`range(len(nums))\` gives \`i = 0…4\`, and when \`i = 4\` you read \`nums[5]\`, which doesn't exist.

You want one fewer iteration:

~~~python
def pair_sums(nums):
    result = []
    for i in range(len(nums) - 1):
        result.append(nums[i] + nums[i + 1])
    return result

print(pair_sums([3, 1, 4, 1, 5]))  # [4, 5, 5, 6]
~~~

A more "Pythonic" version pairs each item with its neighbour using \`zip\`, so there's no index to get wrong:

~~~python
def pair_sums(nums):
    return [a + b for a, b in zip(nums, nums[1:])]

print(pair_sums([3, 1, 4, 1, 5]))
~~~`,
    },
    {
      id: 'c-pe-2', postId: 'pair-sums-index-error', parentId: 'c-pe-1', author: 'zenith_cs', score: 8, ageMin: 300,
      body: 'Oh, it was the last index all along. The `zip` version is really neat, thanks!',
    },
    {
      id: 'c-pe-3', postId: 'pair-sums-index-error', parentId: null, author: 'nadia.k', score: 12, ageMin: 250,
      body: "Tip for next time: when you get an `IndexError` inside a loop, print `i` and `len(nums)` right before the failing line. You'll usually spot the off-by-one immediately.",
    },

    // godot-collision
    {
      id: 'c-gd-1', postId: 'godot-collision', parentId: null, author: 'dimas.dev', score: 47, ageMin: 450,
      body: `Two things are going on.

**1. Setting \`position\` directly skips collision.** A \`CharacterBody2D\` only collides when it moves through \`move_and_slide()\` (or \`move_and_collide()\`). Set \`velocity\` and let the engine move it:

~~~gdscript
func _physics_process(_delta):
    var direction := Input.get_vector("move_left", "move_right", "move_up", "move_down")
    velocity = direction * speed
    move_and_slide()
~~~

No \`* delta\` here: \`move_and_slide()\` already accounts for it.

**2. Your tiles need collision shapes.** In the TileSet, add a *Physics Layer*, then paint collision polygons onto your wall tiles in the TileSet editor. Make sure the player's **collision mask** includes the layer the walls are on, and that the player has a \`CollisionShape2D\` child.`,
    },
    {
      id: 'c-gd-2', postId: 'godot-collision', parentId: 'c-gd-1', author: 'leafy', score: 12, ageMin: 430,
      body: 'It was both! I had no physics layer on the TileSet at all. Works perfectly now 🎉',
    },
    {
      id: 'c-gd-3', postId: 'godot-collision', parentId: null, author: 'byte_bard', score: 9, ageMin: 300,
      body: 'Something to set up early: name your collision layers in *Project Settings → Layer Names → 2D Physics* ("world", "player", "enemies"…) and define your input actions there too. Untangling unnamed layers across lots of scenes later is painful.',
    },

    // comp-arch-resources
    {
      id: 'c-ca-1', postId: 'comp-arch-resources', parentId: null, author: 'byte_bard', score: 22, ageMin: 560,
      body: "For caches and virtual memory, chapters 6 and 9 of CS:APP are excellent, and the *cache lab* from 15-213 makes it stick. Onur Mutlu's ETH Zürich lectures on YouTube go much deeper if you want more.",
    },
    {
      id: 'c-ca-2', postId: 'comp-arch-resources', parentId: null, author: 'prof_satria', score: 14, ageMin: 500,
      body: "Good list. I'd add *Digital Design and Computer Architecture* by Harris & Harris if you want the hardware side (logic design, HDL) explained gently.",
    },
    {
      id: 'c-ca-3', postId: 'comp-arch-resources', parentId: null, author: 'arif_h', score: 5, ageMin: 200,
      body: 'Saving this. Nand2Tetris is also on Coursera, if you like having deadlines.',
    },

    // rust-backend
    {
      id: 'c-rb-1', postId: 'rust-backend', parentId: null, author: 'byte_bard', score: 19, ageMin: 690,
      body: `I've shipped two services in Rust (axum + sqlx + tokio). Honest summary:

- **Good:** very low memory use, predictable latency, and if it compiles it usually *works*. Whole classes of bugs (null, data races) just don't happen.
- **Cost:** the first few weeks are slow. You'll fight the borrow checker, and compile times are much longer than Python's zero.

At a few thousand users, FastAPI will be fast enough. Pick Rust if you *want to learn Rust*, which is a perfectly good reason for a side project.`,
    },
    {
      id: 'c-rb-2', postId: 'rust-backend', parentId: 'c-rb-1', author: 'raven', score: 6, ageMin: 650,
      body: '"Pick it if you want to learn it" is fair. Did you go with axum or actix-web?',
    },
    {
      id: 'c-rb-3', postId: 'rust-backend', parentId: 'c-rb-2', author: 'byte_bard', score: 8, ageMin: 640,
      body: "axum. It's built by the tokio team and plugs into the `tower` middleware ecosystem. actix-web is great too, but for a first project I find axum's extractors easier to read.",
    },
    {
      id: 'c-rb-4', postId: 'rust-backend', parentId: null, author: 'dimas.dev', score: 4, ageMin: 400,
      body: "sqlx's compile-time checked queries are a killer feature: typos in your SQL become compile errors.",
    },

    // float-precision
    {
      id: 'c-fp-1', postId: 'float-precision', parentId: null, author: 'nadia.k', score: 38, ageMin: 950,
      body: `Not a bug. It's how binary floating point (IEEE 754) works, and you'd see the same in Python, Java or C. \`0.1\` and \`0.2\` can't be stored exactly in binary, just like 1/3 can't be written exactly in decimal, so the sum is \`0.30000000000000004\`.

Two fixes, depending on the situation.

**Comparing floats:** check that they're *close enough* instead of equal.

~~~javascript
const nearlyEqual = (a, b) => Math.abs(a - b) < Number.EPSILON;
console.log(nearlyEqual(0.1 + 0.2, 0.3)); // true
~~~

**Money:** don't use floats at all. Store amounts as whole cents and only format them for display:

~~~javascript
const prices = [1099, 250, 1];          // in cents
const total = prices.reduce((sum, p) => sum + p, 0);
console.log((total / 100).toFixed(2));  // "13.50"
~~~`,
    },
    {
      id: 'c-fp-2', postId: 'float-precision', parentId: 'c-fp-1', author: 'byte_bard', score: 14, ageMin: 900,
      body: 'Worth knowing: `Number.EPSILON` only works as a tolerance for values around 1. For bigger numbers use a relative tolerance, e.g. `Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b))`.',
    },
    {
      id: 'c-fp-3', postId: 'float-precision', parentId: 'c-fp-1', author: 'arif_h', score: 6, ageMin: 800,
      body: 'Switched the cart to cents and the totals are right now. Thanks!',
    },

    // challenge-balanced-brackets
    {
      id: 'c-bb-1', postId: 'challenge-balanced-brackets', parentId: null, author: 'kairu', score: 11, ageMin: D,
      isSolution: true,
      body: `Stack-based, O(n):

~~~python
def is_balanced(s):
    pairs = {')': '(', ']': '[', '}': '{'}
    stack = []
    for ch in s:
        if ch in pairs:
            if not stack or stack.pop() != pairs[ch]:
                return False
        else:
            stack.append(ch)
    return not stack
~~~`,
    },
    {
      id: 'c-bb-2', postId: 'challenge-balanced-brackets', parentId: null, author: 'zenith_cs', score: 3, ageMin: 20 * H,
      body: 'Took me a while to see why `"([)]"` is false. Drawing the stack on paper helped a lot.',
    },

    // c-dangling-pointer
    {
      id: 'c-dp-1', postId: 'c-dangling-pointer', parentId: null, author: 'byte_bard', score: 29, ageMin: D + 11 * H,
      body: `\`arr\` lives in \`make_array\`'s **stack frame**, which is destroyed when the function returns. You're returning a pointer to memory that no longer belongs to you (a *dangling pointer*), so reading it is undefined behaviour: sometimes garbage, sometimes a crash. The warning you ignored was probably \`function returns address of local variable\`.

The usual fixes:

**1. Let the caller own the memory** (often the cleanest):

~~~c
void fill_array(int *out, int n) {
    for (int i = 0; i < n; i++) out[i] = i + 1;
}

int nums[5];
fill_array(nums, 5);
~~~

**2. Allocate on the heap**, and remember to \`free\` it:

~~~c
#include <stdlib.h>

int *make_array(int n) {
    int *arr = malloc(n * sizeof *arr);
    if (!arr) return NULL;
    for (int i = 0; i < n; i++) arr[i] = i + 1;
    return arr;
}
~~~`,
    },
    {
      id: 'c-dp-2', postId: 'c-dangling-pointer', parentId: 'c-dp-1', author: 'tara_codes', score: 7, ageMin: D + 10 * H,
      body: 'So the warning was literally telling me the answer. Lesson learned: compile with `-Wall -Werror`.',
    },
    {
      id: 'c-dp-3', postId: 'c-dangling-pointer', parentId: null, author: 'nadia.k', score: 10, ageMin: D + 2 * H,
      body: 'A classic! Compile with `-Wall -Wextra` from day one. The compiler catches a lot of these before you ever run the program.',
    },

    // sql-left-join
    {
      id: 'c-sql-1', postId: 'sql-left-join', parentId: null, author: 'raven', score: 33, ageMin: 2 * D - 60,
      body: `The \`WHERE\` clause runs **after** the join. For students without a matching grade, \`g.course_code\` is \`NULL\`, and \`NULL = 'CS101'\` isn't true, so \`WHERE\` throws those rows away and undoes the LEFT JOIN.

Move the condition into \`ON\`, so it limits which grades get *joined* instead of which rows are *kept*:

~~~sql
SELECT s.name, g.grade
FROM students s
LEFT JOIN grades g
  ON g.student_id = s.id
 AND g.course_code = 'CS101';
~~~

Rule of thumb: conditions on the **right-hand** table of a LEFT JOIN usually belong in \`ON\`.`,
    },
    {
      id: 'c-sql-2', postId: 'sql-left-join', parentId: 'c-sql-1', author: 'mizu_', score: 5, ageMin: 2 * D - 120,
      body: 'That fixed it. "WHERE runs after the join" is exactly the part I was missing.',
    },

    // interview-burnout
    {
      id: 'c-ib-1', postId: 'interview-burnout', parentId: null, author: 'prof_satria', score: 41, ageMin: 2 * D + 6 * H,
      body: `Fewer problems, more reflection. What I recommend to my students:

1. **Learn patterns, not problems.** Two pointers, sliding window, BFS/DFS, binary search on the answer, DP over prefixes… After each problem, write one sentence: *"This was X because Y."*
2. **Struggle for 25–30 minutes, then read a solution.** Re-solve it from scratch two days later without looking.
3. **Talk out loud.** Interviews test communication as much as code. Explaining your approach to a friend (or a rubber duck) is surprisingly hard the first few times.

One problem done this way beats five rushed ones.`,
    },
    {
      id: 'c-ib-2', postId: 'interview-burnout', parentId: null, author: 'dimas.dev', score: 17, ageMin: 2 * D + 2 * H,
      body: '+1 to mock interviews. The first time someone watches you code, your brain empties. It gets much better after 3–4 sessions. Pair up with a classmate and take turns interviewing each other.',
    },
    {
      id: 'c-ib-3', postId: 'interview-burnout', parentId: 'c-ib-1', author: 'arif_h', score: 6, ageMin: 2 * D + H,
      body: "Re-solving two days later is a great idea. I'll track it with a simple spreadsheet.",
    },
    {
      id: 'c-ib-4', postId: 'interview-burnout', parentId: null, author: 'leafy', score: 3, ageMin: D + 16 * H,
      body: 'Also: sleep. I solved more problems once I stopped doing them at 2 a.m. 😴',
    },

    // algo-visualizers
    {
      id: 'c-av-1', postId: 'algo-visualizers', parentId: null, author: 'zenith_cs', score: 9, ageMin: 2 * D + 18 * H,
      body: 'Python Tutor is how I finally understood recursion. Seeing the frames stack up made it click.',
    },
    {
      id: 'c-av-2', postId: 'algo-visualizers', parentId: null, author: 'nadia.k', score: 11, ageMin: 2 * D + 10 * H,
      body: "I'd add the [Big-O Cheat Sheet](https://www.bigocheatsheet.com) for quick complexity lookups, even though it isn't interactive.",
    },

    // challenge-lis
    {
      id: 'c-cl-1', postId: 'challenge-lis', parentId: null, author: 'kairu', score: 8, ageMin: 30,
      body: "Came here from my TLE thread and solved it with the `tails` + binary search trick. Hint for Python folks: `bisect_left` does the binary search for you.",
    },
    {
      id: 'c-cl-2', postId: 'challenge-lis', parentId: null, author: 'byte_bard', score: 6, ageMin: 3 * D,
      isSolution: true,
      body: `JavaScript version with a hand-written binary search:

~~~javascript
function lengthOfLis(nums) {
  const tails = [];
  for (const x of nums) {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  }
  return tails.length;
}
~~~`,
    },

    // rust-pomodoro
    {
      id: 'c-rp-1', postId: 'rust-pomodoro', parentId: null, author: 'raven', score: 13, ageMin: 4 * D - 6 * H,
      body: `Looks good! Two small things:

1. On **Windows**, crossterm reports both key *press* and *release* events, so \`p\` toggles pause twice. Filter with \`if key.kind == KeyEventKind::Press\`.
2. Polling every 200 ms is fine for a timer. You could separate "tick" and "input" handling for smoother redraws, but for a Pomodoro it isn't worth the complexity.`,
    },
    {
      id: 'c-rp-2', postId: 'rust-pomodoro', parentId: 'c-rp-1', author: 'byte_bard', score: 5, ageMin: 4 * D - 8 * H,
      body: "Didn't know about the Windows press/release thing. Fixed, thanks!",
    },

    // java-string-equals
    {
      id: 'c-js-1', postId: 'java-string-equals', parentId: null, author: 'prof_satria', score: 24, ageMin: 4 * D + 9 * H,
      body: `\`==\` compares **references** (are these the same object?), while \`.equals()\` compares **contents**.

String *literals* are interned: the JVM keeps one shared \`"hello"\` object, so \`a\` and \`b\` point to the same object and \`==\` happens to be true. A String from \`Scanner\` is created at runtime as a new object, so it's a different reference even with the same characters.

So \`==\` "working" for literals is a side effect of interning. Always use \`a.equals(b)\`, or \`Objects.equals(a, b)\` if either could be \`null\`.`,
    },

    // bisindo-teammates
    {
      id: 'c-bi-1', postId: 'bisindo-teammates', parentId: null, author: 'nadia.k', score: 9, ageMin: 4 * D + 20 * H,
      body: 'Cool project! For the dataset, get a *variety* of signers (hand sizes, skin tones, lighting) early on. Models trained on three friends in one room tend to fail at the demo. Also normalise the landmarks relative to the wrist, so the hand\'s position in the frame doesn\'t matter.',
    },
    {
      id: 'c-bi-2', postId: 'bisindo-teammates', parentId: null, author: 'dimas.dev', score: 6, ageMin: 4 * D + 12 * H,
      body: "I can help with the front end. I'll find you on the campus Discord.",
    },

    // rubber-duck-mode
    {
      id: 'c-rd-1', postId: 'rubber-duck-mode', parentId: null, author: 'prof_satria', score: 19, ageMin: 5 * D + 20 * H,
      body: "I'd use this in my classes tomorrow. Those three questions are basically what I ask in office hours.",
    },
    {
      id: 'c-rd-2', postId: 'rubber-duck-mode', parentId: null, author: 'raven', score: 8, ageMin: 5 * D + 10 * H,
      body: "Make it skippable for experienced users and I'm in. Forced wizards get annoying fast.",
    },

    // git-cheatsheet
    {
      id: 'c-gc-1', postId: 'git-cheatsheet', parentId: null, author: 'leafy', score: 12, ageMin: 6 * D + 16 * H,
      body: '`git add -p` changed my life. No more accidentally committing debug prints.',
    },
    {
      id: 'c-gc-2', postId: 'git-cheatsheet', parentId: null, author: 'byte_bard', score: 7, ageMin: 6 * D + 2 * H,
      body: 'If you really must force-push your *own* branch, use `git push --force-with-lease`. It refuses if someone else pushed in the meantime.',
    },

    // challenge-rle
    {
      id: 'c-rle-1', postId: 'challenge-rle', parentId: null, author: 'tara_codes', score: 4, ageMin: 7 * D,
      body: 'Watch out for the last run. My first attempt forgot to add it after the loop ended 😅',
    },

    // first-language-debate
    {
      id: 'c-fl-1', postId: 'first-language-debate', parentId: null, author: 'zenith_cs', score: 15, ageMin: 8 * D + 20 * H,
      body: 'Started with Python. I think it kept me in CS. Friends who started with C++ spent the first month fighting compiler errors, and some switched majors.',
    },
    {
      id: 'c-fl-2', postId: 'first-language-debate', parentId: null, author: 'byte_bard', score: 13, ageMin: 8 * D + 14 * H,
      body: 'Started with C. Painful, but pointers never scared me afterwards. Maybe Python first, then a C course in semester 2 that explicitly says *"now let\'s see what Python was hiding from you"*?',
    },
    {
      id: 'c-fl-3', postId: 'first-language-debate', parentId: 'c-fl-2', author: 'prof_satria', score: 9, ageMin: 8 * D + 10 * H,
      body: "That's close to where we're leaning: Python for CS1, then C in the systems course right after.",
    },
    {
      id: 'c-fl-4', postId: 'first-language-debate', parentId: null, author: 'mizu_', score: 5, ageMin: 7 * D + 12 * H,
      body: 'Python first, but please teach debugging properly. Nobody showed us how to use a debugger until year 2.',
    },
  ];

  window.Findit = window.Findit || {};
  window.Findit.seed = { categories, languages, roles, users, posts, comments };
})();
