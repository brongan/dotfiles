---
name: commit-messages
description: Commit messages.
---

- Subject: `<area>: <imperative>` (<50 chars), plain-English standalone summary.
- Body (omit only for mechanical commits): direct, active, affirmative unwrapped prose using short, plain-English sentences (plain text, Markdown only in PR or CL bodies; no jargon or long lists). Keep it to one sentence when that covers the why; add more only for concrete background, bugs, constraints, or tradeoffs beyond the subject and diff.
- Use imperative mood when stating what changes and describe only this commit (no claims about later commits). Prefer plain English; name code symbols or file paths only when plain English cannot identify what changed. Do not enumerate changes, restate the subject or diff, write `"X needs Y"` filler, or reference issues or other commits.
- After edits, run `jj st` first, then draft non-trivial messages and rewrites in a fresh read-only reasoning subagent inspecting `jj diff --ignore-working-copy -R <repo> -r <rev>` (not `show`) and `jj file show --ignore-working-copy -R <repo> -r <rev> <path>` for surrounding files (not disk), plus any brief non-diff context without draft prose or prior rejections; verify every claim against the diff.
