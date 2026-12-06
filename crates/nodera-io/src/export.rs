//! Diagram exporters: SVG (vector), PNG (`tiny-skia` + `ab_glyph` text), and clean-room
//! vector PDF 1.4 with stencil `VectorPrimitive` geometry, port markers, smart connectors,
//! and shaped Persian/Latin text using the embedded Vazirmatn font.

use std::path::Path;

use ab_glyph::{point, Font, FontRef, OutlineCurve, PxScale, ScaleFont};
use nodera_core::{
    cable_visual_style, find_stencil, format_connector_label_with_cable,
    resolve_effective_cable_type, route_page_connectors, Document, Page, PortKind, Shape,
    VectorPrimitive,
};
use nodera_render::shape_persian_for_display;
use serde::{Deserialize, Serialize};
use tiny_skia::{Color, FillRule, Paint, PathBuilder, Pixmap, Stroke, StrokeDash, Transform};

const VAZIRMATN_TTF: &[u8] = include_bytes!("../../../assets/fonts/Vazirmatn-Regular.ttf");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportBackground {
    #[default]
    Dark,
    Light,
    Transparent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportOptions {
    pub background: ExportBackground,
    pub watermark: bool,
    pub padding: f32,
}

impl Default for ExportOptions {
    fn default() -> Self {
        Self {
            background: ExportBackground::Dark,
            watermark: false,
            padding: 40.0,
        }
    }
}

fn coverage_radius_px(s: &Shape) -> Option<f32> {
    if !s.meta.show_coverage {
        return None;
    }
    let meters = s.meta.coverage_radius_meters.unwrap_or(20) as f32;
    Some((meters * 8.0).clamp(40.0, 480.0))
}

fn page_bounds(page: &Page, pad: f32) -> (f32, f32, f32, f32) {
    let has_fp = page.floor_plan.as_ref().is_some_and(|fp| fp.visible)
        || page
            .layers
            .iter()
            .any(|l| l.visible && l.floor_plan.is_some());
    if page.shapes.is_empty() && !has_fp {
        return (0.0, 0.0, 800.0, 500.0);
    }
    let mut min_x = f32::MAX;
    let mut min_y = f32::MAX;
    let mut max_x = f32::MIN;
    let mut max_y = f32::MIN;
    for layer in &page.layers {
        if layer.visible {
            if let Some(fp) = layer.floor_plan.as_ref() {
                min_x = min_x.min(fp.x);
                min_y = min_y.min(fp.y);
                max_x = max_x.max(fp.x + fp.width);
                max_y = max_y.max(fp.y + fp.height);
            }
        }
    }
    if let Some(fp) = page.floor_plan.as_ref().filter(|fp| fp.visible) {
        min_x = min_x.min(fp.x);
        min_y = min_y.min(fp.y);
        max_x = max_x.max(fp.x + fp.width);
        max_y = max_y.max(fp.y + fp.height);
    }
    for s in &page.shapes {
        min_x = min_x.min(s.rect.x);
        min_y = min_y.min(s.rect.y);
        max_x = max_x.max(s.rect.right());
        max_y = max_y.max(s.rect.bottom());
        if let Some(r) = coverage_radius_px(s) {
            let c = s.rect.center();
            min_x = min_x.min(c.x - r);
            min_y = min_y.min(c.y - r);
            max_x = max_x.max(c.x + r);
            max_y = max_y.max(c.y + r);
        }
    }
    (
        min_x - pad,
        min_y - pad,
        (max_x - min_x + pad * 2.0).max(320.0),
        (max_y - min_y + pad * 2.0).max(200.0),
    )
}

fn xml_esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn rgba_css(c: [u8; 4]) -> String {
    format!(
        "rgba({},{},{},{:.3})",
        c[0],
        c[1],
        c[2],
        c[3] as f32 / 255.0
    )
}

fn token_color(token: &str, dark_bg: bool) -> [u8; 4] {
    match token {
        "surface" => {
            if dark_bg {
                [18, 22, 34, 240]
            } else {
                [255, 255, 255, 245]
            }
        }
        "surface_alt" => {
            if dark_bg {
                [28, 34, 52, 240]
            } else {
                [238, 242, 248, 245]
            }
        }
        "accent" | "primary" => [22, 139, 255, 255],
        "cyan" => [0, 229, 229, 255],
        "violet" => [139, 92, 246, 255],
        "magenta" => [217, 70, 239, 255],
        "danger" | "red" => [239, 68, 68, 255],
        "success" | "green" => [34, 197, 94, 255],
        "warning" | "amber" => [250, 204, 21, 255],
        _ => {
            if dark_bg {
                [100, 116, 139, 220]
            } else {
                [71, 85, 105, 220]
            }
        }
    }
}

fn port_color(kind: PortKind) -> [u8; 4] {
    match kind {
        PortKind::Rj45 => [22, 139, 255, 255],
        PortKind::Rj45Poe => [0, 229, 229, 255],
        PortKind::Sfp | PortKind::Fiber => [250, 204, 21, 255],
        PortKind::Power => [239, 68, 68, 255],
        PortKind::Wireless => [139, 92, 246, 255],
        _ => [148, 163, 184, 255],
    }
}

fn camera_lens_world_pos(s: &Shape) -> (f32, f32) {
    let c = s.rect.center();
    let mut lx = c.x;
    let mut ly = c.y;
    if let Some(st) = s.stencil_id.as_deref().and_then(find_stencil) {
        for prim in &st.primitives {
            if let VectorPrimitive::CameraLens { ncx, ncy, .. } = *prim {
                lx = s.rect.x + ncx * s.rect.w;
                ly = s.rect.y + ncy * s.rect.h;
                break;
            }
        }
    }
    if s.rotation_deg.abs() > 0.01 {
        let rad = s.rotation_deg.to_radians();
        let (sin, cos) = rad.sin_cos();
        let dx = lx - c.x;
        let dy = ly - c.y;
        return (c.x + dx * cos - dy * sin, c.y + dx * sin + dy * cos);
    }
    (lx, ly)
}

fn is_camera_stencil(s: &Shape) -> bool {
    s.stencil_id.is_some()
}

fn visible_shapes(page: &Page) -> impl Iterator<Item = &Shape> {
    page.shapes.iter().filter(|s| {
        page.layers
            .iter()
            .find(|l| l.id == s.layer_id)
            .map(|l| l.visible)
            .unwrap_or(true)
    })
}

/// Export active page to a crisp standalone vector SVG file matching canvas stencils & text.
pub fn export_svg(path: &Path, doc: &Document, opts: &ExportOptions) -> Result<(), String> {
    let page = doc.active_page();
    let (ox, oy, w, h) = page_bounds(page, opts.padding);
    let dark_bg = opts.background != ExportBackground::Light;
    let mut body = String::new();

    match opts.background {
        ExportBackground::Dark => body.push_str(&format!(
            "<rect x=\"0\" y=\"0\" width=\"{w:.1}\" height=\"{h:.1}\" fill=\"#050609\"/>\n"
        )),
        ExportBackground::Light => body.push_str(&format!(
            "<rect x=\"0\" y=\"0\" width=\"{w:.1}\" height=\"{h:.1}\" fill=\"#F4F7FB\"/>\n"
        )),
        ExportBackground::Transparent => {}
    }

    // Optional CAD / PDF / architectural floor-plan layers (per-layer visibility & opacity)
    for layer in &page.layers {
        if !layer.visible {
            continue;
        }
        if let Some(fp) = layer.floor_plan.as_ref() {
            let fx = fp.x - ox;
            let fy = fp.y - oy;
            let filter_attr = if dark_bg && fp.invert_in_dark {
                r#" style="filter:invert(0.88) hue-rotate(180deg)""#
            } else {
                ""
            };
            body.push_str(&format!(
                r#"<image href="{}" x="{fx:.1}" y="{fy:.1}" width="{:.1}" height="{:.1}" opacity="{:.3}" preserveAspectRatio="none"{filter_attr}/>"#,
                xml_esc(&fp.data_url),
                fp.width,
                fp.height,
                layer.opacity.clamp(0.05, 1.0)
            ));
            body.push('\n');
        }
    }
    // Legacy single page-level floor-plan underlay (v1.9.0/v1.9.1 files)
    if let Some(fp) = page.floor_plan.as_ref().filter(|fp| fp.visible) {
        let fx = fp.x - ox;
        let fy = fp.y - oy;
        let filter_attr = if dark_bg && fp.invert_in_dark {
            r#" style="filter:invert(0.88) hue-rotate(180deg)""#
        } else {
            ""
        };
        body.push_str(&format!(
            r#"<image href="{}" x="{fx:.1}" y="{fy:.1}" width="{:.1}" height="{:.1}" opacity="{:.3}" preserveAspectRatio="none"{filter_attr}/>"#,
            xml_esc(&fp.data_url),
            fp.width,
            fp.height,
            fp.opacity.clamp(0.05, 1.0)
        ));
        body.push('\n');
    }

    // Wireless signal coverage rings
    for s in visible_shapes(page) {
        if let Some(r) = coverage_radius_px(s) {
            let c = s.rect.center();
            let cx = c.x - ox;
            let cy = c.y - oy;
            body.push_str(&format!(
                "<circle cx=\"{cx:.1}\" cy=\"{cy:.1}\" r=\"{r:.1}\" fill=\"rgba(139,92,246,0.09)\" stroke=\"rgba(139,92,246,0.55)\" stroke-width=\"1.2\" stroke-dasharray=\"6 4\"/>\n"
            ));
            body.push_str(&format!(
                "<circle cx=\"{cx:.1}\" cy=\"{cy:.1}\" r=\"{:.1}\" fill=\"none\" stroke=\"rgba(0,229,229,0.32)\" stroke-width=\"0.9\" stroke-dasharray=\"4 4\"/>\n",
                r * 0.66
            ));
            body.push_str(&format!(
                "<circle cx=\"{cx:.1}\" cy=\"{cy:.1}\" r=\"{:.1}\" fill=\"none\" stroke=\"rgba(0,229,229,0.22)\" stroke-width=\"0.8\" stroke-dasharray=\"3 4\"/>\n",
                r * 0.33
            ));
        }
    }

    // FOV cones
    for s in visible_shapes(page) {
        if let Some(fov) = &s.fov {
            if fov.enabled {
                let (lx, ly) = camera_lens_world_pos(s);
                let cx = lx - ox;
                let cy = ly - oy;
                let r = (fov.range_meters * 12.0).clamp(24.0, 500.0);
                let half = (fov.angle_deg * 0.5).to_radians();
                let hd = (fov.heading_deg + s.rotation_deg).to_radians();
                let a0 = hd - half;
                let a1 = hd + half;
                let x0 = cx + a0.cos() * r;
                let y0 = cy + a0.sin() * r;
                let x1 = cx + a1.cos() * r;
                let y1 = cy + a1.sin() * r;
                let large = if fov.angle_deg > 180.0 { 1 } else { 0 };
                body.push_str(&format!(
                    "<path d=\"M {cx:.1} {cy:.1} L {x0:.1} {y0:.1} A {r:.1} {r:.1} 0 {large} 1 {x1:.1} {y1:.1} Z\" fill=\"{}\" stroke=\"#00E5E5\" stroke-width=\"1\"/>\n",
                    rgba_css(fov.color_rgba)
                ));
            }
        }
    }

    // Smart Connectors (port-accurate, obstacle-aware, cable-typed visual styling)
    let routes = route_page_connectors(page, find_stencil);
    for conn in &page.connectors {
        let pts = routes.get(&conn.id).cloned().unwrap_or_default();
        if pts.len() >= 2 {
            let eff_cable = resolve_effective_cable_type(conn, page);
            let cstyle = cable_visual_style(eff_cable);
            let pstr: String = pts
                .iter()
                .map(|p| format!("{:.1},{:.1}", p.x - ox, p.y - oy))
                .collect::<Vec<_>>()
                .join(" ");
            let dash_attr = if !cstyle.dash_pattern.is_empty() {
                let d: Vec<String> = cstyle
                    .dash_pattern
                    .iter()
                    .map(|v| format!("{v:.1}"))
                    .collect();
                format!(" stroke-dasharray=\"{}\"", d.join(" "))
            } else {
                String::new()
            };
            if cstyle.is_wireless {
                body.push_str(&format!(
                    "<polyline points=\"{pstr}\" fill=\"none\" stroke=\"{}\" stroke-opacity=\"0.22\" stroke-width=\"{:.1}\" stroke-linecap=\"round\" stroke-dasharray=\"2 8\"/>\n",
                    rgba_css(conn.color),
                    conn.width + 4.0
                ));
            }
            body.push_str(&format!(
                "<polyline points=\"{pstr}\" fill=\"none\" stroke=\"{}\" stroke-width=\"{:.1}\" stroke-linecap=\"round\" stroke-linejoin=\"round\"{dash_attr}/>\n",
                rgba_css(conn.color),
                conn.width
            ));
            let mid = pts[pts.len() / 2];
            let lbl = format_connector_label_with_cable(conn, eff_cable);
            if !lbl.is_empty() {
                let mx = mid.x - ox;
                let my = mid.y - oy - 10.0;
                if conn.show_cable_badge {
                    let pill_w = (lbl.chars().count() as f32 * 6.4 + 14.0).clamp(38.0, 220.0);
                    let pill_h = 16.0_f32;
                    let pill_fill = if dark_bg {
                        "rgba(12,16,28,0.88)"
                    } else {
                        "rgba(255,255,255,0.92)"
                    };
                    let pill_txt = if dark_bg { "#E2E8F0" } else { "#1E293B" };
                    body.push_str(&format!(
                        "<rect x=\"{:.1}\" y=\"{:.1}\" width=\"{pill_w:.1}\" height=\"{pill_h:.1}\" rx=\"5\" fill=\"{pill_fill}\" stroke=\"{}\" stroke-width=\"1\"/>\n",
                        mx - pill_w * 0.5,
                        my - pill_h * 0.72,
                        rgba_css(conn.color)
                    ));
                    body.push_str(&format!(
                        "<text x=\"{mx:.1}\" y=\"{my:.1}\" text-anchor=\"middle\" fill=\"{pill_txt}\" font-family=\"Vazirmatn, Exo 2, sans-serif\" font-size=\"10.5\">{}</text>\n",
                        xml_esc(&lbl)
                    ));
                } else {
                    body.push_str(&format!(
                        "<text x=\"{mx:.1}\" y=\"{:.1}\" text-anchor=\"middle\" fill=\"#98A2B8\" font-family=\"Vazirmatn, Exo 2, sans-serif\" font-size=\"11\">{}</text>\n",
                        mid.y - oy - 8.0,
                        xml_esc(&lbl)
                    ));
                }
            }
        }
    }

    // Shapes + Stencil VectorPrimitives + Ports + Labels
    let text_col = if dark_bg { "#F4F7FB" } else { "#050609" };
    for s in visible_shapes(page) {
        let x = s.rect.x - ox;
        let y = s.rect.y - oy;
        let sw = s.rect.w;
        let sh = s.rect.h;
        let cx = x + sw * 0.5;
        let cy = y + sh * 0.5;
        let rotated = s.rotation_deg.abs() > 0.1;
        if rotated {
            body.push_str(&format!(
                "<g transform=\"rotate({:.1} {cx:.1} {cy:.1})\">\n",
                s.rotation_deg
            ));
        }

        if !is_camera_stencil(s) {
            body.push_str(&format!(
                "<rect x=\"{x:.1}\" y=\"{y:.1}\" width=\"{sw:.1}\" height=\"{sh:.1}\" rx=\"{:.1}\" fill=\"{}\" stroke=\"{}\" stroke-width=\"{:.1}\"/>\n",
                s.style.corner_radius,
                rgba_css(s.style.fill),
                rgba_css(s.style.stroke),
                s.style.stroke_width
            ));
        }

        if let Some(st) = s.stencil_id.as_deref().and_then(find_stencil) {
            for prim in &st.primitives {
                match prim {
                    VectorPrimitive::Rect {
                        nx,
                        ny,
                        nw,
                        nh,
                        radius,
                        fill_token,
                        stroke_token,
                        ..
                    } => {
                        let fill = fill_token
                            .as_deref()
                            .map(|t| rgba_css(token_color(t, dark_bg)))
                            .unwrap_or_else(|| "none".to_string());
                        let stroke = stroke_token
                            .as_deref()
                            .map(|t| rgba_css(token_color(t, dark_bg)))
                            .unwrap_or_else(|| "none".to_string());
                        body.push_str(&format!(
                            "<rect x=\"{:.1}\" y=\"{:.1}\" width=\"{:.1}\" height=\"{:.1}\" rx=\"{radius:.1}\" fill=\"{fill}\" stroke=\"{stroke}\" stroke-width=\"1\"/>\n",
                            x + nx * sw,
                            y + ny * sh,
                            nw * sw,
                            nh * sh
                        ));
                    }
                    VectorPrimitive::Circle {
                        ncx,
                        ncy,
                        nr,
                        fill_token,
                        stroke_token,
                        ..
                    } => {
                        let fill = fill_token
                            .as_deref()
                            .map(|t| rgba_css(token_color(t, dark_bg)))
                            .unwrap_or_else(|| "none".to_string());
                        let stroke = stroke_token
                            .as_deref()
                            .map(|t| rgba_css(token_color(t, dark_bg)))
                            .unwrap_or_else(|| "none".to_string());
                        body.push_str(&format!(
                            "<circle cx=\"{:.1}\" cy=\"{:.1}\" r=\"{:.1}\" fill=\"{fill}\" stroke=\"{stroke}\" stroke-width=\"1\"/>\n",
                            x + ncx * sw,
                            y + ncy * sh,
                            nr * sw.min(sh)
                        ));
                    }
                    VectorPrimitive::Line {
                        nx1,
                        ny1,
                        nx2,
                        ny2,
                        stroke_token,
                        width,
                        ..
                    } => {
                        body.push_str(&format!(
                            "<line x1=\"{:.1}\" y1=\"{:.1}\" x2=\"{:.1}\" y2=\"{:.1}\" stroke=\"{}\" stroke-width=\"{width:.1}\"/>\n",
                            x + nx1 * sw,
                            y + ny1 * sh,
                            x + nx2 * sw,
                            y + ny2 * sh,
                            rgba_css(token_color(stroke_token, dark_bg))
                        ));
                    }
                    VectorPrimitive::PortRow {
                        nx,
                        ny,
                        nw,
                        nh,
                        count,
                        kind,
                        ..
                    } => {
                        let cnt = (*count).clamp(1, 24) as usize;
                        let px = x + nx * sw;
                        let py = y + ny * sh;
                        let pw = nw * sw;
                        let ph = (nh * sh).max(4.0);
                        let step = pw / cnt as f32;
                        let col = rgba_css(port_color(*kind));
                        for i in 0..cnt {
                            body.push_str(&format!(
                                "<rect x=\"{:.1}\" y=\"{:.1}\" width=\"{:.1}\" height=\"{ph:.1}\" rx=\"1\" fill=\"{col}\" opacity=\"0.85\"/>\n",
                                px + i as f32 * step + 1.0,
                                py,
                                (step - 2.0).max(2.0)
                            ));
                        }
                    }
                    VectorPrimitive::LedDot { ncx, ncy, .. } => {
                        let col = if s.meta.active { "#22C55E" } else { "#64748B" };
                        body.push_str(&format!(
                            "<circle cx=\"{:.1}\" cy=\"{:.1}\" r=\"2.4\" fill=\"{col}\"/>\n",
                            x + ncx * sw,
                            y + ncy * sh
                        ));
                    }
                    VectorPrimitive::RackScrew { ncx, ncy, .. } => {
                        body.push_str(&format!(
                            "<circle cx=\"{:.1}\" cy=\"{:.1}\" r=\"2.2\" fill=\"#64748B\" stroke=\"#CBD5E1\" stroke-width=\"0.6\"/>\n",
                            x + ncx * sw,
                            y + ncy * sh
                        ));
                    }
                    VectorPrimitive::CameraLens { ncx, ncy, nr, .. } => {
                        let r = (nr * sw.min(sh)).max(4.0);
                        let lx = x + ncx * sw;
                        let ly = y + ncy * sh;
                        body.push_str(&format!(
                            "<circle cx=\"{lx:.1}\" cy=\"{ly:.1}\" r=\"{r:.1}\" fill=\"#0B1220\" stroke=\"#00E5E5\" stroke-width=\"1.4\"/>\n"
                        ));
                        body.push_str(&format!(
                            "<circle cx=\"{lx:.1}\" cy=\"{ly:.1}\" r=\"{:.1}\" fill=\"#168BFF\"/>\n",
                            r * 0.45
                        ));
                    }
                }
            }
            for port in &st.ports {
                body.push_str(&format!(
                    "<circle cx=\"{:.1}\" cy=\"{:.1}\" r=\"2.5\" fill=\"{}\" stroke=\"#050609\" stroke-width=\"0.7\"/>\n",
                    x + port.nx * sw,
                    y + port.ny * sh,
                    rgba_css(port_color(port.kind))
                ));
            }
        }

        if rotated {
            body.push_str(
                "</g>
",
            );
        }

        if !s.text.trim().is_empty() {
            let halo_col = if dark_bg { "#050609" } else { "#F4F7FB" };
            let lines: Vec<&str> = s.text.lines().take(3).collect();
            let line_h = s.style.font_size * 1.25;
            let label_cy = if s.stencil_id.is_some() {
                y + sh + 15.0
            } else {
                cy
            };
            let start_y = label_cy - (lines.len().saturating_sub(1) as f32 * line_h) * 0.5;
            for (idx, line) in lines.iter().enumerate() {
                body.push_str(&format!(
                    "<text x=\"{cx:.1}\" y=\"{:.1}\" text-anchor=\"middle\" dominant-baseline=\"middle\" fill=\"{text_col}\" stroke=\"{halo_col}\" stroke-width=\"3.5\" stroke-linejoin=\"round\" paint-order=\"stroke\" font-family=\"Vazirmatn, Exo 2, sans-serif\" font-size=\"{:.1}\">{}</text>
",
                    start_y + idx as f32 * line_h,
                    s.style.font_size,
                    xml_esc(line)
                ));
            }
        }
    }

    if opts.watermark {
        body.push_str(&format!(
            "<text x=\"{:.1}\" y=\"{:.1}\" text-anchor=\"end\" fill=\"rgba(139,92,246,0.55)\" font-family=\"Exo 2, sans-serif\" font-size=\"11\">NODERA • Think. Connect. Visualize.</text>\n",
            w - 14.0,
            h - 12.0
        ));
    }

    let svg = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="{w:.0}" height="{h:.0}" viewBox="0 0 {w:.0} {h:.0}">
{body}</svg>
"#
    );
    std::fs::write(path, svg.as_bytes()).map_err(|e| format!("write svg: {e}"))
}

