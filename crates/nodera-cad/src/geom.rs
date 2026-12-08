//! Double-precision (`f64`) 2D CAD computational geometry primitives.

use serde::{Deserialize, Serialize};

pub const EPS: f64 = 1e-9;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point2 {
    pub x: f64,
    pub y: f64,
}

impl Point2 {
    pub const ZERO: Self = Self { x: 0.0, y: 0.0 };

    #[inline]
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }

    #[inline]
    pub fn dist(self, other: Self) -> f64 {
        (self.x - other.x).hypot(self.y - other.y)
    }

    #[inline]
    pub fn dist_sq(self, other: Self) -> f64 {
        let dx = self.x - other.x;
        let dy = self.y - other.y;
        dx * dx + dy * dy
    }

    #[inline]
    pub fn mid(self, other: Self) -> Self {
        Self {
            x: (self.x + other.x) * 0.5,
            y: (self.y + other.y) * 0.5,
        }
    }

    #[inline]
    pub fn angle_to(self, other: Self) -> f64 {
        (other.y - self.y).atan2(other.x - self.x)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct BBox {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl BBox {
    pub fn empty() -> Self {
        Self {
            min_x: f64::INFINITY,
            min_y: f64::INFINITY,
            max_x: f64::NEG_INFINITY,
            max_y: f64::NEG_INFINITY,
        }
    }

    pub fn from_point(p: Point2) -> Self {
        Self {
            min_x: p.x,
            min_y: p.y,
            max_x: p.x,
            max_y: p.y,
        }
    }

    pub fn from_points(a: Point2, b: Point2) -> Self {
        Self {
            min_x: a.x.min(b.x),
            min_y: a.y.min(b.y),
            max_x: a.x.max(b.x),
            max_y: a.y.max(b.y),
        }
    }

    pub fn is_valid(&self) -> bool {
        self.min_x <= self.max_x && self.min_y <= self.max_y
    }

    pub fn expand_point(&mut self, p: Point2) {
        self.min_x = self.min_x.min(p.x);
        self.min_y = self.min_y.min(p.y);
        self.max_x = self.max_x.max(p.x);
        self.max_y = self.max_y.max(p.y);
    }

    pub fn union(&self, other: &Self) -> Self {
        Self {
            min_x: self.min_x.min(other.min_x),
            min_y: self.min_y.min(other.min_y),
            max_x: self.max_x.max(other.max_x),
            max_y: self.max_y.max(other.max_y),
        }
    }

    pub fn inflated(&self, pad: f64) -> Self {
        Self {
            min_x: self.min_x - pad,
            min_y: self.min_y - pad,
            max_x: self.max_x + pad,
            max_y: self.max_y + pad,
        }
    }

    #[inline]
    pub fn intersects(&self, other: &Self) -> bool {
        self.min_x <= other.max_x
            && self.max_x >= other.min_x
            && self.min_y <= other.max_y
            && self.max_y >= other.min_y
    }

    #[inline]
    pub fn contains_box(&self, inner: &Self) -> bool {
        self.min_x <= inner.min_x
            && self.max_x >= inner.max_x
            && self.min_y <= inner.min_y
            && self.max_y >= inner.max_y
    }

    #[inline]
    pub fn area(&self) -> f64 {
        ((self.max_x - self.min_x).max(0.0)) * ((self.max_y - self.min_y).max(0.0))
    }

    #[inline]
    pub fn dist_sq_to_point(&self, p: Point2) -> f64 {
        let dx = if p.x < self.min_x {
            self.min_x - p.x
        } else if p.x > self.max_x {
            p.x - self.max_x
        } else {
            0.0
        };
        let dy = if p.y < self.min_y {
            self.min_y - p.y
        } else if p.y > self.max_y {
            p.y - self.max_y
        } else {
            0.0
        };
        dx * dx + dy * dy
    }
}

/// Closest point on segment `[a, b]` to `p` and parametric `t` in `[0, 1]`.
pub fn closest_point_on_segment(p: Point2, a: Point2, b: Point2) -> (Point2, f64) {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len_sq = dx * dx + dy * dy;
    if len_sq < EPS {
        return (a, 0.0);
    }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / len_sq).clamp(0.0, 1.0);
    (Point2::new(a.x + t * dx, a.y + t * dy), t)
}

/// Exact perpendicular foot from `from` onto infinite line `(a, b)`, returned only if on segment `[a, b]`.
pub fn perpendicular_on_segment(from: Point2, a: Point2, b: Point2) -> Option<Point2> {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len_sq = dx * dx + dy * dy;
    if len_sq < EPS {
        return None;
    }
    let t = ((from.x - a.x) * dx + (from.y - a.y) * dy) / len_sq;
    if (0.0..=1.0).contains(&t) {
        Some(Point2::new(a.x + t * dx, a.y + t * dy))
    } else {
        None
    }
}

/// Exact segment-segment intersection (`[a1,a2]` with `[b1,b2]`).
pub fn intersect_segments(a1: Point2, a2: Point2, b1: Point2, b2: Point2) -> Option<Point2> {
    let dxa = a2.x - a1.x;
    let dya = a2.y - a1.y;
    let dxb = b2.x - b1.x;
    let dyb = b2.y - b1.y;
    let denom = dxa * dyb - dya * dxb;
    if denom.abs() < EPS {
        return None;
    }
    let t = ((b1.x - a1.x) * dyb - (b1.y - a1.y) * dxb) / denom;
    let u = ((b1.x - a1.x) * dya - (b1.y - a1.y) * dxa) / denom;
    if (-EPS..=1.0 + EPS).contains(&t) && (-EPS..=1.0 + EPS).contains(&u) {
        Some(Point2::new(a1.x + t * dxa, a1.y + t * dya))
    } else {
        None
    }
}

/// Exact segment-circle intersections.
pub fn intersect_segment_circle(a: Point2, b: Point2, c: Point2, r: f64) -> Vec<Point2> {
    let mut out = Vec::new();
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let fx = a.x - c.x;
    let fy = a.y - c.y;
    let qa = dx * dx + dy * dy;
    if qa < EPS {
        return out;
    }
    let qb = 2.0 * (fx * dx + fy * dy);
    let qc = fx * fx + fy * fy - r * r;
    let disc = qb * qb - 4.0 * qa * qc;
    if disc < -EPS {
        return out;
    }
    let sqrt_d = disc.max(0.0).sqrt();
    for t in [(-qb - sqrt_d) / (2.0 * qa), (-qb + sqrt_d) / (2.0 * qa)] {
        if (-EPS..=1.0 + EPS).contains(&t) {
            out.push(Point2::new(a.x + t * dx, a.y + t * dy));
        }
    }
    out
}

/// Exact circle-circle intersections.
pub fn intersect_circles(c1: Point2, r1: f64, c2: Point2, r2: f64) -> Vec<Point2> {
    let mut out = Vec::new();
    let d = c1.dist(c2);
    if d < EPS || d > r1 + r2 + EPS || d < (r1 - r2).abs() - EPS {
        return out;
    }
    let a = (r1 * r1 - r2 * r2 + d * d) / (2.0 * d);
    let h_sq = (r1 * r1 - a * a).max(0.0);
    let h = h_sq.sqrt();
    let mx = c1.x + a * (c2.x - c1.x) / d;
    let my = c1.y + a * (c2.y - c1.y) / d;
    let rx = -(c2.y - c1.y) * (h / d);
    let ry = (c2.x - c1.x) * (h / d);
    out.push(Point2::new(mx + rx, my + ry));
    if h > EPS {
        out.push(Point2::new(mx - rx, my - ry));
    }
    out
}

/// Normalize angle to `[0, 2*PI)`.
pub fn norm_angle(rad: f64) -> f64 {
    let tau = std::f64::consts::TAU;
    let mut a = rad % tau;
    if a < 0.0 {
        a += tau;
    }
    a
}

/// Check if `angle` lies on CCW arc from `start` to `end`.
pub fn angle_on_arc(angle: f64, start: f64, end: f64) -> bool {
    let a = norm_angle(angle);
    let s = norm_angle(start);
    let e = norm_angle(end);
    if s <= e {
        a >= s - EPS && a <= e + EPS
    } else {
        a >= s - EPS || a <= e + EPS
    }
}

/// Compute CCW arc `(center, radius, start_rad, end_rad)` passing through 3 non-collinear points.
pub fn arc_from_three_points(
    p1: Point2,
    p2: Point2,
    p3: Point2,
) -> Option<(Point2, f64, f64, f64)> {
    let d = 2.0 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
    if d.abs() < EPS {
        return None;
    }
    let p1s = p1.x * p1.x + p1.y * p1.y;
    let p2s = p2.x * p2.x + p2.y * p2.y;
    let p3s = p3.x * p3.x + p3.y * p3.y;
    let cx = (p1s * (p2.y - p3.y) + p2s * (p3.y - p1.y) + p3s * (p1.y - p2.y)) / d;
    let cy = (p1s * (p3.x - p2.x) + p2s * (p1.x - p3.x) + p3s * (p2.x - p1.x)) / d;
    let c = Point2::new(cx, cy);
    let r = c.dist(p1);
    let a1 = c.angle_to(p1);
    let a2 = c.angle_to(p2);
    let a3 = c.angle_to(p3);
    if angle_on_arc(a2, a1, a3) {
        Some((c, r, a1, a3))
    } else {
        Some((c, r, a3, a1))
    }
}

/// Infinite line-line intersection between line `(a1, a2)` and line `(b1, b2)`.
pub fn intersect_infinite_lines(a1: Point2, a2: Point2, b1: Point2, b2: Point2) -> Option<Point2> {
    let dxa = a2.x - a1.x;
    let dya = a2.y - a1.y;
    let dxb = b2.x - b1.x;
    let dyb = b2.y - b1.y;
    let denom = dxa * dyb - dya * dxb;
    if denom.abs() < EPS {
        return None;
    }
    let t = ((b1.x - a1.x) * dyb - (b1.y - a1.y) * dxb) / denom;
    Some(Point2::new(a1.x + t * dxa, a1.y + t * dya))
}

/// Infinite line-circle intersections.
pub fn intersect_infinite_line_circle(a: Point2, b: Point2, c: Point2, r: f64) -> Vec<Point2> {
    let mut out = Vec::new();
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let fx = a.x - c.x;
    let fy = a.y - c.y;
    let qa = dx * dx + dy * dy;
    if qa < EPS {
        return out;
    }
    let qb = 2.0 * (fx * dx + fy * dy);
    let qc = fx * fx + fy * fy - r * r;
    let disc = qb * qb - 4.0 * qa * qc;
    if disc < -EPS {
        return out;
    }
    let sqrt_d = disc.max(0.0).sqrt();
    for t in [(-qb - sqrt_d) / (2.0 * qa), (-qb + sqrt_d) / (2.0 * qa)] {
        out.push(Point2::new(a.x + t * dx, a.y + t * dy));
    }
    out
}

#[inline]
pub fn rotate_point(p: Point2, center: Point2, angle_rad: f64) -> Point2 {
    let (s, c) = angle_rad.sin_cos();
    let dx = p.x - center.x;
    let dy = p.y - center.y;
    Point2::new(center.x + dx * c - dy * s, center.y + dx * s + dy * c)
}

#[inline]
pub fn scale_point(p: Point2, base: Point2, factor: f64) -> Point2 {
    Point2::new(
        base.x + (p.x - base.x) * factor,
        base.y + (p.y - base.y) * factor,
    )
}

#[inline]
pub fn mirror_point(p: Point2, a: Point2, b: Point2) -> Point2 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len_sq = dx * dx + dy * dy;
    if len_sq < EPS {
        return p;
    }
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len_sq;
    let proj_x = a.x + t * dx;
    let proj_y = a.y + t * dy;
    Point2::new(2.0 * proj_x - p.x, 2.0 * proj_y - p.y)
}
