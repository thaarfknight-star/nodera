//! Nodera Tauri v2 backend: bridges `nodera-core` (stencils, rack snapping, routing),
//! `nodera-io` (`.nodera`, MS-VSDX, SVG/PNG/PDF, BOM CSV/Excel), and `tauri-plugin-updater`.

use std::collections::HashMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

use nodera_core::{
    builtin_stencils, cable_visual_style, create_from_template, detect_cable_type, find_stencil,
    list_templates, snap_unit_to_rack, summarize_rack, CableType, CameraNvrTestRow, Document,
    LinkMedia, NetworkValidationReport, Page, PathTraceResult, PingResult, Point, Rect, Shape,
    StencilDef, TemplateInfo,
};
use nodera_io::{
    build_bom, export_bom_csv, export_bom_xlsx, export_pdf, export_png, export_svg, export_vsdx,
    import_vsdx, load_nodera, save_nodera, BomRow, ExportOptions,
};
use serde::Serialize;
use tauri::{Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

const UPDATER_PLACEHOLDER_PREFIX: &str = "REPLACE_WITH_TAURI_SIGNER_PUBKEY";

#[derive(Default)]
struct AppState {
    launch_file: Mutex<Option<String>>,
    updater_warning: Mutex<Option<String>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateInfo {
    pub current_version: String,
    pub update_available: bool,
    pub available_version: Option<String>,
    pub notes: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RackSummaryDto {
    pub total_u: u8,
    pub used_u: u8,
    pub free_u: u8,
    pub total_watts: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct DetectedCableInfo {
    pub cable_type: CableType,
    pub media: LinkMedia,
    pub color: [u8; 4],
    pub dash_pattern: Vec<f32>,
    pub stroke_width: f32,
    pub badge_en: String,
    pub badge_fa: String,
    pub default_speed: String,
    pub is_wireless: bool,
}

fn startup_log_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
        .unwrap_or_else(std::env::temp_dir);

    let dir = base.join("com.nodera.app");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("nodera-startup.log")
}

fn log_startup_message(level: &str, message: &str) {
    let path = startup_log_path();
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(file, "[{level}] {message}");
    }
    eprintln!("[Nodera {level}] {message}");
}

#[cfg(target_os = "windows")]
fn show_native_error_dialog(title: &str, message: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: isize, text: *const u16, caption: *const u16, utype: u32) -> i32;
    }

    let to_wide = |s: &str| -> Vec<u16> { OsStr::new(s).encode_wide().chain(Some(0)).collect() };
    let text = to_wide(message);
    let caption = to_wide(title);
    const MB_OK_ERROR: u32 = 0x0000_0010;
    // SAFETY: Null-terminated UTF-16 pointers passed to standard Win32 MessageBoxW.
    unsafe {
        MessageBoxW(0, text.as_ptr(), caption.as_ptr(), MB_OK_ERROR);
    }
}

#[cfg(not(target_os = "windows"))]
fn show_native_error_dialog(title: &str, message: &str) {
    eprintln!("{title}: {message}");
}

fn extract_launch_nodera_arg() -> Option<String> {
    std::env::args().skip(1).find(|arg| {
        !arg.starts_with('-')
            && PathBuf::from(arg)
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("nodera"))
                .unwrap_or(false)
    })
}

fn configured_updater_pubkey() -> Option<String> {
    let raw: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).ok()?;
    raw.get("plugins")?
        .get("updater")?
        .get("pubkey")?
        .as_str()
        .map(str::trim)
        .map(ToOwned::to_owned)
}

#[tauri::command]
fn get_templates() -> Vec<TemplateInfo> {
    list_templates()
}

#[tauri::command]
fn load_template(template_id: String) -> Document {
    create_from_template(&template_id)
}

#[tauri::command]
fn get_builtin_stencils() -> Vec<StencilDef> {
    builtin_stencils().to_vec()
}

#[tauri::command]
fn get_launch_file(state: tauri::State<'_, AppState>) -> Option<String> {
    state.launch_file.lock().ok().and_then(|mut g| g.take())
}

#[tauri::command]
fn get_updater_status(state: tauri::State<'_, AppState>) -> Option<String> {
    state.updater_warning.lock().ok().and_then(|g| g.clone())
}

#[tauri::command]
fn route_page_connectors(page: Page) -> HashMap<u64, Vec<Point>> {
    nodera_core::route_page_connectors(&page, find_stencil)
}

#[tauri::command]
fn validate_port_connection(
    page: Page,
    from_shape_id: u64,
    from_port_id: String,
    to_shape_id: u64,
    to_port_id: String,
    ignore_connector_id: Option<u64>,
) -> Result<(), String> {
    nodera_core::validate_port_connection(
        &page,
        from_shape_id,
        &from_port_id,
        to_shape_id,
        &to_port_id,
        ignore_connector_id,
    )
}

