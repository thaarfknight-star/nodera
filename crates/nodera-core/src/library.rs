//! Lazy-loaded built-in vector Stencil Library (v1.4.0 Hardware-Accurate Edition):
//! Every device has a distinct, researched hardware silhouette and real physical ports
//! aligned to its drawn front/rear panel geometry. Zero raster images in binary.

use std::sync::OnceLock;

use crate::geometry::Size;
use crate::stencil::{
    CctvSpec, LensKind, PortDef, PortDirection, PortKind, StencilCategory, StencilDef,
    VectorPrimitive,
};

static BUILTIN_LIBRARY: OnceLock<Vec<StencilDef>> = OnceLock::new();

pub fn builtin_stencils() -> &'static [StencilDef] {
    BUILTIN_LIBRARY.get_or_init(build_builtin_stencils)
}

pub fn find_stencil(id: &str) -> Option<&'static StencilDef> {
    if let Some(st) = builtin_stencils().iter().find(|s| s.id == id) {
        return Some(st);
    }
    // Legacy stencil ID aliases for backward compatibility with older .nodera project files.
    let alias = match id {
        "cam_bullet" => "cam_bullet_5mp_fixed",
        "cam_dome" => "cam_dome_5mp",
        "nvr_16ch" => "nvr_32ch",
        _ => return None,
    };
    builtin_stencils().iter().find(|s| s.id == alias)
}

/// Real optical, power, bitrate, and NVR capacity specifications for CCTV stencils.
pub fn cctv_spec_for_id(id: &str) -> Option<CctvSpec> {
    let spec = match id {
        "cam_dome_5mp" => CctvSpec {
            resolution_mp: 5,
            lens_kind: Some(LensKind::Fixed),
            focal_length_mm: "2.8mm Fixed".into(),
            fov_deg: 103.0,
            fov_min_deg: None,
            effective_range_m: 20.0,
            default_bitrate_mbps: 4.0,
            poe_watts: 7,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "5MP FIX".into(),
        },
        "cam_dome_8mp" => CctvSpec {
            resolution_mp: 8,
            lens_kind: Some(LensKind::Fixed),
            focal_length_mm: "2.8mm Fixed".into(),
            fov_deg: 108.0,
            fov_min_deg: None,
            effective_range_m: 25.0,
            default_bitrate_mbps: 6.0,
            poe_watts: 9,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "8MP FIX".into(),
        },
        "cam_bullet_5mp_fixed" => CctvSpec {
            resolution_mp: 5,
            lens_kind: Some(LensKind::Fixed),
            focal_length_mm: "3.6mm Fixed".into(),
            fov_deg: 84.0,
            fov_min_deg: None,
            effective_range_m: 30.0,
            default_bitrate_mbps: 4.0,
            poe_watts: 8,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "5MP FIX".into(),
        },
        "cam_bullet_5mp_motorized" => CctvSpec {
            resolution_mp: 5,
            lens_kind: Some(LensKind::Motorized),
            focal_length_mm: "2.7–13.5mm Motorized".into(),
            fov_deg: 72.0,
            fov_min_deg: Some(31.0),
            effective_range_m: 50.0,
            default_bitrate_mbps: 4.5,
            poe_watts: 12,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "5MP MOT".into(),
        },
        "cam_bullet_8mp_fixed" => CctvSpec {
            resolution_mp: 8,
            lens_kind: Some(LensKind::Fixed),
            focal_length_mm: "3.6mm Fixed".into(),
            fov_deg: 88.0,
            fov_min_deg: None,
            effective_range_m: 35.0,
            default_bitrate_mbps: 6.0,
            poe_watts: 10,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "8MP FIX".into(),
        },
        "cam_bullet_8mp_motorized" => CctvSpec {
            resolution_mp: 8,
            lens_kind: Some(LensKind::Motorized),
            focal_length_mm: "2.7–13.5mm Motorized".into(),
            fov_deg: 74.0,
            fov_min_deg: Some(32.0),
            effective_range_m: 60.0,
            default_bitrate_mbps: 6.5,
            poe_watts: 14,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "8MP MOT".into(),
        },
        "cam_ptz" => CctvSpec {
            resolution_mp: 8,
            lens_kind: Some(LensKind::Motorized),
            focal_length_mm: "4.8–120mm 25x PTZ".into(),
            fov_deg: 58.0,
            fov_min_deg: Some(3.0),
            effective_range_m: 120.0,
            default_bitrate_mbps: 6.5,
            poe_watts: 25,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "PTZ 25x".into(),
        },
        "cam_fisheye" => CctvSpec {
            resolution_mp: 8,
            lens_kind: Some(LensKind::Fixed),
            focal_length_mm: "1.6mm 360°".into(),
            fov_deg: 360.0,
            fov_min_deg: None,
            effective_range_m: 12.0,
            default_bitrate_mbps: 6.0,
            poe_watts: 12,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "360°".into(),
        },
        "cam_turret" => CctvSpec {
            resolution_mp: 5,
            lens_kind: Some(LensKind::Fixed),
            focal_length_mm: "2.8mm Fixed".into(),
            fov_deg: 98.0,
            fov_min_deg: None,
            effective_range_m: 25.0,
            default_bitrate_mbps: 4.0,
            poe_watts: 8,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "5MP FIX".into(),
        },
        "cam_lpr" => CctvSpec {
            resolution_mp: 8,
            lens_kind: Some(LensKind::Motorized),
            focal_length_mm: "8–32mm ANPR".into(),
            fov_deg: 42.0,
            fov_min_deg: Some(14.0),
            effective_range_m: 45.0,
            default_bitrate_mbps: 6.5,
            poe_watts: 18,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "LPR MOT".into(),
        },
        "cam_box" => CctvSpec {
            resolution_mp: 5,
            lens_kind: Some(LensKind::Motorized),
            focal_length_mm: "CS-Mount Varifocal".into(),
            fov_deg: 70.0,
            fov_min_deg: Some(25.0),
            effective_range_m: 30.0,
            default_bitrate_mbps: 4.5,
            poe_watts: 10,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "BOX".into(),
        },
        "cam_wireless" => CctvSpec {
            resolution_mp: 5,
            lens_kind: Some(LensKind::Fixed),
            focal_length_mm: "2.8mm Wi-Fi".into(),
            fov_deg: 95.0,
            fov_min_deg: None,
            effective_range_m: 15.0,
            default_bitrate_mbps: 3.5,
            poe_watts: 8,
            nvr_channels: None,
            nvr_hdd_bays: None,
            badge: "Wi-Fi".into(),
        },
        "nvr_32ch" => CctvSpec {
            resolution_mp: 0,
            lens_kind: None,
            focal_length_mm: String::new(),
            fov_deg: 0.0,
            fov_min_deg: None,
            effective_range_m: 0.0,
            default_bitrate_mbps: 256.0,
            poe_watts: 80,
            nvr_channels: Some(32),
            nvr_hdd_bays: Some(4),
            badge: "32CH / 4-Bay".into(),
        },
        "nvr_64ch" => CctvSpec {
            resolution_mp: 0,
            lens_kind: None,
            focal_length_mm: String::new(),
            fov_deg: 0.0,
            fov_min_deg: None,
            effective_range_m: 0.0,
            default_bitrate_mbps: 384.0,
            poe_watts: 120,
            nvr_channels: Some(64),
            nvr_hdd_bays: Some(8),
            badge: "64CH / 8-Bay".into(),
        },
        _ => return None,
    };
    Some(spec)
}

pub fn search_stencils(query: &str, category: Option<StencilCategory>) -> Vec<&'static StencilDef> {
    let q = query.trim().to_lowercase();
    builtin_stencils()
        .iter()
        .filter(|s| category.is_none_or(|cat| s.category == cat))
        .filter(|s| {
            if q.is_empty() {
                return true;
            }
            s.name_en.to_lowercase().contains(&q)
                || s.name_fa.contains(query.trim())
                || s.keywords.iter().any(|k| k.to_lowercase().contains(&q))
        })
        .collect()
}

/// Managed & PoE Rackmount Switches (ref: Cisco Catalyst 1000/2960, FS S3400, SonicWall, Lysora):
/// 1. Authentic 19" 1U front-panel aspect ratio with rack ears & mounting screws
/// 2. Left status LED column (SYS/PWR/PoE/STAT) + dedicated RJ45 Console port
/// 3. Sequential single-row for 8/16-port; authentic 2-row odd-top / even-bottom grouped in blocks of 12 for 24/48-port
/// 4. Dedicated SFP/SFP+ uplink cages on the right end
fn make_switch(
    id: &str,
    name_en: &str,
    name_fa: &str,
    port_count: u16,
    poe: bool,
    watts: u16,
) -> StencilDef {
    let kind = if poe {
        PortKind::Rj45Poe
    } else {
        PortKind::Rj45
    };
    let two_row = port_count >= 24;
    let sfp_count: u16 = if port_count >= 24 { 4 } else { 2 };
    let default_size = match port_count {
        8 => Size::new(260.0, 44.0),
        16 => Size::new(340.0, 46.0),
        24 => Size::new(400.0, 54.0),
        _ => Size::new(560.0, 58.0),
    };

    let mut prims = vec![
        // Rack ears left & right
        VectorPrimitive::Rect {
            nx: 0.0,
            ny: 0.08,
            nw: 0.035,
            nh: 0.84,
            radius: 1.5,
            fill_token: Some("surface_alt".into()),
            stroke_token: Some("muted".into()),
            min_zoom: 0.0,
        },
        VectorPrimitive::Rect {
            nx: 0.965,
            ny: 0.08,
            nw: 0.035,
            nh: 0.84,
            radius: 1.5,
            fill_token: Some("surface_alt".into()),
            stroke_token: Some("muted".into()),
            min_zoom: 0.0,
        },
        VectorPrimitive::RackScrew {
            ncx: 0.018,
            ncy: 0.25,
            min_zoom: 0.55,
        },
        VectorPrimitive::RackScrew {
            ncx: 0.018,
            ncy: 0.75,
            min_zoom: 0.55,
        },
        VectorPrimitive::RackScrew {
            ncx: 0.982,
            ncy: 0.25,
            min_zoom: 0.55,
        },
        VectorPrimitive::RackScrew {
            ncx: 0.982,
            ncy: 0.75,
            min_zoom: 0.55,
        },
        // Main 1U chassis faceplate
        VectorPrimitive::Rect {
            nx: 0.035,
            ny: 0.0,
            nw: 0.93,
            nh: 1.0,
            radius: 3.0,
            fill_token: Some("surface".into()),
            stroke_token: Some(if poe { "cyan" } else { "accent" }.into()),
            min_zoom: 0.0,
        },
        // Status LED strip (left)
        VectorPrimitive::LedDot {
            ncx: 0.06,
            ncy: 0.28,
            min_zoom: 0.45,
        },
        VectorPrimitive::LedDot {
            ncx: 0.06,
            ncy: 0.50,
            min_zoom: 0.45,
        },
        VectorPrimitive::LedDot {
            ncx: 0.06,
            ncy: 0.72,
            min_zoom: 0.45,
        },
        // Console port bezel
        VectorPrimitive::Rect {
            nx: 0.08,
            ny: 0.34,
            nw: 0.032,
            nh: 0.32,
            radius: 1.0,
            fill_token: Some("surface_alt".into()),
            stroke_token: Some("cyan".into()),
            min_zoom: 0.45,
        },
    ];

    let mut ports = vec![PortDef {
        id: "CON".into(),
        label: "CON".into(),
        nx: 0.096,
        ny: 0.50,
        direction: PortDirection::Top,
        kind: PortKind::Serial,
    }];

    // Port block region: nx in [0.135 .. 0.805]
    let region_x = 0.135_f32;
    let region_w = if port_count >= 24 { 0.675 } else { 0.695 };

    if !two_row {
        // 8-port or 16-port: sequential left-to-right in groups of 8
        let groups = (port_count / 8).max(1);
        let gap = 0.025_f32;
        let group_w = (region_w - gap * (groups - 1) as f32) / groups as f32;
        for g in 0..groups {
            let gx = region_x + g as f32 * (group_w + gap);
            prims.push(VectorPrimitive::PortRow {
                nx: gx,
                ny: 0.30,
                nw: group_w,
                nh: 0.42,
                count: 8,
                kind,
                min_zoom: 0.35,
            });
            for i in 0..8u16 {
                let pnum = g * 8 + i + 1;
                let nx = gx + (i as f32 + 0.5) / 8.0 * group_w;
                ports.push(PortDef {
                    id: format!("Gi1/0/{pnum}"),
                    label: format!("{pnum}"),
                    nx,
                    ny: 0.52,
                    direction: PortDirection::Bottom,
                    kind,
                });
            }
        }
    } else {
        // 24-port (2 groups of 12) or 48-port (4 groups of 12): odd ports TOP row, even ports BOTTOM row
        let groups = (port_count / 12).max(2);
        let gap = 0.018_f32;
        let group_w = (region_w - gap * (groups - 1) as f32) / groups as f32;
        let cols_per_group = 6u16; // 6 columns x 2 rows = 12 ports per group
        for g in 0..groups {
            let gx = region_x + g as f32 * (group_w + gap);
            // Group bezel backdrop
            prims.push(VectorPrimitive::Rect {
                nx: gx - 0.004,
                ny: 0.12,
                nw: group_w + 0.008,
                nh: 0.76,
                radius: 2.0,
                fill_token: Some("surface_alt".into()),
                stroke_token: None,
                min_zoom: 0.4,
            });
            prims.push(VectorPrimitive::PortRow {
                nx: gx,
                ny: 0.16,
                nw: group_w,
                nh: 0.28,
                count: cols_per_group,
                kind,
                min_zoom: 0.35,
            });
            prims.push(VectorPrimitive::PortRow {
                nx: gx,
                ny: 0.56,
                nw: group_w,
                nh: 0.28,
                count: cols_per_group,
                kind,
                min_zoom: 0.35,
            });
            for c in 0..cols_per_group {
                let odd_num = g * 12 + c * 2 + 1;
                let even_num = odd_num + 1;
                let nx = gx + (c as f32 + 0.5) / cols_per_group as f32 * group_w;
                ports.push(PortDef {
                    id: format!("Gi1/0/{odd_num}"),
                    label: format!("{odd_num}"),
                    nx,
                    ny: 0.30,
                    direction: PortDirection::Top,
                    kind,
                });
                ports.push(PortDef {
                    id: format!("Gi1/0/{even_num}"),
                    label: format!("{even_num}"),
                    nx,
                    ny: 0.70,
                    direction: PortDirection::Bottom,
                    kind,
                });
            }
        }
    }

    // SFP / SFP+ uplink cages on the right end
    let sfp_x = 0.83_f32;
    let sfp_w = 0.12_f32;
    prims.push(VectorPrimitive::PortRow {
        nx: sfp_x,
        ny: 0.28,
        nw: sfp_w,
        nh: 0.44,
        count: sfp_count,
        kind: PortKind::Sfp,
        min_zoom: 0.35,
    });
    for i in 0..sfp_count {
        let nx = sfp_x + (i as f32 + 0.5) / sfp_count as f32 * sfp_w;
        ports.push(PortDef {
            id: format!("SFP{}", i + 1),
            label: format!("SFP{}", i + 1),
            nx,
            ny: 0.50,
            direction: PortDirection::Right,
            kind: PortKind::Sfp,
        });
    }

    StencilDef {
        id: id.into(),
        name_en: name_en.into(),
        name_fa: name_fa.into(),
        category: StencilCategory::ActiveNetwork,
        keywords: vec![
            "switch".into(),
            "سوئیچ".into(),
            "شبکه".into(),
            format!("{port_count}"),
            if poe { "poe".into() } else { "l2".into() },
        ],
        default_size,
        rack_units: Some(1),
        default_watts: Some(watts),
        supports_fov: false,
        cctv_spec: None,
        primitives: prims,
        ports,
    }
}

fn make_rack(id: &str, u: u8, wall: bool) -> StencilDef {
    let h = 36.0 + (u as f32) * 20.0;
    StencilDef {
        id: id.into(),
        name_en: format!("19\" Rack {u}U ({})", if wall { "Wall" } else { "Floor" }),
        name_fa: format!(
            "رک ۱۹ اینچ {u}U ({})",
            if wall {
                "دیواری"
            } else {
                "ایستاده"
            }
        ),
        category: StencilCategory::RackInfrastructure,
        keywords: vec![
            "rack".into(),
            "رک".into(),
            format!("{u}u"),
            "cabinet".into(),
        ],
        default_size: Size::new(240.0, h.min(640.0)),
        rack_units: Some(u),
        default_watts: Some(0),
        supports_fov: false,
        cctv_spec: None,
        primitives: {
            let mut p = vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 6.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.06,
                    ny1: 0.06,
                    nx2: 0.06,
                    ny2: 0.97,
                    stroke_token: "muted".into(),
                    width: 1.4,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.94,
                    ny1: 0.06,
                    nx2: 0.94,
                    ny2: 0.97,
                    stroke_token: "muted".into(),
                    width: 1.4,
                    min_zoom: 0.35,
                },
            ];
            let shown_u = (u.min(14)) as usize;
            for i in 1..shown_u {
                let ny = 0.08 + (i as f32 / shown_u as f32) * 0.87;
                p.push(VectorPrimitive::Line {
                    nx1: 0.06,
                    ny1: ny,
                    nx2: 0.94,
                    ny2: ny,
                    stroke_token: "muted".into(),
                    width: 0.6,
                    min_zoom: 0.55,
                });
            }
            p
        },
        ports: vec![
            PortDef {
                id: "uplink_top".into(),
                label: "Top".into(),
                nx: 0.5,
                ny: 0.0,
                direction: PortDirection::Top,
                kind: PortKind::Fiber,
            },
            PortDef {
                id: "power_in".into(),
                label: "PWR".into(),
                nx: 0.5,
                ny: 1.0,
                direction: PortDirection::Bottom,
                kind: PortKind::Power,
            },
        ],
    }
}

