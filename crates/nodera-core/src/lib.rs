//! `nodera-core` — UI-independent document model, 2D CAD geometry,
//! data-driven stencil/port library, 19" rack elevation snapping,
//! smart connector routing, unlimited Undo/Redo command stack,
//! and Persian/Latin numeral utilities for Nodera.

pub mod command;
pub mod digits;
pub mod geometry;
pub mod library;
pub mod model;
pub mod network;
pub mod rack;
pub mod routing;
pub mod stencil;
pub mod templates;

pub use command::{CommandHistory, DocumentCommand};
pub use digits::{format_digits, DigitStyle};
pub use geometry::{Camera, GridConfig, Point, Rect, Size};
pub use library::{builtin_stencils, find_stencil, search_stencils};
pub use model::{
    CableType, CadEntity, CadEntityKind, Connector, ConnectorEndpoint, ConnectorKind, Document,
    FloorPlanUnderlay, Layer, LinkMedia, Page, Shape, ShapeId, ShapeKind, ShapeStyle,
};
pub use network::{
    infer_device_role, ping, test_cameras_to_nvr, trace_path, validate_network, CameraNvrTestRow,
    IssueSeverity, LinkEvaluation, LinkHealthStatus, NetworkIssue, NetworkValidationReport,
    PathHop, PathTraceResult, PingResult, SwitchPoeUsage,
};
pub use rack::{snap_unit_to_rack, summarize_rack, RackSummary};
pub use routing::{
    cable_visual_style, detect_cable_type, format_connector_label,
    format_connector_label_with_cable, media_style, migrate_legacy_connector_ports,
    resolve_effective_cable_type, resolve_endpoint, route_connector, route_page_connectors,
    validate_port_connection, CableVisualStyle,
};
pub use stencil::{
    CctvSpec, DeviceRole, EquipmentMeta, FovConfig, LensKind, PortDef, PortDirection, PortKind,
    PortMode, PortNetConfig, StencilCategory, StencilDef, VectorPrimitive,
};
pub use templates::{create_from_template, list_templates, TemplateInfo};
