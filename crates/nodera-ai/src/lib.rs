//! `nodera-ai` — Lightweight, 100% offline, CPU-only pure-Rust AI engine for Nodera.
//!
//! Phase 1: Floor-plan geometry extraction (vector DXF/DWG/CAD + raster PNG/JPG/PDF)
//! and automatic space/zone classification with IEC 62676-4 DORI targets and
//! user-selectable Monitoring / Server Room placement (`AutoSuggest` or `UserSpecified`).

pub mod boundary;
pub mod camera_decision;
pub mod camera_optimizer;
pub mod model;
pub mod network_bom;
pub mod raster_parser;
pub mod vector_parser;
pub mod visibility;
pub mod zone_classifier;

pub use camera_optimizer::optimize_camera_placement;
pub use model::*;
pub use network_bom::solve_network_and_bom;
pub use raster_parser::analyze_raster_plan;
pub use vector_parser::analyze_vector_plan;

/// Run the full 1-Click AI design pipeline on a vector floor plan.
pub fn run_full_vector_design(
    input: &VectorFloorPlanInput,
    cam_cfg: &CameraOptimizerConfig,
    net_cfg: &NetworkBomConfig,
) -> FullAiDesignPlan {
    let analysis = analyze_vector_plan(input);
    let cameras = optimize_camera_placement(&analysis, cam_cfg);
    let network_bom = solve_network_and_bom(&analysis, &cameras, net_cfg);
    FullAiDesignPlan {
        analysis,
        cameras,
        network_bom,
    }
}

