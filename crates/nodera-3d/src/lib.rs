//! `nodera-3d` — Lightweight 3D Modeler & Renderer Core for Nodera3D.

pub mod building;
pub mod cctv;
pub mod equipment;
pub mod export;
pub mod math;
pub mod mesh;
pub mod scene;

pub use building::{generate_building_mesh, BuildingSpec, OpeningKind, WallOpening};
pub use cctv::{
    analyze_coverage, is_camera_node, route_cable_path, CableRun3D, CoverageCell, CoverageReport,
    DeviceMeta,
};
pub use equipment::{generate_equipment_mesh, EquipmentKind};
pub use export::{export_gltf, export_obj, export_stl};
pub use math::{Aabb, Ray, Vec3};
pub use mesh::{generate_primitive_mesh, MeshData, PrimitiveSpec};
pub use scene::{
    Light3D, NodeKind, PbrMaterial, SavedPlan2D, SavedScene3D, Scene3D, SceneNode, SceneSnapshot,
};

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

    #[test]
    fn building_cutouts_and_equipment_library_generate_valid_meshes() {
        let wall = generate_building_mesh(&BuildingSpec::Wall {
            length: 6.0,
            height: 3.0,
            thickness: 0.2,
            openings: vec![
                WallOpening {
                    offset_m: 1.5,
                    width_m: 0.9,
                    sill_m: 0.0,
                    height_m: 2.1,
                    kind: OpeningKind::Door,
                },
                WallOpening {
                    offset_m: 4.2,
                    width_m: 1.4,
                    sill_m: 0.9,
                    height_m: 1.2,
                    kind: OpeningKind::Window,
                },
            ],
        });
        assert!(wall.triangle_count() > 24);
        assert_eq!(wall.positions.len(), wall.normals.len());

        let stairs = generate_building_mesh(&BuildingSpec::Stairs {
            width: 1.2,
            total_height: 3.0,
            total_run: 4.0,
            steps: 12,
        });
        assert_eq!(stairs.triangle_count(), 12 * 12);

        for eq in [
            EquipmentKind::Rack19U42,
            EquipmentKind::Switch24,
            EquipmentKind::Server2U,
            EquipmentKind::UpsTower,
            EquipmentKind::NvrBox,
            EquipmentKind::CameraBullet,
            EquipmentKind::CameraDome,
            EquipmentKind::CameraPtz,
            EquipmentKind::CameraFisheye,
            EquipmentKind::AccessPoint,
            EquipmentKind::DeskMonitor,
        ] {
            let m = generate_equipment_mesh(eq);
            assert!(m.triangle_count() >= 12);
            assert_eq!(m.positions.len(), m.normals.len());
        }
    }

    #[test]
    fn cctv_raycast_coverage_and_3d_cable_routing_work() {
        let mut scene = Scene3D::new();
        let presets = PbrMaterial::presets();

        // Add a wall at z = 2.0 blocking view behind it
        scene.add_building(
            "Partition Wall".into(),
            BuildingSpec::Wall {
                length: 10.0,
                height: 3.0,
                thickness: 0.25,
                openings: Vec::new(),
            },
            Vec3::new(0.0, 1.5, 2.0),
            Vec3::ZERO,
            presets[0].clone(),
        );

        // Place a Bullet camera at (0, 2.6, -2.0) looking toward +Z
        let cam = scene.add_equipment(
            "Cam 1".into(),
            EquipmentKind::CameraBullet,
            Vec3::new(0.0, 2.6, -2.0),
            Vec3::ZERO,
            presets[3].clone(),
        );
        let rack = scene.add_equipment(
            "Rack 1".into(),
            EquipmentKind::Rack19U42,
            Vec3::new(4.0, 1.0, -2.0),
            Vec3::ZERO,
            presets[4].clone(),
        );

        let report = analyze_coverage(&scene, 1.0);
        assert!(report.total_cells > 0);
        assert!(report.covered_cells > 0);
        assert!(report.blind_spot_cells > 0);

        let cable = scene
            .add_cable(rack.id, cam.id, "Cat6 PoE".into(), 2.8)
            .unwrap();
        assert!(cable.length_m > 5.0);
    }

    #[test]
    fn obj_stl_and_gltf_exporters_produce_valid_outputs() {
        let scene = Scene3D::new();
        let obj = export_obj(&scene);
        assert!(obj.contains("v ") && obj.contains("f "));
        let stl = export_stl(&scene);
        assert!(stl.starts_with("solid Nodera3D") && stl.contains("facet normal"));
        let gltf = export_gltf(&scene);
        assert!(gltf.contains(r#""version":"2.0""#) && gltf.contains("pbrMetallicRoughness"));
    }

    #[test]
    fn saved_scene_3d_json_round_trip() {
        let mut scene = Scene3D::new();
        let presets = PbrMaterial::presets();
        let cam = scene.add_equipment(
            "CAM-01".into(),
            EquipmentKind::CameraBullet,
            Vec3::new(3.0, 3.2, -4.0),
            Vec3::new(0.0, 45.0, 0.0),
            presets[3].clone(),
        );
        let plan = SavedPlan2D {
            name: "Test Plan".into(),
            width_m: 40.0,
            depth_m: 56.6,
            opacity: 0.9,
            visible: true,
            data_url: "data:image/png;base64,AA==".into(),
        };
        let saved = scene.to_saved_scene("Azadi 3D".into(), Some(plan));
        let json = serde_json::to_string(&saved).expect("serialize");
        let parsed: SavedScene3D = serde_json::from_str(&json).expect("deserialize");
        let mut restored = Scene3D::new();
        let restored_plan = restored.load_saved_scene(parsed).expect("load");
        assert!(restored.nodes.contains_key(&cam.id));
        assert_eq!(restored_plan.unwrap().name, "Test Plan");
    }
}
