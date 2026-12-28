//! Pure-Rust Automatic Network Topology & BOM Solver (Phase 3).
//!
//! Computes:
//! - Optional Wi-Fi AP placement with wall-attenuation propagation check.
//! - PoE Access Switch clustering enforcing Cat6 90m cable limit, 20% spare ports, and PoE watt budgets.
//! - Main/Core Switch (`is_main = true`, `★ MAIN`) placement in the Monitoring / Server Room
//!   with Single-Mode Fiber (`FiberSM`) uplinks from every access PoE switch.
//! - Orthogonal cable routing & length estimation (Cat6 + Fiber SM).
//! - NVR channel/HDD storage sizing (30-day H.265 default), UPS VA sizing, Rack U sizing,
//!   and a complete bilingual (`EN`/`FA`) Bill of Materials (BOM).

use crate::model::{
    BomLineItem, CameraPlacementPlan, FloorPlanAnalysis, NetworkBomConfig, NetworkBomPlan, NvrSpec,
    PlacedAccessPoint, PlacedCableRun, PlacedSwitch, Point2, RackSpec, RecommendedCameraKind,
    SpaceKind, UpsSpec, WallSegment,
};
use std::collections::BTreeMap;

#[derive(Debug, Clone)]
struct PoeEndpoint {
    is_camera: bool,
    entity_id: u32,
    label: String,
    pos: Point2,
    mount_height_m: f64,
    poe_watts: f64,
}

