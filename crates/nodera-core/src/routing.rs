//! Port-accurate, obstacle-aware, non-overlapping smart connector routing
//! (Straight, Orthogonal Manhattan with parallel lane offsets, and Cubic Bézier Curved),
//! plus strict port-compatibility validation and legacy port auto-migration.

use std::collections::{HashMap, HashSet};

use crate::geometry::{Point, Rect};
use crate::library::find_stencil;
use crate::model::{
    Connector, ConnectorId, ConnectorKind, Document, LinkMedia, Page, Shape, ShapeId,
};
use crate::stencil::{PortDef, PortDirection, PortKind, StencilDef};

/// Resolve the exact world-space position and exit direction of a connector endpoint.
/// Never falls back to raw left/right/center when a stencil defines real hardware ports.
pub fn resolve_endpoint(
    shape: &Shape,
    port_id: &str,
    stencil: Option<&StencilDef>,
) -> (Point, PortDirection) {
    if let Some(st) = stencil {
        if !st.ports.is_empty() {
            if let Some(port) = st.ports.iter().find(|p| p.id == port_id) {
                return (
                    shape.rect.normalized_point(port.nx, port.ny),
                    port.direction,
                );
            }
            // Deterministic fallback to the closest matching real port if a legacy ID is present
            let target = match port_id {
                "top" => (0.5_f32, 0.0_f32),
                "right" => (1.0, 0.5),
                "bottom" => (0.5, 1.0),
                "left" => (0.0, 0.5),
                _ => (0.5, 0.5),
            };
            if let Some(best) = st.ports.iter().min_by(|a, b| {
                let da = (a.nx - target.0).hypot(a.ny - target.1);
                let db = (b.nx - target.0).hypot(b.ny - target.1);
                da.total_cmp(&db)
            }) {
                return (
                    shape.rect.normalized_point(best.nx, best.ny),
                    best.direction,
                );
            }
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

fn is_wan_port(port: &PortDef) -> bool {
    let id = port.id.to_ascii_lowercase();
    let lbl = port.label.to_ascii_lowercase();
    id == "wan" || id.starts_with("wan_") || lbl == "wan" || id == "gpon" || id == "dsl"
}

fn ports_physically_compatible(
    a: &PortDef,
    b: &PortDef,
    a_stencil: Option<&str>,
    b_stencil: Option<&str>,
) -> Result<(), String> {
    if is_wan_port(a) && is_wan_port(b) {
        return Err(
            "Invalid connection: cannot connect a WAN port directly to another WAN port".into(),
        );
    }
    if (a.kind == PortKind::Power) != (b.kind == PortKind::Power) {
        return Err("Invalid connection: cannot connect a Power port to a data port".into());
    }
    let is_copper = |k: PortKind| matches!(k, PortKind::Rj45 | PortKind::Rj45Poe);
    let is_fiber = |k: PortKind| matches!(k, PortKind::Sfp | PortKind::Fiber);
    let is_media_conv =
        |st: Option<&str>| st.map(|s| s.contains("media_converter")).unwrap_or(false);

    if ((is_copper(a.kind) && is_fiber(b.kind)) || (is_fiber(a.kind) && is_copper(b.kind)))
        && !is_media_conv(a_stencil)
        && !is_media_conv(b_stencil)
    {
        return Err("Invalid connection: RJ45 cannot connect directly to SFP/Fiber without a media converter".into());
    }
    if (a.kind == PortKind::Wireless && is_fiber(b.kind))
        || (b.kind == PortKind::Wireless && is_fiber(a.kind))
    {
        return Err(
            "Invalid connection: Wireless interface cannot connect directly to Fiber/SFP".into(),
        );
    }
    Ok(())
}

/// Validate whether connecting `(from_shape_id, from_port_id)` to `(to_shape_id, to_port_id)` is allowed.
pub fn validate_port_connection(
    page: &Page,
    from_shape_id: ShapeId,
    from_port_id: &str,
    to_shape_id: ShapeId,
    to_port_id: &str,
    ignore_connector_id: Option<ConnectorId>,
) -> Result<(), String> {
    if from_shape_id == to_shape_id {
        return Err("Cannot connect a device port to the same device".into());
    }
    let from_shape = page
        .shape(from_shape_id)
        .ok_or_else(|| "Source device not found".to_string())?;
    let to_shape = page
        .shape(to_shape_id)
        .ok_or_else(|| "Destination device not found".to_string())?;

    let from_st = from_shape.stencil_id.as_deref().and_then(find_stencil);
    let to_st = to_shape.stencil_id.as_deref().and_then(find_stencil);

    let from_port = from_st.and_then(|st| st.ports.iter().find(|p| p.id == from_port_id));
    let to_port = to_st.and_then(|st| st.ports.iter().find(|p| p.id == to_port_id));

    let from_is_wireless = from_port.is_some_and(|p| p.kind == PortKind::Wireless);
    let to_is_wireless = to_port.is_some_and(|p| p.kind == PortKind::Wireless);

    // Check occupied ports (shared RF wireless radio ports allow multiple simultaneous links,
    // except duplicate links between the exact same pair of endpoints)
    for c in &page.connectors {
        if Some(c.id) == ignore_connector_id {
            continue;
        }
        let same_pair = (c.from.shape_id == from_shape_id
            && c.from.port_id == from_port_id
            && c.to.shape_id == to_shape_id
            && c.to.port_id == to_port_id)
            || (c.from.shape_id == to_shape_id
                && c.from.port_id == to_port_id
                && c.to.shape_id == from_shape_id
                && c.to.port_id == from_port_id);
        if same_pair {
            return Err("These two ports are already connected".into());
        }
        if !from_is_wireless
            && ((c.from.shape_id == from_shape_id && c.from.port_id == from_port_id)
                || (c.to.shape_id == from_shape_id && c.to.port_id == from_port_id))
        {
            return Err(format!(
                "Port '{from_port_id}' on source device is already occupied"
            ));
        }
        if !to_is_wireless
            && ((c.from.shape_id == to_shape_id && c.from.port_id == to_port_id)
                || (c.to.shape_id == to_shape_id && c.to.port_id == to_port_id))
        {
            return Err(format!(
                "Port '{to_port_id}' on destination device is already occupied"
            ));
        }
    }

    if from_st.is_some() && from_port.is_none() {
        return Err(format!(
            "Port '{from_port_id}' does not exist on source device"
        ));
    }
    if to_st.is_some() && to_port.is_none() {
        return Err(format!(
            "Port '{to_port_id}' does not exist on destination device"
        ));
    }

    if let (Some(fp), Some(tp)) = (from_port, to_port) {
        ports_physically_compatible(
            fp,
            tp,
            from_shape.stencil_id.as_deref(),
            to_shape.stencil_id.as_deref(),
        )?;
    }

    Ok(())
}

/// Auto-migrate legacy port IDs (`"left"`, `"right"`, `"top"`, `"bottom"`, or missing ports)
/// on all pages of `doc` to the nearest free compatible real stencil port.
pub fn migrate_legacy_connector_ports(doc: &mut Document) -> Vec<String> {
    let mut notes = Vec::new();
    for page in &mut doc.pages {
        let mut occupied: HashSet<(ShapeId, String)> = HashSet::new();
        // First pass: register already-valid real ports as occupied
        for c in &page.connectors {
            for ep in [&c.from, &c.to] {
                if let Some(sh) = page.shape(ep.shape_id) {
                    if let Some(st) = sh.stencil_id.as_deref().and_then(find_stencil) {
                        if st.ports.iter().any(|p| p.id == ep.port_id) {
                            occupied.insert((ep.shape_id, ep.port_id.clone()));
                        }
                    }
                }
            }
        }

        // Snapshot shape metadata so we can mutate connectors cleanly
        let shapes_snapshot = page.shapes.clone();
        let find_shape = |id: ShapeId| shapes_snapshot.iter().find(|s| s.id == id);

        for c in &mut page.connectors {
            let media = c.media;
            let cid = c.id;
            let mut migrate_ep = |ep_shape_id: ShapeId,
                                  ep_port_id: &mut String,
                                  peer_shape_id: ShapeId| {
                let Some(sh) = find_shape(ep_shape_id) else {
                    return;
                };
                let Some(st) = sh.stencil_id.as_deref().and_then(find_stencil) else {
                    return;
                };
                if st.ports.is_empty() || st.ports.iter().any(|p| p.id == *ep_port_id) {
                    return;
                }

                // Target normalized coordinate based on legacy side or peer direction
                let peer_pt = find_shape(peer_shape_id)
                    .map(|ps| ps.rect.center())
                    .unwrap_or_else(|| sh.rect.center());
                let (tnx, tny) = match ep_port_id.as_str() {
                    "top" => (0.5_f32, 0.0_f32),
                    "bottom" => (0.5, 1.0),
                    "left" => (0.0, 0.5),
                    "right" => (1.0, 0.5),
                    _ => {
                        let nx = ((peer_pt.x - sh.rect.x) / sh.rect.w.max(1.0)).clamp(0.0, 1.0);
                        let ny = ((peer_pt.y - sh.rect.y) / sh.rect.h.max(1.0)).clamp(0.0, 1.0);
                        (nx, ny)
                    }
                };

                let media_ok = |kind: PortKind| -> bool {
                    match media {
                        LinkMedia::Fiber => {
                            matches!(kind, PortKind::Sfp | PortKind::Fiber | PortKind::Generic)
                        }
                        LinkMedia::Power => kind == PortKind::Power,
                        LinkMedia::Wireless => matches!(
                            kind,
                            PortKind::Wireless
                                | PortKind::Rj45
                                | PortKind::Rj45Poe
                                | PortKind::Generic
                        ),
                        LinkMedia::Serial => matches!(kind, PortKind::Serial | PortKind::Generic),
                        _ => !matches!(kind, PortKind::Power | PortKind::Sfp | PortKind::Fiber),
                    }
                };

                let pick = st
                    .ports
                    .iter()
                    .filter(|p| {
                        !occupied.contains(&(ep_shape_id, p.id.clone())) && media_ok(p.kind)
                    })
                    .min_by(|a, b| {
                        let da = (a.nx - tnx).hypot(a.ny - tny);
                        let db = (b.nx - tnx).hypot(b.ny - tny);
                        da.total_cmp(&db)
                    })
                    .or_else(|| {
                        st.ports
                            .iter()
                            .find(|p| !occupied.contains(&(ep_shape_id, p.id.clone())))
                    })
                    .or_else(|| st.ports.first());

                if let Some(port) = pick {
                    let old = ep_port_id.clone();
                    *ep_port_id = port.id.clone();
                    occupied.insert((ep_shape_id, port.id.clone()));
                    notes.push(format!(
                        "Link #{cid} on '{}': migrated port '{old}' -> '{}'",
                        sh.text.lines().next().unwrap_or(""),
                        port.id
                    ));
                }
            };

            let from_sid = c.from.shape_id;
            let to_sid = c.to.shape_id;
            migrate_ep(from_sid, &mut c.from.port_id, to_sid);
            migrate_ep(to_sid, &mut c.to.port_id, from_sid);
        }
    }
    notes
}

fn seg_hits_rect(a: Point, b: Point, r: Rect) -> bool {
    let min_x = a.x.min(b.x);
    let max_x = a.x.max(b.x);
    let min_y = a.y.min(b.y);
    let max_y = a.y.max(b.y);
    if max_x < r.x || min_x > r.right() || max_y < r.y || min_y > r.bottom() {
        return false;
    }
    // Axis-aligned segment intersection
    if (a.x - b.x).abs() < 0.01 {
        a.x >= r.x && a.x <= r.right() && max_y >= r.y && min_y <= r.bottom()
    } else if (a.y - b.y).abs() < 0.01 {
        a.y >= r.y && a.y <= r.bottom() && max_x >= r.x && min_x <= r.right()
    } else {
        true
    }
}

fn path_hits_obstacles(pts: &[Point], obstacles: &[Rect]) -> bool {
    for w in pts.windows(2) {
        for &r in obstacles {
            if seg_hits_rect(w[0], w[1], r) {
                return true;
            }
        }
    }
    false
}

/// Compute non-overlapping, obstacle-aware routes for EVERY connector on `page`.
pub fn route_page_connectors<'a, F>(
    page: &Page,
    lookup_stencil: F,
) -> HashMap<ConnectorId, Vec<Point>>
where
    F: Fn(&str) -> Option<&'a StencilDef>,
{
    // Group connectors by endpoint pair / source shape to assign distinct parallel lane indices
    let mut from_counts: HashMap<ShapeId, usize> = HashMap::new();
    let mut from_seen: HashMap<ShapeId, usize> = HashMap::new();
    for c in &page.connectors {
        *from_counts.entry(c.from.shape_id).or_insert(0) += 1;
    }

    let mut routes = HashMap::with_capacity(page.connectors.len());
    for (idx, conn) in page.connectors.iter().enumerate() {
        let rank = {
            let e = from_seen.entry(conn.from.shape_id).or_insert(0);
            let r = *e;
            *e += 1;
            r
        };
        let total = from_counts.get(&conn.from.shape_id).copied().unwrap_or(1);
        let lane_offset =
            (rank as f32 - (total as f32 - 1.0) * 0.5) * 10.0 + ((idx % 3) as f32 - 1.0) * 2.5;
        let pts = route_connector_with_lane(conn, page, &lookup_stencil, lane_offset);
        routes.insert(conn.id, pts);
    }
    routes
}

/// Compute a world-space polyline for a single `connector` (used by unit tests and single-link callers).
pub fn route_connector<'a, F>(connector: &Connector, page: &Page, lookup_stencil: F) -> Vec<Point>
where
    F: Fn(&str) -> Option<&'a StencilDef>,
{
    route_connector_with_lane(connector, page, &lookup_stencil, 0.0)
}

fn route_connector_with_lane<'a, F>(
    connector: &Connector,
    page: &Page,
    lookup_stencil: &F,
    lane_offset: f32,
) -> Vec<Point>
where
    F: Fn(&str) -> Option<&'a StencilDef>,
{
    let Some(from_shape) = page.shape(connector.from.shape_id) else {
        return Vec::new();
    };
    let Some(to_shape) = page.shape(connector.to.shape_id) else {
        return Vec::new();
    };

    let from_st = from_shape.stencil_id.as_deref().and_then(lookup_stencil);
    let to_st = to_shape.stencil_id.as_deref().and_then(lookup_stencil);

    let (p0, d0) = resolve_endpoint(from_shape, &connector.from.port_id, from_st);
    let (p1, d1) = resolve_endpoint(to_shape, &connector.to.port_id, to_st);

    match connector.kind {
        ConnectorKind::Straight => vec![p0, p1],
        ConnectorKind::Orthogonal => {
            let obstacles: Vec<Rect> = page
                .shapes
                .iter()
                .filter(|s| s.id != from_shape.id && s.id != to_shape.id)
                .filter(|s| {
                    // Exclude rack cabinets that contain devices
                    !s.stencil_id
                        .as_deref()
                        .map(|id| id.starts_with("rack_"))
                        .unwrap_or(false)
                })
                .map(|s| {
                    Rect::new(
                        s.rect.x - 8.0,
                        s.rect.y - 8.0,
                        s.rect.w + 16.0,
                        s.rect.h + 16.0,
                    )
                })
                .collect();
            route_orthogonal_avoiding(p0, d0, p1, d1, lane_offset, &obstacles)
        }
        ConnectorKind::Curved => route_bezier(p0, d0, p1, d1, 18, lane_offset),
    }
}

/// Clean orthogonal Manhattan route with perpendicular stubs, parallel lane spacing, and obstacle avoidance.
pub fn route_orthogonal(p0: Point, d0: PortDirection, p1: Point, d1: PortDirection) -> Vec<Point> {
    route_orthogonal_avoiding(p0, d0, p1, d1, 0.0, &[])
}

fn route_orthogonal_avoiding(
    p0: Point,
    d0: PortDirection,
    p1: Point,
    d1: PortDirection,
    lane_offset: f32,
    obstacles: &[Rect],
) -> Vec<Point> {
    let stub0 = (18.0 + lane_offset.abs() * 0.45).clamp(14.0, 46.0);
    let stub1 = (18.0 + lane_offset.abs() * 0.35).clamp(14.0, 42.0);
    let s0 = dir_offset(p0, d0, stub0);
    let s1 = dir_offset(p1, d1, stub1);

    let horizontal_first = matches!(d0, PortDirection::Left | PortDirection::Right)
        || (d0 == PortDirection::Any && (p1.x - p0.x).abs() >= (p1.y - p0.y).abs());

    let build_h = |mid_x: f32| {
        vec![
            p0,
            s0,
            Point::new(mid_x, s0.y),
            Point::new(mid_x, s1.y),
            s1,
            p1,
        ]
    };
    let build_v = |mid_y: f32| {
        vec![
            p0,
            s0,
            Point::new(s0.x, mid_y),
            Point::new(s1.x, mid_y),
            s1,
            p1,
        ]
    };

    let primary = if horizontal_first {
        build_h((s0.x + s1.x) * 0.5 + lane_offset)
    } else {
        build_v((s0.y + s1.y) * 0.5 + lane_offset)
    };

    if obstacles.is_empty() || !path_hits_obstacles(&primary, obstacles) {
        return primary;
    }

    // Try alternate vertical/horizontal corridors shifted cleanly around blocking devices
    let min_obs_y = obstacles.iter().map(|r| r.y).fold(s0.y.min(s1.y), f32::min)
        - 16.0
        - lane_offset.abs() * 0.5;
    let max_obs_y = obstacles
        .iter()
        .map(|r| r.bottom())
        .fold(s0.y.max(s1.y), f32::max)
        + 16.0
        + lane_offset.abs() * 0.5;
    let min_obs_x = obstacles.iter().map(|r| r.x).fold(s0.x.min(s1.x), f32::min)
        - 16.0
        - lane_offset.abs() * 0.5;
    let max_obs_x = obstacles
        .iter()
        .map(|r| r.right())
        .fold(s0.x.max(s1.x), f32::max)
        + 16.0
        + lane_offset.abs() * 0.5;

    let candidates = [
        build_v((s0.y + s1.y) * 0.5 + lane_offset),
        build_h((s0.x + s1.x) * 0.5 + lane_offset),
        build_v(min_obs_y),
        build_v(max_obs_y),
        build_h(min_obs_x),
        build_h(max_obs_x),
    ];

    for cand in candidates {
        if !path_hits_obstacles(&cand, obstacles) {
            return cand;
        }
    }
    primary
}

/// Smooth cubic Bézier curve sampled into `segments + 1` points.
pub fn route_bezier(
    p0: Point,
    d0: PortDirection,
    p1: Point,
    d1: PortDirection,
    segments: usize,
    lane_offset: f32,
) -> Vec<Point> {
    let dist = (p0.distance_to(p1) * 0.35 + lane_offset.abs() * 0.4).clamp(30.0, 150.0);
    let mut c0 = dir_offset(p0, d0, dist);
    let mut c1 = dir_offset(p1, d1, dist);
    c0.y += lane_offset * 0.35;
    c1.y += lane_offset * 0.35;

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
        LinkMedia::Utp => ([22, 139, 255, 255], "UTP"),
        LinkMedia::Fiber => ([250, 204, 21, 255], "Fiber"),
        LinkMedia::Serial => ([148, 163, 184, 255], "RS232"),
        LinkMedia::Wireless => ([0, 229, 229, 255], "RF"),
        LinkMedia::Vpn => ([139, 92, 246, 255], "VPN"),
        LinkMedia::Power => ([239, 68, 68, 255], "PWR"),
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

        page.shape_mut(2).unwrap().rect.x = 500.0;
        let pts_b = route_connector(&conn, &page, |_| None);
        assert_eq!(pts_b.last().copied(), Some(Point::new(500.0, 150.0)));
        assert_eq!(format_connector_label(&conn), "UTP • 10G • VLAN 100 • 12m");
    }

    #[test]
    fn parallel_cables_get_distinct_lanes_and_avoid_obstacles() {
        let mut page = Page::new(1, "P1");
        page.shapes.push(Shape::new_basic(
            1,
            ShapeKind::Rectangle,
            Rect::new(0.0, 100.0, 100.0, 60.0),
            1,
        ));
        page.shapes.push(Shape::new_basic(
            2,
            ShapeKind::Rectangle,
            Rect::new(220.0, 90.0, 100.0, 80.0),
            1,
        )); // obstacle!
        page.shapes.push(Shape::new_basic(
            3,
            ShapeKind::Rectangle,
            Rect::new(440.0, 100.0, 100.0, 60.0),
            1,
        ));

        page.connectors.push(Connector {
            id: 10,
            kind: ConnectorKind::Orthogonal,
            media: LinkMedia::Utp,
            from: ConnectorEndpoint {
                shape_id: 1,
                port_id: "right".into(),
            },
            to: ConnectorEndpoint {
                shape_id: 3,
                port_id: "left".into(),
            },
            label: String::new(),
            speed_label: "1G".into(),
            vlan: "10".into(),
            length_meters: Some(15.0),
            color: [22, 139, 255, 255],
            width: 2.0,
            enabled: true,
        });
        page.connectors.push(Connector {
            id: 11,
            kind: ConnectorKind::Orthogonal,
            media: LinkMedia::Utp,
            from: ConnectorEndpoint {
                shape_id: 1,
                port_id: "right".into(),
            },
            to: ConnectorEndpoint {
                shape_id: 3,
                port_id: "left".into(),
            },
            label: String::new(),
            speed_label: "1G".into(),
            vlan: "10".into(),
            length_meters: Some(15.0),
            color: [22, 139, 255, 255],
            width: 2.0,
            enabled: true,
        });

        let routes = route_page_connectors(&page, find_stencil);
        let r10 = &routes[&10];
        let r11 = &routes[&11];
        assert_ne!(r10, r11, "parallel cables must not overlap identically");
        let obs = Rect::new(220.0, 90.0, 100.0, 80.0);
        assert!(
            !path_hits_obstacles(r10, &[obs]),
            "cable must route around obstacle"
        );
    }

    #[test]
    fn migrates_legacy_left_right_ports_to_real_stencil_ports() {
        let mut doc = Document::default();
        let mut sw = Shape::new_basic(1, ShapeKind::Stencil, Rect::new(0.0, 0.0, 320.0, 52.0), 1);
        sw.stencil_id = Some("switch_8p_poe".into());
        sw.text = "SW-01".into();
        let mut cam = Shape::new_basic(2, ShapeKind::Stencil, Rect::new(400.0, 0.0, 96.0, 48.0), 1);
        cam.stencil_id = Some("cam_bullet".into());
        cam.text = "CAM-01".into();
        doc.active_page_mut().shapes.push(sw);
        doc.active_page_mut().shapes.push(cam);
        doc.active_page_mut().connectors.push(Connector {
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
            speed_label: "1G".into(),
            vlan: "10".into(),
            length_meters: Some(15.0),
            color: [22, 139, 255, 255],
            width: 2.0,
            enabled: true,
        });

        let notes = migrate_legacy_connector_ports(&mut doc);
        assert_eq!(notes.len(), 2);
        let c = &doc.active_page().connectors[0];
        assert_ne!(c.from.port_id, "right");
        assert_eq!(c.to.port_id, "eth_poe");
    }
}
