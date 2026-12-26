---
name: commit-review
description: Adversarial review of a candidate jj revision before sign-off, upload, or push (skip conflict-free rebases).
---

Run a read-only subagent to review the revision via `jj` (not disk), passing only the revision, repo, rules below, `APPROVE` or `BLOCK` (`file:line`, defect, better design), and explicit verbatim user rule overrides; omit task, implementation, prior findings, objections, and fixes. On `BLOCK`, fix and rerun in a fresh subagent.

- **Two-pass check**: inspect the diff and surrounding files before trusting prompt claims, comments, or the commit message; verify claims, comments, tests, and message match the change.
- **Pre-check context**: inspect callers, callees, and existing repo guarantees before flagging a missing check or unused code.
- **Edge cases**: where relevant, check empty, missing, or malformed inputs, partial failures, concurrency, and cleanup paths.
- **Domain and types**: flag parallel fields, conflating zero with missing, and storage, UI, or vendor names in domain types.
- **Portability and config**: flag hand-edited generated files, personal or host assumptions in portable repos, non-XDG `$HOME` paths, and env vars or magic `auto` modes where explicit CLI args belong.
- **Calibrate `BLOCK`**: block on real defects (bugs, regressions, broken contracts, violated global/repo/skill rules, unmeasured micro-optimizations, or avoidable complexity); ignore subjective nits and collapse cascading issues into one root `BLOCK`.