/// Solve complete network topology, switch hierarchy, cabling, NVR/HDD/UPS/Rack, and BOM.
pub fn solve_network_and_bom(
    analysis: &FloorPlanAnalysis,
    camera_plan: &CameraPlacementPlan,
    config: &NetworkBomConfig,
) -> NetworkBomPlan {
    let server_pos = analysis
        .suggested_server_room
        .unwrap_or_else(|| Point2::new(analysis.width_m * 0.5, analysis.depth_m * 0.5));

    // 1. Optional Wi-Fi AP placement with wall attenuation.
    let mut access_points: Vec<PlacedAccessPoint> = if config.include_wifi_aps {
        place_wifi_access_points(analysis, config)
    } else {
        Vec::new()
    };

    // 2. Collect all PoE endpoints (cameras + optional Wi-Fi APs).
    let mut endpoints: Vec<PoeEndpoint> =
        Vec::with_capacity(camera_plan.cameras.len() + access_points.len());
    for cam in &camera_plan.cameras {
        endpoints.push(PoeEndpoint {
            is_camera: true,
            entity_id: cam.id,
            label: cam.label.clone(),
            pos: cam.position,
            mount_height_m: cam.mount_height_m,
            poe_watts: cam.poe_watts,
        });
    }
    for ap in &access_points {
        endpoints.push(PoeEndpoint {
            is_camera: false,
            entity_id: ap.id,
            label: ap.label.clone(),
            pos: ap.position,
            mount_height_m: ap.mount_height_m,
            poe_watts: ap.poe_watts,
        });
    }

    // 3. Cluster PoE endpoints respecting max Cat6 cable run (default 90m) and switch capacity.
    let max_cat6 = config.max_cat6_run_m.clamp(45.0, 95.0);
    let slack = config.cable_slack_factor.clamp(1.05, 1.5);
    let spare_factor = 1.0 + (config.spare_port_percent.clamp(0.0, 50.0) / 100.0);

    let mut direct_to_core: Vec<usize> = Vec::new();
    let mut remote_indices: Vec<usize> = Vec::new();

    for (idx, ep) in endpoints.iter().enumerate() {
        let est_len = estimate_cable_length_m(server_pos, ep.pos, ep.mount_height_m, slack);
        if est_len <= max_cat6 {
            direct_to_core.push(idx);
        } else {
            remote_indices.push(idx);
        }
    }

    // Build access switch clusters for endpoints beyond 90m from server room.
    // Also split if direct_to_core exceeds a single 48-port PoE switch (38 active + 20% spare).
    let mut access_clusters: Vec<(Point2, Vec<usize>)> = Vec::new();
    let max_active_per_switch = (48.0 / spare_factor).floor() as usize;

    if direct_to_core.len() > max_active_per_switch {
        // Move farthest direct endpoints into remote clustering.
        direct_to_core.sort_by(|&a, &b| {
            let da = server_pos.dist(endpoints[a].pos);
            let db = server_pos.dist(endpoints[b].pos);
            da.total_cmp(&db)
        });
        let overflow = direct_to_core.split_off(max_active_per_switch);
        remote_indices.extend(overflow);
    }

    let mut unassigned = remote_indices;
    while !unassigned.is_empty() {
        // Pick the farthest unassigned endpoint from server_pos as cluster seed.
        let seed_pos_idx = unassigned
            .iter()
            .enumerate()
            .max_by(|(_, &a), (_, &b)| {
                server_pos
                    .dist(endpoints[a].pos)
                    .total_cmp(&server_pos.dist(endpoints[b].pos))
            })
            .map(|(i, _)| i)
            .unwrap_or(0);
        let seed_ep = unassigned.remove(seed_pos_idx);
        let mut cluster = vec![seed_ep];
        let mut sum_x = endpoints[seed_ep].pos.x;
        let mut sum_y = endpoints[seed_ep].pos.y;
        let mut watts = endpoints[seed_ep].poe_watts;

        // Greedily pull nearby unassigned endpoints within max_cat6 & 740W PoE / port cap.
        loop {
            let centroid = Point2::new(sum_x / cluster.len() as f64, sum_y / cluster.len() as f64);
            let next_best = unassigned
                .iter()
                .enumerate()
                .filter(|(_, &ep_i)| {
                    let ep = &endpoints[ep_i];
                    let len = estimate_cable_length_m(centroid, ep.pos, ep.mount_height_m, slack);
                    len <= max_cat6
                        && cluster.len() < max_active_per_switch
                        && (watts + ep.poe_watts) <= 680.0
                })
                .min_by(|(_, &a), (_, &b)| {
                    centroid
                        .dist(endpoints[a].pos)
                        .total_cmp(&centroid.dist(endpoints[b].pos))
                })
                .map(|(i, _)| i);

            let Some(pick_idx) = next_best else {
                break;
            };
            let ep_i = unassigned.remove(pick_idx);
            sum_x += endpoints[ep_i].pos.x;
            sum_y += endpoints[ep_i].pos.y;
            watts += endpoints[ep_i].poe_watts;
            cluster.push(ep_i);
        }

        let sw_pos = Point2::new(
            (sum_x / cluster.len() as f64).clamp(0.5, (analysis.width_m - 0.5).max(0.5)),
            (sum_y / cluster.len() as f64).clamp(0.5, (analysis.depth_m - 0.5).max(0.5)),
        );
        access_clusters.push((sw_pos, cluster));
    }

    // 4. Construct Core / Main Switch (`SW-CORE-01`, `is_main = true`) + Access PoE Switches.
    let mut switches: Vec<PlacedSwitch> = Vec::new();
    let mut cables: Vec<PlacedCableRun> = Vec::new();
    let mut next_cable_id = 1u32;

    // Core switch ports = direct endpoints + 1 NVR uplink + 1 port per access switch + spare %.
    let core_direct_poe_w: f64 = direct_to_core.iter().map(|&i| endpoints[i].poe_watts).sum();
    let core_used_ports = (direct_to_core.len() + access_clusters.len() + 1) as u16;
    let (core_ports, core_poe_budget) =
        select_switch_tier(core_used_ports, core_direct_poe_w, spare_factor);

    let mut core_cams = Vec::new();
    let mut core_aps = Vec::new();
    for &ep_i in &direct_to_core {
        let ep = &endpoints[ep_i];
        if ep.is_camera {
            core_cams.push(ep.entity_id);
        } else {
            core_aps.push(ep.entity_id);
            if let Some(ap) = access_points.iter_mut().find(|a| a.id == ep.entity_id) {
                ap.switch_id = 1;
            }
        }
        let len = estimate_cable_length_m(server_pos, ep.pos, ep.mount_height_m, slack);
        cables.push(PlacedCableRun {
            id: next_cable_id,
            from_label: "SW-CORE-01".into(),
            to_label: ep.label.clone(),
            cable_type: "Cat6".into(),
            waypoints: orthogonal_waypoints(server_pos, ep.pos),
            length_m: (len * 10.0).round() / 10.0,
            exceeds_cat6_limit: len > max_cat6,
        });
        next_cable_id += 1;
    }

    switches.push(PlacedSwitch {
        id: 1,
        label: "SW-CORE-01".into(),
        is_main: true,
        position: server_pos,
        mount_height_m: 1.8,
        port_count: core_ports,
        used_ports: core_used_ports,
        spare_ports: core_ports.saturating_sub(core_used_ports),
        poe_budget_watts: core_poe_budget,
        poe_used_watts: (core_direct_poe_w * 10.0).round() / 10.0,
        uplink_type: "Core".into(),
        parent_switch_id: None,
        connected_camera_ids: core_cams,
        connected_ap_ids: core_aps,
    });

    // Access PoE Switches with FiberSM uplinks to SW-CORE-01.
    for (ci, (sw_pos, members)) in access_clusters.into_iter().enumerate() {
        let sw_id = (ci + 2) as u32;
        let sw_label = format!("SW-POE-{:02}", ci + 1);
        let poe_w: f64 = members.iter().map(|&i| endpoints[i].poe_watts).sum();
        let used_ports = (members.len() + 1) as u16; // +1 SFP fiber uplink
        let (port_count, poe_budget) = select_switch_tier(used_ports, poe_w, spare_factor);

        let mut cam_ids = Vec::new();
        let mut ap_ids = Vec::new();
        for ep_i in members {
            let ep = &endpoints[ep_i];
            if ep.is_camera {
                cam_ids.push(ep.entity_id);
            } else {
                ap_ids.push(ep.entity_id);
                if let Some(ap) = access_points.iter_mut().find(|a| a.id == ep.entity_id) {
                    ap.switch_id = sw_id;
                }
            }
            let len = estimate_cable_length_m(sw_pos, ep.pos, ep.mount_height_m, slack);
            cables.push(PlacedCableRun {
                id: next_cable_id,
                from_label: sw_label.clone(),
                to_label: ep.label.clone(),
                cable_type: "Cat6".into(),
                waypoints: orthogonal_waypoints(sw_pos, ep.pos),
                length_m: (len * 10.0).round() / 10.0,
                exceeds_cat6_limit: len > max_cat6,
            });
            next_cable_id += 1;
        }

        // Fiber SM uplink from Access Switch -> Main/Core Switch.
        let fiber_len = estimate_cable_length_m(server_pos, sw_pos, 3.0, slack);
        cables.push(PlacedCableRun {
            id: next_cable_id,
            from_label: "SW-CORE-01".into(),
            to_label: sw_label.clone(),
            cable_type: "FiberSM".into(),
            waypoints: orthogonal_waypoints(server_pos, sw_pos),
            length_m: (fiber_len * 10.0).round() / 10.0,
            exceeds_cat6_limit: false,
        });
        next_cable_id += 1;

        switches.push(PlacedSwitch {
            id: sw_id,
            label: sw_label,
            is_main: false,
            position: sw_pos,
            mount_height_m: 2.5,
            port_count,
            used_ports,
            spare_ports: port_count.saturating_sub(used_ports),
            poe_budget_watts: poe_budget,
            poe_used_watts: (poe_w * 10.0).round() / 10.0,
            uplink_type: "FiberSM".into(),
            parent_switch_id: Some(1),
            connected_camera_ids: cam_ids,
            connected_ap_ids: ap_ids,
        });
    }

    // 5. NVR & Surveillance HDD Sizing (ONLY 32CH and 64CH NVRs; 30-day H.265 default + 15% overhead).
    let cam_count = camera_plan.cameras.len() as u16;
    let (nvr_channels, nvr_count, hdd_bays) = select_nvr_tier(cam_count);
    let nvr_stencil_id = if nvr_channels >= 64 {
        "nvr_64ch".to_string()
    } else {
        "nvr_32ch".to_string()
    };
    let total_bitrate = camera_plan.total_bitrate_mbps.max(0.0);
    let retention_days = config.retention_days.clamp(1, 365);
    // MB/s = Mbps / 8; * 86400 sec/day * days / 1_000_000 = TB (decimal TB) * 1.15 overhead.
    let required_storage_tb =
        ((total_bitrate / 8.0) * 86_400.0 * (retention_days as f64) / 1_000_000.0) * 1.15;
    let hdd_tb = config.hdd_drive_tb.clamp(2, 22);
    let hdd_count = if required_storage_tb <= 0.01 {
        1u16
    } else {
        (required_storage_tb / hdd_tb as f64).ceil().max(1.0) as u16
    };
    let nvr_watts = (nvr_count as f64) * (if nvr_channels >= 64 { 65.0 } else { 45.0 })
        + (hdd_count as f64) * 8.0;
    let nvr = NvrSpec {
        channels: nvr_channels,
        nvr_count,
        hdd_bays,
        stencil_id: nvr_stencil_id,
        used_channels: cam_count,
        total_bitrate_mbps: (total_bitrate * 10.0).round() / 10.0,
        retention_days,
        required_storage_tb: (required_storage_tb * 100.0).round() / 100.0,
        recommended_hdd_count: hdd_count,
        hdd_drive_tb: hdd_tb,
        total_installed_tb: (hdd_count as u32) * hdd_tb,
        power_watts: nvr_watts,
    };

    // 6. UPS VA Sizing (core room load + PoE + NVR, PF=0.7, 25% safety margin).
    let core_switch_load_w = switches
        .first()
        .map(|s| 25.0 + s.poe_used_watts)
        .unwrap_or(25.0);
    let total_load_watts = core_switch_load_w + nvr.power_watts + 25.0; // +25W monitor/misc
    let pf = config.ups_power_factor.clamp(0.6, 0.95);
    let margin = config.ups_safety_margin.clamp(1.1, 1.6);
    let runtime_scale = ((config.ups_backup_minutes.max(10) as f64) / 30.0)
        .sqrt()
        .max(1.0);
    let raw_va = (total_load_watts * margin * runtime_scale) / pf;
    let recommended_va = next_ups_va_tier(raw_va);
    let ups_u = if recommended_va >= 5000 { 3 } else { 2 };
    let ups = UpsSpec {
        total_load_watts: (total_load_watts * 10.0).round() / 10.0,
        recommended_va,
        backup_minutes: config.ups_backup_minutes.max(10),
        rack_units: ups_u,
    };

    // 7. Server Room Rack U Sizing.
    let core_cat6_count = direct_to_core.len() as u16;
    let patch_panels = core_cat6_count.div_ceil(24).max(1);
    let used_u = 1 // Core switch
        + 2 // NVR
        + patch_panels
        + 1 // Cable management + PDU
        + ups.rack_units;
    let recommended_rack_u = next_rack_u_tier(((used_u as f64) * 1.3).ceil() as u16);
    let rack = RackSpec {
        server_room_position: server_pos,
        server_room_source: analysis.server_room_source.clone(),
        used_u,
        recommended_rack_u,
        patch_panels,
    };

    // 8. Cable totals & complete bilingual BOM.
    let total_cat6_m: f64 = cables
        .iter()
        .filter(|c| c.cable_type == "Cat6")
        .map(|c| c.length_m)
        .sum();
    let total_fiber_sm_m: f64 = cables
        .iter()
        .filter(|c| c.cable_type == "FiberSM")
        .map(|c| c.length_m)
        .sum();

    let bom = build_bom_items(
        camera_plan,
        &switches,
        &access_points,
        &nvr,
        &ups,
        &rack,
        total_cat6_m,
        total_fiber_sm_m,
    );

    NetworkBomPlan {
        server_room_position: server_pos,
        switches,
        access_points,
        cables,
        nvr,
        ups,
        rack,
        total_cat6_m: (total_cat6_m * 10.0).round() / 10.0,
        total_fiber_sm_m: (total_fiber_sm_m * 10.0).round() / 10.0,
        bom,
    }
}

