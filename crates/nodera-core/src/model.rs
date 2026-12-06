use serde::{Deserialize, Serialize};

use crate::geometry::{Camera, GridConfig, Point, Rect};
use crate::stencil::{EquipmentMeta, FovConfig};

pub type ShapeId = u64;
pub type ConnectorId = u64;
pub type PageId = u64;
pub type LayerId = u64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ShapeKind {
    Rectangle,
    RoundedRect,
    Ellipse,
    Diamond,
    Text,
    Stencil,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShapeStyle {
    pub fill: [u8; 4],
    pub stroke: [u8; 4],
    pub stroke_width: f32,
    pub corner_radius: f32,
    pub shadow: bool,
    pub text_color: [u8; 4],
    pub font_size: f32,
    pub font_family: String,
    pub use_theme_colors: bool,
}

impl Default for ShapeStyle {
    fn default() -> Self {
        Self {
            fill: [18, 22, 34, 240],
            stroke: [22, 139, 255, 255], // Signal Blue #168BFF
            stroke_width: 1.8,
            corner_radius: 10.0,
            shadow: false,
            text_color: [244, 247, 251, 255], // Soft White #F4F7FB
            font_size: 14.0,
            font_family: "Vazirmatn".to_string(),
            use_theme_colors: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Shape {
    pub id: ShapeId,
    pub kind: ShapeKind,
    pub stencil_id: Option<String>,
    pub rect: Rect,
    pub rotation_deg: f32,
    pub layer_id: LayerId,
    pub group_id: Option<u64>,
    pub text: String,
    pub style: ShapeStyle,
    pub meta: EquipmentMeta,
    pub fov: Option<FovConfig>,
}

impl Shape {
    pub fn new_basic(id: ShapeId, kind: ShapeKind, rect: Rect, layer_id: LayerId) -> Self {
        let default_text = match kind {
            ShapeKind::Text => "متن نمونه / Text".to_string(),
            _ => String::new(),
        };
        Self {
            id,
            kind,
            stencil_id: None,
            rect,
            rotation_deg: 0.0,
            layer_id,
            group_id: None,
            text: default_text,
            style: ShapeStyle::default(),
            meta: EquipmentMeta {
                active: true,
                ..Default::default()
            },
            fov: None,
        }
    }

    /// Standard 4-edge anchor ports for basic shapes (stencils override with hardware ports).
    pub fn default_anchor_points(&self) -> [Point; 4] {
        [
            self.rect.normalized_point(0.5, 0.0),
            self.rect.normalized_point(1.0, 0.5),
            self.rect.normalized_point(0.5, 1.0),
            self.rect.normalized_point(0.0, 0.5),
        ]
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ConnectorKind {
    Straight,
    Orthogonal,
    Curved,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LinkMedia {
    Utp,
    Fiber,
    Serial,
    Wireless,
    Vpn,
    Power,
}

/// Explicit physical cable or wireless link type for a connector.
/// Defaults to `Auto` so legacy `.nodera` files deserialize cleanly without breaking.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum CableType {
    #[default]
    Auto,
    Cat5e,
    Cat6,
    Cat6a,
    Poe,
    FiberSM,
    FiberMM,
    Coaxial,
    Console,
    Usb,
    Power,
    WirelessWifi,
    WirelessPtP,
}

impl CableType {
    /// Map a concrete `CableType` to its legacy/coarse `LinkMedia` category.
    pub fn to_link_media(self) -> Option<LinkMedia> {
        match self {
            Self::Auto => None,
            Self::Cat5e | Self::Cat6 | Self::Cat6a | Self::Poe | Self::Coaxial => {
                Some(LinkMedia::Utp)
            }
            Self::FiberSM | Self::FiberMM => Some(LinkMedia::Fiber),
            Self::Console | Self::Usb => Some(LinkMedia::Serial),
            Self::Power => Some(LinkMedia::Power),
            Self::WirelessWifi | Self::WirelessPtP => Some(LinkMedia::Wireless),
        }
    }

    /// Fallback concrete `CableType` derived from a legacy `LinkMedia`.
    pub fn from_link_media(media: LinkMedia) -> Self {
        match media {
            LinkMedia::Utp => Self::Cat6,
            LinkMedia::Fiber => Self::FiberSM,
            LinkMedia::Serial => Self::Console,
            LinkMedia::Wireless => Self::WirelessWifi,
            LinkMedia::Vpn => Self::WirelessPtP,
            LinkMedia::Power => Self::Power,
        }
    }

    /// Default link speed label suggested when creating a connector of this cable type.
    pub fn default_speed(self) -> &'static str {
        match self {
            Self::Auto | Self::Cat5e | Self::Cat6 => "1G",
            Self::Cat6a => "10G",
            Self::Poe => "1G PoE",
            Self::FiberSM => "10G SM",
            Self::FiberMM => "10G MM",
            Self::Coaxial => "Coax",
            Self::Console => "9600 bps",
            Self::Usb => "USB 3.0",
            Self::Power => "AC/DC",
            Self::WirelessWifi => "Wi-Fi 6",
            Self::WirelessPtP => "PtP RF",
        }
    }

    /// Returns `true` for wireless RF link types (`WirelessWifi` or `WirelessPtP`).
    pub fn is_wireless(self) -> bool {
        matches!(self, Self::WirelessWifi | Self::WirelessPtP)
    }

    /// Returns `true` for copper twisted-pair Ethernet cables subject to the 100m IEEE 802.3 limit.
    pub fn is_copper_ethernet(self) -> bool {
        matches!(self, Self::Cat5e | Self::Cat6 | Self::Cat6a | Self::Poe)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ConnectorEndpoint {
    pub shape_id: ShapeId,
    pub port_id: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Connector {
    pub id: ConnectorId,
    pub kind: ConnectorKind,
    pub media: LinkMedia,
    #[serde(default)]
    pub cable_type: CableType,
    #[serde(default = "default_true")]
    pub show_cable_badge: bool,
    pub from: ConnectorEndpoint,
    pub to: ConnectorEndpoint,
    pub label: String,
    pub speed_label: String,
    pub vlan: String,
    pub length_meters: Option<f32>,
    pub color: [u8; 4],
    pub width: f32,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub manual_points: Vec<Point>,
}

fn default_layer_opacity() -> f32 {
    1.0
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Layer {
    pub id: LayerId,
    pub name: String,
    pub visible: bool,
    pub locked: bool,
    #[serde(default = "default_layer_opacity")]
    pub opacity: f32,
    #[serde(default)]
    pub floor_plan: Option<FloorPlanUnderlay>,
}

fn default_underlay_opacity() -> f32 {
    0.55
}

fn default_pixels_per_meter() -> f32 {
    40.0
}

/// Optional CAD (`.dxf`) or architectural floor plan (`.svg`, `.png`, `.jpg`, `.webp`)
/// attached beneath a page's shapes and cables.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FloorPlanUnderlay {
    pub name: String,
    pub format: String,
    pub data_url: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    #[serde(default = "default_underlay_opacity")]
    pub opacity: f32,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default = "default_true")]
    pub locked: bool,
    #[serde(default = "default_true")]
    pub invert_in_dark: bool,
    #[serde(default = "default_pixels_per_meter")]
    pub pixels_per_meter: f32,
    #[serde(default)]
    pub entity_count: Option<u32>,
    #[serde(default)]
    pub pdf_page: Option<u32>,
    #[serde(default)]
    pub pdf_total_pages: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CadEntityKind {
    Wall,
    Line,
    Rect,
    Circle,
    Door,
    Window,
    Column,
    Stair,
    Dimension,
    Label,
}

fn default_cad_thickness() -> f32 {
    8.0
}

/// Basic 2D AutoCAD-style architectural drafting entity stored on a Page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CadEntity {
    pub id: u64,
    pub kind: CadEntityKind,
    pub layer_id: LayerId,
    pub x1: f32,
    pub y1: f32,
    pub x2: f32,
    pub y2: f32,
    #[serde(default = "default_cad_thickness")]
    pub thickness: f32,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub color: Option<[u8; 4]>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Page {
    pub id: PageId,
    pub name: String,
    pub layers: Vec<Layer>,
    pub shapes: Vec<Shape>,
    pub connectors: Vec<Connector>,
    pub camera: Camera,
    #[serde(default)]
    pub floor_plan: Option<FloorPlanUnderlay>,
    #[serde(default)]
    pub cad_entities: Vec<CadEntity>,
}

impl Page {
    pub fn new(id: PageId, name: impl Into<String>) -> Self {
        Self {
            id,
            name: name.into(),
            layers: vec![Layer {
                id: 1,
                name: "Layer 1".to_string(),
                visible: true,
                locked: false,
                opacity: 1.0,
                floor_plan: None,
            }],
            shapes: Vec::new(),
            connectors: Vec::new(),
            camera: Camera::default(),
            floor_plan: None,
            cad_entities: Vec::new(),
        }
    }

    pub fn hit_test(&self, world_pt: Point) -> Option<ShapeId> {
        // Iterate in reverse Z-order so topmost shape wins
        for shape in self.shapes.iter().rev() {
            let layer_ok = self
                .layers
                .iter()
                .find(|l| l.id == shape.layer_id)
                .map(|l| l.visible && !l.locked)
                .unwrap_or(true);
            if layer_ok && shape.rect.contains(world_pt) {
                return Some(shape.id);
            }
        }
        None
    }

    pub fn shape_mut(&mut self, id: ShapeId) -> Option<&mut Shape> {
        self.shapes.iter_mut().find(|s| s.id == id)
    }

    pub fn shape(&self, id: ShapeId) -> Option<&Shape> {
        self.shapes.iter().find(|s| s.id == id)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Document {
    pub schema_version: u32,
    pub title: String,
    pub pages: Vec<Page>,
    pub active_page_index: usize,
    pub grid: GridConfig,
    pub next_id: u64,
}

impl Default for Document {
    fn default() -> Self {
        Self {
            schema_version: 1,
            title: "Untitled Diagram".to_string(),
            pages: vec![Page::new(1, "صفحه ۱ / Page 1")],
            active_page_index: 0,
            grid: GridConfig::default(),
            next_id: 10,
        }
    }
}

impl Document {
    pub fn alloc_id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id = self.next_id.saturating_add(1);
        id
    }

    pub fn active_page(&self) -> &Page {
        &self.pages[self
            .active_page_index
            .min(self.pages.len().saturating_sub(1))]
    }

    pub fn active_page_mut(&mut self) -> &mut Page {
        let idx = self
            .active_page_index
            .min(self.pages.len().saturating_sub(1));
        &mut self.pages[idx]
    }
}
