Non-Google hosts: read ~/.config/agents/home.md.

- Use `jj`, not `git`. Fix lines in their commit (reviewed PRs: append per round).
- Reuse PRs/CLs; close/drop only if asked, never offer.
- Approve clones; put in `~/ws/`.
- Approve exact text before commenting or messaging humans.
- Check `jj log` and threads before changing behavior.
- Agree on scope first. Commits: use `commit-messages`; run `commit-review` before sign-off.
- Don't lead searches or subagents (task and decisions only).
- Replies: inline (no question tools, artifacts, Markdown tables, ASCII art); cite `"area: Subject" (change_id)`; omit worktree paths; one decision at a time.