fn fill_rect_px(pixmap: &mut Pixmap, x: f32, y: f32, w: f32, h: f32, rgba: [u8; 4]) {
    if let Some(rect) = tiny_skia::Rect::from_xywh(x, y, w.max(0.5), h.max(0.5)) {
        let sk_path = PathBuilder::from_rect(rect);
        let mut p = Paint::default();
        p.set_color_rgba8(rgba[0], rgba[1], rgba[2], rgba[3]);
        p.anti_alias = true;
        pixmap.fill_path(&sk_path, &p, FillRule::Winding, Transform::identity(), None);
    }
}

fn stroke_rect_px(pixmap: &mut Pixmap, x: f32, y: f32, w: f32, h: f32, rgba: [u8; 4], width: f32) {
    if let Some(rect) = tiny_skia::Rect::from_xywh(x, y, w.max(0.5), h.max(0.5)) {
        let sk_path = PathBuilder::from_rect(rect);
        let mut p = Paint::default();
        p.set_color_rgba8(rgba[0], rgba[1], rgba[2], rgba[3]);
        p.anti_alias = true;
        let stroke = Stroke {
            width: width.max(0.8),
            ..Default::default()
        };
        pixmap.stroke_path(&sk_path, &p, &stroke, Transform::identity(), None);
    }
}

