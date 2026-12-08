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
use tauri::Manager;
mod custom_updater;

#[derive(Default)]
struct AppState {
    launch_file: Mutex<Option<String>>,
    updater_warning: Mutex<Option<String>>,
    drafting: Mutex<nodera_cad::CadDocument>,
    scene3d: Mutex<nodera_3d::Scene3D>,
    saved_window_bounds: Mutex<Option<(i32, i32, u32, u32)>>,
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

#[tauri::command]
fn cad_move(state: tauri::State<'_, AppState>, ids: Vec<u64>, dx: f64, dy: f64) -> Vec<u64> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::move_entities(&mut doc, &ids, dx, dy)
}

#[tauri::command]
fn cad_copy(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    dx: f64,
    dy: f64,
) -> Vec<nodera_cad::CadEntity> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::copy_entities(&mut doc, &ids, dx, dy)
}

#[tauri::command]
fn cad_rotate(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    center: nodera_cad::Point2,
    angle_rad: f64,
) -> Vec<u64> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::rotate_entities(&mut doc, &ids, center, angle_rad)
}

#[tauri::command]
fn cad_scale(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    base: nodera_cad::Point2,
    factor: f64,
) -> Result<Vec<u64>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::scale_entities(&mut doc, &ids, base, factor)
}

#[tauri::command]
fn cad_mirror(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    axis_a: nodera_cad::Point2,
    axis_b: nodera_cad::Point2,
    erase_source: bool,
) -> Vec<nodera_cad::CadEntity> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::mirror_entities(&mut doc, &ids, axis_a, axis_b, erase_source)
}

#[tauri::command]
fn cad_offset(
    state: tauri::State<'_, AppState>,
    id: u64,
    distance: f64,
    side_point: nodera_cad::Point2,
) -> Result<nodera_cad::CadEntity, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::offset_entity(&mut doc, id, distance, side_point)
}

#[tauri::command]
fn cad_trim(
    state: tauri::State<'_, AppState>,
    target_id: u64,
    pick_pt: nodera_cad::Point2,
    cutting_ids: Vec<u64>,
) -> Result<Vec<nodera_cad::CadEntity>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::trim_entity(&mut doc, target_id, pick_pt, &cutting_ids)
}

#[tauri::command]
fn cad_extend(
    state: tauri::State<'_, AppState>,
    target_id: u64,
    pick_pt: nodera_cad::Point2,
    boundary_ids: Vec<u64>,
) -> Result<nodera_cad::CadEntity, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::extend_entity(&mut doc, target_id, pick_pt, &boundary_ids)
}

#[tauri::command]
fn cad_fillet(
    state: tauri::State<'_, AppState>,
    id1: u64,
    id2: u64,
    radius: f64,
) -> Result<Option<nodera_cad::CadEntity>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::fillet_entities(&mut doc, id1, id2, radius)
}

#[tauri::command]
fn cad_chamfer(
    state: tauri::State<'_, AppState>,
    id1: u64,
    id2: u64,
    dist1: f64,
    dist2: f64,
) -> Result<Option<nodera_cad::CadEntity>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::chamfer_entities(&mut doc, id1, id2, dist1, dist2)
}

#[tauri::command]
fn cad_break(
    state: tauri::State<'_, AppState>,
    id: u64,
    p1: nodera_cad::Point2,
    p2: nodera_cad::Point2,
) -> Result<Vec<nodera_cad::CadEntity>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::break_entity(&mut doc, id, p1, p2)
}

#[tauri::command]
fn cad_join(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
) -> Result<nodera_cad::CadEntity, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::join_entities(&mut doc, &ids)
}

#[tauri::command]
fn cad_explode(state: tauri::State<'_, AppState>, ids: Vec<u64>) -> Vec<nodera_cad::CadEntity> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::explode_entities(&mut doc, &ids)
}

#[tauri::command]
fn cad_stretch(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    window: nodera_cad::BBox,
    dx: f64,
    dy: f64,
) -> Vec<u64> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::stretch_entities(&mut doc, &ids, window, dx, dy)
}

