---
name: nix
description: Nix flakes, derivations, and build hygiene.
---

- Wire builds and checks into `nix flake check` (using `crane` for Rust flakes) instead of `nix develop` builds or unvendored host tools.
- Set explicit tool cache environment variables in derivations instead of overriding `HOME` to `$TMPDIR`.
- Run direct local builds under `nice -n 19 ionice -c 3` and keep checkouts and `/tmp` free of leftover build artifacts.
