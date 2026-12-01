//! Diagram exporters: SVG (vector), PNG (`tiny-skia`), and clean-room vector PDF 1.4,
//! each supporting Light, Dark, or Transparent background plus optional Nodera watermark.

use std::path::Path;

use nodera_core::{find_stencil, format_connector_label, route_connector, Document, Page};
use serde::{Deserialize, Serialize};
use tiny_skia::{Color, FillRule, Paint, PathBuilder, Pixmap, Stroke, Transform};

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

fn page_bounds(page: &Page, pad: f32) -> (f32, f32, f32, f32) {
    if page.shapes.is_empty() {
        return (0.0, 0.0, 800.0, 500.0);
    }
    let mut min_x = f32::MAX;
    let mut min_y = f32::MAX;
    let mut max_x = f32::MIN;
    let mut max_y = f32::MIN;
    for s in &page.shapes {
        min_x = min_x.min(s.rect.x);
        min_y = min_y.min(s.rect.y);
        max_x = max_x.max(s.rect.right());
        max_y = max_y.max(s.rect.bottom());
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

/// Export active page to a crisp standalone vector SVG file.
pub fn export_svg(path: &Path, doc: &Document, opts: &ExportOptions) -> Result<(), String> {
    let page = doc.active_page();
    let (ox, oy, w, h) = page_bounds(page, opts.padding);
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

    // FOV cones
    for s in &page.shapes {
        if let Some(fov) = &s.fov {
            if fov.enabled {
                let cx = s.rect.center().x - ox;
                let cy = s.rect.center().y - oy;
                let r = (fov.range_meters * 12.0).clamp(24.0, 500.0);
                let half = (fov.angle_deg * 0.5).to_radians();
                let hd = fov.heading_deg.to_radians();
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

    // Smart Connectors
    for conn in &page.connectors {
        let pts = route_connector(conn, page, find_stencil);
        if pts.len() >= 2 {
            let pstr: String = pts
                .iter()
                .map(|p| format!("{:.1},{:.1}", p.x - ox, p.y - oy))
                .collect::<Vec<_>>()
                .join(" ");
            body.push_str(&format!(
                "<polyline points=\"{pstr}\" fill=\"none\" stroke=\"{}\" stroke-width=\"{:.1}\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n",
                rgba_css(conn.color),
                conn.width
            ));
            let mid = pts[pts.len() / 2];
            let lbl = format_connector_label(conn);
            if !lbl.is_empty() {
                body.push_str(&format!(
                    "<text x=\"{:.1}\" y=\"{:.1}\" text-anchor=\"middle\" fill=\"#98A2B8\" font-family=\"Vazirmatn, Exo 2, sans-serif\" font-size=\"11\">{}</text>\n",
                    mid.x - ox,
                    mid.y - oy - 8.0,
                    xml_esc(&lbl)
                ));
            }
        }
    }

    // Shapes
    let text_col = if opts.background == ExportBackground::Light {
        "#050609"
    } else {
        "#F4F7FB"
    };
    for s in &page.shapes {
        let x = s.rect.x - ox;
        let y = s.rect.y - oy;
        body.push_str(&format!(
            "<rect x=\"{x:.1}\" y=\"{y:.1}\" width=\"{:.1}\" height=\"{:.1}\" rx=\"{:.1}\" fill=\"{}\" stroke=\"{}\" stroke-width=\"{:.1}\"/>\n",
            s.rect.w,
            s.rect.h,
            s.style.corner_radius,
            rgba_css(s.style.fill),
            rgba_css(s.style.stroke),
            s.style.stroke_width
        ));
        if !s.text.trim().is_empty() {
            body.push_str(&format!(
                "<text x=\"{:.1}\" y=\"{:.1}\" text-anchor=\"middle\" dominant-baseline=\"middle\" fill=\"{text_col}\" font-family=\"Vazirmatn, Exo 2, sans-serif\" font-size=\"{:.1}\">{}</text>\n",
                x + s.rect.w * 0.5,
                y + s.rect.h * 0.5,
                s.style.font_size,
                xml_esc(s.text.lines().next().unwrap_or(""))
            ));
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

/// Export active page to a crisp RGBA PNG using `tiny-skia`.
pub fn export_png(path: &Path, doc: &Document, opts: &ExportOptions) -> Result<(), String> {
    let page = doc.active_page();
    let (ox, oy, w, h) = page_bounds(page, opts.padding);
    let pw = (w.ceil() as u32).clamp(64, 4096);
    let ph = (h.ceil() as u32).clamp(64, 4096);
    let mut pixmap = Pixmap::new(pw, ph).ok_or_else(|| "alloc pixmap failed".to_string())?;

    match opts.background {
        ExportBackground::Dark => pixmap.fill(Color::from_rgba8(5, 6, 9, 255)),
        ExportBackground::Light => pixmap.fill(Color::from_rgba8(244, 247, 251, 255)),
        ExportBackground::Transparent => pixmap.fill(Color::TRANSPARENT),
    }

    // Connectors
    for conn in &page.connectors {
        let pts = route_connector(conn, page, find_stencil);
        if pts.len() >= 2 {
            let mut pb = PathBuilder::new();
            pb.move_to(pts[0].x - ox, pts[0].y - oy);
            for p in &pts[1..] {
                pb.line_to(p.x - ox, p.y - oy);
            }
            if let Some(sk_path) = pb.finish() {
                let mut paint = Paint::default();
                paint.set_color_rgba8(conn.color[0], conn.color[1], conn.color[2], conn.color[3]);
                paint.anti_alias = true;
                let stroke = Stroke {
                    width: conn.width.max(1.5),
                    ..Default::default()
                };
                pixmap.stroke_path(&sk_path, &paint, &stroke, Transform::identity(), None);
            }
        }
    }

    // Shapes
    for s in &page.shapes {
        if let Some(rect) =
            tiny_skia::Rect::from_xywh(s.rect.x - ox, s.rect.y - oy, s.rect.w, s.rect.h)
        {
            let sk_path = PathBuilder::from_rect(rect);
            let mut fill_p = Paint::default();
            fill_p.set_color_rgba8(
                s.style.fill[0],
                s.style.fill[1],
                s.style.fill[2],
                s.style.fill[3],
            );
            fill_p.anti_alias = true;
            pixmap.fill_path(
                &sk_path,
                &fill_p,
                FillRule::Winding,
                Transform::identity(),
                None,
            );

            let mut stroke_p = Paint::default();
            stroke_p.set_color_rgba8(
                s.style.stroke[0],
                s.style.stroke[1],
                s.style.stroke[2],
                s.style.stroke[3],
            );
            stroke_p.anti_alias = true;
            let stroke = Stroke {
                width: s.style.stroke_width.max(1.2),
                ..Default::default()
            };
            pixmap.stroke_path(&sk_path, &stroke_p, &stroke, Transform::identity(), None);
        }
    }

    pixmap.save_png(path).map_err(|e| format!("save png: {e}"))
}

/// Export active page to a clean, zero-dependency vector PDF 1.4 document.
pub fn export_pdf(path: &Path, doc: &Document, opts: &ExportOptions) -> Result<(), String> {
    let page = doc.active_page();
    let (ox, oy, w, h) = page_bounds(page, opts.padding);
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

    // Connectors
    for conn in &page.connectors {
        let pts = route_connector(conn, page, find_stencil);
        if pts.len() >= 2 {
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
            stream.push_str("S\n");
        }
    }

    // Shapes
    for s in &page.shapes {
        let x = s.rect.x - ox;
        let y = h - (s.rect.y - oy) - s.rect.h;
        stream.push_str(&format!(
            "{:.3} {:.3} {:.3} rg {:.3} {:.3} {:.3} RG {:.2} w {x:.1} {y:.1} {:.1} {:.1} re B\n",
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
    fn exports_svg_png_and_pdf_cleanly() {
        let mut doc = Document::default();
        let mut s = Shape::new_basic(
            1,
            ShapeKind::RoundedRect,
            Rect::new(40.0, 40.0, 180.0, 80.0),
            1,
        );
        s.text = "Core Switch".into();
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

        assert!(std::fs::read_to_string(&svg_p).unwrap().contains("<svg"));
        assert!(png_p.metadata().unwrap().len() > 100);
        assert!(std::fs::read(&pdf_p).unwrap().starts_with(b"%PDF-1.4"));

        let _ = std::fs::remove_file(&svg_p);
        let _ = std::fs::remove_file(&png_p);
        let _ = std::fs::remove_file(&pdf_p);
    }
}
