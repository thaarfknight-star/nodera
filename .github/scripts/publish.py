#!/usr/bin/env python3
"""Publish custom Nodera-<ver>-setup.exe, .sig, .sha256, and update-feed/latest.json with signature & sha256."""
import json
import os
import re
import sys
import urllib.request
import urllib.error
from datetime import datetime, timezone
from pathlib import Path

OWNER_REPO = os.environ.get("GITHUB_REPOSITORY", "thaarfknight-star/nodera")
TOKEN = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN", "")
TAG = os.environ.get("TAG", "")
REQUIRE_SIG = os.environ.get("REQUIRE_UPDATER_SIGNATURE", "0") == "1"
UA = "Nodera-Release-Publisher"

def gh_api(method, path, payload=None, content_type="application/json", raw_bytes=None):
    url = path if path.startswith("https://") else f"https://api.github.com{path}"
    data = raw_bytes if raw_bytes is not None else (json.dumps(payload).encode("utf-8") if payload is not None else None)
    req = urllib.request.Request(
        url, data=data, method=method,
        headers={
            "Authorization": f"Bearer {TOKEN}",
            "Accept": "application/vnd.github+json",
            "User-Agent": UA,
            "Content-Type": content_type,
        },
    )
    with urllib.request.urlopen(req, timeout=40) as r:
        body = r.read().decode("utf-8")
        return json.loads(body) if body else {}

def get_or_create_release(tag: str, name: str, body: str):
    try:
        return gh_api("GET", f"/repos/{OWNER_REPO}/releases/tags/{tag}")
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return gh_api("POST", f"/repos/{OWNER_REPO}/releases", {
                "tag_name": tag,
                "name": name,
                "body": body,
                "draft": False,
                "prerelease": False,
            })
        raise

def upload_asset(rel, name: str, raw: bytes, content_type: str):
    for existing in rel.get("assets", []):
        if existing["name"] == name:
            gh_api("DELETE", f"/repos/{OWNER_REPO}/releases/assets/{existing['id']}")
    upload_base = rel["upload_url"].split("{")[0]
    return gh_api("POST", f"{upload_base}?name={name}", content_type=content_type, raw_bytes=raw)

def main() -> int:
    if not TAG or not TOKEN:
        print("TAG and GH_TOKEN are required.", file=sys.stderr)
        return 1

    version = TAG.lstrip("v")
    dist = Path("dist-release")
    setup_file = dist / f"Nodera-{version}-setup.exe"
    if not setup_file.exists():
        print(f"Missing {setup_file}", file=sys.stderr)
        return 1

    sha256 = (dist / f"Nodera-{version}-setup.exe.sha256").read_text(encoding="utf-8").strip()
    sig_path = dist / f"Nodera-{version}-setup.exe.sig"
    signature = sig_path.read_text(encoding="utf-8").strip() if sig_path.exists() else ""
    if REQUIRE_SIG and not signature:
        print("ERROR: REQUIRE_UPDATER_SIGNATURE=1 but signature is empty!", file=sys.stderr)
        return 1

    notes = f"Nodera v{version} — Unified Custom Setup & Verified Updater."
    rel = get_or_create_release(
        TAG,
        f"Nodera v{version}",
        f"## Nodera v{version}\n\n- Custom Unified Setup & Updater: `{setup_file.name}` ({setup_file.stat().st_size:,} bytes)\n- SHA-256: `{sha256}`\n- Ed25519 Signed: `{bool(signature)}`",
    )

    uploaded = upload_asset(rel, setup_file.name, setup_file.read_bytes(), "application/octet-stream")
    download_url = uploaded["browser_download_url"]
    if sig_path.exists():
        upload_asset(rel, sig_path.name, sig_path.read_bytes(), "text/plain")
    upload_asset(rel, f"{setup_file.name}.sha256", sha256.encode("utf-8"), "text/plain")

    pub_date = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    latest = {
        "version": version,
        "notes": notes,
        "pub_date": pub_date,
        "platforms": {
            "windows-x86_64": {
                "url": download_url,
                "signature": signature,
                "sha256": sha256,
            }
        },
    }
    latest_bytes = json.dumps(latest, indent=2, ensure_ascii=False).encode("utf-8")
    upload_asset(rel, "latest.json", latest_bytes, "application/json")

    # Also update rolling `update-feed` release so existing installs see the new version immediately
    feed_rel = get_or_create_release("update-feed", "Nodera Update Feed", "Rolling update feed for Nodera.")
    upload_asset(feed_rel, "latest.json", latest_bytes, "application/json")
    print(f"Published Nodera {TAG} (signed={bool(signature)}, sha256={sha256[:12]}...)")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
