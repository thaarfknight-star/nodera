//! Lazy-loaded built-in vector Stencil Library (Milestone 2 hardware set:
//! 19" Racks, Switches with real numbered ports, Routers/Firewalls, Patch Panels,
//! UPS/PDU, and CCTV Bullet/Dome/PTZ/Fisheye/NVR with vector FOV cones).
//!
//! Zero raster images; every stencil is pure data composed from shared hardware
//! primitives (`PortRow`, `LedDot`, `RackScrew`, `CameraLens`, `Rect`, `Circle`).

use std::sync::OnceLock;

use crate::geometry::Size;
use crate::stencil::{
    PortDef, PortDirection, PortKind, StencilCategory, StencilDef, VectorPrimitive,
};

static BUILTIN_LIBRARY: OnceLock<Vec<StencilDef>> = OnceLock::new();

/// Return the lazy-initialized built-in stencil library.
pub fn builtin_stencils() -> &'static [StencilDef] {
    BUILTIN_LIBRARY.get_or_init(build_builtin_stencils)
}

/// Look up a stencil by its canonical ID (e.g. `"switch_24p_poe"`).
pub fn find_stencil(id: &str) -> Option<&'static StencilDef> {
    builtin_stencils().iter().find(|s| s.id == id)
}

/// Fast bilingual search across English/Persian names and keywords.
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