#[tauri::command]
fn cad_array_rect(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    rows: usize,
    cols: usize,
    row_spacing: f64,
    col_spacing: f64,
) -> Vec<nodera_cad::CadEntity> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::array_rectangular(&mut doc, &ids, rows, cols, row_spacing, col_spacing)
}

#[tauri::command]
fn cad_array_polar(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    center: nodera_cad::Point2,
    count: usize,
    total_angle_rad: f64,
    rotate_items: bool,
) -> Vec<nodera_cad::CadEntity> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::array_polar(&mut doc, &ids, center, count, total_angle_rad, rotate_items)
}

#[tauri::command]
fn cad_array_path(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    path_id: u64,
    count: usize,
) -> Result<Vec<nodera_cad::CadEntity>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::array_path(&mut doc, &ids, path_id, count)
}

#[tauri::command]
fn cad_align(
    state: tauri::State<'_, AppState>,
    ids: Vec<u64>,
    src1: nodera_cad::Point2,
    dst1: nodera_cad::Point2,
    src2: nodera_cad::Point2,
    dst2: nodera_cad::Point2,
    scale_to_fit: bool,
) -> Result<Vec<u64>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::align_entities(&mut doc, &ids, src1, dst1, src2, dst2, scale_to_fit)
}

#[tauri::command]
fn cad_lengthen(
    state: tauri::State<'_, AppState>,
    id: u64,
    value: f64,
    is_total: bool,
    pick_pt: nodera_cad::Point2,
) -> Result<nodera_cad::CadEntity, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::lengthen_entity(&mut doc, id, value, is_total, pick_pt)
}

#[tauri::command]
fn cad_divide(
    state: tauri::State<'_, AppState>,
    id: u64,
    segments: usize,
) -> Result<Vec<nodera_cad::CadEntity>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::divide_entity(&mut doc, id, segments)
}

#[tauri::command]
fn cad_measure(
    state: tauri::State<'_, AppState>,
    id: u64,
    interval: f64,
) -> Result<Vec<nodera_cad::CadEntity>, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::measure_entity(&mut doc, id, interval)
}

#[tauri::command]
fn cad_match_props(
    state: tauri::State<'_, AppState>,
    source_id: u64,
    target_ids: Vec<u64>,
) -> Result<usize, String> {
    let mut doc = state.drafting.lock().unwrap();
    doc.match_properties(source_id, &target_ids)
}

#[tauri::command]
fn cad_pedit(
    state: tauri::State<'_, AppState>,
    id: u64,
    op: nodera_cad::PeditOp,
) -> Result<nodera_cad::CadEntity, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::pedit_entity(&mut doc, id, op)
}

#[tauri::command]
fn cad_get_grips(state: tauri::State<'_, AppState>, id: u64) -> Vec<nodera_cad::GripPoint> {
    let doc = state.drafting.lock().unwrap();
    nodera_cad::get_entity_grips(&doc, id)
}

#[tauri::command]
fn cad_move_grip(
    state: tauri::State<'_, AppState>,
    id: u64,
    grip_index: usize,
    new_pos: nodera_cad::Point2,
) -> Result<nodera_cad::CadEntity, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::move_grip(&mut doc, id, grip_index, new_pos)
}

#[tauri::command]
fn cad_pick_candidates(
    state: tauri::State<'_, AppState>,
    pt: nodera_cad::Point2,
    tolerance: f64,
) -> Vec<u64> {
    let doc = state.drafting.lock().unwrap();
    nodera_cad::pick_candidates(&doc, pt, tolerance)
}

#[tauri::command]
fn cad_quick_select(
    state: tauri::State<'_, AppState>,
    layer: Option<String>,
    geom_kind: Option<String>,
) -> Vec<u64> {
    let doc = state.drafting.lock().unwrap();
    nodera_cad::quick_select(&doc, layer.as_deref(), geom_kind.as_deref())
}

#[tauri::command]
fn cad_set_dim_style(state: tauri::State<'_, AppState>, style: nodera_cad::DimStyle) {
    state.drafting.lock().unwrap().set_dim_style(style);
}

