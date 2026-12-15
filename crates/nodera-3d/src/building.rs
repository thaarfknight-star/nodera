//! Architectural 3D Building Generators (Walls with Door/Window Boolean cutouts, Floors, Columns, Stairs).

use crate::math::Vec3;
use crate::mesh::{generate_primitive_mesh, MeshData, PrimitiveSpec};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OpeningKind {
    Door,
    Window,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct WallOpening {
    /// Distance from left end of wall to center of opening (meters)
    pub offset_m: f32,
    pub width_m: f32,
    /// Height of opening bottom from floor (0.0 for door, e.g. 0.9 for window)
    pub sill_m: f32,
    pub height_m: f32,
    pub kind: OpeningKind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "building", rename_all = "snake_case")]
pub enum BuildingSpec {
    Wall {
        length: f32,
        height: f32,
        thickness: f32,
        #[serde(default)]
        openings: Vec<WallOpening>,
    },
    FloorSlab {
        width: f32,
        depth: f32,
        thickness: f32,
    },
    Column {
        width: f32,
        depth: f32,
        height: f32,
    },
    Stairs {
        width: f32,
        total_height: f32,
        total_run: f32,
        steps: u32,
    },
}

pub(crate) fn append_box_part(
    positions: &mut Vec<f32>,
    normals: &mut Vec<f32>,
    indices: &mut Vec<u32>,
    center: Vec3,
    w: f32,
    h: f32,
    d: f32,
) {
    if w <= 0.005 || h <= 0.005 || d <= 0.005 {
        return;
    }
    let m = generate_primitive_mesh(PrimitiveSpec::Box {
        width: w,
        height: h,
        depth: d,
    });
    let base = (positions.len() / 3) as u32;
    for c in m.positions.as_chunks::<3>().0 {
        positions.extend_from_slice(&[c[0] + center.x, c[1] + center.y, c[2] + center.z]);
    }
    normals.extend_from_slice(&m.normals);
    for idx in m.indices {
        indices.push(base + idx);
    }
}

pub(crate) fn finalize_mesh(positions: Vec<f32>, normals: Vec<f32>, indices: Vec<u32>) -> MeshData {
    let mut edge_indices = Vec::with_capacity(indices.len() * 2);
    for tri in indices.as_chunks::<3>().0 {
        edge_indices.extend_from_slice(&[tri[0], tri[1], tri[1], tri[2], tri[2], tri[0]]);
    }
    MeshData {
        positions,
        normals,
        colors: Vec::new(),
        indices,
        edge_indices,
    }
}

pub fn generate_building_mesh(spec: &BuildingSpec) -> MeshData {
    match spec {
        BuildingSpec::Wall {
            length,
            height,
            thickness,
            openings,
        } => build_wall_with_openings(*length, *height, *thickness, openings),
        BuildingSpec::FloorSlab {
            width,
            depth,
            thickness,
        } => generate_primitive_mesh(PrimitiveSpec::Box {
            width: *width,
            height: *thickness,
            depth: *depth,
        }),
        BuildingSpec::Column {
            width,
            depth,
            height,
        } => generate_primitive_mesh(PrimitiveSpec::Box {
            width: *width,
            height: *height,
            depth: *depth,
        }),
        BuildingSpec::Stairs {
            width,
            total_height,
            total_run,
            steps,
        } => build_stairs(*width, *total_height, *total_run, (*steps).clamp(3, 30)),
    }
}

