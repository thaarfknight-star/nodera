//! Built-in ready-to-use network, server-room, CCTV, and multi-floor Wi-Fi templates.

use nodera_core_types::*;

mod nodera_core_types {
    pub use crate::geometry::Rect;
    pub use crate::model::{
        CableType, Connector, ConnectorEndpoint, ConnectorKind, Document, LinkMedia, Page, Shape,
        ShapeKind,
    };
    pub use crate::routing::{cable_visual_style, media_style, resolve_effective_cable_type};
    pub use crate::stencil::FovConfig;
}

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct TemplateInfo {
    pub id: &'static str,
    pub name_en: &'static str,
    pub name_fa: &'static str,
    pub description_en: &'static str,
    pub description_fa: &'static str,
}

pub fn list_templates() -> Vec<TemplateInfo> {
    vec![
        TemplateInfo {
            id: "home_network",
            name_en: "Home Network (Router + PoE Switch + CCTV)",
            name_fa: "شبکه خانگی کامل (روتر + سوئیچ PoE + دوربین)",
            description_en: "FTTH modem, home router, 8P PoE switch, Wi-Fi AP, NAS, NVR, PC, TV, laptop, and 3 cameras wired port-to-port.",
            description_fa: "مودم فیبر، روتر خانگی، سوئیچ ۸ پورت PoE، اکسس‌پوینت، NAS، NVR، کامپیوتر، تلویزیون، لپ‌تاپ و ۳ دوربین با کابل‌کشی دقیق پورت‌به‌پورت.",
        },
        TemplateInfo {
            id: "building_cctv",
            name_en: "Building CCTV Plan (FOV + PoE)",
            name_fa: "نقشه دوربین مداربسته ساختمان (با FOV)",
            description_en: "NVR 32ch, PoE+ switch, and Bullet/Dome/PTZ cameras with adjustable FOV cones.",
            description_fa: "دستگاه NVR ۳۲ کانال، سوئیچ PoE و دوربین‌های بولت/دام/PTZ با مخروط دید.",
        },
        TemplateInfo {
            id: "office_lan_vlan",
            name_en: "Office LAN with VLANs",
            name_fa: "شبکه LAN اداری با VLAN",
            description_en: "NGFW firewall, core L3 switch, VLAN 10/20/30 segments, PCs, IP phones, and printer.",
            description_fa: "فایروال، سوئیچ مرکزی لایه ۳، تفکیک VLAN و دستگاه‌های اداری.",
        },
        TemplateInfo {
            id: "server_room_racks",
            name_en: "Server Room 42U Rack Elevation",
            name_fa: "اتاق سرور با رک ۴۲U",
            description_en: "42U rack populated with Fiber ODF, Patch Panel, Core Switch, Servers, NAS, and UPS.",
            description_fa: "رک ۴۲U شامل ODF فیبر، پچ پنل، سوئیچ مرکزی، سرورها، NAS و UPS.",
        },
        TemplateInfo {
            id: "multifloor_wifi",
            name_en: "Multi-Floor Wireless Network",
            name_fa: "شبکه وایرلس چندطبقه",
            description_en: "2-page multi-floor layout with Wireless Controller, PoE switches, and Ceiling/Wall APs.",
            description_fa: "سند دوصفحه‌ای برای طبقه ۱ و ۲ با کنترلر وایرلس و اکسس‌پوینت‌های سقفی و دیواری.",
        },
    ]
}

#[allow(clippy::too_many_arguments)]
fn place_stencil(
    doc: &mut Document,
    page_idx: usize,
    stencil_id: &str,
    x: f32,
    y: f32,
    text: &str,
    ip: &str,
    vlan: &str,
    fov: Option<FovConfig>,
) -> u64 {
    let id = doc.alloc_id();
    let st = crate::library::find_stencil(stencil_id);
    let (w, h) = st
        .map(|s| (s.default_size.w, s.default_size.h))
        .unwrap_or((140.0, 60.0));
    let mut sh = Shape::new_basic(id, ShapeKind::Stencil, Rect::new(x, y, w, h), 1);
    sh.stencil_id = Some(stencil_id.to_string());
    sh.text = text.to_string();
    sh.meta.ip_address = ip.to_string();
    sh.meta.vlan = vlan.to_string();
    sh.meta.rack_u_height = st.and_then(|s| s.rack_units);
    sh.meta.power_watts = st.and_then(|s| s.default_watts);
    sh.fov = fov;
    doc.pages[page_idx].shapes.push(sh);
    id
}

