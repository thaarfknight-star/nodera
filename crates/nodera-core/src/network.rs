//! UI-independent network connectivity simulation & validation engine for Nodera's
//! "Network" mode (Cisco Packet Tracer-style live link health, validation diagnostics,
//! hop-by-hop path tracing, Ping simulation, and Cameras -> NVR reachability checks).

use std::collections::{HashMap, HashSet, VecDeque};
use std::net::Ipv4Addr;

use serde::{Deserialize, Serialize};

use crate::library::find_stencil;
use crate::model::{Connector, ConnectorId, LinkMedia, Page, Shape, ShapeId};
use crate::stencil::{DeviceRole, PortKind, PortMode, PortNetConfig};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LinkHealthStatus {
    Up,
    Warning,
    Down,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LinkEvaluation {
    pub connector_id: ConnectorId,
    pub status: LinkHealthStatus,
    pub speed_label: String,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IssueSeverity {
    Error,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NetworkIssue {
    pub id: String,
    pub severity: IssueSeverity,
    pub code: String,
    pub message: String,
    pub shape_id: Option<ShapeId>,
    pub connector_id: Option<ConnectorId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SwitchPoeUsage {
    pub shape_id: ShapeId,
    pub switch_name: String,
    pub used_watts: u32,
    pub budget_watts: u32,
    pub exceeded: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NetworkValidationReport {
    pub issues: Vec<NetworkIssue>,
    pub link_states: Vec<LinkEvaluation>,
    pub poe_usage: Vec<SwitchPoeUsage>,
    pub healthy_links: usize,
    pub fault_links: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PathHop {
    pub shape_id: ShapeId,
    pub connector_id: Option<ConnectorId>,
    pub device_name: String,
    pub ip: String,
    pub ok: bool,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PathTraceResult {
    pub success: bool,
    pub hops: Vec<PathHop>,
    pub failed_hop_shape_id: Option<ShapeId>,
    pub failed_connector_id: Option<ConnectorId>,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PingResult {
    pub from_id: ShapeId,
    pub to_id: ShapeId,
    pub success: bool,
    pub rtt_ms: Option<u32>,
    pub packet_loss_pct: u8,
    pub hops: Vec<PathHop>,
    pub failed_hop_shape_id: Option<ShapeId>,
    pub failed_connector_id: Option<ConnectorId>,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CameraNvrTestRow {
    pub camera_id: ShapeId,
    pub camera_name: String,
    pub camera_ip: String,
    pub nvr_id: Option<ShapeId>,
    pub nvr_name: String,
    pub passed: bool,
    pub hops: usize,
    pub rtt_ms: Option<u32>,
    pub reason: String,
}

/// Infer a device's network role from explicit metadata or its stencil ID.
pub fn infer_device_role(shape: &Shape) -> DeviceRole {
    if let Some(role) = shape.meta.device_role {
        return role;
    }
    let Some(st_id) = shape.stencil_id.as_deref() else {
        return DeviceRole::Generic;
    };
    if st_id.starts_with("cam_") {
        DeviceRole::Camera
    } else if st_id.contains("nvr")
        || st_id.contains("dvr")
        || st_id.contains("server")
        || st_id.contains("nas")
    {
        DeviceRole::NvrServer
    } else if st_id.contains("poe") && st_id.contains("switch") {
        DeviceRole::PoeSwitch
    } else if st_id.contains("switch") && st_id.contains("l3") {
        DeviceRole::SwitchL3
    } else if st_id.contains("switch") {
        DeviceRole::SwitchL2
    } else if st_id.contains("router")
        || st_id.contains("gateway")
        || st_id.contains("cellular_cpe")
    {
        DeviceRole::Router
    } else if st_id.contains("firewall") || st_id.contains("ngfw") {
        DeviceRole::Firewall
    } else if st_id.contains("pc")
        || st_id.contains("laptop")
        || st_id.contains("phone")
        || st_id.contains("mobile")
        || st_id.contains("tablet")
        || st_id.contains("iot")
        || st_id.contains("printer")
    {
        DeviceRole::PcEndpoint
    } else if st_id.contains("ap_")
        || st_id.contains("wifi")
        || st_id.contains("wireless")
        || st_id.contains("radio_ptp")
        || st_id.contains("mesh")
    {
        DeviceRole::AccessPoint
    } else {
        DeviceRole::Generic
    }
}

fn is_network_device(shape: &Shape) -> bool {
    if let Some(st) = shape.stencil_id.as_deref() {
        if st.starts_with("rack_")
            || st.contains("blank")
            || st.contains("cable_manager")
            || st.contains("shelf")
            || st.contains("fan")
            || st.contains("pdu")
            || st.contains("ups")
            || st.contains("patch_panel")
            || st.contains("odf")
        {
            return false;
        }
    }
    !matches!(infer_device_role(shape), DeviceRole::Generic)
        || !shape.meta.ip_address.trim().is_empty()
}

fn is_l2_switch(role: DeviceRole) -> bool {
    matches!(
        role,
        DeviceRole::SwitchL2 | DeviceRole::PoeSwitch | DeviceRole::SwitchL3
    )
}

fn is_l3_router(role: DeviceRole) -> bool {
    matches!(
        role,
        DeviceRole::Router | DeviceRole::Firewall | DeviceRole::SwitchL3
    )
}

fn parse_ipv4(s: &str) -> Option<Ipv4Addr> {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return None;
    }
    let ip_only = trimmed.split('/').next().unwrap_or(trimmed);
    ip_only.parse::<Ipv4Addr>().ok()
}

fn parse_mask(mask_str: &str) -> u32 {
    let trimmed = mask_str.trim();
    if trimmed.is_empty() {
        return 0xFFFF_FF00; // default /24
    }
    if let Some(prefix_str) = trimmed.strip_prefix('/') {
        if let Ok(bits) = prefix_str.parse::<u32>() {
            return if bits == 0 {
                0
            } else if bits >= 32 {
                u32::MAX
            } else {
                !0u32 << (32 - bits)
            };
        }
    }
    if let Ok(ip) = trimmed.parse::<Ipv4Addr>() {
        return u32::from(ip);
    }
    0xFFFF_FF00
}

fn same_subnet(a: Ipv4Addr, b: Ipv4Addr, mask: u32) -> bool {
    (u32::from(a) & mask) == (u32::from(b) & mask)
}

fn port_config<'a>(shape: &'a Shape, port_id: &str) -> Option<&'a PortNetConfig> {
    shape
        .meta
        .port_configs
        .iter()
        .find(|p| p.port_id == port_id)
}

fn parse_vlan_list(raw: &str) -> HashSet<String> {
    raw.split([',', ';', ' '])
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(ToOwned::to_owned)
        .collect()
}

fn parse_speed_mbps(label: &str) -> Option<u32> {
    let s = label.trim().to_ascii_uppercase();
    if s.is_empty() {
        return None;
    }
    if s.contains("100G") {
        Some(100_000)
    } else if s.contains("40G") {
        Some(40_000)
    } else if s.contains("25G") {
        Some(25_000)
    } else if s.contains("10G") {
        Some(10_000)
    } else if s.contains("2.5G") {
        Some(2_500)
    } else if s.contains("1G") || s.contains("1000M") {
        Some(1_000)
    } else if s.contains("100M") {
        Some(100)
    } else if s.contains("10M") {
        Some(10)
    } else {
        None
    }
}

fn default_poe_budget(shape: &Shape) -> u32 {
    if let Some(b) = shape.meta.poe_budget_watts {
        return b as u32;
    }
    let st = shape.stencil_id.as_deref().unwrap_or("");
    if st.contains("48p") {
        740
    } else if st.contains("24p") {
        370
    } else if st.contains("8p") {
        120
    } else {
        180
    }
}

fn shape_name(s: &Shape) -> String {
    if !s.text.trim().is_empty() {
        s.text.lines().next().unwrap_or("").trim().to_string()
    } else if !s.meta.display_name.trim().is_empty() {
        s.meta.display_name.trim().to_string()
    } else {
        format!("Device #{}", s.id)
    }
}

fn wireless_bands_compatible(a: &str, b: &str) -> bool {
    let na = a.trim().to_ascii_lowercase();
    let nb = b.trim().to_ascii_lowercase();
    if na.is_empty() || nb.is_empty() || na == nb {
        return true;
    }
    let matches_pair = |x: &str, y: &str| -> bool {
        match x {
            "dual-band" | "dual band" => {
                matches!(
                    y,
                    "2.4 ghz" | "5 ghz" | "dual-band" | "dual band" | "tri-band" | "tri band"
                )
            }
            "tri-band" | "tri band" => matches!(
                y,
                "2.4 ghz" | "5 ghz" | "6 ghz" | "dual-band" | "dual band" | "tri-band" | "tri band"
            ),
            _ => false,
        }
    };
    matches_pair(&na, &nb) || matches_pair(&nb, &na)
}

fn wireless_issue_code(reason: &str, is_error: bool) -> &'static str {
    if reason.starts_with("Wireless SSID mismatch") {
        "WIRELESS_SSID_MISMATCH"
    } else if reason.starts_with("Wireless band mismatch") {
        "WIRELESS_BAND_MISMATCH"
    } else if reason.starts_with("Wireless security mismatch") {
        "WIRELESS_SECURITY_MISMATCH"
    } else if reason.starts_with("Wireless channel mismatch") {
        "WIRELESS_CHANNEL_MISMATCH"
    } else if reason.starts_with("Wireless security is Open") {
        "WIRELESS_OPEN_SECURITY"
    } else if is_error {
        "LINK_FAULT"
    } else {
        "LINK_WARN"
    }
}

fn vlans_compatible(
    from_shape: &Shape,
    from_port_id: &str,
    to_shape: &Shape,
    to_port_id: &str,
    conn_vlan: &str,
) -> Result<(), String> {
    let fp = port_config(from_shape, from_port_id);
    let tp = port_config(to_shape, to_port_id);

    let f_mode = fp.map(|p| p.mode).unwrap_or(PortMode::Access);
    let t_mode = tp.map(|p| p.mode).unwrap_or(PortMode::Access);

    let f_vlan = fp
        .map(|p| p.vlan.trim())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| from_shape.meta.vlan.trim());
    let t_vlan = tp
        .map(|p| p.vlan.trim())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| to_shape.meta.vlan.trim());

    match (f_mode, t_mode) {
        (PortMode::Access, PortMode::Access) => {
            if !f_vlan.is_empty() && !t_vlan.is_empty() && f_vlan != t_vlan {
                return Err(format!("VLAN mismatch (VLAN {f_vlan} ≠ VLAN {t_vlan})"));
            }
            let cv = conn_vlan.trim();
            if !cv.is_empty() {
                if !f_vlan.is_empty() && f_vlan != cv {
                    return Err(format!(
                        "Link VLAN {cv} does not match {} VLAN {f_vlan}",
                        shape_name(from_shape)
                    ));
                }
                if !t_vlan.is_empty() && t_vlan != cv {
                    return Err(format!(
                        "Link VLAN {cv} does not match {} VLAN {t_vlan}",
                        shape_name(to_shape)
                    ));
                }
            }
            Ok(())
        }
        (PortMode::Trunk, PortMode::Access) => {
            let allowed = parse_vlan_list(fp.map(|p| p.allowed_vlans.as_str()).unwrap_or(""));
            if !allowed.is_empty() && !t_vlan.is_empty() && !allowed.contains(t_vlan) {
                return Err(format!(
                    "Trunk on {} is missing VLAN {t_vlan}",
                    shape_name(from_shape)
                ));
            }
            Ok(())
        }
        (PortMode::Access, PortMode::Trunk) => {
            let allowed = parse_vlan_list(tp.map(|p| p.allowed_vlans.as_str()).unwrap_or(""));
            if !allowed.is_empty() && !f_vlan.is_empty() && !allowed.contains(f_vlan) {
                return Err(format!(
                    "Trunk on {} is missing VLAN {f_vlan}",
                    shape_name(to_shape)
                ));
            }
            Ok(())
        }
        (PortMode::Trunk, PortMode::Trunk) => {
            let a = parse_vlan_list(fp.map(|p| p.allowed_vlans.as_str()).unwrap_or(""));
            let b = parse_vlan_list(tp.map(|p| p.allowed_vlans.as_str()).unwrap_or(""));
            if !a.is_empty() && !b.is_empty() && a.is_disjoint(&b) {
                return Err("Trunk allowed VLANs do not overlap".to_string());
            }
            Ok(())
        }
    }
}

fn evaluate_single_link(
    conn: &Connector,
    page: &Page,
    port_use_counts: &HashMap<(ShapeId, String), usize>,
) -> LinkEvaluation {
    let speed_display = if conn.speed_label.trim().is_empty() {
        "1G".to_string()
    } else {
        conn.speed_label.trim().to_string()
    };

    if !conn.enabled {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some("Link manually cut / disabled".to_string()),
        };
    }

    let Some(from_s) = page.shape(conn.from.shape_id) else {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some("Source device missing".to_string()),
        };
    };
    let Some(to_s) = page.shape(conn.to.shape_id) else {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some("Destination device missing".to_string()),
        };
    };

    if !from_s.meta.active || !to_s.meta.active {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some("Connected device is powered off".to_string()),
        };
    }

    if let Some(fp) = port_config(from_s, &conn.from.port_id) {
        if !fp.admin_up {
            return LinkEvaluation {
                connector_id: conn.id,
                status: LinkHealthStatus::Down,
                speed_label: speed_display,
                reason: Some(format!(
                    "Port {} on {} is admin down",
                    conn.from.port_id,
                    shape_name(from_s)
                )),
            };
        }
    }
    if let Some(tp) = port_config(to_s, &conn.to.port_id) {
        if !tp.admin_up {
            return LinkEvaluation {
                connector_id: conn.id,
                status: LinkHealthStatus::Down,
                speed_label: speed_display,
                reason: Some(format!(
                    "Port {} on {} is admin down",
                    conn.to.port_id,
                    shape_name(to_s)
                )),
            };
        }
    }

    // Check missing port on stencil
    let check_port_exists = |shape: &Shape, port_id: &str| -> Option<PortKind> {
        if matches!(port_id, "top" | "bottom" | "left" | "right" | "") {
            return Some(PortKind::Generic);
        }
        if let Some(st) = shape.stencil_id.as_deref().and_then(find_stencil) {
            return st.ports.iter().find(|p| p.id == port_id).map(|p| p.kind);
        }
        Some(PortKind::Generic)
    };

    let Some(from_kind) = check_port_exists(from_s, &conn.from.port_id) else {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some(format!(
                "Missing port '{}' on {}",
                conn.from.port_id,
                shape_name(from_s)
            )),
        };
    };
    let Some(to_kind) = check_port_exists(to_s, &conn.to.port_id) else {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some(format!(
                "Missing port '{}' on {}",
                conn.to.port_id,
                shape_name(to_s)
            )),
        };
    };

    // Duplicate port usage check (only for explicit wired hardware port IDs; wireless RF ports are shared)
    if from_kind != PortKind::Wireless
        && !matches!(
            conn.from.port_id.as_str(),
            "top" | "bottom" | "left" | "right" | ""
        )
        && port_use_counts
            .get(&(from_s.id, conn.from.port_id.clone()))
            .copied()
            .unwrap_or(0)
            > 1
    {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some(format!(
                "Port {} on {} is used twice",
                conn.from.port_id,
                shape_name(from_s)
            )),
        };
    }
    if to_kind != PortKind::Wireless
        && !matches!(
            conn.to.port_id.as_str(),
            "top" | "bottom" | "left" | "right" | ""
        )
        && port_use_counts
            .get(&(to_s.id, conn.to.port_id.clone()))
            .copied()
            .unwrap_or(0)
            > 1
    {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some(format!(
                "Port {} on {} is used twice",
                conn.to.port_id,
                shape_name(to_s)
            )),
        };
    }

    // Media checks: UTP > 100m, Wireless to wired port
    if conn.media == LinkMedia::Utp {
        if let Some(len) = conn.length_meters {
            if len > 100.0 {
                return LinkEvaluation {
                    connector_id: conn.id,
                    status: LinkHealthStatus::Down,
                    speed_label: speed_display,
                    reason: Some(format!(
                        "UTP cable length {len:.0}m exceeds 100m IEEE 802.3 limit"
                    )),
                };
            }
        }
    }
    if conn.media == LinkMedia::Wireless
        && matches!(
            from_kind,
            PortKind::Rj45 | PortKind::Rj45Poe | PortKind::Sfp | PortKind::Fiber
        )
        && matches!(
            to_kind,
            PortKind::Rj45 | PortKind::Rj45Poe | PortKind::Sfp | PortKind::Fiber
        )
    {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some(
                "Wireless link cannot terminate on two wired RJ45/Fiber ports".to_string(),
            ),
        };
    }

    // Wireless radio parameter validation (SSID, frequency band, security, channel)
    let is_wireless_link = conn.media == LinkMedia::Wireless
        || from_kind == PortKind::Wireless
        || to_kind == PortKind::Wireless;
    let mut wireless_warning: Option<String> = None;
    if is_wireless_link {
        let f_ssid = from_s.meta.ssid.trim();
        let t_ssid = to_s.meta.ssid.trim();
        if !f_ssid.is_empty() && !t_ssid.is_empty() && f_ssid != t_ssid {
            return LinkEvaluation {
                connector_id: conn.id,
                status: LinkHealthStatus::Down,
                speed_label: speed_display,
                reason: Some(format!("Wireless SSID mismatch ('{f_ssid}' ≠ '{t_ssid}')")),
            };
        }

        let f_band = from_s.meta.wireless_band.trim();
        let t_band = to_s.meta.wireless_band.trim();
        if !wireless_bands_compatible(f_band, t_band) {
            return LinkEvaluation {
                connector_id: conn.id,
                status: LinkHealthStatus::Down,
                speed_label: speed_display,
                reason: Some(format!("Wireless band mismatch ({f_band} ≠ {t_band})")),
            };
        }

        let f_sec = from_s.meta.wireless_security.trim();
        let t_sec = to_s.meta.wireless_security.trim();
        if !f_sec.is_empty() && !t_sec.is_empty() && !f_sec.eq_ignore_ascii_case(t_sec) {
            return LinkEvaluation {
                connector_id: conn.id,
                status: LinkHealthStatus::Down,
                speed_label: speed_display,
                reason: Some(format!("Wireless security mismatch ({f_sec} ≠ {t_sec})")),
            };
        }

        let f_ch = from_s.meta.wireless_channel.trim();
        let t_ch = to_s.meta.wireless_channel.trim();
        if !f_ch.is_empty()
            && !t_ch.is_empty()
            && !f_ch.eq_ignore_ascii_case("auto")
            && !t_ch.eq_ignore_ascii_case("auto")
            && f_ch != t_ch
        {
            wireless_warning = Some(format!("Wireless channel mismatch (Ch {f_ch} ≠ Ch {t_ch})"));
        } else if f_sec.eq_ignore_ascii_case("open") || t_sec.eq_ignore_ascii_case("open") {
            wireless_warning =
                Some("Wireless security is Open (unencrypted — consider WPA2/WPA3)".to_string());
        }
    }

    // VLAN check
    if let Err(vlan_err) = vlans_compatible(
        from_s,
        &conn.from.port_id,
        to_s,
        &conn.to.port_id,
        &conn.vlan,
    ) {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Down,
            speed_label: speed_display,
            reason: Some(vlan_err),
        };
    }

    // Speed mismatch check
    let f_spd = port_config(from_s, &conn.from.port_id)
        .and_then(|p| p.speed_mbps)
        .or_else(|| parse_speed_mbps(&conn.speed_label));
    let t_spd = port_config(to_s, &conn.to.port_id).and_then(|p| p.speed_mbps);
    if let (Some(a), Some(b)) = (f_spd, t_spd) {
        if a != b {
            return LinkEvaluation {
                connector_id: conn.id,
                status: LinkHealthStatus::Warning,
                speed_label: speed_display,
                reason: Some(format!("Speed mismatch ({a} Mbps vs {b} Mbps)")),
            };
        }
    }

    // UTP close to limit warning (90..=100m)
    if conn.media == LinkMedia::Utp {
        if let Some(len) = conn.length_meters {
            if len > 90.0 {
                return LinkEvaluation {
                    connector_id: conn.id,
                    status: LinkHealthStatus::Warning,
                    speed_label: speed_display,
                    reason: Some(format!("UTP cable length {len:.0}m is near the 100m limit")),
                };
            }
        }
    }

    if let Some(warn) = wireless_warning {
        return LinkEvaluation {
            connector_id: conn.id,
            status: LinkHealthStatus::Warning,
            speed_label: speed_display,
            reason: Some(warn),
        };
    }

    LinkEvaluation {
        connector_id: conn.id,
        status: LinkHealthStatus::Up,
        speed_label: speed_display,
        reason: None,
    }
}

