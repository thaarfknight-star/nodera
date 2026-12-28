//! Core data types for `nodera-ai` floor-plan geometry analysis and space classification.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point2 {
    pub x: f64,
    pub y: f64,
}

impl Point2 {
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }

    pub fn dist(self, other: Self) -> f64 {
        (self.x - other.x).hypot(self.y - other.y)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct BBox2 {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl BBox2 {
    pub fn width(self) -> f64 {
        (self.max_x - self.min_x).max(0.0)
    }

    pub fn height(self) -> f64 {
        (self.max_y - self.min_y).max(0.0)
    }

    pub fn center(self) -> Point2 {
        Point2::new(
            (self.min_x + self.max_x) * 0.5,
            (self.min_y + self.max_y) * 0.5,
        )
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WallSegment {
    pub id: u32,
    pub start: Point2,
    pub end: Point2,
    pub thickness_m: f64,
    pub is_exterior: bool,
}

impl WallSegment {
    pub fn length_m(&self) -> f64 {
        self.start.dist(self.end)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ColumnObstacle {
    pub id: u32,
    pub center: Point2,
    pub width_m: f64,
    pub depth_m: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DoorOpening {
    pub id: u32,
    pub center: Point2,
    pub width_m: f64,
    pub normal: Point2,
    pub is_exterior: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SpaceKind {
    Entrance,
    Corridor,
    Hall,
    Room,
    Parking,
    ServerRoom,
    Exterior,
}

/// IEC 62676-4 DORI spatial resolution standard.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DoriLevel {
    /// 250 px/m — facial identification / license plate reading.
    Identification,
    /// 125 px/m — recognizing a known person.
    Recognition,
    /// 62.5 px/m — observing actions, clothing, and direction.
    Observation,
    /// 25 px/m — general presence detection / wide overview.
    Detection,
}

impl DoriLevel {
    pub const fn target_ppm(self) -> f64 {
        match self {
            Self::Identification => 250.0,
            Self::Recognition => 125.0,
            Self::Observation => 62.5,
            Self::Detection => 25.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecommendedCameraKind {
    Bullet,
    Dome,
    Turret,
    Fisheye360,
    Lpr,
    Ptz,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DetectedZone {
    pub id: u32,
    pub name_en: String,
    pub name_fa: String,
    pub kind: SpaceKind,
    pub target_dori: DoriLevel,
    pub recommended_camera: RecommendedCameraKind,
    pub area_m2: f64,
    pub aspect_ratio: f64,
    pub bbox: BBox2,
    pub centroid: Point2,
    pub column_count: usize,
    pub is_server_room_candidate: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum ServerRoomMode {
    #[default]
    AutoSuggest,
    UserSpecified {
        point: Point2,
    },
}

/// Raw vector primitive fed from DXF, DWG, SVG, or Nodera CAD documents.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VectorSegmentInput {
    pub start: Point2,
    pub end: Point2,
    #[serde(default)]
    pub layer: String,
    #[serde(default)]
    pub is_arc: bool,
    #[serde(default)]
    pub radius: Option<f64>,
}

/// Compact grayscale raster input decoded from PNG/JPG/WEBP/PDF canvas.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RasterFloorPlanInput {
    pub width: u32,
    pub height: u32,
    /// Row-major 8-bit luminance values (`width * height`).
    pub luma: Vec<u8>,
    /// Known scale in meters per pixel; when `None`, auto-calibrated from door widths.
    #[serde(default)]
    pub meters_per_pixel: Option<f64>,
    #[serde(default)]
    pub server_room_mode: ServerRoomMode,
}

/// Input payload for vector floor-plan analysis (DXF / DWG / CAD).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VectorFloorPlanInput {
    pub segments: Vec<VectorSegmentInput>,
    /// Multiplier converting raw CAD units to meters (e.g. `0.001` for mm, `1.0` for meters).
    #[serde(default = "default_unit_scale")]
    pub unit_to_meters: f64,
    #[serde(default)]
    pub server_room_mode: ServerRoomMode,
}

const fn default_unit_scale() -> f64 {
    1.0
}

fn default_min_boundary_margin() -> f64 {
    0.35
}

/// Detected or user-confirmed real building boundary polygon and optional exterior/excluded zones.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlanBoundary {
    /// Outer polygon of the real building footprint (title blocks, borders, legends removed).
    #[serde(default)]
    pub building_polygon: Vec<Point2>,
    /// Optional user-defined exterior/yard polygons where exterior cameras are allowed.
    #[serde(default)]
    pub exterior_zones: Vec<Vec<Point2>>,
    /// Optional excluded polygons (e.g. courtyards, cutouts, or non-monitored areas).
    #[serde(default)]
    pub excluded_zones: Vec<Vec<Point2>>,
    /// Minimum inset distance (meters) from the boundary edge for interior cameras.
    #[serde(default = "default_min_boundary_margin")]
    pub min_edge_margin_m: f64,
    /// Number of CAD border / title-block / stray outlier segments filtered out automatically.
    #[serde(default)]
    pub removed_outliers_count: usize,
    /// Boundary detection confidence (`0.0 ..= 1.0`).
    #[serde(default)]
    pub confidence: f32,
}

impl Default for PlanBoundary {
    fn default() -> Self {
        Self {
            building_polygon: Vec::new(),
            exterior_zones: Vec::new(),
            excluded_zones: Vec::new(),
            min_edge_margin_m: default_min_boundary_margin(),
            removed_outliers_count: 0,
            confidence: 0.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FloorPlanAnalysis {
    pub width_m: f64,
    pub depth_m: f64,
    pub meters_per_pixel: f64,
    pub scale_confidence: f32,
    pub walls: Vec<WallSegment>,
    pub columns: Vec<ColumnObstacle>,
    pub doors: Vec<DoorOpening>,
    pub zones: Vec<DetectedZone>,
    #[serde(default)]
    pub plan_boundary: PlanBoundary,
    pub suggested_server_room: Option<Point2>,
    pub server_room_source: String,
    pub summary_en: String,
    pub summary_fa: String,
}

// ============================================================================
// Phase 2: Camera Placement Optimizer & Coverage/Blind-Spot Heatmap
// ============================================================================

fn default_target_coverage() -> f64 {
    95.0
}
fn default_mount_height() -> f64 {
    3.0
}
fn default_resolution_px() -> u32 {
    2560
}
fn default_sample_spacing() -> f64 {
    1.2
}
fn default_heatmap_cell_size() -> f64 {
    0.75
}
fn default_true() -> bool {
    true
}
fn default_max_cameras() -> usize {
    128
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CameraOptimizerConfig {
    #[serde(default = "default_target_coverage")]
    pub target_coverage_percent: f64,
    #[serde(default = "default_mount_height")]
    pub default_mount_height_m: f64,
    #[serde(default = "default_resolution_px")]
    pub default_resolution_px: u32,
    #[serde(default = "default_sample_spacing")]
    pub sample_spacing_m: f64,
    #[serde(default = "default_heatmap_cell_size")]
    pub heatmap_cell_size_m: f64,
    #[serde(default = "default_true")]
    pub enforce_door_identification: bool,
    #[serde(default = "default_true")]
    pub allow_fisheye_in_halls: bool,
    #[serde(default = "default_max_cameras")]
    pub max_cameras: usize,
    #[serde(default)]
    pub boundary_override: Option<PlanBoundary>,
    #[serde(default = "default_min_boundary_margin")]
    pub min_boundary_margin_m: f64,
    #[serde(default)]
    pub user_preferences: Vec<UserCameraPreference>,
}

/// Learned user camera override for a given `SpaceKind` (Milestone 3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UserCameraPreference {
    pub space_kind: SpaceKind,
    pub preferred_stencil_id: String,
    #[serde(default)]
    pub correction_count: u32,
}

impl Default for CameraOptimizerConfig {
    fn default() -> Self {
        Self {
            target_coverage_percent: default_target_coverage(),
            default_mount_height_m: default_mount_height(),
            default_resolution_px: default_resolution_px(),
            sample_spacing_m: default_sample_spacing(),
            heatmap_cell_size_m: default_heatmap_cell_size(),
            enforce_door_identification: true,
            allow_fisheye_in_halls: true,
            max_cameras: default_max_cameras(),
            boundary_override: None,
            min_boundary_margin_m: default_min_boundary_margin(),
            user_preferences: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LensType {
    #[default]
    Fixed,
    Motorized,
}

const fn default_space_kind() -> SpaceKind {
    SpaceKind::Room
}

const fn default_resolution_mp() -> u8 {
    5
}

const fn default_nvr_count() -> u16 {
    1
}

const fn default_hdd_bays() -> u8 {
    4
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacedCamera {
    pub id: u32,
    pub label: String,
    pub zone_id: Option<u32>,
    pub zone_name_en: String,
    pub zone_name_fa: String,
    #[serde(default = "default_space_kind")]
    pub space_kind: SpaceKind,
    pub kind: RecommendedCameraKind,
    #[serde(default = "default_resolution_mp")]
    pub resolution_mp: u8,
    #[serde(default)]
    pub lens_type: LensType,
    #[serde(default)]
    pub stencil_id: String,
    #[serde(default)]
    pub from_user_preference: bool,
    pub position: Point2,
    pub mount_height_m: f64,
    pub yaw_deg: f64,
    pub tilt_deg: f64,
    pub fov_deg: f64,
    pub range_m: f64,
    pub resolution_px: u32,
    pub target_dori: DoriLevel,
    pub achieved_dori_at_median: DoriLevel,
    pub poe_watts: f64,
    pub bitrate_mbps: f64,
    pub visibility_polygon: Vec<Point2>,
    pub covered_area_m2: f64,
    pub reason_en: String,
    pub reason_fa: String,
}

/// Compact grid encoding DORI coverage per floor cell:
/// `0` = Wall/Outside, `1` = BlindSpot, `2` = Detection, `3` = Observation,
/// `4` = Recognition, `5` = Identification.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CoverageHeatmap {
    pub origin: Point2,
    pub cell_size_m: f64,
    pub grid_w: u32,
    pub grid_h: u32,
    pub cells: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BlindSpotRegion {
    pub id: u32,
    pub center: Point2,
    pub area_m2: f64,
    pub zone_id: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CameraPlacementPlan {
    pub cameras: Vec<PlacedCamera>,
    pub total_cameras: usize,
    pub coverage_percent: f64,
    pub dori_compliance_percent: f64,
    pub door_coverage_percent: f64,
    pub heatmap: CoverageHeatmap,
    pub blind_spots: Vec<BlindSpotRegion>,
    pub total_poe_watts: f64,
    pub total_bitrate_mbps: f64,
}

// ============================================================================
// Phase 3: Automatic Network Topology & BOM Solver
// ============================================================================

fn default_retention_days() -> u32 {
    30
}
fn default_max_cat6_run() -> f64 {
    90.0
}
fn default_spare_port_percent() -> f64 {
    20.0
}
fn default_ups_backup_minutes() -> u32 {
    30
}
fn default_ups_power_factor() -> f64 {
    0.7
}
fn default_ups_safety_margin() -> f64 {
    1.25
}
fn default_wifi_range() -> f64 {
    16.0
}
fn default_cable_slack() -> f64 {
    1.20
}
fn default_hdd_drive_tb() -> u32 {
    8
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NetworkBomConfig {
    #[serde(default = "default_retention_days")]
    pub retention_days: u32,
    #[serde(default = "default_max_cat6_run")]
    pub max_cat6_run_m: f64,
    #[serde(default = "default_spare_port_percent")]
    pub spare_port_percent: f64,
    #[serde(default = "default_ups_backup_minutes")]
    pub ups_backup_minutes: u32,
    #[serde(default = "default_ups_power_factor")]
    pub ups_power_factor: f64,
    #[serde(default = "default_ups_safety_margin")]
    pub ups_safety_margin: f64,
    #[serde(default)]
    pub include_wifi_aps: bool,
    #[serde(default = "default_wifi_range")]
    pub wifi_target_range_m: f64,
    #[serde(default = "default_cable_slack")]
    pub cable_slack_factor: f64,
    #[serde(default = "default_hdd_drive_tb")]
    pub hdd_drive_tb: u32,
}

impl Default for NetworkBomConfig {
    fn default() -> Self {
        Self {
            retention_days: default_retention_days(),
            max_cat6_run_m: default_max_cat6_run(),
            spare_port_percent: default_spare_port_percent(),
            ups_backup_minutes: default_ups_backup_minutes(),
            ups_power_factor: default_ups_power_factor(),
            ups_safety_margin: default_ups_safety_margin(),
            include_wifi_aps: false,
            wifi_target_range_m: default_wifi_range(),
            cable_slack_factor: default_cable_slack(),
            hdd_drive_tb: default_hdd_drive_tb(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacedSwitch {
    pub id: u32,
    pub label: String,
    pub is_main: bool,
    pub position: Point2,
    pub mount_height_m: f64,
    pub port_count: u16,
    pub used_ports: u16,
    pub spare_ports: u16,
    pub poe_budget_watts: f64,
    pub poe_used_watts: f64,
    pub uplink_type: String,
    pub parent_switch_id: Option<u32>,
    pub connected_camera_ids: Vec<u32>,
    pub connected_ap_ids: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacedAccessPoint {
    pub id: u32,
    pub label: String,
    pub position: Point2,
    pub mount_height_m: f64,
    pub zone_id: Option<u32>,
    pub poe_watts: f64,
    pub effective_radius_m: f64,
    pub switch_id: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacedCableRun {
    pub id: u32,
    pub from_label: String,
    pub to_label: String,
    pub cable_type: String,
    pub waypoints: Vec<Point2>,
    pub length_m: f64,
    pub exceeds_cat6_limit: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NvrSpec {
    pub channels: u16,
    #[serde(default = "default_nvr_count")]
    pub nvr_count: u16,
    #[serde(default = "default_hdd_bays")]
    pub hdd_bays: u8,
    #[serde(default)]
    pub stencil_id: String,
    pub used_channels: u16,
    pub total_bitrate_mbps: f64,
    pub retention_days: u32,
    pub required_storage_tb: f64,
    pub recommended_hdd_count: u16,
    pub hdd_drive_tb: u32,
    pub total_installed_tb: u32,
    pub power_watts: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UpsSpec {
    pub total_load_watts: f64,
    pub recommended_va: u32,
    pub backup_minutes: u32,
    pub rack_units: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RackSpec {
    pub server_room_position: Point2,
    pub server_room_source: String,
    pub used_u: u16,
    pub recommended_rack_u: u16,
    pub patch_panels: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BomLineItem {
    pub category: String,
    pub item_en: String,
    pub item_fa: String,
    pub spec: String,
    pub quantity: u32,
    pub unit: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NetworkBomPlan {
    pub server_room_position: Point2,
    pub switches: Vec<PlacedSwitch>,
    pub access_points: Vec<PlacedAccessPoint>,
    pub cables: Vec<PlacedCableRun>,
    pub nvr: NvrSpec,
    pub ups: UpsSpec,
    pub rack: RackSpec,
    pub total_cat6_m: f64,
    pub total_fiber_sm_m: f64,
    pub bom: Vec<BomLineItem>,
}

/// Complete 1-Click end-to-end AI design bundle (Geometry + Cameras + Network/BOM).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FullAiDesignPlan {
    pub analysis: FloorPlanAnalysis,
    pub cameras: CameraPlacementPlan,
    pub network_bom: NetworkBomPlan,
}
