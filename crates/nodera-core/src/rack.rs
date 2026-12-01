//! 19-inch Rack elevation helpers: automatic U-slot snapping, U numbering,
//! free-U capacity calculation, and total rack power consumption (Watts).

use crate::geometry::Rect;
use crate::model::Shape;

/// Visual header/footer padding inside a 19" rack cabinet.
pub const RACK_HEADER_PX: f32 = 24.0;
pub const RACK_SIDE_RAIL_PX: f32 = 16.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RackSummary {
    pub total_u: u8,
    pub used_u: u8,
    pub free_u: u8,
    pub total_watts: u32,
}

/// Height in world pixels of a single 1U slot inside `rack_rect`.
pub fn rack_unit_height(rack_rect: Rect, total_u: u8) -> f32 {
    let usable_h = (rack_rect.h - RACK_HEADER_PX - 12.0).max(24.0);
    usable_h / (total_u.max(1) as f32)
}

/// Snap a rack-mountable unit (`unit_u` height) into the nearest valid U-slot
/// inside `rack_rect`, returning the snapped rectangle and assigned 1-based bottom U index.
pub fn snap_unit_to_rack(rack_rect: Rect, total_u: u8, unit_rect: Rect, unit_u: u8) -> (Rect, u8) {
    let total = total_u.max(1);
    let height_u = unit_u.max(1).min(total);
    let u_h = rack_unit_height(rack_rect, total);
    let top_y = rack_rect.y + RACK_HEADER_PX;
    let rel_y = (unit_rect.y - top_y).max(0.0);
    let max_slot = total.saturating_sub(height_u);
    let slot_from_top = ((rel_y / u_h).round() as i32).clamp(0, max_slot as i32) as u8;
    let snapped_y = top_y + slot_from_top as f32 * u_h;
    let snapped_w = (rack_rect.w - RACK_SIDE_RAIL_PX * 2.0).max(60.0);
    let snapped_h = (height_u as f32) * u_h - 1.5;
    let snapped = Rect::new(
        rack_rect.x + RACK_SIDE_RAIL_PX,
        snapped_y,
        snapped_w,
        snapped_h.max(10.0),
    );
    // Standard EIA-310 rack numbering counts U1 from the bottom up;
    // a multi-U device is identified by the lowest (bottom-most) U it occupies.
    let bottom_u = total
        .saturating_sub(slot_from_top.saturating_add(height_u).saturating_sub(1))
        .max(1);
    (snapped, bottom_u)
}

/// Calculate used U, free U, and total Watts for all rack-mounted shapes whose
/// center falls inside `rack_shape`.
pub fn summarize_rack(rack_shape: &Shape, all_shapes: &[Shape]) -> RackSummary {
    let total_u = rack_shape.meta.rack_u_height.unwrap_or(12).max(1);
    let mut used_u: u16 = 0;
    let mut total_watts: u32 = 0;

    for s in all_shapes {
        if s.id == rack_shape.id {
            continue;
        }
        if !rack_shape.rect.contains(s.rect.center()) {
            continue;
        }
        // Only count mounted units (shapes smaller than the rack itself)
        if s.rect.h < rack_shape.rect.h * 0.9 {
            used_u += s.meta.rack_u_height.unwrap_or(1) as u16;
            total_watts += s.meta.power_watts.unwrap_or(0) as u32;
        }
    }

    let used_clamped = used_u.min(total_u as u16) as u8;
    RackSummary {
        total_u,
        used_u: used_clamped,
        free_u: total_u.saturating_sub(used_clamped),
        total_watts,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ShapeKind;

    #[test]
    fn snaps_1u_switch_into_rack_and_computes_power() {
        let mut rack = Shape::new_basic(
            1,
            ShapeKind::Stencil,
            Rect::new(100.0, 50.0, 220.0, 324.0),
            1,
        );
        rack.meta.rack_u_height = Some(12);

        let mut sw = Shape::new_basic(
            2,
            ShapeKind::Stencil,
            Rect::new(130.0, 95.0, 180.0, 24.0),
            1,
        );
        sw.meta.rack_u_height = Some(1);
        sw.meta.power_watts = Some(180);

        let (snapped, u_num) = snap_unit_to_rack(rack.rect, 12, sw.rect, 1);
        assert!((snapped.x - (100.0 + RACK_SIDE_RAIL_PX)).abs() < 0.01);
        assert!((1..=12).contains(&u_num));
        sw.rect = snapped;

        let summary = summarize_rack(&rack, &[rack.clone(), sw]);
        assert_eq!(summary.total_u, 12);
        assert_eq!(summary.used_u, 1);
        assert_eq!(summary.free_u, 11);
        assert_eq!(summary.total_watts, 180);
    }

    #[test]
    fn multi_u_unit_reports_bottom_u_correctly() {
        let rack_rect = Rect::new(0.0, 0.0, 220.0, 324.0);
        // 2U unit at top of 12U rack occupies U12..U11 -> bottom U = 11
        let (_, top_bottom_u) =
            snap_unit_to_rack(rack_rect, 12, Rect::new(20.0, 24.0, 180.0, 48.0), 2);
        assert_eq!(top_bottom_u, 11);

        // 2U unit at bottom of 12U rack occupies U2..U1 -> bottom U = 1
        let (_, bot_bottom_u) =
            snap_unit_to_rack(rack_rect, 12, Rect::new(20.0, 300.0, 180.0, 48.0), 2);
        assert_eq!(bot_bottom_u, 1);

        // 4U unit at top of 12U rack occupies U12..U9 -> bottom U = 9
        let (_, four_u_top) =
            snap_unit_to_rack(rack_rect, 12, Rect::new(20.0, 24.0, 180.0, 96.0), 4);
        assert_eq!(four_u_top, 9);
    }
}
