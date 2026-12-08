//! AutoCAD-grade Object Snap (`OSNAP`) engine backed by the 2D R-tree Spatial Index.

use crate::geom::{
    angle_on_arc, closest_point_on_segment, intersect_circles, intersect_segment_circle,
    intersect_segments, perpendicular_on_segment, Point2, EPS,
};
use crate::model::{CadDocument, EntityGeom};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SnapKind {
    Endpoint,
    Midpoint,
    Center,
    Node,
    Quadrant,
    Intersection,
    Perpendicular,
    Nearest,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct SnapMask {
    pub endpoint: bool,
    pub midpoint: bool,
    pub center: bool,
    pub node: bool,
    pub quadrant: bool,
    pub intersection: bool,
    pub perpendicular: bool,
    pub nearest: bool,
}

impl Default for SnapMask {
    fn default() -> Self {
        Self {
            endpoint: true,
            midpoint: true,
            center: true,
            node: true,
            quadrant: true,
            intersection: true,
            perpendicular: true,
            nearest: false,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct SnapResult {
    pub point: Point2,
    pub kind: SnapKind,
    pub entity_id: u64,
}

fn snap_priority(k: SnapKind) -> u8 {
    match k {
        SnapKind::Endpoint => 0,
        SnapKind::Intersection => 1,
        SnapKind::Midpoint => 2,
        SnapKind::Center => 3,
        SnapKind::Node => 4,
        SnapKind::Quadrant => 5,
        SnapKind::Perpendicular => 6,
        SnapKind::Nearest => 7,
    }
}

/// Find the highest-priority OSNAP candidate within `radius` (world units) of `cursor`.
pub fn find_osnap(
    doc: &CadDocument,
    cursor: Point2,
    radius: f64,
    from_pt: Option<Point2>,
    mask: SnapMask,
) -> Option<SnapResult> {
    let cand_ids = doc.index.query_radius(cursor, radius);
    if cand_ids.is_empty() {
        return None;
    }

    let mut best: Option<(u8, f64, SnapResult)> = None;
    let mut consider = |kind: SnapKind, point: Point2, entity_id: u64| {
        let d = cursor.dist(point);
        if d > radius {
            return;
        }
        let prio = snap_priority(kind);
        let replace = match best {
            None => true,
            Some((bp, bd, _)) => prio < bp || (prio == bp && d < bd),
        };
        if replace {
            best = Some((
                prio,
                d,
                SnapResult {
                    point,
                    kind,
                    entity_id,
                },
            ));
        }
    };

    let mut visible_ents = Vec::with_capacity(cand_ids.len());
    for id in cand_ids {
        if let Some(e) = doc.entities.get(&id) {
            if doc.is_layer_visible(&e.layer) {
                visible_ents.push(e);
            }
        }
    }

    for ent in &visible_ents {
        match &ent.geom {
            EntityGeom::Line { start, end } => {
                if mask.endpoint {
                    consider(SnapKind::Endpoint, *start, ent.id);
                    consider(SnapKind::Endpoint, *end, ent.id);
                }
                if mask.midpoint {
                    consider(SnapKind::Midpoint, start.mid(*end), ent.id);
                }
                if mask.perpendicular {
                    if let Some(from) = from_pt {
                        if let Some(foot) = perpendicular_on_segment(from, *start, *end) {
                            consider(SnapKind::Perpendicular, foot, ent.id);
                        }
                    }
                }
                if mask.nearest {
                    let (pt, _) = closest_point_on_segment(cursor, *start, *end);
                    consider(SnapKind::Nearest, pt, ent.id);
                }
            }
            EntityGeom::Polyline {
                vertices, closed, ..
            } => {
                let n = vertices.len();
                for i in 0..n {
                    let a = Point2::new(vertices[i].x, vertices[i].y);
                    if mask.endpoint {
                        consider(SnapKind::Endpoint, a, ent.id);
                    }
                    let next = if i + 1 < n {
                        Some(Point2::new(vertices[i + 1].x, vertices[i + 1].y))
                    } else if *closed && n > 2 {
                        Some(Point2::new(vertices[0].x, vertices[0].y))
                    } else {
                        None
                    };
                    if let Some(b) = next {
                        if mask.midpoint {
                            consider(SnapKind::Midpoint, a.mid(b), ent.id);
                        }
                        if mask.perpendicular {
                            if let Some(from) = from_pt {
                                if let Some(foot) = perpendicular_on_segment(from, a, b) {
                                    consider(SnapKind::Perpendicular, foot, ent.id);
                                }
                            }
                        }
                        if mask.nearest {
                            let (pt, _) = closest_point_on_segment(cursor, a, b);
                            consider(SnapKind::Nearest, pt, ent.id);
                        }
                    }
                }
            }
            EntityGeom::Circle { center, radius: r } => {
                if mask.center {
                    consider(SnapKind::Center, *center, ent.id);
                }
                if mask.quadrant {
                    consider(
                        SnapKind::Quadrant,
                        Point2::new(center.x + r, center.y),
                        ent.id,
                    );
                    consider(
                        SnapKind::Quadrant,
                        Point2::new(center.x - r, center.y),
                        ent.id,
                    );
                    consider(
                        SnapKind::Quadrant,
                        Point2::new(center.x, center.y + r),
                        ent.id,
                    );
                    consider(
                        SnapKind::Quadrant,
                        Point2::new(center.x, center.y - r),
                        ent.id,
                    );
                }
                if mask.nearest {
                    let d = center.dist(cursor);
                    if d > EPS {
                        let pt = Point2::new(
                            center.x + (cursor.x - center.x) * (r / d),
                            center.y + (cursor.y - center.y) * (r / d),
                        );
                        consider(SnapKind::Nearest, pt, ent.id);
                    }
                }
            }
            EntityGeom::Arc {
                center,
                radius: r,
                start_angle,
                end_angle,
            } => {
                if mask.center {
                    consider(SnapKind::Center, *center, ent.id);
                }
                if mask.endpoint {
                    consider(
                        SnapKind::Endpoint,
                        Point2::new(
                            center.x + r * start_angle.cos(),
                            center.y + r * start_angle.sin(),
                        ),
                        ent.id,
                    );
                    consider(
                        SnapKind::Endpoint,
                        Point2::new(
                            center.x + r * end_angle.cos(),
                            center.y + r * end_angle.sin(),
                        ),
                        ent.id,
                    );
                }
                if mask.quadrant {
                    for ang in [
                        0.0,
                        std::f64::consts::FRAC_PI_2,
                        std::f64::consts::PI,
                        3.0 * std::f64::consts::FRAC_PI_2,
                    ] {
                        if angle_on_arc(ang, *start_angle, *end_angle) {
                            consider(
                                SnapKind::Quadrant,
                                Point2::new(center.x + r * ang.cos(), center.y + r * ang.sin()),
                                ent.id,
                            );
                        }
                    }
                }
            }
            EntityGeom::Point { pos } => {
                if mask.node {
                    consider(SnapKind::Node, *pos, ent.id);
                }
            }
            EntityGeom::Text { pos, .. } => {
                if mask.node {
                    consider(SnapKind::Node, *pos, ent.id);
                }
            }
            EntityGeom::Dimension { p1, p2, .. } => {
                if mask.endpoint {
                    consider(SnapKind::Endpoint, *p1, ent.id);
                    consider(SnapKind::Endpoint, *p2, ent.id);
                }
            }
            EntityGeom::MText { pos, .. } | EntityGeom::BlockInsert { pos, .. } => {
                if mask.node {
                    consider(SnapKind::Node, *pos, ent.id);
                }
            }
            EntityGeom::Hatch { boundary, .. } => {
                if mask.endpoint {
                    for p in boundary {
                        consider(SnapKind::Endpoint, *p, ent.id);
                    }
                }
            }
        }
    }

    // Pairwise intersections among nearby entities
    if mask.intersection && visible_ents.len() >= 2 {
        for i in 0..visible_ents.len() {
            for j in (i + 1)..visible_ents.len() {
                let a = visible_ents[i];
                let b = visible_ents[j];
                match (&a.geom, &b.geom) {
                    (
                        EntityGeom::Line { start: a1, end: a2 },
                        EntityGeom::Line { start: b1, end: b2 },
                    ) => {
                        if let Some(pt) = intersect_segments(*a1, *a2, *b1, *b2) {
                            consider(SnapKind::Intersection, pt, a.id);
                        }
                    }
                    (
                        EntityGeom::Line { start: a1, end: a2 },
                        EntityGeom::Circle { center, radius: r },
                    )
                    | (
                        EntityGeom::Circle { center, radius: r },
                        EntityGeom::Line { start: a1, end: a2 },
                    ) => {
                        for pt in intersect_segment_circle(*a1, *a2, *center, *r) {
                            consider(SnapKind::Intersection, pt, a.id);
                        }
                    }
                    (
                        EntityGeom::Circle {
                            center: c1,
                            radius: r1,
                        },
                        EntityGeom::Circle {
                            center: c2,
                            radius: r2,
                        },
                    ) => {
                        for pt in intersect_circles(*c1, *r1, *c2, *r2) {
                            consider(SnapKind::Intersection, pt, a.id);
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    best.map(|(_, _, r)| r)
}
