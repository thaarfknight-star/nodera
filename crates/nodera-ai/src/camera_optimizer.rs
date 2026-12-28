//! Pure-Rust Camera Placement Optimizer (Weighted Greedy Set-Cover + Redundancy Pruning).
//!
//! Takes a `FloorPlanAnalysis` from Phase 1 and computes the minimum number of cameras
//! required to satisfy IEC 62676-4 DORI + general overview coverage across all detected
//! zones and doorways, together with clipped visibility polygons and a blind-spot heatmap.

use crate::boundary::{
    is_point_allowed, polygon_bbox, polygon_centroid, snap_point_inside_boundary,
};
use crate::model::{
    BlindSpotRegion, CameraOptimizerConfig, CameraPlacementPlan, CoverageHeatmap, DetectedZone,
    DoriLevel, FloorPlanAnalysis, LensType, PlacedCamera, PlanBoundary, Point2,
    RecommendedCameraKind, SpaceKind,
};
use crate::visibility::{
    camera_ppm_at_point, compute_visibility_polygon, has_line_of_sight, normalize_deg,
    polygon_area_m2, ppm_to_dori_level, ppm_to_heatmap_code, CameraProfile,
};
use std::collections::VecDeque;

#[derive(Debug, Clone)]
struct TargetPoint {
    pos: Point2,
    target_dori: DoriLevel,
    weight: f64,
    is_door: bool,
}

#[derive(Debug, Clone)]
struct CandidateCamera {
    pos: Point2,
    yaw_deg: f64,
    profile: CameraProfile,
    zone_id: Option<u32>,
    zone_name_en: String,
    zone_name_fa: String,
    target_dori: DoriLevel,
    reason_en: String,
    reason_fa: String,
    /// `(target_idx, ppm)` for every target visible by this candidate (`ppm >= 25.0`).
    hits: Vec<(usize, f64)>,
}

/// Optimize camera count, positions, types, yaw, tilt, and coverage heatmap for an analyzed plan.
fn resolve_boundary<'a>(
    analysis: &'a FloorPlanAnalysis,
    config: &'a CameraOptimizerConfig,
) -> (&'a PlanBoundary, f64) {
    let b = config
        .boundary_override
        .as_ref()
        .unwrap_or(&analysis.plan_boundary);
    let margin = config
        .min_boundary_margin_m
        .max(b.min_edge_margin_m)
        .clamp(0.0, 3.0);
    (b, margin)
}