/// Run full network validation across all devices and links on `page`.
pub fn validate_network(page: &Page) -> NetworkValidationReport {
    let mut issues: Vec<NetworkIssue> = Vec::new();
    let mut issue_seq = 1usize;
    let mut push_issue = |severity: IssueSeverity,
                          code: &str,
                          message: String,
                          shape_id: Option<ShapeId>,
                          connector_id: Option<ConnectorId>| {
        issues.push(NetworkIssue {
            id: format!("net-{issue_seq}"),
            severity,
            code: code.to_string(),
            message,
            shape_id,
            connector_id,
        });
        issue_seq += 1;
    };

    // Count port usage & links per device
    let mut port_use_counts: HashMap<(ShapeId, String), usize> = HashMap::new();
    let mut links_per_shape: HashMap<ShapeId, usize> = HashMap::new();
    for c in &page.connectors {
        *port_use_counts
            .entry((c.from.shape_id, c.from.port_id.clone()))
            .or_insert(0) += 1;
        *port_use_counts
            .entry((c.to.shape_id, c.to.port_id.clone()))
            .or_insert(0) += 1;
        *links_per_shape.entry(c.from.shape_id).or_insert(0) += 1;
        *links_per_shape.entry(c.to.shape_id).or_insert(0) += 1;
    }

    // 1. Evaluate every link
    let mut link_states = Vec::with_capacity(page.connectors.len());
    let mut healthy_links = 0usize;
    let mut fault_links = 0usize;
    for c in &page.connectors {
        let ev = evaluate_single_link(c, page, &port_use_counts);
        match ev.status {
            LinkHealthStatus::Up => healthy_links += 1,
            LinkHealthStatus::Warning => {
                fault_links += 1;
                if let Some(ref reason) = ev.reason {
                    push_issue(
                        IssueSeverity::Warning,
                        wireless_issue_code(reason, false),
                        reason.clone(),
                        None,
                        Some(c.id),
                    );
                }
            }
            LinkHealthStatus::Down => {
                fault_links += 1;
                if let Some(ref reason) = ev.reason {
                    push_issue(
                        IssueSeverity::Error,
                        wireless_issue_code(reason, true),
                        reason.clone(),
                        None,
                        Some(c.id),
                    );
                }
            }
        }
        link_states.push(ev);
    }

    // 2. Duplicate IP, invalid IP, gateway outside subnet, port count exceeded, unlinked devices
    let mut ip_map: HashMap<Ipv4Addr, Vec<ShapeId>> = HashMap::new();
    let net_devices: Vec<&Shape> = page
        .shapes
        .iter()
        .filter(|s| is_network_device(s))
        .collect();

    for s in &net_devices {
        let name = shape_name(s);
        let ip_raw = s.meta.ip_address.trim();
        if !ip_raw.is_empty() {
            match parse_ipv4(ip_raw) {
                Some(ip) => {
                    ip_map.entry(ip).or_default().push(s.id);
                    let mask = parse_mask(&s.meta.subnet_mask);
                    let gw_raw = s.meta.gateway.trim();
                    if !gw_raw.is_empty() {
                        match parse_ipv4(gw_raw) {
                            Some(gw) => {
                                if !same_subnet(ip, gw, mask) {
                                    push_issue(
                                        IssueSeverity::Error,
                                        "GW_OUTSIDE_SUBNET",
                                        format!("{name}: gateway {gw} is outside subnet of {ip}"),
                                        Some(s.id),
                                        None,
                                    );
                                }
                            }
                            None => {
                                push_issue(
                                    IssueSeverity::Error,
                                    "INVALID_GATEWAY",
                                    format!("{name}: invalid gateway '{gw_raw}'"),
                                    Some(s.id),
                                    None,
                                );
                            }
                        }
                    }
                }
                None => {
                    push_issue(
                        IssueSeverity::Error,
                        "INVALID_IP",
                        format!("{name}: invalid IPv4 address '{ip_raw}'"),
                        Some(s.id),
                        None,
                    );
                }
            }
        }

        // Port count exceeded (count only non-wireless links against wired physical ports; RF ports are shared)
        if let Some(st) = s.stencil_id.as_deref().and_then(find_stencil) {
            let wired_port_capacity = st
                .ports
                .iter()
                .filter(|p| p.kind != PortKind::Wireless)
                .count();
            let used_wired_links = page
                .connectors
                .iter()
                .filter(|c| {
                    c.media != LinkMedia::Wireless
                        && (c.from.shape_id == s.id || c.to.shape_id == s.id)
                })
                .count();
            if wired_port_capacity > 0 && used_wired_links > wired_port_capacity {
                push_issue(
                    IssueSeverity::Error,
                    "PORT_COUNT_EXCEEDED",
                    format!(
                        "{name}: {used_wired_links} wired links exceed physical port capacity ({wired_port_capacity})"
                    ),
                    Some(s.id),
                    None,
                );
            }
        }

        // Unlinked device
        if s.meta.active && links_per_shape.get(&s.id).copied().unwrap_or(0) == 0 {
            push_issue(
                IssueSeverity::Warning,
                "NO_LINK",
                format!("{name}: device has no network link"),
                Some(s.id),
                None,
            );
        }
    }

    for (ip, ids) in &ip_map {
        if ids.len() > 1 {
            for &sid in ids {
                push_issue(
                    IssueSeverity::Error,
                    "DUPLICATE_IP",
                    format!(
                        "Duplicate IP address {ip} detected on {} devices",
                        ids.len()
                    ),
                    Some(sid),
                    None,
                );
            }
        }
    }

    // 3. PoE budget checks on PoE switches
    let mut poe_usage = Vec::new();
    let link_up_set: HashSet<ConnectorId> = link_states
        .iter()
        .filter(|l| l.status != LinkHealthStatus::Down)
        .map(|l| l.connector_id)
        .collect();

    for sw in &net_devices {
        if infer_device_role(sw) != DeviceRole::PoeSwitch {
            continue;
        }
        let budget = default_poe_budget(sw);
        let mut used = 0u32;
        for c in &page.connectors {
            if !c.enabled {
                continue;
            }
            let peer_id = if c.from.shape_id == sw.id {
                Some(c.to.shape_id)
            } else if c.to.shape_id == sw.id {
                Some(c.from.shape_id)
            } else {
                None
            };
            if let Some(pid) = peer_id {
                if let Some(peer) = page.shape(pid) {
                    if peer.meta.active
                        && matches!(
                            infer_device_role(peer),
                            DeviceRole::Camera | DeviceRole::AccessPoint
                        )
                    {
                        used += peer.meta.power_watts.unwrap_or(12) as u32;
                    }
                }
            }
        }
        let exceeded = used > budget;
        if exceeded {
            push_issue(
                IssueSeverity::Error,
                "POE_BUDGET_EXCEEDED",
                format!(
                    "{}: PoE draw ({used}W) exceeds switch budget ({budget}W)",
                    shape_name(sw)
                ),
                Some(sw.id),
                None,
            );
        }
        poe_usage.push(SwitchPoeUsage {
            shape_id: sw.id,
            switch_name: shape_name(sw),
            used_watts: used,
            budget_watts: budget,
            exceeded,
        });
    }

    // 4. L2 switch loop without STP detection
    let mut sw_adj: HashMap<ShapeId, Vec<(ShapeId, ConnectorId)>> = HashMap::new();
    for c in &page.connectors {
        if !link_up_set.contains(&c.id) {
            continue;
        }
        if let (Some(a), Some(b)) = (page.shape(c.from.shape_id), page.shape(c.to.shape_id)) {
            if is_l2_switch(infer_device_role(a)) && is_l2_switch(infer_device_role(b)) {
                sw_adj.entry(a.id).or_default().push((b.id, c.id));
                sw_adj.entry(b.id).or_default().push((a.id, c.id));
            }
        }
    }
    let mut visited_sw: HashSet<ShapeId> = HashSet::new();
    let mut loop_reported = false;
    for &start in sw_adj.keys() {
        if visited_sw.contains(&start) || loop_reported {
            continue;
        }
        let mut stack = vec![(start, None::<ShapeId>)];
        let mut comp = Vec::new();
        while let Some((node, parent)) = stack.pop() {
            if !visited_sw.insert(node) {
                continue;
            }
            comp.push(node);
            if let Some(neighbors) = sw_adj.get(&node) {
                for &(nb, cid) in neighbors {
                    if Some(nb) == parent {
                        continue;
                    }
                    if visited_sw.contains(&nb) {
                        let any_no_stp = comp.iter().any(|&sid| {
                            page.shape(sid).map(|s| !s.meta.stp_enabled).unwrap_or(true)
                        });
                        if any_no_stp && !loop_reported {
                            loop_reported = true;
                            push_issue(
                                IssueSeverity::Error,
                                "L2_LOOP_NO_STP",
                                "Layer-2 switching loop detected without STP enabled".to_string(),
                                Some(node),
                                Some(cid),
                            );
                        }
                    } else {
                        stack.push((nb, Some(node)));
                    }
                }
            }
        }
    }

    // 5. Isolated groups detection (among active linked network devices)
    let mut adj: HashMap<ShapeId, Vec<ShapeId>> = HashMap::new();
    for c in &page.connectors {
        if link_up_set.contains(&c.id) {
            adj.entry(c.from.shape_id).or_default().push(c.to.shape_id);
            adj.entry(c.to.shape_id).or_default().push(c.from.shape_id);
        }
    }
    let linked_active: Vec<ShapeId> = net_devices
        .iter()
        .filter(|s| s.meta.active && links_per_shape.get(&s.id).copied().unwrap_or(0) > 0)
        .map(|s| s.id)
        .collect();
    let mut seen_comp: HashSet<ShapeId> = HashSet::new();
    let mut components = 0usize;
    for &sid in &linked_active {
        if seen_comp.contains(&sid) {
            continue;
        }
        components += 1;
        let mut q = VecDeque::from([sid]);
        seen_comp.insert(sid);
        while let Some(u) = q.pop_front() {
            if let Some(nbs) = adj.get(&u) {
                for &v in nbs {
                    if seen_comp.insert(v) {
                        q.push_back(v);
                    }
                }
            }
        }
    }
    if components > 1 {
        push_issue(
            IssueSeverity::Warning,
            "ISOLATED_GROUPS",
            format!("Network is split into {components} isolated device groups"),
            linked_active.first().copied(),
            None,
        );
    }

    // 6. Camera -> NVR reachability
    for row in test_cameras_to_nvr(page) {
        if !row.passed {
            push_issue(
                IssueSeverity::Error,
                "CAMERA_UNREACHABLE_NVR",
                format!("{} cannot reach NVR: {}", row.camera_name, row.reason),
                Some(row.camera_id),
                None,
            );
        }
    }

    // 7. Access Point wired uplink check (mesh nodes may also uplink wirelessly to another AP/Router)
    for ap in &net_devices {
        if !ap.meta.active || infer_device_role(ap) != DeviceRole::AccessPoint {
            continue;
        }
        let st_id = ap.stencil_id.as_deref().unwrap_or("");
        if st_id == "wireless_controller" {
            continue;
        }
        let is_mesh = st_id == "wifi_mesh_node";
        let has_wired_uplink = page.connectors.iter().any(|c| {
            link_up_set.contains(&c.id)
                && c.media != LinkMedia::Wireless
                && (c.from.shape_id == ap.id || c.to.shape_id == ap.id)
        });
        let has_mesh_backhaul = is_mesh
            && page.connectors.iter().any(|c| {
                if !link_up_set.contains(&c.id) || c.media != LinkMedia::Wireless {
                    return false;
                }
                let peer_id = if c.from.shape_id == ap.id {
                    c.to.shape_id
                } else if c.to.shape_id == ap.id {
                    c.from.shape_id
                } else {
                    return false;
                };
                page.shape(peer_id).is_some_and(|peer| {
                    matches!(
                        infer_device_role(peer),
                        DeviceRole::AccessPoint | DeviceRole::Router | DeviceRole::Firewall
                    )
                })
            });
        if !has_wired_uplink && !has_mesh_backhaul {
            push_issue(
                IssueSeverity::Error,
                "AP_NO_WIRED_UPLINK",
                format!(
                    "{}: Access Point has no active wired uplink",
                    shape_name(ap)
                ),
                Some(ap.id),
                None,
            );
        }
    }

    NetworkValidationReport {
        issues,
        link_states,
        poe_usage,
        healthy_links,
        fault_links,
    }
}

