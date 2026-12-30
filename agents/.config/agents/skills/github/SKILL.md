---
name: github
description: GitHub PRs and gh queries.
---

- Link PRs `[#N](url)`. `gh` list/search: `--limit 1000`.
- Fetch `origin` before rebasing or pushing; rebase unstacked PRs onto target on `origin` before pushing unreviewed edits or when approved and behind.
- Open `--draft` using `commit-messages` for title and content, formatting the body in concise Markdown (backticks for symbols, inline spec links, blank line before diagrams, no boilerplate `Why`/`Before`/`After` headings). Use Mermaid diagrams when they help, and back claims with evidence. Amend the commit when editing a 1-commit PR body. Verify the PR body before asking for review; ask before PR templates or mailing a PR (`gh pr ready` plus requesting a reviewer).
- Propose 1 active approver (name, handle, brief reason from permissions/approvals,
  files, load, availability) when mailing unless auto-assigned or none.
- Merge once reviewers approve and CI passes, or enable `--auto` once marked ready. No merge commits, server-side branch updates, or unresolved threads; update branches with `jj`. 1-commit PRs: fast-forward `main` if allowed.
