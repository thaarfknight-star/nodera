//! Clean-room MS-VSDX (Open Packaging Conventions ZIP + XML) reader & writer.
//!
//! Implemented strictly from the public MS-VSDX & ISO/IEC 29500 OPC specifications
//! using `zip` and streaming `quick-xml` (never loading unnecessary archive parts).
//! Supports multi-page documents, shape geometry (`PinX`, `PinY`, `Width`, `Height`
//! converted at 96 px/inch), shape text, and 1D connectors (`Connect` elements).

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use nodera_core::{
    CableType, Connector, ConnectorEndpoint, ConnectorKind, Document, LinkMedia, Page, Rect, Shape,
    ShapeId, ShapeKind,
};
use quick_xml::events::Event;
use quick_xml::Reader;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const PX_PER_INCH: f32 = 96.0;
const PAGE_HEIGHT_IN: f32 = 11.0;

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Write a `Document` into a standards-compliant `.vsdx` OPC package.
pub fn export_vsdx(path: &Path, doc: &Document) -> Result<(), String> {
    let file = File::create(path).map_err(|e| format!("create vsdx: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    // 1. [Content_Types].xml
    let mut page_overrides = String::new();
    for idx in 0..doc.pages.len() {
        let n = idx + 1;
        page_overrides.push_str(&format!(
            r#"  <Override PartName="/visio/pages/page{n}.xml" ContentType="application/vnd.ms-visio.page+xml"/>"#
        ));
        page_overrides.push('\n');
    }
    let content_types = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/>
  <Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/>
{page_overrides}</Types>
"#
    );
    write_entry(
        &mut zip,
        "[Content_Types].xml",
        content_types.as_bytes(),
        opts,
    )?;

    // 2. _rels/.rels
    let root_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/document" Target="visio/document.xml"/>
</Relationships>
"#;
    write_entry(&mut zip, "_rels/.rels", root_rels.as_bytes(), opts)?;

    // 3. visio/_rels/document.xml.rels
    let doc_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/pages" Target="pages/pages.xml"/>
</Relationships>
"#;
    write_entry(
        &mut zip,
        "visio/_rels/document.xml.rels",
        doc_rels.as_bytes(),
        opts,
    )?;

    // 4. visio/document.xml
    let doc_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<VisioDocument xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <DocumentSettings/>
</VisioDocument>
"#;
    write_entry(&mut zip, "visio/document.xml", doc_xml.as_bytes(), opts)?;

    // 5. visio/pages/pages.xml & visio/pages/_rels/pages.xml.rels
    let mut pages_entries = String::new();
    let mut pages_rels = String::new();
    for (idx, page) in doc.pages.iter().enumerate() {
        let n = idx + 1;
        pages_entries.push_str(&format!(
            r#"  <Page ID="{n}" Name="{}" NameU="Page-{n}"><Rel r:id="rId{n}"/></Page>"#,
            xml_escape(&page.name)
        ));
        pages_entries.push('\n');
        pages_rels.push_str(&format!(
            r#"  <Relationship Id="rId{n}" Type="http://schemas.microsoft.com/visio/2010/relationships/page" Target="page{n}.xml"/>"#
        ));
        pages_rels.push('\n');
    }
    let pages_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Pages xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
{pages_entries}</Pages>
"#
    );
    write_entry(
        &mut zip,
        "visio/pages/pages.xml",
        pages_xml.as_bytes(),
        opts,
    )?;

    let pages_rels_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
{pages_rels}</Relationships>
"#
    );
    write_entry(
        &mut zip,
        "visio/pages/_rels/pages.xml.rels",
        pages_rels_xml.as_bytes(),
        opts,
    )?;

    // 6. Individual page XML files
    for (idx, page) in doc.pages.iter().enumerate() {
        let n = idx + 1;
        let page_xml = serialize_page_xml(page);
        write_entry(
            &mut zip,
            &format!("visio/pages/page{n}.xml"),
            page_xml.as_bytes(),
            opts,
        )?;
    }

    zip.finish().map_err(|e| format!("finish vsdx: {e}"))?;
    Ok(())
}

