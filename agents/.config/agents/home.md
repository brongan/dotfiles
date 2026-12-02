# Home agent instructions

## Working preferences

- For sign-off on the bottom commit, reply with "area: Subject" (change_id) is ready for review; add a brief delta only on re-review, and omit check logs, reviewer rounds, and later commits, because process recaps waste reading time.
- Approval on a commit covers its description and change: move `main` to the commit, push `main` to every remote, then `jj new` and next task.
- After pushing `main`, report only what is on `main` now.
- Harness data directory: `$T3CODE_HOME`. Put worktrees in `$T3CODE_HOME/worktrees/`.
- Make jj worktrees with `jj workspace add`. T3 worktrees have no jj repo.
- In T3 Code, write full paths as plain text (backticked paths render as chips showing only the last segment).
- End the turn with no text on background-task notices and wait-timed-out delegates when there is nothing to report, because notices are hidden and completion wakes the thread.
- Emit no text between tool calls; write one reply when the turn ends, because T3 Code renders each text block as a chat message.
- Ask before delegating to Codex models heavier than Luna (Astra, Sol) or Claude Fable, or starting multi-agent runs, because those burn quota or waste time.
- Local memory index: ~/.local/share/agents/memory/MEMORY.md. Open entries relevant to the current task.

## Commit review runner binding

Run `commit-review` and commit messages via `delegate_task` (`mode: "wait"`) on `codex`/`gpt-6-luna`; escalate FFI, concurrency, schema, or protocol diffs to `claudeAgent`/`claude-opus-5-5` (`mode: "async"`), because Luna finishes inside one turn without prompting on `jj`. When setting a jj commit message via Codex, use one plain `jj describe -r <rev>` command with one `-m "<part>"` per part, because Codex rules allow commands starting with `jj` and its sandbox cannot write files to the repo. After `APPROVE`, request user sign-off on the bottom commit.