#[tauri::command]
fn toggle_workarea_maximize(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
) -> Result<bool, String> {
    let mut saved = state.saved_window_bounds.lock().unwrap();
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    }
    if let Some((x, y, w, h)) = saved.take() {
        let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            x, y,
        )));
        let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(w, h)));
        return Ok(false);
    }
    if let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size()) {
        *saved = Some((pos.x, pos.y, size.width, size.height));
    }
    if let Ok(Some(mon)) = window.current_monitor() {
        let wa = mon.work_area();
        let _ = window.set_position(tauri::Position::Physical(wa.position));
        let _ = window.set_size(tauri::Size::Physical(wa.size));
        Ok(true)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn cad_define_block(
    state: tauri::State<'_, AppState>,
    name: String,
    base_point: nodera_cad::Point2,
    entity_ids: Vec<u64>,
) -> Result<nodera_cad::BlockDef, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::define_block(&mut doc, name, base_point, &entity_ids)
}

#[tauri::command]
fn cad_insert_block(
    state: tauri::State<'_, AppState>,
    block_name: String,
    pos: nodera_cad::Point2,
    scale: f64,
    rotation: f64,
    attribute_tag: Option<String>,
) -> Result<nodera_cad::CadEntity, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::insert_block(&mut doc, &block_name, pos, scale, rotation, attribute_tag)
}

#[tauri::command]
fn cad_upsert_layout(state: tauri::State<'_, AppState>, layout: nodera_cad::CadLayout) {
    state.drafting.lock().unwrap().upsert_layout(layout);
}

#[tauri::command]
fn cad_export_dxf(state: tauri::State<'_, AppState>) -> String {
    let doc = state.drafting.lock().unwrap();
    nodera_cad::export_dxf_2013(&doc)
}

#[tauri::command]
fn cad_import_dxf(state: tauri::State<'_, AppState>, content: String) -> Result<usize, String> {
    let mut doc = state.drafting.lock().unwrap();
    nodera_cad::import_dxf_2013(&mut doc, &content)
}

#[tauri::command]
fn cad_export_svg(state: tauri::State<'_, AppState>, layout_name: Option<String>) -> String {
    let doc = state.drafting.lock().unwrap();
    nodera_cad::export_svg(&doc, layout_name.as_deref())
}

#[tauri::command]
fn cad_save_nodcad(state: tauri::State<'_, AppState>) -> Result<String, String> {
    let doc = state.drafting.lock().unwrap();
    serde_json::to_string_pretty(&doc.to_nodcad_file()).map_err(|e| e.to_string())
}

#[tauri::command]
fn cad_load_nodcad(state: tauri::State<'_, AppState>, json: String) -> Result<usize, String> {
    let parsed: nodera_cad::NodCadFile =
        serde_json::from_str(&json).map_err(|e| format!("Invalid .nodcad file: {e}"))?;
    let count = parsed.entities.len();
    state.drafting.lock().unwrap().load_nodcad_file(parsed);
    Ok(count)
}

#[tauri::command]
fn n3d_get_scene(state: tauri::State<'_, AppState>) -> nodera_3d::SceneSnapshot {
    state.scene3d.lock().unwrap().snapshot()
}

#[tauri::command]
fn n3d_add_primitive(
    state: tauri::State<'_, AppState>,
    name: String,
    spec: nodera_3d::PrimitiveSpec,
    position: nodera_3d::Vec3,
    material: nodera_3d::PbrMaterial,
) -> nodera_3d::SceneNode {
    state
        .scene3d
        .lock()
        .unwrap()
        .add_primitive(name, spec, position, material)
}

#[tauri::command]
fn n3d_delete_nodes(state: tauri::State<'_, AppState>, ids: Vec<u64>) -> Vec<u64> {
    state.scene3d.lock().unwrap().delete_nodes(&ids)
}

#[tauri::command]
fn n3d_transform_node(
    state: tauri::State<'_, AppState>,
    id: u64,
    position: nodera_3d::Vec3,
    rotation_deg: nodera_3d::Vec3,
    scale: nodera_3d::Vec3,
) -> Result<nodera_3d::SceneNode, String> {
    state
        .scene3d
        .lock()
        .unwrap()
        .transform_node(id, position, rotation_deg, scale)
}