/// Analytical Boolean wall generator: splits wall around doors & windows, adding lintels, sills, and frames.
fn build_wall_with_openings(
    length: f32,
    height: f32,
    thickness: f32,
    openings: &[WallOpening],
) -> MeshData {
    let len = length.abs().max(0.2);
    let h = height.abs().max(0.5);
    let t = thickness.abs().max(0.05);

    if openings.is_empty() {
        return generate_primitive_mesh(PrimitiveSpec::Box {
            width: len,
            height: h,
            depth: t,
        });
    }

    let mut sorted: Vec<WallOpening> = openings.to_vec();
    sorted.sort_by(|a, b| {
        a.offset_m
            .partial_cmp(&b.offset_m)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut pos = Vec::new();
    let mut nor = Vec::new();
    let mut idx = Vec::new();

    let half_l = len * 0.5;
    let half_h = h * 0.5;
    let mut cursor = 0.0_f32;

    for op in sorted {
        let o_start = (op.offset_m - op.width_m * 0.5).clamp(cursor, len);
        let o_end = (op.offset_m + op.width_m * 0.5).clamp(o_start, len);
        let o_w = o_end - o_start;
        if o_w < 0.05 {
            continue;
        }

        // Solid wall segment before opening
        if o_start - cursor > 0.02 {
            let seg_w = o_start - cursor;
            let cx = -half_l + cursor + seg_w * 0.5;
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(cx, 0.0, 0.0),
                seg_w,
                h,
                t,
            );
        }

        let op_cx = -half_l + o_start + o_w * 0.5;
        let sill = op.sill_m.clamp(0.0, h - 0.2);
        let top = (sill + op.height_m).clamp(sill + 0.1, h);

        // Sill wall below window
        if sill > 0.02 {
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(op_cx, -half_h + sill * 0.5, 0.0),
                o_w,
                sill,
                t,
            );
        }
        // Header lintel above opening
        if h - top > 0.02 {
            let lintel_h = h - top;
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(op_cx, -half_h + top + lintel_h * 0.5, 0.0),
                o_w,
                lintel_h,
                t,
            );
        }
        // Slim architectural frame jambs & head
        let frame_t = 0.05_f32;
        let op_h = top - sill;
        let op_cy = -half_h + sill + op_h * 0.5;
        append_box_part(
            &mut pos,
            &mut nor,
            &mut idx,
            Vec3::new(-half_l + o_start + frame_t * 0.5, op_cy, 0.0),
            frame_t,
            op_h,
            t * 1.12,
        );
        append_box_part(
            &mut pos,
            &mut nor,
            &mut idx,
            Vec3::new(-half_l + o_end - frame_t * 0.5, op_cy, 0.0),
            frame_t,
            op_h,
            t * 1.12,
        );
        append_box_part(
            &mut pos,
            &mut nor,
            &mut idx,
            Vec3::new(op_cx, -half_h + top - frame_t * 0.5, 0.0),
            o_w,
            frame_t,
            t * 1.12,
        );

        cursor = o_end;
    }

    // Remaining solid wall after last opening
    if len - cursor > 0.02 {
        let seg_w = len - cursor;
        let cx = -half_l + cursor + seg_w * 0.5;
        append_box_part(
            &mut pos,
            &mut nor,
            &mut idx,
            Vec3::new(cx, 0.0, 0.0),
            seg_w,
            h,
            t,
        );
    }

    finalize_mesh(pos, nor, idx)
}

fn build_stairs(width: f32, total_height: f32, total_run: f32, steps: u32) -> MeshData {
    let w = width.abs().max(0.5);
    let h = total_height.abs().max(0.4);
    let run = total_run.abs().max(0.8);
    let step_h = h / (steps as f32);
    let step_d = run / (steps as f32);
    let half_h = h * 0.5;
    let half_run = run * 0.5;

    let mut pos = Vec::new();
    let mut nor = Vec::new();
    let mut idx = Vec::new();

    for i in 0..steps {
        let cur_h = step_h * ((i + 1) as f32);
        let cz = -half_run + step_d * (i as f32 + 0.5);
        let cy = -half_h + cur_h * 0.5;
        append_box_part(
            &mut pos,
            &mut nor,
            &mut idx,
            Vec3::new(0.0, cy, cz),
            w,
            cur_h,
            step_d,
        );
    }

    finalize_mesh(pos, nor, idx)
}
