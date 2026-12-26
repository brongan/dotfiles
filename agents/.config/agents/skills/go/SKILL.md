---
name: go
description: Go idioms, types, protobuf boundaries, and testing conventions.
---

## Types & Style
- Use typed enums, `time.Duration`, UTC `time.Time` comparisons, typed calendar dates, and fixed-size arrays instead of `any`, raw strings, raw byte slices, or unit-suffixed numeric fields.
- Initialize structs completely in composite literals instead of mutating zero values after creation; avoid all-pointer structs, pointer output parameters, nested anonymous structs, unjustified `omitempty` tags, and single-field wrappers that add no invariants.
- Keep package layout flat without unnecessary `internal/` trees; define methods in the same file as their type, drop type-name prefixes once package-scoped, and avoid gratuitous generics or custom `Scan` methods taking `any`.
- Format affected files with `gofmt` using tabs, use `go run` for development, and wire graceful shutdown on signals.

## Errors & Control Flow
- Return explicit errors or nilable domain types instead of boolean-flag tuples, duplicate-typed tuples, multiple error outputs, or returning both a nil value and a nil error on absent results.
- Never panic in parsing code; avoid `default`, empty `case`, or `fallthrough` arms in `switch` statements, naked or mixed named returns, and sentinel error-classification branches unless callers need distinct recovery paths.

## Wire & HTTP
- Use generated protobuf structs directly for plain optional wire data; mirror with a matching Go value struct only when Go needs required non-pointer fields, methods, or invariants because protobuf structs cannot be copied safely.
- Never place hand-written Go files inside generated protobuf packages; emit app-owned protobuf JSON via `protojson` on generated protobuf messages (not `encoding/json`) and decode external JSON directly with `json.Unmarshal` into typed structs.
- Use `http.Error` directly in handlers instead of shared error-writer wrappers, and keep database driver types and raw JSON unmarshaling out of HTTP serving code.

## Docs & Tests
- Document non-trivial Go functions and domain structs by stating their behavioral contract, bounds, and structural role; never restate identifier names or apologize for Go language rules.
- Match every `*_test.go` file to an existing `.go` source file (no orphan test files); follow Google's Go testing guidance by calling `t.Helper()` in test helpers, comparing whole expected values with `go-cmp` instead of `reflect.DeepEqual` or substring checks, and splitting positive and negative table-driven tests.
- Keep test loops strictly to table-driven case iteration; never add template-HTML scrapers, proto-builder test helpers, or local shadow wire structs in tests.
