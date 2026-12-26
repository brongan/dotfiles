---
name: rust
description: Rust and FFI conventions.
---

## Types & Style
- Encode invariants in types and typestate instead of runtime checks or doc warnings.
- Use typed wire models instead of untyped JSON or constant-value fields; borrow or wrap foreign refcounts instead of cloning.
- Pick the minimal ownership type that matches the lifetime and pinning contract (prefer owned types over `Cow` or `&'a` lifetimes until measured); use nightly features directly in nightly crates instead of type-system workarounds.
- Treat `pub(crate)`/`pub(super)` as a layering fault; never widen visibility for tests.
- Keep `use` imports at file top (except rare commented trait scoping); drop unnecessary `mut`, `clone`, dead bindings, and unused dependencies.

## Errors
- Use `thiserror` with one variant per cause in libraries instead of catch-all strings; fail on startup with no unasked retries.
- Propagate errors with `?` (including in tests); use `expect` (never bare `unwrap`) only on provably infallible branches with a proof comment and short message, never on caller-triggerable conditions.

## Unsafe & FFI
- Follow `unsafe-rust-review` for every `unsafe` surface (including tests) and every safe wrapper around `unsafe`.
- Isolate a thin `unsafe` layer in private modules around a safe core; put `#![forbid(unsafe_code)]` on safe crates or crate-level `#![deny(unsafe_code)]` with targeted `#[allow(unsafe_code)]` on the private `unsafe` module; keep one unsafe op per `unsafe` block with safe setup in `let` bindings outside.
- Deny `unsafe_op_in_unsafe_fn`, `clippy::multiple_unsafe_ops_per_block`, and `clippy::undocumented_unsafe_blocks`; never suppress `clippy::missing_safety_doc` on hand-written code; scope `allow` attributes to generated `bindgen` modules.
- Generate `-sys` bindings with `bindgen` (keep headerless manual bindings in separate commits; never overwrite or hand-rewrite generated bindings); fix upstream header bugs by patching the pinned source with proof instead of `build.rs` workarounds.
- Cite header/source/disassembly in FFI `SAFETY` comments; mark functions `C-unwind` only if they can unwind.

## Docs & Tests
- Document public crates and non-trivial APIs by explaining when to use each item and how items interact (contracts, state transitions, ownership, and error semantics); never restate type names or field trivia, and never strip docs instead of rewriting them.
- Add rustdoc examples only when runnable usage clarifies a non-trivial API (propagate errors with `?`; use `no_run` only when external runtime resources are absent; never `ignore`).
- Put `#[cfg(test)]` in adjacent `*_tests.rs` unless the crate already puts tests inline; isolate process state with `cargo-nextest` instead of global synchronized singletons.
