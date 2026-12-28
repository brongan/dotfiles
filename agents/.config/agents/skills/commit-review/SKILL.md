---
name: commit-review
description: Adversarial review of a candidate jj revision before sign-off, upload, or push (skip conflict-free rebases).
---

Run a read-only subagent to review the revision via `jj` (not disk), passing only the revision, repo, rules below, `APPROVE` or `BLOCK` (`file:line`, defect, better design), and explicit verbatim user rule overrides; omit task, implementation, prior findings, objections, and fixes. On `BLOCK`, fix and rerun in a fresh subagent.

- **Two-pass check**: inspect the diff and surrounding files before trusting prompt claims, comments, or the commit message; verify claims, comments, tests, and message match the change.
- **Pre-check context**: inspect callers, callees, and existing repo guarantees before flagging a missing check or unused code.
- **Calibrate `BLOCK`**: audit the whole change for any real defect (not only listed examples: bugs, edge cases like empty/missing/malformed inputs, partial failures, concurrency, and cleanup paths, regressions, broken contracts, violated global/repo/skill rules, unmeasured micro-optimizations, or avoidable complexity); ignore subjective nits and collapse cascading issues into one root `BLOCK`.
