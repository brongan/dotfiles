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

- Inspect the given `jj` revision in the given repo via `jj <subcommand> --ignore-working-copy` (not disk). Do not edit files. Pin the full hex `<commit_id>` first (`jj log -R <repo> -r <rev> --no-graph -T 'commit_id ++ "\n"' --ignore-working-copy`) and pass `-r <commit_id>` to later `jj` commands.
- **Load skills**: list touched files (`jj diff --summary`), then read `commit-messages` and every skill that applies to them.
- **Description first**: before opening the diff, read only the description (`jj log -T description`, never `jj show`) and audit clarity and description rules (check a missing body against the diff).
- **Challenge necessity**: before auditing implementation details, question whether the new code should exist at all; `BLOCK` custom code that standard tools eliminate.
- **Challenge design**: before auditing implementation details, challenge the commit's scope, data model, abstractions, and test structure from first principles rather than accepting a weak shape or patching it with extra code or validation.
- **Code pass**: inspect the diff and surrounding files before trusting claims, comments, or the commit message; verify claims, comments, tests, and message match the change and primary sources.
- **Pre-check context**: inspect callers, callees, sibling code, and repo guarantees before flagging a defect or accepting hand-rolled logic.
- **Calibrate `BLOCK`**: audit the whole change for any real defect (not only listed examples: bugs, edge cases like empty/missing/malformed inputs, partial failures, concurrency, and cleanup paths, regressions, broken contracts, unmeasured micro-optimizations, or avoidable complexity); block every violated global/repo/skill rule unless waived by an `override:`; collapse cascading issues into one root `BLOCK`.
- Reply `APPROVE <commit_id>` or `BLOCK` (`file:line`, defect, better design).
