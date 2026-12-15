//! Parametric low-poly mesh generator (Box, Cylinder, Sphere, Cone, Plane, Pyramid) for `nodera-3d`.

use crate::math::{Aabb, Vec3};
use serde::{Deserialize, Serialize};
use std::f32::consts::{PI, TAU};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeshData {
    /// Flat `[x, y, z, ...]` vertex positions
    pub positions: Vec<f32>,
    /// Flat `[nx, ny, nz, ...]` vertex normals
    pub normals: Vec<f32>,
    /// Optional flat `[r, g, b, ...]` per-vertex albedo colors (0.0..1.0) for multi-part equipment
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub colors: Vec<f32>,
    /// Triangle index list
    pub indices: Vec<u32>,
    /// Line-segment index list for crisp Wireframe & Shaded+Edges modes
    pub edge_indices: Vec<u32>,
}

impl MeshData {
    pub fn triangle_count(&self) -> usize {
        self.indices.len() / 3
    }

    pub fn local_aabb(&self) -> Aabb {
        let mut b = Aabb::empty();
        for c in self.positions.as_chunks::<3>().0 {
            b.expand(Vec3::new(c[0], c[1], c[2]));
        }
        b
    }

    fn build_edges(indices: &[u32]) -> Vec<u32> {
        let mut out = Vec::with_capacity(indices.len() * 2);
        for tri in indices.as_chunks::<3>().0 {
            out.extend_from_slice(&[tri[0], tri[1], tri[1], tri[2], tri[2], tri[0]]);
        }
        out
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "shape", rename_all = "snake_case")]
pub enum PrimitiveSpec {
    Box {
        width: f32,
        height: f32,
        depth: f32,
    },
    Cylinder {
        radius: f32,
        height: f32,
        segments: u32,
    },
    Sphere {
        radius: f32,
        rings: u32,
        segments: u32,
    },
    Cone {
        radius: f32,
        height: f32,
        segments: u32,
    },
    Plane {
        width: f32,
        depth: f32,
    },
    Pyramid {
        width: f32,
        height: f32,
        depth: f32,
    },
}

pub fn generate_primitive_mesh(spec: PrimitiveSpec) -> MeshData {
    match spec {
        PrimitiveSpec::Box {
            width,
            height,
            depth,
        } => build_box(width, height, depth),
        PrimitiveSpec::Cylinder {
            radius,
            height,
            segments,
        } => build_cylinder(radius, height, segments.clamp(8, 64)),
        PrimitiveSpec::Sphere {
            radius,
            rings,
            segments,
        } => build_sphere(radius, rings.clamp(6, 32), segments.clamp(8, 48)),
        PrimitiveSpec::Cone {
            radius,
            height,
            segments,
        } => build_cone(radius, height, segments.clamp(8, 64)),
        PrimitiveSpec::Plane { width, depth } => build_plane(width, depth),
        PrimitiveSpec::Pyramid {
            width,
            height,
            depth,
        } => build_pyramid(width, height, depth),
    }
}

#[allow(clippy::too_many_arguments)]
fn push_quad(
    positions: &mut Vec<f32>,
    normals: &mut Vec<f32>,
    indices: &mut Vec<u32>,
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    n: Vec3,
) {
    let base = (positions.len() / 3) as u32;
    for p in [p0, p1, p2, p3] {
        positions.extend_from_slice(&[p.x, p.y, p.z]);
        normals.extend_from_slice(&[n.x, n.y, n.z]);
    }
    indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
}

