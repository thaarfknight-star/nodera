//! `nodera-ai` — Lightweight, 100% offline, CPU-only pure-Rust AI engine for Nodera.
//!
//! Phase 1: Floor-plan geometry extraction (vector DXF/DWG/CAD + raster PNG/JPG/PDF)
//! and automatic space/zone classification with IEC 62676-4 DORI targets and
//! user-selectable Monitoring / Server Room placement (`AutoSuggest` or `UserSpecified`).

pub mod model;
pub mod raster_parser;
pub mod vector_parser;
pub mod zone_classifier;

pub use model::*;
pub use raster_parser::analyze_raster_plan;
pub use vector_parser::analyze_vector_plan;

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
}
