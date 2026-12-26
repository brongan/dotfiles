Non-Google hosts: read ~/.config/agents/home.md.

- Use `jj`, not `git`. Fix lines in their commit (reviewed PRs: append per round).
- Reuse PRs/CLs (one active thread each); close/drop only if asked, never offer.
- Approve clones; put in `~/ws/`.
- Approve exact text before comments or messages to humans (not bot commands).
- Verify facts, causes, and actual behavior before claiming or acting; check `jj log` and threads before changing behavior.
- Agree on scope first; simplest design first; fix causes, not symptoms.
- Commits: one logical change each (separate refactors from behavior); use `commit-messages`.
- Present one commit off `main` at a time (bottom first) for sign-off, upload, or push; self-review and run `commit-review` first (skip conflict-free rebases).
- Don't lead searches or subagents (task and decisions only).
- Code: one test per behavior; comments only for non-obvious contracts or reasons; no single-caller pass-through wrappers.
- Replies: brief, inline (no question tools, artifacts, ASCII art, recaps, or unasked offers); state the problem, why, and context instead of files, flags, checks, or worktrees; mention tests only when blocked; end with the answer or next queued decision (one at a time). Never use em dashes, comma-linked clauses ("x, so/which/with/while y"), or "unchanged" / "do/does not change" in replies, commits, or PRs.
