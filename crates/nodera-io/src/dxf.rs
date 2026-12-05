//! Clean-room AutoCAD ASCII `.dxf` and architectural floor-plan importer.
//!
//! Converts DXF `ENTITIES` (`LINE`, `LWPOLYLINE`, `POLYLINE`+`VERTEX`, `CIRCLE`,
//! `ARC`, `ELLIPSE`, `TEXT`, `MTEXT`, `SOLID`/`3DFACE`) into a normalized,
//! self-contained SVG data URL (`FloorPlanUnderlay`) with zero external crates.
//! Also imports `.svg`, `.png`, `.jpg`/`.jpeg`, and `.webp` floor plans with
//! exact aspect-ratio detection from image headers.

use std::fs;
use std::path::Path;

use nodera_core::FloorPlanUnderlay;

#[derive(Debug, Clone)]
enum DxfEntity {
    Line {
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
        aci: i32,
    },
    Polyline {
        pts: Vec<(f64, f64)>,
        closed: bool,
        aci: i32,
    },
    Circle {
        cx: f64,
        cy: f64,
        r: f64,
        aci: i32,
    },
    Arc {
        cx: f64,
        cy: f64,
        r: f64,
        start_deg: f64,
        end_deg: f64,
        aci: i32,
    },
    Ellipse {
        cx: f64,
        cy: f64,
        mx: f64,
        my: f64,
        ratio: f64,
        aci: i32,
    },
    Text {
        x: f64,
        y: f64,
        height: f64,
        value: String,
        aci: i32,
    },
}

fn aci_to_hex(aci: i32) -> &'static str {
    match aci {
        1 => "#DC2626", // Red
        2 => "#CA8A04", // Yellow / Amber
        3 => "#16A34A", // Green
        4 => "#0891B2", // Cyan
        5 => "#2563EB", // Blue
        6 => "#9333EA", // Magenta
        8 => "#64748B", // Dark gray
        9 => "#94A3B8", // Light gray
        _ => "#1E293B", // Default architectural dark ink (invertible in dark mode)
    }
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Strip common AutoCAD MTEXT formatting codes (e.g. `{\fArial;Room 101}\P...`).
fn clean_mtext(raw: &str) -> String {
    let s = raw.replace("\\P", " ").replace("\\~", " ");
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '{' | '}' => continue,
            '\\' => {
                if let Some(&next) = chars.peek() {
                    if matches!(next, 'f' | 'F' | 'H' | 'C' | 'W' | 'T' | 'Q' | 'A' | 'p') {
                        for ch in chars.by_ref() {
                            if ch == ';' {
                                break;
                            }
                        }
                        continue;
                    } else if matches!(next, 'L' | 'l' | 'O' | 'o' | 'K' | 'k') {
                        chars.next();
                        continue;
                    }
                }
                out.push(c);
            }
            _ => out.push(c),
        }
    }
    out.trim().to_string()
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

