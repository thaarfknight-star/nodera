//! Standalone, offline-capable Read-Only Interactive HTML Viewer exporter.
//!
//! Produces a single `.html` file that opens in any desktop or mobile browser
//! with zero external dependencies and provides:
//! - Full diagram rendering with per-layer Visibility & Opacity controls (including CAD/PDF maps)
//! - Smooth Pan & Zoom (mouse wheel, drag, and touch pinch-to-zoom)
//! - Read-Only Equipment & Cable Inspector (IP, MAC, Subnet, Gateway, VLAN, Model, Brand, Power, Notes)
//! - Built-in Interactive Ping & Path Tracer simulator over the actual topology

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

    // FOV cone if enabled
    if let Some(fov) = s.fov.as_ref().filter(|f| f.enabled) {
        let range_px = (fov.range_meters * 5.0).clamp(36.0, 360.0);
        let fill = rgba_css(fov.color_rgba);
        if fov.angle_deg >= 359.0 {
            out.push_str(&format!(
                r##"<circle cx="{cx:.1}" cy="{cy:.1}" r="{range_px:.1}" fill="{fill}" stroke="rgba(0,229,229,0.55)" stroke-width="1.2" pointer-events="none"/>"##
            ));
        } else {
            let hdg = fov.heading_deg + s.rotation_deg;
            let half = fov.angle_deg * 0.5;
            let a1 = (hdg - half).to_radians();
            let a2 = (hdg + half).to_radians();
            let x1 = cx + range_px * a1.cos();
            let y1 = cy + range_px * a1.sin();
            let x2 = cx + range_px * a2.cos();
            let y2 = cy + range_px * a2.sin();
            let large = if fov.angle_deg > 180.0 { 1 } else { 0 };
            out.push_str(&format!(
                r##"<path d="M{cx:.1},{cy:.1} L{x1:.1},{y1:.1} A{range_px:.1},{range_px:.1} 0 {large} 1 {x2:.1},{y2:.1} Z" fill="{fill}" stroke="rgba(0,229,229,0.55)" stroke-width="1.2" pointer-events="none"/>"##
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

    // Label beneath shape
    if !s.text.trim().is_empty() {
        let label_y = y + h + 14.0;
        for (idx, line) in s.text.lines().take(2).enumerate() {
            let ly = label_y + idx as f32 * 13.0;
            out.push_str(&format!(
                r##"<text x="{cx:.1}" y="{ly:.1}" text-anchor="middle" fill="#F4F7FB" stroke="#050609" stroke-width="2.6" paint-order="stroke" font-size="10.5" font-weight="600">{}</text>"##,
                xml_esc(line)
            ));
        }
    }

    out.push_str("</g>\n");
    out
}

/// Export the active page of `doc` as a standalone, offline Read-Only Interactive HTML Viewer.
pub fn export_interactive_html(path: &Path, doc: &Document) -> Result<(), String> {
    let page = doc.active_page();
    let (vx, vy, vw, vh) = compute_bounds(page);
    let routes = route_page_connectors(page, find_stencil);

    let mut svg_layers = String::new();

    // 1. Floor plan layers (per-layer group with opacity & visibility)
    for layer in &page.layers {
        if let Some(fp) = layer.floor_plan.as_ref() {
            let disp = if layer.visible { "inline" } else { "none" };
            let filter_css = if fp.invert_in_dark {
                "filter:invert(0.88) hue-rotate(180deg);"
            } else {
                ""
            };
            svg_layers.push_str(&format!(
                r##"<g class="nd-layer" data-layer-id="{}" style="display:{disp};opacity:{:.3};"><image href="{}" x="{:.1}" y="{:.1}" width="{:.1}" height="{:.1}" preserveAspectRatio="none" style="{filter_css}"/></g>"##,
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
        let filter_css = if fp.invert_in_dark {
            "filter:invert(0.88) hue-rotate(180deg);"
        } else {
            ""
        };
        svg_layers.push_str(&format!(
            r##"<g class="nd-layer" data-layer-id="0" style="display:{disp};opacity:{:.3};"><image href="{}" x="{:.1}" y="{:.1}" width="{:.1}" height="{:.1}" preserveAspectRatio="none" style="{filter_css}"/></g>"##,
            fp.opacity.clamp(0.05, 1.0),
            xml_esc(&fp.data_url),
            fp.x,
            fp.y,
            fp.width,
            fp.height
        ));
        svg_layers.push('\n');
    }

    // 2. Cables / connectors
    svg_layers.push_str(r##"<g id="nd-cables">"##);
    for conn in &page.connectors {
        if let Some(pts) = routes.get(&conn.id) {
            if pts.len() >= 2 {
                let effective = resolve_effective_cable_type(page, conn);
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
                let label = format_connector_label_with_cable(conn, effective, false);
                svg_layers.push_str(&format!(
                    r##"<g class="nd-conn" data-conn-id="{}"><path d="{d}" fill="none" stroke="{col}" stroke-width="{:.1}" stroke-linecap="round" stroke-linejoin="round" opacity="{opacity_attr}"{dash}/><path d="{d}" fill="none" stroke="transparent" stroke-width="10"/></g>"##,
                    conn.id,
                    style.stroke_width.max(1.5)
                ));
                if !label.is_empty() {
                    let mid = &pts[pts.len() / 2];
                    svg_layers.push_str(&format!(
                        r##"<text x="{:.1}" y="{:.1}" text-anchor="middle" fill="#E2E8F0" stroke="#050609" stroke-width="2.5" paint-order="stroke" font-size="9.5" pointer-events="none">{}</text>"##,
                        mid.x,
                        mid.y - 5.0,
                        xml_esc(&label)
                    ));
                }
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

    // Build JSON payload for interactive Inspector, Layers, and Ping/Trace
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
            let eff = resolve_effective_cable_type(page, c);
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
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<title>{title_esc} — Nodera Read-Only Viewer</title>
<style>
:root{{--bg:#060912;--panel:#0f172a;--panel2:#1e293b;--border:rgba(148,163,184,0.22);--text:#f1f5f9;--muted:#94a3b8;--accent:#38bdf8;--cyan:#00e5e5;--green:#22c55e;--red:#ef4444;}}
*{{box-sizing:border-box;margin:0;padding:0;}}
html,body{{width:100%;height:100%;overflow:hidden;background:var(--bg);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;}}
.shell{{display:flex;flex-direction:column;height:100vh;}}
.topbar{{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;background:var(--panel);border-bottom:1px solid var(--border);flex-wrap:wrap;}}
.brand{{display:flex;align-items:center;gap:10px;font-weight:700;font-size:14px;}}
.ro-badge{{background:rgba(56,189,248,0.16);color:var(--cyan);border:1px solid rgba(0,229,229,0.35);padding:3px 9px;border-radius:999px;font-size:11px;font-weight:600;}}
.controls{{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}}
.btn{{background:var(--panel2);color:var(--text);border:1px solid var(--border);border-radius:7px;padding:5px 10px;font-size:12px;cursor:pointer;}}
.btn:hover{{border-color:var(--accent);}}
.btn.active{{background:rgba(56,189,248,0.22);border-color:var(--cyan);color:var(--cyan);}}
.main{{flex:1;display:flex;min-height:0;position:relative;}}
.sidebar{{width:300px;max-width:85vw;background:var(--panel);border-inline-start:1px solid var(--border);display:flex;flex-direction:column;overflow:auto;padding:12px;gap:12px;}}
.card{{background:rgba(30,41,59,0.65);border:1px solid var(--border);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;}}
.card h3{{font-size:12.5px;color:var(--cyan);display:flex;justify-content:space-between;align-items:center;}}
.canvas-wrap{{flex:1;position:relative;overflow:hidden;background:radial-gradient(circle at 50% 40%,#0b1224,#050609);touch-action:none;}}
.canvas-wrap svg{{width:100%;height:100%;display:block;cursor:grab;}}
.canvas-wrap svg:active{{cursor:grabbing;}}
.nd-shape{{cursor:pointer;}}
.nd-shape.selected{{filter:drop-shadow(0 0 8px #00e5e5);}}
.nd-conn.highlight path:first-child{{stroke:#22c55e !important;stroke-width:4 !important;filter:drop-shadow(0 0 6px #22c55e);}}
.row{{display:flex;justify-content:space-between;gap:8px;font-size:12px;border-bottom:1px solid rgba(148,163,184,0.1);padding:4px 0;}}
.row span:first-child{{color:var(--muted);}}
.row strong{{direction:ltr;text-align:left;word-break:break-word;}}
.layer-item{{background:rgba(15,23,42,0.7);border:1px solid var(--border);border-radius:8px;padding:7px 8px;display:flex;flex-direction:column;gap:5px;}}
.layer-top{{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:12px;}}
.op-row{{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted);}}
.op-row input{{flex:1;}}
.ping-box{{font-family:monospace;font-size:11.5px;background:#020617;border:1px solid var(--border);border-radius:8px;padding:8px;direction:ltr;white-space:pre-wrap;min-height:66px;color:#cbd5e1;}}
.ping-ok{{color:var(--green);}}
.ping-fail{{color:var(--red);}}
.footer{{font-size:11px;color:var(--muted);text-align:center;padding-top:6px;border-top:1px solid var(--border);}}
.footer a{{color:var(--cyan);text-decoration:none;}}
@media(max-width:780px){{.main{{flex-direction:column;}}.sidebar{{width:100%;max-width:100%;height:38vh;border-inline-start:none;border-top:1px solid var(--border);}}}}
</style>
</head>
<body>
<div class="shell">
  <header class="topbar">
    <div class="brand">
      <span>{title_esc}</span>
      <span class="ro-badge">🔒 فقط‌خواندنی · Read-Only Viewer</span>
    </div>
    <div class="controls">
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
      <div class="card" id="pingCard">
        <h3><span>📡 تست پینگ و مسیریابی (Ping)</span></h3>
        <div style="font-size:11.5px;color:var(--muted)" id="pingHint">روی «تست پینگ» بزنید و دو تجهیز (مبدا و مقصد) را روی نقشه انتخاب کنید.</div>
        <div class="ping-box" id="pingOut">Ready. Select Ping mode to test connectivity.</div>
      </div>
      <div class="card">
        <h3><span>📋 مشخصات تجهیز / کابل (فقط‌خواندنی)</span></h3>
        <div id="inspectorBody" style="font-size:12px;color:var(--muted)">برای مشاهده IP، MAC، مدل و مشخصات، روی هر تجهیز روی نقشه کلیک کنید.</div>
      </div>
      <div class="card">
        <h3><span>🗂 لایه‌ها (نمایش و شفافیت)</span></h3>
        <div id="layersBody" style="display:flex;flex-direction:column;gap:6px;"></div>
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

function applyCam() {{
  world.setAttribute('transform', `translate(${{cam.x}} ${{cam.y}}) scale(${{cam.z}})`);
}}
function fitView() {{
  cam = {{ x: 0, y: 0, z: 1 }};
  applyCam();
}}
document.getElementById('btnZoomIn').onclick = () => {{ cam.z = Math.min(6, cam.z * 1.25); applyCam(); }};
document.getElementById('btnZoomOut').onclick = () => {{ cam.z = Math.max(0.2, cam.z / 1.25); applyCam(); }};
document.getElementById('btnFit').onclick = fitView;

// Mouse wheel zoom
wrap.addEventListener('wheel', (e) => {{
  e.preventDefault();
  const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
  cam.z = Math.max(0.2, Math.min(6, cam.z * f));
  applyCam();
}}, {{ passive: false }});

// Pointer pan + 2-finger pinch zoom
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
  const scaleX = vb[2] / Math.max(1, rect.width);
  const scaleY = vb[3] / Math.max(1, rect.height);
  cam.x += (e.clientX - lastX) * scaleX;
  cam.y += (e.clientY - lastY) * scaleY;
  lastX = e.clientX; lastY = e.clientY;
  applyCam();
}});
const endPtr = (e) => {{ touches.delete(e.pointerId); if (touches.size < 2) pinchStart = null; dragging = false; }};
wrap.addEventListener('pointerup', endPtr);
wrap.addEventListener('pointercancel', endPtr);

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

// Read-only inspector
const shapeMap = new Map(DATA.shapes.map(s => [s.id, s]));
const connMap = new Map(DATA.connectors.map(c => [c.id, c]));
function showShape(s) {{
  document.querySelectorAll('.nd-shape.selected').forEach(e => e.classList.remove('selected'));
  document.querySelector(`.nd-shape[data-shape-id="${{s.id}}"]`)?.classList.add('selected');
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
    ['وضعیت', s.active ? '🟢 روشن (Active)' : '🔴 خاموش'],
    ['یادداشت', s.notes || '—'],
  ];
  document.getElementById('inspectorBody').innerHTML = rows.map(([k,v]) => `<div class="row"><span>${{k}}</span><strong>${{v}}</strong></div>`).join('');
}}
function showConn(c) {{
  const a = shapeMap.get(c.from_id)?.name || c.from_id;
  const b = shapeMap.get(c.to_id)?.name || c.to_id;
  const rows = [
    ['مبدا', `${{a}} (${{c.from_port}})`],
    ['مقصد', `${{b}} (${{c.to_port}})`],
    ['نوع کابل', c.cable_type],
    ['سرعت', c.speed || '—'],
    ['VLAN', c.vlan || '—'],
    ['طول مسیر', c.length_meters != null ? c.length_meters + ' m' : '—'],
    ['وضعیت لینک', c.enabled ? '🟢 فعال' : '🔴 قطع'],
  ];
  document.getElementById('inspectorBody').innerHTML = rows.map(([k,v]) => `<div class="row"><span>${{k}}</span><strong>${{v}}</strong></div>`).join('');
}}

// Ping & BFS Path Tracer
const btnPing = document.getElementById('btnPingMode');
const pingOut = document.getElementById('pingOut');
btnPing.onclick = () => {{
  pingMode = !pingMode; pingSrc = null;
  btnPing.classList.toggle('active', pingMode);
  document.querySelectorAll('.nd-conn.highlight').forEach(e => e.classList.remove('highlight'));
  pingOut.textContent = pingMode ? 'Ping Mode ON: Click source device on map...' : 'Ping Mode OFF.';
}};

function runPing(srcId, dstId) {{
  document.querySelectorAll('.nd-conn.highlight').forEach(e => e.classList.remove('highlight'));
  const src = shapeMap.get(srcId), dst = shapeMap.get(dstId);
  if (!src || !dst) return;
  if (!src.active || !dst.active) {{
    pingOut.innerHTML = `<span class="ping-fail">Request timed out — one of the devices is powered off.</span>`;
    return;
  }}
  // BFS over enabled connectors
  const adj = new Map();
  DATA.connectors.filter(c => c.enabled).forEach(c => {{
    if (!adj.has(c.from_id)) adj.set(c.from_id, []);
    if (!adj.has(c.to_id)) adj.set(c.to_id, []);
    adj.get(c.from_id).push({{ next: c.to_id, conn: c }});
    adj.get(c.to_id).push({{ next: c.from_id, conn: c }});
  }});
  const q = [[srcId, []]], vis = new Set([srcId]);
  let found = null;
  while (q.length) {{
    const [cur, path] = q.shift();
    if (cur === dstId) {{ found = path; break; }}
    for (const edge of (adj.get(cur) || [])) {{
      if (!vis.has(edge.next)) {{
        const dev = shapeMap.get(edge.next);
        if (dev && !dev.active) continue;
        vis.add(edge.next);
        q.push([edge.next, [...path, edge]]);
      }}
    }}
  }}
  if (!found) {{
    pingOut.innerHTML = `<span class="ping-fail">PING ${{src.ip || src.name}} -> ${{dst.ip || dst.name}}\nDestination host unreachable (no active physical path).</span>`;
    return;
  }}
  found.forEach(e => document.querySelector(`.nd-conn[data-conn-id="${{e.conn.id}}"]`)?.classList.add('highlight'));
  const hops = found.length;
  const rtt = (0.4 + hops * 0.35).toFixed(2);
  const pathNames = [src.name, ...found.map(e => shapeMap.get(e.next)?.name || e.next)].join(' -> ');
  pingOut.innerHTML = `<span class="ping-ok">PING ${{dst.ip || dst.name}} from ${{src.ip || src.name}}:\nReply from ${{dst.ip || dst.name}}: bytes=32 time=${{rtt}}ms TTL=${{64 - hops}}\nHops: ${{hops}} | VLAN: ${{dst.vlan || 'default'}}\nPath: ${{pathNames}}</span>`;
}}

svg.addEventListener('click', (e) => {{
  const shEl = e.target.closest('.nd-shape');
  if (shEl) {{
    const id = Number(shEl.getAttribute('data-shape-id'));
    const s = shapeMap.get(id);
    if (!s) return;
    showShape(s);
    if (pingMode) {{
      if (pingSrc === null) {{
        pingSrc = id;
        pingOut.textContent = `Source: ${{s.name}} (${{s.ip || 'No IP'}})\nNow click destination device...`;
      }} else {{
        runPing(pingSrc, id);
        pingSrc = null;
      }}
    }}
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
</html>"###
    );

    fs::write(path, html.as_bytes()).map_err(|e| format!("write interactive HTML viewer: {e}"))
}
