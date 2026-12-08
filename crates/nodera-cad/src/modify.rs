//! Full AutoCAD-faithful Modify Engine, Grips, Selection Cycling & Quick Select (`f64`).

use crate::geom::{
    angle_on_arc, closest_point_on_segment, intersect_circles, intersect_infinite_line_circle,
    intersect_infinite_lines, intersect_segment_circle, intersect_segments, mirror_point,
    norm_angle, rotate_point, scale_point, BBox, Point2, EPS,
};
use crate::model::{CadDocument, CadEntity, EntityGeom, PolyVertex};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GripKind {
    Endpoint,
    Midpoint,
    Center,
    Quadrant,
    Vertex,
    DimPoint,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct GripPoint {
    pub index: usize,
    pub point: Point2,
    pub kind: GripKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum PeditOp {
    Close,
    Open,
    Width { width: f64 },
    Reverse,
    ConvertLine,
}

/// Transform a single `EntityGeom` by an arbitrary point transform + scale/rotation hints.
pub(crate) fn translate_geom_pub(geom: &EntityGeom, dx: f64, dy: f64) -> EntityGeom {
    transform_geom_translate(geom, dx, dy)
}

fn transform_geom_translate(geom: &EntityGeom, dx: f64, dy: f64) -> EntityGeom {
    let mv = |p: Point2| Point2::new(p.x + dx, p.y + dy);
    match geom {
        EntityGeom::Line { start, end } => EntityGeom::Line {
            start: mv(*start),
            end: mv(*end),
        },
        EntityGeom::Polyline {
            vertices,
            closed,
            width,
        } => EntityGeom::Polyline {
            vertices: vertices
                .iter()
                .map(|v| PolyVertex {
                    x: v.x + dx,
                    y: v.y + dy,
                    bulge: v.bulge,
                })
                .collect(),
            closed: *closed,
            width: *width,
        },
        EntityGeom::Circle { center, radius } => EntityGeom::Circle {
            center: mv(*center),
            radius: *radius,
        },
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => EntityGeom::Arc {
            center: mv(*center),
            radius: *radius,
            start_angle: *start_angle,
            end_angle: *end_angle,
        },
        EntityGeom::Point { pos } => EntityGeom::Point { pos: mv(*pos) },
        EntityGeom::Text {
            pos,
            text,
            height,
            rotation,
        } => EntityGeom::Text {
            pos: mv(*pos),
            text: text.clone(),
            height: *height,
            rotation: *rotation,
        },
        EntityGeom::Dimension {
            dim_kind,
            p1,
            p2,
            line_pt,
            vertex,
            override_text,
            assoc_entity_ids,
        } => EntityGeom::Dimension {
            dim_kind: *dim_kind,
            p1: mv(*p1),
            p2: mv(*p2),
            line_pt: mv(*line_pt),
            vertex: vertex.map(mv),
            override_text: override_text.clone(),
            assoc_entity_ids: assoc_entity_ids.clone(),
        },
        EntityGeom::MText {
            pos,
            text,
            height,
            width,
            rotation,
            rtl,
        } => EntityGeom::MText {
            pos: mv(*pos),
            text: text.clone(),
            height: *height,
            width: *width,
            rotation: *rotation,
            rtl: *rtl,
        },
        EntityGeom::Hatch {
            boundary,
            pattern,
            scale,
            angle_deg,
        } => EntityGeom::Hatch {
            boundary: boundary.iter().map(|p| mv(*p)).collect(),
            pattern: *pattern,
            scale: *scale,
            angle_deg: *angle_deg,
        },
        EntityGeom::BlockInsert {
            block_name,
            pos,
            scale,
            rotation,
            attribute_tag,
        } => EntityGeom::BlockInsert {
            block_name: block_name.clone(),
            pos: mv(*pos),
            scale: *scale,
            rotation: *rotation,
            attribute_tag: attribute_tag.clone(),
        },
    }
}

fn transform_geom_rotate(geom: &EntityGeom, center: Point2, angle_rad: f64) -> EntityGeom {
    let rot = |p: Point2| rotate_point(p, center, angle_rad);
    match geom {
        EntityGeom::Line { start, end } => EntityGeom::Line {
            start: rot(*start),
            end: rot(*end),
        },
        EntityGeom::Polyline {
            vertices,
            closed,
            width,
        } => EntityGeom::Polyline {
            vertices: vertices
                .iter()
                .map(|v| {
                    let p = rot(Point2::new(v.x, v.y));
                    PolyVertex {
                        x: p.x,
                        y: p.y,
                        bulge: v.bulge,
                    }
                })
                .collect(),
            closed: *closed,
            width: *width,
        },
        EntityGeom::Circle { center: c, radius } => EntityGeom::Circle {
            center: rot(*c),
            radius: *radius,
        },
        EntityGeom::Arc {
            center: c,
            radius,
            start_angle,
            end_angle,
        } => EntityGeom::Arc {
            center: rot(*c),
            radius: *radius,
            start_angle: norm_angle(*start_angle + angle_rad),
            end_angle: norm_angle(*end_angle + angle_rad),
        },
        EntityGeom::Point { pos } => EntityGeom::Point { pos: rot(*pos) },
        EntityGeom::Text {
            pos,
            text,
            height,
            rotation,
        } => EntityGeom::Text {
            pos: rot(*pos),
            text: text.clone(),
            height: *height,
            rotation: norm_angle(*rotation + angle_rad),
        },
        EntityGeom::Dimension {
            dim_kind,
            p1,
            p2,
            line_pt,
            vertex,
            override_text,
            assoc_entity_ids,
        } => EntityGeom::Dimension {
            dim_kind: *dim_kind,
            p1: rot(*p1),
            p2: rot(*p2),
            line_pt: rot(*line_pt),
            vertex: vertex.map(rot),
            override_text: override_text.clone(),
            assoc_entity_ids: assoc_entity_ids.clone(),
        },
        EntityGeom::MText {
            pos,
            text,
            height,
            width,
            rotation,
            rtl,
        } => EntityGeom::MText {
            pos: rot(*pos),
            text: text.clone(),
            height: *height,
            width: *width,
            rotation: norm_angle(*rotation + angle_rad),
            rtl: *rtl,
        },
        EntityGeom::Hatch {
            boundary,
            pattern,
            scale,
            angle_deg,
        } => EntityGeom::Hatch {
            boundary: boundary.iter().map(|p| rot(*p)).collect(),
            pattern: *pattern,
            scale: *scale,
            angle_deg: *angle_deg + angle_rad.to_degrees(),
        },
        EntityGeom::BlockInsert {
            block_name,
            pos,
            scale,
            rotation,
            attribute_tag,
        } => EntityGeom::BlockInsert {
            block_name: block_name.clone(),
            pos: rot(*pos),
            scale: *scale,
            rotation: norm_angle(*rotation + angle_rad),
            attribute_tag: attribute_tag.clone(),
        },
    }
}

fn transform_geom_scale(geom: &EntityGeom, base: Point2, factor: f64) -> EntityGeom {
    let f = factor.abs().max(1e-6);
    let sc = |p: Point2| scale_point(p, base, f);
    match geom {
        EntityGeom::Line { start, end } => EntityGeom::Line {
            start: sc(*start),
            end: sc(*end),
        },
        EntityGeom::Polyline {
            vertices,
            closed,
            width,
        } => EntityGeom::Polyline {
            vertices: vertices
                .iter()
                .map(|v| {
                    let p = sc(Point2::new(v.x, v.y));
                    PolyVertex {
                        x: p.x,
                        y: p.y,
                        bulge: v.bulge,
                    }
                })
                .collect(),
            closed: *closed,
            width: *width * f,
        },
        EntityGeom::Circle { center, radius } => EntityGeom::Circle {
            center: sc(*center),
            radius: *radius * f,
        },
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => EntityGeom::Arc {
            center: sc(*center),
            radius: *radius * f,
            start_angle: *start_angle,
            end_angle: *end_angle,
        },
        EntityGeom::Point { pos } => EntityGeom::Point { pos: sc(*pos) },
        EntityGeom::Text {
            pos,
            text,
            height,
            rotation,
        } => EntityGeom::Text {
            pos: sc(*pos),
            text: text.clone(),
            height: *height * f,
            rotation: *rotation,
        },
        EntityGeom::Dimension {
            dim_kind,
            p1,
            p2,
            line_pt,
            vertex,
            override_text,
            assoc_entity_ids,
        } => EntityGeom::Dimension {
            dim_kind: *dim_kind,
            p1: sc(*p1),
            p2: sc(*p2),
            line_pt: sc(*line_pt),
            vertex: vertex.map(sc),
            override_text: override_text.clone(),
            assoc_entity_ids: assoc_entity_ids.clone(),
        },
        EntityGeom::MText {
            pos,
            text,
            height,
            width,
            rotation,
            rtl,
        } => EntityGeom::MText {
            pos: sc(*pos),
            text: text.clone(),
            height: *height * f,
            width: *width * f,
            rotation: *rotation,
            rtl: *rtl,
        },
        EntityGeom::Hatch {
            boundary,
            pattern,
            scale,
            angle_deg,
        } => EntityGeom::Hatch {
            boundary: boundary.iter().map(|p| sc(*p)).collect(),
            pattern: *pattern,
            scale: *scale * f,
            angle_deg: *angle_deg,
        },
        EntityGeom::BlockInsert {
            block_name,
            pos,
            scale,
            rotation,
            attribute_tag,
        } => EntityGeom::BlockInsert {
            block_name: block_name.clone(),
            pos: sc(*pos),
            scale: *scale * f,
            rotation: *rotation,
            attribute_tag: attribute_tag.clone(),
        },
    }
}

fn transform_geom_mirror(geom: &EntityGeom, a: Point2, b: Point2) -> EntityGeom {
    let mir = |p: Point2| mirror_point(p, a, b);
    let axis_ang = a.angle_to(b);
    match geom {
        EntityGeom::Line { start, end } => EntityGeom::Line {
            start: mir(*start),
            end: mir(*end),
        },
        EntityGeom::Polyline {
            vertices,
            closed,
            width,
        } => EntityGeom::Polyline {
            vertices: vertices
                .iter()
                .map(|v| {
                    let p = mir(Point2::new(v.x, v.y));
                    PolyVertex {
                        x: p.x,
                        y: p.y,
                        bulge: -v.bulge,
                    }
                })
                .collect(),
            closed: *closed,
            width: *width,
        },
        EntityGeom::Circle { center, radius } => EntityGeom::Circle {
            center: mir(*center),
            radius: *radius,
        },
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => {
            // Mirroring swaps CCW orientation: new start = mirrored end, new end = mirrored start
            let ms = norm_angle(2.0 * axis_ang - *end_angle);
            let me = norm_angle(2.0 * axis_ang - *start_angle);
            EntityGeom::Arc {
                center: mir(*center),
                radius: *radius,
                start_angle: ms,
                end_angle: me,
            }
        }
        EntityGeom::Point { pos } => EntityGeom::Point { pos: mir(*pos) },
        EntityGeom::Text {
            pos,
            text,
            height,
            rotation,
        } => EntityGeom::Text {
            pos: mir(*pos),
            text: text.clone(),
            height: *height,
            rotation: norm_angle(2.0 * axis_ang - *rotation),
        },
        EntityGeom::Dimension {
            dim_kind,
            p1,
            p2,
            line_pt,
            vertex,
            override_text,
            ..
        } => EntityGeom::Dimension {
            dim_kind: *dim_kind,
            p1: mir(*p1),
            p2: mir(*p2),
            line_pt: mir(*line_pt),
            vertex: vertex.map(mir),
            override_text: override_text.clone(),
            assoc_entity_ids: Vec::new(),
        },
        EntityGeom::MText {
            pos,
            text,
            height,
            width,
            rotation,
            rtl,
        } => EntityGeom::MText {
            pos: mir(*pos),
            text: text.clone(),
            height: *height,
            width: *width,
            rotation: norm_angle(2.0 * axis_ang - *rotation),
            rtl: *rtl,
        },
        EntityGeom::Hatch {
            boundary,
            pattern,
            scale,
            angle_deg,
        } => EntityGeom::Hatch {
            boundary: boundary.iter().map(|p| mir(*p)).collect(),
            pattern: *pattern,
            scale: *scale,
            angle_deg: -*angle_deg,
        },
        EntityGeom::BlockInsert {
            block_name,
            pos,
            scale,
            rotation,
            attribute_tag,
        } => EntityGeom::BlockInsert {
            block_name: block_name.clone(),
            pos: mir(*pos),
            scale: *scale,
            rotation: norm_angle(2.0 * axis_ang - *rotation),
            attribute_tag: attribute_tag.clone(),
        },
    }
}

/// MOVE (`M`)
pub fn move_entities(doc: &mut CadDocument, ids: &[u64], dx: f64, dy: f64) -> Vec<u64> {
    let mut ops = Vec::new();
    let mut changed = Vec::new();
    for &id in ids {
        let Some(mut ent) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&ent.layer) {
            continue;
        }
        ent.geom = transform_geom_translate(&ent.geom, dx, dy);
        if let Some(op) = doc.replace_raw(ent) {
            ops.push(op);
            changed.push(id);
        }
    }
    doc.refresh_associative_dimensions(&changed, &mut ops);
    doc.push_undo_ops(ops);
    changed
}

/// COPY (`CO` / `CP`)
pub fn copy_entities(doc: &mut CadDocument, ids: &[u64], dx: f64, dy: f64) -> Vec<CadEntity> {
    let mut ops = Vec::new();
    let mut created = Vec::new();
    for &id in ids {
        let Some(src) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&src.layer) {
            continue;
        }
        let new_id = doc.alloc_id();
        let mut copy = src;
        copy.id = new_id;
        copy.geom = transform_geom_translate(&copy.geom, dx, dy);
        if let EntityGeom::Dimension {
            ref mut assoc_entity_ids,
            ..
        } = copy.geom
        {
            assoc_entity_ids.clear();
        }
        ops.push(doc.insert_raw(copy.clone()));
        created.push(copy);
    }
    doc.push_undo_ops(ops);
    created
}