fn place_wifi_access_points(
    analysis: &FloorPlanAnalysis,
    config: &NetworkBomConfig,
) -> Vec<PlacedAccessPoint> {
    let base_range = config.wifi_target_range_m.clamp(8.0, 30.0);
    let mut aps: Vec<PlacedAccessPoint> = Vec::new();
    let mut next_id = 1u32;

    for zone in &analysis.zones {
        if zone.kind == SpaceKind::Exterior || zone.kind == SpaceKind::ServerRoom {
            continue;
        }
        // Check if an existing AP already covers this zone centroid with wall attenuation.
        let already_covered = aps.iter().any(|ap| {
            let d = ap.position.dist(zone.centroid);
            let walls_crossed = count_walls_crossed(ap.position, zone.centroid, &analysis.walls);
            let eff_range = base_range * 0.65f64.powi(walls_crossed as i32);
            d <= eff_range
        });
        if already_covered {
            continue;
        }
        aps.push(PlacedAccessPoint {
            id: next_id,
            label: format!("AP-{:02}", next_id),
            position: zone.centroid,
            mount_height_m: 3.0,
            zone_id: Some(zone.id),
            poe_watts: 15.0,
            effective_radius_m: base_range,
            switch_id: 1,
        });
        next_id += 1;
    }

    aps
}