pub fn optimize_camera_placement(
    analysis: &FloorPlanAnalysis,
    config: &CameraOptimizerConfig,
) -> CameraPlacementPlan {
    let (effective_boundary, boundary_margin) = resolve_boundary(analysis, config);
    let targets = build_target_samples(analysis, config, effective_boundary);
    if targets.is_empty() {
        return CameraPlacementPlan {
            cameras: Vec::new(),
            total_cameras: 0,
            coverage_percent: 0.0,
            dori_compliance_percent: 0.0,
            door_coverage_percent: 0.0,
            heatmap: CoverageHeatmap {
                origin: Point2::new(0.0, 0.0),
                cell_size_m: config.heatmap_cell_size_m.max(0.25),
                grid_w: 0,
                grid_h: 0,
                cells: Vec::new(),
            },
            blind_spots: Vec::new(),
            total_poe_watts: 0.0,
            total_bitrate_mbps: 0.0,
        };
    }

    let mut candidates = generate_candidates(analysis, config, effective_boundary, boundary_margin);
    // Evaluate visibility & DORI PPM for every candidate against all target points.
    for cand in &mut candidates {
        for (idx, tgt) in targets.iter().enumerate() {
            let ppm = camera_ppm_at_point(
                cand.pos,
                cand.yaw_deg,
                cand.profile,
                tgt.pos,
                &analysis.walls,
                &analysis.columns,
            );
            if ppm >= DoriLevel::Detection.target_ppm() {
                cand.hits.push((idx, ppm));
            }
        }
    }
    candidates.retain(|c| !c.hits.is_empty());

    // Greedy weighted set-cover selection.
    let mut selected_indices: Vec<usize> = Vec::new();
    let mut best_ppm = vec![0.0f64; targets.len()];
    let target_cov_frac = (config.target_coverage_percent / 100.0).clamp(0.5, 0.995);
    let max_cams = config.max_cameras.clamp(1, 256);

    while selected_indices.len() < max_cams {
        let mut best_cand: Option<usize> = None;
        let mut best_gain = 0.0f64;

        for (ci, cand) in candidates.iter().enumerate() {
            if selected_indices.contains(&ci) {
                continue;
            }
            // Avoid stacking two cameras right on top of each other (< 1.0m apart).
            if selected_indices
                .iter()
                .any(|&si| candidates[si].pos.dist(cand.pos) < 1.0)
            {
                continue;
            }

            let mut gain = 0.0;
            for &(ti, ppm) in &cand.hits {
                let prev = best_ppm[ti];
                if ppm <= prev {
                    continue;
                }
                let tgt = &targets[ti];
                let req = tgt.target_dori.target_ppm();
                let was_covered = prev >= DoriLevel::Detection.target_ppm();
                let was_dori_met = prev >= req;
                let now_dori_met = ppm >= req;

                if !was_covered {
                    // Brand-new area coverage.
                    gain += tgt.weight * if now_dori_met { 2.0 } else { 1.15 };
                } else if !was_dori_met && now_dori_met {
                    // Upgrading existing overview coverage to meet exact zone DORI!
                    gain += tgt.weight * 1.0;
                } else if tgt.is_door && prev < DoriLevel::Recognition.target_ppm() && ppm >= 125.0
                {
                    gain += tgt.weight * 0.9;
                }
            }

            // Slight preference for lower PoE watt cameras when gains tie.
            let tie_adjusted = gain - cand.profile.poe_watts * 0.002;
            if gain > 0.35 && tie_adjusted > best_gain {
                best_gain = tie_adjusted;
                best_cand = Some(ci);
            }
        }

        let Some(chosen) = best_cand else {
            break;
        };
        selected_indices.push(chosen);
        for &(ti, ppm) in &candidates[chosen].hits {
            if ppm > best_ppm[ti] {
                best_ppm[ti] = ppm;
            }
        }

        let (cov_frac, dori_frac, door_frac) = compute_target_metrics(&targets, &best_ppm);
        let doors_ok = !config.enforce_door_identification || door_frac >= 0.95;
        if cov_frac >= target_cov_frac
            && dori_frac >= (target_cov_frac - 0.12).max(0.70)
            && doors_ok
        {
            break;
        }
    }

    // Redundancy pruning: drop any camera whose removal keeps coverage & door compliance intact.
    prune_redundant_cameras(
        &mut selected_indices,
        &candidates,
        &targets,
        target_cov_frac,
    );

    // Recompute final per-target PPM after pruning.
    let mut final_ppm = vec![0.0f64; targets.len()];
    for &ci in &selected_indices {
        for &(ti, ppm) in &candidates[ci].hits {
            if ppm > final_ppm[ti] {
                final_ppm[ti] = ppm;
            }
        }
    }

    let (cov_frac, dori_frac, door_frac) = compute_target_metrics(&targets, &final_ppm);

    // Build final PlacedCamera entries with tilt, clipped visibility polygons, and metrics.
    let mut cameras: Vec<PlacedCamera> = Vec::with_capacity(selected_indices.len());
    for (idx, &ci) in selected_indices.iter().enumerate() {
        let cand = &candidates[ci];
        let mut hit_dists: Vec<f64> = cand
            .hits
            .iter()
            .map(|&(ti, _)| cand.pos.dist(targets[ti].pos))
            .collect();
        hit_dists.sort_by(|a, b| a.total_cmp(b));
        let median_dist = hit_dists
            .get(hit_dists.len() / 2)
            .copied()
            .unwrap_or(cand.profile.range_m * 0.45)
            .max(1.2);

        let is_fisheye = cand.profile.kind == RecommendedCameraKind::Fisheye360;
        let tilt_deg = if is_fisheye {
            -90.0
        } else {
            let dz = (cand.profile.mount_height_m - 1.5).max(0.5);
            -(dz / median_dist).atan().to_degrees().clamp(8.0, 68.0)
        };

        let mut hit_ppms: Vec<f64> = cand.hits.iter().map(|&(_, p)| p).collect();
        hit_ppms.sort_by(|a, b| a.total_cmp(b));
        let median_ppm = hit_ppms
            .get(hit_ppms.len() / 2)
            .copied()
            .unwrap_or(DoriLevel::Detection.target_ppm());
        let achieved_dori = ppm_to_dori_level(median_ppm).unwrap_or(DoriLevel::Detection);

        let vis_poly = compute_visibility_polygon(
            cand.pos,
            cand.yaw_deg,
            cand.profile.fov_deg,
            cand.profile.range_m,
            &analysis.walls,
            &analysis.columns,
        );
        let covered_area_m2 = polygon_area_m2(&vis_poly);

        let is_high_detail = matches!(
            cand.target_dori,
            DoriLevel::Identification | DoriLevel::Recognition
        ) || cand.profile.resolution_px >= 3840;
        let resolution_mp: u8 = if is_high_detail { 8 } else { 5 };
        let lens_type = match cand.profile.kind {
            RecommendedCameraKind::Bullet
                if cand.zone_name_en.starts_with("Exterior")
                    || cand.zone_name_en.starts_with("Open Deck")
                    || cand.profile.range_m >= 32.0 =>
            {
                LensType::Motorized
            }
            RecommendedCameraKind::Ptz | RecommendedCameraKind::Lpr => LensType::Motorized,
            _ => LensType::Fixed,
        };
        let stencil_id = match (cand.profile.kind, resolution_mp, lens_type) {
            (RecommendedCameraKind::Dome, 8, _) => "cam_dome_8mp",
            (RecommendedCameraKind::Dome, _, _) => "cam_dome_5mp",
            (RecommendedCameraKind::Bullet, 8, LensType::Motorized) => "cam_bullet_8mp_motorized",
            (RecommendedCameraKind::Bullet, 8, LensType::Fixed) => "cam_bullet_8mp_fixed",
            (RecommendedCameraKind::Bullet, _, LensType::Motorized) => "cam_bullet_5mp_motorized",
            (RecommendedCameraKind::Bullet, _, LensType::Fixed) => "cam_bullet_5mp_fixed",
            (RecommendedCameraKind::Fisheye360, _, _) => "cam_fisheye",
            (RecommendedCameraKind::Turret, _, _) => "cam_turret",
            (RecommendedCameraKind::Lpr, _, _) => "cam_lpr",
            (RecommendedCameraKind::Ptz, _, _) => "cam_ptz",
        }
        .to_string();
        let (real_poe_watts, real_bitrate_mbps, real_res_px) = match stencil_id.as_str() {
            "cam_dome_5mp" => (7.0, 4.0, 2592),
            "cam_dome_8mp" => (9.0, 6.0, 3840),
            "cam_bullet_5mp_fixed" => (8.0, 4.0, 2592),
            "cam_bullet_5mp_motorized" => (12.0, 4.5, 2592),
            "cam_bullet_8mp_fixed" => (10.0, 6.0, 3840),
            "cam_bullet_8mp_motorized" => (14.0, 6.5, 3840),
            _ => (
                cand.profile.poe_watts,
                cand.profile.bitrate_mbps,
                cand.profile.resolution_px,
            ),
        };

        cameras.push(PlacedCamera {
            id: (idx + 1) as u32,
            label: format!("CAM-{:02}", idx + 1),
            zone_id: cand.zone_id,
            zone_name_en: cand.zone_name_en.clone(),
            zone_name_fa: cand.zone_name_fa.clone(),
            kind: cand.profile.kind,
            resolution_mp,
            lens_type,
            stencil_id,
            position: cand.pos,
            mount_height_m: cand.profile.mount_height_m,
            yaw_deg: normalize_deg(cand.yaw_deg),
            tilt_deg: (tilt_deg * 10.0).round() / 10.0,
            fov_deg: cand.profile.fov_deg,
            range_m: cand.profile.range_m,
            resolution_px: real_res_px,
            target_dori: cand.target_dori,
            achieved_dori_at_median: achieved_dori,
            poe_watts: real_poe_watts,
            bitrate_mbps: real_bitrate_mbps,
            visibility_polygon: vis_poly,
            covered_area_m2: (covered_area_m2 * 10.0).round() / 10.0,
            reason_en: cand.reason_en.clone(),
            reason_fa: cand.reason_fa.clone(),
        });
    }

    // Mandatory point-in-polygon enforcement: snap any out-of-bounds camera inside or remove it.
    let mut validated_cameras: Vec<PlacedCamera> = Vec::with_capacity(cameras.len());
    for mut cam in cameras {
        let is_ext_cam = cam.zone_name_en.starts_with("Exterior");
        if let Some(valid_pos) = snap_point_inside_boundary(
            cam.position,
            effective_boundary,
            &analysis.walls,
            is_ext_cam,
            boundary_margin,
            3.5,
        ) {
            if valid_pos.dist(cam.position) > 1e-4 {
                cam.position = valid_pos;
                cam.visibility_polygon = compute_visibility_polygon(
                    cam.position,
                    cam.yaw_deg,
                    cam.fov_deg,
                    cam.range_m,
                    &analysis.walls,
                    &analysis.columns,
                );
                cam.covered_area_m2 =
                    (polygon_area_m2(&cam.visibility_polygon) * 10.0).round() / 10.0;
            }
            validated_cameras.push(cam);
        }
    }
    for (idx, cam) in validated_cameras.iter_mut().enumerate() {
        cam.id = (idx + 1) as u32;
        cam.label = format!("CAM-{:02}", idx + 1);
    }
    let cameras = validated_cameras;

    let (heatmap, blind_spots) = build_coverage_heatmap(analysis, &cameras, config);
    let total_poe_watts = cameras.iter().map(|c| c.poe_watts).sum();
    let total_bitrate_mbps = cameras.iter().map(|c| c.bitrate_mbps).sum();

    CameraPlacementPlan {
        total_cameras: cameras.len(),
        cameras,
        coverage_percent: (cov_frac * 1000.0).round() / 10.0,
        dori_compliance_percent: (dori_frac * 1000.0).round() / 10.0,
        door_coverage_percent: (door_frac * 1000.0).round() / 10.0,
        heatmap,
        blind_spots,
        total_poe_watts,
        total_bitrate_mbps,
    }
}

