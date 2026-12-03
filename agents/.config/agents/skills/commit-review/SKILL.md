---
name: commit-review
description: Runs the adversarial commit review and commit-message delegation protocol before presenting or uploading changes. Use on every candidate revision before user review, CL upload, or PR push.
---

# Commit review

Run the commit-message delegation and adversarial review against the exact candidate revision using the runner below. Pass paths to applicable standards, skills, and wrapped library sources in the review prompt; the reviewer has no parent context or memory.

## Commit message template

```text
Write the commit message for <rev> in <repo> with the commit-messages skill. Do not delegate.

Reason: <why the change is needed>
```

## Adversarial review prompt

```text
You review one commit before it lands. Its author is a coding agent that tends to take shortcuts. Look hard for design problems, because reviewers often miss them. Read-only: inspect with jj and read files; do not delegate.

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

## Reruns

- On `BLOCK`, fix the defect and rerun clean without prior findings or rebuttals (cite only file and line on an unedited factual misread), because rebuttals bias later runs to approve.
- Updated commits must be reevaluated.
- No advertisements.

## Runner

If `~/.config/agents/commit-review.md` exists, follow it instead of the default below.

Run `commit-review` and commit messages via `delegate_task` (`mode: "wait"`) on `codex`/`gpt-6-luna`; escalate FFI, concurrency, schema, or protocol diffs to `claudeAgent`/`claude-opus-5-5` (`mode: "async"`), because Luna finishes inside one turn without prompting on `jj`. When setting a jj commit message via Codex, use one plain `jj describe -r <rev>` command with one `-m "<part>"` per part, because Codex rules allow commands starting with `jj` and its sandbox cannot write files to the repo. After `APPROVE`, request user sign-off on the bottom commit.
