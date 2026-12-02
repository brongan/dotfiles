---
name: rust-ffi
description: Rules for writing and reviewing Rust FFI code, bindings, and wrappers over foreign libraries. Use when writing, changing, or reviewing Rust FFI code.
---

# Rust FFI

- Generate `-sys` declarations from headers with bindgen instead of writing them by hand, because hand declarations drift from headers; hand-declare only symbols with no header, and scope `allow` attributes to the generated module.
- Keep raw pointers and opaque handles inside the unsafe boundary and bind each stateful FFI call to the type that owns the handle, because types and borrows let the compiler prevent caller misuse.
- Do not expose an `unsafe fn` when safe types or borrows can enforce the contract, because pushing invariants onto callers invites misuse.
- On every `unsafe` block, write a `SAFETY` comment citing the compiler-unchecked facts and their source (header, source line, or disassembly address), because reviewers verify soundness against the foreign library.
- Mark a foreign function `C-unwind` only when the library can unwind across it (such as C++ exceptions), because unnecessary unwind ABIs misstate the contract.
