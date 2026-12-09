//! DXF 2013 (AC1027) ASCII Import/Export and Vector SVG/Print Exporter for `nodera-cad`.

use crate::geom::{rotate_point, scale_point, Point2};
use crate::model::{
    CadDocument, CadLayer, ColorRef, DimKind, EntityGeom, HatchPattern, Linetype, PolyVertex, Units,
};
use std::fmt::Write as _;

fn units_to_insunits(u: Units) -> u16 {
    match u {
        Units::Inch => 1,
        Units::Ft => 2,
        Units::Mm => 4,
        Units::Cm => 5,
        Units::M => 6,
    }
}

fn linetype_dxf_name(lt: Linetype) -> &'static str {
    match lt {
        Linetype::Continuous => "CONTINUOUS",
        Linetype::Dashed => "DASHED",
        Linetype::Center => "CENTER",
        Linetype::Hidden => "HIDDEN",
        Linetype::Phantom => "PHANTOM",
        Linetype::DashDot => "DASHDOT",
    }
}

fn rgb_to_aci(rgb: [u8; 3]) -> u16 {
    let [r, g, b] = rgb;
    if r > 200 && g < 80 && b < 80 {
        1 // Red
    } else if r > 200 && g > 180 && b < 80 {
        2 // Yellow
    } else if r < 80 && g > 170 && b < 110 {
        3 // Green
    } else if r < 80 && g > 170 && b > 180 {
        4 // Cyan
    } else if r < 90 && g < 150 && b > 200 {
        5 // Blue
    } else if r > 140 && g < 110 && b > 200 {
        6 // Magenta
    } else {
        7 // White/Light
    }
}

/// Export the entire `CadDocument` as a standard ASCII DXF 2013 (`AC1027`) file.
pub fn export_dxf_2013(doc: &CadDocument) -> String {
    let mut out = String::with_capacity(8192);
    // HEADER
    let _ = writeln!(out, "0\nSECTION\n2\nHEADER");
    let _ = writeln!(out, "9\n$ACADVER\n1\nAC1027");
    let _ = writeln!(out, "9\n$INSUNITS\n70\n{}", units_to_insunits(doc.units));
    let _ = writeln!(out, "0\nENDSEC");

    // TABLES (LTYPE + LAYER)
    let _ = writeln!(out, "0\nSECTION\n2\nTABLES");
    let _ = writeln!(out, "0\nTABLE\n2\nLAYER\n70\n{}", doc.layers.len());
    for l in &doc.layers {
        let aci = rgb_to_aci(l.color) as i32;
        let color_code = if l.on { aci } else { -aci };
        let flags = (if l.frozen { 1 } else { 0 }) | (if l.locked { 4 } else { 0 });
        let _ = writeln!(
            out,
            "0\nLAYER\n2\n{}\n70\n{}\n62\n{}\n6\n{}",
            l.name,
            flags,
            color_code,
            linetype_dxf_name(l.linetype)
        );
    }
    let _ = writeln!(out, "0\nENDTAB\n0\nENDSEC");

    // BLOCKS
    let _ = writeln!(out, "0\nSECTION\n2\nBLOCKS");
    for blk in &doc.blocks {
        let _ = writeln!(
            out,
            "0\nBLOCK\n8\n{}\n2\n{}\n70\n0\n10\n{:.6}\n20\n{:.6}\n30\n0.0",
            blk.default_layer, blk.name, blk.base_point.x, blk.base_point.y
        );
        for g in &blk.entities {
            write_dxf_geom(&mut out, g, &blk.default_layer);
        }
        let _ = writeln!(out, "0\nENDBLK");
    }
    let _ = writeln!(out, "0\nENDSEC");

    // ENTITIES
    let _ = writeln!(out, "0\nSECTION\n2\nENTITIES");
    let mut ents: Vec<_> = doc.entities.values().collect();
    ents.sort_by_key(|e| e.id);
    for ent in ents {
        write_dxf_geom(&mut out, &ent.geom, &ent.layer);
    }
    let _ = writeln!(out, "0\nENDSEC\n0\nEOF");
    out
}

