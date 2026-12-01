#!/usr/bin/env python3
"""Publish the draft release and update the rolling update-feed release for Nodera."""

import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

REPO = "thaarfknight-star/nodera"
FEED_TAG = "update-feed"
TAG = os.environ["TAG"]
VERSION = TAG.lstrip("v")
REQUIRE_SIGNATURE = os.environ.get("REQUIRE_UPDATER_SIGNATURE", "0") == "1"
CHANGELOG = Path("CHANGELOG.md")
FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٫", "0123456789.")


def normalize_digits(text: str) -> str:
    return text.translate(FA_DIGITS)


def extract_notes(version: str) -> str:
    if not CHANGELOG.exists():
        return ""
    content = CHANGELOG.read_text(encoding="utf-8")
    pattern = re.compile(
        r"^##\s+\[?v?([^\s\]-]+)[^\n]*\n(.*?)(?=^##\s+|\Z)",
        re.MULTILINE | re.DOTALL,
    )
    target = normalize_digits(version)
    for match in pattern.finditer(content):
        heading_ver = normalize_digits(match.group(1))
        if heading_ver == target:
            return match.group(2).strip()
    return ""


def run(
    *args: str, check: bool = True, capture: bool = False
) -> subprocess.CompletedProcess:
    print(f"+ {' '.join(args)}")
    return subprocess.run(args, check=check, text=True, capture_output=capture)


def release_asset_names(tag: str) -> list[str] | None:
    probe = run(
        "gh",
        "release",
        "view",
        tag,
        "--repo",
        REPO,
        "--json",
        "assets",
        "--jq",
        ".assets[].name",
        check=False,
        capture=True,
    )
    if probe.returncode != 0:
        return None
    return [line for line in probe.stdout.splitlines() if line]


def download_asset(tag: str, pattern: str, dest_dir: Path) -> Path | None:
    result = run(
        "gh",
        "release",
        "download",
        tag,
        "--repo",
        REPO,
        "--pattern",
        pattern,
        "--dir",
        str(dest_dir),
        "--clobber",
        check=False,
    )
    if result.returncode != 0:
        return None
    path = dest_dir / pattern
    return path if path.exists() else None


def build_fresh_feed(
    version: str, notes: str, assets: list[str], tag: str, tmp: Path
) -> dict:
    feed: dict = {
        "version": version,
        "pub_date": datetime.now(timezone.utc)
        .replace(microsecond=0)
        .isoformat()
        .replace("+00:00", "Z"),
        "platforms": {},
    }
    if notes:
        feed["notes"] = notes
    installer = next(
        (name for name in assets if name.endswith("-setup.exe")),
        next((name for name in assets if name.endswith(".msi")), None),
    )
    if installer is None:
        print("ERROR: no installer asset found in release!", file=sys.stderr)
        sys.exit(1)
    signature = ""
    sig_path = download_asset(tag, installer + ".sig", tmp)
    if sig_path is not None:
        signature = sig_path.read_text(encoding="utf-8").strip()
    if not signature:
        if REQUIRE_SIGNATURE:
            print(
                f"ERROR: updater signature ({installer}.sig) is missing or empty while "
                "REQUIRE_UPDATER_SIGNATURE=1. Aborting publish.",
                file=sys.stderr,
            )
            sys.exit(1)
        print(
            f"WARNING: {installer}.sig is missing/empty (TAURI_SIGNING_PRIVATE_KEY not configured). "
            "In-app auto-updates will remain disabled until a signing keypair is configured.",
            file=sys.stderr,
        )
    feed["platforms"]["windows-x86_64"] = {
        "signature": signature,
        "url": f"https://github.com/{REPO}/releases/download/{tag}/{installer}",
    }
    return feed


def main() -> None:
    notes = extract_notes(VERSION)
    print(f"Extracted notes for {VERSION}: {len(notes)} chars")

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        latest_path = tmp / "latest.json"
        feed_path = tmp / "update-feed.json"
        release_exists = False

        downloaded = run(
            "gh",
            "release",
            "download",
            TAG,
            "--repo",
            REPO,
            "--pattern",
            "latest.json",
            "--dir",
            str(tmp),
            "--clobber",
            check=False,
        )
        if downloaded.returncode == 0 and latest_path.exists():
            feed = json.loads(latest_path.read_text(encoding="utf-8"))
            release_exists = True
            if REQUIRE_SIGNATURE:
                sig = (
                    feed.get("platforms", {})
                    .get("windows-x86_64", {})
                    .get("signature", "")
                    .strip()
                )
                if not sig:
                    print("ERROR: latest.json has empty signature while REQUIRE_UPDATER_SIGNATURE=1.", file=sys.stderr)
                    sys.exit(1)
        else:
            assets = release_asset_names(TAG)
            if assets is None:
                print(f"ERROR: release {TAG} not found.", file=sys.stderr)
                sys.exit(1)
            release_exists = True
            feed = build_fresh_feed(VERSION, notes, assets, TAG, tmp)

        if notes:
            feed["notes"] = notes
        feed["pub_date"] = (
            datetime.now(timezone.utc)
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )
        feed_json = json.dumps(feed, ensure_ascii=False, indent=2) + "\n"
        feed_path.write_text(feed_json, encoding="utf-8")
        latest_path.write_text(feed_json, encoding="utf-8")

        probe = run("gh", "release", "view", FEED_TAG, "--repo", REPO, check=False)
        if probe.returncode == 0:
            run(
                "gh",
                "release",
                "upload",
                FEED_TAG,
                str(feed_path),
                str(latest_path),
                "--repo",
                REPO,
                "--clobber",
            )
        else:
            run(
                "gh",
                "release",
                "create",
                FEED_TAG,
                str(feed_path),
                str(latest_path),
                "--repo",
                REPO,
                "--title",
                "Update Feed",
                "--notes",
                "Rolling update feed for Nodera.",
            )

        if not release_exists:
            return
        edit_cmd = [
            "gh",
            "release",
            "edit",
            TAG,
            "--repo",
            REPO,
            "--draft=false",
        ]
        if notes:
            notes_file = tmp / "notes.md"
            notes_file.write_text(notes, encoding="utf-8")
            edit_cmd.extend(["--notes-file", str(notes_file)])
        run(*edit_cmd)
        run(
            "gh",
            "release",
            "upload",
            TAG,
            str(feed_path),
            "--repo",
            REPO,
            "--clobber",
            check=False,
        )


if __name__ == "__main__":
    main()
