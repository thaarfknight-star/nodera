//! Parametric Multi-Color 3D Equipment Models with 1-to-1 Parity to Nodera's 2D Map Stencil Library.
//!
//! Covers all 8 equipment categories (CCTV, Network, Fiber Optic, Racks & Cabinet Accessories,
//! Wireless & RF, Access Control & Security, Servers & Storage, and Endpoints / Operator Room)
//! with authentic multi-part silhouettes and per-vertex colors matching the 2D Map stencils.

use crate::building::append_box_part;
use crate::math::Vec3;
use crate::mesh::{generate_primitive_mesh, MeshData, PrimitiveSpec};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EquipmentKind {
    // ── Legacy 11 canonical variants (exact serde names preserved for 100% compatibility) ──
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

    // ── Additional CCTV & Surveillance ──
    CameraDome8mp,
    CameraBulletMotorized,
    CameraBullet8mpFixed,
    CameraBullet8mpMotorized,
    Nvr64ch,
    CameraTurret,
    CameraLpr,
    CameraBox,
    CameraWireless,
    CctvVideowall,

    // ── Additional Network & Switching ──
    Switch8Poe,
    Switch16,
    Switch48L3,
    RouterEnterprise,
    FirewallNgfw,
    ModemIsp,
    LoadBalancer,
    WirelessController,

    // ── Fiber Optic Infrastructure ──
    FiberOlt16,
    FiberOnt4p,
    FiberOdf24,
    FiberOdf48,
    FiberSpliceClosure,
    FiberFatBox,
    FiberSplitter1x8,
    FiberMediaConverter,
    FiberCoreSwitch,
    FiberWallOutlet,

    // ── Racks & Cabinet Accessories ──
    Rack6uWall,
    Rack9uWall,
    Rack12uWall,
    PatchPanel24,
    Ups2u,
    CableManager1u,
    BlankPanel1u,
    Pdu1u,
    FanTray1u,
    RackShelf1u,

    // ── Wireless & RF ──
    ApWall,
    RadioPtp,
    WifiRouter,
    WifiMeshNode,
    CellularCpe5g,

    // ── Access Control & Physical Security ──
    AcCardReader,
    AcFingerprint,
    AcFace,
    AcDoorCtrl,
    AcMaglock,
    AcExitBtn,
    AcAlarmPanel,
    AcPir,
    AcSiren,
    AcIntercom,

    // ── Servers & Storage ──
    ServerTower,
    StorageNas,
    StorageSan,
    ServerDb,
    ServerVm,
    ServerCloud,

    // ── Endpoints & Client Devices ──
    EndpointPc,
    EndpointLaptop,
    EndpointMobile,
    EndpointPrinter,
    EndpointIpPhone,
    EndpointIot,
    EndpointTv,
}

impl EquipmentKind {
    /// Complete list of all built-in 3D equipment kinds.
    pub const ALL: &'static [EquipmentKind] = &[
        Self::CameraBullet,
        Self::CameraDome,
        Self::CameraDome8mp,
        Self::CameraBulletMotorized,
        Self::CameraBullet8mpFixed,
        Self::CameraBullet8mpMotorized,
        Self::CameraPtz,
        Self::CameraFisheye,
        Self::CameraTurret,
        Self::CameraLpr,
        Self::CameraBox,
        Self::CameraWireless,
        Self::NvrBox,
        Self::Nvr64ch,
        Self::CctvVideowall,
        Self::Switch8Poe,
        Self::Switch16,
        Self::Switch24,
        Self::Switch48L3,
        Self::RouterEnterprise,
        Self::FirewallNgfw,
        Self::ModemIsp,
        Self::LoadBalancer,
        Self::WirelessController,
        Self::FiberOlt16,
        Self::FiberOnt4p,
        Self::FiberOdf24,
        Self::FiberOdf48,
        Self::FiberSpliceClosure,
        Self::FiberFatBox,
        Self::FiberSplitter1x8,
        Self::FiberMediaConverter,
        Self::FiberCoreSwitch,
        Self::FiberWallOutlet,
        Self::Rack6uWall,
        Self::Rack9uWall,
        Self::Rack12uWall,
        Self::Rack19U42,
        Self::PatchPanel24,
        Self::Ups2u,
        Self::UpsTower,
        Self::CableManager1u,
        Self::BlankPanel1u,
        Self::Pdu1u,
        Self::FanTray1u,
        Self::RackShelf1u,
        Self::AccessPoint,
        Self::ApWall,
        Self::RadioPtp,
        Self::WifiRouter,
        Self::WifiMeshNode,
        Self::CellularCpe5g,
        Self::AcCardReader,
        Self::AcFingerprint,
        Self::AcFace,
        Self::AcDoorCtrl,
        Self::AcMaglock,
        Self::AcExitBtn,
        Self::AcAlarmPanel,
        Self::AcPir,
        Self::AcSiren,
        Self::AcIntercom,
        Self::Server2U,
        Self::ServerTower,
        Self::StorageNas,
        Self::StorageSan,
        Self::ServerDb,
        Self::ServerVm,
        Self::ServerCloud,
        Self::DeskMonitor,
        Self::EndpointPc,
        Self::EndpointLaptop,
        Self::EndpointMobile,
        Self::EndpointPrinter,
        Self::EndpointIpPhone,
        Self::EndpointIot,
        Self::EndpointTv,
    ];

    /// Returns `true` if this equipment is a CCTV camera with an active FOV cone.
    pub fn is_camera(self) -> bool {
        matches!(
            self,
            Self::CameraBullet
                | Self::CameraBulletMotorized
                | Self::CameraBullet8mpFixed
                | Self::CameraBullet8mpMotorized
                | Self::CameraDome
                | Self::CameraDome8mp
                | Self::CameraPtz
                | Self::CameraFisheye
                | Self::CameraTurret
                | Self::CameraLpr
                | Self::CameraBox
                | Self::CameraWireless
        )
    }

    /// Maps any 2D Map stencil ID from `nodera-core::library` to its exact 3D `EquipmentKind`.
    pub fn from_stencil_id(id: &str) -> Option<Self> {
        Some(match id {
            "cam_bullet" | "cam_bullet_5mp_fixed" => Self::CameraBullet,
            "cam_bullet_5mp_motorized" => Self::CameraBulletMotorized,
            "cam_bullet_8mp_fixed" => Self::CameraBullet8mpFixed,
            "cam_bullet_8mp_motorized" => Self::CameraBullet8mpMotorized,
            "cam_dome" | "cam_dome_5mp" => Self::CameraDome,
            "cam_dome_8mp" => Self::CameraDome8mp,
            "cam_ptz" => Self::CameraPtz,
            "cam_fisheye" => Self::CameraFisheye,
            "cam_turret" => Self::CameraTurret,
            "cam_lpr" => Self::CameraLpr,
            "cam_box" => Self::CameraBox,
            "cam_wireless" => Self::CameraWireless,
            "nvr_32ch" | "nvr_16ch" => Self::NvrBox,
            "nvr_64ch" => Self::Nvr64ch,
            "cctv_videowall" => Self::CctvVideowall,
            "switch_8p_poe" => Self::Switch8Poe,
            "switch_16p" => Self::Switch16,
            "switch_24p_poe" => Self::Switch24,
            "switch_48p_l3" => Self::Switch48L3,
            "router_enterprise" => Self::RouterEnterprise,
            "firewall_ngfw" => Self::FirewallNgfw,
            "modem_isp" => Self::ModemIsp,
            "load_balancer" => Self::LoadBalancer,
            "wireless_controller" => Self::WirelessController,
            "fiber_olt_16" => Self::FiberOlt16,
            "fiber_ont_4p" => Self::FiberOnt4p,
            "fiber_odf_24" | "fiber_odf" => Self::FiberOdf24,
            "fiber_odf_48" => Self::FiberOdf48,
            "fiber_splice_closure" => Self::FiberSpliceClosure,
            "fiber_fat_box" => Self::FiberFatBox,
            "fiber_splitter_1x8" => Self::FiberSplitter1x8,
            "fiber_media_converter" | "media_converter" => Self::FiberMediaConverter,
            "fiber_core_switch" => Self::FiberCoreSwitch,
            "fiber_wall_outlet" => Self::FiberWallOutlet,
            "rack_6u_wall" => Self::Rack6uWall,
            "rack_9u_wall" => Self::Rack9uWall,
            "rack_12u_wall" => Self::Rack12uWall,
            "rack_42u_floor" => Self::Rack19U42,
            "patch_panel_24" => Self::PatchPanel24,
            "ups_2u" => Self::Ups2u,
            "cable_manager_1u" => Self::CableManager1u,
            "blank_panel_1u" => Self::BlankPanel1u,
            "pdu_1u" => Self::Pdu1u,
            "fan_tray_1u" => Self::FanTray1u,
            "rack_shelf_1u" => Self::RackShelf1u,
            "ap_ceiling" => Self::AccessPoint,
            "ap_wall" => Self::ApWall,
            "radio_ptp" => Self::RadioPtp,
            "wifi_router" => Self::WifiRouter,
            "wifi_mesh_node" => Self::WifiMeshNode,
            "cellular_cpe_5g" => Self::CellularCpe5g,
            "ac_card_reader" => Self::AcCardReader,
            "ac_fingerprint" => Self::AcFingerprint,
            "ac_face" => Self::AcFace,
            "ac_door_ctrl" => Self::AcDoorCtrl,
            "ac_maglock" => Self::AcMaglock,
            "ac_exit_btn" => Self::AcExitBtn,
            "ac_alarm_panel" => Self::AcAlarmPanel,
            "ac_pir" => Self::AcPir,
            "ac_siren" => Self::AcSiren,
            "ac_intercom" => Self::AcIntercom,
            "server_rack_2u" => Self::Server2U,
            "server_tower" => Self::ServerTower,
            "storage_nas" => Self::StorageNas,
            "storage_san" => Self::StorageSan,
            "server_db" => Self::ServerDb,
            "server_vm" => Self::ServerVm,
            "server_cloud" => Self::ServerCloud,
            "endpoint_pc" => Self::EndpointPc,
            "endpoint_laptop" | "wireless_laptop" => Self::EndpointLaptop,
            "endpoint_mobile" | "wireless_smartphone" | "wireless_tablet" => Self::EndpointMobile,
            "endpoint_printer" => Self::EndpointPrinter,
            "endpoint_ip_phone" => Self::EndpointIpPhone,
            "endpoint_iot" | "wireless_iot_sensor" => Self::EndpointIot,
            "endpoint_tv" => Self::EndpointTv,
            _ => return None,
        })
    }

    /// Returns the canonical 2D Map stencil ID corresponding to this 3D equipment kind.
    pub fn to_stencil_id(self) -> &'static str {
        match self {
            Self::CameraBullet => "cam_bullet_5mp_fixed",
            Self::CameraBulletMotorized => "cam_bullet_5mp_motorized",
            Self::CameraBullet8mpFixed => "cam_bullet_8mp_fixed",
            Self::CameraBullet8mpMotorized => "cam_bullet_8mp_motorized",
            Self::CameraDome => "cam_dome_5mp",
            Self::CameraDome8mp => "cam_dome_8mp",
            Self::CameraPtz => "cam_ptz",
            Self::CameraFisheye => "cam_fisheye",
            Self::CameraTurret => "cam_turret",
            Self::CameraLpr => "cam_lpr",
            Self::CameraBox => "cam_box",
            Self::CameraWireless => "cam_wireless",
            Self::NvrBox => "nvr_32ch",
            Self::Nvr64ch => "nvr_64ch",
            Self::CctvVideowall => "cctv_videowall",
            Self::Switch8Poe => "switch_8p_poe",
            Self::Switch16 => "switch_16p",
            Self::Switch24 => "switch_24p_poe",
            Self::Switch48L3 => "switch_48p_l3",
            Self::RouterEnterprise => "router_enterprise",
            Self::FirewallNgfw => "firewall_ngfw",
            Self::ModemIsp => "modem_isp",
            Self::LoadBalancer => "load_balancer",
            Self::WirelessController => "wireless_controller",
            Self::FiberOlt16 => "fiber_olt_16",
            Self::FiberOnt4p => "fiber_ont_4p",
            Self::FiberOdf24 => "fiber_odf_24",
            Self::FiberOdf48 => "fiber_odf_48",
            Self::FiberSpliceClosure => "fiber_splice_closure",
            Self::FiberFatBox => "fiber_fat_box",
            Self::FiberSplitter1x8 => "fiber_splitter_1x8",
            Self::FiberMediaConverter => "fiber_media_converter",
            Self::FiberCoreSwitch => "fiber_core_switch",
            Self::FiberWallOutlet => "fiber_wall_outlet",
            Self::Rack6uWall => "rack_6u_wall",
            Self::Rack9uWall => "rack_9u_wall",
            Self::Rack12uWall => "rack_12u_wall",
            Self::Rack19U42 => "rack_42u_floor",
            Self::PatchPanel24 => "patch_panel_24",
            Self::Ups2u => "ups_2u",
            Self::UpsTower => "ups_2u",
            Self::CableManager1u => "cable_manager_1u",
            Self::BlankPanel1u => "blank_panel_1u",
            Self::Pdu1u => "pdu_1u",
            Self::FanTray1u => "fan_tray_1u",
            Self::RackShelf1u => "rack_shelf_1u",
            Self::AccessPoint => "ap_ceiling",
            Self::ApWall => "ap_wall",
            Self::RadioPtp => "radio_ptp",
            Self::WifiRouter => "wifi_router",
            Self::WifiMeshNode => "wifi_mesh_node",
            Self::CellularCpe5g => "cellular_cpe_5g",
            Self::AcCardReader => "ac_card_reader",
            Self::AcFingerprint => "ac_fingerprint",
            Self::AcFace => "ac_face",
            Self::AcDoorCtrl => "ac_door_ctrl",
            Self::AcMaglock => "ac_maglock",
            Self::AcExitBtn => "ac_exit_btn",
            Self::AcAlarmPanel => "ac_alarm_panel",
            Self::AcPir => "ac_pir",
            Self::AcSiren => "ac_siren",
            Self::AcIntercom => "ac_intercom",
            Self::Server2U => "server_rack_2u",
            Self::ServerTower => "server_tower",
            Self::StorageNas => "storage_nas",
            Self::StorageSan => "storage_san",
            Self::ServerDb => "server_db",
            Self::ServerVm => "server_vm",
            Self::ServerCloud => "server_cloud",
            Self::DeskMonitor => "endpoint_pc",
            Self::EndpointPc => "endpoint_pc",
            Self::EndpointLaptop => "endpoint_laptop",
            Self::EndpointMobile => "endpoint_mobile",
            Self::EndpointPrinter => "endpoint_printer",
            Self::EndpointIpPhone => "endpoint_ip_phone",
            Self::EndpointIot => "endpoint_iot",
            Self::EndpointTv => "endpoint_tv",
        }
    }
}

