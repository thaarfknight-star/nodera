//! Pure-Rust 2D visibility raycasting, obstacle occlusion, and IEC 62676-4 DORI math.

use crate::model::{ColumnObstacle, DoriLevel, Point2, RecommendedCameraKind, WallSegment};
use std::f64::consts::PI;

/// Epsilon distance along a ray near the camera origin so a wall-mounted camera
/// does not self-occlude against its own backing wall.
const ORIGIN_EPS_M: f64 = 0.08;

/// Camera optical & physical profile used during visibility evaluation.
#[derive(Debug, Clone, Copy)]
pub struct CameraProfile {
    pub kind: RecommendedCameraKind,
    pub fov_deg: f64,
    pub range_m: f64,
    pub mount_height_m: f64,
    pub resolution_px: u32,
    pub poe_watts: f64,
    pub bitrate_mbps: f64,
}

impl CameraProfile {
    pub fn for_kind(
        kind: RecommendedCameraKind,
        default_mount_height_m: f64,
        default_resolution_px: u32,
    ) -> Self {
        let res = default_resolution_px.max(1280);
        let h = default_mount_height_m.clamp(2.2, 12.0);
        match kind {
            RecommendedCameraKind::Bullet => Self {
                kind,
                fov_deg: 78.0,
                range_m: 22.0,
                mount_height_m: h,
                resolution_px: res,
                poe_watts: 15.0,
                bitrate_mbps: 4.0,
            },
            RecommendedCameraKind::Dome => Self {
                kind,
                fov_deg: 95.0,
                range_m: 16.0,
                mount_height_m: h,
                resolution_px: res,
                poe_watts: 12.0,
                bitrate_mbps: 4.0,
            },
            RecommendedCameraKind::Turret => Self {
                kind,
                fov_deg: 88.0,
                range_m: 18.0,
                mount_height_m: h,
                resolution_px: res,
                poe_watts: 15.0,
                bitrate_mbps: 4.0,
            },
            RecommendedCameraKind::Fisheye360 => Self {
                kind,
                fov_deg: 360.0,
                range_m: 14.0,
                mount_height_m: h.max(3.2),
                resolution_px: res.max(3000),
                poe_watts: 15.0,
                bitrate_mbps: 6.0,
            },
            RecommendedCameraKind::Lpr => Self {
                kind,
                fov_deg: 50.0,
                range_m: 26.0,
                mount_height_m: h,
                resolution_px: res.max(2560),
                poe_watts: 30.0,
                bitrate_mbps: 6.0,
            },
            RecommendedCameraKind::Ptz => Self {
                kind,
                fov_deg: 65.0,
                range_m: 35.0,
                mount_height_m: h.max(4.0),
                resolution_px: res.max(2560),
                poe_watts: 30.0,
                bitrate_mbps: 6.0,
            },
        }
    }
}

/// Normalize an angle in degrees into `[-180, 180)`.
pub fn normalize_deg(deg: f64) -> f64 {
    let mut a = deg % 360.0;
    if a >= 180.0 {
        a -= 360.0;
    } else if a < -180.0 {
        a += 360.0;
    }
    a
}

/// Smallest absolute angular difference in degrees (`0..=180`).
pub fn angle_diff_deg(a: f64, b: f64) -> f64 {
    normalize_deg(a - b).abs()
}

/// Compute horizontal ray intersection distance `t` along `origin + dir * t` against a wall segment.
fn ray_segment_t(origin: Point2, dir: Point2, a: Point2, b: Point2) -> Option<f64> {
    let sx = b.x - a.x;
    let sy = b.y - a.y;
    let denom = dir.x * sy - dir.y * sx;
    if denom.abs() < 1e-10 {
        return None;
    }
    let qpx = a.x - origin.x;
    let qpy = a.y - origin.y;
    let t = (qpx * sy - qpy * sx) / denom;
    let u = (qpx * dir.y - qpy * dir.x) / denom;
    if t > ORIGIN_EPS_M && (-1e-6..=1.0 + 1e-6).contains(&u) {
        Some(t)
    } else {
        None
    }
}