/// Run the full 1-Click AI design pipeline on a raster floor plan.
pub fn run_full_raster_design(
    input: &RasterFloorPlanInput,
    cam_cfg: &CameraOptimizerConfig,
    net_cfg: &NetworkBomConfig,
) -> FullAiDesignPlan {
    let analysis = analyze_raster_plan(input);
    let cameras = optimize_camera_placement(&analysis, cam_cfg);
    let network_bom = solve_network_and_bom(&analysis, &cameras, net_cfg);
    FullAiDesignPlan {
        analysis,
        cameras,
        network_bom,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(x0: f64, y0: f64, x1: f64, y1: f64, layer: &str) -> VectorSegmentInput {
        VectorSegmentInput {
            start: Point2::new(x0, y0),
            end: Point2::new(x1, y1),
            layer: layer.to_string(),
            is_arc: false,
            radius: None,
        }
    }

    #[test]
    fn vector_office_plan_extracts_walls_doors_zones_and_server_room() {
        // 20m x 12m building with exterior entrance door, central corridor, and 2 rooms.
        let segments = vec![
            // Exterior perimeter with 1.2m entrance gap on bottom wall (x = 9.4..10.6)
            seg(0.0, 0.0, 20.0, 0.0, "A-WALL"),
            seg(0.0, 0.0, 0.0, 12.0, "A-WALL"),
            seg(20.0, 0.0, 20.0, 12.0, "A-WALL"),
            seg(0.0, 12.0, 9.4, 12.0, "A-WALL"),
            seg(10.6, 12.0, 20.0, 12.0, "A-WALL"),
            // Interior corridor walls (y = 8.0, corridor height 4m, width 20m -> aspect 5.0)
            seg(0.0, 8.0, 8.0, 8.0, "A-WALL"),
            seg(9.2, 8.0, 20.0, 8.0, "A-WALL"),
            // Vertical partition dividing top half into Room A (0..12) and small Server Room candidate (12..20)
            seg(12.0, 0.0, 12.0, 8.0, "A-WALL"),
            // Column in main hall
            seg(6.0, 4.0, 6.6, 4.0, "A-COLUMN"),
            // Noise dimension line that must be ignored
            seg(0.0, -2.0, 20.0, -2.0, "DIMENSIONS"),
        ];

        let analysis = analyze_vector_plan(&VectorFloorPlanInput {
            segments,
            unit_to_meters: 1.0,
            server_room_mode: ServerRoomMode::AutoSuggest,
        });

        assert!(analysis.walls.len() >= 7);
        assert_eq!(analysis.columns.len(), 1);
        assert!(!analysis.doors.is_empty(), "should detect doorway gaps");
        assert!(
            analysis.zones.len() >= 2,
            "should segment multiple interior zones, got {}",
            analysis.zones.len()
        );
        assert!(analysis.suggested_server_room.is_some());
        assert_eq!(analysis.server_room_source, "auto_suggested");

        // Verify user-specified server room mode is honored verbatim.
        let custom_pt = Point2::new(15.0, 4.0);
        let analysis_user = analyze_vector_plan(&VectorFloorPlanInput {
            segments: vec![
                seg(0.0, 0.0, 20.0, 0.0, "WALL"),
                seg(0.0, 0.0, 0.0, 12.0, "WALL"),
                seg(20.0, 0.0, 20.0, 12.0, "WALL"),
                seg(0.0, 12.0, 20.0, 12.0, "WALL"),
            ],
            unit_to_meters: 1.0,
            server_room_mode: ServerRoomMode::UserSpecified { point: custom_pt },
        });
        assert_eq!(analysis_user.suggested_server_room, Some(custom_pt));
        assert_eq!(analysis_user.server_room_source, "user_specified");
    }

    #[test]
    fn raster_floor_plan_extracts_walls_columns_and_doors() {
        // 160x100 white image (0.1m/px => 16m x 10m) with black walls, a 1.2m door gap, and 2 columns.
        let w = 160usize;
        let h = 100usize;
        let mut luma = vec![245u8; w * h];

        let mut draw_rect = |x0: usize, y0: usize, x1: usize, y1: usize| {
            for y in y0..=y1.min(h - 1) {
                for x in x0..=x1.min(w - 1) {
                    luma[y * w + x] = 15;
                }
            }
        };

        // Perimeter walls (3px thick)
        draw_rect(10, 10, 149, 12);
        draw_rect(10, 87, 74, 89);
        draw_rect(86, 87, 149, 89); // 12px = 1.2m door gap
        draw_rect(10, 10, 12, 89);
        draw_rect(147, 10, 149, 89);

        // Two interior 6x6px (0.6m x 0.6m) square columns
        draw_rect(50, 45, 55, 50);
        draw_rect(105, 45, 110, 50);

        let analysis = analyze_raster_plan(&RasterFloorPlanInput {
            width: w as u32,
            height: h as u32,
            luma,
            meters_per_pixel: Some(0.1),
            server_room_mode: ServerRoomMode::AutoSuggest,
        });

        assert!(
            analysis.walls.len() >= 4,
            "expected >= 4 walls, got {}",
            analysis.walls.len()
        );
        assert_eq!(
            analysis.columns.len(),
            2,
            "expected 2 columns, got {}",
            analysis.columns.len()
        );
        assert!(
            !analysis.doors.is_empty(),
            "expected door gap to be detected"
        );
        assert!(
            !analysis.zones.is_empty(),
            "expected at least 1 interior zone"
        );
    }

    #[test]
    fn visibility_respects_wall_and_column_occlusion_and_dori_ppm() {
        let walls = vec![WallSegment {
            id: 1,
            start: Point2::new(5.0, 0.0),
            end: Point2::new(5.0, 10.0),
            thickness_m: 0.2,
            is_exterior: false,
        }];
        let columns = vec![ColumnObstacle {
            id: 1,
            center: Point2::new(2.5, 5.0),
            width_m: 0.8,
            depth_m: 0.8,
        }];

        // Wall blocks line of sight between x=1 and x=8.
        assert!(!visibility::has_line_of_sight(
            Point2::new(1.0, 5.0),
            Point2::new(8.0, 5.0),
            &walls,
            &columns,
        ));
        // Column blocks line of sight between (1,5) and (4,5).
        assert!(!visibility::has_line_of_sight(
            Point2::new(1.0, 5.0),
            Point2::new(4.0, 5.0),
            &walls,
            &columns,
        ));
        // Clear line of sight along y=2.
        assert!(visibility::has_line_of_sight(
            Point2::new(1.0, 2.0),
            Point2::new(4.0, 2.0),
            &walls,
            &columns,
        ));

        // 4MP (2560px) Bullet (78 deg FOV) at 4m achieves Identification (>=250 px/m).
        let prof = visibility::CameraProfile::for_kind(RecommendedCameraKind::Bullet, 3.0, 2560);
        let ppm_near = visibility::camera_ppm_at_point(
            Point2::new(0.5, 2.0),
            0.0,
            prof,
            Point2::new(4.0, 2.0),
            &walls,
            &columns,
        );
        assert!(
            ppm_near >= DoriLevel::Identification.target_ppm(),
            "expected >= 250 px/m at 3.5m, got {ppm_near}"
        );
    }

    #[test]
    fn optimizer_places_minimum_cameras_with_high_coverage_and_heatmap() {
        let segments = vec![
            seg(0.0, 0.0, 20.0, 0.0, "A-WALL"),
            seg(0.0, 0.0, 0.0, 12.0, "A-WALL"),
            seg(20.0, 0.0, 20.0, 12.0, "A-WALL"),
            seg(0.0, 12.0, 9.4, 12.0, "A-WALL"),
            seg(10.6, 12.0, 20.0, 12.0, "A-WALL"),
            seg(0.0, 8.0, 8.0, 8.0, "A-WALL"),
            seg(9.2, 8.0, 20.0, 8.0, "A-WALL"),
            seg(12.0, 0.0, 12.0, 8.0, "A-WALL"),
            seg(6.0, 4.0, 6.6, 4.0, "A-COLUMN"),
        ];

        let analysis = analyze_vector_plan(&VectorFloorPlanInput {
            segments,
            unit_to_meters: 1.0,
            server_room_mode: ServerRoomMode::AutoSuggest,
        });

        let plan = optimize_camera_placement(&analysis, &CameraOptimizerConfig::default());
        assert!(
            plan.total_cameras >= 2,
            "expected at least 2 cameras for multi-room plan"
        );
        assert!(
            plan.total_cameras <= 10,
            "expected minimum optimized camera count, got {}",
            plan.total_cameras
        );
        assert!(
            plan.coverage_percent >= 85.0,
            "expected >= 85% coverage, got {}%",
            plan.coverage_percent
        );
        assert!(
            plan.door_coverage_percent >= 90.0,
            "expected >= 90% doorway coverage, got {}%",
            plan.door_coverage_percent
        );
        assert!(!plan.heatmap.cells.is_empty());
        assert!(plan.total_poe_watts > 0.0);
        assert!(plan.total_bitrate_mbps > 0.0);
        for cam in &plan.cameras {
            assert!(cam.visibility_polygon.len() >= 3);
            assert!(cam.tilt_deg < 0.0);
        }
    }

    #[test]
    fn network_bom_clusters_long_runs_with_fiber_uplinks_and_computes_bom() {
        // Large 140m x 40m facility so far cameras exceed 90m Cat6 limit from server room at (5, 5).
        let segments = vec![
            seg(0.0, 0.0, 140.0, 0.0, "A-WALL"),
            seg(0.0, 0.0, 0.0, 40.0, "A-WALL"),
            seg(140.0, 0.0, 140.0, 40.0, "A-WALL"),
            seg(0.0, 40.0, 69.0, 40.0, "A-WALL"),
            seg(71.0, 40.0, 140.0, 40.0, "A-WALL"),
            seg(70.0, 0.0, 70.0, 36.0, "A-WALL"),
        ];

        let full = run_full_vector_design(
            &VectorFloorPlanInput {
                segments,
                unit_to_meters: 1.0,
                server_room_mode: ServerRoomMode::UserSpecified {
                    point: Point2::new(5.0, 5.0),
                },
            },
            &CameraOptimizerConfig::default(),
            &NetworkBomConfig {
                include_wifi_aps: true,
                ..NetworkBomConfig::default()
            },
        );

        assert!(full.cameras.total_cameras >= 2);
        // Must have Main Switch (`SW-CORE-01`, is_main = true) + at least 1 Access PoE Switch with FiberSM uplink.
        assert!(
            full.network_bom.switches.len() >= 2,
            "expected core + access PoE switch for 140m building, got {}",
            full.network_bom.switches.len()
        );
        assert!(full.network_bom.switches[0].is_main);
        assert_eq!(full.network_bom.switches[0].label, "SW-CORE-01");
        assert!(
            full.network_bom.total_fiber_sm_m > 0.0,
            "expected FiberSM backbone uplink"
        );
        assert!(
            full.network_bom.total_cat6_m > 0.0,
            "expected Cat6 camera runs"
        );
        assert!(
            !full.network_bom.access_points.is_empty(),
            "expected Wi-Fi APs when enabled"
        );
        assert!(full.network_bom.nvr.channels >= full.cameras.total_cameras as u16);
        assert!(full.network_bom.nvr.recommended_hdd_count >= 1);
        assert!(full.network_bom.ups.recommended_va >= 1000);
        assert!(full.network_bom.rack.recommended_rack_u >= 6);
        assert!(full.network_bom.bom.len() >= 5);
    }

    #[test]
    fn boundary_filters_cad_border_and_title_block_zero_cameras_outside() {
        let segments = vec![
            seg(2.0, 2.0, 22.0, 2.0, "A-WALL"),
            seg(2.0, 2.0, 2.0, 16.0, "A-WALL"),
            seg(22.0, 2.0, 22.0, 16.0, "A-WALL"),
            seg(2.0, 16.0, 11.4, 16.0, "A-WALL"),
            seg(12.6, 16.0, 22.0, 16.0, "A-WALL"),
            seg(2.0, 9.0, 10.0, 9.0, "A-WALL"),
            seg(11.2, 9.0, 22.0, 9.0, "A-WALL"),
            seg(12.0, 2.0, 12.0, 9.0, "A-WALL"),
            // Outer CAD sheet border frame
            seg(0.0, 0.0, 38.0, 0.0, "0"),
            seg(0.0, 0.0, 0.0, 22.0, "0"),
            seg(38.0, 0.0, 38.0, 22.0, "0"),
            seg(0.0, 22.0, 38.0, 22.0, "0"),
            // Isolated right-side Title Block / Legend box
            seg(30.0, 4.0, 37.0, 4.0, "0"),
            seg(37.0, 4.0, 37.0, 18.0, "0"),
            seg(30.0, 18.0, 37.0, 18.0, "0"),
            seg(30.0, 4.0, 30.0, 18.0, "0"),
            seg(30.0, 10.0, 37.0, 10.0, "TITLE_BLOCK"),
        ];

        let analysis = analyze_vector_plan(&VectorFloorPlanInput {
            segments,
            unit_to_meters: 1.0,
            server_room_mode: ServerRoomMode::AutoSuggest,
        });

        assert!(analysis.plan_boundary.building_polygon.len() >= 3);
        assert!(
            analysis.plan_boundary.removed_outliers_count >= 4,
            "expected >= 4 removed border/title-block outliers, got {}",
            analysis.plan_boundary.removed_outliers_count
        );

        let plan = optimize_camera_placement(&analysis, &CameraOptimizerConfig::default());
        assert!(plan.total_cameras >= 2);
        for cam in &plan.cameras {
            assert!(
                boundary::point_in_polygon(cam.position, &analysis.plan_boundary.building_polygon),
                "camera {} at ({:.2}, {:.2}) escaped building boundary!",
                cam.label,
                cam.position.x,
                cam.position.y
            );
            assert!(cam.position.x <= 23.0);
        }
    }

    #[test]
    fn concave_l_shaped_boundary_and_min_margin_strictly_enforced() {
        let segments = vec![
            seg(0.0, 0.0, 20.0, 0.0, "A-WALL"),
            seg(0.0, 0.0, 0.0, 20.0, "A-WALL"),
            seg(20.0, 0.0, 20.0, 20.0, "A-WALL"),
            seg(0.0, 20.0, 20.0, 20.0, "A-WALL"),
            seg(10.0, 0.0, 10.0, 10.0, "A-WALL"),
            seg(0.0, 10.0, 10.0, 10.0, "A-WALL"),
        ];
        let analysis = analyze_vector_plan(&VectorFloorPlanInput {
            segments,
            unit_to_meters: 1.0,
            server_room_mode: ServerRoomMode::AutoSuggest,
        });

        let l_poly = vec![
            Point2::new(0.5, 0.5),
            Point2::new(10.5, 0.5),
            Point2::new(10.5, 10.5),
            Point2::new(20.5, 10.5),
            Point2::new(20.5, 20.5),
            Point2::new(0.5, 20.5),
        ];
        let cfg = CameraOptimizerConfig {
            boundary_override: Some(PlanBoundary {
                building_polygon: l_poly.clone(),
                exterior_zones: Vec::new(),
                excluded_zones: Vec::new(),
                min_edge_margin_m: 0.4,
                removed_outliers_count: 0,
                confidence: 1.0,
            }),
            min_boundary_margin_m: 0.4,
            ..CameraOptimizerConfig::default()
        };

        let plan = optimize_camera_placement(&analysis, &cfg);
        assert!(!plan.cameras.is_empty());
        for cam in &plan.cameras {
            assert!(boundary::point_in_polygon(cam.position, &l_poly));
            assert!(boundary::distance_to_polygon_edge(cam.position, &l_poly) >= 0.39);
        }
    }

    #[test]
    fn exterior_cameras_only_placed_inside_defined_exterior_zones() {
        let segments = vec![
            seg(5.0, 5.0, 15.0, 5.0, "A-WALL"),
            seg(5.0, 5.0, 5.0, 15.0, "A-WALL"),
            seg(15.0, 5.0, 15.0, 15.0, "A-WALL"),
            seg(5.0, 15.0, 15.0, 15.0, "A-WALL"),
        ];
        let analysis = analyze_vector_plan(&VectorFloorPlanInput {
            segments,
            unit_to_meters: 1.0,
            server_room_mode: ServerRoomMode::AutoSuggest,
        });

        let yard = vec![
            Point2::new(16.0, 5.0),
            Point2::new(22.0, 5.0),
            Point2::new(22.0, 15.0),
            Point2::new(16.0, 15.0),
        ];
        let mut custom_boundary = analysis.plan_boundary.clone();
        custom_boundary.exterior_zones = vec![yard.clone()];

        let cfg = CameraOptimizerConfig {
            boundary_override: Some(custom_boundary.clone()),
            ..CameraOptimizerConfig::default()
        };
        let plan = optimize_camera_placement(&analysis, &cfg);
        for cam in &plan.cameras {
            let in_bldg =
                boundary::point_in_polygon(cam.position, &custom_boundary.building_polygon);
            let in_yard = boundary::point_in_polygon(cam.position, &yard);
            assert!(in_bldg || in_yard);
        }
    }

    #[test]
    fn milestone2_nvr_is_only_32_or_64_ch_and_cameras_have_real_specs() {
        let segments = vec![
            seg(0.0, 0.0, 14.0, 0.0, "A-WALL"),
            seg(0.0, 0.0, 0.0, 10.0, "A-WALL"),
            seg(14.0, 0.0, 14.0, 10.0, "A-WALL"),
            seg(0.0, 10.0, 6.4, 10.0, "A-WALL"),
            seg(7.6, 10.0, 14.0, 10.0, "A-WALL"),
        ];
        let full = run_full_vector_design(
            &VectorFloorPlanInput {
                segments,
                unit_to_meters: 1.0,
                server_room_mode: ServerRoomMode::AutoSuggest,
            },
            &CameraOptimizerConfig::default(),
            &NetworkBomConfig::default(),
        );
        assert!(
            full.network_bom.nvr.channels == 32 || full.network_bom.nvr.channels == 64,
            "NVR must only be 32CH or 64CH, got {}CH",
            full.network_bom.nvr.channels
        );
        assert!(
            full.network_bom.nvr.stencil_id == "nvr_32ch"
                || full.network_bom.nvr.stencil_id == "nvr_64ch"
        );
        for cam in &full.cameras.cameras {
            assert!(!cam.stencil_id.is_empty());
            assert!(cam.resolution_mp == 5 || cam.resolution_mp == 8);
            assert!(cam.poe_watts > 0.0 && cam.bitrate_mbps > 0.0);
        }
    }

    #[test]
    fn milestone3_camera_decision_engine_rules_and_user_learning() {
        use crate::camera_decision::decide_camera_for_zone;

        // 1. Small interior room -> Dome 5MP Fixed
        let room = decide_camera_for_zone(SpaceKind::Room, 20.0, 6.0, DoriLevel::Observation, &[]);
        assert_eq!(room.stencil_id, "cam_dome_5mp");
        assert_eq!(room.resolution_mp, 5);
        assert_eq!(room.lens_type, LensType::Fixed);
        assert!(!room.reason_fa.is_empty());

        // 2. Interior corridor -> Dome (5MP short, 8MP long)
        let short_corr =
            decide_camera_for_zone(SpaceKind::Corridor, 18.0, 9.0, DoriLevel::Observation, &[]);
        assert_eq!(short_corr.stencil_id, "cam_dome_5mp");
        let long_corr =
            decide_camera_for_zone(SpaceKind::Corridor, 32.0, 18.0, DoriLevel::Observation, &[]);
        assert_eq!(long_corr.stencil_id, "cam_dome_8mp");

        // 3. Entrance -> Bullet 8MP Fixed (standard) / Motorized (wide)
        let ent = decide_camera_for_zone(
            SpaceKind::Entrance,
            18.0,
            6.0,
            DoriLevel::Identification,
            &[],
        );
        assert_eq!(ent.stencil_id, "cam_bullet_8mp_fixed");
        let wide_ent = decide_camera_for_zone(
            SpaceKind::Entrance,
            160.0,
            20.0,
            DoriLevel::Identification,
            &[],
        );
        assert_eq!(wide_ent.stencil_id, "cam_bullet_8mp_motorized");

        // 4. Large parking / long yard -> Bullet Motorized
        let park =
            decide_camera_for_zone(SpaceKind::Parking, 300.0, 26.0, DoriLevel::Detection, &[]);
        assert_eq!(park.stencil_id, "cam_bullet_8mp_motorized");
        assert_eq!(park.lens_type, LensType::Motorized);

        let yard = decide_camera_for_zone(
            SpaceKind::Exterior,
            180.0,
            18.0,
            DoriLevel::Observation,
            &[],
        );
        assert_eq!(yard.stencil_id, "cam_bullet_5mp_motorized");

        // 5. User correction overrides default rule and persists as learned preference
        let prefs = vec![UserCameraPreference {
            space_kind: SpaceKind::Room,
            preferred_stencil_id: "cam_dome_8mp".into(),
            correction_count: 2,
        }];
        let learned =
            decide_camera_for_zone(SpaceKind::Room, 20.0, 6.0, DoriLevel::Observation, &prefs);
        assert_eq!(learned.stencil_id, "cam_dome_8mp");
        assert!(learned.from_user_preference);
        assert!(learned.reason_fa.contains("ترجیح"));
    }
}
