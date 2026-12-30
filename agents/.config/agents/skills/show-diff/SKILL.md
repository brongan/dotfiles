---
name: show-diff
description: Format commits and diffs for user review.
---

- <=25 non-lockfile changed lines: soft-wrapped HTML word-diff via `html_preview` + `html_render` (never raw HTML in Markdown; fenced `diff` only without `html_render`; modified lines once in place, red `<del>` strikethrough, green `<ins>` highlights, minimal headers, line numbers, tight context, commit message; collapse lockfiles to a diffstat on mixed commits).
- >25: bare `jj` change ID on its own plain line (no backticks, hash, or command) and commit message (one plain-English sentence if title-only or uncommitted); no file/line breakdowns, jargon, or extra summaries.