fn serialize_page_xml(page: &Page) -> String {
    let mut shapes_xml = String::new();
    let mut connects_xml = String::new();

    for shape in &page.shapes {
        let pin_x = (shape.rect.x + shape.rect.w * 0.5) / PX_PER_INCH;
        let pin_y = PAGE_HEIGHT_IN - (shape.rect.y + shape.rect.h * 0.5) / PX_PER_INCH;
        let w = (shape.rect.w / PX_PER_INCH).max(0.2);
        let h = (shape.rect.h / PX_PER_INCH).max(0.2);
        let name = shape.stencil_id.as_deref().unwrap_or("Shape");
        shapes_xml.push_str(&format!(
            r#"    <Shape ID="{id}" NameU="{name}" Type="Shape">
      <Cell N="PinX" V="{pin_x:.4}"/>
      <Cell N="PinY" V="{pin_y:.4}"/>
      <Cell N="Width" V="{w:.4}"/>
      <Cell N="Height" V="{h:.4}"/>
      <Text>{text}</Text>
    </Shape>
"#,
            id = shape.id,
            name = xml_escape(name),
            text = xml_escape(&shape.text)
        ));
    }

    for conn in &page.connectors {
        let label = if conn.label.is_empty() {
            conn.speed_label.as_str()
        } else {
            conn.label.as_str()
        };
        shapes_xml.push_str(&format!(
            r#"    <Shape ID="{id}" NameU="Dynamic connector" Type="Shape">
      <Cell N="BeginX" V="0"/>
      <Cell N="BeginY" V="0"/>
      <Cell N="EndX" V="1"/>
      <Cell N="EndY" V="1"/>
      <Text>{text}</Text>
    </Shape>
"#,
            id = conn.id,
            text = xml_escape(label)
        ));
        connects_xml.push_str(&format!(
            r#"    <Connect FromSheet="{cid}" FromCell="BeginX" ToSheet="{from_id}"/>
    <Connect FromSheet="{cid}" FromCell="EndX" ToSheet="{to_id}"/>
"#,
            cid = conn.id,
            from_id = conn.from.shape_id,
            to_id = conn.to.shape_id
        ));
    }

    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<PageContents xmlns="http://schemas.microsoft.com/office/visio/2012/main">
  <Shapes>
{shapes_xml}  </Shapes>
  <Connects>
{connects_xml}  </Connects>
</PageContents>
"#
    )
}

fn write_entry(
    zip: &mut ZipWriter<File>,
    name: &str,
    data: &[u8],
    opts: SimpleFileOptions,
) -> Result<(), String> {
    zip.start_file(name, opts)
        .map_err(|e| format!("start {name}: {e}"))?;
    zip.write_all(data)
        .map_err(|e| format!("write {name}: {e}"))
}