#[tauri::command]
fn n3d_update_material(
    state: tauri::State<'_, AppState>,
    id: u64,
    material: nodera_3d::PbrMaterial,
) -> Result<nodera_3d::SceneNode, String> {
    state.scene3d.lock().unwrap().update_material(id, material)
}

#[tauri::command]
fn n3d_toggle_node_flag(
    state: tauri::State<'_, AppState>,
    id: u64,
    field: String,
) -> Result<nodera_3d::SceneNode, String> {
    state.scene3d.lock().unwrap().toggle_flag(id, &field)
}

#[tauri::command]
fn n3d_duplicate_node(
    state: tauri::State<'_, AppState>,
    id: u64,
) -> Result<nodera_3d::SceneNode, String> {
    state.scene3d.lock().unwrap().duplicate_node(id)
}

#[tauri::command]
fn n3d_get_mesh(state: tauri::State<'_, AppState>, id: u64) -> Option<nodera_3d::MeshData> {
    state
        .scene3d
        .lock()
        .unwrap()
        .nodes
        .get(&id)
        .and_then(|n| n.mesh())
}

#[tauri::command]
fn n3d_undo(state: tauri::State<'_, AppState>) -> bool {
    state.scene3d.lock().unwrap().undo()
}

#[tauri::command]
fn n3d_redo(state: tauri::State<'_, AppState>) -> bool {
    state.scene3d.lock().unwrap().redo()
}

#[tauri::command]
fn n3d_clear_scene(state: tauri::State<'_, AppState>) {
    let mut s = state.scene3d.lock().unwrap();
    let ids: Vec<u64> = s.nodes.keys().copied().collect();
    s.delete_nodes(&ids);
}

#[tauri::command]
fn n3d_add_building(
    state: tauri::State<'_, AppState>,
    name: String,
    spec: nodera_3d::BuildingSpec,
    position: nodera_3d::Vec3,
    rotation_deg: nodera_3d::Vec3,
    material: nodera_3d::PbrMaterial,
) -> nodera_3d::SceneNode {
    state
        .scene3d
        .lock()
        .unwrap()
        .add_building(name, spec, position, rotation_deg, material)
}

#[tauri::command]
fn n3d_add_wall_opening(
    state: tauri::State<'_, AppState>,
    wall_id: u64,
    opening: nodera_3d::WallOpening,
) -> Result<nodera_3d::SceneNode, String> {
    state
        .scene3d
        .lock()
        .unwrap()
        .add_wall_opening(wall_id, opening)
}

#[tauri::command]
fn n3d_add_equipment(
    state: tauri::State<'_, AppState>,
    name: String,
    equip: nodera_3d::EquipmentKind,
    position: nodera_3d::Vec3,
    rotation_deg: nodera_3d::Vec3,
    material: nodera_3d::PbrMaterial,
) -> nodera_3d::SceneNode {
    state
        .scene3d
        .lock()
        .unwrap()
        .add_equipment(name, equip, position, rotation_deg, material)
}

