//! Occupancy-grid room segmentation, semantic space classification, DORI mapping,
//! and Server/Monitoring Room selection (`AutoSuggest` or `UserSpecified`).

use crate::model::{
    BBox2, ColumnObstacle, DetectedZone, DoorOpening, DoriLevel, FloorPlanAnalysis, Point2,
    RecommendedCameraKind, ServerRoomMode, SpaceKind, WallSegment,
};
use std::collections::VecDeque;

const CELL_M: f64 = 0.25;
const MAX_GRID_DIM: usize = 320;

#[derive(Debug, Clone)]
pub struct ExtractedGeometry {
    pub width_m: f64,
    pub depth_m: f64,
    pub meters_per_pixel: f64,
    pub scale_confidence: f32,
    pub walls: Vec<WallSegment>,
    pub columns: Vec<ColumnObstacle>,
    pub doors: Vec<DoorOpening>,
}

/// Segment interior zones from extracted walls/columns/doors and classify each space.
pub fn build_floor_plan_analysis(
    geom: ExtractedGeometry,
    server_room_mode: &ServerRoomMode,
) -> FloorPlanAnalysis {
    let width_m = geom.width_m.max(1.0);
    let depth_m = geom.depth_m.max(1.0);

    // Filter out CAD sheet borders, title blocks, legends, and isolated far-away outliers.
    let (filtered_walls, removed_outliers) =
        crate::boundary::filter_dominant_building_walls(&geom.walls, width_m, depth_m);
    let plan_boundary =
        crate::boundary::detect_plan_boundary(&filtered_walls, width_m, depth_m, removed_outliers);

    // Choose adaptive grid cell size so even 120m stadiums stay fast (< 320x320 cells).
    let cell_m = (width_m.max(depth_m) / (MAX_GRID_DIM as f64)).max(CELL_M);
    let gw = ((width_m / cell_m).ceil() as usize).clamp(8, MAX_GRID_DIM);
    let gh = ((depth_m / cell_m).ceil() as usize).clamp(8, MAX_GRID_DIM);

    // 0 = free, 1 = wall/barrier, 2 = exterior free space
    let mut grid = vec![0u8; gw * gh];

    // Rasterize walls onto occupancy grid.
    for w in &filtered_walls {
        rasterize_segment(&mut grid, gw, gh, cell_m, w.start, w.end, 1);
    }

    // Close detected door gaps so distinct rooms separate cleanly during flood-fill.
    for d in &geom.doors {
        let tangent = Point2::new(-d.normal.y, d.normal.x);
        let half = d.width_m * 0.55;
        let a = Point2::new(d.center.x - tangent.x * half, d.center.y - tangent.y * half);
        let b = Point2::new(d.center.x + tangent.x * half, d.center.y + tangent.y * half);
        rasterize_segment(&mut grid, gw, gh, cell_m, a, b, 1);
    }

    // Flood-fill exterior from grid borders.
    let mut queue = VecDeque::new();
    for x in 0..gw {
        for y in [0, gh - 1] {
            let idx = y * gw + x;
            if grid[idx] == 0 {
                grid[idx] = 2;
                queue.push_back((x, y));
            }
        }
    }
    for y in 0..gh {
        for x in [0, gw - 1] {
            let idx = y * gw + x;
            if grid[idx] == 0 {
                grid[idx] = 2;
                queue.push_back((x, y));
            }
        }
    }
    while let Some((cx, cy)) = queue.pop_front() {
        for (nx, ny) in neighbors4(cx, cy, gw, gh) {
            let nidx = ny * gw + nx;
            if grid[nidx] == 0 {
                grid[nidx] = 2;
                queue.push_back((nx, ny));
            }
        }
    }

    // Connected components on remaining interior cells (value == 0).
    let mut visited = vec![false; gw * gh];
    let mut zones: Vec<DetectedZone> = Vec::new();
    let mut next_id = 1u32;
    let cell_area = cell_m * cell_m;

    for y in 0..gh {
        for x in 0..gw {
            let idx = y * gw + x;
            if grid[idx] != 0 || visited[idx] {
                continue;
            }
            let mut comp_cells = Vec::new();
            let mut q = VecDeque::new();
            visited[idx] = true;
            q.push_back((x, y));
            while let Some((cx, cy)) = q.pop_front() {
                comp_cells.push((cx, cy));
                for (nx, ny) in neighbors4(cx, cy, gw, gh) {
                    let nidx = ny * gw + nx;
                    if grid[nidx] == 0 && !visited[nidx] {
                        visited[nidx] = true;
                        q.push_back((nx, ny));
                    }
                }
            }

            let area_m2 = (comp_cells.len() as f64) * cell_area;
            if area_m2 < 2.5 {
                continue;
            }

            let (mut min_x, mut min_y, mut max_x, mut max_y) =
                (f64::INFINITY, f64::INFINITY, 0.0f64, 0.0f64);
            let (mut sum_x, mut sum_y) = (0.0f64, 0.0f64);
            for &(cx, cy) in &comp_cells {
                let wx = (cx as f64 + 0.5) * cell_m;
                let wy = (cy as f64 + 0.5) * cell_m;
                min_x = min_x.min(wx);
                min_y = min_y.min(wy);
                max_x = max_x.max(wx);
                max_y = max_y.max(wy);
                sum_x += wx;
                sum_y += wy;
            }
            let n = comp_cells.len() as f64;
            let centroid = Point2::new(sum_x / n, sum_y / n);
            let bbox = BBox2 {
                min_x,
                min_y,
                max_x,
                max_y,
            };
            let bw = bbox.width().max(cell_m);
            let bh = bbox.height().max(cell_m);
            let aspect_ratio = bw.max(bh) / bw.min(bh);
            let short_side = bw.min(bh);

            let col_count = geom
                .columns
                .iter()
                .filter(|c| {
                    c.center.x >= bbox.min_x - 0.5
                        && c.center.x <= bbox.max_x + 0.5
                        && c.center.y >= bbox.min_y - 0.5
                        && c.center.y <= bbox.max_y + 0.5
                })
                .count();

            let touches_ext_door = geom.doors.iter().any(|d| {
                d.is_exterior
                    && d.center.x >= bbox.min_x - 1.5
                    && d.center.x <= bbox.max_x + 1.5
                    && d.center.y >= bbox.min_y - 1.5
                    && d.center.y <= bbox.max_y + 1.5
            });

            let kind = classify_space(
                area_m2,
                aspect_ratio,
                short_side,
                col_count,
                touches_ext_door,
            );
            let (target_dori, recommended_camera) = dori_and_camera_for(kind, area_m2);
            let is_server_room_candidate = matches!(kind, SpaceKind::Room)
                && (6.0..=40.0).contains(&area_m2)
                && !touches_ext_door;

            let (name_en, name_fa) = zone_names(kind, next_id);
            zones.push(DetectedZone {
                id: next_id,
                name_en,
                name_fa,
                kind,
                target_dori,
                recommended_camera,
                area_m2: (area_m2 * 10.0).round() / 10.0,
                aspect_ratio: (aspect_ratio * 100.0).round() / 100.0,
                bbox,
                centroid,
                column_count: col_count,
                is_server_room_candidate,
            });
            next_id += 1;
        }
    }

    if plan_boundary.building_polygon.len() >= 3 {
        zones.retain(|z| {
            crate::boundary::point_in_polygon(z.centroid, &plan_boundary.building_polygon)
        });
    }

    // Fallback when a plan is open/unclosed (e.g. partial walls): synthesize one primary zone inside building_polygon.
    if zones.is_empty() {
        let area_m2 = width_m * depth_m;
        let kind = if area_m2 >= 180.0 {
            SpaceKind::Hall
        } else {
            SpaceKind::Room
        };
        let (target_dori, recommended_camera) = dori_and_camera_for(kind, area_m2);
        let (name_en, name_fa) = zone_names(kind, 1);
        zones.push(DetectedZone {
            id: 1,
            name_en,
            name_fa,
            kind,
            target_dori,
            recommended_camera,
            area_m2: (area_m2 * 10.0).round() / 10.0,
            aspect_ratio: (width_m.max(depth_m) / width_m.min(depth_m).max(0.1) * 100.0).round()
                / 100.0,
            bbox: BBox2 {
                min_x: 0.0,
                min_y: 0.0,
                max_x: width_m,
                max_y: depth_m,
            },
            centroid: Point2::new(width_m * 0.5, depth_m * 0.5),
            column_count: geom.columns.len(),
            is_server_room_candidate: false,
        });
    }

    // Resolve server / monitoring room location according to user mode.
    let plan_center = Point2::new(width_m * 0.5, depth_m * 0.5);
    let (suggested_server_room, server_room_source) = match server_room_mode {
        ServerRoomMode::UserSpecified { point } => (Some(*point), "user_specified".to_string()),
        ServerRoomMode::AutoSuggest => {
            let best = zones
                .iter()
                .filter(|z| z.is_server_room_candidate)
                .min_by(|a, b| {
                    let score_a = a.centroid.dist(plan_center) + (a.area_m2 - 16.0).abs() * 0.35;
                    let score_b = b.centroid.dist(plan_center) + (b.area_m2 - 16.0).abs() * 0.35;
                    score_a.total_cmp(&score_b)
                })
                .or_else(|| zones.iter().min_by(|a, b| a.area_m2.total_cmp(&b.area_m2)))
                .map(|z| z.centroid);
            (best, "auto_suggested".to_string())
        }
    };

    // Mark the zone containing the chosen server room if it is a small enclosed room.
    if let Some(sr_pt) = suggested_server_room {
        if let Some(z) = zones.iter_mut().find(|z| {
            sr_pt.x >= z.bbox.min_x
                && sr_pt.x <= z.bbox.max_x
                && sr_pt.y >= z.bbox.min_y
                && sr_pt.y <= z.bbox.max_y
                && z.area_m2 <= 45.0
        }) {
            z.kind = SpaceKind::ServerRoom;
            z.name_en = "Monitoring / Server Room".into();
            z.name_fa = "اتاق مانیتورینگ / سرور".into();
            z.target_dori = DoriLevel::Recognition;
            z.recommended_camera = RecommendedCameraKind::Dome;
        }
    }

    let summary_en = format!(
        "Analyzed {:.1}m × {:.1}m floor plan: {} walls, {} columns, {} doors, {} classified zones.",
        width_m,
        depth_m,
        filtered_walls.len(),
        geom.columns.len(),
        geom.doors.len(),
        zones.len()
    );
    let summary_fa = format!(
        "نقشه {:.1} × {:.1} متر تحلیل شد: {} دیوار، {} ستون، {} ورودی/در و {} فضای طبقه‌بندی‌شده.",
        width_m,
        depth_m,
        filtered_walls.len(),
        geom.columns.len(),
        geom.doors.len(),
        zones.len()
    );

    let doors_filtered: Vec<DoorOpening> = if plan_boundary.building_polygon.len() >= 3 {
        geom.doors
            .into_iter()
            .filter(|d| {
                crate::boundary::point_in_polygon(d.center, &plan_boundary.building_polygon)
                    || crate::boundary::distance_to_polygon_edge(
                        d.center,
                        &plan_boundary.building_polygon,
                    ) <= 0.8
            })
            .collect()
    } else {
        geom.doors
    };

    FloorPlanAnalysis {
        width_m: (width_m * 100.0).round() / 100.0,
        depth_m: (depth_m * 100.0).round() / 100.0,
        meters_per_pixel: geom.meters_per_pixel,
        scale_confidence: geom.scale_confidence,
        walls: filtered_walls,
        columns: geom.columns,
        doors: doors_filtered,
        zones,
        plan_boundary,
        suggested_server_room,
        server_room_source,
        summary_en,
        summary_fa,
    }
}