// ── Hardware Color Palette (matches Nodera 2D Map Stencils) ──
const CHASSIS_DARK: [f32; 3] = [0.11, 0.14, 0.19];
const CHASSIS_SLATE: [f32; 3] = [0.19, 0.24, 0.31];
const CHASSIS_STEEL: [f32; 3] = [0.64, 0.70, 0.77];
const CHASSIS_WHITE: [f32; 3] = [0.93, 0.95, 0.98];
const CHASSIS_GRAY: [f32; 3] = [0.40, 0.45, 0.52];
const LENS_GLASS: [f32; 3] = [0.04, 0.06, 0.10];
const LENS_BLUE: [f32; 3] = [0.12, 0.38, 0.72];
const IR_RING: [f32; 3] = [0.46, 0.08, 0.12];
const PORT_RJ45: [f32; 3] = [0.05, 0.07, 0.10];
const PORT_GOLD: [f32; 3] = [0.85, 0.68, 0.24];
const PORT_SFP: [f32; 3] = [0.58, 0.65, 0.74];
const FIBER_YELLOW: [f32; 3] = [0.96, 0.78, 0.12];
const FIBER_BLUE: [f32; 3] = [0.14, 0.55, 0.96];
const FIBER_GREEN: [f32; 3] = [0.12, 0.78, 0.42];
const LED_GREEN: [f32; 3] = [0.12, 0.92, 0.44];
const LED_CYAN: [f32; 3] = [0.06, 0.86, 0.96];
const LED_AMBER: [f32; 3] = [0.98, 0.68, 0.12];
const LED_RED: [f32; 3] = [0.94, 0.18, 0.20];
const SCREEN_BLUE: [f32; 3] = [0.10, 0.46, 0.84];
const SCREEN_DARK: [f32; 3] = [0.05, 0.16, 0.30];
const WOOD_DESK: [f32; 3] = [0.64, 0.50, 0.34];
const PURPLE_ACCENT: [f32; 3] = [0.54, 0.32, 0.92];
const TEAL_ACCENT: [f32; 3] = [0.08, 0.72, 0.68];
const CLOUD_BLUE: [f32; 3] = [0.46, 0.76, 0.98];

/// Helper builder that accumulates colored boxes & primitives into a single `MeshData`.
struct ColoredMeshBuilder {
    pos: Vec<f32>,
    nor: Vec<f32>,
    col: Vec<f32>,
    idx: Vec<u32>,
}

impl ColoredMeshBuilder {
    fn new() -> Self {
        Self {
            pos: Vec::new(),
            nor: Vec::new(),
            col: Vec::new(),
            idx: Vec::new(),
        }
    }

    fn push_box(&mut self, center: Vec3, w: f32, h: f32, d: f32, color: [f32; 3]) {
        let prev_verts = self.pos.len() / 3;
        append_box_part(&mut self.pos, &mut self.nor, &mut self.idx, center, w, h, d);
        let added = self.pos.len() / 3 - prev_verts;
        for _ in 0..added {
            self.col.extend_from_slice(&color);
        }
    }

    fn push_mesh(&mut self, mesh: MeshData, offset: Vec3, color: [f32; 3]) {
        let base = (self.pos.len() / 3) as u32;
        for c in mesh.positions.as_chunks::<3>().0 {
            self.pos
                .extend_from_slice(&[c[0] + offset.x, c[1] + offset.y, c[2] + offset.z]);
            self.col.extend_from_slice(&color);
        }
        self.nor.extend_from_slice(&mesh.normals);
        for i in mesh.indices {
            self.idx.push(base + i);
        }
    }

