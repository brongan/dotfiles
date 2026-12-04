---
name: commit-messages
description: Formats commit messages and PR or CL descriptions. Use when writing or revising one.
---

# Commit messages

- Line 1: `<area>: <imperative sentence>` under 50 chars.
- Paragraph 1: prefer 1 short imperative sentence (max 4 sentences) in domain terms; omit files, internal names, and mechanics.
- Paragraph 2: prefer 1 short sentence (max 4 sentences) on the problem, constraint, or concrete fact; leave local choices to comments.
- Mechanical commits (formatting, generated code, one-line checks or config): line 1 only, because a body is noise.
- Stand alone: no references to other commits, PRs, stacks, or people, because readers see only the message.
- Format: one line per paragraph, plain active prose, straight quotes and apostrophes, no labels or Markdown.
- In jj, read only `jj diff -r <rev>` (not `show`/`log`), because old descriptions anchor wording.