/// Compute ray intersection distance `t` against a column's axis-aligned bounding box.
fn ray_column_t(origin: Point2, dir: Point2, col: &ColumnObstacle) -> Option<f64> {
    let half_w = (col.width_m * 0.5).max(0.12);
    let half_d = (col.depth_m * 0.5).max(0.12);
    let min_x = col.center.x - half_w;
    let max_x = col.center.x + half_w;
    let min_y = col.center.y - half_d;
    let max_y = col.center.y + half_d;

    let (tx1, tx2) = if dir.x.abs() < 1e-10 {
        if origin.x < min_x || origin.x > max_x {
            return None;
        }
        (f64::NEG_INFINITY, f64::INFINITY)
    } else {
        let a = (min_x - origin.x) / dir.x;
        let b = (max_x - origin.x) / dir.x;
        (a.min(b), a.max(b))
    };

    let (ty1, ty2) = if dir.y.abs() < 1e-10 {
        if origin.y < min_y || origin.y > max_y {
            return None;
        }
        (f64::NEG_INFINITY, f64::INFINITY)
    } else {
        let a = (min_y - origin.y) / dir.y;
        let b = (max_y - origin.y) / dir.y;
        (a.min(b), a.max(b))
    };

    let t_enter = tx1.max(ty1);
    let t_exit = tx2.min(ty2);
    if t_exit < t_enter || t_exit <= ORIGIN_EPS_M {
        return None;
    }
    let t = if t_enter > ORIGIN_EPS_M {
        t_enter
    } else {
        t_exit
    };
    if t > ORIGIN_EPS_M {
        Some(t)
    } else {
        None
    }
}

/// Cast a ray from `origin` along unit vector `dir` up to `max_dist`, returning the closest hit distance.
pub fn cast_ray_distance(
    origin: Point2,
    dir: Point2,
    max_dist: f64,
    walls: &[WallSegment],
    columns: &[ColumnObstacle],
) -> f64 {
    let mut best = max_dist;
    for w in walls {
        if let Some(t) = ray_segment_t(origin, dir, w.start, w.end) {
            if t < best {
                best = t;
            }
        }
    }
    for c in columns {
        if let Some(t) = ray_column_t(origin, dir, c) {
            if t < best {
                best = t;
            }
        }
    }
    best
}

/// Check unobstructed 2D line-of-sight between `a` and `b` against all walls and columns.
pub fn has_line_of_sight(
    a: Point2,
    b: Point2,
    walls: &[WallSegment],
    columns: &[ColumnObstacle],
) -> bool {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let dist = dx.hypot(dy);
    if dist <= ORIGIN_EPS_M {
        return true;
    }
    let dir = Point2::new(dx / dist, dy / dist);
    let hit = cast_ray_distance(a, dir, dist, walls, columns);
    hit >= dist - 0.06
}

/// Evaluate IEC 62676-4 pixels-per-meter (PPM) at `target` from a camera at `origin`.
/// Returns `0.0` if out of FOV, out of range, in the near dead-zone, or occluded.
pub fn camera_ppm_at_point(
    origin: Point2,
    yaw_deg: f64,
    profile: CameraProfile,
    target: Point2,
    walls: &[WallSegment],
    columns: &[ColumnObstacle],
) -> f64 {
    let dx = target.x - origin.x;
    let dy = target.y - origin.y;
    let horiz_dist = dx.hypot(dy);
    if horiz_dist > profile.range_m {
        return 0.0;
    }

    let is_fisheye = profile.fov_deg >= 359.0 || profile.kind == RecommendedCameraKind::Fisheye360;
    if !is_fisheye {
        // Near dead-zone directly beneath wall-mounted directional camera.
        let min_dist = (profile.mount_height_m * 0.25).min(0.8);
        if horiz_dist < min_dist {
            return 0.0;
        }
        let target_angle = dy.atan2(dx).to_degrees();
        if angle_diff_deg(target_angle, yaw_deg) > profile.fov_deg * 0.5 {
            return 0.0;
        }
    }

    if !has_line_of_sight(origin, target, walls, columns) {
        return 0.0;
    }

    // Effective 3D slant distance from mount height to human head/torso level (~1.5m).
    let dz = (profile.mount_height_m - 1.5).max(0.5);
    let slant_dist = horiz_dist.hypot(dz).max(0.5);

    if is_fisheye {
        // Dewarped panoramic circumference approximation at radial distance.
        let effective_circumference = (PI * slant_dist).max(1.0);
        (profile.resolution_px as f64) / effective_circumference
    } else {
        let half_fov_rad = (profile.fov_deg * 0.5).to_radians();
        let scene_width_m = (2.0 * slant_dist * half_fov_rad.tan()).max(0.5);
        (profile.resolution_px as f64) / scene_width_m
    }
}

