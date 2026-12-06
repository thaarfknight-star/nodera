//! Native `.nodera` document container: ZIP archive containing deflate-compressed
//! `manifest.json` + `document.json`, written atomically via a temporary file.

use std::fs::File;
use std::io::{Cursor, Read, Seek, SeekFrom, Write};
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

const STANDALONE_MAGIC: &[u8; 8] = b"NDRVWR01";

fn serialize_nodera_zip_bytes(doc: &Document, read_only: bool) -> Result<Vec<u8>, String> {
    let mut buf = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut buf);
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
    }
    Ok(buf.into_inner())
}

fn find_trailer_offset(bytes: &[u8]) -> Option<(usize, usize)> {
    if bytes.len() < 16 {
        return None;
    }
    let magic_start = bytes.len() - 8;
    if &bytes[magic_start..] != STANDALONE_MAGIC {
        return None;
    }
    let len_bytes: [u8; 8] = bytes[magic_start - 8..magic_start].try_into().ok()?;
    let payload_len = u64::from_le_bytes(len_bytes) as usize;
    if payload_len == 0 || payload_len + 16 > bytes.len() {
        return None;
    }
    let payload_start = bytes.len() - 16 - payload_len;
    Some((payload_start, payload_len))
}

#[cfg(test)]
fn extract_embedded_doc_from_bytes(bytes: &[u8]) -> Option<Document> {
    let (start, len) = find_trailer_offset(bytes)?;
    let slice = &bytes[start..start + len];
    let mut archive = ZipArchive::new(Cursor::new(slice)).ok()?;
    let mut entry = archive.by_name("document.json").ok()?;
    let mut json = String::new();
    entry.read_to_string(&mut json).ok()?;
    let mut doc = serde_json::from_str::<Document>(&json).ok()?;
    let _ = migrate_legacy_connector_ports(&mut doc);
    Some(doc)
}

/// Checks if the currently running executable has an embedded Read-Only Nodera payload
/// appended at the end of the PE file (`[zip_bytes][u64 len_le][b"NDRVWR01"]`).
pub fn extract_embedded_doc_from_current_exe() -> Option<Document> {
    let exe_path = std::env::current_exe().ok()?;
    let mut file = File::open(exe_path).ok()?;
    let file_len = file.metadata().ok()?.len();
    if file_len < 16 {
        return None;
    }
    file.seek(SeekFrom::End(-16)).ok()?;
    let mut trailer = [0u8; 16];
    file.read_exact(&mut trailer).ok()?;
    if &trailer[8..16] != STANDALONE_MAGIC {
        return None;
    }
    let payload_len = u64::from_le_bytes(trailer[0..8].try_into().ok()?);
    if payload_len == 0 || payload_len + 16 > file_len {
        return None;
    }
    file.seek(SeekFrom::End(-(payload_len as i64 + 16))).ok()?;
    let mut payload = vec![0u8; payload_len as usize];
    file.read_exact(&mut payload).ok()?;
    let mut archive = ZipArchive::new(Cursor::new(payload)).ok()?;
    let mut entry = archive.by_name("document.json").ok()?;
    let mut json = String::new();
    entry.read_to_string(&mut json).ok()?;
    let mut doc = serde_json::from_str::<Document>(&json).ok()?;
    let _ = migrate_legacy_connector_ports(&mut doc);
    Some(doc)
}

/// Exports a self-contained Read-Only Windows `.exe` viewer by copying the running
/// Nodera executable (stripping any prior embedded payload) and appending the
/// deflate-compressed `.noderaview` archive + 16-byte `NDRVWR01` trailer.
pub fn export_standalone_readonly_exe(target_exe: &Path, doc: &Document) -> Result<(), String> {
    let current_exe =
        std::env::current_exe().map_err(|e| format!("locate current executable: {e}"))?;
    let mut exe_bytes =
        std::fs::read(&current_exe).map_err(|e| format!("read current executable: {e}"))?;
    if let Some((payload_start, _)) = find_trailer_offset(&exe_bytes) {
        exe_bytes.truncate(payload_start);
    }

    let payload = serialize_nodera_zip_bytes(doc, true)?;
    let payload_len = payload.len() as u64;

    if let Some(parent) = target_exe.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| format!("create dir: {e}"))?;
        }
    }
    let tmp_path = target_exe.with_extension("exe.tmp");
    {
        let mut out = File::create(&tmp_path).map_err(|e| format!("create output exe: {e}"))?;
        out.write_all(&exe_bytes)
            .map_err(|e| format!("write base exe: {e}"))?;
        out.write_all(&payload)
            .map_err(|e| format!("write embedded diagram: {e}"))?;
        out.write_all(&payload_len.to_le_bytes())
            .map_err(|e| format!("write payload len: {e}"))?;
        out.write_all(STANDALONE_MAGIC)
            .map_err(|e| format!("write magic: {e}"))?;
        out.flush().map_err(|e| format!("flush output exe: {e}"))?;
    }
    std::fs::rename(&tmp_path, target_exe).map_err(|e| format!("finalize output exe: {e}"))?;
    Ok(())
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

    #[test]
    fn standalone_exe_trailer_round_trip() {
        let mut doc = Document {
            title: "Standalone Viewer Test".to_string(),
            ..Document::default()
        };
        let id = doc.alloc_id();
        doc.active_page_mut().shapes.push(Shape::new_basic(
            id,
            ShapeKind::Rectangle,
            Rect::new(10.0, 20.0, 120.0, 60.0),
            1,
        ));
        let payload = serialize_nodera_zip_bytes(&doc, true).expect("serialize zip");
        let mut fake_exe = b"MZ_FAKE_PE_BINARY_HEADER".to_vec();
        fake_exe.extend_from_slice(&payload);
        fake_exe.extend_from_slice(&(payload.len() as u64).to_le_bytes());
        fake_exe.extend_from_slice(STANDALONE_MAGIC);

        let extracted = extract_embedded_doc_from_bytes(&fake_exe).expect("extract embedded doc");
        assert_eq!(extracted.title, "Standalone Viewer Test");
        assert_eq!(extracted.active_page().shapes.len(), 1);
    }
}