    /// Push a mesh rotated around X axis by `angle_rad` before translating to `offset`.
    fn push_mesh_rot_x(&mut self, mesh: MeshData, angle_rad: f32, offset: Vec3, color: [f32; 3]) {
        let (s, c_a) = angle_rad.sin_cos();
        let base = (self.pos.len() / 3) as u32;
        for p in mesh.positions.as_chunks::<3>().0 {
            let y = p[1] * c_a - p[2] * s;
            let z = p[1] * s + p[2] * c_a;
            self.pos
                .extend_from_slice(&[p[0] + offset.x, y + offset.y, z + offset.z]);
            self.col.extend_from_slice(&color);
        }
        for n in mesh.normals.as_chunks::<3>().0 {
            let ny = n[1] * c_a - n[2] * s;
            let nz = n[1] * s + n[2] * c_a;
            self.nor.extend_from_slice(&[n[0], ny, nz]);
        }
        for i in mesh.indices {
            self.idx.push(base + i);
        }
    }

    fn push_cyl(&mut self, center: Vec3, radius: f32, height: f32, segments: u32, color: [f32; 3]) {
        let m = generate_primitive_mesh(PrimitiveSpec::Cylinder {
            radius,
            height,
            segments,
        });
        self.push_mesh(m, center, color);
    }

    /// Cylinder aligned along +Z axis (e.g., camera lenses, barrel housings, splice domes).
    fn push_cyl_z(
        &mut self,
        center: Vec3,
        radius: f32,
        length: f32,
        segments: u32,
        color: [f32; 3],
    ) {
        let m = generate_primitive_mesh(PrimitiveSpec::Cylinder {
            radius,
            height: length,
            segments,
        });
        self.push_mesh_rot_x(m, std::f32::consts::FRAC_PI_2, center, color);
    }

    fn push_sphere(
        &mut self,
        center: Vec3,
        radius: f32,
        rings: u32,
        segments: u32,
        color: [f32; 3],
    ) {
        let m = generate_primitive_mesh(PrimitiveSpec::Sphere {
            radius,
            rings,
            segments,
        });
        self.push_mesh(m, center, color);
    }

    /// Helper: builds a standard 1U/2U rack-mount chassis with ears, front bezel & accent stripe.
    fn push_rack_chassis(&mut self, w: f32, h: f32, d: f32, accent: [f32; 3]) {
        self.push_box(Vec3::ZERO, w, h, d, CHASSIS_DARK);
        // Front recessed bezel
        self.push_box(
            Vec3::new(0.0, 0.0, d * 0.5 + 0.004),
            w - 0.02,
            h - 0.008,
            0.008,
            CHASSIS_SLATE,
        );
        // Left & right rack mounting ears
        for sx in [-1.0_f32, 1.0_f32] {
            self.push_box(
                Vec3::new(sx * (w * 0.5 + 0.015), 0.0, d * 0.5 - 0.008),
                0.03,
                h,
                0.014,
                CHASSIS_STEEL,
            );
        }
        // Top accent stripe (matches 2D stencil category stripe)
        self.push_box(
            Vec3::new(0.0, h * 0.42, d * 0.5 + 0.009),
            w - 0.03,
            0.005,
            0.004,
            accent,
        );
    }

    /// Helper: adds a row of RJ45 or SFP port blocks along X on the front face (`z`).
    #[allow(clippy::too_many_arguments)]
    fn push_port_blocks(
        &mut self,
        x_start: f32,
        x_step: f32,
        count: usize,
        y: f32,
        z: f32,
        pw: f32,
        ph: f32,
        port_color: [f32; 3],
        led_color: Option<[f32; 3]>,
    ) {
        for i in 0..count {
            let x = x_start + i as f32 * x_step;
            self.push_box(Vec3::new(x, y, z), pw, ph, 0.006, port_color);
            if let Some(lc) = led_color {
                self.push_box(
                    Vec3::new(x, y + ph * 0.68, z + 0.002),
                    pw * 0.72,
                    0.0035,
                    0.003,
                    lc,
                );
            }
        }
    }

    /// Helper: builds a wall-mount or floor-standing server rack cabinet.
    fn push_rack_cabinet(&mut self, w: f32, h: f32, d: f32, num_units: usize) {
        let half_h = h * 0.5;
        // Bottom plinth & top cap
        self.push_box(
            Vec3::new(0.0, -half_h + 0.04, 0.0),
            w,
            0.08,
            d,
            CHASSIS_DARK,
        );
        self.push_box(Vec3::new(0.0, half_h - 0.04, 0.0), w, 0.08, d, CHASSIS_DARK);
        // Side & rear panels
        self.push_box(
            Vec3::new(-w * 0.47, 0.0, 0.0),
            0.035,
            h - 0.12,
            d - 0.02,
            CHASSIS_SLATE,
        );
        self.push_box(
            Vec3::new(w * 0.47, 0.0, 0.0),
            0.035,
            h - 0.12,
            d - 0.02,
            CHASSIS_SLATE,
        );
        self.push_box(
            Vec3::new(0.0, 0.0, -d * 0.47),
            w - 0.06,
            h - 0.12,
            0.035,
            CHASSIS_DARK,
        );
        // Front vertical steel frame rails
        for sx in [-1.0_f32, 1.0_f32] {
            self.push_box(
                Vec3::new(sx * (w * 0.44), 0.0, d * 0.47),
                0.04,
                h - 0.10,
                0.03,
                CHASSIS_STEEL,
            );
        }
        // Mounted internal equipment units with colorful status LEDs
        let usable_h = (h - 0.24).max(0.2);
        let unit_colors = [FIBER_BLUE, LED_GREEN, LED_CYAN, LED_AMBER, PURPLE_ACCENT];
        for i in 0..num_units {
            let frac = if num_units <= 1 {
                0.5
            } else {
                i as f32 / (num_units - 1) as f32
            };
            let uy = (half_h - 0.18) - frac * (usable_h - 0.12);
            self.push_box(
                Vec3::new(0.0, uy, 0.04),
                w * 0.80,
                (usable_h / (num_units as f32 * 1.45)).clamp(0.045, 0.14),
                d * 0.78,
                CHASSIS_DARK,
            );
            // Status LED strip on front of mounted unit
            let lc = unit_colors[i % unit_colors.len()];
            self.push_box(
                Vec3::new(-w * 0.28, uy, d * 0.44),
                w * 0.16,
                0.014,
                0.01,
                lc,
            );
            // Port bar on right side of mounted unit
            self.push_box(
                Vec3::new(w * 0.10, uy, d * 0.44),
                w * 0.42,
                0.022,
                0.01,
                PORT_SFP,
            );
        }
    }

    fn finish(self) -> MeshData {
        let mut edge_indices = Vec::with_capacity(self.idx.len() * 2);
        for tri in self.idx.as_chunks::<3>().0 {
            edge_indices.extend_from_slice(&[tri[0], tri[1], tri[1], tri[2], tri[2], tri[0]]);
        }
        MeshData {
            positions: self.pos,
            normals: self.nor,
            colors: self.col,
            indices: self.idx,
            edge_indices,
        }
    }
}

