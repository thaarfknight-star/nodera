//! `nodera-io` — Native `.nodera` (ZIP + compressed JSON) persistence,
//! plus Milestone 3+ importers/exporters (MS-VSDX, SVG, PNG, PDF, BOM CSV/XLSX).

pub mod nodera_format;

pub use nodera_format::{load_nodera, save_nodera, NoderaManifest};
