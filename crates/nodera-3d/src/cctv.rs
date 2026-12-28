//! Nodera3D CCTV Volumetric FOV, Ray-Casting Blind-Spot Coverage Analysis & 3D Cable Routing.

use crate::building::BuildingSpec;
use crate::equipment::EquipmentKind;
use crate::math::{Aabb, Ray, Vec3};
use crate::scene::{NodeKind, Scene3D, SceneNode};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceMeta {
    pub label: String,
    pub ip: String,
    pub model: String,
    pub status: String,
    /// Horizontal FOV in degrees (360 for Fisheye)
    pub fov_deg: f32,
    /// Effective camera range in meters
    pub range_m: f32,
    /// Vertical tilt in degrees (negative = looking downward)
    pub tilt_deg: f32,
    #[serde(default)]
    pub is_main_switch: bool,
    #[serde(default)]
    pub parent_switch_id: Option<u64>,
}

impl Default for DeviceMeta {
    fn default() -> Self {
        Self {
            label: String::new(),
            ip: String::new(),
            model: String::new(),
            status: "Online".into(),
            fov_deg: 78.0,
            range_m: 12.0,
            tilt_deg: -18.0,
            is_main_switch: false,
            parent_switch_id: None,
        }
    }
}

impl DeviceMeta {
    pub fn for_equipment(equip: EquipmentKind, name: &str) -> Self {
        match equip {
            EquipmentKind::CameraBullet => Self {
                label: name.into(),
                ip: "192.168.1.101".into(),
                model: "5MP Bullet (Fixed Lens)".into(),
                status: "Online".into(),
                fov_deg: 84.0,
                range_m: 30.0,
                tilt_deg: -15.0,
                ..Self::default()
            },
            EquipmentKind::CameraBulletMotorized => Self {
                label: name.into(),
                ip: "192.168.1.101".into(),
                model: "5MP Bullet (Motorized 2.7–13.5mm)".into(),
                status: "Online".into(),
                fov_deg: 72.0,
                range_m: 50.0,
                tilt_deg: -14.0,
                ..Self::default()
            },
            EquipmentKind::CameraBullet8mpFixed => Self {
                label: name.into(),
                ip: "192.168.1.101".into(),
                model: "8MP 4K Bullet (Fixed Lens)".into(),
                status: "Online".into(),
                fov_deg: 88.0,
                range_m: 35.0,
                tilt_deg: -15.0,
                ..Self::default()
            },
            EquipmentKind::CameraBullet8mpMotorized => Self {
                label: name.into(),
                ip: "192.168.1.101".into(),
                model: "8MP 4K Bullet (Motorized 2.7–13.5mm)".into(),
                status: "Online".into(),
                fov_deg: 74.0,
                range_m: 60.0,
                tilt_deg: -14.0,
                ..Self::default()
            },
            EquipmentKind::CameraDome => Self {
                label: name.into(),
                ip: "192.168.1.102".into(),
                model: "5MP Dome (Fixed 2.8mm)".into(),
                status: "Online".into(),
                fov_deg: 103.0,
                range_m: 20.0,
                tilt_deg: -25.0,
                ..Self::default()
            },
            EquipmentKind::CameraDome8mp => Self {
                label: name.into(),
                ip: "192.168.1.102".into(),
                model: "8MP 4K Dome (Fixed 2.8mm)".into(),
                status: "Online".into(),
                fov_deg: 108.0,
                range_m: 25.0,
                tilt_deg: -25.0,
                ..Self::default()
            },
            EquipmentKind::CameraPtz => Self {
                label: name.into(),
                ip: "192.168.1.103".into(),
                model: "PTZ 25x Zoom".into(),
                status: "Online".into(),
                fov_deg: 62.0,
                range_m: 22.0,
                tilt_deg: -12.0,
                ..Self::default()
            },
            EquipmentKind::CameraFisheye => Self {
                label: name.into(),
                ip: "192.168.1.104".into(),
                model: "360° Fisheye".into(),
                status: "Online".into(),
                fov_deg: 360.0,
                range_m: 9.0,
                tilt_deg: -90.0,
                ..Self::default()
            },
            EquipmentKind::Rack19U42 => Self {
                label: name.into(),
                ip: "192.168.1.1".into(),
                model: "42U Rack".into(),
                status: "Active".into(),
                ..Self::default()
            },
            EquipmentKind::Switch24 => Self {
                label: name.into(),
                ip: "192.168.1.2".into(),
                model: "24P PoE+ Switch".into(),
                status: "Online".into(),
                ..Self::default()
            },
            EquipmentKind::CameraTurret => Self {
                label: name.into(),
                ip: "192.168.1.105".into(),
                model: "4MP Turret IR".into(),
                status: "Online".into(),
                fov_deg: 92.0,
                range_m: 12.0,
                tilt_deg: -22.0,
                ..Self::default()
            },
            EquipmentKind::CameraLpr => Self {
                label: name.into(),
                ip: "192.168.1.106".into(),
                model: "ANPR / LPR Camera".into(),
                status: "Online".into(),
                fov_deg: 42.0,
                range_m: 28.0,
                tilt_deg: -10.0,
                ..Self::default()
            },
            EquipmentKind::CameraBox => Self {
                label: name.into(),
                ip: "192.168.1.107".into(),
                model: "Box / C-Mount Cam".into(),
                status: "Online".into(),
                fov_deg: 68.0,
                range_m: 16.0,
                tilt_deg: -14.0,
                ..Self::default()
            },
            EquipmentKind::CameraWireless => Self {
                label: name.into(),
                ip: "192.168.1.108".into(),
                model: "Wi-Fi IP Camera".into(),
                status: "Online".into(),
                fov_deg: 84.0,
                range_m: 12.0,
                tilt_deg: -16.0,
                ..Self::default()
            },
            EquipmentKind::NvrBox => Self {
                label: name.into(),
                ip: "192.168.1.10".into(),
                model: "32Ch 4K NVR (4-Bay)".into(),
                status: "Recording".into(),
                ..Self::default()
            },
            EquipmentKind::Nvr64ch => Self {
                label: name.into(),
                ip: "192.168.1.10".into(),
                model: "64Ch 4K Enterprise NVR (8-Bay)".into(),
                status: "Recording".into(),
                ..Self::default()
            },
            EquipmentKind::CctvVideowall => Self {
                label: name.into(),
                ip: "192.168.1.15".into(),
                model: "2x2 Video Wall".into(),
                status: "Active".into(),
                ..Self::default()
            },
            EquipmentKind::FiberCoreSwitch => Self {
                label: name.into(),
                ip: "192.168.1.3".into(),
                model: "24P 10G SFP+ Fiber Switch".into(),
                status: "Online".into(),
                ..Self::default()
            },
            EquipmentKind::FiberOdf24 | EquipmentKind::FiberOdf48 => Self {
                label: name.into(),
                ip: String::new(),
                model: "Fiber ODF Patch Panel".into(),
                status: "Passive".into(),
                ..Self::default()
            },
            EquipmentKind::FiberOlt16 => Self {
                label: name.into(),
                ip: "192.168.1.4".into(),
                model: "GPON OLT 16-Port".into(),
                status: "Online".into(),
                ..Self::default()
            },
            EquipmentKind::Switch8Poe | EquipmentKind::Switch16 | EquipmentKind::Switch48L3 => {
                Self {
                    label: name.into(),
                    ip: "192.168.1.5".into(),
                    model: "Managed Switch".into(),
                    status: "Online".into(),
                    ..Self::default()
                }
            }
            EquipmentKind::FirewallNgfw => Self {
                label: name.into(),
                ip: "192.168.1.1".into(),
                model: "NGFW Firewall".into(),
                status: "Online".into(),
                ..Self::default()
            },
            EquipmentKind::RouterEnterprise => Self {
                label: name.into(),
                ip: "192.168.1.1".into(),
                model: "Enterprise Router".into(),
                status: "Online".into(),
                ..Self::default()
            },
            _ => Self {
                label: name.into(),
                ..Self::default()
            },
        }
    }
}

