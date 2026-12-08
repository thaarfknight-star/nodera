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
    FloorPlanUnderlay, LinkMedia, NetworkValidationReport, Page, PathTraceResult, PingResult,
    Point, Rect, Shape, StencilDef, TemplateInfo,
};
use nodera_io::{
    build_bom, export_bom_csv, export_bom_xlsx, export_interactive_html, export_pdf, export_png,
    export_svg, export_vsdx, import_floorplan_from_path, import_vsdx, is_nodera_file_readonly,
    load_nodera, parse_dxf_to_underlay, save_nodera, save_nodera_readonly, BomRow, ExportOptions,
};
use serde::Serialize;
mod custom_updater;

#[derive(Default)]
struct AppState {
    launch_file: Mutex<Option<String>>,
    updater_warning: Mutex<Option<String>>,
    drafting: Mutex<nodera_cad::CadDocument>,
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
                .map(|e| e.eq_ignore_ascii_case("nodera") || e.eq_ignore_ascii_case("noderaview"))
                .unwrap_or(false)
    })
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
async fn is_nodera_readonly(path: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || is_nodera_file_readonly(&PathBuf::from(path)))
        .await
        .unwrap_or(false)
}

#[tauri::command]
async fn export_noderaview_dialog(doc: Document) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Nodera Read-Only Viewer", &["noderaview"])
            .set_file_name("diagram-readonly.noderaview")
            .save_file()
        else {
            return Ok(None);
        };
        save_nodera_readonly(&path, &doc)?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn export_interactive_html_dialog(doc: Document) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Interactive Read-Only Web Viewer (HTML)", &["html"])
            .set_file_name("nodera-interactive-viewer.html")
            .save_file()
        else {
            return Ok(None);
        };
        export_interactive_html(&path, &doc)?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn import_floorplan_dialog() -> Result<Option<FloorPlanUnderlay>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .add_filter(
                "All CAD, PDF, GIS & Floor Plans",
                &[
                    "dwg", "dxf", "pdf", "svg", "geojson", "json", "png", "jpg", "jpeg", "webp",
                    "bmp", "gif", "tif", "tiff",
                ],
            )
            .add_filter("AutoCAD (DWG / DXF)", &["dwg", "dxf"])
            .add_filter("PDF Blueprints", &["pdf"])
            .add_filter("GIS / GeoJSON Maps", &["geojson", "json"])
            .add_filter(
                "Vector & Raster Images",
                &[
                    "svg", "png", "jpg", "jpeg", "webp", "bmp", "gif", "tif", "tiff",
                ],
            )
            .pick_file()
        else {
            return Ok(None);
        };
        let underlay = import_floorplan_from_path(&path)?;
        Ok(Some(underlay))
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
fn parse_dxf_text(name: String, dxf_text: String) -> Result<FloorPlanUnderlay, String> {
    parse_dxf_to_underlay(&name, &dxf_text)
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
            .add_filter(
                "Nodera Diagram & Read-Only Viewer",
                &["nodera", "noderaview"],
            )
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

#[derive(Debug, Clone, Serialize)]
struct PrinterInfo {
    name: String,
    is_default: bool,
    status: String,
}

#[tauri::command]
async fn list_system_printers() -> Result<Vec<PrinterInfo>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let script = "Get-CimInstance -ClassName Win32_Printer | Select-Object Name, Default, PrinterStatus | ConvertTo-Json -Compress";
            if let Ok(output) = std::process::Command::new("powershell")
                .args(["-NoProfile", "-NonInteractive", "-Command", script])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
            {
                if output.status.success() {
                    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    if !text.is_empty() {
                        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) {
                            let arr: Vec<&serde_json::Value> = match &val {
                                serde_json::Value::Array(items) => items.iter().collect(),
                                obj @ serde_json::Value::Object(_) => vec![obj],
                                _ => Vec::new(),
                            };
                            let mut printers: Vec<PrinterInfo> = arr
                                .into_iter()
                                .filter_map(|item| {
                                    let name = item.get("Name")?.as_str()?.trim().to_string();
                                    if name.is_empty() {
                                        return None;
                                    }
                                    let is_default = item
                                        .get("Default")
                                        .and_then(|v| v.as_bool())
                                        .unwrap_or(false);
                                    Some(PrinterInfo {
                                        name,
                                        is_default,
                                        status: "Ready".to_string(),
                                    })
                                })
                                .collect();
                            if !printers.is_empty() {
                                printers.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
                                return Ok(printers);
                            }
                        }
                    }
                }
            }
        }
        Ok(vec![PrinterInfo {
            name: "Microsoft Print to PDF".to_string(),
            is_default: true,
            status: "Ready".to_string(),
        }])
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn render_pages_svg(
    doc: Document,
    page_indices: Vec<usize>,
    options: ExportOptions,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = Vec::with_capacity(page_indices.len());
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        for (i, &idx) in page_indices.iter().enumerate() {
            if idx >= doc.pages.len() {
                continue;
            }
            let mut page_doc = doc.clone();
            page_doc.active_page_index = idx;
            let tmp = std::env::temp_dir().join(format!(
                "nodera-print-page-{}-{nanos}-{i}.svg",
                std::process::id()
            ));
            export_svg(&tmp, &page_doc, &options)?;
            let svg = std::fs::read_to_string(&tmp)
                .map_err(|e| format!("Failed reading rendered SVG page {idx}: {e}"))?;
            let _ = std::fs::remove_file(&tmp);
            out.push(svg);
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("task join error: {e}"))?
}