fn build_target_samples(
    analysis: &FloorPlanAnalysis,
    config: &CameraOptimizerConfig,
    boundary: &PlanBoundary,
) -> Vec<TargetPoint> {
    let mut targets = Vec::new();
    let max_dim = analysis.width_m.max(analysis.depth_m).max(1.0);
    let spacing = config.sample_spacing_m.max(max_dim / 55.0).clamp(0.6, 3.0);

    // 1. High-priority choke-point samples at every detected doorway.
    for door in &analysis.doors {
        let dori = if door.is_exterior {
            DoriLevel::Identification
        } else {
            DoriLevel::Recognition
        };
        let weight = if door.is_exterior { 5.0 } else { 3.0 };
        targets.push(TargetPoint {
            pos: door.center,
            target_dori: dori,
            weight,
            is_door: true,
        });
    }

    // 2. Interior grid samples inside each detected zone (excluding column footprints).
    for zone in &analysis.zones {
        if zone.kind == SpaceKind::Exterior {
            continue;
        }
        let weight = match zone.kind {
            SpaceKind::Entrance => 3.0,
            SpaceKind::Corridor => 1.8,
            SpaceKind::ServerRoom => 2.2,
            SpaceKind::Hall | SpaceKind::Parking => 1.3,
            SpaceKind::Room => 1.1,
            SpaceKind::Exterior => 0.5,
        };
        let margin = (spacing * 0.45).min(0.45);
        let mut y = zone.bbox.min_y + margin;
        let mut added_for_zone = 0usize;
        while y <= zone.bbox.max_y - margin + 1e-6 {
            let mut x = zone.bbox.min_x + margin;
            while x <= zone.bbox.max_x - margin + 1e-6 {
                let pt = Point2::new(x, y);
                if !point_inside_column(pt, analysis) && is_point_allowed(pt, boundary, false, 0.0)
                {
                    targets.push(TargetPoint {
                        pos: pt,
                        target_dori: zone.target_dori,
                        weight,
                        is_door: false,
                    });
                    added_for_zone += 1;
                }
                x += spacing;
            }
            y += spacing;
        }
        if added_for_zone == 0 {
            targets.push(TargetPoint {
                pos: zone.centroid,
                target_dori: zone.target_dori,
                weight,
                is_door: false,
            });
        }
    }

    // Fallback if zones list was empty (e.g. open perimeter without interior segmentation).
    if targets.is_empty() && analysis.width_m > 1.0 && analysis.depth_m > 1.0 {
        let mut y = spacing;
        while y < analysis.depth_m - spacing * 0.5 {
            let mut x = spacing;
            while x < analysis.width_m - spacing * 0.5 {
                let pt = Point2::new(x, y);
                if !point_inside_column(pt, analysis) && is_point_allowed(pt, boundary, false, 0.0)
                {
                    targets.push(TargetPoint {
                        pos: pt,
                        target_dori: DoriLevel::Observation,
                        weight: 1.0,
                        is_door: false,
                    });
                }
                x += spacing;
            }
            y += spacing;
        }
    }

    // 3. Exterior zone targets (ONLY inside explicitly defined exterior_zones polygons).
    for ext_poly in &boundary.exterior_zones {
        if let Some((min_x, min_y, max_x, max_y)) = polygon_bbox(ext_poly) {
            let ext_spacing = (spacing * 1.4).clamp(1.2, 4.0);
            let mut y = min_y + ext_spacing * 0.5;
            while y <= max_y - 0.1 {
                let mut x = min_x + ext_spacing * 0.5;
                while x <= max_x - 0.1 {
                    let pt = Point2::new(x, y);
                    if is_point_allowed(pt, boundary, true, 0.0) {
                        targets.push(TargetPoint {
                            pos: pt,
                            target_dori: DoriLevel::Observation,
                            weight: 1.2,
                            is_door: false,
                        });
                    }
                    x += ext_spacing;
                }
                y += ext_spacing;
            }
        }
    }

    targets
}

