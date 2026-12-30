---
name: github
description: GitHub PRs and gh queries.
---

- Link PRs `[#N](url)`. `gh` list/search: `--limit 1000`.
- Fetch `origin` before rebasing or pushing; rebase unstacked PRs onto target on `origin` before pushing unreviewed edits or when approved and behind.
- Open `--draft` using `commit-messages` for title and content, formatting the body in concise Markdown (backticks for symbols, inline spec links, blank line before diagrams, no boilerplate `Why`/`Before`/`After` headings). Use Mermaid diagrams when they help, and back claims with evidence. Amend the commit when editing a 1-commit PR body. Verify the PR body before asking for review; ask before PR templates or mailing a PR (`gh pr ready` plus requesting a reviewer).
- Propose 1 active approver (name, handle, brief reason from permissions/approvals,
  files, load, availability) when mailing unless auto-assigned or none.
- Merge after reviewer approval, passing CI, and no unresolved threads. No local or branch-update merge commits, and no server-side branch updates (use `jj`). Pass `--auto` only with explicit user approval.
  - 1 commit, direct push allowed (check push access and target branch rules, not `rebaseMergeAllowed`): if behind, rebase onto target, push signed to PR head, and re-pass checks; then fast-forward target on `origin` (never `gh pr merge`).
  - 1 commit, direct push blocked: use the first allowed method in `gh pr merge <n>` (`--squash`, `--rebase`, `--merge`).
  - 2+ commits: never direct push; use the first allowed method in `gh pr merge <n>` (`--merge`, `--squash`, `--rebase`).