fn fill_circle_px(pixmap: &mut Pixmap, cx: f32, cy: f32, r: f32, rgba: [u8; 4]) {
    if let Some(sk_path) = PathBuilder::from_circle(cx, cy, r.max(0.5)) {
        let mut p = Paint::default();
        p.set_color_rgba8(rgba[0], rgba[1], rgba[2], rgba[3]);
        p.anti_alias = true;
        pixmap.fill_path(&sk_path, &p, FillRule::Winding, Transform::identity(), None);
    }
}

fn stroke_circle_px(
    pixmap: &mut Pixmap,
    cx: f32,
    cy: f32,
    r: f32,
    rgba: [u8; 4],
    width: f32,
    dashed: bool,
) {
    if let Some(sk_path) = PathBuilder::from_circle(cx, cy, r.max(0.5)) {
        let mut p = Paint::default();
        p.set_color_rgba8(rgba[0], rgba[1], rgba[2], rgba[3]);
        p.anti_alias = true;
        let stroke = Stroke {
            width: width.max(0.8),
            dash: if dashed {
                tiny_skia::StrokeDash::new(vec![6.0, 4.0], 0.0)
            } else {
                None
            },
            ..Default::default()
        };
        pixmap.stroke_path(&sk_path, &p, &stroke, Transform::identity(), None);
    }
}