#[tauri::command]
async fn render_diagram_svg(doc: Document, options: ExportOptions) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let tmp = std::env::temp_dir().join(format!(
            "nodera-print-preview-{}-{nanos}.svg",
            std::process::id()
        ));
        export_svg(&tmp, &doc, &options)?;
        let svg = std::fs::read_to_string(&tmp)
            .map_err(|e| format!("Failed reading rendered SVG: {e}"))?;
        let _ = std::fs::remove_file(&tmp);
        Ok(svg)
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

/// Check for updates using our custom verified feed checker.
#[tauri::command]
async fn check_updates() -> UpdateInfo {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let cur_clone = current.clone();
    match tauri::async_runtime::spawn_blocking(move || {
        custom_updater::check_latest_update(&cur_clone)
    })
    .await
    {
        Ok(Ok(Some((ver, notes)))) => UpdateInfo {
            current_version: current,
            update_available: true,
            available_version: Some(ver),
            notes,
            error: None,
        },
        Ok(Ok(None)) => UpdateInfo {
            current_version: current,
            update_available: false,
            available_version: None,
            notes: None,
            error: None,
        },
        Ok(Err(e)) => UpdateInfo {
            current_version: current,
            update_available: false,
            available_version: None,
            notes: None,
            error: Some(e),
        },
        Err(e) => UpdateInfo {
            current_version: current,
            update_available: false,
            available_version: None,
            notes: None,
            error: Some(format!("update check task failed: {e}")),
        },
    }
}

#[tauri::command]
async fn download_and_install_update(app: tauri::AppHandle) -> Result<bool, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        custom_updater::download_verify_and_launch_setup(&app_clone, &current)
    })
    .await
    .map_err(|e| format!("update task failed: {e}"))?
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
// ────────────────────────── Drafting Mode (nodera-cad) IPC ──────────────────────────
#[tauri::command]
fn cad_get_state(state: tauri::State<'_, AppState>) -> nodera_cad::CadStateSummary {
    state.drafting.lock().unwrap().summary()
}

#[tauri::command]
fn cad_query_viewport(
    state: tauri::State<'_, AppState>,
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
) -> Vec<nodera_cad::CadEntity> {
    let doc = state.drafting.lock().unwrap();
    doc.query_viewport(nodera_cad::BBox {
        min_x,
        min_y,
        max_x,
        max_y,
    })
}

#[tauri::command]
fn cad_add_entity(
    state: tauri::State<'_, AppState>,
    geom: nodera_cad::EntityGeom,
    layer: Option<String>,
) -> Result<nodera_cad::CadEntity, String> {
    state.drafting.lock().unwrap().add_entity(geom, layer)
}

#[tauri::command]
fn cad_delete_entities(state: tauri::State<'_, AppState>, ids: Vec<u64>) -> Vec<u64> {
    state.drafting.lock().unwrap().delete_entities(&ids)
}

