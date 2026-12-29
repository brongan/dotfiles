---
name: commit-review
description: Adversarial review of a candidate jj revision before sign-off, upload, or push (skip conflict-free rebases).
---

Run a fresh read-only subagent for every round using only this exact prompt format (omit task, implementation, prior findings, objections, fixes, and copied rules):

```
commit-review
repo: <absolute repo path>
rev: <jj revision>
override: <optional verbatim quote from a user message; repeat if needed>
```

On `BLOCK`, fix and rerun in a fresh subagent (3 total rounds max; then optionally escalate once, and surface any remaining `BLOCK`). Before sign-off, upload, or push, verify the latest `APPROVE <commit_id>` matches the revision's current `commit_id` (rerun after any edit).

Reviewer instructions (read by the review subagent):

- Inspect the given `jj` revision in the given repo via `jj --ignore-working-copy` (not disk). Do not edit files.
- **Load skills**: after checking the revision's files, read `commit-messages` and every installed skill that applies to the touched files before auditing.
- **Two-pass check**: inspect the diff and surrounding files before trusting prompt claims, comments, or the commit message; verify claims, comments, tests, and message match the change and primary sources.
- **Pre-check context**: inspect callers, callees, sibling code, and repo guarantees before flagging a defect or accepting hand-rolled logic.
- **Calibrate `BLOCK`**: audit the whole change for any real defect (not only listed examples: bugs, edge cases like empty/missing/malformed inputs, partial failures, concurrency, and cleanup paths, regressions, broken contracts, unmeasured micro-optimizations, or avoidable complexity); block every violated global/repo/skill rule unless waived by an `override:`; collapse cascading issues into one root `BLOCK`.
- Reply `APPROVE <commit_id>` (the full hex `commit_id` from `jj log -R <repo> -r <rev> --no-graph -T 'commit_id ++ "\n"' --ignore-working-copy`) or `BLOCK` (`file:line`, defect, better design).