fn draw_text_png(
    pixmap: &mut Pixmap,
    font: &FontRef<'_>,
    text: &str,
    center_x: f32,
    center_y: f32,
    font_size: f32,
    rgba: [u8; 4],
) {
    let shaped = shape_persian_for_display(text);
    let lines: Vec<&str> = shaped.lines().take(3).collect();
    if lines.is_empty() {
        return;
    }
    let scale = PxScale::from(font_size.clamp(9.0, 48.0));
    let scaled = font.as_scaled(scale);
    let line_h = scaled.ascent() - scaled.descent() + scaled.line_gap();
    let total_h = line_h * lines.len() as f32;
    let pw = pixmap.width() as i32;
    let ph = pixmap.height() as i32;

    for (line_idx, line) in lines.iter().enumerate() {
        let mut line_w = 0.0_f32;
        for ch in line.chars() {
            line_w += scaled.h_advance(scaled.glyph_id(ch));
        }
        let mut pen_x = center_x - line_w * 0.5;
        let baseline_y = center_y - total_h * 0.5 + scaled.ascent() + line_idx as f32 * line_h;

        for ch in line.chars() {
            let gid = scaled.glyph_id(ch);
            let glyph = gid.with_scale_and_position(scale, point(pen_x, baseline_y));
            pen_x += scaled.h_advance(gid);
            if let Some(outlined) = font.outline_glyph(glyph) {
                let bounds = outlined.px_bounds();
                let x0 = bounds.min.x.floor() as i32;
                let y0 = bounds.min.y.floor() as i32;
                let pixels = pixmap.pixels_mut();
                outlined.draw(|gx, gy, cov| {
                    let px = x0 + gx as i32;
                    let py = y0 + gy as i32;
                    if px < 0 || py < 0 || px >= pw || py >= ph {
                        return;
                    }
                    let alpha = (cov * (rgba[3] as f32 / 255.0)).clamp(0.0, 1.0);
                    if alpha <= 0.01 {
                        return;
                    }
                    let idx = (py as usize) * (pw as usize) + (px as usize);
                    let dst = pixels[idx];
                    let inv = 1.0 - alpha;
                    let r = (rgba[0] as f32 * alpha + dst.red() as f32 * inv).round() as u8;
                    let g = (rgba[1] as f32 * alpha + dst.green() as f32 * inv).round() as u8;
                    let b = (rgba[2] as f32 * alpha + dst.blue() as f32 * inv).round() as u8;
                    let a = ((alpha * 255.0 + dst.alpha() as f32 * inv).round()).min(255.0) as u8;
                    if let Some(pm) = tiny_skia::PremultipliedColorU8::from_rgba(r, g, b, a) {
                        pixels[idx] = pm;
                    }
                });
            }
        }
    }
}

