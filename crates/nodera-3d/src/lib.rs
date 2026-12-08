//! `nodera-3d` — Lightweight 3D Modeler & Renderer Core for Nodera3D.

pub mod math;
pub mod mesh;
pub mod scene;

pub use math::{Aabb, Ray, Vec3};
pub use mesh::{generate_primitive_mesh, MeshData, PrimitiveSpec};
pub use scene::{Light3D, NodeKind, PbrMaterial, Scene3D, SceneNode, SceneSnapshot};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_six_primitives_generate_valid_meshes() {
        let specs = [
            PrimitiveSpec::Box {
                width: 2.0,
                height: 2.0,
                depth: 2.0,
            },
            PrimitiveSpec::Cylinder {
                radius: 0.6,
                height: 2.0,
                segments: 20,
            },
            PrimitiveSpec::Sphere {
                radius: 1.0,
                rings: 12,
                segments: 16,
            },
            PrimitiveSpec::Cone {
                radius: 0.8,
                height: 1.8,
                segments: 16,
            },
            PrimitiveSpec::Plane {
                width: 5.0,
                depth: 5.0,
            },
            PrimitiveSpec::Pyramid {
                width: 2.0,
                height: 2.0,
                depth: 2.0,
            },
        ];
        for s in specs {
            let m = generate_primitive_mesh(s);
            assert!(m.triangle_count() >= 2);
            assert_eq!(m.positions.len(), m.normals.len());
            assert_eq!(m.indices.len() % 3, 0);
            assert!(m.local_aabb().is_valid());
        }
    }

    #[test]
    fn scene_transform_raycast_and_undo_redo_work() {
        let mut scene = Scene3D::new();
        let presets = PbrMaterial::presets();
        let node = scene.add_primitive(
            "Test Cube".into(),
            PrimitiveSpec::Box {
                width: 2.0,
                height: 2.0,
                depth: 2.0,
            },
            Vec3::new(0.0, 1.0, 0.0),
            presets[0].clone(),
        );
        scene
            .transform_node(
                node.id,
                Vec3::new(4.0, 1.0, 0.0),
                Vec3::new(0.0, 45.0, 0.0),
                Vec3::ONE,
            )
            .unwrap();
        assert!((scene.nodes[&node.id].position.x - 4.0).abs() < 1e-5);

        let ray = Ray::new(Vec3::new(4.0, 1.0, 10.0), Vec3::new(0.0, 0.0, -1.0));
        let (hit_id, _) = scene.raycast_pick(ray).unwrap();
        assert_eq!(hit_id, node.id);

        assert!(scene.undo());
        assert!(scene.nodes[&node.id].position.x.abs() < 1e-5);
        assert!(scene.redo());
        assert!((scene.nodes[&node.id].position.x - 4.0).abs() < 1e-5);
    }
}
