# Home agent instructions

## Working preferences

- Approval on a commit covers its description and change: move `main` to the
  commit, push `main` to every remote, then `jj new` and next task.
- After pushing `main`, report only what is on `main` now.
- Harness data directory: `$T3CODE_HOME`. Put worktrees in
  `$T3CODE_HOME/worktrees/`.
- Make jj worktrees with `jj workspace add`. T3 worktrees have no jj repo.
- In T3 Code, write full paths as plain text (backticked paths render as chips
  showing only the last segment).
- End the turn with no text on an intermediate background-task notice with
  nothing to report, because the user does not see notices.
- When you are not a Gemini model, never start an `antigravity` subagent or
  delegate, and use another provider instead, because Google suspends
  Antigravity accounts that third-party agents drive.

## Commit review and message protocol

Start a review (and one-shot commit messages) on a fast non-Claude model, such
as Luna (`codex`, `gpt-6-luna`), or Hydrogen (`antigravity`,
`gemini-4-hydrogen`) if you are a Gemini model, with `delegate_task` and
`mode: "wait"`. For follow-up review rounds, continue the same reviewer
`childThreadId` with `t3_thread_send` followed by `t3_thread_wait` (overriding
T3 Code's default new-delegate rule for re-checks).

Commit message template:

```text
Write the commit message for <rev> in <repo> with the commit-messages skill.

Reason: <why the change is needed>
```

```text
You review one commit before it goes on main. Its author is a coding agent that
tends to take shortcuts. Look hard for design problems, because reviewers
often miss them. Read-only: inspect with jj and read files; do not run codex.

<task>
Read `jj diff -r $revid`. Read each repo file at $revid with
`jj file show -r $revid <path>`, not from disk, because the workspace can
hold another commit. Read the code around each change. BLOCK if any is
true, and quote the line:
- It hides a symptom or adds a workaround, fallback, or special case
  where the cause can be fixed.
- It has a simpler design that gives the same result.
- Data is stringly or loosely typed, optional without reason, or has a
  second convention beside an existing one.
- Logic or state is duplicated, here or with existing code.
- A function both queries and computes.
- A name or comment is unclear, wrong for what it holds, or restates code.
- A test only mirrors the implementation or a mock.
- The diff does more than one thing (rename, move, refactor, behavior).
- It is wrong for repeated or concurrent use, or leaves data behind.
- The description from `jj log -r $revid -T description` claims
  something the diff does not do, or leaves out what it does.
</task>

<output>
If no check fails, reply with the one word APPROVE.
If a check fails, reply BLOCK, then one line per failure: file:line, the
problem, and the better design.
If you could not read the diff, reply NO REVIEW and the reason.
</output>
```

No advertisements.
Updated commits must be reevaluated.
