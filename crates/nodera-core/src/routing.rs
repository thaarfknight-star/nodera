//! Smart connector routing (Straight, Orthogonal Manhattan, and Cubic Bézier Curved)
//! that resolves real hardware port positions and automatically reroutes whenever
//! connected shapes move or resize.

use crate::geometry::Point;
use crate::model::{Connector, ConnectorKind, LinkMedia, Page, Shape};
use crate::stencil::{PortDirection, StencilDef};

/// Resolve the world-space position and exit direction of a connector endpoint.
pub fn resolve_endpoint(
    shape: &Shape,
    port_id: &str,
    stencil: Option<&StencilDef>,
) -> (Point, PortDirection) {
    if let Some(st) = stencil {
        if let Some(port) = st.ports.iter().find(|p| p.id == port_id) {
            return (
                shape.rect.normalized_point(port.nx, port.ny),
                port.direction,
            );
        }
    }
    match port_id {
        "top" => (shape.rect.normalized_point(0.5, 0.0), PortDirection::Top),
        "right" => (shape.rect.normalized_point(1.0, 0.5), PortDirection::Right),
        "bottom" => (shape.rect.normalized_point(0.5, 1.0), PortDirection::Bottom),
        "left" => (shape.rect.normalized_point(0.0, 0.5), PortDirection::Left),
        _ => (shape.rect.center(), PortDirection::Any),
    }
}

fn dir_offset(p: Point, dir: PortDirection, stub: f32) -> Point {
    match dir {
        PortDirection::Top => Point::new(p.x, p.y - stub),
        PortDirection::Bottom => Point::new(p.x, p.y + stub),
        PortDirection::Left => Point::new(p.x - stub, p.y),
        PortDirection::Right => Point::new(p.x + stub, p.y),
        PortDirection::Any => p,
    }
}

/// Compute a world-space polyline for `connector` based on current shape positions.
pub fn route_connector<'a, F>(connector: &Connector, page: &Page, lookup_stencil: F) -> Vec<Point>
where
    F: Fn(&str) -> Option<&'a StencilDef>,
{
    let Some(from_shape) = page.shape(connector.from.shape_id) else {
        return Vec::new();
    };
    let Some(to_shape) = page.shape(connector.to.shape_id) else {
        return Vec::new();
    };

    let from_st = from_shape.stencil_id.as_deref().and_then(&lookup_stencil);
    let to_st = to_shape.stencil_id.as_deref().and_then(&lookup_stencil);

    let (p0, d0) = resolve_endpoint(from_shape, &connector.from.port_id, from_st);
    let (p1, d1) = resolve_endpoint(to_shape, &connector.to.port_id, to_st);

    match connector.kind {
        ConnectorKind::Straight => vec![p0, p1],
        ConnectorKind::Orthogonal => route_orthogonal(p0, d0, p1, d1),
        ConnectorKind::Curved => route_bezier(p0, d0, p1, d1, 18),
    }
}

/// Clean orthogonal Manhattan route with directional exit/entry stubs.
pub fn route_orthogonal(p0: Point, d0: PortDirection, p1: Point, d1: PortDirection) -> Vec<Point> {
    let stub = 22.0;
    let s0 = dir_offset(p0, d0, stub);
    let s1 = dir_offset(p1, d1, stub);

    let horizontal_first = matches!(d0, PortDirection::Left | PortDirection::Right)
        || (d0 == PortDirection::Any && (p1.x - p0.x).abs() >= (p1.y - p0.y).abs());

    if horizontal_first {
        let mid_x = (s0.x + s1.x) * 0.5;
        vec![
            p0,
            s0,
            Point::new(mid_x, s0.y),
            Point::new(mid_x, s1.y),
            s1,
            p1,
        ]
    } else {
        let mid_y = (s0.y + s1.y) * 0.5;
        vec![
            p0,
            s0,
            Point::new(s0.x, mid_y),
            Point::new(s1.x, mid_y),
            s1,
            p1,
        ]
    }
}

