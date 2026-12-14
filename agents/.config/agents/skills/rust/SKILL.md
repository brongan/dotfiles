---
name: rust
description: Rust and FFI conventions.
---

- Put `#[cfg(test)]` in adjacent `*_tests.rs`.
- Treat `pub(crate)`/`pub(super)` as a layering fault; never widen visibility for tests.
- FFI: `bindgen` for `-sys`; cite header/source/disassembly in `SAFETY` comments; `C-unwind` only if it unwinds.
- Unsafe Rust: follow `unsafe-rust-review` when authoring or reviewing any `unsafe` surface or safe wrapper around it.
