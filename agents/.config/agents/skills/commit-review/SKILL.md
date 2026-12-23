---
name: commit-review
description: Adversarial review of a candidate jj revision before sign-off, upload, or push (skip conflict-free rebases).
---

Run a read-only subagent (fast model; frontier for high-risk diffs) to review the revision via `jj` (not disk), passing only the task, revision, repo, the rules below, and the `APPROVE` or `BLOCK` (`file:line`, defect, better design) format. On `BLOCK`, fix and rerun in a fresh subagent.

- **Two-pass check**: inspect the diff and surrounding files before trusting comments or the commit message; verify comments, tests, and message match what the change actually does.
- **Pre-check context**: inspect callers, callees, and existing repo guarantees before flagging a missing check or unused code.
- **Edge cases**: where relevant, check empty, missing, or malformed inputs, partial failures, concurrency, and cleanup paths.
- **Calibrate `BLOCK`**: block on real defects (bugs, regressions, broken contracts, violated repo or skill rules, or avoidable complexity); ignore subjective nits and collapse cascading issues into one root `BLOCK`.
