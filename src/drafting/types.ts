export type CadUnits = "mm" | "cm" | "m" | "inch" | "ft";

export type CadLinetype = "continuous" | "dashed" | "center" | "hidden" | "phantom" | "dash_dot";

export type CadColorRef =
  | { kind: "by_layer" }
  | { kind: "by_block" }
  | { kind: "rgb"; r: number; g: number; b: number };

export interface CadPoint2 {
  x: number;
  y: number;
}

export interface CadBBox {
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

export interface CadPolyVertex {
  x: number;
  y: number;
  bulge?: number;
}

export type CadEntityGeom =
  | { type: "line"; start: CadPoint2; end: CadPoint2 }
  | { type: "polyline"; vertices: CadPolyVertex[]; closed: boolean; width?: number }
  | { type: "circle"; center: CadPoint2; radius: number }
  | { type: "arc"; center: CadPoint2; radius: number; start_angle: number; end_angle: number }
  | { type: "point"; pos: CadPoint2 };

export interface CadModelEntity {
  id: number;
  layer: string;
  color: CadColorRef;
  linetype: CadLinetype | null;
  lineweight_mm: number | null;
  ltscale: number;
  geom: CadEntityGeom;
}

export interface CadLayerDef {
  name: string;
  on: boolean;
  frozen: boolean;
  locked: boolean;
  color: [number, number, number];
  linetype: CadLinetype;
  lineweight_mm: number;
  plot: boolean;
}

export interface CadStateSummary {
  units: CadUnits;
  current_layer: string;
  layers: CadLayerDef[];
  entity_count: number;
  can_undo: boolean;
  can_redo: boolean;
}

export type SnapKind =
  | "endpoint"
  | "midpoint"
  | "center"
  | "node"
  | "quadrant"
  | "intersection"
  | "perpendicular"
  | "nearest";

export interface SnapMask {
  endpoint: boolean;
  midpoint: boolean;
  center: boolean;
  node: boolean;
  quadrant: boolean;
  intersection: boolean;
  perpendicular: boolean;
  nearest: boolean;
}

export interface SnapResult {
  point: CadPoint2;
  kind: SnapKind;
  entity_id: number;
}

export type DraftingTool =
  | "select"
  | "line"
  | "polyline"
  | "circle"
  | "arc"
  | "rectangle"
  | "erase"
  | "pan"
  | "zoom_window";

export const AUTOCAD_ALIASES: Record<string, string> = {
  l: "LINE",
  line: "LINE",
  pl: "POLYLINE",
  pline: "POLYLINE",
  polyline: "POLYLINE",
  c: "CIRCLE",
  circle: "CIRCLE",
  a: "ARC",
  arc: "ARC",
  rec: "RECTANGLE",
  rect: "RECTANGLE",
  rectang: "RECTANGLE",
  rectangle: "RECTANGLE",
  e: "ERASE",
  erase: "ERASE",
  del: "ERASE",
  delete: "ERASE",
  la: "LAYER",
  layer: "LAYER",
  z: "ZOOM",
  zoom: "ZOOM",
  ze: "ZOOM_EXTENTS",
  zw: "ZOOM_WINDOW",
  zp: "ZOOM_PREV",
  p: "PAN",
  pan: "PAN",
  u: "UNDO",
  undo: "UNDO",
  redo: "REDO",
  ortho: "ORTHO",
  polar: "POLAR",
  osnap: "OSNAP",
  grid: "GRID",
  snap: "SNAP",
  dyn: "DYN",
  lwt: "LWT",
  units: "UNITS",
  clear: "CLEAR",
  select: "SELECT",
};

export const ALL_COMMAND_NAMES = [
  "LINE",
  "POLYLINE",
  "CIRCLE",
  "ARC",
  "RECTANGLE",
  "ERASE",
  "LAYER",
  "ZOOM",
  "ZOOM_EXTENTS",
  "ZOOM_WINDOW",
  "ZOOM_PREV",
  "PAN",
  "UNDO",
  "REDO",
  "ORTHO",
  "POLAR",
  "OSNAP",
  "GRID",
  "SNAP",
  "DYN",
  "LWT",
  "UNITS",
  "CLEAR",
];

/**
 * Parse AutoCAD coordinate syntax:
 * - Absolute: `10.5,20.25`
 * - Relative Cartesian: `@5,-3.2`
 * - Relative Polar: `@10<45`
 * - Direct Distance Entry: `7.5` (along `cursorDirRad`)
 */
export function parseCadCoordinate(
  raw: string,
  basePt: CadPoint2 | null,
  cursorDirRad: number
): CadPoint2 | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.startsWith("@")) {
    const rest = s.slice(1);
    const base = basePt ?? { x: 0, y: 0 };
    if (rest.includes("<")) {
      const [dStr, aStr] = rest.split("<");
      const dist = Number(dStr.trim());
      const deg = Number(aStr.trim());
      if (Number.isFinite(dist) && Number.isFinite(deg)) {
        const rad = (deg * Math.PI) / 180;
        return { x: base.x + dist * Math.cos(rad), y: base.y + dist * Math.sin(rad) };
      }
      return null;
    }
    if (rest.includes(",")) {
      const [dxStr, dyStr] = rest.split(",");
      const dx = Number(dxStr.trim());
      const dy = Number(dyStr.trim());
      if (Number.isFinite(dx) && Number.isFinite(dy)) {
        return { x: base.x + dx, y: base.y + dy };
      }
      return null;
    }
    return null;
  }
  if (s.includes(",")) {
    const [xStr, yStr] = s.split(",");
    const x = Number(xStr.trim());
    const y = Number(yStr.trim());
    if (Number.isFinite(x) && Number.isFinite(y)) {
      return { x, y };
    }
    return null;
  }
  const dist = Number(s);
  if (Number.isFinite(dist) && basePt) {
    return {
      x: basePt.x + dist * Math.cos(cursorDirRad),
      y: basePt.y + dist * Math.sin(cursorDirRad),
    };
  }
  return null;
}