fn generate_candidates(
    analysis: &FloorPlanAnalysis,
    config: &CameraOptimizerConfig,
    boundary: &PlanBoundary,
    boundary_margin: f64,
) -> Vec<CandidateCamera> {
    let mut cands: Vec<CandidateCamera> = Vec::new();

    for zone in &analysis.zones {
        if zone.kind == SpaceKind::Exterior {
            continue;
        }
        let inset = 0.35f64
            .min(zone.bbox.width() * 0.18)
            .min(zone.bbox.height() * 0.18);
        let x0 = zone.bbox.min_x + inset;
        let x1 = zone.bbox.max_x - inset;
        let y0 = zone.bbox.min_y + inset;
        let y1 = zone.bbox.max_y - inset;
        let cx = zone.centroid.x;
        let cy = zone.centroid.y;

        // Corner & wall-midpoint directional mounts aimed inward toward the zone centroid.
        let corners = [
            Point2::new(x0, y0),
            Point2::new(x1, y0),
            Point2::new(x1, y1),
            Point2::new(x0, y1),
        ];
        let midpoints = [
            Point2::new(cx, y0),
            Point2::new(cx, y1),
            Point2::new(x0, cy),
            Point2::new(x1, cy),
        ];

        let dir_kind = match zone.recommended_camera {
            RecommendedCameraKind::Fisheye360 => RecommendedCameraKind::Bullet,
            other => other,
        };
        let dir_profile = CameraProfile::for_kind(
            dir_kind,
            config.default_mount_height_m,
            config.default_resolution_px,
        );

        for &pt in corners.iter().chain(midpoints.iter()) {
            if point_inside_column(pt, analysis)
                || !is_point_allowed(pt, boundary, false, boundary_margin)
            {
                continue;
            }
            let base_yaw = (cy - pt.y).atan2(cx - pt.x).to_degrees();
            // Evaluate primary inward aim + modest ±12° sweep, rejecting any aim blocked by a nearby wall.
            for delta in [0.0, -12.0, 12.0] {
                let yaw = normalize_deg(base_yaw + delta);
                let rad = yaw.to_radians();
                let probe = Point2::new(pt.x + rad.cos() * 1.2, pt.y + rad.sin() * 1.2);
                if !has_line_of_sight(pt, probe, &analysis.walls, &analysis.columns) {
                    continue;
                }
                cands.push(CandidateCamera {
                    pos: pt,
                    yaw_deg: yaw,
                    profile: dir_profile,
                    zone_id: Some(zone.id),
                    zone_name_en: zone.name_en.clone(),
                    zone_name_fa: zone.name_fa.clone(),
                    target_dori: zone.target_dori,
                    reason_en: format!("Corner/wall coverage for {}", zone.name_en),
                    reason_fa: format!("پوشش گوشه/دیوار برای {}", zone.name_fa),
                    hits: Vec::new(),
                });
            }
        }

        // Ceiling-mounted 360° Fisheye option for large halls, parking, or wide rooms.
        if config.allow_fisheye_in_halls
            && (zone.kind == SpaceKind::Hall
                || zone.kind == SpaceKind::Parking
                || zone.area_m2 >= 36.0)
            && !point_inside_column(zone.centroid, analysis)
            && is_point_allowed(zone.centroid, boundary, false, boundary_margin)
        {
            let fish_profile = CameraProfile::for_kind(
                RecommendedCameraKind::Fisheye360,
                config.default_mount_height_m.max(3.5),
                config.default_resolution_px,
            );
            cands.push(CandidateCamera {
                pos: zone.centroid,
                yaw_deg: 0.0,
                profile: fish_profile,
                zone_id: Some(zone.id),
                zone_name_en: zone.name_en.clone(),
                zone_name_fa: zone.name_fa.clone(),
                target_dori: zone.target_dori,
                reason_en: format!("360° ceiling overview for {}", zone.name_en),
                reason_fa: format!("پوشش سقفی ۳۶۰ درجه برای {}", zone.name_fa),
                hits: Vec::new(),
            });
        }
    }

    // Dedicated high-DORI doorway identification candidates aimed directly at each door.
    if config.enforce_door_identification {
        let door_profile = CameraProfile::for_kind(
            RecommendedCameraKind::Bullet,
            config.default_mount_height_m.min(3.2),
            config.default_resolution_px,
        );
        for door in &analysis.doors {
            for sign in [-1.0, 1.0] {
                for dist in [3.2, 5.0] {
                    let pt = Point2::new(
                        door.center.x + door.normal.x * sign * dist,
                        door.center.y + door.normal.y * sign * dist,
                    );
                    if pt.x <= 0.2
                        || pt.y <= 0.2
                        || pt.x >= analysis.width_m - 0.2
                        || pt.y >= analysis.depth_m - 0.2
                    {
                        continue;
                    }
                    if point_inside_column(pt, analysis)
                        || !is_point_allowed(pt, boundary, false, boundary_margin)
                    {
                        continue;
                    }
                    if !has_line_of_sight(pt, door.center, &analysis.walls, &analysis.columns) {
                        continue;
                    }
                    let yaw = (door.center.y - pt.y)
                        .atan2(door.center.x - pt.x)
                        .to_degrees();
                    let zone_id = find_zone_for_point(&analysis.zones, pt);
                    let (z_en, z_fa) = zone_id
                        .and_then(|zid| analysis.zones.iter().find(|z| z.id == zid))
                        .map(|z| (z.name_en.clone(), z.name_fa.clone()))
                        .unwrap_or_else(|| ("Entrance".into(), "ورودی".into()));
                    cands.push(CandidateCamera {
                        pos: pt,
                        yaw_deg: normalize_deg(yaw),
                        profile: door_profile,
                        zone_id,
                        zone_name_en: z_en,
                        zone_name_fa: z_fa,
                        target_dori: if door.is_exterior {
                            DoriLevel::Identification
                        } else {
                            DoriLevel::Recognition
                        },
                        reason_en: "High-DORI entrance/doorway choke-point coverage".into(),
                        reason_fa: "پوشش تشخیص چهره/پلاک با DORI بالا برای ورودی".into(),
                        hits: Vec::new(),
                    });
                }
            }
        }
    }

    // Dedicated exterior candidates ONLY inside user-defined exterior_zones polygons.
    for (ez_idx, ext_poly) in boundary.exterior_zones.iter().enumerate() {
        if ext_poly.len() < 3 {
            continue;
        }
        let Some(cent) = polygon_centroid(ext_poly) else {
            continue;
        };
        let ext_profile = CameraProfile::for_kind(
            RecommendedCameraKind::Bullet,
            config.default_mount_height_m.max(3.5),
            config.default_resolution_px,
        );
        for &v in ext_poly {
            let dx = cent.x - v.x;
            let dy = cent.y - v.y;
            let d = dx.hypot(dy).max(1e-6);
            let pt = Point2::new(v.x + (dx / d) * 0.45, v.y + (dy / d) * 0.45);
            if !is_point_allowed(pt, boundary, true, 0.0) {
                continue;
            }
            let yaw = normalize_deg((cent.y - pt.y).atan2(cent.x - pt.x).to_degrees());
            cands.push(CandidateCamera {
                pos: pt,
                yaw_deg: yaw,
                profile: ext_profile,
                zone_id: None,
                zone_name_en: format!("Exterior Yard {}", ez_idx + 1),
                zone_name_fa: format!("محوطه بیرونی {}", ez_idx + 1),
                target_dori: DoriLevel::Observation,
                reason_en: "Exterior perimeter bullet camera inside defined yard boundary".into(),
                reason_fa: "دوربین بولت محوطه داخل محدوده بیرونی تعریف‌شده".into(),
                hits: Vec::new(),
            });
        }
    }

    cands
}

