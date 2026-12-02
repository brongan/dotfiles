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

## Commit review and message protocol

Run reviews and commit messages via `delegate_task` (`mode: "wait"`) on `codex`/`gpt-6-luna`; escalate FFI, concurrency, schema, or protocol diffs to `claudeAgent`/`claude-opus-5-5` (`mode: "async"`), because Luna finishes inside one turn without prompting on `jj`.

Commit message template:

```text
Write the commit message for <rev> in <repo> with the commit-messages skill. Do not delegate.

Reason: <why the change is needed>
```

Pass paths to applicable standards, skills, and wrapped library sources in the review prompt; the reviewer has no parent context or memory.

```text
You review one commit before it goes on main. Its author is a coding agent that tends to take shortcuts. Look hard for design problems, because reviewers often miss them. Read-only: inspect with jj and read files; do not delegate.

<task>
Read `jj diff -r $revid`. Read each repo file at $revid with `jj file show -r $revid <path>`, not from disk, because the workspace can hold another commit. Read the code around each change. BLOCK if any is true, and quote the line:
- It breaks a rule in the repo, skills, or listed standards.
- It hides a symptom or adds a workaround, fallback, or special case where the cause can be fixed.
- It has a simpler design that gives the same result.
- Data is stringly or loosely typed, optional without reason, or has a second convention beside an existing one.
- Logic or state is duplicated, here or with existing code.
- A function both queries and computes.
- A name or comment is unclear, wrong for what it holds, or restates code.
- A test only mirrors the implementation or a mock.
- The diff does more than one thing (rename, move, refactor, behavior).
- It is wrong for repeated or concurrent use, or leaves data behind.
- The description from `jj log -r $revid -T description` claims something the diff does not do, or leaves out what it does.
</task>

<output>
If no check fails, reply with the one word APPROVE.
If a check fails, reply BLOCK, then one line per failure: file:line, the problem, and the better design.
If you could not read the diff, reply NO REVIEW and the reason.
</output>
```

No advertisements.
Updated commits must be reevaluated.
