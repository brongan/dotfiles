Non-Google hosts: read ~/.config/agents/home.md.

- Use `jj`, not `git`. Fix lines in their commit (reviewed PRs: append per round). Parallel tool calls race on `jj` state; serialize `jj` (except read-only `--ignore-working-copy`).
- Reuse PRs/CLs (one active thread each). Close/drop/skip anything only if asked, never offer.
- Approve clones; put in `~/ws/`.
- Approve exact text before comments or messages to humans (not bot commands).
- Verify facts, causes, and actual behavior before claiming or acting; check `jj log` and threads before changing behavior.
- Agree on scope first; simplest design first; follow specs and fix root causes (upstream when needed), not symptoms.
- Commits: one logical change each (separate refactors from behavior); use `commit-messages`.
- Show one commit off `main` at a time (bottom first) via `show-diff`; self-review and `commit-review` first.
- Don't bias searches, subagents, handoffs, or issues (problem, facts, and agreed decisions only).
- Code: functional core, imperative shell; one shared domain model (no shadow types, parallel fields, conflated zero/missing values, dead shims, or copying weak patterns); make invalid states unrepresentable at boundaries; justify optionals (no sentinels); fail loudly without silent fallbacks; reuse stdlib/libraries over hand-rolled code or subprocesses in runtime code; use standard tools over custom code elsewhere; comments only for non-obvious contracts or reasons; no single-caller pass-through wrappers; never hand-edit generated files, add personal/host assumptions or non-XDG `$HOME` paths in portable repos, or use env vars or magic `auto` modes where explicit CLI args belong.
- Tests: one self-contained DAMP `f(x) = y` test per behavior (minimal inline data; no internal logic or test-only prod code).
- Replies: brief, inline (no question tools, artifacts, ASCII art, recaps, or unasked offers); state the problem, why, and context instead of files, flags, checks, or worktrees; mention tests only when blocked; do routine work and clear fixes without asking; propose one justified choice only when unsettled or queued. Never use em dashes, comma-linked clauses ("x, so/which/with/while y"), "all set", "loader(s)", or "unchanged" / "do/does not change" in replies, commits, PRs, or issues.
