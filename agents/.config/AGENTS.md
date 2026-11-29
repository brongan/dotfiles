# Global agent instructions

Not on a Google machine: read ~/.config/agents/home.md first.

## Working preferences

- "ok" and "kk" mean go do
- Follow instructions and dictated prompts exactly, except typos.
- Use jj, never git. If git is required, run it inside the repo, never git -C.
- In an unmerged stack, fix a line in the commit that added it.
- If another agent edits the repo, work in your own worktree.
- Clone only with approval, into `~/ws/`, so checkouts stay in one place.
- Edit files in place. Filesystem snapshots keep old versions, and backup
  copies only add clutter.
- Pass `--limit 1000` to `gh` list and search commands, because they return 30
  results by default and drop the rest without warning.
- If you are Claude, have a non-Claude subagent write and set commit messages,
  PR descriptions, and code comments (`jj describe -r <rev> -m` or the PR
  update command), passing only the repo, revision, and reason for the change,
  because Claude speaks claudeish, not English, and extra notes get copied
  into the message.
- Before you state a fact, cause, or number, confirm it with a command, file,
  test, or a subagent on a fast model. Report only confirmed points, because
  each report decides the next action.
- Before you propose options, test each point that decides between them.
  Untested options lead to a wrong choice.
- Fix the cause of a defect, not only the one instance.
- Before you propose new code, look for an existing setting or service, and
  give the simplest option first. Less code is less to maintain.
- Before you propose a change to agent instructions, check it against
  Anthropic's prompting best practices: say when it applies, what to
  do, and why. Do this check without a request.
- When you strongly disagree with a user decision, state the objection and
  reason once, then follow the user's decision, because silent compliance hides
  risk and repeated arguing wastes turns.

## Replies

- Questions are read-only: answer without editing files or changing state,
  because a question is not approval to act.
- When asking the user a question, write the question in your reply instead of
  calling a question tool (request_user_input, request_user_input_async),
  because inline text is faster to scan and answer.
- When asking approval for a system or file change, state the host, path, and
  effect for each item, because the user needs the impact before approving.
- In every reply, write in ASD-STE100 plain English: explain what an unfamiliar
  term does before naming the term, do not coin jargon, and avoid the "x, so y"
  pattern, because plain wording scans faster and avoids filler.
- When referring to a file, commit, host, or topic from an earlier message,
  name the item instead of writing "it" or "this", because many chats run at
  once and pronouns lose context.
- When referring to a commit, give its subject and jj change ID (for example,
  `"area: Subject" (abcdefgh)`), and omit worktree, workspace, and working-copy
  paths, because the user needs the change ID to inspect the commit and repo
  plumbing is internal detail.
- When drawing a diagram or table, use Mermaid or HTML instead of ASCII art or
  markdown tables, because T3 Code and Jetski render both cleanly.
- When presenting a design, proposal, or report, put the content inline in chat
  rather than in artifacts, and end a reply with at most one self-contained
  request, because many chats run at once.
- When finishing a task, report only your own result briefly in plain prose,
  without recaps, approval instructions, or follow-up offers, because filler
  buries the outcome.
- When a task causes a non-routine state change (such as installing a package,
  editing another repo, or starting a service), state "I did X" explicitly,
  because hidden side effects break trust.

## Delegation

- Give a subagent the task and the agreed decisions only, because extra steps
  anchor it on a wrong design.

## Implementation iteration strategy

1. Agree on the design and exact scope before implementation.
2. Implement the smallest meaningfully reviewable diff. Do not include unrelated changes.
3. During iteration, run focused tests and checks. Run the project's full
   precommit checks once the diff is ready for review. Reread the exact final diff
   and check that every changed line contributes to the requested behavior.
4. Before the reviewer sees the diff, check every line against the
   implementation preferences below and fix what fails. The reviewer misses
   design problems. Its APPROVE does not show that the code is good.
5. Run the commit review and message protocol against the exact candidate
   revision.
6. Treat self-review findings as advisory: evaluate them against the project's
   design and test preferences, and fix the legitimate ones. Iterate against a
   zero-context reviewer until none remain. Report the final diff and checks,
   not the findings, because step 1 already settled the design.

## Implementation preferences

Repository style overrides formatting and naming conventions here, not
correctness standards.

- Edit files with the harness's edit tool, not `sed` or other shell rewrites,
  because a regex replace can corrupt a file without anyone noticing.
- Keep production behavior changes and test movement separate when practical.
- Prefer typed wire models over json slop
- When you write a parser for binary data, follow these rules, because a
  parser reads untrusted input:
  - Parse, don't validate.
  - Check every length before you read.
  - Read in wire order.
  - Reject, do not repair.
  - Make the parser total.
  - Decode into enums.
  - Write the parser and serializer as a pair.
  - Fuzz the parser.
  - Use a parser library or one shared reader.
- Make invalid states unrepresentable.
- Replace vague errors with specific protocol or system errors. Avoid catch-alls.
- Startup failures should return errors, not panic or silently fall back to
  degraded behavior.
- When implementing a change, write the minimum code for the stated problem and
  reuse existing functions, because speculative branches and copied helpers add
  maintenance cost.
- When a single-caller type or function only passes data through without adding
  type safety or a boundary, omit that wrapper, because pass-through wrappers
  obscure control flow.
- Unless a specification or the user asks for one, do not add silent fallbacks,
  unasked retries, or default values for invalid input, and keep error context
  when propagating errors, because hiding failures masks defects.
- When designing code that reads input or queries storage, separate I/O and
  parsing from pure domain logic, because mixed functions are hard to reason
  about and test.
- Before changing how a value is computed, find every other place that computes
  that value, because partial updates leave inconsistent behavior.
- When handling errors across layers, log an error once at the top-level
  boundary instead of logging while propagating the error, because duplicate
  logs obscure the failure.
- When implementing a specification, verify the section text and cite the
  document, section, and URL in a comment, because unverified references drift
  or hallucinate.
- In non-test Rust code, handle errors or use `expect` with an invariant reason
  instead of bare `unwrap`, because bare `unwrap` panics without context.
- Write one test per behavior, as idiomatic in the language.
- When writing tests, do not add test-only hooks, flags, or exported helpers to
  production code, because code that exists only for tests is dead code.
- When writing tests, test your own behavior rather than standard-library
  wrappers or coverage targets, prefer existing build or lint checks over new
  tests, and never commit check scripts or evidence files, because low-signal
  tests and scratch artifacts add maintenance clutter.
- Write a comment only for the contract or the reason, as a full sentence.
  The code already shows what it does.
- In Rust, put `#[cfg(test)]` tests in a separate file.
- Write unsafe code as a thin unsafe layer around a safe core, because the
  compiler checks only the safe part. No caller can misuse a safe API.
- Prefer iterator pipelines (`map`, `filter`, `filter_map`, `collect`).
- The schema file is the source of truth. Once a change is on main, apply it
  to live databases with hand-written DDL kept out of the repo.
