---
name: github
description: GitHub PR links, creation, checks, merges, and gh queries.
---

# GitHub

- **Links:** Format PRs as `[#1069](https://github.com/<owner>/<repo>/pull/1069)`, not bare `#1069` (unlinked outside GitHub).
- **CLI limits:** Pass `--limit 1000` to `gh` list/search commands (default 30 drops extra results silently).
- **Branching:** Branch independent PRs from `main@origin`; rebase stacked PRs onto `main@origin` after the base merges before requesting human review (GitHub diffs unmerged bases).

1. **Local CI:** Pass `.github/workflows/ci.yml` commands before pushing (catches failures locally).
2. **Draft:** Push to the fork, run `gh pr create --draft`, report the URL. Run `gh pr ready` only with explicit approval (opens PR for human review).
3. **Description:** Start from the commit message (`gh pr create --fill`, already concise), backtick existing symbols, keep paragraphs unwrapped (GitHub renders newlines), and keep body PR-scoped with public links (public, standalone). Add tables, Mermaid, or spec/divergence links only when the commit message omits needed reviewer context.
4. **CI:** Pass all checks (`gh pr checks <n> --watch`, triggering unrun ones) before requesting human review. Fetch and rebase unstacked drafts without human comments onto `main@origin` on commit edits (edits already rerun CI), not after conflict-free CI passes (discards CI).
5. **Merge:** Never merge with unresolved GraphQL `reviewThreads` or unanswered requests in `gh pr view <n> --json reviews,comments` (PR approval is not an answer; merge ends human review). Never update a PR branch with a merge commit or push a local merge commit (pollutes PR history), and never pass `--auto` without explicit approval (merges without sign-off). Check `gh repo view --json mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed`:
   - **1 commit, direct `main` push allowed:** If behind `main@origin`, fetch and rebase onto `main@origin`, push signed to the fork, pass required checks on that SHA; fast-forward `main` (`jj bookmark set main -r <rev>`, `jj git push --remote origin -b main`) instead of `gh pr merge` (avoids rewrites and merge commits).
   - **1 commit, direct `main` push blocked:** `gh pr merge <n>` first allowed: `--squash --subject "<subject>" --body "<body>"` (signed, exact message), `--rebase` (linear, unsigned), `--merge` (keeps SSH signature).
   - **2+ commits:** Never direct push (multi-commit PRs must land via PR); `gh pr merge <n>` first allowed: `--merge` (keeps signatures, groups PR), `--squash`, `--rebase`.
