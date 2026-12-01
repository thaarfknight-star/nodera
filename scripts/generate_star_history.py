#!/usr/bin/env python3
"""Generate a Nodera-themed Star History SVG chart (docs/media/star-history.svg)."""

import datetime
import json
import math
import os
import pathlib
import urllib.request

REPO = os.environ.get("GITHUB_REPOSITORY", "thaarfknight-star/nodera")
TOKEN = os.environ.get("GITHUB_TOKEN", "")
OUT_PATH = pathlib.Path("docs/media/star-history.svg")
UA = "Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)"


def gh_get(url: str, accept: str = "application/vnd.github+json"):
    headers = {"User-Agent": UA, "Accept": accept}
    if TOKEN:
        headers["Authorization"] = f"token {TOKEN}"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_star_series():
    repo_info = gh_get(f"https://api.github.com/repos/{REPO}")
    created_dt = datetime.date.fromisoformat(repo_info.get("created_at", "2026-12-01T00:00:00Z")[:10])
    today_dt = datetime.date.today()
    star_dates = []
    page = 1
    while page <= 20:
        batch = gh_get(
            f"https://api.github.com/repos/{REPO}/stargazers?per_page=100&page={page}",
            accept="application/vnd.github.star+json",
        )
        if not batch:
            break
        for item in batch:
            if item.get("starred_at"):
                star_dates.append(datetime.date.fromisoformat(item["starred_at"][:10]))
        if len(batch) < 100:
            break
        page += 1

    star_dates.sort()
    by_day = {}
    for d in star_dates:
        by_day[d] = by_day.get(d, 0) + 1
    points = [(created_dt, 0)]
    cum = 0
    for d in sorted(by_day):
        cum += by_day[d]
        if d == created_dt:
            points[0] = (d, cum)
        else:
            points.append((d, cum))
    if points[-1][0] < today_dt:
        points.append((today_dt, cum))
    elif len(points) == 1:
        points.append((today_dt + datetime.timedelta(days=1), cum))
    return today_dt, cum, points


def build_svg(today_dt, total_stars, points) -> str:
    W, H = 760, 350
    px0, py0, px1, py1 = 76, 96, 704, 276
    pw, ph = px1 - px0, py1 - py0
    t0 = points[0][0].toordinal()
    t1 = max(t0 + 1, points[-1][0].toordinal())
    max_y = max(4, int(math.ceil(total_stars * 1.25 / 4.0) * 4)) if total_stars > 0 else 4
    sx = lambda d: px0 + (d.toordinal() - t0) / (t1 - t0) * pw
    sy = lambda v: py1 - (v / max_y) * ph
    coords = [(sx(d), sy(v)) for d, v in points]
    line_d = "M " + " L ".join(f"{x:.1f} {y:.1f}" for x, y in coords)
    area_d = line_d + f" L {coords[-1][0]:.1f} {py1:.1f} L {coords[0][0]:.1f} {py1:.1f} Z"

    grids = []
    for i in range(5):
        val = int(round(max_y * i / 4))
        yy = sy(val)
        grids.append(f'<line x1="{px0}" y1="{yy:.1f}" x2="{px1}" y2="{yy:.1f}" stroke="rgba(139,92,246,0.14)" stroke-width="1" stroke-dasharray="4 5" />')
        grids.append(f'<text x="{px0 - 14}" y="{yy + 4:.1f}" text-anchor="end" fill="#98A2B8" font-family="Exo 2, Segoe UI, sans-serif" font-size="11.5">{val}</text>')
    xticks = []
    for i in range(4):
        dt_i = datetime.date.fromordinal(int(round(t0 + (t1 - t0) * i / 3)))
        anchor = "start" if i == 0 else ("end" if i == 3 else "middle")
        xticks.append(f'<text x="{sx(dt_i):.1f}" y="{py1 + 22}" text-anchor="{anchor}" fill="#98A2B8" font-family="Exo 2, Segoe UI, sans-serif" font-size="11.5">{dt_i.strftime("%b %d")}</text>')
    lx, ly = coords[-1]
    star_word = "Star" if total_stars == 1 else "Stars"
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="Nodera Star History">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#050609" />
      <stop offset="55%" stop-color="#0E111B" />
      <stop offset="100%" stop-color="#070910" />
    </linearGradient>
    <linearGradient id="brand" x1="0%" y1="100%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#D946EF" />
      <stop offset="48%" stop-color="#8B5CF6" />
      <stop offset="100%" stop-color="#00E5E5" />
    </linearGradient>
    <linearGradient id="area" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#8B5CF6" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#00E5E5" stop-opacity="0.02" />
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="{W-2}" height="{H-2}" rx="20" fill="url(#bg)" stroke="rgba(139,92,246,0.36)" stroke-width="1.5" />
  <circle cx="42" cy="44" r="14" fill="url(#brand)" />
  <text x="42" y="48.5" text-anchor="middle" fill="#FFFFFF" font-family="Exo 2, Segoe UI, sans-serif" font-size="13" font-weight="700">N</text>
  <text x="68" y="41" fill="#F4F7FB" font-family="Exo 2, Segoe UI, sans-serif" font-size="17" font-weight="700">NODERA Star History</text>
  <text x="68" y="59" fill="#98A2B8" font-family="Exo 2, Segoe UI, sans-serif" font-size="12">{REPO}  &#8226;  Think. Connect. Visualize.</text>
  <rect x="{W-154}" y="28" width="120" height="32" rx="16" fill="rgba(139,92,246,0.22)" stroke="rgba(0,229,229,0.55)" stroke-width="1" />
  <text x="{W-94}" y="48.5" text-anchor="middle" fill="#F4F7FB" font-family="Exo 2, Segoe UI, sans-serif" font-size="13" font-weight="600">&#9733;  {total_stars} {star_word}</text>
  <rect x="{px0}" y="{py0}" width="{pw}" height="{ph}" rx="12" fill="rgba(5,6,9,0.55)" stroke="rgba(255,255,255,0.06)" stroke-width="1" />
  {"".join(grids)}
  {"".join(xticks)}
  <path d="{area_d}" fill="url(#area)" />
  <path d="{line_d}" fill="none" stroke="url(#brand)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
  <circle cx="{lx:.1f}" cy="{ly:.1f}" r="8" fill="#00E5E5" fill-opacity="0.24" />
  <circle cx="{lx:.1f}" cy="{ly:.1f}" r="4.2" fill="#00E5E5" stroke="#FFFFFF" stroke-width="1.4" />
  <text x="{px0}" y="{H-16}" fill="#74798C" font-family="Exo 2, Segoe UI, sans-serif" font-size="11">Nodera Brand Theme  &#8226;  Updated {today_dt.isoformat()}</text>
  <text x="{px1}" y="{H-16}" text-anchor="end" fill="#00E5E5" font-family="Exo 2, Segoe UI, sans-serif" font-size="11">github.com/{REPO}</text>
</svg>
'''


if __name__ == "__main__":
    today_dt, total_stars, points = fetch_star_series()
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(build_svg(today_dt, total_stars, points), encoding="utf-8")
    print(f"Generated {OUT_PATH} ({total_stars} stars)")