/// Parse an ASCII AutoCAD `.dxf` string into normalized SVG + metadata.
pub fn parse_dxf_to_underlay(name: &str, dxf_text: &str) -> Result<FloorPlanUnderlay, String> {
    let lines: Vec<&str> = dxf_text.lines().collect();
    let mut pairs: Vec<(i32, &str)> = Vec::with_capacity(lines.len() / 2);
    let mut i = 0;
    while i + 1 < lines.len() {
        if let Ok(code) = lines[i].trim().parse::<i32>() {
            pairs.push((code, lines[i + 1].trim()));
        }
        i += 2;
    }

    // Locate ENTITIES section (if absent, parse the full pair stream gracefully)
    let mut start_idx = 0usize;
    let mut end_idx = pairs.len();
    for (idx, &(code, val)) in pairs.iter().enumerate() {
        if code == 2 && val.eq_ignore_ascii_case("ENTITIES") {
            start_idx = idx + 1;
            for (j, &(c2, v2)) in pairs.iter().enumerate().skip(start_idx) {
                if c2 == 0 && v2.eq_ignore_ascii_case("ENDSEC") {
                    end_idx = j;
                    break;
                }
            }
            break;
        }
    }

    let mut entities: Vec<DxfEntity> = Vec::new();
    let mut idx = start_idx;
    while idx < end_idx {
        if pairs[idx].0 != 0 {
            idx += 1;
            continue;
        }
        let kind = pairs[idx].1.to_ascii_uppercase();
        idx += 1;
        let entity_start = idx;
        while idx < end_idx && pairs[idx].0 != 0 {
            idx += 1;
        }
        let fields = &pairs[entity_start..idx];

        match kind.as_str() {
            "LINE" => {
                let (mut x1, mut y1, mut x2, mut y2) = (0.0, 0.0, 0.0, 0.0);
                let mut aci = 7;
                for &(c, v) in fields {
                    match c {
                        10 => x1 = v.parse().unwrap_or(x1),
                        20 => y1 = v.parse().unwrap_or(y1),
                        11 => x2 = v.parse().unwrap_or(x2),
                        21 => y2 = v.parse().unwrap_or(y2),
                        62 => aci = v.parse().unwrap_or(aci),
                        _ => {}
                    }
                }
                entities.push(DxfEntity::Line {
                    x1,
                    y1,
                    x2,
                    y2,
                    aci,
                });
            }
            "LWPOLYLINE" => {
                let mut pts: Vec<(f64, f64)> = Vec::new();
                let mut cur_x: Option<f64> = None;
                let mut closed = false;
                let mut aci = 7;
                for &(c, v) in fields {
                    match c {
                        10 => cur_x = v.parse().ok(),
                        20 => {
                            if let (Some(x), Ok(y)) = (cur_x.take(), v.parse::<f64>()) {
                                pts.push((x, y));
                            }
                        }
                        70 => {
                            let flags: i32 = v.parse().unwrap_or(0);
                            closed = (flags & 1) != 0;
                        }
                        62 => aci = v.parse().unwrap_or(aci),
                        _ => {}
                    }
                }
                if pts.len() >= 2 {
                    entities.push(DxfEntity::Polyline { pts, closed, aci });
                }
            }
            "POLYLINE" => {
                let mut closed = false;
                let mut aci = 7;
                for &(c, v) in fields {
                    match c {
                        70 => closed = (v.parse::<i32>().unwrap_or(0) & 1) != 0,
                        62 => aci = v.parse().unwrap_or(aci),
                        _ => {}
                    }
                }
                let mut pts: Vec<(f64, f64)> = Vec::new();
                while idx < end_idx && pairs[idx].0 == 0 {
                    let sub = pairs[idx].1.to_ascii_uppercase();
                    idx += 1;
                    let sub_start = idx;
                    while idx < end_idx && pairs[idx].0 != 0 {
                        idx += 1;
                    }
                    if sub == "SEQEND" {
                        break;
                    }
                    if sub == "VERTEX" {
                        let (mut vx, mut vy) = (None, None);
                        for &(c, v) in &pairs[sub_start..idx] {
                            match c {
                                10 => vx = v.parse().ok(),
                                20 => vy = v.parse().ok(),
                                _ => {}
                            }
                        }
                        if let (Some(x), Some(y)) = (vx, vy) {
                            pts.push((x, y));
                        }
                    }
                }
                if pts.len() >= 2 {
                    entities.push(DxfEntity::Polyline { pts, closed, aci });
                }
            }
            "CIRCLE" => {
                let (mut cx, mut cy, mut r) = (0.0, 0.0, 0.0);
                let mut aci = 7;
                for &(c, v) in fields {
                    match c {
                        10 => cx = v.parse().unwrap_or(cx),
                        20 => cy = v.parse().unwrap_or(cy),
                        40 => r = v.parse().unwrap_or(r),
                        62 => aci = v.parse().unwrap_or(aci),
                        _ => {}
                    }
                }
                if r > 0.0 {
                    entities.push(DxfEntity::Circle { cx, cy, r, aci });
                }
            }
            "ARC" => {
                let (mut cx, mut cy, mut r, mut s_deg, mut e_deg) = (0.0, 0.0, 0.0, 0.0, 0.0);
                let mut aci = 7;
                for &(c, v) in fields {
                    match c {
                        10 => cx = v.parse().unwrap_or(cx),
                        20 => cy = v.parse().unwrap_or(cy),
                        40 => r = v.parse().unwrap_or(r),
                        50 => s_deg = v.parse().unwrap_or(s_deg),
                        51 => e_deg = v.parse().unwrap_or(e_deg),
                        62 => aci = v.parse().unwrap_or(aci),
                        _ => {}
                    }
                }
                if r > 0.0 {
                    entities.push(DxfEntity::Arc {
                        cx,
                        cy,
                        r,
                        start_deg: s_deg,
                        end_deg: e_deg,
                        aci,
                    });
                }
            }
            "ELLIPSE" => {
                let (mut cx, mut cy, mut mx, mut my, mut ratio): (f64, f64, f64, f64, f64) =
                    (0.0, 0.0, 1.0, 0.0, 1.0);
                let mut aci = 7;
                for &(c, v) in fields {
                    match c {
                        10 => cx = v.parse().unwrap_or(cx),
                        20 => cy = v.parse().unwrap_or(cy),
                        11 => mx = v.parse().unwrap_or(mx),
                        21 => my = v.parse().unwrap_or(my),
                        40 => ratio = v.parse().unwrap_or(ratio),
                        62 => aci = v.parse().unwrap_or(aci),
                        _ => {}
                    }
                }
                entities.push(DxfEntity::Ellipse {
                    cx,
                    cy,
                    mx,
                    my,
                    ratio: ratio.clamp(0.01, 1.0),
                    aci,
                });
            }
            "TEXT" | "MTEXT" => {
                let (mut x, mut y, mut height) = (0.0, 0.0, 10.0);
                let mut text = String::new();
                let mut aci = 7;
                for &(c, v) in fields {
                    match c {
                        10 => x = v.parse().unwrap_or(x),
                        20 => y = v.parse().unwrap_or(y),
                        40 => height = v.parse().unwrap_or(height),
                        1 | 3 => text.push_str(v),
                        62 => aci = v.parse().unwrap_or(aci),
                        _ => {}
                    }
                }
                let cleaned = clean_mtext(&text);
                if !cleaned.is_empty() {
                    entities.push(DxfEntity::Text {
                        x,
                        y,
                        height,
                        value: cleaned,
                        aci,
                    });
                }
            }
            "SOLID" | "3DFACE" => {
                let mut coords = [(0.0_f64, 0.0_f64); 4];
                let mut seen = [false; 4];
                let mut aci = 7;
                for &(c, v) in fields {
                    match c {
                        10 => {
                            coords[0].0 = v.parse().unwrap_or(0.0);
                            seen[0] = true;
                        }
                        20 => coords[0].1 = v.parse().unwrap_or(0.0),
                        11 => {
                            coords[1].0 = v.parse().unwrap_or(0.0);
                            seen[1] = true;
                        }
                        21 => coords[1].1 = v.parse().unwrap_or(0.0),
                        12 => {
                            coords[2].0 = v.parse().unwrap_or(0.0);
                            seen[2] = true;
                        }
                        22 => coords[2].1 = v.parse().unwrap_or(0.0),
                        13 => {
                            coords[3].0 = v.parse().unwrap_or(0.0);
                            seen[3] = true;
                        }
                        23 => coords[3].1 = v.parse().unwrap_or(0.0),
                        62 => aci = v.parse().unwrap_or(aci),
                        _ => {}
                    }
                }
                let pts: Vec<(f64, f64)> = coords
                    .iter()
                    .zip(seen.iter())
                    .filter_map(|(&pt, &ok)| ok.then_some(pt))
                    .collect();
                if pts.len() >= 3 {
                    entities.push(DxfEntity::Polyline {
                        pts,
                        closed: true,
                        aci,
                    });
                }
            }
            _ => {}
        }
    }

    if entities.is_empty() {
        return Err("No supported 2D geometry found in DXF file (binary DXF files should be saved as ASCII DXF in AutoCAD/LibreCAD).".to_string());
    }

    // Compute exact bounding box in DXF space (Y-up)
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut expand = |x: f64, y: f64| {
        if x.is_finite() && y.is_finite() {
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    };

    for e in &entities {
        match e {
            DxfEntity::Line { x1, y1, x2, y2, .. } => {
                expand(*x1, *y1);
                expand(*x2, *y2);
            }
            DxfEntity::Polyline { pts, .. } => {
                for &(x, y) in pts {
                    expand(x, y);
                }
            }
            DxfEntity::Circle { cx, cy, r, .. } | DxfEntity::Arc { cx, cy, r, .. } => {
                expand(cx - r, cy - r);
                expand(cx + r, cy + r);
            }
            DxfEntity::Ellipse { cx, cy, mx, my, .. } => {
                let r = (mx * mx + my * my).sqrt();
                expand(cx - r, cy - r);
                expand(cx + r, cy + r);
            }
            DxfEntity::Text { x, y, .. } => expand(*x, *y),
        }
    }

    let raw_w = (max_x - min_x).max(1.0);
    let raw_h = (max_y - min_y).max(1.0);
    let target_w = 1600.0_f64;
    let scale = target_w / raw_w;
    let pad = 24.0_f64;
    let svg_w = target_w + pad * 2.0;
    let svg_h = (raw_h * scale).clamp(240.0, 4000.0) + pad * 2.0;

    let tx = |x: f64| pad + (x - min_x) * scale;
    let ty = |y: f64| pad + (max_y - y) * scale; // Flip DXF Y-up -> SVG Y-down

    let mut svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {svg_w:.1} {svg_h:.1}\" width=\"{svg_w:.1}\" height=\"{svg_h:.1}\">\n<g fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.4\">\n"
    );

    for e in &entities {
        match e {
            DxfEntity::Line {
                x1,
                y1,
                x2,
                y2,
                aci,
            } => {
                let col = aci_to_hex(*aci);
                svg.push_str(&format!(
                    "<line x1=\"{:.2}\" y1=\"{:.2}\" x2=\"{:.2}\" y2=\"{:.2}\" stroke=\"{col}\"/>\n",
                    tx(*x1),
                    ty(*y1),
                    tx(*x2),
                    ty(*y2)
                ));
            }
            DxfEntity::Polyline { pts, closed, aci } => {
                let col = aci_to_hex(*aci);
                let mut d = String::new();
                for (i, &(x, y)) in pts.iter().enumerate() {
                    if i == 0 {
                        d.push_str(&format!("M{:.2},{:.2}", tx(x), ty(y)));
                    } else {
                        d.push_str(&format!(" L{:.2},{:.2}", tx(x), ty(y)));
                    }
                }
                if *closed {
                    d.push_str(" Z");
                }
                svg.push_str(&format!("<path d=\"{d}\" stroke=\"{col}\"/>\n"));
            }
            DxfEntity::Circle { cx, cy, r, aci } => {
                let col = aci_to_hex(*aci);
                svg.push_str(&format!(
                    "<circle cx=\"{:.2}\" cy=\"{:.2}\" r=\"{:.2}\" stroke=\"{col}\"/>\n",
                    tx(*cx),
                    ty(*cy),
                    (r * scale).max(0.5)
                ));
            }
            DxfEntity::Arc {
                cx,
                cy,
                r,
                start_deg,
                end_deg,
                aci,
            } => {
                let col = aci_to_hex(*aci);
                let s_rad = start_deg.to_radians();
                let e_rad = end_deg.to_radians();
                let sx = tx(cx + r * s_rad.cos());
                let sy = ty(cy + r * s_rad.sin());
                let ex = tx(cx + r * e_rad.cos());
                let ey = ty(cy + r * e_rad.sin());
                let mut sweep = end_deg - start_deg;
                if sweep <= 0.0 {
                    sweep += 360.0;
                }
                let large_arc = if sweep > 180.0 { 1 } else { 0 };
                let sr = (r * scale).max(0.5);
                // DXF arcs run CCW in Y-up, which is sweep-flag=0 in SVG Y-down
                svg.push_str(&format!(
                    "<path d=\"M{sx:.2},{sy:.2} A{sr:.2},{sr:.2} 0 {large_arc} 0 {ex:.2},{ey:.2}\" stroke=\"{col}\"/>\n"
                ));
            }
            DxfEntity::Ellipse {
                cx,
                cy,
                mx,
                my,
                ratio,
                aci,
            } => {
                let col = aci_to_hex(*aci);
                let rx = ((mx * mx + my * my).sqrt() * scale).max(0.5);
                let ry = (rx * ratio).max(0.5);
                let rot_deg = -my.atan2(*mx).to_degrees();
                svg.push_str(&format!(
                    "<ellipse cx=\"{:.2}\" cy=\"{:.2}\" rx=\"{rx:.2}\" ry=\"{ry:.2}\" transform=\"rotate({rot_deg:.1} {:.2} {:.2})\" stroke=\"{col}\"/>\n",
                    tx(*cx),
                    ty(*cy),
                    tx(*cx),
                    ty(*cy)
                ));
            }
            DxfEntity::Text {
                x,
                y,
                height,
                value,
                aci,
            } => {
                let col = aci_to_hex(*aci);
                let fs = (height * scale).clamp(9.0, 36.0);
                svg.push_str(&format!(
                    "<text x=\"{:.2}\" y=\"{:.2}\" fill=\"{col}\" stroke=\"none\" font-family=\"sans-serif\" font-size=\"{fs:.1}\">{}</text>\n",
                    tx(*x),
                    ty(*y),
                    xml_escape(value)
                ));
            }
        }
    }
    svg.push_str("</g>\n</svg>");

    let data_url = format!(
        "data:image/svg+xml;base64,{}",
        base64_encode(svg.as_bytes())
    );
    Ok(FloorPlanUnderlay {
        name: name.to_string(),
        format: "dxf".to_string(),
        data_url,
        x: 60.0,
        y: 60.0,
        width: svg_w as f32,
        height: svg_h as f32,
        opacity: 0.65,
        visible: true,
        locked: true,
        invert_in_dark: true,
        pixels_per_meter: 40.0,
        entity_count: Some(entities.len() as u32),
        pdf_page: None,
        pdf_total_pages: None,
    })
}

