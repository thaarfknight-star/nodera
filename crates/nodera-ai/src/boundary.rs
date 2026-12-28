//! Plan Boundary Detection & Point-in-Polygon Validation (Milestone 1).
//!
//! Filters out CAD sheet borders, title blocks, legends, tables, and stray annotations,
//! extracts the real building outer polygon, and enforces strict point-in-polygon + edge-margin
//! checks so no camera is ever placed outside the approved boundary.

use crate::model::{PlanBoundary, Point2, WallSegment};
use std::collections::VecDeque;

const IGNORED_LAYER_TOKENS: &[&str] = &[
    "dim",
    "text",
    "anno",
    "hatch",
    "furn",
    "border",
    "frame",
    "title",
    "legend",
    "sheet",
    "cartouche",
    "stamp",
    "table",
    "schedule",
    "grid",
    "axis",
    "note",
    "symbol",
    "کادر",
    "جدول",
    "راهنما",
    "متن",
    "مبلمان",
];

/// Returns `true` if a CAD layer name belongs to non-structural sheet borders, title blocks,
/// legends, annotations, dimensions, or furniture.
pub fn is_ignored_cad_layer(layer: &str) -> bool {
    let lc = layer.trim().to_lowercase();
    if lc.is_empty() {
        return false;
    }
    IGNORED_LAYER_TOKENS.iter().any(|tok| lc.contains(tok))
}

/// Shortest Euclidean distance between point `p` and line segment `[a, b]`.
pub fn point_to_segment_dist(p: Point2, a: Point2, b: Point2) -> f64 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len_sq = dx * dx + dy * dy;
    if len_sq <= 1e-12 {
        return p.dist(a);
    }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / len_sq).clamp(0.0, 1.0);
    let proj = Point2::new(a.x + t * dx, a.y + t * dy);
    p.dist(proj)
}

/// Approximate minimum distance between two wall segments.
fn segment_to_segment_dist(a: &WallSegment, b: &WallSegment) -> f64 {
    let d1 = point_to_segment_dist(a.start, b.start, b.end);
    let d2 = point_to_segment_dist(a.end, b.start, b.end);
    let d3 = point_to_segment_dist(b.start, a.start, a.end);
    let d4 = point_to_segment_dist(b.end, a.start, a.end);
    d1.min(d2).min(d3).min(d4)
}

