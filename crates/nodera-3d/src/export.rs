//! Standard 3D Exporters for `nodera-3d`: Wavefront OBJ, ASCII STL, and glTF 2.0 (embedded base64).

use crate::math::Vec3;
use crate::scene::{Scene3D, SceneNode};
use std::fmt::Write as _;

fn transform_point(p: Vec3, node: &SceneNode) -> Vec3 {
    let sx = p.x * node.scale.x;
    let sy = p.y * node.scale.y;
    let sz = p.z * node.scale.z;

    let (srx, crx) = node.rotation_deg.x.to_radians().sin_cos();
    let (sry, cry) = node.rotation_deg.y.to_radians().sin_cos();
    let (srz, crz) = node.rotation_deg.z.to_radians().sin_cos();

    // Rotate X
    let y1 = sy * crx - sz * srx;
    let z1 = sy * srx + sz * crx;
    let x1 = sx;
    // Rotate Y
    let x2 = x1 * cry + z1 * sry;
    let z2 = -x1 * sry + z1 * cry;
    let y2 = y1;
    // Rotate Z
    let x3 = x2 * crz - y2 * srz;
    let y3 = x2 * srz + y2 * crz;
    let z3 = z2;

    Vec3::new(
        x3 + node.position.x,
        y3 + node.position.y,
        z3 + node.position.z,
    )
}

fn transform_normal(n: Vec3, node: &SceneNode) -> Vec3 {
    let (srx, crx) = node.rotation_deg.x.to_radians().sin_cos();
    let (sry, cry) = node.rotation_deg.y.to_radians().sin_cos();
    let (srz, crz) = node.rotation_deg.z.to_radians().sin_cos();

    let y1 = n.y * crx - n.z * srx;
    let z1 = n.y * srx + n.z * crx;
    let x1 = n.x;
    let x2 = x1 * cry + z1 * sry;
    let z2 = -x1 * sry + z1 * cry;
    let y2 = y1;
    let x3 = x2 * crz - y2 * srz;
    let y3 = x2 * srz + y2 * crz;
    Vec3::new(x3, y3, z2).normalize()
}

/// Export all visible 3D scene nodes as a Wavefront `.obj` file.
pub fn export_obj(scene: &Scene3D) -> String {
    let mut out = String::from("# Exported by Nodera3D\n");
    let mut nodes: Vec<&SceneNode> = scene.nodes.values().filter(|n| n.visible).collect();
    nodes.sort_by_key(|n| n.id);

    let mut vert_offset = 1u32;
    for node in nodes {
        let Some(mesh) = node.mesh() else {
            continue;
        };
        let safe_name = node.name.replace(' ', "_");
        let _ = writeln!(out, "o {safe_name}_{}", node.id);

        let pos_chunks = mesh.positions.as_chunks::<3>().0;
        let nor_chunks = mesh.normals.as_chunks::<3>().0;

        for p in pos_chunks {
            let wp = transform_point(Vec3::new(p[0], p[1], p[2]), node);
            let _ = writeln!(out, "v {:.5} {:.5} {:.5}", wp.x, wp.y, wp.z);
        }
        for n in nor_chunks {
            let wn = transform_normal(Vec3::new(n[0], n[1], n[2]), node);
            let _ = writeln!(out, "vn {:.5} {:.5} {:.5}", wn.x, wn.y, wn.z);
        }
        for tri in mesh.indices.as_chunks::<3>().0 {
            let a = vert_offset + tri[0];
            let b = vert_offset + tri[1];
            let c = vert_offset + tri[2];
            let _ = writeln!(out, "f {a}//{a} {b}//{b} {c}//{c}");
        }
        vert_offset += pos_chunks.len() as u32;
    }
    out
}

