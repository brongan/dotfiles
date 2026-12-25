---
name: nix
description: Nix flakes, derivations, build hygiene, and remote NixOS deploys.
---

- Wire builds and checks into `nix flake check` (using `crane` for Rust flakes) instead of `nix develop` builds or unvendored host tools.
- Set explicit tool cache environment variables in derivations instead of overriding `HOME` to `$TMPDIR`.
- Run direct local builds under `nice -n 19 ionice -c 3` and keep checkouts and `/tmp` free of leftover build artifacts.
- Remote NixOS deploys: check config and deploy recipes, verify a live recovery path, and use `boot` + reboot (not `switch`) across release/glibc/PAM upgrades or `restartIfChanged = false` access services.