export function arcFromThreePoints(
  p1: CadPoint2,
  p2: CadPoint2,
  p3: CadPoint2
): { center: CadPoint2; radius: number; start_angle: number; end_angle: number } | null {
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-9) return null;
  const p1s = p1.x * p1.x + p1.y * p1.y;
  const p2s = p2.x * p2.x + p2.y * p2.y;
  const p3s = p3.x * p3.x + p3.y * p3.y;
  const cx = (p1s * (p2.y - p3.y) + p2s * (p3.y - p1.y) + p3s * (p1.y - p2.y)) / d;
  const cy = (p1s * (p3.x - p2.x) + p2s * (p1.x - p3.x) + p3s * (p2.x - p1.x)) / d;
  const radius = Math.hypot(p1.x - cx, p1.y - cy);
  const a1 = Math.atan2(p1.y - cy, p1.x - cx);
  const a2 = Math.atan2(p2.y - cy, p2.x - cx);
  const a3 = Math.atan2(p3.y - cy, p3.x - cx);
  const norm = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const na1 = norm(a1);
  const na2 = norm(a2);
  const na3 = norm(a3);
  const onCcw = na1 <= na3 ? na2 >= na1 && na2 <= na3 : na2 >= na1 || na2 <= na3;
  return onCcw
    ? { center: { x: cx, y: cy }, radius, start_angle: a1, end_angle: a3 }
    : { center: { x: cx, y: cy }, radius, start_angle: a3, end_angle: a1 };
}

export function linetypeDash(lt: CadLinetype, scale = 1): number[] {
  const s = Math.max(0.2, scale);
  switch (lt) {
    case "dashed":
      return [10 * s, 6 * s];
    case "center":
      return [16 * s, 4 * s, 4 * s, 4 * s];
    case "hidden":
      return [5 * s, 4 * s];
    case "phantom":
      return [18 * s, 4 * s, 4 * s, 4 * s, 4 * s, 4 * s];
    case "dash_dot":
      return [12 * s, 4 * s, 2 * s, 4 * s];
    default:
      return [];
  }
}

export function entityLength(geom: CadEntityGeom): number {
  switch (geom.type) {
    case "line":
      return Math.hypot(geom.end.x - geom.start.x, geom.end.y - geom.start.y);
    case "circle":
      return 2 * Math.PI * geom.radius;
    case "arc": {
      const tau = Math.PI * 2;
      const sweep = (((geom.end_angle - geom.start_angle) % tau) + tau) % tau;
      return sweep * geom.radius;
    }
    case "polyline": {
      let len = 0;
      for (let i = 0; i + 1 < geom.vertices.length; i++) {
        len += Math.hypot(
          geom.vertices[i + 1].x - geom.vertices[i].x,
          geom.vertices[i + 1].y - geom.vertices[i].y
        );
      }
      if (geom.closed && geom.vertices.length > 2) {
        const a = geom.vertices[geom.vertices.length - 1];
        const b = geom.vertices[0];
        len += Math.hypot(b.x - a.x, b.y - a.y);
      }
      return len;
    }
    case "point":
      return 0;
  }
}