fn write_dxf_geom(out: &mut String, geom: &EntityGeom, layer: &str) {
    match geom {
        EntityGeom::Line { start, end } => {
            let _ = writeln!(
                out,
                "0\nLINE\n8\n{layer}\n10\n{:.6}\n20\n{:.6}\n30\n0.0\n11\n{:.6}\n21\n{:.6}\n31\n0.0",
                start.x, start.y, end.x, end.y
            );
        }
        EntityGeom::Polyline {
            vertices, closed, ..
        } => {
            let _ = writeln!(
                out,
                "0\nLWPOLYLINE\n8\n{layer}\n90\n{}\n70\n{}",
                vertices.len(),
                if *closed { 1 } else { 0 }
            );
            for v in vertices {
                let _ = writeln!(out, "10\n{:.6}\n20\n{:.6}", v.x, v.y);
                if v.bulge.abs() > 1e-9 {
                    let _ = writeln!(out, "42\n{:.6}", v.bulge);
                }
            }
        }
        EntityGeom::Circle { center, radius } => {
            let _ = writeln!(
                out,
                "0\nCIRCLE\n8\n{layer}\n10\n{:.6}\n20\n{:.6}\n30\n0.0\n40\n{:.6}",
                center.x, center.y, radius
            );
        }
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => {
            let _ = writeln!(
                out,
                "0\nARC\n8\n{layer}\n10\n{:.6}\n20\n{:.6}\n30\n0.0\n40\n{:.6}\n50\n{:.6}\n51\n{:.6}",
                center.x,
                center.y,
                radius,
                start_angle.to_degrees(),
                end_angle.to_degrees()
            );
        }
        EntityGeom::Point { pos } => {
            let _ = writeln!(
                out,
                "0\nPOINT\n8\n{layer}\n10\n{:.6}\n20\n{:.6}\n30\n0.0",
                pos.x, pos.y
            );
        }
        EntityGeom::Text {
            pos,
            text,
            height,
            rotation,
        } => {
            let _ = writeln!(
                out,
                "0\nTEXT\n8\n{layer}\n10\n{:.6}\n20\n{:.6}\n30\n0.0\n40\n{:.6}\n50\n{:.6}\n1\n{}",
                pos.x,
                pos.y,
                height,
                rotation.to_degrees(),
                text.replace('\n', " ")
            );
        }
        EntityGeom::MText {
            pos,
            text,
            height,
            width,
            rotation,
            ..
        } => {
            let _ = writeln!(
                out,
                "0\nMTEXT\n8\n{layer}\n10\n{:.6}\n20\n{:.6}\n30\n0.0\n40\n{:.6}\n41\n{:.6}\n50\n{:.6}\n1\n{}",
                pos.x,
                pos.y,
                height,
                width,
                rotation.to_degrees(),
                text.replace('\n', "\\P")
            );
        }
        EntityGeom::BlockInsert {
            block_name,
            pos,
            scale,
            rotation,
            ..
        } => {
            let _ = writeln!(
                out,
                "0\nINSERT\n8\n{layer}\n2\n{block_name}\n10\n{:.6}\n20\n{:.6}\n30\n0.0\n41\n{:.6}\n42\n{:.6}\n50\n{:.6}",
                pos.x,
                pos.y,
                scale,
                scale,
                rotation.to_degrees()
            );
        }
        EntityGeom::Hatch { boundary, .. } => {
            // Export Hatch boundary as closed LWPOLYLINE for maximum cross-CAD compatibility
            if boundary.len() >= 3 {
                let _ = writeln!(
                    out,
                    "0\nLWPOLYLINE\n8\n{layer}\n90\n{}\n70\n1",
                    boundary.len()
                );
                for p in boundary {
                    let _ = writeln!(out, "10\n{:.6}\n20\n{:.6}", p.x, p.y);
                }
            }
        }
        EntityGeom::Dimension {
            p1, p2, line_pt, ..
        } => {
            let _ = writeln!(
                out,
                "0\nDIMENSION\n8\n{layer}\n10\n{:.6}\n20\n{:.6}\n13\n{:.6}\n23\n{:.6}\n14\n{:.6}\n24\n{:.6}",
                line_pt.x, line_pt.y, p1.x, p1.y, p2.x, p2.y
            );
        }
    }
}

