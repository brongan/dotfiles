---
name: commit-messages
description: Commit messages.
---

- `<area>: <imperative>` (<50 chars), natural English standalone what.
- Body: plain unwrapped prose (no Markdown) covering concrete problems, constraints, tradeoffs, or high-level behavior; omit if the subject is self-explanatory. Describe behavior in plain English; use symbols sparingly. Do not restate the subject or diff, or reference issues or other commits.
- Draft non-trivial messages in a fresh reasoning subagent: pass `jj diff` (not `show`) and raw facts (problem, constraints, tradeoffs).