/// Generates a detailed, multi-part, color-accurate 3D mesh matching the corresponding 2D Map stencil.
pub fn generate_equipment_mesh(kind: EquipmentKind) -> MeshData {
    let mut b = ColoredMeshBuilder::new();

    match kind {
        // ═══════════════════════════════════════════════════════════════════
        // 1. CCTV & SURVEILLANCE
        // ═══════════════════════════════════════════════════════════════════
        EquipmentKind::CameraBullet | EquipmentKind::CameraBullet8mpFixed => {
            // Wall mount junction base + articulated arm + white cylindrical/box body + sun hood + black lens + IR ring (+Z)
            b.push_cyl_z(Vec3::new(0.0, 0.0, -0.22), 0.065, 0.035, 14, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, 0.0, -0.14), 0.042, 0.042, 0.14, CHASSIS_GRAY);
            b.push_box(Vec3::new(0.0, 0.0, 0.03), 0.105, 0.10, 0.22, CHASSIS_WHITE);
            // Dark rear cooling collar
            b.push_box(Vec3::new(0.0, 0.0, -0.05), 0.108, 0.104, 0.04, CHASSIS_DARK);
            // Top weather sun hood
            b.push_box(
                Vec3::new(0.0, 0.058, 0.08),
                0.125,
                0.016,
                0.27,
                CHASSIS_WHITE,
            );
            // Front black bezel + IR ring + coated blue glass lens
            b.push_box(
                Vec3::new(0.0, 0.0, 0.145),
                0.095,
                0.092,
                0.016,
                CHASSIS_DARK,
            );
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.156), 0.036, 0.012, 16, IR_RING);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.162), 0.024, 0.012, 16, LENS_GLASS);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.167), 0.013, 0.005, 12, LENS_BLUE);
            // Active status LED
            b.push_box(
                Vec3::new(0.035, -0.032, 0.155),
                0.012,
                0.008,
                0.006,
                LED_GREEN,
            );
        }
        EquipmentKind::CameraBulletMotorized | EquipmentKind::CameraBullet8mpMotorized => {
            // Heavy-duty motorized varifocal bullet: elongated body + stepped motorized zoom barrel + accent collar
            b.push_cyl_z(Vec3::new(0.0, 0.0, -0.26), 0.07, 0.038, 14, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, 0.0, -0.17), 0.046, 0.046, 0.15, CHASSIS_GRAY);
            b.push_box(Vec3::new(0.0, 0.0, 0.01), 0.112, 0.108, 0.23, CHASSIS_WHITE);
            // Motorized varifocal zoom barrel & dual collar rings
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.155), 0.052, 0.075, 16, CHASSIS_DARK);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.145), 0.056, 0.014, 16, LED_CYAN);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.175), 0.056, 0.014, 16, FIBER_BLUE);
            // Extended weather sun hood
            b.push_box(
                Vec3::new(0.0, 0.064, 0.07),
                0.132,
                0.016,
                0.34,
                CHASSIS_WHITE,
            );
            // Large varifocal coated lens
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.195), 0.042, 0.012, 16, IR_RING);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.202), 0.029, 0.012, 16, LENS_GLASS);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.208), 0.016, 0.006, 12, LENS_BLUE);
            b.push_box(
                Vec3::new(0.038, -0.035, 0.125),
                0.014,
                0.008,
                0.006,
                LED_GREEN,
            );
        }
        EquipmentKind::CameraDome | EquipmentKind::CameraDome8mp => {
            // White ceiling flange + dark collar + smoked glass dome + visible inner lens
            b.push_cyl(Vec3::new(0.0, 0.045, 0.0), 0.12, 0.04, 20, CHASSIS_WHITE);
            b.push_cyl(
                Vec3::new(0.0, 0.018, 0.0),
                0.102,
                0.022,
                18,
                if kind == EquipmentKind::CameraDome8mp {
                    FIBER_BLUE
                } else {
                    CHASSIS_DARK
                },
            );
            b.push_sphere(Vec3::new(0.0, -0.01, 0.0), 0.088, 10, 18, LENS_GLASS);
            b.push_cyl_z(Vec3::new(0.0, -0.02, 0.072), 0.026, 0.02, 12, LENS_BLUE);
        }
        EquipmentKind::CameraPtz => {
            // Wall gooseneck bracket + white PTZ turret housing + dark band + lower speed dome
            b.push_box(
                Vec3::new(0.0, 0.14, -0.19),
                0.14,
                0.18,
                0.035,
                CHASSIS_WHITE,
            );
            b.push_box(
                Vec3::new(0.0, 0.16, -0.09),
                0.07,
                0.065,
                0.18,
                CHASSIS_WHITE,
            );
            b.push_cyl(Vec3::new(0.0, 0.04, 0.02), 0.125, 0.16, 20, CHASSIS_WHITE);
            b.push_cyl(Vec3::new(0.0, -0.035, 0.02), 0.128, 0.03, 20, CHASSIS_DARK);
            b.push_sphere(Vec3::new(0.0, -0.095, 0.02), 0.112, 10, 18, LENS_GLASS);
            b.push_cyl_z(Vec3::new(0.0, -0.10, 0.115), 0.03, 0.02, 14, LENS_BLUE);
        }
        EquipmentKind::CameraFisheye => {
            // Ultra-low-profile white disc + dark center bezel + convex 360 fisheye glass
            b.push_cyl(Vec3::new(0.0, 0.01, 0.0), 0.12, 0.042, 22, CHASSIS_WHITE);
            b.push_cyl(Vec3::new(0.0, -0.012, 0.0), 0.068, 0.014, 18, CHASSIS_DARK);
            b.push_sphere(Vec3::new(0.0, -0.02, 0.0), 0.048, 10, 16, LENS_GLASS);
            b.push_sphere(Vec3::new(0.0, -0.056, 0.0), 0.018, 6, 10, LENS_BLUE);
        }
        EquipmentKind::CameraTurret => {
            // White turret collar + articulated dark eyeball sphere + recessed lens + IR LED
            b.push_cyl(Vec3::new(0.0, 0.04, 0.0), 0.115, 0.045, 20, CHASSIS_WHITE);
            b.push_sphere(Vec3::new(0.0, -0.005, 0.0), 0.085, 10, 18, CHASSIS_DARK);
            b.push_cyl_z(Vec3::new(0.0, -0.01, 0.072), 0.036, 0.025, 14, LENS_GLASS);
            b.push_cyl_z(Vec3::new(0.0, -0.01, 0.086), 0.018, 0.008, 12, LENS_BLUE);
            b.push_box(Vec3::new(0.032, -0.01, 0.075), 0.014, 0.014, 0.01, IR_RING);
        }
        EquipmentKind::CameraLpr => {
            // Heavy-duty elongated ANPR/LPR camera with dual IR illuminator pods + telephoto hood
            b.push_box(Vec3::new(0.0, 0.0, -0.26), 0.14, 0.14, 0.04, CHASSIS_GRAY);
            b.push_box(Vec3::new(0.0, 0.0, -0.16), 0.06, 0.06, 0.16, CHASSIS_GRAY);
            b.push_box(Vec3::new(0.0, 0.0, 0.06), 0.14, 0.125, 0.34, CHASSIS_WHITE);
            b.push_box(
                Vec3::new(0.0, 0.072, 0.10),
                0.165,
                0.018,
                0.38,
                CHASSIS_SLATE,
            );
            b.push_box(Vec3::new(0.0, 0.0, 0.235), 0.13, 0.115, 0.018, CHASSIS_DARK);
            // Main telephoto lens + twin high-power IR illuminators
            b.push_cyl_z(Vec3::new(0.0, 0.015, 0.255), 0.032, 0.03, 16, LENS_GLASS);
            b.push_cyl_z(Vec3::new(0.0, 0.015, 0.272), 0.018, 0.006, 12, LENS_BLUE);
            b.push_cyl_z(Vec3::new(-0.042, -0.025, 0.248), 0.018, 0.012, 12, IR_RING);
            b.push_cyl_z(Vec3::new(0.042, -0.025, 0.248), 0.018, 0.012, 12, IR_RING);
        }
        EquipmentKind::CameraBox => {
            // Classic studio/C-mount box camera with protruding black telephoto barrel
            b.push_box(Vec3::new(0.0, -0.08, -0.05), 0.08, 0.02, 0.12, CHASSIS_GRAY);
            b.push_box(
                Vec3::new(0.0, -0.045, -0.04),
                0.03,
                0.06,
                0.03,
                CHASSIS_GRAY,
            );
            b.push_box(
                Vec3::new(0.0, 0.02, -0.02),
                0.095,
                0.085,
                0.18,
                CHASSIS_STEEL,
            );
            b.push_box(Vec3::new(0.0, 0.02, 0.075), 0.09, 0.08, 0.015, CHASSIS_DARK);
            b.push_cyl_z(Vec3::new(0.0, 0.02, 0.125), 0.032, 0.09, 16, CHASSIS_DARK);
            b.push_cyl_z(Vec3::new(0.0, 0.02, 0.172), 0.024, 0.008, 16, LENS_BLUE);
        }
        EquipmentKind::CameraWireless => {
            // Wireless IP Bullet camera with dual vertical Wi-Fi antennas
            b.push_cyl_z(Vec3::new(0.0, 0.0, -0.20), 0.06, 0.03, 14, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, 0.0, -0.12), 0.04, 0.04, 0.12, CHASSIS_GRAY);
            b.push_box(Vec3::new(0.0, 0.0, 0.03), 0.10, 0.095, 0.20, CHASSIS_WHITE);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.14), 0.032, 0.02, 16, LENS_GLASS);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.152), 0.016, 0.006, 12, LENS_BLUE);
            // Dual white Wi-Fi antennas at rear
            for sx in [-0.045_f32, 0.045_f32] {
                b.push_cyl(Vec3::new(sx, 0.11, -0.05), 0.008, 0.16, 10, CHASSIS_WHITE);
                b.push_cyl(Vec3::new(sx, 0.185, -0.05), 0.01, 0.015, 10, LED_CYAN);
            }
        }
        EquipmentKind::Nvr64ch => {
            // 2U Enterprise 64-Channel NVR chassis + 8 HDD bays (2 rows x 4) + dual status bar
            b.push_rack_chassis(0.44, 0.11, 0.38, LED_CYAN);
            b.push_box(
                Vec3::new(-0.13, 0.0, 0.196),
                0.11,
                0.056,
                0.008,
                SCREEN_BLUE,
            );
            for row in 0..2 {
                let ry = if row == 0 { 0.022 } else { -0.022 };
                for i in 0..4 {
                    b.push_box(
                        Vec3::new(-0.01 + i as f32 * 0.045, ry, 0.198),
                        0.036,
                        0.028,
                        0.005,
                        CHASSIS_SLATE,
                    );
                    b.push_box(
                        Vec3::new(-0.01 + i as f32 * 0.045, ry + 0.014, 0.201),
                        0.012,
                        0.004,
                        0.003,
                        LED_GREEN,
                    );
                }
            }
        }
        EquipmentKind::NvrBox => {
            // 1.5U 32-Channel Black NVR chassis + front blue status bar + LCD display + 4 drive bay slots + LEDs
            b.push_rack_chassis(0.44, 0.085, 0.34, FIBER_BLUE);
            b.push_box(
                Vec3::new(-0.12, 0.0, 0.176),
                0.12,
                0.042,
                0.008,
                SCREEN_BLUE,
            );
            b.push_box(
                Vec3::new(0.06, 0.0, 0.176),
                0.18,
                0.046,
                0.006,
                CHASSIS_DARK,
            );
            for i in 0..4 {
                b.push_box(
                    Vec3::new(-0.01 + i as f32 * 0.045, 0.0, 0.181),
                    0.034,
                    0.034,
                    0.004,
                    CHASSIS_SLATE,
                );
                b.push_box(
                    Vec3::new(-0.01 + i as f32 * 0.045, 0.022, 0.182),
                    0.012,
                    0.004,
                    0.003,
                    if i == 0 { LED_RED } else { LED_GREEN },
                );
            }
        }
        EquipmentKind::CctvVideowall => {
            // 2x2 Control Room Video Wall (2.4m x 1.38m) with glowing cyan/blue CCTV feed quadrants
            b.push_box(Vec3::new(0.0, 0.0, -0.04), 2.44, 1.42, 0.06, CHASSIS_DARK);
            for (qx, qy) in [(-0.59, 0.34), (0.59, 0.34), (-0.59, -0.34), (0.59, -0.34)] {
                b.push_box(Vec3::new(qx, qy, 0.0), 1.14, 0.64, 0.03, CHASSIS_SLATE);
                b.push_box(Vec3::new(qx, qy, 0.018), 1.10, 0.60, 0.008, SCREEN_DARK);
                // 2x2 mini camera feed tiles inside each screen
                for (tx, ty) in [(-0.26, 0.14), (0.26, 0.14), (-0.26, -0.14), (0.26, -0.14)] {
                    b.push_box(
                        Vec3::new(qx + tx, qy + ty, 0.024),
                        0.48,
                        0.25,
                        0.004,
                        SCREEN_BLUE,
                    );
                }
            }
            // Active status LED strip at bottom bezel
            b.push_box(Vec3::new(0.0, -0.69, 0.01), 0.24, 0.015, 0.01, LED_CYAN);
        }

        // ═══════════════════════════════════════════════════════════════════
        // 2. NETWORK & SWITCHING
        // ═══════════════════════════════════════════════════════════════════
        EquipmentKind::Switch8Poe => {
            b.push_rack_chassis(0.32, 0.048, 0.22, LED_CYAN);
            b.push_port_blocks(
                -0.11,
                0.024,
                8,
                -0.004,
                0.116,
                0.016,
                0.014,
                PORT_RJ45,
                Some(LED_GREEN),
            );
            b.push_port_blocks(
                0.10,
                0.024,
                2,
                -0.004,
                0.116,
                0.017,
                0.015,
                PORT_SFP,
                Some(LED_AMBER),
            );
        }
        EquipmentKind::Switch16 => {
            b.push_rack_chassis(0.44, 0.048, 0.26, FIBER_BLUE);
            b.push_port_blocks(
                -0.18,
                0.022,
                8,
                -0.004,
                0.136,
                0.015,
                0.014,
                PORT_RJ45,
                Some(LED_GREEN),
            );
            b.push_port_blocks(
                0.01,
                0.022,
                8,
                -0.004,
                0.136,
                0.015,
                0.014,
                PORT_RJ45,
                Some(LED_GREEN),
            );
        }
        EquipmentKind::Switch24 => {
            // 1U 24-Port PoE+ Switch: 3 banks of RJ45 + 4 SFP+ uplinks + PoE status LEDs
            b.push_rack_chassis(0.48, 0.052, 0.30, LED_CYAN);
            b.push_port_blocks(
                -0.20,
                0.021,
                6,
                0.006,
                0.156,
                0.014,
                0.012,
                PORT_RJ45,
                Some(LED_GREEN),
            );
            b.push_port_blocks(
                -0.20, 0.021, 6, -0.011, 0.156, 0.014, 0.012, PORT_GOLD, None,
            );
            b.push_port_blocks(
                -0.05,
                0.021,
                6,
                0.006,
                0.156,
                0.014,
                0.012,
                PORT_RJ45,
                Some(LED_GREEN),
            );
            b.push_port_blocks(
                -0.05, 0.021, 6, -0.011, 0.156, 0.014, 0.012, PORT_GOLD, None,
            );
            // 4x SFP+ uplink cages on right
            b.push_port_blocks(
                0.11,
                0.026,
                4,
                -0.002,
                0.156,
                0.018,
                0.016,
                PORT_SFP,
                Some(LED_AMBER),
            );
        }
        EquipmentKind::Switch48L3 => {
            // 2U Core L3 48-Port Switch with blue console + 4x 10G SFP+ + dense RJ45 banks
            b.push_rack_chassis(0.48, 0.088, 0.38, FIBER_BLUE);
            for row_y in [0.018_f32, -0.014_f32] {
                b.push_port_blocks(
                    -0.20,
                    0.019,
                    12,
                    row_y,
                    0.196,
                    0.013,
                    0.014,
                    PORT_RJ45,
                    Some(LED_GREEN),
                );
            }
            // Blue console port + 4x SFP+ uplinks
            b.push_box(
                Vec3::new(0.055, 0.0, 0.196),
                0.018,
                0.018,
                0.008,
                FIBER_BLUE,
            );
            b.push_port_blocks(
                0.095,
                0.028,
                4,
                0.0,
                0.196,
                0.020,
                0.022,
                PORT_SFP,
                Some(LED_CYAN),
            );
        }
        EquipmentKind::RouterEnterprise => {
            b.push_rack_chassis(0.48, 0.056, 0.34, FIBER_BLUE);
            // WAN / LAN / Console / SFP front layout
            b.push_box(
                Vec3::new(-0.18, 0.0, 0.176),
                0.022,
                0.018,
                0.008,
                FIBER_BLUE,
            );
            b.push_port_blocks(
                -0.12,
                0.032,
                4,
                0.0,
                0.176,
                0.020,
                0.018,
                PORT_GOLD,
                Some(LED_GREEN),
            );
            b.push_port_blocks(
                0.05,
                0.032,
                4,
                0.0,
                0.176,
                0.022,
                0.018,
                PORT_SFP,
                Some(LED_CYAN),
            );
        }
        EquipmentKind::FirewallNgfw => {
            // Red/Orange-accented NGFW Security Appliance
            b.push_rack_chassis(0.48, 0.056, 0.36, LED_RED);
            b.push_box(Vec3::new(-0.17, 0.0, 0.186), 0.07, 0.028, 0.008, LED_RED);
            b.push_port_blocks(
                -0.08,
                0.028,
                8,
                0.0,
                0.186,
                0.018,
                0.016,
                PORT_RJ45,
                Some(LED_AMBER),
            );
            b.push_port_blocks(
                0.16,
                0.028,
                2,
                0.0,
                0.186,
                0.020,
                0.018,
                PORT_SFP,
                Some(LED_GREEN),
            );
        }
        EquipmentKind::ModemIsp => {
            // Sleek dark ISP Gateway/Modem with vertical cyan/green LED bar
            b.push_box(Vec3::ZERO, 0.22, 0.055, 0.16, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.0, 0.083), 0.20, 0.04, 0.006, CHASSIS_SLATE);
            for i in 0..5 {
                b.push_box(
                    Vec3::new(-0.06 + i as f32 * 0.03, 0.0, 0.088),
                    0.012,
                    0.008,
                    0.004,
                    if i < 4 { LED_GREEN } else { LED_CYAN },
                );
            }
        }
        EquipmentKind::LoadBalancer => {
            b.push_rack_chassis(0.48, 0.058, 0.38, TEAL_ACCENT);
            b.push_box(
                Vec3::new(-0.15, 0.0, 0.196),
                0.11,
                0.030,
                0.008,
                SCREEN_BLUE,
            );
            b.push_port_blocks(
                -0.03,
                0.030,
                6,
                0.0,
                0.196,
                0.020,
                0.018,
                PORT_SFP,
                Some(TEAL_ACCENT),
            );
        }
        EquipmentKind::WirelessController => {
            b.push_rack_chassis(0.48, 0.056, 0.34, PURPLE_ACCENT);
            b.push_box(
                Vec3::new(-0.16, 0.0, 0.176),
                0.08,
                0.026,
                0.008,
                PURPLE_ACCENT,
            );
            b.push_port_blocks(
                -0.06,
                0.028,
                8,
                0.0,
                0.176,
                0.018,
                0.016,
                PORT_RJ45,
                Some(LED_CYAN),
            );
        }

        // ═══════════════════════════════════════════════════════════════════
        // 3. FIBER OPTIC INFRASTRUCTURE
        // ═══════════════════════════════════════════════════════════════════
        EquipmentKind::FiberOlt16 => {
            // 1U GPON OLT with 16 green SC/APC PON ports + 4x 10G SFP+ uplinks
            b.push_rack_chassis(0.48, 0.058, 0.34, FIBER_GREEN);
            b.push_port_blocks(
                -0.20,
                0.020,
                16,
                -0.002,
                0.176,
                0.013,
                0.016,
                FIBER_GREEN,
                Some(LED_GREEN),
            );
            b.push_port_blocks(
                0.13,
                0.024,
                4,
                -0.002,
                0.176,
                0.017,
                0.016,
                PORT_SFP,
                Some(FIBER_YELLOW),
            );
        }
        EquipmentKind::FiberOnt4p => {
            // White GPON ONT / ONU desktop modem with green fiber port & status LEDs
            b.push_box(Vec3::ZERO, 0.20, 0.038, 0.14, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, 0.021, 0.0), 0.18, 0.004, 0.12, CHASSIS_STEEL);
            for i in 0..4 {
                b.push_box(
                    Vec3::new(-0.055 + i as f32 * 0.036, 0.0, 0.072),
                    0.012,
                    0.007,
                    0.004,
                    if i == 0 { FIBER_GREEN } else { LED_CYAN },
                );
            }
            // Green SC/APC fiber input port on side/back
            b.push_box(
                Vec3::new(-0.06, 0.0, -0.074),
                0.022,
                0.018,
                0.012,
                FIBER_GREEN,
            );
        }
        EquipmentKind::FiberOdf24 => {
            // 1U 24-Port Fiber ODF with yellow OS2 accent + 12 duplex blue LC/SC adapters
            b.push_rack_chassis(0.48, 0.054, 0.32, FIBER_YELLOW);
            b.push_port_blocks(
                -0.19,
                0.032,
                12,
                -0.002,
                0.166,
                0.022,
                0.018,
                FIBER_BLUE,
                Some(FIBER_YELLOW),
            );
        }
        EquipmentKind::FiberOdf48 => {
            // 2U 48-Port High-Density Fiber ODF with dual rows of blue/green adapters
            b.push_rack_chassis(0.48, 0.092, 0.34, FIBER_YELLOW);
            b.push_port_blocks(
                -0.19, 0.032, 12, 0.018, 0.176, 0.022, 0.018, FIBER_BLUE, None,
            );
            b.push_port_blocks(
                -0.19,
                0.032,
                12,
                -0.016,
                0.176,
                0.022,
                0.018,
                FIBER_GREEN,
                None,
            );
        }
        EquipmentKind::FiberSpliceClosure => {
            // IP68 Black cylindrical dome splice closure with yellow waterproof clamp & cable glands
            b.push_cyl(Vec3::new(0.0, 0.05, 0.0), 0.11, 0.38, 18, CHASSIS_DARK);
            b.push_sphere(Vec3::new(0.0, 0.24, 0.0), 0.11, 8, 18, CHASSIS_DARK);
            // Yellow IP68 seal collar
            b.push_cyl(Vec3::new(0.0, -0.12, 0.0), 0.122, 0.045, 18, FIBER_YELLOW);
            // Bottom cable entry glands
            for (gx, gz) in [(-0.045, 0.0), (0.045, 0.0), (0.0, 0.045), (0.0, -0.045)] {
                b.push_cyl(Vec3::new(gx, -0.18, gz), 0.018, 0.09, 10, CHASSIS_GRAY);
            }
        }
        EquipmentKind::FiberFatBox => {
            // Wall-mounted IP65 Gray/White FAT/NAP fiber distribution box
            b.push_box(Vec3::ZERO, 0.28, 0.36, 0.12, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, 0.0, 0.062), 0.25, 0.33, 0.012, CHASSIS_STEEL);
            b.push_box(Vec3::new(0.11, 0.0, 0.072), 0.02, 0.06, 0.015, FIBER_YELLOW);
            for i in 0..4 {
                b.push_cyl(
                    Vec3::new(-0.075 + i as f32 * 0.05, -0.20, 0.0),
                    0.012,
                    0.045,
                    10,
                    CHASSIS_DARK,
                );
            }
        }
        EquipmentKind::FiberSplitter1x8 => {
            // Compact metallic/yellow PLC 1:8 optical splitter cassette with green SC/APC ports
            b.push_box(Vec3::ZERO, 0.18, 0.036, 0.12, CHASSIS_STEEL);
            b.push_box(Vec3::new(0.0, 0.019, 0.0), 0.16, 0.005, 0.08, FIBER_YELLOW);
            b.push_port_blocks(
                -0.065,
                0.018,
                8,
                0.0,
                0.063,
                0.012,
                0.014,
                FIBER_GREEN,
                None,
            );
        }
        EquipmentKind::FiberMediaConverter => {
            // Compact dark transceiver box: SFP fiber cage + RJ45 port + 6 LEDs
            b.push_box(Vec3::ZERO, 0.12, 0.036, 0.15, CHASSIS_DARK);
            b.push_box(Vec3::new(-0.025, 0.0, 0.078), 0.032, 0.018, 0.008, PORT_SFP);
            b.push_box(Vec3::new(0.028, 0.0, 0.078), 0.022, 0.018, 0.008, PORT_GOLD);
            b.push_box(
                Vec3::new(-0.025, 0.014, 0.078),
                0.028,
                0.004,
                0.004,
                FIBER_YELLOW,
            );
            b.push_box(
                Vec3::new(0.028, 0.014, 0.078),
                0.020,
                0.004,
                0.004,
                LED_GREEN,
            );
        }
        EquipmentKind::FiberCoreSwitch => {
            // 1U 24-Port 10G SFP+ Fiber Aggregation Switch (yellow fiber stripe + 24 silver SFP+ cages)
            b.push_rack_chassis(0.48, 0.058, 0.38, FIBER_YELLOW);
            b.push_port_blocks(
                -0.20,
                0.030,
                12,
                0.008,
                0.196,
                0.021,
                0.013,
                PORT_SFP,
                Some(LED_CYAN),
            );
            b.push_port_blocks(
                -0.20, 0.030, 12, -0.011, 0.196, 0.021, 0.013, PORT_SFP, None,
            );
            b.push_port_blocks(
                0.165,
                0.026,
                2,
                0.0,
                0.196,
                0.020,
                0.024,
                FIBER_YELLOW,
                Some(LED_GREEN),
            );
        }
        EquipmentKind::FiberWallOutlet => {
            // White wall rosette ATB with green SC/APC shutter
            b.push_box(Vec3::ZERO, 0.095, 0.095, 0.028, CHASSIS_WHITE);
            b.push_box(
                Vec3::new(0.0, -0.02, 0.016),
                0.026,
                0.018,
                0.008,
                FIBER_GREEN,
            );
        }

        // ═══════════════════════════════════════════════════════════════════
        // 4. RACKS & CABINET ACCESSORIES
        // ═══════════════════════════════════════════════════════════════════
        EquipmentKind::Rack6uWall => b.push_rack_cabinet(0.60, 0.38, 0.45, 2),
        EquipmentKind::Rack9uWall => b.push_rack_cabinet(0.60, 0.52, 0.45, 3),
        EquipmentKind::Rack12uWall => b.push_rack_cabinet(0.60, 0.66, 0.50, 4),
        EquipmentKind::Rack19U42 => b.push_rack_cabinet(0.62, 2.00, 0.82, 6),
        EquipmentKind::PatchPanel24 => {
            b.push_rack_chassis(0.48, 0.048, 0.12, CHASSIS_STEEL);
            b.push_port_blocks(
                -0.20,
                0.035,
                12,
                0.0,
                0.066,
                0.026,
                0.018,
                PORT_RJ45,
                Some(CHASSIS_WHITE),
            );
        }
        EquipmentKind::Ups2u => {
            // 2U Rack-Mount Online UPS with glowing blue LCD & battery bar
            b.push_rack_chassis(0.48, 0.092, 0.52, LED_GREEN);
            b.push_box(
                Vec3::new(-0.14, 0.0, 0.266),
                0.11,
                0.048,
                0.008,
                SCREEN_BLUE,
            );
            b.push_box(
                Vec3::new(0.06, 0.0, 0.266),
                0.22,
                0.056,
                0.006,
                CHASSIS_DARK,
            );
            b.push_box(Vec3::new(0.19, 0.0, 0.267), 0.022, 0.022, 0.008, LED_GREEN);
        }
        EquipmentKind::UpsTower => {
            // Floor Tower UPS with front LCD screen, grille & green power bar
            b.push_box(Vec3::ZERO, 0.24, 0.48, 0.52, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.12, 0.265), 0.14, 0.085, 0.012, SCREEN_BLUE);
            b.push_box(
                Vec3::new(0.0, -0.08, 0.264),
                0.18,
                0.22,
                0.008,
                CHASSIS_SLATE,
            );
            b.push_box(Vec3::new(0.0, 0.19, 0.266), 0.10, 0.012, 0.006, LED_GREEN);
        }
        EquipmentKind::CableManager1u => {
            b.push_rack_chassis(0.48, 0.048, 0.10, CHASSIS_GRAY);
            for i in 0..5 {
                b.push_box(
                    Vec3::new(-0.18 + i as f32 * 0.09, 0.0, 0.078),
                    0.016,
                    0.036,
                    0.055,
                    CHASSIS_SLATE,
                );
            }
        }
        EquipmentKind::BlankPanel1u => {
            b.push_rack_chassis(0.48, 0.048, 0.02, CHASSIS_SLATE);
        }
        EquipmentKind::Pdu1u => {
            b.push_rack_chassis(0.48, 0.048, 0.10, LED_RED);
            b.push_port_blocks(-0.18, 0.044, 8, 0.0, 0.056, 0.026, 0.022, PORT_RJ45, None);
            // Red illuminated breaker switch
            b.push_box(Vec3::new(0.19, 0.0, 0.058), 0.028, 0.024, 0.010, LED_RED);
        }
        EquipmentKind::FanTray1u => {
            b.push_rack_chassis(0.48, 0.048, 0.22, LED_CYAN);
            for i in 0..4 {
                b.push_cyl(
                    Vec3::new(-0.15 + i as f32 * 0.10, 0.026, 0.0),
                    0.042,
                    0.008,
                    14,
                    CHASSIS_STEEL,
                );
            }
        }
        EquipmentKind::RackShelf1u => {
            b.push_box(Vec3::new(0.0, -0.016, 0.0), 0.46, 0.012, 0.34, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.0, 0.17), 0.48, 0.044, 0.012, CHASSIS_STEEL);
        }

        // ═══════════════════════════════════════════════════════════════════
        // 5. WIRELESS & RF
        // ═══════════════════════════════════════════════════════════════════
        EquipmentKind::AccessPoint => {
            // Sleek white circular ceiling Wi-Fi 6/6E AP with glowing cyan LED ring
            b.push_cyl(Vec3::new(0.0, 0.01, 0.0), 0.135, 0.038, 24, CHASSIS_WHITE);
            b.push_cyl(Vec3::new(0.0, -0.012, 0.0), 0.068, 0.008, 22, LED_CYAN);
            b.push_cyl(Vec3::new(0.0, -0.014, 0.0), 0.052, 0.009, 20, CHASSIS_WHITE);
        }
        EquipmentKind::ApWall => {
            b.push_box(Vec3::ZERO, 0.11, 0.16, 0.032, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, 0.04, 0.018), 0.05, 0.008, 0.004, LED_CYAN);
            b.push_box(Vec3::new(0.0, -0.055, 0.014), 0.04, 0.016, 0.008, PORT_RJ45);
        }
        EquipmentKind::RadioPtp => {
            // Outdoor parabolic PtP wireless dish + feed horn + pole mount
            b.push_box(Vec3::new(0.0, 0.0, -0.14), 0.07, 0.16, 0.08, CHASSIS_GRAY);
            b.push_cyl_z(Vec3::new(0.0, 0.0, -0.04), 0.22, 0.05, 22, CHASSIS_WHITE);
            b.push_cyl_z(Vec3::new(0.0, 0.0, 0.06), 0.038, 0.16, 14, CHASSIS_STEEL);
            b.push_sphere(Vec3::new(0.0, 0.0, 0.14), 0.048, 8, 14, LED_CYAN);
        }
        EquipmentKind::WifiRouter => {
            // Dark desktop Wi-Fi router with 4 vertical articulated antennas
            b.push_box(Vec3::ZERO, 0.26, 0.044, 0.17, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.0, 0.088), 0.16, 0.008, 0.005, LED_CYAN);
            for (ax, az) in [(-0.11, -0.07), (-0.04, -0.07), (0.04, -0.07), (0.11, -0.07)] {
                b.push_cyl(Vec3::new(ax, 0.11, az), 0.008, 0.19, 10, CHASSIS_DARK);
            }
        }
        EquipmentKind::WifiMeshNode => {
            // Sleek white cylinder mesh Wi-Fi tower with subtle top cyan LED
            b.push_cyl(Vec3::ZERO, 0.062, 0.20, 20, CHASSIS_WHITE);
            b.push_cyl(Vec3::new(0.0, 0.102, 0.0), 0.042, 0.006, 18, LED_CYAN);
        }
        EquipmentKind::CellularCpe5g => {
            // Vertical 5G/LTE CPE router tower with signal bar LEDs
            b.push_box(Vec3::ZERO, 0.11, 0.22, 0.11, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, 0.04, 0.057), 0.06, 0.012, 0.004, LED_GREEN);
            b.push_box(Vec3::new(0.0, 0.01, 0.057), 0.06, 0.012, 0.004, LED_CYAN);
            b.push_box(Vec3::new(0.0, -0.02, 0.057), 0.06, 0.012, 0.004, FIBER_BLUE);
        }

        // ═══════════════════════════════════════════════════════════════════
        // 6. ACCESS CONTROL & PHYSICAL SECURITY
        // ═══════════════════════════════════════════════════════════════════
        EquipmentKind::AcCardReader => {
            b.push_box(Vec3::ZERO, 0.055, 0.145, 0.024, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.045, 0.014), 0.036, 0.008, 0.004, LED_CYAN);
            b.push_box(
                Vec3::new(0.0, -0.015, 0.014),
                0.034,
                0.048,
                0.004,
                CHASSIS_SLATE,
            );
        }
        EquipmentKind::AcFingerprint => {
            b.push_box(Vec3::ZERO, 0.11, 0.18, 0.042, CHASSIS_DARK);
            b.push_box(
                Vec3::new(0.0, 0.04, 0.023),
                0.075,
                0.055,
                0.004,
                SCREEN_BLUE,
            );
            b.push_box(Vec3::new(0.0, -0.04, 0.023), 0.038, 0.044, 0.006, LED_GREEN);
        }
        EquipmentKind::AcFace => {
            b.push_box(Vec3::ZERO, 0.10, 0.22, 0.036, CHASSIS_DARK);
            b.push_box(
                Vec3::new(0.0, -0.015, 0.020),
                0.082,
                0.13,
                0.004,
                SCREEN_BLUE,
            );
            b.push_cyl_z(
                Vec3::new(-0.018, 0.075, 0.020),
                0.010,
                0.008,
                12,
                LENS_GLASS,
            );
            b.push_cyl_z(Vec3::new(0.018, 0.075, 0.020), 0.010, 0.008, 12, LENS_GLASS);
        }
        EquipmentKind::AcDoorCtrl => {
            b.push_box(Vec3::ZERO, 0.32, 0.38, 0.095, CHASSIS_GRAY);
            b.push_box(Vec3::new(0.0, 0.0, 0.050), 0.29, 0.35, 0.008, CHASSIS_STEEL);
            b.push_box(Vec3::new(-0.08, 0.12, 0.056), 0.04, 0.010, 0.004, LED_GREEN);
        }
        EquipmentKind::AcMaglock => {
            b.push_box(Vec3::ZERO, 0.26, 0.055, 0.045, CHASSIS_STEEL);
            b.push_box(
                Vec3::new(0.0, -0.032, 0.0),
                0.24,
                0.014,
                0.038,
                CHASSIS_DARK,
            );
            b.push_box(Vec3::new(0.10, 0.0, 0.025), 0.016, 0.010, 0.004, LED_RED);
        }
        EquipmentKind::AcExitBtn => {
            b.push_box(Vec3::ZERO, 0.086, 0.086, 0.022, CHASSIS_STEEL);
            b.push_box(Vec3::new(0.0, 0.0, 0.015), 0.042, 0.042, 0.012, LED_GREEN);
        }
        EquipmentKind::AcAlarmPanel => {
            b.push_box(Vec3::ZERO, 0.22, 0.16, 0.038, CHASSIS_WHITE);
            b.push_box(
                Vec3::new(0.0, 0.032, 0.021),
                0.15,
                0.050,
                0.004,
                SCREEN_BLUE,
            );
            b.push_box(
                Vec3::new(0.0, -0.035, 0.021),
                0.14,
                0.055,
                0.006,
                CHASSIS_SLATE,
            );
            b.push_box(Vec3::new(0.08, 0.055, 0.021), 0.014, 0.014, 0.004, LED_RED);
        }
        EquipmentKind::AcPir => {
            b.push_box(Vec3::ZERO, 0.072, 0.12, 0.052, CHASSIS_WHITE);
            b.push_box(
                Vec3::new(0.0, -0.008, 0.028),
                0.052,
                0.068,
                0.008,
                CHASSIS_STEEL,
            );
            b.push_box(Vec3::new(0.0, 0.038, 0.028), 0.014, 0.008, 0.004, LED_RED);
        }
        EquipmentKind::AcSiren => {
            b.push_box(Vec3::ZERO, 0.14, 0.22, 0.065, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, -0.05, 0.038), 0.09, 0.065, 0.030, LED_RED);
            b.push_box(
                Vec3::new(0.0, 0.045, 0.035),
                0.10,
                0.075,
                0.008,
                CHASSIS_SLATE,
            );
        }
        EquipmentKind::AcIntercom => {
            b.push_box(Vec3::ZERO, 0.11, 0.22, 0.038, CHASSIS_STEEL);
            b.push_cyl_z(Vec3::new(0.0, 0.068, 0.021), 0.016, 0.008, 12, LENS_GLASS);
            b.push_box(
                Vec3::new(0.0, 0.0, 0.021),
                0.075,
                0.055,
                0.004,
                CHASSIS_DARK,
            );
            b.push_box(
                Vec3::new(0.0, -0.068, 0.022),
                0.046,
                0.026,
                0.008,
                FIBER_BLUE,
            );
        }

        // ═══════════════════════════════════════════════════════════════════
        // 7. SERVERS & STORAGE
        // ═══════════════════════════════════════════════════════════════════
        EquipmentKind::Server2U => {
            // 2U Rack Server with 8 hot-swap drive caddies & green/blue activity LEDs
            b.push_rack_chassis(0.48, 0.092, 0.68, FIBER_BLUE);
            for row_y in [0.020_f32, -0.018_f32] {
                for i in 0..4 {
                    let x = -0.17 + i as f32 * 0.105;
                    b.push_box(
                        Vec3::new(x, row_y, 0.346),
                        0.092,
                        0.030,
                        0.008,
                        CHASSIS_SLATE,
                    );
                    b.push_box(
                        Vec3::new(x - 0.036, row_y, 0.351),
                        0.010,
                        0.006,
                        0.003,
                        LED_GREEN,
                    );
                }
            }
        }
        EquipmentKind::ServerTower => {
            b.push_box(Vec3::ZERO, 0.24, 0.54, 0.56, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.0, 0.284), 0.21, 0.49, 0.010, CHASSIS_SLATE);
            for i in 0..4 {
                b.push_box(
                    Vec3::new(0.0, 0.14 - i as f32 * 0.07, 0.291),
                    0.17,
                    0.048,
                    0.006,
                    CHASSIS_DARK,
                );
            }
            b.push_box(Vec3::new(0.07, 0.21, 0.292), 0.018, 0.018, 0.005, LED_CYAN);
        }
        EquipmentKind::StorageNas => {
            // Desktop 4-bay NAS cube
            b.push_box(Vec3::ZERO, 0.22, 0.18, 0.24, CHASSIS_DARK);
            for i in 0..4 {
                let x = -0.068 + i as f32 * 0.045;
                b.push_box(
                    Vec3::new(x, -0.005, 0.123),
                    0.036,
                    0.135,
                    0.008,
                    CHASSIS_SLATE,
                );
                b.push_box(Vec3::new(x, 0.070, 0.124), 0.012, 0.006, 0.004, LED_GREEN);
            }
        }
        EquipmentKind::StorageSan => {
            // 2U 12-Bay SAN Array
            b.push_rack_chassis(0.48, 0.094, 0.64, LED_AMBER);
            for row_y in [0.022_f32, -0.018_f32] {
                b.push_port_blocks(
                    -0.19,
                    0.075,
                    6,
                    row_y,
                    0.326,
                    0.064,
                    0.028,
                    CHASSIS_SLATE,
                    Some(LED_AMBER),
                );
            }
        }
        EquipmentKind::ServerDb => {
            b.push_rack_chassis(0.48, 0.092, 0.68, LED_CYAN);
            b.push_port_blocks(
                -0.18,
                0.045,
                8,
                0.0,
                0.346,
                0.034,
                0.056,
                CHASSIS_SLATE,
                Some(LED_CYAN),
            );
        }
        EquipmentKind::ServerVm => {
            b.push_rack_chassis(0.48, 0.092, 0.68, PURPLE_ACCENT);
            b.push_port_blocks(
                -0.18,
                0.045,
                8,
                0.0,
                0.346,
                0.034,
                0.056,
                CHASSIS_SLATE,
                Some(PURPLE_ACCENT),
            );
        }
        EquipmentKind::ServerCloud => {
            // Stylized 3D Cloud Cluster emblem
            b.push_sphere(Vec3::new(0.0, 0.04, 0.0), 0.20, 10, 16, CLOUD_BLUE);
            b.push_sphere(Vec3::new(-0.18, -0.02, 0.0), 0.14, 8, 14, CLOUD_BLUE);
            b.push_sphere(Vec3::new(0.18, -0.02, 0.0), 0.15, 8, 14, CLOUD_BLUE);
            b.push_box(Vec3::new(0.0, -0.09, 0.0), 0.36, 0.12, 0.18, CLOUD_BLUE);
        }

        // ═══════════════════════════════════════════════════════════════════
        // 8. ENDPOINTS & OPERATOR ROOM
        // ═══════════════════════════════════════════════════════════════════
        EquipmentKind::DeskMonitor => {
            // Operator Desk + 4 dark steel legs + wide monitor with glowing screen + keyboard
            b.push_box(Vec3::new(0.0, 0.0, 0.0), 1.44, 0.055, 0.74, WOOD_DESK);
            for (lx, lz) in [(-0.67, -0.32), (0.67, -0.32), (-0.67, 0.32), (0.67, 0.32)] {
                b.push_box(Vec3::new(lx, -0.37, lz), 0.055, 0.72, 0.055, CHASSIS_DARK);
            }
            // Monitor base, neck, bezel & glowing display
            b.push_box(Vec3::new(0.0, 0.04, -0.18), 0.24, 0.018, 0.16, CHASSIS_DARK);
            b.push_box(
                Vec3::new(0.0, 0.18, -0.19),
                0.065,
                0.28,
                0.045,
                CHASSIS_DARK,
            );
            b.push_box(Vec3::new(0.0, 0.35, -0.15), 0.68, 0.39, 0.038, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.35, -0.128), 0.63, 0.34, 0.008, SCREEN_BLUE);
            // Keyboard & mouse
            b.push_box(
                Vec3::new(-0.06, 0.036, 0.12),
                0.42,
                0.016,
                0.14,
                CHASSIS_SLATE,
            );
            b.push_box(
                Vec3::new(0.26, 0.036, 0.12),
                0.065,
                0.022,
                0.10,
                CHASSIS_SLATE,
            );
        }
        EquipmentKind::EndpointPc => {
            // Desktop monitor + mini tower PC + keyboard
            b.push_box(
                Vec3::new(-0.10, 0.02, -0.05),
                0.22,
                0.018,
                0.14,
                CHASSIS_DARK,
            );
            b.push_box(
                Vec3::new(-0.10, 0.15, -0.06),
                0.05,
                0.24,
                0.04,
                CHASSIS_DARK,
            );
            b.push_box(
                Vec3::new(-0.10, 0.29, -0.04),
                0.56,
                0.34,
                0.035,
                CHASSIS_DARK,
            );
            b.push_box(
                Vec3::new(-0.10, 0.29, -0.02),
                0.52,
                0.30,
                0.008,
                SCREEN_BLUE,
            );
            // Side PC Tower
            b.push_box(Vec3::new(0.32, 0.20, -0.02), 0.18, 0.40, 0.38, CHASSIS_DARK);
            b.push_box(Vec3::new(0.32, 0.34, 0.172), 0.025, 0.010, 0.004, LED_CYAN);
            // Keyboard
            b.push_box(
                Vec3::new(-0.10, 0.015, 0.18),
                0.38,
                0.016,
                0.13,
                CHASSIS_SLATE,
            );
        }
        EquipmentKind::EndpointLaptop => {
            // Open laptop: aluminum base + dark keyboard deck + upright glowing display
            b.push_box(Vec3::new(0.0, 0.01, 0.0), 0.35, 0.016, 0.24, CHASSIS_STEEL);
            b.push_box(Vec3::new(0.0, 0.020, 0.01), 0.31, 0.006, 0.14, CHASSIS_DARK);
            b.push_box(
                Vec3::new(0.0, 0.135, -0.115),
                0.35,
                0.23,
                0.014,
                CHASSIS_STEEL,
            );
            b.push_box(
                Vec3::new(0.0, 0.135, -0.106),
                0.32,
                0.20,
                0.006,
                SCREEN_BLUE,
            );
        }
        EquipmentKind::EndpointMobile => {
            // Smartphone / Tablet slab with illuminated screen
            b.push_box(Vec3::ZERO, 0.14, 0.014, 0.22, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.009, 0.0), 0.124, 0.004, 0.198, SCREEN_BLUE);
        }
        EquipmentKind::EndpointPrinter => {
            // Multifunction office network printer
            b.push_box(Vec3::ZERO, 0.44, 0.32, 0.42, CHASSIS_WHITE);
            b.push_box(Vec3::new(0.0, 0.17, 0.0), 0.43, 0.028, 0.40, CHASSIS_SLATE);
            b.push_box(Vec3::new(0.0, -0.09, 0.214), 0.30, 0.08, 0.02, CHASSIS_GRAY);
            b.push_box(Vec3::new(0.14, 0.09, 0.214), 0.08, 0.04, 0.008, SCREEN_BLUE);
        }
        EquipmentKind::EndpointIpPhone => {
            // VoIP Desk Phone with display, keypad & curved handset
            b.push_box(Vec3::ZERO, 0.20, 0.075, 0.18, CHASSIS_DARK);
            b.push_box(
                Vec3::new(0.03, 0.044, -0.02),
                0.10,
                0.012,
                0.07,
                SCREEN_BLUE,
            );
            b.push_box(
                Vec3::new(0.03, 0.042, 0.048),
                0.09,
                0.010,
                0.055,
                CHASSIS_SLATE,
            );
            // Handset resting on left cradle
            b.push_box(
                Vec3::new(-0.068, 0.056, 0.0),
                0.044,
                0.036,
                0.19,
                CHASSIS_SLATE,
            );
        }
        EquipmentKind::EndpointIot => {
            // Compact smart IoT sensor puck/gateway with antenna & teal LED
            b.push_cyl(Vec3::ZERO, 0.065, 0.034, 18, CHASSIS_WHITE);
            b.push_cyl(Vec3::new(0.0, 0.019, 0.0), 0.024, 0.006, 14, TEAL_ACCENT);
            b.push_cyl(Vec3::new(0.04, 0.06, -0.02), 0.006, 0.09, 8, CHASSIS_DARK);
        }
        EquipmentKind::EndpointTv => {
            // Large wall-mounted 65" Smart TV / Control Display
            b.push_box(Vec3::ZERO, 1.46, 0.84, 0.045, CHASSIS_DARK);
            b.push_box(Vec3::new(0.0, 0.0, 0.026), 1.40, 0.78, 0.008, SCREEN_BLUE);
            b.push_box(Vec3::new(0.0, -0.41, 0.026), 0.06, 0.008, 0.005, LED_CYAN);
        }
    }

    b.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_equipment_kind_generates_valid_colored_mesh() {
        for &kind in EquipmentKind::ALL {
            let mesh = generate_equipment_mesh(kind);
            assert!(
                !mesh.positions.is_empty(),
                "{kind:?} produced empty positions"
            );
            assert_eq!(
                mesh.positions.len(),
                mesh.normals.len(),
                "{kind:?} normals length mismatch"
            );
            assert_eq!(
                mesh.positions.len(),
                mesh.colors.len(),
                "{kind:?} vertex colors length mismatch"
            );
            assert!(
                !mesh.indices.is_empty() && mesh.indices.len().is_multiple_of(3),
                "{kind:?} invalid triangle indices"
            );
            // Verify stencil ID roundtrip
            let sid = kind.to_stencil_id();
            assert!(
                EquipmentKind::from_stencil_id(sid).is_some(),
                "stencil id {sid} for {kind:?} did not map back"
            );
        }
    }
}