/// ROTATE (`RO`)
pub fn rotate_entities(
    doc: &mut CadDocument,
    ids: &[u64],
    center: Point2,
    angle_rad: f64,
) -> Vec<u64> {
    let mut ops = Vec::new();
    let mut changed = Vec::new();
    for &id in ids {
        let Some(mut ent) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&ent.layer) {
            continue;
        }
        ent.geom = transform_geom_rotate(&ent.geom, center, angle_rad);
        if let Some(op) = doc.replace_raw(ent) {
            ops.push(op);
            changed.push(id);
        }
    }
    doc.refresh_associative_dimensions(&changed, &mut ops);
    doc.push_undo_ops(ops);
    changed
}

/// SCALE (`SC`)
pub fn scale_entities(
    doc: &mut CadDocument,
    ids: &[u64],
    base: Point2,
    factor: f64,
) -> Result<Vec<u64>, String> {
    if factor <= EPS {
        return Err("Scale factor must be positive.".into());
    }
    let mut ops = Vec::new();
    let mut changed = Vec::new();
    for &id in ids {
        let Some(mut ent) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&ent.layer) {
            continue;
        }
        ent.geom = transform_geom_scale(&ent.geom, base, factor);
        if let Some(op) = doc.replace_raw(ent) {
            ops.push(op);
            changed.push(id);
        }
    }
    doc.refresh_associative_dimensions(&changed, &mut ops);
    doc.push_undo_ops(ops);
    Ok(changed)
}

/// MIRROR (`MI`)
pub fn mirror_entities(
    doc: &mut CadDocument,
    ids: &[u64],
    axis_a: Point2,
    axis_b: Point2,
    erase_source: bool,
) -> Vec<CadEntity> {
    let mut ops = Vec::new();
    let mut created = Vec::new();
    for &id in ids {
        let Some(src) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&src.layer) {
            continue;
        }
        let new_geom = transform_geom_mirror(&src.geom, axis_a, axis_b);
        if erase_source {
            let mut updated = src;
            updated.geom = new_geom;
            if let Some(op) = doc.replace_raw(updated.clone()) {
                ops.push(op);
                created.push(updated);
            }
        } else {
            let new_id = doc.alloc_id();
            let mut copy = src;
            copy.id = new_id;
            copy.geom = new_geom;
            ops.push(doc.insert_raw(copy.clone()));
            created.push(copy);
        }
    }
    doc.push_undo_ops(ops);
    created
}

