#!/usr/bin/env python3
"""Publish custom Nodera-<ver>-setup.exe, .sig, .sha256, and update-feed/latest.json with bilingual changelog notes."""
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


def _unescape_ts_string(s: str) -> str:
    return (
        s.replace('\\"', '"')
        .replace("\\'", "'")
        .replace("\\n", " ")
        .replace("\\\\", "\\")
        .strip()
    )


def _extract_ts_string_array(array_body: str) -> list[str]:
    items = []
    for m in re.finditer(r'"((?:[^"\\]|\\.)*)"|\'((?:[^\'\\]|\\.)*)\'', array_body):
        val = m.group(1) if m.group(1) is not None else m.group(2)
        cleaned = _unescape_ts_string(val)
        if cleaned:
            items.append(cleaned)
    return items


def _find_balanced_block(src: str, start_idx: int, open_ch: str = "{", close_ch: str = "}") -> str:
    depth = 0
    in_str = None
    escaped = False
    for i in range(start_idx, len(src)):
        ch = src[i]
        if in_str:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == in_str:
                in_str = None
            continue
        if ch in ('"', "'", "`"):
            in_str = ch
        elif ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return src[start_idx : i + 1]
    return ""


def _extract_lang_string(block: str, field: str, lang: str) -> str:
    m = re.search(rf'\b{field}\s*:\s*\{{', block)
    if not m:
        return ""
    sub = _find_balanced_block(block, m.end() - 1, "{", "}")
    lm = re.search(rf'\b{lang}\s*:\s*(?:"((?:[^"\\]|\\.)*)"|\'((?:[^\'\\]|\\.)*)\')', sub)
    if not lm:
        return ""
    raw = lm.group(1) if lm.group(1) is not None else lm.group(2)
    return _unescape_ts_string(raw)


def _extract_lang_array(block: str, field: str, lang: str) -> list[str]:
    m = re.search(rf'\b{field}\s*:\s*\{{', block)
    if not m:
        return []
    sub = _find_balanced_block(block, m.end() - 1, "{", "}")
    lm = re.search(rf'\b{lang}\s*:\s*\[', sub)
    if not lm:
        return []
    arr = _find_balanced_block(sub, lm.end() - 1, "[", "]")
    return _extract_ts_string_array(arr[1:-1] if len(arr) >= 2 else "")


def extract_bilingual_release_notes(version: str) -> str:
    """Extracts bilingual title/features/fixes from src/data/changelog.ts for pre-update modals and GitHub Releases."""
    cl_path = Path("src/data/changelog.ts")
    if cl_path.exists():
        src = cl_path.read_text(encoding="utf-8")
        ver_re = re.compile(rf'version\s*:\s*["\']{re.escape(version)}["\']')
        vm = ver_re.search(src)
        if vm:
            brace_idx = src.rfind("{", 0, vm.start())
            if brace_idx != -1:
                entry = _find_balanced_block(src, brace_idx, "{", "}")
                en_title = _extract_lang_string(entry, "title", "en") or f"Nodera v{version}"
                fa_title = _extract_lang_string(entry, "title", "fa") or f"نسخه جدید Nodera v{version}"
                en_features = _extract_lang_array(entry, "features", "en")
                fa_features = _extract_lang_array(entry, "features", "fa")
                en_fixes = _extract_lang_array(entry, "fixes", "en")
                fa_fixes = _extract_lang_array(entry, "fixes", "fa")

                if en_features or en_fixes or fa_features or fa_fixes:
                    en_lines = ["<!-- lang:en -->", "## English", f"### {en_title}"]
                    if en_features:
                        en_lines.append("#### New Features")
                        en_lines.extend(f"- {item}" for item in en_features)
                    if en_fixes:
                        en_lines.append("#### Bug Fixes")
                        en_lines.extend(f"- {item}" for item in en_fixes)

                    fa_lines = ["<!-- lang:fa -->", "## فارسی", f"### {fa_title}"]
                    if fa_features:
                        fa_lines.append("#### ویژگی‌های جدید")
                        fa_lines.extend(f"- {item}" for item in fa_features)
                    if fa_fixes:
                        fa_lines.append("#### رفع باگ‌ها")
                        fa_lines.extend(f"- {item}" for item in fa_fixes)

                    return "\n".join(en_lines) + "\n\n" + "\n".join(fa_lines)

    return (
        f"<!-- lang:en -->\n## English\n### Nodera v{version}\n#### New Features\n"
        f"- Performance improvements, polish, and bug fixes in Nodera v{version}.\n\n"
        f"<!-- lang:fa -->\n## فارسی\n### نسخه جدید Nodera v{version}\n#### ویژگی‌های جدید\n"
        f"- بهبود پایداری، عملکرد و رفع اشکالات در نسخه {version}."
    )


def get_or_create_release(tag: str, name: str, body: str):
    try:
        rel = gh_api("GET", f"/repos/{OWNER_REPO}/releases/tags/{tag}")
        return gh_api("PATCH", f"/repos/{OWNER_REPO}/releases/{rel['id']}", {
            "name": name,
            "body": body,
            "draft": False,
            "prerelease": False,
        })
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

    notes = extract_bilingual_release_notes(version)
    release_body = (
        f"{notes}\n\n---\n"
        f"- Custom Unified Setup & Updater: `{setup_file.name}` ({setup_file.stat().st_size:,} bytes)\n"
        f"- SHA-256: `{sha256}`\n"
        f"- Ed25519 Signed: `{bool(signature)}`"
    )
    rel = get_or_create_release(TAG, f"Nodera v{version}", release_body)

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

    # Also update rolling `update-feed` release so existing installs see the new version & notes immediately
    feed_rel = get_or_create_release("update-feed", "Nodera Update Feed", "Rolling update feed for Nodera.")
    upload_asset(feed_rel, "latest.json", latest_bytes, "application/json")
    print(f"Published Nodera {TAG} (signed={bool(signature)}, sha256={sha256[:12]}..., notes_len={len(notes)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