fn make_camera(id: &str, name_en: &str, name_fa: &str, _is_dome: bool) -> StencilDef {
    let (default_size, default_watts, prims) = match id {
        // Bullet Camera (ref: A2Z Security, FieldMarkup, ArcSite CAD):
        // 1. Elongated cylindrical horizontal housing
        // 2. Overhanging top sun-shield / rain visor
        // 3. Rear wall-mount backplate + articulated arm
        // 4. Front-mounted varifocal lens at the right tip + status LED
        "cam_bullet_5mp_fixed" | "cam_bullet_8mp_fixed" => {
            let is_8mp = id == "cam_bullet_8mp_fixed";
            let stroke = if is_8mp { "violet" } else { "cyan" };
            let mut prims = vec![
                // Wall-mount backplate & articulated arm
                VectorPrimitive::Rect {
                    nx: 0.03,
                    ny: 0.22,
                    nw: 0.09,
                    nh: 0.56,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.12,
                    ny1: 0.50,
                    nx2: 0.24,
                    ny2: 0.50,
                    stroke_token: "muted".into(),
                    width: 2.4,
                    min_zoom: 0.0,
                },
                // Compact cylindrical fixed-lens bullet body
                VectorPrimitive::Rect {
                    nx: 0.24,
                    ny: 0.24,
                    nw: 0.56,
                    nh: 0.52,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some(stroke.into()),
                    min_zoom: 0.0,
                },
                // Overhanging top sun-shield visor
                VectorPrimitive::Rect {
                    nx: 0.21,
                    ny: 0.12,
                    nw: 0.70,
                    nh: 0.13,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some(stroke.into()),
                    min_zoom: 0.0,
                },
                // Fixed front lens bezel
                VectorPrimitive::CameraLens {
                    ncx: 0.84,
                    ncy: 0.50,
                    nr: 0.23,
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.34,
                    ncy: 0.38,
                    min_zoom: 0.55,
                },
            ];
            if is_8mp {
                // 4K / 8MP rear accent stripe
                prims.push(VectorPrimitive::Line {
                    nx1: 0.30,
                    ny1: 0.66,
                    nx2: 0.68,
                    ny2: 0.66,
                    stroke_token: "violet".into(),
                    width: 2.0,
                    min_zoom: 0.35,
                });
            }
            (
                Size::new(96.0, 48.0),
                Some(if is_8mp { 10 } else { 8 }),
                prims,
            )
        }

        // Motorized Varifocal Bullet Camera (5MP / 8MP):
        // Distinct elongated housing + stepped motorized zoom barrel + dual gear-ring collar lines
        "cam_bullet_5mp_motorized" | "cam_bullet_8mp_motorized" => {
            let is_8mp = id == "cam_bullet_8mp_motorized";
            let stroke = if is_8mp { "violet" } else { "cyan" };
            let mut prims = vec![
                // Heavy wall-mount backplate & arm
                VectorPrimitive::Rect {
                    nx: 0.02,
                    ny: 0.20,
                    nw: 0.08,
                    nh: 0.60,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.10,
                    ny1: 0.50,
                    nx2: 0.20,
                    ny2: 0.50,
                    stroke_token: "muted".into(),
                    width: 2.6,
                    min_zoom: 0.0,
                },
                // Main elongated bullet body
                VectorPrimitive::Rect {
                    nx: 0.20,
                    ny: 0.22,
                    nw: 0.48,
                    nh: 0.56,
                    radius: 5.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some(stroke.into()),
                    min_zoom: 0.0,
                },
                // Stepped motorized zoom barrel extension
                VectorPrimitive::Rect {
                    nx: 0.68,
                    ny: 0.27,
                    nw: 0.16,
                    nh: 0.46,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some(stroke.into()),
                    min_zoom: 0.0,
                },
                // Motorized focus/zoom collar rings (visual distinction vs Fixed lens)
                VectorPrimitive::Line {
                    nx1: 0.72,
                    ny1: 0.27,
                    nx2: 0.72,
                    ny2: 0.73,
                    stroke_token: "accent".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.78,
                    ny1: 0.27,
                    nx2: 0.78,
                    ny2: 0.73,
                    stroke_token: "accent".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                // Extended overhanging sun-shield visor
                VectorPrimitive::Rect {
                    nx: 0.18,
                    ny: 0.09,
                    nw: 0.76,
                    nh: 0.12,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some(stroke.into()),
                    min_zoom: 0.0,
                },
                // Large varifocal front optic
                VectorPrimitive::CameraLens {
                    ncx: 0.88,
                    ncy: 0.50,
                    nr: 0.25,
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.30,
                    ncy: 0.36,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.38,
                    ncy: 0.36,
                    min_zoom: 0.45,
                },
            ];
            if is_8mp {
                // 4K / 8MP motorized twin accent rails
                prims.push(VectorPrimitive::Line {
                    nx1: 0.26,
                    ny1: 0.68,
                    nx2: 0.62,
                    ny2: 0.68,
                    stroke_token: "violet".into(),
                    width: 2.2,
                    min_zoom: 0.3,
                });
            }
            (
                Size::new(108.0, 50.0),
                Some(if is_8mp { 14 } else { 12 }),
                prims,
            )
        }

        // Box / Cube Camera (ref: A2Z Security, SourceSecurity C/CS-mount, ArcSite):
        // 1. Sharp-cornered rectangular chassis housing
        // 2. Stepped protruding C/CS-mount lens barrel on the front
        // 3. Bottom pedestal stem + flat mounting base plate
        // 4. Side ventilation/status markings
        "cam_box" => (
            Size::new(92.0, 56.0),
            Some(10),
            vec![
                // Rectangular box chassis
                VectorPrimitive::Rect {
                    nx: 0.08,
                    ny: 0.14,
                    nw: 0.54,
                    nh: 0.54,
                    radius: 2.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                // Stepped C/CS-mount lens barrel
                VectorPrimitive::Rect {
                    nx: 0.62,
                    ny: 0.22,
                    nw: 0.17,
                    nh: 0.38,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.79,
                    ny: 0.28,
                    nw: 0.10,
                    nh: 0.26,
                    radius: 1.5,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                // Bottom tripod/pedestal mount
                VectorPrimitive::Rect {
                    nx: 0.28,
                    ny: 0.68,
                    nw: 0.14,
                    nh: 0.15,
                    radius: 1.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.16,
                    ny: 0.83,
                    nw: 0.38,
                    nh: 0.11,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                // Front lens glass
                VectorPrimitive::CameraLens {
                    ncx: 0.90,
                    ncy: 0.41,
                    nr: 0.16,
                    min_zoom: 0.0,
                },
                // Side vent slots (LOD)
                VectorPrimitive::Line {
                    nx1: 0.18,
                    ny1: 0.30,
                    nx2: 0.48,
                    ny2: 0.30,
                    stroke_token: "muted".into(),
                    width: 1.2,
                    min_zoom: 0.55,
                },
                VectorPrimitive::Line {
                    nx1: 0.18,
                    ny1: 0.42,
                    nx2: 0.48,
                    ny2: 0.42,
                    stroke_token: "muted".into(),
                    width: 1.2,
                    min_zoom: 0.55,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.20,
                    ncy: 0.55,
                    min_zoom: 0.55,
                },
            ],
        ),

        // LPR / ANPR License Plate Camera (ref: ENS Security, Milesight, i-PRO ANPR):
        // 1. Heavy cast-aluminum extended bullet body with protective top hood
        // 2. High-power 4-LED IR illuminator array flanking the telephoto lens
        // 3. Distinct amber/warning LPR accent stripe & plate-capture badge bar
        // 4. Sturdy rear 3-axis wall bracket
        "cam_lpr" => (
            Size::new(108.0, 56.0),
            Some(18),
            vec![
                // Heavy rear wall bracket
                VectorPrimitive::Rect {
                    nx: 0.02,
                    ny: 0.22,
                    nw: 0.09,
                    nh: 0.56,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("warning".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.11,
                    ny1: 0.50,
                    nx2: 0.19,
                    ny2: 0.50,
                    stroke_token: "warning".into(),
                    width: 2.6,
                    min_zoom: 0.0,
                },
                // Main heavy ANPR housing
                VectorPrimitive::Rect {
                    nx: 0.19,
                    ny: 0.18,
                    nw: 0.65,
                    nh: 0.64,
                    radius: 5.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("warning".into()),
                    min_zoom: 0.0,
                },
                // Protective top sun/rain hood
                VectorPrimitive::Rect {
                    nx: 0.16,
                    ny: 0.08,
                    nw: 0.74,
                    nh: 0.11,
                    radius: 2.5,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("warning".into()),
                    min_zoom: 0.0,
                },
                // Distinct LPR accent stripe / plate badge
                VectorPrimitive::Rect {
                    nx: 0.25,
                    ny: 0.36,
                    nw: 0.34,
                    nh: 0.28,
                    radius: 2.0,
                    fill_token: Some("warning".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                // Telephoto front lens
                VectorPrimitive::CameraLens {
                    ncx: 0.84,
                    ncy: 0.50,
                    nr: 0.21,
                    min_zoom: 0.0,
                },
                // Prominent 4-LED IR illuminator array around lens
                VectorPrimitive::Circle {
                    ncx: 0.72,
                    ncy: 0.29,
                    nr: 0.06,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.72,
                    ncy: 0.71,
                    nr: 0.06,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.93,
                    ncy: 0.29,
                    nr: 0.06,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.93,
                    ncy: 0.71,
                    nr: 0.06,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
            ],
        ),

        // Dome Camera (ref: Avigilon, TrueHomeProtection, FieldMarkup):
        // 1. Wide ceiling-mount base flange across the top
        // 2. Stepped protective collar ring
        // 3. Tinted half-sphere vandal-resistant bubble
        // 4. Enclosed directional lens visible inside bubble + specular highlight
        "cam_dome_5mp" | "cam_dome_8mp" => {
            let is_8mp = id == "cam_dome_8mp";
            let stroke = if is_8mp { "violet" } else { "cyan" };
            let mut prims = vec![
                // Ceiling-mount flange
                VectorPrimitive::Rect {
                    nx: 0.06,
                    ny: 0.08,
                    nw: 0.88,
                    nh: 0.16,
                    radius: 4.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some(stroke.into()),
                    min_zoom: 0.0,
                },
                // Protective IK10 collar
                VectorPrimitive::Rect {
                    nx: 0.15,
                    ny: 0.24,
                    nw: 0.70,
                    nh: 0.11,
                    radius: 2.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                // Tinted glass bubble
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.56,
                    nr: 0.34,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some(stroke.into()),
                    min_zoom: 0.0,
                },
                // Inner enclosed lens
                VectorPrimitive::CameraLens {
                    ncx: 0.55,
                    ncy: 0.60,
                    nr: if is_8mp { 0.18 } else { 0.16 },
                    min_zoom: 0.0,
                },
                // Specular highlight bar on bubble (LOD)
                VectorPrimitive::Line {
                    nx1: 0.28,
                    ny1: 0.44,
                    nx2: 0.38,
                    ny2: 0.38,
                    stroke_token: stroke.into(),
                    width: 1.5,
                    min_zoom: 0.5,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.78,
                    ncy: 0.16,
                    min_zoom: 0.55,
                },
            ];
            if is_8mp {
                // 4K / 8MP secondary status LED & inner optical ring
                prims.push(VectorPrimitive::LedDot {
                    ncx: 0.68,
                    ncy: 0.16,
                    min_zoom: 0.55,
                });
            }
            (
                Size::new(72.0, 66.0),
                Some(if is_8mp { 9 } else { 7 }),
                prims,
            )
        }

        // Fisheye 360° Camera (ref: CCTV Camera World, ENS Security, FieldMarkup 360°):
        // 1. Low-profile flat circular ceiling disc (violet ring accent)
        // 2. Recessed inner concentric optic bezel
        // 3. Prominent bulging central 360° wide-angle lens
        // 4. 8 radial orientation tick marks around perimeter (360° panoramic cue)
        "cam_fisheye" => (
            Size::new(72.0, 72.0),
            Some(12),
            vec![
                // Outer flat circular ceiling disc
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.46,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                // Inner bezel ring
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.33,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                // Bulging central 360 lens
                VectorPrimitive::CameraLens {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.21,
                    min_zoom: 0.0,
                },
                // 4 cardinal + 4 diagonal 360° marks
                VectorPrimitive::Line {
                    nx1: 0.50,
                    ny1: 0.06,
                    nx2: 0.50,
                    ny2: 0.15,
                    stroke_token: "violet".into(),
                    width: 1.8,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.50,
                    ny1: 0.85,
                    nx2: 0.50,
                    ny2: 0.94,
                    stroke_token: "violet".into(),
                    width: 1.8,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.06,
                    ny1: 0.50,
                    nx2: 0.15,
                    ny2: 0.50,
                    stroke_token: "violet".into(),
                    width: 1.8,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.85,
                    ny1: 0.50,
                    nx2: 0.94,
                    ny2: 0.50,
                    stroke_token: "violet".into(),
                    width: 1.8,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.19,
                    ny1: 0.19,
                    nx2: 0.25,
                    ny2: 0.25,
                    stroke_token: "cyan".into(),
                    width: 1.4,
                    min_zoom: 0.55,
                },
                VectorPrimitive::Line {
                    nx1: 0.81,
                    ny1: 0.19,
                    nx2: 0.75,
                    ny2: 0.25,
                    stroke_token: "cyan".into(),
                    width: 1.4,
                    min_zoom: 0.55,
                },
                VectorPrimitive::Line {
                    nx1: 0.19,
                    ny1: 0.81,
                    nx2: 0.25,
                    ny2: 0.75,
                    stroke_token: "cyan".into(),
                    width: 1.4,
                    min_zoom: 0.55,
                },
                VectorPrimitive::Line {
                    nx1: 0.81,
                    ny1: 0.81,
                    nx2: 0.75,
                    ny2: 0.75,
                    stroke_token: "cyan".into(),
                    width: 1.4,
                    min_zoom: 0.55,
                },
            ],
        ),

        // Turret / Eyeball Camera (ref: Avigilon, GSGI Corp, A2Z Security):
        // 1. Thick circular socket ring base (open, no glass dome cover)
        // 2. Offset ball-and-socket eyeball sphere seated inside the collar
        // 3. Flat-face exposed lens + dedicated IR LED ring around lens
        "cam_turret" => (
            Size::new(70.0, 68.0),
            Some(10),
            vec![
                // Outer mounting ring collar
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.45,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                // Seated ball-and-socket eyeball
                VectorPrimitive::Circle {
                    ncx: 0.53,
                    ncy: 0.50,
                    nr: 0.31,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                // Exposed eyeball lens
                VectorPrimitive::CameraLens {
                    ncx: 0.58,
                    ncy: 0.50,
                    nr: 0.15,
                    min_zoom: 0.0,
                },
                // Small IR LED ring around eyeball lens
                VectorPrimitive::Circle {
                    ncx: 0.58,
                    ncy: 0.27,
                    nr: 0.045,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.45,
                },
                VectorPrimitive::Circle {
                    ncx: 0.58,
                    ncy: 0.73,
                    nr: 0.045,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.45,
                },
                VectorPrimitive::Circle {
                    ncx: 0.35,
                    ncy: 0.50,
                    nr: 0.045,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.20,
                    ncy: 0.24,
                    min_zoom: 0.55,
                },
            ],
        ),

        // PTZ Speed Dome Camera (ref: Honeywell HDZ PTZ, EnviroCams, B&H PTZ mounts):
        // 1. Visibly larger overall footprint than fixed cameras (84x98)
        // 2. Wall-mount backplate + gooseneck/yoke arm + pendant drop stem
        // 3. Tall cylindrical pan-tilt motor housing above a spherical speed-dome head
        // 4. Magenta PTZ accent ring + directional pan/tilt indicator ticks
        "cam_ptz" => (
            Size::new(84.0, 98.0),
            Some(28),
            vec![
                // Wall backplate
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.06,
                    nw: 0.12,
                    nh: 0.28,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                // Gooseneck / yoke arm
                VectorPrimitive::Rect {
                    nx: 0.16,
                    ny: 0.13,
                    nw: 0.44,
                    nh: 0.10,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                // Pendant stem
                VectorPrimitive::Rect {
                    nx: 0.48,
                    ny: 0.22,
                    nw: 0.14,
                    nh: 0.13,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                // Tall pan-tilt motor upper housing
                VectorPrimitive::Rect {
                    nx: 0.26,
                    ny: 0.34,
                    nw: 0.58,
                    nh: 0.25,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("magenta".into()),
                    min_zoom: 0.0,
                },
                // Large spherical speed-dome head
                VectorPrimitive::Circle {
                    ncx: 0.55,
                    ncy: 0.70,
                    nr: 0.28,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("magenta".into()),
                    min_zoom: 0.0,
                },
                // Pan-tilt optical zoom lens
                VectorPrimitive::CameraLens {
                    ncx: 0.61,
                    ncy: 0.72,
                    nr: 0.14,
                    min_zoom: 0.0,
                },
                // Pan/tilt motion indicator ticks (LOD)
                VectorPrimitive::Line {
                    nx1: 0.16,
                    ny1: 0.70,
                    nx2: 0.24,
                    ny2: 0.70,
                    stroke_token: "cyan".into(),
                    width: 1.8,
                    min_zoom: 0.45,
                },
                VectorPrimitive::Line {
                    nx1: 0.86,
                    ny1: 0.70,
                    nx2: 0.94,
                    ny2: 0.70,
                    stroke_token: "cyan".into(),
                    width: 1.8,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.36,
                    ncy: 0.45,
                    min_zoom: 0.55,
                },
            ],
        ),

        // Fallback for any custom camera stencil
        _ => (
            Size::new(76.0, 48.0),
            Some(12),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.10,
                    ny: 0.20,
                    nw: 0.72,
                    nh: 0.60,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::CameraLens {
                    ncx: 0.82,
                    ncy: 0.50,
                    nr: 0.20,
                    min_zoom: 0.0,
                },
            ],
        ),
    };

    StencilDef {
        id: id.into(),
        name_en: name_en.into(),
        name_fa: name_fa.into(),
        category: StencilCategory::CctvSecurity,
        keywords: {
            let mut kw = vec![
                "cctv".into(),
                "camera".into(),
                "دوربین".into(),
                "مداربسته".into(),
                id.into(),
            ];
            if id.contains("dome") {
                kw.extend(["dome".into(), "دام".into(), "سقفی".into()]);
            }
            if id.contains("bullet") {
                kw.extend(["bullet".into(), "بولت".into(), "محوطه".into()]);
            }
            if id.contains("5mp") {
                kw.extend(["5mp".into(), "5".into(), "۵".into()]);
            }
            if id.contains("8mp") {
                kw.extend(["8mp".into(), "4k".into(), "8".into(), "۸".into()]);
            }
            if id.contains("fixed") {
                kw.extend(["fixed".into(), "ثابت".into(), "لنز ثابت".into()]);
            }
            if id.contains("motorized") {
                kw.extend([
                    "motorized".into(),
                    "varifocal".into(),
                    "zoom".into(),
                    "موتورایز".into(),
                    "لنز موتورایز".into(),
                    "وریفوکال".into(),
                ]);
            }
            kw
        },
        default_size,
        rack_units: None,
        default_watts,
        supports_fov: true,
        cctv_spec: cctv_spec_for_id(id),
        primitives: prims,
        ports: vec![
            PortDef {
                id: "eth_poe".into(),
                label: "PoE".into(),
                nx: 0.0,
                ny: 0.5,
                direction: PortDirection::Left,
                kind: PortKind::Rj45Poe,
            },
            PortDef {
                id: "pwr".into(),
                label: "12V".into(),
                nx: 0.5,
                ny: 1.0,
                direction: PortDirection::Bottom,
                kind: PortKind::Power,
            },
        ],
    }
}

#[allow(clippy::too_many_arguments)]
fn make_custom_device(
    id: &str,
    name_en: &str,
    name_fa: &str,
    category: StencilCategory,
    keywords: &[&str],
    w: f32,
    h: f32,
    rack_u: Option<u8>,
    watts: Option<u16>,
    primitives: Vec<VectorPrimitive>,
    ports: Vec<PortDef>,
) -> StencilDef {
    StencilDef {
        id: id.into(),
        name_en: name_en.into(),
        name_fa: name_fa.into(),
        category,
        keywords: keywords.iter().map(|s| (*s).into()).collect(),
        default_size: Size::new(w, h),
        rack_units: rack_u,
        default_watts: watts,
        supports_fov: false,
        cctv_spec: cctv_spec_for_id(id),
        primitives,
        ports,
    }
}

fn port(
    id: &str,
    label: &str,
    nx: f32,
    ny: f32,
    direction: PortDirection,
    kind: PortKind,
) -> PortDef {
    PortDef {
        id: id.into(),
        label: label.into(),
        nx,
        ny,
        direction,
        kind,
    }
}

/// Hardware-accurate Fiber Optic & FTTH equipment library (10 devices):
/// OLT, ONT/ONU, ODF 24P/48P, Splice Closure, FAT/NAP Box, PLC 1:8 Splitter,
/// Media Converter, 24P 10G SFP+ Fiber Core Switch, and ATB Wall Rosette.
fn build_fiber_optic_stencils() -> Vec<StencilDef> {
    let mut out = Vec::with_capacity(10);

    // 1. GPON / XGS-PON OLT (16-Port, 1U Rackmount)
    {
        let mut prims = vec![
            VectorPrimitive::Rect {
                nx: 0.0,
                ny: 0.08,
                nw: 0.035,
                nh: 0.84,
                radius: 1.5,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.965,
                ny: 0.08,
                nw: 0.035,
                nh: 0.84,
                radius: 1.5,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.018,
                ncy: 0.25,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.018,
                ncy: 0.75,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.982,
                ncy: 0.25,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.982,
                ncy: 0.75,
                min_zoom: 0.5,
            },
            VectorPrimitive::Rect {
                nx: 0.035,
                ny: 0.0,
                nw: 0.93,
                nh: 1.0,
                radius: 3.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::LedDot {
                ncx: 0.06,
                ncy: 0.28,
                min_zoom: 0.45,
            },
            VectorPrimitive::LedDot {
                ncx: 0.06,
                ncy: 0.50,
                min_zoom: 0.45,
            },
            VectorPrimitive::LedDot {
                ncx: 0.06,
                ncy: 0.72,
                min_zoom: 0.45,
            },
            VectorPrimitive::PortRow {
                nx: 0.12,
                ny: 0.16,
                nw: 0.56,
                nh: 0.28,
                count: 8,
                kind: PortKind::Fiber,
                min_zoom: 0.35,
            },
            VectorPrimitive::PortRow {
                nx: 0.12,
                ny: 0.56,
                nw: 0.56,
                nh: 0.28,
                count: 8,
                kind: PortKind::Fiber,
                min_zoom: 0.35,
            },
            VectorPrimitive::PortRow {
                nx: 0.72,
                ny: 0.28,
                nw: 0.22,
                nh: 0.44,
                count: 4,
                kind: PortKind::Sfp,
                min_zoom: 0.35,
            },
        ];
        let mut ports = vec![
            port(
                "CON",
                "CON",
                0.085,
                0.30,
                PortDirection::Top,
                PortKind::Serial,
            ),
            port(
                "MGMT",
                "MGMT",
                0.085,
                0.70,
                PortDirection::Bottom,
                PortKind::Rj45,
            ),
        ];
        for i in 0..8u16 {
            let nx = 0.12 + (i as f32 + 0.5) / 8.0 * 0.56;
            ports.push(port(
                &format!("PON{}", i * 2 + 1),
                &format!("P{}", i * 2 + 1),
                nx,
                0.30,
                PortDirection::Top,
                PortKind::Fiber,
            ));
            ports.push(port(
                &format!("PON{}", i * 2 + 2),
                &format!("P{}", i * 2 + 2),
                nx,
                0.70,
                PortDirection::Bottom,
                PortKind::Fiber,
            ));
        }
        for i in 0..4u16 {
            let nx = 0.72 + (i as f32 + 0.5) / 4.0 * 0.22;
            ports.push(port(
                &format!("UPLINK{}", i + 1),
                &format!("10G-{}", i + 1),
                nx,
                0.50,
                PortDirection::Bottom,
                PortKind::Sfp,
            ));
        }
        prims.push(VectorPrimitive::Line {
            nx1: 0.70,
            ny1: 0.12,
            nx2: 0.70,
            ny2: 0.88,
            stroke_token: "amber".into(),
            width: 1.0,
            min_zoom: 0.4,
        });
        out.push(make_custom_device(
            "fiber_olt_16",
            "GPON OLT 16-Port (1U)",
            "OLT فیبر نوری ۱۶ پورت",
            StencilCategory::FiberOptic,
            &[
                "fiber",
                "olt",
                "gpon",
                "xgs-pon",
                "ftth",
                "optical",
                "فیبر",
                "نوری",
                "ترمینال",
            ],
            400.0,
            56.0,
            Some(1),
            Some(65),
            prims,
            ports,
        ));
    }

    // 2. ONT / ONU Fiber Modem (4-Port + Wi-Fi)
    {
        let prims = vec![
            VectorPrimitive::Line {
                nx1: 0.22,
                ny1: 0.02,
                nx2: 0.22,
                ny2: 0.30,
                stroke_token: "muted".into(),
                width: 2.2,
                min_zoom: 0.0,
            },
            VectorPrimitive::Line {
                nx1: 0.78,
                ny1: 0.02,
                nx2: 0.78,
                ny2: 0.30,
                stroke_token: "muted".into(),
                width: 2.2,
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.06,
                ny: 0.28,
                nw: 0.88,
                nh: 0.64,
                radius: 8.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.12,
                ny: 0.36,
                nw: 0.76,
                nh: 0.16,
                radius: 3.0,
                fill_token: Some("surface_alt".into()),
                stroke_token: None,
                min_zoom: 0.35,
            },
            VectorPrimitive::LedDot {
                ncx: 0.18,
                ncy: 0.44,
                min_zoom: 0.45,
            },
            VectorPrimitive::LedDot {
                ncx: 0.27,
                ncy: 0.44,
                min_zoom: 0.45,
            },
            VectorPrimitive::LedDot {
                ncx: 0.36,
                ncy: 0.44,
                min_zoom: 0.45,
            },
            VectorPrimitive::PortRow {
                nx: 0.12,
                ny: 0.60,
                nw: 0.16,
                nh: 0.22,
                count: 1,
                kind: PortKind::Fiber,
                min_zoom: 0.35,
            },
            VectorPrimitive::PortRow {
                nx: 0.34,
                ny: 0.60,
                nw: 0.50,
                nh: 0.22,
                count: 4,
                kind: PortKind::Rj45,
                min_zoom: 0.35,
            },
        ];
        let ports = vec![
            port(
                "PON",
                "PON (SC/APC)",
                0.20,
                0.86,
                PortDirection::Bottom,
                PortKind::Fiber,
            ),
            port(
                "LAN1",
                "LAN1",
                0.40,
                0.86,
                PortDirection::Bottom,
                PortKind::Rj45,
            ),
            port(
                "LAN2",
                "LAN2",
                0.52,
                0.86,
                PortDirection::Bottom,
                PortKind::Rj45,
            ),
            port(
                "LAN3",
                "LAN3",
                0.65,
                0.86,
                PortDirection::Bottom,
                PortKind::Rj45,
            ),
            port(
                "LAN4",
                "LAN4",
                0.78,
                0.86,
                PortDirection::Bottom,
                PortKind::Rj45,
            ),
            port(
                "WIFI",
                "Wi-Fi",
                0.50,
                0.14,
                PortDirection::Top,
                PortKind::Wireless,
            ),
            port(
                "PWR",
                "12V DC",
                0.94,
                0.60,
                PortDirection::Right,
                PortKind::Power,
            ),
        ];
        out.push(make_custom_device(
            "fiber_ont_4p",
            "Fiber ONT / ONU Modem",
            "مودم فیبر نوری ONT",
            StencilCategory::FiberOptic,
            &[
                "fiber", "ont", "onu", "ftth", "gpon", "modem", "فیبر", "مودم", "نوری",
            ],
            156.0,
            92.0,
            None,
            Some(12),
            prims,
            ports,
        ));
    }

    // 3. 24-Port Fiber ODF / Patch Panel (1U)
    {
        let mut prims = vec![
            VectorPrimitive::Rect {
                nx: 0.0,
                ny: 0.06,
                nw: 0.032,
                nh: 0.88,
                radius: 1.5,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.968,
                ny: 0.06,
                nw: 0.032,
                nh: 0.88,
                radius: 1.5,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.016,
                ncy: 0.50,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.984,
                ncy: 0.50,
                min_zoom: 0.5,
            },
            VectorPrimitive::Rect {
                nx: 0.032,
                ny: 0.0,
                nw: 0.936,
                nh: 1.0,
                radius: 3.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.06,
                ny: 0.10,
                nw: 0.88,
                nh: 0.14,
                radius: 1.0,
                fill_token: Some("surface_alt".into()),
                stroke_token: None,
                min_zoom: 0.4,
            },
        ];
        let mut ports = Vec::with_capacity(24);
        for g in 0..4u16 {
            let gx = 0.065 + g as f32 * 0.222;
            prims.push(VectorPrimitive::PortRow {
                nx: gx,
                ny: 0.34,
                nw: 0.205,
                nh: 0.48,
                count: 6,
                kind: PortKind::Fiber,
                min_zoom: 0.35,
            });
            for i in 0..6u16 {
                let num = g * 6 + i + 1;
                let nx = gx + (i as f32 + 0.5) / 6.0 * 0.205;
                ports.push(port(
                    &format!("ODF{num}"),
                    &format!("{num}"),
                    nx,
                    0.58,
                    PortDirection::Bottom,
                    PortKind::Fiber,
                ));
            }
        }
        out.push(make_custom_device(
            "fiber_odf_24",
            "24-Port Fiber ODF (1U)",
            "پچ پنل فیبر نوری ۲۴ پورت (ODF)",
            StencilCategory::FiberOptic,
            &[
                "fiber",
                "odf",
                "patch",
                "panel",
                "lc",
                "sc",
                "rack",
                "فیبر",
                "پچ پنل",
            ],
            380.0,
            48.0,
            Some(1),
            Some(0),
            prims,
            ports,
        ));
    }

    // 4. 48-Port Fiber ODF / Patch Panel (2U)
    {
        let mut prims = vec![
            VectorPrimitive::Rect {
                nx: 0.0,
                ny: 0.05,
                nw: 0.032,
                nh: 0.90,
                radius: 1.5,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.968,
                ny: 0.05,
                nw: 0.032,
                nh: 0.90,
                radius: 1.5,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.016,
                ncy: 0.22,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.016,
                ncy: 0.78,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.984,
                ncy: 0.22,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.984,
                ncy: 0.78,
                min_zoom: 0.5,
            },
            VectorPrimitive::Rect {
                nx: 0.032,
                ny: 0.0,
                nw: 0.936,
                nh: 1.0,
                radius: 3.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
        ];
        let mut ports = Vec::with_capacity(24);
        for row in 0..2u16 {
            let ny = if row == 0 { 0.16 } else { 0.56 };
            let port_ny = if row == 0 { 0.30 } else { 0.70 };
            let dir = if row == 0 {
                PortDirection::Top
            } else {
                PortDirection::Bottom
            };
            for g in 0..2u16 {
                let gx = 0.065 + g as f32 * 0.455;
                prims.push(VectorPrimitive::PortRow {
                    nx: gx,
                    ny,
                    nw: 0.42,
                    nh: 0.28,
                    count: 6,
                    kind: PortKind::Fiber,
                    min_zoom: 0.35,
                });
                for i in 0..6u16 {
                    let pair = row * 12 + g * 6 + i + 1;
                    let nx = gx + (i as f32 + 0.5) / 6.0 * 0.42;
                    ports.push(port(
                        &format!("ODF{pair}"),
                        &format!("D{pair}"),
                        nx,
                        port_ny,
                        dir,
                        PortKind::Fiber,
                    ));
                }
            }
        }
        out.push(make_custom_device(
            "fiber_odf_48",
            "48-Port Fiber ODF (2U)",
            "پچ پنل فیبر نوری ۴۸ پورت (ODF)",
            StencilCategory::FiberOptic,
            &[
                "fiber",
                "odf",
                "48",
                "patch",
                "panel",
                "duplex",
                "rack",
                "فیبر",
                "پچ پنل",
            ],
            400.0,
            82.0,
            Some(2),
            Some(0),
            prims,
            ports,
        ));
    }

    // 5. Outdoor Fiber Splice Closure (IP68 Dome/Inline)
    {
        let prims = vec![
            VectorPrimitive::Rect {
                nx: 0.08,
                ny: 0.14,
                nw: 0.84,
                nh: 0.72,
                radius: 18.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.22,
                ny: 0.26,
                nw: 0.56,
                nh: 0.48,
                radius: 6.0,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.35,
            },
            VectorPrimitive::Line {
                nx1: 0.28,
                ny1: 0.42,
                nx2: 0.72,
                ny2: 0.42,
                stroke_token: "amber".into(),
                width: 1.6,
                min_zoom: 0.4,
            },
            VectorPrimitive::Line {
                nx1: 0.28,
                ny1: 0.58,
                nx2: 0.72,
                ny2: 0.58,
                stroke_token: "cyan".into(),
                width: 1.6,
                min_zoom: 0.4,
            },
            VectorPrimitive::Circle {
                ncx: 0.50,
                ncy: 0.50,
                nr: 0.10,
                fill_token: Some("amber".into()),
                stroke_token: None,
                min_zoom: 0.45,
            },
        ];
        let ports = vec![
            port(
                "TRUNK_IN",
                "Trunk In",
                0.06,
                0.38,
                PortDirection::Left,
                PortKind::Fiber,
            ),
            port(
                "TRUNK_OUT",
                "Trunk Out",
                0.94,
                0.38,
                PortDirection::Right,
                PortKind::Fiber,
            ),
            port(
                "BRANCH_1",
                "Branch 1",
                0.06,
                0.64,
                PortDirection::Left,
                PortKind::Fiber,
            ),
            port(
                "BRANCH_2",
                "Branch 2",
                0.94,
                0.64,
                PortDirection::Right,
                PortKind::Fiber,
            ),
        ];
        out.push(make_custom_device(
            "fiber_splice_closure",
            "Fiber Splice Closure (IP68)",
            "مفصل فیبر نوری (Splice Closure)",
            StencilCategory::FiberOptic,
            &[
                "fiber", "splice", "closure", "joint", "box", "outdoor", "مفصل", "فیبر",
            ],
            150.0,
            80.0,
            None,
            Some(0),
            prims,
            ports,
        ));
    }

    // 6. FAT / NAP Fiber Distribution Box (16-Port)
    {
        let mut prims = vec![
            VectorPrimitive::Rect {
                nx: 0.08,
                ny: 0.06,
                nw: 0.84,
                nh: 0.88,
                radius: 8.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.16,
                ny: 0.14,
                nw: 0.68,
                nh: 0.28,
                radius: 4.0,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.35,
            },
            VectorPrimitive::PortRow {
                nx: 0.16,
                ny: 0.52,
                nw: 0.68,
                nh: 0.26,
                count: 8,
                kind: PortKind::Fiber,
                min_zoom: 0.35,
            },
            VectorPrimitive::Circle {
                ncx: 0.84,
                ncy: 0.28,
                nr: 0.04,
                fill_token: Some("amber".into()),
                stroke_token: None,
                min_zoom: 0.4,
            },
        ];
        prims.push(VectorPrimitive::Line {
            nx1: 0.22,
            ny1: 0.28,
            nx2: 0.76,
            ny2: 0.28,
            stroke_token: "amber".into(),
            width: 1.5,
            min_zoom: 0.4,
        });
        let mut ports = vec![
            port(
                "FEEDER",
                "Feeder",
                0.50,
                0.06,
                PortDirection::Top,
                PortKind::Fiber,
            ),
            port(
                "EXPRESS",
                "Express",
                0.92,
                0.28,
                PortDirection::Right,
                PortKind::Fiber,
            ),
        ];
        for i in 0..8u16 {
            let nx = 0.16 + (i as f32 + 0.5) / 8.0 * 0.68;
            ports.push(port(
                &format!("DROP{}", i + 1),
                &format!("D{}", i + 1),
                nx,
                0.90,
                PortDirection::Bottom,
                PortKind::Fiber,
            ));
        }
        out.push(make_custom_device(
            "fiber_fat_box",
            "FAT / NAP Distribution Box",
            "جعبه تقسیم فیبر نوری (FAT/NAP)",
            StencilCategory::FiberOptic,
            &[
                "fiber",
                "fat",
                "nap",
                "ftth",
                "distribution",
                "box",
                "جعبه تقسیم",
                "فیبر",
            ],
            150.0,
            120.0,
            None,
            Some(0),
            prims,
            ports,
        ));
    }

    // 7. PLC Optical Splitter 1:8
    {
        let mut prims = vec![
            VectorPrimitive::Rect {
                nx: 0.10,
                ny: 0.12,
                nw: 0.80,
                nh: 0.76,
                radius: 6.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Line {
                nx1: 0.10,
                ny1: 0.50,
                nx2: 0.42,
                ny2: 0.50,
                stroke_token: "amber".into(),
                width: 2.0,
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.40,
                ny: 0.34,
                nw: 0.20,
                nh: 0.32,
                radius: 3.0,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.25,
            },
        ];
        let mut ports = vec![port(
            "IN",
            "IN (1)",
            0.08,
            0.50,
            PortDirection::Left,
            PortKind::Fiber,
        )];
        for i in 0..8u16 {
            let ny = 0.18 + (i as f32) * (0.64 / 7.0);
            prims.push(VectorPrimitive::Line {
                nx1: 0.60,
                ny1: 0.50,
                nx2: 0.90,
                ny2: ny,
                stroke_token: "cyan".into(),
                width: 1.0,
                min_zoom: 0.35,
            });
            ports.push(port(
                &format!("OUT{}", i + 1),
                &format!("O{}", i + 1),
                0.92,
                ny,
                PortDirection::Right,
                PortKind::Fiber,
            ));
        }
        out.push(make_custom_device(
            "fiber_splitter_1x8",
            "PLC Optical Splitter 1:8",
            "اسپلیتر نوری PLC 1:8",
            StencilCategory::FiberOptic,
            &[
                "fiber",
                "splitter",
                "plc",
                "1:8",
                "ftth",
                "gpon",
                "اسپلیتر",
                "فیبر",
            ],
            148.0,
            96.0,
            None,
            Some(0),
            prims,
            ports,
        ));
    }

    // 8. Gigabit Fiber Media Converter
    {
        let prims = vec![
            VectorPrimitive::Rect {
                nx: 0.06,
                ny: 0.12,
                nw: 0.88,
                nh: 0.76,
                radius: 6.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::LedDot {
                ncx: 0.20,
                ncy: 0.28,
                min_zoom: 0.4,
            },
            VectorPrimitive::LedDot {
                ncx: 0.32,
                ncy: 0.28,
                min_zoom: 0.4,
            },
            VectorPrimitive::PortRow {
                nx: 0.14,
                ny: 0.44,
                nw: 0.30,
                nh: 0.32,
                count: 1,
                kind: PortKind::Sfp,
                min_zoom: 0.3,
            },
            VectorPrimitive::Line {
                nx1: 0.47,
                ny1: 0.60,
                nx2: 0.53,
                ny2: 0.60,
                stroke_token: "cyan".into(),
                width: 2.0,
                min_zoom: 0.3,
            },
            VectorPrimitive::PortRow {
                nx: 0.56,
                ny: 0.44,
                nw: 0.30,
                nh: 0.32,
                count: 1,
                kind: PortKind::Rj45,
                min_zoom: 0.3,
            },
        ];
        let ports = vec![
            port(
                "FIBER",
                "SFP / FX",
                0.06,
                0.60,
                PortDirection::Left,
                PortKind::Sfp,
            ),
            port(
                "ETH",
                "RJ45 TX",
                0.94,
                0.60,
                PortDirection::Right,
                PortKind::Rj45,
            ),
            port(
                "PWR",
                "5V DC",
                0.50,
                0.92,
                PortDirection::Bottom,
                PortKind::Power,
            ),
        ];
        out.push(make_custom_device(
            "fiber_media_converter",
            "Fiber Media Converter",
            "مبدل فیبر نوری (Media Converter)",
            StencilCategory::FiberOptic,
            &["fiber", "media", "converter", "sfp", "rj45", "مبدل", "فیبر"],
            132.0,
            74.0,
            None,
            Some(5),
            prims,
            ports,
        ));
    }

    // 9. 24-Port 10G SFP+ Fiber Core Switch (1U)
    {
        let mut prims = vec![
            VectorPrimitive::Rect {
                nx: 0.0,
                ny: 0.08,
                nw: 0.035,
                nh: 0.84,
                radius: 1.5,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.965,
                ny: 0.08,
                nw: 0.035,
                nh: 0.84,
                radius: 1.5,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.018,
                ncy: 0.25,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.018,
                ncy: 0.75,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.982,
                ncy: 0.25,
                min_zoom: 0.5,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.982,
                ncy: 0.75,
                min_zoom: 0.5,
            },
            VectorPrimitive::Rect {
                nx: 0.035,
                ny: 0.0,
                nw: 0.93,
                nh: 1.0,
                radius: 3.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::LedDot {
                ncx: 0.06,
                ncy: 0.30,
                min_zoom: 0.45,
            },
            VectorPrimitive::LedDot {
                ncx: 0.06,
                ncy: 0.70,
                min_zoom: 0.45,
            },
        ];
        let mut ports = vec![port(
            "CON",
            "CON",
            0.09,
            0.50,
            PortDirection::Top,
            PortKind::Serial,
        )];
        for g in 0..2u16 {
            let gx = 0.13 + g as f32 * 0.31;
            prims.push(VectorPrimitive::PortRow {
                nx: gx,
                ny: 0.16,
                nw: 0.29,
                nh: 0.28,
                count: 6,
                kind: PortKind::Sfp,
                min_zoom: 0.35,
            });
            prims.push(VectorPrimitive::PortRow {
                nx: gx,
                ny: 0.56,
                nw: 0.29,
                nh: 0.28,
                count: 6,
                kind: PortKind::Sfp,
                min_zoom: 0.35,
            });
            for i in 0..6u16 {
                let odd = g * 12 + i * 2 + 1;
                let even = odd + 1;
                let nx = gx + (i as f32 + 0.5) / 6.0 * 0.29;
                ports.push(port(
                    &format!("Te1/0/{odd}"),
                    &format!("{odd}"),
                    nx,
                    0.30,
                    PortDirection::Top,
                    PortKind::Sfp,
                ));
                ports.push(port(
                    &format!("Te1/0/{even}"),
                    &format!("{even}"),
                    nx,
                    0.70,
                    PortDirection::Bottom,
                    PortKind::Sfp,
                ));
            }
        }
        prims.push(VectorPrimitive::PortRow {
            nx: 0.76,
            ny: 0.24,
            nw: 0.18,
            nh: 0.52,
            count: 4,
            kind: PortKind::Fiber,
            min_zoom: 0.35,
        });
        for i in 0..4u16 {
            let nx = 0.76 + (i as f32 + 0.5) / 4.0 * 0.18;
            ports.push(port(
                &format!("QSFP{}", i + 1),
                &format!("40G-{}", i + 1),
                nx,
                0.50,
                PortDirection::Bottom,
                PortKind::Fiber,
            ));
        }
        out.push(make_custom_device(
            "fiber_core_switch",
            "24-Port 10G SFP+ Fiber Switch",
            "سوئیچ هسته فیبر ۲۴ پورت SFP+",
            StencilCategory::FiberOptic,
            &[
                "fiber",
                "switch",
                "sfp+",
                "10g",
                "qsfp",
                "core",
                "aggregation",
                "سوئیچ",
                "فیبر",
            ],
            420.0,
            56.0,
            Some(1),
            Some(75),
            prims,
            ports,
        ));
    }

    // 10. Fiber Wall Outlet (ATB / Rosette)
    {
        let prims = vec![
            VectorPrimitive::Rect {
                nx: 0.10,
                ny: 0.10,
                nw: 0.80,
                nh: 0.80,
                radius: 8.0,
                fill_token: Some("surface".into()),
                stroke_token: Some("amber".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Rect {
                nx: 0.22,
                ny: 0.22,
                nw: 0.56,
                nh: 0.56,
                radius: 4.0,
                fill_token: Some("surface_alt".into()),
                stroke_token: Some("muted".into()),
                min_zoom: 0.35,
            },
            VectorPrimitive::PortRow {
                nx: 0.30,
                ny: 0.38,
                nw: 0.40,
                nh: 0.26,
                count: 2,
                kind: PortKind::Fiber,
                min_zoom: 0.3,
            },
        ];
        let ports = vec![
            port(
                "SC1",
                "SC/APC 1",
                0.40,
                0.86,
                PortDirection::Bottom,
                PortKind::Fiber,
            ),
            port(
                "SC2",
                "SC/APC 2",
                0.60,
                0.86,
                PortDirection::Bottom,
                PortKind::Fiber,
            ),
        ];
        out.push(make_custom_device(
            "fiber_wall_outlet",
            "Fiber Wall Outlet (ATB)",
            "پریز فیبر نوری دیواری (ATB)",
            StencilCategory::FiberOptic,
            &[
                "fiber", "atb", "rosette", "outlet", "wall", "ftth", "پریز", "فیبر",
            ],
            88.0,
            88.0,
            None,
            Some(0),
            prims,
            ports,
        ));
    }

    out
}

fn build_builtin_stencils() -> Vec<StencilDef> {
    let mut patch_ports = Vec::with_capacity(24);
    let mut patch_prims = vec![
        VectorPrimitive::Rect {
            nx: 0.0,
            ny: 0.0,
            nw: 1.0,
            nh: 1.0,
            radius: 3.0,
            fill_token: Some("surface".into()),
            stroke_token: Some("muted".into()),
            min_zoom: 0.0,
        },
        VectorPrimitive::RackScrew {
            ncx: 0.025,
            ncy: 0.5,
            min_zoom: 0.5,
        },
        VectorPrimitive::RackScrew {
            ncx: 0.975,
            ncy: 0.5,
            min_zoom: 0.5,
        },
        VectorPrimitive::Rect {
            nx: 0.06,
            ny: 0.14,
            nw: 0.88,
            nh: 0.16,
            radius: 1.0,
            fill_token: Some("surface_alt".into()),
            stroke_token: None,
            min_zoom: 0.45,
        },
    ];
    for g in 0..4u16 {
        let gx = 0.065 + g as f32 * 0.222;
        patch_prims.push(VectorPrimitive::PortRow {
            nx: gx,
            ny: 0.40,
            nw: 0.205,
            nh: 0.44,
            count: 6,
            kind: PortKind::Rj45,
            min_zoom: 0.35,
        });
        for i in 0..6u16 {
            let num = g * 6 + i + 1;
            patch_ports.push(port(
                &format!("PP{num}"),
                &format!("{num}"),
                gx + (i as f32 + 0.5) / 6.0 * 0.205,
                0.62,
                PortDirection::Bottom,
                PortKind::Rj45,
            ));
        }
    }

    let base = vec![
        // A. Rack & Infrastructure
        make_rack("rack_6u_wall", 6, true),
        make_rack("rack_9u_wall", 9, true),
        make_rack("rack_12u_wall", 12, true),
        make_rack("rack_42u_floor", 42, false),
        // Patch Panel 24P (ref: V7 Cat6 1U 24-Port Patch Panel, Rackmount Solutions):
        // 4 groups of 6 RJ45 keystones, top writable label strip, rack ears
        make_custom_device(
            "patch_panel_24",
            "Patch Panel 24P",
            "پچ پنل ۲۴ پورت",
            StencilCategory::RackInfrastructure,
            &["patch", "panel", "24", "پچ پنل"],
            380.0,
            42.0,
            Some(1),
            None,
            patch_prims,
            patch_ports,
        ),
        // Rack UPS 2U (ref: APC Smart-UPS 2U rackmount): LCD display, battery bar, power switch, dual outputs
        make_custom_device(
            "ups_2u",
            "Rack UPS 2U",
            "یوپی‌اس رک 2U",
            StencilCategory::RackInfrastructure,
            &["ups", "battery", "power", "یوپی‌اس"],
            260.0,
            74.0,
            Some(2),
            Some(0),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("danger".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.03,
                    ncy: 0.22,
                    min_zoom: 0.5,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.03,
                    ncy: 0.78,
                    min_zoom: 0.5,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.97,
                    ncy: 0.22,
                    min_zoom: 0.5,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.97,
                    ncy: 0.78,
                    min_zoom: 0.5,
                },
                VectorPrimitive::Rect {
                    nx: 0.10,
                    ny: 0.20,
                    nw: 0.26,
                    nh: 0.60,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.44,
                    ny1: 0.30,
                    nx2: 0.88,
                    ny2: 0.30,
                    stroke_token: "muted".into(),
                    width: 1.8,
                    min_zoom: 0.45,
                },
                VectorPrimitive::Line {
                    nx1: 0.44,
                    ny1: 0.50,
                    nx2: 0.88,
                    ny2: 0.50,
                    stroke_token: "muted".into(),
                    width: 1.8,
                    min_zoom: 0.45,
                },
                VectorPrimitive::Line {
                    nx1: 0.44,
                    ny1: 0.70,
                    nx2: 0.88,
                    ny2: 0.70,
                    stroke_token: "muted".into(),
                    width: 1.8,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.16,
                    ncy: 0.50,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "pwr_in",
                    "AC IN",
                    0.0,
                    0.50,
                    PortDirection::Left,
                    PortKind::Power,
                ),
                port(
                    "pwr_out1",
                    "OUT 1",
                    1.0,
                    0.32,
                    PortDirection::Right,
                    PortKind::Power,
                ),
                port(
                    "pwr_out2",
                    "OUT 2",
                    1.0,
                    0.68,
                    PortDirection::Right,
                    PortKind::Power,
                ),
                port(
                    "mgmt",
                    "MGMT",
                    0.50,
                    1.0,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
            ],
        ),
        // Cable Manager 1U: horizontal finger-duct comb slots
        make_custom_device(
            "cable_manager_1u",
            "Cable Manager 1U",
            "کابل منیجر 1U",
            StencilCategory::RackInfrastructure,
            &["cable", "manager", "کابل منیجر"],
            260.0,
            32.0,
            Some(1),
            None,
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::PortRow {
                    nx: 0.08,
                    ny: 0.22,
                    nw: 0.84,
                    nh: 0.56,
                    count: 12,
                    kind: PortKind::Generic,
                    min_zoom: 0.4,
                },
            ],
            vec![],
        ),
        // Blank Panel 1U: solid matte filler plate with rack screws
        make_custom_device(
            "blank_panel_1u",
            "Blank Panel 1U",
            "پنل خالی 1U",
            StencilCategory::RackInfrastructure,
            &["blank", "filler", "پنل خالی"],
            260.0,
            30.0,
            Some(1),
            None,
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 2.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.03,
                    ncy: 0.50,
                    min_zoom: 0.5,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.97,
                    ncy: 0.50,
                    min_zoom: 0.5,
                },
            ],
            vec![],
        ),
        // PDU 1U: 8 red/power outlet sockets + master breaker
        make_custom_device(
            "pdu_1u",
            "Rack PDU 1U",
            "پاور ماژول PDU 1U",
            StencilCategory::RackInfrastructure,
            &["pdu", "power", "پاور"],
            260.0,
            34.0,
            Some(1),
            Some(0),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 3.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("danger".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.06,
                    ny: 0.24,
                    nw: 0.07,
                    nh: 0.52,
                    radius: 1.5,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.4,
                },
                VectorPrimitive::PortRow {
                    nx: 0.18,
                    ny: 0.24,
                    nw: 0.74,
                    nh: 0.52,
                    count: 8,
                    kind: PortKind::Power,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "pwr_in",
                    "IN",
                    0.0,
                    0.50,
                    PortDirection::Left,
                    PortKind::Power,
                ),
                port(
                    "pwr_out",
                    "OUT",
                    1.0,
                    0.50,
                    PortDirection::Right,
                    PortKind::Power,
                ),
            ],
        ),
        // Fan Tray 1U: 3 circular cooling fans
        make_custom_device(
            "fan_tray_1u",
            "Fan Tray 1U",
            "فن‌ترای 1U",
            StencilCategory::RackInfrastructure,
            &["fan", "cooling", "فن"],
            260.0,
            34.0,
            Some(1),
            Some(25),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 3.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.25,
                    ncy: 0.50,
                    nr: 0.36,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.36,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.75,
                    ncy: 0.50,
                    nr: 0.36,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
            ],
            vec![port(
                "pwr_in",
                "AC",
                0.0,
                0.50,
                PortDirection::Left,
                PortKind::Power,
            )],
        ),
        // Rack Shelf 1U: cantilevered tray silhouette
        make_custom_device(
            "rack_shelf_1u",
            "Rack Shelf 1U",
            "سینی رک 1U",
            StencilCategory::RackInfrastructure,
            &["shelf", "tray", "سینی رک"],
            260.0,
            30.0,
            Some(1),
            None,
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.65,
                    nw: 1.0,
                    nh: 0.35,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.06,
                    ny1: 0.65,
                    nx2: 0.06,
                    ny2: 0.15,
                    stroke_token: "muted".into(),
                    width: 2.0,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.94,
                    ny1: 0.65,
                    nx2: 0.94,
                    ny2: 0.15,
                    stroke_token: "muted".into(),
                    width: 2.0,
                    min_zoom: 0.35,
                },
            ],
            vec![],
        ),
        // Fiber ODF 1U (ref: AddOn 1U LC Duplex Fiber Patch Panel): 12 yellow LC/SC fiber couplers
        make_custom_device(
            "fiber_odf",
            "Fiber ODF 1U",
            "پچ پنل فیبر ODF",
            StencilCategory::RackInfrastructure,
            &["odf", "fiber", "lc", "فیبر"],
            300.0,
            38.0,
            Some(1),
            None,
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 3.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("warning".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.025,
                    ncy: 0.5,
                    min_zoom: 0.5,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.975,
                    ncy: 0.5,
                    min_zoom: 0.5,
                },
                VectorPrimitive::PortRow {
                    nx: 0.08,
                    ny: 0.28,
                    nw: 0.84,
                    nh: 0.44,
                    count: 12,
                    kind: PortKind::Fiber,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "F1",
                    "LC1",
                    0.20,
                    0.50,
                    PortDirection::Bottom,
                    PortKind::Fiber,
                ),
                port(
                    "F2",
                    "LC2",
                    0.40,
                    0.50,
                    PortDirection::Bottom,
                    PortKind::Fiber,
                ),
                port(
                    "F3",
                    "LC3",
                    0.60,
                    0.50,
                    PortDirection::Bottom,
                    PortKind::Fiber,
                ),
                port(
                    "F4",
                    "LC4",
                    0.80,
                    0.50,
                    PortDirection::Bottom,
                    PortKind::Fiber,
                ),
            ],
        ),
        // B. Active Network (Switches, Router, Firewall, Modem, APs, Radio, Media Converter)
        make_switch(
            "switch_8p_poe",
            "Switch 8P PoE",
            "سوئیچ ۸ پورت PoE",
            8,
            true,
            120,
        ),
        make_switch(
            "switch_16p",
            "Switch 16P L2",
            "سوئیچ ۱۶ پورت L2",
            16,
            false,
            45,
        ),
        make_switch(
            "switch_24p_poe",
            "Switch 24P PoE+",
            "سوئیچ ۲۴ پورت PoE+",
            24,
            true,
            370,
        ),
        make_switch(
            "switch_48p_l3",
            "Core Switch 48P L3",
            "سوئیچ مرکزی ۴۸ پورت لایه ۳",
            48,
            true,
            740,
        ),
        // Enterprise / Home Router (ref: TP-Link / Cisco ISR front panel):
        // Dual rear antennas, WAN port (accent), 4 LAN ports, SFP uplink, status LEDs
        make_custom_device(
            "router_enterprise",
            "Router / Gateway",
            "روتر / گیت‌وی",
            StencilCategory::ActiveNetwork,
            &["router", "gateway", "روتر", "گیت‌وی"],
            180.0,
            56.0,
            Some(1),
            Some(28),
            vec![
                VectorPrimitive::Line {
                    nx1: 0.16,
                    ny1: 0.26,
                    nx2: 0.10,
                    ny2: 0.02,
                    stroke_token: "cyan".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.84,
                    ny1: 0.26,
                    nx2: 0.90,
                    ny2: 0.02,
                    stroke_token: "cyan".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.24,
                    nw: 0.92,
                    nh: 0.74,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.11,
                    ncy: 0.45,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.17,
                    ncy: 0.45,
                    min_zoom: 0.45,
                },
                VectorPrimitive::PortRow {
                    nx: 0.24,
                    ny: 0.50,
                    nw: 0.12,
                    nh: 0.34,
                    count: 1,
                    kind: PortKind::Rj45Poe,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.40,
                    ny: 0.50,
                    nw: 0.38,
                    nh: 0.34,
                    count: 4,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.82,
                    ny: 0.50,
                    nw: 0.10,
                    nh: 0.34,
                    count: 1,
                    kind: PortKind::Sfp,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "wan",
                    "WAN",
                    0.30,
                    0.84,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan1",
                    "LAN1",
                    0.45,
                    0.84,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan2",
                    "LAN2",
                    0.54,
                    0.84,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan3",
                    "LAN3",
                    0.64,
                    0.84,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan4",
                    "LAN4",
                    0.73,
                    0.84,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "sfp1",
                    "SFP",
                    0.87,
                    0.84,
                    PortDirection::Right,
                    PortKind::Sfp,
                ),
            ],
        ),
        // Firewall NGFW (ref: Forcepoint 330 / Fortinet front panel):
        // Red/magenta security accent strip, power LED, console + WAN/LAN/DMZ/HA port blocks
        make_custom_device(
            "firewall_ngfw",
            "Firewall (NGFW)",
            "فایروال شبکه",
            StencilCategory::ActiveNetwork,
            &["firewall", "ngfw", "security", "فایروال"],
            210.0,
            48.0,
            Some(1),
            Some(45),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("magenta".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.03,
                    ny: 0.12,
                    nw: 0.05,
                    nh: 0.76,
                    radius: 2.0,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.13,
                    ncy: 0.35,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.13,
                    ncy: 0.65,
                    min_zoom: 0.45,
                },
                VectorPrimitive::PortRow {
                    nx: 0.22,
                    ny: 0.30,
                    nw: 0.56,
                    nh: 0.42,
                    count: 6,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.82,
                    ny: 0.30,
                    nw: 0.14,
                    nh: 0.42,
                    count: 2,
                    kind: PortKind::Sfp,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "wan",
                    "WAN",
                    0.27,
                    0.72,
                    PortDirection::Left,
                    PortKind::Rj45,
                ),
                port(
                    "lan1",
                    "LAN1",
                    0.41,
                    0.72,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan2",
                    "LAN2",
                    0.55,
                    0.72,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "dmz",
                    "DMZ",
                    0.69,
                    0.72,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "sfp1",
                    "SFP1",
                    0.89,
                    0.50,
                    PortDirection::Right,
                    PortKind::Sfp,
                ),
            ],
        ),
        // FTTH / ONT / GPON Modem (ref: Fiber-Mart FM2210K, Hosecom ONT):
        // Compact desktop slab, 4 top status LEDs (PWR/PON/LOS/LAN), green GPON fiber port + 2 LAN ports
        make_custom_device(
            "modem_isp",
            "Modem / ONT (ISP)",
            "مودم اینترنت / فیبر",
            StencilCategory::ActiveNetwork,
            &["modem", "isp", "ont", "ftth", "gpon", "مودم"],
            148.0,
            50.0,
            None,
            Some(12),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.14,
                    nw: 0.92,
                    nh: 0.74,
                    radius: 8.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("success".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.10,
                    ny: 0.22,
                    nw: 0.80,
                    nh: 0.18,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.18,
                    ncy: 0.31,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.28,
                    ncy: 0.31,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.38,
                    ncy: 0.31,
                    min_zoom: 0.45,
                },
                VectorPrimitive::PortRow {
                    nx: 0.14,
                    ny: 0.52,
                    nw: 0.18,
                    nh: 0.26,
                    count: 1,
                    kind: PortKind::Fiber,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.44,
                    ny: 0.52,
                    nw: 0.42,
                    nh: 0.26,
                    count: 2,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "gpon",
                    "GPON",
                    0.23,
                    0.88,
                    PortDirection::Left,
                    PortKind::Fiber,
                ),
                port(
                    "lan1",
                    "LAN1",
                    0.54,
                    0.88,
                    PortDirection::Right,
                    PortKind::Rj45,
                ),
                port(
                    "lan2",
                    "LAN2",
                    0.76,
                    0.88,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
            ],
        ),
        // Load Balancer 1U
        make_custom_device(
            "load_balancer",
            "Load Balancer",
            "لود بالانسر",
            StencilCategory::ActiveNetwork,
            &["lb", "load balancer", "لود بالانسر"],
            200.0,
            44.0,
            Some(1),
            Some(40),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.12,
                    ny1: 0.50,
                    nx2: 0.30,
                    ny2: 0.28,
                    stroke_token: "cyan".into(),
                    width: 1.6,
                    min_zoom: 0.4,
                },
                VectorPrimitive::Line {
                    nx1: 0.12,
                    ny1: 0.50,
                    nx2: 0.30,
                    ny2: 0.72,
                    stroke_token: "cyan".into(),
                    width: 1.6,
                    min_zoom: 0.4,
                },
                VectorPrimitive::PortRow {
                    nx: 0.42,
                    ny: 0.30,
                    nw: 0.50,
                    nh: 0.40,
                    count: 4,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "wan1",
                    "WAN1",
                    0.48,
                    0.70,
                    PortDirection::Left,
                    PortKind::Rj45,
                ),
                port(
                    "wan2",
                    "WAN2",
                    0.60,
                    0.70,
                    PortDirection::Top,
                    PortKind::Rj45,
                ),
                port(
                    "lan1",
                    "LAN1",
                    0.73,
                    0.70,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan2",
                    "LAN2",
                    0.86,
                    0.70,
                    PortDirection::Right,
                    PortKind::Rj45,
                ),
            ],
        ),
        // Wireless Controller 1U
        make_custom_device(
            "wireless_controller",
            "Wireless Controller",
            "کنترلر وایرلس",
            StencilCategory::Wireless,
            &["wlc", "wireless", "کنترلر وایرلس"],
            200.0,
            44.0,
            Some(1),
            Some(35),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.16,
                    ncy: 0.50,
                    nr: 0.24,
                    fill_token: None,
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.16,
                    ncy: 0.50,
                    nr: 0.12,
                    fill_token: Some("cyan".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.36,
                    ny: 0.30,
                    nw: 0.54,
                    nh: 0.40,
                    count: 4,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "eth1",
                    "ETH1",
                    0.43,
                    0.70,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "eth2",
                    "ETH2",
                    0.57,
                    0.70,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "sfp1",
                    "SFP1",
                    0.83,
                    0.50,
                    PortDirection::Right,
                    PortKind::Sfp,
                ),
            ],
        ),
        // Wi-Fi 6 Ceiling Access Point (ref: Ubiquiti UniFi / Cisco Aironet saucer):
        // Flat circular disc, glowing inner LED ring, PoE uplink + Wireless radio port
        make_custom_device(
            "ap_ceiling",
            "Wi-Fi 6/6E Ceiling Access Point",
            "اکسس‌پوینت سقفی Wi-Fi 6/6E",
            StencilCategory::Wireless,
            &[
                "ap",
                "wifi",
                "wifi6",
                "wifi6e",
                "wireless",
                "ceiling",
                "اکسس پوینت",
                "وای فای",
                "وایرلس",
                "سقفی",
            ],
            76.0,
            76.0,
            None,
            Some(12),
            vec![
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.46,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.26,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.10,
                    fill_token: Some("cyan".into()),
                    stroke_token: None,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "eth_poe",
                    "PoE",
                    0.04,
                    0.50,
                    PortDirection::Left,
                    PortKind::Rj45Poe,
                ),
                port(
                    "wifi",
                    "Wi-Fi",
                    0.96,
                    0.50,
                    PortDirection::Right,
                    PortKind::Wireless,
                ),
            ],
        ),
        // Wall-Plate AP: sleek vertical wall housing with status bar & pass-through LAN
        make_custom_device(
            "ap_wall",
            "Access Point (Wall)",
            "اکسس‌پوینت دیواری",
            StencilCategory::Wireless,
            &["ap", "wifi", "wall", "اکسس پوینت"],
            64.0,
            82.0,
            None,
            Some(10),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.10,
                    ny: 0.06,
                    nw: 0.80,
                    nh: 0.88,
                    radius: 8.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.50,
                    ny1: 0.22,
                    nx2: 0.50,
                    ny2: 0.58,
                    stroke_token: "cyan".into(),
                    width: 2.4,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.24,
                    ny: 0.72,
                    nw: 0.52,
                    nh: 0.16,
                    count: 2,
                    kind: PortKind::Rj45,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "eth_poe",
                    "PoE",
                    0.35,
                    0.94,
                    PortDirection::Bottom,
                    PortKind::Rj45Poe,
                ),
                port(
                    "lan_out",
                    "LAN",
                    0.65,
                    0.94,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "wifi",
                    "Wi-Fi",
                    0.90,
                    0.50,
                    PortDirection::Right,
                    PortKind::Wireless,
                ),
            ],
        ),
        // Radio PtP Dish (ref: Ubiquiti airFiber / MikroTik LHG): dish + feed horn + mast clamp
        make_custom_device(
            "radio_ptp",
            "Outdoor PtP Dish / Wireless Bridge CPE",
            "رادیو وایرلس دیش PtP / بریج CPE",
            StencilCategory::Wireless,
            &[
                "radio",
                "ptp",
                "dish",
                "cpe",
                "bridge",
                "wireless",
                "outdoor",
                "رادیو",
                "دیش",
                "بریج",
                "وایرلس",
            ],
            80.0,
            68.0,
            None,
            Some(14),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.06,
                    ny: 0.20,
                    nw: 0.10,
                    nh: 0.60,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.46,
                    ncy: 0.50,
                    nr: 0.38,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.46,
                    ny1: 0.50,
                    nx2: 0.90,
                    ny2: 0.50,
                    stroke_token: "cyan".into(),
                    width: 2.2,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.90,
                    ncy: 0.50,
                    nr: 0.09,
                    fill_token: Some("cyan".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "eth_poe",
                    "PoE",
                    0.06,
                    0.50,
                    PortDirection::Left,
                    PortKind::Rj45Poe,
                ),
                port(
                    "rf",
                    "RF",
                    0.96,
                    0.50,
                    PortDirection::Right,
                    PortKind::Wireless,
                ),
            ],
        ),
        // Wireless Router (Dual/Tri-Band): desktop router body with 4 angled antennas,
        // front status LEDs, WAN + 4x LAN RJ45 ports + Wi-Fi radio port
        make_custom_device(
            "wifi_router",
            "Wireless Router (Dual/Tri-Band)",
            "روتر وایرلس (دو/سه‌بانده)",
            StencilCategory::Wireless,
            &[
                "router",
                "wifi",
                "wireless",
                "dual-band",
                "tri-band",
                "روتر وایرلس",
                "مودم وایرلس",
                "وایرلس",
            ],
            126.0,
            78.0,
            None,
            Some(18),
            vec![
                // 4 external angled dipole antennas
                VectorPrimitive::Line {
                    nx1: 0.16,
                    ny1: 0.44,
                    nx2: 0.10,
                    ny2: 0.06,
                    stroke_token: "cyan".into(),
                    width: 2.4,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.36,
                    ny1: 0.44,
                    nx2: 0.34,
                    ny2: 0.08,
                    stroke_token: "accent".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.64,
                    ny1: 0.44,
                    nx2: 0.66,
                    ny2: 0.08,
                    stroke_token: "accent".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.84,
                    ny1: 0.44,
                    nx2: 0.90,
                    ny2: 0.06,
                    stroke_token: "cyan".into(),
                    width: 2.4,
                    min_zoom: 0.0,
                },
                // Main sloped router chassis
                VectorPrimitive::Rect {
                    nx: 0.05,
                    ny: 0.44,
                    nw: 0.90,
                    nh: 0.48,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                // Front panel accent strip
                VectorPrimitive::Rect {
                    nx: 0.09,
                    ny: 0.50,
                    nw: 0.82,
                    nh: 0.14,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                // Status LEDs (PWR / WAN / 2.4G / 5G)
                VectorPrimitive::LedDot {
                    ncx: 0.15,
                    ncy: 0.57,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.23,
                    ncy: 0.57,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.31,
                    ncy: 0.57,
                    min_zoom: 0.45,
                },
                // 4x LAN + WAN port row on lower bezel
                VectorPrimitive::PortRow {
                    nx: 0.16,
                    ny: 0.70,
                    nw: 0.68,
                    nh: 0.18,
                    count: 5,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "wan",
                    "WAN",
                    0.23,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan1",
                    "LAN1",
                    0.36,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan2",
                    "LAN2",
                    0.50,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan3",
                    "LAN3",
                    0.64,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan4",
                    "LAN4",
                    0.77,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "wifi",
                    "Wi-Fi",
                    0.95,
                    0.62,
                    PortDirection::Right,
                    PortKind::Wireless,
                ),
            ],
        ),
        // Mesh Wi-Fi Node: sleek vertical cylindrical/tower pod with top glowing halo
        make_custom_device(
            "wifi_mesh_node",
            "Mesh Wi-Fi Node",
            "نود مش وایرلس (Mesh)",
            StencilCategory::Wireless,
            &["mesh", "wifi", "node", "wireless", "مش", "نود مش", "وایرلس"],
            64.0,
            88.0,
            None,
            Some(9),
            vec![
                // Outer cylindrical tower body
                VectorPrimitive::Rect {
                    nx: 0.16,
                    ny: 0.12,
                    nw: 0.68,
                    nh: 0.80,
                    radius: 16.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                // Top glowing mesh halo ring
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.28,
                    nr: 0.20,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.28,
                    nr: 0.08,
                    fill_token: Some("violet".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                // Vertical status accent line
                VectorPrimitive::Line {
                    nx1: 0.50,
                    ny1: 0.50,
                    nx2: 0.50,
                    ny2: 0.74,
                    stroke_token: "cyan".into(),
                    width: 2.0,
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.50,
                    ncy: 0.82,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "eth1",
                    "ETH1",
                    0.35,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "eth2",
                    "ETH2",
                    0.65,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "wifi",
                    "Wi-Fi",
                    0.84,
                    0.42,
                    PortDirection::Right,
                    PortKind::Wireless,
                ),
            ],
        ),
        // 5G / LTE Cellular CPE Router: upright tower with dual cellular antennas + 4-bar signal meter
        make_custom_device(
            "cellular_cpe_5g",
            "5G / LTE Cellular CPE Router",
            "روتر سلولار 5G / LTE CPE",
            StencilCategory::Wireless,
            &[
                "5g",
                "lte",
                "4g",
                "cellular",
                "cpe",
                "sim",
                "modem",
                "wireless",
                "سلولار",
                "مودم سیمکارتی",
                "وایرلس",
            ],
            82.0,
            92.0,
            None,
            Some(16),
            vec![
                // Dual cellular antennas
                VectorPrimitive::Line {
                    nx1: 0.30,
                    ny1: 0.24,
                    nx2: 0.24,
                    ny2: 0.04,
                    stroke_token: "warning".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.70,
                    ny1: 0.24,
                    nx2: 0.76,
                    ny2: 0.04,
                    stroke_token: "warning".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                // Main upright CPE chassis
                VectorPrimitive::Rect {
                    nx: 0.14,
                    ny: 0.22,
                    nw: 0.72,
                    nh: 0.70,
                    radius: 8.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                // Signal display recessed panel
                VectorPrimitive::Rect {
                    nx: 0.24,
                    ny: 0.32,
                    nw: 0.52,
                    nh: 0.30,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.35,
                },
                // 4-bar ascending cellular signal meter
                VectorPrimitive::Line {
                    nx1: 0.34,
                    ny1: 0.56,
                    nx2: 0.34,
                    ny2: 0.50,
                    stroke_token: "cyan".into(),
                    width: 2.4,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.45,
                    ny1: 0.56,
                    nx2: 0.45,
                    ny2: 0.45,
                    stroke_token: "cyan".into(),
                    width: 2.4,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.56,
                    ny1: 0.56,
                    nx2: 0.56,
                    ny2: 0.40,
                    stroke_token: "cyan".into(),
                    width: 2.4,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.67,
                    ny1: 0.56,
                    nx2: 0.67,
                    ny2: 0.35,
                    stroke_token: "success".into(),
                    width: 2.4,
                    min_zoom: 0.35,
                },
                // Lower LAN ports bezel
                VectorPrimitive::PortRow {
                    nx: 0.28,
                    ny: 0.72,
                    nw: 0.44,
                    nh: 0.14,
                    count: 2,
                    kind: PortKind::Rj45,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.24,
                    ncy: 0.79,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "cellular",
                    "5G/LTE",
                    0.50,
                    0.08,
                    PortDirection::Top,
                    PortKind::Wireless,
                ),
                port(
                    "lan1",
                    "LAN1",
                    0.38,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan2",
                    "LAN2",
                    0.62,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "wifi",
                    "Wi-Fi",
                    0.86,
                    0.54,
                    PortDirection::Right,
                    PortKind::Wireless,
                ),
            ],
        ),
        // Wireless Smartphone: modern edge-to-edge phone with top dynamic pill & Wi-Fi cue
        make_custom_device(
            "wireless_smartphone",
            "Wireless Smartphone",
            "گوشی هوشمند وایرلس",
            StencilCategory::Wireless,
            &[
                "smartphone",
                "mobile",
                "phone",
                "wifi",
                "wireless",
                "client",
                "گوشی",
                "موبایل",
                "وایرلس",
            ],
            46.0,
            78.0,
            None,
            Some(5),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.14,
                    ny: 0.04,
                    nw: 0.72,
                    nh: 0.92,
                    radius: 8.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.21,
                    ny: 0.10,
                    nw: 0.58,
                    nh: 0.78,
                    radius: 4.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                // Top dynamic notch bar
                VectorPrimitive::Line {
                    nx1: 0.40,
                    ny1: 0.14,
                    nx2: 0.60,
                    ny2: 0.14,
                    stroke_token: "muted".into(),
                    width: 2.2,
                    min_zoom: 0.45,
                },
                // Wi-Fi signal beacon on screen
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.48,
                    nr: 0.14,
                    fill_token: None,
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.4,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.48,
                    nr: 0.06,
                    fill_token: Some("violet".into()),
                    stroke_token: None,
                    min_zoom: 0.4,
                },
            ],
            vec![port(
                "wifi",
                "Wi-Fi",
                0.14,
                0.50,
                PortDirection::Left,
                PortKind::Wireless,
            )],
        ),
        // Wireless Tablet: landscape tablet silhouette with camera bezel & Wi-Fi cue
        make_custom_device(
            "wireless_tablet",
            "Wireless Tablet",
            "تبلت وایرلس",
            StencilCategory::Wireless,
            &[
                "tablet",
                "ipad",
                "wifi",
                "wireless",
                "client",
                "تبلت",
                "وایرلس",
            ],
            90.0,
            64.0,
            None,
            Some(10),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.05,
                    ny: 0.08,
                    nw: 0.90,
                    nh: 0.84,
                    radius: 7.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.12,
                    ny: 0.16,
                    nw: 0.76,
                    nh: 0.68,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
                // Side bezel front camera dot
                VectorPrimitive::Circle {
                    ncx: 0.085,
                    ncy: 0.50,
                    nr: 0.035,
                    fill_token: Some("muted".into()),
                    stroke_token: None,
                    min_zoom: 0.45,
                },
                // Wi-Fi concentric cue on screen
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.16,
                    fill_token: None,
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.4,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.06,
                    fill_token: Some("cyan".into()),
                    stroke_token: None,
                    min_zoom: 0.4,
                },
            ],
            vec![port(
                "wifi",
                "Wi-Fi",
                0.05,
                0.50,
                PortDirection::Left,
                PortKind::Wireless,
            )],
        ),
        // Wireless Laptop: sleek ultrabook with Wi-Fi signal icon on display
        make_custom_device(
            "wireless_laptop",
            "Wireless Laptop",
            "لپ‌تاپ وایرلس",
            StencilCategory::Wireless,
            &[
                "laptop",
                "notebook",
                "wifi",
                "wireless",
                "client",
                "لپ تاپ",
                "وایرلس",
            ],
            102.0,
            66.0,
            None,
            Some(45),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.13,
                    ny: 0.06,
                    nw: 0.74,
                    nh: 0.62,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.18,
                    ny: 0.12,
                    nw: 0.64,
                    nh: 0.50,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                // Wi-Fi signal bars on screen
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.37,
                    nr: 0.14,
                    fill_token: None,
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.4,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.37,
                    nr: 0.055,
                    fill_token: Some("cyan".into()),
                    stroke_token: None,
                    min_zoom: 0.4,
                },
                // Slim aluminum keyboard deck
                VectorPrimitive::Rect {
                    nx: 0.03,
                    ny: 0.70,
                    nw: 0.94,
                    nh: 0.22,
                    radius: 4.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.42,
                    ny1: 0.81,
                    nx2: 0.58,
                    ny2: 0.81,
                    stroke_token: "muted".into(),
                    width: 1.6,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "wifi",
                    "Wi-Fi",
                    0.50,
                    0.06,
                    PortDirection::Top,
                    PortKind::Wireless,
                ),
                port(
                    "eth",
                    "LAN",
                    0.03,
                    0.81,
                    PortDirection::Left,
                    PortKind::Rj45,
                ),
            ],
        ),
        // Wireless IoT Sensor: compact circular smart sensor pod with stub antenna & telemetry ring
        make_custom_device(
            "wireless_iot_sensor",
            "Wireless IoT Sensor",
            "سنسور هوشمند IoT وایرلس",
            StencilCategory::Wireless,
            &[
                "iot",
                "sensor",
                "zigbee",
                "wifi",
                "wireless",
                "smart",
                "سنسور",
                "هوشمند",
                "وایرلس",
            ],
            66.0,
            66.0,
            None,
            Some(3),
            vec![
                // Top stub RF antenna
                VectorPrimitive::Line {
                    nx1: 0.50,
                    ny1: 0.22,
                    nx2: 0.50,
                    ny2: 0.04,
                    stroke_token: "cyan".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.06,
                    nr: 0.055,
                    fill_token: Some("violet".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                // Circular sensor pod housing
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.56,
                    nr: 0.36,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.56,
                    nr: 0.20,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.50,
                    ncy: 0.56,
                    min_zoom: 0.4,
                },
            ],
            vec![port(
                "wifi",
                "Wi-Fi",
                0.14,
                0.56,
                PortDirection::Left,
                PortKind::Wireless,
            )],
        ),
        // Wireless IP Camera: compact Wi-Fi camera with top external antenna, CameraLens & FOV support
        StencilDef {
            id: "cam_wireless".into(),
            name_en: "Wireless IP Camera".into(),
            name_fa: "دوربین تحت شبکه وایرلس".into(),
            category: StencilCategory::Wireless,
            keywords: vec![
                "camera".into(),
                "cctv".into(),
                "wifi".into(),
                "wireless".into(),
                "ip".into(),
                "دوربین".into(),
                "دوربین وایرلس".into(),
                "وایرلس".into(),
            ],
            default_size: Size::new(92.0, 62.0),
            rack_units: None,
            default_watts: Some(8),
            supports_fov: true,
            cctv_spec: cctv_spec_for_id("cam_wireless"),
            primitives: vec![
                // External Wi-Fi antenna rising from rear-top
                VectorPrimitive::Line {
                    nx1: 0.28,
                    ny1: 0.34,
                    nx2: 0.18,
                    ny2: 0.06,
                    stroke_token: "violet".into(),
                    width: 2.4,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.18,
                    ncy: 0.06,
                    nr: 0.055,
                    fill_token: Some("cyan".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                // Compact rounded camera chassis
                VectorPrimitive::Rect {
                    nx: 0.14,
                    ny: 0.32,
                    nw: 0.64,
                    nh: 0.46,
                    radius: 8.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                // Stand base
                VectorPrimitive::Rect {
                    nx: 0.34,
                    ny: 0.78,
                    nw: 0.24,
                    nh: 0.14,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                // Front optical lens (required for FOV origin)
                VectorPrimitive::CameraLens {
                    ncx: 0.80,
                    ncy: 0.55,
                    nr: 0.20,
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.28,
                    ncy: 0.55,
                    min_zoom: 0.45,
                },
            ],
            ports: vec![
                port(
                    "wifi",
                    "Wi-Fi",
                    0.18,
                    0.08,
                    PortDirection::Top,
                    PortKind::Wireless,
                ),
                port(
                    "pwr",
                    "12V",
                    0.14,
                    0.62,
                    PortDirection::Left,
                    PortKind::Power,
                ),
            ],
        },
        // Media Converter (RJ45 <-> SFP Fiber): explicitly allowed to bridge copper and fiber
        make_custom_device(
            "media_converter",
            "Fiber Media Converter",
            "مبدل فیبر نوری",
            StencilCategory::ActiveNetwork,
            &["media converter", "fiber", "مبدل فیبر"],
            106.0,
            46.0,
            None,
            Some(5),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.10,
                    nw: 0.92,
                    nh: 0.80,
                    radius: 5.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("warning".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::PortRow {
                    nx: 0.10,
                    ny: 0.30,
                    nw: 0.24,
                    nh: 0.40,
                    count: 1,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.66,
                    ny: 0.30,
                    nw: 0.24,
                    nh: 0.40,
                    count: 1,
                    kind: PortKind::Sfp,
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.50,
                    ncy: 0.36,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.50,
                    ncy: 0.64,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "rj45",
                    "RJ45",
                    0.04,
                    0.50,
                    PortDirection::Left,
                    PortKind::Rj45,
                ),
                port(
                    "sfp",
                    "SFP",
                    0.96,
                    0.50,
                    PortDirection::Right,
                    PortKind::Sfp,
                ),
            ],
        ),
        // C. CCTV & Security (Dome 5/8MP, Bullet 5/8MP Fixed & Motorized, PTZ/Fisheye/Turret/LPR/Box, NVR 32/64CH)
        make_camera(
            "cam_dome_5mp",
            "Dome Camera 5MP",
            "دوربین دام ۵ مگاپیکسل",
            true,
        ),
        make_camera(
            "cam_dome_8mp",
            "Dome Camera 8MP (4K)",
            "دوربین دام ۸ مگاپیکسل (4K)",
            true,
        ),
        make_camera(
            "cam_bullet_5mp_fixed",
            "Bullet 5MP (Fixed Lens)",
            "دوربین بولت ۵ مگاپیکسل (لنز ثابت)",
            false,
        ),
        make_camera(
            "cam_bullet_5mp_motorized",
            "Bullet 5MP (Motorized Lens)",
            "دوربین بولت ۵ مگاپیکسل (لنز موتورایز)",
            false,
        ),
        make_camera(
            "cam_bullet_8mp_fixed",
            "Bullet 8MP (Fixed Lens)",
            "دوربین بولت ۸ مگاپیکسل (لنز ثابت)",
            false,
        ),
        make_camera(
            "cam_bullet_8mp_motorized",
            "Bullet 8MP (Motorized Lens)",
            "دوربین بولت ۸ مگاپیکسل (لنز موتورایز)",
            false,
        ),
        make_camera("cam_ptz", "PTZ Speed Dome", "دوربین گردان PTZ", true),
        make_camera("cam_fisheye", "Fisheye 360°", "دوربین فیش‌آی ۳۶۰ درجه", true),
        make_camera("cam_turret", "Turret Camera", "دوربین تورت (Turret)", true),
        make_camera("cam_lpr", "LPR License Plate", "دوربین پلاک‌خوان LPR", false),
        make_camera("cam_box", "Box / Cube Camera", "دوربین باکس / مکعبی", false),
        // 1.5U Rack NVR 32-Channel (4 HDD Bays, Dual Gigabit LAN + HDMI)
        make_custom_device(
            "nvr_32ch",
            "NVR 32-Channel",
            "دستگاه NVR ۳۲ کانال",
            StencilCategory::CctvSecurity,
            &["nvr", "dvr", "ضبط", "دوربین", "32", "۳۲", "32ch"],
            230.0,
            56.0,
            Some(2),
            Some(80),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                // 4 HDD bay slots
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.16,
                    nw: 0.16,
                    nh: 0.68,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.22,
                    ny: 0.16,
                    nw: 0.16,
                    nh: 0.68,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.40,
                    ny: 0.16,
                    nw: 0.16,
                    nh: 0.68,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.58,
                    ny: 0.16,
                    nw: 0.16,
                    nh: 0.68,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.82,
                    ncy: 0.32,
                    min_zoom: 0.4,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.89,
                    ncy: 0.32,
                    min_zoom: 0.4,
                },
                VectorPrimitive::PortRow {
                    nx: 0.78,
                    ny: 0.54,
                    nw: 0.18,
                    nh: 0.28,
                    count: 2,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "eth1",
                    "LAN1",
                    0.83,
                    0.88,
                    PortDirection::Right,
                    PortKind::Rj45,
                ),
                port(
                    "eth2",
                    "LAN2",
                    0.92,
                    0.88,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "hdmi",
                    "HDMI",
                    0.0,
                    0.50,
                    PortDirection::Left,
                    PortKind::Generic,
                ),
            ],
        ),
        // 2U Enterprise Rack NVR 64-Channel (8 HDD Bays, Dual Gigabit LAN + SFP + Dual HDMI)
        make_custom_device(
            "nvr_64ch",
            "NVR 64-Channel",
            "دستگاه NVR ۶۴ کانال",
            StencilCategory::CctvSecurity,
            &[
                "nvr",
                "dvr",
                "ضبط",
                "دوربین",
                "64",
                "۶۴",
                "64ch",
                "enterprise",
            ],
            250.0,
            68.0,
            Some(2),
            Some(120),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                // 8 HDD bays (2 rows x 4 columns)
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.12,
                    nw: 0.34,
                    nh: 0.34,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.3,
                },
                VectorPrimitive::Rect {
                    nx: 0.41,
                    ny: 0.12,
                    nw: 0.34,
                    nh: 0.34,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.3,
                },
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.54,
                    nw: 0.34,
                    nh: 0.34,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.3,
                },
                VectorPrimitive::Rect {
                    nx: 0.41,
                    ny: 0.54,
                    nw: 0.34,
                    nh: 0.34,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.3,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.82,
                    ncy: 0.24,
                    min_zoom: 0.4,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.88,
                    ncy: 0.24,
                    min_zoom: 0.4,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.94,
                    ncy: 0.24,
                    min_zoom: 0.4,
                },
                VectorPrimitive::PortRow {
                    nx: 0.79,
                    ny: 0.50,
                    nw: 0.17,
                    nh: 0.34,
                    count: 2,
                    kind: PortKind::Rj45,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port(
                    "eth1",
                    "LAN1",
                    0.83,
                    0.90,
                    PortDirection::Right,
                    PortKind::Rj45,
                ),
                port(
                    "eth2",
                    "LAN2",
                    0.92,
                    0.90,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "sfp1",
                    "SFP+",
                    0.96,
                    0.50,
                    PortDirection::Right,
                    PortKind::Sfp,
                ),
                port(
                    "hdmi",
                    "HDMI",
                    0.0,
                    0.50,
                    PortDirection::Left,
                    PortKind::Generic,
                ),
            ],
        ),
        // Video Wall 2x2 monitor grid
        make_custom_device(
            "cctv_videowall",
            "Monitor / Video Wall",
            "مانیتور / ویدئووال",
            StencilCategory::CctvSecurity,
            &["monitor", "videowall", "مانیتور"],
            150.0,
            92.0,
            None,
            Some(85),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.06,
                    nw: 0.44,
                    nh: 0.40,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.52,
                    ny: 0.06,
                    nw: 0.44,
                    nh: 0.40,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.50,
                    nw: 0.44,
                    nh: 0.40,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.52,
                    ny: 0.50,
                    nw: 0.44,
                    nh: 0.40,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
            ],
            vec![port(
                "hdmi",
                "HDMI",
                0.50,
                0.94,
                PortDirection::Bottom,
                PortKind::Generic,
            )],
        ),
        // D. Access Control & Security (distinct hardware silhouettes)
        make_custom_device(
            "ac_card_reader",
            "RFID Card Reader",
            "کارت‌خوان RFID",
            StencilCategory::AccessControl,
            &["rfid", "reader", "کارت خوان"],
            54.0,
            74.0,
            None,
            Some(4),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.14,
                    ny: 0.06,
                    nw: 0.72,
                    nh: 0.88,
                    radius: 7.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.46,
                    nr: 0.22,
                    fill_token: None,
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.50,
                    ncy: 0.18,
                    min_zoom: 0.45,
                },
            ],
            vec![port(
                "wiegand",
                "WG",
                0.50,
                0.94,
                PortDirection::Bottom,
                PortKind::Serial,
            )],
        ),
        make_custom_device(
            "ac_fingerprint",
            "Fingerprint Terminal",
            "دستگاه اثرانگشت",
            StencilCategory::AccessControl,
            &["fingerprint", "biometric", "اثرانگشت"],
            66.0,
            82.0,
            None,
            Some(6),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.08,
                    ny: 0.06,
                    nw: 0.84,
                    nh: 0.88,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.18,
                    ny: 0.14,
                    nw: 0.64,
                    nh: 0.30,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.68,
                    nr: 0.18,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
            ],
            vec![port(
                "eth",
                "LAN",
                0.50,
                0.94,
                PortDirection::Bottom,
                PortKind::Rj45,
            )],
        ),
        make_custom_device(
            "ac_face",
            "Face Recognition Terminal",
            "تشخیص چهره",
            StencilCategory::AccessControl,
            &["face", "biometric", "تشخیص چهره"],
            68.0,
            88.0,
            None,
            Some(10),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.08,
                    ny: 0.04,
                    nw: 0.84,
                    nh: 0.92,
                    radius: 8.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::CameraLens {
                    ncx: 0.50,
                    ncy: 0.24,
                    nr: 0.14,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.16,
                    ny: 0.42,
                    nw: 0.68,
                    nh: 0.46,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.35,
                },
            ],
            vec![port(
                "eth_poe",
                "PoE",
                0.50,
                0.96,
                PortDirection::Bottom,
                PortKind::Rj45Poe,
            )],
        ),
        make_custom_device(
            "ac_door_ctrl",
            "Door Access Controller",
            "کنترلر تردد درب",
            StencilCategory::AccessControl,
            &["controller", "door", "کنترلر درب"],
            116.0,
            68.0,
            None,
            Some(15),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.08,
                    nw: 0.92,
                    nh: 0.84,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::PortRow {
                    nx: 0.12,
                    ny: 0.64,
                    nw: 0.76,
                    nh: 0.20,
                    count: 6,
                    kind: PortKind::Serial,
                    min_zoom: 0.4,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.18,
                    ncy: 0.26,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.30,
                    ncy: 0.26,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "eth",
                    "LAN",
                    0.04,
                    0.50,
                    PortDirection::Left,
                    PortKind::Rj45,
                ),
                port(
                    "lock",
                    "LOCK",
                    0.96,
                    0.50,
                    PortDirection::Right,
                    PortKind::Serial,
                ),
            ],
        ),
        make_custom_device(
            "ac_maglock",
            "Magnetic Lock",
            "قفل مگنتی",
            StencilCategory::AccessControl,
            &["maglock", "lock", "قفل مگنت"],
            110.0,
            34.0,
            None,
            Some(6),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.14,
                    nw: 0.92,
                    nh: 0.72,
                    radius: 3.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("danger".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.08,
                    ny1: 0.50,
                    nx2: 0.92,
                    ny2: 0.50,
                    stroke_token: "danger".into(),
                    width: 2.0,
                    min_zoom: 0.35,
                },
            ],
            vec![port(
                "pwr",
                "12V",
                0.04,
                0.50,
                PortDirection::Left,
                PortKind::Power,
            )],
        ),
        make_custom_device(
            "ac_exit_btn",
            "Exit Push Button",
            "شاسی خروج",
            StencilCategory::AccessControl,
            &["exit", "button", "شاسی خروج"],
            52.0,
            52.0,
            None,
            None,
            vec![
                VectorPrimitive::Rect {
                    nx: 0.10,
                    ny: 0.10,
                    nw: 0.80,
                    nh: 0.80,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("success".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.24,
                    fill_token: Some("success".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
            ],
            vec![port(
                "sw",
                "NO/NC",
                0.50,
                0.90,
                PortDirection::Bottom,
                PortKind::Serial,
            )],
        ),
        make_custom_device(
            "ac_alarm_panel",
            "Alarm Control Panel",
            "پنل مرکزی دزدگیر",
            StencilCategory::AccessControl,
            &["alarm", "panel", "دزدگیر"],
            110.0,
            82.0,
            None,
            Some(20),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.06,
                    ny: 0.06,
                    nw: 0.88,
                    nh: 0.88,
                    radius: 5.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("danger".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.16,
                    ny: 0.16,
                    nw: 0.68,
                    nh: 0.26,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("danger".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.18,
                    ny: 0.54,
                    nw: 0.64,
                    nh: 0.28,
                    count: 4,
                    kind: PortKind::Generic,
                    min_zoom: 0.4,
                },
            ],
            vec![
                port(
                    "eth",
                    "LAN",
                    0.06,
                    0.50,
                    PortDirection::Left,
                    PortKind::Rj45,
                ),
                port(
                    "zone",
                    "ZONE",
                    0.94,
                    0.50,
                    PortDirection::Right,
                    PortKind::Serial,
                ),
            ],
        ),
        make_custom_device(
            "ac_pir",
            "PIR Motion Sensor",
            "سنسور حرکتی PIR",
            StencilCategory::AccessControl,
            &["pir", "motion", "سنسور"],
            52.0,
            68.0,
            None,
            Some(1),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.16,
                    ny: 0.08,
                    nw: 0.68,
                    nh: 0.84,
                    radius: 10.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("warning".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.26,
                    ny: 0.30,
                    nw: 0.48,
                    nh: 0.44,
                    radius: 6.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("warning".into()),
                    min_zoom: 0.35,
                },
            ],
            vec![port(
                "zone",
                "ZN",
                0.50,
                0.92,
                PortDirection::Bottom,
                PortKind::Serial,
            )],
        ),
        make_custom_device(
            "ac_siren",
            "Alarm Siren / Strobe",
            "آژیر و فلاشر",
            StencilCategory::AccessControl,
            &["siren", "strobe", "آژیر"],
            64.0,
            56.0,
            None,
            Some(5),
            vec![
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.42,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("danger".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.50,
                    nr: 0.22,
                    fill_token: Some("danger".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
            ],
            vec![port(
                "pwr",
                "12V",
                0.50,
                0.92,
                PortDirection::Bottom,
                PortKind::Power,
            )],
        ),
        make_custom_device(
            "ac_intercom",
            "IP Video Intercom",
            "آیفون تصویری IP",
            StencilCategory::AccessControl,
            &["intercom", "آیفون"],
            64.0,
            92.0,
            None,
            Some(8),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.10,
                    ny: 0.04,
                    nw: 0.80,
                    nh: 0.92,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::CameraLens {
                    ncx: 0.50,
                    ncy: 0.22,
                    nr: 0.13,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.26,
                    ny1: 0.50,
                    nx2: 0.74,
                    ny2: 0.50,
                    stroke_token: "muted".into(),
                    width: 2.0,
                    min_zoom: 0.4,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.76,
                    nr: 0.11,
                    fill_token: Some("accent".into()),
                    stroke_token: None,
                    min_zoom: 0.4,
                },
            ],
            vec![port(
                "eth_poe",
                "PoE",
                0.50,
                0.96,
                PortDirection::Bottom,
                PortKind::Rj45Poe,
            )],
        ),
        // E. Server & Storage (Rack Server 2U, Tower Server, NAS, SAN, DB, VM, Cloud)
        make_custom_device(
            "server_rack_2u",
            "Rack Server 2U",
            "سرور رکمونت 2U",
            StencilCategory::ServerStorage,
            &["server", "2u", "سرور"],
            250.0,
            66.0,
            Some(2),
            Some(420),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.025,
                    ncy: 0.25,
                    min_zoom: 0.5,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.025,
                    ncy: 0.75,
                    min_zoom: 0.5,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.975,
                    ncy: 0.25,
                    min_zoom: 0.5,
                },
                VectorPrimitive::RackScrew {
                    ncx: 0.975,
                    ncy: 0.75,
                    min_zoom: 0.5,
                },
                VectorPrimitive::PortRow {
                    nx: 0.07,
                    ny: 0.16,
                    nw: 0.72,
                    nh: 0.30,
                    count: 4,
                    kind: PortKind::Generic,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.07,
                    ny: 0.54,
                    nw: 0.72,
                    nh: 0.30,
                    count: 4,
                    kind: PortKind::Generic,
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.87,
                    ncy: 0.30,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.87,
                    ncy: 0.55,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "nic1",
                    "NIC1",
                    0.85,
                    1.0,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "nic2",
                    "NIC2",
                    0.93,
                    1.0,
                    PortDirection::Right,
                    PortKind::Rj45,
                ),
                port(
                    "sfp1",
                    "10G",
                    0.96,
                    0.50,
                    PortDirection::Right,
                    PortKind::Sfp,
                ),
            ],
        ),
        make_custom_device(
            "server_tower",
            "Tower Server",
            "سرور ایستاده",
            StencilCategory::ServerStorage,
            &["tower", "server", "سرور ایستاده"],
            84.0,
            114.0,
            None,
            Some(350),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.12,
                    ny: 0.04,
                    nw: 0.76,
                    nh: 0.92,
                    radius: 5.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.22,
                    ny: 0.14,
                    nw: 0.56,
                    nh: 0.14,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.22,
                    ny: 0.34,
                    nw: 0.56,
                    nh: 0.14,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.24,
                    ny1: 0.62,
                    nx2: 0.76,
                    ny2: 0.62,
                    stroke_token: "muted".into(),
                    width: 1.5,
                    min_zoom: 0.45,
                },
                VectorPrimitive::Line {
                    nx1: 0.24,
                    ny1: 0.72,
                    nx2: 0.76,
                    ny2: 0.72,
                    stroke_token: "muted".into(),
                    width: 1.5,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.72,
                    ncy: 0.84,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "nic1",
                    "NIC1",
                    0.12,
                    0.78,
                    PortDirection::Left,
                    PortKind::Rj45,
                ),
                port(
                    "nic2",
                    "NIC2",
                    0.88,
                    0.78,
                    PortDirection::Right,
                    PortKind::Rj45,
                ),
            ],
        ),
        // Desktop 2/4-Bay NAS (ref: Synology DS224+/DS923+): vertical drive bay doors + status LEDs
        make_custom_device(
            "storage_nas",
            "NAS Storage",
            "ذخیره‌ساز NAS",
            StencilCategory::ServerStorage,
            &["nas", "storage", "ذخیره ساز"],
            94.0,
            82.0,
            None,
            Some(55),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.06,
                    ny: 0.08,
                    nw: 0.88,
                    nh: 0.84,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.14,
                    ny: 0.18,
                    nw: 0.18,
                    nh: 0.64,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.36,
                    ny: 0.18,
                    nw: 0.18,
                    nh: 0.64,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.58,
                    ny: 0.18,
                    nw: 0.18,
                    nh: 0.64,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.84,
                    ncy: 0.26,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.84,
                    ncy: 0.42,
                    min_zoom: 0.45,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.84,
                    ncy: 0.58,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "lan1",
                    "LAN1",
                    0.35,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
                port(
                    "lan2",
                    "LAN2",
                    0.65,
                    0.92,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
            ],
        ),
        make_custom_device(
            "storage_san",
            "SAN Array 2U",
            "استوریج SAN",
            StencilCategory::ServerStorage,
            &["san", "iscsi", "استوریج"],
            240.0,
            62.0,
            Some(2),
            Some(380),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::PortRow {
                    nx: 0.06,
                    ny: 0.16,
                    nw: 0.88,
                    nh: 0.30,
                    count: 6,
                    kind: PortKind::Generic,
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.06,
                    ny: 0.54,
                    nw: 0.88,
                    nh: 0.30,
                    count: 6,
                    kind: PortKind::Generic,
                    min_zoom: 0.35,
                },
            ],
            vec![
                port("sfp1", "FC1", 0.0, 0.50, PortDirection::Left, PortKind::Sfp),
                port(
                    "sfp2",
                    "FC2",
                    1.0,
                    0.50,
                    PortDirection::Right,
                    PortKind::Sfp,
                ),
            ],
        ),
        make_custom_device(
            "server_db",
            "Database Server",
            "سرور دیتابیس",
            StencilCategory::ServerStorage,
            &["database", "sql", "دیتابیس"],
            84.0,
            88.0,
            None,
            Some(260),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.12,
                    ny: 0.16,
                    nw: 0.76,
                    nh: 0.68,
                    radius: 10.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.14,
                    ny1: 0.38,
                    nx2: 0.86,
                    ny2: 0.38,
                    stroke_token: "cyan".into(),
                    width: 1.8,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.14,
                    ny1: 0.60,
                    nx2: 0.86,
                    ny2: 0.60,
                    stroke_token: "cyan".into(),
                    width: 1.8,
                    min_zoom: 0.35,
                },
            ],
            vec![port(
                "eth1",
                "ETH1",
                0.50,
                0.88,
                PortDirection::Bottom,
                PortKind::Rj45,
            )],
        ),
        make_custom_device(
            "server_vm",
            "Virtual Machine / Hypervisor",
            "ماشین مجازی VM",
            StencilCategory::ServerStorage,
            &["vm", "hypervisor", "مجازی"],
            96.0,
            74.0,
            None,
            None,
            vec![
                VectorPrimitive::Rect {
                    nx: 0.06,
                    ny: 0.08,
                    nw: 0.54,
                    nh: 0.54,
                    radius: 5.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.40,
                    ny: 0.36,
                    nw: 0.54,
                    nh: 0.54,
                    radius: 5.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
            ],
            vec![port(
                "vnic",
                "vNIC",
                0.06,
                0.50,
                PortDirection::Left,
                PortKind::Rj45,
            )],
        ),
        make_custom_device(
            "server_cloud",
            "Cloud / Internet",
            "اینترنت / ابر",
            StencilCategory::ServerStorage,
            &["cloud", "internet", "ابر", "اینترنت"],
            124.0,
            72.0,
            None,
            None,
            vec![
                VectorPrimitive::Circle {
                    ncx: 0.30,
                    ncy: 0.56,
                    nr: 0.28,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.52,
                    ncy: 0.42,
                    nr: 0.34,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.72,
                    ncy: 0.56,
                    nr: 0.26,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
            ],
            vec![port(
                "wan",
                "ISP",
                0.50,
                0.88,
                PortDirection::Bottom,
                PortKind::Fiber,
            )],
        ),
        // F. Endpoints (Desktop PC, Laptop, Mobile, Printer, IP Phone, IoT, Smart TV)
        // Desktop PC: widescreen monitor + stand + side mini-tower
        make_custom_device(
            "endpoint_pc",
            "Desktop PC",
            "کامپیوتر رومیزی",
            StencilCategory::Endpoints,
            &["pc", "desktop", "کامپیوتر"],
            108.0,
            74.0,
            None,
            Some(180),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.08,
                    nw: 0.62,
                    nh: 0.58,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.09,
                    ny: 0.14,
                    nw: 0.52,
                    nh: 0.44,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.35,
                    ny1: 0.66,
                    nx2: 0.35,
                    ny2: 0.84,
                    stroke_token: "muted".into(),
                    width: 2.4,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.20,
                    ny1: 0.84,
                    nx2: 0.50,
                    ny2: 0.84,
                    stroke_token: "muted".into(),
                    width: 2.4,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.72,
                    ny: 0.12,
                    nw: 0.24,
                    nh: 0.76,
                    radius: 3.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.84,
                    ncy: 0.26,
                    min_zoom: 0.45,
                },
            ],
            vec![port(
                "eth",
                "LAN",
                0.04,
                0.50,
                PortDirection::Left,
                PortKind::Rj45,
            )],
        ),
        // Laptop: clamshell screen + wider keyboard base deck
        make_custom_device(
            "endpoint_laptop",
            "Laptop",
            "لپ‌تاپ",
            StencilCategory::Endpoints,
            &["laptop", "لپ تاپ"],
            106.0,
            68.0,
            None,
            Some(65),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.14,
                    ny: 0.08,
                    nw: 0.72,
                    nh: 0.58,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.20,
                    ny: 0.14,
                    nw: 0.60,
                    nh: 0.44,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.68,
                    nw: 0.92,
                    nh: 0.20,
                    radius: 4.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
            ],
            vec![
                port(
                    "wifi",
                    "Wi-Fi",
                    0.04,
                    0.50,
                    PortDirection::Left,
                    PortKind::Wireless,
                ),
                port(
                    "eth",
                    "LAN",
                    0.50,
                    0.88,
                    PortDirection::Bottom,
                    PortKind::Rj45,
                ),
            ],
        ),
        make_custom_device(
            "endpoint_mobile",
            "Mobile / Tablet",
            "موبایل / تبلت",
            StencilCategory::Endpoints,
            &["mobile", "tablet", "موبایل"],
            52.0,
            80.0,
            None,
            Some(10),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.16,
                    ny: 0.06,
                    nw: 0.68,
                    nh: 0.88,
                    radius: 8.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.24,
                    ny: 0.16,
                    nw: 0.52,
                    nh: 0.64,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.87,
                    nr: 0.05,
                    fill_token: Some("muted".into()),
                    stroke_token: None,
                    min_zoom: 0.45,
                },
            ],
            vec![port(
                "wifi",
                "Wi-Fi",
                0.16,
                0.50,
                PortDirection::Left,
                PortKind::Wireless,
            )],
        ),
        // Network Printer: top paper input tray, body chassis, front output slot
        make_custom_device(
            "endpoint_printer",
            "Network Printer",
            "پرینتر شبکه",
            StencilCategory::Endpoints,
            &["printer", "پرینتر"],
            98.0,
            74.0,
            None,
            Some(120),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.22,
                    ny: 0.06,
                    nw: 0.56,
                    nh: 0.26,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("muted".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.06,
                    ny: 0.30,
                    nw: 0.88,
                    nh: 0.42,
                    radius: 5.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.24,
                    ny: 0.66,
                    nw: 0.52,
                    nh: 0.26,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.82,
                    ncy: 0.44,
                    min_zoom: 0.45,
                },
            ],
            vec![port(
                "eth",
                "LAN",
                0.06,
                0.50,
                PortDirection::Left,
                PortKind::Rj45,
            )],
        ),
        // VoIP IP Phone: left handset + right LCD screen & keypad
        make_custom_device(
            "endpoint_ip_phone",
            "IP Phone (VoIP)",
            "تلفن تحت شبکه IP",
            StencilCategory::Endpoints,
            &["phone", "voip", "تلفن"],
            88.0,
            68.0,
            None,
            Some(7),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.06,
                    ny: 0.10,
                    nw: 0.88,
                    nh: 0.80,
                    radius: 6.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.12,
                    ny: 0.18,
                    nw: 0.20,
                    nh: 0.64,
                    radius: 6.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.40,
                    ny: 0.18,
                    nw: 0.46,
                    nh: 0.28,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.35,
                },
                VectorPrimitive::PortRow {
                    nx: 0.40,
                    ny: 0.56,
                    nw: 0.46,
                    nh: 0.24,
                    count: 4,
                    kind: PortKind::Generic,
                    min_zoom: 0.45,
                },
            ],
            vec![
                port(
                    "eth_poe",
                    "PoE",
                    0.06,
                    0.50,
                    PortDirection::Left,
                    PortKind::Rj45Poe,
                ),
                port(
                    "pc_pass",
                    "PC",
                    0.94,
                    0.50,
                    PortDirection::Right,
                    PortKind::Rj45,
                ),
            ],
        ),
        // IoT Device: compact hub with top antenna + LED
        make_custom_device(
            "endpoint_iot",
            "IoT Device",
            "تجهیز IoT",
            StencilCategory::Endpoints,
            &["iot", "sensor", "هوشمند"],
            72.0,
            58.0,
            None,
            Some(4),
            vec![
                VectorPrimitive::Line {
                    nx1: 0.50,
                    ny1: 0.26,
                    nx2: 0.50,
                    ny2: 0.04,
                    stroke_token: "violet".into(),
                    width: 2.2,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Circle {
                    ncx: 0.50,
                    ncy: 0.06,
                    nr: 0.07,
                    fill_token: Some("cyan".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Rect {
                    nx: 0.12,
                    ny: 0.26,
                    nw: 0.76,
                    nh: 0.64,
                    radius: 8.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.50,
                    ncy: 0.58,
                    min_zoom: 0.45,
                },
            ],
            vec![port(
                "wifi",
                "Wi-Fi",
                0.12,
                0.58,
                PortDirection::Left,
                PortKind::Wireless,
            )],
        ),
        // Smart TV: wide thin bezel screen + center pedestal stand
        make_custom_device(
            "endpoint_tv",
            "Smart TV / Display",
            "تلویزیون هوشمند",
            StencilCategory::Endpoints,
            &["tv", "display", "تلویزیون"],
            124.0,
            74.0,
            None,
            Some(95),
            vec![
                VectorPrimitive::Rect {
                    nx: 0.04,
                    ny: 0.06,
                    nw: 0.92,
                    nh: 0.68,
                    radius: 4.0,
                    fill_token: Some("surface".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::Rect {
                    nx: 0.09,
                    ny: 0.12,
                    nw: 0.82,
                    nh: 0.56,
                    radius: 2.0,
                    fill_token: Some("surface_alt".into()),
                    stroke_token: None,
                    min_zoom: 0.35,
                },
                VectorPrimitive::Line {
                    nx1: 0.50,
                    ny1: 0.74,
                    nx2: 0.50,
                    ny2: 0.90,
                    stroke_token: "muted".into(),
                    width: 3.0,
                    min_zoom: 0.0,
                },
                VectorPrimitive::Line {
                    nx1: 0.30,
                    ny1: 0.90,
                    nx2: 0.70,
                    ny2: 0.90,
                    stroke_token: "muted".into(),
                    width: 3.0,
                    min_zoom: 0.0,
                },
            ],
            vec![
                port(
                    "eth",
                    "LAN",
                    0.04,
                    0.45,
                    PortDirection::Left,
                    PortKind::Rj45,
                ),
                port(
                    "wifi",
                    "Wi-Fi",
                    0.96,
                    0.45,
                    PortDirection::Right,
                    PortKind::Wireless,
                ),
            ],
        ),
    ];
    let mut all = base;
    all.extend(build_fiber_optic_stencils());
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn switch_24p_and_48p_follow_odd_top_even_bottom_numbering() {
        for (id, count) in [("switch_24p_poe", 24u16), ("switch_48p_l3", 48u16)] {
            let sw = find_stencil(id).expect("switch stencil");
            for n in 1..=count {
                let p = sw
                    .ports
                    .iter()
                    .find(|pt| pt.id == format!("Gi1/0/{n}"))
                    .unwrap_or_else(|| panic!("{id} missing port Gi1/0/{n}"));
                if n % 2 == 1 {
                    assert!(
                        p.ny < 0.5,
                        "{id} odd port {n} must be on top row (ny < 0.5)"
                    );
                } else {
                    assert!(
                        p.ny > 0.5,
                        "{id} even port {n} must be on bottom row (ny > 0.5)"
                    );
                }
            }
        }
    }

    #[test]
    fn every_stencil_has_unique_primitives_and_valid_unique_ports() {
        let all = builtin_stencils();
        assert!(all.len() >= 45);
        for (i, a) in all.iter().enumerate() {
            assert!(
                !a.primitives.is_empty(),
                "stencil {} has empty primitives",
                a.id
            );
            let mut port_ids = HashSet::new();
            for p in &a.ports {
                assert!(
                    port_ids.insert(p.id.as_str()),
                    "duplicate port id '{}' on stencil {}",
                    p.id,
                    a.id
                );
                assert!(
                    (0.0..=1.0).contains(&p.nx) && (0.0..=1.0).contains(&p.ny),
                    "port '{}' on {} out of normalized bounds ({}, {})",
                    p.id,
                    a.id,
                    p.nx,
                    p.ny
                );
            }
            for b in &all[i + 1..] {
                assert_ne!(
                    a.primitives, b.primitives,
                    "stencils {} and {} share identical primitives",
                    a.id, b.id
                );
            }
        }
    }

    #[test]
    fn every_camera_stencil_has_unique_primitives_and_lens() {
        let cams: Vec<&StencilDef> = builtin_stencils()
            .iter()
            .filter(|s| s.id.starts_with("cam_"))
            .collect();
        assert!(cams.len() >= 7, "expected at least 7 cam_* stencils");
        for a in &cams {
            assert!(
                a.primitives
                    .iter()
                    .any(|p| matches!(p, VectorPrimitive::CameraLens { .. })),
                "camera {} must include a CameraLens primitive for FOV alignment",
                a.id
            );
        }
    }

    #[test]
    fn bilingual_search_finds_persian_and_english_stencils() {
        let cams = search_stencils("دوربین", None);
        assert!(cams.len() >= 7);
        let racks = search_stencils("42u", Some(StencilCategory::RackInfrastructure));
        assert_eq!(racks.len(), 1);
    }

    #[test]
    fn wireless_stencils_are_registered_with_radio_ports_and_bilingual_search() {
        let required_ids = [
            "ap_ceiling",
            "wifi_router",
            "radio_ptp",
            "wifi_mesh_node",
            "cellular_cpe_5g",
            "wireless_smartphone",
            "wireless_tablet",
            "wireless_laptop",
            "wireless_iot_sensor",
            "cam_wireless",
        ];
        for id in required_ids {
            let st = find_stencil(id).unwrap_or_else(|| panic!("missing wireless stencil {id}"));
            assert_eq!(
                st.category,
                StencilCategory::Wireless,
                "stencil {id} should be in Wireless category"
            );
            assert!(
                st.ports.iter().any(|p| p.kind == PortKind::Wireless),
                "stencil {id} must define at least one Wireless radio port"
            );
        }
        let wcam = find_stencil("cam_wireless").expect("cam_wireless");
        assert!(wcam.supports_fov, "cam_wireless should support FOV cones");

        let fa_results = search_stencils("وایرلس", Some(StencilCategory::Wireless));
        assert!(
            fa_results.len() >= 8,
            "Persian search for وایرلس should match wireless stencils"
        );
        let en_results = search_stencils("mesh", Some(StencilCategory::Wireless));
        assert_eq!(en_results.len(), 1);
        assert_eq!(en_results[0].id, "wifi_mesh_node");
    }

    #[test]
    fn fiber_optic_stencils_are_registered_with_fiber_ports_and_bilingual_search() {
        let required_ids = [
            "fiber_olt_16",
            "fiber_ont_4p",
            "fiber_odf_24",
            "fiber_odf_48",
            "fiber_splice_closure",
            "fiber_fat_box",
            "fiber_splitter_1x8",
            "fiber_media_converter",
            "fiber_core_switch",
            "fiber_wall_outlet",
        ];
        for id in required_ids {
            let st = find_stencil(id).unwrap_or_else(|| panic!("missing fiber stencil {id}"));
            assert_eq!(st.category, StencilCategory::FiberOptic);
            assert!(
                st.ports
                    .iter()
                    .any(|p| matches!(p.kind, PortKind::Fiber | PortKind::Sfp)),
                "fiber stencil {id} must have at least one Fiber or SFP port"
            );
        }
        let fa = search_stencils("فیبر", Some(StencilCategory::FiberOptic));
        assert_eq!(fa.len(), 10);
        let en = search_stencils("olt", Some(StencilCategory::FiberOptic));
        assert_eq!(en.len(), 1);
        assert_eq!(en[0].id, "fiber_olt_16");
    }

    #[test]
    fn milestone2_cctv_catalog_has_dome_bullet_fixed_motorized_and_only_32_64_nvr() {
        let required_cams = [
            ("cam_dome_5mp", 5, Some(LensKind::Fixed)),
            ("cam_dome_8mp", 8, Some(LensKind::Fixed)),
            ("cam_bullet_5mp_fixed", 5, Some(LensKind::Fixed)),
            ("cam_bullet_5mp_motorized", 5, Some(LensKind::Motorized)),
            ("cam_bullet_8mp_fixed", 8, Some(LensKind::Fixed)),
            ("cam_bullet_8mp_motorized", 8, Some(LensKind::Motorized)),
        ];
        for (id, mp, lens) in required_cams {
            let st = find_stencil(id).unwrap_or_else(|| panic!("missing camera stencil {id}"));
            let spec = st
                .cctv_spec
                .as_ref()
                .unwrap_or_else(|| panic!("missing cctv_spec on {id}"));
            assert_eq!(spec.resolution_mp, mp);
            assert_eq!(spec.lens_kind, lens);
            assert!(spec.fov_deg > 0.0 && spec.effective_range_m > 0.0);
            assert!(spec.default_bitrate_mbps > 0.0 && spec.poe_watts > 0);
        }

        // Only 32CH and 64CH NVRs exist in the built-in catalog; NVR 16CH is completely removed.
        let nvr_ids: Vec<&str> = builtin_stencils()
            .iter()
            .filter(|s| s.id.starts_with("nvr_"))
            .map(|s| s.id.as_str())
            .collect();
        assert_eq!(nvr_ids, vec!["nvr_32ch", "nvr_64ch"]);
        assert_eq!(
            find_stencil("nvr_32ch")
                .unwrap()
                .cctv_spec
                .as_ref()
                .unwrap()
                .nvr_channels,
            Some(32)
        );
        assert_eq!(
            find_stencil("nvr_64ch")
                .unwrap()
                .cctv_spec
                .as_ref()
                .unwrap()
                .nvr_channels,
            Some(64)
        );
    }
}
