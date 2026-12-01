#!/usr/bin/env python3
"""Verify Cargo.toml, package.json, and crates/nodera-app/tauri.conf.json share the exact same version."""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

cargo_text = (ROOT / "Cargo.toml").read_text(encoding="utf-8")
m = re.search(r'(?m)^\[workspace\.package\][\s\S]*?^version\s*=\s*"([^"]+)"', cargo_text)
if not m:
    print("ERROR: could not parse [workspace.package] version from Cargo.toml", file=sys.stderr)
    sys.exit(1)
cargo_ver = m.group(1)

pkg_ver = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
tauri_ver = json.loads((ROOT / "crates/nodera-app/tauri.conf.json").read_text(encoding="utf-8"))["version"]

if not (cargo_ver == pkg_ver == tauri_ver):
    print(
        f"ERROR: version mismatch!\n"
        f"  Cargo.toml:                    {cargo_ver}\n"
        f"  package.json:                  {pkg_ver}\n"
        f"  crates/nodera-app/tauri.conf:  {tauri_ver}",
        file=sys.stderr,
    )
    sys.exit(1)

print(f"OK: all manifests synced at version {cargo_ver}")