/// Import ASCII DXF entities & layers into `CadDocument`. Returns number of imported entities.
pub fn import_dxf_2013(doc: &mut CadDocument, content: &str) -> Result<usize, String> {
    let lines: Vec<&str> = content.lines().map(|l| l.trim()).collect();
    let mut i = 0usize;
    let mut in_entities = false;
    let mut in_tables = false;
    let mut imported = 0usize;

    while i + 1 < lines.len() {
        let code = lines[i];
        let val = lines[i + 1];
        i += 2;

        if code == "0" && val == "SECTION" && i + 1 < lines.len() && lines[i] == "2" {
            let sec = lines[i + 1];
            in_entities = sec == "ENTITIES";
            in_tables = sec == "TABLES";
            i += 2;
            continue;
        }
        if code == "0" && val == "ENDSEC" {
            in_entities = false;
            in_tables = false;
            continue;
        }

        if in_tables && code == "0" && val == "LAYER" {
            let mut name = String::new();
            let mut flags = 0i32;
            let mut color_code = 7i32;
            while i + 1 < lines.len() && lines[i] != "0" {
                let c = lines[i];
                let v = lines[i + 1];
                i += 2;
                match c {
                    "2" => name = v.to_string(),
                    "70" => flags = v.parse().unwrap_or(0),
                    "62" => color_code = v.parse().unwrap_or(7),
                    _ => {}
                }
            }
            if !name.is_empty() && doc.layer(&name).is_none() {
                doc.upsert_layer(CadLayer {
                    name,
                    on: color_code >= 0,
                    frozen: (flags & 1) != 0,
                    locked: (flags & 4) != 0,
                    color: [226, 232, 240],
                    linetype: Linetype::Continuous,
                    lineweight_mm: 0.25,
                    plot: true,
                });
            }
            continue;
        }

        if !in_entities || code != "0" {
            continue;
        }

        let etype = val;
        let mut layer = "0".to_string();
        let mut x1 = 0.0;
        let mut y1 = 0.0;
        let mut x2 = 0.0;
        let mut y2 = 0.0;
        let mut r = 0.0;
        let mut a1: f64 = 0.0;
        let mut a2: f64 = 360.0;
        let mut text_val = String::new();
        let mut block_name = String::new();
        let mut scale: f64 = 1.0;
        let mut closed = false;
        let mut verts: Vec<PolyVertex> = Vec::new();
        let mut pending_x: Option<f64> = None;

        while i + 1 < lines.len() && lines[i] != "0" {
            let c = lines[i];
            let v = lines[i + 1];
            i += 2;
            match c {
                "8" => layer = v.to_string(),
                "10" => {
                    let f = v.parse::<f64>().unwrap_or(0.0);
                    if etype == "LWPOLYLINE" {
                        pending_x = Some(f);
                    } else {
                        x1 = f;
                    }
                }
                "20" => {
                    let f = v.parse::<f64>().unwrap_or(0.0);
                    if etype == "LWPOLYLINE" {
                        if let Some(px) = pending_x.take() {
                            verts.push(PolyVertex {
                                x: px,
                                y: f,
                                bulge: 0.0,
                            });
                        }
                    } else {
                        y1 = f;
                    }
                }
                "11" => x2 = v.parse().unwrap_or(0.0),
                "21" => y2 = v.parse().unwrap_or(0.0),
                "40" => r = v.parse().unwrap_or(0.0),
                "41" => scale = v.parse().unwrap_or(1.0),
                "50" => a1 = v.parse().unwrap_or(0.0),
                "51" => a2 = v.parse().unwrap_or(360.0),
                "70" => closed = (v.parse::<i32>().unwrap_or(0) & 1) != 0,
                "1" => text_val = v.replace("\\P", "\n"),
                "2" => block_name = v.to_string(),
                _ => {}
            }
        }

        let geom = match etype {
            "LINE" => Some(EntityGeom::Line {
                start: Point2::new(x1, y1),
                end: Point2::new(x2, y2),
            }),
            "LWPOLYLINE" if verts.len() >= 2 => Some(EntityGeom::Polyline {
                vertices: verts,
                closed,
                width: 0.0,
            }),
            "CIRCLE" if r > 1e-6 => Some(EntityGeom::Circle {
                center: Point2::new(x1, y1),
                radius: r,
            }),
            "ARC" if r > 1e-6 => Some(EntityGeom::Arc {
                center: Point2::new(x1, y1),
                radius: r,
                start_angle: a1.to_radians(),
                end_angle: a2.to_radians(),
            }),
            "POINT" => Some(EntityGeom::Point {
                pos: Point2::new(x1, y1),
            }),
            "TEXT" if !text_val.is_empty() => Some(EntityGeom::Text {
                pos: Point2::new(x1, y1),
                text: text_val,
                height: if r > 1e-3 { r } else { 0.35 },
                rotation: a1.to_radians(),
            }),
            "MTEXT" if !text_val.is_empty() => Some(EntityGeom::MText {
                pos: Point2::new(x1, y1),
                text: text_val,
                height: if r > 1e-3 { r } else { 0.35 },
                width: 4.0,
                rotation: a1.to_radians(),
                rtl: false,
            }),
            "INSERT" if !block_name.is_empty() => Some(EntityGeom::BlockInsert {
                block_name,
                pos: Point2::new(x1, y1),
                scale: scale.abs().max(0.01),
                rotation: a1.to_radians(),
                attribute_tag: None,
            }),
            _ => None,
        };

        if let Some(g) = geom {
            if doc.layer(&layer).is_none() {
                doc.upsert_layer(CadLayer {
                    name: layer.clone(),
                    on: true,
                    frozen: false,
                    locked: false,
                    color: [226, 232, 240],
                    linetype: Linetype::Continuous,
                    lineweight_mm: 0.25,
                    plot: true,
                });
            }
            if doc.add_entity(g, Some(layer)).is_ok() {
                imported += 1;
            }
        }
    }

    Ok(imported)
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Export vector SVG (either Model Space or a Paper Space Layout with Title Block) for crisp SVG / Print-to-PDF output.
pub fn export_svg(doc: &CadDocument, layout_name: Option<&str>) -> String {
    let ext = doc.extents().unwrap_or(crate::geom::BBox {
        min_x: -10.0,
        min_y: -10.0,
        max_x: 10.0,
        max_y: 10.0,
    });
    let pad = ((ext.max_x - ext.min_x).max(ext.max_y - ext.min_y) * 0.08).max(1.0);
    let min_x = ext.min_x - pad;
    let max_x = ext.max_x + pad;
    let min_y = ext.min_y - pad;
    let max_y = ext.max_y + pad;
    let w = (max_x - min_x).max(1.0);
    let h = (max_y - min_y).max(1.0);

    let is_paper = layout_name.is_some();
    let bg = if is_paper { "#ffffff" } else { "#141821" };
    let default_stroke = if is_paper { "#111827" } else { "#e6edf5" };

    let mut out = String::with_capacity(8192);
    let _ = writeln!(
        out,
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"{min_x:.3} {:.3} {w:.3} {h:.3}\" width=\"1200\" height=\"800\" style=\"background:{bg};font-family:'Exo 2','Vazirmatn',sans-serif\">",
        -max_y
    );

    // Subtle Paper Space border & title block if layout requested
    if let Some(lname) = layout_name {
        let tb = doc
            .layouts
            .iter()
            .find(|l| l.name == lname)
            .map(|l| &l.title_block);
        let title = tb
            .map(|t| t.drawing.as_str())
            .unwrap_or("Nodera Technical Drawing");
        let proj = tb.map(|t| t.project.as_str()).unwrap_or("Nodera CAD");
        let scale = tb.map(|t| t.scale_label.as_str()).unwrap_or("1:100");
        let _ = writeln!(
            out,
            "<rect x=\"{:.3}\" y=\"{:.3}\" width=\"{:.3}\" height=\"{:.3}\" fill=\"none\" stroke=\"#111827\" stroke-width=\"{:.4}\"/>",
            min_x + pad * 0.25,
            -max_y + pad * 0.25,
            w - pad * 0.5,
            h - pad * 0.5,
            (w * 0.0025).max(0.02)
        );
        let fs = (w * 0.018).max(0.25);
        let _ = writeln!(
            out,
            "<text x=\"{:.3}\" y=\"{:.3}\" font-size=\"{fs:.3}\" fill=\"#111827\" font-weight=\"700\">{} — {} ({})</text>",
            min_x + pad * 0.45,
            -min_y - pad * 0.4,
            xml_escape(proj),
            xml_escape(title),
            xml_escape(scale)
        );
    }

    let sw_base = (w * 0.002).max(0.015);
    for ent in doc.entities.values() {
        if !doc.is_layer_visible(&ent.layer) {
            continue;
        }
        let stroke = if is_paper {
            default_stroke.to_string()
        } else {
            match ent.color {
                ColorRef::Rgb { r, g, b } => format!("rgb({r},{g},{b})"),
                _ => doc
                    .layer(&ent.layer)
                    .map(|l| format!("rgb({},{},{})", l.color[0], l.color[1], l.color[2]))
                    .unwrap_or_else(|| default_stroke.to_string()),
            }
        };
        let sw = sw_base * (ent.lineweight_mm.unwrap_or(0.25) / 0.25).clamp(0.5, 3.0);
        render_svg_geom(&mut out, doc, &ent.geom, &stroke, sw);
    }

    let _ = writeln!(out, "</svg>");
    out
}

/// Export a clean transparent vector SVG of geometric drawing entities only:
/// NO background fill, NO border frame, NO title block, and NO annotations (Dimensions/Text/MText).
/// Used for transparent PNG screenshot export into Map/Network layers and 2D plan import into 3D.
pub fn export_clean_plan_svg(doc: &CadDocument) -> String {
    let mut ext: Option<crate::geom::BBox> = None;
    let mut geom_ents = Vec::new();
    for ent in doc.entities.values() {
        if !doc.is_layer_visible(&ent.layer) {
            continue;
        }
        if matches!(
            ent.geom,
            EntityGeom::Dimension { .. } | EntityGeom::Text { .. } | EntityGeom::MText { .. }
        ) {
            continue;
        }
        let b = ent.geom.bbox();
        ext = Some(match ext {
            Some(prev) => prev.union(&b),
            None => b,
        });
        geom_ents.push(ent);
    }

    let ext = ext.unwrap_or(crate::geom::BBox {
        min_x: -10.0,
        min_y: -10.0,
        max_x: 10.0,
        max_y: 10.0,
    });
    let pad = ((ext.max_x - ext.min_x).max(ext.max_y - ext.min_y) * 0.04).max(0.25);
    let min_x = ext.min_x - pad;
    let max_x = ext.max_x + pad;
    let min_y = ext.min_y - pad;
    let max_y = ext.max_y + pad;
    let w = (max_x - min_x).max(0.5);
    let h = (max_y - min_y).max(0.5);

    let mut out = String::with_capacity(8192);
    let _ = writeln!(
        out,
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"{min_x:.4} {:.4} {w:.4} {h:.4}\" width=\"1600\" height=\"{:.0}\">",
        -max_y,
        (1600.0 * h / w).clamp(240.0, 2400.0)
    );

    let sw_base = (w * 0.0024).max(0.015);
    for ent in geom_ents {
        let stroke = "#111827";
        let sw = sw_base * (ent.lineweight_mm.unwrap_or(0.25) / 0.25).clamp(0.6, 3.0);
        render_svg_geom(&mut out, doc, &ent.geom, stroke, sw);
    }

    let _ = writeln!(out, "</svg>");
    out
}

fn render_svg_geom(out: &mut String, doc: &CadDocument, geom: &EntityGeom, stroke: &str, sw: f64) {
    match geom {
        EntityGeom::Line { start, end } => {
            let _ = writeln!(
                out,
                "<line x1=\"{:.4}\" y1=\"{:.4}\" x2=\"{:.4}\" y2=\"{:.4}\" stroke=\"{stroke}\" stroke-width=\"{sw:.4}\"/>",
                start.x, -start.y, end.x, -end.y
            );
        }
        EntityGeom::Polyline {
            vertices, closed, ..
        } if vertices.len() >= 2 => {
            let pts: String = vertices
                .iter()
                .map(|v| format!("{:.4},{:.4}", v.x, -v.y))
                .collect::<Vec<_>>()
                .join(" ");
            let tag = if *closed { "polygon" } else { "polyline" };
            let _ = writeln!(
                out,
                "<{tag} points=\"{pts}\" fill=\"none\" stroke=\"{stroke}\" stroke-width=\"{sw:.4}\"/>"
            );
        }
        EntityGeom::Circle { center, radius } => {
            let _ = writeln!(
                out,
                "<circle cx=\"{:.4}\" cy=\"{:.4}\" r=\"{:.4}\" fill=\"none\" stroke=\"{stroke}\" stroke-width=\"{sw:.4}\"/>",
                center.x, -center.y, radius
            );
        }
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => {
            let sx = center.x + radius * start_angle.cos();
            let sy = -(center.y + radius * start_angle.sin());
            let ex = center.x + radius * end_angle.cos();
            let ey = -(center.y + radius * end_angle.sin());
            let span = crate::geom::norm_angle(end_angle - start_angle);
            let large = if span > std::f64::consts::PI { 1 } else { 0 };
            let _ = writeln!(
                out,
                "<path d=\"M {sx:.4} {sy:.4} A {radius:.4} {radius:.4} 0 {large} 0 {ex:.4} {ey:.4}\" fill=\"none\" stroke=\"{stroke}\" stroke-width=\"{sw:.4}\"/>"
            );
        }
        EntityGeom::Text {
            pos, text, height, ..
        }
        | EntityGeom::MText {
            pos, text, height, ..
        } => {
            let _ = writeln!(
                out,
                "<text x=\"{:.4}\" y=\"{:.4}\" font-size=\"{:.4}\" fill=\"{stroke}\">{}</text>",
                pos.x,
                -pos.y,
                height.max(0.15),
                xml_escape(text)
            );
        }
        EntityGeom::Hatch {
            boundary, pattern, ..
        } if boundary.len() >= 3 => {
            let pts: String = boundary
                .iter()
                .map(|p| format!("{:.4},{:.4}", p.x, -p.y))
                .collect::<Vec<_>>()
                .join(" ");
            let fill_op = match pattern {
                HatchPattern::Solid => 0.35,
                _ => 0.14,
            };
            let _ = writeln!(
                out,
                "<polygon points=\"{pts}\" fill=\"{stroke}\" fill-opacity=\"{fill_op}\" stroke=\"{stroke}\" stroke-width=\"{sw:.4}\"/>"
            );
        }
        EntityGeom::BlockInsert {
            block_name,
            pos,
            scale,
            rotation,
            ..
        } => {
            if let Some(blk) = doc.blocks.iter().find(|b| b.name == *block_name) {
                for g in &blk.entities {
                    let transformed = transform_block_geom(g, *pos, *scale, *rotation);
                    render_svg_geom(out, doc, &transformed, stroke, sw);
                }
            }
        }
        EntityGeom::Dimension {
            dim_kind,
            p1,
            p2,
            line_pt,
            ..
        } => {
            let dist = p1.dist(*p2);
            let label = match dim_kind {
                DimKind::Radius => format!("R{dist:.2}"),
                DimKind::Diameter => format!("Ø{:.2}", dist * 2.0),
                _ => format!("{dist:.2}"),
            };
            let _ = writeln!(
                out,
                "<line x1=\"{:.4}\" y1=\"{:.4}\" x2=\"{:.4}\" y2=\"{:.4}\" stroke=\"{stroke}\" stroke-width=\"{:.4}\"/>",
                p1.x, -p1.y, p2.x, -p2.y, sw * 0.8
            );
            let _ = writeln!(
                out,
                "<text x=\"{:.4}\" y=\"{:.4}\" font-size=\"{:.4}\" fill=\"{stroke}\">{label}</text>",
                line_pt.x,
                -line_pt.y,
                doc.dim_style.text_height.max(0.2)
            );
        }
        _ => {}
    }
}

pub(crate) fn transform_block_geom(
    geom: &EntityGeom,
    pos: Point2,
    scale: f64,
    rotation: f64,
) -> EntityGeom {
    let xform = |p: Point2| {
        let s = scale_point(p, Point2::ZERO, scale);
        let r = rotate_point(s, Point2::ZERO, rotation);
        Point2::new(r.x + pos.x, r.y + pos.y)
    };
    match geom {
        EntityGeom::Line { start, end } => EntityGeom::Line {
            start: xform(*start),
            end: xform(*end),
        },
        EntityGeom::Polyline {
            vertices,
            closed,
            width,
        } => EntityGeom::Polyline {
            vertices: vertices
                .iter()
                .map(|v| {
                    let p = xform(Point2::new(v.x, v.y));
                    PolyVertex {
                        x: p.x,
                        y: p.y,
                        bulge: v.bulge,
                    }
                })
                .collect(),
            closed: *closed,
            width: *width * scale,
        },
        EntityGeom::Circle { center, radius } => EntityGeom::Circle {
            center: xform(*center),
            radius: *radius * scale,
        },
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => EntityGeom::Arc {
            center: xform(*center),
            radius: *radius * scale,
            start_angle: start_angle + rotation,
            end_angle: end_angle + rotation,
        },
        other => other.clone(),
    }
}
