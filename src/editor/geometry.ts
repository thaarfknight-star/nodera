import type {
  CableType,
  Camera,
  Connector,
  DeviceRole,
  LinkMedia,
  Page,
  Point,
  PortDef,
  PortDirection,
  RackSummary,
  Rect,
  Shape,
  StencilDef,
} from "./types";

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8.0;
export const ZOOM_PRESETS = [0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 4.0] as const;
export const ZOOM_STOPS = [
  0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0,
] as const;
export const RACK_HEADER_PX = 24;
export const RACK_SIDE_RAIL_PX = 16;

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return 1.0;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

/** Step smoothly to the next/previous discrete zoom stop within [MIN_ZOOM, MAX_ZOOM]. */
export function stepZoom(currentZoom: number, direction: "in" | "out"): number {
  const z = clampZoom(currentZoom);
  const eps = 1e-3;
  if (direction === "in") {
    for (const stop of ZOOM_STOPS) {
      if (stop > z + eps) return stop;
    }
    return MAX_ZOOM;
  }
  for (let i = ZOOM_STOPS.length - 1; i >= 0; i--) {
    if (ZOOM_STOPS[i] < z - eps) return ZOOM_STOPS[i];
  }
  return MIN_ZOOM;
}

/**
 * Compute the next zoom level from a mouse-wheel or trackpad pinch delta.
 * Uses smooth exponential scaling with deltaMode normalization so both
 * fine trackpad pinch gestures and discrete mouse wheel notches feel natural.
 */
export function computeWheelZoom(currentZoom: number, deltaY: number, deltaMode = 0): number {
  const z = clampZoom(currentZoom);
  if (!Number.isFinite(deltaY) || deltaY === 0) return z;
  const lineScale = deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1;
  const normalized = Math.max(-240, Math.min(240, deltaY * lineScale));
  const sensitivity = Math.abs(normalized) < 40 ? 0.0065 : 0.0018;
  return clampZoom(z * Math.exp(-normalized * sensitivity));
}

export function positiveMod(value: number, modulus: number): number {
  if (modulus <= 0) return 0;
  return ((value % modulus) + modulus) % modulus;
}

export function snapToGrid(value: number, spacing: number, enabled: boolean): number {
  if (!enabled || spacing <= 0) return value;
  return Math.round(value / spacing) * spacing;
}

export function screenToWorld(screenPt: Point, camera: Camera): Point {
  return {
    x: (screenPt.x - camera.pan_x) / camera.zoom,
    y: (screenPt.y - camera.pan_y) / camera.zoom,
  };
}

export function worldToScreen(worldPt: Point, camera: Camera): Point {
  return {
    x: worldPt.x * camera.zoom + camera.pan_x,
    y: worldPt.y * camera.zoom + camera.pan_y,
  };
}

/** Zoom around a viewport cursor point so the world point under the cursor stays fixed. */
export function zoomAroundPoint(camera: Camera, nextZoomRaw: number, cursorScreen: Point): Camera {
  const nextZoom = clampZoom(nextZoomRaw);
  const worldBefore = screenToWorld(cursorScreen, camera);
  return {
    zoom: nextZoom,
    pan_x: cursorScreen.x - worldBefore.x * nextZoom,
    pan_y: cursorScreen.y - worldBefore.y * nextZoom,
  };
}

/** Zoom to a target level while keeping the viewport center anchored. */
export function zoomToPreset(camera: Camera, targetZoom: number, viewportW: number, viewportH: number): Camera {
  const center: Point = {
    x: viewportW > 0 ? viewportW * 0.5 : 0,
    y: viewportH > 0 ? viewportH * 0.5 : 0,
  };
  return zoomAroundPoint(camera, targetZoom, center);
}

