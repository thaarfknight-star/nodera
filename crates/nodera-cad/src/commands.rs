//! AutoCAD-compatible command alias resolver and coordinate input parser (`x,y`, `@dx,dy`, `@dist<angle`, direct distance).

use crate::geom::Point2;

/// Parse AutoCAD coordinate entry:
/// - Absolute: `10.5,20.25`
/// - Relative Cartesian: `@5,-3.2`
/// - Relative Polar: `@10<45`
/// - Direct Distance Entry: `7.5` (along `cursor_dir_rad`)
pub fn parse_coordinate_input(
    raw: &str,
    base_pt: Option<Point2>,
    cursor_dir_rad: f64,
) -> Option<Point2> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    if let Some(rest) = s.strip_prefix('@') {
        let base = base_pt.unwrap_or(Point2::ZERO);
        if let Some((dist_s, ang_s)) = rest.split_once('<') {
            let dist: f64 = dist_s.trim().parse().ok()?;
            let deg: f64 = ang_s.trim().parse().ok()?;
            let rad = deg.to_radians();
            return Some(Point2::new(
                base.x + dist * rad.cos(),
                base.y + dist * rad.sin(),
            ));
        }
        if let Some((dx_s, dy_s)) = rest.split_once(',') {
            let dx: f64 = dx_s.trim().parse().ok()?;
            let dy: f64 = dy_s.trim().parse().ok()?;
            return Some(Point2::new(base.x + dx, base.y + dy));
        }
        return None;
    }
    if let Some((x_s, y_s)) = s.split_once(',') {
        let x: f64 = x_s.trim().parse().ok()?;
        let y: f64 = y_s.trim().parse().ok()?;
        return Some(Point2::new(x, y));
    }
    // Direct Distance Entry
    if let Ok(dist) = s.parse::<f64>() {
        let base = base_pt?;
        return Some(Point2::new(
            base.x + dist * cursor_dir_rad.cos(),
            base.y + dist * cursor_dir_rad.sin(),
        ));
    }
    None
}
