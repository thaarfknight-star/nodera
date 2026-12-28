import type { AiPlanBoundary, AiPoint2 } from "./aiTypes";

export function pointToSegmentDist(p: AiPoint2, a: AiPoint2, b: AiPoint2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function pointInPolygon(pt: AiPoint2, poly: AiPoint2[]): boolean {
  const n = poly.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    if (pointToSegmentDist(pt, poly[i], poly[(i + 1) % n]) <= 1e-6) {
      return true;
    }
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = poly[i];
    const pj = poly[j];
    const crossesY = pi.y > pt.y !== pj.y > pt.y;
    if (crossesY) {
      const xIntersect = pi.x + ((pt.y - pi.y) * (pj.x - pi.x)) / (pj.y - pi.y);
      if (pt.x < xIntersect) inside = !inside;
    }
  }
  return inside;
}

export function distanceToPolygonEdge(pt: AiPoint2, poly: AiPoint2[]): number {
  if (poly.length < 2) return Infinity;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = pointToSegmentDist(pt, poly[i], poly[(i + 1) % poly.length]);
    if (d < best) best = d;
  }
  return best;
}

export function isPointAllowedInBoundary(
  pt: AiPoint2,
  boundary: AiPlanBoundary,
  isExteriorCam = false,
  minMarginM?: number
): boolean {
  for (const excl of boundary.excluded_zones || []) {
    if (excl.length >= 3 && pointInPolygon(pt, excl)) return false;
  }
  if (isExteriorCam) {
    return (boundary.exterior_zones || []).some(
      (ez) => ez.length >= 3 && pointInPolygon(pt, ez)
    );
  }
  if (!boundary.building_polygon || boundary.building_polygon.length < 3) return true;
  if (!pointInPolygon(pt, boundary.building_polygon)) return false;

  const margin = minMarginM ?? boundary.min_edge_margin_m ?? 0.35;
  if (margin > 0.02) {
    const xs = boundary.building_polygon.map((p) => p.x);
    const ys = boundary.building_polygon.map((p) => p.y);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    const eff = Math.min(margin, w * 0.22, h * 0.22);
    if (eff > 0.02 && distanceToPolygonEdge(pt, boundary.building_polygon) + 1e-6 < eff) {
      return false;
    }
  }
  return true;
}

export function insertVertexOnLongestEdge(poly: AiPoint2[]): AiPoint2[] {
  if (poly.length < 2) return poly;
  let bestIdx = 0;
  let bestLen = -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > bestLen) {
      bestLen = len;
      bestIdx = i;
    }
  }
  const a = poly[bestIdx];
  const b = poly[(bestIdx + 1) % poly.length];
  const mid: AiPoint2 = {
    x: Math.round(((a.x + b.x) / 2) * 100) / 100,
    y: Math.round(((a.y + b.y) / 2) * 100) / 100,
  };
  return [...poly.slice(0, bestIdx + 1), mid, ...poly.slice(bestIdx + 1)];
}

export function removePolygonVertex(poly: AiPoint2[], idx: number): AiPoint2[] {
  if (poly.length <= 3 || idx < 0 || idx >= poly.length) return poly;
  return poly.filter((_, i) => i !== idx);
}

export function createDefaultRectZone(
  widthM: number,
  depthM: number,
  kind: "exterior" | "excluded"
): AiPoint2[] {
  const w = Math.max(4, widthM);
  const h = Math.max(4, depthM);
  if (kind === "exterior") {
    const x0 = Math.round(w * 0.08 * 100) / 100;
    const x1 = Math.round(w * 0.38 * 100) / 100;
    const y0 = Math.round(h * 0.72 * 100) / 100;
    const y1 = Math.round(h * 0.94 * 100) / 100;
    return [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
  }
  const x0 = Math.round(w * 0.65 * 100) / 100;
  const x1 = Math.round(w * 0.92 * 100) / 100;
  const y0 = Math.round(h * 0.1 * 100) / 100;
  const y1 = Math.round(h * 0.45 * 100) / 100;
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}
