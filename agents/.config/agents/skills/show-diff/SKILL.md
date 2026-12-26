---
name: show-diff
description: Show diffs or commit changes to the user.
---

Render soft-wrapped inline HTML word-diffs showing each modified line once in place with red `<del>` strikethrough and green `<ins>` highlights on changed spans, minimal file headers, line numbers, tight context, and the commit message for commits. On mixed commits, collapse lockfiles to a diffstat; for huge non-lockfile diffs, summarize and give bare `jj s <rev>`.
