import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ALL_COMMAND_NAMES,
  AUTOCAD_ALIASES,
  arcFromThreePoints,
  entityLength,
  linetypeDash,
  parseCadCoordinate,
  type CadBBox,
  type CadEntityGeom,
  type CadLayerDef,
  type CadLinetype,
  type CadModelEntity,
  type CadPoint2,
  type CadStateSummary,
  type CadUnits,
  type DraftingTool,
  type SnapMask,
  type SnapResult,
} from "../drafting/types";

interface DraftingWorkspaceProps {
  lang: "fa" | "en";
}

interface Camera2D {
  /** World coordinate at canvas center */
  cx: number;
  cy: number;
  /** Pixels per world unit */
  scale: number;
}

const DEFAULT_LAYERS: CadLayerDef[] = [
  { name: "0", on: true, frozen: false, locked: false, color: [230, 236, 245], linetype: "continuous", lineweight_mm: 0.25, plot: true },
  { name: "Walls", on: true, frozen: false, locked: false, color: [248, 250, 252], linetype: "continuous", lineweight_mm: 0.4, plot: true },
  { name: "Doors", on: true, frozen: false, locked: false, color: [250, 204, 21], linetype: "continuous", lineweight_mm: 0.25, plot: true },
  { name: "Windows", on: true, frozen: false, locked: false, color: [56, 189, 248], linetype: "continuous", lineweight_mm: 0.2, plot: true },
  { name: "CCTV", on: true, frozen: false, locked: false, color: [0, 229, 229], linetype: "continuous", lineweight_mm: 0.25, plot: true },
  { name: "Network", on: true, frozen: false, locked: false, color: [34, 197, 94], linetype: "dashed", lineweight_mm: 0.25, plot: true },
  { name: "Power", on: true, frozen: false, locked: false, color: [239, 68, 68], linetype: "dash_dot", lineweight_mm: 0.25, plot: true },
  { name: "Dimensions", on: true, frozen: false, locked: false, color: [168, 85, 247], linetype: "continuous", lineweight_mm: 0.18, plot: true },
  { name: "Text", on: true, frozen: false, locked: false, color: [148, 163, 184], linetype: "continuous", lineweight_mm: 0.18, plot: true },
];

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function rgbStr(c: [number, number, number]): string {
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function rgbToHex(c: [number, number, number]): string {
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  if (h.length !== 6) return [230, 236, 245];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export const DraftingWorkspace: React.FC<DraftingWorkspaceProps> = ({ lang }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const cmdInputRef = useRef<HTMLInputElement | null>(null);

  const [ribbonTab, setRibbonTab] = useState<"home" | "annotate" | "layout" | "view">("home");
  const [sidePanel, setSidePanel] = useState<"layers" | "properties" | null>("layers");
  const [units, setUnits] = useState<CadUnits>("m");
  const [layers, setLayers] = useState<CadLayerDef[]>(DEFAULT_LAYERS);
  const [currentLayer, setCurrentLayer] = useState<string>("0");
  const [entities, setEntities] = useState<CadModelEntity[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Camera (Model Space: Y-up like AutoCAD!)
  const [camera, setCamera] = useState<Camera2D>({ cx: 0, cy: 0, scale: 40 });
  const prevCameraRef = useRef<Camera2D>({ cx: 0, cy: 0, scale: 40 });

  // Active tool & multi-point drafting state
  const [tool, setTool] = useState<DraftingTool>("select");
  const [lastCommand, setLastCommand] = useState<string>("LINE");
  const [draftPoints, setDraftPoints] = useState<CadPoint2[]>([]);
  const [cursorWorld, setCursorWorld] = useState<CadPoint2>({ x: 0, y: 0 });
  const [cursorScreen, setCursorScreen] = useState<{ x: number; y: number } | null>(null);
  const [activeSnap, setActiveSnap] = useState<SnapResult | null>(null);
  const [polarRayAngle, setPolarRayAngle] = useState<number | null>(null);

  // AutoCAD drafting aids (F-keys)
  const [showGrid, setShowGrid] = useState(true); // F7
  const [gridSnap, setGridSnap] = useState(false); // F9
  const [ortho, setOrtho] = useState(false); // F8
  const [polar, setPolar] = useState(true); // F10
  const [osnapEnabled, setOsnapEnabled] = useState(true); // F3
  const [dynamicInput, setDynamicInput] = useState(true); // F12
  const [showLineweight, setShowLineweight] = useState(false); // LWT
  const [osnapMask] = useState<SnapMask>({
    endpoint: true,
    midpoint: true,
    center: true,
    node: true,
    quadrant: true,
    intersection: true,
    perpendicular: true,
    nearest: false,
  });

  // Selection box (Window vs Crossing) & Pan drag
  const [selectBox, setSelectBox] = useState<{ start: CadPoint2; end: CadPoint2 } | null>(null);
  const panDragRef = useRef<{ active: boolean; sx: number; sy: number; origCx: number; origCy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    origCx: 0,
    origCy: 0,
  });

  // Context menu
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  // Command Line state
  const [cmdInput, setCmdInput] = useState("");
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [cmdHistIdx, setCmdHistIdx] = useState(-1);
  const [cmdLog, setCmdLog] = useState<string[]>([
    lang === "fa"
      ? "Nodera Drafting Mode (AutoCAD 2D Kernel — f64 + R-tree) آماده است. دستور را تایپ کنید (مثلاً L, C, A, PL, REC, LA, Z) یا F3/F7/F8/F10/F12 بزنید."
      : "Nodera Drafting Mode (f64 + R-tree kernel) ready. Type a command (L, C, A, PL, REC, LA, Z) or toggle F3/F7/F8/F10/F12.",
  ]);

  const appendLog = useCallback((msg: string) => {
    setCmdLog((prev) => [...prev.slice(-30), msg]);
  }, []);

  const layerMap = useMemo(() => {
    const m = new Map<string, CadLayerDef>();
    for (const l of layers) m.set(l.name, l);
    return m;
  }, [layers]);

  // Coordinate transforms (AutoCAD Y-up Model Space <-> Canvas Y-down)
  const screenToWorld = useCallback(
    (sx: number, sy: number, w: number, h: number, cam = camera): CadPoint2 => ({
      x: cam.cx + (sx - w * 0.5) / cam.scale,
      y: cam.cy - (sy - h * 0.5) / cam.scale,
    }),
    [camera]
  );

  const worldToScreen = useCallback(
    (pt: CadPoint2, w: number, h: number, cam = camera): { x: number; y: number } => ({
      x: w * 0.5 + (pt.x - cam.cx) * cam.scale,
      y: h * 0.5 - (pt.y - cam.cy) * cam.scale,
    }),
    [camera]
  );

  // Sync from Rust nodera-cad backend
  const refreshFromBackend = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const summary = await invoke<CadStateSummary>("cad_get_state");
      setUnits(summary.units);
      setLayers(summary.layers);
      setCurrentLayer(summary.current_layer);
      setCanUndo(summary.can_undo);
      setCanRedo(summary.can_redo);
      const canvas = canvasRef.current;
      const w = canvas?.clientWidth || 1200;
      const h = canvas?.clientHeight || 700;
      const halfW = (w / camera.scale) * 0.75;
      const halfH = (h / camera.scale) * 0.75;
      const vis = await invoke<CadModelEntity[]>("cad_query_viewport", {
        minX: camera.cx - halfW,
        minY: camera.cy - halfH,
        maxX: camera.cx + halfW,
        maxY: camera.cy + halfH,
      });
      setEntities(vis);
    } catch {
      // fallback to local state in browser preview
    }
  }, [camera.cx, camera.cy, camera.scale]);

  useEffect(() => {
    void refreshFromBackend();
  }, [refreshFromBackend]);

  // Add entity through Rust kernel (or local fallback in dev browser)
  const commitEntity = useCallback(
    async (geom: CadEntityGeom) => {
      if (isTauriRuntime()) {
        try {
          const created = await invoke<CadModelEntity>("cad_add_entity", {
            geom,
            layer: currentLayer,
          });
          setEntities((prev) => [...prev, created]);
          setCanUndo(true);
          setCanRedo(false);
          return created;
        } catch (err) {
          appendLog(`Error: ${String(err)}`);
          return null;
        }
      }
      const localEnt: CadModelEntity = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        layer: currentLayer,
        color: { kind: "by_layer" },
        linetype: null,
        lineweight_mm: null,
        ltscale: 1,
        geom,
      };
      setEntities((prev) => [...prev, localEnt]);
      return localEnt;
    },
    [appendLog, currentLayer]
  );

  const deleteSelected = useCallback(async () => {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    if (isTauriRuntime()) {
      await invoke<number[]>("cad_delete_entities", { ids });
      await refreshFromBackend();
    } else {
      setEntities((prev) => prev.filter((e) => !selectedIds.has(e.id)));
    }
    setSelectedIds(new Set());
    appendLog(lang === "fa" ? `${ids.length} موجودیت حذف شد.` : `Erased ${ids.length} object(s).`);
  }, [appendLog, lang, refreshFromBackend, selectedIds]);

  const handleUndo = useCallback(async () => {
    if (isTauriRuntime()) {
      const ok = await invoke<boolean>("cad_undo");
      if (ok) {
        await refreshFromBackend();
        appendLog("UNDO");
      }
    }
  }, [appendLog, refreshFromBackend]);

  const handleRedo = useCallback(async () => {
    if (isTauriRuntime()) {
      const ok = await invoke<boolean>("cad_redo");
      if (ok) {
        await refreshFromBackend();
        appendLog("REDO");
      }
    }
  }, [appendLog, refreshFromBackend]);

  const zoomToExtents = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.clientWidth || 1000;
    const h = canvas.clientHeight || 600;
    let ext: CadBBox | null = null;
    if (isTauriRuntime()) {
      ext = await invoke<CadBBox | null>("cad_extents");
    }
    if (!ext) {
      prevCameraRef.current = camera;
      setCamera({ cx: 0, cy: 0, scale: 40 });
      return;
    }
    const bw = Math.max(0.1, ext.max_x - ext.min_x);
    const bh = Math.max(0.1, ext.max_y - ext.min_y);
    const scale = Math.min((w * 0.82) / bw, (h * 0.82) / bh);
    prevCameraRef.current = camera;
    setCamera({
      cx: (ext.min_x + ext.max_x) * 0.5,
      cy: (ext.min_y + ext.max_y) * 0.5,
      scale: Math.max(0.05, Math.min(20000, scale)),
    });
    appendLog("ZOOM Extents");
  }, [appendLog, camera]);

  // Apply Ortho (F8) / Polar Tracking (F10) / Grid Snap (F9) to a raw world point
  const constrainPoint = useCallback(
    (raw: CadPoint2, base: CadPoint2 | null): { pt: CadPoint2; polarAngle: number | null } => {
      let pt = { ...raw };
      let polarAngle: number | null = null;
      if (gridSnap) {
        const step = camera.scale > 60 ? 0.5 : camera.scale > 15 ? 1 : 5;
        pt = { x: Math.round(pt.x / step) * step, y: Math.round(pt.y / step) * step };
      }
      if (base) {
        const dx = pt.x - base.x;
        const dy = pt.y - base.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1e-6) {
          if (ortho) {
            if (Math.abs(dx) >= Math.abs(dy)) {
              pt = { x: pt.x, y: base.y };
              polarAngle = dx >= 0 ? 0 : Math.PI;
            } else {
              pt = { x: base.x, y: pt.y };
              polarAngle = dy >= 0 ? Math.PI / 2 : -Math.PI / 2;
            }
          } else if (polar) {
            const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
            const stepDeg = 15;
            const nearest = Math.round(deg / stepDeg) * stepDeg;
            if (Math.abs(deg - nearest) <= 3.5) {
              const rad = (nearest * Math.PI) / 180;
              pt = { x: base.x + dist * Math.cos(rad), y: base.y + dist * Math.sin(rad) };
              polarAngle = rad;
            }
          }
        }
      }
      return { pt, polarAngle };
    },
    [camera.scale, gridSnap, ortho, polar]
  );

  // Accept a point for the active drawing command (used by both Canvas click and Command Line coordinates!)
  const acceptPoint = useCallback(
    async (pt: CadPoint2) => {
      if (tool === "line") {
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
          appendLog(`LINE: ${pt.x.toFixed(3)}, ${pt.y.toFixed(3)} → Specify next point or [Esc]:`);
        } else {
          const prev = draftPoints[draftPoints.length - 1];
          if (Math.hypot(pt.x - prev.x, pt.y - prev.y) > 1e-6) {
            await commitEntity({ type: "line", start: prev, end: pt });
            setDraftPoints([pt]);
          }
        }
      } else if (tool === "polyline") {
        setDraftPoints((prev) => [...prev, pt]);
        appendLog(
          draftPoints.length === 0
            ? `PLINE: First point (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)}) — click next points, Enter/Right-Click to finish, C to close`
            : `PLINE: Vertex #${draftPoints.length + 1} (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`
        );
      } else if (tool === "circle") {
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
          appendLog(`CIRCLE: Center (${pt.x.toFixed(2)}, ${pt.y.toFixed(2)}) — specify radius or click point:`);
        } else {
          const c = draftPoints[0];
          const r = Math.hypot(pt.x - c.x, pt.y - c.y);
          if (r > 1e-6) {
            await commitEntity({ type: "circle", center: c, radius: r });
          }
          setDraftPoints([]);
          setTool("select");
        }
      } else if (tool === "arc") {
        if (draftPoints.length < 2) {
          setDraftPoints((prev) => [...prev, pt]);
          appendLog(
            draftPoints.length === 0
              ? "ARC: Specify second point on arc:"
              : "ARC: Specify end point of arc:"
          );
        } else {
          const arc = arcFromThreePoints(draftPoints[0], draftPoints[1], pt);
          if (arc) {
            await commitEntity({ type: "arc", ...arc });
          } else {
            appendLog("ARC: Points are collinear.");
          }
          setDraftPoints([]);
          setTool("select");
        }
      } else if (tool === "rectangle") {
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
          appendLog("RECTANG: Specify opposite corner:");
        } else {
          const p0 = draftPoints[0];
          if (Math.abs(pt.x - p0.x) > 1e-6 && Math.abs(pt.y - p0.y) > 1e-6) {
            await commitEntity({
              type: "polyline",
              closed: true,
              width: 0,
              vertices: [
                { x: p0.x, y: p0.y, bulge: 0 },
                { x: pt.x, y: p0.y, bulge: 0 },
                { x: pt.x, y: pt.y, bulge: 0 },
                { x: p0.x, y: pt.y, bulge: 0 },
              ],
            });
          }
          setDraftPoints([]);
          setTool("select");
        }
      }
    },
    [appendLog, commitEntity, draftPoints, tool]
  );

  const finishActiveCommand = useCallback(
    async (closePoly = false) => {
      if (tool === "polyline" && draftPoints.length >= 2) {
        await commitEntity({
          type: "polyline",
          closed: closePoly && draftPoints.length >= 3,
          width: 0,
          vertices: draftPoints.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
        });
      }
      setDraftPoints([]);
      setTool("select");
      setPolarRayAngle(null);
    },
    [commitEntity, draftPoints, tool]
  );

  const startCommand = useCallback(
    async (rawCmd: string) => {
      const trimmed = rawCmd.trim();
      if (!trimmed) {
        // Enter / Space on empty line repeats last command (AutoCAD behavior!)
        if (tool !== "select") {
          await finishActiveCommand(false);
        } else if (lastCommand) {
          await startCommand(lastCommand);
        }
        return;
      }

      setCmdHistory((prev) => [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 60));
      setCmdHistIdx(-1);

      // Special sub-options while drawing Polyline / Circle
      if (tool === "polyline" && (trimmed.toLowerCase() === "c" || trimmed.toLowerCase() === "close")) {
        await finishActiveCommand(true);
        return;
      }
      if (tool === "circle" && draftPoints.length === 1) {
        const r = Number(trimmed);
        if (Number.isFinite(r) && r > 0) {
          await commitEntity({ type: "circle", center: draftPoints[0], radius: r });
          setDraftPoints([]);
          setTool("select");
          appendLog(`CIRCLE: R = ${r} ${units}`);
          return;
        }
      }

      // Check coordinate input (absolute x,y | relative @dx,dy | polar @dist<angle | direct distance)
      if (tool !== "select" && tool !== "pan" && tool !== "erase") {
        const base = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
        const dir = base
          ? polarRayAngle ?? Math.atan2(cursorWorld.y - base.y, cursorWorld.x - base.x)
          : 0;
        const parsedPt = parseCadCoordinate(trimmed, base, dir);
        if (parsedPt) {
          await acceptPoint(parsedPt);
          return;
        }
      }

      const [head, ...rest] = trimmed.split(/\s+/);
      const canonical = AUTOCAD_ALIASES[head.toLowerCase()] ?? head.toUpperCase();

      switch (canonical) {
        case "LINE":
          setLastCommand("LINE");
          setTool("line");
          setDraftPoints([]);
          appendLog("LINE — Specify first point:");
          break;
        case "POLYLINE":
          setLastCommand("POLYLINE");
          setTool("polyline");
          setDraftPoints([]);
          appendLog("PLINE — Specify start point:");
          break;
        case "CIRCLE":
          setLastCommand("CIRCLE");
          setTool("circle");
          setDraftPoints([]);
          appendLog("CIRCLE — Specify center point:");
          break;
        case "ARC":
          setLastCommand("ARC");
          setTool("arc");
          setDraftPoints([]);
          appendLog("ARC — Specify start point of 3-point arc:");
          break;
        case "RECTANGLE":
          setLastCommand("RECTANGLE");
          setTool("rectangle");
          setDraftPoints([]);
          appendLog("RECTANG — Specify first corner:");
          break;
        case "ERASE":
          if (selectedIds.size > 0) {
            await deleteSelected();
          } else {
            setTool("erase");
            appendLog("ERASE — Click objects to erase:");
          }
          break;
        case "LAYER":
          setSidePanel((p) => (p === "layers" ? null : "layers"));
          break;
        case "ZOOM": {
          const sub = (rest[0] || "e").toLowerCase();
          if (sub === "e" || sub === "extents") await zoomToExtents();
          else if (sub === "w" || sub === "window") {
            setTool("zoom_window");
            appendLog("ZOOM Window — Drag window area:");
          } else if (sub === "p" || sub === "prev" || sub === "previous") {
            const prev = prevCameraRef.current;
            prevCameraRef.current = camera;
            setCamera(prev);
            appendLog("ZOOM Previous");
          }
          break;
        }
        case "ZOOM_EXTENTS":
          await zoomToExtents();
          break;
        case "ZOOM_WINDOW":
          setTool("zoom_window");
          appendLog("ZOOM Window — Drag window area:");
          break;
        case "ZOOM_PREV": {
          const prev = prevCameraRef.current;
          prevCameraRef.current = camera;
          setCamera(prev);
          appendLog("ZOOM Previous");
          break;
        }
        case "PAN":
          setTool("pan");
          appendLog("PAN — Drag canvas (Esc to exit)");
          break;
        case "UNDO":
          await handleUndo();
          break;
        case "REDO":
          await handleRedo();
          break;
        case "ORTHO":
          setOrtho((v) => !v);
          break;
        case "POLAR":
          setPolar((v) => !v);
          break;
        case "OSNAP":
          setOsnapEnabled((v) => !v);
          break;
        case "GRID":
          setShowGrid((v) => !v);
          break;
        case "SNAP":
          setGridSnap((v) => !v);
          break;
        case "DYN":
          setDynamicInput((v) => !v);
          break;
        case "LWT":
          setShowLineweight((v) => !v);
          break;
        case "UNITS": {
          const u = (rest[0] || "").toLowerCase() as CadUnits;
          if (["mm", "cm", "m", "inch", "ft"].includes(u)) {
            setUnits(u);
            if (isTauriRuntime()) await invoke("cad_set_units", { units: u });
            appendLog(`UNITS set to ${u}`);
          } else {
            appendLog("Usage: UNITS mm | cm | m | inch | ft");
          }
          break;
        }
        case "CLEAR":
          if (isTauriRuntime()) {
            await invoke("cad_clear_all");
            await refreshFromBackend();
          } else {
            setEntities([]);
          }
          setSelectedIds(new Set());
          appendLog("Cleared Model Space (UNDO to restore).");
          break;
        case "SELECT":
          setTool("select");
          setDraftPoints([]);
          break;
        default:
          appendLog(`Unknown command "${trimmed}". Try: L, PL, C, A, REC, E, LA, Z, P, U, REDO, UNITS.`);
      }
    },
    [
      acceptPoint,
      appendLog,
      camera,
      commitEntity,
      cursorWorld.x,
      cursorWorld.y,
      deleteSelected,
      draftPoints,
      finishActiveCommand,
      handleRedo,
      handleUndo,
      lastCommand,
      polarRayAngle,
      refreshFromBackend,
      selectedIds.size,
      tool,
      units,
      zoomToExtents,
    ]
  );

  // Global AutoCAD F-key & keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.tagName === "SELECT";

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
        setDraftPoints([]);
        setTool("select");
        setSelectedIds(new Set());
        setSelectBox(null);
        setCtxMenu(null);
        setPolarRayAngle(null);
        return;
      }
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        void handleRedo();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedIds.size > 0) {
          e.preventDefault();
          void deleteSelected();
        }
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        void startCommand("");
        return;
      }
      // Typing any letter/number focuses the AutoCAD Command Line seamlessly!
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        cmdInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteSelected, handleRedo, handleUndo, selectedIds.size, startCommand]);

  // High-FPS Canvas2D Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Classic AutoCAD dark Model Space background
    ctx.fillStyle = "#11141B";
    ctx.fillRect(0, 0, w, h);

    // 2. Adaptive Infinite Grid (F7)
    if (showGrid) {
      let step = 1;
      while (step * camera.scale < 18) step *= 5;
      while (step * camera.scale > 95) step /= 5;
      const majorStep = step * 5;
      const minX = camera.cx - (w * 0.5) / camera.scale;
      const maxX = camera.cx + (w * 0.5) / camera.scale;
      const minY = camera.cy - (h * 0.5) / camera.scale;
      const maxY = camera.cy + (h * 0.5) / camera.scale;

      const startX = Math.floor(minX / step) * step;
      const startY = Math.floor(minY / step) * step;

      ctx.lineWidth = 1;
      for (let x = startX; x <= maxX; x += step) {
        const sx = Math.round(w * 0.5 + (x - camera.cx) * camera.scale) + 0.5;
        const isMajor = Math.abs(Math.round(x / majorStep) * majorStep - x) < step * 0.01;
        ctx.strokeStyle = isMajor ? "rgba(148,163,184,0.14)" : "rgba(148,163,184,0.06)";
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
        ctx.stroke();
      }
      for (let y = startY; y <= maxY; y += step) {
        const sy = Math.round(h * 0.5 - (y - camera.cy) * camera.scale) + 0.5;
        const isMajor = Math.abs(Math.round(y / majorStep) * majorStep - y) < step * 0.01;
        ctx.strokeStyle = isMajor ? "rgba(148,163,184,0.14)" : "rgba(148,163,184,0.06)";
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(w, sy);
        ctx.stroke();
      }
    }

    // 3. UCS Origin Axes (Red X, Green Y)
    const origin = worldToScreen({ x: 0, y: 0 }, w, h);
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = "rgba(239, 68, 68, 0.55)";
    ctx.beginPath();
    ctx.moveTo(0, origin.y);
    ctx.lineTo(w, origin.y);
    ctx.stroke();
    ctx.strokeStyle = "rgba(34, 197, 94, 0.55)";
    ctx.beginPath();
    ctx.moveTo(origin.x, 0);
    ctx.lineTo(origin.x, h);
    ctx.stroke();

    // 4. Render Visible Entities
    for (const ent of entities) {
      const layer = layerMap.get(ent.layer);
      if (layer && (!layer.on || layer.frozen)) continue;
      const isSel = selectedIds.has(ent.id);
      const col =
        ent.color.kind === "rgb"
          ? rgbStr([ent.color.r, ent.color.g, ent.color.b])
          : layer
          ? rgbStr(layer.color)
          : "#E6ECF5";
      const lt = ent.linetype ?? layer?.linetype ?? "continuous";
      const lwMm = ent.lineweight_mm ?? layer?.lineweight_mm ?? 0.25;

      ctx.strokeStyle = isSel ? "#38BDF8" : col;
      ctx.lineWidth = isSel ? 2.4 : showLineweight ? Math.max(1, lwMm * 5.5) : 1.35;
      ctx.setLineDash(isSel ? [6, 3] : linetypeDash(lt, ent.ltscale));

      const g = ent.geom;
      ctx.beginPath();
      if (g.type === "line") {
        const a = worldToScreen(g.start, w, h);
        const b = worldToScreen(g.end, w, h);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      } else if (g.type === "polyline" && g.vertices.length > 0) {
        const p0 = worldToScreen(g.vertices[0], w, h);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < g.vertices.length; i++) {
          const pi = worldToScreen(g.vertices[i], w, h);
          ctx.lineTo(pi.x, pi.y);
        }
        if (g.closed) ctx.closePath();
      } else if (g.type === "circle") {
        const c = worldToScreen(g.center, w, h);
        ctx.arc(c.x, c.y, g.radius * camera.scale, 0, Math.PI * 2);
      } else if (g.type === "arc") {
        const c = worldToScreen(g.center, w, h);
        // Y-up to Canvas Y-down flips angles
        ctx.arc(c.x, c.y, g.radius * camera.scale, -g.start_angle, -g.end_angle, true);
      } else if (g.type === "point") {
        const p = worldToScreen(g.pos, w, h);
        ctx.moveTo(p.x - 4, p.y);
        ctx.lineTo(p.x + 4, p.y);
        ctx.moveTo(p.x, p.y - 4);
        ctx.lineTo(p.x, p.y + 4);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 5. Polar Tracking Ray (F10)
    if (polarRayAngle !== null && draftPoints.length > 0) {
      const base = worldToScreen(draftPoints[draftPoints.length - 1], w, h);
      const len = Math.max(w, h) * 1.5;
      ctx.strokeStyle = "rgba(34, 197, 94, 0.55)";
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(base.x - Math.cos(polarRayAngle) * len, base.y + Math.sin(polarRayAngle) * len);
      ctx.lineTo(base.x + Math.cos(polarRayAngle) * len, base.y - Math.sin(polarRayAngle) * len);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 6. Live Rubber-band Preview for Active Tool
    const effCursor = activeSnap ? activeSnap.point : cursorWorld;
    if (draftPoints.length > 0) {
      ctx.strokeStyle = "#00E5E5";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (tool === "line") {
        const a = worldToScreen(draftPoints[0], w, h);
        const b = worldToScreen(effCursor, w, h);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      } else if (tool === "polyline") {
        const p0 = worldToScreen(draftPoints[0], w, h);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < draftPoints.length; i++) {
          const pi = worldToScreen(draftPoints[i], w, h);
          ctx.lineTo(pi.x, pi.y);
        }
        const curS = worldToScreen(effCursor, w, h);
        ctx.lineTo(curS.x, curS.y);
      } else if (tool === "circle") {
        const c = worldToScreen(draftPoints[0], w, h);
        const r = Math.hypot(effCursor.x - draftPoints[0].x, effCursor.y - draftPoints[0].y);
        ctx.arc(c.x, c.y, r * camera.scale, 0, Math.PI * 2);
      } else if (tool === "arc") {
        if (draftPoints.length === 1) {
          const a = worldToScreen(draftPoints[0], w, h);
          const b = worldToScreen(effCursor, w, h);
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        } else {
          const arc = arcFromThreePoints(draftPoints[0], draftPoints[1], effCursor);
          if (arc) {
            const c = worldToScreen(arc.center, w, h);
            ctx.arc(c.x, c.y, arc.radius * camera.scale, -arc.start_angle, -arc.end_angle, true);
          }
        }
      } else if (tool === "rectangle") {
        const p0 = worldToScreen(draftPoints[0], w, h);
        const p1 = worldToScreen(effCursor, w, h);
        ctx.rect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 7. Window (Blue Solid) vs Crossing (Green Dashed) Selection Box
    if (selectBox) {
      const a = worldToScreen(selectBox.start, w, h);
      const b = worldToScreen(selectBox.end, w, h);
      const isCrossing = selectBox.end.x < selectBox.start.x;
      ctx.fillStyle = isCrossing ? "rgba(34,197,94,0.12)" : "rgba(56,189,248,0.14)";
      ctx.strokeStyle = isCrossing ? "#22C55E" : "#38BDF8";
      ctx.lineWidth = 1.25;
      ctx.setLineDash(isCrossing ? [6, 4] : []);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([]);
    }

    // 8. AutoCAD Geometric OSNAP Marker + Tooltip
    if (osnapEnabled && activeSnap) {
      const sp = worldToScreen(activeSnap.point, w, h);
      ctx.strokeStyle = "#22C55E";
      ctx.lineWidth = 2;
      const r = 6;
      ctx.beginPath();
      switch (activeSnap.kind) {
        case "endpoint":
          ctx.rect(sp.x - r, sp.y - r, r * 2, r * 2);
          break;
        case "midpoint":
          ctx.moveTo(sp.x, sp.y - r);
          ctx.lineTo(sp.x + r, sp.y + r);
          ctx.lineTo(sp.x - r, sp.y + r);
          ctx.closePath();
          break;
        case "center":
          ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
          break;
        case "quadrant":
          ctx.moveTo(sp.x, sp.y - r);
          ctx.lineTo(sp.x + r, sp.y);
          ctx.lineTo(sp.x, sp.y + r);
          ctx.lineTo(sp.x - r, sp.y);
          ctx.closePath();
          break;
        case "intersection":
          ctx.moveTo(sp.x - r, sp.y - r);
          ctx.lineTo(sp.x + r, sp.y + r);
          ctx.moveTo(sp.x + r, sp.y - r);
          ctx.lineTo(sp.x - r, sp.y + r);
          break;
        case "perpendicular":
          ctx.moveTo(sp.x - r, sp.y + r);
          ctx.lineTo(sp.x + r, sp.y + r);
          ctx.moveTo(sp.x, sp.y - r);
          ctx.lineTo(sp.x, sp.y + r);
          break;
        default:
          ctx.arc(sp.x, sp.y, r * 0.7, 0, Math.PI * 2);
      }
      ctx.stroke();

      ctx.fillStyle = "rgba(15,23,42,0.9)";
      ctx.fillRect(sp.x + 10, sp.y - 20, 82, 17);
      ctx.fillStyle = "#86EFAC";
      ctx.font = '10.5px "Exo 2", monospace';
      ctx.fillText(activeSnap.kind.toUpperCase(), sp.x + 14, sp.y - 8);
    }

    // 9. Full-Screen AutoCAD Crosshair + Pickbox + Dynamic Input (F12)
    if (cursorScreen) {
      const { x: mx, y: my } = cursorScreen;
      ctx.strokeStyle = "rgba(226, 232, 240, 0.42)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(my) + 0.5);
      ctx.lineTo(w, Math.round(my) + 0.5);
      ctx.moveTo(Math.round(mx) + 0.5, 0);
      ctx.lineTo(Math.round(mx) + 0.5, h);
      ctx.stroke();

      if (tool === "select" || tool === "erase") {
        ctx.strokeStyle = "rgba(248, 250, 252, 0.85)";
        ctx.strokeRect(mx - 5, my - 5, 10, 10);
      }

      if (dynamicInput) {
        const base = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
        let label = `${effCursor.x.toFixed(2)}, ${effCursor.y.toFixed(2)} ${units}`;
        if (base) {
          const dist = Math.hypot(effCursor.x - base.x, effCursor.y - base.y);
          const deg = (((Math.atan2(effCursor.y - base.y, effCursor.x - base.x) * 180) / Math.PI) + 360) % 360;
          label = `${dist.toFixed(2)} ${units}  ∠${deg.toFixed(1)}°`;
        }
        ctx.font = '11px "Exo 2", monospace';
        const tw = ctx.measureText(label).width + 14;
        ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
        ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
        ctx.lineWidth = 1;
        ctx.fillRect(mx + 14, my + 14, tw, 21);
        ctx.strokeRect(mx + 14, my + 14, tw, 21);
        ctx.fillStyle = "#E2E8F0";
        ctx.fillText(label, mx + 21, my + 28);
      }
    }

    ctx.restore();
  }, [
    activeSnap,
    camera,
    cursorScreen,
    cursorWorld,
    draftPoints,
    dynamicInput,
    entities,
    layerMap,
    osnapEnabled,
    polarRayAngle,
    selectBox,
    selectedIds,
    showGrid,
    showLineweight,
    tool,
    units,
    worldToScreen,
  ]);

  // Pointer interactions on the Drafting Canvas
  const handlePointerMove = async (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    setCursorScreen({ x: sx, y: sy });

    if (panDragRef.current.active) {
      const dx = (sx - panDragRef.current.sx) / camera.scale;
      const dy = (sy - panDragRef.current.sy) / camera.scale;
      setCamera((c) => ({ ...c, cx: panDragRef.current.origCx - dx, cy: panDragRef.current.origCy + dy }));
      return;
    }

    const rawWorld = screenToWorld(sx, sy, rect.width, rect.height);
    const base = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
    const { pt: constrained, polarAngle } = constrainPoint(rawWorld, base);
    setCursorWorld(constrained);
    setPolarRayAngle(polarAngle);

    if (selectBox) {
      setSelectBox((sb) => (sb ? { ...sb, end: rawWorld } : null));
    }

    if (osnapEnabled && isTauriRuntime() && tool !== "pan") {
      try {
        const snap = await invoke<SnapResult | null>("cad_snap_point", {
          x: rawWorld.x,
          y: rawWorld.y,
          radius: 14 / camera.scale,
          fromX: base?.x ?? null,
          fromY: base?.y ?? null,
          mask: osnapMask,
        });
        setActiveSnap(snap);
      } catch {
        setActiveSnap(null);
      }
    } else {
      setActiveSnap(null);
    }
  };

  const handlePointerDown = async (e: React.PointerEvent<HTMLCanvasElement>) => {
    setCtxMenu(null);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // Middle mouse button or Pan tool -> Pan
    if (e.button === 1 || (e.button === 0 && tool === "pan")) {
      e.preventDefault();
      panDragRef.current = { active: true, sx, sy, origCx: camera.cx, origCy: camera.cy };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;

    const rawWorld = screenToWorld(sx, sy, rect.width, rect.height);
    const base = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
    const { pt: constrained } = constrainPoint(rawWorld, base);
    const pt = osnapEnabled && activeSnap ? activeSnap.point : constrained;

    if (tool === "select" || tool === "zoom_window") {
      setSelectBox({ start: rawWorld, end: rawWorld });
      return;
    }

    if (tool === "erase") {
      const tol = 10 / camera.scale;
      const hit = entities.find((ent) => {
        const g = ent.geom;
        if (g.type === "line") {
          const dx = g.end.x - g.start.x;
          const dy = g.end.y - g.start.y;
          const l2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((rawWorld.x - g.start.x) * dx + (rawWorld.y - g.start.y) * dy) / l2));
          return Math.hypot(rawWorld.x - (g.start.x + t * dx), rawWorld.y - (g.start.y + t * dy)) <= tol;
        }
        if (g.type === "circle" || g.type === "arc") {
          return Math.abs(Math.hypot(rawWorld.x - g.center.x, rawWorld.y - g.center.y) - g.radius) <= tol;
        }
        if (g.type === "polyline") {
          return g.vertices.some((v) => Math.hypot(rawWorld.x - v.x, rawWorld.y - v.y) <= tol * 1.5);
        }
        return false;
      });
      if (hit) {
        if (isTauriRuntime()) {
          await invoke("cad_delete_entities", { ids: [hit.id] });
          await refreshFromBackend();
        } else {
          setEntities((prev) => prev.filter((x) => x.id !== hit.id));
        }
      }
      return;
    }

    await acceptPoint(pt);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current.active) {
      panDragRef.current.active = false;
      try {
        canvasRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    if (selectBox) {
      const minX = Math.min(selectBox.start.x, selectBox.end.x);
      const maxX = Math.max(selectBox.start.x, selectBox.end.x);
      const minY = Math.min(selectBox.start.y, selectBox.end.y);
      const maxY = Math.max(selectBox.start.y, selectBox.end.y);
      const isCrossing = selectBox.end.x < selectBox.start.x;
      const canvas = canvasRef.current;

      if (tool === "zoom_window" && canvas && maxX - minX > 1e-4 && maxY - minY > 1e-4) {
        prevCameraRef.current = camera;
        const scale = Math.min((canvas.clientWidth * 0.9) / (maxX - minX), (canvas.clientHeight * 0.9) / (maxY - minY));
        setCamera({ cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5, scale });
        setTool("select");
      } else if (tool === "select") {
        const tol = 8 / camera.scale;
        const nextSel = new Set<number>(e.shiftKey ? selectedIds : []);
        for (const ent of entities) {
          const g = ent.geom;
          let bx0 = 0, by0 = 0, bx1 = 0, by1 = 0;
          if (g.type === "line") {
            bx0 = Math.min(g.start.x, g.end.x); bx1 = Math.max(g.start.x, g.end.x);
            by0 = Math.min(g.start.y, g.end.y); by1 = Math.max(g.start.y, g.end.y);
          } else if (g.type === "circle" || g.type === "arc") {
            bx0 = g.center.x - g.radius; bx1 = g.center.x + g.radius;
            by0 = g.center.y - g.radius; by1 = g.center.y + g.radius;
          } else if (g.type === "polyline" && g.vertices.length > 0) {
            bx0 = Math.min(...g.vertices.map((v) => v.x)); bx1 = Math.max(...g.vertices.map((v) => v.x));
            by0 = Math.min(...g.vertices.map((v) => v.y)); by1 = Math.max(...g.vertices.map((v) => v.y));
          } else if (g.type === "point") {
            bx0 = bx1 = g.pos.x; by0 = by1 = g.pos.y;
          }
          const inside = bx0 >= minX - tol && bx1 <= maxX + tol && by0 >= minY - tol && by1 <= maxY + tol;
          const overlaps = bx0 <= maxX + tol && bx1 >= minX - tol && by0 <= maxY + tol && by1 >= minY - tol;
          if (isCrossing ? overlaps : inside) {
            nextSel.add(ent.id);
          }
        }
        setSelectedIds(nextSel);
      }
      setSelectBox(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToWorld(sx, sy, rect.width, rect.height);
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextScale = Math.max(0.05, Math.min(25000, camera.scale * factor));
    const nextCx = before.x - (sx - rect.width * 0.5) / nextScale;
    const nextCy = before.y + (sy - rect.height * 0.5) / nextScale;
    setCamera({ cx: nextCx, cy: nextCy, scale: nextScale });
  };

  const updateLayer = async (updated: CadLayerDef) => {
    setLayers((prev) => prev.map((l) => (l.name === updated.name ? updated : l)));
    if (isTauriRuntime()) {
      await invoke("cad_upsert_layer", { layer: updated });
      await refreshFromBackend();
    }
  };

  const addNewLayer = async () => {
    const name = window.prompt(lang === "fa" ? "نام لایه جدید:" : "New Layer Name:", `Layer_${layers.length}`);
    if (!name || !name.trim()) return;
    const clean = name.trim();
    if (layers.some((l) => l.name === clean)) return;
    const newL: CadLayerDef = {
      name: clean,
      on: true,
      frozen: false,
      locked: false,
      color: [56, 189, 248],
      linetype: "continuous",
      lineweight_mm: 0.25,
      plot: true,
    };
    setLayers((prev) => [...prev, newL]);
    if (isTauriRuntime()) {
      await invoke("cad_upsert_layer", { layer: newL });
    }
  };

  const firstSelected = useMemo(
    () => (selectedIds.size === 1 ? entities.find((e) => selectedIds.has(e.id)) ?? null : null),
    [entities, selectedIds]
  );

  // Command autocomplete suggestion
  const autocompleteHint = useMemo(() => {
    const q = cmdInput.trim().toUpperCase();
    if (!q) return "";
    return ALL_COMMAND_NAMES.find((c) => c.startsWith(q) && c !== q) ?? "";
  }, [cmdInput]);

  return (
    <div className="drafting-shell" dir={lang === "fa" ? "rtl" : "ltr"}>
      {/* AutoCAD-style Ribbon */}
      <div className="drafting-ribbon">
        <div className="drafting-ribbon-tabs">
          {(
            [
              ["home", lang === "fa" ? "خانه (Home)" : "Home"],
              ["annotate", lang === "fa" ? "اندازه‌گذاری (Annotate)" : "Annotate"],
              ["layout", lang === "fa" ? "چیدمان (Layout)" : "Layout"],
              ["view", lang === "fa" ? "نما (View)" : "View"],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              className={`drafting-tab ${ribbonTab === id ? "active" : ""}`}
              onClick={() => setRibbonTab(id)}
            >
              {lbl}
            </button>
          ))}
          <div style={{ flex: 1 }} />
          <label className="drafting-inline-field">
            <span>{lang === "fa" ? "واحد:" : "Units:"}</span>
            <select
              className="select"
              value={units}
              onChange={(e) => void startCommand(`UNITS ${e.target.value}`)}
            >
              <option value="mm">mm</option>
              <option value="cm">cm</option>
              <option value="m">m</option>
              <option value="inch">inch</option>
              <option value="ft">ft</option>
            </select>
          </label>
          <label className="drafting-inline-field">
            <span>{lang === "fa" ? "لایه:" : "Layer:"}</span>
            <select
              className="select"
              value={currentLayer}
              onChange={async (e) => {
                setCurrentLayer(e.target.value);
                if (isTauriRuntime()) await invoke("cad_set_current_layer", { name: e.target.value });
              }}
            >
              {layers.map((l) => (
                <option key={l.name} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="drafting-ribbon-bar">
          {ribbonTab === "home" && (
            <>
              <div className="drafting-group">
                <button className={`btn ${tool === "select" ? "active" : ""}`} onClick={() => void startCommand("SELECT")}>
                  ↖ {lang === "fa" ? "انتخاب" : "Select"}
                </button>
                <button className={`btn ${tool === "line" ? "active" : ""}`} onClick={() => void startCommand("LINE")}>
                  ╱ {lang === "fa" ? "خط (L)" : "Line (L)"}
                </button>
                <button className={`btn ${tool === "polyline" ? "active" : ""}`} onClick={() => void startCommand("POLYLINE")}>
                  ⟋ {lang === "fa" ? "پلی‌لاین (PL)" : "Polyline (PL)"}
                </button>
                <button className={`btn ${tool === "circle" ? "active" : ""}`} onClick={() => void startCommand("CIRCLE")}>
                  ◯ {lang === "fa" ? "دایره (C)" : "Circle (C)"}
                </button>
                <button className={`btn ${tool === "arc" ? "active" : ""}`} onClick={() => void startCommand("ARC")}>
                  ◠ {lang === "fa" ? "کمان (A)" : "Arc (A)"}
                </button>
                <button className={`btn ${tool === "rectangle" ? "active" : ""}`} onClick={() => void startCommand("RECTANGLE")}>
                  ▭ {lang === "fa" ? "مستطیل (REC)" : "Rect (REC)"}
                </button>
              </div>
              <div className="drafting-group">
                <button className={`btn ${tool === "erase" ? "active" : ""}`} onClick={() => void startCommand("ERASE")}>
                  🧹 {lang === "fa" ? "حذف (E)" : "Erase (E)"}
                </button>
                <button className="btn" disabled={!canUndo} onClick={() => void handleUndo()}>
                  ↶ {lang === "fa" ? "بازگشت (U)" : "Undo"}
                </button>
                <button className="btn" disabled={!canRedo} onClick={() => void handleRedo()}>
                  ↷ {lang === "fa" ? "تکرار" : "Redo"}
                </button>
              </div>
              <div className="drafting-group">
                <button className={`btn ${sidePanel === "layers" ? "active" : ""}`} onClick={() => setSidePanel((p) => (p === "layers" ? null : "layers"))}>
                  ☰ {lang === "fa" ? "لایه‌ها (LA)" : "Layers (LA)"}
                </button>
                <button className={`btn ${sidePanel === "properties" ? "active" : ""}`} onClick={() => setSidePanel((p) => (p === "properties" ? null : "properties"))}>
                  ⚙ {lang === "fa" ? "مشخصات" : "Properties"}
                </button>
              </div>
            </>
          )}
          {ribbonTab === "view" && (
            <div className="drafting-group">
              <button className="btn" onClick={() => void zoomToExtents()}>
                ⊞ {lang === "fa" ? "نمای کامل (ZE)" : "Zoom Extents (ZE)"}
              </button>
              <button className={`btn ${tool === "zoom_window" ? "active" : ""}`} onClick={() => void startCommand("ZW")}>
                🔍 {lang === "fa" ? "زوم پنجره‌ای (ZW)" : "Zoom Window (ZW)"}
              </button>
              <button className="btn" onClick={() => void startCommand("ZP")}>
                ↩ {lang === "fa" ? "نمای قبلی (ZP)" : "Zoom Prev (ZP)"}
              </button>
              <button className={`btn ${tool === "pan" ? "active" : ""}`} onClick={() => void startCommand("PAN")}>
                ✋ {lang === "fa" ? "جابه‌جایی (P)" : "Pan (P)"}
              </button>
            </div>
          )}
          {(ribbonTab === "annotate" || ribbonTab === "layout") && (
            <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "4px 8px" }}>
              {ribbonTab === "annotate"
                ? lang === "fa"
                  ? "ابزارهای Dimension / MText / Leader در Milestone 2 و 3 فعال می‌شوند."
                  : "Dimension / MText / Leader tools arrive in Milestone 2 & 3."
                : lang === "fa"
                ? "فضای کاغذ (Paper Space)، Viewport با مقیاس 1:50 / 1:100 و Plot PDF در Milestone 3 اضافه می‌شود."
                : "Paper Space Layouts, scaled Viewports (1:50 / 1:100) & Vector PDF Plot arrive in Milestone 3."}
            </div>
          )}
        </div>
      </div>

      {/* Main Drafting Body: Canvas + Collapsible Layer/Properties Panel */}
      <div className="drafting-body">
        <div className="drafting-canvas-wrap" ref={wrapRef}>
          <canvas
            ref={canvasRef}
            className="drafting-canvas"
            onPointerMove={(e) => void handlePointerMove(e)}
            onPointerDown={(e) => void handlePointerDown(e)}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => setCursorScreen(null)}
            onWheel={handleWheel}
            onContextMenu={(e) => {
              e.preventDefault();
              if (tool !== "select" && draftPoints.length > 0) {
                void finishActiveCommand(false);
              } else {
                setCtxMenu({ x: e.clientX, y: e.clientY });
              }
            }}
          />

          {/* Simple ViewCube */}
          <div className="drafting-viewcube" dir="ltr">
            <div className="vc-dir vc-n">N</div>
            <button className="vc-face" title="Top Plan View / Zoom Extents" onClick={() => void zoomToExtents()}>
              TOP
            </button>
            <div className="vc-dir vc-s">S</div>
          </div>

          {/* Right-Click Context Menu */}
          {ctxMenu && (
            <div
              className="drafting-ctx-menu"
              style={{ left: ctxMenu.x, top: ctxMenu.y }}
              onMouseLeave={() => setCtxMenu(null)}
            >
              <button onClick={() => { setCtxMenu(null); void startCommand(lastCommand); }}>
                ↻ {lang === "fa" ? `تکرار ${lastCommand}` : `Repeat ${lastCommand}`}
              </button>
              <button onClick={() => { setCtxMenu(null); void zoomToExtents(); }}>
                ⊞ {lang === "fa" ? "نمای کامل (ZE)" : "Zoom Extents"}
              </button>
              {selectedIds.size > 0 && (
                <button onClick={() => { setCtxMenu(null); void deleteSelected(); }}>
                  🧹 {lang === "fa" ? "حذف انتخاب‌شده‌ها" : "Erase Selected"}
                </button>
              )}
              <button onClick={() => { setCtxMenu(null); setTool("select"); setDraftPoints([]); }}>
                ✕ {lang === "fa" ? "لغو (Esc)" : "Cancel"}
              </button>
            </div>
          )}
        </div>

        {/* Right/Left Collapsible Panel: Layer Manager or Properties */}
        {sidePanel && (
          <aside className="drafting-panel">
            {sidePanel === "layers" ? (
              <>
                <div className="drafting-panel-header">
                  <strong>{lang === "fa" ? "مدیریت لایه‌ها (Layer Manager)" : "Layer Manager"}</strong>
                  <button className="btn" onClick={() => void addNewLayer()}>
                    + {lang === "fa" ? "جدید" : "New"}
                  </button>
                </div>
                <div className="drafting-layer-list">
                  {layers.map((l) => (
                    <div
                      key={l.name}
                      className={`drafting-layer-row ${currentLayer === l.name ? "current" : ""}`}
                      onClick={async () => {
                        setCurrentLayer(l.name);
                        if (isTauriRuntime()) await invoke("cad_set_current_layer", { name: l.name });
                      }}
                    >
                      <input
                        type="color"
                        value={rgbToHex(l.color)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => void updateLayer({ ...l, color: hexToRgb(e.target.value) })}
                        style={{ width: 20, height: 20, border: "none", background: "transparent", cursor: "pointer" }}
                      />
                      <span className="drafting-layer-name">{l.name}</span>
                      <button
                        title="On/Off"
                        className={`mini-flag ${l.on ? "on" : ""}`}
                        onClick={(e) => { e.stopPropagation(); void updateLayer({ ...l, on: !l.on }); }}
                      >
                        💡
                      </button>
                      <button
                        title="Freeze"
                        className={`mini-flag ${l.frozen ? "warn" : ""}`}
                        onClick={(e) => { e.stopPropagation(); void updateLayer({ ...l, frozen: !l.frozen }); }}
                      >
                        ❄
                      </button>
                      <button
                        title="Lock"
                        className={`mini-flag ${l.locked ? "warn" : ""}`}
                        onClick={(e) => { e.stopPropagation(); void updateLayer({ ...l, locked: !l.locked }); }}
                      >
                        {l.locked ? "🔒" : "🔓"}
                      </button>
                      <select
                        className="select"
                        style={{ width: 72, fontSize: 10.5, padding: "1px 3px" }}
                        value={l.linetype}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => void updateLayer({ ...l, linetype: e.target.value as CadLinetype })}
                      >
                        <option value="continuous">Cont</option>
                        <option value="dashed">Dash</option>
                        <option value="center">Center</option>
                        <option value="hidden">Hidden</option>
                        <option value="dash_dot">DashDot</option>
                      </select>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="drafting-panel-header">
                  <strong>{lang === "fa" ? "مشخصات (Properties)" : "Properties"}</strong>
                </div>
                <div style={{ padding: 10, fontSize: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                  {firstSelected ? (
                    <>
                      <div>ID: <code>#{firstSelected.id}</code></div>
                      <div>Type: <strong>{firstSelected.geom.type.toUpperCase()}</strong></div>
                      <div>Layer: <strong>{firstSelected.layer}</strong></div>
                      <div>
                        Length: <strong>{entityLength(firstSelected.geom).toFixed(3)} {units}</strong>
                      </div>
                      {firstSelected.geom.type === "circle" && (
                        <div>Radius: <strong>{firstSelected.geom.radius.toFixed(3)} {units}</strong></div>
                      )}
                    </>
                  ) : (
                    <div style={{ color: "var(--text-muted)" }}>
                      {selectedIds.size > 1
                        ? `${selectedIds.size} ${lang === "fa" ? "موجودیت انتخاب شده" : "entities selected"}`
                        : lang === "fa"
                        ? "موجودیتی انتخاب نشده است."
                        : "No selection."}
                    </div>
                  )}
                </div>
              </>
            )}
          </aside>
        )}
      </div>

      {/* AutoCAD Command Line */}
      <div className="drafting-cli" dir="ltr">
        <div className="drafting-cli-log">
          {cmdLog.slice(-3).map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
        <form
          className="drafting-cli-row"
          onSubmit={(e) => {
            e.preventDefault();
            const val = cmdInput;
            setCmdInput("");
            void startCommand(val);
          }}
        >
          <span className="drafting-cli-prompt">
            {tool === "select" ? "Command:" : `${tool.toUpperCase()}:`}
          </span>
          <input
            ref={cmdInputRef}
            className="drafting-cli-input"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Tab" && autocompleteHint) {
                e.preventDefault();
                setCmdInput(autocompleteHint);
              } else if (e.key === "ArrowUp" && cmdHistory.length > 0) {
                e.preventDefault();
                const idx = Math.min(cmdHistory.length - 1, cmdHistIdx + 1);
                setCmdHistIdx(idx);
                setCmdInput(cmdHistory[idx]);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                if (cmdHistIdx <= 0) {
                  setCmdHistIdx(-1);
                  setCmdInput("");
                } else {
                  const idx = cmdHistIdx - 1;
                  setCmdHistIdx(idx);
                  setCmdInput(cmdHistory[idx]);
                }
              }
            }}
            placeholder={
              autocompleteHint
                ? `Tab → ${autocompleteHint}`
                : "Type command (L, PL, C, A, REC, E, LA, Z, U) or coords (10,20 | @5,0 | @10<45 | 5)"
            }
          />
        </form>
      </div>

      {/* AutoCAD Status Bar */}
      <div className="drafting-statusbar" dir="ltr">
        <span className="drafting-coords">
          X: {cursorWorld.x.toFixed(3)} &nbsp; Y: {cursorWorld.y.toFixed(3)} &nbsp; ({units})
        </span>
        <span style={{ opacity: 0.65 }}>Model Space • {entities.length} obj</span>
        <div style={{ flex: 1 }} />
        <button className={`st-toggle ${showGrid ? "active" : ""}`} onClick={() => setShowGrid((v) => !v)}>GRID (F7)</button>
        <button className={`st-toggle ${gridSnap ? "active" : ""}`} onClick={() => setGridSnap((v) => !v)}>SNAP (F9)</button>
        <button className={`st-toggle ${ortho ? "active" : ""}`} onClick={() => setOrtho((v) => !v)}>ORTHO (F8)</button>
        <button className={`st-toggle ${polar ? "active" : ""}`} onClick={() => setPolar((v) => !v)}>POLAR (F10)</button>
        <button className={`st-toggle ${osnapEnabled ? "active" : ""}`} onClick={() => setOsnapEnabled((v) => !v)}>OSNAP (F3)</button>
        <button className={`st-toggle ${dynamicInput ? "active" : ""}`} onClick={() => setDynamicInput((v) => !v)}>DYN (F12)</button>
        <button className={`st-toggle ${showLineweight ? "active" : ""}`} onClick={() => setShowLineweight((v) => !v)}>LWT</button>
      </div>
    </div>
  );
};
