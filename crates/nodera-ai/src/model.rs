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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum ServerRoomMode {
    AutoSuggest,
    UserSpecified { point: Point2 },
}

impl Default for ServerRoomMode {
    fn default() -> Self {
        Self::AutoSuggest
    }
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
    pub suggested_server_room: Option<Point2>,
    pub server_room_source: String,
    pub summary_en: String,
    pub summary_fa: String,
}