export function computeFitCamera(
  shapes: Shape[],
  viewportW: number,
  viewportH: number,
  padding = 48
): Camera {
  if (shapes.length === 0 || viewportW <= 0 || viewportH <= 0) {
    return { pan_x: 40, pan_y: 40, zoom: 1 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of shapes) {
    minX = Math.min(minX, s.rect.x);
    minY = Math.min(minY, s.rect.y);
    maxX = Math.max(maxX, s.rect.x + s.rect.w);
    maxY = Math.max(maxY, s.rect.y + s.rect.h);
  }
  const contentW = Math.max(40, maxX - minX);
  const contentH = Math.max(40, maxY - minY);
  const availW = Math.max(80, viewportW - padding * 2);
  const availH = Math.max(80, viewportH - padding * 2);
  const zoom = clampZoom(Math.min(availW / contentW, availH / contentH, 1.5));
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  return {
    zoom,
    pan_x: viewportW * 0.5 - cx * zoom,
    pan_y: viewportH * 0.5 - cy * zoom,
  };
}

export function getShapePorts(shape: Shape, stencil?: StencilDef): PortDef[] {
  if (stencil && stencil.ports.length > 0) {
    return stencil.ports;
  }
  return [
    { id: "top", label: "Top", nx: 0.5, ny: 0, direction: "Top", kind: "Generic" },
    { id: "right", label: "Right", nx: 1, ny: 0.5, direction: "Right", kind: "Generic" },
    { id: "bottom", label: "Bottom", nx: 0.5, ny: 1, direction: "Bottom", kind: "Generic" },
    { id: "left", label: "Left", nx: 0, ny: 0.5, direction: "Left", kind: "Generic" },
  ];
}

export function resolveEndpoint(
  shape: Shape,
  portId: string,
  stencil?: StencilDef
): { point: Point; direction: PortDirection } {
  const ports = getShapePorts(shape, stencil);
  const found = ports.find((p) => p.id === portId);
  if (found) {
    return {
      point: {
        x: shape.rect.x + shape.rect.w * found.nx,
        y: shape.rect.y + shape.rect.h * found.ny,
      },
      direction: found.direction,
    };
  }
  return {
    point: {
      x: shape.rect.x + shape.rect.w * 0.5,
      y: shape.rect.y + shape.rect.h * 0.5,
    },
    direction: "Any",
  };
}

export function findNearestPort(
  shape: Shape,
  stencil: StencilDef | undefined,
  worldPt: Point
): { port: PortDef; point: Point; distance: number } {
  const ports = getShapePorts(shape, stencil);
  let best = ports[0];
  let bestPt = { x: shape.rect.x + shape.rect.w * best.nx, y: shape.rect.y + shape.rect.h * best.ny };
  let bestDist = Infinity;
  for (const p of ports) {
    const pt = { x: shape.rect.x + shape.rect.w * p.nx, y: shape.rect.y + shape.rect.h * p.ny };
    const d = Math.hypot(pt.x - worldPt.x, pt.y - worldPt.y);
    if (d < bestDist) {
      bestDist = d;
      best = p;
      bestPt = pt;
    }
  }
  return { port: best, point: bestPt, distance: bestDist };
}

function dirOffset(p: Point, dir: PortDirection, stub: number): Point {
  switch (dir) {
    case "Top":
      return { x: p.x, y: p.y - stub };
    case "Bottom":
      return { x: p.x, y: p.y + stub };
    case "Left":
      return { x: p.x - stub, y: p.y };
    case "Right":
      return { x: p.x + stub, y: p.y };
    default:
      return p;
  }
}

export function routeConnectorLocal(
  conn: Connector,
  page: Page,
  stencilMap: Map<string, StencilDef>
): Point[] {
  const fromShape = page.shapes.find((s) => s.id === conn.from.shape_id);
  const toShape = page.shapes.find((s) => s.id === conn.to.shape_id);
  if (!fromShape || !toShape) return [];

  const fromSt = fromShape.stencil_id ? stencilMap.get(fromShape.stencil_id) : undefined;
  const toSt = toShape.stencil_id ? stencilMap.get(toShape.stencil_id) : undefined;

  const { point: p0, direction: d0 } = resolveEndpoint(fromShape, conn.from.port_id, fromSt);
  const { point: p1, direction: d1 } = resolveEndpoint(toShape, conn.to.port_id, toSt);

  if (conn.kind === "Straight") {
    return [p0, p1];
  }

  if (conn.kind === "Orthogonal") {
    const stub = 22;
    const s0 = dirOffset(p0, d0, stub);
    const s1 = dirOffset(p1, d1, stub);
    const horizontalFirst =
      d0 === "Left" ||
      d0 === "Right" ||
      (d0 === "Any" && Math.abs(p1.x - p0.x) >= Math.abs(p1.y - p0.y));
    if (horizontalFirst) {
      const midX = (s0.x + s1.x) * 0.5;
      return [p0, s0, { x: midX, y: s0.y }, { x: midX, y: s1.y }, s1, p1];
    }
    const midY = (s0.y + s1.y) * 0.5;
    return [p0, s0, { x: s0.x, y: midY }, { x: s1.x, y: midY }, s1, p1];
  }

  const dist = Math.max(30, Math.min(140, Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.35));
  const c0 = dirOffset(p0, d0, dist);
  const c1 = dirOffset(p1, d1, dist);
  const segs = 18;
  const pts: Point[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const u = 1 - t;
    pts.push({
      x: u * u * u * p0.x + 3 * u * u * t * c0.x + 3 * u * t * t * c1.x + t * t * t * p1.x,
      y: u * u * u * p0.y + 3 * u * u * t * c0.y + 3 * u * t * t * c1.y + t * t * t * p1.y,
    });
  }
  return pts;
}

export interface CableVisualStyle {
  color: [number, number, number, number];
  dashPattern: number[];
  strokeWidth: number;
  badgeEn: string;
  badgeFa: string;
  isWireless: boolean;
}

export interface CableTypeOption {
  value: CableType;
  labelEn: string;
  labelFa: string;
  groupEn: string;
  groupFa: string;
}

export const CABLE_TYPE_OPTIONS: CableTypeOption[] = [
  { value: "Auto", labelEn: "Auto (Smart Detect)", labelFa: "خودکار (تشخیص هوشمند)", groupEn: "Smart", groupFa: "هوشمند" },
  { value: "Cat5e", labelEn: "Ethernet Cat5e", labelFa: "اترنت Cat5e", groupEn: "Copper Ethernet", groupFa: "اترنت مسی" },
  { value: "Cat6", labelEn: "Ethernet Cat6", labelFa: "اترنت Cat6", groupEn: "Copper Ethernet", groupFa: "اترنت مسی" },
  { value: "Cat6a", labelEn: "Ethernet Cat6a (10G)", labelFa: "اترنت Cat6a (۱۰G)", groupEn: "Copper Ethernet", groupFa: "اترنت مسی" },
  { value: "Poe", labelEn: "Ethernet PoE / PoE+", labelFa: "اترنت PoE / PoE+", groupEn: "Copper Ethernet", groupFa: "اترنت مسی" },
  { value: "FiberSM", labelEn: "Fiber Single-Mode (OS2)", labelFa: "فیبر سینگل‌مود (SM)", groupEn: "Fiber Optic", groupFa: "فیبر نوری" },
  { value: "FiberMM", labelEn: "Fiber Multi-Mode (OM3/4)", labelFa: "فیبر مالتی‌مود (MM)", groupEn: "Fiber Optic", groupFa: "فیبر نوری" },
  { value: "Coaxial", labelEn: "Coaxial (BNC / RG59)", labelFa: "کواکسیال (BNC)", groupEn: "Direct & Power", groupFa: "مستقیم و برق" },
  { value: "Console", labelEn: "Console (RS-232 Rollover)", labelFa: "کنسول (RS-232)", groupEn: "Direct & Power", groupFa: "مستقیم و برق" },
  { value: "Usb", labelEn: "USB Data / Mgmt", labelFa: "کابل USB", groupEn: "Direct & Power", groupFa: "مستقیم و برق" },
  { value: "Power", labelEn: "Power (AC / DC)", labelFa: "کابل برق (AC/DC)", groupEn: "Direct & Power", groupFa: "مستقیم و برق" },
  { value: "WirelessWifi", labelEn: "Wireless Wi-Fi", labelFa: "بی‌سیم وای‌فای (Wi-Fi)", groupEn: "Wireless", groupFa: "بی‌سیم" },
  { value: "WirelessPtP", labelEn: "Wireless PtP / Radio", labelFa: "رادیویی نقطه‌به‌نقطه (PtP)", groupEn: "Wireless", groupFa: "بی‌سیم" },
];

export function cableVisualStyle(cableType: CableType): CableVisualStyle {
  switch (cableType) {
    case "Cat5e":
      return { color: [56, 189, 248, 255], dashPattern: [], strokeWidth: 2.0, badgeEn: "Cat5e", badgeFa: "کت۵e", isWireless: false };
    case "Cat6":
    case "Auto":
      return { color: [22, 139, 255, 255], dashPattern: [], strokeWidth: 2.2, badgeEn: "Cat6", badgeFa: "کت۶", isWireless: false };
    case "Cat6a":
      return { color: [37, 99, 235, 255], dashPattern: [], strokeWidth: 2.6, badgeEn: "Cat6a", badgeFa: "کت۶a", isWireless: false };
    case "Poe":
      return { color: [16, 185, 129, 255], dashPattern: [12, 3], strokeWidth: 2.4, badgeEn: "PoE", badgeFa: "PoE", isWireless: false };
    case "FiberSM":
      return { color: [250, 204, 21, 255], dashPattern: [], strokeWidth: 2.4, badgeEn: "SM Fiber", badgeFa: "فیبر SM", isWireless: false };
    case "FiberMM":
      return { color: [6, 182, 212, 255], dashPattern: [], strokeWidth: 2.4, badgeEn: "MM Fiber", badgeFa: "فیبر MM", isWireless: false };
    case "Coaxial":
      return { color: [249, 115, 22, 255], dashPattern: [8, 3, 2, 3], strokeWidth: 2.4, badgeEn: "Coax", badgeFa: "کواکسیال", isWireless: false };
    case "Console":
      return { color: [125, 211, 252, 255], dashPattern: [4, 4], strokeWidth: 1.8, badgeEn: "Console", badgeFa: "کنسول", isWireless: false };
    case "Usb":
      return { color: [168, 85, 247, 255], dashPattern: [6, 3], strokeWidth: 2.0, badgeEn: "USB", badgeFa: "USB", isWireless: false };
    case "Power":
      return { color: [239, 68, 68, 255], dashPattern: [10, 4], strokeWidth: 2.8, badgeEn: "Power", badgeFa: "برق", isWireless: false };
    case "WirelessWifi":
      return { color: [34, 211, 238, 255], dashPattern: [2.5, 4.5], strokeWidth: 2.0, badgeEn: "Wi-Fi", badgeFa: "وای‌فای", isWireless: true };
    case "WirelessPtP":
      return { color: [192, 132, 252, 255], dashPattern: [6, 4, 2, 4], strokeWidth: 2.2, badgeEn: "PtP RF", badgeFa: "رادیویی PtP", isWireless: true };
  }
}

export function cableTypeToLinkMedia(cableType: CableType): LinkMedia {
  switch (cableType) {
    case "FiberSM":
    case "FiberMM":
      return "Fiber";
    case "Console":
    case "Usb":
      return "Serial";
    case "Power":
      return "Power";
    case "WirelessWifi":
    case "WirelessPtP":
      return "Wireless";
    default:
      return "Utp";
  }
}

export function cableTypeFromLinkMedia(media: LinkMedia): CableType {
  switch (media) {
    case "Fiber":
      return "FiberSM";
    case "Serial":
      return "Console";
    case "Wireless":
      return "WirelessWifi";
    case "Vpn":
      return "WirelessPtP";
    case "Power":
      return "Power";
    default:
      return "Cat6";
  }
}

export function cableDefaultSpeed(cableType: CableType): string {
  switch (cableType) {
    case "Cat6a":
      return "10G";
    case "Poe":
      return "1G PoE";
    case "FiberSM":
      return "10G SM";
    case "FiberMM":
      return "10G MM";
    case "Coaxial":
      return "Coax";
    case "Console":
      return "9600 bps";
    case "Usb":
      return "USB 3.0";
    case "Power":
      return "AC/DC";
    case "WirelessWifi":
      return "Wi-Fi 6";
    case "WirelessPtP":
      return "PtP RF";
    default:
      return "1G";
  }
}

function inferDeviceRoleLocal(shape?: Shape): DeviceRole {
  if (!shape) return "Generic";
  if (shape.meta.device_role) return shape.meta.device_role;
  const st = shape.stencil_id ?? "";
  if (!st) return "Generic";
  if (st.startsWith("cam_")) return "Camera";
  if (st.includes("nvr") || st.includes("dvr") || st.includes("server") || st.includes("nas")) return "NvrServer";
  if (st.includes("poe") && st.includes("switch")) return "PoeSwitch";
  if (st.includes("switch") && st.includes("l3")) return "SwitchL3";
  if (st.includes("switch")) return "SwitchL2";
  if (st.includes("router") || st.includes("gateway")) return "Router";
  if (st.includes("firewall") || st.includes("ngfw")) return "Firewall";
  if (st.includes("ap_") || st.includes("wifi") || st.includes("wireless")) return "AccessPoint";
  if (st.includes("pc") || st.includes("laptop") || st.includes("phone") || st.includes("printer")) return "PcEndpoint";
  return "Generic";
}

function portTextMatches(portId: string, portLabel: string | undefined, keywords: string[]): boolean {
  const idL = portId.toLowerCase();
  const lblL = (portLabel ?? "").toLowerCase();
  return keywords.some((kw) => idL.includes(kw) || lblL.includes(kw));
}

function stencilMatches(stencilId: string | null | undefined, keywords: string[]): boolean {
  if (!stencilId) return false;
  const stL = stencilId.toLowerCase();
  return keywords.some((kw) => stL.includes(kw));
}

function isPoeConsumerLocal(shape: Shape | undefined, role: DeviceRole): boolean {
  if (role === "Camera" || role === "AccessPoint") return true;
  return stencilMatches(shape?.stencil_id, ["phone", "cam_", "ap_", "intercom", "reader", "access_ctrl", "poe"]);
}

/** Local TypeScript mirror of `nodera_core::detect_cable_type` for instant UI feedback & tests. */
export function detectCableTypeLocal(
  page: Page,
  fromShapeId: number,
  fromPortId: string,
  toShapeId: number,
  toPortId: string,
  stencilMap: Map<string, StencilDef>
): CableType {
  const fromShape = page.shapes.find((s) => s.id === fromShapeId);
  const toShape = page.shapes.find((s) => s.id === toShapeId);
  const fromSt = fromShape?.stencil_id ? stencilMap.get(fromShape.stencil_id) : undefined;
  const toSt = toShape?.stencil_id ? stencilMap.get(toShape.stencil_id) : undefined;
  const fromPort = fromSt?.ports.find((p) => p.id === fromPortId);
  const toPort = toSt?.ports.find((p) => p.id === toPortId);

  const fk = fromPort?.kind;
  const tk = toPort?.kind;
  const fl = fromPort?.label;
  const tl = toPort?.label;
  const fst = fromShape?.stencil_id;
  const tst = toShape?.stencil_id;
  const fromRole = inferDeviceRoleLocal(fromShape);
  const toRole = inferDeviceRoleLocal(toShape);

  // 1. Power
  if (
    fk === "Power" ||
    tk === "Power" ||
    portTextMatches(fromPortId, fl, ["pwr", "power", "ac_in", "dc_in", "psu"]) ||
    portTextMatches(toPortId, tl, ["pwr", "power", "ac_in", "dc_in", "psu"])
  ) {
    return "Power";
  }

  // 2. Console / Serial
  if (
    fk === "Serial" ||
    tk === "Serial" ||
    portTextMatches(fromPortId, fl, ["console", "rs232", "rs485", "serial", "tty"]) ||
    portTextMatches(toPortId, tl, ["console", "rs232", "rs485", "serial", "tty"]) ||
    fromPortId.toLowerCase() === "con" ||
    toPortId.toLowerCase() === "con"
  ) {
    return "Console";
  }

  // 3. USB
  if (portTextMatches(fromPortId, fl, ["usb"]) || portTextMatches(toPortId, tl, ["usb"])) {
    return "Usb";
  }

  // 4. Coaxial / BNC
  if (
    fk === "Bnc" ||
    tk === "Bnc" ||
    portTextMatches(fromPortId, fl, ["bnc", "coax", "rg59", "rg6"]) ||
    portTextMatches(toPortId, tl, ["bnc", "coax", "rg59", "rg6"])
  ) {
    return "Coaxial";
  }

  // 5. Wireless (Wi-Fi vs PtP)
  const isWirelessPort =
    fk === "Wireless" ||
    tk === "Wireless" ||
    portTextMatches(fromPortId, fl, ["wifi", "wi-fi", "wlan", "wireless", "radio", "rf", "ant", "ptp"]) ||
    portTextMatches(toPortId, tl, ["wifi", "wi-fi", "wlan", "wireless", "radio", "rf", "ant", "ptp"]);
  const isPtpHint =
    (fromRole === "AccessPoint" && toRole === "AccessPoint") ||
    portTextMatches(fromPortId, fl, ["ptp", "bridge", "radio", "dish"]) ||
    portTextMatches(toPortId, tl, ["ptp", "bridge", "radio", "dish"]) ||
    stencilMatches(fst, ["ptp", "bridge", "radio", "dish", "sector", "outdoor"]) ||
    stencilMatches(tst, ["ptp", "bridge", "radio", "dish", "sector", "outdoor"]);

  if (isWirelessPort) {
    return isPtpHint ? "WirelessPtP" : "WirelessWifi";
  }

  // 6. Fiber Optic (SM vs MM)
  const isFiberPort =
    fk === "Fiber" ||
    fk === "Sfp" ||
    tk === "Fiber" ||
    tk === "Sfp" ||
    portTextMatches(fromPortId, fl, ["sfp", "fiber", "gpon", "pon", "odf", "qsfp", "lc", "sc"]) ||
    portTextMatches(toPortId, tl, ["sfp", "fiber", "gpon", "pon", "odf", "qsfp", "lc", "sc"]);

  if (isFiberPort) {
    const explicitMm =
      portTextMatches(fromPortId, fl, ["mm", "om3", "om4", "multimode"]) ||
      portTextMatches(toPortId, tl, ["mm", "om3", "om4", "multimode"]) ||
      stencilMatches(fst, ["multimode", "om3", "om4"]) ||
      stencilMatches(tst, ["multimode", "om3", "om4"]);
    const explicitSm =
      fk === "Fiber" ||
      tk === "Fiber" ||
      portTextMatches(fromPortId, fl, ["sm", "os2", "gpon", "pon", "wan", "odf"]) ||
      portTextMatches(toPortId, tl, ["sm", "os2", "gpon", "pon", "wan", "odf"]) ||
      stencilMatches(fst, ["odf", "modem", "isp", "router", "firewall", "gpon"]) ||
      stencilMatches(tst, ["odf", "modem", "isp", "router", "firewall", "gpon"]);

    if (explicitMm && !explicitSm) return "FiberMM";
    if (explicitSm) return "FiberSM";
    const dcRoles: DeviceRole[] = ["SwitchL2", "SwitchL3", "PoeSwitch", "NvrServer"];
    if (dcRoles.includes(fromRole) && dcRoles.includes(toRole)) return "FiberMM";
    return "FiberSM";
  }

  // 7. Copper Ethernet — PoE
  const fromPoe = fk === "Rj45Poe" || portTextMatches(fromPortId, fl, ["poe"]);
  const toPoe = tk === "Rj45Poe" || portTextMatches(toPortId, tl, ["poe"]);
  if (
    (fromPoe && toPoe) ||
    (fromPoe && isPoeConsumerLocal(toShape, toRole)) ||
    (toPoe && isPoeConsumerLocal(fromShape, fromRole)) ||
    (fromRole === "PoeSwitch" && isPoeConsumerLocal(toShape, toRole)) ||
    (toRole === "PoeSwitch" && isPoeConsumerLocal(fromShape, fromRole))
  ) {
    return "Poe";
  }

  // 8. Copper Ethernet — Cat6a / Cat5e / Cat6
  if (
    portTextMatches(fromPortId, fl, ["10g", "2.5g", "5g", "multigig", "cat6a"]) ||
    portTextMatches(toPortId, tl, ["10g", "2.5g", "5g", "multigig", "cat6a"])
  ) {
    return "Cat6a";
  }
  if (
    portTextMatches(fromPortId, fl, ["100m", "cat5", "fast"]) ||
    portTextMatches(toPortId, tl, ["100m", "cat5", "fast"])
  ) {
    return "Cat5e";
  }
  if (
    fk === "Rj45" ||
    fk === "Rj45Poe" ||
    tk === "Rj45" ||
    tk === "Rj45Poe" ||
    portTextMatches(fromPortId, fl, ["eth", "gi", "lan", "wan", "rj45", "nic", "uplink"]) ||
    portTextMatches(toPortId, tl, ["eth", "gi", "lan", "wan", "rj45", "nic", "uplink"])
  ) {
    return "Cat6";
  }

  // 9. Shape-level fallback
  if (fromRole === "AccessPoint" && toRole === "AccessPoint") return "WirelessPtP";
  if (
    (fromRole === "AccessPoint" && toRole === "PcEndpoint") ||
    (toRole === "AccessPoint" && fromRole === "PcEndpoint")
  ) {
    return "WirelessWifi";
  }
  return "Cat6";
}

export function resolveEffectiveCableType(
  conn: Connector,
  page: Page,
  stencilMap: Map<string, StencilDef>
): CableType {
  if (conn.cable_type && conn.cable_type !== "Auto") {
    return conn.cable_type;
  }
  const fromShape = page.shapes.find((s) => s.id === conn.from.shape_id);
  const toShape = page.shapes.find((s) => s.id === conn.to.shape_id);
  if (fromShape?.stencil_id || toShape?.stencil_id) {
    return detectCableTypeLocal(
      page,
      conn.from.shape_id,
      conn.from.port_id,
      conn.to.shape_id,
      conn.to.port_id,
      stencilMap
    );
  }
  return cableTypeFromLinkMedia(conn.media);
}

export function mediaStyle(media: LinkMedia): { color: [number, number, number, number]; prefix: string } {
  switch (media) {
    case "Utp":
      return { color: [22, 139, 255, 255], prefix: "UTP" };
    case "Fiber":
      return { color: [250, 204, 21, 255], prefix: "Fiber" };
    case "Serial":
      return { color: [148, 163, 184, 255], prefix: "RS232" };
    case "Wireless":
      return { color: [0, 229, 229, 255], prefix: "RF" };
    case "Vpn":
      return { color: [139, 92, 246, 255], prefix: "VPN" };
    case "Power":
      return { color: [239, 68, 68, 255], prefix: "PWR" };
  }
}

export function formatConnectorLabel(
  conn: Connector,
  effectiveCable?: CableType,
  lang: "en" | "fa" = "en"
): string {
  const parts: string[] = [];
  if (conn.label.trim()) {
    parts.push(conn.label.trim());
  } else if (effectiveCable) {
    if (conn.show_cable_badge !== false) {
      const style = cableVisualStyle(effectiveCable);
      parts.push(lang === "fa" ? style.badgeFa : style.badgeEn);
    }
  } else if (conn.cable_type && conn.cable_type !== "Auto") {
    const style = cableVisualStyle(conn.cable_type);
    parts.push(lang === "fa" ? style.badgeFa : style.badgeEn);
  } else {
    parts.push(mediaStyle(conn.media).prefix);
  }
  if (conn.speed_label.trim()) parts.push(conn.speed_label.trim());
  if (conn.vlan.trim()) parts.push(`VLAN ${conn.vlan.trim()}`);
  if (conn.length_meters && conn.length_meters > 0) parts.push(`${Math.round(conn.length_meters)}m`);
  return parts.join(" • ");
}

export function isRackCabinet(shape: Shape): boolean {
  return Boolean(shape.stencil_id && shape.stencil_id.startsWith("rack_"));
}

export function snapUnitToRackLocal(
  rackRect: Rect,
  totalU: number,
  unitRect: Rect,
  unitU: number
): { rect: Rect; bottomU: number } {
  const total = Math.max(1, totalU);
  const heightU = Math.max(1, Math.min(total, unitU));
  const usableH = Math.max(24, rackRect.h - RACK_HEADER_PX - 12);
  const uH = usableH / total;
  const topY = rackRect.y + RACK_HEADER_PX;
  const relY = Math.max(0, unitRect.y - topY);
  const maxSlot = Math.max(0, total - heightU);
  const slotFromTop = Math.max(0, Math.min(maxSlot, Math.round(relY / uH)));
  const snappedY = topY + slotFromTop * uH;
  const snappedW = Math.max(60, rackRect.w - RACK_SIDE_RAIL_PX * 2);
  const snappedH = Math.max(10, heightU * uH - 1.5);
  const bottomU = Math.max(1, total - (slotFromTop + heightU - 1));
  return {
    rect: {
      x: rackRect.x + RACK_SIDE_RAIL_PX,
      y: snappedY,
      w: snappedW,
      h: snappedH,
    },
    bottomU,
  };
}

export function summarizeRackLocal(rackShape: Shape, allShapes: Shape[]): RackSummary {
  const total_u = Math.max(1, rackShape.meta.rack_u_height ?? 12);
  let used = 0;
  let total_watts = 0;
  for (const s of allShapes) {
    if (s.id === rackShape.id) continue;
    const cx = s.rect.x + s.rect.w * 0.5;
    const cy = s.rect.y + s.rect.h * 0.5;
    const inside =
      cx >= rackShape.rect.x &&
      cx <= rackShape.rect.x + rackShape.rect.w &&
      cy >= rackShape.rect.y &&
      cy <= rackShape.rect.y + rackShape.rect.h;
    if (inside && s.rect.h < rackShape.rect.h * 0.9) {
      used += s.meta.rack_u_height ?? 1;
      total_watts += s.meta.power_watts ?? 0;
    }
  }
  const used_u = Math.min(total_u, used);
  return {
    total_u,
    used_u,
    free_u: Math.max(0, total_u - used_u),
    total_watts,
  };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

export function alignShapes(
  shapes: Shape[],
  selectedIds: Set<number>,
  mode: "left" | "centerH" | "right" | "top" | "centerV" | "bottom"
): Shape[] {
  const targets = shapes.filter((s) => selectedIds.has(s.id));
  if (targets.length < 2) return shapes;
  const minX = Math.min(...targets.map((s) => s.rect.x));
  const maxX = Math.max(...targets.map((s) => s.rect.x + s.rect.w));
  const minY = Math.min(...targets.map((s) => s.rect.y));
  const maxY = Math.max(...targets.map((s) => s.rect.y + s.rect.h));
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;

  return shapes.map((s) => {
    if (!selectedIds.has(s.id)) return s;
    const r = { ...s.rect };
    if (mode === "left") r.x = minX;
    if (mode === "right") r.x = maxX - r.w;
    if (mode === "centerH") r.x = midX - r.w * 0.5;
    if (mode === "top") r.y = minY;
    if (mode === "bottom") r.y = maxY - r.h;
    if (mode === "centerV") r.y = midY - r.h * 0.5;
    return { ...s, rect: r };
  });
}

export function distributeShapes(
  shapes: Shape[],
  selectedIds: Set<number>,
  axis: "horizontal" | "vertical"
): Shape[] {
  const targets = shapes.filter((s) => selectedIds.has(s.id));
  if (targets.length < 3) return shapes;
  const sorted = [...targets].sort((a, b) =>
    axis === "horizontal" ? a.rect.x - b.rect.x : a.rect.y - b.rect.y
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const start = axis === "horizontal" ? first.rect.x : first.rect.y;
  const end = axis === "horizontal" ? last.rect.x : last.rect.y;
  const step = (end - start) / (sorted.length - 1);
  const posMap = new Map<number, number>();
  sorted.forEach((s, i) => posMap.set(s.id, start + step * i));

  return shapes.map((s) => {
    const p = posMap.get(s.id);
    if (p === undefined) return s;
    return {
      ...s,
      rect: axis === "horizontal" ? { ...s.rect, x: p } : { ...s.rect, y: p },
    };
  });
}

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function formatDisplayDigits(text: string, persian: boolean): string {
  if (!persian) return text;
  return text.replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function formatZoomPercent(zoom: number, persian: boolean): string {
  const pct = Math.round(clampZoom(zoom) * 100);
  return formatDisplayDigits(`${pct}%`, persian);
}

export function routePageConnectorsLocal(
  page: Page,
  stencilMap: Map<string, StencilDef>
): Map<number, Point[]> {
  const fromCounts = new Map<number, number>();
  const fromSeen = new Map<number, number>();
  for (const c of page.connectors) {
    fromCounts.set(c.from.shape_id, (fromCounts.get(c.from.shape_id) ?? 0) + 1);
  }
  const result = new Map<number, Point[]>();
  page.connectors.forEach((conn, idx) => {
    const rank = fromSeen.get(conn.from.shape_id) ?? 0;
    fromSeen.set(conn.from.shape_id, rank + 1);
    const total = fromCounts.get(conn.from.shape_id) ?? 1;
    const laneOffset = (rank - (total - 1) * 0.5) * 10 + ((idx % 3) - 1) * 2.5;
    const base = routeConnectorLocal(conn, page, stencilMap);
    if (conn.manual_points && conn.manual_points.length > 0 && base.length >= 2) {
      result.set(conn.id, [base[0], ...conn.manual_points, base[base.length - 1]]);
      return;
    }
    if (conn.kind === "Orthogonal" && base.length === 6) {
      // Apply parallel lane separation on mid-corridor so cables never merge into one thick line
      const horizontal = Math.abs(base[2].x - base[3].x) < 0.01;
      if (horizontal) {
        base[2] = { x: base[2].x + laneOffset, y: base[2].y };
        base[3] = { x: base[3].x + laneOffset, y: base[3].y };
      } else {
        base[2] = { x: base[2].x, y: base[2].y + laneOffset };
        base[3] = { x: base[3].x, y: base[3].y + laneOffset };
      }
    }
    result.set(conn.id, base);
  });
  return result;
}

export function findOrthogonalCrossings(routes: Map<number, Point[]>): Point[] {
  const hSegs: { id: number; y: number; x1: number; x2: number }[] = [];
  const vSegs: { id: number; x: number; y1: number; y2: number }[] = [];
  for (const [id, pts] of routes.entries()) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) > 8) {
        hSegs.push({ id, y: a.y, x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x) });
      } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) > 8) {
        vSegs.push({ id, x: a.x, y1: Math.min(a.y, b.y), y2: Math.max(a.y, b.y) });
      }
    }
  }
  const crossings: Point[] = [];
  for (const h of hSegs) {
    for (const v of vSegs) {
      if (h.id === v.id) continue;
      if (v.x > h.x1 + 5 && v.x < h.x2 - 5 && h.y > v.y1 + 5 && h.y < v.y2 - 5) {
        crossings.push({ x: v.x, y: h.y });
      }
    }
  }
  return crossings.slice(0, 80);
}

export const WIRELESS_BANDS = ["2.4 GHz", "5 GHz", "6 GHz", "Dual-Band", "5G/LTE"] as const;
export const WIRELESS_SECURITIES = ["WPA3", "WPA2", "Open"] as const;

export function getWirelessCoverageRadiusPx(shape: Shape): number | null {
  if (!shape.meta.show_coverage) return null;
  const meters = shape.meta.coverage_radius_meters ?? 20;
  return Math.max(40, Math.min(480, meters * 8));
}

export function isWirelessCapableShape(shape: Shape, stencil?: StencilDef): boolean {
  if (stencil?.category === "Wireless") return true;
  if (stencil?.ports.some((p) => p.kind === "Wireless")) return true;
  if (shape.meta.device_role === "AccessPoint") return true;
  return Boolean(
    shape.meta.ssid ||
      shape.meta.wireless_band ||
      shape.meta.wireless_channel ||
      shape.meta.wireless_security ||
      shape.meta.show_coverage
  );
}