fn prune_redundant_cameras(
    selected: &mut Vec<usize>,
    candidates: &[CandidateCamera],
    targets: &[TargetPoint],
    target_cov_frac: f64,
) {
    let mut i = selected.len();
    while i > 0 {
        i -= 1;
        if selected.len() <= 1 {
            break;
        }
        let removed = selected.remove(i);
        let mut ppm = vec![0.0f64; targets.len()];
        for &ci in selected.iter() {
            for &(ti, p) in &candidates[ci].hits {
                if p > ppm[ti] {
                    ppm[ti] = p;
                }
            }
        }
        let (cov_frac, _dori_frac, door_frac) = compute_target_metrics(targets, &ppm);
        let keep_removed = cov_frac >= target_cov_frac
            && (targets.iter().all(|t| !t.is_door) || door_frac >= 0.95);
        if !keep_removed {
            selected.insert(i, removed);
        }
    }
}

fn compute_target_metrics(targets: &[TargetPoint], best_ppm: &[f64]) -> (f64, f64, f64) {
    if targets.is_empty() {
        return (0.0, 0.0, 1.0);
    }
    let mut covered = 0usize;
    let mut dori_ok = 0usize;
    let mut door_total = 0usize;
    let mut door_covered = 0usize;

    for (tgt, &ppm) in targets.iter().zip(best_ppm.iter()) {
        if ppm >= DoriLevel::Detection.target_ppm() {
            covered += 1;
        }
        if ppm >= tgt.target_dori.target_ppm() {
            dori_ok += 1;
        }
        if tgt.is_door {
            door_total += 1;
            if ppm >= DoriLevel::Observation.target_ppm() {
                door_covered += 1;
            }
        }
    }

    let n = targets.len() as f64;
    let door_frac = if door_total == 0 {
        1.0
    } else {
        (door_covered as f64) / (door_total as f64)
    };
    ((covered as f64) / n, (dori_ok as f64) / n, door_frac)
}