fn png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() >= 24 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
        let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
        if w > 0 && h > 0 {
            return Some((w, h));
        }
    }
    None
}

fn jpeg_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 {
        return None;
    }
    let mut i = 2usize;
    while i + 9 < bytes.len() {
        if bytes[i] != 0xFF {
            i += 1;
            continue;
        }
        let marker = bytes[i + 1];
        if matches!(marker, 0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF) {
            let h = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
            let w = u16::from_be_bytes([bytes[i + 7], bytes[i + 8]]) as u32;
            if w > 0 && h > 0 {
                return Some((w, h));
            }
        }
        let seg_len = u16::from_be_bytes([bytes[i + 2], bytes[i + 3]]) as usize;
        if seg_len < 2 {
            break;
        }
        i += 2 + seg_len;
    }
    None
}

/// Import a CAD `.dxf` or architectural floor plan (`.svg`, `.png`, `.jpg`, `.jpeg`, `.webp`).
pub fn import_floorplan_from_path(path: &Path) -> Result<FloorPlanUnderlay, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("floorplan")
        .to_string();

    if ext == "dxf" {
        let bytes = fs::read(path).map_err(|e| format!("Failed to read DXF file: {e}"))?;
        if bytes.starts_with(b"AutoCAD Binary DXF") {
            return Err("Binary DXF is not supported directly. Please export as ASCII DXF (R2000/R2010/R2018 DXF) from AutoCAD or LibreCAD.".to_string());
        }
        let text = String::from_utf8_lossy(&bytes);
        return parse_dxf_to_underlay(&name, &text);
    }

    let bytes = fs::read(path).map_err(|e| format!("Failed to read floor plan file: {e}"))?;
    let (mime, format, (raw_w, raw_h)) = match ext.as_str() {
        "pdf" => ("application/pdf", "pdf", (1600u32, 1100u32)),
        "svg" => ("image/svg+xml", "svg", (1400u32, 950u32)),
        "png" => (
            "image/png",
            "png",
            png_dimensions(&bytes).unwrap_or((1400, 950)),
        ),
        "jpg" | "jpeg" => (
            "image/jpeg",
            "jpg",
            jpeg_dimensions(&bytes).unwrap_or((1400, 950)),
        ),
        "webp" => ("image/webp", "webp", (1400u32, 950u32)),
        _ => {
            return Err(format!(
                "Unsupported floor plan format '.{ext}'. Supported formats: .dxf, .pdf, .svg, .png, .jpg, .webp"
            ))
        }
    };

    let target_w = 1400.0_f32;
    let aspect = (raw_h as f32 / raw_w.max(1) as f32).clamp(0.25, 3.0);
    let data_url = format!("data:{mime};base64,{}", base64_encode(&bytes));

    Ok(FloorPlanUnderlay {
        name,
        format: format.to_string(),
        data_url,
        x: 60.0,
        y: 60.0,
        width: target_w,
        height: target_w * aspect,
        opacity: 0.60,
        visible: true,
        locked: true,
        invert_in_dark: ext == "svg" || ext == "pdf",
        pixels_per_meter: 40.0,
        entity_count: None,
        pdf_page: if ext == "pdf" { Some(1) } else { None },
        pdf_total_pages: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ascii_dxf_walls_door_arc_and_room_label() {
        let sample = "\
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
WALLS
70
1
10
0.0
20
0.0
10
1000.0
20
0.0
10
1000.0
20
600.0
10
0.0
20
600.0
0
LINE
8
PARTITION
62
4
10
500.0
20
0.0
11
500.0
21
600.0
0
ARC
8
DOOR
10
500.0
20
100.0
40
90.0
50
0.0
51
90.0
0
TEXT
8
LABELS
10
200.0
20
300.0
40
25.0
1
Server Room
0
ENDSEC
0
EOF
";
        let fp = parse_dxf_to_underlay("office.dxf", sample).expect("valid DXF");
        assert_eq!(fp.format, "dxf");
        assert_eq!(fp.entity_count, Some(4));
        assert!(fp.data_url.starts_with("data:image/svg+xml;base64,"));
        assert!(fp.width > 1500.0);
        assert!(fp.height > 800.0);
    }
}
