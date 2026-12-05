//! `nodera-io` — Native `.nodera` container, clean-room MS-VSDX (OPC + XML)
//! reader/writer, vector SVG/PNG/PDF exporters, and BOM (CSV + Excel `.xlsx`) generator.

pub mod bom;
pub mod dxf;
pub mod export;
pub mod nodera_format;
pub mod vsdx;

pub use bom::{build_bom, export_bom_csv, export_bom_xlsx, BomRow};
pub use dxf::{import_floorplan_from_path, parse_dxf_to_underlay};
pub use export::{export_pdf, export_png, export_svg, ExportBackground, ExportOptions};
pub use nodera_format::{load_nodera, save_nodera, NoderaManifest};
pub use vsdx::{export_vsdx, import_vsdx};
