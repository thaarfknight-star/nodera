import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ALL_COMMAND_NAMES,
  AUTOCAD_ALIASES,
  arcFromThreePoints,
  entityLength,
  formatDimMeasurement,
  getEntityGripsLocal,
  linetypeDash,
  parseCadCoordinate,
  type BBox,
  type CadEntity,
  type CadLayer,
  type CadLinetype,
  type CadStateSummary,
  type CadUnits,
  type DimKind,
  type DimStyle,
  type DraftingTool,
  type EntityGeom,
  type GripPoint,
  type HatchPattern,
  type PaperSize,
  type Point2,
  type SnapMask,
  type SnapResult,
} from "../drafting/types";

export interface CadToNetworkPayload {
  name: string;
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  pixelsPerMeter: number;
}

export interface CadSwitchTopologyItem {
  id: number;
  name: string;
  isMainSwitch: boolean;
  parentSwitchId: number | null;
  parentSwitchName: string | null;
  connectedSwitches: { id: number; name: string; isMain: boolean; cableType: string }[];
  connectedCameras: { id: number; name: string; cableType: string }[];
  connectedOthers: { id: number; name: string; cableType: string }[];
  childSwitches: { id: number; name: string }[];
}

interface DraftingWorkspaceProps {
  lang: "fa" | "en";
  themeMode: "dark" | "light";
  onSendToNetwork?: (payload: CadToNetworkPayload) => void;
  onLayerAdded?: (layerName: string) => void;
  onLayerDeleted?: (layerName: string) => void;
  switchTopology?: CadSwitchTopologyItem[];
  onToggleMainSwitch?: (switchId: number, isMain: boolean) => void;
  onSetParentSwitch?: (switchId: number, parentSwitchId: number | null) => void;
}

interface Camera {
  cx: number;
  cy: number;
  ppu: number; // pixels per world unit
}

interface ActiveGrip {
  entityId: number;
  grip: GripPoint;
}

const DEFAULT_SNAP_MASK: SnapMask = {
  endpoint: true,
  midpoint: true,
  center: true,
  node: true,
  quadrant: true,
  intersection: true,
  perpendicular: true,
  nearest: false,
};

const DEFAULT_DIM_STYLE: DimStyle = {
  arrow_size: 0.25,
  text_height: 0.28,
  precision: 2,
  show_tolerance: false,
  tolerance_plus: 0.01,
  tolerance_minus: 0.01,
};

