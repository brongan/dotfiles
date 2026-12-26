---
name: rust
description: Rust and FFI conventions.
---

## Types & Style
- Prefer crates over hand-rolled code; encode remaining invariants in types and typestate instead of runtime checks or doc warnings.
- Accept exact input types and typed wire models instead of unvalidated strings or constant-value fields; borrow or wrap foreign refcounts instead of cloning.
- Pick the minimal ownership type that matches the lifetime and pinning contract; use nightly features directly in nightly crates instead of type-system workarounds.
- Treat `pub(crate)`/`pub(super)` as a layering fault; never widen visibility for tests.
- Keep `use` imports at file top (except rare commented trait scoping); drop unnecessary `mut`, `clone`, dead bindings, and unused dependencies.

## Errors
- Use `thiserror` with one variant per cause in libraries instead of catch-all strings; fail loudly on startup with no silent fallbacks or unasked retries.
- Propagate errors with `?` (including in tests); use `expect` (never bare `unwrap`) only on provably infallible branches with a proof comment and short message, never on caller-triggerable conditions.

## Unsafe & FFI
- Follow `unsafe-rust-review` for every `unsafe` surface (including tests) and every safe wrapper around `unsafe`.
- Isolate a thin `unsafe` layer in private modules around a safe core; put `#![forbid(unsafe_code)]` on safe crates or crate-level `#![deny(unsafe_code)]` with targeted `#[allow(unsafe_code)]` on the private `unsafe` module; keep one unsafe op per `unsafe` block with safe setup in `let` bindings outside.
- Deny `unsafe_op_in_unsafe_fn`, `clippy::multiple_unsafe_ops_per_block`, and `clippy::undocumented_unsafe_blocks`; never suppress `clippy::missing_safety_doc` on hand-written code; scope `allow` attributes to generated `bindgen` modules.
- Generate `-sys` bindings with `bindgen` (keep headerless manual bindings in separate commits; never overwrite or hand-rewrite generated bindings); fix upstream header bugs by patching the pinned source with proof instead of `build.rs` workarounds.
- Cite header/source/disassembly in FFI `SAFETY` comments; mark functions `C-unwind` only if they can unwind.

## Tests & Doctests
- Put `#[cfg(test)]` in adjacent `*_tests.rs`; write self-contained DAMP tests with explicit arrange/act/assert, no loops or logic, and no shared test inputs or implicit setup.
- Isolate process state with `cargo-nextest` instead of global synchronized singletons; keep real test data in files instead of inline string blobs.
- Add rustdoc usage examples (with `?`; `no_run` only when external runtime resources are absent; never `ignore`) on crate roots and non-trivial public items.