/// Trace hop-by-hop network path from `from_id` to `to_id` checking power, link faults, PoE, VLAN, and L3 routing.
pub fn trace_path(page: &Page, from_id: ShapeId, to_id: ShapeId) -> PathTraceResult {
    let Some(src) = page.shape(from_id) else {
        return PathTraceResult {
            success: false,
            hops: vec![],
            failed_hop_shape_id: Some(from_id),
            failed_connector_id: None,
            reason: "Source device not found".to_string(),
        };
    };
    let Some(dst) = page.shape(to_id) else {
        return PathTraceResult {
            success: false,
            hops: vec![],
            failed_hop_shape_id: Some(to_id),
            failed_connector_id: None,
            reason: "Destination device not found".to_string(),
        };
    };

    if !src.meta.active {
        return PathTraceResult {
            success: false,
            hops: vec![PathHop {
                shape_id: src.id,
                connector_id: None,
                device_name: shape_name(src),
                ip: src.meta.ip_address.clone(),
                ok: false,
                note: "Powered off".to_string(),
            }],
            failed_hop_shape_id: Some(src.id),
            failed_connector_id: None,
            reason: format!("{} is powered off", shape_name(src)),
        };
    }

    // Precompute port usage and link evaluations
    let mut port_use_counts: HashMap<(ShapeId, String), usize> = HashMap::new();
    for c in &page.connectors {
        *port_use_counts
            .entry((c.from.shape_id, c.from.port_id.clone()))
            .or_insert(0) += 1;
        *port_use_counts
            .entry((c.to.shape_id, c.to.port_id.clone()))
            .or_insert(0) += 1;
    }

    let mut eval_map: HashMap<ConnectorId, LinkEvaluation> = HashMap::new();
    let mut adj: HashMap<ShapeId, Vec<(ShapeId, ConnectorId)>> = HashMap::new();
    for c in &page.connectors {
        eval_map.insert(c.id, evaluate_single_link(c, page, &port_use_counts));
        adj.entry(c.from.shape_id)
            .or_default()
            .push((c.to.shape_id, c.id));
        adj.entry(c.to.shape_id)
            .or_default()
            .push((c.from.shape_id, c.id));
    }

    // BFS preferring healthy links first; if none, fall back to physical path to report exact failing hop
    let find_bfs = |only_healthy: bool| -> Option<Vec<(ShapeId, Option<ConnectorId>)>> {
        let mut q = VecDeque::from([from_id]);
        let mut prev: HashMap<ShapeId, (ShapeId, ConnectorId)> = HashMap::new();
        let mut seen: HashSet<ShapeId> = HashSet::from([from_id]);
        while let Some(u) = q.pop_front() {
            if u == to_id {
                let mut path = vec![(to_id, None)];
                let mut cur = to_id;
                while let Some(&(p, cid)) = prev.get(&cur) {
                    if let Some(last) = path.last_mut() {
                        last.1 = Some(cid);
                    }
                    path.push((p, None));
                    cur = p;
                }
                path.reverse();
                return Some(path);
            }
            if let Some(nbs) = adj.get(&u) {
                for &(v, cid) in nbs {
                    if seen.contains(&v) {
                        continue;
                    }
                    if only_healthy {
                        let status = eval_map
                            .get(&cid)
                            .map(|e| e.status)
                            .unwrap_or(LinkHealthStatus::Down);
                        if status == LinkHealthStatus::Down {
                            continue;
                        }
                    }
                    seen.insert(v);
                    prev.insert(v, (u, cid));
                    q.push_back(v);
                }
            }
        }
        None
    };

    let raw_path = find_bfs(true).or_else(|| find_bfs(false));
    let Some(path) = raw_path else {
        return PathTraceResult {
            success: false,
            hops: vec![PathHop {
                shape_id: src.id,
                connector_id: None,
                device_name: shape_name(src),
                ip: src.meta.ip_address.clone(),
                ok: false,
                note: "No route to destination".to_string(),
            }],
            failed_hop_shape_id: Some(src.id),
            failed_connector_id: None,
            reason: format!(
                "No physical link path from {} to {}",
                shape_name(src),
                shape_name(dst)
            ),
        };
    };

    // Walk hops and validate every link, device power, PoE budget, and cross-subnet L3 routing
    let mut hops = Vec::with_capacity(path.len());
    let mut crossed_router =
        is_l3_router(infer_device_role(src)) || is_l3_router(infer_device_role(dst));

    for (sid, maybe_cid) in &path {
        let Some(dev) = page.shape(*sid) else {
            continue;
        };
        if is_l3_router(infer_device_role(dev)) {
            crossed_router = true;
        }
        if let Some(cid) = maybe_cid {
            if let Some(ev) = eval_map.get(cid) {
                if ev.status == LinkHealthStatus::Down {
                    let reason = ev.reason.clone().unwrap_or_else(|| "Link down".to_string());
                    hops.push(PathHop {
                        shape_id: dev.id,
                        connector_id: Some(*cid),
                        device_name: shape_name(dev),
                        ip: dev.meta.ip_address.clone(),
                        ok: false,
                        note: reason.clone(),
                    });
                    return PathTraceResult {
                        success: false,
                        hops,
                        failed_hop_shape_id: Some(dev.id),
                        failed_connector_id: Some(*cid),
                        reason,
                    };
                }
            }
        }
        if !dev.meta.active {
            let reason = format!("{} is powered off", shape_name(dev));
            hops.push(PathHop {
                shape_id: dev.id,
                connector_id: *maybe_cid,
                device_name: shape_name(dev),
                ip: dev.meta.ip_address.clone(),
                ok: false,
                note: "Offline".to_string(),
            });
            return PathTraceResult {
                success: false,
                hops,
                failed_hop_shape_id: Some(dev.id),
                failed_connector_id: *maybe_cid,
                reason,
            };
        }
        let hop_note = maybe_cid
            .and_then(|cid| page.connectors.iter().find(|c| c.id == cid))
            .filter(|c| c.media == LinkMedia::Wireless)
            .map(|_| {
                let band = dev.meta.wireless_band.trim();
                let ssid = dev.meta.ssid.trim();
                match (band.is_empty(), ssid.is_empty()) {
                    (false, false) => format!("Wi-Fi ({band} • {ssid})"),
                    (false, true) => format!("Wi-Fi ({band})"),
                    (true, false) => format!("Wi-Fi ({ssid})"),
                    (true, true) => "Wireless OK".to_string(),
                }
            })
            .unwrap_or_else(|| "OK".to_string());
        hops.push(PathHop {
            shape_id: dev.id,
            connector_id: *maybe_cid,
            device_name: shape_name(dev),
            ip: dev.meta.ip_address.clone(),
            ok: true,
            note: hop_note,
        });
    }

    // Cross-subnet check: if source & destination have IPv4s in different subnets, require gateway + L3 hop
    if let (Some(sip), Some(dip)) = (
        parse_ipv4(&src.meta.ip_address),
        parse_ipv4(&dst.meta.ip_address),
    ) {
        let mask = parse_mask(&src.meta.subnet_mask);
        if !same_subnet(sip, dip, mask) {
            if src.meta.gateway.trim().is_empty() {
                return PathTraceResult {
                    success: false,
                    hops,
                    failed_hop_shape_id: Some(src.id),
                    failed_connector_id: None,
                    reason: format!(
                        "Cross-subnet traffic ({sip} -> {dip}) requires a gateway on {}",
                        shape_name(src)
                    ),
                };
            }
            if !crossed_router {
                return PathTraceResult {
                    success: false,
                    hops,
                    failed_hop_shape_id: Some(dst.id),
                    failed_connector_id: None,
                    reason: format!(
                        "Cross-subnet traffic ({sip} -> {dip}) has no Router/L3 switch in path"
                    ),
                };
            }
        }
    }

    PathTraceResult {
        success: true,
        hops,
        failed_hop_shape_id: None,
        failed_connector_id: None,
        reason: "Reachable".to_string(),
    }
}

