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
CHANGELOG_MD = Path("CHANGELOG.md")
CHANGELOG_TS = Path("src/data/changelog.ts")
FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٫", "0123456789.")


def normalize_digits(text: str) -> str:
    return text.translate(FA_DIGITS)


def normalize_version(version: str) -> str:
    v = normalize_digits(version).strip()
    if v.lower().startswith("v"):
        v = v[1:]
    return v


def _extract_ts_string_field(block: str, key: str) -> str:
    m = re.search(rf'\b{re.escape(key)}\s*:\s*"((?:[^"\\]|\\.)*)"', block)
    if not m:
        return ""
    return json.loads(f'"{m.group(1)}"')


def _extract_ts_lang_object(block: str, field: str) -> dict[str, str]:
    m = re.search(rf"\b{re.escape(field)}\s*:\s*\{{(.*?)\}}", block, re.DOTALL)
    if not m:
        return {"en": "", "fa": ""}
    inner = m.group(1)
    return {
        "en": _extract_ts_string_field(inner, "en"),
        "fa": _extract_ts_string_field(inner, "fa"),
    }


def _extract_ts_lang_arrays(block: str, field: str) -> dict[str, list[str]]:
    m = re.search(rf"\b{re.escape(field)}\s*:\s*\{{(.*?)\n\s*\}}", block, re.DOTALL)
    if not m:
        return {"en": [], "fa": []}
    inner = m.group(1)
    result: dict[str, list[str]] = {"en": [], "fa": []}
    for lang in ("en", "fa"):
        am = re.search(rf"\b{lang}\s*:\s*\[(.*?)\]", inner, re.DOTALL)
        if am:
            result[lang] = [
                json.loads(f'"{s}"')
                for s in re.findall(r'"((?:[^"\\]|\\.)*)"', am.group(1))
            ]
    return result


def extract_structured_notes(
    version: str, changelog_ts: Path = CHANGELOG_TS
) -> dict[str, dict[str, object]] | None:
    """Extract structured bilingual (en/fa) release notes from src/data/changelog.ts."""
    if not changelog_ts.exists():
        return None
    content = changelog_ts.read_text(encoding="utf-8")
    target = normalize_version(version)

    entries_match = re.search(
        r"export\s+const\s+CHANGELOG_ENTRIES\b[^=]*=\s*\[([\s\S]*?)\n\];",
        content,
    )
    if not entries_match:
        return None

    body = entries_match.group(1)
    blocks = re.split(r"(?=\n  \{\n    version:)", "\n" + body)
    for block in blocks:
        ver = normalize_version(_extract_ts_string_field(block, "version"))
        if ver != target:
            continue
        titles = _extract_ts_lang_object(block, "title")
        features = _extract_ts_lang_arrays(block, "features")
        fixes = _extract_ts_lang_arrays(block, "fixes")
        return {
            "en": {
                "title": titles["en"],
                "features": features["en"],
                "fixes": fixes["en"],
            },
            "fa": {
                "title": titles["fa"],
                "features": features["fa"],
                "fixes": fixes["fa"],
            },
        }
    return None


def format_bilingual_markdown(notes_i18n: dict[str, dict[str, object]]) -> str:
    """Format bilingual notes with <!-- lang:en --> and <!-- lang:fa --> markers.

    Keeps Tauri v2 `latest.json` `notes` as a standard string while allowing the
    Nodera frontend to display strictly the active language's changes.
    """
    sections: list[str] = []
    labels = {
        "en": ("New Features", "Bug Fixes & Improvements"),
        "fa": ("ویژگی‌های جدید", "رفع باگ‌ها و بهبودها"),
    }
    for lang in ("en", "fa"):
        entry = notes_i18n.get(lang) or {}
        title = str(entry.get("title") or "").strip()
        features = [str(x).strip() for x in (entry.get("features") or []) if str(x).strip()]
        fixes = [str(x).strip() for x in (entry.get("fixes") or []) if str(x).strip()]
        if not title and not features and not fixes:
            continue
        lines = [f"<!-- lang:{lang} -->"]
        if title:
            lines.append(f"### {title}")
        feat_label, fix_label = labels[lang]
        if features:
            lines.append(f"#### {feat_label}")
            lines.extend(f"- {item}" for item in features)
        if fixes:
            lines.append(f"#### {fix_label}")
            lines.extend(f"- {item}" for item in fixes)
        sections.append("\n".join(lines))
    return "\n\n".join(sections).strip()


def extract_notes(version: str, changelog_md: Path = CHANGELOG_MD) -> str:
    if not changelog_md.exists():
        return ""
    content = changelog_md.read_text(encoding="utf-8")
    pattern = re.compile(
        r"^##\s+\[?v?([^\s\]-]+)[^\n]*\n(.*?)(?=^##\s+|\Z)",
        re.MULTILINE | re.DOTALL,
    )
    target = normalize_version(version)
    for match in pattern.finditer(content):
        heading_ver = normalize_version(match.group(1))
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
    version: str,
    notes: str,
    assets: list[str],
    tag: str,
    tmp: Path,
    require_signature: bool,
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
        if require_signature:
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
    tag = os.environ["TAG"]
    version = normalize_version(tag)
    require_signature = os.environ.get("REQUIRE_UPDATER_SIGNATURE", "0") == "1"

    notes_i18n = extract_structured_notes(version)
    if notes_i18n:
        notes = format_bilingual_markdown(notes_i18n)
        print(f"Extracted structured bilingual notes for {version}: {len(notes)} chars")
    else:
        notes = extract_notes(version)
        print(f"Extracted CHANGELOG.md notes for {version}: {len(notes)} chars")

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        latest_path = tmp / "latest.json"
        feed_path = tmp / "update-feed.json"
        release_exists = False

        downloaded = run(
            "gh",
            "release",
            "download",
            tag,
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
            latest_feed = json.loads(latest_path.read_text(encoding="utf-8"))
            release_exists = True
            if require_signature:
                sig = (
                    latest_feed.get("platforms", {})
                    .get("windows-x86_64", {})
                    .get("signature", "")
                    .strip()
                )
                if not sig:
                    print(
                        "ERROR: latest.json has empty signature while REQUIRE_UPDATER_SIGNATURE=1.",
                        file=sys.stderr,
                    )
                    sys.exit(1)
        else:
            assets = release_asset_names(tag)
            if assets is None:
                print(f"ERROR: release {tag} not found.", file=sys.stderr)
                sys.exit(1)
            release_exists = True
            latest_feed = build_fresh_feed(
                version, notes, assets, tag, tmp, require_signature
            )

        if notes:
            latest_feed["notes"] = notes
        latest_feed["pub_date"] = (
            datetime.now(timezone.utc)
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )

        # Keep latest.json strictly compatible with Tauri v2 updater schema
        latest_schema_feed = {
            "version": latest_feed.get("version", version),
            "notes": latest_feed.get("notes", ""),
            "pub_date": latest_feed["pub_date"],
            "platforms": latest_feed.get("platforms", {}),
        }
        latest_path.write_text(
            json.dumps(latest_schema_feed, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

        # Enrich update-feed.json with structured bilingual notes_i18n
        update_feed = dict(latest_schema_feed)
        if notes_i18n:
            update_feed["notes_i18n"] = notes_i18n
        feed_path.write_text(
            json.dumps(update_feed, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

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
            tag,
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
            tag,
            str(feed_path),
            "--repo",
            REPO,
            "--clobber",
            check=False,
        )


if __name__ == "__main__":
    main()