fn count_walls_crossed(a: Point2, b: Point2, walls: &[WallSegment]) -> usize {
    let mut count = 0usize;
    for w in walls {
        if segments_intersect_strict(a, b, w.start, w.end) {
            count += 1;
        }
    }
    count
}

fn segments_intersect_strict(a: Point2, b: Point2, c: Point2, d: Point2) -> bool {
    let r_x = b.x - a.x;
    let r_y = b.y - a.y;
    let s_x = d.x - c.x;
    let s_y = d.y - c.y;
    let denom = r_x * s_y - r_y * s_x;
    if denom.abs() < 1e-10 {
        return false;
    }
    let qp_x = c.x - a.x;
    let qp_y = c.y - a.y;
    let t = (qp_x * s_y - qp_y * s_x) / denom;
    let u = (qp_x * r_y - qp_y * r_x) / denom;
    (0.01..=0.99).contains(&t) && (0.0..=1.0).contains(&u)
}

fn estimate_cable_length_m(a: Point2, b: Point2, mount_height_m: f64, slack_factor: f64) -> f64 {
    let manhattan = (a.x - b.x).abs() + (a.y - b.y).abs();
    let vertical = (mount_height_m - 1.5).abs() + 2.5; // drop + riser
    (manhattan + vertical) * slack_factor
}