/// Export active page to a crisp RGBA PNG using `tiny-skia` + embedded Vazirmatn glyphs.
pub fn export_png(path: &Path, doc: &Document, opts: &ExportOptions) -> Result<(), String> {
    let page = doc.active_page();
    let (ox, oy, w, h) = page_bounds(page, opts.padding);
    let pw = (w.ceil() as u32).clamp(64, 4096);
    let ph = (h.ceil() as u32).clamp(64, 4096);
    let dark_bg = opts.background != ExportBackground::Light;
    let mut pixmap = Pixmap::new(pw, ph).ok_or_else(|| "alloc pixmap failed".to_string())?;
    let font = FontRef::try_from_slice(VAZIRMATN_TTF).map_err(|e| format!("load font: {e}"))?;

    match opts.background {
        ExportBackground::Dark => pixmap.fill(Color::from_rgba8(5, 6, 9, 255)),
        ExportBackground::Light => pixmap.fill(Color::from_rgba8(244, 247, 251, 255)),
        ExportBackground::Transparent => pixmap.fill(Color::TRANSPARENT),
    }

    // Wireless coverage rings
    for s in visible_shapes(page) {
        if let Some(r) = coverage_radius_px(s) {
            let c = s.rect.center();
            let cx = c.x - ox;
            let cy = c.y - oy;
            fill_circle_px(&mut pixmap, cx, cy, r, [139, 92, 246, 24]);
            stroke_circle_px(&mut pixmap, cx, cy, r, [139, 92, 246, 145], 1.2, true);
            stroke_circle_px(&mut pixmap, cx, cy, r * 0.66, [0, 229, 229, 90], 0.9, true);
            stroke_circle_px(&mut pixmap, cx, cy, r * 0.33, [0, 229, 229, 65], 0.8, true);
        }
    }

    // Connectors (port-accurate, obstacle-aware, cable-typed visual styling)
    let routes = route_page_connectors(page, find_stencil);
    for conn in &page.connectors {
        let pts = routes.get(&conn.id).cloned().unwrap_or_default();
        if pts.len() >= 2 {
            let eff_cable = resolve_effective_cable_type(conn, page);
            let cstyle = cable_visual_style(eff_cable);
            let mut pb = PathBuilder::new();
            pb.move_to(pts[0].x - ox, pts[0].y - oy);
            for p in &pts[1..] {
                pb.line_to(p.x - ox, p.y - oy);
            }
            if let Some(sk_path) = pb.finish() {
                if cstyle.is_wireless {
                    let mut halo_paint = Paint::default();
                    halo_paint.set_color_rgba8(conn.color[0], conn.color[1], conn.color[2], 56);
                    halo_paint.anti_alias = true;
                    let halo_stroke = Stroke {
                        width: conn.width.max(1.5) + 4.0,
                        dash: StrokeDash::new(vec![2.0, 8.0], 0.0),
                        ..Default::default()
                    };
                    pixmap.stroke_path(
                        &sk_path,
                        &halo_paint,
                        &halo_stroke,
                        Transform::identity(),
                        None,
                    );
                }
                let mut paint = Paint::default();
                paint.set_color_rgba8(conn.color[0], conn.color[1], conn.color[2], conn.color[3]);
                paint.anti_alias = true;
                let dash = if !cstyle.dash_pattern.is_empty() {
                    StrokeDash::new(cstyle.dash_pattern.to_vec(), 0.0)
                } else {
                    None
                };
                let stroke = Stroke {
                    width: conn.width.max(1.5),
                    dash,
                    ..Default::default()
                };
                pixmap.stroke_path(&sk_path, &paint, &stroke, Transform::identity(), None);
            }
            let lbl = format_connector_label_with_cable(conn, eff_cable);
            if !lbl.is_empty() {
                let mid = pts[pts.len() / 2];
                let mx = mid.x - ox;
                let my = mid.y - oy - 12.0;
                if conn.show_cable_badge {
                    let pill_w = (lbl.chars().count() as f32 * 6.4 + 14.0).clamp(38.0, 220.0);
                    let pill_h = 16.0_f32;
                    let pill_bg = if dark_bg {
                        [12, 16, 28, 224]
                    } else {
                        [255, 255, 255, 235]
                    };
                    let pill_fg = if dark_bg {
                        [226, 232, 240, 255]
                    } else {
                        [30, 41, 59, 255]
                    };
                    fill_rect_px(
                        &mut pixmap,
                        mx - pill_w * 0.5,
                        my - pill_h * 0.5,
                        pill_w,
                        pill_h,
                        pill_bg,
                    );
                    stroke_rect_px(
                        &mut pixmap,
                        mx - pill_w * 0.5,
                        my - pill_h * 0.5,
                        pill_w,
                        pill_h,
                        conn.color,
                        1.0,
                    );
                    draw_text_png(&mut pixmap, &font, &lbl, mx, my, 10.5, pill_fg);
                } else {
                    draw_text_png(
                        &mut pixmap,
                        &font,
                        &lbl,
                        mx,
                        mid.y - oy - 10.0,
                        11.0,
                        [152, 162, 184, 255],
                    );
                }
            }
        }
    }

    // Shapes + Stencil VectorPrimitives + Ports + Text
    let text_rgba = if dark_bg {
        [244, 247, 251, 255]
    } else {
        [5, 6, 9, 255]
    };
    for s in visible_shapes(page) {
        let x = s.rect.x - ox;
        let y = s.rect.y - oy;
        let sw = s.rect.w;
        let sh = s.rect.h;
        fill_rect_px(&mut pixmap, x, y, sw, sh, s.style.fill);
        stroke_rect_px(
            &mut pixmap,
            x,
            y,
            sw,
            sh,
            s.style.stroke,
            s.style.stroke_width,
        );

        if let Some(st) = s.stencil_id.as_deref().and_then(find_stencil) {
            for prim in &st.primitives {
                match prim {
                    VectorPrimitive::Rect {
                        nx,
                        ny,
                        nw,
                        nh,
                        fill_token,
                        stroke_token,
                        ..
                    } => {
                        if let Some(tok) = fill_token {
                            fill_rect_px(
                                &mut pixmap,
                                x + nx * sw,
                                y + ny * sh,
                                nw * sw,
                                nh * sh,
                                token_color(tok, dark_bg),
                            );
                        }
                        if let Some(tok) = stroke_token {
                            stroke_rect_px(
                                &mut pixmap,
                                x + nx * sw,
                                y + ny * sh,
                                nw * sw,
                                nh * sh,
                                token_color(tok, dark_bg),
                                1.0,
                            );
                        }
                    }
                    VectorPrimitive::Circle {
                        ncx,
                        ncy,
                        nr,
                        fill_token: Some(tok),
                        ..
                    } => {
                        fill_circle_px(
                            &mut pixmap,
                            x + ncx * sw,
                            y + ncy * sh,
                            nr * sw.min(sh),
                            token_color(tok, dark_bg),
                        );
                    }
                    VectorPrimitive::Circle { .. } => {}
                    VectorPrimitive::Line {
                        nx1,
                        ny1,
                        nx2,
                        ny2,
                        stroke_token,
                        width,
                        ..
                    } => {
                        let mut pb = PathBuilder::new();
                        pb.move_to(x + nx1 * sw, y + ny1 * sh);
                        pb.line_to(x + nx2 * sw, y + ny2 * sh);
                        if let Some(sk_path) = pb.finish() {
                            let c = token_color(stroke_token, dark_bg);
                            let mut paint = Paint::default();
                            paint.set_color_rgba8(c[0], c[1], c[2], c[3]);
                            paint.anti_alias = true;
                            let stroke = Stroke {
                                width: width.max(0.8),
                                ..Default::default()
                            };
                            pixmap.stroke_path(
                                &sk_path,
                                &paint,
                                &stroke,
                                Transform::identity(),
                                None,
                            );
                        }
                    }
                    VectorPrimitive::PortRow {
                        nx,
                        ny,
                        nw,
                        nh,
                        count,
                        kind,
                        ..
                    } => {
                        let cnt = (*count).clamp(1, 24) as usize;
                        let px = x + nx * sw;
                        let py = y + ny * sh;
                        let step = (nw * sw) / cnt as f32;
                        let col = port_color(*kind);
                        for i in 0..cnt {
                            fill_rect_px(
                                &mut pixmap,
                                px + i as f32 * step + 1.0,
                                py,
                                (step - 2.0).max(2.0),
                                (nh * sh).max(4.0),
                                col,
                            );
                        }
                    }
                    VectorPrimitive::LedDot { ncx, ncy, .. } => {
                        let col = if s.meta.active {
                            [34, 197, 94, 255]
                        } else {
                            [100, 116, 139, 255]
                        };
                        fill_circle_px(&mut pixmap, x + ncx * sw, y + ncy * sh, 2.4, col);
                    }
                    VectorPrimitive::RackScrew { ncx, ncy, .. } => {
                        fill_circle_px(
                            &mut pixmap,
                            x + ncx * sw,
                            y + ncy * sh,
                            2.2,
                            [148, 163, 184, 255],
                        );
                    }
                    VectorPrimitive::CameraLens { ncx, ncy, nr, .. } => {
                        let r = (nr * sw.min(sh)).max(4.0);
                        fill_circle_px(
                            &mut pixmap,
                            x + ncx * sw,
                            y + ncy * sh,
                            r,
                            [0, 229, 229, 255],
                        );
                        fill_circle_px(
                            &mut pixmap,
                            x + ncx * sw,
                            y + ncy * sh,
                            r * 0.65,
                            [11, 18, 32, 255],
                        );
                    }
                }
            }
            for port in &st.ports {
                fill_circle_px(
                    &mut pixmap,
                    x + port.nx * sw,
                    y + port.ny * sh,
                    2.5,
                    port_color(port.kind),
                );
            }
        }

        if !s.text.trim().is_empty() {
            let tx = x + sw * 0.5;
            let ty = if s.stencil_id.is_some() {
                y + sh + 15.0
            } else {
                y + sh * 0.5
            };
            let halo_rgba = if dark_bg {
                [5, 6, 9, 220]
            } else {
                [244, 247, 251, 220]
            };
            for (dx, dy) in [(-1.0_f32, 0.0), (1.0, 0.0), (0.0, -1.0), (0.0, 1.0)] {
                draw_text_png(
                    &mut pixmap,
                    &font,
                    &s.text,
                    tx + dx,
                    ty + dy,
                    s.style.font_size,
                    halo_rgba,
                );
            }
            draw_text_png(
                &mut pixmap,
                &font,
                &s.text,
                tx,
                ty,
                s.style.font_size,
                text_rgba,
            );
        }
    }

    if opts.watermark {
        draw_text_png(
            &mut pixmap,
            &font,
            "NODERA • Think. Connect. Visualize.",
            w - 110.0,
            h - 14.0,
            11.0,
            [139, 92, 246, 180],
        );
    }

    pixmap.save_png(path).map_err(|e| format!("save png: {e}"))
}