function rgbCss(rgb: [number, number, number]): string {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function rgbToHex(rgb: [number, number, number]): string {
  return (
    "#" +
    rgb
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
  );
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [230, 236, 245];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function entityColorCss(ent: CadEntity, layers: CadLayer[]): string {
  if (ent.color.kind === "rgb") {
    return `rgb(${ent.color.r}, ${ent.color.g}, ${ent.color.b})`;
  }
  const layer = layers.find((l) => l.name === ent.layer);
  return layer ? rgbCss(layer.color) : "#e6ecf5";
}

function entityLinetype(ent: CadEntity, layers: CadLayer[]): CadLinetype {
  if (ent.linetype) return ent.linetype;
  return layers.find((l) => l.name === ent.layer)?.linetype ?? "continuous";
}

function entityLineweightMm(ent: CadEntity, layers: CadLayer[]): number {
  if (ent.lineweight_mm != null) return ent.lineweight_mm;
  return layers.find((l) => l.name === ent.layer)?.lineweight_mm ?? 0.25;
}

function entityBBox(ent: CadEntity): BBox {
  const g = ent.geom;
  if (g.type === "line") {
    return {
      min_x: Math.min(g.start.x, g.end.x),
      min_y: Math.min(g.start.y, g.end.y),
      max_x: Math.max(g.start.x, g.end.x),
      max_y: Math.max(g.start.y, g.end.y),
    };
  }
  if (g.type === "circle" || g.type === "arc") {
    return {
      min_x: g.center.x - g.radius,
      min_y: g.center.y - g.radius,
      max_x: g.center.x + g.radius,
      max_y: g.center.y + g.radius,
    };
  }
  if (g.type === "polyline" && g.vertices.length > 0) {
    let min_x = Infinity;
    let min_y = Infinity;
    let max_x = -Infinity;
    let max_y = -Infinity;
    for (const v of g.vertices) {
      min_x = Math.min(min_x, v.x);
      min_y = Math.min(min_y, v.y);
      max_x = Math.max(max_x, v.x);
      max_y = Math.max(max_y, v.y);
    }
    return { min_x, min_y, max_x, max_y };
  }
  if (g.type === "dimension") {
    const xs = [g.p1.x, g.p2.x, g.line_pt.x];
    const ys = [g.p1.y, g.p2.y, g.line_pt.y];
    if (g.vertex) {
      xs.push(g.vertex.x);
      ys.push(g.vertex.y);
    }
    return {
      min_x: Math.min(...xs),
      min_y: Math.min(...ys),
      max_x: Math.max(...xs),
      max_y: Math.max(...ys),
    };
  }
  const p = g.type === "point" || g.type === "text" ? g.pos : { x: 0, y: 0 };
  return { min_x: p.x, min_y: p.y, max_x: p.x, max_y: p.y };
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  dirX: number,
  dirY: number,
  sizePx: number,
) {
  const len = Math.hypot(dirX, dirY) || 1;
  const ux = dirX / len;
  const uy = dirY / len;
  const px = -uy;
  const py = ux;
  const halfW = sizePx * 0.34;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX + ux * sizePx + px * halfW, tipY + uy * sizePx + py * halfW);
  ctx.lineTo(tipX + ux * sizePx - px * halfW, tipY + uy * sizePx - py * halfW);
  ctx.closePath();
  ctx.fill();
}

export const DraftingWorkspace: React.FC<DraftingWorkspaceProps> = ({ lang, themeMode, onSendToNetwork, onLayerAdded, onLayerDeleted, switchTopology = [], onToggleMainSwitch, onSetParentSwitch }) => {
  const isFa = lang === "fa";
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cliInputRef = useRef<HTMLInputElement | null>(null);

  const [camera, setCamera] = useState<Camera>({ cx: 0, cy: 0, ppu: 40 });
  const prevCameraRef = useRef<Camera[]>([]);
  const [canvasSize, setCanvasSize] = useState({ w: 1200, h: 720 });

  const [summary, setSummary] = useState<CadStateSummary | null>(null);
  const [entities, setEntities] = useState<CadEntity[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  const [leftDockOpen, setLeftDockOpen] = useState<boolean>(true);
  const [toolGroupsOpen, setToolGroupsOpen] = useState<{ draw: boolean; modify: boolean; annotate: boolean }>({
    draw: true,
    modify: true,
    annotate: true,
  });
  const [sidePanel, setSidePanel] = useState<"layers" | "properties" | "dimstyle" | "blocks" | "switches" | "none">(
    "layers",
  );
  const [viewMenuOpen, setViewMenuOpen] = useState<boolean>(false);
  const [cliExpanded, setCliExpanded] = useState<boolean>(false);
  const [acIndex, setAcIndex] = useState<number>(0);
  const [tool, setTool] = useState<DraftingTool>("select");
  const lastCommandRef = useRef<string>("LINE");

  // Drafting Precision Toggles (AutoCAD F-keys)
  const [osnapEnabled, setOsnapEnabled] = useState(true); // F3
  const [showGrid, setShowGrid] = useState(true); // F7
  const [ortho, setOrtho] = useState(false); // F8
  const [gridSnap, setGridSnap] = useState(false); // F9
  const [polar, setPolar] = useState(true); // F10
  const [dynamicInput, setDynamicInput] = useState(true); // F12
  const [showLineweight, setShowLineweight] = useState(true);
  const [crosshairFull, setCrosshairFull] = useState(true);

  // Interactive drawing / modify / dimension state
  const [draftPoints, setDraftPoints] = useState<Point2[]>([]);
  const [cursorScreen, setCursorScreen] = useState<Point2>({ x: 0, y: 0 });
  const [cursorWorld, setCursorWorld] = useState<Point2>({ x: 0, y: 0 });
  const [activeSnap, setActiveSnap] = useState<SnapResult | null>(null);
  const [boxSelect, setBoxSelect] = useState<{ start: Point2; end: Point2 } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  // Milestone 2: Grips, Selection Cycling, Modify Parameters, Last Dimension for Continue/Baseline
  const [activeGrip, setActiveGrip] = useState<ActiveGrip | null>(null);
  const [cyclingMenu, setCyclingMenu] = useState<{
    x: number;
    y: number;
    ids: number[];
  } | null>(null);
  const [pickedEntityA, setPickedEntityA] = useState<number | null>(null);
  const [offsetDist, setOffsetDist] = useState<number>(1.0);
  const [filletRadius, setFilletRadius] = useState<number>(0.5);
  const [chamferDist, setChamferDist] = useState<number>(0.5);
  const [stretchWindow, setStretchWindow] = useState<BBox | null>(null);
  const [lastDimBase, setLastDimBase] = useState<{
    p1: Point2;
    p2: Point2;
    linePt: Point2;
  } | null>(null);
  const [dimAssocId, setDimAssocId] = useState<number | null>(null);
  // Milestone 3: Block Palette, Hatch, Space Mode (Model vs Paper Space Layout1), DWG Guide
  const [activeBlockName, setActiveBlockName] = useState<string>("DOOR_90");
  const [blockScale, setBlockScale] = useState<number>(1.0);
  const [blockRotDeg, setBlockRotDeg] = useState<number>(0);
  const [hatchPattern, setHatchPattern] = useState<HatchPattern>("ansi31");
  const [spaceMode, setSpaceMode] = useState<"model" | "layout1">("model");
  const [cadViewPreset, setCadViewPreset] = useState<
    "top" | "bottom" | "front" | "back" | "left" | "right" | "sw_iso" | "se_iso" | "ne_iso" | "nw_iso"
  >("top");
  const [drawingScale, setDrawingScale] = useState<string>("1:100");
  const [trackingEnabled, setTrackingEnabled] = useState<boolean>(true);

  const [showDwgGuide, setShowDwgGuide] = useState<boolean>(false);
  const dxfInputRef = useRef<HTMLInputElement | null>(null);
  const nodcadInputRef = useRef<HTMLInputElement | null>(null);
  const underlayInputRef = useRef<HTMLInputElement | null>(null);
  const [darkCanvasOverride, setDarkCanvasOverride] = useState<boolean | null>(null);
  const isCanvasDark = darkCanvasOverride ?? (themeMode === "dark");
  const [underlay, setUnderlay] = useState<{
    name: string;
    img: HTMLImageElement;
    x: number;
    y: number;
    w: number;
    h: number;
    opacity: number;
  } | null>(null);

  // Command Line state
  const [cliText, setCliText] = useState("");
  const [cliLog, setCliLog] = useState<string[]>([
    isFa
      ? "حالت ترسیم فنی Nodera (فاز ۲ — ویرایش، Grips و اندازه‌گذاری) آماده است. L=خط، M=انتقال، O=آفست، TR=برش، F=فیلت، DIM=اندازه."
      : "Nodera Drafting Mode (M2: Modify, Grips & Dimensions) ready. L=Line, M=Move, O=Offset, TR=Trim, F=Fillet, DIM=Dim.",
  ]);
  const cliHistoryRef = useRef<string[]>([]);
  const cliHistoryIdxRef = useRef<number>(-1);

  const panDragRef = useRef<{
    active: boolean;
    startScreen: Point2;
    startCam: Camera;
  }>({ active: false, startScreen: { x: 0, y: 0 }, startCam: { cx: 0, cy: 0, ppu: 40 } });

  const pushLog = useCallback((msg: string) => {
    setCliLog((prev) => [...prev.slice(-40), msg]);
  }, []);

  const downloadTextFile = useCallback((filename: string, content: string, mime = "text/plain;charset=utf-8") => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, []);

  const handleExportDxf = useCallback(async () => {
    const dxf = await invoke<string>("cad_export_dxf");
    downloadTextFile("nodera-drawing-2013.dxf", dxf, "application/dxf");
    pushLog("DXFOUT: exported standard DXF 2013 (AC1027).");
  }, [downloadTextFile, pushLog]);

  const handleExportSvg = useCallback(async () => {
    const svg = await invoke<string>("cad_export_svg", {
      layoutName: spaceMode === "layout1" ? "Layout1" : null,
    });
    downloadTextFile("nodera-drawing.svg", svg, "image/svg+xml");
    pushLog("SVGOUT: exported vector SVG.");
  }, [downloadTextFile, pushLog, spaceMode]);

  const handlePrintPdf = useCallback(async () => {
    const svg = await invoke<string>("cad_export_svg", { layoutName: "Layout1" });
    const win = window.open("", "_blank");
    if (!win) {
      pushLog("PLOT: popup blocked — exported SVG instead.");
      downloadTextFile("nodera-sheet.svg", svg, "image/svg+xml");
      return;
    }
    win.document.write(
      `<!doctype html><html><head><title>Nodera Plot / PDF</title><style>@page{size:A3 landscape;margin:0}body{margin:0;display:flex;align-items:center;justify-content:center;background:#fff}svg{width:100vw;height:100vh}</style></head><body>${svg}<script>window.onload=()=>window.print();</script></body></html>`,
    );
    win.document.close();
    pushLog("PLOT: opened vector Print / Save as PDF sheet.");
  }, [downloadTextFile, pushLog]);

  const handleSendToNetwork = useCallback(async () => {
    if (!onSendToNetwork) return;
    const ext = await invoke<BBox | null>("cad_extents");
    // Export strictly geometric entities with transparent background (NO background, NO border, NO title, NO annotations)
    const cleanSvg = await invoke<string>("cad_export_clean_plan_svg");
    const units = summary?.units ?? "m";
    const unitToMeters: Record<CadUnits, number> = {
      mm: 0.001,
      cm: 0.01,
      m: 1.0,
      inch: 0.0254,
      ft: 0.3048,
    };
    const worldW = ext ? Math.max(0.5, ext.max_x - ext.min_x) : 20;
    const worldH = ext ? Math.max(0.5, ext.max_y - ext.min_y) : 14;
    const pad = Math.max(worldW, worldH) * 0.04;
    const realWidthMeters = Math.max(0.5, (worldW + pad * 2) * unitToMeters[units]);
    const widthPx = 1600;
    const heightPx = Math.max(360, Math.min(2200, Math.round((widthPx * (worldH + pad * 2)) / (worldW + pad * 2))));
    const pixelsPerMeter = widthPx / realWidthMeters;

    // Rasterize clean transparent SVG to crisp transparent PNG screenshot
    const svgBlob = new Blob([cleanSvg], { type: "image/svg+xml;charset=utf-8" });
    const blobUrl = URL.createObjectURL(svgBlob);
    let pngDataUrl = "";
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = (e) => reject(e);
        el.src = blobUrl;
      });
      const off = document.createElement("canvas");
      off.width = widthPx;
      off.height = heightPx;
      const ctx = off.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, widthPx, heightPx);
        ctx.drawImage(img, 0, 0, widthPx, heightPx);
        pngDataUrl = off.toDataURL("image/png");
      }
    } finally {
      URL.revokeObjectURL(blobUrl);
    }

    if (!pngDataUrl) {
      pngDataUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(cleanSvg);
    }

    onSendToNetwork({
      name: `CAD Floor Plan (${realWidthMeters.toFixed(1)}m)`,
      dataUrl: pngDataUrl,
      widthPx,
      heightPx,
      pixelsPerMeter,
    });
    pushLog(`SENDTONET: captured transparent PNG screenshot (${pixelsPerMeter.toFixed(1)} px/m, no background/border/annotations) into Map/Network layer.`);
  }, [onSendToNetwork, pushLog, summary?.units]);

  const handleSaveNodCad = useCallback(async () => {
    const json = await invoke<string>("cad_save_nodcad");
    downloadTextFile("drawing.nodcad", json, "application/json");
    pushLog("Saved native .nodcad drawing.");
  }, [downloadTextFile, pushLog]);



  // AutoCAD View orientation 2x2 basis [a, b, c, d] for orthographic & isometric drafting views
  const viewMatrix = useMemo((): [number, number, number, number] => {
    const c30 = 0.8660254;
    const s30 = 0.5;
    switch (cadViewPreset) {
      case "bottom":
        return [1, 0, 0, -1];
      case "back":
        return [-1, 0, 0, 1];
      case "left":
        return [0, -1, 1, 0];
      case "right":
        return [0, 1, -1, 0];
      case "sw_iso":
        return [c30, -c30, s30, s30];
      case "se_iso":
        return [c30, c30, -s30, s30];
      case "ne_iso":
        return [-c30, c30, -s30, -s30];
      case "nw_iso":
        return [-c30, -c30, s30, -s30];
      case "front":
      case "top":
      default:
        return [1, 0, 0, 1];
    }
  }, [cadViewPreset]);

  // Coordinate transforms (AutoCAD Y-up world space + active View projection!)
  const worldToScreen = useCallback(
    (p: Point2, cam: Camera = camera): Point2 => {
      const dx = p.x - cam.cx;
      const dy = p.y - cam.cy;
      const [a, b, c, d] = viewMatrix;
      const vx = a * dx + b * dy;
      const vy = c * dx + d * dy;
      return {
        x: canvasSize.w * 0.5 + vx * cam.ppu,
        y: canvasSize.h * 0.5 - vy * cam.ppu,
      };
    },
    [camera, canvasSize, viewMatrix],
  );

  const screenToWorld = useCallback(
    (s: Point2, cam: Camera = camera): Point2 => {
      const vx = (s.x - canvasSize.w * 0.5) / cam.ppu;
      const vy = -(s.y - canvasSize.h * 0.5) / cam.ppu;
      const [a, b, c, d] = viewMatrix;
      const det = a * d - b * c || 1;
      return {
        x: cam.cx + (d * vx - b * vy) / det,
        y: cam.cy + (-c * vx + a * vy) / det,
      };
    },
    [camera, canvasSize, viewMatrix],
  );

  // Sync state & visible viewport from Rust kernel
  const refreshFromKernel = useCallback(
    async (camOverride?: Camera) => {
      const cam = camOverride ?? camera;
      const halfW = (canvasSize.w * 0.5) / cam.ppu + 5;
      const halfH = (canvasSize.h * 0.5) / cam.ppu + 5;
      const view: BBox = {
        min_x: cam.cx - halfW,
        min_y: cam.cy - halfH,
        max_x: cam.cx + halfW,
        max_y: cam.cy + halfH,
      };
      try {
        const [sum, vis] = await Promise.all([
          invoke<CadStateSummary>("cad_get_state"),
          invoke<CadEntity[]>("cad_query_viewport", { minX: view.min_x, minY: view.min_y, maxX: view.max_x, maxY: view.max_y }),
        ]);
        setSummary(sum);
        setEntities(vis);
      } catch (err) {
        pushLog(`Kernel sync error: ${String(err)}`);
      }
    },
    [camera, canvasSize, pushLog],
  );

  useEffect(() => {
    void refreshFromKernel();
  }, [refreshFromKernel]);

  // ResizeObserver for crisp HiDPI Canvas2D
  useEffect(() => {
    const el = canvasRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
        setCanvasSize({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Apply Ortho / Polar / Grid Snap constraints relative to base point
  const constrainPoint = useCallback(
    (raw: Point2, base: Point2 | null): Point2 => {
      let pt = raw;
      if (gridSnap) {
        const step = camera.ppu > 80 ? 0.25 : camera.ppu > 20 ? 0.5 : 1.0;
        pt = {
          x: Math.round(pt.x / step) * step,
          y: Math.round(pt.y / step) * step,
        };
      }
      if (base) {
        const dx = pt.x - base.x;
        const dy = pt.y - base.y;
        const dist = Math.hypot(dx, dy);
        if (ortho) {
          if (Math.abs(dx) >= Math.abs(dy)) {
            pt = { x: pt.x, y: base.y };
          } else {
            pt = { x: base.x, y: pt.y };
          }
        } else if (polar && dist > 1e-6) {
          const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
          const snapDeg = Math.round(deg / 45) * 45;
          if (Math.abs(deg - snapDeg) <= 4.5) {
            const rad = (snapDeg * Math.PI) / 180;
            pt = { x: base.x + dist * Math.cos(rad), y: base.y + dist * Math.sin(rad) };
          }
        }
      }
      return pt;
    },
    [gridSnap, ortho, polar, camera.ppu],
  );

  // Zoom helpers
  const pushCamHistory = useCallback((cam: Camera) => {
    prevCameraRef.current = [...prevCameraRef.current.slice(-15), cam];
  }, []);

  const zoomExtents = useCallback(async () => {
    const ext = await invoke<BBox | null>("cad_extents");
    pushCamHistory(camera);
    if (!ext) {
      const next = { cx: 0, cy: 0, ppu: 40 };
      setCamera(next);
      await refreshFromKernel(next);
      return;
    }
    const w = Math.max(1e-3, ext.max_x - ext.min_x);
    const h = Math.max(1e-3, ext.max_y - ext.min_y);
    const ppu = Math.max(
      0.01,
      Math.min((canvasSize.w * 0.82) / w, (canvasSize.h * 0.82) / h, 5000),
    );
    const next: Camera = {
      cx: (ext.min_x + ext.max_x) * 0.5,
      cy: (ext.min_y + ext.max_y) * 0.5,
      ppu,
    };
    setCamera(next);
    await refreshFromKernel(next);
  }, [camera, canvasSize, pushCamHistory, refreshFromKernel]);

  const zoomPrevious = useCallback(async () => {
    const prev = prevCameraRef.current.pop();
    if (prev) {
      setCamera(prev);
      await refreshFromKernel(prev);
    }
  }, [refreshFromKernel]);

  const cancelTool = useCallback(() => {
    setDraftPoints([]);
    setBoxSelect(null);
    setActiveGrip(null);
    setCyclingMenu(null);
    setPickedEntityA(null);
    setStretchWindow(null);
    setDimAssocId(null);
    setTool("select");
  }, []);

  // Commit entity to Rust kernel
  const commitGeom = useCallback(
    async (geom: EntityGeom, layerOverride?: string) => {
      try {
        const ent = await invoke<CadEntity>("cad_add_entity", {
          geom,
          layer: layerOverride ?? null,
        });
        await refreshFromKernel();
        return ent;
      } catch (err) {
        pushLog(`Error: ${String(err)}`);
        return null;
      }
    },
    [refreshFromKernel, pushLog],
  );

  // Pick single entity (returns top hit or opens Selection Cycling if multiple overlap)
  const pickEntityAt = useCallback(
    async (worldPt: Point2, screenPt?: Point2, allowCycling = false): Promise<number | null> => {
      const tol = 10 / camera.ppu;
      const cands = await invoke<number[]>("cad_pick_candidates", {
        pt: worldPt,
        tolerance: tol,
      });
      if (cands.length === 0) return null;
      if (allowCycling && cands.length > 1 && screenPt) {
        setCyclingMenu({ x: screenPt.x, y: screenPt.y, ids: cands.slice(0, 8) });
        return null;
      }
      return cands[0];
    },
    [camera.ppu],
  );

  // Handle a world-space point click/input for Draw, Modify, Grips, and Dimensions
  const handleWorldPoint = useCallback(
    async (pt: Point2, screenPt?: Point2) => {
      // 0. Active hot-grip drag commit
      if (activeGrip) {
        try {
          await invoke("cad_move_grip", {
            id: activeGrip.entityId,
            gripIndex: activeGrip.grip.index,
            newPos: pt,
          });
          pushLog(`GRIP: moved handle #${activeGrip.grip.index} on #${activeGrip.entityId}.`);
          setActiveGrip(null);
          await refreshFromKernel();
        } catch (err) {
          pushLog(`GRIP error: ${String(err)}`);
        }
        return;
      }

      // 1. Draw Primitives
      if (tool === "point") {
        await commitGeom({ type: "point", pos: pt });
        pushLog(`POINT (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`);
        return;
      }
      if (tool === "xline_h") {
        await commitGeom({
          type: "line",
          start: { x: pt.x - 200, y: pt.y },
          end: { x: pt.x + 200, y: pt.y },
        });
        pushLog(`XLINE (H): placed horizontal datum/construction line at Y=${pt.y.toFixed(3)}.`);
        return;
      }
      if (tool === "xline_v") {
        await commitGeom({
          type: "line",
          start: { x: pt.x, y: pt.y - 200 },
          end: { x: pt.x, y: pt.y + 200 },
        });
        pushLog(`XLINE (V): placed vertical datum/construction line at X=${pt.x.toFixed(3)}.`);
        return;
      }
      if (tool === "level_datum") {
        const elevStr = pt.y >= 0 ? `+${pt.y.toFixed(2)}` : pt.y.toFixed(2);
        const unitLbl = summary?.units ?? "m";
        const sz = 0.45;
        // Horizontal datum line + classic AutoCAD architectural elevation triangle + elevation text
        await commitGeom({
          type: "line",
          start: { x: pt.x - sz * 2.2, y: pt.y },
          end: { x: pt.x + sz * 3.4, y: pt.y },
        }, "Dimensions");
        await commitGeom({
          type: "polyline",
          closed: true,
          width: 0,
          vertices: [
            { x: pt.x, y: pt.y, bulge: 0 },
            { x: pt.x - sz * 0.7, y: pt.y + sz, bulge: 0 },
            { x: pt.x + sz * 0.7, y: pt.y + sz, bulge: 0 },
          ],
        }, "Dimensions");
        await commitGeom({
          type: "text",
          pos: { x: pt.x + sz * 0.9, y: pt.y + sz * 0.25 },
          text: `${elevStr} ${unitLbl}`,
          height: 0.34,
          rotation: 0,
        }, "Dimensions");
        pushLog(`LEVEL: placed AutoCAD elevation datum mark (${elevStr} ${unitLbl}).`);
        return;
      }
      if (tool === "line") {
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          const prev = draftPoints[draftPoints.length - 1];
          await commitGeom({ type: "line", start: prev, end: pt });
          setDraftPoints([pt]);
        }
        return;
      }
      if (tool === "polyline") {
        setDraftPoints((prev) => [...prev, pt]);
        return;
      }
      if (tool === "circle") {
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          const c = draftPoints[0];
          const r = Math.hypot(pt.x - c.x, pt.y - c.y);
          if (r > 1e-6) {
            await commitGeom({ type: "circle", center: c, radius: r });
          }
          setDraftPoints([]);
        }
        return;
      }
      if (tool === "rectangle") {
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          const a = draftPoints[0];
          await commitGeom({
            type: "polyline",
            closed: true,
            width: 0,
            vertices: [
              { x: a.x, y: a.y, bulge: 0 },
              { x: pt.x, y: a.y, bulge: 0 },
              { x: pt.x, y: pt.y, bulge: 0 },
              { x: a.x, y: pt.y, bulge: 0 },
            ],
          });
          setDraftPoints([]);
        }
        return;
      }
      if (tool === "arc") {
        if (draftPoints.length < 2) {
          setDraftPoints((prev) => [...prev, pt]);
        } else {
          const arc = arcFromThreePoints(draftPoints[0], draftPoints[1], pt);
          if (arc) {
            await commitGeom({ type: "arc", ...arc });
          } else {
            pushLog("ARC: points are collinear.");
          }
          setDraftPoints([]);
        }
        return;
      }

      // 2. Milestone 2 Modify Commands
      const selArr = Array.from(selectedIds);
      if (tool === "move" || tool === "copy") {
        if (selArr.length === 0) {
          const id = await pickEntityAt(pt, screenPt, false);
          if (id != null) {
            setSelectedIds(new Set([id]));
            pushLog(`${tool.toUpperCase()}: selected #${id}. Specify base point.`);
          }
          return;
        }
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          const dx = pt.x - draftPoints[0].x;
          const dy = pt.y - draftPoints[0].y;
          if (tool === "move") {
            await invoke("cad_move", { ids: selArr, dx, dy });
            pushLog(`MOVE: ${selArr.length} object(s) by (${dx.toFixed(2)}, ${dy.toFixed(2)}).`);
            cancelTool();
          } else {
            await invoke("cad_copy", { ids: selArr, dx, dy });
            pushLog(`COPY: copied ${selArr.length} object(s) by (${dx.toFixed(2)}, ${dy.toFixed(2)}).`);
            // Stay in COPY mode for multiple copies like AutoCAD!
          }
          await refreshFromKernel();
        }
        return;
      }

      if (tool === "rotate") {
        if (selArr.length === 0) {
          const id = await pickEntityAt(pt);
          if (id != null) setSelectedIds(new Set([id]));
          return;
        }
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          const c = draftPoints[0];
          const ang = Math.atan2(pt.y - c.y, pt.x - c.x);
          await invoke("cad_rotate", { ids: selArr, center: c, angleRad: ang });
          pushLog(`ROTATE: rotated ${selArr.length} object(s) by ${((ang * 180) / Math.PI).toFixed(1)}°.`);
          cancelTool();
          await refreshFromKernel();
        }
        return;
      }

      if (tool === "scale") {
        if (selArr.length === 0) {
          const id = await pickEntityAt(pt);
          if (id != null) setSelectedIds(new Set([id]));
          return;
        }
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          const base = draftPoints[0];
          const factor = Math.max(0.05, Math.hypot(pt.x - base.x, pt.y - base.y));
          await invoke("cad_scale", { ids: selArr, base, factor });
          pushLog(`SCALE: scaled ${selArr.length} object(s) by ${factor.toFixed(2)}x.`);
          cancelTool();
          await refreshFromKernel();
        }
        return;
      }

      if (tool === "mirror") {
        if (selArr.length === 0) {
          const id = await pickEntityAt(pt);
          if (id != null) setSelectedIds(new Set([id]));
          return;
        }
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          await invoke("cad_mirror", {
            ids: selArr,
            axisA: draftPoints[0],
            axisB: pt,
            eraseSource: false,
          });
          pushLog(`MIRROR: mirrored ${selArr.length} object(s).`);
          cancelTool();
          await refreshFromKernel();
        }
        return;
      }

      if (tool === "offset") {
        if (pickedEntityA == null) {
          const id = await pickEntityAt(pt);
          if (id != null) {
            setPickedEntityA(id);
            pushLog(`OFFSET (${offsetDist}): object #${id} picked. Click side to offset.`);
          }
        } else {
          try {
            await invoke("cad_offset", {
              id: pickedEntityA,
              distance: offsetDist,
              sidePoint: pt,
            });
            pushLog(`OFFSET: created parallel copy at distance ${offsetDist}.`);
            setPickedEntityA(null);
            await refreshFromKernel();
          } catch (err) {
            pushLog(`OFFSET error: ${String(err)}`);
            setPickedEntityA(null);
          }
        }
        return;
      }

      if (tool === "trim") {
        const id = await pickEntityAt(pt);
        if (id != null) {
          try {
            await invoke("cad_trim", {
              targetId: id,
              pickPt: pt,
              cuttingIds: selArr.filter((x) => x !== id),
            });
            pushLog(`TRIM: trimmed #${id}.`);
            await refreshFromKernel();
          } catch (err) {
            pushLog(`TRIM: ${String(err)}`);
          }
        }
        return;
      }

      if (tool === "extend") {
        const id = await pickEntityAt(pt);
        if (id != null) {
          try {
            await invoke("cad_extend", {
              targetId: id,
              pickPt: pt,
              boundaryIds: selArr.filter((x) => x !== id),
            });
            pushLog(`EXTEND: extended #${id}.`);
            await refreshFromKernel();
          } catch (err) {
            pushLog(`EXTEND: ${String(err)}`);
          }
        }
        return;
      }

      if (tool === "fillet" || tool === "chamfer") {
        const id = await pickEntityAt(pt);
        if (id == null) return;
        if (pickedEntityA == null) {
          setPickedEntityA(id);
          pushLog(`${tool.toUpperCase()}: first line #${id} selected. Pick second line.`);
        } else {
          try {
            if (tool === "fillet") {
              await invoke("cad_fillet", { id1: pickedEntityA, id2: id, radius: filletRadius });
              pushLog(`FILLET (R=${filletRadius}): joined #${pickedEntityA} & #${id}.`);
            } else {
              await invoke("cad_chamfer", {
                id1: pickedEntityA,
                id2: id,
                dist1: chamferDist,
                dist2: chamferDist,
              });
              pushLog(`CHAMFER (D=${chamferDist}): beveled #${pickedEntityA} & #${id}.`);
            }
            setPickedEntityA(null);
            await refreshFromKernel();
          } catch (err) {
            pushLog(`${tool.toUpperCase()} error: ${String(err)}`);
            setPickedEntityA(null);
          }
        }
        return;
      }

      if (tool === "break") {
        if (pickedEntityA == null) {
          const id = await pickEntityAt(pt);
          if (id != null) {
            setPickedEntityA(id);
            setDraftPoints([pt]);
            pushLog(`BREAK: picked #${id} at first break point. Pick second break point.`);
          }
        } else {
          try {
            await invoke("cad_break", { id: pickedEntityA, p1: draftPoints[0], p2: pt });
            pushLog(`BREAK: split #${pickedEntityA}.`);
            setPickedEntityA(null);
            setDraftPoints([]);
            await refreshFromKernel();
          } catch (err) {
            pushLog(`BREAK error: ${String(err)}`);
            setPickedEntityA(null);
            setDraftPoints([]);
          }
        }
        return;
      }

      if (tool === "stretch") {
        if (!stretchWindow) {
          if (draftPoints.length === 0) {
            setDraftPoints([pt]);
          } else {
            const a = draftPoints[0];
            const w: BBox = {
              min_x: Math.min(a.x, pt.x),
              min_y: Math.min(a.y, pt.y),
              max_x: Math.max(a.x, pt.x),
              max_y: Math.max(a.y, pt.y),
            };
            setStretchWindow(w);
            setDraftPoints([]);
            pushLog("STRETCH: window defined. Pick base point.");
          }
        } else if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          const dx = pt.x - draftPoints[0].x;
          const dy = pt.y - draftPoints[0].y;
          const targetIds = selArr.length > 0 ? selArr : entities.map((e) => e.id);
          await invoke("cad_stretch", { ids: targetIds, window: stretchWindow, dx, dy });
          pushLog(`STRETCH: stretched by (${dx.toFixed(2)}, ${dy.toFixed(2)}).`);
          cancelTool();
          await refreshFromKernel();
        }
        return;
      }

      if (tool === "align") {
        if (selArr.length === 0) {
          const id = await pickEntityAt(pt);
          if (id != null) setSelectedIds(new Set([id]));
          return;
        }
        const next = [...draftPoints, pt];
        if (next.length < 4) {
          setDraftPoints(next);
        } else {
          try {
            await invoke("cad_align", {
              ids: selArr,
              src1: next[0],
              dst1: next[1],
              src2: next[2],
              dst2: next[3],
              scaleToFit: false,
            });
            pushLog(`ALIGN: aligned ${selArr.length} object(s).`);
            cancelTool();
            await refreshFromKernel();
          } catch (err) {
            pushLog(`ALIGN error: ${String(err)}`);
            cancelTool();
          }
        }
        return;
      }

      if (tool === "lengthen") {
        const id = await pickEntityAt(pt);
        if (id != null) {
          try {
            await invoke("cad_lengthen", { id, value: offsetDist, isTotal: false, pickPt: pt });
            pushLog(`LENGTHEN: adjusted #${id} by +${offsetDist}.`);
            await refreshFromKernel();
          } catch (err) {
            pushLog(`LENGTHEN error: ${String(err)}`);
          }
        }
        return;
      }

      if (tool === "divide") {
        const id = await pickEntityAt(pt);
        if (id != null) {
          const segs = Math.max(2, Math.round(offsetDist) || 4);
          try {
            await invoke("cad_divide", { id, segments: segs });
            pushLog(`DIVIDE: placed ${segs - 1} nodes on #${id}.`);
            cancelTool();
            await refreshFromKernel();
          } catch (err) {
            pushLog(`DIVIDE error: ${String(err)}`);
          }
        }
        return;
      }

      if (tool === "measure") {
        const id = await pickEntityAt(pt);
        if (id != null) {
          try {
            await invoke("cad_measure", { id, interval: Math.max(0.1, offsetDist) });
            pushLog(`MEASURE: placed nodes every ${offsetDist} on #${id}.`);
            cancelTool();
            await refreshFromKernel();
          } catch (err) {
            pushLog(`MEASURE error: ${String(err)}`);
          }
        }
        return;
      }

      if (tool === "match_props") {
        const id = await pickEntityAt(pt);
        if (id == null) return;
        if (pickedEntityA == null) {
          setPickedEntityA(id);
          pushLog(`MATCHPROP: source #${id} selected. Pick destination object(s).`);
        } else {
          await invoke("cad_match_props", { sourceId: pickedEntityA, targetIds: [id] });
          pushLog(`MATCHPROP: applied properties from #${pickedEntityA} to #${id}.`);
          await refreshFromKernel();
        }
        return;
      }

      if (tool === "array_polar") {
        if (selArr.length === 0) {
          const id = await pickEntityAt(pt);
          if (id != null) setSelectedIds(new Set([id]));
          return;
        }
        const count = Math.max(2, Math.round(offsetDist) || 6);
        await invoke("cad_array_polar", {
          ids: selArr,
          center: pt,
          count,
          totalAngleRad: Math.PI * 2,
          rotateItems: true,
        });
        pushLog(`ARRAYPOLAR: created ${count} items around (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)}).`);
        cancelTool();
        await refreshFromKernel();
        return;
      }

      if (tool === "array_path") {
        if (selArr.length === 0) return;
        const pathId = await pickEntityAt(pt);
        if (pathId != null) {
          const count = Math.max(2, Math.round(offsetDist) || 5);
          try {
            await invoke("cad_array_path", { ids: selArr, pathId, count });
            pushLog(`ARRAYPATH: distributed ${count} items along #${pathId}.`);
            cancelTool();
            await refreshFromKernel();
          } catch (err) {
            pushLog(`ARRAYPATH error: ${String(err)}`);
          }
        }
        return;
      }

      // 3. Milestone 2 Dimension Commands
      if (tool === "dim_linear" || tool === "dim_aligned") {
        const kind: DimKind = tool === "dim_linear" ? "linear" : "aligned";
        if (draftPoints.length === 0) {
          // Check if snapped to a line for associative dimension!
          if (activeSnap?.entity_id) {
            setDimAssocId(activeSnap.entity_id);
          }
          setDraftPoints([pt]);
        } else if (draftPoints.length === 1) {
          setDraftPoints([draftPoints[0], pt]);
        } else {
          const [p1, p2] = draftPoints;
          await commitGeom(
            {
              type: "dimension",
              dim_kind: kind,
              p1,
              p2,
              line_pt: pt,
              assoc_entity_ids: dimAssocId ? [dimAssocId] : [],
            },
            "Dimensions",
          );
          setLastDimBase({ p1, p2, linePt: pt });
          setDraftPoints([]);
          setDimAssocId(null);
          pushLog(`${kind.toUpperCase()} dimension placed.`);
        }
        return;
      }

      if (tool === "dim_continue" || tool === "dim_baseline") {
        if (!lastDimBase) {
          pushLog("Place a Linear/Aligned dimension first before Continue/Baseline.");
          cancelTool();
          return;
        }
        const p1 = tool === "dim_continue" ? lastDimBase.p2 : lastDimBase.p1;
        const linePt =
          tool === "dim_baseline"
            ? { x: lastDimBase.linePt.x, y: lastDimBase.linePt.y + 0.8 }
            : lastDimBase.linePt;
        await commitGeom(
          {
            type: "dimension",
            dim_kind: "linear",
            p1,
            p2: pt,
            line_pt: linePt,
          },
          "Dimensions",
        );
        setLastDimBase({ p1, p2: pt, linePt });
        pushLog(`${tool === "dim_continue" ? "DIMCONTINUE" : "DIMBASELINE"} placed.`);
        return;
      }

      if (tool === "dim_angular") {
        if (draftPoints.length < 3) {
          setDraftPoints((prev) => [...prev, pt]);
        } else {
          const [vertex, p1, p2] = draftPoints;
          await commitGeom(
            {
              type: "dimension",
              dim_kind: "angular",
              vertex,
              p1,
              p2,
              line_pt: pt,
            },
            "Dimensions",
          );
          setDraftPoints([]);
          pushLog("DIMANGULAR placed.");
        }
        return;
      }

      if (tool === "dim_radius" || tool === "dim_diameter" || tool === "dim_arclength") {
        const id = await pickEntityAt(pt);
        if (id == null) return;
        const ent = entities.find((e) => e.id === id);
        if (!ent || (ent.geom.type !== "circle" && ent.geom.type !== "arc")) {
          pushLog("Pick a Circle or Arc for Radius/Diameter/Arc Length dimension.");
          return;
        }
        const c = ent.geom.center;
        const r = ent.geom.radius;
        const ang = Math.atan2(pt.y - c.y, pt.x - c.x);
        const rim = { x: c.x + r * Math.cos(ang), y: c.y + r * Math.sin(ang) };
        const kind: DimKind =
          tool === "dim_radius"
            ? "radius"
            : tool === "dim_diameter"
              ? "diameter"
              : "arc_length";
        await commitGeom(
          {
            type: "dimension",
            dim_kind: kind,
            p1: c,
            p2: rim,
            line_pt: pt,
            assoc_entity_ids: [ent.id],
          },
          "Dimensions",
        );
        pushLog(`${kind.toUpperCase()} dimension attached to #${ent.id}.`);
        return;
      }

      if (tool === "dim_ordinate") {
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
        } else {
          await commitGeom(
            {
              type: "dimension",
              dim_kind: "ordinate",
              p1: draftPoints[0],
              p2: pt,
              line_pt: pt,
            },
            "Dimensions",
          );
          setDraftPoints([]);
          pushLog("DIMORDINATE placed.");
        }
        return;
      }

      // 4. Milestone 3: Hatch, Text/MText (Persian RTL), Block Insert
      if (tool === "hatch") {
        setDraftPoints((prev) => [...prev, pt]);
        return;
      }

      if (tool === "text" || tool === "mtext") {
        const txt = window.prompt(
          isFa ? "متن را وارد کنید (پشتیبانی کامل فارسی/RTL):" : "Enter text (Persian/RTL supported):",
          isFa ? "اتاق سرور" : "Room Label",
        );
        if (txt && txt.trim()) {
          const isRtl = /[\u0600-\u06FF]/.test(txt);
          if (tool === "text") {
            await commitGeom(
              { type: "text", pos: pt, text: txt.trim(), height: 0.4, rotation: 0 },
              "Text",
            );
          } else {
            await commitGeom(
              { type: "mtext", pos: pt, text: txt.trim(), height: 0.4, width: 4.5, rotation: 0, rtl: isRtl },
              "Text",
            );
          }
          pushLog(`${tool.toUpperCase()}: "${txt.trim()}" placed.`);
        }
        cancelTool();
        return;
      }

      if (tool === "insert_block") {
        try {
          await invoke("cad_insert_block", {
            blockName: activeBlockName,
            pos: pt,
            scale: blockScale,
            rotation: (blockRotDeg * Math.PI) / 180,
            attributeTag: null,
          });
          pushLog(`INSERT: placed block "${activeBlockName}" at (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)}).`);
          await refreshFromKernel();
        } catch (err) {
          pushLog(`INSERT error: ${String(err)}`);
        }
        return;
      }

      if (tool === "calibrate_underlay") {
        if (!underlay) {
          pushLog("Import an Image Underlay first before calibrating.");
          cancelTool();
          return;
        }
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
          pushLog("CALIBRATE: pick second reference point on the image underlay.");
        } else {
          const measured = Math.hypot(pt.x - draftPoints[0].x, pt.y - draftPoints[0].y);
          const raw = window.prompt(
            isFa
              ? `فاصله واقعی بین دو نقطه را به (${summary?.units ?? "m"}) وارد کنید:`
              : `Enter real-world distance between the two points (${summary?.units ?? "m"}):`,
            "5.0",
          );
          const realDist = Number(raw);
          if (measured > 1e-6 && Number.isFinite(realDist) && realDist > 0) {
            const factor = realDist / measured;
            setUnderlay((u) => (u ? { ...u, w: u.w * factor, h: u.h * factor } : null));
            pushLog(`CALIBRATE: scaled image underlay by ${factor.toFixed(3)}x to exact ${realDist} ${summary?.units ?? "m"}.`);
          }
          cancelTool();
        }
      }
    },
    [
      activeGrip,
      activeSnap,
      cancelTool,
      chamferDist,
      commitGeom,
      dimAssocId,
      draftPoints,
      entities,
      filletRadius,
      lastDimBase,
      offsetDist,
      pickEntityAt,
      pickedEntityA,
      pushLog,
      refreshFromKernel,
      selectedIds,
      activeBlockName,
      blockRotDeg,
      blockScale,
      isFa,
      stretchWindow,
      summary?.units,
      tool,
      underlay,
    ],
  );

  // Finish Polyline or Hatch on Enter/Right-Click
  const finishPolyline = useCallback(
    async (closed = false) => {
      if (tool === "polyline" && draftPoints.length >= 2) {
        await commitGeom({
          type: "polyline",
          closed,
          width: 0,
          vertices: draftPoints.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
        });
      } else if (tool === "hatch" && draftPoints.length >= 3) {
        await commitGeom({
          type: "hatch",
          boundary: draftPoints,
          pattern: hatchPattern,
          scale: 1.0,
          angle_deg: 45,
        });
        pushLog(`HATCH (${hatchPattern.toUpperCase()}): filled ${draftPoints.length}-point boundary.`);
      }
      setDraftPoints([]);
    },
    [tool, draftPoints, commitGeom, hatchPattern, pushLog],
  );

  // Execute AutoCAD command string
  const executeCommand = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        if ((tool === "polyline" && draftPoints.length >= 2) || (tool === "hatch" && draftPoints.length >= 3)) {
          await finishPolyline(false);
          return;
        }
        if (tool !== "select") {
          cancelTool();
          return;
        }
        if (lastCommandRef.current) {
          await executeCommand(lastCommandRef.current);
        }
        return;
      }

      cliHistoryRef.current = [...cliHistoryRef.current.slice(-60), trimmed];
      cliHistoryIdxRef.current = -1;

      const base = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
      let curAngle = base
        ? Math.atan2(cursorWorld.y - base.y, cursorWorld.x - base.x)
        : 0;
      if (base) {
        if (ortho) {
          curAngle = Math.round(curAngle / (Math.PI / 2)) * (Math.PI / 2);
        } else if (polar) {
          const step = Math.PI / 12; // 15 deg polar snap
          const snapped = Math.round(curAngle / step) * step;
          if (Math.abs(curAngle - snapped) < (5 * Math.PI) / 180) {
            curAngle = snapped;
          }
        }
      }

      // Numeric parameter entry for active Modify commands (Offset/Fillet/Chamfer/Scale/Rotate/Divide/Measure/Lengthen)
      const numVal = Number(trimmed);
      if (Number.isFinite(numVal)) {
        if (tool === "offset") {
          setOffsetDist(Math.abs(numVal));
          pushLog(`OFFSET distance set to ${Math.abs(numVal)}. Pick object to offset.`);
          return;
        }
        if (tool === "fillet") {
          setFilletRadius(Math.max(0, numVal));
          pushLog(`FILLET radius set to ${Math.max(0, numVal)}. Pick first line.`);
          return;
        }
        if (tool === "chamfer") {
          setChamferDist(Math.max(0, numVal));
          pushLog(`CHAMFER distance set to ${Math.max(0, numVal)}. Pick first line.`);
          return;
        }
        if (tool === "rotate" && draftPoints.length === 1 && selectedIds.size > 0) {
          await invoke("cad_rotate", {
            ids: Array.from(selectedIds),
            center: draftPoints[0],
            angleRad: (numVal * Math.PI) / 180,
          });
          pushLog(`ROTATE: rotated by ${numVal}°.`);
          cancelTool();
          await refreshFromKernel();
          return;
        }
        if (tool === "scale" && draftPoints.length === 1 && selectedIds.size > 0) {
          await invoke("cad_scale", {
            ids: Array.from(selectedIds),
            base: draftPoints[0],
            factor: numVal,
          });
          pushLog(`SCALE: scaled by ${numVal}x.`);
          cancelTool();
          await refreshFromKernel();
          return;
        }
        if (tool === "divide" || tool === "measure" || tool === "lengthen" || tool === "array_polar" || tool === "array_path") {
          setOffsetDist(numVal);
          pushLog(`${tool.toUpperCase()} value set to ${numVal}. Pick target object/point.`);
          return;
        }
      }

      // Check coordinate input & active-tool keywords when drawing or dragging a grip
      if (tool !== "select" || activeGrip) {
        const upKw = trimmed.toUpperCase();
        if (tool === "polyline" && (upKw === "C" || upKw === "CLOSE") && draftPoints.length >= 3) {
          await finishPolyline(true);
          pushLog("POLYLINE closed.");
          return;
        }
        if ((tool === "polyline" || tool === "hatch") && (upKw === "FINISH" || upKw === "DONE")) {
          await finishPolyline(false);
          return;
        }
        if ((tool === "polyline" || tool === "hatch" || tool === "line") && upKw === "U" && draftPoints.length > 0) {
          setDraftPoints((prev) => prev.slice(0, -1));
          pushLog("Undo last vertex.");
          return;
        }
        const parsed = parseCadCoordinate(trimmed, base, curAngle);
        if (parsed) {
          await handleWorldPoint(parsed);
          return;
        }
      }

      const parts = trimmed.split(/\s+/);
      const token = parts[0].toUpperCase();
      const canonical = AUTOCAD_ALIASES[token] ?? token;
      const arg1 = parts[1];
      const selArr = Array.from(selectedIds);

      switch (canonical) {
        case "LINE":
          lastCommandRef.current = "LINE";
          setDraftPoints([]);
          setTool("line");
          pushLog("LINE: Specify first point (or type x,y):");
          break;
        case "POLYLINE":
          lastCommandRef.current = "POLYLINE";
          setDraftPoints([]);
          setTool("polyline");
          pushLog("PLINE: Specify start point (type C to close, Enter to finish):");
          break;
        case "CIRCLE":
          lastCommandRef.current = "CIRCLE";
          setDraftPoints([]);
          setTool("circle");
          pushLog("CIRCLE: Specify center point:");
          break;
        case "ARC":
          lastCommandRef.current = "ARC";
          setDraftPoints([]);
          setTool("arc");
          pushLog("ARC: Specify start point (3-point arc):");
          break;
        case "RECTANGLE":
          lastCommandRef.current = "RECTANGLE";
          setDraftPoints([]);
          setTool("rectangle");
          pushLog("RECTANGLE: Specify first corner:");
          break;
        case "POINT":
          lastCommandRef.current = "POINT";
          setDraftPoints([]);
          setTool("point");
          pushLog("POINT: Specify point:");
          break;
        case "XLINE_H":
          lastCommandRef.current = "XLINE_H";
          setDraftPoints([]);
          setTool("xline_h");
          pushLog("XLINE (Horizontal): Click Y-level to place horizontal datum/construction line:");
          break;
        case "XLINE_V":
          lastCommandRef.current = "XLINE_V";
          setDraftPoints([]);
          setTool("xline_v");
          pushLog("XLINE (Vertical): Click X-position to place vertical datum/construction line:");
          break;
        case "LEVEL_DATUM":
          lastCommandRef.current = "LEVEL_DATUM";
          setDraftPoints([]);
          setTool("level_datum");
          pushLog("LEVEL: Click point to place architectural elevation datum symbol (±0.00):");
          break;
        case "ERASE":
          if (selArr.length > 0) {
            await invoke("cad_delete_entities", { ids: selArr });
            setSelectedIds(new Set());
            pushLog(`ERASE: deleted ${selArr.length} object(s).`);
            await refreshFromKernel();
          } else {
            setTool("erase");
            pushLog("ERASE: Click object to erase.");
          }
          break;
        // Milestone 2 Modify Commands
        case "MOVE":
          lastCommandRef.current = "MOVE";
          setDraftPoints([]);
          setTool("move");
          pushLog(selArr.length ? "MOVE: Specify base point:" : "MOVE: Select object, then base point:");
          break;
        case "COPY":
          lastCommandRef.current = "COPY";
          setDraftPoints([]);
          setTool("copy");
          pushLog(selArr.length ? "COPY: Specify base point:" : "COPY: Select object, then base point:");
          break;
        case "ROTATE":
          lastCommandRef.current = "ROTATE";
          setDraftPoints([]);
          setTool("rotate");
          pushLog("ROTATE: Specify base point (then click or type degrees):");
          break;
        case "SCALE":
          lastCommandRef.current = "SCALE";
          setDraftPoints([]);
          setTool("scale");
          pushLog("SCALE: Specify base point (then click or type scale factor):");
          break;
        case "MIRROR":
          lastCommandRef.current = "MIRROR";
          setDraftPoints([]);
          setTool("mirror");
          pushLog("MIRROR: Specify first point of mirror line:");
          break;
        case "OFFSET":
          lastCommandRef.current = "OFFSET";
          if (arg1 && Number.isFinite(Number(arg1))) setOffsetDist(Math.abs(Number(arg1)));
          setPickedEntityA(null);
          setTool("offset");
          pushLog(`OFFSET (dist=${offsetDist}): Pick object, then click side (or type distance).`);
          break;
        case "TRIM":
          lastCommandRef.current = "TRIM";
          setTool("trim");
          pushLog("TRIM: Click segment to trim against intersecting edges.");
          break;
        case "EXTEND":
          lastCommandRef.current = "EXTEND";
          setTool("extend");
          pushLog("EXTEND: Click near line endpoint to extend to boundary.");
          break;
        case "FILLET":
          lastCommandRef.current = "FILLET";
          if (arg1 && Number.isFinite(Number(arg1))) setFilletRadius(Math.max(0, Number(arg1)));
          setPickedEntityA(null);
          setTool("fillet");
          pushLog(`FILLET (R=${filletRadius}): Pick first line (or type new radius).`);
          break;
        case "CHAMFER":
          lastCommandRef.current = "CHAMFER";
          if (arg1 && Number.isFinite(Number(arg1))) setChamferDist(Math.max(0, Number(arg1)));
          setPickedEntityA(null);
          setTool("chamfer");
          pushLog(`CHAMFER (D=${chamferDist}): Pick first line (or type new distance).`);
          break;
        case "BREAK":
          lastCommandRef.current = "BREAK";
          setPickedEntityA(null);
          setDraftPoints([]);
          setTool("break");
          pushLog("BREAK: Click first break point on line, then second point.");
          break;
        case "JOIN":
          if (selArr.length < 2) {
            pushLog("JOIN: Select at least 2 touching lines/polylines first.");
          } else {
            try {
              const joined = await invoke<CadEntity>("cad_join", { ids: selArr });
              setSelectedIds(new Set([joined.id]));
              pushLog(`JOIN: combined ${selArr.length} objects into Polyline #${joined.id}.`);
              await refreshFromKernel();
            } catch (err) {
              pushLog(`JOIN error: ${String(err)}`);
            }
          }
          break;
        case "EXPLODE":
          if (selArr.length === 0) {
            pushLog("EXPLODE: Select polyline/rectangle first.");
          } else {
            const res = await invoke<CadEntity[]>("cad_explode", { ids: selArr });
            setSelectedIds(new Set(res.map((e) => e.id)));
            pushLog(`EXPLODE: exploded into ${res.length} segment(s).`);
            await refreshFromKernel();
          }
          break;
        case "STRETCH":
          lastCommandRef.current = "STRETCH";
          setStretchWindow(null);
          setDraftPoints([]);
          setTool("stretch");
          pushLog("STRETCH: Pick two corners of stretch window, then base & displacement.");
          break;
        case "ARRAY":
        case "ARRAYRECT": {
          if (selArr.length === 0) {
            pushLog("ARRAY: Select object(s) first. Usage: AR [rows] [cols] [rowGap] [colGap]");
            break;
          }
          const rows = Math.max(1, Number(parts[1]) || 2);
          const cols = Math.max(1, Number(parts[2]) || 3);
          const rowSpacing = Number(parts[3]) || 2.0;
          const colSpacing = Number(parts[4]) || 2.0;
          const created = await invoke<CadEntity[]>("cad_array_rect", {
            ids: selArr,
            rows,
            cols,
            rowSpacing,
            colSpacing,
          });
          pushLog(`ARRAYRECT: created ${created.length} copies (${rows}x${cols}).`);
          await refreshFromKernel();
          break;
        }
        case "ARRAYPOLAR":
          if (arg1 && Number.isFinite(Number(arg1))) setOffsetDist(Number(arg1));
          setTool("array_polar");
          pushLog("ARRAYPOLAR: Click center point of polar array (type count first if desired).");
          break;
        case "ARRAYPATH":
          if (arg1 && Number.isFinite(Number(arg1))) setOffsetDist(Number(arg1));
          setTool("array_path");
          pushLog("ARRAYPATH: Click path curve to distribute selected objects.");
          break;
        case "ALIGN":
          lastCommandRef.current = "ALIGN";
          setDraftPoints([]);
          setTool("align");
          pushLog("ALIGN: Pick Src1, Dst1, Src2, Dst2.");
          break;
        case "LENGTHEN":
          if (arg1 && Number.isFinite(Number(arg1))) setOffsetDist(Number(arg1));
          setTool("lengthen");
          pushLog(`LENGTHEN (delta=${offsetDist}): Click near line end to adjust.`);
          break;
        case "DIVIDE":
          setOffsetDist(arg1 && Number.isFinite(Number(arg1)) ? Number(arg1) : 4);
          setTool("divide");
          pushLog("DIVIDE: Click entity to divide into equal segments (type count to change).");
          break;
        case "MEASURE":
          if (arg1 && Number.isFinite(Number(arg1))) setOffsetDist(Number(arg1));
          setTool("measure");
          pushLog(`MEASURE (interval=${offsetDist}): Click entity to place nodes.`);
          break;
        case "MATCHPROP":
          setPickedEntityA(null);
          setTool("match_props");
          pushLog("MATCHPROP: Pick source object, then target object(s).");
          break;
        case "PEDIT": {
          if (selArr.length !== 1) {
            pushLog("PEDIT: Select 1 line/polyline first. Usage: PE [close|open|reverse|convert|width <w>]");
            break;
          }
          const sub = (parts[1] ?? "close").toLowerCase();
          const op =
            sub === "open"
              ? { op: "open" }
              : sub === "reverse"
                ? { op: "reverse" }
                : sub === "convert"
                  ? { op: "convert_line" }
                  : sub === "width"
                    ? { op: "width", width: Number(parts[2]) || 0.1 }
                    : { op: "close" };
          try {
            await invoke("cad_pedit", { id: selArr[0], op });
            pushLog(`PEDIT: applied '${sub}' to #${selArr[0]}.`);
            await refreshFromKernel();
          } catch (err) {
            pushLog(`PEDIT error: ${String(err)}`);
          }
          break;
        }
        case "QSELECT": {
          const layerArg = parts[1] && parts[1] !== "*" ? parts[1] : null;
          const kindArg = parts[2] ? parts[2].toLowerCase() : null;
          const matched = await invoke<number[]>("cad_quick_select", {
            layer: layerArg,
            geomKind: kindArg,
          });
          setSelectedIds(new Set(matched));
          pushLog(`QSELECT: selected ${matched.length} object(s).`);
          break;
        }
        // Milestone 2 Dimensions
        case "DIMLINEAR":
          lastCommandRef.current = "DIMLINEAR";
          setDraftPoints([]);
          setTool("dim_linear");
          pushLog("DIMLINEAR: Pick 1st extension origin, 2nd origin, then dimension line location.");
          break;
        case "DIMALIGNED":
          lastCommandRef.current = "DIMALIGNED";
          setDraftPoints([]);
          setTool("dim_aligned");
          pushLog("DIMALIGNED: Pick 1st origin, 2nd origin, then dimension line location.");
          break;
        case "DIMANGULAR":
          lastCommandRef.current = "DIMANGULAR";
          setDraftPoints([]);
          setTool("dim_angular");
          pushLog("DIMANGULAR: Pick vertex, 1st ray point, 2nd ray point, then arc position.");
          break;
        case "DIMRADIUS":
          setTool("dim_radius");
          pushLog("DIMRADIUS: Pick a Circle or Arc.");
          break;
        case "DIMDIAMETER":
          setTool("dim_diameter");
          pushLog("DIMDIAMETER: Pick a Circle or Arc.");
          break;
        case "DIMARC":
          setTool("dim_arclength");
          pushLog("DIMARC: Pick an Arc.");
          break;
        case "DIMORDINATE":
          setDraftPoints([]);
          setTool("dim_ordinate");
          pushLog("DIMORDINATE: Pick feature location, then leader endpoint.");
          break;
        case "DIMCONTINUE":
          setTool("dim_continue");
          pushLog("DIMCONTINUE: Pick next extension origin.");
          break;
        case "DIMBASELINE":
          setTool("dim_baseline");
          pushLog("DIMBASELINE: Pick next extension origin from baseline.");
          break;
        case "QDIM": {
          let added = 0;
          for (const id of selArr) {
            const e = entities.find((x) => x.id === id);
            if (e?.geom.type === "line") {
              const m = {
                x: (e.geom.start.x + e.geom.end.x) * 0.5,
                y: (e.geom.start.y + e.geom.end.y) * 0.5 + 0.8,
              };
              await commitGeom(
                {
                  type: "dimension",
                  dim_kind: "aligned",
                  p1: e.geom.start,
                  p2: e.geom.end,
                  line_pt: m,
                  assoc_entity_ids: [e.id],
                },
                "Dimensions",
              );
              added++;
            }
          }
          pushLog(`QDIM: placed ${added} quick associative dimension(s).`);
          break;
        }
        case "DIMSTYLE":
          setSidePanel("dimstyle");
          pushLog("DIMSTYLE: opened Dimension Style Manager.");
          break;
        // View & Document commands
        case "PAN":
          setTool("pan");
          pushLog("PAN: Drag canvas to pan (Esc to exit).");
          break;
        case "ZOOM":
        case "ZOOM_EXTENTS":
          await zoomExtents();
          pushLog("ZOOM Extents.");
          break;
        case "ZOOM_WINDOW":
          setTool("zoom_window");
          pushLog("ZOOM Window: Drag rectangle to zoom.");
          break;
        case "ZOOM_PREVIOUS":
          await zoomPrevious();
          pushLog("ZOOM Previous.");
          break;
        case "UNDO":
          if (await invoke<boolean>("cad_undo")) {
            pushLog("UNDO.");
            await refreshFromKernel();
          } else {
            pushLog("Nothing to undo.");
          }
          break;
        case "UNDO_MARK":
          await invoke("cad_undo_mark");
          pushLog("UNDO Mark placed.");
          break;
        case "REDO":
          if (await invoke<boolean>("cad_redo")) {
            pushLog("REDO.");
            await refreshFromKernel();
          } else {
            pushLog("Nothing to redo.");
          }
          break;
        case "LAYER":
          setSidePanel((p) => (p === "layers" ? "none" : "layers"));
          break;
        case "UNITS": {
          const u = (arg1 ?? "m").toLowerCase() as CadUnits;
          if (["mm", "cm", "m", "inch", "ft"].includes(u)) {
            await invoke("cad_set_units", { units: u });
            pushLog(`UNITS set to ${u}.`);
            await refreshFromKernel();
          } else {
            pushLog("Usage: UNITS mm | cm | m | inch | ft");
          }
          break;
        }
        // Milestone 3: Block, Insert, Hatch, Text, MText, Plot, DXF, SVG
        case "BLOCK": {
          if (selArr.length === 0) {
            pushLog("BLOCK: Select entities first. Usage: BLOCK <name>");
            break;
          }
          const bname = arg1 || `BLK_${(summary?.blocks.length ?? 0) + 1}`;
          try {
            await invoke("cad_define_block", {
              name: bname,
              basePoint: cursorWorld,
              entityIds: selArr,
            });
            setActiveBlockName(bname);
            setSidePanel("blocks");
            pushLog(`BLOCK: defined "${bname}" from ${selArr.length} entity(s).`);
            await refreshFromKernel();
          } catch (err) {
            pushLog(`BLOCK error: ${String(err)}`);
          }
          break;
        }
        case "INSERT":
          if (arg1) setActiveBlockName(arg1.toUpperCase());
          setSidePanel("blocks");
          setTool("insert_block");
          pushLog(`INSERT: click insertion point for block "${arg1 ? arg1.toUpperCase() : activeBlockName}".`);
          break;
        case "HATCH":
          if (arg1 && ["ansi31", "ansi32", "ansi37", "iso02", "solid", "grid"].includes(arg1.toLowerCase())) {
            setHatchPattern(arg1.toLowerCase() as HatchPattern);
          }
          setDraftPoints([]);
          setTool("hatch");
          pushLog(`HATCH (${hatchPattern}): pick 3+ boundary points, then press Enter/Right-Click.`);
          break;
        case "TEXT":
          setTool("text");
          pushLog("TEXT: click insertion point for single-line text.");
          break;
        case "MTEXT":
          setTool("mtext");
          pushLog("MTEXT: click insertion point for multiline RTL/Persian text.");
          break;
        case "PLOT":
          await handlePrintPdf();
          break;
        case "DXFOUT":
          await handleExportDxf();
          break;
        case "DXFIN":
          dxfInputRef.current?.click();
          break;
        case "SVGOUT":
          await handleExportSvg();
          break;
        case "IMAGEATTACH":
          underlayInputRef.current?.click();
          break;
        case "CALIBRATE":
          if (!underlay) {
            pushLog("CALIBRATE: import an image underlay first (IMAGEATTACH).");
          } else {
            setDraftPoints([]);
            setTool("calibrate_underlay");
            pushLog("CALIBRATE: pick 1st reference point on image underlay.");
          }
          break;
        case "SENDTONET":
          await handleSendToNetwork();
          break;
        case "CLEAR":
          await invoke("cad_clear_all");
          setSelectedIds(new Set());
          pushLog("Cleared all entities.");
          await refreshFromKernel();
          break;
        default:
          pushLog(`Unknown command: "${trimmed}" (try L, M, CO, RO, SC, MI, O, TR, EX, F, CHA, DIM)`);
      }
    },
    [
      activeGrip,
      cancelTool,
      chamferDist,
      commitGeom,
      cursorWorld,
      draftPoints,
      entities,
      filletRadius,
      finishPolyline,
      handleWorldPoint,
      offsetDist,
      pushLog,
      refreshFromKernel,
      selectedIds,
      tool,
      zoomExtents,
      zoomPrevious,
    ],
  );

  // Global AutoCAD F-key & keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const inInput =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement;

      if (e.key === "F3") {
        e.preventDefault();
        setOsnapEnabled((v) => !v);
        return;
      }
      if (e.key === "F7") {
        e.preventDefault();
        setShowGrid((v) => !v);
        return;
      }
      if (e.key === "F8") {
        e.preventDefault();
        setOrtho((v) => !v);
        return;
      }
      if (e.key === "F9") {
        e.preventDefault();
        setGridSnap((v) => !v);
        return;
      }
      if (e.key === "F10") {
        e.preventDefault();
        setPolar((v) => !v);
        return;
      }
      if (e.key === "F12") {
        e.preventDefault();
        setDynamicInput((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        cancelTool();
        setSelectedIds(new Set());
        return;
      }
      if (!inInput && (e.ctrlKey || e.metaKey) && (e.code === "KeyA" || e.key.toLowerCase() === "a")) {
        e.preventDefault();
        setSelectedIds(new Set(entities.map((ent) => ent.id)));
        pushLog(`Selected all (${entities.length} objects).`);
        return;
      }
      if (!inInput && (e.ctrlKey || e.metaKey) && (e.code === "KeyZ" || e.key.toLowerCase() === "z")) {
        e.preventDefault();
        void executeCommand(e.shiftKey ? "REDO" : "UNDO");
        return;
      }
      if (
        !inInput &&
        (e.ctrlKey || e.metaKey) &&
        (e.code === "KeyR" || e.code === "KeyY" || e.key.toLowerCase() === "r" || e.key.toLowerCase() === "y")
      ) {
        e.preventDefault();
        void executeCommand("REDO");
        return;
      }
      if (!inInput && (e.key === "Delete" || e.key === "Backspace") && selectedIds.size > 0) {
        e.preventDefault();
        void executeCommand("ERASE");
        return;
      }
      if (!inInput && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        void executeCommand("");
        return;
      }
      if (!inInput && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        cliInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelTool, entities, executeCommand, pushLog, selectedIds]);

  // Pointer handlers on Canvas2D
  const handlePointerMove = useCallback(
    async (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const s = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      setCursorScreen(s);

      if (panDragRef.current.active) {
        const dx = s.x - panDragRef.current.startScreen.x;
        const dy = s.y - panDragRef.current.startScreen.y;
        const next: Camera = {
          ...panDragRef.current.startCam,
          cx: panDragRef.current.startCam.cx - dx / panDragRef.current.startCam.ppu,
          cy: panDragRef.current.startCam.cy + dy / panDragRef.current.startCam.ppu,
        };
        setCamera(next);
        return;
      }

      const rawWorld = screenToWorld(s);
      if (boxSelect) {
        setBoxSelect({ ...boxSelect, end: rawWorld });
        setCursorWorld(rawWorld);
        return;
      }

      const base = activeGrip
        ? activeGrip.grip.point
        : draftPoints.length > 0
          ? draftPoints[draftPoints.length - 1]
          : null;
      let effective = constrainPoint(rawWorld, base);

      if (osnapEnabled && (tool !== "select" || activeGrip)) {
        try {
          const snapRadiusWorld = 14 / camera.ppu;
          const snap = await invoke<SnapResult | null>("cad_snap_point", {
            x: rawWorld.x,
            y: rawWorld.y,
            radius: snapRadiusWorld,
            fromX: base ? base.x : null,
            fromY: base ? base.y : null,
            mask: DEFAULT_SNAP_MASK,
          });
          setActiveSnap(snap);
          if (snap) effective = snap.point;
        } catch {
          setActiveSnap(null);
        }
      } else {
        setActiveSnap(null);
      }
      setCursorWorld(effective);
    },
    [activeGrip, boxSelect, camera.ppu, constrainPoint, draftPoints, osnapEnabled, screenToWorld, tool],
  );

  const handlePointerDown = useCallback(
    async (e: React.PointerEvent<HTMLCanvasElement>) => {
      setCtxMenu(null);
      setCyclingMenu(null);
      const rect = e.currentTarget.getBoundingClientRect();
      const s = { x: e.clientX - rect.left, y: e.clientY - rect.top };

      // Middle mouse button or Pan tool -> Pan
      if (e.button === 1 || (e.button === 0 && tool === "pan")) {
        e.preventDefault();
        panDragRef.current = { active: true, startScreen: s, startCam: camera };
        return;
      }

      // Right-click -> Finish Polyline or open AutoCAD Context Menu
      if (e.button === 2) {
        e.preventDefault();
        if ((tool === "polyline" && draftPoints.length >= 2) || (tool === "hatch" && draftPoints.length >= 3)) {
          await finishPolyline(false);
        } else if (tool !== "select" || activeGrip) {
          cancelTool();
        } else {
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }
        return;
      }

      if (e.button !== 0) return;
      const worldPt = activeSnap ? activeSnap.point : cursorWorld;

      if (tool === "zoom_window") {
        setBoxSelect({ start: worldPt, end: worldPt });
        return;
      }

      if (tool === "erase") {
        const hit = await pickEntityAt(worldPt);
        if (hit != null) {
          await invoke("cad_delete_entities", { ids: [hit] });
          await refreshFromKernel();
        }
        return;
      }

      if (tool === "select") {
        // If already dragging a hot grip, commit it!
        if (activeGrip) {
          await handleWorldPoint(worldPt, s);
          return;
        }
        // Check if user clicked a grip handle on any currently selected entity
        for (const id of selectedIds) {
          const ent = entities.find((x) => x.id === id);
          if (!ent) continue;
          for (const g of getEntityGripsLocal(ent)) {
            const gs = worldToScreen(g.point);
            if (Math.hypot(gs.x - s.x, gs.y - s.y) <= 8) {
              setActiveGrip({ entityId: ent.id, grip: g });
              pushLog(`GRIP: dragging ${g.kind} handle on #${ent.id} (click or type coords).`);
              return;
            }
          }
        }
        // Otherwise check direct pick (with Selection Cycling if overlapping!)
        const hit = await pickEntityAt(worldPt, { x: e.clientX, y: e.clientY }, true);
        if (hit != null) {
          setSelectedIds((prev) => {
            const next = new Set(e.shiftKey ? prev : []);
            if (next.has(hit)) next.delete(hit);
            else next.add(hit);
            return next;
          });
        } else if (!cyclingMenu) {
          setBoxSelect({ start: worldPt, end: worldPt });
        }
        return;
      }

      await handleWorldPoint(worldPt, s);
    },
    [
      activeGrip,
      activeSnap,
      camera,
      cancelTool,
      cursorWorld,
      cyclingMenu,
      draftPoints.length,
      entities,
      finishPolyline,
      handleWorldPoint,
      pickEntityAt,
      pushLog,
      refreshFromKernel,
      selectedIds,
      tool,
      worldToScreen,
    ],
  );

  const handlePointerUp = useCallback(async () => {
    if (panDragRef.current.active) {
      panDragRef.current.active = false;
      await refreshFromKernel();
      return;
    }
    if (boxSelect) {
      const { start, end } = boxSelect;
      setBoxSelect(null);
      const minX = Math.min(start.x, end.x);
      const maxX = Math.max(start.x, end.x);
      const minY = Math.min(start.y, end.y);
      const maxY = Math.max(start.y, end.y);
      if (tool === "zoom_window" && maxX - minX > 1e-4 && maxY - minY > 1e-4) {
        pushCamHistory(camera);
        const ppu = Math.max(
          0.01,
          Math.min(canvasSize.w / (maxX - minX), canvasSize.h / (maxY - minY), 5000),
        );
        const next: Camera = { cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5, ppu };
        setCamera(next);
        setTool("select");
        await refreshFromKernel(next);
        return;
      }
      // Window (left-to-right, blue) vs Crossing (right-to-left, green)
      const isCrossing = end.x < start.x;
      const picked = new Set<number>();
      for (const ent of entities) {
        const b = entityBBox(ent);
        const inside =
          b.min_x >= minX && b.max_x <= maxX && b.min_y >= minY && b.max_y <= maxY;
        const intersects =
          b.min_x <= maxX && b.max_x >= minX && b.min_y <= maxY && b.max_y >= minY;
        if (isCrossing ? intersects : inside) {
          picked.add(ent.id);
        }
      }
      setSelectedIds(picked);
    }
  }, [boxSelect, camera, canvasSize, entities, pushCamHistory, refreshFromKernel, tool]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const s = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const worldBefore = screenToWorld(s);
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const newPpu = Math.max(0.05, Math.min(10000, camera.ppu * factor));
      const next: Camera = {
        cx: worldBefore.x - (s.x - canvasSize.w * 0.5) / newPpu,
        cy: worldBefore.y + (s.y - canvasSize.h * 0.5) / newPpu,
        ppu: newPpu,
      };
      setCamera(next);
    },
    [camera.ppu, canvasSize, screenToWorld],
  );

  // Main 60 FPS Canvas2D Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(canvasSize.w * dpr);
    canvas.height = Math.floor(canvasSize.h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Model Space (matches Nodera Light/Dark theme) vs Paper Space Layout1
    ctx.fillStyle =
      spaceMode === "layout1"
        ? isCanvasDark
          ? "#1e293b"
          : "#cbd5e1"
        : isCanvasDark
          ? "#0b0e16"
          : "#f8fafc";
    ctx.fillRect(0, 0, canvasSize.w, canvasSize.h);

    // 1b. Calibrated Image Underlay (Milestone 4)
    if (underlay && spaceMode === "model") {
      const tl = worldToScreen({ x: underlay.x, y: underlay.y + underlay.h });
      const br = worldToScreen({ x: underlay.x + underlay.w, y: underlay.y });
      ctx.save();
      ctx.globalAlpha = underlay.opacity;
      ctx.drawImage(underlay.img, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.restore();
    }
    if (spaceMode === "layout1") {
      const m = 28;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(m, m, canvasSize.w - m * 2, canvasSize.h - m * 2);
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      ctx.strokeRect(m + 12, m + 12, canvasSize.w - (m + 12) * 2, canvasSize.h - (m + 12) * 2);
      const lay = summary?.layouts?.[0];
      const tbW = 280;
      const tbH = 62;
      const tbX = canvasSize.w - m - 12 - tbW;
      const tbY = canvasSize.h - m - 12 - tbH;
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(tbX, tbY, tbW, tbH);
      ctx.strokeRect(tbX, tbY, tbW, tbH);
      ctx.fillStyle = "#0f172a";
      ctx.font = '700 12px "Exo 2", "Vazirmatn", sans-serif';
      ctx.fillText(lay?.title_block.project ?? "Nodera CAD Project", tbX + 10, tbY + 20);
      ctx.font = '500 11px "Exo 2", "Vazirmatn", sans-serif';
      ctx.fillText(`${lay?.title_block.drawing ?? "Sheet 1"}  |  ${lay?.paper ?? "A3"}  ${lay?.title_block.scale_label ?? "1:100"}`, tbX + 10, tbY + 42);
    }

    // 2. Adaptive World Grid + Origin Axes
    if (showGrid) {
      const targetPx = 48;
      const rawStep = targetPx / camera.ppu;
      const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawStep))));
      const step =
        rawStep / pow10 < 2 ? pow10 : rawStep / pow10 < 5 ? pow10 * 2 : pow10 * 5;
      const tl = screenToWorld({ x: 0, y: 0 });
      const br = screenToWorld({ x: canvasSize.w, y: canvasSize.h });
      const startX = Math.floor(tl.x / step) * step;
      const endX = Math.ceil(br.x / step) * step;
      const startY = Math.floor(br.y / step) * step;
      const endY = Math.ceil(tl.y / step) * step;

      ctx.lineWidth = 1;
      for (let x = startX; x <= endX; x += step) {
        const sx = Math.round(worldToScreen({ x, y: 0 }).x) + 0.5;
        const isMajor = Math.abs(Math.round(x / step) % 5) === 0;
        ctx.strokeStyle = isCanvasDark ? (isMajor ? "rgba(148,163,184,0.14)" : "rgba(148,163,184,0.06)") : (isMajor ? "rgba(15,23,42,0.12)" : "rgba(15,23,42,0.05)");
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, canvasSize.h);
        ctx.stroke();
      }
      for (let y = startY; y <= endY; y += step) {
        const sy = Math.round(worldToScreen({ x: 0, y }).y) + 0.5;
        const isMajor = Math.abs(Math.round(y / step) % 5) === 0;
        ctx.strokeStyle = isCanvasDark ? (isMajor ? "rgba(148,163,184,0.14)" : "rgba(148,163,184,0.06)") : (isMajor ? "rgba(15,23,42,0.12)" : "rgba(15,23,42,0.05)");
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(canvasSize.w, sy);
        ctx.stroke();
      }
    }

    // UCS Origin Axes (Red X, Green Y)
    const orig = worldToScreen({ x: 0, y: 0 });
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(239, 68, 68, 0.45)";
    ctx.beginPath();
    ctx.moveTo(0, orig.y);
    ctx.lineTo(canvasSize.w, orig.y);
    ctx.stroke();
    ctx.strokeStyle = "rgba(34, 197, 94, 0.45)";
    ctx.beginPath();
    ctx.moveTo(orig.x, 0);
    ctx.lineTo(orig.x, canvasSize.h);
    ctx.stroke();

    // 3. Render Entities
    const layers = summary?.layers ?? [];
    const dimStyle = summary?.dim_style ?? DEFAULT_DIM_STYLE;
    const units = summary?.units ?? "m";

    for (const ent of entities) {
      const isSel = selectedIds.has(ent.id);
      let color = isSel ? "#168bff" : entityColorCss(ent, layers);
      if (!isSel && (!isCanvasDark || spaceMode === "layout1")) {
        const lay = layers.find((l) => l.name === ent.layer);
        if (lay && ent.color.kind === "by_layer") {
          const lum = 0.299 * lay.color[0] + 0.587 * lay.color[1] + 0.114 * lay.color[2];
          if (lum > 205) color = "#0f172a";
        }
      }
      const lt = entityLinetype(ent, layers);
      const lwMm = entityLineweightMm(ent, layers);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = showLineweight ? Math.max(1, lwMm * 5.2) : 1.3;
      ctx.setLineDash(isSel ? [6, 3] : linetypeDash(lt, ent.ltscale));

      const g = ent.geom;
      if (g.type === "line") {
        const a = worldToScreen(g.start);
        const b = worldToScreen(g.end);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (g.type === "polyline" && g.vertices.length >= 2) {
        if (g.width && g.width > 0) {
          ctx.lineWidth = Math.max(ctx.lineWidth, g.width * camera.ppu);
        }
        ctx.beginPath();
        const p0 = worldToScreen(g.vertices[0]);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < g.vertices.length; i++) {
          const p = worldToScreen(g.vertices[i]);
          ctx.lineTo(p.x, p.y);
        }
        if (g.closed) ctx.closePath();
        ctx.stroke();
      } else if (g.type === "circle") {
        const c = worldToScreen(g.center);
        ctx.beginPath();
        ctx.arc(c.x, c.y, Math.max(0.5, g.radius * camera.ppu), 0, Math.PI * 2);
        ctx.stroke();
      } else if (g.type === "arc") {
        const c = worldToScreen(g.center);
        ctx.beginPath();
        ctx.arc(c.x, c.y, Math.max(0.5, g.radius * camera.ppu), -g.start_angle, -g.end_angle, true);
        ctx.stroke();
      } else if (g.type === "point") {
        const p = worldToScreen(g.pos);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(p.x - 4, p.y - 4);
        ctx.lineTo(p.x + 4, p.y + 4);
        ctx.moveTo(p.x + 4, p.y - 4);
        ctx.lineTo(p.x - 4, p.y + 4);
        ctx.stroke();
      } else if (g.type === "text" || g.type === "mtext") {
        const p = worldToScreen(g.pos);
        const isRtl = g.type === "mtext" ? Boolean(g.rtl || /[\u0600-\u06FF]/.test(g.text)) : /[\u0600-\u06FF]/.test(g.text);
        const fontPx = Math.max(10, Math.min(48, g.height * camera.ppu));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(-(g.rotation ?? 0));
        ctx.direction = isRtl ? "rtl" : "ltr";
        ctx.textAlign = isRtl ? "right" : "left";
        ctx.font = `600 ${fontPx}px "Vazirmatn", "Exo 2", sans-serif`;
        const lines = g.text.split("\n");
        lines.forEach((ln, idx) => ctx.fillText(ln, 0, idx * fontPx * 1.25));
        ctx.restore();
      } else if (g.type === "hatch" && g.boundary.length >= 3) {
        const pts = g.boundary.map((pt) => worldToScreen(pt));
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.stroke();
        if (g.pattern === "solid") {
          ctx.globalAlpha = 0.28;
          ctx.fill();
        } else {
          ctx.clip();
          const minX = Math.min(...pts.map((q) => q.x));
          const maxX = Math.max(...pts.map((q) => q.x));
          const minY = Math.min(...pts.map((q) => q.y));
          const maxY = Math.max(...pts.map((q) => q.y));
          const step = Math.max(8, 12 * g.scale);
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = 1;
          ctx.setLineDash(g.pattern === "iso02" ? [8, 5] : []);
          const diag = maxX - minX + (maxY - minY);
          ctx.beginPath();
          for (let d = -diag; d <= diag; d += step) {
            ctx.moveTo(minX + d, maxY);
            ctx.lineTo(minX + d + (maxY - minY), minY);
            if (g.pattern === "ansi37" || g.pattern === "grid") {
              ctx.moveTo(minX + d, minY);
              ctx.lineTo(minX + d + (maxY - minY), maxY);
            }
          }
          ctx.stroke();
        }
        ctx.restore();
      } else if (g.type === "block_insert") {
        const blk = (summary?.blocks ?? []).find((b) => b.name === g.block_name);
        if (blk) {
          const rot = g.rotation ?? 0;
          const xform = (pt: Point2): Point2 => {
            const sx = pt.x * g.scale;
            const sy = pt.y * g.scale;
            const c = Math.cos(rot);
            const s = Math.sin(rot);
            return { x: g.pos.x + sx * c - sy * s, y: g.pos.y + sx * s + sy * c };
          };
          for (const child of blk.entities) {
            if (child.type === "line") {
              const a = worldToScreen(xform(child.start));
              const b = worldToScreen(xform(child.end));
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            } else if (child.type === "polyline" && child.vertices.length >= 2) {
              ctx.beginPath();
              const v0 = worldToScreen(xform(child.vertices[0]));
              ctx.moveTo(v0.x, v0.y);
              for (let i = 1; i < child.vertices.length; i++) {
                const vi = worldToScreen(xform(child.vertices[i]));
                ctx.lineTo(vi.x, vi.y);
              }
              if (child.closed) ctx.closePath();
              ctx.stroke();
            } else if (child.type === "circle") {
              const c = worldToScreen(xform(child.center));
              ctx.beginPath();
              ctx.arc(c.x, c.y, Math.max(1, child.radius * g.scale * camera.ppu), 0, Math.PI * 2);
              ctx.stroke();
            } else if (child.type === "arc") {
              const c = worldToScreen(xform(child.center));
              ctx.beginPath();
              ctx.arc(
                c.x,
                c.y,
                Math.max(1, child.radius * g.scale * camera.ppu),
                -(child.start_angle + rot),
                -(child.end_angle + rot),
                true,
              );
              ctx.stroke();
            }
          }
        }
      } else if (g.type === "dimension") {
        ctx.setLineDash([]);
        ctx.lineWidth = isSel ? 1.8 : 1.1;
        const label = formatDimMeasurement(g, dimStyle, units);
        const arrowPx = Math.max(6, Math.min(16, dimStyle.arrow_size * camera.ppu));
        const fontPx = Math.max(10, Math.min(18, dimStyle.text_height * camera.ppu));
        ctx.font = `600 ${fontPx}px "Exo 2", "Vazirmatn", sans-serif`;

        const s1 = worldToScreen(g.p1);
        const s2 = worldToScreen(g.p2);
        const sl = worldToScreen(g.line_pt);

        if (g.dim_kind === "linear") {
          const midX = (g.p1.x + g.p2.x) * 0.5;
          const midY = (g.p1.y + g.p2.y) * 0.5;
          const isVert = Math.abs(g.line_pt.x - midX) > Math.abs(g.line_pt.y - midY);
          const d1 = isVert ? { x: sl.x, y: s1.y } : { x: s1.x, y: sl.y };
          const d2 = isVert ? { x: sl.x, y: s2.y } : { x: s2.x, y: sl.y };
          // Extension lines
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(d1.x, d1.y);
          ctx.moveTo(s2.x, s2.y);
          ctx.lineTo(d2.x, d2.y);
          // Dimension line
          ctx.moveTo(d1.x, d1.y);
          ctx.lineTo(d2.x, d2.y);
          ctx.stroke();
          drawArrowhead(ctx, d1.x, d1.y, d2.x - d1.x, d2.y - d1.y, arrowPx);
          drawArrowhead(ctx, d2.x, d2.y, d1.x - d2.x, d1.y - d2.y, arrowPx);
          ctx.textAlign = "center";
          ctx.fillText(label, (d1.x + d2.x) * 0.5, (d1.y + d2.y) * 0.5 - 6);
          ctx.textAlign = "start";
        } else if (g.dim_kind === "aligned" || g.dim_kind === "arc_length") {
          const dx = s2.x - s1.x;
          const dy = s2.y - s1.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len;
          const ny = dx / len;
          const off = (sl.x - s1.x) * nx + (sl.y - s1.y) * ny;
          const d1 = { x: s1.x + nx * off, y: s1.y + ny * off };
          const d2 = { x: s2.x + nx * off, y: s2.y + ny * off };
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(d1.x, d1.y);
          ctx.moveTo(s2.x, s2.y);
          ctx.lineTo(d2.x, d2.y);
          ctx.moveTo(d1.x, d1.y);
          ctx.lineTo(d2.x, d2.y);
          ctx.stroke();
          drawArrowhead(ctx, d1.x, d1.y, d2.x - d1.x, d2.y - d1.y, arrowPx);
          drawArrowhead(ctx, d2.x, d2.y, d1.x - d2.x, d1.y - d2.y, arrowPx);
          ctx.textAlign = "center";
          ctx.fillText(label, (d1.x + d2.x) * 0.5, (d1.y + d2.y) * 0.5 - 6);
          ctx.textAlign = "start";
        } else if (g.dim_kind === "radius" || g.dim_kind === "diameter") {
          const opp =
            g.dim_kind === "diameter"
              ? { x: 2 * s1.x - s2.x, y: 2 * s1.y - s2.y }
              : s1;
          ctx.beginPath();
          ctx.moveTo(opp.x, opp.y);
          ctx.lineTo(s2.x, s2.y);
          ctx.lineTo(sl.x, sl.y);
          ctx.stroke();
          drawArrowhead(ctx, s2.x, s2.y, opp.x - s2.x, opp.y - s2.y, arrowPx);
          if (g.dim_kind === "diameter") {
            drawArrowhead(ctx, opp.x, opp.y, s2.x - opp.x, s2.y - opp.y, arrowPx);
          }
          ctx.fillText(label, sl.x + 4, sl.y - 4);
        } else if (g.dim_kind === "angular") {
          const sv = worldToScreen(g.vertex ?? { x: 0, y: 0 });
          const r = Math.max(16, Math.hypot(sl.x - sv.x, sl.y - sv.y));
          const a1 = Math.atan2(s1.y - sv.y, s1.x - sv.x);
          const a2 = Math.atan2(s2.y - sv.y, s2.x - sv.x);
          ctx.beginPath();
          ctx.moveTo(sv.x, sv.y);
          ctx.lineTo(s1.x, s1.y);
          ctx.moveTo(sv.x, sv.y);
          ctx.lineTo(s2.x, s2.y);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(sv.x, sv.y, r, a1, a2, false);
          ctx.stroke();
          ctx.fillText(label, sl.x + 6, sl.y - 6);
        } else if (g.dim_kind === "ordinate") {
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(sl.x, sl.y);
          ctx.stroke();
          ctx.fillText(label, sl.x + 5, sl.y - 4);
        }
      }
    }
    ctx.setLineDash([]);

    // 4. Render Interactive Grips on Selected Entities
    if (tool === "select" && selectedIds.size > 0 && selectedIds.size <= 25) {
      for (const id of selectedIds) {
        const ent = entities.find((x) => x.id === id);
        if (!ent) continue;
        for (const g of getEntityGripsLocal(ent)) {
          const gs = worldToScreen(g.point);
          const isHot = activeGrip?.entityId === ent.id && activeGrip.grip.index === g.index;
          ctx.fillStyle = isHot ? "#ef4444" : "#3b82f6";
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1;
          ctx.fillRect(gs.x - 4, gs.y - 4, 8, 8);
          ctx.strokeRect(gs.x - 4, gs.y - 4, 8, 8);
        }
      }
    }

    // 5. Rubber-band preview for Active Grip / Draw / Modify / Dimensions
    const curS = worldToScreen(cursorWorld);
    if (activeGrip) {
      const fromS = worldToScreen(activeGrip.grip.point);
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(fromS.x, fromS.y);
      ctx.lineTo(curS.x, curS.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (draftPoints.length > 0) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      if (
        tool === "line" ||
        tool === "move" ||
        tool === "copy" ||
        tool === "rotate" ||
        tool === "scale" ||
        tool === "mirror" ||
        tool === "break" ||
        tool === "dim_ordinate"
      ) {
        const p0 = worldToScreen(draftPoints[draftPoints.length - 1]);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(curS.x, curS.y);
        ctx.stroke();
      } else if (tool === "polyline" || tool === "hatch") {
        ctx.beginPath();
        const p0 = worldToScreen(draftPoints[0]);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < draftPoints.length; i++) {
          const pi = worldToScreen(draftPoints[i]);
          ctx.lineTo(pi.x, pi.y);
        }
        ctx.lineTo(curS.x, curS.y);
        ctx.stroke();
      } else if (tool === "circle") {
        const c = worldToScreen(draftPoints[0]);
        const rPx = Math.hypot(curS.x - c.x, curS.y - c.y);
        ctx.beginPath();
        ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
      } else if (tool === "rectangle" || (tool === "stretch" && !stretchWindow)) {
        const a = worldToScreen(draftPoints[0]);
        ctx.strokeRect(
          Math.min(a.x, curS.x),
          Math.min(a.y, curS.y),
          Math.abs(curS.x - a.x),
          Math.abs(curS.y - a.y),
        );
      } else if (tool === "arc") {
        const p0 = worldToScreen(draftPoints[0]);
        if (draftPoints.length === 1) {
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(curS.x, curS.y);
          ctx.stroke();
        } else {
          const arc = arcFromThreePoints(draftPoints[0], draftPoints[1], cursorWorld);
          if (arc) {
            const c = worldToScreen(arc.center);
            ctx.beginPath();
            ctx.arc(c.x, c.y, arc.radius * camera.ppu, -arc.start_angle, -arc.end_angle, true);
            ctx.stroke();
          }
        }
      } else if ((tool === "dim_linear" || tool === "dim_aligned") && draftPoints.length >= 1) {
        const s1 = worldToScreen(draftPoints[0]);
        const s2 = draftPoints.length >= 2 ? worldToScreen(draftPoints[1]) : curS;
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // 6. Window (Blue) / Crossing (Green) Selection Box
    if (boxSelect) {
      const a = worldToScreen(boxSelect.start);
      const b = worldToScreen(boxSelect.end);
      const isCrossing = boxSelect.end.x < boxSelect.start.x;
      ctx.fillStyle = isCrossing ? "rgba(34, 197, 94, 0.14)" : "rgba(56, 189, 248, 0.14)";
      ctx.strokeStyle = isCrossing ? "#22c55e" : "#38bdf8";
      ctx.lineWidth = 1.2;
      if (isCrossing) ctx.setLineDash([5, 4]);
      const rx = Math.min(a.x, b.x);
      const ry = Math.min(a.y, b.y);
      const rw = Math.abs(b.x - a.x);
      const rh = Math.abs(b.y - a.y);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
    }

    // 7. AutoCAD Geometric OSNAP Marker + Tooltip
    if (activeSnap) {
      const sp = worldToScreen(activeSnap.point);
      ctx.strokeStyle = "#22c55e";
      ctx.lineWidth = 2;
      const sz = 6;
      if (activeSnap.kind === "endpoint") {
        ctx.strokeRect(sp.x - sz, sp.y - sz, sz * 2, sz * 2);
      } else if (activeSnap.kind === "midpoint") {
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - sz - 1);
        ctx.lineTo(sp.x - sz, sp.y + sz);
        ctx.lineTo(sp.x + sz, sp.y + sz);
        ctx.closePath();
        ctx.stroke();
      } else if (activeSnap.kind === "center" || activeSnap.kind === "node") {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sz, 0, Math.PI * 2);
        ctx.stroke();
      } else if (activeSnap.kind === "quadrant") {
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - sz - 1);
        ctx.lineTo(sp.x + sz + 1, sp.y);
        ctx.lineTo(sp.x, sp.y + sz + 1);
        ctx.lineTo(sp.x - sz - 1, sp.y);
        ctx.closePath();
        ctx.stroke();
      } else if (activeSnap.kind === "intersection") {
        ctx.beginPath();
        ctx.moveTo(sp.x - sz, sp.y - sz);
        ctx.lineTo(sp.x + sz, sp.y + sz);
        ctx.moveTo(sp.x + sz, sp.y - sz);
        ctx.lineTo(sp.x - sz, sp.y + sz);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(sp.x - sz, sp.y + sz);
        ctx.lineTo(sp.x + sz, sp.y + sz);
        ctx.moveTo(sp.x - sz, sp.y + sz);
        ctx.lineTo(sp.x - sz, sp.y - sz);
        ctx.stroke();
      }
      ctx.font = '11px "Exo 2", sans-serif';
      const label = activeSnap.kind.toUpperCase();
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fillRect(sp.x + 10, sp.y - 22, tw + 10, 18);
      ctx.fillStyle = "#22c55e";
      ctx.fillText(label, sp.x + 15, sp.y - 9);
    }

    // 8. Full-Screen AutoCAD Crosshair + Pickbox
    const cx = cursorScreen.x;
    const cy = cursorScreen.y;
    ctx.strokeStyle = isCanvasDark ? "rgba(226, 232, 240, 0.55)" : "rgba(15, 23, 42, 0.45)";
    ctx.lineWidth = 1;
    const arm = crosshairFull ? Math.max(canvasSize.w, canvasSize.h) : 28;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();
    if (tool === "select" && !activeGrip) {
      ctx.strokeRect(cx - 5, cy - 5, 10, 10);
    }

    // 9. Dynamic Input HUD beside cursor (F12)
    if (dynamicInput) {
      const base = activeGrip
        ? activeGrip.grip.point
        : draftPoints.length > 0
          ? draftPoints[draftPoints.length - 1]
          : null;
      let hudText = `${cursorWorld.x.toFixed(2)}, ${cursorWorld.y.toFixed(2)}`;
      if (base) {
        const dist = Math.hypot(cursorWorld.x - base.x, cursorWorld.y - base.y);
        const deg = ((Math.atan2(cursorWorld.y - base.y, cursorWorld.x - base.x) * 180) / Math.PI + 360) % 360;
        hudText = `L: ${dist.toFixed(2)} ${units}  ∠ ${deg.toFixed(1)}°`;
      }
      ctx.font = '11.5px "Exo 2", monospace';
      const tw = ctx.measureText(hudText).width;
      ctx.fillStyle = isCanvasDark ? "rgba(11, 14, 22, 0.92)" : "rgba(255, 255, 255, 0.94)";
      ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
      ctx.lineWidth = 1;
      ctx.fillRect(cx + 14, cy + 14, tw + 14, 22);
      ctx.strokeRect(cx + 14, cy + 14, tw + 14, 22);
      ctx.fillStyle = isCanvasDark ? "#f1f5f9" : "#0b1220";
      ctx.fillText(hudText, cx + 21, cy + 29);
    }

    ctx.restore();
  }, [
    activeGrip,
    activeSnap,
    boxSelect,
    camera,
    canvasSize,
    crosshairFull,
    cursorScreen,
    cursorWorld,
    draftPoints,
    dynamicInput,
    entities,
    screenToWorld,
    selectedIds,
    showGrid,
    showLineweight,
    isCanvasDark,
    spaceMode,
    stretchWindow,
    underlay,
    summary,
    tool,
    worldToScreen,
  ]);

  // Selected entity for Properties panel
  const selectedEntity = useMemo(() => {
    if (selectedIds.size !== 1) return null;
    const id = Array.from(selectedIds)[0];
    return entities.find((e) => e.id === id) ?? null;
  }, [entities, selectedIds]);

  // Layer Manager actions
  const toggleLayerFlag = async (layer: CadLayer, field: "on" | "frozen" | "locked") => {
    await invoke("cad_upsert_layer", { layer: { ...layer, [field]: !layer[field] } });
    await refreshFromKernel();
  };

  const changeLayerColor = async (layer: CadLayer, hex: string) => {
    await invoke("cad_upsert_layer", { layer: { ...layer, color: hexToRgb(hex) } });
    await refreshFromKernel();
  };

  const addNewLayer = async () => {
    const idx = (summary?.layers.length ?? 0) + 1;
    const rawName = window.prompt(
      isFa ? "نام لایه جدید را وارد کنید:" : "Enter new layer name:",
      `Layer_${idx}`,
    );
    const name = rawName?.trim();
    if (!name) return;
    await invoke("cad_upsert_layer", {
      layer: {
        name,
        on: true,
        frozen: false,
        locked: false,
        color: [22, 139, 255],
        linetype: "continuous",
        lineweight_mm: 0.25,
        plot: true,
      },
    });
    onLayerAdded?.(name);
    pushLog(`LAYER: added "${name}" (synced with Diagram/Network).`);
    await refreshFromKernel();
  };

  const deleteLayer = async (name: string) => {
    try {
      await invoke("cad_delete_layer", { name });
      onLayerDeleted?.(name);
      pushLog(`LAYER: deleted "${name}" (synced with Diagram/Network).`);
      await refreshFromKernel();
    } catch (err) {
      pushLog(`LAYER delete error: ${String(err)}`);
    }
  };

  const updateDimStyle = async (patch: Partial<DimStyle>) => {
    const next: DimStyle = { ...(summary?.dim_style ?? DEFAULT_DIM_STYLE), ...patch };
    await invoke("cad_set_dim_style", { style: next });
    await refreshFromKernel();
  };

  const cliSuggestions = useMemo(() => {
    const q = cliText.trim().toUpperCase();
    if (!q || /[@,0-9.-]/.test(q[0])) return [];
    const exactPrefix = ALL_COMMAND_NAMES.filter((c) => c.startsWith(q));
    const aliasHit = AUTOCAD_ALIASES[q];
    const merged = aliasHit && !exactPrefix.includes(aliasHit) ? [aliasHit, ...exactPrefix] : exactPrefix;
    return merged.slice(0, 6);
  }, [cliText]);

  const onCliKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const cmd = cliText;
      setCliText("");
      setAcIndex(0);
      void executeCommand(cmd);
    } else if (e.key === "Tab") {
      e.preventDefault();
      if (cliSuggestions.length > 0) {
        const chosen = cliSuggestions[Math.min(acIndex, cliSuggestions.length - 1)];
        setCliText(chosen);
        setAcIndex(0);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (cliSuggestions.length > 0) {
        setAcIndex((prev) => (prev - 1 + cliSuggestions.length) % cliSuggestions.length);
        return;
      }
      const hist = cliHistoryRef.current;
      if (hist.length === 0) return;
      const nextIdx =
        cliHistoryIdxRef.current < 0
          ? hist.length - 1
          : Math.max(0, cliHistoryIdxRef.current - 1);
      cliHistoryIdxRef.current = nextIdx;
      setCliText(hist[nextIdx]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (cliSuggestions.length > 0) {
        setAcIndex((prev) => (prev + 1) % cliSuggestions.length);
        return;
      }
      const hist = cliHistoryRef.current;
      if (cliHistoryIdxRef.current < 0) return;
      const nextIdx = cliHistoryIdxRef.current + 1;
      if (nextIdx >= hist.length) {
        cliHistoryIdxRef.current = -1;
        setCliText("");
      } else {
        cliHistoryIdxRef.current = nextIdx;
        setCliText(hist[nextIdx]);
      }
    } else if (e.key === "Escape") {
      if (cliText) {
        setCliText("");
      } else {
        cancelTool();
      }
    }
  };

  const dimStyle = summary?.dim_style ?? DEFAULT_DIM_STYLE;
  const activeScaleLabel = summary?.layouts?.[0]?.title_block.scale_label ?? drawingScale;

  const handleScaleChange = async (val: string) => {
    setDrawingScale(val);
    const lay = summary?.layouts?.[0];
    if (lay) {
      const denom = Number(val.split(":")[1]) || 100;
      await invoke("cad_upsert_layout", {
        layout: {
          ...lay,
          viewports: lay.viewports.map((v) => ({ ...v, scale_denom: denom })),
          title_block: { ...lay.title_block, scale_label: val },
        },
      });
      await refreshFromKernel();
    }
    pushLog(`SCALE: set drawing scale to ${val}.`);
  };

  const drawTools: Array<{ id: DraftingTool; cmd: string; icon: string; fa: string; en: string; keyHint: string }> = [
    { id: "select", cmd: "__SELECT__", icon: "↖", fa: "انتخاب", en: "Select", keyHint: "Esc" },
    { id: "line", cmd: "LINE", icon: "╱", fa: "خط", en: "Line", keyHint: "L" },
    { id: "polyline", cmd: "POLYLINE", icon: "⌇", fa: "چندخطی", en: "Pline", keyHint: "PL" },
    { id: "circle", cmd: "CIRCLE", icon: "◯", fa: "دایره", en: "Circle", keyHint: "C" },
    { id: "arc", cmd: "ARC", icon: "⌒", fa: "کمان", en: "Arc", keyHint: "A" },
    { id: "rectangle", cmd: "RECTANGLE", icon: "▭", fa: "مستطیل", en: "Rect", keyHint: "REC" },
    { id: "xline_h", cmd: "XLINE_H", icon: "┄", fa: "تراز افقی", en: "Datum H", keyHint: "XLH" },
    { id: "xline_v", cmd: "XLINE_V", icon: "┆", fa: "تراز عمودی", en: "Datum V", keyHint: "XLV" },
    { id: "hatch", cmd: "HATCH", icon: "▤", fa: "هاشور", en: "Hatch", keyHint: "H" },
    { id: "insert_block", cmd: "__BLOCKS__", icon: "⬡", fa: "بلوک‌ها", en: "Blocks", keyHint: "I" },
  ];

  const modifyTools: Array<{ id?: DraftingTool; cmd: string; icon: string; fa: string; en: string; keyHint: string }> = [
    { id: "move", cmd: "MOVE", icon: "✥", fa: "انتقال", en: "Move", keyHint: "M" },
    { id: "copy", cmd: "COPY", icon: "❐", fa: "کپی", en: "Copy", keyHint: "CO" },
    { id: "rotate", cmd: "ROTATE", icon: "↻", fa: "چرخش", en: "Rotate", keyHint: "RO" },
    { id: "scale", cmd: "SCALE", icon: "⤢", fa: "مقیاس", en: "Scale", keyHint: "SC" },
    { id: "mirror", cmd: "MIRROR", icon: "⇋", fa: "آینه", en: "Mirror", keyHint: "MI" },
    { id: "offset", cmd: "OFFSET", icon: "∥", fa: "آفست", en: "Offset", keyHint: "O" },
    { id: "trim", cmd: "TRIM", icon: "✂", fa: "برش", en: "Trim", keyHint: "TR" },
    { id: "extend", cmd: "EXTEND", icon: "↦", fa: "امتداد", en: "Extend", keyHint: "EX" },
    { id: "fillet", cmd: "FILLET", icon: "╭", fa: "فیلت", en: "Fillet", keyHint: "F" },
    { id: "chamfer", cmd: "CHAMFER", icon: "⟋", fa: "پخ", en: "Chamfer", keyHint: "CHA" },
    { id: "stretch", cmd: "STRETCH", icon: "⇔", fa: "کشش", en: "Stretch", keyHint: "S" },
    { cmd: "JOIN", icon: "⛓", fa: "اتصال", en: "Join", keyHint: "J" },
    { cmd: "EXPLODE", icon: "✸", fa: "تجزیه", en: "Explode", keyHint: "X" },
    { id: "match_props", cmd: "MATCHPROP", icon: "🖌", fa: "تطبیق", en: "Match", keyHint: "MA" },
    { id: "erase", cmd: "ERASE", icon: "⌫", fa: "حذف", en: "Erase", keyHint: "E" },
  ];

  const annotateTools: Array<{ id?: DraftingTool; cmd: string; icon: string; fa: string; en: string; keyHint: string }> = [
    { id: "dim_linear", cmd: "DIMLINEAR", icon: "↔", fa: "خطی", en: "Linear", keyHint: "DLI" },
    { id: "dim_aligned", cmd: "DIMALIGNED", icon: "⤢", fa: "هم‌راستا", en: "Aligned", keyHint: "DAL" },
    { id: "dim_angular", cmd: "DIMANGULAR", icon: "∠", fa: "زاویه", en: "Angular", keyHint: "DAN" },
    { id: "dim_radius", cmd: "DIMRADIUS", icon: "R", fa: "شعاع", en: "Radius", keyHint: "DRA" },
    { id: "dim_diameter", cmd: "DIMDIAMETER", icon: "Ø", fa: "قطر", en: "Diameter", keyHint: "DDI" },
    { id: "dim_arclength", cmd: "DIMARC", icon: "⌒", fa: "کمان", en: "Arc Len", keyHint: "DAR" },
    { id: "dim_ordinate", cmd: "DIMORDINATE", icon: "⌖", fa: "مختصات", en: "Ordinate", keyHint: "DOR" },
    { id: "dim_continue", cmd: "DIMCONTINUE", icon: "↦", fa: "ادامه", en: "Continue", keyHint: "DCO" },
    { id: "dim_baseline", cmd: "DIMBASELINE", icon: "⫢", fa: "مبنا", en: "Baseline", keyHint: "DBA" },
    { cmd: "QDIM", icon: "⚡", fa: "سریع", en: "Quick Dim", keyHint: "QDIM" },
    { id: "text", cmd: "TEXT", icon: "T", fa: "متن", en: "Text", keyHint: "T" },
    { id: "mtext", cmd: "MTEXT", icon: "¶", fa: "متن RTL", en: "MText", keyHint: "MT" },
    { id: "level_datum", cmd: "LEVEL_DATUM", icon: "▽", fa: "نماد تراز", en: "Level", keyHint: "LEVEL" },
  ];

  const inspectorTab: "inspector" | "blocks" | "dimstyle" | "switches" =
    sidePanel === "blocks"
      ? "blocks"
      : sidePanel === "dimstyle"
        ? "dimstyle"
        : sidePanel === "switches"
          ? "switches"
          : "inspector";

  return (
    <div className={`cad-studio-shell ${isCanvasDark ? "canvas-dark" : "canvas-light"}`}>
      {/* Slim Quick-Action Top Bar */}
      <header className="cad-studio-topbar">
        <div className="cad-top-group">
          <button
            className={`cad-icon-btn ${leftDockOpen ? "active" : ""}`}
            title={isFa ? "نمایش / مخفی‌کردن ابزارهای ترسیم" : "Toggle Tool Sets Dock"}
            onClick={() => setLeftDockOpen((v) => !v)}
          >
            ☰
          </button>
          <span className="cad-top-sep" />
          <button className="cad-top-btn" onClick={() => void handleSaveNodCad()} title={isFa ? "ذخیره فایل .nodcad" : "Save .nodcad"}>
            💾 <span>.nodcad</span>
          </button>
          <button className="cad-top-btn" onClick={() => nodcadInputRef.current?.click()} title={isFa ? "بازکردن فایل .nodcad" : "Open .nodcad"}>
            📂
          </button>
          <button className="cad-top-btn" onClick={() => dxfInputRef.current?.click()} title={isFa ? "ورود DXF" : "Import DXF"}>
            ⬆ <span>DXF</span>
          </button>
          <button className="cad-top-btn" onClick={() => void handleExportDxf()} title={isFa ? "خروجی DXF 2013" : "Export DXF 2013"}>
            ⬇ <span>DXF</span>
          </button>
          <button className="cad-top-btn" onClick={() => void handleExportSvg()} title="Export SVG">
            <span>SVG</span>
          </button>
          <button className="cad-top-btn" onClick={() => void handlePrintPdf()} title={isFa ? "چاپ / PDF برداری" : "Plot / PDF"}>
            🖨 <span>PDF</span>
          </button>
          <button className="cad-top-btn" onClick={() => underlayInputRef.current?.click()} title={isFa ? "زیرلایه تصویر" : "Image Underlay"}>
            🖼 <span>{isFa ? "زیرلایه" : "Underlay"}</span>
          </button>
          {underlay && (
            <div className="cad-underlay-inline">
              <button
                className={`cad-top-btn ${tool === "calibrate_underlay" ? "active" : ""}`}
                onClick={() => void executeCommand("CALIBRATE")}
                title={isFa ? "کالیبره مقیاس زیرلایه" : "Calibrate Underlay Scale"}
              >
                📏
              </button>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={underlay.opacity}
                title={isFa ? "شفافیت زیرلایه" : "Underlay Opacity"}
                onChange={(e) => setUnderlay((u) => (u ? { ...u, opacity: Number(e.target.value) } : null))}
                style={{ width: 54 }}
              />
              <button className="cad-icon-btn" onClick={() => setUnderlay(null)} title={isFa ? "حذف زیرلایه" : "Remove Underlay"}>
                ✕
              </button>
            </div>
          )}
          <button className={`cad-icon-btn ${showDwgGuide ? "active" : ""}`} onClick={() => setShowDwgGuide((v) => !v)} title={isFa ? "راهنمای DWG" : "DWG Guide"}>
            ℹ
          </button>
        </div>

        <div className="cad-top-group">
          <button className="cad-icon-btn" onClick={() => void executeCommand("UNDO")} disabled={!summary?.can_undo} title={isFa ? "واگرد (Ctrl+Z)" : "Undo (Ctrl+Z)"}>
            ↶
          </button>
          <button className="cad-icon-btn" onClick={() => void executeCommand("REDO")} disabled={!summary?.can_redo} title={isFa ? "انجام مجدد (Ctrl+Y)" : "Redo (Ctrl+Y)"}>
            ↷
          </button>
          <span className="cad-top-sep" />
          <button className="cad-icon-btn" onClick={() => void zoomExtents()} title={isFa ? "زوم کامل (ZE)" : "Zoom Extents (ZE)"}>
            ⊞
          </button>
          <button className={`cad-icon-btn ${tool === "zoom_window" ? "active" : ""}`} onClick={() => void executeCommand("ZOOM_WINDOW")} title={isFa ? "زوم پنجره‌ای (ZW)" : "Zoom Window (ZW)"}>
            ⬚
          </button>
          <button className="cad-icon-btn" onClick={() => void zoomPrevious()} title={isFa ? "زوم قبلی (ZP)" : "Zoom Previous (ZP)"}>
            ↩
          </button>
          <button className={`cad-icon-btn ${tool === "pan" ? "active" : ""}`} onClick={() => void executeCommand("PAN")} title={isFa ? "جابجایی (P)" : "Pan (P)"}>
            ✋
          </button>
          <button className={`cad-icon-btn ${crosshairFull ? "active" : ""}`} onClick={() => setCrosshairFull((v) => !v)} title={crosshairFull ? "Crosshair 100%" : "Crosshair Small"}>
            ✛
          </button>
          <select
            className="cad-top-select"
            title={isFa ? "واحد ترسیم" : "Drawing Units"}
            value={summary?.units ?? "m"}
            onChange={async (e) => {
              await invoke("cad_set_units", { units: e.target.value });
              await refreshFromKernel();
            }}
          >
            <option value="mm">mm</option>
            <option value="cm">cm</option>
            <option value="m">m</option>
            <option value="inch">in</option>
            <option value="ft">ft</option>
          </select>
        </div>

        <div className="cad-top-group">
          {onSendToNetwork && (
            <button
              className="cad-bridge-btn"
              title={isFa ? "ثبت نقشه ترسیم فنی به‌عنوان یک لایه مقیاس‌دار در حالت‌های نقشه و شبکه" : "Register this CAD floor plan as a real-scale layer in Diagram & Network"}
              onClick={() => void handleSendToNetwork()}
            >
              📌 {isFa ? "ثبت در لایه نقشه/شبکه" : "Add to Layer"}
            </button>
          )}
          <button
            className="cad-icon-btn"
            onClick={() => setDarkCanvasOverride((v) => !(v ?? (themeMode === "dark")))}
            title={isCanvasDark ? (isFa ? "بوم روشن" : "Light Canvas") : (isFa ? "بوم تیره" : "Dark Canvas")}
          >
            {isCanvasDark ? "☀" : "🌙"}
          </button>
          <button
            className={`cad-icon-btn ${sidePanel !== "none" ? "active" : ""}`}
            title={isFa ? "نمایش / مخفی‌کردن پنل لایه‌ها و ویژگی‌ها" : "Toggle Inspector Dock"}
            onClick={() => setSidePanel((p) => (p === "none" ? "layers" : "none"))}
          >
            ◨
          </button>
        </div>
      </header>

      {/* Main Studio Body: Left Tool Sets + Center Canvas + Right Dual-Stack Inspector */}
      <div className="cad-studio-body">
        {/* Left Collapsible Tool Sets Dock */}
        {leftDockOpen && (
          <aside className="cad-toolsets-dock">
            <div className="cad-dock-title">
              <span>{isFa ? "ابزارهای ترسیم" : "Tool Sets"}</span>
              <span className="cad-dock-badge">{tool.toUpperCase()}</span>
            </div>

            <div className="cad-toolsets-scroll">
              {/* Draw Group */}
              <section className="cad-tool-section">
                <button
                  className="cad-section-toggle"
                  onClick={() => setToolGroupsOpen((g) => ({ ...g, draw: !g.draw }))}
                >
                  <span>{isFa ? "ترسیم (Draw)" : "Draw"}</span>
                  <span>{toolGroupsOpen.draw ? "▾" : "▸"}</span>
                </button>
                {toolGroupsOpen.draw && (
                  <div className="cad-tool-grid">
                    {drawTools.map((t) => {
                      const isActive =
                        t.cmd === "__BLOCKS__"
                          ? sidePanel === "blocks" || tool === "insert_block"
                          : tool === t.id;
                      return (
                        <button
                          key={t.cmd}
                          className={`cad-tool-btn ${isActive ? "active" : ""}`}
                          title={`${isFa ? t.fa : t.en} (${t.keyHint})`}
                          onClick={() => {
                            if (t.cmd === "__SELECT__") {
                              cancelTool();
                            } else if (t.cmd === "__BLOCKS__") {
                              setSidePanel((p) => (p === "blocks" ? "layers" : "blocks"));
                            } else {
                              void executeCommand(t.cmd);
                            }
                          }}
                        >
                          <span className="cad-tool-ico">{t.icon}</span>
                          <span className="cad-tool-lbl">{isFa ? t.fa : t.en}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Modify Group */}
              <section className="cad-tool-section">
                <button
                  className="cad-section-toggle"
                  onClick={() => setToolGroupsOpen((g) => ({ ...g, modify: !g.modify }))}
                >
                  <span>{isFa ? "ویرایش (Modify)" : "Modify"}</span>
                  <span>{toolGroupsOpen.modify ? "▾" : "▸"}</span>
                </button>
                {toolGroupsOpen.modify && (
                  <div className="cad-tool-grid">
                    {modifyTools.map((t) => (
                      <button
                        key={t.cmd}
                        className={`cad-tool-btn ${t.id && tool === t.id ? "active" : ""}`}
                        title={`${isFa ? t.fa : t.en} (${t.keyHint})`}
                        onClick={() => void executeCommand(t.cmd)}
                      >
                        <span className="cad-tool-ico">{t.icon}</span>
                        <span className="cad-tool-lbl">{isFa ? t.fa : t.en}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Annotate Group */}
              <section className="cad-tool-section">
                <button
                  className="cad-section-toggle"
                  onClick={() => setToolGroupsOpen((g) => ({ ...g, annotate: !g.annotate }))}
                >
                  <span>{isFa ? "حاشیه‌نویسی (Annotate)" : "Annotate"}</span>
                  <span>{toolGroupsOpen.annotate ? "▾" : "▸"}</span>
                </button>
                {toolGroupsOpen.annotate && (
                  <div className="cad-tool-grid">
                    {annotateTools.map((t) => (
                      <button
                        key={t.cmd}
                        className={`cad-tool-btn ${t.id && tool === t.id ? "active" : ""}`}
                        title={`${isFa ? t.fa : t.en} (${t.keyHint})`}
                        onClick={() => void executeCommand(t.cmd)}
                      >
                        <span className="cad-tool-ico">{t.icon}</span>
                        <span className="cad-tool-lbl">{isFa ? t.fa : t.en}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </aside>
        )}

        {/* Center CAD Viewport + Overlays + Floating Command Bar */}
        <div className="drafting-canvas-wrap cad-viewport-wrap">
          <canvas
            ref={canvasRef}
            className="drafting-canvas"
            onPointerMove={(e) => void handlePointerMove(e)}
            onPointerDown={(e) => void handlePointerDown(e)}
            onPointerUp={() => void handlePointerUp()}
            onWheel={handleWheel}
            onContextMenu={(e) => e.preventDefault()}
          />

          {/* Top-Left Subtle Viewport HUD Pill */}
          <div className="cad-viewport-hud">
            <button
              className="cad-hud-chip"
              onClick={() => setViewMenuOpen((v) => !v)}
              title={isFa ? "انتخاب نمای استاندارد" : "Switch Standard View"}
            >
              {cadViewPreset.toUpperCase()} ▾
            </button>
            <span className="cad-hud-sep" />
            <span className="cad-hud-text">{activeScaleLabel}</span>
            <span className="cad-hud-sep" />
            <span className="cad-hud-text">{spaceMode === "model" ? "Model" : "Layout1"}</span>
            {tool !== "select" && (
              <>
                <span className="cad-hud-sep" />
                <span className="cad-hud-active-tool">{tool.toUpperCase()}</span>
              </>
            )}
          </div>

          {/* Top-Right Circular Compass ViewCube + Expandable 10-View Popover */}
          <div className="cad-compass-wrap">
            <div className="cad-compass-ring">
              <button
                className="cad-cdir cdir-n"
                title={isFa ? "حرکت به شمال" : "Pan North"}
                onClick={() => { const n = { ...camera, cy: camera.cy + 160 / camera.ppu }; setCamera(n); void refreshFromKernel(n); }}
              >
                N
              </button>
              <button
                className="cad-cdir cdir-e"
                title={isFa ? "حرکت به شرق" : "Pan East"}
                onClick={() => { const n = { ...camera, cx: camera.cx + 160 / camera.ppu }; setCamera(n); void refreshFromKernel(n); }}
              >
                E
              </button>
              <button
                className="cad-cdir cdir-s"
                title={isFa ? "حرکت به جنوب" : "Pan South"}
                onClick={() => { const n = { ...camera, cy: camera.cy - 160 / camera.ppu }; setCamera(n); void refreshFromKernel(n); }}
              >
                S
              </button>
              <button
                className="cad-cdir cdir-w"
                title={isFa ? "حرکت به غرب" : "Pan West"}
                onClick={() => { const n = { ...camera, cx: camera.cx - 160 / camera.ppu }; setCamera(n); void refreshFromKernel(n); }}
              >
                W
              </button>
              <button
                className="cad-compass-core"
                title={isFa ? "انتخاب نما (کلیک برای بازکردن ۱۰ نما)" : "Click to choose from 10 standard views"}
                onClick={() => setViewMenuOpen((v) => !v)}
              >
                <span>{cadViewPreset === "top" ? "TOP" : cadViewPreset.replace("_iso", "").toUpperCase()}</span>
              </button>
            </div>

            {viewMenuOpen && (
              <div className="cad-view-popover">
                <div className="cad-view-popover-head">
                  <span>{isFa ? "نماهای استاندارد" : "Standard Views"}</span>
                  <button onClick={() => { void zoomExtents(); setViewMenuOpen(false); }} title={isFa ? "زوم کامل" : "Zoom Fit"}>
                    ⌖ Fit
                  </button>
                </div>
                <div className="cad-view-grid">
                  {(
                    [
                      ["top", isFa ? "بالا (Top)" : "TOP"],
                      ["bottom", isFa ? "پایین (Bot)" : "BOTTOM"],
                      ["front", isFa ? "روبه‌رو" : "FRONT"],
                      ["back", isFa ? "پشت" : "BACK"],
                      ["left", isFa ? "چپ" : "LEFT"],
                      ["right", isFa ? "راست" : "RIGHT"],
                      ["sw_iso", "SW ISO"],
                      ["se_iso", "SE ISO"],
                      ["ne_iso", "NE ISO"],
                      ["nw_iso", "NW ISO"],
                    ] as const
                  ).map(([vk, lbl]) => (
                    <button
                      key={vk}
                      className={`cad-view-btn ${cadViewPreset === vk ? "active" : ""}`}
                      onClick={() => {
                        setCadViewPreset(vk);
                        setViewMenuOpen(false);
                        void zoomExtents();
                        pushLog(`VIEW: switched to ${vk.toUpperCase()} view.`);
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom-Left Subtle UCS X/Y Axis Triad */}
          <div className="cad-ucs-triad" aria-hidden="true">
            <svg width="44" height="44" viewBox="0 0 44 44">
              <line x1="10" y1="34" x2="10" y2="8" stroke="#22c55e" strokeWidth="1.6" />
              <polygon points="10,5 7,11 13,11" fill="#22c55e" />
              <text x="14" y="12" fill="#22c55e" fontSize="9" fontWeight="700" fontFamily="monospace">Y</text>
              <line x1="10" y1="34" x2="36" y2="34" stroke="#ef4444" strokeWidth="1.6" />
              <polygon points="39,34 33,31 33,37" fill="#ef4444" />
              <text x="32" y="29" fill="#ef4444" fontSize="9" fontWeight="700" fontFamily="monospace">X</text>
              <rect x="7.5" y="31.5" width="5" height="5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.7" />
            </svg>
          </div>

          {/* Floating Translucent Command Bar (CADCraft-inspired) */}
          <div className="cad-float-cli">
            {/* Live Command AutoComplete Popup */}
            {cliSuggestions.length > 0 && (
              <div className="cad-cli-autocomplete">
                {cliSuggestions.map((cmdName, i) => (
                  <button
                    key={cmdName}
                    className={`cad-ac-item ${i === acIndex ? "selected" : ""}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setCliText("");
                      setAcIndex(0);
                      void executeCommand(cmdName);
                    }}
                  >
                    <span className="cad-ac-name">{cmdName}</span>
                    <span className="cad-ac-hint">Enter / Tab</span>
                  </button>
                ))}
              </div>
            )}

            {/* Collapsible Log Line(s) */}
            <div className={`cad-float-log ${cliExpanded ? "expanded" : ""}`}>
              <div className="cad-float-log-lines">
                {(cliExpanded ? cliLog.slice(-5) : cliLog.slice(-1)).map((line, i) => (
                  <div key={i} className="cad-float-log-line">{line}</div>
                ))}
              </div>
              <button
                className="cad-log-toggle"
                onClick={() => setCliExpanded((v) => !v)}
                title={cliExpanded ? (isFa ? "بستن تاریخچه" : "Collapse History") : (isFa ? "نمایش تاریخچه" : "Expand History")}
              >
                {cliExpanded ? "▾" : "▴"}
              </button>
            </div>

            {/* Active Command Keyword Pills */}
            {tool !== "select" && (
              <div className="cad-cli-keywords">
                {(tool === "polyline" || tool === "hatch") && draftPoints.length > 0 && (
                  <button className="cad-kw-pill" onClick={() => void executeCommand("U")}>
                    [{isFa ? "واگرد نقطه (U)" : "Undo (U)"}]
                  </button>
                )}
                {tool === "polyline" && draftPoints.length >= 3 && (
                  <button className="cad-kw-pill" onClick={() => void executeCommand("CLOSE")}>
                    [{isFa ? "بستن (C)" : "Close (C)"}]
                  </button>
                )}
                {((tool === "polyline" && draftPoints.length >= 2) || (tool === "hatch" && draftPoints.length >= 3)) && (
                  <button className="cad-kw-pill accent" onClick={() => void finishPolyline(false)}>
                    [{isFa ? "اتمام (Enter)" : "Finish (Enter)"}]
                  </button>
                )}
                {tool === "offset" && (
                  <span className="cad-kw-info">d = {offsetDist}</span>
                )}
                {tool === "fillet" && (
                  <span className="cad-kw-info">R = {filletRadius}</span>
                )}
                {tool === "chamfer" && (
                  <span className="cad-kw-info">D = {chamferDist}</span>
                )}
                <button className="cad-kw-pill danger" onClick={cancelTool}>
                  [{isFa ? "لغو (Esc)" : "Cancel (Esc)"}]
                </button>
              </div>
            )}

            {/* Main Command Input Row */}
            <div className="cad-float-input-row">
              <span className="cad-float-prompt">
                {activeGrip
                  ? "GRIP"
                  : tool === "select"
                    ? "CMD"
                    : tool.toUpperCase()}
              </span>
              <input
                ref={cliInputRef}
                className="cad-float-input"
                value={cliText}
                onChange={(e) => {
                  setCliText(e.target.value);
                  setAcIndex(0);
                }}
                onKeyDown={onCliKeyDown}
                placeholder={
                  isFa
                    ? "دستور (L, PL, C, M, O, TR, F, DIM) یا عدد/مختصات (5 | 10,5 | @4<45)..."
                    : "Command (L, PL, C, M, O, TR, F, DIM) or distance/coords (5 | 10,5 | @4<45)..."
                }
              />
            </div>
          </div>

          {/* Selection Cycling Floating Menu */}
          {cyclingMenu && (
            <div
              className="drafting-ctx-menu"
              style={{ left: cyclingMenu.x, top: cyclingMenu.y }}
              onMouseLeave={() => setCyclingMenu(null)}
            >
              <div style={{ fontSize: 11, color: "#38bdf8", padding: "3px 8px", fontWeight: 700 }}>
                {isFa ? "انتخاب موجودیت (Selection Cycling)" : "Selection Cycling"}
              </div>
              {cyclingMenu.ids.map((id) => {
                const ent = entities.find((e) => e.id === id);
                return (
                  <button
                    key={id}
                    onClick={() => {
                      setSelectedIds(new Set([id]));
                      setCyclingMenu(null);
                    }}
                  >
                    #{id} — {ent?.geom.type.toUpperCase()} ({ent?.layer})
                  </button>
                );
              })}
            </div>
          )}

          {/* Right-Click Context Menu */}
          {ctxMenu && (
            <div
              className="drafting-ctx-menu"
              style={{ left: ctxMenu.x, top: ctxMenu.y }}
              onMouseLeave={() => setCtxMenu(null)}
            >
              <button onClick={() => { setCtxMenu(null); void executeCommand(lastCommandRef.current); }}>
                ↻ {isFa ? `تکرار ${lastCommandRef.current}` : `Repeat ${lastCommandRef.current}`}
              </button>
              <button onClick={() => { setCtxMenu(null); void executeCommand("MOVE"); }}>
                ✥ {isFa ? "انتقال (Move)" : "Move"}
              </button>
              <button onClick={() => { setCtxMenu(null); void executeCommand("COPY"); }}>
                ❐ {isFa ? "کپی (Copy)" : "Copy"}
              </button>
              <button onClick={() => { setCtxMenu(null); void executeCommand("ROTATE"); }}>
                ↻ {isFa ? "چرخش (Rotate)" : "Rotate"}
              </button>
              <button onClick={() => { setCtxMenu(null); void zoomExtents(); }}>
                ⊞ {isFa ? "زوم کامل (ZE)" : "Zoom Extents"}
              </button>
              {selectedIds.size > 0 && (
                <button onClick={() => { setCtxMenu(null); void executeCommand("ERASE"); }}>
                  ⌫ {isFa ? "حذف انتخاب‌شده‌ها" : "Erase Selected"}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right Collapsible Dual-Stack Inspector Dock (Layers + Properties simultaneously) */}
        {sidePanel !== "none" && (
          <aside className="cad-inspector-dock">
            <div className="cad-inspector-tabs">
              <button
                className={`cad-insp-tab ${inspectorTab === "inspector" ? "active" : ""}`}
                onClick={() => setSidePanel("layers")}
              >
                {isFa ? "لایه‌ها و ویژگی‌ها" : "Inspector"}
              </button>
              <button
                className={`cad-insp-tab ${inspectorTab === "blocks" ? "active" : ""}`}
                onClick={() => setSidePanel("blocks")}
              >
                {isFa ? "بلوک‌ها" : "Blocks"}
              </button>
              <button
                className={`cad-insp-tab ${inspectorTab === "dimstyle" ? "active" : ""}`}
                onClick={() => setSidePanel("dimstyle")}
              >
                {isFa ? "اندازه" : "DimStyle"}
              </button>
              <button
                className={`cad-insp-tab ${inspectorTab === "switches" ? "active" : ""}`}
                onClick={() => setSidePanel("switches")}
                title={isFa ? "اتصالات سوئیچ‌ها و سوئیچ مادر" : "Switch Topology & Main Switch"}
              >
                🔀 {isFa ? `سوئیچ (${switchTopology.length})` : `Switches (${switchTopology.length})`}
              </button>
              <button className="cad-insp-close" onClick={() => setSidePanel("none")} title={isFa ? "بستن پنل" : "Close Dock"}>
                ✕
              </button>
            </div>

            {inspectorTab === "inspector" && (
              <div className="cad-dual-stack">
                {/* Top Half: Layers */}
                <div className="cad-stack-pane cad-layers-pane">
                  <div className="cad-pane-header">
                    <span>{isFa ? "لایه‌ها (Layers)" : "Layers"}</span>
                    <button className="cad-pane-action" onClick={() => void addNewLayer()} title={isFa ? "افزودن لایه جدید" : "Add Layer"}>
                      + {isFa ? "جدید" : "New"}
                    </button>
                  </div>
                  <div className="drafting-layer-list">
                    {(summary?.layers ?? []).map((l) => (
                      <div
                        key={l.name}
                        className={`drafting-layer-row ${summary?.current_layer === l.name ? "current" : ""}`}
                        onClick={async () => {
                          await invoke("cad_set_current_layer", { name: l.name });
                          await refreshFromKernel();
                        }}
                      >
                        <input
                          type="color"
                          value={rgbToHex(l.color)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => void changeLayerColor(l, e.target.value)}
                          style={{ width: 16, height: 16, border: "none", background: "transparent", cursor: "pointer", padding: 0 }}
                        />
                        <span className="drafting-layer-name">{l.name}</span>
                        <button
                          className={`mini-flag ${l.on ? "on" : ""}`}
                          title="On/Off"
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleLayerFlag(l, "on");
                          }}
                        >
                          {l.on ? "👁" : "—"}
                        </button>
                        <button
                          className={`mini-flag ${l.frozen ? "warn" : ""}`}
                          title="Freeze"
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleLayerFlag(l, "frozen");
                          }}
                        >
                          ❄
                        </button>
                        <button
                          className={`mini-flag ${l.locked ? "warn" : ""}`}
                          title="Lock"
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleLayerFlag(l, "locked");
                          }}
                        >
                          🔒
                        </button>
                        {l.name !== "0" && (
                          <button
                            className="mini-flag warn"
                            title={isFa ? "حذف لایه" : "Delete Layer"}
                            onClick={(e) => {
                              e.stopPropagation();
                              void deleteLayer(l.name);
                            }}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Bottom Half: Live Properties Inspector */}
                <div className="cad-stack-pane cad-props-pane">
                  <div className="cad-pane-header">
                    <span>{isFa ? "ویژگی‌ها (Properties)" : "Properties"}</span>
                    {selectedIds.size > 0 && (
                      <span className="cad-sel-badge">{selectedIds.size}</span>
                    )}
                  </div>
                  <div className="cad-props-body">
                    {selectedEntity ? (
                      <div className="cad-props-grid">
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">ID</span>
                          <span className="cad-prop-v">#{selectedEntity.id}</span>
                        </div>
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">{isFa ? "نوع" : "Type"}</span>
                          <span className="cad-prop-v">{selectedEntity.geom.type.toUpperCase()}</span>
                        </div>
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">{isFa ? "لایه" : "Layer"}</span>
                          <span className="cad-prop-v">{selectedEntity.layer}</span>
                        </div>
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">{isFa ? "طول / محیط" : "Length"}</span>
                          <span className="cad-prop-v">
                            {entityLength(selectedEntity)?.toFixed(3) ?? "—"} {summary?.units ?? "m"}
                          </span>
                        </div>
                        {selectedEntity.geom.type === "circle" && (
                          <div className="cad-prop-row">
                            <span className="cad-prop-k">{isFa ? "شعاع" : "Radius"}</span>
                            <span className="cad-prop-v">
                              {selectedEntity.geom.radius.toFixed(3)} {summary?.units ?? "m"}
                            </span>
                          </div>
                        )}
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">LT Scale</span>
                          <span className="cad-prop-v">{selectedEntity.ltscale}</span>
                        </div>
                      </div>
                    ) : (
                      <div className="cad-props-grid">
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">{isFa ? "وضعیت" : "Selection"}</span>
                          <span className="cad-prop-v">
                            {selectedIds.size > 1
                              ? `${selectedIds.size} ${isFa ? "موجودیت" : "objects"}`
                              : isFa
                                ? "انتخاب نشده"
                                : "None"}
                          </span>
                        </div>
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">{isFa ? "لایه فعال" : "Active Layer"}</span>
                          <span className="cad-prop-v">{summary?.current_layer ?? "0"}</span>
                        </div>
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">{isFa ? "مقیاس" : "Scale"}</span>
                          <span className="cad-prop-v">{activeScaleLabel}</span>
                        </div>
                        <div className="cad-prop-row">
                          <span className="cad-prop-k">{isFa ? "کل موجودیت‌ها" : "Entities"}</span>
                          <span className="cad-prop-v">{summary?.entity_count ?? 0}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {inspectorTab === "blocks" && (
              <div style={{ padding: 10, display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", flex: 1 }}>
                <div style={{ display: "flex", gap: 6 }}>
                  <label className="drafting-inline-field">
                    <span>Scale:</span>
                    <input
                      type="number"
                      step="0.25"
                      min="0.1"
                      className="select"
                      style={{ width: 64 }}
                      value={blockScale}
                      onChange={(e) => setBlockScale(Math.max(0.1, Number(e.target.value) || 1))}
                    />
                  </label>
                  <label className="drafting-inline-field">
                    <span>Rot°:</span>
                    <input
                      type="number"
                      step="15"
                      className="select"
                      style={{ width: 64 }}
                      value={blockRotDeg}
                      onChange={(e) => setBlockRotDeg(Number(e.target.value) || 0)}
                    />
                  </label>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {(summary?.blocks ?? []).map((b) => (
                    <button
                      key={b.name}
                      className={`drafting-layer-row ${activeBlockName === b.name && tool === "insert_block" ? "current" : ""}`}
                      style={{ border: "1px solid var(--border)", color: "var(--text)", textAlign: "start" }}
                      onClick={() => {
                        setActiveBlockName(b.name);
                        setTool("insert_block");
                        pushLog(`INSERT: click to place "${b.name}" (scale ${blockScale}, rot ${blockRotDeg}°).`);
                      }}
                    >
                      <span className="drafting-layer-name">⬡ {b.name}</span>
                      <span style={{ opacity: 0.65, fontSize: 10 }}>{b.default_layer}</span>
                    </button>
                  ))}
                </div>
                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                  <div style={{ fontSize: 11, opacity: 0.8, marginBottom: 4 }}>
                    {isFa ? "الگوی هاشور (Hatch Pattern):" : "Hatch Pattern:"}
                  </div>
                  <select
                    className="select"
                    style={{ width: "100%" }}
                    value={hatchPattern}
                    onChange={(e) => setHatchPattern(e.target.value as HatchPattern)}
                  >
                    <option value="ansi31">ANSI31 (45° Diagonal)</option>
                    <option value="ansi32">ANSI32 (Steel)</option>
                    <option value="ansi37">ANSI37 (Crosshatch)</option>
                    <option value="iso02">ISO02 (Dashed)</option>
                    <option value="solid">SOLID (Fill)</option>
                    <option value="grid">GRID</option>
                  </select>
                </div>
              </div>
            )}

            {inspectorTab === "switches" && (
              <div style={{ padding: 10, display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 12 }}>
                  🔀 {isFa ? "توپولوژی سوئیچ‌ها و سوئیچ مادر" : "Switch Topology & Main Switch"}
                </div>
                {switchTopology.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                    {isFa ? "هنوز سوئیچی در نقشه تعریف نشده است." : "No switches found in the project yet."}
                  </div>
                ) : (
                  switchTopology.map((sw) => (
                    <div
                      key={sw.id}
                      style={{
                        padding: 8,
                        borderRadius: 8,
                        background: "var(--panel-alt)",
                        border: sw.isMainSwitch ? "1px solid #F59E0B" : "1px solid var(--border)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                        fontSize: 11,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 700 }}>
                        <span>{sw.isMainSwitch ? "★ " : ""}{sw.name}</span>
                        {sw.isMainSwitch && (
                          <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 99, background: "rgba(245,158,11,0.2)", color: "#FBBF24" }}>
                            {isFa ? "سوئیچ مادر" : "MAIN"}
                          </span>
                        )}
                      </div>
                      {onToggleMainSwitch && (
                        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={sw.isMainSwitch}
                            onChange={(e) => onToggleMainSwitch(sw.id, e.target.checked)}
                          />
                          <span>{isFa ? "سوئیچ مادر / اصلی" : "Main / Core Switch"}</span>
                        </label>
                      )}
                      {onSetParentSwitch && (
                        <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          <span style={{ color: "var(--muted)", fontSize: 10.5 }}>{isFa ? "سوئیچ مادر / بالادستی:" : "Parent Switch:"}</span>
                          <select
                            className="select"
                            value={sw.parentSwitchId ?? ""}
                            onChange={(e) => onSetParentSwitch(sw.id, e.target.value ? Number(e.target.value) : null)}
                          >
                            <option value="">{isFa ? "— مستقل —" : "— Standalone —"}</option>
                            {switchTopology
                              .filter((o) => o.id !== sw.id)
                              .map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.isMainSwitch ? "★ " : ""}{o.name}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                      <div style={{ color: "var(--muted)" }}>
                        🔀 {isFa ? "سوئیچ‌های متصل" : "Switches"} ({sw.connectedSwitches.length}):{" "}
                        <span style={{ color: "var(--text)" }}>
                          {sw.connectedSwitches.length > 0
                            ? sw.connectedSwitches.map((x) => `${x.isMain ? "★ " : ""}${x.name}`).join("، ")
                            : (isFa ? "—" : "None")}
                        </span>
                      </div>
                      <div style={{ color: "var(--muted)" }}>
                        📷 {isFa ? "دوربین‌های متصل" : "Cameras"} ({sw.connectedCameras.length}):{" "}
                        <span style={{ color: "var(--text)" }}>
                          {sw.connectedCameras.length > 0
                            ? sw.connectedCameras.map((x) => x.name).join("، ")
                            : (isFa ? "—" : "None")}
                        </span>
                      </div>
                      {sw.childSwitches.length > 0 && (
                        <div style={{ color: "var(--muted)" }}>
                          ↓ {isFa ? "زیرمجموعه‌ها" : "Children"}:{" "}
                          <span style={{ color: "var(--text)" }}>{sw.childSwitches.map((c) => c.name).join("، ")}</span>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {inspectorTab === "dimstyle" && (
              <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10, overflowY: "auto", flex: 1 }}>
                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>{isFa ? "اندازه فلش:" : "Arrow Size:"}</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    className="select"
                    style={{ width: 84 }}
                    value={dimStyle.arrow_size}
                    onChange={(e) => void updateDimStyle({ arrow_size: Math.max(0.05, Number(e.target.value) || 0.25) })}
                  />
                </label>
                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>{isFa ? "ارتفاع متن:" : "Text Height:"}</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    className="select"
                    style={{ width: 84 }}
                    value={dimStyle.text_height}
                    onChange={(e) => void updateDimStyle({ text_height: Math.max(0.05, Number(e.target.value) || 0.28) })}
                  />
                </label>
                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>{isFa ? "دقت اعشار:" : "Precision:"}</span>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="6"
                    className="select"
                    style={{ width: 84 }}
                    value={dimStyle.precision}
                    onChange={(e) => void updateDimStyle({ precision: Math.max(0, Math.min(6, Number(e.target.value) || 0)) })}
                  />
                </label>
                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>{isFa ? "نمایش تلورانس:" : "Show Tolerance:"}</span>
                  <input
                    type="checkbox"
                    checked={dimStyle.show_tolerance}
                    onChange={(e) => void updateDimStyle({ show_tolerance: e.target.checked })}
                  />
                </label>
                {dimStyle.show_tolerance && (
                  <>
                    <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                      <span>+Tol:</span>
                      <input
                        type="number"
                        step="0.01"
                        className="select"
                        style={{ width: 84 }}
                        value={dimStyle.tolerance_plus}
                        onChange={(e) => void updateDimStyle({ tolerance_plus: Number(e.target.value) || 0 })}
                      />
                    </label>
                    <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                      <span>-Tol:</span>
                      <input
                        type="number"
                        step="0.01"
                        className="select"
                        style={{ width: 84 }}
                        value={dimStyle.tolerance_minus}
                        onChange={(e) => void updateDimStyle({ tolerance_minus: Number(e.target.value) || 0 })}
                      />
                    </label>
                  </>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {showDwgGuide && (
        <div className="cad-dwg-banner">
          <span>
            {isFa
              ? "فرمت DWG بسته و اختصاصی است. در حالت ترسیم فنی، از DXF 2013 استفاده کنید؛ برای تبدیل رایگان DWG به DXF از ODA File Converter یا LibreCAD استفاده کنید."
              : "DWG is a proprietary format. Drafting Mode uses open DXF 2013 (AC1027); convert DWG to DXF with free ODA File Converter or LibreCAD."}
          </span>
          <button className="cad-icon-btn" onClick={() => setShowDwgGuide(false)}>✕</button>
        </div>
      )}

      <input
        ref={dxfInputRef}
        type="file"
        accept=".dxf"
        style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const txt = await f.text();
          try {
            const count = await invoke<number>("cad_import_dxf", { content: txt });
            pushLog(`DXFIN: imported ${count} entity(s) from ${f.name}.`);
            await refreshFromKernel();
            await zoomExtents();
          } catch (err) {
            pushLog(`DXFIN error: ${String(err)}`);
          }
          e.target.value = "";
        }}
      />
      <input
        ref={nodcadInputRef}
        type="file"
        accept=".nodcad,.json"
        style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const txt = await f.text();
          try {
            const count = await invoke<number>("cad_load_nodcad", { json: txt });
            pushLog(`Loaded ${count} entity(s) from ${f.name}.`);
            await refreshFromKernel();
            await zoomExtents();
          } catch (err) {
            pushLog(`Load .nodcad error: ${String(err)}`);
          }
          e.target.value = "";
        }}
      />
      <input
        ref={underlayInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            const img = new Image();
            img.onload = () => {
              const aspect = img.width / Math.max(1, img.height);
              const w = 20;
              const h = w / aspect;
              setUnderlay({ name: f.name, img, x: -w * 0.5, y: -h * 0.5, w, h, opacity: 0.45 });
              pushLog(`IMAGEATTACH: loaded "${f.name}". Use CALIBRATE to set exact real-world scale.`);
            };
            img.src = String(reader.result);
          };
          reader.readAsDataURL(f);
          e.target.value = "";
        }}
      />

      {/* Unified Bottom Status Bar with Model / Layout1 Tabs */}
      <footer className="cad-bottombar">
        <div className="cad-space-tabs">
          <button
            className={`cad-space-tab ${spaceMode === "model" ? "active" : ""}`}
            onClick={() => setSpaceMode("model")}
          >
            Model
          </button>
          <button
            className={`cad-space-tab ${spaceMode === "layout1" ? "active" : ""}`}
            onClick={() => setSpaceMode("layout1")}
          >
            Layout1
          </button>
          {spaceMode === "layout1" && (
            <select
              className="cad-status-select"
              title={isFa ? "اندازه کاغذ" : "Paper Size"}
              value={summary?.layouts?.[0]?.paper ?? "A3"}
              onChange={async (e) => {
                const lay = summary?.layouts?.[0];
                if (!lay) return;
                await invoke("cad_upsert_layout", {
                  layout: { ...lay, paper: e.target.value as PaperSize },
                });
                await refreshFromKernel();
              }}
            >
              <option value="A4">A4</option>
              <option value="A3">A3</option>
              <option value="A2">A2</option>
              <option value="A1">A1</option>
            </select>
          )}
        </div>

        <span className="cad-coords">
          X {cursorWorld.x.toFixed(3)} &nbsp; Y {cursorWorld.y.toFixed(3)} ({summary?.units ?? "m"})
          <span className="cad-coords-sep">•</span>
          {summary?.entity_count ?? 0} {isFa ? "موجودیت" : "entities"}
        </span>

        <div className="cad-status-toggles">
          <button className={`st-toggle ${showGrid ? "active" : ""}`} onClick={() => setShowGrid((v) => !v)} title="F7">
            GRID
          </button>
          <button className={`st-toggle ${gridSnap ? "active" : ""}`} onClick={() => setGridSnap((v) => !v)} title="F9">
            SNAP
          </button>
          <button className={`st-toggle ${ortho ? "active" : ""}`} onClick={() => setOrtho((v) => !v)} title="F8">
            ORTHO
          </button>
          <button className={`st-toggle ${polar ? "active" : ""}`} onClick={() => setPolar((v) => !v)} title="F10">
            POLAR
          </button>
          <button className={`st-toggle ${osnapEnabled ? "active" : ""}`} onClick={() => setOsnapEnabled((v) => !v)} title="F3">
            OSNAP
          </button>
          <button className={`st-toggle ${dynamicInput ? "active" : ""}`} onClick={() => setDynamicInput((v) => !v)} title="F12">
            DYN
          </button>
          <button className={`st-toggle ${trackingEnabled ? "active" : ""}`} onClick={() => setTrackingEnabled((v) => !v)} title={isFa ? "خطوط تراز هوشمند (OTRACK)" : "Alignment Tracking Guides"}>
            OTRACK
          </button>
          <button className={`st-toggle ${showLineweight ? "active" : ""}`} onClick={() => setShowLineweight((v) => !v)} title="Lineweight">
            LWT
          </button>
          <select
            className="cad-status-select"
            title={isFa ? "مقیاس ترسیم فنی" : "Drafting Scale"}
            value={activeScaleLabel}
            onChange={(e) => void handleScaleChange(e.target.value)}
          >
            <option value="1:1">1:1</option>
            <option value="1:5">1:5</option>
            <option value="1:10">1:10</option>
            <option value="1:20">1:20</option>
            <option value="1:25">1:25</option>
            <option value="1:50">1:50</option>
            <option value="1:100">1:100</option>
            <option value="1:200">1:200</option>
            <option value="1:500">1:500</option>
          </select>
        </div>
      </footer>
    </div>
  );
};
