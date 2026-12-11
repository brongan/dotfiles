---
name: implementation
description: Use when writing or reviewing code.
---

# Implementation

Repository style overrides formatting and naming conventions here, not correctness standards.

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
- Write comments (including doc comments) as full sentences only for non-obvious contracts or reasons, because repeating surrounding code or comments adds noise and drift.
- The schema file is the source of truth. Once a change is on main, apply it to live databases with hand-written DDL kept out of the repo.