/// Simulate an ICMP Ping from `from_id` to `to_id`.
pub fn ping(page: &Page, from_id: ShapeId, to_id: ShapeId) -> PingResult {
    let trace = trace_path(page, from_id, to_id);
    if trace.success {
        let hop_count = trace.hops.len().saturating_sub(1).max(1) as u32;
        let mut rtt_ms = 0u32;
        for hop in &trace.hops {
            if let Some(cid) = hop.connector_id {
                let is_wl = page
                    .connectors
                    .iter()
                    .find(|c| c.id == cid)
                    .is_some_and(|c| c.media == LinkMedia::Wireless);
                rtt_ms += if is_wl { 5 } else { 2 };
            }
        }
        let rtt_ms = rtt_ms.max(2);
        PingResult {
            from_id,
            to_id,
            success: true,
            rtt_ms: Some(rtt_ms),
            packet_loss_pct: 0,
            hops: trace.hops,
            failed_hop_shape_id: None,
            failed_connector_id: None,
            reason: format!("Reply received in {rtt_ms} ms ({hop_count} hops)"),
        }
    } else {
        PingResult {
            from_id,
            to_id,
            success: false,
            rtt_ms: None,
            packet_loss_pct: 100,
            hops: trace.hops,
            failed_hop_shape_id: trace.failed_hop_shape_id,
            failed_connector_id: trace.failed_connector_id,
            reason: trace.reason,
        }
    }
}

