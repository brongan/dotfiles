---
name: commit-review
description: Adversarial review of a candidate jj revision before sign-off.
---

Run a read-only subagent (fast model; frontier model for high-risk diffs; follow `~/.config/agents/commit-review.md` if present) to inspect the revision via `jj`, not disk, checking diff, message, and skills. Have it reply `APPROVE` or `BLOCK` (`file:line`, defect, better design). On `BLOCK`, fix and rerun clean without prior findings or rebuttals.
