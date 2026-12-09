export type CadUnits = "mm" | "cm" | "m" | "inch" | "ft";

export type CadLinetype =
  | "continuous"
  | "dashed"
  | "center"
  | "hidden"
  | "phantom"
  | "dash_dot";

export type CadColorRef =
  | { kind: "by_layer" }
  | { kind: "by_block" }
  | { kind: "rgb"; r: number; g: number; b: number };

export interface Point2 {
  x: number;
  y: number;
}

export interface BBox {
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

export interface PolyVertex {
  x: number;
  y: number;
  bulge?: number;
}

export type DimKind =
  | "linear"
  | "aligned"
  | "angular"
  | "radius"
  | "diameter"
  | "arc_length"
  | "ordinate";

export interface DimStyle {
  arrow_size: number;
  text_height: number;
  precision: number;
  show_tolerance: boolean;
  tolerance_plus: number;
  tolerance_minus: number;
}

export type HatchPattern = "ansi31" | "ansi32" | "ansi37" | "iso02" | "solid" | "grid";

export interface BlockDef {
  name: string;
  base_point: Point2;
  entities: EntityGeom[];
  default_layer: string;
}

export type PaperSize = "A4" | "A3" | "A2" | "A1" | "LETTER";

export interface LayoutViewport {
  id: number;
  x_mm: number;
  y_mm: number;
  w_mm: number;
  h_mm: number;
  center: Point2;
  scale_denom: number;
}

export interface TitleBlock {
  project: string;
  drawing: string;
  author: string;
  scale_label: string;
  date: string;
}

export interface CadLayout {
  name: string;
  paper: PaperSize;
  landscape: boolean;
  viewports: LayoutViewport[];
  title_block: TitleBlock;
}

export type EntityGeom =
  | { type: "line"; start: Point2; end: Point2 }
  | { type: "polyline"; vertices: PolyVertex[]; closed: boolean; width?: number }
  | { type: "circle"; center: Point2; radius: number }
  | { type: "arc"; center: Point2; radius: number; start_angle: number; end_angle: number }
  | { type: "point"; pos: Point2 }
  | { type: "text"; pos: Point2; text: string; height: number; rotation?: number }
  | {
      type: "dimension";
      dim_kind: DimKind;
      p1: Point2;
      p2: Point2;
      line_pt: Point2;
      vertex?: Point2 | null;
      override_text?: string | null;
      assoc_entity_ids?: number[];
    }
  | {
      type: "mtext";
      pos: Point2;
      text: string;
      height: number;
      width: number;
      rotation?: number;
      rtl?: boolean;
    }
  | {
      type: "hatch";
      boundary: Point2[];
      pattern: HatchPattern;
      scale: number;
      angle_deg?: number;
    }
  | {
      type: "block_insert";
      block_name: string;
      pos: Point2;
      scale: number;
      rotation?: number;
      attribute_tag?: string | null;
    };

export interface CadEntity {
  id: number;
  layer: string;
  color: CadColorRef;
  linetype?: CadLinetype | null;
  lineweight_mm?: number | null;
  ltscale: number;
  geom: EntityGeom;
}

export interface CadLayer {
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
  layers: CadLayer[];
  dim_style: DimStyle;
  blocks: BlockDef[];
  layouts: CadLayout[];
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
  point: Point2;
  kind: SnapKind;
  entity_id: number;
}

export type GripKind = "endpoint" | "midpoint" | "center" | "quadrant" | "vertex" | "dim_point";

export interface GripPoint {
  index: number;
  point: Point2;
  kind: GripKind;
}

export type PeditOp =
  | { op: "close" }
  | { op: "open" }
  | { op: "width"; width: number }
  | { op: "reverse" }
  | { op: "convert_line" };

export type DraftingTool =
  | "select"
  | "line"
  | "polyline"
  | "circle"
  | "arc"
  | "rectangle"
  | "point"
  | "erase"
  | "pan"
  | "zoom_window"
  // Milestone 2 Modify commands
  | "move"
  | "copy"
  | "rotate"
  | "scale"
  | "mirror"
  | "offset"
  | "trim"
  | "extend"
  | "fillet"
  | "chamfer"
  | "break"
  | "stretch"
  | "align"
  | "lengthen"
  | "divide"
  | "measure"
  | "match_props"
  | "array_polar"
  | "array_path"
  // Milestone 2 Dimension commands
  | "dim_linear"
  | "dim_aligned"
  | "dim_angular"
  | "dim_radius"
  | "dim_diameter"
  | "dim_arclength"
  | "dim_ordinate"
  | "dim_continue"
  | "dim_baseline"
  | "hatch"
  | "text"
  | "mtext"
  | "insert_block"
  | "xline_h"
  | "xline_v"
  | "level_datum"
  | "calibrate_underlay";

export const AUTOCAD_ALIASES: Record<string, string> = {
  L: "LINE",
  XL: "XLINE_H",
  XLH: "XLINE_H",
  XLV: "XLINE_V",
  XLINE: "XLINE_H",
  LEVEL: "LEVEL_DATUM",
  ELEV: "LEVEL_DATUM",
  DATUM: "LEVEL_DATUM",
  PL: "POLYLINE",
  PLINE: "POLYLINE",
  C: "CIRCLE",
  A: "ARC",
  REC: "RECTANGLE",
  RECT: "RECTANGLE",
  PO: "POINT",
  E: "ERASE",
  DEL: "ERASE",
  Z: "ZOOM",
  ZE: "ZOOM_EXTENTS",
  ZW: "ZOOM_WINDOW",
  ZP: "ZOOM_PREVIOUS",
  P: "PAN",
  U: "UNDO",
  LA: "LAYER",
  UNITS: "UNITS",
  UN: "UNITS",
  // Milestone 2 Modify aliases
  M: "MOVE",
  CO: "COPY",
  CP: "COPY",
  RO: "ROTATE",
  SC: "SCALE",
  MI: "MIRROR",
  O: "OFFSET",
  TR: "TRIM",
  EX: "EXTEND",
  F: "FILLET",
  CHA: "CHAMFER",
  BR: "BREAK",
  J: "JOIN",
  X: "EXPLODE",
  S: "STRETCH",
  AR: "ARRAY",
  AL: "ALIGN",
  LEN: "LENGTHEN",
  DIV: "DIVIDE",
  ME: "MEASURE",
  MA: "MATCHPROP",
  PE: "PEDIT",
  QSELECT: "QSELECT",
  QS: "QSELECT",
  // Milestone 2 Dimension aliases
  DIM: "DIMLINEAR",
  DLI: "DIMLINEAR",
  DAL: "DIMALIGNED",
  DAN: "DIMANGULAR",
  DRA: "DIMRADIUS",
  DDI: "DIMDIAMETER",
  DAR: "DIMARC",
  DOR: "DIMORDINATE",
  DBA: "DIMBASELINE",
  DCO: "DIMCONTINUE",
  QDIM: "QDIM",
  D: "DIMSTYLE",
  DIMSTYLE: "DIMSTYLE",
  B: "BLOCK",
  I: "INSERT",
  H: "HATCH",
  T: "TEXT",
  DT: "TEXT",
  MT: "MTEXT",
  PLOT: "PLOT",
  PRINT: "PLOT",
  DXFOUT: "DXFOUT",
  DXFIN: "DXFIN",
  SVGOUT: "SVGOUT",
  IMAGE: "IMAGEATTACH",
  IMAGEATTACH: "IMAGEATTACH",
  CALIBRATE: "CALIBRATE",
  CAL: "CALIBRATE",
  SENDTONET: "SENDTONET",
};

export const ALL_COMMAND_NAMES: string[] = [
  "LINE",
  "XLINE_H",
  "XLINE_V",
  "LEVEL_DATUM",
  "POLYLINE",
  "CIRCLE",
  "ARC",
  "RECTANGLE",
  "POINT",
  "ERASE",
  "MOVE",
  "COPY",
  "ROTATE",
  "SCALE",
  "MIRROR",
  "OFFSET",
  "TRIM",
  "EXTEND",
  "FILLET",
  "CHAMFER",
  "BREAK",
  "JOIN",
  "EXPLODE",
  "STRETCH",
  "ARRAY",
  "ARRAYRECT",
  "ARRAYPOLAR",
  "ARRAYPATH",
  "ALIGN",
  "LENGTHEN",
  "DIVIDE",
  "MEASURE",
  "MATCHPROP",
  "PEDIT",
  "QSELECT",
  "DIMLINEAR",
  "DIMALIGNED",
  "DIMANGULAR",
  "DIMRADIUS",
  "DIMDIAMETER",
  "DIMARC",
  "DIMORDINATE",
  "DIMBASELINE",
  "DIMCONTINUE",
  "QDIM",
  "DIMSTYLE",
  "ZOOM",
  "ZOOM_EXTENTS",
  "ZOOM_WINDOW",
  "ZOOM_PREVIOUS",
  "PAN",
  "UNDO",
  "UNDO_MARK",
  "REDO",
  "LAYER",
  "UNITS",
  "BLOCK",
  "INSERT",
  "HATCH",
  "TEXT",
  "MTEXT",
  "PLOT",
  "DXFOUT",
  "DXFIN",
  "SVGOUT",
  "IMAGEATTACH",
  "CALIBRATE",
  "SENDTONET",
  "CLEAR",
];

/** Pure client-side mirror of Rust coordinate parser for instant 60 FPS preview & Dynamic Input. */
export function parseCadCoordinate(
  input: string,
  base: Point2 | null,
  cursorAngleRad: number,
): Point2 | null {
  const s = input.trim();
  if (!s) return null;
  if (s.startsWith("@")) {
    if (!base) return null;
    const rest = s.slice(1).trim();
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
      const [xStr, yStr] = rest.split(",");
      const dx = Number(xStr.trim());
      const dy = Number(yStr.trim());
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
  if (Number.isFinite(dist) && base) {
    return {
      x: base.x + dist * Math.cos(cursorAngleRad),
      y: base.y + dist * Math.sin(cursorAngleRad),
    };
  }
  return null;
}

export function arcFromThreePoints(
  p1: Point2,
  p2: Point2,
  p3: Point2,
): { center: Point2; radius: number; start_angle: number; end_angle: number } | null {
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-9) return null;
  const p1s = p1.x * p1.x + p1.y * p1.y;
  const p2s = p2.x * p2.x + p2.y * p2.y;
  const p3s = p3.x * p3.x + p3.y * p3.y;
  const cx = (p1s * (p2.y - p3.y) + p2s * (p3.y - p1.y) + p3s * (p1.y - p2.y)) / d;
  const cy = (p1s * (p3.x - p2.x) + p2s * (p1.x - p3.x) + p3s * (p2.x - p1.x)) / d;
  const radius = Math.hypot(p1.x - cx, p1.y - cy);
  const norm = (a: number) => {
    const t = Math.PI * 2;
    let r = a % t;
    if (r < 0) r += t;
    return r;
  };
  const a1 = norm(Math.atan2(p1.y - cy, p1.x - cx));
  const a2 = norm(Math.atan2(p2.y - cy, p2.x - cx));
  const a3 = norm(Math.atan2(p3.y - cy, p3.x - cx));
  const onArc = a1 <= a3 ? a2 >= a1 && a2 <= a3 : a2 >= a1 || a2 <= a3;
  return onArc
    ? { center: { x: cx, y: cy }, radius, start_angle: a1, end_angle: a3 }
    : { center: { x: cx, y: cy }, radius, start_angle: a3, end_angle: a1 };
}

export function linetypeDash(lt: CadLinetype, scale = 1): number[] {
  const s = Math.max(0.25, scale);
  switch (lt) {
    case "dashed":
      return [10 * s, 5 * s];
    case "center":
      return [16 * s, 4 * s, 3 * s, 4 * s];
    case "hidden":
      return [5 * s, 4 * s];
    case "phantom":
      return [18 * s, 4 * s, 3 * s, 4 * s, 3 * s, 4 * s];
    case "dash_dot":
      return [12 * s, 4 * s, 2 * s, 4 * s];
    default:
      return [];
  }
}

export function entityLength(e: CadEntity): number | null {
  const g = e.geom;
  if (g.type === "line") {
    return Math.hypot(g.end.x - g.start.x, g.end.y - g.start.y);
  }
  if (g.type === "circle") {
    return 2 * Math.PI * g.radius;
  }
  if (g.type === "arc") {
    const tau = Math.PI * 2;
    let span = (g.end_angle - g.start_angle) % tau;
    if (span < 0) span += tau;
    return g.radius * span;
  }
  if (g.type === "polyline") {
    let sum = 0;
    for (let i = 0; i + 1 < g.vertices.length; i++) {
      sum += Math.hypot(g.vertices[i + 1].x - g.vertices[i].x, g.vertices[i + 1].y - g.vertices[i].y);
    }
    if (g.closed && g.vertices.length > 2) {
      const a = g.vertices[g.vertices.length - 1];
      const b = g.vertices[0];
      sum += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return sum;
  }
  if (g.type === "dimension") {
    return Math.hypot(g.p2.x - g.p1.x, g.p2.y - g.p1.y);
  }
  return null;
}

export function getEntityGripsLocal(e: CadEntity): GripPoint[] {
  const g = e.geom;
  if (g.type === "line") {
    return [
      { index: 0, point: g.start, kind: "endpoint" },
      {
        index: 1,
        point: { x: (g.start.x + g.end.x) * 0.5, y: (g.start.y + g.end.y) * 0.5 },
        kind: "midpoint",
      },
      { index: 2, point: g.end, kind: "endpoint" },
    ];
  }
  if (g.type === "polyline") {
    return g.vertices.map((v, i) => ({
      index: i,
      point: { x: v.x, y: v.y },
      kind: "vertex" as const,
    }));
  }
  if (g.type === "circle") {
    return [
      { index: 0, point: g.center, kind: "center" },
      { index: 1, point: { x: g.center.x + g.radius, y: g.center.y }, kind: "quadrant" },
      { index: 2, point: { x: g.center.x, y: g.center.y + g.radius }, kind: "quadrant" },
      { index: 3, point: { x: g.center.x - g.radius, y: g.center.y }, kind: "quadrant" },
      { index: 4, point: { x: g.center.x, y: g.center.y - g.radius }, kind: "quadrant" },
    ];
  }
  if (g.type === "arc") {
    const tau = Math.PI * 2;
    let span = (g.end_angle - g.start_angle) % tau;
    if (span < 0) span += tau;
    const mid = g.start_angle + span * 0.5;
    return [
      { index: 0, point: g.center, kind: "center" },
      {
        index: 1,
        point: { x: g.center.x + g.radius * Math.cos(g.start_angle), y: g.center.y + g.radius * Math.sin(g.start_angle) },
        kind: "endpoint",
      },
      {
        index: 2,
        point: { x: g.center.x + g.radius * Math.cos(mid), y: g.center.y + g.radius * Math.sin(mid) },
        kind: "midpoint",
      },
      {
        index: 3,
        point: { x: g.center.x + g.radius * Math.cos(g.end_angle), y: g.center.y + g.radius * Math.sin(g.end_angle) },
        kind: "endpoint",
      },
    ];
  }
  if (g.type === "point" || g.type === "text" || g.type === "mtext" || g.type === "block_insert") {
    return [{ index: 0, point: g.pos, kind: "vertex" }];
  }
  if (g.type === "dimension") {
    return [
      { index: 0, point: g.p1, kind: "dim_point" },
      { index: 1, point: g.p2, kind: "dim_point" },
      { index: 2, point: g.line_pt, kind: "dim_point" },
    ];
  }
  return [];
}

export function formatDimMeasurement(
  g: Extract<EntityGeom, { type: "dimension" }>,
  style: DimStyle,
  units: CadUnits,
): string {
  if (g.override_text && g.override_text.trim().length > 0) {
    return g.override_text;
  }
  const prec = Math.max(0, Math.min(6, style.precision));
  const tol = style.show_tolerance
    ? ` +${style.tolerance_plus.toFixed(prec)}/-${style.tolerance_minus.toFixed(prec)}`
    : "";
  if (g.dim_kind === "angular") {
    const v = g.vertex ?? { x: 0, y: 0 };
    const a1 = Math.atan2(g.p1.y - v.y, g.p1.x - v.x);
    const a2 = Math.atan2(g.p2.y - v.y, g.p2.x - v.x);
    let diff = Math.abs(((a2 - a1) * 180) / Math.PI) % 360;
    if (diff > 180) diff = 360 - diff;
    return `${diff.toFixed(prec)}°${tol}`;
  }
  if (g.dim_kind === "radius") {
    const r = Math.hypot(g.p2.x - g.p1.x, g.p2.y - g.p1.y);
    return `R${r.toFixed(prec)}${units}${tol}`;
  }
  if (g.dim_kind === "diameter") {
    const d = 2 * Math.hypot(g.p2.x - g.p1.x, g.p2.y - g.p1.y);
    return `Ø${d.toFixed(prec)}${units}${tol}`;
  }
  if (g.dim_kind === "ordinate") {
    const dx = Math.abs(g.line_pt.x - g.p1.x);
    const dy = Math.abs(g.line_pt.y - g.p1.y);
    const val = dx > dy ? g.p1.y : g.p1.x;
    return `${val.toFixed(prec)}${units}${tol}`;
  }
  if (g.dim_kind === "linear") {
    const midX = (g.p1.x + g.p2.x) * 0.5;
    const midY = (g.p1.y + g.p2.y) * 0.5;
    const isVert = Math.abs(g.line_pt.x - midX) > Math.abs(g.line_pt.y - midY);
    const val = isVert ? Math.abs(g.p2.y - g.p1.y) : Math.abs(g.p2.x - g.p1.x);
    return `${val.toFixed(prec)}${units}${tol}`;
  }
  // aligned & arc_length
  const val = Math.hypot(g.p2.x - g.p1.x, g.p2.y - g.p1.y);
  return `${val.toFixed(prec)}${units}${tol}`;
}
