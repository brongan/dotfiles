---
name: commit-messages
description: Commit messages.
---

- `<area>: <imperative>` (<50 chars), natural English standalone what.
- Body: direct, active unwrapped prose (no Markdown) stating concrete problems, constraints, or tradeoffs affirmatively; omit only for mechanical commits. Use short, plain-English sentences without jargon or long lists; use symbols sparingly. Do not restate the subject or diff, or reference issues or other commits.
- Draft non-trivial messages in a fresh reasoning subagent: pass `jj diff` (not `show`) and raw facts (problem, constraints, tradeoffs; no draft prose); have it verify claims against the diff.