fn build_coverage_heatmap(
    analysis: &FloorPlanAnalysis,
    cameras: &[PlacedCamera],
    config: &CameraOptimizerConfig,
) -> (CoverageHeatmap, Vec<BlindSpotRegion>) {
    let max_dim = analysis.width_m.max(analysis.depth_m).max(1.0);
    let cell = config
        .heatmap_cell_size_m
        .max(max_dim / 140.0)
        .clamp(0.3, 2.5);
    let gw = ((analysis.width_m / cell).ceil() as usize).clamp(4, 160);
    let gh = ((analysis.depth_m / cell).ceil() as usize).clamp(4, 160);

    let mut cells = vec![0u8; gw * gh];

    for gy in 0..gh {
        for gx in 0..gw {
            let pt = Point2::new((gx as f64 + 0.5) * cell, (gy as f64 + 0.5) * cell);
            let inside_any_zone = analysis.zones.iter().any(|z| {
                z.kind != SpaceKind::Exterior
                    && pt.x >= z.bbox.min_x
                    && pt.x <= z.bbox.max_x
                    && pt.y >= z.bbox.min_y
                    && pt.y <= z.bbox.max_y
            });
            if (!analysis.zones.is_empty() && !inside_any_zone) || point_inside_column(pt, analysis)
            {
                cells[gy * gw + gx] = 0;
                continue;
            }

            let mut max_ppm = 0.0f64;
            for cam in cameras {
                let prof = CameraProfile {
                    kind: cam.kind,
                    fov_deg: cam.fov_deg,
                    range_m: cam.range_m,
                    mount_height_m: cam.mount_height_m,
                    resolution_px: cam.resolution_px,
                    poe_watts: cam.poe_watts,
                    bitrate_mbps: cam.bitrate_mbps,
                };
                let ppm = camera_ppm_at_point(
                    cam.position,
                    cam.yaw_deg,
                    prof,
                    pt,
                    &analysis.walls,
                    &analysis.columns,
                );
                if ppm > max_ppm {
                    max_ppm = ppm;
                }
            }
            cells[gy * gw + gx] = ppm_to_heatmap_code(max_ppm);
        }
    }

    // Extract connected blind-spot regions (cells == 1) with area >= 1.0 m².
    let mut visited = vec![false; gw * gh];
    let mut blind_spots = Vec::new();
    let mut next_bs_id = 1u32;

    for gy in 0..gh {
        for gx in 0..gw {
            let idx = gy * gw + gx;
            if cells[idx] != 1 || visited[idx] {
                continue;
            }
            let mut q = VecDeque::new();
            visited[idx] = true;
            q.push_back((gx, gy));
            let mut count = 0usize;
            let mut sum_x = 0.0;
            let mut sum_y = 0.0;

            while let Some((cx, cy)) = q.pop_front() {
                count += 1;
                sum_x += (cx as f64 + 0.5) * cell;
                sum_y += (cy as f64 + 0.5) * cell;
                let neighbors = [
                    (cx.wrapping_sub(1), cy),
                    (cx + 1, cy),
                    (cx, cy.wrapping_sub(1)),
                    (cx, cy + 1),
                ];
                for (nx, ny) in neighbors {
                    if nx < gw && ny < gh {
                        let nidx = ny * gw + nx;
                        if cells[nidx] == 1 && !visited[nidx] {
                            visited[nidx] = true;
                            q.push_back((nx, ny));
                        }
                    }
                }
            }

            let area_m2 = (count as f64) * cell * cell;
            if area_m2 >= 1.0 {
                let center = Point2::new(sum_x / count as f64, sum_y / count as f64);
                blind_spots.push(BlindSpotRegion {
                    id: next_bs_id,
                    center,
                    area_m2: (area_m2 * 10.0).round() / 10.0,
                    zone_id: find_zone_for_point(&analysis.zones, center),
                });
                next_bs_id += 1;
            }
        }
    }

    (
        CoverageHeatmap {
            origin: Point2::new(0.0, 0.0),
            cell_size_m: cell,
            grid_w: gw as u32,
            grid_h: gh as u32,
            cells,
        },
        blind_spots,
    )
}

fn point_inside_column(pt: Point2, analysis: &FloorPlanAnalysis) -> bool {
    analysis.columns.iter().any(|c| {
        (pt.x - c.center.x).abs() <= c.width_m * 0.5 + 0.05
            && (pt.y - c.center.y).abs() <= c.depth_m * 0.5 + 0.05
    })
}

fn find_zone_for_point(zones: &[DetectedZone], pt: Point2) -> Option<u32> {
    zones
        .iter()
        .find(|z| {
            pt.x >= z.bbox.min_x
                && pt.x <= z.bbox.max_x
                && pt.y >= z.bbox.min_y
                && pt.y <= z.bbox.max_y
        })
        .map(|z| z.id)
}
