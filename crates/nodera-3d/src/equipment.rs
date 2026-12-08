//! Parametric Low-Poly Built-in Equipment Models (Racks, Switches, Servers, CCTV Cameras, AP, Desk).

use crate::building::{append_box_part, finalize_mesh};
use crate::math::Vec3;
use crate::mesh::{generate_primitive_mesh, MeshData, PrimitiveSpec};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EquipmentKind {
    Rack19U42,
    Switch24,
    Server2U,
    UpsTower,
    NvrBox,
    CameraBullet,
    CameraDome,
    CameraPtz,
    CameraFisheye,
    AccessPoint,
    DeskMonitor,
}

fn append_mesh_part(
    positions: &mut Vec<f32>,
    normals: &mut Vec<f32>,
    indices: &mut Vec<u32>,
    mesh: MeshData,
    offset: Vec3,
) {
    let base = (positions.len() / 3) as u32;
    for c in mesh.positions.as_chunks::<3>().0 {
        positions.extend_from_slice(&[c[0] + offset.x, c[1] + offset.y, c[2] + offset.z]);
    }
    normals.extend_from_slice(&mesh.normals);
    for idx in mesh.indices {
        indices.push(base + idx);
    }
}

pub fn generate_equipment_mesh(kind: EquipmentKind) -> MeshData {
    let mut pos = Vec::new();
    let mut nor = Vec::new();
    let mut idx = Vec::new();

    match kind {
        EquipmentKind::Rack19U42 => {
            // 0.6m x 2.0m x 0.8m 19" Server Rack with plinth, top cap, and 4 corner posts + interior bays
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, -0.95, 0.0),
                0.62,
                0.10,
                0.82,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.95, 0.0),
                0.62,
                0.10,
                0.82,
            );
            // Side & back panels
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(-0.29, 0.0, 0.0),
                0.04,
                1.84,
                0.80,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.29, 0.0, 0.0),
                0.04,
                1.84,
                0.80,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.0, -0.38),
                0.56,
                1.84,
                0.04,
            );
            // 4 mounted rack units (patch panel, switch, server, UPS)
            for y in [0.65, 0.42, 0.10, -0.55] {
                append_box_part(
                    &mut pos,
                    &mut nor,
                    &mut idx,
                    Vec3::new(0.0, y, 0.04),
                    0.52,
                    0.14,
                    0.64,
                );
            }
        }
        EquipmentKind::Switch24 => {
            append_box_part(&mut pos, &mut nor, &mut idx, Vec3::ZERO, 0.48, 0.05, 0.30);
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.0, 0.155),
                0.44,
                0.03,
                0.015,
            );
        }
        EquipmentKind::Server2U => {
            append_box_part(&mut pos, &mut nor, &mut idx, Vec3::ZERO, 0.48, 0.10, 0.66);
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(-0.22, 0.0, 0.34),
                0.03,
                0.09,
                0.03,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.22, 0.0, 0.34),
                0.03,
                0.09,
                0.03,
            );
        }
        EquipmentKind::UpsTower => {
            append_box_part(&mut pos, &mut nor, &mut idx, Vec3::ZERO, 0.24, 0.48, 0.50);
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.12, 0.255),
                0.14,
                0.08,
                0.015,
            );
        }
        EquipmentKind::NvrBox => {
            append_box_part(&mut pos, &mut nor, &mut idx, Vec3::ZERO, 0.38, 0.075, 0.32);
        }
        EquipmentKind::CameraBullet => {
            // Wall mount base + arm + bullet camera body + sun hood facing +Z
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.0, -0.22),
                0.12,
                0.12,
                0.04,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.0, -0.14),
                0.05,
                0.05,
                0.14,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.0, 0.05),
                0.11,
                0.11,
                0.24,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.06, 0.10),
                0.13,
                0.02,
                0.28,
            );
        }
        EquipmentKind::CameraDome => {
            let base_cyl = generate_primitive_mesh(PrimitiveSpec::Cylinder {
                radius: 0.11,
                height: 0.05,
                segments: 16,
            });
            let dome = generate_primitive_mesh(PrimitiveSpec::Sphere {
                radius: 0.09,
                rings: 10,
                segments: 16,
            });
            append_mesh_part(
                &mut pos,
                &mut nor,
                &mut idx,
                base_cyl,
                Vec3::new(0.0, 0.04, 0.0),
            );
            append_mesh_part(
                &mut pos,
                &mut nor,
                &mut idx,
                dome,
                Vec3::new(0.0, -0.01, 0.0),
            );
        }
        EquipmentKind::CameraPtz => {
            // Wall bracket + vertical housing + lower speed dome
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.14, -0.18),
                0.14,
                0.18,
                0.04,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.16, -0.08),
                0.08,
                0.07,
                0.18,
            );
            let body = generate_primitive_mesh(PrimitiveSpec::Cylinder {
                radius: 0.12,
                height: 0.18,
                segments: 18,
            });
            let dome = generate_primitive_mesh(PrimitiveSpec::Sphere {
                radius: 0.11,
                rings: 10,
                segments: 16,
            });
            append_mesh_part(
                &mut pos,
                &mut nor,
                &mut idx,
                body,
                Vec3::new(0.0, 0.02, 0.02),
            );
            append_mesh_part(
                &mut pos,
                &mut nor,
                &mut idx,
                dome,
                Vec3::new(0.0, -0.09, 0.02),
            );
        }
        EquipmentKind::CameraFisheye => {
            let disc = generate_primitive_mesh(PrimitiveSpec::Cylinder {
                radius: 0.11,
                height: 0.045,
                segments: 20,
            });
            let lens = generate_primitive_mesh(PrimitiveSpec::Sphere {
                radius: 0.05,
                rings: 8,
                segments: 12,
            });
            append_mesh_part(&mut pos, &mut nor, &mut idx, disc, Vec3::ZERO);
            append_mesh_part(
                &mut pos,
                &mut nor,
                &mut idx,
                lens,
                Vec3::new(0.0, -0.02, 0.0),
            );
        }
        EquipmentKind::AccessPoint => {
            let disc = generate_primitive_mesh(PrimitiveSpec::Cylinder {
                radius: 0.13,
                height: 0.04,
                segments: 20,
            });
            append_mesh_part(&mut pos, &mut nor, &mut idx, disc, Vec3::ZERO);
        }
        EquipmentKind::DeskMonitor => {
            // Desk tabletop + 4 legs + monitor stand + wide display
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.0, 0.0),
                1.4,
                0.06,
                0.72,
            );
            for (lx, lz) in [(-0.65, -0.31), (0.65, -0.31), (-0.65, 0.31), (0.65, 0.31)] {
                append_box_part(
                    &mut pos,
                    &mut nor,
                    &mut idx,
                    Vec3::new(lx, -0.37, lz),
                    0.06,
                    0.72,
                    0.06,
                );
            }
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.18, -0.18),
                0.08,
                0.30,
                0.06,
            );
            append_box_part(
                &mut pos,
                &mut nor,
                &mut idx,
                Vec3::new(0.0, 0.34, -0.15),
                0.62,
                0.36,
                0.04,
            );
        }
    }

    finalize_mesh(pos, nor, idx)
}