fn classify_space(
    area_m2: f64,
    aspect_ratio: f64,
    short_side_m: f64,
    column_count: usize,
    touches_ext_door: bool,
) -> SpaceKind {
    if touches_ext_door && area_m2 <= 65.0 {
        return SpaceKind::Entrance;
    }
    if aspect_ratio >= 2.6 && short_side_m <= 5.0 {
        return SpaceKind::Corridor;
    }
    if area_m2 >= 350.0 && column_count >= 4 {
        return SpaceKind::Parking;
    }
    if area_m2 >= 120.0 {
        return SpaceKind::Hall;
    }
    SpaceKind::Room
}

fn dori_and_camera_for(kind: SpaceKind, area_m2: f64) -> (DoriLevel, RecommendedCameraKind) {
    match kind {
        SpaceKind::Entrance => (DoriLevel::Identification, RecommendedCameraKind::Bullet),
        SpaceKind::Corridor => (DoriLevel::Observation, RecommendedCameraKind::Bullet),
        SpaceKind::Hall => {
            if area_m2 >= 260.0 {
                (DoriLevel::Detection, RecommendedCameraKind::Bullet)
            } else {
                (DoriLevel::Observation, RecommendedCameraKind::Fisheye360)
            }
        }
        SpaceKind::Parking => (DoriLevel::Detection, RecommendedCameraKind::Bullet),
        SpaceKind::Room => (DoriLevel::Observation, RecommendedCameraKind::Dome),
        SpaceKind::ServerRoom => (DoriLevel::Recognition, RecommendedCameraKind::Dome),
        SpaceKind::Exterior => (DoriLevel::Detection, RecommendedCameraKind::Ptz),
    }
}

