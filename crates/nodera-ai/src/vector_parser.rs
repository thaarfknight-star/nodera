//! Pure-Rust vector floor-plan extractor for DXF, DWG, SVG, and Nodera CAD segments.

use crate::model::{
    ColumnObstacle, DoorOpening, FloorPlanAnalysis, Point2, VectorFloorPlanInput, WallSegment,
};
use crate::zone_classifier::{build_floor_plan_analysis, ExtractedGeometry};

/// Analyze a vector floor plan (DXF/DWG/CAD segments) into walls, columns, doors, and zones.
pub fn analyze_vector_plan(input: &VectorFloorPlanInput) -> FloorPlanAnalysis {
    let scale = if input.unit_to_meters > 0.0 {
        input.unit_to_meters
    } else {
        1.0
    };

    if input.segments.is_empty() {
        return build_floor_plan_analysis(
            ExtractedGeometry {
                width_m: 10.0,
                depth_m: 10.0,
                meters_per_pixel: 0.05,
                scale_confidence: 0.0,
                walls: Vec::new(),
                columns: Vec::new(),
                doors: Vec::new(),
            },
            &input.server_room_mode,
        );
    }

    // Compute world bounding box in meters.
    let (mut min_x, mut min_y, mut max_x, mut max_y) = (
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    );
    for seg in &input.segments {
        for p in [seg.start, seg.end] {
            let x = p.x * scale;
            let y = p.y * scale;
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }
    let pad = 0.5;
    let width_m = (max_x - min_x + pad * 2.0).max(2.0);
    let depth_m = (max_y - min_y + pad * 2.0).max(2.0);

    let mut walls: Vec<WallSegment> = Vec::new();
    let mut columns: Vec<ColumnObstacle> = Vec::new();
    let mut doors: Vec<DoorOpening> = Vec::new();
    let mut next_wall_id = 1u32;
    let mut next_col_id = 1u32;
    let mut next_door_id = 1u32;

    for seg in &input.segments {
        let a = Point2::new(
            seg.start.x * scale - min_x + pad,
            seg.start.y * scale - min_y + pad,
        );
        let b = Point2::new(
            seg.end.x * scale - min_x + pad,
            seg.end.y * scale - min_y + pad,
        );
        let layer_lc = seg.layer.to_lowercase();

        // Ignore dimension, text, hatch, or annotation layers.
        if layer_lc.contains("dim")
            || layer_lc.contains("text")
            || layer_lc.contains("anno")
            || layer_lc.contains("hatch")
            || layer_lc.contains("furn")
        {
            continue;
        }

        // Door swing arcs or explicit door layers.
        if seg.is_arc || layer_lc.contains("door") || layer_lc.contains("در") {
            let width = seg
                .radius
                .map(|r| r * scale)
                .unwrap_or_else(|| a.dist(b))
                .clamp(0.7, 2.6);
            let center = Point2::new((a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
            let is_ext = center.x < 1.8
                || center.y < 1.8
                || center.x > width_m - 1.8
                || center.y > depth_m - 1.8;
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let len = dx.hypot(dy).max(1e-6);
            doors.push(DoorOpening {
                id: next_door_id,
                center,
                width_m: width,
                normal: Point2::new(-dy / len, dx / len),
                is_exterior: is_ext,
            });
            next_door_id += 1;
            continue;
        }

        // Column layer or small structural box segment.
        if layer_lc.contains("col") || layer_lc.contains("pillar") || layer_lc.contains("ستون")
        {
            let center = Point2::new((a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
            let size = a.dist(b).clamp(0.3, 1.5);
            let already_near = columns.iter().any(|c| c.center.dist(center) < 0.8);
            if !already_near {
                columns.push(ColumnObstacle {
                    id: next_col_id,
                    center,
                    width_m: size,
                    depth_m: size,
                });
                next_col_id += 1;
            }
            continue;
        }

        let len = a.dist(b);
        if len < 0.25 {
            continue;
        }
        let is_ext = a.x < 1.2
            || b.x < 1.2
            || a.y < 1.2
            || b.y < 1.2
            || a.x > width_m - 1.2
            || b.x > width_m - 1.2
            || a.y > depth_m - 1.2
            || b.y > depth_m - 1.2;

        walls.push(WallSegment {
            id: next_wall_id,
            start: a,
            end: b,
            thickness_m: if is_ext { 0.30 } else { 0.18 },
            is_exterior: is_ext,
        });
        next_wall_id += 1;
    }

    // Detect door gaps between collinear walls if no explicit door entities existed.
    if doors.is_empty() {
        detect_door_gaps_from_walls(&walls, width_m, depth_m, &mut doors, &mut next_door_id);
    }

    build_floor_plan_analysis(
        ExtractedGeometry {
            width_m,
            depth_m,
            meters_per_pixel: 0.02,
            scale_confidence: 1.0,
            walls,
            columns,
            doors,
        },
        &input.server_room_mode,
    )
}

/// Find standard doorway gaps (`0.75m .. 2.2m`) between aligned wall endpoints.
pub fn detect_door_gaps_from_walls(
    walls: &[WallSegment],
    width_m: f64,
    depth_m: f64,
    doors: &mut Vec<DoorOpening>,
    next_door_id: &mut u32,
) {
    for i in 0..walls.len() {
        for j in (i + 1)..walls.len() {
            let wa = &walls[i];
            let wb = &walls[j];
            let a_horiz = (wa.start.y - wa.end.y).abs() < 0.15;
            let b_horiz = (wb.start.y - wb.end.y).abs() < 0.15;
            let a_vert = (wa.start.x - wa.end.x).abs() < 0.15;
            let b_vert = (wb.start.x - wb.end.x).abs() < 0.15;

            if a_horiz && b_horiz && (wa.start.y - wb.start.y).abs() < 0.25 {
                let (ax0, ax1) = (wa.start.x.min(wa.end.x), wa.start.x.max(wa.end.x));
                let (bx0, bx1) = (wb.start.x.min(wb.end.x), wb.start.x.max(wb.end.x));
                let (gap_start, gap_end) = if ax1 < bx0 { (ax1, bx0) } else { (bx1, ax0) };
                let gap = gap_end - gap_start;
                if (0.75..=2.3).contains(&gap) {
                    let center =
                        Point2::new((gap_start + gap_end) * 0.5, (wa.start.y + wb.start.y) * 0.5);
                    if !doors.iter().any(|d| d.center.dist(center) < 0.6) {
                        let is_ext = center.y < 1.6 || center.y > depth_m - 1.6;
                        doors.push(DoorOpening {
                            id: *next_door_id,
                            center,
                            width_m: gap,
                            normal: Point2::new(0.0, 1.0),
                            is_exterior: is_ext,
                        });
                        *next_door_id += 1;
                    }
                }
            } else if a_vert && b_vert && (wa.start.x - wb.start.x).abs() < 0.25 {
                let (ay0, ay1) = (wa.start.y.min(wa.end.y), wa.start.y.max(wa.end.y));
                let (by0, by1) = (wb.start.y.min(wb.end.y), wb.start.y.max(wb.end.y));
                let (gap_start, gap_end) = if ay1 < by0 { (ay1, by0) } else { (by1, ay0) };
                let gap = gap_end - gap_start;
                if (0.75..=2.3).contains(&gap) {
                    let center =
                        Point2::new((wa.start.x + wb.start.x) * 0.5, (gap_start + gap_end) * 0.5);
                    if !doors.iter().any(|d| d.center.dist(center) < 0.6) {
                        let is_ext = center.x < 1.6 || center.x > width_m - 1.6;
                        doors.push(DoorOpening {
                            id: *next_door_id,
                            center,
                            width_m: gap,
                            normal: Point2::new(1.0, 0.0),
                            is_exterior: is_ext,
                        });
                        *next_door_id += 1;
                    }
                }
            }
        }
    }
}