/// Read a `.vsdx` archive using streaming `quick-xml`, importing pages, shapes,
/// text, and connectors into a Nodera `Document`.
pub fn import_vsdx(path: &Path) -> Result<Document, String> {
    let file = File::open(path).map_err(|e| format!("open vsdx: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("zip open: {e}"))?;

    // Discover page filenames in visio/pages/page*.xml
    let mut page_names: Vec<String> = (0..archive.len())
        .filter_map(|i| {
            let name = archive.by_index(i).ok()?.name().to_string();
            if name.starts_with("visio/pages/page")
                && name.ends_with(".xml")
                && name != "visio/pages/pages.xml"
            {
                Some(name)
            } else {
                None
            }
        })
        .collect();
    page_names.sort();

    if page_names.is_empty() {
        return Err("No Visio pages found inside .vsdx archive".to_string());
    }

    let mut doc = Document {
        title: path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Imported VSDX")
            .to_string(),
        pages: Vec::new(),
        active_page_index: 0,
        ..Document::default()
    };

    let mut max_id: u64 = 10;
    for (idx, entry_name) in page_names.iter().enumerate() {
        let mut xml = String::new();
        archive
            .by_name(entry_name)
            .map_err(|e| format!("read {entry_name}: {e}"))?
            .read_to_string(&mut xml)
            .map_err(|e| format!("utf8 {entry_name}: {e}"))?;
        let page = parse_page_xml(
            &xml,
            (idx + 1) as u64,
            &format!("Page {}", idx + 1),
            &mut max_id,
        )?;
        doc.pages.push(page);
    }
    doc.next_id = max_id + 1;
    Ok(doc)
}

fn parse_page_xml(xml: &str, page_id: u64, name: &str, max_id: &mut u64) -> Result<Page, String> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut page = Page::new(page_id, name);

    let mut in_shape = false;
    let mut in_text = false;
    let mut cur_id: ShapeId = 0;
    let mut cur_name = String::new();
    let mut cur_text = String::new();
    let mut cur_cells: HashMap<String, f32> = HashMap::new();
    let mut connector_ids: HashMap<ShapeId, String> = HashMap::new();
    let mut raw_connects: HashMap<ShapeId, (Option<ShapeId>, Option<ShapeId>)> = HashMap::new();

    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => {
                let tag = String::from_utf8_lossy(e.local_name().as_ref()).to_string();
                match tag.as_str() {
                    "Shape" => {
                        in_shape = true;
                        cur_cells.clear();
                        cur_text.clear();
                        cur_name.clear();
                        cur_id = 0;
                        for attr in e.attributes().flatten() {
                            let k =
                                String::from_utf8_lossy(attr.key.local_name().as_ref()).to_string();
                            let v = attr.unescape_value().unwrap_or_default().to_string();
                            if k == "ID" {
                                cur_id = v.parse().unwrap_or(0);
                                *max_id = (*max_id).max(cur_id);
                            } else if k == "NameU" || (k == "Name" && cur_name.is_empty()) {
                                cur_name = v;
                            }
                        }
                    }
                    "Cell" if in_shape => {
                        let mut cname = String::new();
                        let mut cval = String::new();
                        for attr in e.attributes().flatten() {
                            let k =
                                String::from_utf8_lossy(attr.key.local_name().as_ref()).to_string();
                            let v = attr.unescape_value().unwrap_or_default().to_string();
                            if k == "N" {
                                cname = v;
                            } else if k == "V" {
                                cval = v;
                            }
                        }
                        if let Ok(val) = cval.parse::<f32>() {
                            cur_cells.insert(cname, val);
                        }
                    }
                    "Text" if in_shape => {
                        in_text = true;
                    }
                    "Connect" => {
                        let mut from_sheet = 0u64;
                        let mut to_sheet = 0u64;
                        let mut from_cell = String::new();
                        for attr in e.attributes().flatten() {
                            let k =
                                String::from_utf8_lossy(attr.key.local_name().as_ref()).to_string();
                            let v = attr.unescape_value().unwrap_or_default().to_string();
                            match k.as_str() {
                                "FromSheet" => from_sheet = v.parse().unwrap_or(0),
                                "ToSheet" => to_sheet = v.parse().unwrap_or(0),
                                "FromCell" => from_cell = v,
                                _ => {}
                            }
                        }
                        if from_sheet > 0 && to_sheet > 0 {
                            let entry = raw_connects.entry(from_sheet).or_insert((None, None));
                            if from_cell.eq_ignore_ascii_case("BeginX") {
                                entry.0 = Some(to_sheet);
                            } else if from_cell.eq_ignore_ascii_case("EndX") {
                                entry.1 = Some(to_sheet);
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(t)) if in_text => {
                if let Ok(s) = t.unescape() {
                    if !cur_text.is_empty() {
                        cur_text.push(' ');
                    }
                    cur_text.push_str(&s);
                }
            }
            Ok(Event::End(e)) => {
                let tag = String::from_utf8_lossy(e.local_name().as_ref()).to_string();
                if tag == "Text" {
                    in_text = false;
                } else if tag == "Shape" && in_shape {
                    in_shape = false;
                    let is_1d = cur_cells.contains_key("BeginX") && cur_cells.contains_key("EndX");
                    if is_1d {
                        connector_ids.insert(cur_id, cur_text.clone());
                    } else if cur_id > 0 {
                        let pin_x = cur_cells.get("PinX").copied().unwrap_or(2.0);
                        let pin_y = cur_cells.get("PinY").copied().unwrap_or(9.0);
                        let w = cur_cells.get("Width").copied().unwrap_or(1.5).abs() * PX_PER_INCH;
                        let h = cur_cells.get("Height").copied().unwrap_or(0.8).abs() * PX_PER_INCH;
                        let x = pin_x * PX_PER_INCH - w * 0.5;
                        let y = (PAGE_HEIGHT_IN - pin_y) * PX_PER_INCH - h * 0.5;
                        let mut sh = Shape::new_basic(
                            cur_id,
                            ShapeKind::RoundedRect,
                            Rect::new(x, y, w.max(24.0), h.max(24.0)),
                            1,
                        );
                        sh.text = cur_text.clone();
                        if nodera_core::find_stencil(&cur_name).is_some() {
                            sh.kind = ShapeKind::Stencil;
                            sh.stencil_id = Some(cur_name.clone());
                        }
                        page.shapes.push(sh);
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(format!("XML parse error: {e}")),
            _ => {}
        }
        buf.clear();
    }

    for (cid, (from_opt, to_opt)) in raw_connects {
        if let (Some(from_id), Some(to_id)) = (from_opt, to_opt) {
            let lbl = connector_ids.get(&cid).cloned().unwrap_or_default();
            page.connectors.push(Connector {
                id: cid,
                kind: ConnectorKind::Orthogonal,
                media: LinkMedia::Utp,
                cable_type: CableType::Auto,
                show_cable_badge: true,
                from: ConnectorEndpoint {
                    shape_id: from_id,
                    port_id: "right".into(),
                },
                to: ConnectorEndpoint {
                    shape_id: to_id,
                    port_id: "left".into(),
                },
                label: lbl,
                speed_label: String::new(),
                vlan: String::new(),
                length_meters: None,
                color: [22, 139, 255, 255],
                width: 2.0,
                enabled: true,
                manual_points: Vec::new(),
            });
        }
    }

    Ok(page)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vsdx_round_trip_preserves_shapes_text_and_connectors() {
        let mut doc = Document::default();
        let s1 = Shape::new_basic(
            1,
            ShapeKind::RoundedRect,
            Rect::new(96.0, 96.0, 192.0, 96.0),
            1,
        );
        let mut s2 = Shape::new_basic(
            2,
            ShapeKind::RoundedRect,
            Rect::new(400.0, 96.0, 192.0, 96.0),
            1,
        );
        s2.text = "فایروال مرکزی".into();
        doc.active_page_mut().shapes.push(s1);
        doc.active_page_mut().shapes.push(s2);
        doc.active_page_mut().connectors.push(Connector {
            id: 3,
            kind: ConnectorKind::Orthogonal,
            media: LinkMedia::Utp,
            cable_type: CableType::Auto,
            show_cable_badge: true,
            from: ConnectorEndpoint {
                shape_id: 1,
                port_id: "right".into(),
            },
            to: ConnectorEndpoint {
                shape_id: 2,
                port_id: "left".into(),
            },
            label: "10G Trunk".into(),
            speed_label: String::new(),
            vlan: String::new(),
            length_meters: None,
            color: [22, 139, 255, 255],
            width: 2.0,
            enabled: true,
            manual_points: Vec::new(),
        });

        let tmp = std::env::temp_dir().join("nodera_test_roundtrip.vsdx");
        export_vsdx(&tmp, &doc).expect("export vsdx");
        let imported = import_vsdx(&tmp).expect("import vsdx");
        let _ = std::fs::remove_file(&tmp);

        assert_eq!(imported.pages.len(), 1);
        assert_eq!(imported.active_page().shapes.len(), 2);
        assert_eq!(imported.active_page().shapes[1].text, "فایروال مرکزی");
        assert_eq!(imported.active_page().connectors.len(), 1);
        assert_eq!(imported.active_page().connectors[0].label, "10G Trunk");
    }
}