pub fn is_camera_node(node: &SceneNode) -> bool {
    matches!(node.kind, NodeKind::Equipment { equip } if equip.is_camera())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoverageCell {
    pub x: f32,
    pub z: f32,
    pub camera_count: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoverageReport {
    pub cell_size_m: f32,
    pub cells: Vec<CoverageCell>,
    pub total_cells: usize,
    pub covered_cells: usize,
    pub blind_spot_cells: usize,
    pub coverage_percent: f32,
}

/// Ray-casting 3D CCTV coverage & blind-spot analysis accounting for all Walls and Columns.
pub fn analyze_coverage(scene: &Scene3D, grid_step_m: f32) -> CoverageReport {
    let step = grid_step_m.clamp(0.4, 2.0);

    // Collect occluder AABBs (walls & columns) and active cameras
    let mut occluders: Vec<(u64, Aabb)> = Vec::new();
    let mut cameras: Vec<&SceneNode> = Vec::new();
    let mut min_x = -6.0_f32;
    let mut max_x = 6.0_f32;
    let mut min_z = -6.0_f32;
    let mut max_z = 6.0_f32;

    for node in scene.nodes.values() {
        if !node.visible {
            continue;
        }
        if let Some(aabb) = node.world_aabb() {
            min_x = min_x.min(aabb.min.x);
            max_x = max_x.max(aabb.max.x);
            min_z = min_z.min(aabb.min.z);
            max_z = max_z.max(aabb.max.z);
            if matches!(
                node.kind,
                NodeKind::Building {
                    spec: BuildingSpec::Wall { .. } | BuildingSpec::Column { .. }
                }
            ) {
                occluders.push((node.id, aabb));
            }
        }
        if is_camera_node(node) {
            cameras.push(node);
        }
    }

    // Clamp grid extent to prevent excessive cell counts on huge scenes
    min_x = min_x.max(-24.0);
    max_x = max_x.min(24.0);
    min_z = min_z.max(-24.0);
    max_z = max_z.min(24.0);

    let mut cells = Vec::new();
    let mut covered = 0usize;
    let target_y = 1.2_f32; // human chest/eye height

    let mut x = min_x + step * 0.5;
    while x < max_x {
        let mut z = min_z + step * 0.5;
        while z < max_z {
            let pt = Vec3::new(x, target_y, z);
            let mut cam_hits = 0u8;

            for cam in &cameras {
                let to_pt = pt.sub(cam.position);
                let dist = to_pt.length();
                if dist < 0.1 || dist > cam.meta.range_m.max(1.0) {
                    continue;
                }

                // Check horizontal FOV cone (unless 360° Fisheye)
                if cam.meta.fov_deg < 350.0 {
                    let yaw_rad = cam.rotation_deg.y.to_radians();
                    // Local forward is +Z rotated around Y by yaw_rad
                    let fwd_x = yaw_rad.sin();
                    let fwd_z = yaw_rad.cos();
                    let h_len = to_pt.x.hypot(to_pt.z).max(1e-5);
                    let dot = (to_pt.x / h_len) * fwd_x + (to_pt.z / h_len) * fwd_z;
                    let half_fov_cos = (cam.meta.fov_deg * 0.5).to_radians().cos();
                    if dot < half_fov_cos {
                        continue;
                    }
                }

                // Wall occlusion check via Ray-AABB intersection
                let ray = Ray::new(cam.position, to_pt);
                let mut blocked = false;
                for (_, occ) in &occluders {
                    if let Some(t) = ray.intersect_aabb(occ) {
                        if t > 0.18 && t < dist - 0.18 {
                            blocked = true;
                            break;
                        }
                    }
                }
                if !blocked {
                    cam_hits = cam_hits.saturating_add(1);
                }
            }

            if cam_hits > 0 {
                covered += 1;
            }
            cells.push(CoverageCell {
                x,
                z,
                camera_count: cam_hits,
            });
            z += step;
        }
        x += step;
    }

    let total = cells.len();
    let blind = total.saturating_sub(covered);
    let pct = if total > 0 {
        (covered as f32 / total as f32) * 100.0
    } else {
        0.0
    };

    CoverageReport {
        cell_size_m: step,
        cells,
        total_cells: total,
        covered_cells: covered,
        blind_spot_cells: blind,
        coverage_percent: pct,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CableRun3D {
    pub id: u64,
    pub from_id: u64,
    pub to_id: u64,
    pub cable_type: String,
    pub points: Vec<Vec3>,
    pub length_m: f32,
    #[serde(default)]
    pub manual_mode: bool,
}

/// Computes total Euclidean length in meters of a 3D polyline.
pub fn compute_polyline_length(pts: &[Vec3]) -> f32 {
    pts.windows(2).map(|w| w[1].sub(w[0]).length()).sum()
}

/// Computes an orthogonal 3D ceiling-tray + wall-drop cable path between two 3D nodes.
pub fn route_cable_path(a: Vec3, b: Vec3, tray_y: f32) -> (Vec<Vec3>, f32) {
    let ty = tray_y.max(a.y).max(b.y).clamp(0.5, 8.0);
    let pts = vec![
        a,
        Vec3::new(a.x, ty, a.z),
        Vec3::new(b.x, ty, a.z),
        Vec3::new(b.x, ty, b.z),
        b,
    ];
    let len = compute_polyline_length(&pts);
    (pts, len)
}