/// OFFSET (`O`): creates a parallel copy of Line, Circle, Arc, or Polyline on the side of `side_point`.
pub fn offset_entity(
    doc: &mut CadDocument,
    id: u64,
    distance: f64,
    side_point: Point2,
) -> Result<CadEntity, String> {
    if distance <= EPS {
        return Err("Offset distance must be positive.".into());
    }
    let src = doc
        .entities
        .get(&id)
        .cloned()
        .ok_or_else(|| format!("Entity {id} not found."))?;
    if doc.is_layer_locked(&src.layer) {
        return Err(format!("Layer '{}' is locked.", src.layer));
    }
    let new_geom = match &src.geom {
        EntityGeom::Line { start, end } => {
            let dx = end.x - start.x;
            let dy = end.y - start.y;
            let len = dx.hypot(dy);
            if len < EPS {
                return Err("Zero-length line cannot be offset.".into());
            }
            let cross = dx * (side_point.y - start.y) - dy * (side_point.x - start.x);
            let sign = if cross >= 0.0 { 1.0 } else { -1.0 };
            let nx = -dy / len * distance * sign;
            let ny = dx / len * distance * sign;
            EntityGeom::Line {
                start: Point2::new(start.x + nx, start.y + ny),
                end: Point2::new(end.x + nx, end.y + ny),
            }
        }
        EntityGeom::Circle { center, radius } => {
            let d = center.dist(side_point);
            let new_r = if d >= *radius {
                radius + distance
            } else {
                radius - distance
            };
            if new_r <= EPS {
                return Err("Offset radius would be <= 0.".into());
            }
            EntityGeom::Circle {
                center: *center,
                radius: new_r,
            }
        }
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => {
            let d = center.dist(side_point);
            let new_r = if d >= *radius {
                radius + distance
            } else {
                radius - distance
            };
            if new_r <= EPS {
                return Err("Offset arc radius would be <= 0.".into());
            }
            EntityGeom::Arc {
                center: *center,
                radius: new_r,
                start_angle: *start_angle,
                end_angle: *end_angle,
            }
        }
        EntityGeom::Polyline {
            vertices,
            closed,
            width,
        } => {
            if vertices.len() < 2 {
                return Err("Polyline needs at least 2 vertices.".into());
            }
            // Determine overall side from closest segment
            let n = vertices.len();
            let seg_count = if *closed { n } else { n - 1 };
            let mut best_d = f64::INFINITY;
            let mut side_sign = 1.0;
            for i in 0..seg_count {
                let a = Point2::new(vertices[i].x, vertices[i].y);
                let b = Point2::new(vertices[(i + 1) % n].x, vertices[(i + 1) % n].y);
                let (cp, _) = closest_point_on_segment(side_point, a, b);
                let d = cp.dist(side_point);
                if d < best_d {
                    best_d = d;
                    let cross =
                        (b.x - a.x) * (side_point.y - a.y) - (b.y - a.y) * (side_point.x - a.x);
                    side_sign = if cross >= 0.0 { 1.0 } else { -1.0 };
                }
            }
            // Build offset lines per segment and intersect consecutive offset lines
            let mut off_segs: Vec<(Point2, Point2)> = Vec::with_capacity(seg_count);
            for i in 0..seg_count {
                let a = Point2::new(vertices[i].x, vertices[i].y);
                let b = Point2::new(vertices[(i + 1) % n].x, vertices[(i + 1) % n].y);
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                let len = dx.hypot(dy).max(EPS);
                let nx = -dy / len * distance * side_sign;
                let ny = dx / len * distance * side_sign;
                off_segs.push((
                    Point2::new(a.x + nx, a.y + ny),
                    Point2::new(b.x + nx, b.y + ny),
                ));
            }
            let mut new_verts = Vec::with_capacity(n);
            if *closed {
                for i in 0..n {
                    let prev = off_segs[(i + n - 1) % n];
                    let curr = off_segs[i];
                    let pt =
                        intersect_infinite_lines(prev.0, prev.1, curr.0, curr.1).unwrap_or(curr.0);
                    new_verts.push(PolyVertex {
                        x: pt.x,
                        y: pt.y,
                        bulge: vertices[i].bulge,
                    });
                }
            } else {
                new_verts.push(PolyVertex {
                    x: off_segs[0].0.x,
                    y: off_segs[0].0.y,
                    bulge: vertices[0].bulge,
                });
                for i in 1..seg_count {
                    let prev = off_segs[i - 1];
                    let curr = off_segs[i];
                    let pt =
                        intersect_infinite_lines(prev.0, prev.1, curr.0, curr.1).unwrap_or(curr.0);
                    new_verts.push(PolyVertex {
                        x: pt.x,
                        y: pt.y,
                        bulge: vertices[i].bulge,
                    });
                }
                let last = off_segs[seg_count - 1].1;
                new_verts.push(PolyVertex {
                    x: last.x,
                    y: last.y,
                    bulge: 0.0,
                });
            }
            EntityGeom::Polyline {
                vertices: new_verts,
                closed: *closed,
                width: *width,
            }
        }
        _ => return Err("Offset is supported for Line, Polyline, Circle, and Arc.".into()),
    };

    let mut copy = src;
    copy.id = doc.alloc_id();
    copy.geom = new_geom;
    let op = doc.insert_raw(copy.clone());
    doc.push_undo_ops(vec![op]);
    Ok(copy)
}

/// Helper: extract all straight segments from an entity for intersection testing.
fn entity_segments(geom: &EntityGeom) -> Vec<(Point2, Point2)> {
    match geom {
        EntityGeom::Line { start, end } => vec![(*start, *end)],
        EntityGeom::Polyline {
            vertices, closed, ..
        } => {
            let n = vertices.len();
            if n < 2 {
                return Vec::new();
            }
            let count = if *closed { n } else { n - 1 };
            (0..count)
                .map(|i| {
                    (
                        Point2::new(vertices[i].x, vertices[i].y),
                        Point2::new(vertices[(i + 1) % n].x, vertices[(i + 1) % n].y),
                    )
                })
                .collect()
        }
        _ => Vec::new(),
    }
}

