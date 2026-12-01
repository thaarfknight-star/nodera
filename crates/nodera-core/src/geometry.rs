use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

impl Point {
    pub const fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }

    pub fn offset(self, dx: f32, dy: f32) -> Self {
        Self {
            x: self.x + dx,
            y: self.y + dy,
        }
    }

    pub fn distance_to(self, other: Self) -> f32 {
        let dx = self.x - other.x;
        let dy = self.y - other.y;
        (dx * dx + dy * dy).sqrt()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct Size {
    pub w: f32,
    pub h: f32,
}

impl Size {
    pub const fn new(w: f32, h: f32) -> Self {
        Self { w, h }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl Rect {
    pub const fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Self { x, y, w, h }
    }

    pub fn center(self) -> Point {
        Point::new(self.x + self.w * 0.5, self.y + self.h * 0.5)
    }

    pub fn right(self) -> f32 {
        self.x + self.w
    }

    pub fn bottom(self) -> f32 {
        self.y + self.h
    }

    pub fn contains(self, p: Point) -> bool {
        p.x >= self.x && p.x <= self.right() && p.y >= self.y && p.y <= self.bottom()
    }

    /// Map normalized local coordinates `(0..1, 0..1)` to world space.
    pub fn normalized_point(self, nx: f32, ny: f32) -> Point {
        Point::new(self.x + self.w * nx, self.y + self.h * ny)
    }
}

/// Infinite 2D canvas camera supporting smooth pan and cursor-centered zoom.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Camera {
    pub pan_x: f32,
    pub pan_y: f32,
    pub zoom: f32,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            pan_x: 80.0,
            pan_y: 60.0,
            zoom: 1.0,
        }
    }
}

impl Camera {
    pub const MIN_ZOOM: f32 = 0.15;
    pub const MAX_ZOOM: f32 = 6.0;

    pub fn world_to_screen(self, p: Point, canvas_origin: Point) -> Point {
        Point::new(
            canvas_origin.x + self.pan_x + p.x * self.zoom,
            canvas_origin.y + self.pan_y + p.y * self.zoom,
        )
    }

    pub fn screen_to_world(self, p: Point, canvas_origin: Point) -> Point {
        Point::new(
            (p.x - canvas_origin.x - self.pan_x) / self.zoom,
            (p.y - canvas_origin.y - self.pan_y) / self.zoom,
        )
    }

    /// Zoom around a fixed screen pivot (cursor position) so the point under the
    /// cursor never drifts during wheel zoom.
    pub fn zoom_at(&mut self, factor: f32, screen_pivot: Point, canvas_origin: Point) {
        let before = self.screen_to_world(screen_pivot, canvas_origin);
        self.zoom = (self.zoom * factor).clamp(Self::MIN_ZOOM, Self::MAX_ZOOM);
        self.pan_x = screen_pivot.x - canvas_origin.x - before.x * self.zoom;
        self.pan_y = screen_pivot.y - canvas_origin.y - before.y * self.zoom;
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct GridConfig {
    pub visible: bool,
    pub snap_enabled: bool,
    pub spacing: f32,
    pub show_rulers: bool,
    pub show_guides: bool,
}

impl Default for GridConfig {
    fn default() -> Self {
        Self {
            visible: true,
            snap_enabled: true,
            spacing: 20.0,
            show_rulers: true,
            show_guides: true,
        }
    }
}

impl GridConfig {
    pub fn snap_value(self, v: f32) -> f32 {
        if !self.snap_enabled || self.spacing <= 0.0 {
            return v;
        }
        (v / self.spacing).round() * self.spacing
    }

    pub fn snap_point(self, p: Point) -> Point {
        Point::new(self.snap_value(p.x), self.snap_value(p.y))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn camera_round_trip_and_cursor_centered_zoom() {
        let origin = Point::new(220.0, 44.0);
        let mut cam = Camera::default();
        let pivot = Point::new(500.0, 340.0);
        let world_before = cam.screen_to_world(pivot, origin);
        cam.zoom_at(1.5, pivot, origin);
        let world_after = cam.screen_to_world(pivot, origin);
        assert!((world_before.x - world_after.x).abs() < 1e-3);
        assert!((world_before.y - world_after.y).abs() < 1e-3);
    }

    #[test]
    fn grid_snap_rounds_to_nearest_step() {
        let g = GridConfig {
            spacing: 20.0,
            snap_enabled: true,
            ..Default::default()
        };
        assert_eq!(g.snap_point(Point::new(31.0, 49.0)), Point::new(40.0, 40.0));
    }
}
