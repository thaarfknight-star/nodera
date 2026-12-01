//! `nodera-core` — UI-independent document model, 2D CAD geometry,
//! data-driven stencil/port contracts, unlimited Undo/Redo command stack,
//! and Persian/Latin numeral utilities for Nodera.

pub mod command;
pub mod digits;
pub mod geometry;
pub mod model;
pub mod stencil;

pub use command::{CommandHistory, DocumentCommand};
pub use digits::{format_digits, DigitStyle};
pub use geometry::{Camera, GridConfig, Point, Rect, Size};
pub use model::{Connector, ConnectorKind, Document, Layer, Page, Shape, ShapeKind, ShapeStyle};
pub use stencil::{EquipmentMeta, FovConfig, PortDef, PortDirection, PortKind, StencilDef};