fn push_pdf_text_outlines(
    stream: &mut String,
    font: &FontRef<'_>,
    text: &str,
    center_x: f32,
    center_pdf_y: f32,
    font_size: f32,
    rgba: [u8; 4],
) {
    let shaped = shape_persian_for_display(text);
    let lines: Vec<&str> = shaped.lines().take(3).collect();
    if lines.is_empty() {
        return;
    }
    let upem = font.units_per_em().unwrap_or(1000.0);
    let scale = font_size.clamp(9.0, 48.0) / upem;
    let line_h = font_size * 1.25;
    let total_h = line_h * lines.len() as f32;

    stream.push_str(&format!(
        "{:.3} {:.3} {:.3} rg\n",
        rgba[0] as f32 / 255.0,
        rgba[1] as f32 / 255.0,
        rgba[2] as f32 / 255.0
    ));

    for (idx, line) in lines.iter().enumerate() {
        let mut line_w = 0.0_f32;
        for ch in line.chars() {
            line_w += font.h_advance_unscaled(font.glyph_id(ch)) * scale;
        }
        let mut pen_x = center_x - line_w * 0.5;
        let baseline_y = center_pdf_y + total_h * 0.5 - font_size * 0.85 - idx as f32 * line_h;

        for ch in line.chars() {
            let gid = font.glyph_id(ch);
            if let Some(outline) = font.outline(gid) {
                if !outline.curves.is_empty() {
                    let mut prev_end: Option<(f32, f32)> = None;
                    for curve in &outline.curves {
                        let (p0, next_end) = match *curve {
                            OutlineCurve::Line(p0, p1) => (p0, p1),
                            OutlineCurve::Quad(p0, _, p2) => (p0, p2),
                            OutlineCurve::Cubic(p0, _, _, p3) => (p0, p3),
                        };
                        let sx = pen_x + p0.x * scale;
                        let sy = baseline_y + p0.y * scale;
                        let need_move = prev_end
                            .map(|(px, py)| (px - sx).abs() > 0.05 || (py - sy).abs() > 0.05)
                            .unwrap_or(true);
                        if need_move {
                            if prev_end.is_some() {
                                stream.push_str("h\n");
                            }
                            stream.push_str(&format!("{sx:.2} {sy:.2} m\n"));
                        }
                        match *curve {
                            OutlineCurve::Line(_, p1) => {
                                stream.push_str(&format!(
                                    "{:.2} {:.2} l\n",
                                    pen_x + p1.x * scale,
                                    baseline_y + p1.y * scale
                                ));
                            }
                            OutlineCurve::Quad(p0, p1, p2) => {
                                let c1x = pen_x + (p0.x + (2.0 / 3.0) * (p1.x - p0.x)) * scale;
                                let c1y = baseline_y + (p0.y + (2.0 / 3.0) * (p1.y - p0.y)) * scale;
                                let c2x = pen_x + (p2.x + (2.0 / 3.0) * (p1.x - p2.x)) * scale;
                                let c2y = baseline_y + (p2.y + (2.0 / 3.0) * (p1.y - p2.y)) * scale;
                                stream.push_str(&format!(
                                    "{c1x:.2} {c1y:.2} {c2x:.2} {c2y:.2} {:.2} {:.2} c\n",
                                    pen_x + p2.x * scale,
                                    baseline_y + p2.y * scale
                                ));
                            }
                            OutlineCurve::Cubic(_, p1, p2, p3) => {
                                stream.push_str(&format!(
                                    "{:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c\n",
                                    pen_x + p1.x * scale,
                                    baseline_y + p1.y * scale,
                                    pen_x + p2.x * scale,
                                    baseline_y + p2.y * scale,
                                    pen_x + p3.x * scale,
                                    baseline_y + p3.y * scale
                                ));
                            }
                        }
                        prev_end =
                            Some((pen_x + next_end.x * scale, baseline_y + next_end.y * scale));
                    }
                    stream.push_str("h f*\n");
                }
            }
            pen_x += font.h_advance_unscaled(gid) * scale;
        }
    }
}

