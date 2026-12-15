//! Native `.nodera` unified project container (v2): ZIP archive containing deflate-compressed
//! `manifest.json`, `document.json` (Map + Network workspaces), optional `cad.json`
//! (Technical Drafting workspace), and optional `scene3d.json` (3D Scene workspace),
//! written atomically via a temporary file.
//!
//! 100% backward compatible with v1 `.nodera` files (containing only `manifest.json` + `document.json`).

use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use nodera_core::{migrate_legacy_connector_ports, Document};
use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const FORMAT_VERSION: u32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoderaManifest {
    pub app: String,
    pub format_version: u32,
    pub page_count: usize,
    pub title: String,
    #[serde(default)]
    pub read_only: bool,
    #[serde(default)]
    pub has_cad: bool,
    #[serde(default)]
    pub has_scene3d: bool,
    #[serde(default)]
    pub active_mode: Option<String>,
}

/// Unified all-in-one Nodera project bundle combining Map, Network, Drafting (CAD), and 3D workspaces.
#[derive(Debug, Clone)]
pub struct NoderaProjectBundle {
    pub doc: Document,
    pub cad_json: Option<String>,
    pub scene3d_json: Option<String>,
    pub active_mode: Option<String>,
}

/// Save `doc` atomically to a `.nodera` ZIP container (v1-compatible single-document helper).
pub fn save_nodera(path: &Path, doc: &Document) -> Result<(), String> {
    let bundle = NoderaProjectBundle {
        doc: doc.clone(),
        cad_json: None,
        scene3d_json: None,
        active_mode: None,
    };
    save_nodera_bundle(path, &bundle, false)
}

/// Save `doc` atomically to a locked Read-Only `.noderaview` ZIP container.
pub fn save_nodera_readonly(path: &Path, doc: &Document) -> Result<(), String> {
    let bundle = NoderaProjectBundle {
        doc: doc.clone(),
        cad_json: None,
        scene3d_json: None,
        active_mode: None,
    };
    save_nodera_bundle(path, &bundle, true)
}

/// Save a complete unified `.nodera` v2 project bundle (Map + Network + Drafting + 3D) atomically.
pub fn save_nodera_bundle(
    path: &Path,
    bundle: &NoderaProjectBundle,
    read_only: bool,
) -> Result<(), String> {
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
        page_count: bundle.doc.pages.len(),
        title: bundle.doc.title.clone(),
        read_only,
        has_cad: bundle.cad_json.is_some(),
        has_scene3d: bundle.scene3d_json.is_some(),
        active_mode: bundle.active_mode.clone(),
    };
    let manifest_bytes =
        serde_json::to_vec_pretty(&manifest).map_err(|e| format!("serialize manifest: {e}"))?;
    zip.start_file("manifest.json", opts)
        .map_err(|e| format!("zip manifest: {e}"))?;
    zip.write_all(&manifest_bytes)
        .map_err(|e| format!("write manifest: {e}"))?;

    let doc_bytes =
        serde_json::to_vec(&bundle.doc).map_err(|e| format!("serialize document: {e}"))?;
    zip.start_file("document.json", opts)
        .map_err(|e| format!("zip document: {e}"))?;
    zip.write_all(&doc_bytes)
        .map_err(|e| format!("write document: {e}"))?;

    if let Some(cad_json) = &bundle.cad_json {
        zip.start_file("cad.json", opts)
            .map_err(|e| format!("zip cad.json: {e}"))?;
        zip.write_all(cad_json.as_bytes())
            .map_err(|e| format!("write cad.json: {e}"))?;
    }

    if let Some(scene3d_json) = &bundle.scene3d_json {
        zip.start_file("scene3d.json", opts)
            .map_err(|e| format!("zip scene3d.json: {e}"))?;
        zip.write_all(scene3d_json.as_bytes())
            .map_err(|e| format!("write scene3d.json: {e}"))?;
    }

    zip.finish().map_err(|e| format!("finish zip: {e}"))?;
    std::fs::rename(&tmp_path, path).map_err(|e| format!("atomic rename: {e}"))?;
    Ok(())
}

/// Load a `Document` from a `.nodera` ZIP container (v1 or v2) and validate `schema_version`.
pub fn load_nodera(path: &Path) -> Result<Document, String> {
    Ok(load_nodera_bundle(path)?.doc)
}

/// Load a unified `.nodera` project bundle (Document + optional CAD + optional 3D scene).
pub fn load_nodera_bundle(path: &Path) -> Result<NoderaProjectBundle, String> {
    let file = File::open(path).map_err(|e| format!("open file: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("read zip: {e}"))?;
    let mut active_mode: Option<String> = None;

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
            active_mode = manifest.active_mode;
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
    drop(doc_entry);

    let cad_json = match archive.by_name("cad.json") {
        Ok(mut entry) => {
            let mut s = String::new();
            entry
                .read_to_string(&mut s)
                .map_err(|e| format!("read cad.json: {e}"))?;
            Some(s)
        }
        Err(_) => None,
    };

    let scene3d_json = match archive.by_name("scene3d.json") {
        Ok(mut entry) => {
            let mut s = String::new();
            entry
                .read_to_string(&mut s)
                .map_err(|e| format!("read scene3d.json: {e}"))?;
            Some(s)
        }
        Err(_) => None,
    };

    Ok(NoderaProjectBundle {
        doc,
        cad_json,
        scene3d_json,
        active_mode,
    })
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
    fn unified_bundle_v2_round_trip_all_modes() {
        let doc = Document {
            title: "پروژه یکپارچه استادیوم".to_string(),
            ..Document::default()
        };
        let bundle = NoderaProjectBundle {
            doc,
            cad_json: Some(r#"{"entities":[],"layers":[]}"#.to_string()),
            scene3d_json: Some(
                r#"{"version":1,"title":"Azadi 3D","nodes":[],"cables":[]}"#.to_string(),
            ),
            active_mode: Some("3d".to_string()),
        };

        let tmp = std::env::temp_dir().join("nodera_test_unified_v2.nodera");
        save_nodera_bundle(&tmp, &bundle, false).expect("save unified bundle");
        let loaded = load_nodera_bundle(&tmp).expect("load unified bundle");
        let _ = std::fs::remove_file(&tmp);

        assert_eq!(loaded.doc.title, "پروژه یکپارچه استادیوم");
        assert_eq!(loaded.active_mode.as_deref(), Some("3d"));
        assert!(loaded.cad_json.as_deref().unwrap().contains("entities"));
        assert!(loaded.scene3d_json.as_deref().unwrap().contains("Azadi 3D"));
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
