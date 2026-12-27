---
name: sql
description: SQL schema design, queries, transactions, and ingestion pipelines.
---

## Schema
- Maintain declarative `.sql` schema files without migration scripts on unreleased projects; split schemas by domain and separate distinct entity shapes into dedicated tables instead of sparse tables.
- Enforce data invariants in the schema with `NOT NULL`, `CHECK`, `DOMAIN`, and unique constraints instead of duplicating those checks in application code.
- Prefer natural keys and non-nullable foreign keys unless an optional relation or mutable key justifies a nullable foreign key or surrogate ID; avoid composite string-encoded keys, stored derivable columns, and unjustified indexes.
- Comment non-obvious columns and constraints; never restate column names.

## Queries & Transactions
- Keep SQL in dedicated `.sql` files or a SQL package with one query per function rather than inline in handlers.
- Push filtering, sorting, aggregation, and window calculations into SQL and select only required columns and rows; keep unit conversions and display formatting out of SQL.
- Prefer idempotent `INSERT ... ON CONFLICT ... DO UPDATE` upserts over delete-and-reinsert, never hold transactions across non-database work, and verify live data before adding defensive `COALESCE`.

## Ingestion Pipelines
- Keep raw archive tables isolated to ingestion and idempotent, lossless normalization so rebuilding normalized tables from raw archives reproduces the database; read paths query normalized tables only.
