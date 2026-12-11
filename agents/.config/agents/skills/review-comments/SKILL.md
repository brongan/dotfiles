---
name: review-comments
description: Human reviewer comments on CLs or PRs (not self-review).
---

# Review comments

Show one comment at a time with:
1. the comment, quoted, with its author,
2. why the fix is correct, with the rule and its link if one applies,
3. the code and test diff,
4. the proposed reply to the reviewer.

After the user approves, apply, push or upload the fix, and wait for the push to finish before posting the reply. On GitHub, append one commit per feedback round instead of rewriting reviewed commits, because rewrites break incremental diffs.
