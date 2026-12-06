//! Native `.nodera` document container: ZIP archive containing deflate-compressed
//! `manifest.json` + `document.json`, written atomically via a temporary file.

use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use nodera_core::{migrate_legacy_connector_ports, Document};
use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const FORMAT_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoderaManifest {
    pub app: String,
    pub format_version: u32,
    pub page_count: usize,
    pub title: String,
    #[serde(default)]
    pub read_only: bool,
}

/// Save `doc` atomically to a `.nodera` ZIP container.
pub fn save_nodera(path: &Path, doc: &Document) -> Result<(), String> {
    save_nodera_internal(path, doc, false)
}

/// Save `doc` atomically to a locked Read-Only `.noderaview` ZIP container.
pub fn save_nodera_readonly(path: &Path, doc: &Document) -> Result<(), String> {
    save_nodera_internal(path, doc, true)
}

fn save_nodera_internal(path: &Path, doc: &Document, read_only: bool) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| format!("create dir: {e}"))?;
        }
    }
    let tmp_path = path.with_extension("nodera.tmp");
    let file = File::create(&tmp_path).map_err(|e| format!("create tmp: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let manifest = NoderaManifest {
        app: "Nodera".to_string(),
        format_version: FORMAT_VERSION,
        page_count: doc.pages.len(),
        title: doc.title.clone(),
        read_only,
    };
    let manifest_bytes =
        serde_json::to_vec_pretty(&manifest).map_err(|e| format!("serialize manifest: {e}"))?;
    zip.start_file("manifest.json", opts)
        .map_err(|e| format!("zip manifest: {e}"))?;
    zip.write_all(&manifest_bytes)
        .map_err(|e| format!("write manifest: {e}"))?;

    let doc_bytes = serde_json::to_vec(doc).map_err(|e| format!("serialize document: {e}"))?;
    zip.start_file("document.json", opts)
        .map_err(|e| format!("zip document: {e}"))?;
    zip.write_all(&doc_bytes)
        .map_err(|e| format!("write document: {e}"))?;

    zip.finish().map_err(|e| format!("finish zip: {e}"))?;
    std::fs::rename(&tmp_path, path).map_err(|e| format!("atomic rename: {e}"))?;
    Ok(())
}

/// Load a `Document` from a `.nodera` ZIP container and validate `schema_version`.
pub fn load_nodera(path: &Path) -> Result<Document, String> {
    let file = File::open(path).map_err(|e| format!("open file: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("read zip: {e}"))?;
    if let Ok(mut manifest_entry) = archive.by_name("manifest.json") {
        let mut manifest_json = String::new();
        manifest_entry
            .read_to_string(&mut manifest_json)
            .map_err(|e| format!("read manifest.json: {e}"))?;
        if let Ok(manifest) = serde_json::from_str::<NoderaManifest>(&manifest_json) {
            if manifest.format_version == 0 || manifest.format_version > FORMAT_VERSION {
                return Err(format!(
                    "Unsupported .nodera format version {} (supported: 1..={FORMAT_VERSION})",
                    manifest.format_version
                ));
            }
        }
    }
    let mut doc_entry = archive
        .by_name("document.json")
        .map_err(|e| format!("missing document.json: {e}"))?;
    let mut json = String::new();
    doc_entry
        .read_to_string(&mut json)
        .map_err(|e| format!("read document.json: {e}"))?;
    let mut doc =
        serde_json::from_str::<Document>(&json).map_err(|e| format!("parse document: {e}"))?;
    if doc.schema_version == 0 || doc.schema_version > FORMAT_VERSION {
        return Err(format!(
            "Unsupported document schema_version {} (supported: 1..={FORMAT_VERSION})",
            doc.schema_version
        ));
    }
    let _ = migrate_legacy_connector_ports(&mut doc);
    Ok(doc)
}

/// Returns `true` if `path` has a `.noderaview` extension or `manifest.read_only == true`.
pub fn is_nodera_file_readonly(path: &Path) -> bool {
    if path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("noderaview"))
        .unwrap_or(false)
    {
        return true;
    }
    let Ok(file) = File::open(path) else {
        return false;
    };
    let Ok(mut archive) = ZipArchive::new(file) else {
        return false;
    };
    let Ok(mut entry) = archive.by_name("manifest.json") else {
        return false;
    };
    let mut s = String::new();
    if entry.read_to_string(&mut s).is_err() {
        return false;
    }
    serde_json::from_str::<NoderaManifest>(&s)
        .map(|m| m.read_only)
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use nodera_core::{Rect, Shape, ShapeKind};

    #[test]
    fn nodera_zip_round_trip() {
        let mut doc = Document {
            title: "نقشه شبکه اتاق سرور".to_string(),
            ..Document::default()
        };
        let id = doc.alloc_id();
        let mut s = Shape::new_basic(
            id,
            ShapeKind::RoundedRect,
            Rect::new(20.0, 40.0, 160.0, 90.0),
            1,
        );
        s.text = "سوئیچ مرکزی ۴۸ پورت".to_string();
        doc.active_page_mut().shapes.push(s);

        let tmp = std::env::temp_dir().join("nodera_test_roundtrip.nodera");
        save_nodera(&tmp, &doc).expect("save .nodera");
        let loaded = load_nodera(&tmp).expect("load .nodera");
        let _ = std::fs::remove_file(&tmp);

        assert_eq!(loaded.title, doc.title);
        assert_eq!(loaded.active_page().shapes.len(), 1);
        assert_eq!(loaded.active_page().shapes[0].text, "سوئیچ مرکزی ۴۸ پورت");
    }

    #[test]
    fn rejects_unsupported_schema_version() {
        let doc = Document {
            schema_version: 99,
            ..Document::default()
        };
        let tmp = std::env::temp_dir().join("nodera_test_bad_schema.nodera");
        save_nodera(&tmp, &doc).expect("save .nodera");
        let err = load_nodera(&tmp).expect_err("must reject schema_version 99");
        let _ = std::fs::remove_file(&tmp);
        assert!(err.contains("Unsupported document schema_version"));
    }
}