#[tauri::command]
fn cad_snap_point(
    state: tauri::State<'_, AppState>,
    x: f64,
    y: f64,
    radius: f64,
    from_x: Option<f64>,
    from_y: Option<f64>,
    mask: nodera_cad::SnapMask,
) -> Option<nodera_cad::SnapResult> {
    let doc = state.drafting.lock().unwrap();
    let from = match (from_x, from_y) {
        (Some(fx), Some(fy)) => Some(nodera_cad::Point2::new(fx, fy)),
        _ => None,
    };
    nodera_cad::find_osnap(&doc, nodera_cad::Point2::new(x, y), radius, from, mask)
}

#[tauri::command]
fn cad_undo(state: tauri::State<'_, AppState>) -> bool {
    state.drafting.lock().unwrap().undo()
}

#[tauri::command]
fn cad_redo(state: tauri::State<'_, AppState>) -> bool {
    state.drafting.lock().unwrap().redo()
}

#[tauri::command]
fn cad_undo_mark(state: tauri::State<'_, AppState>) {
    state.drafting.lock().unwrap().push_undo_mark();
}

#[tauri::command]
fn cad_upsert_layer(state: tauri::State<'_, AppState>, layer: nodera_cad::CadLayer) {
    state.drafting.lock().unwrap().upsert_layer(layer);
}

#[tauri::command]
fn cad_set_current_layer(state: tauri::State<'_, AppState>, name: String) -> Result<(), String> {
    state.drafting.lock().unwrap().set_current_layer(&name)
}

#[tauri::command]
fn cad_delete_layer(state: tauri::State<'_, AppState>, name: String) -> Result<(), String> {
    state.drafting.lock().unwrap().delete_layer(&name)
}

#[tauri::command]
fn cad_set_units(state: tauri::State<'_, AppState>, units: nodera_cad::Units) {
    state.drafting.lock().unwrap().units = units;
}

#[tauri::command]
fn cad_extents(state: tauri::State<'_, AppState>) -> Option<nodera_cad::BBox> {
    state.drafting.lock().unwrap().extents()
}

#[tauri::command]
fn cad_clear_all(state: tauri::State<'_, AppState>) {
    let mut doc = state.drafting.lock().unwrap();
    let ids: Vec<u64> = doc.entities.keys().copied().collect();
    doc.delete_entities(&ids);
}

pub fn run() {
    let initial_file = extract_launch_nodera_arg();
    let app_state = AppState {
        launch_file: Mutex::new(initial_file),
        updater_warning: Mutex::new(None),
        drafting: Mutex::new(nodera_cad::CadDocument::default()),
    };

    let result = tauri::Builder::default()
        .manage(app_state)
        .setup(|_app| Ok(()))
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
            is_nodera_readonly,
            export_noderaview_dialog,
            export_interactive_html_dialog,
            import_floorplan_dialog,
            parse_dxf_text,
            cad_get_state,
            cad_query_viewport,
            cad_add_entity,
            cad_delete_entities,
            cad_snap_point,
            cad_undo,
            cad_redo,
            cad_undo_mark,
            cad_upsert_layer,
            cad_set_current_layer,
            cad_delete_layer,
            cad_set_units,
            cad_extents,
            cad_clear_all,
            import_vsdx_dialog,
            export_vsdx_dialog,
            export_diagram_dialog,
            render_diagram_svg,
            render_pages_svg,
            list_system_printers,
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
    fn tauri_conf_json_is_valid_and_uses_custom_updater() {
        let raw: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json"))
            .expect("valid tauri.conf.json");
        assert_eq!(
            raw["version"].as_str(),
            Some(env!("CARGO_PKG_VERSION")),
            "tauri.conf.json version must match Cargo.toml"
        );
        assert_eq!(raw["identifier"].as_str(), Some("com.nodera.app"));
        assert!(
            raw["plugins"]["updater"].is_null(),
            "stock tauri-plugin-updater must be removed in favor of custom_updater"
        );
        assert!(
            raw["bundle"]["createUpdaterArtifacts"].is_null(),
            "createUpdaterArtifacts must be removed"
        );
    }
}
