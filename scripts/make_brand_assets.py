#!/usr/bin/env python3
"""Generate crisp 2x High-DPI Windows NSIS installer BMP banners and multi-size ICO for Nodera.

Outputs (under assets/brand/):
  - installer-header.bmp  (300x114, 24-bit uncompressed BI_RGB BMP — 2x HD of 150x57)
  - installer-sidebar.bmp (328x628, 24-bit uncompressed BI_RGB BMP — 2x HD of 164x314)
  - nodera.ico            (16, 24, 32, 48, 64, 128, 256 px multi-size ICO)
"""

from __future__ import annotations

import struct
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
BRAND_DIR = ROOT / "assets" / "brand"

NEAR_BLACK = (5, 6, 9)
HEADER_BG = (11, 14, 22)
SOFT_WHITE = (244, 247, 251)
CYAN = (0, 229, 229)
VIOLET = (139, 92, 246)
MAGENTA = (217, 70, 239)
MUTED = (180, 194, 214)


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def draw_gradient_bar(img: Image.Image, x0: int, y0: int, x1: int, y1: int) -> None:
    draw = ImageDraw.Draw(img)
    width = max(1, x1 - x0)
    for x in range(x0, x1):
        t = (x - x0) / width
        if t < 0.5:
            u = t * 2.0
            c = tuple(int(MAGENTA[i] * (1 - u) + VIOLET[i] * u) for i in range(3))
        else:
            u = (t - 0.5) * 2.0
            c = tuple(int(VIOLET[i] * (1 - u) + CYAN[i] * u) for i in range(3))
        draw.line([(x, y0), (x, y1)], fill=c)


def make_sidebar(symbol_path: Path, out_path: Path) -> None:
    # Render at 2x of target (656x1256) then Lanczos downsample to 328x628 (2x HD of 164x314)
    scale = 2
    w, h = 328 * scale, 628 * scale
    img = Image.new("RGB", (w, h), NEAR_BLACK)
    draw = ImageDraw.Draw(img)

    # Subtle radial glow behind symbol
    cx, cy = w // 2, 224 * scale
    for r in range(156 * scale, 0, -4):
        alpha = (1.0 - r / (156 * scale)) ** 2 * 0.20
        col = (
            int(NEAR_BLACK[0] * (1 - alpha) + VIOLET[0] * alpha),
            int(NEAR_BLACK[1] * (1 - alpha) + CYAN[1] * alpha),
            int(NEAR_BLACK[2] * (1 - alpha) + CYAN[2] * alpha),
        )
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=col)

    # Top and bottom brand gradient accent bars
    draw_gradient_bar(img, 0, 0, w, 6 * scale)
    draw_gradient_bar(img, 0, h - 6 * scale, w, h)

    # High-res 1024px symbol
    sym = Image.open(symbol_path).convert("RGBA")
    sym.thumbnail((224 * scale, 224 * scale), Image.Resampling.LANCZOS)
    img.paste(sym, ((w - sym.width) // 2, 110 * scale), sym)

    # Crisp bold wordmark "NODERA"
    f_title = load_font(46 * scale, bold=True)
    title = "NODERA"
    tb = draw.textbbox((0, 0), title, font=f_title)
    tw = tb[2] - tb[0]
    draw.text(((w - tw) // 2, 358 * scale), title, font=f_title, fill=SOFT_WHITE)

    # Brand gradient divider under wordmark
    draw_gradient_bar(img, 68 * scale, 424 * scale, w - 68 * scale, 429 * scale)

    # Crisp legible tagline (no tiny low-contrast text)
    f_tag = load_font(23 * scale, bold=True)
    for idx, line in enumerate(["Think. Connect.", "Visualize."]):
        lb = draw.textbbox((0, 0), line, font=f_tag)
        lw = lb[2] - lb[0]
        draw.text(
            ((w - lw) // 2, (452 + idx * 36) * scale),
            line,
            font=f_tag,
            fill=CYAN if idx == 1 else MUTED,
        )

    final_img = img.resize((328, 628), Image.Resampling.LANCZOS)
    final_img.save(out_path, format="BMP")


def make_header(symbol_path: Path, out_path: Path) -> None:
    # Render at 2x of target (600x228) then Lanczos downsample to 300x114 (2x HD of 150x57)
    scale = 2
    w, h = 300 * scale, 114 * scale
    img = Image.new("RGB", (w, h), HEADER_BG)
    draw = ImageDraw.Draw(img)

    draw_gradient_bar(img, 0, h - 4 * scale, w, h)

    sym = Image.open(symbol_path).convert("RGBA")
    sym.thumbnail((74 * scale, 74 * scale), Image.Resampling.LANCZOS)
    img.paste(sym, (22 * scale, (h - sym.height) // 2 - 2 * scale), sym)

    f_title = load_font(33 * scale, bold=True)
    f_sub = load_font(16 * scale, bold=True)
    draw.text((108 * scale, 24 * scale), "NODERA", font=f_title, fill=SOFT_WHITE)
    draw.text((110 * scale, 68 * scale), "Think. Connect.", font=f_sub, fill=CYAN)

    final_img = img.resize((300, 114), Image.Resampling.LANCZOS)
    final_img.save(out_path, format="BMP")


def make_ico(symbol_path: Path, out_path: Path) -> None:
    sym = Image.open(symbol_path).convert("RGBA")
    sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    sym.save(out_path, format="ICO", sizes=sizes)


def verify_bmp(path: Path, expected_w: int, expected_h: int) -> None:
    data = path.read_bytes()
    assert data[:2] == b"BM", f"{path}: invalid BMP magic"
    width, height, planes, bpp, compression = struct.unpack_from("<iiHHI", data, 18)
    assert width == expected_w, f"{path}: width {width} != {expected_w}"
    assert abs(height) == expected_h, f"{path}: height {height} != {expected_h}"
    assert planes == 1, f"{path}: planes {planes} != 1"
    assert bpp == 24, f"{path}: bpp {bpp} != 24"
    assert compression == 0, f"{path}: compression {compression} != 0 (BI_RGB)"
    print(f"OK {path.name}: {width}x{abs(height)}, {bpp}-bit uncompressed BMP ({len(data)} bytes)")


def main() -> None:
    symbol = BRAND_DIR / "symbol-gradient-transparent-1024.png"
    if not symbol.exists():
        symbol = BRAND_DIR / "symbol-512.png"
    assert symbol.exists(), f"Missing source symbol: {symbol}"

    header_out = BRAND_DIR / "installer-header.bmp"
    sidebar_out = BRAND_DIR / "installer-sidebar.bmp"
    ico_out = BRAND_DIR / "nodera.ico"

    make_header(symbol, header_out)
    make_sidebar(symbol, sidebar_out)
    make_ico(symbol, ico_out)

    verify_bmp(header_out, 300, 114)
    verify_bmp(sidebar_out, 328, 628)


if __name__ == "__main__":
    main()