/// Convert PPM to IEC 62676-4 DORI level (`None` if below Detection threshold `25 px/m`).
pub fn ppm_to_dori_level(ppm: f64) -> Option<DoriLevel> {
    if ppm >= DoriLevel::Identification.target_ppm() {
        Some(DoriLevel::Identification)
    } else if ppm >= DoriLevel::Recognition.target_ppm() {
        Some(DoriLevel::Recognition)
    } else if ppm >= DoriLevel::Observation.target_ppm() {
        Some(DoriLevel::Observation)
    } else if ppm >= DoriLevel::Detection.target_ppm() {
        Some(DoriLevel::Detection)
    } else {
        None
    }
}

/// Convert PPM to compact heatmap cell code:
/// `1` = BlindSpot, `2` = Detection, `3` = Observation, `4` = Recognition, `5` = Identification.
pub fn ppm_to_heatmap_code(ppm: f64) -> u8 {
    match ppm_to_dori_level(ppm) {
        Some(DoriLevel::Identification) => 5,
        Some(DoriLevel::Recognition) => 4,
        Some(DoriLevel::Observation) => 3,
        Some(DoriLevel::Detection) => 2,
        None => 1,
    }
}

/// Compute a 2D visibility polygon clipped against walls and columns for crisp FOV rendering.
pub fn compute_visibility_polygon(
    origin: Point2,
    yaw_deg: f64,
    fov_deg: f64,
    range_m: f64,
    walls: &[WallSegment],
    columns: &[ColumnObstacle],
) -> Vec<Point2> {
    let is_full = fov_deg >= 359.0;
    let mut angles_deg: Vec<f64> = Vec::new();

    if is_full {
        let steps = 72;
        for i in 0..steps {
            angles_deg.push(-180.0 + (i as f64) * (360.0 / steps as f64));
        }
    } else {
        let half = fov_deg * 0.5;
        let steps = 40;
        for i in 0..=steps {
            angles_deg.push(yaw_deg - half + (i as f64) * (fov_deg / steps as f64));
        }
        // Add wall vertex angles inside FOV cone for sharp corner occlusion.
        for w in walls {
            for pt in [w.start, w.end] {
                if origin.dist(pt) <= range_m * 1.05 {
                    let ang = (pt.y - origin.y).atan2(pt.x - origin.x).to_degrees();
                    let rel = normalize_deg(ang - yaw_deg);
                    if rel.abs() <= half {
                        angles_deg.push(yaw_deg + rel - 0.15);
                        angles_deg.push(yaw_deg + rel + 0.15);
                    }
                }
            }
        }
        angles_deg.sort_by(|a, b| a.total_cmp(b));
    }

    let mut poly = Vec::with_capacity(angles_deg.len() + 1);
    if !is_full {
        poly.push(origin);
    }
    for ang_deg in angles_deg {
        let rad = ang_deg.to_radians();
        let dir = Point2::new(rad.cos(), rad.sin());
        let d = cast_ray_distance(origin, dir, range_m, walls, columns);
        poly.push(Point2::new(origin.x + dir.x * d, origin.y + dir.y * d));
    }
    poly
}

/// Compute signed area (shoelace formula) magnitude of a 2D polygon in square meters.
pub fn polygon_area_m2(poly: &[Point2]) -> f64 {
    if poly.len() < 3 {
        return 0.0;
    }
    let mut sum = 0.0;
    for i in 0..poly.len() {
        let a = poly[i];
        let b = poly[(i + 1) % poly.len()];
        sum += a.x * b.y - b.x * a.y;
    }
    (sum * 0.5).abs()
}