#[tauri::command]
fn detect_cable_type_cmd(
    page: Page,
    from_shape_id: u64,
    from_port_id: String,
    to_shape_id: u64,
    to_port_id: String,
) -> DetectedCableInfo {
    let cable_type = detect_cable_type(
        &page,
        from_shape_id,
        &from_port_id,
        to_shape_id,
        &to_port_id,
    );
    let style = cable_visual_style(cable_type);
    DetectedCableInfo {
        cable_type,
        media: cable_type.to_link_media().unwrap_or(LinkMedia::Utp),
        color: style.color,
        dash_pattern: style.dash_pattern.to_vec(),
        stroke_width: style.stroke_width,
        badge_en: style.badge_en.to_string(),
        badge_fa: style.badge_fa.to_string(),
        default_speed: cable_type.default_speed().to_string(),
        is_wireless: style.is_wireless,
    }
}

#[tauri::command]
fn migrate_document_ports(mut doc: Document) -> (Document, Vec<String>) {
    let notes = nodera_core::migrate_legacy_connector_ports(&mut doc);
    (doc, notes)
}

#[tauri::command]
fn snap_rack_unit(rack_rect: Rect, total_u: u8, unit_rect: Rect, unit_u: u8) -> (Rect, u8) {
    snap_unit_to_rack(rack_rect, total_u, unit_rect, unit_u)
}

#[tauri::command]
fn summarize_rack_cmd(rack_shape: Shape, all_shapes: Vec<Shape>) -> RackSummaryDto {
    let summary = summarize_rack(&rack_shape, &all_shapes);
    RackSummaryDto {
        total_u: summary.total_u,
        used_u: summary.used_u,
        free_u: summary.free_u,
        total_watts: summary.total_watts,
    }
}