#[tauri::command]
fn n3d_extrude_from_drafting(
    state: tauri::State<'_, AppState>,
    wall_height: f32,
    wall_thickness: f32,
) -> Result<usize, String> {
    let cad = state.drafting.lock().unwrap();
    let unit_to_m = match cad.units {
        nodera_cad::Units::Mm => 0.001_f32,
        nodera_cad::Units::Cm => 0.01_f32,
        nodera_cad::Units::M => 1.0_f32,
        nodera_cad::Units::Inch => 0.0254_f32,
        nodera_cad::Units::Ft => 0.3048_f32,
    };
    let h = wall_height.clamp(0.8, 12.0);
    let t = wall_thickness.clamp(0.08, 0.8);

    let ext = cad
        .extents()
        .ok_or_else(|| "Drafting plan is empty — draw walls in Drafting Mode first.".to_string())?;
    let cx = ((ext.min_x + ext.max_x) * 0.5) as f32 * unit_to_m;
    let cz = -((ext.min_y + ext.max_y) * 0.5) as f32 * unit_to_m;
    let floor_w = (((ext.max_x - ext.min_x) as f32) * unit_to_m + 2.0).max(4.0);
    let floor_d = (((ext.max_y - ext.min_y) as f32) * unit_to_m + 2.0).max(4.0);

    let presets = nodera_3d::PbrMaterial::presets();
    let wall_mat = presets[0].clone();
    let rack_mat = presets[4].clone();
    let cam_mat = presets[3].clone();

    let mut scene = state.scene3d.lock().unwrap();
    let mut created = 0usize;

    scene.add_building(
        "Extruded Floor Slab".into(),
        nodera_3d::BuildingSpec::FloorSlab {
            width: floor_w,
            depth: floor_d,
            thickness: 0.14,
        },
        nodera_3d::Vec3::new(0.0, -0.07, 0.0),
        nodera_3d::Vec3::ZERO,
        wall_mat.clone(),
    );
    created += 1;

    let add_seg_wall = |scene: &mut nodera_3d::Scene3D,
                        created: &mut usize,
                        ax: f64,
                        ay: f64,
                        bx: f64,
                        by: f64| {
        let x1 = ax as f32 * unit_to_m - cx;
        let z1 = -(ay as f32) * unit_to_m - cz;
        let x2 = bx as f32 * unit_to_m - cx;
        let z2 = -(by as f32) * unit_to_m - cz;
        let dx = x2 - x1;
        let dz = z2 - z1;
        let len = dx.hypot(dz);
        if len < 0.08 {
            return;
        }
        let yaw_deg = (-dz).atan2(dx).to_degrees();
        scene.add_building(
            format!("Wall {}", *created),
            nodera_3d::BuildingSpec::Wall {
                length: len,
                height: h,
                thickness: t,
                openings: Vec::new(),
            },
            nodera_3d::Vec3::new((x1 + x2) * 0.5, h * 0.5, (z1 + z2) * 0.5),
            nodera_3d::Vec3::new(0.0, yaw_deg, 0.0),
            wall_mat.clone(),
        );
        *created += 1;
    };

    for ent in cad.entities.values() {
        if !cad.is_layer_visible(&ent.layer) {
            continue;
        }
        match &ent.geom {
            nodera_cad::EntityGeom::Line { start, end } => {
                add_seg_wall(&mut scene, &mut created, start.x, start.y, end.x, end.y);
            }
            nodera_cad::EntityGeom::Polyline {
                vertices, closed, ..
            } if vertices.len() >= 2 => {
                let n = vertices.len();
                let count = if *closed { n } else { n - 1 };
                for i in 0..count {
                    let a = vertices[i];
                    let b = vertices[(i + 1) % n];
                    add_seg_wall(&mut scene, &mut created, a.x, a.y, b.x, b.y);
                }
            }
            nodera_cad::EntityGeom::BlockInsert {
                block_name,
                pos,
                rotation,
                ..
            } => {
                let wx = pos.x as f32 * unit_to_m - cx;
                let wz = -(pos.y as f32) * unit_to_m - cz;
                let yaw = rotation.to_degrees() as f32;
                let eq = match block_name.as_str() {
                    "RACK_19" => Some((nodera_3d::EquipmentKind::Rack19U42, 1.0, &rack_mat)),
                    "SWITCH_24" => Some((nodera_3d::EquipmentKind::Switch24, 1.1, &rack_mat)),
                    "CAMERA_BULLET" => {
                        Some((nodera_3d::EquipmentKind::CameraBullet, h - 0.35, &cam_mat))
                    }
                    "CAMERA_DOME" => {
                        Some((nodera_3d::EquipmentKind::CameraDome, h - 0.12, &cam_mat))
                    }
                    _ => None,
                };
                if let Some((kind, y_pos, mat)) = eq {
                    scene.add_equipment(
                        format!("{block_name} 3D"),
                        kind,
                        nodera_3d::Vec3::new(wx, y_pos, wz),
                        nodera_3d::Vec3::new(0.0, yaw, 0.0),
                        mat.clone(),
                    );
                    created += 1;
                }
            }
            _ => {}
        }
    }

    Ok(created)
}

