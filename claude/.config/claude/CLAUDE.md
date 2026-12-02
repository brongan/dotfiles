@/home/brong/.config/AGENTS.md
@/home/brong/.config/agents/home.md

## Prose and commit messages

- Have a non-Claude subagent write and edit commit messages, PR descriptions, and code comments in place (`jj describe -r <rev> -m`, PR update command, or file edits), passing only the repo, revision, targets, and raw facts or reason; never paste, re-wrap, or conflict-merge comments yourself, because Claude speaks claudeish and extra notes get copied.
- For commit messages, delegate via `delegate_task` (`mode: "wait"`) on `codex`/`gpt-6-luna` with the template below, because Luna finishes inside one turn without prompting on `jj`, Codex rules allow commands starting with `jj`, and its sandbox cannot write files to the repo.

Commit message template:

```text
Write the commit message for <rev> in <repo> with the commit-messages skill using one plain `jj describe -r <rev>` command with one `-m "<part>"` per part. Do not delegate.

Reason: <why the change is needed>
```