/// Test reachability from every Camera on `page` to the first NVR/Server device.
pub fn test_cameras_to_nvr(page: &Page) -> Vec<CameraNvrTestRow> {
    let nvrs: Vec<&Shape> = page
        .shapes
        .iter()
        .filter(|s| infer_device_role(s) == DeviceRole::NvrServer)
        .collect();
    let cameras: Vec<&Shape> = page
        .shapes
        .iter()
        .filter(|s| infer_device_role(s) == DeviceRole::Camera)
        .collect();

    let mut rows = Vec::with_capacity(cameras.len());
    for cam in cameras {
        let Some(nvr) = nvrs.first().copied() else {
            rows.push(CameraNvrTestRow {
                camera_id: cam.id,
                camera_name: shape_name(cam),
                camera_ip: cam.meta.ip_address.clone(),
                nvr_id: None,
                nvr_name: "-".to_string(),
                passed: false,
                hops: 0,
                rtt_ms: None,
                reason: "No NVR/Server found on page".to_string(),
            });
            continue;
        };
        let res = ping(page, cam.id, nvr.id);
        rows.push(CameraNvrTestRow {
            camera_id: cam.id,
            camera_name: shape_name(cam),
            camera_ip: cam.meta.ip_address.clone(),
            nvr_id: Some(nvr.id),
            nvr_name: shape_name(nvr),
            passed: res.success,
            hops: res.hops.len().saturating_sub(1),
            rtt_ms: res.rtt_ms,
            reason: res.reason,
        });
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::templates::create_from_template;

    #[test]
    fn cctv_demo_has_working_cameras_and_one_deliberate_fault() {
        let doc = create_from_template("building_cctv");
        let page = doc.active_page();
        let report = validate_network(page);
        assert!(
            report.healthy_links >= 4,
            "expected at least 4 healthy links"
        );
        assert!(
            report.fault_links >= 1,
            "expected at least 1 deliberate fault link"
        );

        let rows = test_cameras_to_nvr(page);
        assert_eq!(rows.len(), 4, "CCTV demo should have 4 cameras");
        let passed = rows.iter().filter(|r| r.passed).count();
        let failed = rows.iter().filter(|r| !r.passed).count();
        assert_eq!(passed, 3, "3 cameras should reach NVR cleanly");
        assert_eq!(failed, 1, "1 deliberate fault camera should fail");
    }

    #[test]
    fn detects_duplicate_ip_and_poe_budget_exceeded() {
        let mut doc = create_from_template("building_cctv");
        let page = doc.active_page_mut();
        // Force duplicate IP + tiny PoE budget
        for s in &mut page.shapes {
            if s.stencil_id.as_deref() == Some("switch_24p_poe") {
                s.meta.poe_budget_watts = Some(20);
            }
            if s.stencil_id
                .as_deref()
                .is_some_and(|id| id.starts_with("cam_dome"))
            {
                s.meta.ip_address = "192.168.20.11".to_string();
            }
        }
        let report = validate_network(page);
        assert!(report.issues.iter().any(|i| i.code == "DUPLICATE_IP"));
        assert!(report
            .issues
            .iter()
            .any(|i| i.code == "POE_BUDGET_EXCEEDED"));
    }

    fn make_wireless_test_page() -> Page {
        use crate::geometry::Rect;
        use crate::model::{ConnectorEndpoint, ConnectorKind, ShapeKind};
        let mut page = Page::new(1, "Wireless Test");

        let mut sw = Shape::new_basic(1, ShapeKind::Stencil, Rect::new(40.0, 40.0, 260.0, 44.0), 1);
        sw.stencil_id = Some("switch_8p_poe".into());
        sw.text = "Core PoE Switch".into();
        sw.meta.ip_address = "192.168.10.2".into();

        let mut ap = Shape::new_basic(2, ShapeKind::Stencil, Rect::new(360.0, 40.0, 76.0, 76.0), 1);
        ap.stencil_id = Some("ap_ceiling".into());
        ap.text = "Lobby AP-1".into();
        ap.meta.ip_address = "192.168.10.10".into();
        ap.meta.ssid = "Corp-WiFi".into();
        ap.meta.wireless_band = "Dual-Band".into();
        ap.meta.wireless_channel = "36".into();
        ap.meta.wireless_security = "WPA3".into();

        let mut laptop = Shape::new_basic(
            3,
            ShapeKind::Stencil,
            Rect::new(520.0, 20.0, 102.0, 66.0),
            1,
        );
        laptop.stencil_id = Some("wireless_laptop".into());
        laptop.text = "Engineer Laptop".into();
        laptop.meta.ip_address = "192.168.10.50".into();
        laptop.meta.ssid = "Corp-WiFi".into();
        laptop.meta.wireless_band = "5 GHz".into();
        laptop.meta.wireless_security = "WPA3".into();

        let mut phone = Shape::new_basic(
            4,
            ShapeKind::Stencil,
            Rect::new(520.0, 120.0, 46.0, 78.0),
            1,
        );
        phone.stencil_id = Some("wireless_smartphone".into());
        phone.text = "Ops Smartphone".into();
        phone.meta.ip_address = "192.168.10.51".into();
        phone.meta.ssid = "Corp-WiFi".into();
        phone.meta.wireless_band = "2.4 GHz".into();
        phone.meta.wireless_security = "WPA3".into();

        page.shapes = vec![sw, ap, laptop, phone];
        page.connectors = vec![
            Connector {
                id: 101,
                kind: ConnectorKind::Orthogonal,
                media: LinkMedia::Utp,
                cable_type: crate::model::CableType::Auto,
                show_cable_badge: true,
                from: ConnectorEndpoint {
                    shape_id: 1,
                    port_id: "Gi1/0/1".into(),
                },
                to: ConnectorEndpoint {
                    shape_id: 2,
                    port_id: "eth_poe".into(),
                },
                label: "".into(),
                speed_label: "1G".into(),
                vlan: "".into(),
                length_meters: Some(15.0),
                color: [22, 139, 255, 255],
                width: 2.0,
                enabled: true,
                manual_points: Vec::new(),
            },
            Connector {
                id: 102,
                kind: ConnectorKind::Straight,
                media: LinkMedia::Wireless,
                cable_type: crate::model::CableType::WirelessWifi,
                show_cable_badge: true,
                from: ConnectorEndpoint {
                    shape_id: 2,
                    port_id: "wifi".into(),
                },
                to: ConnectorEndpoint {
                    shape_id: 3,
                    port_id: "wifi".into(),
                },
                label: "".into(),
                speed_label: "Wi-Fi 6".into(),
                vlan: "".into(),
                length_meters: Some(8.0),
                color: [139, 92, 246, 255],
                width: 2.0,
                enabled: true,
                manual_points: Vec::new(),
            },
            Connector {
                id: 103,
                kind: ConnectorKind::Straight,
                media: LinkMedia::Wireless,
                cable_type: crate::model::CableType::WirelessWifi,
                show_cable_badge: true,
                from: ConnectorEndpoint {
                    shape_id: 2,
                    port_id: "wifi".into(),
                },
                to: ConnectorEndpoint {
                    shape_id: 4,
                    port_id: "wifi".into(),
                },
                label: "".into(),
                speed_label: "Wi-Fi 6".into(),
                vlan: "".into(),
                length_meters: Some(6.0),
                color: [139, 92, 246, 255],
                width: 2.0,
                enabled: true,
                manual_points: Vec::new(),
            },
        ];
        page
    }

    #[test]
    fn wireless_multi_client_trace_and_ping_succeed_through_ap() {
        let page = make_wireless_test_page();
        let report = validate_network(&page);
        assert_eq!(report.healthy_links, 3);
        assert_eq!(report.fault_links, 0);
        assert!(
            report.issues.is_empty(),
            "expected no issues, got: {:?}",
            report.issues
        );

        let res = ping(&page, 3, 1);
        assert!(res.success, "laptop -> AP -> switch ping should succeed");
        assert_eq!(
            res.rtt_ms,
            Some(7),
            "1 wireless hop (5ms) + 1 wired hop (2ms) = 7ms"
        );
        assert!(res.hops.iter().any(|h| h.note.contains("Wi-Fi")));
    }

    #[test]
    fn wireless_validation_detects_ssid_band_security_and_ap_uplink_faults() {
        let mut page = make_wireless_test_page();

        // 1. SSID mismatch on laptop
        page.shape_mut(3).unwrap().meta.ssid = "Guest-WiFi".into();
        let report = validate_network(&page);
        assert!(report
            .issues
            .iter()
            .any(|i| i.code == "WIRELESS_SSID_MISMATCH"));
        assert!(!ping(&page, 3, 1).success);

        // 2. Band mismatch (AP forced to 6 GHz vs phone on 2.4 GHz)
        page.shape_mut(3).unwrap().meta.ssid = "Corp-WiFi".into();
        page.shape_mut(2).unwrap().meta.wireless_band = "6 GHz".into();
        let report = validate_network(&page);
        assert!(report
            .issues
            .iter()
            .any(|i| i.code == "WIRELESS_BAND_MISMATCH"));

        // 3. Security mismatch (WPA3 vs WPA2)
        page.shape_mut(2).unwrap().meta.wireless_band = "Dual-Band".into();
        page.shape_mut(4).unwrap().meta.wireless_security = "WPA2".into();
        let report = validate_network(&page);
        assert!(report
            .issues
            .iter()
            .any(|i| i.code == "WIRELESS_SECURITY_MISMATCH"));

        // 4. Cut AP wired uplink -> AP_NO_WIRED_UPLINK
        page.shape_mut(4).unwrap().meta.wireless_security = "WPA3".into();
        page.connectors[0].enabled = false;
        let report = validate_network(&page);
        assert!(report.issues.iter().any(|i| i.code == "AP_NO_WIRED_UPLINK"));
    }

    #[test]
    fn legacy_equipment_meta_json_deserializes_with_wireless_defaults() {
        use crate::stencil::EquipmentMeta;
        let legacy_json = r#"{
            "display_name": "Old AP",
            "ip_address": "192.168.1.5",
            "mac_address": "",
            "model": "U6-Pro",
            "brand": "Ubiquiti",
            "serial_number": "",
            "location": "",
            "vlan": "10",
            "active": true,
            "rack_u_height": null,
            "power_watts": 12,
            "notes": ""
        }"#;
        let meta: EquipmentMeta = serde_json::from_str(legacy_json).expect("legacy json");
        assert_eq!(meta.display_name, "Old AP");
        assert!(meta.ssid.is_empty());
        assert!(meta.wireless_band.is_empty());
        assert!(meta.wireless_channel.is_empty());
        assert!(meta.wireless_security.is_empty());
        assert!(!meta.show_coverage);
        assert_eq!(meta.coverage_radius_meters, None);
    }
}
