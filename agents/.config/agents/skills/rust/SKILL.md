---
name: rust
description: Rust coding, FFI, and testing conventions. Use when writing, changing, or reviewing Rust code, bindings, or wrappers over foreign libraries.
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

## FFI

- Generate `-sys` declarations from headers with bindgen instead of writing them by hand, because hand declarations drift from headers; hand-declare only symbols with no header, and scope `allow` attributes to the generated module.
- Keep raw pointers and opaque handles inside the unsafe boundary and bind each stateful FFI call to the type that owns the handle, because types and borrows let the compiler prevent caller misuse.
- Do not expose an `unsafe fn` when safe types or borrows can enforce the contract, because pushing invariants onto callers invites misuse.
- On every `unsafe` block, write a `SAFETY` comment citing the compiler-unchecked facts and their source (header, source line, or disassembly address), because reviewers verify soundness against the foreign library.
- Mark a foreign function `C-unwind` only when the library can unwind across it (such as C++ exceptions), because unnecessary unwind ABIs misstate the contract.