/// Ray-casting point-in-polygon test (supports concave & arbitrary simple polygons).
/// Returns `true` if `pt` is strictly inside or lies directly on an edge of `poly`.
pub fn point_in_polygon(pt: Point2, poly: &[Point2]) -> bool {
    let n = poly.len();
    if n < 3 {
        return false;
    }
    // Treat points lying directly on a polygon edge as inside.
    for i in 0..n {
        let a = poly[i];
        let b = poly[(i + 1) % n];
        if point_to_segment_dist(pt, a, b) <= 1e-6 {
            return true;
        }
    }

    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let pi = poly[i];
        let pj = poly[j];
        let crosses_y = (pi.y > pt.y) != (pj.y > pt.y);
        if crosses_y {
            let x_intersect = pi.x + (pt.y - pi.y) * (pj.x - pi.x) / (pj.y - pi.y);
            if pt.x < x_intersect {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}

/// Minimum distance from `pt` to any edge of `poly`.
pub fn distance_to_polygon_edge(pt: Point2, poly: &[Point2]) -> f64 {
    let n = poly.len();
    if n < 2 {
        return f64::INFINITY;
    }
    let mut best = f64::INFINITY;
    for i in 0..n {
        let d = point_to_segment_dist(pt, poly[i], poly[(i + 1) % n]);
        if d < best {
            best = d;
        }
    }
    best
}

/// Computes the centroid (average of vertices) of a polygon.
pub fn polygon_centroid(poly: &[Point2]) -> Option<Point2> {
    if poly.is_empty() {
        return None;
    }
    let (mut sx, mut sy) = (0.0, 0.0);
    for p in poly {
        sx += p.x;
        sy += p.y;
    }
    let n = poly.len() as f64;
    Some(Point2::new(sx / n, sy / n))
}

/// Computes bounding box `(min_x, min_y, max_x, max_y)` of a polygon.
pub fn polygon_bbox(poly: &[Point2]) -> Option<(f64, f64, f64, f64)> {
    if poly.is_empty() {
        return None;
    }
    let (mut min_x, mut min_y, mut max_x, mut max_y) = (
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    );
    for p in poly {
        min_x = min_x.min(p.x);
        min_y = min_y.min(p.y);
        max_x = max_x.max(p.x);
        max_y = max_y.max(p.y);
    }
    Some((min_x, min_y, max_x, max_y))
}

/// Filters out isolated CAD sheet borders, title blocks, legends, and far-away stray segments,
/// retaining the dominant structural building wall cluster.
pub fn filter_dominant_building_walls(
    walls: &[WallSegment],
    width_m: f64,
    depth_m: f64,
) -> (Vec<WallSegment>, usize) {
    if walls.len() <= 4 {
        return (walls.to_vec(), 0);
    }

    // 1. Detect & drop sheet-border frame segments that span >= 92% of total drawing width/height
    // right on the extreme outer 2.5% margin AND have no interior perpendicular wall attached.
    let edge_tol_x = (width_m * 0.025).clamp(0.25, 1.5);
    let edge_tol_y = (depth_m * 0.025).clamp(0.25, 1.5);
    let mut non_frame: Vec<WallSegment> = Vec::with_capacity(walls.len());
    let mut dropped_frame = 0usize;

    for (idx, w) in walls.iter().enumerate() {
        let len = w.length_m();
        let is_horiz = (w.start.y - w.end.y).abs() < 0.25;
        let is_vert = (w.start.x - w.end.x).abs() < 0.25;
        let on_outer_h = is_horiz
            && len >= width_m * 0.90
            && (w.start.y <= edge_tol_y || w.start.y >= depth_m - edge_tol_y);
        let on_outer_v = is_vert
            && len >= depth_m * 0.90
            && (w.start.x <= edge_tol_x || w.start.x >= width_m - edge_tol_x);

        if on_outer_h || on_outer_v {
            // Check if any interior wall (not another sheet-border segment) touches this segment.
            let has_interior_junction = walls.iter().enumerate().any(|(j, other)| {
                if j == idx {
                    return false;
                }
                let olen = other.length_m();
                let o_horiz = (other.start.y - other.end.y).abs() < 0.25;
                let o_vert = (other.start.x - other.end.x).abs() < 0.25;
                let other_is_border =
                    (o_horiz && olen >= width_m * 0.90) || (o_vert && olen >= depth_m * 0.90);
                !other_is_border && segment_to_segment_dist(w, other) <= 0.6
            });
            if !has_interior_junction {
                dropped_frame += 1;
                continue;
            }
        }
        non_frame.push(w.clone());
    }

    if non_frame.len() <= 4 {
        return (non_frame, dropped_frame);
    }

    // 2. Spatial connected-component clustering of remaining walls (gaps <= 2.8m bridge doors/openings).
    let n = non_frame.len();
    let link_dist = 2.8f64;
    let mut visited = vec![false; n];
    let mut components: Vec<Vec<usize>> = Vec::new();

    for i in 0..n {
        if visited[i] {
            continue;
        }
        let mut comp = Vec::new();
        let mut q = VecDeque::new();
        visited[i] = true;
        q.push_back(i);
        while let Some(u) = q.pop_front() {
            comp.push(u);
            for v in 0..n {
                if !visited[v] && segment_to_segment_dist(&non_frame[u], &non_frame[v]) <= link_dist
                {
                    visited[v] = true;
                    q.push_back(v);
                }
            }
        }
        components.push(comp);
    }

    if components.len() <= 1 {
        return (non_frame, dropped_frame);
    }

    // Score each component by (wall_count * 2.0 + total_length_m) to identify the primary building.
    let mut comp_scores: Vec<(usize, f64, usize)> = components
        .iter()
        .enumerate()
        .map(|(ci, idxs)| {
            let total_len: f64 = idxs.iter().map(|&k| non_frame[k].length_m()).sum();
            let score = (idxs.len() as f64) * 3.0 + total_len;
            (ci, score, idxs.len())
        })
        .collect();
    comp_scores.sort_by(|a, b| b.1.total_cmp(&a.1));

    let best_ci = comp_scores[0].0;
    let best_score = comp_scores[0].1;

    // Helper: returns true if a component has at least one interior partition wall
    // (not just a hollow 4-sided title-block / legend rectangle).
    let has_interior_wall = |idxs: &[usize]| -> bool {
        if idxs.len() < 5 {
            return false;
        }
        let (mut min_x, mut min_y, mut max_x, mut max_y) = (
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        );
        for &k in idxs {
            for pt in [non_frame[k].start, non_frame[k].end] {
                min_x = min_x.min(pt.x);
                min_y = min_y.min(pt.y);
                max_x = max_x.max(pt.x);
                max_y = max_y.max(pt.y);
            }
        }
        let tol = 0.25;
        idxs.iter().any(|&k| {
            let w = &non_frame[k];
            let on_left = (w.start.x - min_x).abs() <= tol && (w.end.x - min_x).abs() <= tol;
            let on_right = (w.start.x - max_x).abs() <= tol && (w.end.x - max_x).abs() <= tol;
            let on_top = (w.start.y - min_y).abs() <= tol && (w.end.y - min_y).abs() <= tol;
            let on_bottom = (w.start.y - max_y).abs() <= tol && (w.end.y - max_y).abs() <= tol;
            !(on_left || on_right || on_top || on_bottom)
        })
    };

    // Keep the dominant building component (and any substantial secondary wing with interior partitions).
    let mut kept_indices = vec![false; n];
    for &(ci, score, count) in &comp_scores {
        let is_major_wing =
            score >= best_score * 0.50 && count >= 6 && has_interior_wall(&components[ci]);
        if ci == best_ci || is_major_wing {
            for &idx in &components[ci] {
                kept_indices[idx] = true;
            }
        }
    }

    let mut kept = Vec::with_capacity(n);
    let mut dropped_outliers = dropped_frame;
    for (i, w) in non_frame.into_iter().enumerate() {
        if kept_indices[i] {
            kept.push(w);
        } else {
            dropped_outliers += 1;
        }
    }

    (kept, dropped_outliers)
}

/// Andrew's monotone chain 2D convex hull (counter-clockwise, no duplicate endpoints).
pub fn convex_hull(points: &[Point2]) -> Vec<Point2> {
    if points.len() < 3 {
        return points.to_vec();
    }
    let mut pts = points.to_vec();
    pts.sort_by(|a, b| a.x.total_cmp(&b.x).then_with(|| a.y.total_cmp(&b.y)));
    pts.dedup_by(|a, b| a.dist(*b) < 1e-4);
    if pts.len() < 3 {
        return pts;
    }

    let cross = |o: Point2, a: Point2, b: Point2| -> f64 {
        (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
    };

    let mut lower: Vec<Point2> = Vec::new();
    for &p in &pts {
        while lower.len() >= 2 && cross(lower[lower.len() - 2], lower[lower.len() - 1], p) <= 0.0 {
            lower.pop();
        }
        lower.push(p);
    }

    let mut upper: Vec<Point2> = Vec::new();
    for &p in pts.iter().rev() {
        while upper.len() >= 2 && cross(upper[upper.len() - 2], upper[upper.len() - 1], p) <= 0.0 {
            upper.pop();
        }
        upper.push(p);
    }

    lower.pop();
    upper.pop();
    lower.extend(upper);
    lower
}

/// Detects the real building outer polygon (`PlanBoundary`) from filtered building walls.
pub fn detect_plan_boundary(
    walls: &[WallSegment],
    width_m: f64,
    depth_m: f64,
    removed_outliers_count: usize,
) -> PlanBoundary {
    let mut endpoints: Vec<Point2> = Vec::with_capacity(walls.len() * 2);
    for w in walls {
        endpoints.push(w.start);
        endpoints.push(w.end);
    }

    let mut poly = convex_hull(&endpoints);
    let confidence = if poly.len() >= 3 {
        if removed_outliers_count > 0 {
            0.94
        } else {
            0.90
        }
    } else {
        // Fallback to clean inset rectangle
        let m = 0.25f64.min(width_m * 0.05).min(depth_m * 0.05);
        poly = vec![
            Point2::new(m, m),
            Point2::new((width_m - m).max(m + 0.5), m),
            Point2::new((width_m - m).max(m + 0.5), (depth_m - m).max(m + 0.5)),
            Point2::new(m, (depth_m - m).max(m + 0.5)),
        ];
        0.55
    };

    PlanBoundary {
        building_polygon: poly,
        exterior_zones: Vec::new(),
        excluded_zones: Vec::new(),
        min_edge_margin_m: 0.35,
        removed_outliers_count,
        confidence,
    }
}

/// Strict boundary validation for any camera or sample point:
/// - Rejects any point inside `excluded_zones`.
/// - Exterior cameras (`is_exterior_cam == true`) are ONLY allowed inside `exterior_zones`.
/// - Interior cameras must be strictly inside `building_polygon` and respect `min_margin_m`.
pub fn is_point_allowed(
    pt: Point2,
    boundary: &PlanBoundary,
    is_exterior_cam: bool,
    min_margin_m: f64,
) -> bool {
    // 1. Never allow inside an excluded zone (e.g., courtyard cutout or title block).
    for excl in &boundary.excluded_zones {
        if excl.len() >= 3 && point_in_polygon(pt, excl) {
            return false;
        }
    }

    // 2. Exterior cameras are ONLY permitted inside explicitly defined exterior zones.
    if is_exterior_cam {
        return boundary
            .exterior_zones
            .iter()
            .any(|ez| ez.len() >= 3 && point_in_polygon(pt, ez));
    }

    // 3. Interior cameras must lie inside `building_polygon`.
    if boundary.building_polygon.len() < 3 {
        return true;
    }
    if !point_in_polygon(pt, &boundary.building_polygon) {
        return false;
    }

    // 4. Enforce configurable minimum edge margin (clamped safely for very narrow spaces).
    if min_margin_m > 0.0 {
        let effective_margin =
            if let Some((x0, y0, x1, y1)) = polygon_bbox(&boundary.building_polygon) {
                min_margin_m.min((x1 - x0) * 0.22).min((y1 - y0) * 0.22)
            } else {
                min_margin_m
            };
        if effective_margin > 0.02
            && distance_to_polygon_edge(pt, &boundary.building_polygon) + 1e-6 < effective_margin
        {
            return false;
        }
    }

    true
}

/// Attempts to snap an out-of-bounds camera to the nearest valid interior wall point inside
/// `boundary` (within `max_snap_dist_m`). Returns `None` if no valid interior spot exists,
/// in which case the out-of-bounds camera must be removed.
pub fn snap_point_inside_boundary(
    pt: Point2,
    boundary: &PlanBoundary,
    walls: &[WallSegment],
    is_exterior_cam: bool,
    min_margin_m: f64,
    max_snap_dist_m: f64,
) -> Option<Point2> {
    if is_point_allowed(pt, boundary, is_exterior_cam, min_margin_m) {
        return Some(pt);
    }

    let target_poly = if is_exterior_cam {
        boundary.exterior_zones.iter().find(|z| z.len() >= 3)?
    } else if boundary.building_polygon.len() >= 3 {
        &boundary.building_polygon
    } else {
        return None;
    };

    let centroid = polygon_centroid(target_poly)?;
    let inset = min_margin_m.max(0.25) + 0.05;

    let mut best_pt: Option<Point2> = None;
    let mut best_dist = max_snap_dist_m;

    // Candidate 1: Pull `pt` radially toward polygon centroid until inside + margin.
    let dx = centroid.x - pt.x;
    let dy = centroid.y - pt.y;
    let d_cent = dx.hypot(dy);
    if d_cent > 1e-6 {
        for step in 1..=20 {
            let frac = (step as f64) / 20.0;
            let cand = Point2::new(pt.x + dx * frac, pt.y + dy * frac);
            let d = pt.dist(cand);
            if d <= best_dist && is_point_allowed(cand, boundary, is_exterior_cam, min_margin_m) {
                best_dist = d;
                best_pt = Some(cand);
                break;
            }
        }
    }

    // Candidate 2: Nearest interior wall midpoint/endpoint offset inward toward centroid.
    if !is_exterior_cam {
        for w in walls {
            let mid = Point2::new((w.start.x + w.end.x) * 0.5, (w.start.y + w.end.y) * 0.5);
            for base in [w.start, mid, w.end] {
                let vx = centroid.x - base.x;
                let vy = centroid.y - base.y;
                let vlen = vx.hypot(vy).max(1e-6);
                let cand = Point2::new(base.x + (vx / vlen) * inset, base.y + (vy / vlen) * inset);
                let d = pt.dist(cand);
                if d < best_dist && is_point_allowed(cand, boundary, false, min_margin_m) {
                    best_dist = d;
                    best_pt = Some(cand);
                }
            }
        }
    }

    best_pt
}
