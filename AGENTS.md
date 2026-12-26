When editing agent rules or skills (`agents/`, `claude/`, `antigravity/`):

- Never remove or weaken a rule without checking `jj log` for the failure it prevented and verifying the model handles that case without it.
- Record the observed failure in a 1-2 sentence commit body when adding or changing a rule.
