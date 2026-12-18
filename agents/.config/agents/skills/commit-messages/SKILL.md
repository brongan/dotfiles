---
name: commit-messages
description: Commit messages and PR/CL descriptions.
---

- `<area>: <imperative>` (<50 chars), standalone what.
- Body: unwrapped prose answering why (problem, tradeoffs, context); omit if obvious. Lead with a brief what paragraph when the subject cannot cover major changes. Do not reference issues or other commits.
- Draft non-trivial messages in a fresh fast subagent: pass `jj diff` (not `show`) and why (problem, goal, constraints, tradeoffs, links).
