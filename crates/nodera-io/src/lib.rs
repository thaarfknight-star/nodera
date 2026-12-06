//! `nodera-io` — Native `.nodera` container, clean-room MS-VSDX (OPC + XML)
//! reader/writer, vector SVG/PNG/PDF exporters, CAD/PDF floor-plan importer,
//! standalone Read-Only HTML & EXE viewers, and BOM (CSV + Excel `.xlsx`) generator.

pub mod bom;
pub mod dxf;
pub mod export;
pub mod nodera_format;
pub mod viewer_html;
pub mod vsdx;

pub use bom::{build_bom, export_bom_csv, export_bom_xlsx, BomRow};
pub use dxf::{import_floorplan_from_path, parse_dxf_to_underlay};
pub use export::{export_pdf, export_png, export_svg, ExportBackground, ExportOptions};
pub use nodera_format::{
    export_standalone_readonly_exe, extract_embedded_doc_from_current_exe, is_nodera_file_readonly,
    load_nodera, save_nodera, save_nodera_readonly, NoderaManifest,
};
pub use viewer_html::export_interactive_html;
pub use vsdx::{export_vsdx, import_vsdx};
