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
        .filter(|s| category.map_or(true, |cat| s.category == cat))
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
}