fn build_box(w: f32, h: f32, d: f32) -> MeshData {
    let hw = w.abs().max(0.02) * 0.5;
    let hh = h.abs().max(0.02) * 0.5;
    let hd = d.abs().max(0.02) * 0.5;
    let mut pos = Vec::with_capacity(72);
    let mut nor = Vec::with_capacity(72);
    let mut idx = Vec::with_capacity(36);

    // +Y (top), -Y (bottom), +Z (front), -Z (back), +X (right), -X (left)
    push_quad(
        &mut pos,
        &mut nor,
        &mut idx,
        Vec3::new(-hw, hh, hd),
        Vec3::new(hw, hh, hd),
        Vec3::new(hw, hh, -hd),
        Vec3::new(-hw, hh, -hd),
        Vec3::new(0.0, 1.0, 0.0),
    );
    push_quad(
        &mut pos,
        &mut nor,
        &mut idx,
        Vec3::new(-hw, -hh, -hd),
        Vec3::new(hw, -hh, -hd),
        Vec3::new(hw, -hh, hd),
        Vec3::new(-hw, -hh, hd),
        Vec3::new(0.0, -1.0, 0.0),
    );
    push_quad(
        &mut pos,
        &mut nor,
        &mut idx,
        Vec3::new(-hw, -hh, hd),
        Vec3::new(hw, -hh, hd),
        Vec3::new(hw, hh, hd),
        Vec3::new(-hw, hh, hd),
        Vec3::new(0.0, 0.0, 1.0),
    );
    push_quad(
        &mut pos,
        &mut nor,
        &mut idx,
        Vec3::new(hw, -hh, -hd),
        Vec3::new(-hw, -hh, -hd),
        Vec3::new(-hw, hh, -hd),
        Vec3::new(hw, hh, -hd),
        Vec3::new(0.0, 0.0, -1.0),
    );
    push_quad(
        &mut pos,
        &mut nor,
        &mut idx,
        Vec3::new(hw, -hh, hd),
        Vec3::new(hw, -hh, -hd),
        Vec3::new(hw, hh, -hd),
        Vec3::new(hw, hh, hd),
        Vec3::new(1.0, 0.0, 0.0),
    );
    push_quad(
        &mut pos,
        &mut nor,
        &mut idx,
        Vec3::new(-hw, -hh, -hd),
        Vec3::new(-hw, -hh, hd),
        Vec3::new(-hw, hh, hd),
        Vec3::new(-hw, hh, -hd),
        Vec3::new(-1.0, 0.0, 0.0),
    );

    let edge_indices = MeshData::build_edges(&idx);
    MeshData {
        positions: pos,
        normals: nor,
        indices: idx,
        colors: Vec::new(),
        edge_indices,
    }
}

fn build_plane(w: f32, d: f32) -> MeshData {
    let hw = w.abs().max(0.05) * 0.5;
    let hd = d.abs().max(0.05) * 0.5;
    let mut pos = Vec::new();
    let mut nor = Vec::new();
    let mut idx = Vec::new();
    push_quad(
        &mut pos,
        &mut nor,
        &mut idx,
        Vec3::new(-hw, 0.0, hd),
        Vec3::new(hw, 0.0, hd),
        Vec3::new(hw, 0.0, -hd),
        Vec3::new(-hw, 0.0, -hd),
        Vec3::new(0.0, 1.0, 0.0),
    );
    let edge_indices = MeshData::build_edges(&idx);
    MeshData {
        positions: pos,
        normals: nor,
        indices: idx,
        colors: Vec::new(),
        edge_indices,
    }
}

fn build_cylinder(radius: f32, height: f32, segs: u32) -> MeshData {
    let r = radius.abs().max(0.02);
    let hh = height.abs().max(0.02) * 0.5;
    let mut pos = Vec::new();
    let mut nor = Vec::new();
    let mut idx = Vec::new();

    for i in 0..segs {
        let a0 = (i as f32 / segs as f32) * TAU;
        let a1 = ((i + 1) as f32 / segs as f32) * TAU;
        let (s0, c0) = a0.sin_cos();
        let (s1, c1) = a1.sin_cos();
        let base = (pos.len() / 3) as u32;
        let verts = [
            (Vec3::new(r * c0, -hh, r * s0), Vec3::new(c0, 0.0, s0)),
            (Vec3::new(r * c1, -hh, r * s1), Vec3::new(c1, 0.0, s1)),
            (Vec3::new(r * c1, hh, r * s1), Vec3::new(c1, 0.0, s1)),
            (Vec3::new(r * c0, hh, r * s0), Vec3::new(c0, 0.0, s0)),
        ];
        for (p, n) in verts {
            pos.extend_from_slice(&[p.x, p.y, p.z]);
            nor.extend_from_slice(&[n.x, n.y, n.z]);
        }
        idx.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);

        // Top cap
        let tc = (pos.len() / 3) as u32;
        for p in [
            Vec3::new(0.0, hh, 0.0),
            Vec3::new(r * c1, hh, r * s1),
            Vec3::new(r * c0, hh, r * s0),
        ] {
            pos.extend_from_slice(&[p.x, p.y, p.z]);
            nor.extend_from_slice(&[0.0, 1.0, 0.0]);
        }
        idx.extend_from_slice(&[tc, tc + 1, tc + 2]);

        // Bottom cap
        let bc = (pos.len() / 3) as u32;
        for p in [
            Vec3::new(0.0, -hh, 0.0),
            Vec3::new(r * c0, -hh, r * s0),
            Vec3::new(r * c1, -hh, r * s1),
        ] {
            pos.extend_from_slice(&[p.x, p.y, p.z]);
            nor.extend_from_slice(&[0.0, -1.0, 0.0]);
        }
        idx.extend_from_slice(&[bc, bc + 1, bc + 2]);
    }
    let edge_indices = MeshData::build_edges(&idx);
    MeshData {
        positions: pos,
        normals: nor,
        indices: idx,
        colors: Vec::new(),
        edge_indices,
    }
}

