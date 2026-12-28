//! Data-driven Stencil & Port model for Nodera's vector equipment library.
//!
//! All built-in and user-created stencils are described purely as data
//! (JSON/RON compressed with deflate/zstd inside the binary, zero raster images).
//! Common hardware sub-parts (RJ45 port, SFP slot, LED indicator, rack ear/screw,
//! camera lens) are composed from reusable `VectorPrimitive` entries.

use serde::{Deserialize, Serialize};

use crate::geometry::Size;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum StencilCategory {
    RackInfrastructure,
    ActiveNetwork,
    FiberOptic,
    Wireless,
    CctvSecurity,
    AccessControl,
    ServerStorage,
    Endpoints,
    BasicShapes,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PortKind {
    Rj45,
    Rj45Poe,
    Sfp,
    Fiber,
    Bnc,
    Power,
    Serial,
    Wireless,
    Generic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PortDirection {
    Top,
    Bottom,
    Left,
    Right,
    Any,
}

/// Real connection point on a stencil (e.g. a 24-port switch defines 24 `PortDef`s).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PortDef {
    pub id: String,
    pub label: String,
    /// Normalized `(0..1, 0..1)` position within the shape's bounding box.
    pub nx: f32,
    pub ny: f32,
    pub direction: PortDirection,
    pub kind: PortKind,
}

/// Shared vector primitives (LOD-aware: `min_zoom` hides fine ports/LEDs when zoomed out).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum VectorPrimitive {
    Rect {
        nx: f32,
        ny: f32,
        nw: f32,
        nh: f32,
        radius: f32,
        fill_token: Option<String>,
        stroke_token: Option<String>,
        min_zoom: f32,
    },
    Circle {
        ncx: f32,
        ncy: f32,
        nr: f32,
        fill_token: Option<String>,
        stroke_token: Option<String>,
        min_zoom: f32,
    },
    Line {
        nx1: f32,
        ny1: f32,
        nx2: f32,
        ny2: f32,
        stroke_token: String,
        width: f32,
        min_zoom: f32,
    },
    /// Reusable hardware sub-primitives for ultra-compact stencil definitions
    PortRow {
        nx: f32,
        ny: f32,
        nw: f32,
        nh: f32,
        count: u16,
        kind: PortKind,
        min_zoom: f32,
    },
    LedDot {
        ncx: f32,
        ncy: f32,
        min_zoom: f32,
    },
    RackScrew {
        ncx: f32,
        ncy: f32,
        min_zoom: f32,
    },
    CameraLens {
        ncx: f32,
        ncy: f32,
        nr: f32,
        min_zoom: f32,
    },
}

/// Adjustable vector Field-of-View cone for CCTV cameras.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FovConfig {
    pub enabled: bool,
    /// Horizontal FOV angle in degrees (e.g. 90°, 110°, 360° for Fisheye).
    pub angle_deg: f32,
    /// Detection range in meters.
    pub range_meters: f32,
    /// Heading angle in degrees (0° = right / east).
    pub heading_deg: f32,
    /// RGBA hex tint (e.g. "#00E5E538").
    pub color_rgba: [u8; 4],
}

impl Default for FovConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            angle_deg: 90.0,
            range_meters: 15.0,
            heading_deg: 0.0,
            color_rgba: [0, 229, 229, 52],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DeviceRole {
    Router,
    SwitchL2,
    SwitchL3,
    PoeSwitch,
    Camera,
    NvrServer,
    AccessPoint,
    PcEndpoint,
    Firewall,
    Generic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum PortMode {
    #[default]
    Access,
    Trunk,
}

fn default_port_up() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortNetConfig {
    pub port_id: String,
    #[serde(default)]
    pub mode: PortMode,
    #[serde(default)]
    pub vlan: String,
    #[serde(default)]
    pub allowed_vlans: String,
    #[serde(default)]
    pub speed_mbps: Option<u32>,
    #[serde(default = "default_port_up")]
    pub admin_up: bool,
}

/// Editable engineering metadata attached to any equipment shape (used for BOM export).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct EquipmentMeta {
    pub display_name: String,
    pub ip_address: String,
    pub mac_address: String,
    pub model: String,
    pub brand: String,
    pub serial_number: String,
    pub location: String,
    pub vlan: String,
    pub active: bool,
    pub rack_u_height: Option<u8>,
    pub power_watts: Option<u16>,
    pub notes: String,
    #[serde(default)]
    pub device_role: Option<DeviceRole>,
    #[serde(default)]
    pub subnet_mask: String,
    #[serde(default)]
    pub gateway: String,
    #[serde(default)]
    pub poe_budget_watts: Option<u16>,
    #[serde(default)]
    pub stp_enabled: bool,
    #[serde(default)]
    pub port_configs: Vec<PortNetConfig>,
    #[serde(default)]
    pub ssid: String,
    #[serde(default)]
    pub wireless_band: String,
    #[serde(default)]
    pub wireless_channel: String,
    #[serde(default)]
    pub wireless_security: String,
    #[serde(default)]
    pub show_coverage: bool,
    #[serde(default)]
    pub coverage_radius_meters: Option<u16>,
    #[serde(default)]
    pub is_main_switch: bool,
    #[serde(default)]
    pub parent_switch_id: Option<u64>,
}

/// Camera lens type: fixed focal length vs motorized varifocal zoom.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LensKind {
    Fixed,
    Motorized,
}

/// Real optical, power, bitrate, and NVR capacity specifications attached to CCTV stencils.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CctvSpec {
    pub resolution_mp: u8,
    #[serde(default)]
    pub lens_kind: Option<LensKind>,
    #[serde(default)]
    pub focal_length_mm: String,
    pub fov_deg: f32,
    #[serde(default)]
    pub fov_min_deg: Option<f32>,
    pub effective_range_m: f32,
    pub default_bitrate_mbps: f32,
    pub poe_watts: u16,
    #[serde(default)]
    pub nvr_channels: Option<u16>,
    #[serde(default)]
    pub nvr_hdd_bays: Option<u8>,
    #[serde(default)]
    pub badge: String,
}

/// Complete data-driven stencil definition.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StencilDef {
    pub id: String,
    pub name_en: String,
    pub name_fa: String,
    pub category: StencilCategory,
    pub keywords: Vec<String>,
    pub default_size: Size,
    pub rack_units: Option<u8>,
    pub default_watts: Option<u16>,
    pub supports_fov: bool,
    #[serde(default)]
    pub cctv_spec: Option<CctvSpec>,
    pub primitives: Vec<VectorPrimitive>,
    pub ports: Vec<PortDef>,
}