/// Export all visible 3D scene nodes as an ASCII `.stl` file.
pub fn export_stl(scene: &Scene3D) -> String {
    let mut out = String::from("solid Nodera3D\n");
    let mut nodes: Vec<&SceneNode> = scene.nodes.values().filter(|n| n.visible).collect();
    nodes.sort_by_key(|n| n.id);

    for node in nodes {
        let Some(mesh) = node.mesh() else {
            continue;
        };
        let verts: Vec<Vec3> = mesh
            .positions
            .as_chunks::<3>()
            .0
            .iter()
            .map(|p| transform_point(Vec3::new(p[0], p[1], p[2]), node))
            .collect();
        for tri in mesh.indices.as_chunks::<3>().0 {
            let v0 = verts[tri[0] as usize];
            let v1 = verts[tri[1] as usize];
            let v2 = verts[tri[2] as usize];
            let n = v1.sub(v0).cross(v2.sub(v0)).normalize();
            let _ = writeln!(out, "  facet normal {:.5} {:.5} {:.5}", n.x, n.y, n.z);
            let _ = writeln!(out, "    outer loop");
            let _ = writeln!(out, "      vertex {:.5} {:.5} {:.5}", v0.x, v0.y, v0.z);
            let _ = writeln!(out, "      vertex {:.5} {:.5} {:.5}", v1.x, v1.y, v1.z);
            let _ = writeln!(out, "      vertex {:.5} {:.5} {:.5}", v2.x, v2.y, v2.z);
            let _ = writeln!(out, "    endloop");
            let _ = writeln!(out, "  endfacet");
        }
    }
    let _ = writeln!(out, "endsolid Nodera3D");
    out
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

/// Export all visible 3D scene nodes as a self-contained standard glTF 2.0 JSON (`.gltf`) with embedded data URI buffer.
pub fn export_gltf(scene: &Scene3D) -> String {
    let mut nodes: Vec<&SceneNode> = scene.nodes.values().filter(|n| n.visible).collect();
    nodes.sort_by_key(|n| n.id);

    let mut bin: Vec<u8> = Vec::new();
    let mut buffer_views = Vec::new();
    let mut accessors = Vec::new();
    let mut materials = Vec::new();
    let mut meshes = Vec::new();
    let mut gltf_nodes = Vec::new();

    for node in nodes {
        let Some(mesh) = node.mesh() else {
            continue;
        };
        let pos_chunks = mesh.positions.as_chunks::<3>().0;
        let nor_chunks = mesh.normals.as_chunks::<3>().0;
        if pos_chunks.is_empty() || mesh.indices.is_empty() {
            continue;
        }

        // Pad buffer to 4-byte boundary
        while !bin.len().is_multiple_of(4) {
            bin.push(0);
        }
        let pos_offset = bin.len();
        let mut min_p = [f32::INFINITY; 3];
        let mut max_p = [f32::NEG_INFINITY; 3];
        for p in pos_chunks {
            let wp = transform_point(Vec3::new(p[0], p[1], p[2]), node);
            for (i, val) in [wp.x, wp.y, wp.z].into_iter().enumerate() {
                min_p[i] = min_p[i].min(val);
                max_p[i] = max_p[i].max(val);
                bin.extend_from_slice(&val.to_le_bytes());
            }
        }
        let pos_len = bin.len() - pos_offset;

        let nor_offset = bin.len();
        for n in nor_chunks {
            let wn = transform_normal(Vec3::new(n[0], n[1], n[2]), node);
            for val in [wn.x, wn.y, wn.z] {
                bin.extend_from_slice(&val.to_le_bytes());
            }
        }
        let nor_len = bin.len() - nor_offset;

        let idx_offset = bin.len();
        for &idx in &mesh.indices {
            bin.extend_from_slice(&idx.to_le_bytes());
        }
        let idx_len = bin.len() - idx_offset;

        let bv_pos = buffer_views.len();
        buffer_views.push(format!(
            "{{\"buffer\":0,\"byteOffset\":{pos_offset},\"byteLength\":{pos_len},\"target\":34962}}"
        ));
        let bv_nor = buffer_views.len();
        buffer_views.push(format!(
            "{{\"buffer\":0,\"byteOffset\":{nor_offset},\"byteLength\":{nor_len},\"target\":34962}}"
        ));
        let bv_idx = buffer_views.len();
        buffer_views.push(format!(
            "{{\"buffer\":0,\"byteOffset\":{idx_offset},\"byteLength\":{idx_len},\"target\":34963}}"
        ));

        let acc_pos = accessors.len();
        accessors.push(format!(
            "{{\"bufferView\":{bv_pos},\"componentType\":5126,\"count\":{},\"type\":\"VEC3\",\"min\":[{:.5},{:.5},{:.5}],\"max\":[{:.5},{:.5},{:.5}]}}",
            pos_chunks.len(), min_p[0], min_p[1], min_p[2], max_p[0], max_p[1], max_p[2]
        ));
        let acc_nor = accessors.len();
        accessors.push(format!(
            "{{\"bufferView\":{bv_nor},\"componentType\":5126,\"count\":{},\"type\":\"VEC3\"}}",
            nor_chunks.len()
        ));
        let acc_idx = accessors.len();
        accessors.push(format!(
            "{{\"bufferView\":{bv_idx},\"componentType\":5125,\"count\":{},\"type\":\"SCALAR\"}}",
            mesh.indices.len()
        ));

        let mat_idx = materials.len();
        let bc = node.material.base_color;
        let alpha_mode = if node.material.opacity < 0.99 {
            ",\"alphaMode\":\"BLEND\""
        } else {
            ""
        };
        materials.push(format!(
            "{{\"name\":\"{}\",\"pbrMetallicRoughness\":{{\"baseColorFactor\":[{:.4},{:.4},{:.4},{:.4}],\"metallicFactor\":{:.4},\"roughnessFactor\":{:.4}}}{alpha_mode}}}",
            node.material.name.replace('"', ""),
            bc[0],
            bc[1],
            bc[2],
            node.material.opacity,
            node.material.metallic,
            node.material.roughness
        ));

        let mesh_idx = meshes.len();
        meshes.push(format!(
            "{{\"name\":\"{}\",\"primitives\":[{{\"attributes\":{{\"POSITION\":{acc_pos},\"NORMAL\":{acc_nor}}},\"indices\":{acc_idx},\"material\":{mat_idx}}}]}}",
            node.name.replace('"', "")
        ));

        gltf_nodes.push(format!(
            "{{\"name\":\"{}\",\"mesh\":{mesh_idx}}}",
            node.name.replace('"', "")
        ));
    }

    let b64 = base64_encode(&bin);
    let node_indices: String = (0..gltf_nodes.len())
        .map(|i| i.to_string())
        .collect::<Vec<_>>()
        .join(",");

    format!(
        "{{\"asset\":{{\"version\":\"2.0\",\"generator\":\"Nodera3D\"}},\"scene\":0,\"scenes\":[{{\"nodes\":[{node_indices}]}}],\"nodes\":[{}],\"meshes\":[{}],\"materials\":[{}],\"accessors\":[{}],\"bufferViews\":[{}],\"buffers\":[{{\"byteLength\":{},\"uri\":\"data:application/octet-stream;base64,{b64}\"}}]}}",
        gltf_nodes.join(","),
        meshes.join(","),
        materials.join(","),
        accessors.join(","),
        buffer_views.join(","),
        bin.len()
    )
}