fn orthogonal_waypoints(a: Point2, b: Point2) -> Vec<Point2> {
    if (a.x - b.x).abs() < 0.25 || (a.y - b.y).abs() < 0.25 {
        vec![a, b]
    } else {
        vec![a, Point2::new(b.x, a.y), b]
    }
}

fn select_switch_tier(used_ports: u16, poe_watts: f64, spare_factor: f64) -> (u16, f64) {
    let needed_ports = ((used_ports as f64) * spare_factor).ceil() as u16;
    let needed_watts = poe_watts * 1.2; // 20% PoE thermal headroom
    let tiers: [(u16, f64); 4] = [(8, 120.0), (16, 250.0), (24, 370.0), (48, 740.0)];
    for &(ports, budget) in &tiers {
        if ports >= needed_ports && budget >= needed_watts {
            return (ports, budget);
        }
    }
    (48, 740.0)
}

/// Selects optimal NVR tier using ONLY 32-Channel (4-Bay) and 64-Channel (8-Bay) NVRs.
/// Defaults to 1 NVR for the building; scales NVR count only when channels exceed 64.
fn select_nvr_tier(cameras: u16) -> (u16, u16, u8) {
    let ch = cameras.max(1);
    if ch <= 32 {
        (32, 1, 4)
    } else if ch <= 64 {
        (64, 1, 8)
    } else {
        let count = ch.div_ceil(64);
        (64, count, 8)
    }
}

