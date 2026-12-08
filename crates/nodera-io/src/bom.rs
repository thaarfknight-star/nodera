//! Automatic Bill of Materials (BOM) extraction and CSV + native Excel (.xlsx) export.

use std::collections::BTreeMap;
use std::fs::File;
use std::io::Write;
use std::path::Path;

use nodera_core::{find_stencil, Document};
use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BomRow {
    pub equipment_type: String,
    pub model: String,
    pub brand: String,
    pub quantity: usize,
    pub total_watts: u32,
    pub total_rack_u: u32,
    pub locations: String,
}

/// Aggregate all shapes/equipment across all pages of `doc` into a grouped BOM table.
pub fn build_bom(doc: &Document) -> Vec<BomRow> {
    struct Acc {
        qty: usize,
        watts: u32,
        rack_u: u32,
        locs: Vec<String>,
    }

    let mut groups: BTreeMap<(String, String, String), Acc> = BTreeMap::new();
    for page in &doc.pages {
        for s in &page.shapes {
            let eq_type = s
                .stencil_id
                .as_deref()
                .and_then(find_stencil)
                .map(|st| format!("{} ({})", st.name_en, st.name_fa))
                .unwrap_or_else(|| {
                    if s.text.trim().is_empty() {
                        format!("{:?}", s.kind)
                    } else {
                        s.text.lines().next().unwrap_or("Shape").to_string()
                    }
                });
            let key = (eq_type, s.meta.model.clone(), s.meta.brand.clone());
            let acc = groups.entry(key).or_insert(Acc {
                qty: 0,
                watts: 0,
                rack_u: 0,
                locs: Vec::new(),
            });
            acc.qty += 1;
            acc.watts += s.meta.power_watts.unwrap_or(0) as u32;
            if !s
                .stencil_id
                .as_deref()
                .is_some_and(|id| id.starts_with("rack_"))
            {
                acc.rack_u += s.meta.rack_u_height.unwrap_or(0) as u32;
            }
            if !s.meta.location.trim().is_empty() && !acc.locs.contains(&s.meta.location) {
                acc.locs.push(s.meta.location.clone());
            }
        }
    }

    // Real-scale automatic cable length BOM aggregation (uses CAD/FloorPlan pixels_per_meter)
    let mut cable_meters: BTreeMap<String, (f64, usize)> = BTreeMap::new();
    for page in &doc.pages {
        let ppm = page
            .floor_plan
            .as_ref()
            .map(|fp| fp.pixels_per_meter.max(1.0) as f64)
            .unwrap_or(40.0);
        for conn in &page.connectors {
            if !conn.enabled {
                continue;
            }
            let label = format!("{:?}", conn.cable_type);
            if label.to_lowercase().contains("wireless") || label.to_lowercase().contains("wifi") {
                continue;
            }
            let meters = if let Some(explicit) = conn.length_meters {
                explicit.max(0.0) as f64
            } else {
                let mut pts: Vec<(f64, f64)> = Vec::new();
                if let Some(a) = page.shapes.iter().find(|s| s.id == conn.from.shape_id) {
                    pts.push((
                        (a.rect.x + a.rect.w * 0.5) as f64,
                        (a.rect.y + a.rect.h * 0.5) as f64,
                    ));
                }
                for mp in &conn.manual_points {
                    pts.push((mp.x as f64, mp.y as f64));
                }
                if let Some(b) = page.shapes.iter().find(|s| s.id == conn.to.shape_id) {
                    pts.push((
                        (b.rect.x + b.rect.w * 0.5) as f64,
                        (b.rect.y + b.rect.h * 0.5) as f64,
                    ));
                }
                let px_len: f64 = pts
                    .windows(2)
                    .map(|w| (w[1].0 - w[0].0).hypot(w[1].1 - w[0].1))
                    .sum();
                px_len / ppm
            };
            if meters > 0.05 {
                let entry = cable_meters.entry(label).or_insert((0.0, 0));
                entry.0 += meters;
                entry.1 += 1;
            }
        }
    }

    let mut rows: Vec<BomRow> = groups
        .into_iter()
        .map(|((equipment_type, model, brand), acc)| BomRow {
            equipment_type,
            model,
            brand,
            quantity: acc.qty,
            total_watts: acc.watts,
            total_rack_u: acc.rack_u,
            locations: acc.locs.join("; "),
        })
        .collect();

    for (cable_name, (meters, runs)) in cable_meters {
        rows.push(BomRow {
            equipment_type: format!("Cable: {cable_name} (کابل)"),
            model: format!("{meters:.1} m ({runs} runs)"),
            brand: "Auto-Measured (CAD Scale)".into(),
            quantity: meters.ceil().max(1.0) as usize,
            total_watts: 0,
            total_rack_u: 0,
            locations: format!("Total {meters:.1} m"),
        });
    }

    rows
}

