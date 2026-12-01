//! `nodera-core` — UI-independent document model, 2D CAD geometry,
//! data-driven stencil/port library, 19" rack elevation snapping,
//! smart connector routing, unlimited Undo/Redo command stack,
//! and Persian/Latin numeral utilities for Nodera.

pub mod command;
pub mod digits;
pub mod geometry;
pub mod library;
pub mod model;
pub mod rack;
pub mod routing;
pub mod stencil;
pub mod templates;

pub use command::{CommandHistory, DocumentCommand};
pub use digits::{format_digits, DigitStyle};
pub use geometry::{Camera, GridConfig, Point, Rect, Size};
pub use library::{builtin_stencils, find_stencil, search_stencils};
pub use model::{
    Connector, ConnectorEndpoint, ConnectorKind, Document, Layer, LinkMedia, Page, Shape, ShapeId,
    ShapeKind, ShapeStyle,
};
pub use rack::{snap_unit_to_rack, summarize_rack, RackSummary};
pub use routing::{format_connector_label, media_style, resolve_endpoint, route_connector};
pub use stencil::{
    EquipmentMeta, FovConfig, PortDef, PortDirection, PortKind, StencilCategory, StencilDef,
    VectorPrimitive,
};
pub use templates::{create_from_template, list_templates, TemplateInfo};