#[allow(clippy::too_many_arguments)]
fn link(
    doc: &mut Document,
    page_idx: usize,
    from: u64,
    to: u64,
    media: LinkMedia,
    speed: &str,
    vlan: &str,
    meters: Option<f32>,
) {
    let id = doc.alloc_id();
    let (color, _) = media_style(media);
    doc.pages[page_idx].connectors.push(Connector {
        id,
        kind: ConnectorKind::Orthogonal,
        media,
        cable_type: CableType::Auto,
        show_cable_badge: true,
        from: ConnectorEndpoint {
            shape_id: from,
            port_id: "right".into(),
        },
        to: ConnectorEndpoint {
            shape_id: to,
            port_id: "left".into(),
        },
        label: String::new(),
        speed_label: speed.into(),
        vlan: vlan.into(),
        length_meters: meters,
        color,
        width: 2.0,
        enabled: true,
        manual_points: Vec::new(),
    });
}

pub fn create_from_template(template_id: &str) -> Document {
    let mut doc = Document::default();
    match template_id {
        "home_network" => {
            doc.title = "شبکه خانگی (Home Network)".into();
            doc.pages[0].name = "شبکه خانه / Home LAN".into();
            let modem = place_stencil(
                &mut doc,
                0,
                "modem_isp",
                30.0,
                210.0,
                "مودم اینترنت (FTTH)",
                "192.168.1.254",
                "10",
                None,
            );
            let router = place_stencil(
                &mut doc,
                0,
                "router_enterprise",
                230.0,
                206.0,
                "روتر اصلی خانه",
                "192.168.1.1",
                "10",
                None,
            );
            let sw = place_stencil(
                &mut doc,
                0,
                "switch_8p_poe",
                470.0,
                212.0,
                "سوئیچ ۸ پورت PoE",
                "192.168.1.2",
                "10",
                None,
            );
            let nas = place_stencil(
                &mut doc,
                0,
                "storage_nas",
                540.0,
                40.0,
                "سرور NAS خانگی",
                "192.168.1.15",
                "10",
                None,
            );
            let ap = place_stencil(
                &mut doc,
                0,
                "ap_ceiling",
                820.0,
                40.0,
                "اکسس‌پوینت پذیرایی",
                "192.168.1.3",
                "10",
                None,
            );
            let laptop = place_stencil(
                &mut doc,
                0,
                "endpoint_laptop",
                980.0,
                45.0,
                "لپ‌تاپ (Wi-Fi)",
                "192.168.1.33",
                "10",
                None,
            );
            let pc = place_stencil(
                &mut doc,
                0,
                "endpoint_pc",
                820.0,
                165.0,
                "کامپیوتر اتاق کار",
                "192.168.1.31",
                "10",
                None,
            );
            let tv = place_stencil(
                &mut doc,
                0,
                "endpoint_tv",
                820.0,
                285.0,
                "تلویزیون هوشمند",
                "192.168.1.32",
                "10",
                None,
            );
            let nvr = place_stencil(
                &mut doc,
                0,
                "nvr_32ch",
                470.0,
                380.0,
                "دستگاه NVR خانگی",
                "192.168.1.10",
                "10",
                None,
            );
            let c1 = place_stencil(
                &mut doc,
                0,
                "cam_bullet_5mp_fixed",
                820.0,
                405.0,
                "دوربین بولت حیاط",
                "192.168.1.21",
                "10",
                Some(FovConfig {
                    enabled: true,
                    angle_deg: 85.0,
                    range_meters: 18.0,
                    heading_deg: 0.0,
                    color_rgba: [0, 229, 229, 48],
                }),
            );
            let c2 = place_stencil(
                &mut doc,
                0,
                "cam_dome_5mp",
                830.0,
                500.0,
                "دوربین دام ورودی",
                "192.168.1.22",
                "10",
                Some(FovConfig {
                    enabled: true,
                    angle_deg: 110.0,
                    range_meters: 12.0,
                    heading_deg: 10.0,
                    color_rgba: [139, 92, 246, 48],
                }),
            );
            let c3 = place_stencil(
                &mut doc,
                0,
                "cam_turret",
                830.0,
                605.0,
                "دوربین تورت پارکینگ",
                "192.168.1.23",
                "10",
                Some(FovConfig {
                    enabled: true,
                    angle_deg: 95.0,
                    range_meters: 15.0,
                    heading_deg: -10.0,
                    color_rgba: [22, 139, 255, 48],
                }),
            );
            for s in &mut doc.pages[0].shapes {
                s.meta.subnet_mask = "255.255.255.0".into();
                s.meta.gateway = "192.168.1.1".into();
                if s.id == sw {
                    s.meta.poe_budget_watts = Some(120);
                    s.meta.stp_enabled = true;
                }
            }
            link(
                &mut doc,
                0,
                modem,
                router,
                LinkMedia::Utp,
                "1G",
                "10",
                Some(2.0),
            );
            link(
                &mut doc,
                0,
                router,
                sw,
                LinkMedia::Utp,
                "1G",
                "10",
                Some(3.0),
            );
            link(&mut doc, 0, sw, nas, LinkMedia::Utp, "1G", "10", Some(2.0));
            link(&mut doc, 0, sw, ap, LinkMedia::Utp, "1G", "10", Some(15.0));
            link(
                &mut doc,
                0,
                ap,
                laptop,
                LinkMedia::Wireless,
                "Wi-Fi 6",
                "10",
                Some(8.0),
            );
            link(&mut doc, 0, sw, pc, LinkMedia::Utp, "1G", "10", Some(12.0));
            link(&mut doc, 0, sw, tv, LinkMedia::Utp, "1G", "10", Some(14.0));
            link(&mut doc, 0, sw, nvr, LinkMedia::Utp, "1G", "10", Some(2.0));
            link(&mut doc, 0, sw, c1, LinkMedia::Utp, "1G", "10", Some(22.0));
            link(&mut doc, 0, sw, c2, LinkMedia::Utp, "1G", "10", Some(16.0));
            link(&mut doc, 0, sw, c3, LinkMedia::Utp, "1G", "10", Some(25.0));
        }
        "building_cctv" => {
            doc.title = "نقشه دوربین مداربسته ساختمان".into();
            doc.pages[0].name = "طبقه همکف / Ground Floor".into();
            let nvr = place_stencil(
                &mut doc,
                0,
                "nvr_32ch",
                60.0,
                80.0,
                "NVR مرکزی ۳۲ کانال",
                "192.168.20.5",
                "20",
                None,
            );
            let sw = place_stencil(
                &mut doc,
                0,
                "switch_24p_poe",
                60.0,
                220.0,
                "سوئیچ PoE دوربین‌ها",
                "192.168.20.2",
                "20",
                None,
            );
            let c1 = place_stencil(
                &mut doc,
                0,
                "cam_bullet_5mp_fixed",
                460.0,
                50.0,
                "دوربین ورودی اصلی",
                "192.168.20.11",
                "20",
                Some(FovConfig {
                    enabled: true,
                    angle_deg: 88.0,
                    range_meters: 22.0,
                    heading_deg: 10.0,
                    color_rgba: [0, 229, 229, 46],
                }),
            );
            let c2 = place_stencil(
                &mut doc,
                0,
                "cam_dome_5mp",
                460.0,
                170.0,
                "دوربین لابی",
                "192.168.20.12",
                "20",
                Some(FovConfig {
                    enabled: true,
                    angle_deg: 115.0,
                    range_meters: 14.0,
                    heading_deg: 0.0,
                    color_rgba: [139, 92, 246, 48],
                }),
            );
            let c3 = place_stencil(
                &mut doc,
                0,
                "cam_ptz",
                460.0,
                285.0,
                "دوربین پارکینگ PTZ",
                "192.168.20.13",
                "20",
                Some(FovConfig {
                    enabled: true,
                    angle_deg: 140.0,
                    range_meters: 30.0,
                    heading_deg: -15.0,
                    color_rgba: [22, 139, 255, 48],
                }),
            );
            // Deliberate fault camera (VLAN 30 mismatch + 125m UTP > 100m) for Network mode demo
            let c4 = place_stencil(
                &mut doc,
                0,
                "cam_lpr",
                460.0,
                430.0,
                "دوربین گیت LPR (خطای VLAN/کابل)",
                "192.168.20.14",
                "30",
                Some(FovConfig {
                    enabled: true,
                    angle_deg: 45.0,
                    range_meters: 25.0,
                    heading_deg: 0.0,
                    color_rgba: [250, 204, 21, 52],
                }),
            );
            for s in &mut doc.pages[0].shapes {
                s.meta.subnet_mask = "255.255.255.0".into();
                s.meta.gateway = "192.168.20.1".into();
                if s.id == sw {
                    s.meta.poe_budget_watts = Some(120);
                }
            }
            link(&mut doc, 0, nvr, sw, LinkMedia::Utp, "1G", "20", Some(2.0));
            link(&mut doc, 0, sw, c1, LinkMedia::Utp, "1G", "20", Some(28.0));
            link(&mut doc, 0, sw, c2, LinkMedia::Utp, "1G", "20", Some(16.0));
            link(&mut doc, 0, sw, c3, LinkMedia::Utp, "1G", "20", Some(42.0));
            link(&mut doc, 0, sw, c4, LinkMedia::Utp, "1G", "30", Some(125.0));
        }
        "office_lan_vlan" => {
            doc.title = "شبکه LAN اداری با VLAN".into();
            doc.pages[0].name = "توپولوژی اداری / Office LAN".into();
            let fw = place_stencil(
                &mut doc,
                0,
                "firewall_ngfw",
                60.0,
                160.0,
                "فایروال NGFW",
                "10.0.0.1",
                "1",
                None,
            );
            let core = place_stencil(
                &mut doc,
                0,
                "switch_48p_l3",
                310.0,
                160.0,
                "سوئیچ مرکزی L3",
                "10.0.0.2",
                "10,20,30",
                None,
            );
            let pc = place_stencil(
                &mut doc,
                0,
                "endpoint_pc",
                610.0,
                70.0,
                "سیستم مالی",
                "10.0.10.15",
                "10",
                None,
            );
            let phone = place_stencil(
                &mut doc,
                0,
                "endpoint_ip_phone",
                610.0,
                175.0,
                "تلفن VoIP",
                "10.0.20.15",
                "20",
                None,
            );
            let prn = place_stencil(
                &mut doc,
                0,
                "endpoint_printer",
                610.0,
                280.0,
                "پرینتر شبکه",
                "10.0.30.10",
                "30",
                None,
            );
            link(
                &mut doc,
                0,
                fw,
                core,
                LinkMedia::Fiber,
                "10G Trunk",
                "10,20,30",
                Some(3.0),
            );
            link(
                &mut doc,
                0,
                core,
                pc,
                LinkMedia::Utp,
                "1G",
                "10",
                Some(20.0),
            );
            link(
                &mut doc,
                0,
                core,
                phone,
                LinkMedia::Utp,
                "PoE",
                "20",
                Some(22.0),
            );
            link(
                &mut doc,
                0,
                core,
                prn,
                LinkMedia::Utp,
                "1G",
                "30",
                Some(15.0),
            );
        }
        "server_room_racks" => {
            doc.title = "اتاق سرور با رک ۴۲U".into();
            doc.pages[0].name = "رک اصلی / Rack A1".into();
            let _rack = place_stencil(
                &mut doc,
                0,
                "rack_42u",
                80.0,
                40.0,
                "رک ۴۲U اتاق سرور",
                "",
                "",
                None,
            );
            let odf = place_stencil(
                &mut doc,
                0,
                "fiber_odf",
                96.0,
                74.0,
                "ODF فیبر نوری",
                "",
                "",
                None,
            );
            let pp = place_stencil(
                &mut doc,
                0,
                "patch_panel_24",
                96.0,
                118.0,
                "پچ پنل ۲۴ پورت",
                "",
                "",
                None,
            );
            let sw = place_stencil(
                &mut doc,
                0,
                "switch_48p_l3",
                96.0,
                164.0,
                "سوئیچ مرکزی ۴۸ پورت",
                "10.10.0.2",
                "100",
                None,
            );
            let srv = place_stencil(
                &mut doc,
                0,
                "server_rack_2u",
                96.0,
                218.0,
                "سرور مجازی‌سازی ESXi",
                "10.10.0.10",
                "100",
                None,
            );
            let nas = place_stencil(
                &mut doc,
                0,
                "storage_nas",
                96.0,
                290.0,
                "ذخیره‌ساز NAS",
                "10.10.0.20",
                "100",
                None,
            );
            let _ups = place_stencil(
                &mut doc,
                0,
                "ups_2u",
                96.0,
                360.0,
                "UPS آنلاین ۳KVA",
                "10.10.0.250",
                "100",
                None,
            );
            link(
                &mut doc,
                0,
                odf,
                sw,
                LinkMedia::Fiber,
                "10G",
                "100",
                Some(1.0),
            );
            link(&mut doc, 0, pp, sw, LinkMedia::Utp, "1G", "100", Some(1.0));
            link(
                &mut doc,
                0,
                sw,
                srv,
                LinkMedia::Fiber,
                "10G",
                "100",
                Some(2.0),
            );
            link(
                &mut doc,
                0,
                sw,
                nas,
                LinkMedia::Fiber,
                "10G",
                "100",
                Some(2.0),
            );
        }
        "multifloor_wifi" => {
            doc.title = "شبکه وایرلس چندطبقه".into();
            doc.pages[0].name = "طبقه ۱ / Floor 1".into();
            let wlc = place_stencil(
                &mut doc,
                0,
                "wireless_controller",
                70.0,
                150.0,
                "کنترلر وایرلس",
                "10.20.0.2",
                "50",
                None,
            );
            let ap1 = place_stencil(
                &mut doc,
                0,
                "ap_ceiling",
                380.0,
                90.0,
                "اکسس‌پوینت سقفی ۱",
                "10.20.0.11",
                "50",
                None,
            );
            let ap2 = place_stencil(
                &mut doc,
                0,
                "ap_wall",
                380.0,
                220.0,
                "اکسس‌پوینت دیواری ۲",
                "10.20.0.12",
                "50",
                None,
            );
            link(
                &mut doc,
                0,
                wlc,
                ap1,
                LinkMedia::Utp,
                "2.5G PoE",
                "50",
                Some(25.0),
            );
            link(
                &mut doc,
                0,
                wlc,
                ap2,
                LinkMedia::Utp,
                "1G PoE",
                "50",
                Some(32.0),
            );

            let p2_id = doc.alloc_id();
            doc.pages.push(Page::new(p2_id, "طبقه ۲ / Floor 2"));
            let sw2 = place_stencil(
                &mut doc,
                1,
                "switch_8p_poe",
                70.0,
                150.0,
                "سوئیچ طبقه ۲",
                "10.20.0.3",
                "50",
                None,
            );
            let ap3 = place_stencil(
                &mut doc,
                1,
                "ap_ceiling",
                380.0,
                150.0,
                "اکسس‌پوینت طبقه ۲",
                "10.20.0.21",
                "50",
                None,
            );
            link(
                &mut doc,
                1,
                sw2,
                ap3,
                LinkMedia::Utp,
                "2.5G PoE",
                "50",
                Some(18.0),
            );
        }
        _ => {}
    }
    let _ = crate::routing::migrate_legacy_connector_ports(&mut doc);
    for page in &mut doc.pages {
        let snapshot = page.clone();
        for conn in &mut page.connectors {
            let eff = resolve_effective_cable_type(conn, &snapshot);
            let style = cable_visual_style(eff);
            conn.color = style.color;
            conn.width = style.stroke_width;
        }
    }
    doc
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_four_templates_build_valid_documents() {
        let infos = list_templates();
        assert_eq!(infos.len(), 5);
        for info in infos {
            let doc = create_from_template(info.id);
            assert!(!doc.pages.is_empty());
            assert!(!doc.pages[0].shapes.is_empty());
        }
        let wifi = create_from_template("multifloor_wifi");
        assert_eq!(wifi.pages.len(), 2);
    }
}
