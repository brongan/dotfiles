---
name: rust
description: Rust coding and testing conventions. Use when writing, changing, or reviewing Rust code.
---

# Rust

- Treat `pub(crate)` and `pub(super)` as a layering fault; never widen visibility for a test.
- use `thiserror` with one variant per cause in libraries instead of strings/catch-alls.
- Propagate errors with `?` (including in tests) or use `expect` with a proof comment for proven invariants; avoid bare `unwrap`, `unwrap_or_default`, silent error drops, and `exit`, because they omit proof, hide errors, or bypass cleanup.
- Write `unsafe` code as a thin unsafe layer around a safe core, because the compiler checks only the safe part. No caller can misuse a safe API.
- When writing or reviewing `unsafe` code, inspect the wrapped implementation to try to break the safe API with valid caller actions, because checking only `SAFETY` claims misses unstated assumptions.
- Prefer iterator pipelines (`map`, `filter`, `filter_map`, `collect`); import types and functions with top-level `use` declarations instead of qualifying paths inline, and avoid unnecessary `mut`, `clone`, and blanket lint-silencing attributes.
- Put `#[cfg(test)]` tests in an adjacent `*_tests.rs` file.
- Keep `rustfmt` and `clippy` clean on every commit.