/// TRIM (`TR`): trims `target_id` at the portion closest to `pick_pt` against `cutting_ids` (or all visible entities if empty).
pub fn trim_entity(
    doc: &mut CadDocument,
    target_id: u64,
    pick_pt: Point2,
    cutting_ids: &[u64],
) -> Result<Vec<CadEntity>, String> {
    let target = doc
        .entities
        .get(&target_id)
        .cloned()
        .ok_or_else(|| format!("Entity {target_id} not found."))?;
    if doc.is_layer_locked(&target.layer) {
        return Err(format!("Layer '{}' is locked.", target.layer));
    }

    let cutters: Vec<CadEntity> = if cutting_ids.is_empty() {
        doc.query_viewport(target.bbox().inflated(1e-3))
            .into_iter()
            .filter(|e| e.id != target_id)
            .collect()
    } else {
        cutting_ids
            .iter()
            .filter(|&&id| id != target_id)
            .filter_map(|id| doc.entities.get(id).cloned())
            .collect()
    };

    match target.geom {
        EntityGeom::Line { start, end } => {
            let dx = end.x - start.x;
            let dy = end.y - start.y;
            let len_sq = dx * dx + dy * dy;
            if len_sq < EPS {
                return Err("Cannot trim zero-length line.".into());
            }
            let mut ts = vec![0.0_f64, 1.0_f64];
            for c in &cutters {
                for (a, b) in entity_segments(&c.geom) {
                    if let Some(pt) = intersect_segments(start, end, a, b) {
                        let t = ((pt.x - start.x) * dx + (pt.y - start.y) * dy) / len_sq;
                        if t > 1e-6 && t < 1.0 - 1e-6 {
                            ts.push(t);
                        }
                    }
                }
                match &c.geom {
                    EntityGeom::Circle { center, radius } => {
                        for pt in intersect_segment_circle(start, end, *center, *radius) {
                            let t = ((pt.x - start.x) * dx + (pt.y - start.y) * dy) / len_sq;
                            if t > 1e-6 && t < 1.0 - 1e-6 {
                                ts.push(t);
                            }
                        }
                    }
                    EntityGeom::Arc {
                        center,
                        radius,
                        start_angle,
                        end_angle,
                    } => {
                        for pt in intersect_segment_circle(start, end, *center, *radius) {
                            if angle_on_arc(center.angle_to(pt), *start_angle, *end_angle) {
                                let t = ((pt.x - start.x) * dx + (pt.y - start.y) * dy) / len_sq;
                                if t > 1e-6 && t < 1.0 - 1e-6 {
                                    ts.push(t);
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            ts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            ts.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
            if ts.len() <= 2 {
                return Err("No cutting edge intersects this line.".into());
            }

            let (_, pick_t) = closest_point_on_segment(pick_pt, start, end);
            let mut drop_idx = 0usize;
            for i in 0..(ts.len() - 1) {
                if pick_t >= ts[i] - 1e-6 && pick_t <= ts[i + 1] + 1e-6 {
                    drop_idx = i;
                    break;
                }
            }

            let mut ops = Vec::new();
            let mut kept = Vec::new();
            if let Some(op) = doc.remove_raw(target_id) {
                ops.push(op);
            }
            let pt_at = |t: f64| Point2::new(start.x + t * dx, start.y + t * dy);
            // Merge adjacent kept intervals around drop_idx: [0, ts[drop_idx]] and [ts[drop_idx+1], 1]
            let left_end = ts[drop_idx];
            let right_start = ts[drop_idx + 1];
            if left_end > 1e-6 {
                let mut e = target.clone();
                e.id = doc.alloc_id();
                e.geom = EntityGeom::Line {
                    start,
                    end: pt_at(left_end),
                };
                ops.push(doc.insert_raw(e.clone()));
                kept.push(e);
            }
            if 1.0 - right_start > 1e-6 {
                let mut e = target.clone();
                e.id = doc.alloc_id();
                e.geom = EntityGeom::Line {
                    start: pt_at(right_start),
                    end,
                };
                ops.push(doc.insert_raw(e.clone()));
                kept.push(e);
            }
            doc.push_undo_ops(ops);
            Ok(kept)
        }
        EntityGeom::Circle { center, radius } => {
            let mut angles = Vec::new();
            for c in &cutters {
                for (a, b) in entity_segments(&c.geom) {
                    for pt in intersect_segment_circle(a, b, center, radius) {
                        angles.push(norm_angle(center.angle_to(pt)));
                    }
                }
                if let EntityGeom::Circle {
                    center: c2,
                    radius: r2,
                } = c.geom
                {
                    for pt in intersect_circles(center, radius, c2, r2) {
                        angles.push(norm_angle(center.angle_to(pt)));
                    }
                }
            }
            angles.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            angles.dedup_by(|a, b| (*a - *b).abs() < 1e-5);
            if angles.len() < 2 {
                return Err("Circle needs at least 2 intersection points to trim.".into());
            }
            let pick_ang = norm_angle(center.angle_to(pick_pt));
            let n = angles.len();
            let mut drop_i = 0usize;
            for i in 0..n {
                let a = angles[i];
                let b = angles[(i + 1) % n];
                if angle_on_arc(pick_ang, a, b) {
                    drop_i = i;
                    break;
                }
            }
            let arc_start = angles[(drop_i + 1) % n];
            let arc_end = angles[drop_i];
            let mut arc = target.clone();
            arc.geom = EntityGeom::Arc {
                center,
                radius,
                start_angle: arc_start,
                end_angle: arc_end,
            };
            let mut ops = Vec::new();
            if let Some(op) = doc.replace_raw(arc.clone()) {
                ops.push(op);
            }
            doc.push_undo_ops(ops);
            Ok(vec![arc])
        }
        _ => Err("Trim is currently supported for Line and Circle.".into()),
    }
}

/// EXTEND (`EX`): extends the picked endpoint of a Line to the nearest boundary entity.
pub fn extend_entity(
    doc: &mut CadDocument,
    target_id: u64,
    pick_pt: Point2,
    boundary_ids: &[u64],
) -> Result<CadEntity, String> {
    let target = doc
        .entities
        .get(&target_id)
        .cloned()
        .ok_or_else(|| format!("Entity {target_id} not found."))?;
    if doc.is_layer_locked(&target.layer) {
        return Err(format!("Layer '{}' is locked.", target.layer));
    }
    let EntityGeom::Line { start, end } = target.geom else {
        return Err("Extend is supported for Line entities.".into());
    };
    let extend_end = pick_pt.dist(end) <= pick_pt.dist(start);
    let (anchor, moving) = if extend_end {
        (start, end)
    } else {
        (end, start)
    };
    let dx = moving.x - anchor.x;
    let dy = moving.y - anchor.y;
    let len_sq = dx * dx + dy * dy;
    if len_sq < EPS {
        return Err("Cannot extend zero-length line.".into());
    }

    let boundaries: Vec<CadEntity> = if boundary_ids.is_empty() {
        doc.entities
            .values()
            .filter(|e| e.id != target_id && doc.is_layer_visible(&e.layer))
            .cloned()
            .collect()
    } else {
        boundary_ids
            .iter()
            .filter(|&&id| id != target_id)
            .filter_map(|id| doc.entities.get(id).cloned())
            .collect()
    };

    let mut best_t = f64::INFINITY;
    let mut best_pt: Option<Point2> = None;

    for b in &boundaries {
        for (ba, bb) in entity_segments(&b.geom) {
            if let Some(pt) = intersect_infinite_lines(anchor, moving, ba, bb) {
                // Check pt lies on boundary segment [ba, bb]
                let (cp, _) = closest_point_on_segment(pt, ba, bb);
                if cp.dist(pt) > 1e-5 {
                    continue;
                }
                let t = ((pt.x - anchor.x) * dx + (pt.y - anchor.y) * dy) / len_sq;
                if t > 1.0 + 1e-6 && t < best_t {
                    best_t = t;
                    best_pt = Some(pt);
                }
            }
        }
        match &b.geom {
            EntityGeom::Circle { center, radius } => {
                for pt in intersect_infinite_line_circle(anchor, moving, *center, *radius) {
                    let t = ((pt.x - anchor.x) * dx + (pt.y - anchor.y) * dy) / len_sq;
                    if t > 1.0 + 1e-6 && t < best_t {
                        best_t = t;
                        best_pt = Some(pt);
                    }
                }
            }
            EntityGeom::Arc {
                center,
                radius,
                start_angle,
                end_angle,
            } => {
                for pt in intersect_infinite_line_circle(anchor, moving, *center, *radius) {
                    if !angle_on_arc(center.angle_to(pt), *start_angle, *end_angle) {
                        continue;
                    }
                    let t = ((pt.x - anchor.x) * dx + (pt.y - anchor.y) * dy) / len_sq;
                    if t > 1.0 + 1e-6 && t < best_t {
                        best_t = t;
                        best_pt = Some(pt);
                    }
                }
            }
            _ => {}
        }
    }

    let Some(new_pt) = best_pt else {
        return Err("No boundary edge found in extension direction.".into());
    };

    let mut updated = target;
    updated.geom = if extend_end {
        EntityGeom::Line { start, end: new_pt }
    } else {
        EntityGeom::Line { start: new_pt, end }
    };
    let mut ops = Vec::new();
    if let Some(op) = doc.replace_raw(updated.clone()) {
        ops.push(op);
    }
    doc.refresh_associative_dimensions(&[target_id], &mut ops);
    doc.push_undo_ops(ops);
    Ok(updated)
}

/// FILLET (`F`): joins two lines with a sharp corner (`radius == 0`) or tangent arc (`radius > 0`).
pub fn fillet_entities(
    doc: &mut CadDocument,
    id1: u64,
    id2: u64,
    radius: f64,
) -> Result<Option<CadEntity>, String> {
    if id1 == id2 {
        return Err("Select two distinct lines to fillet.".into());
    }
    let e1 = doc
        .entities
        .get(&id1)
        .cloned()
        .ok_or_else(|| format!("Entity {id1} not found."))?;
    let e2 = doc
        .entities
        .get(&id2)
        .cloned()
        .ok_or_else(|| format!("Entity {id2} not found."))?;
    let (EntityGeom::Line { start: a1, end: a2 }, EntityGeom::Line { start: b1, end: b2 }) =
        (e1.geom.clone(), e2.geom.clone())
    else {
        return Err("Fillet currently operates on two Line entities.".into());
    };
    let corner = intersect_infinite_lines(a1, a2, b1, b2)
        .ok_or_else(|| "Lines are parallel and cannot be filleted.".to_string())?;

    // Farther endpoints stay anchored; closer endpoints get trimmed to tangent/corner
    let far1 = if a1.dist(corner) >= a2.dist(corner) {
        a1
    } else {
        a2
    };
    let far2 = if b1.dist(corner) >= b2.dist(corner) {
        b1
    } else {
        b2
    };

    let u1x = far1.x - corner.x;
    let u1y = far1.y - corner.y;
    let l1 = u1x.hypot(u1y).max(EPS);
    let u1 = Point2::new(u1x / l1, u1y / l1);

    let u2x = far2.x - corner.x;
    let u2y = far2.y - corner.y;
    let l2 = u2x.hypot(u2y).max(EPS);
    let u2 = Point2::new(u2x / l2, u2y / l2);

    let mut ops = Vec::new();
    if radius <= EPS {
        let mut n1 = e1;
        n1.geom = EntityGeom::Line {
            start: far1,
            end: corner,
        };
        let mut n2 = e2;
        n2.geom = EntityGeom::Line {
            start: far2,
            end: corner,
        };
        if let Some(op) = doc.replace_raw(n1) {
            ops.push(op);
        }
        if let Some(op) = doc.replace_raw(n2) {
            ops.push(op);
        }
        doc.refresh_associative_dimensions(&[id1, id2], &mut ops);
        doc.push_undo_ops(ops);
        return Ok(None);
    }

    let dot = (u1.x * u2.x + u1.y * u2.y).clamp(-1.0, 1.0);
    let theta = dot.acos();
    if theta < 1e-4 || (std::f64::consts::PI - theta).abs() < 1e-4 {
        return Err("Lines are nearly collinear; cannot fillet with non-zero radius.".into());
    }
    let tan_dist = radius / (theta * 0.5).tan();
    if tan_dist > l1 || tan_dist > l2 {
        return Err("Fillet radius is too large for the selected line lengths.".into());
    }
    let t1 = Point2::new(corner.x + u1.x * tan_dist, corner.y + u1.y * tan_dist);
    let t2 = Point2::new(corner.x + u2.x * tan_dist, corner.y + u2.y * tan_dist);

    let bx = u1.x + u2.x;
    let by = u1.y + u2.y;
    let bl = bx.hypot(by).max(EPS);
    let center_dist = radius / (theta * 0.5).sin();
    let center = Point2::new(
        corner.x + (bx / bl) * center_dist,
        corner.y + (by / bl) * center_dist,
    );

    let ang1 = norm_angle(center.angle_to(t1));
    let ang2 = norm_angle(center.angle_to(t2));
    // Choose the shorter CCW arc between ang1 and ang2
    let diff = norm_angle(ang2 - ang1);
    let (sa, ea) = if diff <= std::f64::consts::PI {
        (ang1, ang2)
    } else {
        (ang2, ang1)
    };

    let mut n1 = e1.clone();
    n1.geom = EntityGeom::Line {
        start: far1,
        end: t1,
    };
    let mut n2 = e2;
    n2.geom = EntityGeom::Line {
        start: far2,
        end: t2,
    };
    let mut arc = e1;
    arc.id = doc.alloc_id();
    arc.geom = EntityGeom::Arc {
        center,
        radius,
        start_angle: sa,
        end_angle: ea,
    };

    if let Some(op) = doc.replace_raw(n1) {
        ops.push(op);
    }
    if let Some(op) = doc.replace_raw(n2) {
        ops.push(op);
    }
    ops.push(doc.insert_raw(arc.clone()));
    doc.refresh_associative_dimensions(&[id1, id2], &mut ops);
    doc.push_undo_ops(ops);
    Ok(Some(arc))
}

/// CHAMFER (`CHA`): bevels two lines by `dist1` and `dist2`.
pub fn chamfer_entities(
    doc: &mut CadDocument,
    id1: u64,
    id2: u64,
    dist1: f64,
    dist2: f64,
) -> Result<Option<CadEntity>, String> {
    if id1 == id2 {
        return Err("Select two distinct lines to chamfer.".into());
    }
    let e1 = doc
        .entities
        .get(&id1)
        .cloned()
        .ok_or_else(|| format!("Entity {id1} not found."))?;
    let e2 = doc
        .entities
        .get(&id2)
        .cloned()
        .ok_or_else(|| format!("Entity {id2} not found."))?;
    let (EntityGeom::Line { start: a1, end: a2 }, EntityGeom::Line { start: b1, end: b2 }) =
        (e1.geom.clone(), e2.geom.clone())
    else {
        return Err("Chamfer operates on two Line entities.".into());
    };
    let corner = intersect_infinite_lines(a1, a2, b1, b2)
        .ok_or_else(|| "Lines are parallel and cannot be chamfered.".to_string())?;

    let far1 = if a1.dist(corner) >= a2.dist(corner) {
        a1
    } else {
        a2
    };
    let far2 = if b1.dist(corner) >= b2.dist(corner) {
        b1
    } else {
        b2
    };
    let l1 = far1.dist(corner).max(EPS);
    let l2 = far2.dist(corner).max(EPS);
    if dist1 > l1 || dist2 > l2 {
        return Err("Chamfer distances exceed line lengths.".into());
    }
    let p1 = Point2::new(
        corner.x + (far1.x - corner.x) * (dist1 / l1),
        corner.y + (far1.y - corner.y) * (dist1 / l1),
    );
    let p2 = Point2::new(
        corner.x + (far2.x - corner.x) * (dist2 / l2),
        corner.y + (far2.y - corner.y) * (dist2 / l2),
    );

    let mut ops = Vec::new();
    let mut n1 = e1.clone();
    n1.geom = EntityGeom::Line {
        start: far1,
        end: p1,
    };
    let mut n2 = e2;
    n2.geom = EntityGeom::Line {
        start: far2,
        end: p2,
    };
    if let Some(op) = doc.replace_raw(n1) {
        ops.push(op);
    }
    if let Some(op) = doc.replace_raw(n2) {
        ops.push(op);
    }

    let bevel = if dist1 > EPS || dist2 > EPS {
        let mut b = e1;
        b.id = doc.alloc_id();
        b.geom = EntityGeom::Line { start: p1, end: p2 };
        ops.push(doc.insert_raw(b.clone()));
        Some(b)
    } else {
        None
    };

    doc.refresh_associative_dimensions(&[id1, id2], &mut ops);
    doc.push_undo_ops(ops);
    Ok(bevel)
}

/// BREAK (`BR`): splits a Line between `p1` and `p2` (removing the segment between them).
pub fn break_entity(
    doc: &mut CadDocument,
    id: u64,
    p1: Point2,
    p2: Point2,
) -> Result<Vec<CadEntity>, String> {
    let target = doc
        .entities
        .get(&id)
        .cloned()
        .ok_or_else(|| format!("Entity {id} not found."))?;
    if doc.is_layer_locked(&target.layer) {
        return Err(format!("Layer '{}' is locked.", target.layer));
    }
    let EntityGeom::Line { start, end } = target.geom else {
        return Err("Break is currently supported for Line entities.".into());
    };
    let (c1, t1) = closest_point_on_segment(p1, start, end);
    let (c2, t2) = closest_point_on_segment(p2, start, end);
    let (lo_t, lo_pt, hi_t, hi_pt) = if t1 <= t2 {
        (t1, c1, t2, c2)
    } else {
        (t2, c2, t1, c1)
    };

    let mut ops = Vec::new();
    let mut out = Vec::new();
    if let Some(op) = doc.remove_raw(id) {
        ops.push(op);
    }
    if lo_t > 1e-6 {
        let mut a = target.clone();
        a.id = doc.alloc_id();
        a.geom = EntityGeom::Line { start, end: lo_pt };
        ops.push(doc.insert_raw(a.clone()));
        out.push(a);
    }
    if 1.0 - hi_t > 1e-6 {
        let mut b = target;
        b.id = doc.alloc_id();
        b.geom = EntityGeom::Line { start: hi_pt, end };
        ops.push(doc.insert_raw(b.clone()));
        out.push(b);
    }
    doc.push_undo_ops(ops);
    Ok(out)
}

/// JOIN (`J`): joins touching Line/Polyline entities into a single Polyline.
pub fn join_entities(doc: &mut CadDocument, ids: &[u64]) -> Result<CadEntity, String> {
    if ids.len() < 2 {
        return Err("Select at least 2 entities to join.".into());
    }
    let mut chains: Vec<Vec<PolyVertex>> = Vec::new();
    let mut template: Option<CadEntity> = None;
    let mut valid_ids = Vec::new();

    for &id in ids {
        let Some(ent) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&ent.layer) {
            continue;
        }
        match &ent.geom {
            EntityGeom::Line { start, end } => {
                chains.push(vec![
                    PolyVertex {
                        x: start.x,
                        y: start.y,
                        bulge: 0.0,
                    },
                    PolyVertex {
                        x: end.x,
                        y: end.y,
                        bulge: 0.0,
                    },
                ]);
                valid_ids.push(id);
                if template.is_none() {
                    template = Some(ent);
                }
            }
            EntityGeom::Polyline { vertices, .. } if vertices.len() >= 2 => {
                chains.push(vertices.clone());
                valid_ids.push(id);
                if template.is_none() {
                    template = Some(ent);
                }
            }
            _ => {}
        }
    }

    let Some(mut base) = template else {
        return Err("No joinable Line or Polyline entities selected.".into());
    };
    let mut merged = chains.remove(0);
    let tol = 1e-3;
    let mut progress = true;
    while progress && !chains.is_empty() {
        progress = false;
        let head = Point2::new(merged[0].x, merged[0].y);
        let tail = Point2::new(merged.last().unwrap().x, merged.last().unwrap().y);
        for i in 0..chains.len() {
            let c_head = Point2::new(chains[i][0].x, chains[i][0].y);
            let c_tail = Point2::new(chains[i].last().unwrap().x, chains[i].last().unwrap().y);
            if tail.dist(c_head) <= tol {
                let c = chains.remove(i);
                merged.extend(c.into_iter().skip(1));
                progress = true;
                break;
            } else if tail.dist(c_tail) <= tol {
                let mut c = chains.remove(i);
                c.reverse();
                merged.extend(c.into_iter().skip(1));
                progress = true;
                break;
            } else if head.dist(c_tail) <= tol {
                let mut c = chains.remove(i);
                c.pop();
                c.extend(merged);
                merged = c;
                progress = true;
                break;
            } else if head.dist(c_head) <= tol {
                let mut c = chains.remove(i);
                c.reverse();
                c.pop();
                c.extend(merged);
                merged = c;
                progress = true;
                break;
            }
        }
    }

    let closed = merged.len() > 2
        && Point2::new(merged[0].x, merged[0].y).dist(Point2::new(
            merged.last().unwrap().x,
            merged.last().unwrap().y,
        )) <= tol;
    if closed {
        merged.pop();
    }

    let mut ops = Vec::new();
    for id in valid_ids {
        if let Some(op) = doc.remove_raw(id) {
            ops.push(op);
        }
    }
    base.id = doc.alloc_id();
    base.geom = EntityGeom::Polyline {
        vertices: merged,
        closed,
        width: 0.0,
    };
    ops.push(doc.insert_raw(base.clone()));
    doc.push_undo_ops(ops);
    Ok(base)
}

/// EXPLODE (`X`): explodes Polylines into individual Line segments.
pub fn explode_entities(doc: &mut CadDocument, ids: &[u64]) -> Vec<CadEntity> {
    let mut ops = Vec::new();
    let mut created = Vec::new();
    for &id in ids {
        let Some(ent) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&ent.layer) {
            continue;
        }
        if let EntityGeom::BlockInsert {
            block_name,
            pos,
            scale,
            rotation,
            ..
        } = &ent.geom
        {
            if let Some(blk) = doc.blocks.iter().find(|b| b.name == *block_name).cloned() {
                if let Some(op) = doc.remove_raw(id) {
                    ops.push(op);
                }
                for g in &blk.entities {
                    let mut child = ent.clone();
                    child.id = doc.alloc_id();
                    child.geom = crate::dxf_io::transform_block_geom(g, *pos, *scale, *rotation);
                    ops.push(doc.insert_raw(child.clone()));
                    created.push(child);
                }
            }
            continue;
        }
        if let EntityGeom::Polyline {
            vertices, closed, ..
        } = &ent.geom
        {
            let n = vertices.len();
            if n < 2 {
                continue;
            }
            if let Some(op) = doc.remove_raw(id) {
                ops.push(op);
            }
            let segs = if *closed { n } else { n - 1 };
            for i in 0..segs {
                let a = vertices[i];
                let b = vertices[(i + 1) % n];
                let mut line = ent.clone();
                line.id = doc.alloc_id();
                line.geom = EntityGeom::Line {
                    start: Point2::new(a.x, a.y),
                    end: Point2::new(b.x, b.y),
                };
                ops.push(doc.insert_raw(line.clone()));
                created.push(line);
            }
        }
    }
    doc.push_undo_ops(ops);
    created
}

/// STRETCH (`S`): moves only vertices/endpoints inside `window`, keeping exterior vertices anchored.
pub fn stretch_entities(
    doc: &mut CadDocument,
    ids: &[u64],
    window: BBox,
    dx: f64,
    dy: f64,
) -> Vec<u64> {
    let inside = |p: Point2| {
        p.x >= window.min_x && p.x <= window.max_x && p.y >= window.min_y && p.y <= window.max_y
    };
    let mut ops = Vec::new();
    let mut changed = Vec::new();
    for &id in ids {
        let Some(mut ent) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&ent.layer) {
            continue;
        }
        let mut did = false;
        match &mut ent.geom {
            EntityGeom::Line { start, end } => {
                if inside(*start) {
                    start.x += dx;
                    start.y += dy;
                    did = true;
                }
                if inside(*end) {
                    end.x += dx;
                    end.y += dy;
                    did = true;
                }
            }
            EntityGeom::Polyline { vertices, .. } => {
                for v in vertices.iter_mut() {
                    if inside(Point2::new(v.x, v.y)) {
                        v.x += dx;
                        v.y += dy;
                        did = true;
                    }
                }
            }
            EntityGeom::Circle { center, .. } if inside(*center) => {
                center.x += dx;
                center.y += dy;
                did = true;
            }
            EntityGeom::Arc { center, .. } if inside(*center) => {
                center.x += dx;
                center.y += dy;
                did = true;
            }
            EntityGeom::Point { pos } if inside(*pos) => {
                pos.x += dx;
                pos.y += dy;
                did = true;
            }
            _ => {}
        }
        if did {
            if let Some(op) = doc.replace_raw(ent) {
                ops.push(op);
                changed.push(id);
            }
        }
    }
    doc.refresh_associative_dimensions(&changed, &mut ops);
    doc.push_undo_ops(ops);
    changed
}

/// ARRAY RECTANGULAR (`AR` -> Rectangular)
pub fn array_rectangular(
    doc: &mut CadDocument,
    ids: &[u64],
    rows: usize,
    cols: usize,
    row_spacing: f64,
    col_spacing: f64,
) -> Vec<CadEntity> {
    let r_count = rows.clamp(1, 50);
    let c_count = cols.clamp(1, 50);
    let sources: Vec<CadEntity> = ids
        .iter()
        .filter_map(|id| doc.entities.get(id).cloned())
        .collect();
    let mut ops = Vec::new();
    let mut created = Vec::new();
    for r in 0..r_count {
        for c in 0..c_count {
            if r == 0 && c == 0 {
                continue;
            }
            let dx = (c as f64) * col_spacing;
            let dy = (r as f64) * row_spacing;
            for src in &sources {
                let mut copy = src.clone();
                copy.id = doc.alloc_id();
                copy.geom = transform_geom_translate(&src.geom, dx, dy);
                ops.push(doc.insert_raw(copy.clone()));
                created.push(copy);
            }
        }
    }
    doc.push_undo_ops(ops);
    created
}

/// ARRAY POLAR (`AR` -> Polar)
pub fn array_polar(
    doc: &mut CadDocument,
    ids: &[u64],
    center: Point2,
    count: usize,
    total_angle_rad: f64,
    rotate_items: bool,
) -> Vec<CadEntity> {
    let n = count.clamp(2, 120);
    let sources: Vec<CadEntity> = ids
        .iter()
        .filter_map(|id| doc.entities.get(id).cloned())
        .collect();
    let step = if (total_angle_rad.abs() - std::f64::consts::TAU).abs() < 1e-4 {
        total_angle_rad / (n as f64)
    } else {
        total_angle_rad / ((n - 1) as f64)
    };
    let mut ops = Vec::new();
    let mut created = Vec::new();
    for i in 1..n {
        let ang = step * (i as f64);
        for src in &sources {
            let mut copy = src.clone();
            copy.id = doc.alloc_id();
            copy.geom = if rotate_items {
                transform_geom_rotate(&src.geom, center, ang)
            } else {
                let b = src.bbox();
                let mid = Point2::new((b.min_x + b.max_x) * 0.5, (b.min_y + b.max_y) * 0.5);
                let target = rotate_point(mid, center, ang);
                transform_geom_translate(&src.geom, target.x - mid.x, target.y - mid.y)
            };
            ops.push(doc.insert_raw(copy.clone()));
            created.push(copy);
        }
    }
    doc.push_undo_ops(ops);
    created
}

/// Sample a point at parameter `t` in `[0, 1]` along a path entity (Line/Polyline/Circle/Arc).
fn sample_path_point(geom: &EntityGeom, t: f64) -> Option<Point2> {
    let tc = t.clamp(0.0, 1.0);
    match geom {
        EntityGeom::Line { start, end } => Some(Point2::new(
            start.x + (end.x - start.x) * tc,
            start.y + (end.y - start.y) * tc,
        )),
        EntityGeom::Circle { center, radius } => {
            let ang = tc * std::f64::consts::TAU;
            Some(Point2::new(
                center.x + radius * ang.cos(),
                center.y + radius * ang.sin(),
            ))
        }
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => {
            let span = norm_angle(end_angle - start_angle);
            let ang = start_angle + tc * span;
            Some(Point2::new(
                center.x + radius * ang.cos(),
                center.y + radius * ang.sin(),
            ))
        }
        EntityGeom::Polyline {
            vertices, closed, ..
        } => {
            let segs = entity_segments(&EntityGeom::Polyline {
                vertices: vertices.clone(),
                closed: *closed,
                width: 0.0,
            });
            if segs.is_empty() {
                return None;
            }
            let total: f64 = segs.iter().map(|(a, b)| a.dist(*b)).sum();
            if total < EPS {
                return Some(segs[0].0);
            }
            let target_d = tc * total;
            let mut acc = 0.0;
            for (a, b) in &segs {
                let d = a.dist(*b);
                if acc + d >= target_d || d < EPS {
                    let local = if d < EPS { 0.0 } else { (target_d - acc) / d };
                    return Some(Point2::new(
                        a.x + (b.x - a.x) * local,
                        a.y + (b.y - a.y) * local,
                    ));
                }
                acc += d;
            }
            Some(segs.last().unwrap().1)
        }
        _ => None,
    }
}

/// ARRAY PATH (`AR` -> Path)
pub fn array_path(
    doc: &mut CadDocument,
    ids: &[u64],
    path_id: u64,
    count: usize,
) -> Result<Vec<CadEntity>, String> {
    let n = count.clamp(2, 120);
    let path_geom = doc
        .entities
        .get(&path_id)
        .map(|e| e.geom.clone())
        .ok_or_else(|| format!("Path entity {path_id} not found."))?;
    let p0 = sample_path_point(&path_geom, 0.0)
        .ok_or_else(|| "Unsupported path entity for Path Array.".to_string())?;
    let sources: Vec<CadEntity> = ids
        .iter()
        .filter(|&&id| id != path_id)
        .filter_map(|id| doc.entities.get(id).cloned())
        .collect();
    let mut ops = Vec::new();
    let mut created = Vec::new();
    for i in 1..n {
        let t = (i as f64) / ((n - 1) as f64);
        if let Some(pt) = sample_path_point(&path_geom, t) {
            let dx = pt.x - p0.x;
            let dy = pt.y - p0.y;
            for src in &sources {
                let mut copy = src.clone();
                copy.id = doc.alloc_id();
                copy.geom = transform_geom_translate(&src.geom, dx, dy);
                ops.push(doc.insert_raw(copy.clone()));
                created.push(copy);
            }
        }
    }
    doc.push_undo_ops(ops);
    Ok(created)
}

/// ALIGN (`AL`): aligns `ids` from `(src1, src2)` onto `(dst1, dst2)` with optional uniform scaling.
pub fn align_entities(
    doc: &mut CadDocument,
    ids: &[u64],
    src1: Point2,
    dst1: Point2,
    src2: Point2,
    dst2: Point2,
    scale_to_fit: bool,
) -> Result<Vec<u64>, String> {
    let src_len = src1.dist(src2);
    let dst_len = dst1.dist(dst2);
    if src_len < EPS || dst_len < EPS {
        return Err("Alignment reference points must be distinct.".into());
    }
    let rot_ang = dst1.angle_to(dst2) - src1.angle_to(src2);
    let scale = if scale_to_fit { dst_len / src_len } else { 1.0 };
    let dx = dst1.x - src1.x;
    let dy = dst1.y - src1.y;

    let mut ops = Vec::new();
    let mut changed = Vec::new();
    for &id in ids {
        let Some(mut ent) = doc.entities.get(&id).cloned() else {
            continue;
        };
        if doc.is_layer_locked(&ent.layer) {
            continue;
        }
        let mut g = transform_geom_translate(&ent.geom, dx, dy);
        g = transform_geom_rotate(&g, dst1, rot_ang);
        if (scale - 1.0).abs() > 1e-6 {
            g = transform_geom_scale(&g, dst1, scale);
        }
        ent.geom = g;
        if let Some(op) = doc.replace_raw(ent) {
            ops.push(op);
            changed.push(id);
        }
    }
    doc.refresh_associative_dimensions(&changed, &mut ops);
    doc.push_undo_ops(ops);
    Ok(changed)
}

/// LENGTHEN (`LEN`): changes a Line's length by `delta` (`is_total = false`) or sets it to `total` (`is_total = true`).
pub fn lengthen_entity(
    doc: &mut CadDocument,
    id: u64,
    value: f64,
    is_total: bool,
    pick_pt: Point2,
) -> Result<CadEntity, String> {
    let target = doc
        .entities
        .get(&id)
        .cloned()
        .ok_or_else(|| format!("Entity {id} not found."))?;
    if doc.is_layer_locked(&target.layer) {
        return Err(format!("Layer '{}' is locked.", target.layer));
    }
    let EntityGeom::Line { start, end } = target.geom else {
        return Err("Lengthen is currently supported for Line entities.".into());
    };
    let cur_len = start.dist(end);
    if cur_len < EPS {
        return Err("Zero-length line cannot be lengthened.".into());
    }
    let new_len = if is_total { value } else { cur_len + value };
    if new_len <= EPS {
        return Err("Resulting length must be positive.".into());
    }
    let move_end = pick_pt.dist(end) <= pick_pt.dist(start);
    let mut updated = target;
    updated.geom = if move_end {
        let ux = (end.x - start.x) / cur_len;
        let uy = (end.y - start.y) / cur_len;
        EntityGeom::Line {
            start,
            end: Point2::new(start.x + ux * new_len, start.y + uy * new_len),
        }
    } else {
        let ux = (start.x - end.x) / cur_len;
        let uy = (start.y - end.y) / cur_len;
        EntityGeom::Line {
            start: Point2::new(end.x + ux * new_len, end.y + uy * new_len),
            end,
        }
    };
    let mut ops = Vec::new();
    if let Some(op) = doc.replace_raw(updated.clone()) {
        ops.push(op);
    }
    doc.refresh_associative_dimensions(&[id], &mut ops);
    doc.push_undo_ops(ops);
    Ok(updated)
}

/// DIVIDE (`DIV`): places `segments - 1` equally spaced Point nodes along an entity.
pub fn divide_entity(
    doc: &mut CadDocument,
    id: u64,
    segments: usize,
) -> Result<Vec<CadEntity>, String> {
    if segments < 2 {
        return Err("Divide requires at least 2 segments.".into());
    }
    let src = doc
        .entities
        .get(&id)
        .cloned()
        .ok_or_else(|| format!("Entity {id} not found."))?;
    let mut ops = Vec::new();
    let mut pts = Vec::new();
    for i in 1..segments {
        let t = (i as f64) / (segments as f64);
        if let Some(pos) = sample_path_point(&src.geom, t) {
            let mut node = src.clone();
            node.id = doc.alloc_id();
            node.geom = EntityGeom::Point { pos };
            ops.push(doc.insert_raw(node.clone()));
            pts.push(node);
        }
    }
    doc.push_undo_ops(ops);
    Ok(pts)
}

/// MEASURE (`ME`): places Point nodes at fixed `interval` along an entity.
pub fn measure_entity(
    doc: &mut CadDocument,
    id: u64,
    interval: f64,
) -> Result<Vec<CadEntity>, String> {
    if interval <= EPS {
        return Err("Measure interval must be positive.".into());
    }
    let src = doc
        .entities
        .get(&id)
        .cloned()
        .ok_or_else(|| format!("Entity {id} not found."))?;
    let total_len = match &src.geom {
        EntityGeom::Line { start, end } => start.dist(*end),
        EntityGeom::Circle { radius, .. } => std::f64::consts::TAU * radius,
        EntityGeom::Arc {
            radius,
            start_angle,
            end_angle,
            ..
        } => radius * norm_angle(end_angle - start_angle),
        EntityGeom::Polyline { .. } => entity_segments(&src.geom)
            .iter()
            .map(|(a, b)| a.dist(*b))
            .sum(),
        _ => return Err("Measure is supported for Line, Polyline, Circle, and Arc.".into()),
    };
    let count = ((total_len / interval).floor() as usize).min(500);
    let mut ops = Vec::new();
    let mut pts = Vec::new();
    for i in 1..=count {
        let d = (i as f64) * interval;
        if d >= total_len - EPS {
            break;
        }
        let t = d / total_len;
        if let Some(pos) = sample_path_point(&src.geom, t) {
            let mut node = src.clone();
            node.id = doc.alloc_id();
            node.geom = EntityGeom::Point { pos };
            ops.push(doc.insert_raw(node.clone()));
            pts.push(node);
        }
    }
    doc.push_undo_ops(ops);
    Ok(pts)
}

/// PEDIT (`PE`): polyline editing operations.
pub fn pedit_entity(doc: &mut CadDocument, id: u64, op: PeditOp) -> Result<CadEntity, String> {
    let mut ent = doc
        .entities
        .get(&id)
        .cloned()
        .ok_or_else(|| format!("Entity {id} not found."))?;
    if doc.is_layer_locked(&ent.layer) {
        return Err(format!("Layer '{}' is locked.", ent.layer));
    }
    match (&mut ent.geom, op) {
        (EntityGeom::Line { start, end }, PeditOp::ConvertLine) => {
            ent.geom = EntityGeom::Polyline {
                vertices: vec![
                    PolyVertex {
                        x: start.x,
                        y: start.y,
                        bulge: 0.0,
                    },
                    PolyVertex {
                        x: end.x,
                        y: end.y,
                        bulge: 0.0,
                    },
                ],
                closed: false,
                width: 0.0,
            };
        }
        (EntityGeom::Polyline { closed, .. }, PeditOp::Close) => *closed = true,
        (EntityGeom::Polyline { closed, .. }, PeditOp::Open) => *closed = false,
        (EntityGeom::Polyline { width, .. }, PeditOp::Width { width: w }) => *width = w.max(0.0),
        (EntityGeom::Polyline { vertices, .. }, PeditOp::Reverse) => vertices.reverse(),
        _ => return Err("Pedit operation not applicable to this entity type.".into()),
    }
    let mut ops = Vec::new();
    if let Some(uop) = doc.replace_raw(ent.clone()) {
        ops.push(uop);
    }
    doc.push_undo_ops(ops);
    Ok(ent)
}

/// GRIPS: return interactive grip handles for a selected entity.
pub fn get_entity_grips(doc: &CadDocument, id: u64) -> Vec<GripPoint> {
    let Some(ent) = doc.entities.get(&id) else {
        return Vec::new();
    };
    match &ent.geom {
        EntityGeom::Line { start, end } => vec![
            GripPoint {
                index: 0,
                point: *start,
                kind: GripKind::Endpoint,
            },
            GripPoint {
                index: 1,
                point: start.mid(*end),
                kind: GripKind::Midpoint,
            },
            GripPoint {
                index: 2,
                point: *end,
                kind: GripKind::Endpoint,
            },
        ],
        EntityGeom::Polyline { vertices, .. } => vertices
            .iter()
            .enumerate()
            .map(|(i, v)| GripPoint {
                index: i,
                point: Point2::new(v.x, v.y),
                kind: GripKind::Vertex,
            })
            .collect(),
        EntityGeom::Circle { center, radius } => vec![
            GripPoint {
                index: 0,
                point: *center,
                kind: GripKind::Center,
            },
            GripPoint {
                index: 1,
                point: Point2::new(center.x + radius, center.y),
                kind: GripKind::Quadrant,
            },
            GripPoint {
                index: 2,
                point: Point2::new(center.x, center.y + radius),
                kind: GripKind::Quadrant,
            },
            GripPoint {
                index: 3,
                point: Point2::new(center.x - radius, center.y),
                kind: GripKind::Quadrant,
            },
            GripPoint {
                index: 4,
                point: Point2::new(center.x, center.y - radius),
                kind: GripKind::Quadrant,
            },
        ],
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => {
            let mid_ang = *start_angle + norm_angle(end_angle - start_angle) * 0.5;
            vec![
                GripPoint {
                    index: 0,
                    point: *center,
                    kind: GripKind::Center,
                },
                GripPoint {
                    index: 1,
                    point: Point2::new(
                        center.x + radius * start_angle.cos(),
                        center.y + radius * start_angle.sin(),
                    ),
                    kind: GripKind::Endpoint,
                },
                GripPoint {
                    index: 2,
                    point: Point2::new(
                        center.x + radius * mid_ang.cos(),
                        center.y + radius * mid_ang.sin(),
                    ),
                    kind: GripKind::Midpoint,
                },
                GripPoint {
                    index: 3,
                    point: Point2::new(
                        center.x + radius * end_angle.cos(),
                        center.y + radius * end_angle.sin(),
                    ),
                    kind: GripKind::Endpoint,
                },
            ]
        }
        EntityGeom::Point { pos } => vec![GripPoint {
            index: 0,
            point: *pos,
            kind: GripKind::Vertex,
        }],
        EntityGeom::Text { pos, .. }
        | EntityGeom::MText { pos, .. }
        | EntityGeom::BlockInsert { pos, .. } => vec![GripPoint {
            index: 0,
            point: *pos,
            kind: GripKind::Vertex,
        }],
        EntityGeom::Hatch { boundary, .. } => boundary
            .iter()
            .enumerate()
            .map(|(i, p)| GripPoint {
                index: i,
                point: *p,
                kind: GripKind::Vertex,
            })
            .collect(),
        EntityGeom::Dimension {
            p1, p2, line_pt, ..
        } => vec![
            GripPoint {
                index: 0,
                point: *p1,
                kind: GripKind::DimPoint,
            },
            GripPoint {
                index: 1,
                point: *p2,
                kind: GripKind::DimPoint,
            },
            GripPoint {
                index: 2,
                point: *line_pt,
                kind: GripKind::DimPoint,
            },
        ],
    }
}

/// GRIPS: move a specific grip handle to `new_pos`, updating associative dimensions automatically.
pub fn move_grip(
    doc: &mut CadDocument,
    id: u64,
    grip_index: usize,
    new_pos: Point2,
) -> Result<CadEntity, String> {
    let mut ent = doc
        .entities
        .get(&id)
        .cloned()
        .ok_or_else(|| format!("Entity {id} not found."))?;
    if doc.is_layer_locked(&ent.layer) {
        return Err(format!("Layer '{}' is locked.", ent.layer));
    }

    match &mut ent.geom {
        EntityGeom::Line { start, end } => match grip_index {
            0 => *start = new_pos,
            1 => {
                let m = start.mid(*end);
                let dx = new_pos.x - m.x;
                let dy = new_pos.y - m.y;
                start.x += dx;
                start.y += dy;
                end.x += dx;
                end.y += dy;
            }
            2 => *end = new_pos,
            _ => return Err("Invalid Line grip index.".into()),
        },
        EntityGeom::Polyline { vertices, .. } => {
            if let Some(v) = vertices.get_mut(grip_index) {
                v.x = new_pos.x;
                v.y = new_pos.y;
            } else {
                return Err("Invalid Polyline grip index.".into());
            }
        }
        EntityGeom::Circle { center, radius } => match grip_index {
            0 => *center = new_pos,
            1..=4 => *radius = center.dist(new_pos).max(1e-4),
            _ => return Err("Invalid Circle grip index.".into()),
        },
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => match grip_index {
            0 => *center = new_pos,
            1 => *start_angle = norm_angle(center.angle_to(new_pos)),
            2 => *radius = center.dist(new_pos).max(1e-4),
            3 => *end_angle = norm_angle(center.angle_to(new_pos)),
            _ => return Err("Invalid Arc grip index.".into()),
        },
        EntityGeom::Point { pos } => *pos = new_pos,
        EntityGeom::Text { pos, .. }
        | EntityGeom::MText { pos, .. }
        | EntityGeom::BlockInsert { pos, .. } => *pos = new_pos,
        EntityGeom::Hatch { boundary, .. } => {
            if let Some(p) = boundary.get_mut(grip_index) {
                *p = new_pos;
            } else {
                return Err("Invalid Hatch grip index.".into());
            }
        }
        EntityGeom::Dimension {
            p1, p2, line_pt, ..
        } => match grip_index {
            0 => *p1 = new_pos,
            1 => *p2 = new_pos,
            2 => *line_pt = new_pos,
            _ => return Err("Invalid Dimension grip index.".into()),
        },
    }

    let mut ops = Vec::new();
    if let Some(op) = doc.replace_raw(ent.clone()) {
        ops.push(op);
    }
    doc.refresh_associative_dimensions(&[id], &mut ops);
    doc.push_undo_ops(ops);
    Ok(ent)
}

/// SELECTION CYCLING: returns all visible entities within `tolerance` of `pt`, sorted by distance.
pub fn pick_candidates(doc: &CadDocument, pt: Point2, tolerance: f64) -> Vec<u64> {
    let ids = doc.index.query_radius(pt, tolerance);
    let mut hits: Vec<(f64, u64)> = Vec::new();
    for id in ids {
        let Some(ent) = doc.entities.get(&id) else {
            continue;
        };
        if !doc.is_layer_visible(&ent.layer) {
            continue;
        }
        let d = distance_to_geom(pt, &ent.geom);
        if d <= tolerance {
            hits.push((d, id));
        }
    }
    hits.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    hits.into_iter().map(|(_, id)| id).collect()
}

/// QUICK SELECT (`QSELECT`): filter visible entities by optional layer and/or geometry kind.
pub fn quick_select(doc: &CadDocument, layer: Option<&str>, geom_kind: Option<&str>) -> Vec<u64> {
    doc.entities
        .values()
        .filter(|e| doc.is_layer_visible(&e.layer))
        .filter(|e| layer.map(|l| e.layer == l).unwrap_or(true))
        .filter(|e| geom_kind.map(|k| e.geom.kind_name() == k).unwrap_or(true))
        .map(|e| e.id)
        .collect()
}

fn distance_to_geom(pt: Point2, geom: &EntityGeom) -> f64 {
    match geom {
        EntityGeom::Line { start, end } => closest_point_on_segment(pt, *start, *end).0.dist(pt),
        EntityGeom::Polyline { .. } => entity_segments(geom)
            .into_iter()
            .map(|(a, b)| closest_point_on_segment(pt, a, b).0.dist(pt))
            .fold(f64::INFINITY, f64::min),
        EntityGeom::Circle { center, radius } => (center.dist(pt) - radius).abs(),
        EntityGeom::Arc {
            center,
            radius,
            start_angle,
            end_angle,
        } => {
            let ang = center.angle_to(pt);
            if angle_on_arc(ang, *start_angle, *end_angle) {
                (center.dist(pt) - radius).abs()
            } else {
                let s = Point2::new(
                    center.x + radius * start_angle.cos(),
                    center.y + radius * start_angle.sin(),
                );
                let e = Point2::new(
                    center.x + radius * end_angle.cos(),
                    center.y + radius * end_angle.sin(),
                );
                pt.dist(s).min(pt.dist(e))
            }
        }
        EntityGeom::Point { pos } => pt.dist(*pos),
        EntityGeom::Text { pos, .. }
        | EntityGeom::MText { pos, .. }
        | EntityGeom::BlockInsert { pos, .. } => pt.dist(*pos),
        EntityGeom::Hatch { boundary, .. } => boundary
            .iter()
            .map(|p| pt.dist(*p))
            .fold(f64::INFINITY, f64::min),
        EntityGeom::Dimension {
            p1, p2, line_pt, ..
        } => closest_point_on_segment(pt, *p1, *p2)
            .0
            .dist(pt)
            .min(pt.dist(*line_pt)),
    }
}