fn zone_names(kind: SpaceKind, id: u32) -> (String, String) {
    match kind {
        SpaceKind::Entrance => (format!("Entrance {id}"), format!("ورودی {id}")),
        SpaceKind::Corridor => (format!("Corridor {id}"), format!("راهرو {id}")),
        SpaceKind::Hall => (format!("Main Hall {id}"), format!("سالن اصلی {id}")),
        SpaceKind::Parking => (
            format!("Open Deck / Parking {id}"),
            format!("محوطه ستون‌دار {id}"),
        ),
        SpaceKind::Room => (format!("Room {id}"), format!("اتاق {id}")),
        SpaceKind::ServerRoom => (
            "Monitoring / Server Room".into(),
            "اتاق مانیتورینگ / سرور".into(),
        ),
        SpaceKind::Exterior => (format!("Exterior {id}"), format!("محوطه بیرونی {id}")),
    }
}

fn rasterize_segment(
    grid: &mut [u8],
    gw: usize,
    gh: usize,
    cell_m: f64,
    a: Point2,
    b: Point2,
    val: u8,
) {
    let dist = a.dist(b);
    let steps = ((dist / (cell_m * 0.45)).ceil() as usize).max(1);
    for i in 0..=steps {
        let t = (i as f64) / (steps as f64);
        let x = a.x + (b.x - a.x) * t;
        let y = a.y + (b.y - a.y) * t;
        let gx = ((x / cell_m).floor() as isize).clamp(0, (gw - 1) as isize) as usize;
        let gy = ((y / cell_m).floor() as isize).clamp(0, (gh - 1) as isize) as usize;
        grid[gy * gw + gx] = val;
    }
}

fn neighbors4(x: usize, y: usize, gw: usize, gh: usize) -> Vec<(usize, usize)> {
    let mut out = Vec::with_capacity(4);
    if x > 0 {
        out.push((x - 1, y));
    }
    if x + 1 < gw {
        out.push((x + 1, y));
    }
    if y > 0 {
        out.push((x, y - 1));
    }
    if y + 1 < gh {
        out.push((x, y + 1));
    }
    out
}