fn build_cone(radius: f32, height: f32, segs: u32) -> MeshData {
    let r = radius.abs().max(0.02);
    let hh = height.abs().max(0.02) * 0.5;
    let apex = Vec3::new(0.0, hh, 0.0);
    let mut pos = Vec::new();
    let mut nor = Vec::new();
    let mut idx = Vec::new();

    for i in 0..segs {
        let a0 = (i as f32 / segs as f32) * TAU;
        let a1 = ((i + 1) as f32 / segs as f32) * TAU;
        let p0 = Vec3::new(r * a0.cos(), -hh, r * a0.sin());
        let p1 = Vec3::new(r * a1.cos(), -hh, r * a1.sin());
        let n = p1.sub(p0).cross(apex.sub(p0)).normalize();
        let base = (pos.len() / 3) as u32;
        for p in [p0, p1, apex] {
            pos.extend_from_slice(&[p.x, p.y, p.z]);
            nor.extend_from_slice(&[n.x, n.y, n.z]);
        }
        idx.extend_from_slice(&[base, base + 1, base + 2]);

        let bc = (pos.len() / 3) as u32;
        for p in [Vec3::new(0.0, -hh, 0.0), p0, p1] {
            pos.extend_from_slice(&[p.x, p.y, p.z]);
            nor.extend_from_slice(&[0.0, -1.0, 0.0]);
        }
        idx.extend_from_slice(&[bc, bc + 1, bc + 2]);
    }
    let edge_indices = MeshData::build_edges(&idx);
    MeshData {
        positions: pos,
        normals: nor,
        indices: idx,
        colors: Vec::new(),
        edge_indices,
    }
}

fn build_sphere(radius: f32, rings: u32, segs: u32) -> MeshData {
    let r = radius.abs().max(0.02);
    let mut pos = Vec::new();
    let mut nor = Vec::new();
    let mut idx = Vec::new();

    for y in 0..=rings {
        let v = y as f32 / rings as f32;
        let phi = v * PI;
        let (sp, cp) = phi.sin_cos();
        for x in 0..=segs {
            let u = x as f32 / segs as f32;
            let theta = u * TAU;
            let (st, ct) = theta.sin_cos();
            let nx = sp * ct;
            let ny = cp;
            let nz = sp * st;
            pos.extend_from_slice(&[r * nx, r * ny, r * nz]);
            nor.extend_from_slice(&[nx, ny, nz]);
        }
    }

    let stride = segs + 1;
    for y in 0..rings {
        for x in 0..segs {
            let a = y * stride + x;
            let b = a + 1;
            let c = (y + 1) * stride + x;
            let d = c + 1;
            idx.extend_from_slice(&[a, c, b, b, c, d]);
        }
    }
    let edge_indices = MeshData::build_edges(&idx);
    MeshData {
        positions: pos,
        normals: nor,
        indices: idx,
        colors: Vec::new(),
        edge_indices,
    }
}

fn build_pyramid(w: f32, h: f32, d: f32) -> MeshData {
    let hw = w.abs().max(0.02) * 0.5;
    let hh = h.abs().max(0.02) * 0.5;
    let hd = d.abs().max(0.02) * 0.5;
    let apex = Vec3::new(0.0, hh, 0.0);
    let c0 = Vec3::new(-hw, -hh, hd);
    let c1 = Vec3::new(hw, -hh, hd);
    let c2 = Vec3::new(hw, -hh, -hd);
    let c3 = Vec3::new(-hw, -hh, -hd);

    let mut pos = Vec::new();
    let mut nor = Vec::new();
    let mut idx = Vec::new();

    for (a, b) in [(c0, c1), (c1, c2), (c2, c3), (c3, c0)] {
        let n = b.sub(a).cross(apex.sub(a)).normalize();
        let base = (pos.len() / 3) as u32;
        for p in [a, b, apex] {
            pos.extend_from_slice(&[p.x, p.y, p.z]);
            nor.extend_from_slice(&[n.x, n.y, n.z]);
        }
        idx.extend_from_slice(&[base, base + 1, base + 2]);
    }
    push_quad(
        &mut pos,
        &mut nor,
        &mut idx,
        c3,
        c2,
        c1,
        c0,
        Vec3::new(0.0, -1.0, 0.0),
    );
    let edge_indices = MeshData::build_edges(&idx);
    MeshData {
        positions: pos,
        normals: nor,
        indices: idx,
        colors: Vec::new(),
        edge_indices,
    }
}
