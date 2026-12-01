#!/usr/bin/env python3
"""Generate reproducible Windows NSIS installer BMP banners and multi-size ICO for Nodera.

Outputs (under assets/brand/):
  - installer-header.bmp  (150x57, 24-bit uncompressed BI_RGB BMP)
  - installer-sidebar.bmp (164x314, 24-bit uncompressed BI_RGB BMP)
  - nodera.ico            (16, 24, 32, 48, 64, 128, 256 px PNG/BMP ICO)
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
MUTED = (148, 163, 184)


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
    w, h = 164, 314
    img = Image.new("RGB", (w, h), NEAR_BLACK)
    draw = ImageDraw.Draw(img)

    # Subtle radial glow behind symbol
    cx, cy = w // 2, 108
    for r in range(74, 0, -2):
        alpha = (1.0 - r / 74.0) ** 2 * 0.22
        col = (
            int(NEAR_BLACK[0] * (1 - alpha) + VIOLET[0] * alpha),
            int(NEAR_BLACK[1] * (1 - alpha) + CYAN[1] * alpha),
            int(NEAR_BLACK[2] * (1 - alpha) + CYAN[2] * alpha),
        )
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=col)

    # Top and bottom brand gradient accent bars
    draw_gradient_bar(img, 0, 0, w, 3)
    draw_gradient_bar(img, 0, h - 3, w, h)

    # Paste high-res symbol
    sym = Image.open(symbol_path).convert("RGBA")
    sym.thumbnail((104, 104), Image.Resampling.LANCZOS)
    img.paste(sym, ((w - sym.width) // 2, 56), sym)

    # Wordmark "NODERA"
    f_title = load_font(22, bold=True)
    title = "NODERA"
    tb = draw.textbbox((0, 0), title, font=f_title)
    tw = tb[2] - tb[0]
    draw.text(((w - tw) // 2, 174), title, font=f_title, fill=SOFT_WHITE)

    # Thin gradient divider under wordmark
    draw_gradient_bar(img, 36, 206, w - 36, 208)

    # Tagline lines
    f_tag = load_font(11, bold=False)
    for idx, line in enumerate(["Think. Connect.", "Visualize."]):
        lb = draw.textbbox((0, 0), line, font=f_tag)
        lw = lb[2] - lb[0]
        draw.text(((w - lw) // 2, 218 + idx * 16), line, font=f_tag, fill=CYAN if idx == 1 else MUTED)

    # Subtle bottom footer
    f_sub = load_font(9, bold=False)
    sub = "Fast Vector Diagrams"
    sb = draw.textbbox((0, 0), sub, font=f_sub)
    sw = sb[2] - sb[0]
    draw.text(((w - sw) // 2, 286), sub, font=f_sub, fill=(100, 116, 139))

    img.save(out_path, format="BMP")


def make_header(symbol_path: Path, out_path: Path) -> None:
    w, h = 150, 57
    img = Image.new("RGB", (w, h), HEADER_BG)
    draw = ImageDraw.Draw(img)

    # Bottom gradient accent bar
    draw_gradient_bar(img, 0, h - 2, w, h)

    sym = Image.open(symbol_path).convert("RGBA")
    sym.thumbnail((36, 36), Image.Resampling.LANCZOS)
    img.paste(sym, (12, (h - sym.height) // 2 - 1), sym)

    f_title = load_font(16, bold=True)
    f_sub = load_font(8, bold=False)
    draw.text((54, 13), "NODERA", font=f_title, fill=SOFT_WHITE)
    draw.text((55, 34), "Think. Connect.", font=f_sub, fill=CYAN)

    img.save(out_path, format="BMP")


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


def verify_ico(path: Path) -> None:
    data = path.read_bytes()
    reserved, ico_type, count = struct.unpack_from("<HHH", data, 0)
    assert reserved == 0 and ico_type == 1 and count >= 6, f"{path}: invalid ICO header ({count} images)"
    dims = []
    for i in range(count):
        w, h = struct.unpack_from("<BB", data, 6 + i * 16)
        dims.append((w or 256, h or 256))
    print(f"OK {path.name}: {count} icon sizes {dims} ({len(data)} bytes)")


def main() -> None:
    symbol = BRAND_DIR / "symbol-512.png"
    assert symbol.exists(), f"Missing source symbol: {symbol}"

    header_out = BRAND_DIR / "installer-header.bmp"
    sidebar_out = BRAND_DIR / "installer-sidebar.bmp"
    ico_out = BRAND_DIR / "nodera.ico"

    make_header(symbol, header_out)
    make_sidebar(symbol, sidebar_out)
    make_ico(symbol, ico_out)

    verify_bmp(header_out, 150, 57)
    verify_bmp(sidebar_out, 164, 314)
    verify_ico(ico_out)


if __name__ == "__main__":
    main()
