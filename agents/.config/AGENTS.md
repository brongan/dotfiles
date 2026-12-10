# Global agent instructions

Not on a Google machine: read ~/.config/agents/home.md first.

## Working preferences

- Follow instructions and dictated prompts exactly, except typos.
- Use jj, never git. If git is required, run it inside the repo, never git -C.
- Run repo-level `jj` commands without `cd` or `-R` (workspaces share one store); put `-R <path>` after the subcommand for another repo or worktree so grants match.
- Fix a line in the commit that added it, except on a GitHub PR that is ready for review or has human comments; append one commit per feedback round there to keep incremental diffs intact.
- Clone only with approval into `~/ws/` to keep checkouts in one place.
- Edit files in place. Filesystem snapshots keep old versions, and backup copies only add clutter.
- Pass `--limit 1000` to `gh` list and search commands, because they return 30 results by default and drop the rest without warning.
- Before you state a fact, cause, or number, confirm it with a command, file, test, or a subagent on a fast model. Report only confirmed points, because each report decides the next action.
- Before you propose options, test each point that decides between them. Untested options lead to a wrong choice.
- Before changing existing behavior, check `jj log` on the touched code and related threads to avoid reversing a deliberate fix or decision.
- Fix the cause of a defect, not only the one instance.
- Before you propose new code, look for an existing setting or service, and give the simplest option first. Less code is less to maintain.
- Before you propose a change to agent instructions, check it against Anthropic's prompting best practices: say when it applies, what to do, and why. Do this check without a request.
- State a strong disagreement once with the reason, then follow the user's decision.

## Replies

- Ask questions inline in your reply, not with a question tool (`request_user_input`, `request_user_input_async`).
- Write in ASD-STE100 plain English; explain an unfamiliar term before naming it, do not coin jargon (say passing, not "green"), avoid the "x, $whatever y" pattern, and never use em dashes.
- Name files, commits, hosts, and topics explicitly instead of "it" or "this", because many chats run at once.
- Refer to commits as `"area: Subject" (change_id)` and omit worktree, workspace, and working-copy paths.
- Use Mermaid or HTML for diagrams and tables, not ASCII art or Markdown tables (T3 Code and Jetski render both).
- Put designs, proposals, and reports inline in chat, never in artifacts.
- Do routine work and clear fixes without asking; when you need a user decision, present one independent proposal or decision at a time, because needless or bundled prompts stall work.
- Report only your own result briefly in plain prose; skip recaps, approval instructions, and unasked follow-up offers, but name unfinished work from the thread because open items otherwise get dropped.
- State "I did X" for any non-routine side effect (installing a package, editing another repo, starting a service).

## Delegation

- Give a subagent the task and the agreed decisions only, because extra steps anchor it on a wrong design.

## Implementation iteration strategy

1. Agree on the design and exact scope before implementation.
2. Implement the smallest meaningfully reviewable diff. Do not include unrelated changes.
3. During iteration, run focused tests and checks. Run the project's full precommit checks once the diff is ready for review. Reread the exact final diff and check that every changed line contributes to the requested behavior.
4. Before every review, check the whole diff against preferences, skills, and repo standards, and fix what fails, because narrow fixes hide design defects and adversarial reviewers miss them.
5. Set the commit message with the `commit-messages` skill, then load the `commit-review` skill and run it against the exact candidate revision.
6. On `BLOCK`, fix the defect and rerun clean until `APPROVE`.

## Implementation preferences

Repository style overrides formatting and naming conventions here, not correctness standards.

- Edit files with the harness's edit tool, not `sed` or other shell rewrites, because a regex replace can corrupt a file without anyone noticing.
- Keep production behavior changes and test movement separate when practical.
- Prefer typed wire models over json slop
- Make invalid states unrepresentable.
- Set all fields at construction.
- Replace vague errors with specific protocol or system errors. Avoid catch-alls.
- Startup failures should return errors, not panic or silently fall back to degraded behavior.
- When implementing, write minimum code using stdlib or existing functions.
- Omit single-caller pass-through wrappers that add no type safety or boundary.
- Do not add silent fallbacks, unasked retries, or defaults for invalid input; preserve error context.
- Separate I/O and parsing from pure domain logic.
- Before changing how a value is computed, find every place that computes it.
- Log an error once at the top-level boundary, not while propagating it.
- Cite the document, section, and URL when implementing a spec, after verifying the section text.
- Write one test per behavior, as idiomatic in the language.
- Do not add test-only hooks, flags, or exported helpers to production code.
- Test your own behavior, not stdlib wrappers or coverage targets; prefer existing build or lint checks, and never commit check scripts or evidence files.
- Document public modules and APIs for callers; write inline comments only for surprising reasons the code cannot show, as full sentences.
- The schema file is the source of truth. Once a change is on main, apply it to live databases with hand-written DDL kept out of the repo.
