# Home agent instructions

## Working preferences

- For sign-off on the bottom commit, reply with "area: Subject" (change_id) is ready for review; add a brief delta only on re-review, and omit check logs, reviewer rounds, and later commits, because process recaps waste reading time.
- Approval covers description and change: if the commit builds, move `main` to it, push `main` to every remote, then `jj new` or next commit; otherwise continue the stack to keep `main` buildable.
- After pushing `main`, report only what is on `main` now.
- Harness data directory: `$T3CODE_HOME`. Put worktrees in `$T3CODE_HOME/worktrees/`.
- If another agent edits the repo, work in your own worktree.
- Make jj worktrees with `jj workspace add`. T3 worktrees have no jj repo.
- After a workspace lands on `main` or is abandoned, run `jj workspace remove <name>` to prevent buildup.
- In T3 Code, write full paths as plain text (backticked paths render as chips showing only the last segment).
- End the turn with no text on background-task notices and wait-timed-out delegates when there is nothing to report, because notices are hidden and completion wakes the thread.
- Emit no text between tool calls; write one reply when the turn ends, because T3 Code renders each text block as a chat message.
- For approval of a system or file change, state each item's host, path, and effect.
- Ask before delegating to a slower or higher-cost model than your own, or starting multi-agent runs, because those burn quota or waste time.
- Local memory index: ~/.local/share/agents/memory/MEMORY.md. Open entries relevant to the current task.
