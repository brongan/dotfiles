---
name: github
description: GitHub PR links, creation, checks, merges, and gh queries.
---

# GitHub

- **PR references:** Write GitHub PRs as markdown links (`[#1069](https://github.com/<owner>/<repo>/pull/1069)`), never a bare `#1069`, because bare numbers do not link outside GitHub.
- **CLI limits:** Pass `--limit 1000` to `gh` list and search commands, because they return 30 results by default and drop the rest without warning.

1. **Local CI:** Run the commands from `.github/workflows/ci.yml` on the candidate revision before pushing.
2. **Draft:** Once local tests pass, push to the user's fork and open a draft PR with `gh pr create --draft`, then report the PR URL. The user decides when a PR is ready, so run `gh pr ready` only with explicit approval.
3. **Description:** Start from the commit message (`gh pr create --fill`) and wrap symbols already in the text in backticks, because the commit message already summarizes the change concisely. Keep each paragraph on one unwrapped line, because GitHub renders every newline. Keep the body scoped to this PR and public links, because PR descriptions are public and standalone. Add extra Markdown (tables, Mermaid diagrams, or links to specs and divergences) only when the commit message alone leaves reviewers without needed context.
4. **CI:** Before requesting review, run `gh pr checks <n> --watch` and trigger unrun checks until all pass. Do not rebase conflict-free PRs before review (discards CI).
5. **Merge:** Do not merge a PR while a review thread is unresolved or a request in a review body or PR comment has no answer, because a merge ends the review; approval does not answer them. Read bodies and comments with `gh pr view <n> --json reviews,comments`, and threads with the GraphQL `reviewThreads` field. Never update a PR branch with a merge commit, push a local merge commit, or pass `--auto` without explicit approval. Check allowed merge methods with `gh repo view --json mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed`.
   - **1 commit, direct push to `main` allowed:** If behind `main@origin`, rebase locally (`jj git fetch --remote origin`, `jj rebase -d main@origin`), push the signed commit to the fork, and wait for required checks on that SHA; then fast-forward `main` (`jj bookmark set main -r <rev>`, `jj git push --remote origin -b main`), because `gh pr merge` rewrites the commit or adds a needless merge commit.
   - **1 commit, direct push to `main` blocked:** Run `gh pr merge <n>` with the first allowed flag in order: `--squash --subject "<subject>" --body "<body>"` (verified signature and exact message), `--rebase` (linear history, unsigned), `--merge` (keeps SSH signature).
   - **2 or more commits:** Never fast-forward push directly to `main`, because multi-commit PRs must land through the PR. Run `gh pr merge <n>` with the first allowed flag in order: `--merge` (keeps signatures and groups the PR), `--squash` (when merge commits are disabled), `--rebase` (only when both merge and squash are disabled).
