---
name: commit-review
description: Adversarial review of a candidate jj revision before sign-off.
---

Run a read-only subagent (fast model; frontier for high-risk diffs) for an adversarial review of the revision via `jj` (not disk), passing only that task, the revision, the repo, and the `APPROVE` or `BLOCK` (`file:line`, defect, better design) format. On `BLOCK`, fix and rerun in a fresh subagent.
