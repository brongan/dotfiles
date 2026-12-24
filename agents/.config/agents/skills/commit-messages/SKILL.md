---
name: commit-messages
description: Commit messages.
---

- `<area>: <imperative>` (<50 chars), natural English standalone what.
- Body: plain unwrapped prose (no Markdown) answering why (problem, tradeoffs, context); omit if obvious. Lead with a brief what paragraph only when needed; never recap the diff. Describe behavior in plain English; use symbols sparingly. Do not reference issues or other commits.
- Draft non-trivial messages in a fresh reasoning subagent: pass `jj diff` (not `show`) and why.