fn make_port_row_defs(count: u16, kind: PortKind, prefix: &str, ny: f32) -> Vec<PortDef> {
    let mut ports = Vec::with_capacity(count as usize);
    for i in 0..count {
        let nx = 0.12 + (i as f32 + 0.5) / (count as f32) * 0.72;
        ports.push(PortDef {
            id: format!("{prefix}{}", i + 1),
            label: format!("{prefix}{}", i + 1),
            nx,
            ny,
            direction: if ny < 0.5 {
                PortDirection::Top
            } else {
                PortDirection::Bottom
            },
            kind,
        });
    }
    ports
}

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
    let mut ports = make_port_row_defs(port_count, kind, "P", 0.78);
    // Add 2 SFP uplink ports on the right
    ports.push(PortDef {
        id: "SFP1".into(),
        label: "SFP1".into(),
        nx: 0.89,
        ny: 0.5,
        direction: PortDirection::Right,
        kind: PortKind::Sfp,
    });
    ports.push(PortDef {
        id: "SFP2".into(),
        label: "SFP2".into(),
        nx: 0.94,
        ny: 0.5,
        direction: PortDirection::Right,
        kind: PortKind::Sfp,
    });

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
        default_size: Size::new(220.0, 42.0),
        rack_units: Some(1),
        default_watts: Some(watts),
        supports_fov: false,
        primitives: vec![
            VectorPrimitive::Rect {
                nx: 0.0,
                ny: 0.0,
                nw: 1.0,
                nh: 1.0,
                radius: 4.0,
                fill_token: Some("chassis".into()),
                stroke_token: Some("accent".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.03,
                ncy: 0.28,
                min_zoom: 0.7,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.03,
                ncy: 0.72,
                min_zoom: 0.7,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.97,
                ncy: 0.28,
                min_zoom: 0.7,
            },
            VectorPrimitive::RackScrew {
                ncx: 0.97,
                ncy: 0.72,
                min_zoom: 0.7,
            },
            VectorPrimitive::LedDot {
                ncx: 0.08,
                ncy: 0.35,
                min_zoom: 0.5,
            },
            VectorPrimitive::PortRow {
                nx: 0.12,
                ny: 0.42,
                nw: 0.72,
                nh: 0.44,
                count: port_count,
                kind,
                min_zoom: 0.65,
            },
            VectorPrimitive::PortRow {
                nx: 0.86,
                ny: 0.32,
                nw: 0.09,
                nh: 0.46,
                count: 2,
                kind: PortKind::Sfp,
                min_zoom: 0.65,
            },
        ],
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
        primitives: vec![
            VectorPrimitive::Rect {
                nx: 0.0,
                ny: 0.0,
                nw: 1.0,
                nh: 1.0,
                radius: 6.0,
                fill_token: Some("rack_bg".into()),
                stroke_token: Some("border".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::Line {
                nx1: 0.06,
                ny1: 0.06,
                nx2: 0.06,
                ny2: 0.97,
                stroke_token: "border".into(),
                width: 1.2,
                min_zoom: 0.4,
            },
            VectorPrimitive::Line {
                nx1: 0.94,
                ny1: 0.06,
                nx2: 0.94,
                ny2: 0.97,
                stroke_token: "border".into(),
                width: 1.2,
                min_zoom: 0.4,
            },
        ],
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

fn make_camera(id: &str, name_en: &str, name_fa: &str, is_dome: bool) -> StencilDef {
    let prims = if is_dome {
        vec![
            VectorPrimitive::Circle {
                ncx: 0.5,
                ncy: 0.5,
                nr: 0.46,
                fill_token: Some("chassis".into()),
                stroke_token: Some("cyan".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::CameraLens {
                ncx: 0.5,
                ncy: 0.5,
                nr: 0.22,
                min_zoom: 0.5,
            },
            VectorPrimitive::LedDot {
                ncx: 0.74,
                ncy: 0.28,
                min_zoom: 0.65,
            },
        ]
    } else {
        vec![
            VectorPrimitive::Rect {
                nx: 0.08,
                ny: 0.22,
                nw: 0.76,
                nh: 0.56,
                radius: 6.0,
                fill_token: Some("chassis".into()),
                stroke_token: Some("cyan".into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::CameraLens {
                ncx: 0.84,
                ncy: 0.5,
                nr: 0.16,
                min_zoom: 0.45,
            },
            VectorPrimitive::LedDot {
                ncx: 0.22,
                ncy: 0.36,
                min_zoom: 0.65,
            },
        ]
    };

    StencilDef {
        id: id.into(),
        name_en: name_en.into(),
        name_fa: name_fa.into(),
        category: StencilCategory::CctvSecurity,
        keywords: vec![
            "cctv".into(),
            "camera".into(),
            "دوربین".into(),
            "مداربسته".into(),
            id.into(),
        ],
        default_size: if is_dome {
            Size::new(56.0, 56.0)
        } else {
            Size::new(72.0, 44.0)
        },
        rack_units: None,
        default_watts: Some(12),
        supports_fov: true,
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
fn make_simple_stencil(
    id: &str,
    name_en: &str,
    name_fa: &str,
    category: StencilCategory,
    keywords: &[&str],
    w: f32,
    h: f32,
    rack_u: Option<u8>,
    watts: Option<u16>,
    stroke_token: &str,
    port_kind: PortKind,
) -> StencilDef {
    StencilDef {
        id: id.into(),
        name_en: name_en.into(),
        name_fa: name_fa.into(),
        category,
        keywords: keywords.iter().map(|s| (*s).to_string()).collect(),
        default_size: Size::new(w, h),
        rack_units: rack_u,
        default_watts: watts,
        supports_fov: false,
        primitives: vec![
            VectorPrimitive::Rect {
                nx: 0.0,
                ny: 0.0,
                nw: 1.0,
                nh: 1.0,
                radius: 6.0,
                fill_token: Some("chassis".into()),
                stroke_token: Some(stroke_token.into()),
                min_zoom: 0.0,
            },
            VectorPrimitive::LedDot {
                ncx: 0.12,
                ncy: 0.3,
                min_zoom: 0.5,
            },
        ],
        ports: vec![
            PortDef {
                id: "left".into(),
                label: "IN".into(),
                nx: 0.0,
                ny: 0.5,
                direction: PortDirection::Left,
                kind: port_kind,
            },
            PortDef {
                id: "right".into(),
                label: "OUT".into(),
                nx: 1.0,
                ny: 0.5,
                direction: PortDirection::Right,
                kind: port_kind,
            },
        ],
    }
}

fn build_builtin_stencils() -> Vec<StencilDef> {
    let mut list = vec![
        // A. Rack & Infrastructure
        make_rack("rack_6u", 6, true),
        make_rack("rack_9u", 9, true),
        make_rack("rack_12u", 12, true),
        make_rack("rack_42u", 42, false),
        StencilDef {
            id: "patch_panel_24".into(),
            name_en: "Patch Panel 24P".into(),
            name_fa: "پچ پنل ۲۴ پورت".into(),
            category: StencilCategory::RackInfrastructure,
            keywords: vec!["patch".into(), "پچ پنل".into(), "24".into()],
            default_size: Size::new(220.0, 36.0),
            rack_units: Some(1),
            default_watts: Some(0),
            supports_fov: false,
            primitives: vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 3.0,
                    fill_token: Some("chassis".into()),
                    stroke_token: Some("border".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::PortRow {
                    nx: 0.08,
                    ny: 0.25,
                    nw: 0.84,
                    nh: 0.52,
                    count: 24,
                    kind: PortKind::Rj45,
                    min_zoom: 0.65,
                },
            ],
            ports: make_port_row_defs(24, PortKind::Rj45, "PP", 0.5),
        },
        StencilDef {
            id: "ups_2u".into(),
            name_en: "Rack UPS 2U".into(),
            name_fa: "یوپی‌اس رک ۲U".into(),
            category: StencilCategory::RackInfrastructure,
            keywords: vec!["ups".into(), "برق".into(), "یوپی‌اس".into()],
            default_size: Size::new(220.0, 62.0),
            rack_units: Some(2),
            default_watts: Some(45),
            supports_fov: false,
            primitives: vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("chassis".into()),
                    stroke_token: Some("violet".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.12,
                    ncy: 0.5,
                    min_zoom: 0.5,
                },
            ],
            ports: vec![
                PortDef {
                    id: "pwr_out".into(),
                    label: "AC Out".into(),
                    nx: 1.0,
                    ny: 0.5,
                    direction: PortDirection::Right,
                    kind: PortKind::Power,
                },
                PortDef {
                    id: "pwr_in".into(),
                    label: "AC In".into(),
                    nx: 0.0,
                    ny: 0.5,
                    direction: PortDirection::Left,
                    kind: PortKind::Power,
                },
            ],
        },
        // B. Active Network
        make_switch(
            "switch_8p_poe",
            "Switch 8P PoE",
            "سوئیچ ۸ پورت PoE",
            8,
            true,
            120,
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
            false,
            180,
        ),
        StencilDef {
            id: "router_enterprise".into(),
            name_en: "Router / Gateway".into(),
            name_fa: "روتر / گیت‌وی".into(),
            category: StencilCategory::ActiveNetwork,
            keywords: vec![
                "router".into(),
                "روتر".into(),
                "mikrotik".into(),
                "cisco".into(),
            ],
            default_size: Size::new(180.0, 44.0),
            rack_units: Some(1),
            default_watts: Some(35),
            supports_fov: false,
            primitives: vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 6.0,
                    fill_token: Some("chassis".into()),
                    stroke_token: Some("accent".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.1,
                    ncy: 0.5,
                    min_zoom: 0.5,
                },
                VectorPrimitive::PortRow {
                    nx: 0.22,
                    ny: 0.35,
                    nw: 0.66,
                    nh: 0.4,
                    count: 8,
                    kind: PortKind::Rj45,
                    min_zoom: 0.65,
                },
            ],
            ports: make_port_row_defs(8, PortKind::Rj45, "ETH", 0.78),
        },
        StencilDef {
            id: "firewall_ngfw".into(),
            name_en: "Firewall (NGFW)".into(),
            name_fa: "فایروال شبکه".into(),
            category: StencilCategory::ActiveNetwork,
            keywords: vec![
                "firewall".into(),
                "فایروال".into(),
                "fortigate".into(),
                "security".into(),
            ],
            default_size: Size::new(180.0, 44.0),
            rack_units: Some(1),
            default_watts: Some(55),
            supports_fov: false,
            primitives: vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 6.0,
                    fill_token: Some("chassis".into()),
                    stroke_token: Some("magenta".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.1,
                    ncy: 0.5,
                    min_zoom: 0.5,
                },
            ],
            ports: vec![
                PortDef {
                    id: "wan".into(),
                    label: "WAN".into(),
                    nx: 0.0,
                    ny: 0.5,
                    direction: PortDirection::Left,
                    kind: PortKind::Rj45,
                },
                PortDef {
                    id: "lan".into(),
                    label: "LAN".into(),
                    nx: 1.0,
                    ny: 0.5,
                    direction: PortDirection::Right,
                    kind: PortKind::Rj45,
                },
                PortDef {
                    id: "dmz".into(),
                    label: "DMZ".into(),
                    nx: 0.5,
                    ny: 1.0,
                    direction: PortDirection::Bottom,
                    kind: PortKind::Sfp,
                },
            ],
        },
        // C. CCTV & Security
        make_camera("cam_bullet", "Bullet Camera", "دوربین بولت (Bullet)", false),
        make_camera("cam_dome", "Dome Camera", "دوربین دام (Dome)", true),
        make_camera("cam_ptz", "PTZ Speed Dome", "دوربین گردان PTZ", true),
        make_camera("cam_fisheye", "Fisheye 360°", "دوربین فیش‌آی ۳۶۰ درجه", true),
        StencilDef {
            id: "nvr_16ch".into(),
            name_en: "NVR 16-Channel".into(),
            name_fa: "دستگاه NVR ۱۶ کانال".into(),
            category: StencilCategory::CctvSecurity,
            keywords: vec![
                "nvr".into(),
                "dvr".into(),
                "ضبط".into(),
                "دوربین".into(),
                "16".into(),
            ],
            default_size: Size::new(220.0, 48.0),
            rack_units: Some(1),
            default_watts: Some(65),
            supports_fov: false,
            primitives: vec![
                VectorPrimitive::Rect {
                    nx: 0.0,
                    ny: 0.0,
                    nw: 1.0,
                    nh: 1.0,
                    radius: 4.0,
                    fill_token: Some("chassis".into()),
                    stroke_token: Some("cyan".into()),
                    min_zoom: 0.0,
                },
                VectorPrimitive::LedDot {
                    ncx: 0.08,
                    ncy: 0.5,
                    min_zoom: 0.5,
                },
                VectorPrimitive::PortRow {
                    nx: 0.18,
                    ny: 0.42,
                    nw: 0.72,
                    nh: 0.4,
                    count: 16,
                    kind: PortKind::Rj45Poe,
                    min_zoom: 0.65,
                },
            ],
            ports: make_port_row_defs(16, PortKind::Rj45Poe, "CH", 0.8),
        },
        // Additional Rack & Infrastructure
        make_simple_stencil(
            "cable_manager_1u",
            "Cable Manager 1U",
            "کابل منیجر ۱U",
            StencilCategory::RackInfrastructure,
            &["cable", "کابل منیجر", "rack"],
            220.0,
            26.0,
            Some(1),
            Some(0),
            "border",
            PortKind::Generic,
        ),
        make_simple_stencil(
            "blank_panel_1u",
            "Blank Panel 1U",
            "پنل خالی ۱U",
            StencilCategory::RackInfrastructure,
            &["blank", "پنل خالی"],
            220.0,
            24.0,
            Some(1),
            Some(0),
            "border",
            PortKind::Generic,
        ),
        make_simple_stencil(
            "pdu_1u",
            "Rack PDU 1U",
            "پاور ماژول PDU",
            StencilCategory::RackInfrastructure,
            &["pdu", "برق", "power"],
            220.0,
            32.0,
            Some(1),
            Some(15),
            "magenta",
            PortKind::Power,
        ),
        make_simple_stencil(
            "fan_tray_1u",
            "Fan Tray 1U",
            "فن‌ترای رک",
            StencilCategory::RackInfrastructure,
            &["fan", "فن"],
            220.0,
            28.0,
            Some(1),
            Some(30),
            "border",
            PortKind::Power,
        ),
        make_simple_stencil(
            "rack_shelf_1u",
            "Rack Shelf 1U",
            "سینی رک",
            StencilCategory::RackInfrastructure,
            &["shelf", "سینی"],
            220.0,
            28.0,
            Some(1),
            Some(0),
            "border",
            PortKind::Generic,
        ),
        make_simple_stencil(
            "fiber_odf",
            "Fiber ODF 1U",
            "پچ پنل فیبر ODF",
            StencilCategory::RackInfrastructure,
            &["odf", "fiber", "فیبر"],
            220.0,
            34.0,
            Some(1),
            Some(0),
            "cyan",
            PortKind::Fiber,
        ),
        // Additional Active Network
        make_switch("switch_16p", "Switch 16P", "سوئیچ ۱۶ پورت", 16, false, 45),
        make_simple_stencil(
            "load_balancer",
            "Load Balancer",
            "لود بالانسر",
            StencilCategory::ActiveNetwork,
            &["lb", "balancer", "لود بالانسر"],
            180.0,
            44.0,
            Some(1),
            Some(65),
            "violet",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "modem_isp",
            "Modem / ONT",
            "مودم / ONT",
            StencilCategory::ActiveNetwork,
            &["modem", "ont", "مودم"],
            110.0,
            44.0,
            None,
            Some(12),
            "accent",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "wireless_controller",
            "Wireless Controller",
            "کنترلر وایرلس",
            StencilCategory::ActiveNetwork,
            &["wlc", "wifi", "وایرلس"],
            180.0,
            44.0,
            Some(1),
            Some(40),
            "cyan",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "ap_ceiling",
            "Access Point (Ceiling)",
            "اکسس‌پوینت سقفی",
            StencilCategory::ActiveNetwork,
            &["ap", "wifi", "اکسس پوینت"],
            64.0,
            64.0,
            None,
            Some(15),
            "cyan",
            PortKind::Wireless,
        ),
        make_simple_stencil(
            "ap_wall",
            "Access Point (Wall)",
            "اکسس‌پوینت دیواری",
            StencilCategory::ActiveNetwork,
            &["ap", "wall", "اکسس پوینت"],
            64.0,
            52.0,
            None,
            Some(12),
            "cyan",
            PortKind::Wireless,
        ),
        make_simple_stencil(
            "radio_ptp",
            "PTP / PTMP Radio Link",
            "لینک رادیویی PTP",
            StencilCategory::ActiveNetwork,
            &["radio", "ptp", "رادیو", "آنتن"],
            76.0,
            56.0,
            None,
            Some(18),
            "cyan",
            PortKind::Wireless,
        ),
        make_simple_stencil(
            "media_converter",
            "Media Converter / SFP",
            "مدیا کانورتر فیبر",
            StencilCategory::ActiveNetwork,
            &["sfp", "fiber", "مدیا کانورتر"],
            88.0,
            40.0,
            None,
            Some(6),
            "cyan",
            PortKind::Fiber,
        ),
        // Additional CCTV
        make_camera("cam_turret", "Turret Camera", "دوربین تورت (Turret)", true),
        make_camera("cam_lpr", "LPR License Plate", "دوربین پلاک‌خوان LPR", false),
        make_camera("cam_box", "Box / Cube Camera", "دوربین باکس / مکعبی", false),
        make_simple_stencil(
            "cctv_videowall",
            "Monitor / Video Wall",
            "مانیتور / ویدئووال",
            StencilCategory::CctvSecurity,
            &["monitor", "videowall", "مانیتور"],
            150.0,
            88.0,
            None,
            Some(85),
            "cyan",
            PortKind::Generic,
        ),
        // D. Access Control & Security
        make_simple_stencil(
            "ac_card_reader",
            "RFID Card Reader",
            "کارت‌خوان RFID",
            StencilCategory::AccessControl,
            &["rfid", "card", "کارت خوان", "تردد"],
            58.0,
            74.0,
            None,
            Some(4),
            "violet",
            PortKind::Serial,
        ),
        make_simple_stencil(
            "ac_fingerprint",
            "Fingerprint Terminal",
            "اثرانگشت و تردد",
            StencilCategory::AccessControl,
            &["fingerprint", "اثرانگشت", "تردد"],
            68.0,
            82.0,
            None,
            Some(8),
            "violet",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "ac_face",
            "Face Recognition",
            "تشخیص چهره",
            StencilCategory::AccessControl,
            &["face", "چهره", "تردد"],
            70.0,
            86.0,
            None,
            Some(12),
            "violet",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "ac_door_ctrl",
            "Door Controller",
            "کنترلر درب",
            StencilCategory::AccessControl,
            &["controller", "درب", "کنترلر"],
            130.0,
            54.0,
            None,
            Some(15),
            "violet",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "ac_maglock",
            "Magnetic Lock",
            "قفل مغناطیسی",
            StencilCategory::AccessControl,
            &["lock", "قفل"],
            86.0,
            34.0,
            None,
            Some(6),
            "magenta",
            PortKind::Power,
        ),
        make_simple_stencil(
            "ac_exit_btn",
            "Exit Button",
            "دکمه خروج",
            StencilCategory::AccessControl,
            &["exit", "خروج"],
            52.0,
            52.0,
            None,
            Some(1),
            "border",
            PortKind::Serial,
        ),
        make_simple_stencil(
            "ac_alarm_panel",
            "Alarm Central Panel",
            "پنل مرکزی دزدگیر",
            StencilCategory::AccessControl,
            &["alarm", "دزدگیر"],
            130.0,
            76.0,
            None,
            Some(20),
            "magenta",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "ac_pir",
            "PIR Motion Sensor",
            "سنسور چشمی PIR",
            StencilCategory::AccessControl,
            &["pir", "sensor", "سنسور"],
            54.0,
            62.0,
            None,
            Some(2),
            "magenta",
            PortKind::Serial,
        ),
        make_simple_stencil(
            "ac_siren",
            "Alarm Siren",
            "آژیر دزدگیر",
            StencilCategory::AccessControl,
            &["siren", "آژیر"],
            64.0,
            56.0,
            None,
            Some(10),
            "magenta",
            PortKind::Power,
        ),
        make_simple_stencil(
            "ac_intercom",
            "Video Intercom",
            "آیفون تصویری / اینترکام",
            StencilCategory::AccessControl,
            &["intercom", "آیفون"],
            72.0,
            84.0,
            None,
            Some(10),
            "cyan",
            PortKind::Rj45Poe,
        ),
        // E. Server & Storage
        make_simple_stencil(
            "server_rack_2u",
            "Rack Server 2U",
            "سرور رک ۲U",
            StencilCategory::ServerStorage,
            &["server", "سرور", "esxi"],
            220.0,
            56.0,
            Some(2),
            Some(450),
            "accent",
            PortKind::Fiber,
        ),
        make_simple_stencil(
            "server_tower",
            "Tower Server",
            "سرور برجی",
            StencilCategory::ServerStorage,
            &["tower", "سرور"],
            82.0,
            124.0,
            None,
            Some(320),
            "accent",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "storage_nas",
            "NAS Storage",
            "ذخیره‌ساز NAS",
            StencilCategory::ServerStorage,
            &["nas", "storage", "ذخیره ساز"],
            150.0,
            56.0,
            Some(2),
            Some(140),
            "cyan",
            PortKind::Fiber,
        ),
        make_simple_stencil(
            "storage_san",
            "SAN Array",
            "ذخیره‌ساز SAN",
            StencilCategory::ServerStorage,
            &["san", "storage"],
            220.0,
            62.0,
            Some(2),
            Some(380),
            "cyan",
            PortKind::Fiber,
        ),
        make_simple_stencil(
            "server_db",
            "Database Server",
            "دیتابیس",
            StencilCategory::ServerStorage,
            &["db", "database", "دیتابیس", "sql"],
            96.0,
            82.0,
            None,
            Some(180),
            "violet",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "server_vm",
            "Virtual Machine / Container",
            "ماشین مجازی / کانتینر",
            StencilCategory::ServerStorage,
            &["vm", "docker", "container", "کانتینر"],
            110.0,
            64.0,
            None,
            Some(0),
            "violet",
            PortKind::Generic,
        ),
        make_simple_stencil(
            "server_cloud",
            "Cloud / Internet",
            "ابر / اینترنت",
            StencilCategory::ServerStorage,
            &["cloud", "internet", "ابر", "اینترنت"],
            136.0,
            74.0,
            None,
            Some(0),
            "cyan",
            PortKind::Fiber,
        ),
        // F. Endpoints
        make_simple_stencil(
            "endpoint_pc",
            "Desktop PC",
            "کامپیوتر",
            StencilCategory::Endpoints,
            &["pc", "desktop", "کامپیوتر"],
            92.0,
            68.0,
            None,
            Some(150),
            "accent",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "endpoint_laptop",
            "Laptop",
            "لپ‌تاپ",
            StencilCategory::Endpoints,
            &["laptop", "لپ تاپ"],
            92.0,
            60.0,
            None,
            Some(45),
            "accent",
            PortKind::Wireless,
        ),
        make_simple_stencil(
            "endpoint_mobile",
            "Mobile / Tablet",
            "موبایل / تبلت",
            StencilCategory::Endpoints,
            &["mobile", "phone", "tablet", "موبایل"],
            56.0,
            82.0,
            None,
            Some(5),
            "cyan",
            PortKind::Wireless,
        ),
        make_simple_stencil(
            "endpoint_printer",
            "Network Printer",
            "پرینتر شبکه",
            StencilCategory::Endpoints,
            &["printer", "پرینتر"],
            96.0,
            66.0,
            None,
            Some(90),
            "border",
            PortKind::Rj45,
        ),
        make_simple_stencil(
            "endpoint_ip_phone",
            "IP Phone (VoIP)",
            "تلفن تحت شبکه IP Phone",
            StencilCategory::Endpoints,
            &["phone", "voip", "تلفن"],
            78.0,
            62.0,
            None,
            Some(7),
            "accent",
            PortKind::Rj45Poe,
        ),
        make_simple_stencil(
            "endpoint_iot",
            "IoT / Smart Sensor",
            "دستگاه IoT / سنسور",
            StencilCategory::Endpoints,
            &["iot", "sensor", "سنسور"],
            72.0,
            56.0,
            None,
            Some(3),
            "cyan",
            PortKind::Wireless,
        ),
        make_simple_stencil(
            "endpoint_tv",
            "TV / Projector",
            "تلویزیون / پروژکتور",
            StencilCategory::Endpoints,
            &["tv", "projector", "تلویزیون", "پروژکتور"],
            118.0,
            70.0,
            None,
            Some(110),
            "border",
            PortKind::Rj45,
        ),
    ];
    list.shrink_to_fit();
    list
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switch_24p_has_24_rj45_plus_2_sfp_ports() {
        let sw = find_stencil("switch_24p_poe").expect("24P switch stencil");
        assert_eq!(sw.ports.len(), 26);
        assert_eq!(sw.rack_units, Some(1));
    }

    #[test]
    fn bilingual_search_finds_persian_and_english_stencils() {
        let cams = search_stencils("دوربین", None);
        assert!(cams.len() >= 4);
        let racks = search_stencils("42u", Some(StencilCategory::RackInfrastructure));
        assert_eq!(racks.len(), 1);
    }

    #[test]
    fn library_covers_all_six_hardware_categories() {
        let all = builtin_stencils();
        assert!(all.len() >= 45);
        for cat in [
            StencilCategory::RackInfrastructure,
            StencilCategory::ActiveNetwork,
            StencilCategory::CctvSecurity,
            StencilCategory::AccessControl,
            StencilCategory::ServerStorage,
            StencilCategory::Endpoints,
        ] {
            assert!(
                all.iter().any(|s| s.category == cat),
                "missing category {cat:?}"
            );
        }
    }
}