#[tauri::command]
async fn save_nodera_path(path: String, doc: Document) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || save_nodera(&PathBuf::from(path), &doc))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn open_nodera_path(path: String) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || load_nodera(&PathBuf::from(path)))
        .await
        .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn save_nodera_dialog(doc: Document) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Nodera Diagram", &["nodera"])
            .set_file_name("diagram.nodera")
            .save_file()
        else {
            return Ok(None);
        };
        save_nodera(&path, &doc)?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn open_nodera_dialog() -> Result<Option<(String, Document)>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Nodera Diagram", &["nodera"])
            .pick_file()
        else {
            return Ok(None);
        };
        let doc = load_nodera(&path)?;
        Ok(Some((path.display().to_string(), doc)))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn import_vsdx_dialog() -> Result<Option<(String, Document)>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Visio Drawing", &["vsdx"])
            .pick_file()
        else {
            return Ok(None);
        };
        let doc = import_vsdx(&path)?;
        Ok(Some((path.display().to_string(), doc)))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn export_vsdx_dialog(doc: Document) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Visio Drawing", &["vsdx"])
            .set_file_name("diagram.vsdx")
            .save_file()
        else {
            return Ok(None);
        };
        export_vsdx(&path, &doc)?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn export_diagram_dialog(
    doc: Document,
    format: String,
    options: ExportOptions,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ext = match format.as_str() {
            "svg" => "svg",
            "png" => "png",
            "pdf" => "pdf",
            _ => return Err(format!("Unsupported export format: {format}")),
        };
        let Some(path) = rfd::FileDialog::new()
            .add_filter(ext.to_uppercase(), &[ext])
            .set_file_name(format!("nodera-diagram.{ext}"))
            .save_file()
        else {
            return Ok(None);
        };
        match ext {
            "svg" => export_svg(&path, &doc, &options)?,
            "png" => export_png(&path, &doc, &options)?,
            "pdf" => export_pdf(&path, &doc, &options)?,
            _ => unreachable!(),
        }
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
fn validate_network(page: Page) -> NetworkValidationReport {
    nodera_core::validate_network(&page)
}

#[tauri::command]
fn trace_path(page: Page, from_id: u64, to_id: u64) -> PathTraceResult {
    nodera_core::trace_path(&page, from_id, to_id)
}

#[tauri::command]
fn ping(page: Page, from_id: u64, to_id: u64) -> PingResult {
    nodera_core::ping(&page, from_id, to_id)
}

#[tauri::command]
fn test_cameras_to_nvr(page: Page) -> Vec<CameraNvrTestRow> {
    nodera_core::test_cameras_to_nvr(&page)
}

#[tauri::command]
fn get_bom_preview(doc: Document) -> Vec<BomRow> {
    build_bom(&doc)
}

#[tauri::command]
async fn export_bom_dialog(doc: Document, format: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ext = if format == "xlsx" { "xlsx" } else { "csv" };
        let Some(path) = rfd::FileDialog::new()
            .add_filter(ext.to_uppercase(), &[ext])
            .set_file_name(format!("nodera-bom.{ext}"))
            .save_file()
        else {
            return Ok(None);
        };
        if ext == "xlsx" {
            export_bom_xlsx(&path, &doc)?;
        } else {
            export_bom_csv(&path, &doc)?;
        }
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

/// Check for updates using `tauri-plugin-updater` (non-fatal if signing pubkey is unconfigured).
#[tauri::command]
async fn check_updates(app: tauri::AppHandle) -> UpdateInfo {
    let current = env!("CARGO_PKG_VERSION").to_string();
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(guard) = state.updater_warning.lock() {
            if let Some(msg) = guard.as_ref() {
                return UpdateInfo {
                    current_version: current,
                    update_available: false,
                    available_version: None,
                    notes: None,
                    error: Some(msg.clone()),
                };
            }
        }
    }
    let updater = match app.updater() {
        Ok(u) => u,
        Err(e) => {
            return UpdateInfo {
                current_version: current,
                update_available: false,
                available_version: None,
                notes: None,
                error: Some(e.to_string()),
            };
        }
    };
    match updater.check().await {
        Ok(Some(update)) => UpdateInfo {
            current_version: current,
            update_available: true,
            available_version: Some(update.version.clone()),
            notes: update.body.clone(),
            error: None,
        },
        Ok(None) => UpdateInfo {
            current_version: current,
            update_available: false,
            available_version: None,
            notes: None,
            error: None,
        },
        Err(e) => UpdateInfo {
            current_version: current,
            update_available: false,
            available_version: None,
            notes: None,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
async fn download_and_install_update(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(guard) = state.updater_warning.lock() {
            if let Some(msg) = guard.as_ref() {
                return Err(msg.clone());
            }
        }
    }
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(false);
    };
    let app_for_prog = app.clone();
    let mut downloaded: u64 = 0;
    update
        .download_and_install(
            move |chunk_len, content_len| {
                downloaded = downloaded.saturating_add(chunk_len as u64);
                let _ = app_for_prog.emit(
                    "updater-progress",
                    serde_json::json!({
                        "downloaded": downloaded,
                        "total": content_len,
                    }),
                );
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_file = extract_launch_nodera_arg();
    let app_state = AppState {
        launch_file: Mutex::new(initial_file),
        updater_warning: Mutex::new(None),
    };

    let result = tauri::Builder::default()
        .manage(app_state)
        .setup(|app| {
            let pubkey = configured_updater_pubkey().unwrap_or_default();
            let pubkey_is_placeholder =
                pubkey.is_empty() || pubkey.starts_with(UPDATER_PLACEHOLDER_PREFIX);
            if pubkey_is_placeholder {
                let msg = "Auto-updater is disabled: configure a real `plugins.updater.pubkey` generated with `npx tauri signer generate`.".to_string();
                log_startup_message("WARN", &msg);
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut guard) = state.updater_warning.lock() {
                        *guard = Some(msg);
                    }
                }
            } else if let Err(err) = app.handle().plugin(tauri_plugin_updater::Builder::new().build()) {
                let msg = format!("Updater plugin failed to initialize (non-fatal): {err}");
                log_startup_message("WARN", &msg);
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut guard) = state.updater_warning.lock() {
                        *guard = Some(msg);
                    }
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_builtin_stencils,
            get_templates,
            load_template,
            get_launch_file,
            get_updater_status,
            route_page_connectors,
            validate_port_connection,
            detect_cable_type_cmd,
            migrate_document_ports,
            snap_rack_unit,
            summarize_rack_cmd,
            save_nodera_path,
            open_nodera_path,
            save_nodera_dialog,
            open_nodera_dialog,
            import_vsdx_dialog,
            export_vsdx_dialog,
            export_diagram_dialog,
            validate_network,
            trace_path,
            ping,
            test_cameras_to_nvr,
            get_bom_preview,
            export_bom_dialog,
            check_updates,
            download_and_install_update,
            restart_app,
        ])
        .run(tauri::generate_context!());

    if let Err(err) = result {
        let log_path = startup_log_path();
        let details = format!(
            "Nodera failed to start:\n{err}\n\nLog written to:\n{}",
            log_path.display()
        );
        log_startup_message("FATAL", &details);
        show_native_error_dialog("Nodera Startup Error", &details);
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn tauri_conf_json_is_valid_and_has_nsis_and_updater_fields() {
        let raw: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json"))
            .expect("valid tauri.conf.json");
        assert_eq!(
            raw["version"].as_str(),
            Some(env!("CARGO_PKG_VERSION")),
            "tauri.conf.json version must match Cargo.toml"
        );
        let nsis = &raw["bundle"]["windows"]["nsis"];
        assert!(nsis["headerImage"]
            .as_str()
            .unwrap_or("")
            .ends_with("installer-header.bmp"));
        assert!(nsis["sidebarImage"]
            .as_str()
            .unwrap_or("")
            .ends_with("installer-sidebar.bmp"));
        assert!(nsis["installerIcon"]
            .as_str()
            .unwrap_or("")
            .ends_with("nodera.ico"));

        let updater = &raw["plugins"]["updater"];
        assert!(
            updater["pubkey"].is_string(),
            "updater.pubkey must be present"
        );
        let endpoints = updater["endpoints"]
            .as_array()
            .expect("updater endpoints array");
        assert!(!endpoints.is_empty());
    }
}