fn next_ups_va_tier(raw_va: f64) -> u32 {
    for tier in [1000, 1500, 2000, 3000, 5000, 6000, 10000] {
        if (tier as f64) >= raw_va {
            return tier;
        }
    }
    10000
}

fn next_rack_u_tier(min_u: u16) -> u16 {
    for tier in [6, 9, 12, 18, 22, 27, 32, 42] {
        if tier >= min_u {
            return tier;
        }
    }
    42
}

#[allow(clippy::too_many_arguments)]
fn build_bom_items(
    camera_plan: &CameraPlacementPlan,
    switches: &[PlacedSwitch],
    access_points: &[PlacedAccessPoint],
    nvr: &NvrSpec,
    ups: &UpsSpec,
    rack: &RackSpec,
    total_cat6_m: f64,
    total_fiber_sm_m: f64,
) -> Vec<BomLineItem> {
    let mut bom = Vec::new();

    // Group cameras by exact catalog model (Dome 5/8MP, Bullet 5/8MP Fixed & Motorized, etc.).
    let mut cam_counts: BTreeMap<String, (String, String, String, u32)> = BTreeMap::new();
    for cam in &camera_plan.cameras {
        let (key, en, fa, spec) = match cam.stencil_id.as_str() {
            "cam_dome_5mp" => (
                "cam_dome_5mp",
                "Dome Camera 5MP (Fixed Lens)",
                "دوربین دام ۵ مگاپیکسل (لنز ثابت)",
                "5MP H.265, 2.8mm Fixed, 103° FOV, 20m, 4.0 Mbps, 7W PoE",
            ),
            "cam_dome_8mp" => (
                "cam_dome_8mp",
                "Dome Camera 8MP / 4K (Fixed Lens)",
                "دوربین دام ۸ مگاپیکسل 4K (لنز ثابت)",
                "8MP 4K H.265, 2.8mm Fixed, 108° FOV, 25m, 6.0 Mbps, 9W PoE",
            ),
            "cam_bullet_5mp_fixed" => (
                "cam_bullet_5mp_fixed",
                "Bullet Camera 5MP (Fixed Lens)",
                "دوربین بولت ۵ مگاپیکسل (لنز ثابت)",
                "5MP H.265, 3.6mm Fixed, 84° FOV, 30m, 4.0 Mbps, 8W PoE, IP67",
            ),
            "cam_bullet_5mp_motorized" => (
                "cam_bullet_5mp_motorized",
                "Bullet Camera 5MP (Motorized Lens)",
                "دوربین بولت ۵ مگاپیکسل (لنز موتورایز)",
                "5MP H.265, 2.7–13.5mm Motorized, 31°–103° FOV, 50m, 4.5 Mbps, 12W PoE, IP67",
            ),
            "cam_bullet_8mp_fixed" => (
                "cam_bullet_8mp_fixed",
                "Bullet Camera 8MP / 4K (Fixed Lens)",
                "دوربین بولت ۸ مگاپیکسل 4K (لنز ثابت)",
                "8MP 4K H.265, 3.6mm Fixed, 88° FOV, 35m, 6.0 Mbps, 10W PoE, IP67",
            ),
            "cam_bullet_8mp_motorized" => (
                "cam_bullet_8mp_motorized",
                "Bullet Camera 8MP / 4K (Motorized Lens)",
                "دوربین بولت ۸ مگاپیکسل 4K (لنز موتورایز)",
                "8MP 4K H.265, 2.7–13.5mm Motorized, 32°–108° FOV, 60m, 6.5 Mbps, 14W PoE, IP67",
            ),
            _ => match cam.kind {
                RecommendedCameraKind::Bullet => (
                    "cam_bullet_5mp_fixed",
                    "Bullet Camera 5MP (Fixed Lens)",
                    "دوربین بولت ۵ مگاپیکسل (لنز ثابت)",
                    "5MP H.265, 3.6mm Fixed, 84° FOV, 30m, 4.0 Mbps, 8W PoE, IP67",
                ),
                RecommendedCameraKind::Dome => (
                    "cam_dome_5mp",
                    "Dome Camera 5MP (Fixed Lens)",
                    "دوربین دام ۵ مگاپیکسل (لنز ثابت)",
                    "5MP H.265, 2.8mm Fixed, 103° FOV, 20m, 4.0 Mbps, 7W PoE",
                ),
                RecommendedCameraKind::Turret => (
                    "cam_turret",
                    "IP Turret Camera 5MP (Fixed Lens)",
                    "دوربین تارت ۵ مگاپیکسل (لنز ثابت)",
                    "5MP H.265, 2.8mm Fixed, 98° FOV, 25m, 4.0 Mbps, 8W PoE",
                ),
                RecommendedCameraKind::Fisheye360 => (
                    "cam_fisheye",
                    "360° Fisheye Ceiling Camera (PoE)",
                    "دوربین چشم‌ماهی ۳۶۰ درجه سقفی (PoE)",
                    "8MP/4K Dewarp, 12W PoE, 360° Overview",
                ),
                RecommendedCameraKind::Lpr => (
                    "cam_lpr",
                    "LPR / ANPR Camera (Motorized PoE+)",
                    "دوربین پلاک‌خوان LPR (موتورایز PoE+)",
                    "8MP Motorized 8–32mm, 18W PoE+, 250+ px/m",
                ),
                RecommendedCameraKind::Ptz => (
                    "cam_ptz",
                    "PTZ Speed Dome Camera (PoE+)",
                    "دوربین گردان PTZ (PoE+)",
                    "8MP 25x Optical Zoom, 25W PoE+",
                ),
            },
        };
        let entry = cam_counts
            .entry(key.to_string())
            .or_insert_with(|| (en.into(), fa.into(), spec.into(), 0));
        entry.3 += 1;
    }

    for (_k, (en, fa, spec, qty)) in cam_counts {
        bom.push(BomLineItem {
            category: "Cameras".into(),
            item_en: en,
            item_fa: fa,
            spec,
            quantity: qty,
            unit: "pcs".into(),
        });
    }

    // Switches
    for sw in switches {
        let (en, fa) = if sw.is_main {
            (
                format!("Main / Core PoE Switch ({}-Port)", sw.port_count),
                format!("سوئیچ مادر / هسته PoE ({} پورت)", sw.port_count),
            )
        } else {
            (
                format!("Access PoE Switch ({}-Port)", sw.port_count),
                format!("سوئیچ دسترسی PoE ({} پورت)", sw.port_count),
            )
        };
        bom.push(BomLineItem {
            category: "Switching".into(),
            item_en: en,
            item_fa: fa,
            spec: format!(
                "{} ports ({} used / {} spare), {}W PoE budget, SFP+",
                sw.port_count, sw.used_ports, sw.spare_ports, sw.poe_budget_watts as u32
            ),
            quantity: 1,
            unit: "pcs".into(),
        });
    }

    // Optional Wi-Fi APs
    if !access_points.is_empty() {
        bom.push(BomLineItem {
            category: "Wireless".into(),
            item_en: "Ceiling Wi-Fi 6 Access Point (PoE)".into(),
            item_fa: "اکسس‌پوینت سقفی Wi-Fi 6 (PoE)".into(),
            spec: "Dual-Band AX3000, 15W PoE".into(),
            quantity: access_points.len() as u32,
            unit: "pcs".into(),
        });
    }

    // NVR & HDD
    bom.push(BomLineItem {
        category: "Storage".into(),
        item_en: format!("{}-Channel Network Video Recorder (NVR)", nvr.channels),
        item_fa: format!("دستگاه ضبط تحت شبکه NVR ({} کانال)", nvr.channels),
        spec: format!(
            "H.265, {}-Bay, {} ch used, {:.1} Mbps total",
            nvr.hdd_bays, nvr.used_channels, nvr.total_bitrate_mbps
        ),
        quantity: nvr.nvr_count.max(1) as u32,
        unit: "pcs".into(),
    });
    bom.push(BomLineItem {
        category: "Storage".into(),
        item_en: format!("Surveillance Hard Drive ({} TB)", nvr.hdd_drive_tb),
        item_fa: format!("هارد دیسک نظارتی ({} ترابایت)", nvr.hdd_drive_tb),
        spec: format!(
            "24/7 Surveillance Rated, {} days retention ({:.2} TB req)",
            nvr.retention_days, nvr.required_storage_tb
        ),
        quantity: nvr.recommended_hdd_count as u32,
        unit: "pcs".into(),
    });

    // UPS & Rack
    bom.push(BomLineItem {
        category: "Power & Rack".into(),
        item_en: format!("Online Rackmount UPS ({} VA)", ups.recommended_va),
        item_fa: format!("یو‌پی‌اس رکمونت آنلاین ({} ولت‌آمپر)", ups.recommended_va),
        spec: format!(
            "{:.0}W load, {} min backup, {}U",
            ups.total_load_watts, ups.backup_minutes, ups.rack_units
        ),
        quantity: 1,
        unit: "pcs".into(),
    });
    bom.push(BomLineItem {
        category: "Power & Rack".into(),
        item_en: format!("Network Equipment Rack ({}U)", rack.recommended_rack_u),
        item_fa: format!("رک شبکه ({} یونیت)", rack.recommended_rack_u),
        spec: format!("{}U used, includes PDU & fan tray", rack.used_u),
        quantity: 1,
        unit: "pcs".into(),
    });
    bom.push(BomLineItem {
        category: "Cabling & Accessories".into(),
        item_en: "24-Port Cat6 Patch Panel".into(),
        item_fa: "پچ‌پنل ۲۴ پورت Cat6".into(),
        spec: "1U Rackmount".into(),
        quantity: rack.patch_panels as u32,
        unit: "pcs".into(),
    });

    // Cabling
    if total_cat6_m > 0.0 {
        let cat6_rounded = total_cat6_m.ceil() as u32;
        let boxes = cat6_rounded.div_ceil(305);
        bom.push(BomLineItem {
            category: "Cabling & Accessories".into(),
            item_en: "Cat6 UTP Solid Copper Cable".into(),
            item_fa: "کابل شبکه Cat6 تمام مس".into(),
            spec: format!("~{} m total (~{} x 305m boxes)", cat6_rounded, boxes),
            quantity: cat6_rounded,
            unit: "m".into(),
        });
    }
    if total_fiber_sm_m > 0.0 {
        let fiber_rounded = total_fiber_sm_m.ceil() as u32;
        let access_count = switches.iter().filter(|s| !s.is_main).count() as u32;
        bom.push(BomLineItem {
            category: "Cabling & Accessories".into(),
            item_en: "Single-Mode Optical Fiber Cable (OS2)".into(),
            item_fa: "کابل فیبر نوری سینگل‌مد (OS2)".into(),
            spec: "Backbone uplink to Main Switch".into(),
            quantity: fiber_rounded,
            unit: "m".into(),
        });
        bom.push(BomLineItem {
            category: "Cabling & Accessories".into(),
            item_en: "10G / 1G SFP Single-Mode Optical Transceiver".into(),
            item_fa: "ماژول SFP فیبر نوری سینگل‌مد".into(),
            spec: "2 per fiber uplink pair".into(),
            quantity: access_count * 2,
            unit: "pcs".into(),
        });
    }

    bom
}
