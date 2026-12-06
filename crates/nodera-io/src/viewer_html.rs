//! Standalone, offline-capable Nodera-Identical Read-Only HTML Studio Viewer exporter.
//!
//! Exports a single self-contained `.html` file that opens in any desktop or mobile
//! browser with zero installation and mirrors Nodera's exact 3-pane studio layout:
//! - Top Nodera Header with Mode Switcher (Diagram / Network), Dark/Light Theme, FA/EN toggle
//! - Left Panel: Photoshop-style Layers (Visibility + Live Opacity), Searchable Devices & Cables
//! - Center Infinite Dot-Grid Canvas: Cursor-anchored Wheel Zoom, Pan, Surface Pinch-Zoom, Floating ZoomControls
//! - Right Panel: Read-Only Equipment/Cable Inspector, Animated Ping & Path Tracer, Camera->NVR Test, Network Validation & BOM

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
    let pad = 70.0;
    (
        min_x - pad,
        min_y - pad,
        (max_x - min_x + pad * 2.0).max(420.0),
        (max_y - min_y + pad * 2.0).max(320.0),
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

/// Export the active page of `doc` as a standalone Nodera-identical 3-pane Studio HTML Viewer.
pub fn export_interactive_html(path: &Path, doc: &Document) -> Result<(), String> {
    let page = doc.active_page();
    let (vx, vy, vw, vh) = compute_bounds(page);
    let routes = route_page_connectors(page, find_stencil);

    let mut svg_layers = String::new();

    // 1. Floor plan layers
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

    // 2. Cables / connectors (16px invisible hit area for effortless clicking)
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
                    r##"<g class="nd-conn" data-conn-id="{}"><path class="nd-conn-line" d="{d}" fill="none" stroke="{col}" stroke-width="{:.1}" stroke-linecap="round" stroke-linejoin="round" opacity="{opacity_attr}"{dash}/><path class="nd-conn-hit" d="{d}" fill="none" stroke="transparent" stroke-width="16"/>"##,
                    conn.id,
                    style.stroke_width.max(1.8)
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
<title>{title_esc} — NODERA Read-Only Studio</title>
<style>
:root{{
  --bg:#050609;--canvas:#070a12;--dot:rgba(148,163,184,0.22);
  --panel:#0c111e;--panel-alt:#131a2c;--card:#151d31;
  --border:rgba(148,163,184,0.18);--text:#f4f7fb;--muted:#94a3b8;
  --accent:#168bff;--cyan:#00e5e5;--green:#22c55e;--amber:#facc15;--red:#ef4444;
  --label-fill:#f4f7fb;--label-stroke:#050609;--input:#090d18;
}}
[data-theme="light"]{{
  --bg:#eef2f7;--canvas:#f4f7fb;--dot:rgba(15,23,42,0.16);
  --panel:#ffffff;--panel-alt:#f1f5f9;--card:#ffffff;
  --border:rgba(15,23,42,0.12);--text:#0b1220;--muted:#475569;
  --accent:#168bff;--cyan:#0891b2;--green:#16a34a;--amber:#ca8a04;--red:#dc2626;
  --label-fill:#0b1220;--label-stroke:#ffffff;--input:#f8fafc;
}}
*{{box-sizing:border-box;margin:0;padding:0;}}
html,body{{width:100%;height:100%;overflow:hidden;background:var(--bg);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;font-size:13px;}}
.app{{display:flex;flex-direction:column;height:100vh;width:100vw;}}
/* Nodera Top Titlebar */
.titlebar{{height:44px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;background:var(--panel);border-bottom:1px solid var(--border);gap:10px;flex-shrink:0;z-index:20;}}
.tb-left,.tb-center,.tb-right{{display:flex;align-items:center;gap:8px;}}
.brand-mark{{display:flex;align-items:center;gap:8px;font-weight:800;letter-spacing:0.6px;font-size:14px;}}
.brand-logo{{width:24px;height:24px;border-radius:7px;background:linear-gradient(135deg,#168bff,#00e5e5);display:grid;place-items:center;color:#050609;font-weight:900;font-size:14px;font-family:system-ui,sans-serif;}}
.doc-title{{font-size:12.5px;color:var(--muted);max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}}
.ro-pill{{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:600;padding:3px 9px;border-radius:999px;background:rgba(0,229,229,0.12);border:1px solid rgba(0,229,229,0.35);color:var(--cyan);}}
.mode-switch{{display:inline-flex;background:var(--panel-alt);border:1px solid var(--border);border-radius:999px;padding:2px;gap:2px;}}
.mode-btn{{border:none;background:transparent;color:var(--muted);padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;cursor:pointer;transition:0.15s;}}
.mode-btn.active{{background:var(--accent);color:#fff;box-shadow:0 2px 10px rgba(22,139,255,0.35);}}
.btn{{background:var(--panel-alt);color:var(--text);border:1px solid var(--border);border-radius:7px;padding:5px 9px;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:0.15s;}}
.btn:hover{{border-color:var(--accent);}}
.btn.active{{background:rgba(22,139,255,0.18);border-color:var(--cyan);color:var(--cyan);font-weight:600;}}
.btn-xs{{padding:2px 6px;font-size:11px;border-radius:5px;}}
/* 3-Pane Studio Workspace */
.workspace{{flex:1;display:flex;min-height:0;position:relative;}}
.left-rail,.right-rail{{background:var(--panel);display:flex;flex-direction:column;overflow:hidden;flex-shrink:0;z-index:12;transition:width 0.18s ease;}}
.left-rail{{width:270px;border-inline-end:1px solid var(--border);}}
.right-rail{{width:305px;border-inline-start:1px solid var(--border);}}
.left-rail.collapsed,.right-rail.collapsed{{width:0;border:none;}}
.rail-tabs{{display:flex;border-bottom:1px solid var(--border);background:var(--panel-alt);flex-shrink:0;}}
.rail-tab{{flex:1;border:none;background:transparent;color:var(--muted);padding:9px 6px;font-size:11.5px;font-weight:600;cursor:pointer;border-bottom:2px solid transparent;}}
.rail-tab.active{{color:var(--cyan);border-bottom-color:var(--cyan);background:var(--panel);}}
.rail-body{{flex:1;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:8px;}}
.search-box{{width:100%;padding:7px 10px;border-radius:7px;border:1px solid var(--border);background:var(--input);color:var(--text);font-size:12px;outline:none;}}
.search-box:focus{{border-color:var(--cyan);}}
/* Infinite Dot-Grid Canvas */
.canvas-stage{{flex:1;position:relative;overflow:hidden;background:var(--canvas);touch-action:none;}}
.canvas-stage svg{{width:100%;height:100%;display:block;cursor:grab;}}
.canvas-stage svg:active{{cursor:grabbing;}}
[data-theme="dark"] .nd-map-img.invert-dark{{filter:invert(0.88) hue-rotate(180deg);}}
[data-theme="light"] .nd-map-img.invert-dark{{filter:none;}}
.nd-label{{fill:var(--label-fill);stroke:var(--label-stroke);stroke-width:2.6;paint-order:stroke;}}
.nd-clabel{{fill:var(--label-fill);stroke:var(--label-stroke);stroke-width:2.2;paint-order:stroke;}}
.nd-shape{{cursor:pointer;}}
.nd-shape.selected{{filter:drop-shadow(0 0 9px #00e5e5);}}
.nd-conn{{cursor:pointer;}}
.nd-conn:hover .nd-conn-line{{stroke-width:3.6 !important;}}
.nd-conn.selected .nd-conn-line{{stroke:#00e5e5 !important;stroke-width:4.2 !important;filter:drop-shadow(0 0 7px #00e5e5);}}
@keyframes ndFlow{{to{{stroke-dashoffset:-28;}}}}
.nd-conn.highlight .nd-conn-line{{stroke:#22c55e !important;stroke-width:4.6 !important;stroke-dasharray:10 4 !important;animation:ndFlow 0.7s linear infinite;filter:drop-shadow(0 0 8px #22c55e);}}
/* Floating Nodera ZoomControls Pill */
.zoom-pill{{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:4px;padding:4px 8px;border-radius:999px;background:var(--panel);border:1px solid var(--border);box-shadow:0 8px 24px rgba(0,0,0,0.35);z-index:15;}}
.zoom-pct{{min-width:46px;text-align:center;font-size:11.5px;font-weight:700;direction:ltr;color:var(--cyan);}}
/* Cards & Lists */
.card{{background:var(--card);border:1px solid var(--border);border-radius:9px;padding:10px;display:flex;flex-direction:column;gap:7px;}}
.card-title{{font-size:12px;font-weight:700;color:var(--cyan);display:flex;justify-content:space-between;align-items:center;}}
.kv-row{{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--border);font-size:12px;}}
.kv-row:last-child{{border-bottom:none;}}
.kv-k{{color:var(--muted);}}
.kv-v{{direction:ltr;font-weight:600;text-align:left;word-break:break-word;}}
.layer-card{{background:var(--panel-alt);border:1px solid var(--border);border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:6px;cursor:pointer;}}
.layer-card.active{{border-color:var(--cyan);background:rgba(0,229,229,0.08);}}
.layer-head{{display:flex;justify-content:space-between;align-items:center;gap:4px;font-size:12px;font-weight:600;}}
.op-row{{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted);}}
.op-row input{{flex:1;accent-color:var(--cyan);}}
.list-row{{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:7px 8px;border-radius:7px;background:var(--panel-alt);border:1px solid var(--border);font-size:11.5px;cursor:pointer;}}
.list-row:hover,.list-row.active{{border-color:var(--cyan);background:rgba(0,229,229,0.08);}}
.dot{{width:9px;height:9px;border-radius:50%;flex-shrink:0;}}
.term{{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;background:var(--input);border:1px solid var(--border);border-radius:8px;padding:8px;direction:ltr;white-space:pre-wrap;min-height:80px;max-height:220px;overflow:auto;line-height:1.5;}}
.ok{{color:var(--green);}} .warn{{color:var(--amber);}} .fail{{color:var(--red);}}
.sel{{width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--border);background:var(--input);color:var(--text);font-size:12px;}}
/* Bottom Status Bar */
.statusbar{{height:26px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;background:var(--panel);border-top:1px solid var(--border);font-size:11px;color:var(--muted);flex-shrink:0;}}
.statusbar a{{color:var(--cyan);text-decoration:none;font-weight:600;}}
@media(max-width:900px){{
  .left-rail{{position:absolute;top:0;bottom:0;inset-inline-start:0;box-shadow:0 0 24px rgba(0,0,0,0.45);}}
  .right-rail{{position:absolute;top:0;bottom:0;inset-inline-end:0;box-shadow:0 0 24px rgba(0,0,0,0.45);}}
  .doc-title{{display:none;}}
}}
</style>
</head>
<body>
<div class="app">
  <header class="titlebar">
    <div class="tb-left">
      <button class="btn btn-xs" id="btnToggleLeft" title="پنل چپ">☰</button>
      <div class="brand-mark"><span class="brand-logo">N</span><span>NODERA</span></div>
      <span class="doc-title">{title_esc}</span>
      <span class="ro-pill" id="roPill">🔒 فقط‌خواندنی</span>
    </div>
    <div class="tb-center">
      <div class="mode-switch">
        <button class="mode-btn active" id="modeDiagram">نقشه</button>
        <button class="mode-btn" id="modeNetwork">شبکه و پینگ</button>
      </div>
    </div>
    <div class="tb-right">
      <button class="btn btn-xs" id="btnTheme">☀️ روشن</button>
      <button class="btn btn-xs" id="btnLang">EN</button>
      <button class="btn btn-xs" id="btnToggleRight" title="پنل مشخصات">▤</button>
    </div>
  </header>

  <div class="workspace">
    <aside class="left-rail" id="leftRail">
      <div class="rail-tabs">
        <button class="rail-tab active" data-ltab="layers" id="ltLayers">🗂 لایه‌ها</button>
        <button class="rail-tab" data-ltab="devices" id="ltDevices">📦 تجهیزات</button>
        <button class="rail-tab" data-ltab="cables" id="ltCables">🔌 کابل‌ها</button>
      </div>
      <div class="rail-body">
        <div id="lp-layers" class="lp-pane" style="display:flex;flex-direction:column;gap:7px;"></div>
        <div id="lp-devices" class="lp-pane" style="display:none;flex-direction:column;gap:7px;">
          <input class="search-box" id="devSearch" placeholder="🔍 جستجوی نام، IP، MAC، مدل..."/>
          <div id="devList" style="display:flex;flex-direction:column;gap:5px;"></div>
        </div>
        <div id="lp-cables" class="lp-pane" style="display:none;flex-direction:column;gap:7px;">
          <input class="search-box" id="cabSearch" placeholder="🔍 فیلتر Fiber, PoE, Cat6, VLAN..."/>
          <div id="cabList" style="display:flex;flex-direction:column;gap:5px;"></div>
        </div>
      </div>
    </aside>

    <main class="canvas-stage" id="stage">
      <svg id="svg" viewBox="{vx:.1} {vy:.1} {vw:.1} {vh:.1}">
        <defs>
          <pattern id="ndGrid" width="28" height="28" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="1.2" fill="var(--dot)"/>
          </pattern>
        </defs>
        <rect x="-10000" y="-10000" width="30000" height="30000" fill="url(#ndGrid)"/>
        <g id="world">{svg_layers}</g>
      </svg>
      <div class="zoom-pill">
        <button class="btn btn-xs" id="zOut">－</button>
        <span class="zoom-pct" id="zPct">100%</span>
        <button class="btn btn-xs" id="zIn">＋</button>
        <button class="btn btn-xs" id="zFit" title="تطبیق نما">⤢</button>
      </div>
    </main>

    <aside class="right-rail" id="rightRail">
      <div class="rail-tabs">
        <button class="rail-tab active" data-rtab="inspector" id="rtInsp">📋 مشخصات</button>
        <button class="rail-tab" data-rtab="network" id="rtNet">📡 پینگ و تست</button>
        <button class="rail-tab" data-rtab="bom" id="rtBom">📊 BOM</button>
      </div>
      <div class="rail-body">
        <div id="rp-inspector" class="rp-pane" style="display:flex;flex-direction:column;gap:8px;">
          <div class="card">
            <div class="card-title"><span id="inspHead">📋 مشخصات تجهیز / کابل</span></div>
            <div id="inspBody" style="font-size:12px;color:var(--muted)">برای مشاهده IP، MAC، مدل، پورت‌ها و طول مسیر، روی هر تجهیز یا کابل روی نقشه کلیک کنید.</div>
          </div>
          <div class="card" id="linkedCard" style="display:none;">
            <div class="card-title"><span id="linkedHead">🔗 اتصالات این تجهیز</span></div>
            <div id="linkedBody" style="display:flex;flex-direction:column;gap:4px;"></div>
          </div>
        </div>

        <div id="rp-network" class="rp-pane" style="display:none;flex-direction:column;gap:8px;">
          <div class="card">
            <div class="card-title"><span>📡 تست پینگ و مسیریابی (Ping)</span></div>
            <button class="btn" id="btnPickPing">🎯 انتخاب مبدا و مقصد از روی نقشه</button>
            <select class="sel" id="pingSrc"></select>
            <select class="sel" id="pingDst"></select>
            <div style="display:flex;gap:6px;">
              <button class="btn active" id="btnDoPing" style="flex:1;justify-content:center;">▶ اجرای پینگ</button>
              <button class="btn" id="btnClearHi" title="پاک کردن مسیر">✕</button>
            </div>
            <div class="term" id="pingTerm">Ready. Select devices or click on map to test connectivity.</div>
          </div>
          <div class="card">
            <div class="card-title"><span>🎥 تست سریع شبکه و دوربین‌ها</span></div>
            <div style="display:flex;gap:6px;">
              <button class="btn" id="btnCamNvr" style="flex:1;justify-content:center;">🎥 دوربین ← NVR</button>
              <button class="btn" id="btnValidate" style="flex:1;justify-content:center;">✓ بررسی خطاها</button>
            </div>
            <div class="term" id="diagTerm" style="min-height:64px;">Click a diagnostic test above.</div>
          </div>
        </div>

        <div id="rp-bom" class="rp-pane" style="display:none;flex-direction:column;gap:8px;">
          <div class="card">
            <div class="card-title"><span>📊 خلاصه مهندسی پروژه (BOM)</span></div>
            <div id="bomBody"></div>
          </div>
          <div class="card">
            <div class="card-title"><span>🔌 تفکیک متراژ کابل‌ها</span></div>
            <div id="cableBomBody"></div>
          </div>
        </div>
      </div>
    </aside>
  </div>

  <footer class="statusbar">
    <span id="statusStats"></span>
    <span>
      NODERA Read-Only Studio · Copyright © 2026 Taha Arefi ·
      <a href="https://t.me/tha_arf" target="_blank" rel="noopener noreferrer">@tha_arf</a> ·
      <a href="mailto:thaarfknight@gmail.com">thaarfknight@gmail.com</a>
    </span>
  </footer>
</div>
<script>
const DATA = {payload_json};
const svg = document.getElementById('svg');
const world = document.getElementById('world');
const stage = document.getElementById('stage');
const shapeMap = new Map(DATA.shapes.map(s => [s.id, s]));
const connMap = new Map(DATA.connectors.map(c => [c.id, c]));

let lang = 'fa';
let cam = {{ x: 0, y: 0, z: 1 }};
let pingPickMode = false, pingFirst = null;

function applyCam() {{
  world.setAttribute('transform', `translate(${{cam.x}} ${{cam.y}}) scale(${{cam.z}})`);
  document.getElementById('zPct').textContent = Math.round(cam.z * 100) + '%';
}}
function fitView() {{ cam = {{ x: 0, y: 0, z: 1 }}; applyCam(); }}
function zoomAt(factor, clientX, clientY) {{
  const rect = stage.getBoundingClientRect();
  const vb = DATA.viewBox;
  const mx = ((clientX - rect.left) / Math.max(1, rect.width)) * vb[2] + vb[0];
  const my = ((clientY - rect.top) / Math.max(1, rect.height)) * vb[3] + vb[1];
  const nextZ = Math.max(0.2, Math.min(8, cam.z * factor));
  const wx = (mx - cam.x) / cam.z;
  const wy = (my - cam.y) / cam.z;
  cam.z = nextZ;
  cam.x = mx - wx * nextZ;
  cam.y = my - wy * nextZ;
  applyCam();
}}
function centerOn(x, y) {{
  const vb = DATA.viewBox;
  cam.z = Math.max(cam.z, 1.8);
  cam.x = (vb[0] + vb[2] * 0.5) - x * cam.z;
  cam.y = (vb[1] + vb[3] * 0.5) - y * cam.z;
  applyCam();
}}

document.getElementById('zIn').onclick = () => {{ const r = stage.getBoundingClientRect(); zoomAt(1.25, r.left + r.width/2, r.top + r.height/2); }};
document.getElementById('zOut').onclick = () => {{ const r = stage.getBoundingClientRect(); zoomAt(1/1.25, r.left + r.width/2, r.top + r.height/2); }};
document.getElementById('zFit').onclick = fitView;

stage.addEventListener('wheel', (e) => {{
  e.preventDefault();
  zoomAt(e.deltaY < 0 ? 1.15 : 1/1.15, e.clientX, e.clientY);
}}, {{ passive: false }});

let dragging = false, lx = 0, ly = 0;
const touches = new Map();
let pinch = null;
stage.addEventListener('pointerdown', (e) => {{
  if (e.target.closest('.nd-shape') || e.target.closest('.nd-conn')) return;
  if (e.pointerType === 'touch') {{
    touches.set(e.pointerId, {{ x: e.clientX, y: e.clientY }});
    if (touches.size === 2) {{
      const pts = [...touches.values()];
      pinch = {{ d: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y), z: cam.z }};
      dragging = false;
      return;
    }}
  }}
  dragging = true; lx = e.clientX; ly = e.clientY;
}});
stage.addEventListener('pointermove', (e) => {{
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) {{
    touches.set(e.pointerId, {{ x: e.clientX, y: e.clientY }});
    if (pinch && touches.size >= 2) {{
      const pts = [...touches.values()];
      const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      cam.z = Math.max(0.2, Math.min(8, pinch.z * (d / Math.max(10, pinch.d))));
      applyCam();
      return;
    }}
  }}
  if (!dragging) return;
  const vb = DATA.viewBox;
  const rect = stage.getBoundingClientRect();
  cam.x += (e.clientX - lx) * (vb[2] / Math.max(1, rect.width));
  cam.y += (e.clientY - ly) * (vb[3] / Math.max(1, rect.height));
  lx = e.clientX; ly = e.clientY;
  applyCam();
}});
const stopDrag = (e) => {{ touches.delete(e.pointerId); if (touches.size < 2) pinch = null; dragging = false; }};
stage.addEventListener('pointerup', stopDrag);
stage.addEventListener('pointercancel', stopDrag);

// Header Theme, Language, Mode, Panel Toggles
const btnTheme = document.getElementById('btnTheme');
btnTheme.onclick = () => {{
  const cur = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  btnTheme.textContent = next === 'dark' ? (lang === 'fa' ? '☀️ روشن' : '☀️ Light') : (lang === 'fa' ? '🌙 تاریک' : '🌙 Dark');
}};
const btnLang = document.getElementById('btnLang');
btnLang.onclick = () => {{
  lang = lang === 'fa' ? 'en' : 'fa';
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  btnLang.textContent = lang === 'fa' ? 'EN' : 'FA';
  document.getElementById('roPill').textContent = lang === 'fa' ? '🔒 فقط‌خواندنی' : '🔒 Read-Only';
  document.getElementById('modeDiagram').textContent = lang === 'fa' ? 'نقشه' : 'Diagram';
  document.getElementById('modeNetwork').textContent = lang === 'fa' ? 'شبکه و پینگ' : 'Network & Ping';
  document.getElementById('ltLayers').textContent = lang === 'fa' ? '🗂 لایه‌ها' : '🗂 Layers';
  document.getElementById('ltDevices').textContent = lang === 'fa' ? '📦 تجهیزات' : '📦 Devices';
  document.getElementById('ltCables').textContent = lang === 'fa' ? '🔌 کابل‌ها' : '🔌 Cables';
  document.getElementById('rtInsp').textContent = lang === 'fa' ? '📋 مشخصات' : '📋 Specs';
  document.getElementById('rtNet').textContent = lang === 'fa' ? '📡 پینگ و تست' : '📡 Ping';
  btnTheme.textContent = (document.documentElement.getAttribute('data-theme') === 'dark') ? (lang === 'fa' ? '☀️ روشن' : '☀️ Light') : (lang === 'fa' ? '🌙 تاریک' : '🌙 Dark');
}};
document.getElementById('btnToggleLeft').onclick = () => document.getElementById('leftRail').classList.toggle('collapsed');
document.getElementById('btnToggleRight').onclick = () => document.getElementById('rightRail').classList.toggle('collapsed');

function setLeftTab(t) {{
  document.querySelectorAll('[data-ltab]').forEach(b => b.classList.toggle('active', b.dataset.ltab === t));
  document.querySelectorAll('.lp-pane').forEach(p => p.style.display = p.id === 'lp-' + t ? 'flex' : 'none');
}}
document.querySelectorAll('[data-ltab]').forEach(b => b.onclick = () => setLeftTab(b.dataset.ltab));

function setRightTab(t) {{
  document.querySelectorAll('[data-rtab]').forEach(b => b.classList.toggle('active', b.dataset.rtab === t));
  document.querySelectorAll('.rp-pane').forEach(p => p.style.display = p.id === 'rp-' + t ? 'flex' : 'none');
}}
document.querySelectorAll('[data-rtab]').forEach(b => b.onclick = () => setRightTab(b.dataset.rtab));

document.getElementById('modeDiagram').onclick = () => {{
  document.getElementById('modeDiagram').classList.add('active');
  document.getElementById('modeNetwork').classList.remove('active');
  setRightTab('inspector');
}};
document.getElementById('modeNetwork').onclick = () => {{
  document.getElementById('modeNetwork').classList.add('active');
  document.getElementById('modeDiagram').classList.remove('active');
  document.getElementById('rightRail').classList.remove('collapsed');
  setRightTab('network');
}};

// Render Layers
const lpLayers = document.getElementById('lp-layers');
DATA.layers.forEach((l) => {{
  const count = DATA.shapes.filter(s => s.layer_id === l.id).length;
  const pct = Math.round((l.opacity ?? 1) * 100);
  const card = document.createElement('div');
  card.className = 'layer-card';
  card.innerHTML = `<div class="layer-head">
      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${{l.name}} ${{count ? '(' + count + ')' : ''}}</span>
      <button class="btn btn-xs" data-v="${{l.id}}">${{l.visible ? '👁' : '🚫'}}</button>
    </div>
    <label class="op-row"><span>شفافیت</span><input type="range" min="5" max="100" value="${{pct}}"/><span>${{pct}}%</span></label>`;
  lpLayers.appendChild(card);
  let vis = l.visible;
  const vBtn = card.querySelector('[data-v]');
  vBtn.onclick = (ev) => {{
    ev.stopPropagation();
    vis = !vis;
    vBtn.textContent = vis ? '👁' : '🚫';
    document.querySelectorAll(`.nd-layer[data-layer-id="${{l.id}}"]`).forEach(g => g.style.display = vis ? 'inline' : 'none');
  }};
  const rng = card.querySelector('input');
  const sp = rng.nextElementSibling;
  rng.oninput = () => {{
    sp.textContent = rng.value + '%';
    document.querySelectorAll(`.nd-layer[data-layer-id="${{l.id}}"]`).forEach(g => g.style.opacity = (Number(rng.value)/100).toFixed(2));
  }};
}});

// Render Devices & Cables Lists
function clearSel() {{
  document.querySelectorAll('.nd-shape.selected,.nd-conn.selected').forEach(e => e.classList.remove('selected'));
}}
function inspectShape(s, shouldCenter = false) {{
  clearSel();
  document.querySelector(`.nd-shape[data-shape-id="${{s.id}}"]`)?.classList.add('selected');
  if (shouldCenter) centerOn(s.cx, s.cy);
  document.getElementById('rightRail').classList.remove('collapsed');
  setRightTab('inspector');
  document.getElementById('inspHead').textContent = '📦 مشخصات تجهیز (فقط‌خواندنی)';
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
  document.getElementById('inspBody').innerHTML = rows.map(([k,v]) => `<div class="kv-row"><span class="kv-k">${{k}}</span><span class="kv-v">${{v}}</span></div>`).join('');
  const links = DATA.connectors.filter(c => c.from_id === s.id || c.to_id === s.id);
  const lc = document.getElementById('linkedCard');
  const lb = document.getElementById('linkedBody');
  if (links.length) {{
    lc.style.display = 'flex';
    lb.innerHTML = '';
    links.forEach(c => {{
      const peerId = c.from_id === s.id ? c.to_id : c.from_id;
      const peer = shapeMap.get(peerId)?.name || peerId;
      const r = document.createElement('div');
      r.className = 'list-row';
      r.innerHTML = `<span style="display:flex;align-items:center;gap:6px;"><span class="dot" style="background:${{c.color}}"></span>${{peer}}</span><strong style="direction:ltr;">${{c.cable_type}}</strong>`;
      r.onclick = () => inspectConn(c);
      lb.appendChild(r);
    }});
  }} else {{
    lc.style.display = 'none';
  }}
}}
function inspectConn(c) {{
  clearSel();
  document.querySelector(`.nd-conn[data-conn-id="${{c.id}}"]`)?.classList.add('selected');
  document.getElementById('rightRail').classList.remove('collapsed');
  setRightTab('inspector');
  document.getElementById('linkedCard').style.display = 'none';
  document.getElementById('inspHead').textContent = '🔌 مشخصات کابل (فقط‌خواندنی)';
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
  document.getElementById('inspBody').innerHTML = rows.map(([k,v]) => `<div class="kv-row"><span class="kv-k">${{k}}</span><span class="kv-v">${{v}}</span></div>`).join('');
}}

function renderDevices(q = '') {{
  const el = document.getElementById('devList');
  const f = q.trim().toLowerCase();
  el.innerHTML = '';
  DATA.shapes.filter(s => !f || (s.name + ' ' + s.ip + ' ' + s.mac + ' ' + s.model + ' ' + s.location).toLowerCase().includes(f)).forEach(s => {{
    const r = document.createElement('div');
    r.className = 'list-row';
    r.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${{s.name}}</span><strong style="direction:ltr;color:var(--cyan);flex-shrink:0;">${{s.ip || s.role}}</strong>`;
    r.onclick = () => inspectShape(s, true);
    el.appendChild(r);
  }});
}}
function renderCables(q = '') {{
  const el = document.getElementById('cabList');
  const f = q.trim().toLowerCase();
  el.innerHTML = '';
  DATA.connectors.filter(c => {{
    if (!f) return true;
    const a = shapeMap.get(c.from_id)?.name || '';
    const b = shapeMap.get(c.to_id)?.name || '';
    return (c.label + ' ' + c.cable_type + ' ' + c.speed + ' ' + c.vlan + ' ' + a + ' ' + b).toLowerCase().includes(f);
  }}).forEach(c => {{
    const a = shapeMap.get(c.from_id)?.name || c.from_id;
    const b = shapeMap.get(c.to_id)?.name || c.to_id;
    const r = document.createElement('div');
    r.className = 'list-row';
    r.innerHTML = `<span style="display:flex;align-items:center;gap:6px;overflow:hidden;"><span class="dot" style="background:${{c.color}}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${{c.label || (a + ' → ' + b)}}</span></span><strong style="direction:ltr;flex-shrink:0;">${{c.cable_type}}${{c.length_meters ? ' · ' + c.length_meters + 'm' : ''}}</strong>`;
    r.onclick = () => inspectConn(c);
    el.appendChild(r);
  }});
}}
renderDevices(); renderCables();
document.getElementById('devSearch').oninput = (e) => renderDevices(e.target.value);
document.getElementById('cabSearch').oninput = (e) => renderCables(e.target.value);

// BOM Summary
const totalWatts = DATA.shapes.reduce((a, s) => a + (s.power_watts || 0), 0);
const totalMeters = DATA.connectors.reduce((a, c) => a + (c.length_meters || 0), 0);
document.getElementById('bomBody').innerHTML = [
  ['تعداد کل تجهیزات', DATA.shapes.length],
  ['تعداد کل کابل‌ها', DATA.connectors.length],
  ['تعداد لایه‌ها', DATA.layers.length],
  ['مجموع متراژ کابل', totalMeters > 0 ? totalMeters.toFixed(0) + ' m' : '—'],
  ['مجموع توان مصرفی', totalWatts > 0 ? totalWatts + ' W' : '—'],
].map(([k,v]) => `<div class="kv-row"><span class="kv-k">${{k}}</span><span class="kv-v">${{v}}</span></div>`).join('');

const byType = new Map();
DATA.connectors.forEach(c => {{
  const cur = byType.get(c.cable_type) || {{ count: 0, m: 0 }};
  cur.count++; cur.m += (c.length_meters || 0);
  byType.set(c.cable_type, cur);
}});
document.getElementById('cableBomBody').innerHTML = [...byType.entries()].map(([t, info]) =>
  `<div class="kv-row"><span class="kv-k">${{t}}</span><span class="kv-v">${{info.count}}x ${{info.m > 0 ? '(' + info.m.toFixed(0) + ' m)' : ''}}</span></div>`
).join('') || '<div style="font-size:11px;color:var(--muted)">—</div>';

document.getElementById('statusStats').textContent = `${{DATA.shapes.length}} تجهیزات · ${{DATA.connectors.length}} کابل · ${{DATA.layers.length}} لایه`;

// Network Diagnostics: Ping, Path Trace, Cam->NVR, Validation
const pSrc = document.getElementById('pingSrc');
const pDst = document.getElementById('pingDst');
const pTerm = document.getElementById('pingTerm');
const dTerm = document.getElementById('diagTerm');
DATA.shapes.forEach(s => {{
  const lbl = `${{s.name}}${{s.ip ? ' (' + s.ip + ')' : ''}}`;
  pSrc.add(new Option(lbl, String(s.id)));
  pDst.add(new Option(lbl, String(s.id)));
}});
if (DATA.shapes.length > 1) pDst.selectedIndex = DATA.shapes.length - 1;

function findPath(aId, bId) {{
  const adj = new Map();
  DATA.connectors.filter(c => c.enabled).forEach(c => {{
    if (!adj.has(c.from_id)) adj.set(c.from_id, []);
    if (!adj.has(c.to_id)) adj.set(c.to_id, []);
    adj.get(c.from_id).push({{ next: c.to_id, conn: c }});
    adj.get(c.to_id).push({{ next: c.from_id, conn: c }});
  }});
  const q = [[aId, []]], vis = new Set([aId]);
  while (q.length) {{
    const [cur, path] = q.shift();
    if (cur === bId) return path;
    for (const e of (adj.get(cur) || [])) {{
      if (!vis.has(e.next)) {{
        const dev = shapeMap.get(e.next);
        if (dev && !dev.active) continue;
        vis.add(e.next);
        q.push([e.next, [...path, e]]);
      }}
    }}
  }}
  return null;
}}

function runPing(aId, bId) {{
  document.querySelectorAll('.nd-conn.highlight').forEach(e => e.classList.remove('highlight'));
  const a = shapeMap.get(aId), b = shapeMap.get(bId);
  if (!a || !b) return;
  if (!a.active || !b.active) {{
    pTerm.innerHTML = `<span class="fail">Request timed out — device is powered off.</span>`;
    return;
  }}
  const path = findPath(aId, bId);
  if (!path) {{
    pTerm.innerHTML = `<span class="fail">PING ${{a.ip || a.name}} -> ${{b.ip || b.name}}\nDestination host unreachable (no active route).</span>`;
    return;
  }}
  path.forEach(e => document.querySelector(`.nd-conn[data-conn-id="${{e.conn.id}}"]`)?.classList.add('highlight'));
  const hops = path.length;
  const rtt = (0.4 + hops * 0.35).toFixed(2);
  const route = [a.name, ...path.map(e => `${{shapeMap.get(e.next)?.name || e.next}} [${{e.conn.cable_type}}]`)].join(' -> ');
  pTerm.innerHTML = `<span class="ok">PING ${{b.ip || b.name}} from ${{a.ip || a.name}}:\nReply from ${{b.ip || b.name}}: bytes=32 time=${{rtt}}ms TTL=${{64 - hops}}\nHops: ${{hops}} | VLAN: ${{b.vlan || 'default'}}\nRoute: ${{route}}</span>`;
}}

document.getElementById('btnDoPing').onclick = () => runPing(Number(pSrc.value), Number(pDst.value));
document.getElementById('btnClearHi').onclick = () => {{
  document.querySelectorAll('.nd-conn.highlight').forEach(e => e.classList.remove('highlight'));
  pTerm.textContent = 'Route highlight cleared.';
}};
const btnPickPing = document.getElementById('btnPickPing');
btnPickPing.onclick = () => {{
  pingPickMode = !pingPickMode; pingFirst = null;
  btnPickPing.classList.toggle('active', pingPickMode);
  pTerm.textContent = pingPickMode ? 'Click source device on map...' : 'Map Ping selection off.';
}};

document.getElementById('btnCamNvr').onclick = () => {{
  const nvrs = DATA.shapes.filter(s => s.role === 'NvrServer' || (s.stencil_id || '').includes('nvr'));
  const cams = DATA.shapes.filter(s => s.role === 'Camera' || (s.stencil_id || '').startsWith('cam_'));
  if (!nvrs.length || !cams.length) {{ dTerm.textContent = 'No Cameras or NVR found.'; return; }}
  const nvr = nvrs[0];
  let ok = 0;
  const lines = cams.map(c => {{
    const p = findPath(c.id, nvr.id);
    if (p) {{ ok++; return `[OK]   ${{c.name}} (${{c.ip || '-'}}) -> ${{nvr.name}} (${{p.length}} hops)`; }}
    return `[FAIL] ${{c.name}} (${{c.ip || '-'}}) -> unreachable`;
  }});
  dTerm.innerHTML = `<span class="${{ok === cams.length ? 'ok' : 'fail'}}">Camera -> NVR: ${{ok}}/${{cams.length}} OK</span>\n` + lines.join('\n');
}};

document.getElementById('btnValidate').onclick = () => {{
  const issues = [];
  const ipSeen = new Map();
  DATA.shapes.forEach(s => {{
    if (s.ip) {{
      if (ipSeen.has(s.ip)) issues.push(`[ERR] Duplicate IP ${{s.ip}}: ${{ipSeen.get(s.ip)}} & ${{s.name}}`);
      else ipSeen.set(s.ip, s.name);
    }}
    if (!s.active) issues.push(`[WARN] Device powered off: ${{s.name}}`);
  }});
  DATA.connectors.forEach(c => {{
    if ((c.cable_type === 'Cat5e' || c.cable_type === 'Cat6' || c.cable_type === 'Cat6a' || c.cable_type === 'Poe') && c.length_meters > 100) {{
      issues.push(`[WARN] Copper cable > 100m (${{c.length_meters}}m): ${{c.label || c.id}}`);
    }}
  }});
  dTerm.innerHTML = issues.length
    ? `<span class="warn">${{issues.length}} issue(s) found:</span>\n` + issues.join('\n')
    : `<span class="ok">✓ 0 issues — Network topology & IP plan validated cleanly!</span>`;
}};

svg.addEventListener('click', (e) => {{
  const sh = e.target.closest('.nd-shape');
  if (sh) {{
    const id = Number(sh.getAttribute('data-shape-id'));
    const s = shapeMap.get(id);
    if (!s) return;
    if (pingPickMode) {{
      if (pingFirst === null) {{
        pingFirst = id;
        pTerm.textContent = `Source: ${{s.name}} (${{s.ip || '-'}})\nClick destination device on map...`;
      }} else {{
        runPing(pingFirst, id);
        pingFirst = null;
      }}
      return;
    }}
    inspectShape(s, false);
    return;
  }}
  const cn = e.target.closest('.nd-conn');
  if (cn) {{
    const c = connMap.get(Number(cn.getAttribute('data-conn-id')));
    if (c) inspectConn(c);
  }}
}});
</script>
</body>
</html>"##
    );

    fs::write(path, html.as_bytes()).map_err(|e| format!("write interactive HTML viewer: {e}"))
}