fn csv_escape(s: &str) -> String {
    if s.contains(',') || s.contains('"') || s.contains('\n') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

/// Export BOM to UTF-8 CSV (with UTF-8 BOM prefix so Excel renders Persian cleanly).
pub fn export_bom_csv(path: &Path, doc: &Document) -> Result<usize, String> {
    let rows = build_bom(doc);
    let mut out =
        String::from("\u{feff}Equipment,Model,Brand,Quantity,Total Watts,Rack U,Locations\n");
    for r in &rows {
        out.push_str(&format!(
            "{},{},{},{},{},{},{}\n",
            csv_escape(&r.equipment_type),
            csv_escape(&r.model),
            csv_escape(&r.brand),
            r.quantity,
            r.total_watts,
            r.total_rack_u,
            csv_escape(&r.locations),
        ));
    }
    std::fs::write(path, out.as_bytes()).map_err(|e| format!("write csv: {e}"))?;
    Ok(rows.len())
}

fn xml_esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Export BOM to a clean-room native Excel `.xlsx` workbook (zero heavy xlsx crates).
pub fn export_bom_xlsx(path: &Path, doc: &Document) -> Result<usize, String> {
    let rows = build_bom(doc);
    let file = File::create(path).map_err(|e| format!("create xlsx: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut sheet_rows = String::new();
    let headers = [
        "Equipment",
        "Model",
        "Brand",
        "Quantity",
        "Total Watts",
        "Rack U",
        "Locations",
    ];
    sheet_rows.push_str("<row r=\"1\">");
    for (ci, h) in headers.iter().enumerate() {
        let col = (b'A' + ci as u8) as char;
        sheet_rows.push_str(&format!(
            "<c r=\"{col}1\" t=\"inlineStr\"><is><t>{}</t></is></c>",
            xml_esc(h)
        ));
    }
    sheet_rows.push_str("</row>");

    for (ri, r) in rows.iter().enumerate() {
        let row_num = ri + 2;
        sheet_rows.push_str(&format!("<row r=\"{row_num}\">"));
        sheet_rows.push_str(&format!(
            "<c r=\"A{row_num}\" t=\"inlineStr\"><is><t>{}</t></is></c>",
            xml_esc(&r.equipment_type)
        ));
        sheet_rows.push_str(&format!(
            "<c r=\"B{row_num}\" t=\"inlineStr\"><is><t>{}</t></is></c>",
            xml_esc(&r.model)
        ));
        sheet_rows.push_str(&format!(
            "<c r=\"C{row_num}\" t=\"inlineStr\"><is><t>{}</t></is></c>",
            xml_esc(&r.brand)
        ));
        sheet_rows.push_str(&format!("<c r=\"D{row_num}\"><v>{}</v></c>", r.quantity));
        sheet_rows.push_str(&format!("<c r=\"E{row_num}\"><v>{}</v></c>", r.total_watts));
        sheet_rows.push_str(&format!(
            "<c r=\"F{row_num}\"><v>{}</v></c>",
            r.total_rack_u
        ));
        sheet_rows.push_str(&format!(
            "<c r=\"G{row_num}\" t=\"inlineStr\"><is><t>{}</t></is></c>",
            xml_esc(&r.locations)
        ));
        sheet_rows.push_str("</row>");
    }

    let entries: &[(&str, String)] = &[
        (
            "[Content_Types].xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>"#
                .into(),
        ),
        (
            "_rels/.rels",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"#
                .into(),
        ),
        (
            "xl/workbook.xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="BOM" sheetId="1" r:id="rId1"/></sheets>
</workbook>"#
                .into(),
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>"#
                .into(),
        ),
        (
            "xl/worksheets/sheet1.xml",
            format!(
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{sheet_rows}</sheetData></worksheet>"#
            ),
        ),
    ];

    for (name, body) in entries {
        zip.start_file(*name, opts)
            .map_err(|e| format!("start {name}: {e}"))?;
        zip.write_all(body.as_bytes())
            .map_err(|e| format!("write {name}: {e}"))?;
    }
    zip.finish().map_err(|e| format!("finish xlsx: {e}"))?;
    Ok(rows.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use nodera_core::{Rect, Shape, ShapeKind};

    #[test]
    fn bom_aggregates_equipment_and_exports_csv_and_xlsx() {
        let mut doc = Document::default();
        for i in 1..=3 {
            let mut s = Shape::new_basic(i, ShapeKind::Stencil, Rect::new(0.0, 0.0, 72.0, 44.0), 1);
            s.stencil_id = Some("cam_bullet".into());
            s.meta.power_watts = Some(12);
            s.meta.brand = "Hikvision".into();
            doc.active_page_mut().shapes.push(s);
        }
        let rows = build_bom(&doc);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].quantity, 3);
        assert_eq!(rows[0].total_watts, 36);

        let csv_p = std::env::temp_dir().join("nodera_bom_test.csv");
        let xlsx_p = std::env::temp_dir().join("nodera_bom_test.xlsx");
        assert_eq!(export_bom_csv(&csv_p, &doc).unwrap(), 1);
        assert_eq!(export_bom_xlsx(&xlsx_p, &doc).unwrap(), 1);
        assert!(xlsx_p.metadata().unwrap().len() > 200);
        let _ = std::fs::remove_file(&csv_p);
        let _ = std::fs::remove_file(&xlsx_p);
    }
}
