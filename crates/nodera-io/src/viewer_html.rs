//! Standalone, offline-capable Client Read-Only Interactive HTML Viewer exporter.
//!
//! Produces a single `.html` file that opens in any desktop or mobile browser
//! with zero Nodera installation and zero editing capability:
//! - Dark / Light theme toggle (auto-adjusting CAD/PDF floor-plan inversion)
//! - Full diagram rendering with per-layer Visibility & Opacity controls
//! - Smooth Pan & Zoom (mouse wheel, drag, and touch pinch-to-zoom)
//! - Clickable Devices AND Cables with glowing selection highlight & full read-only specs
//! - Live Search by Name, IP, MAC, Location, or Cable Type + Zoom-to-Device
//! - Built-in Interactive Ping & Path Tracer + One-Click Camera->NVR Test + BOM Summary

use std::fs;
use std::path::Path;

use nodera_core::{
    cable_visual_style, find_stencil, format_connector_label_with_cable,
    resolve_effective_cable_type, route_page_connectors, Document, Page, PortKind, Shape,
    VectorPrimitive,
};
use serde::Serialize;

#[derive(Serialize)]
struct ViewerLayerDto {
    id: u64,
    name: String,
    visible: bool,
    locked: bool,
    opacity: f32,
    is_map: bool,
    invert_in_dark: bool,
}

#[derive(Serialize)]
struct ViewerShapeDto {
    id: u64,
    layer_id: u64,
    name: String,
    stencil_id: Option<String>,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    cx: f32,
    cy: f32,
    ip: String,
    subnet: String,
    gateway: String,
    mac: String,
    vlan: String,
    brand: String,
    model: String,
    location: String,
    power_watts: Option<u16>,
    role: String,
    active: bool,
    notes: String,
}

#[derive(Serialize)]
struct ViewerConnectorDto {
    id: u64,
    from_id: u64,
    from_port: String,
    to_id: u64,
    to_port: String,
    label: String,
    cable_type: String,
    speed: String,
    vlan: String,
    length_meters: Option<f32>,
    enabled: bool,
    color: String,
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

fn token_hex(token: &str) -> &'static str {
    match token {
        "surface" => "#121622",
        "surface_alt" => "#1C2234",
        "accent" | "primary" => "#168BFF",
        "cyan" => "#00E5E5",
        "violet" => "#8B5CF6",
        "magenta" => "#D946EF",
        "danger" | "red" => "#EF4444",
        "success" | "green" => "#22C55E",
        "warning" | "amber" => "#FACC15",
        _ => "#64748B",
    }
}

fn port_hex(kind: PortKind) -> &'static str {
    match kind {
        PortKind::Rj45 => "#168BFF",
        PortKind::Rj45Poe => "#00E5E5",
        PortKind::Sfp | PortKind::Fiber => "#FACC15",
        PortKind::Power => "#EF4444",
        PortKind::Wireless => "#8B5CF6",
        _ => "#94A3B8",
    }
}

fn compute_bounds(page: &Page) -> (f32, f32, f32, f32) {
    let mut min_x = f32::MAX;
    let mut min_y = f32::MAX;
    let mut max_x = f32::MIN;
    let mut max_y = f32::MIN;
    for l in &page.layers {
        if let Some(fp) = l.floor_plan.as_ref() {
            min_x = min_x.min(fp.x);
            min_y = min_y.min(fp.y);
            max_x = max_x.max(fp.x + fp.width);
            max_y = max_y.max(fp.y + fp.height);
        }
    }
    if let Some(fp) = page.floor_plan.as_ref() {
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
    }
    if min_x == f32::MAX {
        return (0.0, 0.0, 1200.0, 800.0);
    }
    let pad = 60.0;
    (
        min_x - pad,
        min_y - pad,
        (max_x - min_x + pad * 2.0).max(400.0),
        (max_y - min_y + pad * 2.0).max(300.0),
    )
}