#[tauri::command]
fn n3d_update_meta(
    state: tauri::State<'_, AppState>,
    id: u64,
    meta: nodera_3d::DeviceMeta,
) -> Result<nodera_3d::SceneNode, String> {
    state.scene3d.lock().unwrap().update_meta(id, meta)
}

#[tauri::command]
fn n3d_analyze_coverage(
    state: tauri::State<'_, AppState>,
    grid_step_m: f32,
) -> nodera_3d::CoverageReport {
    let scene = state.scene3d.lock().unwrap();
    nodera_3d::analyze_coverage(&scene, grid_step_m)
}

#[tauri::command]
fn n3d_add_cable(
    state: tauri::State<'_, AppState>,
    from_id: u64,
    to_id: u64,
    cable_type: String,
    tray_y: f32,
) -> Result<nodera_3d::CableRun3D, String> {
    state
        .scene3d
        .lock()
        .unwrap()
        .add_cable(from_id, to_id, cable_type, tray_y)
}

#[tauri::command]
fn n3d_delete_cable(state: tauri::State<'_, AppState>, cable_id: u64) -> bool {
    state.scene3d.lock().unwrap().delete_cable(cable_id)
}

#[tauri::command]
fn n3d_export_obj(state: tauri::State<'_, AppState>) -> String {
    let scene = state.scene3d.lock().unwrap();
    nodera_3d::export_obj(&scene)
}

#[tauri::command]
fn n3d_export_stl(state: tauri::State<'_, AppState>) -> String {
    let scene = state.scene3d.lock().unwrap();
    nodera_3d::export_stl(&scene)
}

#[tauri::command]
fn n3d_export_gltf(state: tauri::State<'_, AppState>) -> String {
    let scene = state.scene3d.lock().unwrap();
    nodera_3d::export_gltf(&scene)
}

pub fn run() {
    let initial_file = extract_launch_nodera_arg();
    let app_state = AppState {
        launch_file: Mutex::new(initial_file),
        updater_warning: Mutex::new(None),
        drafting: Mutex::new(nodera_cad::CadDocument::default()),
        scene3d: Mutex::new(nodera_3d::Scene3D::default()),
        saved_window_bounds: Mutex::new(None),
    };

    let result = tauri::Builder::default()
        .manage(app_state)
        .setup(|app| {
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(Some(mon)) = win.current_monitor() {
                    let wa = mon.work_area();
                    if let Ok(size) = win.outer_size() {
                        let clamped_w = size.width.min(wa.size.width);
                        let clamped_h = size.height.min(wa.size.height);
                        if clamped_w != size.width || clamped_h != size.height {
                            let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
                                clamped_w, clamped_h,
                            )));
                            let _ = win.center();
                        }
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
            cad_move,
            cad_copy,
            cad_rotate,
            cad_scale,
            cad_mirror,
            cad_offset,
            cad_trim,
            cad_extend,
            cad_fillet,
            cad_chamfer,
            cad_break,
            cad_join,
            cad_explode,
            cad_stretch,
            cad_array_rect,
            cad_array_polar,
            cad_array_path,
            cad_align,
            cad_lengthen,
            cad_divide,
            cad_measure,
            cad_match_props,
            cad_pedit,
            cad_get_grips,
            cad_move_grip,
            cad_pick_candidates,
            cad_quick_select,
            cad_set_dim_style,
            toggle_workarea_maximize,
            cad_define_block,
            cad_insert_block,
            cad_upsert_layout,
            cad_export_dxf,
            cad_import_dxf,
            cad_export_svg,
            cad_save_nodcad,
            cad_load_nodcad,
            n3d_get_scene,
            n3d_add_primitive,
            n3d_delete_nodes,
            n3d_transform_node,
            n3d_update_material,
            n3d_toggle_node_flag,
            n3d_duplicate_node,
            n3d_get_mesh,
            n3d_undo,
            n3d_redo,
            n3d_clear_scene,
            n3d_add_building,
            n3d_add_wall_opening,
            n3d_add_equipment,
            n3d_extrude_from_drafting,
            n3d_update_meta,
            n3d_analyze_coverage,
            n3d_add_cable,
            n3d_delete_cable,
            n3d_export_obj,
            n3d_export_stl,
            n3d_export_gltf,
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
