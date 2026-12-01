//! Nodera Tauri v2 backend: bridges `nodera-core` (stencils, rack snapping, routing),
//! `nodera-io` (`.nodera`, MS-VSDX, SVG/PNG/PDF, BOM CSV/Excel), and `tauri-plugin-updater`.

use nodera_core::{
    builtin_stencils, create_from_template, list_templates, Document, StencilDef, TemplateInfo,
};
use nodera_io::{
    build_bom, export_bom_csv, export_bom_xlsx, export_pdf, export_png, export_svg, export_vsdx,
    import_vsdx, load_nodera, save_nodera, BomRow, ExportOptions,
};
use serde::Serialize;
use tauri_plugin_updater::UpdaterExt;

#[derive(Debug, Clone, Serialize)]
pub struct UpdateInfo {
    pub current_version: String,
    pub update_available: bool,
    pub available_version: Option<String>,
    pub notes: Option<String>,
    pub error: Option<String>,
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
fn save_nodera_dialog(doc: Document) -> Result<Option<String>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Nodera Diagram", &["nodera"])
        .set_file_name("diagram.nodera")
        .save_file()
    else {
        return Ok(None);
    };
    save_nodera(&path, &doc)?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
fn open_nodera_dialog() -> Result<Option<(String, Document)>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Nodera Diagram", &["nodera"])
        .pick_file()
    else {
        return Ok(None);
    };
    let doc = load_nodera(&path)?;
    Ok(Some((path.display().to_string(), doc)))
}

#[tauri::command]
fn import_vsdx_dialog() -> Result<Option<(String, Document)>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Visio Drawing", &["vsdx"])
        .pick_file()
    else {
        return Ok(None);
    };
    let doc = import_vsdx(&path)?;
    Ok(Some((path.display().to_string(), doc)))
}

#[tauri::command]
fn export_vsdx_dialog(doc: Document) -> Result<Option<String>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Visio Drawing", &["vsdx"])
        .set_file_name("diagram.vsdx")
        .save_file()
    else {
        return Ok(None);
    };
    export_vsdx(&path, &doc)?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
fn export_diagram_dialog(
    doc: Document,
    format: String,
    options: ExportOptions,
) -> Result<Option<String>, String> {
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
}

#[tauri::command]
fn get_bom_preview(doc: Document) -> Vec<BomRow> {
    build_bom(&doc)
}

#[tauri::command]
fn export_bom_dialog(doc: Document, format: String) -> Result<Option<String>, String> {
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
}

/// Check for updates using `tauri-plugin-updater` (same updater plugin as Nexora).
#[tauri::command]
async fn check_updates(app: tauri::AppHandle) -> UpdateInfo {
    let current = env!("CARGO_PKG_VERSION").to_string();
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
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(false);
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            get_builtin_stencils,
            get_templates,
            load_template,
            save_nodera_dialog,
            open_nodera_dialog,
            import_vsdx_dialog,
            export_vsdx_dialog,
            export_diagram_dialog,
            get_bom_preview,
            export_bom_dialog,
            check_updates,
            download_and_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nodera Tauri application");
}