/// Smooth cubic Bézier curve sampled into `segments + 1` points.
pub fn route_bezier(
    p0: Point,
    d0: PortDirection,
    p1: Point,
    d1: PortDirection,
    segments: usize,
) -> Vec<Point> {
    let dist = (p0.distance_to(p1) * 0.35).clamp(30.0, 140.0);
    let c0 = dir_offset(p0, d0, dist);
    let c1 = dir_offset(p1, d1, dist);

    let segs = segments.max(4);
    let mut pts = Vec::with_capacity(segs + 1);
    for i in 0..=segs {
        let t = i as f32 / segs as f32;
        let u = 1.0 - t;
        let x =
            u * u * u * p0.x + 3.0 * u * u * t * c0.x + 3.0 * u * t * t * c1.x + t * t * t * p1.x;
        let y =
            u * u * u * p0.y + 3.0 * u * u * t * c0.y + 3.0 * u * t * t * c1.y + t * t * t * p1.y;
        pts.push(Point::new(x, y));
    }
    pts
}

/// Standard visual color and label prefix for each cable/link medium.
pub fn media_style(media: LinkMedia) -> ([u8; 4], &'static str) {
    match media {
        LinkMedia::Utp => ([22, 139, 255, 255], "UTP"), // Signal Blue
        LinkMedia::Fiber => ([250, 204, 21, 255], "Fiber"), // Single-mode Yellow
        LinkMedia::Serial => ([148, 163, 184, 255], "RS232"), // Slate
        LinkMedia::Wireless => ([0, 229, 229, 255], "RF"), // Electric Cyan
        LinkMedia::Vpn => ([139, 92, 246, 255], "VPN"), // Digital Violet
        LinkMedia::Power => ([239, 68, 68, 255], "PWR"), // Power Red
    }
}

/// Format automatic connector label combining media type, speed, VLAN, and length.
pub fn format_connector_label(conn: &Connector) -> String {
    let mut parts = Vec::new();
    if !conn.label.trim().is_empty() {
        parts.push(conn.label.trim().to_string());
    } else {
        parts.push(media_style(conn.media).1.to_string());
    }
    if !conn.speed_label.trim().is_empty() {
        parts.push(conn.speed_label.trim().to_string());
    }
    if !conn.vlan.trim().is_empty() {
        parts.push(format!("VLAN {}", conn.vlan.trim()));
    }
    if let Some(m) = conn.length_meters {
        if m > 0.0 {
            parts.push(format!("{m:.0}m"));
        }
    }
    parts.join(" • ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::Rect;
    use crate::model::{ConnectorEndpoint, ShapeKind};

    #[test]
    fn orthogonal_connector_reroutes_when_shape_moves() {
        let mut page = Page::new(1, "P1");
        let s1 = Shape::new_basic(1, ShapeKind::Rectangle, Rect::new(0.0, 0.0, 100.0, 60.0), 1);
        let s2 = Shape::new_basic(
            2,
            ShapeKind::Rectangle,
            Rect::new(300.0, 120.0, 100.0, 60.0),
            1,
        );
        page.shapes.push(s1);
        page.shapes.push(s2);

        let conn = Connector {
            id: 10,
            kind: ConnectorKind::Orthogonal,
            media: LinkMedia::Utp,
            from: ConnectorEndpoint {
                shape_id: 1,
                port_id: "right".into(),
            },
            to: ConnectorEndpoint {
                shape_id: 2,
                port_id: "left".into(),
            },
            label: String::new(),
            speed_label: "10G".into(),
            vlan: "100".into(),
            length_meters: Some(12.0),
            color: [22, 139, 255, 255],
            width: 2.0,
            enabled: true,
        };

        let pts_a = route_connector(&conn, &page, |_| None);
        assert_eq!(pts_a.first().copied(), Some(Point::new(100.0, 30.0)));
        assert_eq!(pts_a.last().copied(), Some(Point::new(300.0, 150.0)));

        // Move target shape and verify automatic rerouting
        page.shape_mut(2).unwrap().rect.x = 500.0;
        let pts_b = route_connector(&conn, &page, |_| None);
        assert_eq!(pts_b.last().copied(), Some(Point::new(500.0, 150.0)));
        assert_eq!(format_connector_label(&conn), "UTP • 10G • VLAN 100 • 12m");
    }
}