/// Export active page to a clean, zero-dependency vector PDF 1.4 document with
/// stencil primitives, connectors, and vector Persian/Latin glyph outlines.
pub fn export_pdf(path: &Path, doc: &Document, opts: &ExportOptions) -> Result<(), String> {
    let page = doc.active_page();
    let (ox, oy, w, h) = page_bounds(page, opts.padding);
    let dark_bg = opts.background != ExportBackground::Light;
    let font = FontRef::try_from_slice(VAZIRMATN_TTF).map_err(|e| format!("load font: {e}"))?;
    let mut stream = String::new();

    match opts.background {
        ExportBackground::Dark => {
            stream.push_str(&format!("0.020 0.024 0.035 rg 0 0 {w:.1} {h:.1} re f\n"))
        }
        ExportBackground::Light => {
            stream.push_str(&format!("0.957 0.969 0.984 rg 0 0 {w:.1} {h:.1} re f\n"))
        }
        ExportBackground::Transparent => {}
    }

    // Wireless coverage rings (dashed concentric circles)
    for s in visible_shapes(page) {
        if let Some(r_outer) = coverage_radius_px(s) {
            let c = s.rect.center();
            let cx_p = c.x - ox;
            let cy_p = h - (c.y - oy);
            stream.push_str("q [6 4] 0 d 0.545 0.361 0.965 RG 1.1 w\n");
            for mult in [1.0_f32, 0.66_f32, 0.33_f32] {
                let r = r_outer * mult;
                let k = r * 0.5523;
                stream.push_str(&format!(
                    "{:.2} {:.2} m {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c S\n",
                    cx_p + r, cy_p,
                    cx_p + r, cy_p + k, cx_p + k, cy_p + r, cx_p, cy_p + r,
                    cx_p - k, cy_p + r, cx_p - r, cy_p + k, cx_p - r, cy_p,
                    cx_p - r, cy_p - k, cx_p - k, cy_p - r, cx_p, cy_p - r,
                    cx_p + k, cy_p - r, cx_p + r, cy_p - k, cx_p + r, cy_p
                ));
            }
            stream.push_str("Q\n");
        }
    }

    // Connectors (port-accurate, obstacle-aware, cable-typed visual styling)
    let routes = route_page_connectors(page, find_stencil);
    for conn in &page.connectors {
        let pts = routes.get(&conn.id).cloned().unwrap_or_default();
        if pts.len() >= 2 {
            let eff_cable = resolve_effective_cable_type(conn, page);
            let cstyle = cable_visual_style(eff_cable);
            if !cstyle.dash_pattern.is_empty() {
                let d: Vec<String> = cstyle
                    .dash_pattern
                    .iter()
                    .map(|v| format!("{v:.1}"))
                    .collect();
                stream.push_str(&format!("[{}] 0 d\n", d.join(" ")));
            } else {
                stream.push_str("[] 0 d\n");
            }
            stream.push_str(&format!(
                "{:.3} {:.3} {:.3} RG {:.2} w\n",
                conn.color[0] as f32 / 255.0,
                conn.color[1] as f32 / 255.0,
                conn.color[2] as f32 / 255.0,
                conn.width
            ));
            stream.push_str(&format!(
                "{:.1} {:.1} m\n",
                pts[0].x - ox,
                h - (pts[0].y - oy)
            ));
            for p in &pts[1..] {
                stream.push_str(&format!("{:.1} {:.1} l\n", p.x - ox, h - (p.y - oy)));
            }
            stream.push_str("S\n[] 0 d\n");
            let lbl = format_connector_label_with_cable(conn, eff_cable);
            if !lbl.is_empty() {
                let mid = pts[pts.len() / 2];
                let mx = mid.x - ox;
                let my_pdf = h - (mid.y - oy) + 12.0;
                if conn.show_cable_badge {
                    let pill_w = (lbl.chars().count() as f32 * 6.2 + 14.0).clamp(38.0, 220.0);
                    let pill_h = 15.0_f32;
                    let bg = if dark_bg {
                        [12, 16, 28]
                    } else {
                        [255, 255, 255]
                    };
                    let fg = if dark_bg {
                        [226, 232, 240, 255]
                    } else {
                        [30, 41, 59, 255]
                    };
                    stream.push_str(&format!(
                        "{:.3} {:.3} {:.3} rg {:.3} {:.3} {:.3} RG 0.9 w {:.1} {:.1} {pill_w:.1} {pill_h:.1} re B\n",
                        bg[0] as f32 / 255.0,
                        bg[1] as f32 / 255.0,
                        bg[2] as f32 / 255.0,
                        conn.color[0] as f32 / 255.0,
                        conn.color[1] as f32 / 255.0,
                        conn.color[2] as f32 / 255.0,
                        mx - pill_w * 0.5,
                        my_pdf - pill_h * 0.5
                    ));
                    push_pdf_text_outlines(&mut stream, &font, &lbl, mx, my_pdf, 10.0, fg);
                } else {
                    push_pdf_text_outlines(
                        &mut stream,
                        &font,
                        &lbl,
                        mx,
                        h - (mid.y - oy) + 10.0,
                        10.5,
                        [152, 162, 184, 255],
                    );
                }
            }
        }
    }

    // Shapes + Stencil VectorPrimitives + Vector Text Outlines
    let text_rgba = if dark_bg {
        [244, 247, 251, 255]
    } else {
        [5, 6, 9, 255]
    };
    for s in visible_shapes(page) {
        let x = s.rect.x - ox;
        let y_top = s.rect.y - oy;
        let y_pdf = h - y_top - s.rect.h;
        if !is_camera_stencil(s) {
            stream.push_str(&format!(
                "{:.3} {:.3} {:.3} rg {:.3} {:.3} {:.3} RG {:.2} w {x:.1} {y_pdf:.1} {:.1} {:.1} re B\n",
                s.style.fill[0] as f32 / 255.0,
                s.style.fill[1] as f32 / 255.0,
                s.style.fill[2] as f32 / 255.0,
                s.style.stroke[0] as f32 / 255.0,
                s.style.stroke[1] as f32 / 255.0,
                s.style.stroke[2] as f32 / 255.0,
                s.style.stroke_width,
                s.rect.w,
                s.rect.h
            ));
        }

        if let Some(st) = s.stencil_id.as_deref().and_then(find_stencil) {
            let sw = s.rect.w;
            let sh = s.rect.h;
            for prim in &st.primitives {
                match prim {
                    VectorPrimitive::Rect {
                        nx,
                        ny,
                        nw,
                        nh,
                        fill_token: Some(tok),
                        ..
                    } => {
                        let c = token_color(tok, dark_bg);
                        let rx = x + nx * sw;
                        let rh = nh * sh;
                        let ry = h - (y_top + ny * sh) - rh;
                        stream.push_str(&format!(
                            "{:.3} {:.3} {:.3} rg {rx:.1} {ry:.1} {:.1} {rh:.1} re f\n",
                            c[0] as f32 / 255.0,
                            c[1] as f32 / 255.0,
                            c[2] as f32 / 255.0,
                            nw * sw
                        ));
                    }
                    VectorPrimitive::PortRow {
                        nx,
                        ny,
                        nw,
                        nh,
                        count,
                        kind,
                        ..
                    } => {
                        let cnt = (*count).clamp(1, 24) as usize;
                        let step = (nw * sw) / cnt as f32;
                        let c = port_color(*kind);
                        let ph = (nh * sh).max(4.0);
                        let py = h - (y_top + ny * sh) - ph;
                        stream.push_str(&format!(
                            "{:.3} {:.3} {:.3} rg\n",
                            c[0] as f32 / 255.0,
                            c[1] as f32 / 255.0,
                            c[2] as f32 / 255.0
                        ));
                        for i in 0..cnt {
                            let px = x + nx * sw + i as f32 * step + 1.0;
                            stream.push_str(&format!(
                                "{px:.1} {py:.1} {:.1} {ph:.1} re f\n",
                                (step - 2.0).max(2.0)
                            ));
                        }
                    }
                    VectorPrimitive::Line {
                        nx1,
                        ny1,
                        nx2,
                        ny2,
                        stroke_token,
                        width,
                        ..
                    } => {
                        let c = token_color(stroke_token, dark_bg);
                        stream.push_str(&format!(
                            "{:.3} {:.3} {:.3} RG {:.2} w {:.1} {:.1} m {:.1} {:.1} l S\n",
                            c[0] as f32 / 255.0,
                            c[1] as f32 / 255.0,
                            c[2] as f32 / 255.0,
                            width,
                            x + nx1 * sw,
                            h - (y_top + ny1 * sh),
                            x + nx2 * sw,
                            h - (y_top + ny2 * sh)
                        ));
                    }
                    VectorPrimitive::Circle {
                        ncx,
                        ncy,
                        nr,
                        fill_token: Some(tok),
                        ..
                    } => {
                        let c = token_color(tok, dark_bg);
                        let cx_p = x + ncx * sw;
                        let cy_p = h - (y_top + ncy * sh);
                        let r = (nr * sw.min(sh)).max(1.5);
                        let k = r * 0.5523;
                        stream.push_str(&format!(
                            "{:.3} {:.3} {:.3} rg {:.2} {:.2} m {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c f\n",
                            c[0] as f32 / 255.0, c[1] as f32 / 255.0, c[2] as f32 / 255.0,
                            cx_p + r, cy_p,
                            cx_p + r, cy_p + k, cx_p + k, cy_p + r, cx_p, cy_p + r,
                            cx_p - k, cy_p + r, cx_p - r, cy_p + k, cx_p - r, cy_p,
                            cx_p - r, cy_p - k, cx_p - k, cy_p - r, cx_p, cy_p - r,
                            cx_p + k, cy_p - r, cx_p + r, cy_p - k, cx_p + r, cy_p
                        ));
                    }
                    VectorPrimitive::CameraLens { ncx, ncy, nr, .. } => {
                        let cx_p = x + ncx * sw;
                        let cy_p = h - (y_top + ncy * sh);
                        let r = (nr * sw.min(sh)).max(3.5);
                        let k = r * 0.5523;
                        stream.push_str(&format!(
                            "0.043 0.071 0.125 rg 0.000 0.898 0.898 RG 1.2 w {:.2} {:.2} m {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {:.2} c B\n",
                            cx_p + r, cy_p,
                            cx_p + r, cy_p + k, cx_p + k, cy_p + r, cx_p, cy_p + r,
                            cx_p - k, cy_p + r, cx_p - r, cy_p + k, cx_p - r, cy_p,
                            cx_p - r, cy_p - k, cx_p - k, cy_p - r, cx_p, cy_p - r,
                            cx_p + k, cy_p - r, cx_p + r, cy_p - k, cx_p + r, cy_p
                        ));
                    }
                    _ => {}
                }
            }
        }

        if !s.text.trim().is_empty() {
            push_pdf_text_outlines(
                &mut stream,
                &font,
                &s.text,
                x + s.rect.w * 0.5,
                if s.stencil_id.is_some() {
                    y_pdf - 14.0
                } else {
                    y_pdf + s.rect.h * 0.5
                },
                s.style.font_size,
                text_rgba,
            );
        }
    }

    if opts.watermark {
        push_pdf_text_outlines(
            &mut stream,
            &font,
            "NODERA • Think. Connect. Visualize.",
            w - 110.0,
            14.0,
            10.5,
            [139, 92, 246, 255],
        );
    }

    // Assemble minimal valid PDF 1.4
    let mut pdf = Vec::<u8>::new();
    pdf.extend_from_slice(b"%PDF-1.4\n");
    let mut offsets = vec![0usize];

    let push_obj = |pdf: &mut Vec<u8>, offsets: &mut Vec<usize>, body: &str| {
        offsets.push(pdf.len());
        let id = offsets.len() - 1;
        pdf.extend_from_slice(format!("{id} 0 obj\n{body}\nendobj\n").as_bytes());
    };

    push_obj(&mut pdf, &mut offsets, "<< /Type /Catalog /Pages 2 0 R >>");
    push_obj(
        &mut pdf,
        &mut offsets,
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    );
    push_obj(
        &mut pdf,
        &mut offsets,
        &format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w:.1} {h:.1}] /Contents 4 0 R >>"),
    );
    push_obj(
        &mut pdf,
        &mut offsets,
        &format!("<< /Length {} >>\nstream\n{stream}endstream", stream.len()),
    );

    let xref_pos = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", offsets.len()).as_bytes());
    for off in &offsets[1..] {
        pdf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n",
            offsets.len()
        )
        .as_bytes(),
    );
    std::fs::write(path, &pdf).map_err(|e| format!("write pdf: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use nodera_core::{Rect, Shape, ShapeKind};

    #[test]
    fn exports_svg_png_and_pdf_with_persian_and_stencils() {
        let mut doc = Document::default();
        let mut s = Shape::new_basic(1, ShapeKind::Stencil, Rect::new(40.0, 40.0, 220.0, 80.0), 1);
        s.stencil_id = Some("switch_24p_poe".into());
        s.text = "سوئیچ مرکزی Core".into();
        doc.active_page_mut().shapes.push(s);

        let opts = ExportOptions {
            background: ExportBackground::Dark,
            watermark: true,
            padding: 30.0,
        };
        let svg_p = std::env::temp_dir().join("nodera_export_test.svg");
        let png_p = std::env::temp_dir().join("nodera_export_test.png");
        let pdf_p = std::env::temp_dir().join("nodera_export_test.pdf");

        export_svg(&svg_p, &doc, &opts).unwrap();
        export_png(&png_p, &doc, &opts).unwrap();
        export_pdf(&pdf_p, &doc, &opts).unwrap();

        let svg_text = std::fs::read_to_string(&svg_p).unwrap();
        assert!(svg_text.contains("<svg"));
        assert!(svg_text.contains("سوئیچ مرکزی Core"));
        assert!(png_p.metadata().unwrap().len() > 400);
        let pdf_bytes = std::fs::read(&pdf_p).unwrap();
        assert!(pdf_bytes.starts_with(b"%PDF-1.4"));
        assert!(
            pdf_bytes.len() > 1200,
            "PDF should contain vector text glyph outlines"
        );

        let _ = std::fs::remove_file(&svg_p);
        let _ = std::fs::remove_file(&png_p);
        let _ = std::fs::remove_file(&pdf_p);
    }

    #[test]
    fn exports_svg_png_and_pdf_with_wireless_coverage_and_links() {
        use nodera_core::{CableType, Connector, ConnectorEndpoint, ConnectorKind, LinkMedia};
        let mut doc = Document::default();
        let mut ap = Shape::new_basic(
            1,
            ShapeKind::Stencil,
            Rect::new(160.0, 160.0, 76.0, 76.0),
            1,
        );
        ap.stencil_id = Some("ap_ceiling".into());
        ap.text = "اکسس‌پوینت سقفی".into();
        ap.meta.ssid = "Corp-WiFi".into();
        ap.meta.wireless_band = "Dual-Band".into();
        ap.meta.show_coverage = true;
        ap.meta.coverage_radius_meters = Some(20);

        let mut laptop = Shape::new_basic(
            2,
            ShapeKind::Stencil,
            Rect::new(340.0, 170.0, 102.0, 66.0),
            1,
        );
        laptop.stencil_id = Some("wireless_laptop".into());
        laptop.text = "لپ‌تاپ وایرلس".into();

        doc.active_page_mut().shapes = vec![ap, laptop];
        doc.active_page_mut().connectors.push(Connector {
            id: 10,
            kind: ConnectorKind::Straight,
            media: LinkMedia::Wireless,
            cable_type: CableType::WirelessWifi,
            show_cable_badge: true,
            from: ConnectorEndpoint {
                shape_id: 1,
                port_id: "wifi".into(),
            },
            to: ConnectorEndpoint {
                shape_id: 2,
                port_id: "wifi".into(),
            },
            label: "Corp-WiFi".into(),
            speed_label: "Wi-Fi 6".into(),
            vlan: "".into(),
            length_meters: Some(6.0),
            color: [139, 92, 246, 255],
            width: 2.0,
            enabled: true,
            manual_points: Vec::new(),
        });

        let svg_p = std::env::temp_dir().join("nodera_wireless_export.svg");
        let png_p = std::env::temp_dir().join("nodera_wireless_export.png");
        let pdf_p = std::env::temp_dir().join("nodera_wireless_export.pdf");
        let opts = ExportOptions {
            background: ExportBackground::Dark,
            watermark: false,
            padding: 30.0,
        };
        export_svg(&svg_p, &doc, &opts).unwrap();
        export_png(&png_p, &doc, &opts).unwrap();
        export_pdf(&pdf_p, &doc, &opts).unwrap();

        let svg_text = std::fs::read_to_string(&svg_p).unwrap();
        assert!(svg_text.contains(r#"stroke-dasharray="2.5 4.5""#));
        assert!(svg_text.contains("rgba(139,92,246,0.09)"));
        assert!(png_p.metadata().unwrap().len() > 400);
        let pdf_bytes = std::fs::read(&pdf_p).unwrap();
        assert!(pdf_bytes.starts_with(b"%PDF-1.4"));
    }

    #[test]
    fn exports_distinct_cable_dash_patterns_and_badges_in_svg_png_pdf() {
        use nodera_core::{CableType, Connector, ConnectorEndpoint, ConnectorKind, LinkMedia};

        let mut doc = Document::default();
        let mut ap = Shape::new_basic(1, ShapeKind::Stencil, Rect::new(40.0, 40.0, 72.0, 72.0), 1);
        ap.stencil_id = Some("ap_ceiling".into());
        ap.text = "AP-1".into();
        let mut laptop =
            Shape::new_basic(2, ShapeKind::Stencil, Rect::new(260.0, 40.0, 88.0, 60.0), 1);
        laptop.stencil_id = Some("endpoint_laptop".into());
        laptop.text = "Laptop".into();
        doc.active_page_mut().shapes.extend([ap, laptop]);

        let cstyle = cable_visual_style(CableType::WirelessWifi);
        doc.active_page_mut().connectors.push(Connector {
            id: 10,
            kind: ConnectorKind::Orthogonal,
            media: LinkMedia::Wireless,
            cable_type: CableType::WirelessWifi,
            show_cable_badge: true,
            from: ConnectorEndpoint {
                shape_id: 1,
                port_id: "wifi".into(),
            },
            to: ConnectorEndpoint {
                shape_id: 2,
                port_id: "wifi".into(),
            },
            label: String::new(),
            speed_label: "Wi-Fi 6".into(),
            vlan: String::new(),
            length_meters: None,
            color: cstyle.color,
            width: cstyle.stroke_width,
            enabled: true,
            manual_points: Vec::new(),
        });

        let svg_p = std::env::temp_dir().join("nodera_cable_export.svg");
        let png_p = std::env::temp_dir().join("nodera_cable_export.png");
        let pdf_p = std::env::temp_dir().join("nodera_cable_export.pdf");
        let opts = ExportOptions {
            background: ExportBackground::Dark,
            watermark: false,
            padding: 30.0,
        };
        export_svg(&svg_p, &doc, &opts).unwrap();
        export_png(&png_p, &doc, &opts).unwrap();
        export_pdf(&pdf_p, &doc, &opts).unwrap();

        let svg_text = std::fs::read_to_string(&svg_p).unwrap();
        assert!(svg_text.contains(r#"stroke-dasharray="2.5 4.5""#));
        assert!(svg_text.contains("Wi-Fi"));

        let pdf_text = String::from_utf8_lossy(&std::fs::read(&pdf_p).unwrap()).to_string();
        assert!(pdf_text.contains("[2.5 4.5] 0 d"));
        assert!(png_p.metadata().unwrap().len() > 400);

        let _ = std::fs::remove_file(&svg_p);
        let _ = std::fs::remove_file(&png_p);
        let _ = std::fs::remove_file(&pdf_p);
    }
}