fn render_shape_svg(s: &Shape) -> String {
    let mut out = String::new();
    let x = s.rect.x;
    let y = s.rect.y;
    let w = s.rect.w;
    let h = s.rect.h;
    let cx = x + w * 0.5;
    let cy = y + h * 0.5;

    let rot_attr = if s.rotation_deg.abs() > 0.01 {
        format!(
            r##" transform="rotate({:.1} {cx:.1} {cy:.1})""##,
            s.rotation_deg
        )
    } else {
        String::new()
    };

    out.push_str(&format!(
        r##"<g class="nd-shape" data-shape-id="{}" data-layer-id="{}"{rot_attr}>"##,
        s.id, s.layer_id
    ));

    if let Some(fov) = s.fov.as_ref().filter(|f| f.enabled) {
        let mut lx = cx;
        let mut ly = cy;
        if let Some(st) = s.stencil_id.as_deref().and_then(find_stencil) {
            for prim in &st.primitives {
                if let VectorPrimitive::CameraLens { ncx, ncy, .. } = *prim {
                    lx = x + ncx * w;
                    ly = y + ncy * h;
                    break;
                }
            }
        }
        let range_px = (fov.range_meters * 5.0).clamp(36.0, 360.0);
        let fill = rgba_css(fov.color_rgba);
        if fov.angle_deg >= 359.0 {
            out.push_str(&format!(
                r##"<circle cx="{lx:.1}" cy="{ly:.1}" r="{range_px:.1}" fill="{fill}" stroke="rgba(0,229,229,0.55)" stroke-width="1.2" pointer-events="none"/>"##
            ));
        } else {
            // Inside rotated <g>, use local fov.heading_deg so the cone rotates cleanly with the lens
            let hdg = fov.heading_deg;
            let half = fov.angle_deg * 0.5;
            let a1 = (hdg - half).to_radians();
            let a2 = (hdg + half).to_radians();
            let x1 = lx + range_px * a1.cos();
            let y1 = ly + range_px * a1.sin();
            let x2 = lx + range_px * a2.cos();
            let y2 = ly + range_px * a2.sin();
            let large = if fov.angle_deg > 180.0 { 1 } else { 0 };
            out.push_str(&format!(
                r##"<path d="M{lx:.1},{ly:.1} L{x1:.1},{y1:.1} A{range_px:.1},{range_px:.1} 0 {large} 1 {x2:.1},{y2:.1} Z" fill="{fill}" stroke="rgba(0,229,229,0.55)" stroke-width="1.2" pointer-events="none"/>"##
            ));
        }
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
                    let fill = fill_token.as_deref().map(token_hex).unwrap_or("none");
                    let stroke = stroke_token.as_deref().map(token_hex).unwrap_or("none");
                    out.push_str(&format!(
                        r##"<rect x="{:.1}" y="{:.1}" width="{:.1}" height="{:.1}" rx="{radius:.1}" fill="{fill}" stroke="{stroke}" stroke-width="1.2"/>"##,
                        x + nx * w,
                        y + ny * h,
                        (nw * w).max(1.0),
                        (nh * h).max(1.0)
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
                    let fill = fill_token.as_deref().map(token_hex).unwrap_or("none");
                    let stroke = stroke_token.as_deref().map(token_hex).unwrap_or("none");
                    out.push_str(&format!(
                        r##"<circle cx="{:.1}" cy="{:.1}" r="{:.1}" fill="{fill}" stroke="{stroke}" stroke-width="1.2"/>"##,
                        x + ncx * w,
                        y + ncy * h,
                        (nr * w.min(h)).max(1.0)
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
                    let stroke = token_hex(stroke_token);
                    out.push_str(&format!(
                        r##"<line x1="{:.1}" y1="{:.1}" x2="{:.1}" y2="{:.1}" stroke="{stroke}" stroke-width="{width:.1}" stroke-linecap="round"/>"##,
                        x + nx1 * w,
                        y + ny1 * h,
                        x + nx2 * w,
                        y + ny2 * h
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
                    let cnt = (*count).clamp(1, 24);
                    let px = x + nx * w;
                    let py = y + ny * h;
                    let pw = nw * w;
                    let ph = (nh * h).max(3.5);
                    let step = pw / cnt as f32;
                    let col = port_hex(*kind);
                    for i in 0..cnt {
                        out.push_str(&format!(
                            r##"<rect x="{:.1}" y="{py:.1}" width="{:.1}" height="{ph:.1}" rx="1" fill="#0A0E17" stroke="{col}" stroke-width="0.9"/>"##,
                            px + i as f32 * step + 0.8,
                            (step - 1.6).max(1.5)
                        ));
                    }
                }
                VectorPrimitive::LedDot { ncx, ncy, .. } => {
                    let fill = if s.meta.active { "#22C55E" } else { "#EF4444" };
                    out.push_str(&format!(
                        r##"<circle cx="{:.1}" cy="{:.1}" r="2.2" fill="{fill}"/>"##,
                        x + ncx * w,
                        y + ncy * h
                    ));
                }
                VectorPrimitive::RackScrew { ncx, ncy, .. } => {
                    out.push_str(&format!(
                        r##"<circle cx="{:.1}" cy="{:.1}" r="1.9" fill="#64748B" stroke="#CBD5E1" stroke-width="0.5"/>"##,
                        x + ncx * w,
                        y + ncy * h
                    ));
                }
                VectorPrimitive::CameraLens { ncx, ncy, nr, .. } => {
                    let r = (nr * w.min(h)).max(3.5);
                    let lx = x + ncx * w;
                    let ly = y + ncy * h;
                    out.push_str(&format!(
                        r##"<circle cx="{lx:.1}" cy="{ly:.1}" r="{r:.1}" fill="#0B1220" stroke="#00E5E5" stroke-width="1.4"/><circle cx="{lx:.1}" cy="{ly:.1}" r="{:.1}" fill="#168BFF"/>"##,
                        r * 0.45
                    ));
                }
            }
        }
    } else {
        out.push_str(&format!(
            r##"<rect x="{x:.1}" y="{y:.1}" width="{w:.1}" height="{h:.1}" rx="{:.1}" fill="{}" stroke="{}" stroke-width="{:.1}"/>"##,
            s.style.corner_radius,
            rgba_css(s.style.fill),
            rgba_css(s.style.stroke),
            s.style.stroke_width
        ));
    }

    if !s.text.trim().is_empty() {
        let label_y = y + h + 14.0;
        for (idx, line) in s.text.lines().take(2).enumerate() {
            let ly = label_y + idx as f32 * 13.0;
            out.push_str(&format!(
                r##"<text class="nd-label" x="{cx:.1}" y="{ly:.1}" text-anchor="middle" font-size="10.5" font-weight="600">{}</text>"##,
                xml_esc(line)
            ));
        }
    }

    out.push_str("</g>\n");
    out
}

/// Export the active page of `doc` as a standalone, offline Client Read-Only Interactive HTML Viewer.
pub fn export_interactive_html(path: &Path, doc: &Document) -> Result<(), String> {
    let page = doc.active_page();
    let (vx, vy, vw, vh) = compute_bounds(page);
    let routes = route_page_connectors(page, find_stencil);

    let mut svg_layers = String::new();

    // 1. Floor plan layers (per-layer group with opacity, visibility & dark-invert class)
    for layer in &page.layers {
        if let Some(fp) = layer.floor_plan.as_ref() {
            let disp = if layer.visible { "inline" } else { "none" };
            let inv_cls = if fp.invert_in_dark {
                "nd-map-img invert-dark"
            } else {
                "nd-map-img"
            };
            svg_layers.push_str(&format!(
                r##"<g class="nd-layer" data-layer-id="{}" style="display:{disp};opacity:{:.3};"><image class="{inv_cls}" href="{}" x="{:.1}" y="{:.1}" width="{:.1}" height="{:.1}" preserveAspectRatio="none"/></g>"##,
                layer.id,
                layer.opacity.clamp(0.05, 1.0),
                xml_esc(&fp.data_url),
                fp.x,
                fp.y,
                fp.width,
                fp.height
            ));
            svg_layers.push('\n');
        }
    }
    if let Some(fp) = page.floor_plan.as_ref() {
        let disp = if fp.visible { "inline" } else { "none" };
        let inv_cls = if fp.invert_in_dark {
            "nd-map-img invert-dark"
        } else {
            "nd-map-img"
        };
        svg_layers.push_str(&format!(
            r##"<g class="nd-layer" data-layer-id="0" style="display:{disp};opacity:{:.3};"><image class="{inv_cls}" href="{}" x="{:.1}" y="{:.1}" width="{:.1}" height="{:.1}" preserveAspectRatio="none"/></g>"##,
            fp.opacity.clamp(0.05, 1.0),
            xml_esc(&fp.data_url),
            fp.x,
            fp.y,
            fp.width,
            fp.height
        ));
        svg_layers.push('\n');
    }

    // 2. Cables / connectors (generous 14px transparent hit-area so clicking cables is effortless!)
    svg_layers.push_str(r##"<g id="nd-cables">"##);
    for conn in &page.connectors {
        if let Some(pts) = routes.get(&conn.id) {
            if pts.len() >= 2 {
                let effective = resolve_effective_cable_type(conn, page);
                let style = cable_visual_style(effective);
                let col = rgba_css(style.color);
                let dash = if style.dash_pattern.is_empty() {
                    String::new()
                } else {
                    let s = style
                        .dash_pattern
                        .iter()
                        .map(|v| format!("{v:.1}"))
                        .collect::<Vec<_>>()
                        .join(" ");
                    format!(r##" stroke-dasharray="{s}""##)
                };
                let d: String = pts
                    .iter()
                    .enumerate()
                    .map(|(i, p)| {
                        if i == 0 {
                            format!("M{:.1},{:.1}", p.x, p.y)
                        } else {
                            format!(" L{:.1},{:.1}", p.x, p.y)
                        }
                    })
                    .collect();
                let opacity_attr = if conn.enabled { "1" } else { "0.35" };
                let label = format_connector_label_with_cable(conn, effective);
                svg_layers.push_str(&format!(
                    r##"<g class="nd-conn" data-conn-id="{}"><path class="nd-conn-line" d="{d}" fill="none" stroke="{col}" stroke-width="{:.1}" stroke-linecap="round" stroke-linejoin="round" opacity="{opacity_attr}"{dash}/><path class="nd-conn-hit" d="{d}" fill="none" stroke="transparent" stroke-width="14"/>"##,
                    conn.id,
                    style.stroke_width.max(1.7)
                ));
                if !label.is_empty() {
                    let mid = &pts[pts.len() / 2];
                    svg_layers.push_str(&format!(
                        r##"<text class="nd-clabel" x="{:.1}" y="{:.1}" text-anchor="middle" font-size="9.5" pointer-events="none">{}</text>"##,
                        mid.x,
                        mid.y - 5.0,
                        xml_esc(&label)
                    ));
                }
                svg_layers.push_str("</g>\n");
            }
        }
    }
    svg_layers.push_str("</g>\n");

    // 3. Equipment shapes grouped by layer
    for layer in &page.layers {
        let disp = if layer.visible { "inline" } else { "none" };
        svg_layers.push_str(&format!(
            r##"<g class="nd-layer" data-layer-id="{}" style="display:{disp};opacity:{:.3};">"##,
            layer.id,
            layer.opacity.clamp(0.05, 1.0)
        ));
        for s in page.shapes.iter().filter(|sh| sh.layer_id == layer.id) {
            svg_layers.push_str(&render_shape_svg(s));
        }
        svg_layers.push_str("</g>\n");
    }

    let layers_dto: Vec<ViewerLayerDto> = page
        .layers
        .iter()
        .map(|l| ViewerLayerDto {
            id: l.id,
            name: l.name.clone(),
            visible: l.visible,
            locked: l.locked,
            opacity: l.opacity,
            is_map: l.floor_plan.is_some(),
            invert_in_dark: l
                .floor_plan
                .as_ref()
                .map(|fp| fp.invert_in_dark)
                .unwrap_or(false),
        })
        .collect();

    let shapes_dto: Vec<ViewerShapeDto> = page
        .shapes
        .iter()
        .map(|s| ViewerShapeDto {
            id: s.id,
            layer_id: s.layer_id,
            name: if !s.meta.display_name.is_empty() {
                s.meta.display_name.clone()
            } else {
                s.text.replace('\n', " ")
            },
            stencil_id: s.stencil_id.clone(),
            x: s.rect.x,
            y: s.rect.y,
            w: s.rect.w,
            h: s.rect.h,
            cx: s.rect.center().x,
            cy: s.rect.center().y,
            ip: s.meta.ip_address.clone(),
            subnet: s.meta.subnet_mask.clone(),
            gateway: s.meta.gateway.clone(),
            mac: s.meta.mac_address.clone(),
            vlan: s.meta.vlan.clone(),
            brand: s.meta.brand.clone(),
            model: s.meta.model.clone(),
            location: s.meta.location.clone(),
            power_watts: s.meta.power_watts,
            role: s
                .meta
                .device_role
                .map(|r| format!("{r:?}"))
                .unwrap_or_else(|| "Generic".to_string()),
            active: s.meta.active,
            notes: s.meta.notes.clone(),
        })
        .collect();

    let conns_dto: Vec<ViewerConnectorDto> = page
        .connectors
        .iter()
        .map(|c| {
            let eff = resolve_effective_cable_type(c, page);
            let style = cable_visual_style(eff);
            ViewerConnectorDto {
                id: c.id,
                from_id: c.from.shape_id,
                from_port: c.from.port_id.clone(),
                to_id: c.to.shape_id,
                to_port: c.to.port_id.clone(),
                label: c.label.clone(),
                cable_type: format!("{eff:?}"),
                speed: c.speed_label.clone(),
                vlan: c.vlan.clone(),
                length_meters: c.length_meters,
                enabled: c.enabled,
                color: rgba_css(style.color),
            }
        })
        .collect();

    let payload_json = serde_json::json!({
        "title": doc.title,
        "page": page.name,
        "viewBox": [vx, vy, vw, vh],
        "layers": layers_dto,
        "shapes": shapes_dto,
        "connectors": conns_dto,
    })
    .to_string()
    .replace("</script>", "<\\/script>");

    let title_esc = xml_esc(&doc.title);

    let html = format!(
        r##"<!DOCTYPE html>
<html lang="fa" dir="rtl" data-theme="dark">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<title>{title_esc} — Nodera Client Viewer</title>
<style>
:root{{--bg:#060912;--canvas-bg:radial-gradient(circle at 50% 40%,#0b1224,#050609);--panel:#0f172a;--panel2:#1e293b;--card:rgba(30,41,59,0.72);--border:rgba(148,163,184,0.22);--text:#f1f5f9;--muted:#94a3b8;--accent:#38bdf8;--cyan:#00e5e5;--green:#22c55e;--red:#ef4444;--term-bg:#020617;--label-fill:#f4f7fb;--label-stroke:#050609;}}
[data-theme="light"]{{--bg:#f1f5f9;--canvas-bg:radial-gradient(circle at 50% 40%,#ffffff,#e2e8f0);--panel:#ffffff;--panel2:#e2e8f0;--card:rgba(248,250,252,0.92);--border:rgba(15,23,42,0.14);--text:#0f172a;--muted:#475569;--accent:#0284c7;--cyan:#0891b2;--green:#16a34a;--red:#dc2626;--term-bg:#f8fafc;--label-fill:#0f172a;--label-stroke:#ffffff;}}
*{{box-sizing:border-box;margin:0;padding:0;}}
html,body{{width:100%;height:100%;overflow:hidden;background:var(--bg);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;}}
.shell{{display:flex;flex-direction:column;height:100vh;}}
.topbar{{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;background:var(--panel);border-bottom:1px solid var(--border);flex-wrap:wrap;z-index:10;}}
.brand{{display:flex;align-items:center;gap:10px;font-weight:700;font-size:14px;}}
.ro-badge{{background:rgba(56,189,248,0.16);color:var(--cyan);border:1px solid rgba(0,229,229,0.35);padding:3px 9px;border-radius:999px;font-size:11px;font-weight:600;}}
.controls{{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}}
.btn{{background:var(--panel2);color:var(--text);border:1px solid var(--border);border-radius:7px;padding:5px 10px;font-size:12px;cursor:pointer;transition:0.15s;}}
.btn:hover{{border-color:var(--accent);}}
.btn.active{{background:rgba(56,189,248,0.22);border-color:var(--cyan);color:var(--cyan);font-weight:600;}}
.main{{flex:1;display:flex;min-height:0;position:relative;}}
.sidebar{{width:330px;max-width:90vw;background:var(--panel);border-inline-start:1px solid var(--border);display:flex;flex-direction:column;overflow:hidden;}}
.tabs{{display:flex;border-bottom:1px solid var(--border);background:var(--panel2);}}
.tab-btn{{flex:1;border:none;background:transparent;color:var(--muted);padding:9px 6px;font-size:12px;font-weight:600;cursor:pointer;border-bottom:2px solid transparent;}}
.tab-btn.active{{color:var(--cyan);border-bottom-color:var(--cyan);background:var(--panel);}}
.side-body{{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:10px;}}
.card{{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;}}
.card h3{{font-size:12.5px;color:var(--cyan);display:flex;justify-content:space-between;align-items:center;}}
.canvas-wrap{{flex:1;position:relative;overflow:hidden;background:var(--canvas-bg);touch-action:none;}}
.canvas-wrap svg{{width:100%;height:100%;display:block;cursor:grab;}}
.canvas-wrap svg:active{{cursor:grabbing;}}
[data-theme="dark"] .nd-map-img.invert-dark{{filter:invert(0.88) hue-rotate(180deg);}}
[data-theme="light"] .nd-map-img.invert-dark{{filter:none;}}
.nd-label{{fill:var(--label-fill);stroke:var(--label-stroke);stroke-width:2.6;paint-order:stroke;}}
.nd-clabel{{fill:var(--label-fill);stroke:var(--label-stroke);stroke-width:2.2;paint-order:stroke;}}
.nd-shape{{cursor:pointer;}}
.nd-shape.selected{{filter:drop-shadow(0 0 8px #00e5e5);}}
.nd-conn{{cursor:pointer;}}
.nd-conn:hover .nd-conn-line{{stroke-width:3.5 !important;}}
.nd-conn.selected .nd-conn-line{{stroke:#00e5e5 !important;stroke-width:4 !important;filter:drop-shadow(0 0 6px #00e5e5);}}
.nd-conn.highlight .nd-conn-line{{stroke:#22c55e !important;stroke-width:4.5 !important;filter:drop-shadow(0 0 7px #22c55e);}}
.row{{display:flex;justify-content:space-between;gap:8px;font-size:12px;border-bottom:1px solid var(--border);padding:4px 0;}}
.row span:first-child{{color:var(--muted);}}
.row strong{{direction:ltr;text-align:left;word-break:break-word;}}
.search-in{{width:100%;padding:7px 10px;border-radius:8px;border:1px solid var(--border);background:var(--term-bg);color:var(--text);font-size:12px;}}
.list-item{{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;border-radius:7px;background:var(--term-bg);border:1px solid var(--border);font-size:11.5px;cursor:pointer;}}
.list-item:hover{{border-color:var(--cyan);}}
.dot{{width:9px;height:9px;border-radius:50%;flex-shrink:0;}}
.layer-item{{background:var(--term-bg);border:1px solid var(--border);border-radius:8px;padding:7px 8px;display:flex;flex-direction:column;gap:5px;}}
.layer-top{{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:12px;}}
.op-row{{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted);}}
.op-row input{{flex:1;}}
.ping-box{{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;background:var(--term-bg);border:1px solid var(--border);border-radius:8px;padding:8px;direction:ltr;white-space:pre-wrap;min-height:72px;color:var(--text);max-height:200px;overflow:auto;}}
.ping-ok{{color:var(--green);}}
.ping-fail{{color:var(--red);}}
.sel-row{{display:flex;flex-direction:column;gap:5px;}}
.sel-row select{{padding:6px;border-radius:7px;border:1px solid var(--border);background:var(--term-bg);color:var(--text);font-size:12px;}}
.footer{{font-size:11px;color:var(--muted);text-align:center;padding:8px;border-top:1px solid var(--border);background:var(--panel);}}
.footer a{{color:var(--cyan);text-decoration:none;}}
@media(max-width:820px){{.main{{flex-direction:column;}}.sidebar{{width:100%;max-width:100%;height:42vh;border-inline-start:none;border-top:1px solid var(--border);}}}}
</style>
</head>
<body>
<div class="shell">
  <header class="topbar">
    <div class="brand">
      <span>{title_esc}</span>
      <span class="ro-badge">🔒 فقط‌خواندنی · بدون نیاز به نصب</span>
    </div>
    <div class="controls">
      <button class="btn" id="btnTheme">☀️ تم روشن</button>
      <button class="btn" id="btnZoomIn">＋</button>
      <button class="btn" id="btnZoomOut">－</button>
      <button class="btn" id="btnFit">⤢ تطبیق نما</button>
      <button class="btn" id="btnPingMode">📡 تست پینگ (Ping)</button>
    </div>
  </header>
  <div class="main">
    <div class="canvas-wrap" id="canvasWrap">
      <svg id="viewerSvg" viewBox="{vx:.1} {vy:.1} {vw:.1} {vh:.1}">
        <g id="worldGroup">{svg_layers}</g>
      </svg>
    </div>
    <aside class="sidebar">
      <div class="tabs">
        <button class="tab-btn active" data-tab="inspect">📋 مشخصات</button>
        <button class="tab-btn" data-tab="cables">🔌 کابل‌ها</button>
        <button class="tab-btn" data-tab="layers">🗂 لایه‌ها</button>
        <button class="tab-btn" data-tab="ping">📡 پینگ</button>
      </div>
      <div class="side-body">
        <div id="tab-inspect" class="tab-pane" style="display:flex;flex-direction:column;gap:10px;">
          <input class="search-in" id="searchInput" placeholder="🔍 جستجوی تجهیز، IP، مدل یا محل نصب..."/>
          <div id="searchResults" style="display:none;flex-direction:column;gap:4px;max-height:160px;overflow:auto;"></div>
          <div class="card">
            <h3><span id="inspTitle">📋 مشخصات تجهیز / کابل</span></h3>
            <div id="inspectorBody" style="font-size:12px;color:var(--muted)">برای مشاهده IP، MAC، مدل، پورت‌ها و طول مسیر، روی هر تجهیز یا کابل روی نقشه کلیک کنید.</div>
          </div>
          <div class="card">
            <h3><span>📊 خلاصه پروژه (BOM)</span></h3>
            <div id="bomSummary"></div>
          </div>
        </div>

        <div id="tab-cables" class="tab-pane" style="display:none;flex-direction:column;gap:8px;">
          <input class="search-in" id="cableSearch" placeholder="🔍 فیلتر کابل (Fiber, PoE, Cat6, VLAN...)"/>
          <div id="cablesList" style="display:flex;flex-direction:column;gap:5px;"></div>
        </div>

        <div id="tab-layers" class="tab-pane" style="display:none;flex-direction:column;gap:8px;">
          <div id="layersBody" style="display:flex;flex-direction:column;gap:6px;"></div>
        </div>

        <div id="tab-ping" class="tab-pane" style="display:none;flex-direction:column;gap:10px;">
          <div class="card">
            <h3><span>📡 تست پینگ و مسیریابی (Ping &amp; Trace)</span></h3>
            <div class="sel-row">
              <select id="pingSrcSel"></select>
              <select id="pingDstSel"></select>
              <div style="display:flex;gap:6px;">
                <button class="btn active" id="btnRunPing" style="flex:1;">اجرای پینگ</button>
                <button class="btn" id="btnTestCams" style="flex:1;">تست همه دوربین‌ها به NVR</button>
              </div>
            </div>
            <div class="ping-box" id="pingOut">Ready. Pick devices above or click «تست پینگ» on the top bar.</div>
          </div>
        </div>
      </div>
      <div class="footer">
        Nodera Read-Only Viewer · Copyright © 2026 Taha Arefi ·
        <a href="https://t.me/tha_arf" target="_blank" rel="noopener noreferrer">@tha_arf</a> ·
        <a href="mailto:thaarfknight@gmail.com">thaarfknight@gmail.com</a>
      </div>
    </aside>
  </div>
</div>
<script>
const DATA = {payload_json};
const svg = document.getElementById('viewerSvg');
const world = document.getElementById('worldGroup');
const wrap = document.getElementById('canvasWrap');
let cam = {{ x: 0, y: 0, z: 1 }};
let pingMode = false, pingSrc = null;

// Theme switcher (Dark <-> Light)
const btnTheme = document.getElementById('btnTheme');
btnTheme.onclick = () => {{
  const cur = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  btnTheme.textContent = next === 'dark' ? '☀️ تم روشن' : '🌙 تم تاریک';
}};

// Sidebar Tabs
function activateTab(name) {{
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-pane').forEach(p => p.style.display = p.id === 'tab-' + name ? 'flex' : 'none');
}}
document.querySelectorAll('.tab-btn').forEach(b => b.onclick = () => activateTab(b.dataset.tab));

// Camera pan & zoom
function applyCam() {{ world.setAttribute('transform', `translate(${{cam.x}} ${{cam.y}}) scale(${{cam.z}})`); }}
function fitView() {{ cam = {{ x: 0, y: 0, z: 1 }}; applyCam(); }}
document.getElementById('btnZoomIn').onclick = () => {{ cam.z = Math.min(6, cam.z * 1.25); applyCam(); }};
document.getElementById('btnZoomOut').onclick = () => {{ cam.z = Math.max(0.2, cam.z / 1.25); applyCam(); }};
document.getElementById('btnFit').onclick = fitView;

wrap.addEventListener('wheel', (e) => {{
  e.preventDefault();
  const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
  cam.z = Math.max(0.2, Math.min(6, cam.z * f));
  applyCam();
}}, {{ passive: false }});

let dragging = false, lastX = 0, lastY = 0;
const touches = new Map();
let pinchStart = null;
wrap.addEventListener('pointerdown', (e) => {{
  if (e.target.closest('.nd-shape') || e.target.closest('.nd-conn')) return;
  if (e.pointerType === 'touch') {{
    touches.set(e.pointerId, {{ x: e.clientX, y: e.clientY }});
    if (touches.size === 2) {{
      const pts = [...touches.values()];
      pinchStart = {{ d: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y), z: cam.z }};
      dragging = false;
      return;
    }}
  }}
  dragging = true; lastX = e.clientX; lastY = e.clientY;
}});
wrap.addEventListener('pointermove', (e) => {{
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) {{
    touches.set(e.pointerId, {{ x: e.clientX, y: e.clientY }});
    if (pinchStart && touches.size >= 2) {{
      const pts = [...touches.values()];
      const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      cam.z = Math.max(0.2, Math.min(6, pinchStart.z * (d / Math.max(10, pinchStart.d))));
      applyCam();
      return;
    }}
  }}
  if (!dragging) return;
  const vb = DATA.viewBox;
  const rect = wrap.getBoundingClientRect();
  cam.x += (e.clientX - lastX) * (vb[2] / Math.max(1, rect.width));
  cam.y += (e.clientY - lastY) * (vb[3] / Math.max(1, rect.height));
  lastX = e.clientX; lastY = e.clientY;
  applyCam();
}});
const endPtr = (e) => {{ touches.delete(e.pointerId); if (touches.size < 2) pinchStart = null; dragging = false; }};
wrap.addEventListener('pointerup', endPtr);
wrap.addEventListener('pointercancel', endPtr);

const shapeMap = new Map(DATA.shapes.map(s => [s.id, s]));
const connMap = new Map(DATA.connectors.map(c => [c.id, c]));

// Layers panel
const layersBody = document.getElementById('layersBody');
DATA.layers.forEach((l) => {{
  const el = document.createElement('div');
  el.className = 'layer-item';
  const pct = Math.round((l.opacity ?? 1) * 100);
  el.innerHTML = `<div class="layer-top"><span>${{l.name}}</span><button class="btn" data-vis="${{l.id}}">${{l.visible ? '👁' : '🚫'}}</button></div>
    <label class="op-row"><span>شفافیت</span><input type="range" min="5" max="100" value="${{pct}}" data-op="${{l.id}}"/><span>${{pct}}%</span></label>`;
  layersBody.appendChild(el);
  const btn = el.querySelector('[data-vis]');
  let vis = l.visible;
  btn.onclick = () => {{
    vis = !vis;
    btn.textContent = vis ? '👁' : '🚫';
    document.querySelectorAll(`.nd-layer[data-layer-id="${{l.id}}"]`).forEach(g => g.style.display = vis ? 'inline' : 'none');
  }};
  const rng = el.querySelector('[data-op]');
  const valSpan = rng.nextElementSibling;
  rng.oninput = () => {{
    valSpan.textContent = rng.value + '%';
    document.querySelectorAll(`.nd-layer[data-layer-id="${{l.id}}"]`).forEach(g => g.style.opacity = (Number(rng.value)/100).toFixed(2));
  }};
}});

// BOM Summary
const totalWatts = DATA.shapes.reduce((acc, s) => acc + (s.power_watts || 0), 0);
const totalMeters = DATA.connectors.reduce((acc, c) => acc + (c.length_meters || 0), 0);
document.getElementById('bomSummary').innerHTML = [
  ['تعداد تجهیزات', DATA.shapes.length],
  ['تعداد کابل‌ها', DATA.connectors.length],
  ['مجموع طول کابل', totalMeters > 0 ? totalMeters.toFixed(0) + ' m' : '—'],
  ['مجموع توان مصرفی', totalWatts > 0 ? totalWatts + ' W' : '—'],
].map(([k,v]) => `<div class="row"><span>${{k}}</span><strong>${{v}}</strong></div>`).join('');

function clearSelection() {{
  document.querySelectorAll('.nd-shape.selected,.nd-conn.selected').forEach(e => e.classList.remove('selected'));
}}

function showShape(s) {{
  clearSelection();
  document.querySelector(`.nd-shape[data-shape-id="${{s.id}}"]`)?.classList.add('selected');
  document.getElementById('inspTitle').textContent = '📦 مشخصات تجهیز (فقط‌خواندنی)';
  const linked = DATA.connectors.filter(c => c.from_id === s.id || c.to_id === s.id);
  const rows = [
    ['نام تجهیز', s.name],
    ['IP Address', s.ip || '—'],
    ['Subnet Mask', s.subnet || '—'],
    ['Gateway', s.gateway || '—'],
    ['MAC Address', s.mac || '—'],
    ['VLAN', s.vlan || '—'],
    ['برند / مدل', [s.brand, s.model].filter(Boolean).join(' ') || '—'],
    ['محل نصب', s.location || '—'],
    ['توان مصرفی', s.power_watts != null ? s.power_watts + ' W' : '—'],
    ['نقش', s.role],
    ['اتصالات فعال', linked.length + ' لینک'],
    ['وضعیت', s.active ? '🟢 روشن (Active)' : '🔴 خاموش'],
    ['یادداشت', s.notes || '—'],
  ];
  document.getElementById('inspectorBody').innerHTML = rows.map(([k,v]) => `<div class="row"><span>${{k}}</span><strong>${{v}}</strong></div>`).join('');
  activateTab('inspect');
}}

function showConn(c) {{
  clearSelection();
  document.querySelector(`.nd-conn[data-conn-id="${{c.id}}"]`)?.classList.add('selected');
  document.getElementById('inspTitle').textContent = '🔌 مشخصات کابل (فقط‌خواندنی)';
  const a = shapeMap.get(c.from_id)?.name || c.from_id;
  const b = shapeMap.get(c.to_id)?.name || c.to_id;
  const rows = [
    ['برچسب کابل', c.label || '—'],
    ['مبدا', `${{a}} [${{c.from_port}}]`],
    ['مقصد', `${{b}} [${{c.to_port}}]`],
    ['نوع کابل', c.cable_type],
    ['سرعت لینک', c.speed || '—'],
    ['VLAN', c.vlan || '—'],
    ['طول مسیر', c.length_meters != null ? c.length_meters + ' m' : '—'],
    ['وضعیت لینک', c.enabled ? '🟢 فعال (Up)' : '🔴 قطع (Down)'],
  ];
  document.getElementById('inspectorBody').innerHTML = rows.map(([k,v]) => `<div class="row"><span>${{k}}</span><strong>${{v}}</strong></div>`).join('');
  activateTab('inspect');
}}

// Search devices
const searchIn = document.getElementById('searchInput');
const searchRes = document.getElementById('searchResults');
searchIn.oninput = () => {{
  const q = searchIn.value.trim().toLowerCase();
  if (!q) {{ searchRes.style.display = 'none'; searchRes.innerHTML = ''; return; }}
  const matches = DATA.shapes.filter(s =>
    (s.name + ' ' + s.ip + ' ' + s.mac + ' ' + s.model + ' ' + s.location).toLowerCase().includes(q)
  ).slice(0, 15);
  searchRes.style.display = 'flex';
  searchRes.innerHTML = matches.length ? '' : '<div style="font-size:11px;color:var(--muted)">موردی یافت نشد</div>';
  matches.forEach(s => {{
    const div = document.createElement('div');
    div.className = 'list-item';
    div.innerHTML = `<span>${{s.name}}</span><strong style="direction:ltr;color:var(--cyan)">${{s.ip || s.role}}</strong>`;
    div.onclick = () => showShape(s);
    searchRes.appendChild(div);
  }});
}};

// Cables list tab
const cablesList = document.getElementById('cablesList');
const cableSearch = document.getElementById('cableSearch');
function renderCables(filter = '') {{
  const q = filter.trim().toLowerCase();
  cablesList.innerHTML = '';
  DATA.connectors.filter(c => {{
    if (!q) return true;
    const a = shapeMap.get(c.from_id)?.name || '';
    const b = shapeMap.get(c.to_id)?.name || '';
    return (c.label + ' ' + c.cable_type + ' ' + c.speed + ' ' + c.vlan + ' ' + a + ' ' + b).toLowerCase().includes(q);
  }}).forEach(c => {{
    const a = shapeMap.get(c.from_id)?.name || c.from_id;
    const b = shapeMap.get(c.to_id)?.name || c.to_id;
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = `<div style="display:flex;align-items:center;gap:6px;overflow:hidden;"><span class="dot" style="background:${{c.color}}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${{c.label || (a + ' → ' + b)}}</span></div><strong style="direction:ltr;flex-shrink:0;">${{c.cable_type}}${{c.length_meters ? ' · ' + c.length_meters + 'm' : ''}}</strong>`;
    item.onclick = () => showConn(c);
    cablesList.appendChild(item);
  }});
}}
renderCables();
cableSearch.oninput = () => renderCables(cableSearch.value);

// Ping & BFS Path Tracer
const btnPing = document.getElementById('btnPingMode');
const pingOut = document.getElementById('pingOut');
const srcSel = document.getElementById('pingSrcSel');
const dstSel = document.getElementById('pingDstSel');
DATA.shapes.forEach(s => {{
  const label = `${{s.name}}${{s.ip ? ' (' + s.ip + ')' : ''}}`;
  srcSel.add(new Option(label, String(s.id)));
  dstSel.add(new Option(label, String(s.id)));
}});
if (DATA.shapes.length > 1) dstSel.selectedIndex = DATA.shapes.length - 1;

function findPath(srcId, dstId) {{
  const adj = new Map();
  DATA.connectors.filter(c => c.enabled).forEach(c => {{
    if (!adj.has(c.from_id)) adj.set(c.from_id, []);
    if (!adj.has(c.to_id)) adj.set(c.to_id, []);
    adj.get(c.from_id).push({{ next: c.to_id, conn: c }});
    adj.get(c.to_id).push({{ next: c.from_id, conn: c }});
  }});
  const q = [[srcId, []]], vis = new Set([srcId]);
  while (q.length) {{
    const [cur, path] = q.shift();
    if (cur === dstId) return path;
    for (const edge of (adj.get(cur) || [])) {{
      if (!vis.has(edge.next)) {{
        const dev = shapeMap.get(edge.next);
        if (dev && !dev.active) continue;
        vis.add(edge.next);
        q.push([edge.next, [...path, edge]]);
      }}
    }}
  }}
  return null;
}}

function runPing(srcId, dstId) {{
  document.querySelectorAll('.nd-conn.highlight').forEach(e => e.classList.remove('highlight'));
  const src = shapeMap.get(srcId), dst = shapeMap.get(dstId);
  if (!src || !dst) return;
  activateTab('ping');
  if (!src.active || !dst.active) {{
    pingOut.innerHTML = `<span class="ping-fail">Request timed out — one of the devices is powered off.</span>`;
    return;
  }}
  const found = findPath(srcId, dstId);
  if (!found) {{
    pingOut.innerHTML = `<span class="ping-fail">PING ${{src.ip || src.name}} -> ${{dst.ip || dst.name}}\nDestination host unreachable (no active physical path).</span>`;
    return;
  }}
  found.forEach(e => document.querySelector(`.nd-conn[data-conn-id="${{e.conn.id}}"]`)?.classList.add('highlight'));
  const hops = found.length;
  const rtt = (0.4 + hops * 0.35).toFixed(2);
  const pathNames = [src.name, ...found.map(e => `${{shapeMap.get(e.next)?.name || e.next}} [${{e.conn.cable_type}}]`)].join(' -> ');
  pingOut.innerHTML = `<span class="ping-ok">PING ${{dst.ip || dst.name}} from ${{src.ip || src.name}}:\nReply from ${{dst.ip || dst.name}}: bytes=32 time=${{rtt}}ms TTL=${{64 - hops}}\nHops: ${{hops}} | VLAN: ${{dst.vlan || 'default'}}\nRoute: ${{pathNames}}</span>`;
}}

document.getElementById('btnRunPing').onclick = () => runPing(Number(srcSel.value), Number(dstSel.value));
document.getElementById('btnTestCams').onclick = () => {{
  const nvrs = DATA.shapes.filter(s => s.role === 'NvrServer' || (s.stencil_id || '').includes('nvr'));
  const cams = DATA.shapes.filter(s => s.role === 'Camera' || (s.stencil_id || '').startsWith('cam_'));
  if (!nvrs.length || !cams.length) {{
    pingOut.textContent = 'No Camera or NVR devices found on this page.';
    return;
  }}
  const nvr = nvrs[0];
  let ok = 0;
  const lines = cams.map(cam => {{
    const p = findPath(cam.id, nvr.id);
    if (p) {{ ok++; return `[OK]   ${{cam.name}} (${{cam.ip || '-'}}) -> ${{nvr.name}} (${{p.length}} hops)`; }}
    return `[FAIL] ${{cam.name}} (${{cam.ip || '-'}}) -> unreachable`;
  }});
  pingOut.innerHTML = `<span class="${{ok === cams.length ? 'ping-ok' : 'ping-fail'}}">Camera -> NVR Test: ${{ok}}/${{cams.length}} OK</span>\n` + lines.join('\n');
}};

btnPing.onclick = () => {{
  pingMode = !pingMode; pingSrc = null;
  btnPing.classList.toggle('active', pingMode);
  document.querySelectorAll('.nd-conn.highlight').forEach(e => e.classList.remove('highlight'));
  activateTab('ping');
  pingOut.textContent = pingMode ? 'Ping Mode ON: Click source device on map...' : 'Ping Mode OFF.';
}};

svg.addEventListener('click', (e) => {{
  const shEl = e.target.closest('.nd-shape');
  if (shEl) {{
    const id = Number(shEl.getAttribute('data-shape-id'));
    const s = shapeMap.get(id);
    if (!s) return;
    if (pingMode) {{
      if (pingSrc === null) {{
        pingSrc = id;
        pingOut.textContent = `Source: ${{s.name}} (${{s.ip || 'No IP'}})\nNow click destination device...`;
      }} else {{
        runPing(pingSrc, id);
        pingSrc = null;
      }}
      return;
    }}
    showShape(s);
    return;
  }}
  const cEl = e.target.closest('.nd-conn');
  if (cEl) {{
    const c = connMap.get(Number(cEl.getAttribute('data-conn-id')));
    if (c) showConn(c);
  }}
}});
</script>
</body>
</html>"##
    );

    fs::write(path, html.as_bytes()).map_err(|e| format!("write interactive HTML viewer: {e}"))
}
