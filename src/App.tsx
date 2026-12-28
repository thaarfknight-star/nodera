import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import logoImg from "./assets/nodera-logo.png";
import pkg from "../package.json";
import { FileBackstage, type BackstageTab } from "./components/FileBackstage";
import { ConnectedPortVisual, getCameraLensOrigin, StencilRenderer } from "./components/StencilRenderer";
import { ChangelogChangesView, WhatsNewModal } from "./components/WhatsNewModal";
import { markVersionSeen, parseRemoteReleaseNotes, shouldShowWhatsNew } from "./data/changelog";
import { CadEntitiesRenderer, renderSingleCadEntity } from "./components/CadEntitiesRenderer";
import { DraftingWorkspace, type CadSwitchTopologyItem } from "./components/DraftingWorkspace";
import { Viewport3DWorkspace } from "./components/Viewport3DWorkspace";
import type { ExternalScene3D, SavedPlan2D } from "./three/types";
import { FloorPlanImage } from "./components/FloorPlanImage";
import { ZoomControls } from "./components/ZoomControls";
import { AiAutoDesignerModal } from "./components/AiAutoDesignerModal";
import { EquipmentCalculatorModal } from "./components/EquipmentCalculatorModal";
import { NoderaStartScreen, START_SCREEN_DISMISSED_KEY } from "./components/NoderaStartScreen";
import type { EquipmentCalculationResult } from "./editor/equipmentCalculator";
import { openBrandedPdfReport, PlacedFloorMapImage } from "./editor/brandedExport";
import type { AiFullDesignPlan, AiRecommendedCameraKind } from "./editor/aiTypes";
import { clearCachedPdf, hasCachedPdf, renderPdfFloorPlanPage } from "./editor/pdfFloorPlan";
import { renderDwgFloorPlan } from "./editor/dwgRenderer";
import {
  alignShapes,
  CABLE_TYPE_OPTIONS,
  cableDefaultSpeed,
  cableTypeToLinkMedia,
  cableVisualStyle,
  clampZoom,
  computeFitCamera,
  computeWheelZoom,
  detectCableTypeLocal,
  distributeShapes,
  findNearestPort,
  findOrthogonalCrossings,
  formatConnectorLabel,
  formatDisplayDigits,
  getWirelessCoverageRadiusPx,
  isWirelessCapableShape,
  WIRELESS_BANDS,
  WIRELESS_SECURITIES,
  formatZoomPercent,
  isRackCabinet,
  MAX_ZOOM,
  mediaStyle,
  MIN_ZOOM,
  positiveMod,
  rectsIntersect,
  resolveEffectiveCableType,
  routePageConnectorsLocal,
  screenToWorld,
  snapToGrid,
  snapUnitToRackLocal,
  stepZoom,
  summarizeRackLocal,
  zoomAroundPoint,
  zoomToPreset,
} from "./editor/geometry";
import {
  beginTransaction,
  commitChange,
  createHistory,
  endTransaction,
  redoHistory,
  resetHistory,
  undoHistory,
} from "./editor/history";
import type {
  BomRow,
  CableType,
  CadEntity,
  CadEntityKind,
  Camera,
  CameraNvrTestRow,
  Connector,
  DetectedCableInfo,
  DeviceRole,
  LinkEvaluation,
  NetworkIssue,
  NetworkValidationReport,
  PingResult,
  ConnectorKind,
  DocumentModel,
  EquipmentMeta,
  FloorPlanUnderlay,
  GridConfig,
  LinkMedia,
  Page,
  Point,
  PortDef,
  Rect,
  Shape,
  ShapeKind,
  StencilCategory,
  StencilDef,
  TemplateInfo,
  UpdateInfo,
} from "./editor/types";

type Tool = "select" | "pan" | "connect" | "rect" | "ellipse" | "diamond" | "text" | "stencil";
type MenuKey = "file" | "edit" | "export" | null;
type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type SettingsTab = "appearance" | "canvas" | "cli" | "updates" | "about";

const APP_VERSION: string = pkg.version;
const RECENT_FILES_KEY = "nodera.recentFiles.v1";
const SETTINGS_KEY = "nodera.settings.v1";

interface PersistedSettings {
  lang: "fa" | "en";
  themeMode: "dark" | "light";
  themeStyle: "gradient" | "simple";
  persianDigits: boolean;
  grid: GridConfig;
}

const DEFAULT_SETTINGS: PersistedSettings = {
  lang: "en",
  themeMode: "dark",
  themeStyle: "gradient",
  persianDigits: false,
  grid: {
    visible: true,
    snap_enabled: true,
    spacing: 20,
    show_rulers: true,
    show_guides: true,
  },
};

function loadSettings(): PersistedSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const p = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      lang: p.lang === "fa" ? "fa" : "en",
      themeMode: p.themeMode === "light" ? "light" : "dark",
      themeStyle: p.themeStyle === "simple" ? "simple" : "gradient",
      persianDigits: typeof p.persianDigits === "boolean" ? p.persianDigits : p.lang === "fa",
      grid: {
        visible: p.grid?.visible ?? true,
        snap_enabled: p.grid?.snap_enabled ?? true,
        spacing: typeof p.grid?.spacing === "number" && p.grid.spacing >= 8 ? p.grid.spacing : 20,
        show_rulers: p.grid?.show_rulers ?? true,
        show_guides: p.grid?.show_guides ?? true,
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(s: PersistedSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore storage errors
  }
}

function createBlankDocument(grid: GridConfig): DocumentModel {
  return {
    schema_version: 1,
    title: "Untitled Diagram",
    pages: [
      {
        id: 1,
        name: "صفحه ۱ / Page 1",
        layers: [{ id: 1, name: "Layer 1", visible: true, locked: false }],
        shapes: [],
        connectors: [],
        camera: { pan_x: 40, pan_y: 40, zoom: 1 },
      },
    ],
    active_page_index: 0,
    grid: { ...grid },
    next_id: 10,
  };
}

function rgbaToHex(c: [number, number, number, number]): string {
  return (
    "#" +
    [c[0], c[1], c[2]]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0"))
      .join("")
  );
}

function hexToRgba(hex: string, alpha = 255): [number, number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [22, 139, 255, alpha];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    alpha,
  ];
}

function loadRecentFiles(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_FILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveRecentFile(path: string, prev: string[]): string[] {
  const next = [path, ...prev.filter((p) => p !== path)].slice(0, 8);
  try {
    localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

const CATEGORIES: { key: StencilCategory | "All"; labelFa: string; labelEn: string }[] = [
  { key: "All", labelFa: "همه", labelEn: "All" },
  { key: "RackInfrastructure", labelFa: "رک و زیرساخت", labelEn: "Rack" },
  { key: "ActiveNetwork", labelFa: "شبکه اکتیو", labelEn: "Network" },
  { key: "FiberOptic", labelFa: "فیبر نوری", labelEn: "Fiber Optic" },
  { key: "Wireless", labelFa: "وایرلس و بی‌سیم", labelEn: "Wireless" },
  { key: "CctvSecurity", labelFa: "دوربین و امنیت", labelEn: "CCTV" },
  { key: "AccessControl", labelFa: "کنترل تردد", labelEn: "Access" },
  { key: "ServerStorage", labelFa: "سرور و استوریج", labelEn: "Server" },
  { key: "Endpoints", labelFa: "تجهیزات کاربر", labelEn: "Endpoints" },
];

/** Strip multi-MB floor-plan data URLs before sending a page over Tauri IPC for routing/validation. */
function stripFloorPlansForIpc(page: Page): Page {
  const hasAny = Boolean(page.floor_plan) || page.layers.some((l) => Boolean(l.floor_plan));
  if (!hasAny) return page;
  return {
    ...page,
    floor_plan: null,
    layers: page.layers.map((l) => (l.floor_plan ? { ...l, floor_plan: null } : l)),
  };
}

function isSwitchShape(s: Shape): boolean {
  const sid = (s.stencil_id || "").toLowerCase();
  if (sid.includes("switch")) return true;
  const role = String(s.meta?.device_role || "").toLowerCase();
  return role.includes("switch");
}

function isCameraShape(s: Shape): boolean {
  const sid = (s.stencil_id || "").toLowerCase();
  if (sid.includes("camera") || sid.includes("cctv_cam") || sid.startsWith("cam_")) return true;
  return Boolean(s.fov);
}

function shapeDisplayLabel(s: Shape): string {
  return (s.meta?.display_name || s.text || s.stencil_id || `#${s.id}`).trim();
}

export default function App() {
  const initialSettings = useMemo(() => loadSettings(), []);
  const [lang, setLang] = useState<"fa" | "en">(initialSettings.lang);
  const [themeMode, setThemeMode] = useState<"dark" | "light">(initialSettings.themeMode);
  const [themeStyle, setThemeStyle] = useState<"gradient" | "simple">(initialSettings.themeStyle);
  const [persianDigits, setPersianDigits] = useState<boolean>(initialSettings.persianDigits);

  const [history, setHistory] = useState(() => createHistory<DocumentModel>(createBlankDocument(initialSettings.grid)));
  const doc = history.present;
  const activePage: Page = doc.pages[Math.min(doc.active_page_index, doc.pages.length - 1)] ?? doc.pages[0];

  const [stencils, setStencils] = useState<StencilDef[]>([]);
  const [stencilsError, setStencilsError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [recentFiles, setRecentFiles] = useState<string[]>(() => loadRecentFiles());

  const [currentFilePath, setCurrentFilePath] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const isDirtyRef = useRef(false);
  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  const [isMaximized, setIsMaximized] = useState(false);
  const [showSettingsPage, setShowSettingsPage] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showEquipmentCalcModal, setShowEquipmentCalcModal] = useState(false);
  const [dontShowStartScreen, setDontShowStartScreen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(START_SCREEN_DISMISSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [showStartScreen, setShowStartScreen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(START_SCREEN_DISMISSED_KEY) !== "1";
    } catch {
      return true;
    }
  });
  const [guidedFloorFlow, setGuidedFloorFlow] = useState<{
    result: EquipmentCalculationResult;
    floorIndex: number;
    placedMaps: PlacedFloorMapImage[];
  } | null>(null);
  const [showFilePage, setShowFilePage] = useState(false);
  const [filePageTab, setFilePageTab] = useState<BackstageTab>("home");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  const [showExitModal, setShowExitModal] = useState(false);
  const [whatsNewState, setWhatsNewState] = useState<{ open: boolean; allowHistory: boolean }>(() => ({
    open: shouldShowWhatsNew(APP_VERSION),
    allowHistory: false,
  }));
  const handleCloseWhatsNew = useCallback(() => {
    markVersionSeen(APP_VERSION);
    setWhatsNewState((prev) => ({ ...prev, open: false }));
  }, []);

  // Diagram | Network mode switch + separate camera per mode
  const [editorMode, setEditorMode] = useState<"diagram" | "network" | "cad" | "3d">("diagram");
  const [loadedScene3d, setLoadedScene3d] = useState<ExternalScene3D | null>(null);
  const scene3dNonceRef = useRef<number>(0);
  const savedCameraRef = useRef<{ diagram?: Camera; network?: Camera; cad?: Camera; "3d"?: Camera }>({});
  const [netReport, setNetReport] = useState<NetworkValidationReport | null>(null);
  const [netPanelTab, setNetPanelTab] = useState<"issues" | "ping" | "cameras" | null>(null);
  const [pingMode, setPingMode] = useState(false);
  const [pingSourceId, setPingSourceId] = useState<number | null>(null);
  const [pingResult, setPingResult] = useState<PingResult | null>(null);
  const [camTestRows, setCamTestRows] = useState<CameraNvrTestRow[] | null>(null);
  const [hoveredDeviceId, setHoveredDeviceId] = useState<number | null>(null);
  const [packetAnim, setPacketAnim] = useState<{ x: number; y: number; ok: boolean; label: string } | null>(null);

  const [tool, setTool] = useState<Tool>("select");
  const [activeStencilId, setActiveStencilId] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"stencils" | "layers" | "templates">("stencils");
  const [showSidebar, setShowSidebar] = useState<boolean>(true);
  const [showInspector, setShowInspector] = useState<boolean>(true);
  const [cadSnapPt, setCadSnapPt] = useState<Point | null>(null);
  const [cmdText, setCmdText] = useState<string>("");
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [cmdHistIdx, setCmdHistIdx] = useState<number>(-1);
  const cmdInputRef = useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState<StencilCategory | "All">("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [selectedConnId, setSelectedConnId] = useState<number | null>(null);
  const [clipboard, setClipboard] = useState<Shape[]>([]);

  const [connectKind, setConnectKind] = useState<ConnectorKind>("Orthogonal");
  const [connectCableType, setConnectCableType] = useState<CableType>("Auto");
  const [pendingConnect, setPendingConnect] = useState<{ shapeId: number; portId: string } | null>(null);
  const [hoveredPort, setHoveredPort] = useState<{ shapeId: number; portId: string } | null>(null);

  const [rubberBand, setRubberBand] = useState<Rect | null>(null);
  const [guideLines, setGuideLines] = useState<{ x?: number; y?: number }>({});
  const [spacePressed, setSpacePressed] = useState(false);

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [bomRows, setBomRows] = useState<BomRow[] | null>(null);

  // Nexora-style Updater state
  const [updateState, setUpdateState] = useState<{
    open: boolean;
    info: UpdateInfo | null;
    checking: boolean;
    installing: boolean;
    installed: boolean;
    progressPct: number;
    error: string | null;
  }>({
    open: false,
    info: null,
    checking: false,
    installing: false,
    installed: false,
    progressPct: 0,
    error: null,
  });

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [readOnlyMode, setReadOnlyMode] = useState<boolean>(false);
  const [activeLayerId, setActiveLayerId] = useState<number | null>(null);
  const [renamingLayerId, setRenamingLayerId] = useState<number | null>(null);
  const [renameLayerDraft, setRenameLayerDraft] = useState<string>("");
  const [manualCableMode, setManualCableMode] = useState<boolean>(false);
  const [fovMode2D, setFovMode2D] = useState<"color" | "selected" | "wireframe" | "off">("color");
  const [manualCableWaypoints, setManualCableWaypoints] = useState<Point[]>([]);
  const [cursorWorldPt, setCursorWorldPt] = useState<Point | null>(null);
  const [cadTool, setCadTool] = useState<CadEntityKind | "eraser">("wall");
  const [cadOrtho, setCadOrtho] = useState<boolean>(true);
  const [cadWallThickness, setCadWallThickness] = useState<number>(10);
  const [cadScalePxPerM, setCadScalePxPerM] = useState<number>(40);
  const [cadDraftStart, setCadDraftStart] = useState<Point | null>(null);
  const cadDragRef = useRef<{ active: boolean; dragged: boolean; pointerId: number }>({ active: false, dragged: false, pointerId: -1 });
  const [touchMode, setTouchMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return (
      window.matchMedia?.("(pointer: coarse)")?.matches ||
      (navigator.maxTouchPoints ?? 0) > 1
    );
  });
  const activeTouchPointersRef = useRef<Map<number, Point>>(new Map());
  const activePenIdRef = useRef<number | null>(null);
  const pinchStateRef = useRef<{
    active: boolean;
    startDist: number;
    startMidScreen: Point;
    startZoom: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const dragStateRef = useRef<{
    kind: "none" | "pan" | "move" | "resize" | "rotate" | "rubber" | "floorplan" | "waypoint";
    pointerId: number;
    startScreen: Point;
    startWorld: Point;
    moved: boolean;
    origPanX: number;
    origPanY: number;
    origRects: Map<number, Rect>;
    resizeHandle?: ResizeHandle;
    resizeShapeId?: number;
    rotateShapeId?: number;
    rotateCenter?: Point;
    rotateMode?: "shape" | "fov";
    floorLayerId?: number;
    waypointConnId?: number;
    waypointIdx?: number;
    origFloorX?: number;
    origFloorY?: number;
  }>({
    kind: "none",
    pointerId: -1,
    startScreen: { x: 0, y: 0 },
    startWorld: { x: 0, y: 0 },
    moved: false,
    origPanX: 0,
    origPanY: 0,
    origRects: new Map(),
  });

  // Sync HTML theme/lang attributes AND persist settings across restarts
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    document.documentElement.dataset.theme = themeMode;
    document.documentElement.dataset.style = themeStyle;
    saveSettings({ lang, themeMode, themeStyle, persianDigits, grid: doc.grid });
  }, [lang, themeMode, themeStyle, persianDigits, doc.grid]);

  const stencilMap = useMemo(() => {
    const m = new Map<string, StencilDef>();
    for (const s of stencils) m.set(s.id, s);
    return m;
  }, [stencils]);

  const mutateDoc = useCallback((updater: (prev: DocumentModel) => DocumentModel, markDirty = true) => {
    setHistory((h) => commitChange(h, updater(h.present)));
    if (markDirty) setIsDirty(true);
  }, []);

  const mutateActivePage = useCallback(
    (updater: (page: Page, doc: DocumentModel) => Page, markDirty = true) => {
      mutateDoc((prev) => {
        const idx = Math.min(prev.active_page_index, prev.pages.length - 1);
        const pages = prev.pages.map((p, i) => (i === idx ? updater(p, prev) : p));
        return { ...prev, pages };
      }, markDirty);
    },
    [mutateDoc]
  );

  const linkEvalMap = useMemo(() => {
    const m = new Map<number, LinkEvaluation>();
    if (netReport) {
      for (const ls of netReport.link_states) m.set(ls.connector_id, ls);
    }
    return m;
  }, [netReport]);

  // Port-accurate, obstacle-aware, lane-spaced routes from Rust core (with instant local fallback during drags)
  const [rustRoutes, setRustRoutes] = useState<Map<number, Point[]>>(new Map());
  const [reconnectingEnd, setReconnectingEnd] = useState<{ connId: number; end: "from" | "to" } | null>(null);

  const routingPage = useMemo(
    () => stripFloorPlansForIpc(activePage),
    [activePage.id, activePage.shapes, activePage.connectors]
  );

  useEffect(() => {
    if (routingPage.connectors.length === 0) {
      setRustRoutes((prev) => (prev.size === 0 ? prev : new Map()));
      return;
    }
    let cancelled = false;
    invoke<Record<string, Point[]>>("route_page_connectors", { page: routingPage })
      .then((res) => {
        if (cancelled) return;
        const m = new Map<number, Point[]>();
        for (const [k, pts] of Object.entries(res)) {
          m.set(Number(k), pts);
        }
        setRustRoutes(m);
      })
      .catch(() => {
        // fallback to local router
      });
    return () => {
      cancelled = true;
    };
  }, [routingPage]);

  const localRoutes = useMemo(
    () => routePageConnectorsLocal(routingPage, stencilMap),
    [routingPage, stencilMap]
  );

  const effectiveRoutes = useMemo(() => {
    const merged = new Map<number, Point[]>();
    for (const c of activePage.connectors) {
      const rp = rustRoutes.get(c.id);
      merged.set(c.id, rp && rp.length >= 2 ? rp : localRoutes.get(c.id) ?? []);
    }
    return merged;
  }, [activePage.connectors, localRoutes, rustRoutes]);

  const cableCrossings = useMemo(
    () => findOrthogonalCrossings(effectiveRoutes),
    [effectiveRoutes]
  );

  // Build per-shape connected port visual state (plug color, link LED status, peer name)
  const connectedPortsByShape = useMemo(() => {
    const map = new Map<number, Map<string, ConnectedPortVisual>>();
    const shapeById = new Map<number, Shape>();
    for (const s of activePage.shapes) shapeById.set(s.id, s);

    const add = (sid: number, pid: string, info: ConnectedPortVisual) => {
      let inner = map.get(sid);
      if (!inner) {
        inner = new Map();
        map.set(sid, inner);
      }
      inner.set(pid, info);
    };

    for (const c of activePage.connectors) {
      const ev = linkEvalMap.get(c.id);
      const fromSh = shapeById.get(c.from.shape_id);
      const toSh = shapeById.get(c.to.shape_id);
      const status: "up" | "warning" | "down" =
        c.enabled === false || !fromSh?.meta.active || !toSh?.meta.active
          ? "down"
          : ev?.status ?? "up";
      const cableColor =
        editorMode === "network" && ev
          ? ev.status === "up"
            ? "#22C55E"
            : ev.status === "warning"
            ? "#FACC15"
            : "#EF4444"
          : rgbaToHex(c.color);

      add(c.from.shape_id, c.from.port_id, {
        connectorId: c.id,
        status,
        peerLabel: `${toSh?.text?.split("\n")[0] || `#${c.to.shape_id}`}:${c.to.port_id}`,
        cableColor,
        isSelectedCable: selectedConnId === c.id,
      });
      add(c.to.shape_id, c.to.port_id, {
        connectorId: c.id,
        status,
        peerLabel: `${fromSh?.text?.split("\n")[0] || `#${c.from.shape_id}`}:${c.from.port_id}`,
        cableColor,
        isSelectedCable: selectedConnId === c.id,
      });
    }
    return map;
  }, [activePage.connectors, activePage.shapes, editorMode, linkEvalMap, selectedConnId]);

  const runValidateNetwork = useCallback(
    async (openPanel = false) => {
      try {
        const rep = await invoke<NetworkValidationReport>("validate_network", { page: stripFloorPlansForIpc(activePage) });
        setNetReport(rep);
        if (openPanel) setNetPanelTab("issues");
      } catch (err) {
        setErrorBanner(`Network validation failed: ${String(err)}`);
      }
    },
    [activePage]
  );

  // Keep Network mode live-validated whenever page changes in Network mode
  useEffect(() => {
    if (editorMode === "network") {
      void runValidateNetwork(false);
    }
  }, [editorMode, activePage, runValidateNetwork]);

  const animatePacketAlongHops = useCallback(
    (res: PingResult) => {
      if (res.hops.length === 0) return;
      const waypoints: { x: number; y: number; ok: boolean; label: string }[] = [];
      for (let i = 0; i < res.hops.length; i++) {
        const hop = res.hops[i];
        if (hop.connector_id !== null) {
          const pts = effectiveRoutes.get(hop.connector_id);
          const conn = activePage.connectors.find((c) => c.id === hop.connector_id);
          if (pts && pts.length >= 2 && conn) {
            const forward = conn.to.shape_id === hop.shape_id;
            const ordered = forward ? pts : [...pts].reverse();
            for (const pt of ordered) {
              waypoints.push({ x: pt.x, y: pt.y, ok: hop.ok, label: hop.device_name });
            }
            continue;
          }
        }
        const sh = activePage.shapes.find((s) => s.id === hop.shape_id);
        if (sh) {
          waypoints.push({
            x: sh.rect.x + sh.rect.w * 0.5,
            y: sh.rect.y + sh.rect.h * 0.5,
            ok: hop.ok,
            label: hop.device_name,
          });
        }
      }
      if (waypoints.length === 0) return;
      let step = 0;
      const totalStepsPerSeg = 12;
      const totalFrames = Math.max(1, (waypoints.length - 1) * totalStepsPerSeg);
      const tick = () => {
        if (waypoints.length === 1) {
          setPacketAnim(waypoints[0]);
          window.setTimeout(() => setPacketAnim(null), 1600);
          return;
        }
        const seg = Math.min(waypoints.length - 2, Math.floor(step / totalStepsPerSeg));
        const t = (step % totalStepsPerSeg) / totalStepsPerSeg;
        const a = waypoints[seg];
        const b = waypoints[seg + 1];
        setPacketAnim({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          ok: b.ok,
          label: b.label,
        });
        step++;
        if (step <= totalFrames) {
          window.requestAnimationFrame(tick);
        } else {
          setPacketAnim({
            x: waypoints[waypoints.length - 1].x,
            y: waypoints[waypoints.length - 1].y,
            ok: res.success,
            label: res.success ? `OK (${res.rtt_ms ?? 2}ms)` : "FAIL",
          });
          window.setTimeout(() => setPacketAnim(null), 1800);
        }
      };
      window.requestAnimationFrame(tick);
    },
    [activePage.connectors, activePage.shapes, effectiveRoutes]
  );

  const runPingBetween = useCallback(
    async (fromId: number, toId: number) => {
      try {
        const res = await invoke<PingResult>("ping", { page: stripFloorPlansForIpc(activePage), fromId, toId });
        setPingResult(res);
        setNetPanelTab("ping");
        animatePacketAlongHops(res);
      } catch (err) {
        setErrorBanner(`Ping failed: ${String(err)}`);
      }
    },
    [activePage, animatePacketAlongHops]
  );

  const runCamerasToNvrTest = useCallback(async () => {
    try {
      const rows = await invoke<CameraNvrTestRow[]>("test_cameras_to_nvr", { page: stripFloorPlansForIpc(activePage) });
      setCamTestRows(rows);
      setNetPanelTab("cameras");
    } catch (err) {
      setErrorBanner(`Cameras -> NVR test failed: ${String(err)}`);
    }
  }, [activePage]);

  const switchEditorMode = useCallback(
    (nextMode: "diagram" | "network" | "cad" | "3d") => {
      if (nextMode === editorMode) return;
      // Preserve current mode camera and restore target mode camera
      savedCameraRef.current[editorMode] = { ...activePage.camera };
      const restored = savedCameraRef.current[nextMode];
      if (restored) {
        mutateActivePage((p) => ({ ...p, camera: { ...restored } }), false);
      }
      setEditorMode(nextMode);
      setShowSettingsPage(false);
      setOpenMenu(null);
      setPingMode(false);
      setPingSourceId(null);
      if (nextMode === "network") {
        setTool("select");
        setShowInspector(true);
      } else if (nextMode === "cad") {
        setShowInspector(false);
        setShowSidebar(true);
        setSidebarTab("stencils");
      } else {
        setShowInspector(true);
      }
    },
    [activePage.camera, editorMode, mutateActivePage]
  );

  const focusIssue = useCallback(
    (issue: NetworkIssue) => {
      if (issue.shape_id !== null) {
        const target = activePage.shapes.find((s) => s.id === issue.shape_id);
        setSelectedIds(new Set([issue.shape_id]));
        setSelectedConnId(null);
        if (target && svgRef.current) {
          const box = svgRef.current.getBoundingClientRect();
          const cam = computeFitCamera([target], box.width, box.height, 140);
          mutateActivePage((p) => ({ ...p, camera: cam }), false);
        }
      } else if (issue.connector_id !== null) {
        setSelectedIds(new Set());
        setSelectedConnId(issue.connector_id);
        const conn = activePage.connectors.find((c) => c.id === issue.connector_id);
        if (conn && svgRef.current) {
          const endpoints = activePage.shapes.filter(
            (s) => s.id === conn.from.shape_id || s.id === conn.to.shape_id
          );
          if (endpoints.length > 0) {
            const box = svgRef.current.getBoundingClientRect();
            const cam = computeFitCamera(endpoints, box.width, box.height, 100);
            mutateActivePage((p) => ({ ...p, camera: cam }), false);
          }
        }
      }
    },
    [activePage.connectors, activePage.shapes, mutateActivePage]
  );



  const replaceDocument = useCallback((nextDoc: DocumentModel, filePath: string | null) => {
    setHistory(resetHistory(nextDoc));
    setSelectedIds(new Set());
    setSelectedConnId(null);
    setPendingConnect(null);
    setCurrentFilePath(filePath);
    setIsDirty(false);
    setShowSettingsPage(false);
    if (filePath) {
      setRecentFiles((prev) => saveRecentFile(filePath, prev));
    }
  }, []);

  const applyOpenedScene3d = useCallback(
    (path: string | null, title: string, plan2d: SavedPlan2D | null) => {
      scene3dNonceRef.current += 1;
      setLoadedScene3d({
        nonce: scene3dNonceRef.current,
        path,
        title,
        plan_2d: plan2d,
      });
      if (path) {
        setRecentFiles((prev) => saveRecentFile(path, prev));
      }
      setOpenMenu(null);
      setShowFilePage(false);
      setShowSettingsPage(false);
      setEditorMode("3d");
      const label = path || title || "Nodera 3D Scene";
      setStatusMsg(
        lang === "fa" ? `صحنه سه‌بعدی باز شد: ${label}` : `Opened 3D scene: ${label}`
      );
    },
    [lang]
  );

  const openScene3dFromPath = useCallback(
    async (path: string) => {
      const res = await invoke<{
        path: string;
        title: string;
        plan_2d: SavedPlan2D | null;
      }>("open_nodera3d_path", { path });
      applyOpenedScene3d(res.path, res.title, res.plan_2d);
    },
    [applyOpenedScene3d]
  );

  const loadStencilsAndStartup = useCallback(async () => {
    setStencilsError(null);
    try {
      const list = await invoke<StencilDef[]>("get_builtin_stencils");
      setStencils(list);
    } catch (err) {
      const msg = `Failed to load built-in stencils: ${String(err)}`;
      setStencilsError(msg);
      setErrorBanner(msg);
    }
    try {
      const tmpls = await invoke<TemplateInfo[]>("get_templates");
      setTemplates(tmpls);
    } catch (err) {
      setErrorBanner(`Failed to load templates: ${String(err)}`);
    }
    try {
      const launchPath = await invoke<string | null>("get_launch_file");
      if (launchPath) {
        if (launchPath.toLowerCase().endsWith(".nodera3d")) {
          await openScene3dFromPath(launchPath);
        } else {
          const loaded = await invoke<DocumentModel>("open_nodera_path", { path: launchPath });
          const isRo = await invoke<boolean>("is_nodera_readonly", { path: launchPath }).catch(() =>
            launchPath.toLowerCase().endsWith(".noderaview")
          );
          setReadOnlyMode(isRo);
          if (isRo) setTool("select");
          replaceDocument(loaded, isRo ? null : launchPath);
          setStatusMsg(lang === "fa" ? `باز شد: ${launchPath}` : `Opened: ${launchPath}`);
        }
      }
    } catch (err) {
      setErrorBanner(`Failed to open launch file: ${String(err)}`);
    }
  }, [lang, openScene3dFromPath, replaceDocument]);

  useEffect(() => {
    void loadStencilsAndStartup();
  }, [loadStencilsAndStartup]);

  // Listen to real-time updater progress events & check silently on launch (Nexora-style)
  useEffect(() => {
    let unlistenProg: (() => void) | undefined;
    listen<{ downloaded: number; total?: number }>("updater-progress", (ev) => {
      const { downloaded, total } = ev.payload;
      const pct = total && total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 65;
      setUpdateState((prev) => ({ ...prev, progressPct: pct }));
    })
      .then((fn) => {
        unlistenProg = fn;
      })
      .catch(() => {});

    const timer = window.setTimeout(async () => {
      try {
        const info = await invoke<UpdateInfo>("check_updates");
        if (info.update_available && !info.error) {
          setWhatsNewState((prev) => (prev.open ? { ...prev, open: false } : prev));
          setUpdateState({
            open: true,
            info,
            checking: false,
            installing: false,
            installed: false,
            progressPct: 0,
            error: null,
          });
        }
      } catch {
        // silent background check
      }
    }, 2500);

    return () => {
      window.clearTimeout(timer);
      unlistenProg?.();
    };
  }, []);

  // Intercept OS window close (Alt+F4 / taskbar) to show 3-button Unsaved Changes dialog
  useEffect(() => {
    let unlistenResize: (() => void) | undefined;
    let unlistenClose: (() => void) | undefined;
    try {
      const win = getCurrentWindow();
      win.isMaximized().then(setIsMaximized).catch(() => {});
      win
        .onResized(() => {
          win.isMaximized().then(setIsMaximized).catch(() => {});
        })
        .then((fn) => {
          unlistenResize = fn;
        })
        .catch(() => {});
      win
        .onCloseRequested((event) => {
          if (isDirtyRef.current) {
            event.preventDefault();
            setShowExitModal(true);
          }
        })
        .then((fn) => {
          unlistenClose = fn;
        })
        .catch(() => {});
    } catch {
      // non-Tauri browser preview
    }
    return () => {
      unlistenResize?.();
      unlistenClose?.();
    };
  }, []);

  const confirmDiscardIfDirty = useCallback((): boolean => {
    if (!isDirty) return true;
    return window.confirm(
      lang === "fa"
        ? "تغییرات ذخیره نشده‌اند. آیا مطمئن هستید که ادامه دهید؟"
        : "You have unsaved changes. Discard them and continue?"
    );
  }, [isDirty, lang]);

  // File Actions
  const handleNewDoc = useCallback(() => {
    setOpenMenu(null);
    setReadOnlyMode(false);
    if (!confirmDiscardIfDirty()) return;
    replaceDocument(createBlankDocument(doc.grid), null);
    setStatusMsg(lang === "fa" ? "سند جدید ایجاد شد" : "Created new document");
  }, [confirmDiscardIfDirty, doc.grid, lang, replaceDocument]);

  const handleOpenDoc = useCallback(async () => {
    setOpenMenu(null);
    if (!confirmDiscardIfDirty()) return;
    try {
      type OpenedProjectFile =
        | {
            kind: "diagram";
            path: string;
            doc: DocumentModel;
            has_cad?: boolean;
            has_scene3d?: boolean;
            scene3d_plan_2d?: SavedPlan2D | null;
            active_mode?: string | null;
          }
        | { kind: "scene3d"; path: string; title: string; plan_2d: SavedPlan2D | null };
      const res = await invoke<OpenedProjectFile | null>("open_nodera_dialog");
      if (!res) return;
      if (res.kind === "scene3d") {
        applyOpenedScene3d(res.path, res.title, res.plan_2d);
        return;
      }
      const isRo = await invoke<boolean>("is_nodera_readonly", { path: res.path }).catch(() =>
        res.path.toLowerCase().endsWith(".noderaview")
      );
      setReadOnlyMode(isRo);
      replaceDocument(res.doc, isRo ? null : res.path);
      if (res.has_scene3d) {
        scene3dNonceRef.current += 1;
        setLoadedScene3d({
          nonce: scene3dNonceRef.current,
          path: res.path,
          title: res.doc.title || "3D Scene",
          plan_2d: res.scene3d_plan_2d ?? null,
        });
      }
      const restoredMode =
        res.active_mode === "diagram" ||
        res.active_mode === "network" ||
        res.active_mode === "cad" ||
        res.active_mode === "3d"
          ? res.active_mode
          : res.active_mode === "map"
          ? "diagram"
          : res.active_mode === "drafting"
          ? "cad"
          : null;
      if (restoredMode) {
        setEditorMode(restoredMode);
      } else if (editorMode === "3d") {
        setEditorMode("diagram");
      }
      if (isRo) {
        setTool("select");
      }
      setStatusMsg(
        isRo
          ? lang === "fa"
            ? `حالت نمایش فقط‌خواندنی (Read-Only): ${res.path}`
            : `Read-Only Viewer Mode: ${res.path}`
          : lang === "fa"
          ? `باز شد: ${res.path}`
          : `Opened: ${res.path}`
      );
    } catch (err) {
      setErrorBanner(`Open failed: ${String(err)}`);
    }
  }, [applyOpenedScene3d, confirmDiscardIfDirty, editorMode, lang, replaceDocument]);

  const handleOpenRecent = useCallback(
    async (path: string) => {
      setOpenMenu(null);
      if (!confirmDiscardIfDirty()) return;
      try {
        if (path.toLowerCase().endsWith(".nodera3d")) {
          await openScene3dFromPath(path);
          return;
        }
        const loaded = await invoke<DocumentModel>("open_nodera_path", { path });
        const isRo = await invoke<boolean>("is_nodera_readonly", { path }).catch(() =>
          path.toLowerCase().endsWith(".noderaview")
        );
        setReadOnlyMode(isRo);
        replaceDocument(loaded, isRo ? null : path);
        if (isRo) setTool("select");
        if (editorMode === "3d") {
          setEditorMode("diagram");
        }
        setStatusMsg(
          isRo
            ? lang === "fa"
              ? `حالت نمایش فقط‌خواندنی (Read-Only): ${path}`
              : `Read-Only Viewer Mode: ${path}`
            : lang === "fa"
            ? `باز شد: ${path}`
            : `Opened: ${path}`
        );
      } catch (err) {
        setErrorBanner(`Failed to open ${path}: ${String(err)}`);
      }
    },
    [confirmDiscardIfDirty, editorMode, lang, openScene3dFromPath, replaceDocument]
  );

  // Drag-and-drop support for .nodera3d, .nodera, and .noderaview files (Tauri native + HTML5 fallback)
  useEffect(() => {
    let unlistenDragDrop: (() => void) | undefined;
    try {
      const win = getCurrentWindow();
      win
        .onDragDropEvent((event) => {
          if (event.payload.type !== "drop") return;
          const dropped = event.payload.paths.find((p) => {
            const lower = p.toLowerCase();
            return (
              lower.endsWith(".nodera3d") ||
              lower.endsWith(".nodera") ||
              lower.endsWith(".noderaview")
            );
          });
          if (!dropped) return;
          if (dropped.toLowerCase().endsWith(".nodera3d")) {
            void openScene3dFromPath(dropped).catch((err) =>
              setErrorBanner(`Failed to open 3D scene: ${String(err)}`)
            );
          } else {
            void handleOpenRecent(dropped);
          }
        })
        .then((fn) => {
          unlistenDragDrop = fn;
        })
        .catch(() => {});
    } catch {
      // non-Tauri browser preview
    }

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const sceneFile = Array.from(files).find((f) => f.name.toLowerCase().endsWith(".nodera3d"));
      if (!sceneFile) return;
      e.preventDefault();
      void sceneFile
        .text()
        .then(async (text) => {
          const restoredPlan = await invoke<SavedPlan2D | null>("n3d_import_scene_json", {
            json: text,
          });
          applyOpenedScene3d(null, sceneFile.name, restoredPlan);
        })
        .catch((err) => setErrorBanner(`Failed to open 3D scene: ${String(err)}`));
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      unlistenDragDrop?.();
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [applyOpenedScene3d, handleOpenRecent, openScene3dFromPath]);

  const handleRemoveRecent = useCallback((path: string) => {
    setRecentFiles((prev) => {
      const next = prev.filter((p) => p !== path);
      try {
        localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onPrintShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === "KeyP" || e.key.toLowerCase() === "p")) {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu(null);
        setShowSettingsPage(false);
        setFilePageTab("print");
        setShowFilePage(true);
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === "KeyR" || e.key.toLowerCase() === "r")) {
        // Always prevent WebView refresh on Ctrl+R so active mode executes Redo
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onPrintShortcut, { capture: true });
    return () => window.removeEventListener("keydown", onPrintShortcut, { capture: true });
  }, []);

  const handleSaveAs = useCallback(async (): Promise<boolean> => {
    setOpenMenu(null);
    try {
      const savedPath = await invoke<string | null>("save_nodera_dialog", { doc, activeMode: editorMode, plan2d: loadedScene3d?.plan_2d ?? null });
      if (savedPath) {
        setCurrentFilePath(savedPath);
        setIsDirty(false);
        setRecentFiles((prev) => saveRecentFile(savedPath, prev));
        setStatusMsg(lang === "fa" ? `ذخیره شد: ${savedPath}` : `Saved: ${savedPath}`);
        return true;
      }
      return false;
    } catch (err) {
      setErrorBanner(`Save failed: ${String(err)}`);
      return false;
    }
  }, [doc, lang]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    setOpenMenu(null);
    if (readOnlyMode) {
      setStatusMsg(lang === "fa" ? "این فایل فقط‌خواندنی است و قابل ذخیره/ویرایش نیست." : "Read-Only file cannot be modified or saved.");
      return false;
    }
    if (!currentFilePath) {
      return handleSaveAs();
    }
    try {
      await invoke("save_nodera_path", { path: currentFilePath, doc, activeMode: editorMode, plan2d: loadedScene3d?.plan_2d ?? null });
      setIsDirty(false);
      setStatusMsg(lang === "fa" ? `ذخیره شد: ${currentFilePath}` : `Saved: ${currentFilePath}`);
      return true;
    } catch (err) {
      setErrorBanner(`Save failed: ${String(err)}`);
      return false;
    }
  }, [currentFilePath, doc, handleSaveAs, lang]);

  const forceCloseApp = useCallback(() => {
    isDirtyRef.current = false;
    setIsDirty(false);
    setShowExitModal(false);
    try {
      void getCurrentWindow().destroy();
    } catch {
      window.close();
    }
  }, []);

  const handleCloseButton = useCallback(() => {
    if (isDirty) {
      setShowExitModal(true);
      return;
    }
    forceCloseApp();
  }, [forceCloseApp, isDirty]);

  const handleSaveAndExit = useCallback(async () => {
    const ok = await handleSave();
    if (ok) {
      forceCloseApp();
    }
  }, [forceCloseApp, handleSave]);

  const handleImportVsdx = useCallback(async () => {
    setOpenMenu(null);
    if (!confirmDiscardIfDirty()) return;
    try {
      const res = await invoke<[string, DocumentModel] | null>("import_vsdx_dialog");
      if (res) {
        replaceDocument(res[1], null);
        setStatusMsg(`Imported VSDX: ${res[0]}`);
      }
    } catch (err) {
      setErrorBanner(`VSDX import failed: ${String(err)}`);
    }
  }, [confirmDiscardIfDirty, replaceDocument]);

  const fitViewToFloorPlan = useCallback((fp: FloorPlanUnderlay) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const pad = 48;
    const zoom = Math.max(
      0.15,
      Math.min(2.5, Math.min((rect.width - pad * 2) / Math.max(100, fp.width), (rect.height - pad * 2) / Math.max(100, fp.height)))
    );
    const panX = (rect.width - fp.width * zoom) * 0.5 - fp.x * zoom;
    const panY = (rect.height - fp.height * zoom) * 0.5 - fp.y * zoom;
    setHistory((h) => {
      const pages = h.present.pages.map((p, idx) =>
        idx === h.present.active_page_index ? { ...p, camera: { pan_x: panX, pan_y: panY, zoom } } : p
      );
      return { ...h, present: { ...h.present, pages } };
    });
  }, []);


  const handleApplyAiPlan = useCallback(
    async (
      plan: AiFullDesignPlan,
      options: { syncTo3D: boolean; clearExisting: boolean }
    ) => {
      const fp =
        activePage.floor_plan ??
        activePage.layers.find((l) => l.visible && l.floor_plan)?.floor_plan ??
        null;
      const toWorld = (pt: { x: number; y: number }) => {
        if (fp && plan.analysis.width_m > 0 && plan.analysis.depth_m > 0) {
          return {
            x: fp.x + (pt.x / plan.analysis.width_m) * fp.width,
            y: fp.y + (pt.y / plan.analysis.depth_m) * fp.height,
          };
        }
        const scale = cadScalePxPerM > 0 ? cadScalePxPerM : 40;
        return { x: pt.x * scale, y: pt.y * scale };
      };

      const camStencil = (k: AiRecommendedCameraKind): string => {
        switch (k) {
          case "bullet":
            return "cam_bullet_5mp_fixed";
          case "dome":
            return "cam_dome_5mp";
          case "turret":
            return "cam_turret";
          case "fisheye360":
            return "cam_fisheye";
          case "lpr":
            return "cam_lpr";
          case "ptz":
            return "cam_ptz";
        }
      };

      const switchStencil = (ports: number): string => {
        if (ports <= 8) return "switch_8p_poe";
        if (ports <= 16) return "switch_16p";
        if (ports <= 24) return "switch_24p_poe";
        return "switch_48p_l3";
      };

      const rackStencil = (u: number): string => {
        if (u <= 6) return "rack_6u_wall";
        if (u <= 9) return "rack_9u_wall";
        if (u <= 12) return "rack_12u_wall";
        return "rack_42u_floor";
      };

      const baseStyle = {
        fill: [24, 34, 52, 255] as [number, number, number, number],
        stroke: [56, 189, 248, 255] as [number, number, number, number],
        stroke_width: 1.5,
        corner_radius: 6,
        shadow: true,
        text_color: [241, 245, 249, 255] as [number, number, number, number],
        font_size: 11,
        font_family: "Inter",
        use_theme_colors: true,
      };

      const makeMeta = (name: string, extra: Partial<EquipmentMeta>): EquipmentMeta => ({
        display_name: name,
        ip_address: "",
        mac_address: "",
        model: "",
        brand: "",
        serial_number: "",
        location: "",
        vlan: "",
        active: true,
        rack_u_height: null,
        power_watts: null,
        notes: "",
        ...extra,
      });

      mutateDoc((prev) => {
        let nextId = prev.next_id;
        const page = prev.pages[prev.active_page_index];
        const defaultLayerId = page.layers[0]?.id ?? 1;
        const newShapes: Shape[] = options.clearExisting ? [] : [...page.shapes];
        const newConns: Connector[] = options.clearExisting ? [] : [...page.connectors];
        const labelToShapeId = new Map<string, number>();

        // 1. Switches (Main Switch first so parent_switch_id resolves cleanly)
        const swIdMap = new Map<number, number>();
        for (const sw of plan.network_bom.switches) {
          const sid = nextId++;
          swIdMap.set(sw.id, sid);
          labelToShapeId.set(sw.label, sid);
          const pos = toWorld(sw.position);
          const w = 68;
          const h = 36;
          newShapes.push({
            id: sid,
            kind: "Stencil",
            stencil_id: switchStencil(sw.port_count),
            rect: { x: pos.x - w / 2, y: pos.y - h / 2, w, h },
            rotation_deg: 0,
            layer_id: defaultLayerId,
            group_id: null,
            text: sw.is_main ? `${sw.label} ★` : sw.label,
            style: baseStyle,
            meta: makeMeta(sw.label, {
              model: `${sw.port_count}-Port PoE Switch (${sw.poe_budget_watts}W)`,
              poe_budget_watts: sw.poe_budget_watts,
              power_watts: sw.poe_used_watts,
              is_main_switch: sw.is_main,
              parent_switch_id:
                sw.parent_switch_id != null ? (swIdMap.get(sw.parent_switch_id) ?? null) : null,
              notes: `AI Auto-Placed | Used ${sw.used_ports}/${sw.port_count} ports`,
            }),
            fov: null,
          });
        }

        // 2. Cameras
        for (const cam of plan.cameras.cameras) {
          const cid = nextId++;
          labelToShapeId.set(cam.label, cid);
          const pos = toWorld(cam.position);
          const size = 40;
          newShapes.push({
            id: cid,
            kind: "Stencil",
            stencil_id: cam.stencil_id || camStencil(cam.kind),
            rect: { x: pos.x - size / 2, y: pos.y - size / 2, w: size, h: size },
            rotation_deg: 0,
            layer_id: defaultLayerId,
            group_id: null,
            text: cam.label,
            style: baseStyle,
            meta: makeMeta(cam.label, {
              model: `${cam.kind.toUpperCase()} (${cam.resolution_px}px)`,
              location: lang === "fa" ? cam.zone_name_fa : cam.zone_name_en,
              power_watts: cam.poe_watts,
              notes: `DORI: ${cam.achieved_dori_at_median} | Tilt: ${cam.tilt_deg}° | H: ${cam.mount_height_m}m`,
            }),
            fov: {
              enabled: true,
              angle_deg: cam.fov_deg,
              range_meters: cam.range_m,
              heading_deg: Math.round((((cam.yaw_deg % 360) + 360) % 360) * 10) / 10,
              color_rgba: [0, 210, 230, 58],
            },
          });
        }

        // 3. Optional Wi-Fi Access Points
        for (const ap of plan.network_bom.access_points) {
          const aid = nextId++;
          labelToShapeId.set(ap.label, aid);
          const pos = toWorld(ap.position);
          const size = 38;
          newShapes.push({
            id: aid,
            kind: "Stencil",
            stencil_id: "ap_ceiling",
            rect: { x: pos.x - size / 2, y: pos.y - size / 2, w: size, h: size },
            rotation_deg: 0,
            layer_id: defaultLayerId,
            group_id: null,
            text: ap.label,
            style: baseStyle,
            meta: makeMeta(ap.label, {
              model: "Wi-Fi 6 Ceiling AP",
              power_watts: ap.poe_watts,
              show_coverage: true,
              coverage_radius_meters: ap.effective_radius_m,
              notes: "AI Auto-Placed Wi-Fi 6 AP",
            }),
            fov: null,
          });
        }

        // 4. Server Room NVR, UPS & Rack
        const srvWorld = toWorld(plan.network_bom.server_room_position);
        const nvrId = nextId++;
        labelToShapeId.set("NVR-01", nvrId);
        newShapes.push({
          id: nvrId,
          kind: "Stencil",
          stencil_id: plan.network_bom.nvr.stencil_id || (plan.network_bom.nvr.channels >= 64 ? "nvr_64ch" : "nvr_32ch"),
          rect: { x: srvWorld.x + 48, y: srvWorld.y - 20, w: 62, h: 34 },
          rotation_deg: 0,
          layer_id: defaultLayerId,
          group_id: null,
          text: `NVR-${plan.network_bom.nvr.channels}CH`,
          style: baseStyle,
          meta: makeMeta(`NVR-${plan.network_bom.nvr.channels}CH`, {
            model: `${plan.network_bom.nvr.channels}ch NVR (${plan.network_bom.nvr.recommended_hdd_count}x${plan.network_bom.nvr.hdd_drive_tb}TB)`,
            power_watts: plan.network_bom.nvr.power_watts,
            notes: `${plan.network_bom.nvr.retention_days}d retention, ${plan.network_bom.nvr.total_bitrate_mbps} Mbps`,
          }),
          fov: null,
        });

        const upsId = nextId++;
        newShapes.push({
          id: upsId,
          kind: "Stencil",
          stencil_id: "ups_2u",
          rect: { x: srvWorld.x + 48, y: srvWorld.y + 24, w: 58, h: 34 },
          rotation_deg: 0,
          layer_id: defaultLayerId,
          group_id: null,
          text: `UPS-${plan.network_bom.ups.recommended_va}VA`,
          style: baseStyle,
          meta: makeMeta(`UPS-${plan.network_bom.ups.recommended_va}VA`, {
            model: `Online UPS ${plan.network_bom.ups.recommended_va} VA`,
            power_watts: plan.network_bom.ups.total_load_watts,
            notes: `${plan.network_bom.ups.backup_minutes} min backup`,
          }),
          fov: null,
        });

        const rackId = nextId++;
        newShapes.push({
          id: rackId,
          kind: "Stencil",
          stencil_id: rackStencil(plan.network_bom.rack.recommended_rack_u),
          rect: { x: srvWorld.x - 74, y: srvWorld.y - 28, w: 56, h: 56 },
          rotation_deg: 0,
          layer_id: defaultLayerId,
          group_id: null,
          text: `RACK-${plan.network_bom.rack.recommended_rack_u}U`,
          style: baseStyle,
          meta: makeMeta(`RACK-${plan.network_bom.rack.recommended_rack_u}U`, {
            model: `${plan.network_bom.rack.recommended_rack_u}U Network Rack`,
            rack_u_height: plan.network_bom.rack.recommended_rack_u,
            notes: `${plan.network_bom.rack.used_u}U used, ${plan.network_bom.rack.patch_panels}x 24p Patch Panel`,
          }),
          fov: null,
        });

        // 5. Cables (Cat6 & FiberSM)
        for (const cab of plan.network_bom.cables) {
          const fromId = labelToShapeId.get(cab.from_label);
          const toId = labelToShapeId.get(cab.to_label);
          if (!fromId || !toId) continue;
          const isFiber = cab.cable_type === "FiberSM";
          newConns.push({
            id: nextId++,
            kind: "Orthogonal",
            media: isFiber ? "Fiber" : "Utp",
            cable_type: isFiber ? "FiberSM" : "Cat6",
            show_cable_badge: true,
            from: { shape_id: fromId, port_id: "p1" },
            to: { shape_id: toId, port_id: "p1" },
            label: `${cab.length_m}m`,
            speed_label: isFiber ? "10G SFP+" : "1G PoE",
            vlan: "",
            length_meters: cab.length_m,
            color: isFiber ? [245, 158, 11, 255] : [56, 189, 248, 255],
            width: isFiber ? 2.4 : 1.7,
            enabled: true,
          });
        }

        // Core Switch -> NVR cable
        const coreId = labelToShapeId.get("SW-CORE-01");
        if (coreId) {
          newConns.push({
            id: nextId++,
            kind: "Orthogonal",
            media: "Utp",
            cable_type: "Cat6",
            show_cable_badge: true,
            from: { shape_id: coreId, port_id: "p1" },
            to: { shape_id: nvrId, port_id: "p1" },
            label: "NVR Link",
            speed_label: "1G",
            vlan: "",
            length_meters: 2.0,
            color: [34, 197, 94, 255],
            width: 2.0,
            enabled: true,
          });
        }

        return {
          ...prev,
          next_id: nextId,
          pages: prev.pages.map((p, idx) =>
            idx === prev.active_page_index
              ? { ...p, shapes: newShapes, connectors: newConns }
              : p
          ),
        };
      });

      // Optional 3D Scene Sync
      if (options.syncTo3D) {
        try {
          const cx = plan.analysis.width_m * 0.5;
          const cz = plan.analysis.depth_m * 0.5;
          const defaultMat = {
            name: "AI Default",
            base_color: [0.85, 0.88, 0.92],
            roughness: 0.45,
            metallic: 0.25,
            emissive: [0, 0, 0],
            opacity: 1.0,
          };
          const map3dId = new Map<string, number>();

          for (const sw of plan.network_bom.switches) {
            const equip =
              sw.port_count <= 8
                ? "switch8_poe"
                : sw.port_count <= 16
                  ? "switch16"
                  : sw.port_count <= 24
                    ? "switch24"
                    : "switch48_l3";
            const node = await invoke<{ id: number }>("n3d_add_equipment", {
              name: sw.label,
              equip,
              position: { x: sw.position.x - cx, y: sw.mount_height_m, z: sw.position.y - cz },
              rotationDeg: { x: 0, y: 0, z: 0 },
              material: defaultMat,
            });
            map3dId.set(sw.label, node.id);
          }

          for (const cam of plan.cameras.cameras) {
            const equip =
              cam.kind === "bullet"
                ? "camera_bullet"
                : cam.kind === "dome"
                  ? "camera_dome"
                  : cam.kind === "turret"
                    ? "camera_turret"
                    : cam.kind === "fisheye360"
                      ? "camera_fisheye"
                      : cam.kind === "lpr"
                        ? "camera_lpr"
                        : "camera_ptz";
            const node = await invoke<{ id: number }>("n3d_add_equipment", {
              name: cam.label,
              equip,
              position: { x: cam.position.x - cx, y: cam.mount_height_m, z: cam.position.y - cz },
              rotationDeg: { x: 0, y: -cam.yaw_deg, z: 0 },
              material: defaultMat,
            });
            map3dId.set(cam.label, node.id);
          }

          for (const cab of plan.network_bom.cables) {
            const from3d = map3dId.get(cab.from_label);
            const to3d = map3dId.get(cab.to_label);
            if (from3d && to3d) {
              await invoke("n3d_add_cable", {
                fromId: from3d,
                toId: to3d,
                cableType: cab.cable_type,
                trayY: 3.4,
              });
            }
          }
        } catch {
          // Non-fatal if 3D backend is unavailable in browser preview
        }
      }

      setStatusMsg(
        lang === "fa"
          ? `✅ طرح هوش مصنوعی اعمال شد: ${plan.cameras.total_cameras} دوربین، ${plan.network_bom.switches.length} سوئیچ و ${plan.network_bom.cables.length} کابل (کاملاً قابل ادیت)`
          : `✅ AI Design Applied: ${plan.cameras.total_cameras} cameras, ${plan.network_bom.switches.length} switches & ${plan.network_bom.cables.length} cables (fully editable)`
      );
    },
    [activePage, cadScalePxPerM, lang, mutateDoc]
  );

  const handleImportFloorPlan = useCallback(async () => {
    setOpenMenu(null);
    try {
      const rawFp = await invoke<FloorPlanUnderlay | null>("import_floorplan_dialog");
      if (!rawFp) return;
      let fp: FloorPlanUnderlay = rawFp;
      if (rawFp.format === "pdf") {
        setStatusMsg(lang === "fa" ? "در حال رندر نقشه PDF با کیفیت بالا..." : "Rendering high-DPI PDF floor plan...");
        const rendered = await renderPdfFloorPlanPage({ dataUrl: rawFp.data_url, cacheKey: rawFp.name }, 1);
        fp = {
          ...rawFp,
          data_url: rendered.pngDataUrl,
          width: rendered.width,
          height: rendered.height,
          pdf_page: rendered.pageNumber,
          pdf_total_pages: rendered.numPages,
        };
      } else if (
        rawFp.format === "dwg" &&
        (rawFp.data_url.startsWith("data:application/acad") || rawFp.data_url.startsWith("data:application/dxf"))
      ) {
        setStatusMsg(
          lang === "fa"
            ? "در حال خواندن و تبدیل نقشه AutoCAD DWG (موتور داخلی)..."
            : "Decoding AutoCAD DWG floor plan (built-in engine)..."
        );
        const isDxf = rawFp.data_url.startsWith("data:application/dxf");
        const rendered = await renderDwgFloorPlan(rawFp.data_url, isDxf);
        if (rendered.dxfText) {
          const parsedDxf = await invoke<FloorPlanUnderlay>("parse_dxf_text", {
            name: rawFp.name,
            dxfText: rendered.dxfText,
          });
          fp = { ...parsedDxf, format: isDxf ? "dxf" : "dwg" };
        } else {
          fp = {
            ...rawFp,
            format: isDxf ? "dxf" : "dwg",
            data_url: rendered.dataUrl,
            width: rendered.width,
            height: rendered.height,
            entity_count: rendered.entityCount || undefined,
          };
        }
      }
      setHistory((h) => {
        const newLayerId = h.present.next_id;
        const newLayer = {
          id: newLayerId,
          name: `📐 ${fp.name}`,
          visible: true,
          locked: true,
          opacity: fp.opacity,
          floor_plan: fp,
        };
        const nextDoc: DocumentModel = {
          ...h.present,
          next_id: newLayerId + 1,
          pages: h.present.pages.map((p, idx) =>
            idx === h.present.active_page_index
              ? { ...p, layers: [...p.layers, newLayer] }
              : p
          ),
        };
        return commitChange(h, nextDoc);
      });
      setTimeout(() => fitViewToFloorPlan(fp), 30);
      const extraNote = fp.entity_count
        ? ` (${fp.entity_count} CAD entities)`
        : fp.pdf_total_pages && fp.pdf_total_pages > 1
        ? ` (${fp.pdf_total_pages} pages)`
        : "";
      setStatusMsg(
        lang === "fa"
          ? `نقشه ساختمانی بارگذاری شد: ${fp.name}${extraNote}`
          : `Loaded floor plan: ${fp.name}${extraNote}`
      );
    } catch (err) {
      setErrorBanner(
        lang === "fa"
          ? `خطا در ورود نقشه CAD / PDF: ${String(err)}`
          : `CAD / PDF floor plan import failed: ${String(err)}`
      );
    }
  }, [fitViewToFloorPlan, lang]);

  const updateLayerFloorPlan = useCallback((layerId: number, patch: Partial<FloorPlanUnderlay>) => {
    setHistory((h) => {
      const pages = h.present.pages.map((p, idx) => {
        if (idx !== h.present.active_page_index) return p;
        return {
          ...p,
          layers: p.layers.map((l) =>
            l.id === layerId && l.floor_plan
              ? { ...l, floor_plan: { ...l.floor_plan, ...patch } }
              : l
          ),
        };
      });
      return { ...h, present: { ...h.present, pages } };
    });
  }, []);

  const switchLayerPdfPage = useCallback(
    async (layerId: number, fp: FloorPlanUnderlay, delta: number) => {
      if (fp.format !== "pdf" || !fp.pdf_total_pages) return;
      const nextPage = Math.max(1, Math.min(fp.pdf_total_pages, (fp.pdf_page ?? 1) + delta));
      if (nextPage === (fp.pdf_page ?? 1)) return;
      if (!hasCachedPdf(fp.name)) {
        setErrorBanner(
          lang === "fa"
            ? "برای تغییر صفحه، فایل PDF را مجدداً وارد کنید."
            : "Please re-import the PDF file to switch pages."
        );
        return;
      }
      try {
        const rendered = await renderPdfFloorPlanPage({ cacheKey: fp.name }, nextPage);
        updateLayerFloorPlan(layerId, {
          data_url: rendered.pngDataUrl,
          width: rendered.width,
          height: rendered.height,
          pdf_page: rendered.pageNumber,
          pdf_total_pages: rendered.numPages,
        });
      } catch (err) {
        setErrorBanner(String(err));
      }
    },
    [lang, updateLayerFloorPlan]
  );

  const switchPdfFloorPlanPage = useCallback(
    async (delta: number) => {
      const fp = activePage.floor_plan;
      if (!fp || fp.format !== "pdf" || !fp.pdf_total_pages) return;
      const nextPage = Math.max(1, Math.min(fp.pdf_total_pages, (fp.pdf_page ?? 1) + delta));
      if (nextPage === (fp.pdf_page ?? 1)) return;
      if (!hasCachedPdf(fp.name)) {
        setErrorBanner(
          lang === "fa"
            ? "برای تغییر صفحه، فایل PDF را مجدداً وارد کنید."
            : "Please re-import the PDF file to switch pages."
        );
        return;
      }
      try {
        const rendered = await renderPdfFloorPlanPage({ cacheKey: fp.name }, nextPage);
        setHistory((h) => {
          const pages = h.present.pages.map((p, idx) =>
            idx === h.present.active_page_index && p.floor_plan
              ? {
                  ...p,
                  floor_plan: {
                    ...p.floor_plan,
                    data_url: rendered.pngDataUrl,
                    width: rendered.width,
                    height: rendered.height,
                    pdf_page: rendered.pageNumber,
                    pdf_total_pages: rendered.numPages,
                  },
                }
              : p
          );
          return { ...h, present: { ...h.present, pages } };
        });
      } catch (err) {
        setErrorBanner(String(err));
      }
    },
    [activePage.floor_plan, lang]
  );

  const updateFloorPlan = useCallback((patch: Partial<FloorPlanUnderlay>) => {
    setHistory((h) => {
      const pages = h.present.pages.map((p, idx) => {
        if (idx !== h.present.active_page_index || !p.floor_plan) return p;
        return { ...p, floor_plan: { ...p.floor_plan, ...patch } };
      });
      return { ...h, present: { ...h.present, pages } };
    });
  }, []);

  const removeFloorPlan = useCallback(() => {
    if (activePage.floor_plan?.format === "pdf") {
      clearCachedPdf(activePage.floor_plan.name);
    }
    setHistory((h) => {
      const nextDoc: DocumentModel = {
        ...h.present,
        pages: h.present.pages.map((p, idx) =>
          idx === h.present.active_page_index ? { ...p, floor_plan: null } : p
        ),
      };
      return commitChange(h, nextDoc);
    });
    setStatusMsg(lang === "fa" ? "نقشه پس‌زمینه حذف شد" : "Floor plan underlay removed");
  }, [lang]);

  const handleExportVsdx = useCallback(async () => {
    setOpenMenu(null);
    try {
      const out = await invoke<string | null>("export_vsdx_dialog", { doc });
      if (out) setStatusMsg(`Exported VSDX: ${out}`);
    } catch (err) {
      setErrorBanner(`VSDX export failed: ${String(err)}`);
    }
  }, [doc]);

  const handleExportNoderaView = useCallback(async () => {
    setOpenMenu(null);
    try {
      const out = await invoke<string | null>("export_noderaview_dialog", { doc });
      if (out) {
        setStatusMsg(
          lang === "fa"
            ? `فایل فقط‌خواندنی (.noderaview) ذخیره شد: ${out}`
            : `Exported Read-Only Viewer (.noderaview): ${out}`
        );
      }
    } catch (err) {
      setErrorBanner(`Read-Only export failed: ${String(err)}`);
    }
  }, [doc, lang]);

  const handleExportInteractiveHtml = useCallback(async () => {
    setOpenMenu(null);
    try {
      const out = await invoke<string | null>("export_interactive_html_dialog", { doc });
      if (out) {
        setStatusMsg(
          lang === "fa"
            ? `نمایشگر تعاملی وب (.html) ذخیره شد: ${out}`
            : `Exported Interactive Web Viewer (.html): ${out}`
        );
      }
    } catch (err) {
      setErrorBanner(`Interactive HTML export failed: ${String(err)}`);
    }
  }, [doc, lang]);

  const handleExportDiagram = useCallback(
    async (format: "svg" | "png" | "pdf", background: "dark" | "light" | "transparent") => {
      setOpenMenu(null);
      try {
        const out = await invoke<string | null>("export_diagram_dialog", {
          doc,
          format,
          options: { background, watermark: false, padding: 40 },
        });
        if (out) setStatusMsg(`Exported ${format.toUpperCase()}: ${out}`);
      } catch (err) {
        setErrorBanner(`Export ${format.toUpperCase()} failed: ${String(err)}`);
      }
    },
    [doc]
  );

  const handleLoadTemplate = useCallback(
    async (templateId: string) => {
      if (!confirmDiscardIfDirty()) return;
      try {
        const loaded = await invoke<DocumentModel>("load_template", { templateId });
        replaceDocument(loaded, null);
        setStatusMsg(lang === "fa" ? "قالب بارگذاری شد" : "Template loaded");
      } catch (err) {
        setErrorBanner(`Template load failed: ${String(err)}`);
      }
    },
    [confirmDiscardIfDirty, lang, replaceDocument]
  );

  const handleOpenBom = useCallback(async () => {
    setOpenMenu(null);
    try {
      const rows = await invoke<BomRow[]>("get_bom_preview", { doc });
      setBomRows(rows);
    } catch (err) {
      setErrorBanner(`BOM preview failed: ${String(err)}`);
    }
  }, [doc]);

  const handleExportBom = useCallback(
    async (format: "csv" | "xlsx") => {
      try {
        const out = await invoke<string | null>("export_bom_dialog", { doc, format });
        if (out) setStatusMsg(`Exported BOM (${format.toUpperCase()}): ${out}`);
      } catch (err) {
        setErrorBanner(`BOM export failed: ${String(err)}`);
      }
    },
    [doc]
  );

  const handleCheckUpdates = useCallback(async (openDialog = true) => {
    setUpdateState((prev) => ({
      ...prev,
      open: openDialog,
      checking: true,
      error: null,
      progressPct: 0,
    }));
    try {
      const info = await invoke<UpdateInfo>("check_updates");
      setUpdateState((prev) => ({
        ...prev,
        open: openDialog || prev.open,
        info,
        checking: false,
        error: info.error,
      }));
    } catch (err) {
      setUpdateState((prev) => ({
        ...prev,
        open: openDialog || prev.open,
        checking: false,
        error: String(err),
      }));
    }
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    setUpdateState((prev) => ({ ...prev, installing: true, error: null, progressPct: 8 }));
    try {
      const installed = await invoke<boolean>("download_and_install_update");
      setUpdateState((prev) => ({
        ...prev,
        installing: false,
        installed,
        progressPct: installed ? 100 : prev.progressPct,
        error: installed ? null : "No update package was available to install.",
      }));
    } catch (err) {
      setUpdateState((prev) => ({ ...prev, installing: false, error: String(err) }));
    }
  }, []);

  const handleRestartNow = useCallback(async () => {
    try {
      await invoke("restart_app");
    } catch {
      forceCloseApp();
    }
  }, [forceCloseApp]);

  // Edit Operations
  const handleDeleteSelection = useCallback(() => {
    if (selectedConnId !== null) {
      const cid = selectedConnId;
      mutateActivePage((p) => ({
        ...p,
        connectors: p.connectors.filter((c) => c.id !== cid),
      }));
      setSelectedConnId(null);
      return;
    }
    if (selectedIds.size === 0) return;
    const ids = new Set(selectedIds);
    mutateActivePage((p) => ({
      ...p,
      shapes: p.shapes.filter((s) => !ids.has(s.id)),
      connectors: p.connectors.filter((c) => !ids.has(c.from.shape_id) && !ids.has(c.to.shape_id)),
    }));
    setSelectedIds(new Set());
  }, [mutateActivePage, selectedConnId, selectedIds]);

  const handleCopy = useCallback(() => {
    const items = activePage.shapes.filter((s) => selectedIds.has(s.id));
    if (items.length > 0) {
      setClipboard(items.map((s) => structuredClone(s)));
      setStatusMsg(lang === "fa" ? `${items.length} شکل کپی شد` : `Copied ${items.length} shape(s)`);
    }
  }, [activePage.shapes, lang, selectedIds]);

  const handlePaste = useCallback(() => {
    if (clipboard.length === 0) return;
    const newIds = new Set<number>();
    mutateDoc((prev) => {
      let nextId = prev.next_id;
      const clones = clipboard.map((s) => {
        const id = nextId++;
        newIds.add(id);
        return {
          ...structuredClone(s),
          id,
          rect: { ...s.rect, x: s.rect.x + 24, y: s.rect.y + 24 },
        };
      });
      const idx = Math.min(prev.active_page_index, prev.pages.length - 1);
      const pages = prev.pages.map((p, i) => (i === idx ? { ...p, shapes: [...p.shapes, ...clones] } : p));
      return { ...prev, pages, next_id: nextId };
    });
    setSelectedIds(newIds);
    setSelectedConnId(null);
  }, [clipboard, mutateDoc]);

  const handleDuplicate = useCallback(() => {
    const items = activePage.shapes.filter((s) => selectedIds.has(s.id));
    if (items.length === 0) return;
    const newIds = new Set<number>();
    mutateDoc((prev) => {
      let nextId = prev.next_id;
      const clones = items.map((s) => {
        const id = nextId++;
        newIds.add(id);
        return {
          ...structuredClone(s),
          id,
          rect: { ...s.rect, x: s.rect.x + 24, y: s.rect.y + 24 },
        };
      });
      const idx = Math.min(prev.active_page_index, prev.pages.length - 1);
      const pages = prev.pages.map((p, i) => (i === idx ? { ...p, shapes: [...p.shapes, ...clones] } : p));
      return { ...prev, pages, next_id: nextId };
    });
    setSelectedIds(newIds);
  }, [activePage.shapes, mutateDoc, selectedIds]);

  const handleGroupToggle = useCallback(
    (group: boolean) => {
      if (selectedIds.size < (group ? 2 : 1)) return;
      mutateDoc((prev) => {
        const gid = group ? prev.next_id : null;
        const idx = Math.min(prev.active_page_index, prev.pages.length - 1);
        const pages = prev.pages.map((p, i) =>
          i === idx
            ? {
                ...p,
                shapes: p.shapes.map((s) => (selectedIds.has(s.id) ? { ...s, group_id: gid } : s)),
              }
            : p
        );
        return { ...prev, pages, next_id: group ? prev.next_id + 1 : prev.next_id };
      });
    },
    [mutateDoc, selectedIds]
  );

  const handleZOrder = useCallback(
    (dir: "front" | "back") => {
      if (selectedIds.size === 0) return;
      mutateActivePage((p) => {
        const sel = p.shapes.filter((s) => selectedIds.has(s.id));
        const rest = p.shapes.filter((s) => !selectedIds.has(s.id));
        return { ...p, shapes: dir === "front" ? [...rest, ...sel] : [...sel, ...rest] };
      });
    },
    [mutateActivePage, selectedIds]
  );

  const handleAlign = useCallback(
    (mode: "left" | "centerH" | "right" | "top" | "centerV" | "bottom") => {
      mutateActivePage((p) => ({ ...p, shapes: alignShapes(p.shapes, selectedIds, mode) }));
    },
    [mutateActivePage, selectedIds]
  );

  const handleDistribute = useCallback(
    (axis: "horizontal" | "vertical") => {
      mutateActivePage((p) => ({ ...p, shapes: distributeShapes(p.shapes, selectedIds, axis) }));
    },
    [mutateActivePage, selectedIds]
  );

  const handleFitView = useCallback(
    (selectionOnly: boolean) => {
      setOpenMenu(null);
      const svg = svgRef.current;
      if (!svg) return;
      const box = svg.getBoundingClientRect();
      const targets = selectionOnly
        ? activePage.shapes.filter((s) => selectedIds.has(s.id))
        : activePage.shapes;
      const cam = computeFitCamera(targets.length > 0 ? targets : activePage.shapes, box.width, box.height);
      mutateActivePage((p) => ({ ...p, camera: cam }), false);
    },
    [activePage.shapes, mutateActivePage, selectedIds]
  );

  const handleZoomTo = useCallback(
    (targetZoom: number) => {
      const box = svgRef.current?.getBoundingClientRect();
      const w = box?.width ?? 0;
      const h = box?.height ?? 0;
      mutateActivePage((p) => ({ ...p, camera: zoomToPreset(p.camera, targetZoom, w, h) }), false);
    },
    [mutateActivePage]
  );

  const handleZoomIn = useCallback(() => {
    const box = svgRef.current?.getBoundingClientRect();
    const w = box?.width ?? 0;
    const h = box?.height ?? 0;
    mutateActivePage(
      (p) => ({ ...p, camera: zoomToPreset(p.camera, stepZoom(p.camera.zoom, "in"), w, h) }),
      false
    );
  }, [mutateActivePage]);

  const handleZoomOut = useCallback(() => {
    const box = svgRef.current?.getBoundingClientRect();
    const w = box?.width ?? 0;
    const h = box?.height ?? 0;
    mutateActivePage(
      (p) => ({ ...p, camera: zoomToPreset(p.camera, stepZoom(p.camera.zoom, "out"), w, h) }),
      false
    );
  }, [mutateActivePage]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");

      if (e.code === "Space" && !inInput) {
        setSpacePressed(true);
        return;
      }
      if (inInput) return;

      const ctrl = e.ctrlKey || e.metaKey;
      const is2dMode = editorMode === "diagram" || editorMode === "network";

      // Global file shortcuts (work across Map, Network, Drafting & 3D, EN & FA keyboards)
      if (ctrl && (e.code === "KeyO" || e.key.toLowerCase() === "o")) {
        e.preventDefault();
        void handleOpenDoc();
        return;
      }
      if (ctrl && (e.code === "KeyS" || e.key.toLowerCase() === "s")) {
        e.preventDefault();
        void handleSave();
        return;
      }
      if (ctrl && (e.code === "KeyN" || e.key.toLowerCase() === "n")) {
        e.preventDefault();
        handleNewDoc();
        return;
      }
      // Prevent accidental WebView reload on Ctrl+R in ALL modes
      if (ctrl && (e.code === "KeyR" || e.key.toLowerCase() === "r")) {
        e.preventDefault();
        if (is2dMode) {
          setHistory((h) => redoHistory(h));
        }
        return;
      }

      if (!is2dMode) return;

      if (ctrl && (e.code === "KeyZ" || e.key.toLowerCase() === "z") && !e.shiftKey) {
        e.preventDefault();
        setHistory((h) => undoHistory(h));
      } else if (
        (ctrl && (e.code === "KeyY" || e.key.toLowerCase() === "y")) ||
        (ctrl && e.shiftKey && (e.code === "KeyZ" || e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        setHistory((h) => redoHistory(h));
      } else if (ctrl && (e.code === "KeyC" || e.key.toLowerCase() === "c")) {
        e.preventDefault();
        handleCopy();
      } else if (ctrl && (e.code === "KeyV" || e.key.toLowerCase() === "v")) {
        e.preventDefault();
        handlePaste();
      } else if (ctrl && (e.code === "KeyD" || e.key.toLowerCase() === "d")) {
        e.preventDefault();
        handleDuplicate();
      } else if (ctrl && (e.code === "KeyA" || e.key.toLowerCase() === "a")) {
        e.preventDefault();
        setSelectedIds(new Set(activePage.shapes.map((s) => s.id)));
        setSelectedConnId(null);
      } else if (ctrl && (e.key === "=" || e.key === "+" || e.code === "Equal" || e.code === "NumpadAdd")) {
        e.preventDefault();
        handleZoomIn();
      } else if (ctrl && (e.key === "-" || e.key === "_" || e.code === "Minus" || e.code === "NumpadSubtract")) {
        e.preventDefault();
        handleZoomOut();
      } else if (ctrl && (e.key === "0" || e.code === "Digit0" || e.code === "Numpad0")) {
        e.preventDefault();
        handleZoomTo(1.0);
      } else if (!ctrl && !e.altKey && e.shiftKey && (e.key === "!" || e.code === "Digit1")) {
        e.preventDefault();
        handleFitView(false);
      } else if (!ctrl && !e.altKey && e.shiftKey && (e.key === "@" || e.code === "Digit2")) {
        if (selectedIds.size > 0) {
          e.preventDefault();
          handleFitView(true);
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        handleDeleteSelection();
      } else if (e.key === "Escape") {
        setPendingConnect(null);
        setOpenMenu(null);
        setShowSettingsPage(false);
        setTool("select");
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpacePressed(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    activePage.shapes,
    editorMode,
    handleCopy,
    handleDeleteSelection,
    handleDuplicate,
    handleFitView,
    handleNewDoc,
    handleOpenDoc,
    handlePaste,
    handleSave,
    handleZoomIn,
    handleZoomOut,
    handleZoomTo,
    selectedIds.size,
  ]);

  // Canvas pointer handlers
  const getScreenPt = (e: React.PointerEvent | React.WheelEvent): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    return {
      x: e.clientX - (rect?.left ?? 0),
      y: e.clientY - (rect?.top ?? 0),
    };
  };

  // Native non-passive wheel listener so Ctrl/Cmd + wheel & trackpad pinch zoom smoothly
  // around the cursor without triggering browser page zoom.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = svg.getBoundingClientRect();
        const cursor: Point = {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        };
        mutateActivePage((p) => {
          const nextZoom = computeWheelZoom(p.camera.zoom, e.deltaY, e.deltaMode);
          return { ...p, camera: zoomAroundPoint(p.camera, nextZoom, cursor) };
        }, false);
      } else {
        e.preventDefault();
        mutateActivePage(
          (p) => ({
            ...p,
            camera: {
              ...p.camera,
              pan_x: p.camera.pan_x - e.deltaX,
              pan_y: p.camera.pan_y - e.deltaY,
            },
          }),
          false
        );
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [showSettingsPage, mutateActivePage]);

  const createShapeAt = (worldPt: Point, overrideStencilId?: string) => {
    const snappedX = snapToGrid(worldPt.x, doc.grid.spacing, doc.grid.snap_enabled);
    const snappedY = snapToGrid(worldPt.y, doc.grid.spacing, doc.grid.snap_enabled);
    const chosenLayer =
      activePage.layers.find((l) => l.id === activeLayerId) ??
      activePage.layers.find((l) => l.visible && !l.locked && !l.floor_plan) ??
      activePage.layers[0];
    if (chosenLayer && (chosenLayer.locked || !chosenLayer.visible)) {
      setStatusMsg(
        lang === "fa"
          ? `لایه «${chosenLayer.name}» قفل یا مخفی است — لایه دیگری انتخاب کنید یا قفل را باز کنید.`
          : `Active layer "${chosenLayer.name}" is locked or hidden — unlock it or select another layer.`
      );
      return;
    }
    const activeLayer = chosenLayer?.id ?? 1;

    let kind: ShapeKind = "RoundedRect";
    let w = 150;
    let h = 72;
    let text = lang === "fa" ? "تجهیز جدید" : "New Item";
    let stencilId: string | null = null;
    let rackUnits: number | null = null;
    let watts: number | null = null;
    let fov: Shape["fov"] = null;

    if (overrideStencilId) {
      const st = stencilMap.get(overrideStencilId);
      if (st) {
        kind = "Stencil";
        stencilId = st.id;
        w = st.default_size.w;
        h = st.default_size.h;
        text = lang === "fa" ? st.name_fa : st.name_en;
        rackUnits = st.rack_units;
        watts = st.default_watts;
        if (st.supports_fov) {
          const spec = st.cctv_spec;
          const isMot = spec?.lens_kind === "motorized";
          fov = {
            enabled: true,
            angle_deg: spec?.fov_deg ?? 90,
            range_meters: spec?.effective_range_m ?? 15,
            heading_deg: 0,
            color_rgba: isMot ? [139, 92, 246, 56] : [0, 229, 229, 52],
          };
        }
      }
    } else if (tool === "rect") kind = "Rectangle";
    else if (tool === "ellipse") kind = "Ellipse";
    else if (tool === "diamond") kind = "Diamond";
    else if (tool === "text") {
      kind = "Text";
      w = 160;
      h = 40;
      text = lang === "fa" ? "متن نمونه" : "Sample Text";
    } else if (tool === "stencil" && activeStencilId) {
      const st = stencilMap.get(activeStencilId);
      if (st) {
        kind = "Stencil";
        stencilId = st.id;
        w = st.default_size.w;
        h = st.default_size.h;
        text = lang === "fa" ? st.name_fa : st.name_en;
        rackUnits = st.rack_units;
        watts = st.default_watts;
        if (st.supports_fov) {
          const spec = st.cctv_spec;
          const isMot = spec?.lens_kind === "motorized";
          fov = {
            enabled: true,
            angle_deg: spec?.fov_deg ?? 90,
            range_meters: spec?.effective_range_m ?? 15,
            heading_deg: 0,
            color_rgba: isMot ? [139, 92, 246, 56] : [0, 229, 229, 52],
          };
        }
      }
    }

    let createdId = 0;
    mutateDoc((prev) => {
      createdId = prev.next_id;
      const newShape: Shape = {
        id: createdId,
        kind,
        stencil_id: stencilId,
        rect: { x: snappedX - w * 0.5, y: snappedY - h * 0.5, w, h },
        rotation_deg: 0,
        layer_id: activeLayer,
        group_id: null,
        text,
        style: {
          fill: themeMode === "dark" ? [18, 22, 34, 240] : [255, 255, 255, 245],
          stroke: [22, 139, 255, 255],
          stroke_width: 1.8,
          corner_radius: 10,
          shadow: false,
          text_color: themeMode === "dark" ? [244, 247, 251, 255] : [11, 18, 32, 255],
          font_size: 13,
          font_family: "Vazirmatn",
          use_theme_colors: false,
        },
        meta: {
          display_name: text,
          ip_address: "",
          mac_address: "",
          model: "",
          brand: "",
          serial_number: "",
          location: "",
          vlan: "",
          active: true,
          rack_u_height: rackUnits,
          power_watts: watts,
          notes: "",
        },
        fov,
      };
      const idx = Math.min(prev.active_page_index, prev.pages.length - 1);
      const pages = prev.pages.map((p, i) => (i === idx ? { ...p, shapes: [...p.shapes, newShape] } : p));
      return { ...prev, pages, next_id: prev.next_id + 1 };
    });
    setSelectedIds(new Set([createdId]));
    setSelectedConnId(null);
    setTool("select");
  };

  const completeConnection = async (toShapeId: number, toPortId: string) => {
    // Re-terminating an existing cable endpoint
    if (reconnectingEnd) {
      const existing = activePage.connectors.find((c) => c.id === reconnectingEnd.connId);
      if (existing) {
        const nextFrom =
          reconnectingEnd.end === "from"
            ? { shape_id: toShapeId, port_id: toPortId }
            : existing.from;
        const nextTo =
          reconnectingEnd.end === "to"
            ? { shape_id: toShapeId, port_id: toPortId }
            : existing.to;
        try {
          await invoke("validate_port_connection", {
            page: stripFloorPlansForIpc(activePage),
            fromShapeId: nextFrom.shape_id,
            fromPortId: nextFrom.port_id,
            toShapeId: nextTo.shape_id,
            toPortId: nextTo.port_id,
            ignoreConnectorId: existing.id,
          });
          let nextMedia = existing.media;
          let nextColor = existing.color;
          let nextWidth = existing.width;
          if (!existing.cable_type || existing.cable_type === "Auto") {
            let detected: CableType = detectCableTypeLocal(
              activePage,
              nextFrom.shape_id,
              nextFrom.port_id,
              nextTo.shape_id,
              nextTo.port_id,
              stencilMap
            );
            try {
              const info = await invoke<DetectedCableInfo>("detect_cable_type_cmd", {
                page: stripFloorPlansForIpc(activePage),
                fromShapeId: nextFrom.shape_id,
                fromPortId: nextFrom.port_id,
                toShapeId: nextTo.shape_id,
                toPortId: nextTo.port_id,
              });
              detected = info.cable_type;
            } catch {
              // fallback to local detection
            }
            const cStyle = cableVisualStyle(detected);
            nextMedia = cableTypeToLinkMedia(detected);
            nextColor = cStyle.color;
            nextWidth = cStyle.strokeWidth;
          }
          mutateActivePage((p) => ({
            ...p,
            connectors: p.connectors.map((c) =>
              c.id === existing.id
                ? { ...c, from: nextFrom, to: nextTo, media: nextMedia, color: nextColor, width: nextWidth }
                : c
            ),
          }));
          setStatusMsg(lang === "fa" ? `کابل به پورت ${toPortId} منتقل شد` : `Moved cable end to ${toPortId}`);
        } catch (err) {
          setErrorBanner(String(err));
        }
      }
      setReconnectingEnd(null);
      return;
    }

    const findPortKind = (shapeId: number, portId: string) => {
      const sh = activePage.shapes.find((s) => s.id === shapeId);
      const st = sh?.stencil_id ? stencilMap.get(sh.stencil_id) : undefined;
      return st?.ports.find((p) => p.id === portId)?.kind;
    };

    if (!pendingConnect) {
      // Prevent starting from an already occupied wired port (wireless RF ports support multiple clients)
      const occ = connectedPortsByShape.get(toShapeId)?.get(toPortId);
      if (occ && findPortKind(toShapeId, toPortId) !== "Wireless") {
        setErrorBanner(
          lang === "fa"
            ? `پورت ${toPortId} قبلاً به ${occ.peerLabel} متصل است.`
            : `Port ${toPortId} is already connected to ${occ.peerLabel}.`
        );
        return;
      }
      setPendingConnect({ shapeId: toShapeId, portId: toPortId });
      setStatusMsg(lang === "fa" ? `مبدأ: ${toPortId} — پورت مقصد را انتخاب کنید` : `From ${toPortId} — click target port`);
      return;
    }
    if (pendingConnect.shapeId === toShapeId && pendingConnect.portId === toPortId) {
      setPendingConnect(null);
      return;
    }
    try {
      await invoke("validate_port_connection", {
        page: stripFloorPlansForIpc(activePage),
        fromShapeId: pendingConnect.shapeId,
        fromPortId: pendingConnect.portId,
        toShapeId,
        toPortId,
        ignoreConnectorId: null,
      });
    } catch (err) {
      setErrorBanner(String(err));
      setPendingConnect(null);
      return;
    }
    let effectiveCable: CableType = connectCableType;
    if (connectCableType === "Auto") {
      effectiveCable = detectCableTypeLocal(
        activePage,
        pendingConnect.shapeId,
        pendingConnect.portId,
        toShapeId,
        toPortId,
        stencilMap
      );
      try {
        const info = await invoke<DetectedCableInfo>("detect_cable_type_cmd", {
          page: stripFloorPlansForIpc(activePage),
          fromShapeId: pendingConnect.shapeId,
          fromPortId: pendingConnect.portId,
          toShapeId,
          toPortId,
        });
        effectiveCable = info.cable_type;
      } catch {
        // local detection mirror already resolved effectiveCable
      }
    }
    const cStyle = cableVisualStyle(effectiveCable);
    const resolvedMedia = cableTypeToLinkMedia(effectiveCable);
    const resolvedSpeed = cableDefaultSpeed(effectiveCable);
    let newConnId = 0;
    mutateDoc((prev) => {
      newConnId = prev.next_id;
      const conn: Connector = {
        id: newConnId,
        kind: connectKind,
        media: resolvedMedia,
        cable_type: connectCableType,
        show_cable_badge: true,
        from: { shape_id: pendingConnect.shapeId, port_id: pendingConnect.portId },
        to: { shape_id: toShapeId, port_id: toPortId },
        label: "",
        speed_label: resolvedSpeed,
        vlan: "",
        length_meters: null,
        color: cStyle.color,
        width: cStyle.strokeWidth,
        enabled: true,
        manual_points: manualCableMode && manualCableWaypoints.length > 0 ? [...manualCableWaypoints] : [],
      };
      const idx = Math.min(prev.active_page_index, prev.pages.length - 1);
      const pages = prev.pages.map((p, i) => (i === idx ? { ...p, connectors: [...p.connectors, conn] } : p));
      return { ...prev, pages, next_id: prev.next_id + 1 };
    });
    const badgeTxt = lang === "fa" ? cStyle.badgeFa : cStyle.badgeEn;
    setStatusMsg(
      connectCableType === "Auto"
        ? lang === "fa"
          ? `تشخیص خودکار لینک: ${badgeTxt}`
          : `Auto-detected link: ${badgeTxt}`
        : lang === "fa"
        ? `لینک ایجاد شد: ${badgeTxt}`
        : `Connected: ${badgeTxt}`
    );
    setPendingConnect(null);
    setSelectedIds(new Set());
    setSelectedConnId(newConnId);
    setManualCableWaypoints([]);
  };

  const snapCadPoint = (worldPt: Point): { pt: Point; snappedToEndpoint: boolean } => {
    const ents = activePage.cad_entities ?? [];
    const tol = 14 / Math.max(0.25, activePage.camera.zoom);
    let best: Point | null = null;
    let bestDist = tol;
    for (const ent of ents) {
      const pts: Point[] =
        ent.kind === "rect"
          ? [
              { x: ent.x1, y: ent.y1 },
              { x: ent.x2, y: ent.y1 },
              { x: ent.x2, y: ent.y2 },
              { x: ent.x1, y: ent.y2 },
            ]
          : [
              { x: ent.x1, y: ent.y1 },
              { x: ent.x2, y: ent.y2 },
            ];
      for (const p of pts) {
        const d = Math.hypot(worldPt.x - p.x, worldPt.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
    }
    if (best) return { pt: best, snappedToEndpoint: true };
    return {
      pt: {
        x: snapToGrid(worldPt.x, doc.grid.spacing, doc.grid.snap_enabled),
        y: snapToGrid(worldPt.y, doc.grid.spacing, doc.grid.snap_enabled),
      },
      snappedToEndpoint: false,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    setOpenMenu(null);
    const screenPt = getScreenPt(e);
    const worldPt = screenToWorld(screenPt, activePage.camera);

    // Track Surface Pen vs Touch for palm rejection & auto touch mode
    if (e.pointerType === "pen") {
      activePenIdRef.current = e.pointerId;
    } else if (e.pointerType === "touch") {
      // Palm rejection: ignore stray touch contacts while Surface Pen is actively down
      if (activePenIdRef.current !== null) return;
      if (!touchMode) setTouchMode(true);
      activeTouchPointersRef.current.set(e.pointerId, screenPt);
      if (activeTouchPointersRef.current.size === 2) {
        const pts = Array.from(activeTouchPointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
        pinchStateRef.current = {
          active: true,
          startDist: Math.max(10, dist),
          startMidScreen: mid,
          startZoom: activePage.camera.zoom,
          startPanX: activePage.camera.pan_x,
          startPanY: activePage.camera.pan_y,
        };
        dragStateRef.current.kind = "none";
        setRubberBand(null);
        return;
      }
    }

    const isPenBarrelPan = e.pointerType === "pen" && (e.button === 2 || e.buttons === 2);
    const isSingleTouchPan = e.pointerType === "touch" && tool === "select" && !e.shiftKey;

    if (e.button === 1 || tool === "pan" || spacePressed || isPenBarrelPan || isSingleTouchPan) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        kind: "pan",
        pointerId: e.pointerId,
        startScreen: screenPt,
        startWorld: worldPt,
        moved: false,
        origPanX: activePage.camera.pan_x,
        origPanY: activePage.camera.pan_y,
        origRects: new Map(),
      };
      return;
    }

    if (!readOnlyMode && (tool === "rect" || tool === "ellipse" || tool === "diamond" || tool === "text" || tool === "stencil")) {
      createShapeAt(worldPt);
      return;
    }

    if (editorMode === "cad" && !readOnlyMode) {
      if (cadTool === "eraser") return;
      const snapped = snapCadPoint(worldPt);
      const sx = snapped.pt.x;
      const sy = snapped.pt.y;
      // Pick active layer only if unlocked & visible; otherwise automatically fall back to any unlocked layer (or create one).
      const activeCand = activePage.layers.find((l) => l.id === activeLayerId && l.visible && !l.locked);
      const fallbackCand =
        activeCand ??
        activePage.layers.find((l) => l.visible && !l.locked && !l.floor_plan) ??
        activePage.layers.find((l) => l.visible && !l.locked);

      const commitCadEntity = (startPt: Point, endPt: Point, kind: typeof cadTool, labelText = "") => {
        mutateDoc((prev) => {
          let nextId = prev.next_id;
          let targetLid = fallbackCand?.id;
          const curPage = prev.pages[prev.active_page_index];
          let extraLayer: typeof curPage.layers[number] | null = null;
          if (targetLid == null) {
            targetLid = nextId++;
            extraLayer = {
              id: targetLid,
              name: lang === "fa" ? "📐 معماری (CAD)" : "📐 Architecture (CAD)",
              visible: true,
              locked: false,
              opacity: 1,
            };
          }
          const entId = nextId++;
          const ent: CadEntity = {
            id: entId,
            kind,
            layer_id: targetLid,
            x1: startPt.x,
            y1: startPt.y,
            x2: endPt.x,
            y2: endPt.y,
            thickness: kind === "label" ? 2 : cadWallThickness,
            label: labelText,
            color: null,
          };
          const pages = prev.pages.map((p, i) =>
            i === prev.active_page_index
              ? {
                  ...p,
                  layers: extraLayer ? [...p.layers, extraLayer] : p.layers,
                  cad_entities: [...(p.cad_entities ?? []), ent],
                }
              : p
          );
          return { ...prev, pages, next_id: nextId };
        });
      };

      if (cadTool === "label") {
        const txt = window.prompt(
          lang === "fa" ? "نام اتاق / برچسب معماری:" : "Room / Architectural Label:",
          lang === "fa" ? "اتاق سرور" : "Server Room"
        );
        if (txt && txt.trim()) {
          commitCadEntity({ x: sx, y: sy }, { x: sx, y: sy }, "label", txt.trim());
        }
        return;
      }

      if (!cadDraftStart) {
        setCadDraftStart({ x: sx, y: sy });
        setCursorWorldPt({ x: sx, y: sy });
        cadDragRef.current = { active: true, dragged: false, pointerId: e.pointerId };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        setStatusMsg(
          lang === "fa"
            ? "بکشید و رها کنید یا نقطه دوم را کلیک کنید (Esc برای لغو)"
            : "Drag & release or click second point (Esc to cancel)"
        );
      } else {
        let ex = sx;
        let ey = sy;
        if ((cadOrtho || e.shiftKey) && cadTool !== "rect" && cadTool !== "circle") {
          const adx = Math.abs(ex - cadDraftStart.x);
          const ady = Math.abs(ey - cadDraftStart.y);
          if (adx > ady) ey = cadDraftStart.y;
          else ex = cadDraftStart.x;
        }
        if (Math.hypot(ex - cadDraftStart.x, ey - cadDraftStart.y) >= 4) {
          commitCadEntity(cadDraftStart, { x: ex, y: ey }, cadTool);
          // AutoCAD-style continuous chaining for walls and lines (Esc or Right-Click to stop)
          if (cadTool === "wall" || cadTool === "line") {
            setCadDraftStart({ x: ex, y: ey });
            setCursorWorldPt({ x: ex, y: ey });
            setStatusMsg(
              lang === "fa"
                ? "ادامه رسم از نقطه قبلی — کلیک بعدی یا راست‌کلیک / Esc برای پایان"
                : "Continuing from previous endpoint — click next point or Right-Click / Esc to finish"
            );
          } else {
            setCadDraftStart(null);
          }
        } else {
          setCadDraftStart(null);
        }
        cadDragRef.current = { active: false, dragged: false, pointerId: -1 };
      }
      return;
    }

    if (tool === "connect") {
      if (manualCableMode && pendingConnect && !readOnlyMode) {
        let wx = snapToGrid(worldPt.x, doc.grid.spacing, doc.grid.snap_enabled);
        let wy = snapToGrid(worldPt.y, doc.grid.spacing, doc.grid.snap_enabled);
        if (e.shiftKey && manualCableWaypoints.length > 0) {
          const prevPt = manualCableWaypoints[manualCableWaypoints.length - 1];
          if (Math.abs(wx - prevPt.x) > Math.abs(wy - prevPt.y)) wy = prevPt.y;
          else wx = prevPt.x;
        }
        setManualCableWaypoints((pts) => [...pts, { x: wx, y: wy }]);
        setStatusMsg(
          lang === "fa"
            ? `نقطه مسیر دستی #${manualCableWaypoints.length + 1} ثبت شد — برای اتمام روی پورت/تجهیز مقصد کلیک کنید`
            : `Manual bend #${manualCableWaypoints.length + 1} added — click destination port/device to finish`
        );
        return;
      }
      setPendingConnect(null);
      setManualCableWaypoints([]);
      return;
    }

    if (!e.shiftKey) {
      setSelectedIds(new Set());
      setSelectedConnId(null);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      kind: "rubber",
      pointerId: e.pointerId,
      startScreen: screenPt,
      startWorld: worldPt,
      moved: false,
      origPanX: activePage.camera.pan_x,
      origPanY: activePage.camera.pan_y,
      origRects: new Map(),
    };
    setRubberBand({ x: worldPt.x, y: worldPt.y, w: 0, h: 0 });
  };

  const handleShapePointerDown = (e: React.PointerEvent, shape: Shape) => {
    if (editorMode === "cad") return;
    e.stopPropagation();
    setOpenMenu(null);
    if (e.pointerType === "touch" && activePenIdRef.current !== null) return;
    if (e.pointerType === "pen") {
      activePenIdRef.current = e.pointerId;
      // Surface Pen eraser button deletes the tapped shape cleanly with undo support
      if (!readOnlyMode && (e.button === 5 || e.buttons === 32)) {
        setHistory((h) => {
          const nextDoc: DocumentModel = {
            ...h.present,
            pages: h.present.pages.map((p, idx) =>
              idx === h.present.active_page_index
                ? {
                    ...p,
                    shapes: p.shapes.filter((sh) => sh.id !== shape.id),
                    connectors: p.connectors.filter(
                      (c) => c.from.shape_id !== shape.id && c.to.shape_id !== shape.id
                    ),
                  }
                : p
            ),
          };
          return commitChange(h, nextDoc);
        });
        setSelectedIds(new Set());
        setStatusMsg(lang === "fa" ? "حذف با پاک‌کن قلم Surface" : "Erased with Surface Pen");
        return;
      }
    }
    if (readOnlyMode) {
      setSelectedIds(new Set([shape.id]));
      setSelectedConnId(null);
      if (editorMode === "network" && pingMode) {
        if (pingSourceId === null) {
          setPingSourceId(shape.id);
          setStatusMsg(lang === "fa" ? "مقصد پینگ را انتخاب کنید..." : "Select Ping destination device...");
        } else {
          void runPingBetween(pingSourceId, shape.id);
          setPingSourceId(null);
        }
      }
      return;
    }
    const layer = activePage.layers.find((l) => l.id === shape.layer_id);
    if (layer?.locked) return;

    const screenPt = getScreenPt(e);
    const worldPt = screenToWorld(screenPt, activePage.camera);

    if (editorMode === "network" && pingMode) {
      if (pingSourceId === null) {
        setPingSourceId(shape.id);
        setSelectedIds(new Set([shape.id]));
        setStatusMsg(lang === "fa" ? "مقصد پینگ را انتخاب کنید..." : "Select Ping destination device...");
      } else {
        void runPingBetween(pingSourceId, shape.id);
        setPingSourceId(null);
      }
      return;
    }

    if (tool === "connect") {
      const nearest = findNearestPort(shape, shape.stencil_id ? stencilMap.get(shape.stencil_id) : undefined, worldPt);
      completeConnection(shape.id, nearest.port.id);
      return;
    }

    let nextSelected = new Set(selectedIds);
    if (e.shiftKey) {
      if (nextSelected.has(shape.id)) nextSelected.delete(shape.id);
      else nextSelected.add(shape.id);
    } else if (!nextSelected.has(shape.id)) {
      nextSelected = new Set([shape.id]);
      if (shape.group_id !== null) {
        activePage.shapes
          .filter((s) => s.group_id === shape.group_id)
          .forEach((s) => nextSelected.add(s.id));
      }
    }
    setSelectedIds(nextSelected);
    setSelectedConnId(null);

    const origRects = new Map<number, Rect>();
    activePage.shapes.forEach((s) => {
      if (nextSelected.has(s.id)) origRects.set(s.id, { ...s.rect });
    });

    svgRef.current?.setPointerCapture(e.pointerId);
    setHistory((h) => beginTransaction(h));
    dragStateRef.current = {
      kind: "move",
      pointerId: e.pointerId,
      startScreen: screenPt,
      startWorld: worldPt,
      moved: false,
      origPanX: activePage.camera.pan_x,
      origPanY: activePage.camera.pan_y,
      origRects,
    };
  };

  const handleResizePointerDown = (e: React.PointerEvent, shape: Shape, handle: ResizeHandle) => {
    e.stopPropagation();
    const screenPt = getScreenPt(e);
    const worldPt = screenToWorld(screenPt, activePage.camera);
    const origRects = new Map<number, Rect>([[shape.id, { ...shape.rect }]]);
    svgRef.current?.setPointerCapture(e.pointerId);
    setHistory((h) => beginTransaction(h));
    dragStateRef.current = {
      kind: "resize",
      pointerId: e.pointerId,
      startScreen: screenPt,
      startWorld: worldPt,
      moved: false,
      origPanX: activePage.camera.pan_x,
      origPanY: activePage.camera.pan_y,
      origRects,
      resizeHandle: handle,
      resizeShapeId: shape.id,
    };
  };

  const handleRotatePointerDown = (e: React.PointerEvent, shape: Shape) => {
    e.stopPropagation();
    const screenPt = getScreenPt(e);
    const worldPt = screenToWorld(screenPt, activePage.camera);
    svgRef.current?.setPointerCapture(e.pointerId);
    setHistory((h) => beginTransaction(h));
    dragStateRef.current = {
      kind: "rotate",
      pointerId: e.pointerId,
      startScreen: screenPt,
      startWorld: worldPt,
      moved: false,
      origPanX: activePage.camera.pan_x,
      origPanY: activePage.camera.pan_y,
      origRects: new Map(),
      rotateShapeId: shape.id,
      rotateCenter: shape.fov?.enabled
        ? getCameraLensOrigin(shape, shape.stencil_id ? stencilMap.get(shape.stencil_id) : undefined)
        : { x: shape.rect.x + shape.rect.w * 0.5, y: shape.rect.y + shape.rect.h * 0.5 },
      rotateMode: shape.fov?.enabled ? "fov" : "shape",
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const screenPt = getScreenPt(e);

    if (e.pointerType === "touch") {
      if (activePenIdRef.current !== null) return;
      if (activeTouchPointersRef.current.has(e.pointerId)) {
        activeTouchPointersRef.current.set(e.pointerId, screenPt);
      }
      if (pinchStateRef.current?.active && activeTouchPointersRef.current.size >= 2) {
        const pts = Array.from(activeTouchPointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
        const ps = pinchStateRef.current;
        const scaleFactor = dist / ps.startDist;
        const nextZoom = Math.max(0.15, Math.min(4.0, ps.startZoom * scaleFactor));
        const worldMidX = (ps.startMidScreen.x - ps.startPanX) / ps.startZoom;
        const worldMidY = (ps.startMidScreen.y - ps.startPanY) / ps.startZoom;
        const nextPanX = mid.x - worldMidX * nextZoom;
        const nextPanY = mid.y - worldMidY * nextZoom;
        mutateActivePage((p) => ({
          ...p,
          camera: { pan_x: nextPanX, pan_y: nextPanY, zoom: nextZoom },
        }));
        return;
      }
    }

    if (editorMode === "cad" && cadTool !== "eraser") {
      const wp = screenToWorld(screenPt, activePage.camera);
      const snapped = snapCadPoint(wp);
      setCadSnapPt(snapped.snappedToEndpoint ? snapped.pt : null);
      if (cadDraftStart) {
        setCursorWorldPt(snapped.pt);
        if (cadDragRef.current.active && Math.hypot(snapped.pt.x - cadDraftStart.x, snapped.pt.y - cadDraftStart.y) >= 8) {
          cadDragRef.current.dragged = true;
        }
      }
    } else if (tool === "connect" && manualCableMode && pendingConnect) {
      const wp = screenToWorld(screenPt, activePage.camera);
      setCursorWorldPt({
        x: snapToGrid(wp.x, doc.grid.spacing, doc.grid.snap_enabled),
        y: snapToGrid(wp.y, doc.grid.spacing, doc.grid.snap_enabled),
      });
    }

    if (editorMode === "cad" && cadDraftStart && cadDragRef.current.active) {
      const wasDragged = cadDragRef.current.dragged;
      const pid = cadDragRef.current.pointerId;
      cadDragRef.current = { active: false, dragged: false, pointerId: -1 };
      if (pid >= 0) {
        try {
          e.currentTarget.releasePointerCapture(pid);
        } catch {
          // ignore
        }
      }
      if (wasDragged && cadTool !== "eraser" && cadTool !== "label") {
        const screenPt = getScreenPt(e);
        const wp = screenToWorld(screenPt, activePage.camera);
        const snappedUp = snapCadPoint(wp);
        let ex = snappedUp.pt.x;
        let ey = snappedUp.pt.y;
        if ((cadOrtho || e.shiftKey) && cadTool !== "rect" && cadTool !== "circle") {
          if (Math.abs(ex - cadDraftStart.x) > Math.abs(ey - cadDraftStart.y)) ey = cadDraftStart.y;
          else ex = cadDraftStart.x;
        }
        if (Math.hypot(ex - cadDraftStart.x, ey - cadDraftStart.y) >= 4) {
          const startPt = cadDraftStart;
          const activeCand = activePage.layers.find((l) => l.id === activeLayerId && l.visible && !l.locked);
          const fallbackCand =
            activeCand ??
            activePage.layers.find((l) => l.visible && !l.locked && !l.floor_plan) ??
            activePage.layers.find((l) => l.visible && !l.locked);
          mutateDoc((prev) => {
            let nextId = prev.next_id;
            let targetLid = fallbackCand?.id;
            let extraLayer: typeof prev.pages[number]["layers"][number] | null = null;
            if (targetLid == null) {
              targetLid = nextId++;
              extraLayer = {
                id: targetLid,
                name: lang === "fa" ? "📐 معماری (CAD)" : "📐 Architecture (CAD)",
                visible: true,
                locked: false,
                opacity: 1,
              };
            }
            const entId = nextId++;
            const ent: CadEntity = {
              id: entId,
              kind: cadTool,
              layer_id: targetLid,
              x1: startPt.x,
              y1: startPt.y,
              x2: ex,
              y2: ey,
              thickness: cadWallThickness,
              label: "",
              color: null,
            };
            const pages = prev.pages.map((p, i) =>
              i === prev.active_page_index
                ? {
                    ...p,
                    layers: extraLayer ? [...p.layers, extraLayer] : p.layers,
                    cad_entities: [...(p.cad_entities ?? []), ent],
                  }
                : p
            );
            return { ...prev, pages, next_id: nextId };
          });
        }
        setCadDraftStart(null);
      }
      return;
    }
    const st = dragStateRef.current;
    if (st.kind === "none") return;
    if (st.kind === "waypoint" && st.waypointConnId !== undefined && st.waypointIdx !== undefined) {
      const wp = screenToWorld(screenPt, activePage.camera);
      const sx = snapToGrid(wp.x, doc.grid.spacing, doc.grid.snap_enabled);
      const sy = snapToGrid(wp.y, doc.grid.spacing, doc.grid.snap_enabled);
      const cid = st.waypointConnId;
      const widx = st.waypointIdx;
      mutateActivePage((p) => ({
        ...p,
        connectors: p.connectors.map((c) => {
          if (c.id !== cid || !c.manual_points) return c;
          const nextPts = c.manual_points.map((pt, i) => (i === widx ? { x: sx, y: sy } : pt));
          return { ...c, manual_points: nextPts };
        }),
      }));
      return;
    }
    if (st.kind === "floorplan") {
      const dxWorld = (screenPt.x - st.startScreen.x) / activePage.camera.zoom;
      const dyWorld = (screenPt.y - st.startScreen.y) / activePage.camera.zoom;
      const nx = (st.origFloorX ?? 0) + dxWorld;
      const ny = (st.origFloorY ?? 0) + dyWorld;
      if (st.floorLayerId !== undefined) {
        const lid = st.floorLayerId;
        mutateActivePage((p) => ({
          ...p,
          layers: p.layers.map((l) =>
            l.id === lid && l.floor_plan
              ? { ...l, floor_plan: { ...l.floor_plan, x: nx, y: ny } }
              : l
          ),
        }));
      } else {
        mutateActivePage((p) =>
          p.floor_plan ? { ...p, floor_plan: { ...p.floor_plan, x: nx, y: ny } } : p
        );
      }
      return;
    }
    const worldPt = screenToWorld(screenPt, activePage.camera);
    const dxScreen = screenPt.x - st.startScreen.x;
    const dyScreen = screenPt.y - st.startScreen.y;
    if (Math.hypot(dxScreen, dyScreen) > 2) st.moved = true;

    if (st.kind === "pan") {
      mutateActivePage(
        (p) => ({
          ...p,
          camera: {
            ...p.camera,
            pan_x: st.origPanX + dxScreen,
            pan_y: st.origPanY + dyScreen,
          },
        }),
        false
      );
      return;
    }

    if (st.kind === "rubber") {
      const rx = Math.min(st.startWorld.x, worldPt.x);
      const ry = Math.min(st.startWorld.y, worldPt.y);
      const rw = Math.abs(worldPt.x - st.startWorld.x);
      const rh = Math.abs(worldPt.y - st.startWorld.y);
      const box = { x: rx, y: ry, w: rw, h: rh };
      setRubberBand(box);
      const hits = new Set<number>();
      for (const s of activePage.shapes) {
        const layer = activePage.layers.find((l) => l.id === s.layer_id);
        if (layer && (!layer.visible || layer.locked)) continue;
        if (rectsIntersect(box, s.rect)) hits.add(s.id);
      }
      setSelectedIds(hits);
      return;
    }

    const dxWorld = worldPt.x - st.startWorld.x;
    const dyWorld = worldPt.y - st.startWorld.y;

    if (st.kind === "move") {
      let guideX: number | undefined;
      let guideY: number | undefined;
      mutateActivePage((p) => {
        const racks = p.shapes.filter((s) => isRackCabinet(s) && !st.origRects.has(s.id));
        const nextShapes = p.shapes.map((s) => {
          const orig = st.origRects.get(s.id);
          if (!orig) return s;
          let nx = snapToGrid(orig.x + dxWorld, doc.grid.spacing, doc.grid.snap_enabled);
          let ny = snapToGrid(orig.y + dyWorld, doc.grid.spacing, doc.grid.snap_enabled);
          let nw = orig.w;
          let nh = orig.h;
          let loc = s.meta.location;

          if (!isRackCabinet(s) && s.meta.rack_u_height && st.origRects.size === 1) {
            const cx = nx + nw * 0.5;
            const cy = ny + nh * 0.5;
            const hostRack = racks.find(
              (r) => cx >= r.rect.x && cx <= r.rect.x + r.rect.w && cy >= r.rect.y && cy <= r.rect.y + r.rect.h
            );
            if (hostRack) {
              const snapped = snapUnitToRackLocal(
                hostRack.rect,
                hostRack.meta.rack_u_height ?? 12,
                { x: nx, y: ny, w: nw, h: nh },
                s.meta.rack_u_height
              );
              nx = snapped.rect.x;
              ny = snapped.rect.y;
              nw = snapped.rect.w;
              nh = snapped.rect.h;
              loc = `U${snapped.bottomU}`;
            }
          }

          if (doc.grid.show_guides && st.origRects.size === 1) {
            for (const other of p.shapes) {
              if (other.id === s.id) continue;
              if (Math.abs(other.rect.x - nx) < 6) {
                nx = other.rect.x;
                guideX = other.rect.x;
              }
              if (Math.abs(other.rect.y - ny) < 6) {
                ny = other.rect.y;
                guideY = other.rect.y;
              }
            }
          }
          return { ...s, rect: { x: nx, y: ny, w: nw, h: nh }, meta: { ...s.meta, location: loc } };
        });
        return { ...p, shapes: nextShapes };
      });
      setGuideLines({ x: guideX, y: guideY });
      return;
    }

    if (st.kind === "resize" && st.resizeShapeId !== undefined && st.resizeHandle) {
      const orig = st.origRects.get(st.resizeShapeId);
      if (!orig) return;
      const handle = st.resizeHandle;
      let { x, y, w, h } = orig;
      if (handle.includes("e")) w = Math.max(24, snapToGrid(orig.w + dxWorld, doc.grid.spacing, doc.grid.snap_enabled));
      if (handle.includes("s")) h = Math.max(20, snapToGrid(orig.h + dyWorld, doc.grid.spacing, doc.grid.snap_enabled));
      if (handle.includes("w")) {
        const right = orig.x + orig.w;
        x = Math.min(right - 24, snapToGrid(orig.x + dxWorld, doc.grid.spacing, doc.grid.snap_enabled));
        w = right - x;
      }
      if (handle.includes("n")) {
        const bottom = orig.y + orig.h;
        y = Math.min(bottom - 20, snapToGrid(orig.y + dyWorld, doc.grid.spacing, doc.grid.snap_enabled));
        h = bottom - y;
      }
      const sid = st.resizeShapeId;
      mutateActivePage((p) => ({
        ...p,
        shapes: p.shapes.map((s) => (s.id === sid ? { ...s, rect: { x, y, w, h } } : s)),
      }));
      return;
    }

    if (st.kind === "rotate" && st.rotateShapeId !== undefined && st.rotateCenter) {
      const sid = st.rotateShapeId;
      if (st.rotateMode === "fov") {
        let rawDeg = (Math.atan2(worldPt.y - st.rotateCenter.y, worldPt.x - st.rotateCenter.x) * 180) / Math.PI;
        rawDeg = ((rawDeg % 360) + 360) % 360;
        const snappedDeg = e.shiftKey ? (Math.round(rawDeg / 15) * 15) % 360 : Math.round(rawDeg) % 360;
        mutateActivePage((p) => ({
          ...p,
          shapes: p.shapes.map((s) =>
            s.id === sid && s.fov
              ? { ...s, rotation_deg: 0, fov: { ...s.fov, heading_deg: snappedDeg } }
              : s
          ),
        }));
      } else {
        const angle = (Math.atan2(worldPt.y - st.rotateCenter.y, worldPt.x - st.rotateCenter.x) * 180) / Math.PI + 90;
        const snappedDeg = e.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle);
        mutateActivePage((p) => ({
          ...p,
          shapes: p.shapes.map((s) => (s.id === sid ? { ...s, rotation_deg: snappedDeg } : s)),
        }));
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "pen" && activePenIdRef.current === e.pointerId) {
      activePenIdRef.current = null;
    }
    if (e.pointerType === "touch") {
      activeTouchPointersRef.current.delete(e.pointerId);
      if (activeTouchPointersRef.current.size < 2 && pinchStateRef.current?.active) {
        pinchStateRef.current = null;
      }
    }
    const st = dragStateRef.current;
    if (st.kind === "none") return;
    if (st.pointerId >= 0) {
      try {
        e.currentTarget.releasePointerCapture(st.pointerId);
      } catch {
        // ignore
      }
    }
    if (st.kind === "move" || st.kind === "resize" || st.kind === "rotate") {
      setHistory((h) => endTransaction(h));
    }
    setRubberBand(null);
    setGuideLines({});
    dragStateRef.current = {
      kind: "none",
      pointerId: -1,
      startScreen: { x: 0, y: 0 },
      startWorld: { x: 0, y: 0 },
      moved: false,
      origPanX: 0,
      origPanY: 0,
      origRects: new Map(),
    };
  };

  // Pages management
  const addPage = () => {
    mutateDoc((prev) => {
      const id = prev.next_id;
      const num = prev.pages.length + 1;
      const page: Page = {
        id,
        name: lang === "fa" ? `صفحه ${num}` : `Page ${num}`,
        layers: [{ id: 1, name: "Layer 1", visible: true, locked: false }],
        shapes: [],
        connectors: [],
        camera: { pan_x: 40, pan_y: 40, zoom: 1 },
      };
      return {
        ...prev,
        pages: [...prev.pages, page],
        active_page_index: prev.pages.length,
        next_id: id + 1,
      };
    });
    setSelectedIds(new Set());
    setSelectedConnId(null);
  };

  const renamePage = (idx: number) => {
    const current = doc.pages[idx]?.name ?? "";
    const next = window.prompt(lang === "fa" ? "نام جدید صفحه:" : "Rename page:", current);
    if (!next || !next.trim()) return;
    mutateDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p, i) => (i === idx ? { ...p, name: next.trim() } : p)),
    }));
  };

  const deletePage = (idx: number) => {
    if (doc.pages.length <= 1) return;
    mutateDoc((prev) => {
      const pages = prev.pages.filter((_, i) => i !== idx);
      return {
        ...prev,
        pages,
        active_page_index: Math.min(prev.active_page_index, pages.length - 1),
      };
    });
    setSelectedIds(new Set());
    setSelectedConnId(null);
  };

  const movePage = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= doc.pages.length) return;
    mutateDoc((prev) => {
      const pages = [...prev.pages];
      const [item] = pages.splice(idx, 1);
      pages.splice(target, 0, item);
      return { ...prev, pages, active_page_index: target };
    });
  };

  const filteredStencils = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stencils.filter((s) => {
      if (category !== "All" && s.category !== category) return false;
      if (!q) return true;
      return (
        s.name_en.toLowerCase().includes(q) ||
        s.name_fa.toLowerCase().includes(q) ||
        s.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [category, searchQuery, stencils]);

  const singleSelectedShape =
    selectedIds.size === 1 ? activePage.shapes.find((s) => selectedIds.has(s.id)) ?? null : null;
  const selectedConnector =
    selectedConnId !== null ? activePage.connectors.find((c) => c.id === selectedConnId) ?? null : null;

  const gridStepPx = Math.max(8, doc.grid.spacing * activePage.camera.zoom);
  const gridOffsetX = positiveMod(activePage.camera.pan_x, gridStepPx);
  const gridOffsetY = positiveMod(activePage.camera.pan_y, gridStepPx);

  const startResize = (dir: "North" | "South" | "East" | "West" | "NorthWest" | "NorthEast" | "SouthWest" | "SouthEast") => {
    try {
      void getCurrentWindow().startResizeDragging(dir);
    } catch {
      // ignore outside Tauri
    }
  };

  const handleToggleMaximize = async () => {
    try {
      const next = await invoke<boolean>("toggle_workarea_maximize");
      setIsMaximized(next);
    } catch {
      try {
        const win = getCurrentWindow();
        await win.toggleMaximize();
        setIsMaximized(await win.isMaximized());
      } catch {
        // ignore
      }
    }
  };

  const executeCommandLine = (raw: string) => {
    const line = raw.trim();
    if (!line) return;
    setCmdHistory((prev) => [line, ...prev.filter((x) => x !== line)].slice(0, 40));
    setCmdHistIdx(-1);
    setCmdText("");

    const parts = line.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);
    const argStr = args.join(" ");

    // 1. Exact numeric length or relative coordinate while drawing in CAD mode (e.g. `5` = 5m, `@4,2` = dx 4m, dy 2m)
    if (editorMode === "cad" && cadDraftStart && cadTool !== "eraser" && cadTool !== "label") {
      const relMatch = line.match(/^@?(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      const lenMatch = line.match(/^(\d+(?:\.\d+)?)$/);
      if (relMatch || lenMatch) {
        let ex = cadDraftStart.x;
        let ey = cadDraftStart.y;
        if (relMatch) {
          ex = cadDraftStart.x + Number(relMatch[1]) * cadScalePxPerM;
          ey = cadDraftStart.y - Number(relMatch[2]) * cadScalePxPerM;
        } else if (lenMatch) {
          const distPx = Number(lenMatch[1]) * cadScalePxPerM;
          const cur = cursorWorldPt ?? { x: cadDraftStart.x + 100, y: cadDraftStart.y };
          let ang = Math.atan2(cur.y - cadDraftStart.y, cur.x - cadDraftStart.x);
          if (cadOrtho) ang = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
          ex = cadDraftStart.x + Math.cos(ang) * distPx;
          ey = cadDraftStart.y + Math.sin(ang) * distPx;
        }
        const activeCand = activePage.layers.find((l) => l.id === activeLayerId && l.visible && !l.locked);
        const fallbackCand =
          activeCand ??
          activePage.layers.find((l) => l.visible && !l.locked && !l.floor_plan) ??
          activePage.layers.find((l) => l.visible && !l.locked);
        const startPt = cadDraftStart;
        mutateDoc((prev) => {
          let nextId = prev.next_id;
          let targetLid = fallbackCand?.id;
          let extraLayer: typeof prev.pages[number]["layers"][number] | null = null;
          if (targetLid == null) {
            targetLid = nextId++;
            extraLayer = {
              id: targetLid,
              name: lang === "fa" ? "📐 معماری (CAD)" : "📐 Architecture (CAD)",
              visible: true,
              locked: false,
              opacity: 1,
            };
          }
          const ent: CadEntity = {
            id: nextId++,
            kind: cadTool,
            layer_id: targetLid,
            x1: startPt.x,
            y1: startPt.y,
            x2: ex,
            y2: ey,
            thickness: cadWallThickness,
            label: "",
            color: null,
          };
          const pages = prev.pages.map((p, i) =>
            i === prev.active_page_index
              ? {
                  ...p,
                  layers: extraLayer ? [...p.layers, extraLayer] : p.layers,
                  cad_entities: [...(p.cad_entities ?? []), ent],
                }
              : p
          );
          return { ...prev, pages, next_id: nextId };
        });
        if (cadTool === "wall" || cadTool === "line") {
          setCadDraftStart({ x: ex, y: ey });
        } else {
          setCadDraftStart(null);
        }
        setStatusMsg(lang === "fa" ? `ترسیم دقیق با فرمان «${line}» انجام شد.` : `Exact CAD segment drawn: ${line}`);
        return;
      }
    }

    // 2. Help / Guide
    if (cmd === "help" || cmd === "?" || cmd === "راهنما") {
      setSettingsTab("cli");
      setShowSettingsPage(true);
      return;
    }

    // 3. Mode switching
    if (cmd === "mode" || cmd === "حالت") {
      const m = (args[0] || "").toLowerCase();
      if (m === "cad" || m === "معماری") switchEditorMode("cad");
      else if (m === "network" || m === "net" || m === "شبکه") switchEditorMode("network");
      else if (m === "diagram" || m === "map" || m === "نقشه") switchEditorMode("diagram");
      else setStatusMsg(lang === "fa" ? "حالت‌های مجاز: mode diagram | network | cad" : "Valid modes: mode diagram | network | cad");
      return;
    }

    // 4. CAD Drafting Commands
    const cadMap: Record<string, CadEntityKind | "eraser"> = {
      w: "wall",
      wall: "wall",
      دیوار: "wall",
      l: "line",
      line: "line",
      خط: "line",
      rec: "rect",
      rect: "rect",
      room: "rect",
      اتاق: "rect",
      c: "circle",
      circle: "circle",
      دایره: "circle",
      d: "door",
      door: "door",
      درب: "door",
      win: "window",
      window: "window",
      پنجره: "window",
      col: "column",
      column: "column",
      ستون: "column",
      st: "stair",
      stair: "stair",
      پله: "stair",
      dim: "dimension",
      dimension: "dimension",
      اندازه: "dimension",
      t: "label",
      text: "label",
      label: "label",
      متن: "label",
      e: "eraser",
      erase: "eraser",
      eraser: "eraser",
      پاک: "eraser",
    };
    if (cadMap[cmd]) {
      if (editorMode !== "cad") switchEditorMode("cad");
      setCadTool(cadMap[cmd]);
      setCadDraftStart(null);
      setStatusMsg(lang === "fa" ? `ابزار CAD فعال شد: ${cadMap[cmd].toUpperCase()}` : `CAD tool active: ${cadMap[cmd].toUpperCase()}`);
      return;
    }
    if (cmd === "ortho" || cmd === "f8") {
      setCadOrtho((v) => !v);
      setStatusMsg(lang === "fa" ? "قفل عمود (Ortho) تغییر کرد." : "Ortho lock toggled.");
      return;
    }
    if (cmd === "scale" && args[0]) {
      const val = Math.max(10, Math.min(200, Number(args[0]) || 40));
      setCadScalePxPerM(val);
      setStatusMsg(lang === "fa" ? `مقیاس نقشه روی ${val} px/m تنظیم شد.` : `CAD scale set to ${val} px/m.`);
      return;
    }
    if (cmd === "clearcad" || (cmd === "clear" && editorMode === "cad")) {
      mutateActivePage((p) => ({ ...p, cad_entities: [] }));
      setCadDraftStart(null);
      setStatusMsg(lang === "fa" ? "تمام اشیای معماری صفحه پاک شدند (قابل برگشت با Ctrl+Z)." : "Cleared all CAD entities (Ctrl+Z to undo).");
      return;
    }

    // 5. Diagram & Equipment Commands
    if (cmd === "add" || cmd === "insert" || cmd === "افزودن") {
      const q = argStr.toLowerCase();
      if (!q) {
        setStatusMsg(lang === "fa" ? "مثال: add camera یا add switch یا add nvr" : "Example: add camera | add switch | add nvr");
        return;
      }
      const match = stencils.find(
        (st) =>
          st.id.toLowerCase().includes(q) ||
          st.name_en.toLowerCase().includes(q) ||
          st.name_fa.toLowerCase().includes(q)
      );
      if (!match) {
        setStatusMsg(lang === "fa" ? `تجهیزی با نام «${argStr}» پیدا نشد.` : `No equipment matched "${argStr}".`);
        return;
      }
      if (editorMode === "cad") switchEditorMode("diagram");
      const box = svgRef.current?.getBoundingClientRect();
      const center = screenToWorld(
        { x: (box?.width ?? 900) * 0.5, y: (box?.height ?? 600) * 0.5 },
        activePage.camera
      );
      createShapeAt(center, match.id);
      setStatusMsg(lang === "fa" ? `تجهیز اضافه شد: ${match.name_fa}` : `Added equipment: ${match.name_en}`);
      return;
    }
    if (cmd === "connect" || cmd === "cable" || cmd === "کابل") {
      if (editorMode === "cad") switchEditorMode("diagram");
      setTool("connect");
      setManualCableMode(false);
      setStatusMsg(lang === "fa" ? "ابزار اتصال هوشمند فعال شد." : "Smart Cable Connect active.");
      return;
    }
    if (cmd === "manual" || cmd === "دستی") {
      if (editorMode === "cad") switchEditorMode("diagram");
      setTool("connect");
      setManualCableMode(true);
      setStatusMsg(lang === "fa" ? "حالت کابل‌کشی دستی فعال شد." : "Manual Cable Routing active.");
      return;
    }
    if (cmd === "select" || cmd === "s") {
      setTool("select");
      setStatusMsg(lang === "fa" ? "ابزار انتخاب فعال شد." : "Select tool active.");
      return;
    }
    if (cmd === "import" || cmd === "dwg" || cmd === "dxf" || cmd === "pdf") {
      void handleImportFloorPlan();
      return;
    }

    // 6. Network & Testing Commands
    if (cmd === "validate" || cmd === "check" || cmd === "بررسی") {
      if (editorMode !== "network") switchEditorMode("network");
      void runValidateNetwork(true);
      return;
    }
    if (cmd === "nvr" || cmd === "cctv") {
      if (editorMode !== "network") switchEditorMode("network");
      void runCamerasToNvrTest();
      return;
    }
    if (cmd === "ping" || cmd === "پینگ") {
      if (editorMode !== "network") switchEditorMode("network");
      if (args.length >= 2) {
        const findDev = (tok: string) => {
          const tokL = tok.toLowerCase();
          return activePage.shapes.find(
            (sh) =>
              sh.meta.ip_address.toLowerCase() === tokL ||
              sh.text.toLowerCase().includes(tokL) ||
              String(sh.id) === tokL
          );
        };
        const src = findDev(args[0]);
        const dst = findDev(args[1]);
        if (src && dst && src.id !== dst.id) {
          void runPingBetween(src.id, dst.id);
          return;
        }
        setStatusMsg(lang === "fa" ? "مبدأ یا مقصد پینگ پیدا نشد (IP یا نام تجهیز را وارد کنید)." : "Ping source or target not found.");
        return;
      }
      setPingMode(true);
      setPingSourceId(null);
      setStatusMsg(lang === "fa" ? "حالت پینگ فعال شد — دستگاه مبدأ را کلیک کنید." : "Ping mode active — click source device.");
      return;
    }
    if (cmd === "bom") {
      void handleOpenBom();
      return;
    }

    // 7. Global View & Utility Commands
    if (cmd === "fit" || cmd === "z") {
      handleFitView(false);
      return;
    }
    if (cmd === "zoom" && args[0]) {
      const pct = Math.max(20, Math.min(400, Number(args[0]) || 100));
      mutateActivePage((p) => ({ ...p, camera: { ...p.camera, zoom: pct / 100 } }), false);
      return;
    }
    if (cmd === "undo" || cmd === "u") {
      setHistory((h) => undoHistory(h));
      return;
    }
    if (cmd === "redo") {
      setHistory((h) => redoHistory(h));
      return;
    }
    if (cmd === "dark") {
      setThemeMode("dark");
      return;
    }
    if (cmd === "light") {
      setThemeMode("light");
      return;
    }
    if (cmd === "panels" || cmd === "fullscreen" || cmd === "fs") {
      const next = !(showSidebar || showInspector);
      setShowSidebar(next);
      setShowInspector(next);
      return;
    }

    setStatusMsg(
      lang === "fa"
        ? `فرمان ناشناخته: «${line}» — برای مشاهده راهنما دستور HELP را بزنید.`
        : `Unknown command: "${line}" — type HELP to view the Command Line Guide.`
    );
  };

  return (
    <div className={`app-shell${touchMode ? " touch-mode" : ""}${readOnlyMode ? " readonly-mode" : ""}`} data-theme={themeMode} data-style={themeStyle}>
      {/* Frameless Windows 8-direction resize borders */}
      <div className="resize-edge resize-n" onPointerDown={() => startResize("North")} />
      <div className="resize-edge resize-s" onPointerDown={() => startResize("South")} />
      <div className="resize-edge resize-w" onPointerDown={() => startResize("West")} />
      <div className="resize-edge resize-e" onPointerDown={() => startResize("East")} />
      <div className="resize-edge resize-nw" onPointerDown={() => startResize("NorthWest")} />
      <div className="resize-edge resize-ne" onPointerDown={() => startResize("NorthEast")} />
      <div className="resize-edge resize-sw" onPointerDown={() => startResize("SouthWest")} />
      <div className="resize-edge resize-se" onPointerDown={() => startResize("SouthEast")} />

      {/* Titlebar: File / Edit / Export / Settings (View menu removed) */}
      <header className="titlebar" onDoubleClick={() => void handleToggleMaximize()}>
        <div className="titlebar-left">
          <div className="brand-pill">
            <img src={logoImg} alt="Nodera" />
            <span>NODERA</span>
          </div>

          <nav className="menubar" onDoubleClick={(e) => e.stopPropagation()}>
            {/* FILE (Office-style Backstage) */}
            <button
              className={`menu-trigger file-backstage-trigger ${showFilePage ? "open" : ""}`}
              onClick={() => {
                setOpenMenu(null);
                setShowSettingsPage(false);
                setFilePageTab("home");
                setShowFilePage((v) => !v);
              }}
            >
              {lang === "fa" ? "فایل" : "File"}
            </button>

            {/* EDIT */}
            <div style={{ position: "relative" }}>
              <button
                className={`menu-trigger ${openMenu === "edit" ? "open" : ""}`}
                onClick={() => setOpenMenu(openMenu === "edit" ? null : "edit")}
              >
                {lang === "fa" ? "ویرایش" : "Edit"}
              </button>
              {openMenu === "edit" && (
                <div className="menu-dropdown">
                  <button
                    className="menu-item"
                    disabled={history.past.length === 0}
                    onClick={() => {
                      setHistory((h) => undoHistory(h));
                      setOpenMenu(null);
                    }}
                  >
                    <span>{lang === "fa" ? "واگرد" : "Undo"}</span>
                    <span className="menu-shortcut">Ctrl+Z</span>
                  </button>
                  <button
                    className="menu-item"
                    disabled={history.future.length === 0}
                    onClick={() => {
                      setHistory((h) => redoHistory(h));
                      setOpenMenu(null);
                    }}
                  >
                    <span>{lang === "fa" ? "انجام دوباره" : "Redo"}</span>
                    <span className="menu-shortcut">Ctrl+R</span>
                  </button>
                  <div className="menu-sep" />
                  <button className="menu-item" disabled={selectedIds.size === 0} onClick={() => { handleCopy(); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "کپی" : "Copy"}</span>
                    <span className="menu-shortcut">Ctrl+C</span>
                  </button>
                  <button className="menu-item" disabled={clipboard.length === 0} onClick={() => { handlePaste(); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "چسباندن" : "Paste"}</span>
                    <span className="menu-shortcut">Ctrl+V</span>
                  </button>
                  <button className="menu-item" disabled={selectedIds.size === 0} onClick={() => { handleDuplicate(); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "تکثیر" : "Duplicate"}</span>
                    <span className="menu-shortcut">Ctrl+D</span>
                  </button>
                  <button
                    className="menu-item"
                    disabled={selectedIds.size === 0 && selectedConnId === null}
                    onClick={() => { handleDeleteSelection(); setOpenMenu(null); }}
                  >
                    <span>{lang === "fa" ? "حذف" : "Delete"}</span>
                    <span className="menu-shortcut">Del</span>
                  </button>
                  <div className="menu-sep" />
                  <button className="menu-item" disabled={selectedIds.size < 2} onClick={() => { handleGroupToggle(true); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "گروه‌بندی" : "Group"}</span>
                  </button>
                  <button className="menu-item" disabled={selectedIds.size === 0} onClick={() => { handleGroupToggle(false); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "خروج از گروه" : "Ungroup"}</span>
                  </button>
                  <button className="menu-item" disabled={selectedIds.size === 0} onClick={() => { handleZOrder("front"); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "آوردن به جلو" : "Bring to Front"}</span>
                  </button>
                  <button className="menu-item" disabled={selectedIds.size === 0} onClick={() => { handleZOrder("back"); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "فرستادن به عقب" : "Send to Back"}</span>
                  </button>
                  <div className="menu-sep" />
                  <button className="menu-item" disabled={selectedIds.size < 2} onClick={() => { handleAlign("left"); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "تراز چپ" : "Align Left"}</span>
                  </button>
                  <button className="menu-item" disabled={selectedIds.size < 2} onClick={() => { handleAlign("centerH"); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "تراز وسط افقی" : "Align Center H"}</span>
                  </button>
                  <button className="menu-item" disabled={selectedIds.size < 3} onClick={() => { handleDistribute("horizontal"); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "توزیع افقی" : "Distribute H"}</span>
                  </button>
                  <button className="menu-item" disabled={selectedIds.size < 3} onClick={() => { handleDistribute("vertical"); setOpenMenu(null); }}>
                    <span>{lang === "fa" ? "توزیع عمودی" : "Distribute V"}</span>
                  </button>
                </div>
              )}
            </div>

            {/* EXPORT (hidden in Network simulation mode) */}
            {editorMode === "diagram" && (
            <div style={{ position: "relative" }}>
              <button
                className={`menu-trigger ${openMenu === "export" ? "open" : ""}`}
                onClick={() => setOpenMenu(openMenu === "export" ? null : "export")}
              >
                {lang === "fa" ? "خروجی" : "Export"}
              </button>
              {openMenu === "export" && (
                <div className="menu-dropdown">
                  <button className="menu-item" onClick={() => void handleExportNoderaView()}>
                    <span>
                      {lang === "fa"
                        ? "🔒 نمایشگر فقط‌خواندنی (.noderaview)"
                        : "🔒 Read-Only Viewer (.noderaview)"}
                    </span>
                  </button>
                  <button className="menu-item" onClick={() => void handleExportInteractiveHtml()}>
                    <span>
                      {lang === "fa"
                        ? "🌐 نمایشگر کلاینت بدون نصب (.html)"
                        : "🌐 Client Web Viewer — No Install (.html)"}
                    </span>
                  </button>
                  <div className="menu-sep" />
                  <button className="menu-item" onClick={() => void handleExportDiagram("svg", themeMode)}>
                    <span>SVG ({themeMode})</span>
                  </button>
                  <button className="menu-item" onClick={() => void handleExportDiagram("png", themeMode)}>
                    <span>PNG ({themeMode})</span>
                  </button>
                  <button className="menu-item" onClick={() => void handleExportDiagram("png", "transparent")}>
                    <span>PNG (Transparent)</span>
                  </button>
                  <button className="menu-item" onClick={() => void handleExportDiagram("pdf", themeMode)}>
                    <span>PDF ({themeMode})</span>
                  </button>
                  <div className="menu-sep" />
                  <button className="menu-item" onClick={() => void handleExportVsdx()}>
                    <span>Visio (.vsdx)</span>
                  </button>
                  <button className="menu-item" onClick={() => void handleOpenBom()}>
                    <span>{lang === "fa" ? "لیست تجهیزات (BOM / Excel)" : "Bill of Materials (BOM)"}</span>
                  </button>
                </div>
              )}
            </div>

            )}

            {/* DEDICATED SETTINGS BUTTON */}
            <button
              className={`menu-trigger ${showSettingsPage ? "open" : ""}`}
              onClick={() => {
                setOpenMenu(null);
                setShowFilePage(false);
                setShowSettingsPage((v) => !v);
              }}
            >
              ⚙ {lang === "fa" ? "تنظیمات" : "Settings"}
            </button>
          </nav>
        </div>

        <div className="mode-switch" onDoubleClick={(e) => e.stopPropagation()}>
          <button
            className={`mode-pill ${editorMode === "diagram" ? "active" : ""}`}
            onClick={() => switchEditorMode("diagram")}
          >
            {lang === "fa" ? "نقشه" : "Diagram"}
          </button>
          <button
            className={`mode-pill ${editorMode === "network" ? "active net" : ""}`}
            onClick={() => switchEditorMode("network")}
          >
            {lang === "fa" ? "شبکه" : "Network"}
          </button>
          <button
            className={`mode-pill ${editorMode === "cad" ? "active" : ""}`}
            onClick={() => switchEditorMode("cad")}
          >
            {lang === "fa" ? "📐 ترسیم فنی (Drafting)" : "📐 Drafting"}
          </button>
          <button
            className={`mode-pill ${editorMode === "3d" ? "active" : ""}`}
            onClick={() => switchEditorMode("3d")}
          >
            {lang === "fa" ? "🧊 سه‌بعدی (3D)" : "🧊 3D"}
          </button>
          <button
            className={`mode-pill ai-pill ${showAiModal ? "active" : ""}`}
            onClick={() => setShowAiModal(true)}
            title={
              lang === "fa"
                ? "هوش مصنوعی محلی طراحی دوربین و شبکه (۱۰۰٪ آفلاین)"
                : "Local AI CCTV & Network Auto-Designer (100% Offline)"
            }
          >
            {lang === "fa" ? "✨ طراحی هوشمند (AI)" : "✨ AI Auto-Design"}
          </button>
          <button
            className={`mode-pill ${showEquipmentCalcModal ? "active" : ""}`}
            onClick={() => setShowEquipmentCalcModal(true)}
            title={
              lang === "fa"
                ? "محاسبه‌ی مرحله‌ای لیست تجهیزات دوربین، NVR، هارد و PoE"
                : "Step-by-step CCTV Equipment, NVR, HDD & PoE Calculator"
            }
          >
            {lang === "fa" ? "🧮 محاسبه تجهیزات" : "🧮 Equipment Calc"}
          </button>
          <button
            className={`mode-pill ${showStartScreen ? "active" : ""}`}
            onClick={() => setShowStartScreen(true)}
            title={lang === "fa" ? "صفحه‌ی شروع سریع Nodera" : "Nodera Quick Start Screen"}
          >
            {lang === "fa" ? "🏠 شروع" : "🏠 Start"}
          </button>
        </div>

        <div className="doc-title-bar" data-tauri-drag-region style={{ flex: 1, textAlign: "center" }}>
          {showFilePage
            ? lang === "fa"
              ? "فایل و خانه Nodera"
              : "Nodera File"
            : showSettingsPage
              ? lang === "fa"
                ? "تنظیمات Nodera"
                : "Nodera Settings"
              : `${doc.title}${isDirty ? " ●" : ""}`}
        </div>

        <div className="win-controls" onDoubleClick={(e) => e.stopPropagation()}>
          <button
            className="win-btn"
            title="Minimize"
            onClick={() => {
              try {
                void getCurrentWindow().minimize();
              } catch {
                // ignore
              }
            }}
          >
            ─
          </button>
          <button
            className="win-btn"
            title={isMaximized ? "Restore" : "Maximize"}
            onClick={() => void handleToggleMaximize()}
          >
            {isMaximized ? "❐" : "▢"}
          </button>
          <button className="win-btn close" title="Close" onClick={handleCloseButton}>
            ✕
          </button>
        </div>
      </header>

      {/* Visible Error Banner */}
      {(errorBanner || stencilsError) && (
        <div className="error-banner">
          <span>{errorBanner || stencilsError}</span>
          <div style={{ display: "flex", gap: 6 }}>
            {stencilsError && (
              <button className="btn" onClick={() => void loadStencilsAndStartup()}>
                {lang === "fa" ? "تلاش مجدد" : "Retry"}
              </button>
            )}
            <button className="btn" onClick={() => setErrorBanner(null)}>
              ✕
            </button>
          </div>
        </div>
      )}

      {/* OFFICE-STYLE FILE / HOME BACKSTAGE */}
      {showFilePage ? (
        <FileBackstage
          lang={lang}
          appVersion={APP_VERSION}
          themeMode={themeMode}
          editorMode={editorMode === "network" ? "network" : "diagram"}
          doc={doc}
          currentFilePath={currentFilePath}
          isDirty={isDirty}
          recentFiles={recentFiles}
          templates={templates}
          initialTab={filePageTab}
          onClose={() => setShowFilePage(false)}
          onNewDoc={handleNewDoc}
          onOpenDoc={handleOpenDoc}
          onOpenRecent={handleOpenRecent}
          onRemoveRecent={handleRemoveRecent}
          onSave={handleSave}
          onSaveAs={handleSaveAs}
          onImportVsdx={handleImportVsdx}
          onExportVsdx={handleExportVsdx}
          onExportNoderaView={handleExportNoderaView}
          onExportInteractiveHtml={handleExportInteractiveHtml}
          onExportDiagram={handleExportDiagram}
          onOpenBom={handleOpenBom}
          onLoadTemplate={handleLoadTemplate}
          onOpenSettings={() => {
            setShowFilePage(false);
            setShowSettingsPage(true);
          }}
        />
      ) : showSettingsPage ? (
        <div className="settings-page">
          <aside className="settings-nav">
            <button
              className={`settings-nav-btn ${settingsTab === "appearance" ? "active" : ""}`}
              onClick={() => setSettingsTab("appearance")}
            >
              {lang === "fa" ? "ظاهر و زبان" : "Appearance & Language"}
            </button>
            <button
              className={`settings-nav-btn ${settingsTab === "canvas" ? "active" : ""}`}
              onClick={() => setSettingsTab("canvas")}
            >
              {lang === "fa" ? "بوم و گرید" : "Canvas & Grid"}
            </button>
            <button
              className={`settings-nav-btn ${settingsTab === "cli" ? "active" : ""}`}
              onClick={() => setSettingsTab("cli")}
            >
              {lang === "fa" ? "⌨️ راهنمای خط فرمان (CLI)" : "⌨️ Command Line Guide"}
            </button>
            <button
              className={`settings-nav-btn ${settingsTab === "updates" ? "active" : ""}`}
              onClick={() => setSettingsTab("updates")}
            >
              {lang === "fa" ? "موتور آپدیت" : "Updates"}
            </button>
            <button
              className={`settings-nav-btn ${settingsTab === "about" ? "active" : ""}`}
              onClick={() => setSettingsTab("about")}
            >
              {lang === "fa" ? "درباره و کپی‌رایت" : "About & Copyright"}
            </button>
            <div style={{ marginTop: "auto" }}>
              <button className="btn active" style={{ width: "100%" }} onClick={() => setShowSettingsPage(false)}>
                {lang === "fa" ? "← بازگشت به بوم" : "← Back to Canvas"}
              </button>
            </div>
          </aside>

          <section className="settings-content">
            {settingsTab === "appearance" && (
              <div className="settings-card">
                <h2>{lang === "fa" ? "ظاهر و زبان" : "Appearance & Language"}</h2>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "زبان برنامه" : "Application Language"}</span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button className={`btn ${lang === "fa" ? "active" : ""}`} onClick={() => setLang("fa")}>
                      فارسی
                    </button>
                    <button className={`btn ${lang === "en" ? "active" : ""}`} onClick={() => setLang("en")}>
                      English
                    </button>
                  </div>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "تم رنگی" : "Color Theme"}</span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button className={`btn ${themeMode === "dark" ? "active" : ""}`} onClick={() => setThemeMode("dark")}>
                      {lang === "fa" ? "تیره (Dark)" : "Dark"}
                    </button>
                    <button className={`btn ${themeMode === "light" ? "active" : ""}`} onClick={() => setThemeMode("light")}>
                      {lang === "fa" ? "روشن (Light)" : "Light"}
                    </button>
                  </div>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "سبک بصری" : "Visual Style"}</span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button className={`btn ${themeStyle === "gradient" ? "active" : ""}`} onClick={() => setThemeStyle("gradient")}>
                      {lang === "fa" ? "گرادیانت" : "Gradient"}
                    </button>
                    <button className={`btn ${themeStyle === "simple" ? "active" : ""}`} onClick={() => setThemeStyle("simple")}>
                      {lang === "fa" ? "ساده" : "Simple"}
                    </button>
                  </div>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "نمایش اعداد فارسی (بدون تغییر در IP/MAC)" : "Persian Display Digits (labels only)"}</span>
                  <button className={`btn ${persianDigits ? "active" : ""}`} onClick={() => setPersianDigits((v) => !v)}>
                    {persianDigits ? (lang === "fa" ? "فعال" : "Enabled") : lang === "fa" ? "غیرفعال" : "Disabled"}
                  </button>
                </div>
              </div>
            )}

            {settingsTab === "canvas" && (
              <div className="settings-card">
                <h2>{lang === "fa" ? "تنظیمات بوم و گرید" : "Canvas & Grid"}</h2>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "نمایش گرید" : "Show Grid"}</span>
                  <button
                    className={`btn ${doc.grid.visible ? "active" : ""}`}
                    onClick={() => mutateDoc((p) => ({ ...p, grid: { ...p.grid, visible: !p.grid.visible } }), false)}
                  >
                    {doc.grid.visible ? (lang === "fa" ? "روشن" : "On") : lang === "fa" ? "خاموش" : "Off"}
                  </button>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "چسبیدن به گرید (Snap)" : "Snap to Grid"}</span>
                  <button
                    className={`btn ${doc.grid.snap_enabled ? "active" : ""}`}
                    onClick={() =>
                      mutateDoc((p) => ({ ...p, grid: { ...p.grid, snap_enabled: !p.grid.snap_enabled } }), false)
                    }
                  >
                    {doc.grid.snap_enabled ? (lang === "fa" ? "روشن" : "On") : lang === "fa" ? "خاموش" : "Off"}
                  </button>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "فاصله گرید (پیکسل)" : "Grid Spacing (px)"}</span>
                  <input
                    className="input ltr"
                    style={{ width: 90 }}
                    type="number"
                    min={8}
                    max={80}
                    value={doc.grid.spacing}
                    onChange={(e) => {
                      const spacing = Math.max(8, Math.min(80, Number(e.target.value) || 20));
                      mutateDoc((p) => ({ ...p, grid: { ...p.grid, spacing } }), false);
                    }}
                  />
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "خط‌کش‌ها" : "Rulers"}</span>
                  <button
                    className={`btn ${doc.grid.show_rulers ? "active" : ""}`}
                    onClick={() =>
                      mutateDoc((p) => ({ ...p, grid: { ...p.grid, show_rulers: !p.grid.show_rulers } }), false)
                    }
                  >
                    {doc.grid.show_rulers ? (lang === "fa" ? "روشن" : "On") : lang === "fa" ? "خاموش" : "Off"}
                  </button>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "راهنماهای هوشمند تراز" : "Smart Alignment Guides"}</span>
                  <button
                    className={`btn ${doc.grid.show_guides ? "active" : ""}`}
                    onClick={() =>
                      mutateDoc((p) => ({ ...p, grid: { ...p.grid, show_guides: !p.grid.show_guides } }), false)
                    }
                  >
                    {doc.grid.show_guides ? (lang === "fa" ? "روشن" : "On") : lang === "fa" ? "خاموش" : "Off"}
                  </button>
                </div>
              </div>
            )}

            {settingsTab === "cli" && (
              <div className="settings-section">
                <h2>{lang === "fa" ? "⌨️ راهنمای کامل خط فرمان Nodera (CLI)" : "⌨️ Nodera Command Line Reference (CLI)"}</h2>
                <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 14 }}>
                  {lang === "fa"
                    ? "خط فرمان پایین صفحه در هر ۳ حالت برنامه فعال است. با کلید «/» یا «Ctrl+K» سریع وارد آن شوید و با فلش‌های بالا/پایین دستورات قبلی را مرور کنید."
                    : "The bottom Command Line works across all 3 modes. Press '/' or Ctrl+K anytime to focus it, and use Up/Down arrows for command history."}
                </p>

                <div className="settings-card" style={{ marginBottom: 12 }}>
                  <h3 style={{ marginTop: 0, fontSize: 13.5 }}>{lang === "fa" ? "📐 دستورات معماری و نقشه‌کشی (AutoCAD 2D)" : "📐 Architectural Drafting Commands (AutoCAD 2D)"}</h3>
                  <div className="cli-guide-grid">
                    <div><code>WALL</code> / <code>W</code></div><div>{lang === "fa" ? "رسم دیوار دولایه پیوسته (راست‌کلیک یا Esc برای پایان)" : "Draw continuous double-line wall (Right-Click / Esc to stop)"}</div>
                    <div><code>LINE</code> / <code>L</code></div><div>{lang === "fa" ? "رسم خط پیوسته معماری" : "Draw continuous architectural line"}</div>
                    <div><code>RECT</code> / <code>REC</code></div><div>{lang === "fa" ? "رسم اتاق / مستطیل با نمایش متراژ" : "Draw room / rectangle with live dimensions"}</div>
                    <div><code>CIRCLE</code> / <code>C</code></div><div>{lang === "fa" ? "رسم دایره با شعاع متری" : "Draw circle with metric radius"}</div>
                    <div><code>DOOR</code> / <code>D</code></div><div>{lang === "fa" ? "رسم درب با قوس بازشو ۹۰ درجه" : "Draw architectural door with 90° swing arc"}</div>
                    <div><code>WINDOW</code> / <code>WIN</code></div><div>{lang === "fa" ? "رسم پنجره دولایه با برش دیوار" : "Draw double-pane window with wall cutout"}</div>
                    <div><code>COLUMN</code> / <code>COL</code></div><div>{lang === "fa" ? "رسم ستون سازه‌ای هاشورخورده" : "Draw hatched structural column"}</div>
                    <div><code>STAIR</code> / <code>ST</code></div><div>{lang === "fa" ? "رسم راه‌پله با شمارش خودکار پله‌ها" : "Draw staircase with automatic step treads"}</div>
                    <div><code>DIM</code> / <code>TEXT</code></div><div>{lang === "fa" ? "اندازه‌گذاری متری / درج برچسب نام اتاق" : "Metric dimension line / Room text label"}</div>
                    <div><code>ERASE</code> / <code>E</code></div><div>{lang === "fa" ? "ابزار پاک‌کن اشیای معماری" : "Erase CAD entities"}</div>
                    <div><code>5</code> / <code>@4,2</code></div><div>{lang === "fa" ? "ورود طول دقیق متری یا مختصات نسبی حین رسم دیوار/خط" : "Exact metric length or relative @x,y while drawing"}</div>
                    <div><code>ORTHO</code> / <code>SCALE 40</code></div><div>{lang === "fa" ? "قفل عمود ۹۰ درجه / تنظیم مقیاس (px/m)" : "Toggle 90° Ortho lock / Set scale (px/m)"}</div>
                  </div>
                </div>

                <div className="settings-card" style={{ marginBottom: 12 }}>
                  <h3 style={{ marginTop: 0, fontSize: 13.5 }}>{lang === "fa" ? "🗺️ دستورات نقشه و تجهیزات (Diagram)" : "🗺️ Diagram & Equipment Commands"}</h3>
                  <div className="cli-guide-grid">
                    <div><code>ADD camera</code> / <code>ADD switch</code></div><div>{lang === "fa" ? "افزودن سریع هر تجهیز (فارسی یا انگلیسی، مثل add nvr / add رک)" : "Quick-place any of the 76 stencils (e.g. add dome, add poe, add nvr)"}</div>
                    <div><code>CONNECT</code> / <code>MANUAL</code></div><div>{lang === "fa" ? "کابل‌کشی هوشمند / کابل‌کشی مسیر دستی" : "Smart auto cable routing / Manual waypoint cable path"}</div>
                    <div><code>IMPORT</code> / <code>DWG</code></div><div>{lang === "fa" ? "ورود نقشه DWG، DXF، PDF، GeoJSON یا تصویر" : "Import DWG, DXF, PDF, GeoJSON or image floor plan"}</div>
                    <div><code>FIT</code> / <code>ZOOM 150</code></div><div>{lang === "fa" ? "نمای کامل نقشه / تنظیم دقیق بزرگنمایی" : "Fit all to screen / Set exact zoom percentage"}</div>
                    <div><code>UNDO</code> / <code>REDO</code></div><div>{lang === "fa" ? "بازگشت به مرحله قبل / تکرار عمل" : "Undo / Redo last action"}</div>
                    <div><code>DARK</code> / <code>LIGHT</code> / <code>FS</code></div><div>{lang === "fa" ? "تغییر تم / باز و بسته کردن همزمان پنل‌های چپ و راست" : "Switch theme / Toggle full-screen sidebars"}</div>
                  </div>
                </div>

                <div className="settings-card">
                  <h3 style={{ marginTop: 0, fontSize: 13.5 }}>{lang === "fa" ? "🌐 دستورات شبکه و تست (Network)" : "🌐 Network & Testing Commands"}</h3>
                  <div className="cli-guide-grid">
                    <div><code>VALIDATE</code> / <code>CHECK</code></div><div>{lang === "fa" ? "تحلیل کامل شبکه، VLAN، توان PoE و خطاهای اتصال" : "Run full network, VLAN & PoE validation"}</div>
                    <div><code>PING</code> / <code>PING ip1 ip2</code></div><div>{lang === "fa" ? "تست پینگ تعاملی یا پینگ مستقیم بین دو IP با انیمیشن بسته" : "Interactive Ping mode or direct animated ping between two IPs"}</div>
                    <div><code>NVR</code> / <code>CCTV</code></div><div>{lang === "fa" ? "تست جامع اتصال تمام دوربین‌ها به NVR" : "Run full Cameras → NVR connectivity test"}</div>
                    <div><code>BOM</code></div><div>{lang === "fa" ? "مشاهده و خروجی لیست تجهیزات (BOM / Excel)" : "Open Bill of Materials (BOM / Excel) preview"}</div>
                    <div><code>MODE cad|net|map</code></div><div>{lang === "fa" ? "جابه‌جایی سریع بین حالت معماری، شبکه و نقشه" : "Switch quickly between CAD, Network, and Diagram modes"}</div>
                  </div>
                </div>
              </div>
            )}
            {settingsTab === "updates" && (
              <div className="settings-card">
                <h2>{lang === "fa" ? "موتور به‌روزرسانی خودکار" : "Auto-Update Engine"}</h2>
                <div className="version-pill">
                  <span>Nodera v{APP_VERSION}</span>
                </div>
                <p style={{ color: "var(--muted)", lineHeight: 1.7 }}>
                  {lang === "fa"
                    ? "نودرا به‌طور خودکار نسخه‌های امضاشده را از مخزن رسمی بررسی و با یک کلیک نصب می‌کند."
                    : "Nodera checks for signed releases automatically and installs updates with one click."}
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn active" onClick={() => void handleCheckUpdates(true)}>
                    {lang === "fa" ? "بررسی به‌روزرسانی" : "Check for Updates"}
                  </button>
                  <button
                    className="btn"
                    onClick={() => setWhatsNewState({ open: true, allowHistory: true })}
                  >
                    ✨ {lang === "fa" ? "تغییرات نسخه جدید" : "What's New"}
                  </button>
                </div>
              </div>
            )}

            {settingsTab === "about" && (
              <div className="settings-card">
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <img src={logoImg} alt="Nodera" style={{ width: 52, height: 52 }} />
                  <div>
                    <h2 style={{ fontFamily: "Exo 2, sans-serif", fontSize: 20 }}>NODERA</h2>
                    <div style={{ color: "var(--cyan)", fontSize: 12 }}>Think. Connect. Visualize.</div>
                  </div>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "نسخه" : "Version"}</span>
                  <span style={{ fontFamily: "Exo 2, sans-serif" }}>v{APP_VERSION}</span>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "کپی‌رایت" : "Copyright"}</span>
                  <span>Copyright © 2026 Taha Arefi</span>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "تلگرام" : "Telegram"}</span>
                  <a
                    href="https://t.me/tha_arf"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ direction: "ltr", fontFamily: "Exo 2, monospace", color: "var(--cyan)", textDecoration: "none" }}
                  >
                    @tha_arf
                  </a>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "ایمیل" : "Email"}</span>
                  <a
                    href="mailto:thaarfknight@gmail.com"
                    style={{ direction: "ltr", fontFamily: "Exo 2, monospace", color: "var(--accent)", textDecoration: "none" }}
                  >
                    thaarfknight@gmail.com
                  </a>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "مجوز" : "License"}</span>
                  <span>MIT OR Apache-2.0</span>
                </div>
                <div className="toggle-row">
                  <span>{lang === "fa" ? "مخزن گیت‌هاب" : "GitHub"}</span>
                  <a
                    href="https://github.com/thaarfknight-star/nodera"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ direction: "ltr", fontFamily: "Exo 2, monospace", color: "var(--accent)", textDecoration: "none" }}
                  >
                    github.com/thaarfknight-star/nodera
                  </a>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : editorMode === "3d" ? (
        <Viewport3DWorkspace
          lang={lang}
          themeMode={themeMode}
          externalScene={loadedScene3d}
          onSceneOpened={(p) => setRecentFiles((prev) => saveRecentFile(p, prev))}
        />
      ) : editorMode === "cad" ? (
        <DraftingWorkspace
          lang={lang}
          themeMode={themeMode}
          switchTopology={activePage.shapes
            .filter((s) => isSwitchShape(s))
            .sort((a, b) => Number(Boolean(b.meta?.is_main_switch)) - Number(Boolean(a.meta?.is_main_switch)))
            .map((sw): CadSwitchTopologyItem => {
              const connectedSwitches: { id: number; name: string; isMain: boolean; cableType: string }[] = [];
              const connectedCameras: { id: number; name: string; cableType: string }[] = [];
              const connectedOthers: { id: number; name: string; cableType: string }[] = [];
              const seen = new Set<number>();
              for (const conn of activePage.connectors) {
                const otherId =
                  conn.from.shape_id === sw.id ? conn.to.shape_id : conn.to.shape_id === sw.id ? conn.from.shape_id : null;
                if (otherId == null || seen.has(otherId)) continue;
                const other = activePage.shapes.find((x) => x.id === otherId);
                if (!other) continue;
                seen.add(otherId);
                const ct = conn.cable_type || conn.media || "Cat6";
                if (isSwitchShape(other)) {
                  connectedSwitches.push({ id: other.id, name: shapeDisplayLabel(other), isMain: Boolean(other.meta?.is_main_switch), cableType: String(ct) });
                } else if (isCameraShape(other)) {
                  connectedCameras.push({ id: other.id, name: shapeDisplayLabel(other), cableType: String(ct) });
                } else {
                  connectedOthers.push({ id: other.id, name: shapeDisplayLabel(other), cableType: String(ct) });
                }
              }
              const parentSw = sw.meta?.parent_switch_id
                ? activePage.shapes.find((x) => x.id === sw.meta?.parent_switch_id) ?? null
                : null;
              const childSwitches = activePage.shapes
                .filter((x) => isSwitchShape(x) && x.id !== sw.id && x.meta?.parent_switch_id === sw.id)
                .map((x) => ({ id: x.id, name: shapeDisplayLabel(x) }));
              return {
                id: sw.id,
                name: shapeDisplayLabel(sw),
                isMainSwitch: Boolean(sw.meta?.is_main_switch),
                parentSwitchId: sw.meta?.parent_switch_id ?? null,
                parentSwitchName: parentSw ? shapeDisplayLabel(parentSw) : null,
                connectedSwitches,
                connectedCameras,
                connectedOthers,
                childSwitches,
              };
            })}
          onToggleMainSwitch={(switchId, isMain) => {
            mutateActivePage((p) => ({
              ...p,
              shapes: p.shapes.map((s) =>
                s.id === switchId
                  ? { ...s, meta: { ...s.meta, is_main_switch: isMain, parent_switch_id: isMain ? null : (s.meta?.parent_switch_id ?? null) } }
                  : s
              ),
            }));
          }}
          onSetParentSwitch={(switchId, parentSwitchId) => {
            mutateActivePage((p) => ({
              ...p,
              shapes: p.shapes.map((s) =>
                s.id === switchId ? { ...s, meta: { ...s.meta, parent_switch_id: parentSwitchId } } : s
              ),
            }));
          }}
          onSendToNetwork={(payload) => {
            const fp = {
              name: payload.name,
              format: "png",
              data_url: payload.dataUrl,
              x: 60,
              y: 60,
              width: payload.widthPx,
              height: payload.heightPx,
              opacity: 0.92,
              visible: true,
              locked: true,
              invert_in_dark: true,
              pixels_per_meter: payload.pixelsPerMeter,
            };
            const cadLayerName = lang === "fa" ? "پلان ترسیم فنی (CAD)" : "CAD Floor Plan";
            mutateActivePage((pg) => {
              const exists = pg.layers.some((l) => l.name === cadLayerName);
              const nextLayers = exists
                ? pg.layers.map((l) =>
                    l.name === cadLayerName ? { ...l, visible: true, locked: true, floor_plan: fp } : l,
                  )
                : [
                    ...pg.layers,
                    {
                      id: Date.now(),
                      name: cadLayerName,
                      visible: true,
                      locked: true,
                      opacity: 1,
                      floor_plan: fp,
                    },
                  ];
              return { ...pg, layers: nextLayers };
            });
          }}
          onLayerAdded={(layerName) => {
            mutateActivePage((pg) => {
              if (pg.layers.some((l) => l.name === layerName)) return pg;
              return {
                ...pg,
                layers: [
                  ...pg.layers,
                  { id: Date.now(), name: layerName, visible: true, locked: false, opacity: 1 },
                ],
              };
            });
          }}
          onLayerDeleted={(layerName) => {
            mutateActivePage((pg) => ({
              ...pg,
              layers: pg.layers.filter((l) => l.name !== layerName),
            }));
          }}
        />
      ) : (
        <>
          {readOnlyMode && (
            <div className="readonly-banner">
              <span>
                🔒{" "}
                {lang === "fa"
                  ? "حالت نمایش فقط‌خواندنی (Read-Only Viewer) — مشاهده لایه‌ها، مشخصات IP/تجهیزات و تست پینگ فعال است، ویرایش قفل شده است."
                  : "Read-Only Viewer Mode — Inspect layers, equipment IP/specs & run Ping/Diagnostics (editing locked)."}
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  className={`btn btn-xs ${editorMode === "network" && pingMode ? "active" : ""}`}
                  onClick={() => {
                    setEditorMode("network");
                    setPingMode((v) => !v);
                    setPingSourceId(null);
                  }}
                >
                  📡 {lang === "fa" ? "تست پینگ (Ping)" : "Ping Test"}
                </button>
                <button
                  className="btn btn-xs"
                  onClick={() => {
                    setEditorMode("network");
                    void runValidateNetwork(true);
                  }}
                >
                  ✓ {lang === "fa" ? "بررسی شبکه" : "Validate"}
                </button>
              </div>
            </div>
          )}

          {/* Compact Tool Strip (Diagram vs Network) */}
          <div className="toolbar">
            {(editorMode as string) === "cad" ? (
              <>
                <div className="tool-group">
                  {(
                    [
                      ["wall", "🧱 دیوار", "🧱 Wall"],
                      ["line", "📏 خط", "📏 Line"],
                      ["rect", "▭ اتاق", "▭ Room"],
                      ["circle", "◯ دایره", "◯ Circle"],
                      ["door", "🚪 درب", "🚪 Door"],
                      ["window", "🪟 پنجره", "🪟 Window"],
                      ["dimension", "📐 اندازه", "📐 Dim"],
                      ["label", "🔤 متن", "🔤 Label"],
                      ["eraser", "🧹 پاک‌کن", "🧹 Erase"],
                    ] as const
                  ).map(([k, faL, enL]) => (
                    <button
                      key={k}
                      className={`btn ${cadTool === k ? "active" : ""}`}
                      onClick={() => {
                        setCadTool(k);
                        setCadDraftStart(null);
                      }}
                    >
                      {lang === "fa" ? faL : enL}
                    </button>
                  ))}
                </div>
                <div className="tool-group">
                  <button
                    className={`btn ${cadOrtho ? "active" : ""}`}
                    onClick={() => setCadOrtho((v) => !v)}
                    title={lang === "fa" ? "قفل زاویه عمودی و افقی (Ortho)" : "Ortho 90-degree lock"}
                  >
                    ⊥ Ortho
                  </button>
                  <select
                    className="select"
                    style={{ width: 96 }}
                    value={cadWallThickness}
                    onChange={(e) => setCadWallThickness(Number(e.target.value))}
                    title={lang === "fa" ? "ضخامت دیوار" : "Wall thickness"}
                  >
                    <option value={6}>{lang === "fa" ? "دیوار 10cm" : "Wall 10cm"}</option>
                    <option value={10}>{lang === "fa" ? "دیوار 20cm" : "Wall 20cm"}</option>
                    <option value={16}>{lang === "fa" ? "دیوار 30cm" : "Wall 30cm"}</option>
                  </select>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--muted)" }}>
                    <span>{lang === "fa" ? "مقیاس" : "Scale"}</span>
                    <input
                      type="number"
                      className="input"
                      style={{ width: 54, padding: "2px 5px" }}
                      min={10}
                      max={200}
                      value={cadScalePxPerM}
                      onChange={(e) => setCadScalePxPerM(Math.max(10, Number(e.target.value) || 40))}
                    />
                    <span>px/m</span>
                  </label>
                </div>
              </>
            ) : editorMode === "network" ? (
              <>
                <div className="tool-group">
                  <button className="btn active" onClick={() => void runValidateNetwork(true)}>
                    ✓ {lang === "fa" ? "بررسی شبکه (Validate)" : "Validate"}
                  </button>
                  <button
                    className={`btn ${pingMode ? "active" : ""}`}
                    onClick={() => {
                      setPingMode((v) => !v);
                      setPingSourceId(null);
                      setStatusMsg(
                        !pingMode
                          ? lang === "fa"
                            ? "دستگاه مبدأ پینگ را کلیک کنید"
                            : "Click source device to Ping"
                          : ""
                      );
                    }}
                  >
                    ⚡ {lang === "fa" ? "پینگ / تست مسیر" : "Ping / Test"}
                  </button>
                  <button className="btn" onClick={() => void runCamerasToNvrTest()}>
                    📹 {lang === "fa" ? "تست دوربین‌ها → NVR" : "Test Cameras → NVR"}
                  </button>
                  {activePage.shapes.length === 0 && (
                    <button className="btn" onClick={() => void handleLoadTemplate("building_cctv")}>
                      {lang === "fa" ? "بارگذاری دموی CCTV" : "Load CCTV Demo"}
                    </button>
                  )}
                </div>
                {netReport && (
                  <div className="tool-group" style={{ gap: 10, fontSize: 12 }}>
                    <span className="badge-up">
                      ● {formatDisplayDigits(String(netReport.healthy_links), persianDigits)} {lang === "fa" ? "سالم" : "OK"}
                    </span>
                    <span className={netReport.fault_links > 0 ? "badge-down" : "badge-up"}>
                      ● {formatDisplayDigits(String(netReport.fault_links), persianDigits)} {lang === "fa" ? "خطا" : "Fault"}
                    </span>
                    <span style={{ color: "var(--muted)" }}>
                      {formatDisplayDigits(String(netReport.issues.length), persianDigits)} {lang === "fa" ? "مشکل" : "issues"}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <>
            <div className="tool-group">
              <button className={`btn ${tool === "select" ? "active" : ""}`} onClick={() => setTool("select")}>
                {lang === "fa" ? "انتخاب" : "Select"}
              </button>
              <button className={`btn ${tool === "pan" ? "active" : ""}`} onClick={() => setTool("pan")}>
                {lang === "fa" ? "جابه‌جایی" : "Pan"}
              </button>
              <button className={`btn ${tool === "connect" ? "active" : ""}`} onClick={() => setTool("connect")}>
                {lang === "fa" ? "کانکتور هوشمند" : "Connect"}
              </button>
            </div>

            <div className="tool-group">
              <button className={`btn ${tool === "rect" ? "active" : ""}`} onClick={() => setTool("rect")}>
                ▭
              </button>
              <button className={`btn ${tool === "ellipse" ? "active" : ""}`} onClick={() => setTool("ellipse")}>
                ◯
              </button>
              <button className={`btn ${tool === "diamond" ? "active" : ""}`} onClick={() => setTool("diamond")}>
                ◇
              </button>
              <button className={`btn ${tool === "text" ? "active" : ""}`} onClick={() => setTool("text")}>
                T
              </button>
            </div>

            {tool === "connect" && (
              <div className="tool-group">
                <select
                  className="select"
                  style={{ width: 105 }}
                  value={connectKind}
                  onChange={(e) => setConnectKind(e.target.value as ConnectorKind)}
                >
                  <option value="Orthogonal">Orthogonal</option>
                  <option value="Straight">Straight</option>
                  <option value="Curved">Curved</option>
                </select>
                <select
                  className="select"
                  style={{ width: 175 }}
                  value={connectCableType}
                  onChange={(e) => setConnectCableType(e.target.value as CableType)}
                  title={lang === "fa" ? "نوع کابل / لینک (خودکار یا دستی)" : "Cable / Link Type (Auto or Manual)"}
                >
                  {CABLE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {lang === "fa" ? opt.labelFa : opt.labelEn}
                    </option>
                  ))}
                </select>
                <button
                  className={`btn ${!manualCableMode ? "active" : ""}`}
                  onClick={() => {
                    setManualCableMode(false);
                    setManualCableWaypoints([]);
                  }}
                  title={lang === "fa" ? "مسیریابی هوشمند خودکار کابل" : "Smart automatic cable routing"}
                >
                  ⚡ {lang === "fa" ? "هوشمند" : "Auto"}
                </button>
                <button
                  className={`btn ${manualCableMode ? "active" : ""}`}
                  onClick={() => setManualCableMode(true)}
                  title={lang === "fa" ? "ترسیم دستی مسیر کابل با کلیک نقاط شکست روی نقشه" : "Manual cable path: click bend waypoints on map"}
                >
                  ✏️ {lang === "fa" ? "مسیر دستی" : "Manual Path"}
                </button>
              </div>
            )}

            <div className="tool-group">
              <button
                className={`btn ${activePage.floor_plan || activePage.layers.some((l) => l.floor_plan) ? "active" : ""}`}
                onClick={handleImportFloorPlan}
                title={
                  lang === "fa"
                    ? "ورود همه فرمت‌های نقشه: DWG, DXF, PDF, GeoJSON, SVG, PNG, JPG, WEBP, BMP, TIFF"
                    : "Import CAD (.dxf), PDF, or Building Floor Plan (.svg, .png, .jpg)"
                }
              >
                {lang === "fa" ? "📐 نقشه CAD/PDF" : "📐 CAD / PDF"}
              </button>
              {editorMode === "diagram" && (
                <select
                  className="select"
                  style={{ width: 132 }}
                  value={fovMode2D}
                  onChange={(e) => setFovMode2D(e.target.value as "color" | "selected" | "wireframe" | "off")}
                  title={lang === "fa" ? "حالت نمایش مخروط دید دوربین‌ها (FOV)" : "Camera FOV cone display mode"}
                >
                  <option value="color">{lang === "fa" ? "🎥 FOV: رنگی" : "🎥 FOV: Color"}</option>
                  <option value="selected">{lang === "fa" ? "🎥 FOV: انتخابی" : "🎥 FOV: Selected"}</option>
                  <option value="wireframe">{lang === "fa" ? "🎥 FOV: خطی" : "🎥 FOV: Wire"}</option>
                  <option value="off">{lang === "fa" ? "🎥 FOV: خاموش" : "🎥 FOV: Off"}</option>
                </select>
              )}
              <button
                className={`btn ${touchMode ? "active" : ""}`}
                onClick={() => setTouchMode((v) => !v)}
                title={
                  lang === "fa"
                    ? "بهینه‌سازی لمسی و قلم Surface (Pinch Zoom + Palm Rejection)"
                    : "Touch & Surface Pen Mode (Pinch-to-Zoom + Palm Rejection)"
                }
              >
                {lang === "fa" ? "✋ لمسی / Surface" : "✋ Touch / Pen"}
              </button>
            </div>

            <div className="tool-group">
              <button
                className="btn"
                disabled={history.past.length === 0}
                onClick={() => setHistory((h) => undoHistory(h))}
                title="Undo (Ctrl+Z)"
              >
                ↶
              </button>
              <button
                className="btn"
                disabled={history.future.length === 0}
                onClick={() => setHistory((h) => redoHistory(h))}
                title="Redo (Ctrl+R)"
              >
                ↷
              </button>
              <button
                className="btn"
                disabled={activePage.camera.zoom <= MIN_ZOOM + 1e-4}
                onClick={handleZoomOut}
                title={lang === "fa" ? "کوچک‌نمایی (Ctrl −)" : "Zoom Out (Ctrl −)"}
                aria-label={lang === "fa" ? "کوچک‌نمایی" : "Zoom Out"}
              >
                −
              </button>
              <button
                className="btn"
                disabled={activePage.camera.zoom >= MAX_ZOOM - 1e-4}
                onClick={handleZoomIn}
                title={lang === "fa" ? "بزرگ‌نمایی (Ctrl +)" : "Zoom In (Ctrl +)"}
                aria-label={lang === "fa" ? "بزرگ‌نمایی" : "Zoom In"}
              >
                +
              </button>
              <button
                className="btn"
                onClick={() => handleFitView(false)}
                title={lang === "fa" ? "نمای کامل (Shift+1)" : "Fit to View (Shift+1)"}
              >
                {lang === "fa" ? "نمای کامل" : "Fit"}
              </button>
              <button
                className="btn"
                disabled={selectedIds.size === 0}
                onClick={() => handleFitView(true)}
                title={lang === "fa" ? "تطبیق با انتخاب (Shift+2)" : "Fit Selection (Shift+2)"}
              >
                {lang === "fa" ? "روی انتخاب" : "Fit Sel"}
              </button>
            </div>

              </>
            )}
            <span style={{ color: "var(--muted)", fontSize: 11, marginInlineStart: "auto" }}>
              {statusMsg}
            </span>
          </div>

          {/* Main Workspace */}
          <div className="workspace">
            {/* Left Sidebar */}
            {showSidebar && <aside className="sidebar">
              <div className="sidebar-tabs">
                <button
                  className={`sidebar-tab ${sidebarTab === "stencils" ? "active" : ""}`}
                  onClick={() => setSidebarTab("stencils")}
                >
                  {(editorMode as string) === "cad" ? (lang === "fa" ? "ابزار CAD" : "CAD Tools") : (lang === "fa" ? "تجهیزات" : "Stencils")}
                </button>
                <button
                  className={`sidebar-tab ${sidebarTab === "layers" ? "active" : ""}`}
                  onClick={() => setSidebarTab("layers")}
                >
                  {lang === "fa" ? "لایه‌ها" : "Layers"}
                </button>
                <button
                  className={`sidebar-tab ${sidebarTab === "templates" ? "active" : ""}`}
                  onClick={() => setSidebarTab("templates")}
                >
                  {lang === "fa" ? "قالب‌ها" : "Templates"}
                </button>
              </div>

              {sidebarTab === "stencils" && (editorMode as string) === "cad" && (
                <div className="sidebar-body cad-sidebar-panel">
                  <div className="cad-group-title">{lang === "fa" ? "ترسیم پایه (Draw)" : "Draw"}</div>
                  <div className="cad-tool-grid">
                    {(
                      [
                        ["wall", "🧱 دیوار", "🧱 Wall", "W"],
                        ["line", "📏 خط", "📏 Line", "L"],
                        ["rect", "▭ اتاق", "▭ Room", "REC"],
                        ["circle", "◯ دایره", "◯ Circle", "C"],
                      ] as const
                    ).map(([k, faL, enL, sc]) => (
                      <button
                        key={k}
                        className={`cad-tool-btn ${cadTool === k ? "active" : ""}`}
                        onClick={() => {
                          setCadTool(k);
                          setCadDraftStart(null);
                        }}
                      >
                        <span>{lang === "fa" ? faL : enL}</span>
                        <kbd>{sc}</kbd>
                      </button>
                    ))}
                  </div>

                  <div className="cad-group-title">{lang === "fa" ? "عناصر معماری (Architecture)" : "Architecture"}</div>
                  <div className="cad-tool-grid">
                    {(
                      [
                        ["door", "🚪 درب", "🚪 Door", "D"],
                        ["window", "🪟 پنجره", "🪟 Window", "WIN"],
                        ["column", "⬛ ستون", "⬛ Column", "COL"],
                        ["stair", "🪜 پله", "🪜 Stair", "ST"],
                      ] as const
                    ).map(([k, faL, enL, sc]) => (
                      <button
                        key={k}
                        className={`cad-tool-btn ${cadTool === k ? "active" : ""}`}
                        onClick={() => {
                          setCadTool(k);
                          setCadDraftStart(null);
                        }}
                      >
                        <span>{lang === "fa" ? faL : enL}</span>
                        <kbd>{sc}</kbd>
                      </button>
                    ))}
                  </div>

                  <div className="cad-group-title">{lang === "fa" ? "اندازه‌گذاری و ویرایش" : "Annotate & Modify"}</div>
                  <div className="cad-tool-grid">
                    {(
                      [
                        ["dimension", "📐 اندازه", "📐 Dim", "DIM"],
                        ["label", "🔤 نام اتاق", "🔤 Label", "T"],
                        ["eraser", "🧹 پاک‌کن", "🧹 Erase", "E"],
                      ] as const
                    ).map(([k, faL, enL, sc]) => (
                      <button
                        key={k}
                        className={`cad-tool-btn ${cadTool === k ? "active" : ""}`}
                        onClick={() => {
                          setCadTool(k);
                          setCadDraftStart(null);
                        }}
                      >
                        <span>{lang === "fa" ? faL : enL}</span>
                        <kbd>{sc}</kbd>
                      </button>
                    ))}
                    <button
                      className={`cad-tool-btn ${cadOrtho ? "active" : ""}`}
                      onClick={() => setCadOrtho((v) => !v)}
                    >
                      <span>⊥ Ortho 90°</span>
                      <kbd>F8</kbd>
                    </button>
                  </div>

                  <div className="cad-group-title">{lang === "fa" ? "تنظیمات و زیرلایه" : "Precision & Underlay"}</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <select
                      className="select"
                      value={cadWallThickness}
                      onChange={(e) => setCadWallThickness(Number(e.target.value))}
                    >
                      <option value={6}>{lang === "fa" ? "ضخامت دیوار: 10 cm" : "Wall Thickness: 10 cm"}</option>
                      <option value={10}>{lang === "fa" ? "ضخامت دیوار: 20 cm" : "Wall Thickness: 20 cm"}</option>
                      <option value={16}>{lang === "fa" ? "ضخامت دیوار: 30 cm" : "Wall Thickness: 30 cm"}</option>
                    </select>
                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11.5, color: "var(--text-muted)" }}>
                      <span>{lang === "fa" ? "مقیاس (px/m)" : "Scale (px/m)"}</span>
                      <input
                        type="number"
                        className="input ltr"
                        style={{ width: 68, padding: "3px 6px" }}
                        min={10}
                        max={200}
                        value={cadScalePxPerM}
                        onChange={(e) => setCadScalePxPerM(Math.max(10, Number(e.target.value) || 40))}
                      />
                    </label>
                    <button className="btn" onClick={() => void handleImportFloorPlan()}>
                      📐 {lang === "fa" ? "ورود نقشه DWG / DXF / PDF" : "Import DWG / DXF / PDF"}
                    </button>
                    <button
                      className="btn"
                      style={{ color: "#ef4444" }}
                      onClick={() => {
                        mutateActivePage((p) => ({ ...p, cad_entities: [] }));
                        setCadDraftStart(null);
                      }}
                    >
                      🗑 {lang === "fa" ? "پاک کردن کل ترسیمات CAD" : "Clear All CAD Entities"}
                    </button>
                  </div>
                  <div style={{ marginTop: 10, fontSize: 11, color: "var(--text-muted)", lineHeight: 1.55, padding: "6px 8px", borderRadius: 6, background: "var(--panel-alt)" }}>
                    {lang === "fa"
                      ? "💡 دیوار و خط به‌صورت پیوسته از نقطه قبلی ادامه می‌یابند (راست‌کلیک یا Esc برای پایان). در خط فرمان پایین می‌توانید طول دقیق به متر (مثلاً 5) تایپ کنید."
                      : "💡 Walls & lines chain continuously from the last endpoint (Right-Click or Esc to finish). Type exact meter lengths (e.g. 5) in the Command Line below."}
                  </div>
                </div>
              )}
              {sidebarTab === "stencils" && (editorMode as string) !== "cad" && (
                <div className="sidebar-body">
                  <input
                    className="input"
                    placeholder={lang === "fa" ? "جستجوی تجهیز..." : "Search stencils..."}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  <select
                    className="select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as StencilCategory | "All")}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {lang === "fa" ? c.labelFa : c.labelEn}
                      </option>
                    ))}
                  </select>
                  <div className="stencil-grid">
                    {filteredStencils.map((st) => (
                      <button
                        key={st.id}
                        className={`stencil-card ${tool === "stencil" && activeStencilId === st.id ? "active" : ""}`}
                        onClick={() => {
                          setActiveStencilId(st.id);
                          setTool("stencil");
                        }}
                      >
                        <strong>{lang === "fa" ? st.name_fa : st.name_en}</strong>
                        <span style={{ color: "var(--muted)", fontSize: 10, display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
                          {st.cctv_spec?.badge && (
                            <span
                              style={{
                                padding: "1px 5px",
                                borderRadius: 4,
                                fontSize: 9,
                                fontWeight: 700,
                                background:
                                  st.cctv_spec.lens_kind === "motorized"
                                    ? "rgba(139, 92, 246, 0.22)"
                                    : "rgba(6, 182, 212, 0.18)",
                                color:
                                  st.cctv_spec.lens_kind === "motorized"
                                    ? "#c4b5fd"
                                    : "#67e8f9",
                                border:
                                  st.cctv_spec.lens_kind === "motorized"
                                    ? "1px solid rgba(139, 92, 246, 0.45)"
                                    : "1px solid rgba(6, 182, 212, 0.35)",
                              }}
                            >
                              {st.cctv_spec.badge}
                            </span>
                          )}
                          <span>
                            {st.cctv_spec && st.cctv_spec.fov_deg > 0
                              ? `${st.cctv_spec.fov_deg}° • ${st.cctv_spec.effective_range_m}m • ${st.cctv_spec.poe_watts}W`
                              : st.rack_units
                                ? `${st.rack_units}U`
                                : `${st.ports.length}p`}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sidebarTab === "layers" && (
                <div className="sidebar-body">
                  <button
                    className="btn"
                    onClick={() => {
                      mutateDoc((prev) => {
                        const id = prev.next_id;
                        const idx = Math.min(prev.active_page_index, prev.pages.length - 1);
                        const pages = prev.pages.map((p, i) =>
                          i === idx
                            ? {
                                ...p,
                                layers: [
                                  ...p.layers,
                                  { id, name: `Layer ${p.layers.length + 1}`, visible: true, locked: false, opacity: 1.0, floor_plan: null },
                                ],
                              }
                            : p
                        );
                        return { ...prev, pages, next_id: id + 1 };
                      });
                      setActiveLayerId(doc.next_id);
                    }}
                  >
                    + {lang === "fa" ? "افزودن لایه" : "Add Layer"}
                  </button>
                  <button
                    className="btn"
                    style={{ width: "100%", marginTop: 4 }}
                    onClick={handleImportFloorPlan}
                  >
                    + 📐 {lang === "fa" ? "ورود نقشه CAD / PDF به‌عنوان لایه" : "Import CAD / PDF as Layer"}
                  </button>
                  {activePage.layers.map((layer, layerIdx) => {
                    const layerOpacity = layer.opacity ?? (layer.floor_plan ? layer.floor_plan.opacity : 1.0);
                    const effectiveActiveId =
                      activeLayerId ??
                      activePage.layers.find((l) => !l.floor_plan)?.id ??
                      activePage.layers[0]?.id;
                    const isActiveLayer = layer.id === effectiveActiveId;
                    const layerShapeCount = activePage.shapes.filter((sh) => sh.layer_id === layer.id).length;
                    const moveLayer = (dir: -1 | 1) => {
                      const target = layerIdx + dir;
                      if (target < 0 || target >= activePage.layers.length) return;
                      mutateActivePage((p) => {
                        const next = [...p.layers];
                        const [item] = next.splice(layerIdx, 1);
                        next.splice(target, 0, item);
                        return { ...p, layers: next };
                      });
                    };
                    return (
                      <div
                        key={layer.id}
                        onClick={() => setActiveLayerId(layer.id)}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                          background: isActiveLayer
                            ? "rgba(0, 229, 229, 0.10)"
                            : "var(--panel-alt)",
                          padding: "7px 8px",
                          borderRadius: 7,
                          cursor: "pointer",
                          border: isActiveLayer
                            ? "1.5px solid #00E5E5"
                            : layer.floor_plan
                            ? "1px solid rgba(56,189,248,0.45)"
                            : "1px solid var(--border)",
                          boxShadow: isActiveLayer ? "0 0 0 1px rgba(0,229,229,0.25)" : undefined,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                          {renamingLayerId === layer.id ? (
                            <input
                              className="input"
                              autoFocus
                              style={{ flex: 1, fontSize: 12, padding: "2px 6px" }}
                              value={renameLayerDraft}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setRenameLayerDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  const trimmed = renameLayerDraft.trim();
                                  if (trimmed) {
                                    mutateActivePage((p) => ({
                                      ...p,
                                      layers: p.layers.map((l) => (l.id === layer.id ? { ...l, name: trimmed } : l)),
                                    }));
                                  }
                                  setRenamingLayerId(null);
                                } else if (e.key === "Escape") {
                                  setRenamingLayerId(null);
                                }
                              }}
                              onBlur={() => {
                                const trimmed = renameLayerDraft.trim();
                                if (trimmed) {
                                  mutateActivePage((p) => ({
                                    ...p,
                                    layers: p.layers.map((l) => (l.id === layer.id ? { ...l, name: trimmed } : l)),
                                  }));
                                }
                                setRenamingLayerId(null);
                              }}
                            />
                          ) : (
                            <div
                              style={{ display: "flex", alignItems: "center", gap: 5, overflow: "hidden", flex: 1 }}
                              onDoubleClick={(e) => {
                                if (readOnlyMode) return;
                                e.stopPropagation();
                                setRenamingLayerId(layer.id);
                                setRenameLayerDraft(layer.name);
                              }}
                              title={lang === "fa" ? `${layer.name} (دابل‌کلیک برای تغییر نام)` : `${layer.name} (double-click to rename)`}
                            >
                              <span
                                style={{
                                  fontSize: 12,
                                  fontWeight: isActiveLayer || layer.floor_plan ? 700 : 500,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  color: isActiveLayer ? "#00E5E5" : undefined,
                                }}
                              >
                                {layer.name}
                              </span>
                              {isActiveLayer && (
                                <span
                                  style={{
                                    fontSize: 9.5,
                                    padding: "1px 5px",
                                    borderRadius: 99,
                                    background: "rgba(0,229,229,0.2)",
                                    color: "#00E5E5",
                                    flexShrink: 0,
                                  }}
                                >
                                  {lang === "fa" ? "فعال" : "Active"}
                                </span>
                              )}
                              {layerShapeCount > 0 && (
                                <span style={{ fontSize: 10, color: "var(--muted)", flexShrink: 0 }}>
                                  ({layerShapeCount})
                                </span>
                              )}
                            </div>
                          )}
                          <div style={{ display: "flex", gap: 3, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                            {!readOnlyMode && layerIdx > 0 && (
                              <button
                                className="btn btn-xs"
                                title={lang === "fa" ? "انتقال لایه به بالا" : "Move layer up"}
                                onClick={() => moveLayer(-1)}
                              >
                                ▲
                              </button>
                            )}
                            {!readOnlyMode && layerIdx < activePage.layers.length - 1 && (
                              <button
                                className="btn btn-xs"
                                title={lang === "fa" ? "انتقال لایه به پایین" : "Move layer down"}
                                onClick={() => moveLayer(1)}
                              >
                                ▼
                              </button>
                            )}
                            {layerShapeCount > 0 && (
                              <button
                                className="btn btn-xs"
                                title={lang === "fa" ? "انتخاب همه تجهیزات این لایه" : "Select all items in this layer"}
                                onClick={() => {
                                  setActiveLayerId(layer.id);
                                  setSelectedIds(
                                    new Set(activePage.shapes.filter((sh) => sh.layer_id === layer.id).map((sh) => sh.id))
                                  );
                                  setSelectedConnId(null);
                                }}
                              >
                                ◎
                              </button>
                            )}
                            <button
                              className={`btn btn-xs ${layer.visible ? "active" : ""}`}
                              title={lang === "fa" ? "نمایش / مخفی کردن لایه" : "Show / Hide layer"}
                              onClick={() =>
                                mutateActivePage((p) => ({
                                  ...p,
                                  layers: p.layers.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l)),
                                }))
                              }
                            >
                              {layer.visible ? "👁" : "🚫"}
                            </button>
                            {!readOnlyMode && (
                              <button
                                className={`btn btn-xs ${layer.locked ? "active" : ""}`}
                                title={lang === "fa" ? "قفل / آزاد کردن لایه" : "Lock / Unlock layer"}
                                onClick={() =>
                                  mutateActivePage((p) => ({
                                    ...p,
                                    layers: p.layers.map((l) => (l.id === layer.id ? { ...l, locked: !l.locked } : l)),
                                  }))
                                }
                              >
                                {layer.locked ? "🔒" : "🔓"}
                              </button>
                            )}
                            {!readOnlyMode && (activePage.layers.length > 1 || layer.floor_plan) && (
                              <button
                                className="btn btn-xs danger"
                                title={lang === "fa" ? "حذف لایه و محتوای آن" : "Delete layer and its contents"}
                                onClick={() => {
                                  if (layer.floor_plan?.format === "pdf") {
                                    clearCachedPdf(layer.floor_plan.name);
                                  }
                                  setHistory((h) => {
                                    const nextDoc: DocumentModel = {
                                      ...h.present,
                                      pages: h.present.pages.map((p, idx) => {
                                        if (idx !== h.present.active_page_index) return p;
                                        const removedShapeIds = new Set(
                                          p.shapes.filter((sh) => sh.layer_id === layer.id).map((sh) => sh.id)
                                        );
                                        return {
                                          ...p,
                                          layers: p.layers.filter((l) => l.id !== layer.id),
                                          shapes: p.shapes.filter((sh) => sh.layer_id !== layer.id),
                                          connectors: p.connectors.filter(
                                            (c) =>
                                              !removedShapeIds.has(c.from.shape_id) &&
                                              !removedShapeIds.has(c.to.shape_id)
                                          ),
                                        };
                                      }),
                                    };
                                    return commitChange(h, nextDoc);
                                  });
                                  if (activeLayerId === layer.id) {
                                    setActiveLayerId(null);
                                  }
                                }}
                              >
                                🗑
                              </button>
                            )}
                          </div>
                        </div>

                        <label
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            fontSize: 11,
                            color: "var(--muted)",
                          }}
                        >
                          <span>{lang === "fa" ? "شفافیت" : "Opacity"}</span>
                          <input
                            type="range"
                            min={5}
                            max={100}
                            style={{ flex: 1 }}
                            value={Math.round(layerOpacity * 100)}
                            onChange={(e) => {
                              const nextOp = Number(e.target.value) / 100;
                              mutateActivePage((p) => ({
                                ...p,
                                layers: p.layers.map((l) =>
                                  l.id === layer.id
                                    ? {
                                        ...l,
                                        opacity: nextOp,
                                        floor_plan: l.floor_plan ? { ...l.floor_plan, opacity: nextOp } : l.floor_plan,
                                      }
                                    : l
                                ),
                              }));
                            }}
                          />
                          <span style={{ minWidth: 32, textAlign: "end" }}>{Math.round(layerOpacity * 100)}%</span>
                        </label>

                        {layer.floor_plan && (
                          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
                            {layer.floor_plan.format === "pdf" &&
                              (layer.floor_plan.pdf_total_pages ?? 1) > 1 && (
                                <>
                                  <button
                                    className="btn btn-xs"
                                    disabled={(layer.floor_plan.pdf_page ?? 1) <= 1}
                                    onClick={() => void switchLayerPdfPage(layer.id, layer.floor_plan!, -1)}
                                  >
                                    ◀
                                  </button>
                                  <span style={{ fontSize: 11 }}>
                                    {layer.floor_plan.pdf_page ?? 1}/{layer.floor_plan.pdf_total_pages}
                                  </span>
                                  <button
                                    className="btn btn-xs"
                                    disabled={
                                      (layer.floor_plan.pdf_page ?? 1) >=
                                      (layer.floor_plan.pdf_total_pages ?? 1)
                                    }
                                    onClick={() => void switchLayerPdfPage(layer.id, layer.floor_plan!, 1)}
                                  >
                                    ▶
                                  </button>
                                </>
                              )}
                            <button
                              className="btn btn-xs"
                              onClick={() =>
                                updateLayerFloorPlan(layer.id, {
                                  width: layer.floor_plan!.width * 1.15,
                                  height: layer.floor_plan!.height * 1.15,
                                })
                              }
                              title={lang === "fa" ? "بزرگ‌نمایی مقیاس نقشه" : "Scale up +15%"}
                            >
                              +15%
                            </button>
                            <button
                              className="btn btn-xs"
                              onClick={() =>
                                updateLayerFloorPlan(layer.id, {
                                  width: Math.max(120, layer.floor_plan!.width * 0.87),
                                  height: Math.max(120, layer.floor_plan!.height * 0.87),
                                })
                              }
                              title={lang === "fa" ? "کوچک‌نمایی مقیاس نقشه" : "Scale down -13%"}
                            >
                              -13%
                            </button>
                            {themeMode === "dark" && (
                              <button
                                className={`btn btn-xs ${layer.floor_plan.invert_in_dark ? "active" : ""}`}
                                onClick={() =>
                                  updateLayerFloorPlan(layer.id, {
                                    invert_in_dark: !layer.floor_plan!.invert_in_dark,
                                  })
                                }
                                title={lang === "fa" ? "معکوس‌سازی رنگ در تم تاریک" : "Invert in dark mode"}
                              >
                                ◐
                              </button>
                            )}
                            <button
                              className="btn btn-xs"
                              onClick={() => fitViewToFloorPlan(layer.floor_plan!)}
                              title={lang === "fa" ? "تطبیق نما با نقشه" : "Fit view"}
                            >
                              ⤢
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {sidebarTab === "templates" && (
                <div className="sidebar-body">
                  {templates.map((t) => (
                    <button
                      key={t.id}
                      className="stencil-card"
                      style={{ textAlign: "start", padding: 10 }}
                      onClick={() => void handleLoadTemplate(t.id)}
                    >
                      <strong>{lang === "fa" ? t.name_fa : t.name_en}</strong>
                      <span style={{ color: "var(--muted)", fontSize: 11 }}>{t.description}</span>
                    </button>
                  ))}
                </div>
              )}
            </aside>}

            {/* Center Canvas */}
            <main className="canvas-wrap">
              <button
                type="button"
                className="panel-edge-toggle start"
                title={
                  showSidebar
                    ? lang === "fa"
                      ? "بستن پنل تجهیزات و لایه‌ها"
                      : "Hide Stencils & Layers Panel"
                    : lang === "fa"
                    ? "باز کردن پنل تجهیزات و لایه‌ها"
                    : "Show Stencils & Layers Panel"
                }
                onClick={() => setShowSidebar((v) => !v)}
              >
                {showSidebar ? (lang === "fa" ? "›" : "‹") : lang === "fa" ? "‹" : "›"}
              </button>
              <button
                type="button"
                className="panel-edge-toggle end"
                title={
                  showInspector
                    ? lang === "fa"
                      ? "بستن پنل مشخصات"
                      : "Hide Inspector Panel"
                    : lang === "fa"
                    ? "باز کردن پنل مشخصات"
                    : "Show Inspector Panel"
                }
                onClick={() => setShowInspector((v) => !v)}
              >
                {showInspector ? (lang === "fa" ? "‹" : "›") : lang === "fa" ? "›" : "‹"}
              </button>
              {doc.grid.show_rulers && (
                <>
                  <div className="ruler-top" />
                  <div className="ruler-left" />
                </>
              )}

              <svg
                ref={svgRef}
                width="100%"
                height="100%"
                style={{
                  cursor:
                    tool === "pan" || spacePressed
                      ? "grab"
                      : tool === "connect"
                      ? "crosshair"
                      : tool !== "select"
                      ? "copy"
                      : "default",
                }}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
              >
                <defs>
                  <pattern
                    id="nodera-grid"
                    width={gridStepPx}
                    height={gridStepPx}
                    x={gridOffsetX}
                    y={gridOffsetY}
                    patternUnits="userSpaceOnUse"
                  >
                    <circle
                      cx={1}
                      cy={1}
                      r={1}
                      fill={themeMode === "dark" ? "rgba(148,163,184,0.22)" : "rgba(15,23,42,0.18)"}
                    />
                  </pattern>
                </defs>

                {doc.grid.visible && <rect width="100%" height="100%" fill="url(#nodera-grid)" />}

                <g transform={`translate(${activePage.camera.pan_x} ${activePage.camera.pan_y}) scale(${activePage.camera.zoom})`}>
                  {activePage.layers.map((layer) => {
                    if (!layer.visible || !layer.floor_plan) return null;
                    const fp = layer.floor_plan;
                    const op = layer.opacity ?? fp.opacity;
                    return (
                      <FloorPlanImage
                        key={`fp-layer-${layer.id}`}
                        floorPlan={fp}
                        opacity={op}
                        locked={layer.locked}
                        zoom={activePage.camera.zoom}
                        darkMode={themeMode === "dark"}
                        onPointerDown={(e) => {
                          if (layer.locked) return;
                          e.stopPropagation();
                          const screenPt = getScreenPt(e);
                          const worldPt = screenToWorld(screenPt, activePage.camera);
                          svgRef.current?.setPointerCapture(e.pointerId);
                          dragStateRef.current = {
                            kind: "floorplan",
                            pointerId: e.pointerId,
                            startScreen: screenPt,
                            startWorld: worldPt,
                            moved: false,
                            origPanX: activePage.camera.pan_x,
                            origPanY: activePage.camera.pan_y,
                            origRects: new Map(),
                            floorLayerId: layer.id,
                            origFloorX: fp.x,
                            origFloorY: fp.y,
                          };
                        }}
                      />
                    );
                  })}

                  {activePage.floor_plan && activePage.floor_plan.visible && (
                    <FloorPlanImage
                      floorPlan={activePage.floor_plan}
                      opacity={activePage.floor_plan.opacity}
                      locked={activePage.floor_plan.locked}
                      zoom={activePage.camera.zoom}
                      darkMode={themeMode === "dark"}
                      onPointerDown={(e) => {
                        if (!activePage.floor_plan || activePage.floor_plan.locked) return;
                        e.stopPropagation();
                        const screenPt = getScreenPt(e);
                        const worldPt = screenToWorld(screenPt, activePage.camera);
                        svgRef.current?.setPointerCapture(e.pointerId);
                        dragStateRef.current = {
                          kind: "floorplan",
                          pointerId: e.pointerId,
                          startScreen: screenPt,
                          startWorld: worldPt,
                          moved: false,
                          origPanX: activePage.camera.pan_x,
                          origPanY: activePage.camera.pan_y,
                          origRects: new Map(),
                          origFloorX: activePage.floor_plan.x,
                          origFloorY: activePage.floor_plan.y,
                        };
                      }}
                    />
                  )}

                  {guideLines.x !== undefined && (
                    <line x1={guideLines.x} y1={-4000} x2={guideLines.x} y2={4000} stroke="#00E5E5" strokeDasharray="4 4" strokeWidth={1} />
                  )}
                  {guideLines.y !== undefined && (
                    <line x1={-4000} y1={guideLines.y} x2={4000} y2={guideLines.y} stroke="#00E5E5" strokeDasharray="4 4" strokeWidth={1} />
                  )}

                  <CadEntitiesRenderer
                    entities={activePage.cad_entities ?? []}
                    layerMap={new Map(activePage.layers.map((l) => [l.id, l]))}
                    pixelsPerMeter={cadScalePxPerM}
                    isDark={themeMode === "dark"}
                    eraserActive={(editorMode as string) === "cad" && cadTool === "eraser" && !readOnlyMode}
                    onDeleteEntity={(eid) => {
                      mutateDoc((prev) => ({
                        ...prev,
                        pages: prev.pages.map((p, i) =>
                          i === prev.active_page_index
                            ? { ...p, cad_entities: (p.cad_entities ?? []).filter((ce) => ce.id !== eid) }
                            : p
                        ),
                      }));
                    }}
                  />

                  {(editorMode as string) === "cad" && cadSnapPt && (
                    <rect
                      x={cadSnapPt.x - 5}
                      y={cadSnapPt.y - 5}
                      width={10}
                      height={10}
                      fill="none"
                      stroke="#22C55E"
                      strokeWidth={2}
                      pointerEvents="none"
                    />
                  )}
                  {(editorMode as string) === "cad" && cadDraftStart && cursorWorldPt && cadTool !== "eraser" && cadTool !== "label" && (() => {
                    let ex = cursorWorldPt.x;
                    let ey = cursorWorldPt.y;
                    if (cadOrtho && cadTool !== "rect" && cadTool !== "circle") {
                      if (Math.abs(ex - cadDraftStart.x) > Math.abs(ey - cadDraftStart.y)) ey = cadDraftStart.y;
                      else ex = cadDraftStart.x;
                    }
                    return (
                      <g pointerEvents="none">
                        {renderSingleCadEntity(
                          {
                            id: -1,
                            kind: cadTool,
                            layer_id: 1,
                            x1: cadDraftStart.x,
                            y1: cadDraftStart.y,
                            x2: ex,
                            y2: ey,
                            thickness: cadWallThickness,
                            label: "",
                          },
                          cadScalePxPerM,
                          themeMode === "dark",
                          true
                        )}
                      </g>
                    );
                  })()}

                  {tool === "connect" && manualCableMode && pendingConnect && (manualCableWaypoints.length > 0 || cursorWorldPt) && (() => {
                    const srcShape = activePage.shapes.find((sh) => sh.id === pendingConnect.shapeId);
                    if (!srcShape) return null;
                    const p0 = { x: srcShape.rect.x + srcShape.rect.w * 0.5, y: srcShape.rect.y + srcShape.rect.h * 0.5 };
                    const pts = [p0, ...manualCableWaypoints, ...(cursorWorldPt ? [cursorWorldPt] : [])];
                    const d = pts.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x},${pt.y}`).join(" ");
                    return (
                      <g pointerEvents="none">
                        <path d={d} fill="none" stroke="#00E5E5" strokeWidth={2.2} strokeDasharray="6 4" />
                        {manualCableWaypoints.map((pt, i) => (
                          <circle key={i} cx={pt.x} cy={pt.y} r={4.5 / activePage.camera.zoom} fill="#00E5E5" stroke="#050609" strokeWidth={1.2 / activePage.camera.zoom} />
                        ))}
                      </g>
                    );
                  })()}

                  {selectedConnId !== null && !readOnlyMode && (() => {
                    const selConn = activePage.connectors.find((c) => c.id === selectedConnId);
                    if (!selConn || !selConn.manual_points || selConn.manual_points.length === 0) return null;
                    const hr = (touchMode ? 7 : 4.5) / activePage.camera.zoom;
                    return (
                      <g>
                        {selConn.manual_points.map((pt, idx) => (
                          <circle
                            key={`wp-${selConn.id}-${idx}`}
                            cx={pt.x}
                            cy={pt.y}
                            r={hr}
                            fill="#00E5E5"
                            stroke="#050609"
                            strokeWidth={1.4 / activePage.camera.zoom}
                            style={{ cursor: "move" }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const screenPt = getScreenPt(e);
                              const wp = screenToWorld(screenPt, activePage.camera);
                              svgRef.current?.setPointerCapture(e.pointerId);
                              setHistory((h) => beginTransaction(h));
                              dragStateRef.current = {
                                kind: "waypoint",
                                pointerId: e.pointerId,
                                startScreen: screenPt,
                                startWorld: wp,
                                moved: false,
                                origPanX: activePage.camera.pan_x,
                                origPanY: activePage.camera.pan_y,
                                origRects: new Map(),
                                waypointConnId: selConn.id,
                                waypointIdx: idx,
                              };
                            }}
                          />
                        ))}
                      </g>
                    );
                  })()}

                  {activePage.shapes.map((s) => {
                    const r = getWirelessCoverageRadiusPx(s);
                    if (r === null) return null;
                    const layer = activePage.layers.find((l) => l.id === s.layer_id);
                    if (layer && !layer.visible) return null;
                    const cx = s.rect.x + s.rect.w * 0.5;
                    const cy = s.rect.y + s.rect.h * 0.5;
                    const badgeParts = [
                      s.meta.ssid?.trim(),
                      s.meta.wireless_band?.trim(),
                      `${s.meta.coverage_radius_meters ?? 20}m`,
                    ].filter(Boolean);
                    const badgeText = formatDisplayDigits(badgeParts.join(" • "), persianDigits);
                    const fillCol =
                      themeMode === "dark" ? "rgba(139,92,246,0.09)" : "rgba(139,92,246,0.11)";
                    const outerStroke =
                      themeMode === "dark" ? "rgba(139,92,246,0.62)" : "rgba(124,58,237,0.58)";
                    const innerStroke =
                      themeMode === "dark" ? "rgba(0,229,229,0.32)" : "rgba(2,132,199,0.30)";
                    return (
                      <g key={`cov-${s.id}`} pointerEvents="none">
                        <circle
                          cx={cx}
                          cy={cy}
                          r={r}
                          fill={fillCol}
                          stroke={outerStroke}
                          strokeWidth={1.3}
                          strokeDasharray="6 4"
                        />
                        <circle
                          cx={cx}
                          cy={cy}
                          r={r * 0.66}
                          fill="none"
                          stroke={innerStroke}
                          strokeWidth={0.9}
                          strokeDasharray="4 4"
                        />
                        <circle
                          cx={cx}
                          cy={cy}
                          r={r * 0.33}
                          fill="none"
                          stroke={innerStroke}
                          strokeWidth={0.8}
                          strokeDasharray="3 4"
                        />
                        {badgeText && (
                          <text
                            x={cx}
                            y={cy - r + 14}
                            textAnchor="middle"
                            fill={themeMode === "dark" ? "#C4B5FD" : "#6D28D9"}
                            stroke={themeMode === "dark" ? "#050609" : "#F4F7FB"}
                            strokeWidth={2.6}
                            style={{ paintOrder: "stroke" }}
                            fontSize={10}
                            fontFamily="Vazirmatn, Exo 2, sans-serif"
                          >
                            {badgeText}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {editorMode === "diagram" && fovMode2D !== "off" && (() => {
                    const FOV_PALETTE_2D = [
                      [34, 211, 238],  // cyan
                      [16, 185, 129],  // emerald
                      [245, 158, 11],  // amber
                      [168, 85, 247],  // violet
                      [244, 63, 94],   // rose
                      [59, 130, 246],  // blue
                      [132, 204, 22],  // lime
                      [236, 72, 153],  // pink
                      [20, 184, 166],  // teal
                      [249, 115, 22],  // orange
                      [99, 102, 241],  // indigo
                      [234, 179, 8],   // yellow
                    ];
                    let camIdx = 0;
                    return activePage.shapes.map((s) => {
                      if (!s.fov?.enabled) return null;
                      const layer = activePage.layers.find((l) => l.id === s.layer_id);
                      if (layer && !layer.visible) return null;
                      const pal = FOV_PALETTE_2D[camIdx % FOV_PALETTE_2D.length];
                      camIdx += 1;
                      const isSel = selectedIds.has(s.id);
                      if (fovMode2D === "selected" && !isSel) return null;
                      const st = s.stencil_id ? stencilMap.get(s.stencil_id) : undefined;
                      const lens = getCameraLensOrigin(s, st);
                      const cx = lens.x;
                      const cy = lens.y;
                      const r = Math.max(24, Math.min(500, s.fov.range_meters * 12));
                      const rMid = r * 0.5;
                      const half = ((s.fov.angle_deg * 0.5) * Math.PI) / 180;
                      const hd = ((s.fov.heading_deg + (s.rotation_deg || 0)) * Math.PI) / 180;
                      const isWire = fovMode2D === "wireframe";
                      const rgb = pal;
                      const fillAlpha = isWire ? 0 : (isSel ? 0.24 : 0.14);
                      const fillCss = isWire ? "none" : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${fillAlpha.toFixed(3)})`;
                      const strokeCss = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${isSel ? "0.95" : "0.78"})`;
                      const dash = isWire ? "5 4" : undefined;
                      const badgeText = `${Math.round(s.fov.angle_deg)}° · ${Number(s.fov.range_meters).toFixed(0)}m`;

                      if (s.fov.angle_deg >= 359) {
                        return (
                          <g key={`fov-${s.id}`} pointerEvents="none">
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r}
                              fill={fillCss}
                              stroke={strokeCss}
                              strokeWidth={isSel ? 1.6 : 1.1}
                              strokeDasharray={dash}
                            />
                            <circle
                              cx={cx}
                              cy={cy}
                              r={rMid}
                              fill="none"
                              stroke={strokeCss}
                              strokeWidth={0.8}
                              strokeDasharray="3 4"
                              opacity={0.65}
                            />
                            <text
                              x={cx}
                              y={cy - rMid - 4}
                              textAnchor="middle"
                              fontSize={9}
                              fontWeight={600}
                              fill={strokeCss}
                              style={{ paintOrder: "stroke", stroke: "rgba(10,14,22,0.85)", strokeWidth: 2.5 }}
                            >
                              {badgeText}
                            </text>
                          </g>
                        );
                      }

                      const x0 = cx + Math.cos(hd - half) * r;
                      const y0 = cy + Math.sin(hd - half) * r;
                      const x1 = cx + Math.cos(hd + half) * r;
                      const y1 = cy + Math.sin(hd + half) * r;
                      const xm0 = cx + Math.cos(hd - half) * rMid;
                      const ym0 = cy + Math.sin(hd - half) * rMid;
                      const xm1 = cx + Math.cos(hd + half) * rMid;
                      const ym1 = cy + Math.sin(hd + half) * rMid;
                      const ax = cx + Math.cos(hd) * r;
                      const ay = cy + Math.sin(hd) * r;
                      const lx = cx + Math.cos(hd) * (r * 0.62);
                      const ly = cy + Math.sin(hd) * (r * 0.62);
                      const large = s.fov.angle_deg > 180 ? 1 : 0;

                      return (
                        <g key={`fov-${s.id}`} pointerEvents="none">
                          <path
                            d={`M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`}
                            fill={fillCss}
                            stroke={strokeCss}
                            strokeWidth={isSel ? 1.6 : 1.1}
                            strokeDasharray={dash}
                          />
                          <path
                            d={`M ${xm0} ${ym0} A ${rMid} ${rMid} 0 ${large} 1 ${xm1} ${ym1}`}
                            fill="none"
                            stroke={strokeCss}
                            strokeWidth={0.8}
                            strokeDasharray="3 4"
                            opacity={0.6}
                          />
                          <line
                            x1={cx}
                            y1={cy}
                            x2={ax}
                            y2={ay}
                            stroke={strokeCss}
                            strokeWidth={0.75}
                            strokeDasharray="2 4"
                            opacity={0.55}
                          />
                          <text
                            x={lx}
                            y={ly}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize={9}
                            fontWeight={600}
                            fill={strokeCss}
                            style={{ paintOrder: "stroke", stroke: "rgba(10,14,22,0.85)", strokeWidth: 2.5 }}
                          >
                            {badgeText}
                          </text>
                        </g>
                      );
                    });
                  })()}

                  {activePage.connectors.map((conn) => {
                    const pts = effectiveRoutes.get(conn.id) ?? [];
                    if (pts.length < 2) return null;
                    const pointsStr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
                    const mid = pts[Math.floor(pts.length / 2)];
                    const isSel = selectedConnId === conn.id;
                    const ev = editorMode === "network" ? linkEvalMap.get(conn.id) : undefined;
                    const netCol =
                      ev?.status === "up"
                        ? "#22C55E"
                        : ev?.status === "warning"
                        ? "#FACC15"
                        : ev?.status === "down"
                        ? "#EF4444"
                        : rgbaToHex(conn.color);
                    const effCable = resolveEffectiveCableType(conn, activePage, stencilMap);
                    const cStyle = cableVisualStyle(effCable);
                    const strokeCol = isSel ? "#00E5E5" : editorMode === "network" ? netCol : rgbaToHex(conn.color);
                    const dashStr =
                      cStyle.dashPattern.length > 0
                        ? cStyle.dashPattern.join(" ")
                        : conn.media === "Vpn"
                        ? "6 4"
                        : undefined;
                    const lbl =
                      editorMode === "network" && ev
                        ? `${ev.speed_label}${ev.status === "down" ? " ✕" : ev.status === "warning" ? " ⚠" : ""}`
                        : formatConnectorLabel(conn, effCable, lang);
                    const displayLbl = formatDisplayDigits(lbl, persianDigits);
                    const showPill = conn.show_cable_badge !== false && Boolean(displayLbl);
                    const pillW = Math.max(40, Math.min(220, displayLbl.length * 6.5 + 14));
                    return (
                      <g
                        key={`conn-${conn.id}`}
                        style={{ cursor: "pointer" }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedIds(new Set());
                          setSelectedConnId(conn.id);
                        }}
                      >
                        <polyline points={pointsStr} fill="none" stroke="transparent" strokeWidth={12} />
                        {cStyle.isWireless && (
                          <polyline
                            points={pointsStr}
                            fill="none"
                            stroke={strokeCol}
                            strokeOpacity={0.24}
                            strokeWidth={(isSel ? conn.width + 1.4 : conn.width) + 4}
                            strokeLinecap="round"
                            strokeDasharray="2 8"
                          />
                        )}
                        <polyline
                          points={pointsStr}
                          fill="none"
                          stroke={strokeCol}
                          strokeWidth={isSel ? conn.width + 1.4 : conn.width}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray={dashStr}
                        />
                        {displayLbl && showPill && (
                          <g pointerEvents="none">
                            <rect
                              x={mid.x - pillW * 0.5}
                              y={mid.y - 21}
                              width={pillW}
                              height={16}
                              rx={5}
                              fill={themeMode === "dark" ? "rgba(12,16,28,0.88)" : "rgba(255,255,255,0.92)"}
                              stroke={strokeCol}
                              strokeWidth={1}
                            />
                            <text
                              x={mid.x}
                              y={mid.y - 10}
                              textAnchor="middle"
                              fill={themeMode === "dark" ? "#E2E8F0" : "#1E293B"}
                              fontSize={10}
                              fontFamily="Vazirmatn, Exo 2, sans-serif"
                            >
                              {displayLbl}
                            </text>
                          </g>
                        )}
                        {displayLbl && !showPill && (
                          <text
                            x={mid.x}
                            y={mid.y - 8}
                            textAnchor="middle"
                            fill={themeMode === "dark" ? "#CBD5E1" : "#334155"}
                            stroke={themeMode === "dark" ? "#050609" : "#F4F7FB"}
                            strokeWidth={2.8}
                            style={{ paintOrder: "stroke" }}
                            fontSize={10.5}
                            fontFamily="Vazirmatn, Exo 2, sans-serif"
                          >
                            {displayLbl}
                          </text>
                        )}
                        {/* Re-terminatable endpoint handles when cable is selected */}
                        {isSel && (
                          <>
                            <circle
                              cx={pts[0].x}
                              cy={pts[0].y}
                              r={5.5}
                              fill="#00E5E5"
                              stroke="#050609"
                              strokeWidth={1.4}
                              style={{ cursor: "crosshair" }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setReconnectingEnd({ connId: conn.id, end: "from" });
                                setTool("connect");
                                setStatusMsg(lang === "fa" ? "پورت جدید مبدأ را کلیک کنید" : "Click new source port");
                              }}
                            />
                            <circle
                              cx={pts[pts.length - 1].x}
                              cy={pts[pts.length - 1].y}
                              r={5.5}
                              fill="#00E5E5"
                              stroke="#050609"
                              strokeWidth={1.4}
                              style={{ cursor: "crosshair" }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setReconnectingEnd({ connId: conn.id, end: "to" });
                                setTool("connect");
                                setStatusMsg(lang === "fa" ? "پورت جدید مقصد را کلیک کنید" : "Click new target port");
                              }}
                            />
                            {/* Draggable bend/waypoint handles (works on BOTH Auto-routed and Manual cables!) */}
                            {pts.slice(1, -1).map((bpt, bidx) => (
                              <circle
                                key={`bend-${conn.id}-${bidx}`}
                                cx={bpt.x}
                                cy={bpt.y}
                                r={6.5}
                                fill="#F59E0B"
                                stroke="#FFFFFF"
                                strokeWidth={1.6}
                                className="cable-waypoint-handle"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  // Auto-promote auto-routed bend points into editable manual_points on first drag
                                  if (!conn.manual_points || conn.manual_points.length === 0) {
                                    const promoted = pts.slice(1, -1).map((p) => ({ x: p.x, y: p.y }));
                                    mutateActivePage((pg) => ({
                                      ...pg,
                                      connectors: pg.connectors.map((c) =>
                                        c.id === conn.id ? { ...c, manual_points: promoted } : c
                                      ),
                                    }));
                                  }
                                  dragStateRef.current = {
                                    kind: "waypoint",
                                    pointerId: e.pointerId,
                                    startScreen: { x: e.clientX, y: e.clientY },
                                    startWorld: { x: bpt.x, y: bpt.y },
                                    moved: false,
                                    origPanX: activePage.camera.pan_x,
                                    origPanY: activePage.camera.pan_y,
                                    origRects: new Map(),
                                    waypointConnId: conn.id,
                                    waypointIdx: bidx,
                                  };
                                  setStatusMsg(
                                    lang === "fa"
                                      ? "در حال جابه‌جایی نقطه مسیر کابل (دابل‌کلیک = حذف نقطه)"
                                      : "Dragging cable waypoint (double-click to remove)",
                                  );
                                }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  const base =
                                    conn.manual_points && conn.manual_points.length > 0
                                      ? conn.manual_points
                                      : pts.slice(1, -1);
                                  const filtered = base.filter((_, idx) => idx !== bidx);
                                  mutateActivePage((pg) => ({
                                    ...pg,
                                    connectors: pg.connectors.map((c) =>
                                      c.id === conn.id ? { ...c, manual_points: filtered } : c
                                    ),
                                  }));
                                }}
                              />
                            ))}
                            {/* Mid-segment `+` handles to insert a new bend point on any Auto or Manual cable */}
                            {pts.slice(0, -1).map((segA, sidx) => {
                              const segB = pts[sidx + 1];
                              const segDist = Math.hypot(segB.x - segA.x, segB.y - segA.y);
                              if (segDist < 28) return null;
                              const mx = (segA.x + segB.x) * 0.5;
                              const my = (segA.y + segB.y) * 0.5;
                              return (
                                <g
                                  key={`add-wp-${conn.id}-${sidx}`}
                                  className="cable-insert-handle"
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    const base =
                                      conn.manual_points && conn.manual_points.length > 0
                                        ? [...conn.manual_points]
                                        : pts.slice(1, -1).map((p) => ({ x: p.x, y: p.y }));
                                    base.splice(sidx, 0, { x: mx, y: my });
                                    mutateActivePage((pg) => ({
                                      ...pg,
                                      connectors: pg.connectors.map((c) =>
                                        c.id === conn.id ? { ...c, manual_points: base } : c
                                      ),
                                    }));
                                    dragStateRef.current = {
                                      kind: "waypoint",
                                      pointerId: e.pointerId,
                                      startScreen: { x: e.clientX, y: e.clientY },
                                      startWorld: { x: mx, y: my },
                                      moved: false,
                                      origPanX: activePage.camera.pan_x,
                                      origPanY: activePage.camera.pan_y,
                                      origRects: new Map(),
                                      waypointConnId: conn.id,
                                      waypointIdx: sidx,
                                    };
                                    setStatusMsg(
                                      lang === "fa"
                                        ? "نقطه جدید اضافه شد — با موس بکشید تا مسیر کابل تغییر کند."
                                        : "Waypoint inserted — drag directly to reshape cable.",
                                    );
                                  }}
                                >
                                  <circle cx={mx} cy={my} r={6} fill="#0F172A" stroke="#38BDF8" strokeWidth={1.2} />
                                  <text x={mx} y={my + 3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#38BDF8">
                                    +
                                  </text>
                                </g>
                              );
                            })}
                          </>
                        )}
                      </g>
                    );
                  })}

                  {/* Orthogonal cable crossing bridge jumps */}
                  {cableCrossings.map((pt, idx) => (
                    <circle
                      key={`cross-${idx}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={4.2}
                      fill={themeMode === "dark" ? "#050609" : "#F4F7FB"}
                      stroke={themeMode === "dark" ? "rgba(0,229,229,0.55)" : "rgba(22,139,255,0.55)"}
                      strokeWidth={1.1}
                      pointerEvents="none"
                    />
                  ))}

                  {activePage.shapes.map((shape) => {
                    const layer = activePage.layers.find((l) => l.id === shape.layer_id);
                    if (layer && !layer.visible) return null;
                    const isSel = selectedIds.has(shape.id);
                    const st = shape.stencil_id ? stencilMap.get(shape.stencil_id) : undefined;
                    const rackSum = isRackCabinet(shape) ? summarizeRackLocal(shape, activePage.shapes) : null;

                    return (
                      <g
                        key={shape.id}
                        opacity={layer?.opacity ?? 1}
                        onPointerDown={(e) => handleShapePointerDown(e, shape)}
                        onPointerEnter={() => editorMode === "network" && setHoveredDeviceId(shape.id)}
                        onPointerLeave={() => setHoveredDeviceId((cur) => (cur === shape.id ? null : cur))}
                      >
                        <StencilRenderer
                          shape={shape}
                          stencil={st}
                          zoom={activePage.camera.zoom}
                          isDark={themeMode === "dark"}
                          isSelected={isSel || pingSourceId === shape.id}
                          connectMode={tool === "connect"}
                          networkMode={editorMode === "network"}
                          hoveredPortId={hoveredPort?.shapeId === shape.id ? hoveredPort.portId : null}
                          pendingFromPortId={pendingConnect?.shapeId === shape.id ? pendingConnect.portId : null}
                          connectedPorts={connectedPortsByShape.get(shape.id)}
                          rackSummary={rackSum}
                          persianDigits={persianDigits}
                          onPortHover={(sid, port) => setHoveredPort(port ? { shapeId: sid, portId: port.id } : null)}
                          onPortPointerDown={(_e, s, port: PortDef) => void completeConnection(s.id, port.id)}
                          onSelectConnector={(cid) => {
                            setSelectedIds(new Set());
                            setSelectedConnId(cid);
                          }}
                        />
                        {isSwitchShape(shape) && (shape.meta?.is_main_switch || shape.meta?.parent_switch_id || isSel) && (() => {
                          const isMain = Boolean(shape.meta?.is_main_switch);
                          const parentSw = shape.meta?.parent_switch_id
                            ? activePage.shapes.find((x) => x.id === shape.meta?.parent_switch_id) ?? null
                            : null;
                          let cSw = 0;
                          let cCam = 0;
                          const seen = new Set<number>();
                          for (const c of activePage.connectors) {
                            const oid = c.from.shape_id === shape.id ? c.to.shape_id : c.to.shape_id === shape.id ? c.from.shape_id : null;
                            if (oid == null || seen.has(oid)) continue;
                            seen.add(oid);
                            const o = activePage.shapes.find((x) => x.id === oid);
                            if (!o) continue;
                            if (isSwitchShape(o)) cSw += 1;
                            else if (isCameraShape(o)) cCam += 1;
                          }
                          const cx = shape.rect.x + shape.rect.w * 0.5;
                          const topY = shape.rect.y - 8;
                          const badge1 = isMain ? (lang === "fa" ? "★ سوئیچ مادر" : "★ MAIN SWITCH") : null;
                          const parts2: string[] = [];
                          if (parentSw) parts2.push(`↑ ${shapeDisplayLabel(parentSw)}`);
                          if (isSel || isMain) parts2.push(`🔀 ${cSw} · 📷 ${cCam}`);
                          const badge2 = parts2.join("  ");
                          const w1 = badge1 ? Math.max(76, badge1.length * 6.5 + 14) : 0;
                          const w2 = badge2 ? Math.max(76, badge2.length * 6.0 + 14) : 0;
                          return (
                            <g pointerEvents="none">
                              {badge1 && (
                                <g>
                                  <rect
                                    x={cx - w1 / 2}
                                    y={topY - (badge2 ? 32 : 16)}
                                    width={w1}
                                    height={15}
                                    rx={4}
                                    fill="rgba(120, 53, 15, 0.92)"
                                    stroke="#FBBF24"
                                    strokeWidth={1.1}
                                  />
                                  <text
                                    x={cx}
                                    y={topY - (badge2 ? 21.5 : 5.5)}
                                    textAnchor="middle"
                                    fontSize={9}
                                    fontWeight={700}
                                    fill="#FDE68A"
                                  >
                                    {badge1}
                                  </text>
                                </g>
                              )}
                              {badge2 && (
                                <g>
                                  <rect
                                    x={cx - w2 / 2}
                                    y={topY - 15}
                                    width={w2}
                                    height={14}
                                    rx={4}
                                    fill="rgba(15, 23, 42, 0.88)"
                                    stroke={isSel ? "#38BDF8" : "#64748B"}
                                    strokeWidth={0.9}
                                  />
                                  <text
                                    x={cx}
                                    y={topY - 5}
                                    textAnchor="middle"
                                    fontSize={8.5}
                                    fontWeight={600}
                                    fill="#7DD3FC"
                                  >
                                    {badge2}
                                  </text>
                                </g>
                              )}
                            </g>
                          );
                        })()}
                      </g>
                    );
                  })}

                  {singleSelectedShape && (
                    <g>
                      {(
                        [
                          ["nw", singleSelectedShape.rect.x, singleSelectedShape.rect.y],
                          ["n", singleSelectedShape.rect.x + singleSelectedShape.rect.w * 0.5, singleSelectedShape.rect.y],
                          ["ne", singleSelectedShape.rect.x + singleSelectedShape.rect.w, singleSelectedShape.rect.y],
                          ["e", singleSelectedShape.rect.x + singleSelectedShape.rect.w, singleSelectedShape.rect.y + singleSelectedShape.rect.h * 0.5],
                          ["se", singleSelectedShape.rect.x + singleSelectedShape.rect.w, singleSelectedShape.rect.y + singleSelectedShape.rect.h],
                          ["s", singleSelectedShape.rect.x + singleSelectedShape.rect.w * 0.5, singleSelectedShape.rect.y + singleSelectedShape.rect.h],
                          ["sw", singleSelectedShape.rect.x, singleSelectedShape.rect.y + singleSelectedShape.rect.h],
                          ["w", singleSelectedShape.rect.x, singleSelectedShape.rect.y + singleSelectedShape.rect.h * 0.5],
                        ] as [ResizeHandle, number, number][]
                      ).map(([hName, hx, hy]) => (
                        <rect
                          key={hName}
                          x={hx - 4}
                          y={hy - 4}
                          width={8}
                          height={8}
                          rx={2}
                          fill="#00E5E5"
                          stroke="#050609"
                          strokeWidth={1}
                          style={{ cursor: `${hName}-resize` }}
                          onPointerDown={(e) => handleResizePointerDown(e, singleSelectedShape, hName)}
                        />
                      ))}
                      {singleSelectedShape.fov?.enabled ? (() => {
                        const stDef = singleSelectedShape.stencil_id
                          ? stencilMap.get(singleSelectedShape.stencil_id)
                          : undefined;
                        const lens = getCameraLensOrigin(singleSelectedShape, stDef);
                        const rFov = Math.max(24, Math.min(500, singleSelectedShape.fov.range_meters * 12));
                        const hdRad =
                          ((singleSelectedShape.fov.heading_deg + (singleSelectedShape.rotation_deg || 0)) * Math.PI) /
                          180;
                        const aimX = lens.x + Math.cos(hdRad) * rFov;
                        const aimY = lens.y + Math.sin(hdRad) * rFov;
                        return (
                          <g>
                            <line
                              x1={lens.x}
                              y1={lens.y}
                              x2={aimX}
                              y2={aimY}
                              stroke="#00E5E5"
                              strokeWidth={1.3}
                              strokeDasharray="4 3"
                              pointerEvents="none"
                            />
                            <circle
                              cx={aimX}
                              cy={aimY}
                              r={6.5}
                              fill="#00E5E5"
                              stroke="#050609"
                              strokeWidth={1.4}
                              style={{ cursor: "grab" }}
                              onPointerDown={(e) => handleRotatePointerDown(e, singleSelectedShape)}
                            >
                              <title>
                                {lang === "fa"
                                  ? "چرخش جهت زاویه دید دوربین (Shift = ۱۵ درجه)"
                                  : "Rotate camera FOV angle (Shift = 15°)"}
                              </title>
                            </circle>
                          </g>
                        );
                      })() : (
                        <>
                          <line
                            x1={singleSelectedShape.rect.x + singleSelectedShape.rect.w * 0.5}
                            y1={singleSelectedShape.rect.y}
                            x2={singleSelectedShape.rect.x + singleSelectedShape.rect.w * 0.5}
                            y2={singleSelectedShape.rect.y - 20}
                            stroke="#8B5CF6"
                            strokeWidth={1.2}
                          />
                          <circle
                            cx={singleSelectedShape.rect.x + singleSelectedShape.rect.w * 0.5}
                            cy={singleSelectedShape.rect.y - 22}
                            r={5}
                            fill="#8B5CF6"
                            stroke="#F4F7FB"
                            strokeWidth={1}
                            style={{ cursor: "grab" }}
                            onPointerDown={(e) => handleRotatePointerDown(e, singleSelectedShape)}
                          />
                        </>
                      )}
                    </g>
                  )}

                  {rubberBand && (
                    <rect
                      x={rubberBand.x}
                      y={rubberBand.y}
                      width={rubberBand.w}
                      height={rubberBand.h}
                      fill="rgba(0,229,229,0.1)"
                      stroke="#00E5E5"
                      strokeDasharray="4 3"
                      strokeWidth={1}
                    />
                  )}

                  {/* Animated Packet Tracer-style Ping Packet */}
                  {packetAnim && (
                    <g pointerEvents="none">
                      <circle
                        cx={packetAnim.x}
                        cy={packetAnim.y}
                        r={10}
                        fill={packetAnim.ok ? "#22C55E" : "#EF4444"}
                        stroke="#FFFFFF"
                        strokeWidth={2}
                      />
                      <text
                        x={packetAnim.x}
                        y={packetAnim.y - 15}
                        textAnchor="middle"
                        fill={packetAnim.ok ? "#22C55E" : "#EF4444"}
                        stroke={themeMode === "dark" ? "#050609" : "#F4F7FB"}
                        strokeWidth={3}
                        style={{ paintOrder: "stroke" }}
                        fontSize={11}
                        fontWeight={600}
                      >
                        {packetAnim.label}
                      </text>
                    </g>
                  )}
                </g>
              </svg>

              {/* Network mode hover mini-info card */}
              {editorMode === "network" && hoveredDeviceId !== null && (() => {
                const hd = activePage.shapes.find((s) => s.id === hoveredDeviceId);
                if (!hd) return null;
                const poe = netReport?.poe_usage.find((u) => u.shape_id === hd.id);
                return (
                  <div className="net-hover-card">
                    <strong>{hd.text || `Device #${hd.id}`}</strong>
                    <span style={{ color: "var(--muted)" }}>
                      IP: <strong style={{ direction: "ltr" }}>{hd.meta.ip_address || "-"}</strong> • VLAN: {hd.meta.vlan || "-"}
                    </span>
                    <span style={{ color: "var(--muted)" }}>
                      {poe
                        ? `PoE: ${poe.used_watts}/${poe.budget_watts}W`
                        : hd.meta.power_watts
                        ? `Power: ${hd.meta.power_watts}W`
                        : "Passive"}
                      {" • "}
                      <span className={hd.meta.active ? "badge-up" : "badge-down"}>
                        {hd.meta.active ? "UP" : "OFFLINE"}
                      </span>
                    </span>
                  </div>
                );
              })()}

              {activePage.floor_plan && (
                <div className="floorplan-bar" onPointerDown={(e) => e.stopPropagation()}>
                  <span className="floorplan-badge">
                    📐 {activePage.floor_plan.name}
                    {activePage.floor_plan.entity_count
                      ? ` (${activePage.floor_plan.entity_count})`
                      : ""}
                  </span>
                  {activePage.floor_plan.format === "pdf" &&
                    (activePage.floor_plan.pdf_total_pages ?? 1) > 1 && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                        <button
                          className="btn btn-xs"
                          disabled={(activePage.floor_plan.pdf_page ?? 1) <= 1}
                          onClick={() => void switchPdfFloorPlanPage(-1)}
                          title={lang === "fa" ? "صفحه قبل PDF" : "Previous PDF page"}
                        >
                          ◀
                        </button>
                        <span style={{ fontSize: 11 }}>
                          {activePage.floor_plan.pdf_page ?? 1}/{activePage.floor_plan.pdf_total_pages}
                        </span>
                        <button
                          className="btn btn-xs"
                          disabled={
                            (activePage.floor_plan.pdf_page ?? 1) >=
                            (activePage.floor_plan.pdf_total_pages ?? 1)
                          }
                          onClick={() => void switchPdfFloorPlanPage(1)}
                          title={lang === "fa" ? "صفحه بعد PDF" : "Next PDF page"}
                        >
                          ▶
                        </button>
                      </span>
                    )}
                  <button
                    className={`btn btn-xs ${activePage.floor_plan.visible ? "active" : ""}`}
                    onClick={() => updateFloorPlan({ visible: !activePage.floor_plan!.visible })}
                    title={lang === "fa" ? "نمایش / مخفی" : "Show / Hide"}
                  >
                    {activePage.floor_plan.visible ? "👁" : "🚫"}
                  </button>
                  <button
                    className={`btn btn-xs ${activePage.floor_plan.locked ? "active" : ""}`}
                    onClick={() => updateFloorPlan({ locked: !activePage.floor_plan!.locked })}
                    title={lang === "fa" ? "قفل / آزاد برای جابه‌جایی" : "Lock / Unlock position"}
                  >
                    {activePage.floor_plan.locked ? "🔒" : "🔓"}
                  </button>
                  <label className="floorplan-slider" title={lang === "fa" ? "شفافیت نقشه" : "Opacity"}>
                    <span>{Math.round(activePage.floor_plan.opacity * 100)}%</span>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={Math.round(activePage.floor_plan.opacity * 100)}
                      onChange={(e) => updateFloorPlan({ opacity: Number(e.target.value) / 100 })}
                    />
                  </label>
                  <button
                    className="btn btn-xs"
                    onClick={() =>
                      updateFloorPlan({
                        width: activePage.floor_plan!.width * 1.15,
                        height: activePage.floor_plan!.height * 1.15,
                      })
                    }
                    title={lang === "fa" ? "بزرگ‌تر کردن مقیاس نقشه" : "Scale plan up +15%"}
                  >
                    +15%
                  </button>
                  <button
                    className="btn btn-xs"
                    onClick={() =>
                      updateFloorPlan({
                        width: Math.max(120, activePage.floor_plan!.width * 0.87),
                        height: Math.max(120, activePage.floor_plan!.height * 0.87),
                      })
                    }
                    title={lang === "fa" ? "کوچک‌تر کردن مقیاس نقشه" : "Scale plan down -13%"}
                  >
                    -13%
                  </button>
                  {themeMode === "dark" && (
                    <button
                      className={`btn btn-xs ${activePage.floor_plan.invert_in_dark ? "active" : ""}`}
                      onClick={() =>
                        updateFloorPlan({ invert_in_dark: !activePage.floor_plan!.invert_in_dark })
                      }
                      title={lang === "fa" ? "معکوس‌سازی رنگ خطوط در تم تاریک" : "Invert dark lines on dark canvas"}
                    >
                      ◐
                    </button>
                  )}
                  <button
                    className="btn btn-xs"
                    onClick={() => fitViewToFloorPlan(activePage.floor_plan!)}
                    title={lang === "fa" ? "تطبیق نما با نقشه" : "Fit view to floor plan"}
                  >
                    ⤢
                  </button>
                  <button
                    className="btn btn-xs"
                    onClick={removeFloorPlan}
                    title={lang === "fa" ? "حذف نقشه" : "Remove floor plan"}
                  >
                    ✕
                  </button>
                </div>
              )}

              <ZoomControls
                zoom={activePage.camera.zoom}
                lang={lang}
                persianDigits={persianDigits}
                hasSelection={selectedIds.size > 0}
                onZoomIn={handleZoomIn}
                onZoomOut={handleZoomOut}
                onSelectZoom={handleZoomTo}
                onFitView={handleFitView}
              />

            </main>

            {/* Right Inspector */}
            {showInspector && <aside className="inspector">
              {selectedConnector ? (
                <div className="prop-section">
                  <div className="prop-title">{lang === "fa" ? "ویژگی‌های کانکتور" : "Connector Properties"}</div>
                  <div
                    style={{
                      fontSize: 11,
                      direction: "ltr",
                      color: "var(--cyan)",
                      background: "var(--panel)",
                      padding: "6px 8px",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                      fontFamily: "Exo 2, monospace",
                    }}
                  >
                    {`${activePage.shapes.find((s) => s.id === selectedConnector.from.shape_id)?.text?.split("\n")[0] ?? `#${selectedConnector.from.shape_id}`} ${selectedConnector.from.port_id} → ${activePage.shapes.find((s) => s.id === selectedConnector.to.shape_id)?.text?.split("\n")[0] ?? `#${selectedConnector.to.shape_id}`} ${selectedConnector.to.port_id}`}
                  </div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "نوع مسیر" : "Routing"}</span>
                    <select
                      className="select"
                      value={selectedConnector.kind}
                      onChange={(e) => {
                        const kind = e.target.value as ConnectorKind;
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) => (c.id === selectedConnector.id ? { ...c, kind } : c)),
                        }));
                      }}
                    >
                      <option value="Orthogonal">{lang === "fa" ? "عمود (Orthogonal)" : "Orthogonal"}</option>
                      <option value="Straight">{lang === "fa" ? "مستقیم (Straight)" : "Straight"}</option>
                      <option value="Curved">{lang === "fa" ? "منحنی (Curved)" : "Curved"}</option>
                    </select>
                  </div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "نوع کابل / لینک" : "Cable Type"}</span>
                    <select
                      className="select"
                      value={selectedConnector.cable_type ?? "Auto"}
                      onChange={(e) => {
                        const nextType = e.target.value as CableType;
                        const resolved =
                          nextType === "Auto"
                            ? detectCableTypeLocal(
                                activePage,
                                selectedConnector.from.shape_id,
                                selectedConnector.from.port_id,
                                selectedConnector.to.shape_id,
                                selectedConnector.to.port_id,
                                stencilMap
                              )
                            : nextType;
                        const cStyle = cableVisualStyle(resolved);
                        const nextMedia = cableTypeToLinkMedia(resolved);
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) =>
                            c.id === selectedConnector.id
                              ? {
                                  ...c,
                                  cable_type: nextType,
                                  media: nextMedia,
                                  color: cStyle.color,
                                  width: cStyle.strokeWidth,
                                }
                              : c
                          ),
                        }));
                      }}
                    >
                      {CABLE_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {lang === "fa" ? opt.labelFa : opt.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>
                  {(!selectedConnector.cable_type || selectedConnector.cable_type === "Auto") && (() => {
                    const detected = resolveEffectiveCableType(selectedConnector, activePage, stencilMap);
                    const dStyle = cableVisualStyle(detected);
                    return (
                      <div
                        style={{
                          fontSize: 11,
                          padding: "4px 8px",
                          borderRadius: 6,
                          border: `1px solid ${rgbaToHex(dStyle.color)}`,
                          background: "var(--surface-alt)",
                          color: "var(--text)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>{lang === "fa" ? "تشخیص خودکار:" : "Auto-detected:"}</span>
                        <strong style={{ color: rgbaToHex(dStyle.color) }}>
                          {formatDisplayDigits(lang === "fa" ? dStyle.badgeFa : dStyle.badgeEn, persianDigits)}
                        </strong>
                      </div>
                    );
                  })()}
                  <div className="prop-row">
                    <span>{lang === "fa" ? "نمایش برچسب کابل" : "Cable Badge"}</span>
                    <input
                      type="checkbox"
                      checked={selectedConnector.show_cable_badge !== false}
                      onChange={(e) => {
                        const show_cable_badge = e.target.checked;
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) =>
                            c.id === selectedConnector.id ? { ...c, show_cable_badge } : c
                          ),
                        }));
                      }}
                    />
                  </div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "بستر (Media)" : "Media"}</span>
                    <select
                      className="select"
                      value={selectedConnector.media}
                      onChange={(e) => {
                        const media = e.target.value as LinkMedia;
                        const { color } = mediaStyle(media);
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) =>
                            c.id === selectedConnector.id ? { ...c, media, color } : c
                          ),
                        }));
                      }}
                    >
                      <option value="Utp">UTP</option>
                      <option value="Fiber">Fiber</option>
                      <option value="Wireless">Wireless</option>
                      <option value="Vpn">VPN</option>
                      <option value="Serial">Serial</option>
                      <option value="Power">Power</option>
                    </select>
                  </div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "عنوان" : "Label"}</span>
                    <input
                      className="input"
                      value={selectedConnector.label}
                      onChange={(e) => {
                        const label = e.target.value;
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) => (c.id === selectedConnector.id ? { ...c, label } : c)),
                        }));
                      }}
                    />
                  </div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "سرعت" : "Speed"}</span>
                    <input
                      className="input ltr"
                      value={selectedConnector.speed_label}
                      onChange={(e) => {
                        const speed_label = e.target.value;
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) =>
                            c.id === selectedConnector.id ? { ...c, speed_label } : c
                          ),
                        }));
                      }}
                    />
                  </div>
                  <div className="prop-row">
                    <span>VLAN</span>
                    <input
                      className="input ltr"
                      value={selectedConnector.vlan}
                      onChange={(e) => {
                        const vlan = e.target.value;
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) => (c.id === selectedConnector.id ? { ...c, vlan } : c)),
                        }));
                      }}
                    />
                  </div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "طول (متر)" : "Length (m)"}</span>
                    <input
                      className="input ltr"
                      type="number"
                      value={selectedConnector.length_meters ?? ""}
                      onChange={(e) => {
                        const val = e.target.value ? Number(e.target.value) : null;
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) =>
                            c.id === selectedConnector.id ? { ...c, length_meters: val } : c
                          ),
                        }));
                      }}
                    />
                  </div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "رنگ" : "Color"}</span>
                    <input
                      type="color"
                      value={rgbaToHex(selectedConnector.color)}
                      onChange={(e) => {
                        const color = hexToRgba(e.target.value);
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) => (c.id === selectedConnector.id ? { ...c, color } : c)),
                        }));
                      }}
                    />
                  </div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "ضخامت" : "Width"}</span>
                    <input
                      className="input ltr"
                      type="number"
                      min={1}
                      max={10}
                      step={0.5}
                      value={selectedConnector.width}
                      onChange={(e) => {
                        const width = Math.max(1, Number(e.target.value) || 2);
                        mutateActivePage((p) => ({
                          ...p,
                          connectors: p.connectors.map((c) => (c.id === selectedConnector.id ? { ...c, width } : c)),
                        }));
                      }}
                    />
                  </div>
                  {editorMode === "network" && (
                    <>
                      <div className="prop-row">
                        <span>{lang === "fa" ? "وضعیت لینک" : "Link State"}</span>
                        <button
                          className={`btn ${selectedConnector.enabled === false ? "danger" : "active"}`}
                          onClick={() =>
                            mutateActivePage((p) => ({
                              ...p,
                              connectors: p.connectors.map((c) =>
                                c.id === selectedConnector.id ? { ...c, enabled: c.enabled === false } : c
                              ),
                            }))
                          }
                        >
                          {selectedConnector.enabled === false
                            ? lang === "fa"
                              ? "قطع (وصل مجدد)"
                              : "Cut (Restore)"
                            : lang === "fa"
                            ? "متصل (قطع لینک)"
                            : "Connected (Cut)"}
                        </button>
                      </div>
                      {linkEvalMap.get(selectedConnector.id)?.reason && (
                        <div className="error-banner" style={{ borderRadius: 6 }}>
                          {linkEvalMap.get(selectedConnector.id)?.reason}
                        </div>
                      )}
                    </>
                  )}
                  <div className="prop-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 6, marginTop: 4 }}>
                    <span style={{ fontSize: 11, color: "var(--muted)" }}>
                      {selectedConnector.manual_points && selectedConnector.manual_points.length > 0
                        ? lang === "fa"
                          ? `مسیر کابل: دستی / ویرایش‌شده (${selectedConnector.manual_points.length} نقطه شکست — روی بوم بکشید یا دابل‌کلیک کنید)`
                          : `Route: Custom (${selectedConnector.manual_points.length} bend points — drag handles or double-click to remove)`
                        : lang === "fa"
                        ? "مسیر کابل: خودکار (نقطه‌های نارنجی یا + را روی بوم بکشید تا دستی ویرایش شود)"
                        : "Route: Automatic (drag orange bend handles or click + on canvas to customize)"}
                    </span>
                    {selectedConnector.manual_points && selectedConnector.manual_points.length > 0 && (
                      <button
                        className="btn"
                        onClick={() => {
                          mutateActivePage((p) => ({
                            ...p,
                            connectors: p.connectors.map((c) =>
                              c.id === selectedConnector.id ? { ...c, manual_points: [] } : c
                            ),
                          }));
                          setStatusMsg(
                            lang === "fa"
                              ? "مسیر کابل به حالت مسیریابی خودکار بازگشت."
                              : "Cable route reset to automatic routing."
                          );
                        }}
                      >
                        {lang === "fa" ? "↺ بازگشت به مسیر خودکار" : "↺ Reset to Auto Route"}
                      </button>
                    )}
                  </div>
                  <button className="btn danger" onClick={handleDeleteSelection}>
                    {lang === "fa" ? "حذف کانکتور" : "Delete Connector"}
                  </button>
                </div>
              ) : singleSelectedShape ? (
                <>
                  <div className="prop-section">
                    <div className="prop-title">{lang === "fa" ? "ویژگی‌های شکل" : "Shape Properties"}</div>
                    <div className="prop-row">
                      <span>{lang === "fa" ? "متن" : "Text"}</span>
                      <input
                        className="input"
                        value={singleSelectedShape.text}
                        onChange={(e) => {
                          const text = e.target.value;
                          mutateActivePage((p) => ({
                            ...p,
                            shapes: p.shapes.map((s) =>
                              s.id === singleSelectedShape.id
                                ? { ...s, text, meta: { ...s.meta, display_name: text } }
                                : s
                            ),
                          }));
                        }}
                      />
                    </div>
                    <div className="prop-row">
                      <span>{lang === "fa" ? "رنگ خط" : "Stroke"}</span>
                      <input
                        type="color"
                        value={rgbaToHex(singleSelectedShape.style.stroke)}
                        onChange={(e) => {
                          const stroke = hexToRgba(e.target.value);
                          mutateActivePage((p) => ({
                            ...p,
                            shapes: p.shapes.map((s) =>
                              s.id === singleSelectedShape.id ? { ...s, style: { ...s.style, stroke } } : s
                            ),
                          }));
                        }}
                      />
                    </div>
                    {isSwitchShape(singleSelectedShape) && (() => {
                      const otherSwitches = activePage.shapes
                        .filter((s) => isSwitchShape(s) && s.id !== singleSelectedShape.id)
                        .sort((a, b) => Number(Boolean(b.meta?.is_main_switch)) - Number(Boolean(a.meta?.is_main_switch)));
                      const connectedSwitches: { shape: Shape; cableType: string; lengthM: number | null }[] = [];
                      const connectedCameras: { shape: Shape; cableType: string; lengthM: number | null }[] = [];
                      const connectedOthers: { shape: Shape; cableType: string; lengthM: number | null }[] = [];
                      const seen = new Set<number>();
                      for (const conn of activePage.connectors) {
                        const otherId =
                          conn.from.shape_id === singleSelectedShape.id
                            ? conn.to.shape_id
                            : conn.to.shape_id === singleSelectedShape.id
                              ? conn.from.shape_id
                              : null;
                        if (otherId == null || seen.has(otherId)) continue;
                        const other = activePage.shapes.find((x) => x.id === otherId);
                        if (!other) continue;
                        seen.add(otherId);
                        const item = {
                          shape: other,
                          cableType: String(conn.cable_type || conn.media || "Cat6"),
                          lengthM: conn.length_meters ?? null,
                        };
                        if (isSwitchShape(other)) connectedSwitches.push(item);
                        else if (isCameraShape(other)) connectedCameras.push(item);
                        else connectedOthers.push(item);
                      }
                      const childSwitches = activePage.shapes.filter(
                        (s) => isSwitchShape(s) && s.id !== singleSelectedShape.id && s.meta?.parent_switch_id === singleSelectedShape.id,
                      );
                      return (
                        <div
                          className="prop-section"
                          style={{
                            marginTop: 8,
                            padding: 8,
                            borderRadius: 8,
                            border: singleSelectedShape.meta?.is_main_switch ? "1px solid #F59E0B" : "1px solid var(--border)",
                            background: "var(--panel-alt, rgba(15,23,42,0.35))",
                          }}
                        >
                          <div className="prop-title" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            <span>🔀 {lang === "fa" ? "اتصالات سوئیچ و سوئیچ مادر" : "Switch Topology & Main Switch"}</span>
                            {singleSelectedShape.meta?.is_main_switch && (
                              <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 99, background: "rgba(245,158,11,0.2)", color: "#FBBF24", border: "1px solid rgba(245,158,11,0.45)" }}>
                                ★ {lang === "fa" ? "مادر" : "MAIN"}
                              </span>
                            )}
                          </div>

                          <div className="prop-row">
                            <span>{lang === "fa" ? "سوئیچ مادر / اصلی" : "Main / Core Switch"}</span>
                            <input
                              type="checkbox"
                              checked={Boolean(singleSelectedShape.meta?.is_main_switch)}
                              onChange={(e) => {
                                const isMain = e.target.checked;
                                mutateActivePage((p) => ({
                                  ...p,
                                  shapes: p.shapes.map((s) =>
                                    s.id === singleSelectedShape.id
                                      ? {
                                          ...s,
                                          meta: {
                                            ...s.meta,
                                            is_main_switch: isMain,
                                            parent_switch_id: isMain ? null : (s.meta?.parent_switch_id ?? null),
                                          },
                                        }
                                      : s
                                  ),
                                }));
                              }}
                            />
                          </div>

                          <div className="prop-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}>
                            <span style={{ fontSize: 11, color: "var(--muted)" }}>
                              {lang === "fa" ? "سوئیچ مادر / بالادستی:" : "Parent / Main Switch:"}
                            </span>
                            <select
                              className="select"
                              value={singleSelectedShape.meta?.parent_switch_id ?? ""}
                              onChange={(e) => {
                                const parentId = e.target.value ? Number(e.target.value) : null;
                                mutateActivePage((p) => ({
                                  ...p,
                                  shapes: p.shapes.map((s) =>
                                    s.id === singleSelectedShape.id
                                      ? { ...s, meta: { ...s.meta, parent_switch_id: parentId } }
                                      : s
                                  ),
                                }));
                              }}
                            >
                              <option value="">{lang === "fa" ? "— بدون سوئیچ مادر (مستقل) —" : "— None (Standalone) —"}</option>
                              {otherSwitches.map((sw) => (
                                <option key={sw.id} value={sw.id}>
                                  {sw.meta?.is_main_switch ? "★ " : ""}
                                  {shapeDisplayLabel(sw)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6, fontSize: 11 }}>
                            <div style={{ fontWeight: 600, color: "var(--muted)" }}>
                              🔀 {lang === "fa" ? `سوئیچ‌های متصل (${connectedSwitches.length})` : `Connected Switches (${connectedSwitches.length})`}
                            </div>
                            {connectedSwitches.length === 0 ? (
                              <div style={{ fontSize: 10.5, color: "var(--muted)", opacity: 0.8 }}>
                                {lang === "fa" ? "هیچ سوئیچی متصل نیست" : "No connected switches"}
                              </div>
                            ) : (
                              connectedSwitches.map(({ shape: o, cableType, lengthM }) => (
                                <button
                                  key={o.id}
                                  type="button"
                                  className="btn"
                                  style={{ justifyContent: "space-between", fontSize: 10.5, padding: "3px 6px", textAlign: "start" }}
                                  onClick={() => {
                                    setSelectedConnId(null);
                                    setSelectedIds(new Set([o.id]));
                                  }}
                                >
                                  <span>
                                    {o.meta?.is_main_switch ? "★ " : ""}
                                    {shapeDisplayLabel(o)}
                                    {singleSelectedShape.meta?.parent_switch_id === o.id ? (lang === "fa" ? " (مادر)" : " (Parent)") : ""}
                                  </span>
                                  <span style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
                                    {cableType}{lengthM != null ? ` · ${lengthM.toFixed(1)}m` : ""}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>

                          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6, fontSize: 11 }}>
                            <div style={{ fontWeight: 600, color: "var(--muted)" }}>
                              📷 {lang === "fa" ? `دوربین‌های متصل (${connectedCameras.length})` : `Connected Cameras (${connectedCameras.length})`}
                            </div>
                            {connectedCameras.length === 0 ? (
                              <div style={{ fontSize: 10.5, color: "var(--muted)", opacity: 0.8 }}>
                                {lang === "fa" ? "هیچ دوربینی متصل نیست" : "No connected cameras"}
                              </div>
                            ) : (
                              <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: 140, overflowY: "auto" }}>
                                {connectedCameras.map(({ shape: cam, cableType, lengthM }) => (
                                  <button
                                    key={cam.id}
                                    type="button"
                                    className="btn"
                                    style={{ justifyContent: "space-between", fontSize: 10.5, padding: "3px 6px", textAlign: "start" }}
                                    onClick={() => {
                                      setSelectedConnId(null);
                                      setSelectedIds(new Set([cam.id]));
                                    }}
                                  >
                                    <span>{shapeDisplayLabel(cam)}</span>
                                    <span style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
                                      {cableType}{lengthM != null ? ` · ${lengthM.toFixed(1)}m` : ""}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {childSwitches.length > 0 && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6, fontSize: 11 }}>
                              <div style={{ fontWeight: 600, color: "var(--muted)" }}>
                                ↓ {lang === "fa" ? `سوئیچ‌های زیرمجموعه (${childSwitches.length})` : `Child Switches (${childSwitches.length})`}
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                {childSwitches.map((ch) => (
                                  <button
                                    key={ch.id}
                                    type="button"
                                    className="btn"
                                    style={{ fontSize: 10.5, padding: "2px 6px" }}
                                    onClick={() => {
                                      setSelectedConnId(null);
                                      setSelectedIds(new Set([ch.id]));
                                    }}
                                  >
                                    {shapeDisplayLabel(ch)}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {connectedOthers.length > 0 && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6, fontSize: 11 }}>
                              <div style={{ fontWeight: 600, color: "var(--muted)" }}>
                                🖥 {lang === "fa" ? `سایر تجهیزات متصل (${connectedOthers.length})` : `Other Connected Devices (${connectedOthers.length})`}
                              </div>
                              {connectedOthers.map(({ shape: dev, cableType, lengthM }) => (
                                <button
                                  key={dev.id}
                                  type="button"
                                  className="btn"
                                  style={{ justifyContent: "space-between", fontSize: 10.5, padding: "3px 6px", textAlign: "start" }}
                                  onClick={() => {
                                    setSelectedConnId(null);
                                    setSelectedIds(new Set([dev.id]));
                                  }}
                                >
                                  <span>{shapeDisplayLabel(dev)}</span>
                                  <span style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
                                    {cableType}{lengthM != null ? ` · ${lengthM.toFixed(1)}m` : ""}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    {singleSelectedShape.fov ? (
                      <>
                        <div className="prop-row">
                          <span>{lang === "fa" ? "نمایش دید" : "Show FOV"}</span>
                          <input
                            type="checkbox"
                            checked={singleSelectedShape.fov.enabled}
                            onChange={(e) => {
                              const enabled = e.target.checked;
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id && s.fov
                                    ? { ...s, fov: { ...s.fov, enabled } }
                                    : s
                                ),
                              }));
                            }}
                          />
                        </div>
                        <div className="prop-row">
                          <span>{lang === "fa" ? "جهت دید °" : "FOV Dir °"}</span>
                          <input
                            className="input ltr"
                            type="number"
                            value={Math.round(((singleSelectedShape.fov.heading_deg % 360) + 360) % 360)}
                            onChange={(e) => {
                              const deg = (((Number(e.target.value) || 0) % 360) + 360) % 360;
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id && s.fov
                                    ? { ...s, rotation_deg: 0, fov: { ...s.fov, heading_deg: deg } }
                                    : s
                                ),
                              }));
                            }}
                          />
                        </div>
                        <div className="prop-row">
                          <span>{lang === "fa" ? "زاویه دید °" : "FOV Angle °"}</span>
                          <input
                            className="input ltr"
                            type="number"
                            min={15}
                            max={360}
                            value={Math.round(singleSelectedShape.fov.angle_deg)}
                            onChange={(e) => {
                              const angle_deg = Math.max(15, Math.min(360, Number(e.target.value) || 90));
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id && s.fov
                                    ? { ...s, fov: { ...s.fov, angle_deg } }
                                    : s
                                ),
                              }));
                            }}
                          />
                        </div>
                        <div className="prop-row">
                          <span>{lang === "fa" ? "برد دید (متر)" : "FOV Range (m)"}</span>
                          <input
                            className="input ltr"
                            type="number"
                            min={2}
                            max={42}
                            value={Math.round(singleSelectedShape.fov.range_meters)}
                            onChange={(e) => {
                              const range_meters = Math.max(2, Math.min(42, Number(e.target.value) || 15));
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id && s.fov
                                    ? { ...s, fov: { ...s.fov, range_meters } }
                                    : s
                                ),
                              }));
                            }}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="prop-row">
                        <span>{lang === "fa" ? "چرخش °" : "Rotate °"}</span>
                        <input
                          className="input ltr"
                          type="number"
                          value={Math.round(singleSelectedShape.rotation_deg)}
                          onChange={(e) => {
                            const deg = Number(e.target.value) || 0;
                            mutateActivePage((p) => ({
                              ...p,
                              shapes: p.shapes.map((s) =>
                                s.id === singleSelectedShape.id ? { ...s, rotation_deg: deg } : s
                              ),
                            }));
                          }}
                        />
                      </div>
                    )}
                    <div className="prop-row">
                      <span>{lang === "fa" ? "لایه" : "Layer"}</span>
                      <select
                        className="select"
                        value={singleSelectedShape.layer_id}
                        onChange={(e) => {
                          const layer_id = Number(e.target.value);
                          mutateActivePage((p) => ({
                            ...p,
                            shapes: p.shapes.map((s) =>
                              s.id === singleSelectedShape.id ? { ...s, layer_id } : s
                            ),
                          }));
                        }}
                      >
                        {activePage.layers.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="prop-section">
                    <div className="prop-title">{lang === "fa" ? "اطلاعات فنی (BOM)" : "Equipment Metadata"}</div>
                    <div className="prop-row">
                      <span>IP</span>
                      <input
                        className="input ltr"
                        value={singleSelectedShape.meta.ip_address}
                        onChange={(e) => {
                          const ip_address = e.target.value;
                          mutateActivePage((p) => ({
                            ...p,
                            shapes: p.shapes.map((s) =>
                              s.id === singleSelectedShape.id ? { ...s, meta: { ...s.meta, ip_address } } : s
                            ),
                          }));
                        }}
                      />
                    </div>
                    <div className="prop-row">
                      <span>MAC</span>
                      <input
                        className="input ltr"
                        value={singleSelectedShape.meta.mac_address}
                        onChange={(e) => {
                          const mac_address = e.target.value;
                          mutateActivePage((p) => ({
                            ...p,
                            shapes: p.shapes.map((s) =>
                              s.id === singleSelectedShape.id ? { ...s, meta: { ...s.meta, mac_address } } : s
                            ),
                          }));
                        }}
                      />
                    </div>
                    <div className="prop-row">
                      <span>Model</span>
                      <input
                        className="input ltr"
                        value={singleSelectedShape.meta.model}
                        onChange={(e) => {
                          const model = e.target.value;
                          mutateActivePage((p) => ({
                            ...p,
                            shapes: p.shapes.map((s) =>
                              s.id === singleSelectedShape.id ? { ...s, meta: { ...s.meta, model } } : s
                            ),
                          }));
                        }}
                      />
                    </div>
                    <div className="prop-row">
                      <span>VLAN</span>
                      <input
                        className="input ltr"
                        value={singleSelectedShape.meta.vlan}
                        onChange={(e) => {
                          const vlan = e.target.value;
                          mutateActivePage((p) => ({
                            ...p,
                            shapes: p.shapes.map((s) =>
                              s.id === singleSelectedShape.id ? { ...s, meta: { ...s.meta, vlan } } : s
                            ),
                          }));
                        }}
                      />
                    </div>
                    <div className="prop-row">
                      <span>Watts</span>
                      <input
                        className="input ltr"
                        type="number"
                        value={singleSelectedShape.meta.power_watts ?? ""}
                        onChange={(e) => {
                          const power_watts = e.target.value ? Number(e.target.value) : null;
                          mutateActivePage((p) => ({
                            ...p,
                            shapes: p.shapes.map((s) =>
                              s.id === singleSelectedShape.id ? { ...s, meta: { ...s.meta, power_watts } } : s
                            ),
                          }));
                        }}
                      />
                    </div>
                    {editorMode === "network" && (
                      <>
                        <div className="prop-row">
                          <span>{lang === "fa" ? "نقش دستگاه" : "Role"}</span>
                          <select
                            className="select"
                            value={singleSelectedShape.meta.device_role ?? ""}
                            onChange={(e) => {
                              const role = (e.target.value || null) as DeviceRole | null;
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id
                                    ? { ...s, meta: { ...s.meta, device_role: role } }
                                    : s
                                ),
                              }));
                            }}
                          >
                            <option value="">Auto</option>
                            <option value="Router">Router</option>
                            <option value="Firewall">Firewall</option>
                            <option value="SwitchL2">L2 Switch</option>
                            <option value="SwitchL3">L3 Switch</option>
                            <option value="PoeSwitch">PoE Switch</option>
                            <option value="Camera">Camera</option>
                            <option value="NvrServer">NVR / Server</option>
                            <option value="AccessPoint">Access Point</option>
                            <option value="PcEndpoint">PC / Endpoint</option>
                          </select>
                        </div>
                        <div className="prop-row">
                          <span>{lang === "fa" ? "برق دستگاه" : "Power"}</span>
                          <button
                            className={`btn ${singleSelectedShape.meta.active ? "active" : "danger"}`}
                            onClick={() =>
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id
                                    ? { ...s, meta: { ...s.meta, active: !s.meta.active } }
                                    : s
                                ),
                              }))
                            }
                          >
                            {singleSelectedShape.meta.active
                              ? lang === "fa"
                                ? "روشن (خاموش کن)"
                                : "Online (Power Off)"
                              : lang === "fa"
                              ? "خاموش (روشن کن)"
                              : "Offline (Power On)"}
                          </button>
                        </div>
                        <div className="prop-row">
                          <span>Subnet</span>
                          <input
                            className="input ltr"
                            placeholder="255.255.255.0"
                            value={singleSelectedShape.meta.subnet_mask ?? ""}
                            onChange={(e) => {
                              const subnet_mask = e.target.value;
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id ? { ...s, meta: { ...s.meta, subnet_mask } } : s
                                ),
                              }));
                            }}
                          />
                        </div>
                        <div className="prop-row">
                          <span>Gateway</span>
                          <input
                            className="input ltr"
                            placeholder="192.168.20.1"
                            value={singleSelectedShape.meta.gateway ?? ""}
                            onChange={(e) => {
                              const gateway = e.target.value;
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id ? { ...s, meta: { ...s.meta, gateway } } : s
                                ),
                              }));
                            }}
                          />
                        </div>
                        <div className="prop-row">
                          <span>PoE Budget</span>
                          <input
                            className="input ltr"
                            type="number"
                            placeholder="W"
                            value={singleSelectedShape.meta.poe_budget_watts ?? ""}
                            onChange={(e) => {
                              const poe_budget_watts = e.target.value ? Number(e.target.value) : null;
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id
                                    ? { ...s, meta: { ...s.meta, poe_budget_watts } }
                                    : s
                                ),
                              }));
                            }}
                          />
                        </div>
                        <div className="prop-row">
                          <span>STP</span>
                          <button
                            className={`btn ${singleSelectedShape.meta.stp_enabled ? "active" : ""}`}
                            onClick={() =>
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id
                                    ? { ...s, meta: { ...s.meta, stp_enabled: !s.meta.stp_enabled } }
                                    : s
                                ),
                              }))
                            }
                          >
                            {singleSelectedShape.meta.stp_enabled ? "STP On" : "STP Off"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {isWirelessCapableShape(
                    singleSelectedShape,
                    singleSelectedShape.stencil_id
                      ? stencilMap.get(singleSelectedShape.stencil_id)
                      : undefined
                  ) && (
                    <div className="prop-section">
                      <div className="prop-title">
                        {lang === "fa" ? "تنظیمات وایرلس (Wi-Fi / RF)" : "Wireless Settings"}
                      </div>
                      <div className="prop-row">
                        <span>{lang === "fa" ? "نام شبکه (SSID)" : "SSID"}</span>
                        <input
                          className="input ltr"
                          placeholder="Corp-WiFi"
                          value={singleSelectedShape.meta.ssid ?? ""}
                          onChange={(e) => {
                            const ssid = e.target.value;
                            mutateActivePage((p) => ({
                              ...p,
                              shapes: p.shapes.map((s) =>
                                s.id === singleSelectedShape.id
                                  ? { ...s, meta: { ...s.meta, ssid } }
                                  : s
                              ),
                            }));
                          }}
                        />
                      </div>
                      <div className="prop-row">
                        <span>{lang === "fa" ? "باند فرکانسی" : "Band"}</span>
                        <select
                          className="select ltr"
                          value={singleSelectedShape.meta.wireless_band ?? ""}
                          onChange={(e) => {
                            const wireless_band = e.target.value;
                            mutateActivePage((p) => ({
                              ...p,
                              shapes: p.shapes.map((s) =>
                                s.id === singleSelectedShape.id
                                  ? { ...s, meta: { ...s.meta, wireless_band } }
                                  : s
                              ),
                            }));
                          }}
                        >
                          <option value="">{lang === "fa" ? "خودکار" : "Auto"}</option>
                          {WIRELESS_BANDS.map((band) => (
                            <option key={band} value={band}>
                              {band}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="prop-row">
                        <span>{lang === "fa" ? "کانال" : "Channel"}</span>
                        <input
                          className="input ltr"
                          placeholder={lang === "fa" ? "خودکار / 36" : "Auto / 36"}
                          value={singleSelectedShape.meta.wireless_channel ?? ""}
                          onChange={(e) => {
                            const wireless_channel = e.target.value;
                            mutateActivePage((p) => ({
                              ...p,
                              shapes: p.shapes.map((s) =>
                                s.id === singleSelectedShape.id
                                  ? { ...s, meta: { ...s.meta, wireless_channel } }
                                  : s
                              ),
                            }));
                          }}
                        />
                      </div>
                      <div className="prop-row">
                        <span>{lang === "fa" ? "امنیت" : "Security"}</span>
                        <select
                          className="select ltr"
                          value={singleSelectedShape.meta.wireless_security ?? ""}
                          onChange={(e) => {
                            const wireless_security = e.target.value;
                            mutateActivePage((p) => ({
                              ...p,
                              shapes: p.shapes.map((s) =>
                                s.id === singleSelectedShape.id
                                  ? { ...s, meta: { ...s.meta, wireless_security } }
                                  : s
                              ),
                            }));
                          }}
                        >
                          <option value="">{lang === "fa" ? "خودکار" : "Auto"}</option>
                          {WIRELESS_SECURITIES.map((sec) => (
                            <option key={sec} value={sec}>
                              {sec}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="prop-row">
                        <span>{lang === "fa" ? "حلقه پوشش" : "Coverage Ring"}</span>
                        <button
                          className={`btn ${singleSelectedShape.meta.show_coverage ? "active" : ""}`}
                          onClick={() =>
                            mutateActivePage((p) => ({
                              ...p,
                              shapes: p.shapes.map((s) =>
                                s.id === singleSelectedShape.id
                                  ? {
                                      ...s,
                                      meta: {
                                        ...s.meta,
                                        show_coverage: !s.meta.show_coverage,
                                        coverage_radius_meters: s.meta.coverage_radius_meters ?? 20,
                                      },
                                    }
                                  : s
                              ),
                            }))
                          }
                        >
                          {singleSelectedShape.meta.show_coverage
                            ? lang === "fa"
                              ? "روشن"
                              : "On"
                            : lang === "fa"
                            ? "خاموش"
                            : "Off"}
                        </button>
                      </div>
                      {singleSelectedShape.meta.show_coverage && (
                        <div className="prop-row">
                          <span>{lang === "fa" ? "شعاع پوشش (متر)" : "Radius (m)"}</span>
                          <input
                            className="input ltr"
                            type="number"
                            min={5}
                            max={60}
                            value={singleSelectedShape.meta.coverage_radius_meters ?? 20}
                            onChange={(e) => {
                              const radius = Math.max(5, Math.min(60, Number(e.target.value) || 20));
                              mutateActivePage((p) => ({
                                ...p,
                                shapes: p.shapes.map((s) =>
                                  s.id === singleSelectedShape.id
                                    ? { ...s, meta: { ...s.meta, coverage_radius_meters: radius } }
                                    : s
                                ),
                              }));
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="prop-section">
                    <button className="btn danger" onClick={handleDeleteSelection}>
                      {lang === "fa" ? "حذف شکل" : "Delete Shape"}
                    </button>
                  </div>
                </>
              ) : (
                <div className="prop-section">
                  <div className="prop-title">{lang === "fa" ? "سند" : "Document"}</div>
                  <div className="prop-row">
                    <span>{lang === "fa" ? "عنوان" : "Title"}</span>
                    <input
                      className="input"
                      value={doc.title}
                      onChange={(e) => mutateDoc((p) => ({ ...p, title: e.target.value }))}
                    />
                  </div>
                  <div style={{ color: "var(--muted)", fontSize: 11 }}>
                    {formatDisplayDigits(
                      `${activePage.shapes.length} shapes • ${activePage.connectors.length} links • ${stencils.length} stencils`,
                      persianDigits
                    )}
                  </div>
                </div>
              )}
            </aside>}
          </div>

          {/* Network Mode Bottom Panel (Validate Issues / Ping Trace / Cameras -> NVR Table) */}
          {editorMode === "network" && netPanelTab && (
            <section className="net-panel">
              <div className="net-panel-header">
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    className={`btn ${netPanelTab === "issues" ? "active" : ""}`}
                    onClick={() => setNetPanelTab("issues")}
                  >
                    {lang === "fa" ? "مشکلات شبکه" : "Issues"} ({netReport?.issues.length ?? 0})
                  </button>
                  <button
                    className={`btn ${netPanelTab === "ping" ? "active" : ""}`}
                    onClick={() => setNetPanelTab("ping")}
                  >
                    {lang === "fa" ? "نتیجه پینگ" : "Ping Result"}
                  </button>
                  <button
                    className={`btn ${netPanelTab === "cameras" ? "active" : ""}`}
                    onClick={() => setNetPanelTab("cameras")}
                  >
                    {lang === "fa" ? "دوربین‌ها → NVR" : "Cameras → NVR"}
                  </button>
                </div>
                <button className="win-btn" onClick={() => setNetPanelTab(null)}>
                  ✕
                </button>
              </div>

              <div className="net-panel-body">
                {netPanelTab === "issues" &&
                  (netReport && netReport.issues.length > 0 ? (
                    netReport.issues.map((iss) => (
                      <button key={iss.id} className="issue-row" onClick={() => focusIssue(iss)}>
                        <span>
                          <span className={iss.severity === "error" ? "badge-down" : "badge-warn"}>
                            [{iss.code}]
                          </span>{" "}
                          {iss.message}
                        </span>
                        <span style={{ color: "var(--muted)", fontSize: 11 }}>
                          {lang === "fa" ? "نمایش روی نقشه →" : "Focus →"}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="badge-up" style={{ padding: 8 }}>
                      {lang === "fa" ? "✓ هیچ خطایی در شبکه پیدا نشد." : "✓ No network issues found."}
                    </div>
                  ))}

                {netPanelTab === "ping" &&
                  (pingResult ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div className={pingResult.success ? "badge-up" : "badge-down"}>
                        {pingResult.success ? "✓ PASS" : "✕ FAIL"} — {pingResult.reason} (Loss:{" "}
                        {pingResult.packet_loss_pct}%)
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                        {pingResult.hops.map((h, idx) => (
                          <span key={idx} className="page-tab">
                            <span className={h.ok ? "badge-up" : "badge-down"}>{h.ok ? "●" : "✕"}</span>
                            {h.device_name} {h.ip ? `(${h.ip})` : ""}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div style={{ color: "var(--muted)", padding: 6 }}>
                      {lang === "fa"
                        ? "روی دکمه «پینگ / تست مسیر» بزنید و سپس دستگاه مبدأ و مقصد را کلیک کنید."
                        : "Click 'Ping / Test', then pick a source and destination device."}
                    </div>
                  ))}

                {netPanelTab === "cameras" &&
                  (camTestRows && camTestRows.length > 0 ? (
                    <table className="bom-table">
                      <thead>
                        <tr>
                          <th>{lang === "fa" ? "دوربین" : "Camera"}</th>
                          <th>IP</th>
                          <th>NVR</th>
                          <th>{lang === "fa" ? "وضعیت" : "Status"}</th>
                          <th>{lang === "fa" ? "توضیح" : "Reason"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {camTestRows.map((row) => (
                          <tr key={row.camera_id}>
                            <td>{row.camera_name}</td>
                            <td style={{ direction: "ltr" }}>{row.camera_ip || "-"}</td>
                            <td>{row.nvr_name}</td>
                            <td className={row.passed ? "badge-up" : "badge-down"}>
                              {row.passed ? `PASS (${row.rtt_ms ?? 2}ms)` : "FAIL"}
                            </td>
                            <td>{row.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div style={{ color: "var(--muted)", padding: 6 }}>
                      {lang === "fa" ? "دوربینی روی صفحه یافت نشد." : "No cameras found on this page."}
                    </div>
                  ))}
              </div>
            </section>
          )}

          {/* Statusbar */}
          <footer className="statusbar">
            <div className="page-tabs">
              {doc.pages.map((p, i) => (
                <div
                  key={p.id}
                  className={`page-tab ${i === doc.active_page_index ? "active" : ""}`}
                  onClick={() => {
                    mutateDoc((prev) => ({ ...prev, active_page_index: i }), false);
                    setSelectedIds(new Set());
                    setSelectedConnId(null);
                  }}
                  onDoubleClick={() => renamePage(i)}
                >
                  <span>{p.name}</span>
                  {i > 0 && (
                    <span title="Move Left" onClick={(e) => { e.stopPropagation(); movePage(i, -1); }}>
                      ‹
                    </span>
                  )}
                  {i < doc.pages.length - 1 && (
                    <span title="Move Right" onClick={(e) => { e.stopPropagation(); movePage(i, 1); }}>
                      ›
                    </span>
                  )}
                  {doc.pages.length > 1 && (
                    <span title="Delete Page" onClick={(e) => { e.stopPropagation(); deletePage(i); }}>
                      ×
                    </span>
                  )}
                </div>
              ))}
              <button className="page-tab" onClick={addPage}>
                +
              </button>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ color: "var(--muted)", fontSize: 11 }}>
                {formatDisplayDigits(
                  lang === "fa"
                    ? `${activePage.shapes.length} شکل • ${activePage.connectors.length} اتصال`
                    : `${activePage.shapes.length} shapes • ${activePage.connectors.length} links`,
                  persianDigits
                )}
              </span>
              <button
                type="button"
                className="statusbar-zoom-btn"
                onClick={() => handleZoomTo(1.0)}
                title={lang === "fa" ? "بازگشت به ۱۰۰٪ (Ctrl+0)" : "Reset Zoom to 100% (Ctrl+0)"}
              >
                {formatZoomPercent(activePage.camera.zoom, persianDigits)}
              </button>
            </div>
          </footer>
        </>
      )}

      {/* 3-Button Unsaved Changes Exit Modal (Save & Exit / Don't Save / Cancel) */}
      {showExitModal && (
        <div className="modal-backdrop" onClick={() => setShowExitModal(false)}>
          <div className="modal-card" style={{ maxWidth: 430 }} onClick={(e) => e.stopPropagation()}>
            <strong style={{ fontSize: 15 }}>
              {lang === "fa" ? "تغییرات ذخیره نشده‌اند" : "Unsaved Changes"}
            </strong>
            <p style={{ color: "var(--muted)", lineHeight: 1.7 }}>
              {lang === "fa"
                ? `سند «${doc.title}» تغییر کرده و ذخیره نشده است. قبل از خروج چه کاری انجام شود؟`
                : `"${doc.title}" has unsaved changes. What would you like to do before exiting?`}
            </p>
            <div className="exit-actions">
              <button className="btn" onClick={() => setShowExitModal(false)}>
                {lang === "fa" ? "انصراف" : "Cancel"}
              </button>
              <button className="btn danger" onClick={forceCloseApp}>
                {lang === "fa" ? "خروج بدون ذخیره" : "Don't Save"}
              </button>
              <button className="btn active" onClick={() => void handleSaveAndExit()}>
                {lang === "fa" ? "ذخیره و خروج" : "Save & Exit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOM Modal */}
      {bomRows && (
        <div className="modal-backdrop" onClick={() => setBomRows(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>{lang === "fa" ? "لیست تجهیزات (BOM)" : "Bill of Materials (BOM)"}</strong>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn" onClick={() => void handleExportBom("csv")}>
                  CSV
                </button>
                <button className="btn" onClick={() => void handleExportBom("xlsx")}>
                  Excel (.xlsx)
                </button>
                <button className="btn" onClick={() => setBomRows(null)}>
                  ✕
                </button>
              </div>
            </div>
            <table className="bom-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Model</th>
                  <th>Qty</th>
                  <th>Watts</th>
                  <th>IPs</th>
                </tr>
              </thead>
              <tbody>
                {bomRows.map((r, idx) => (
                  <tr key={idx}>
                    <td>{r.display_name}</td>
                    <td>{r.model || "-"}</td>
                    <td>{formatDisplayDigits(String(r.quantity), persianDigits)}</td>
                    <td>{formatDisplayDigits(`${r.total_watts}W`, persianDigits)}</td>
                    <td style={{ direction: "ltr" }}>{r.ips || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Nexora-Style Update Window */}
      {updateState.open && (
        <div
          className="modal-backdrop"
          onClick={() => !updateState.installing && setUpdateState((p) => ({ ...p, open: false }))}
        >
          <div className="modal-card update-window" onClick={(e) => e.stopPropagation()}>
            <div className="update-hero">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <img src={logoImg} alt="Nodera" style={{ width: 32, height: 32 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {lang === "fa" ? "به‌روزرسانی Nodera" : "Nodera Update"}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--muted)" }}>Think. Connect. Visualize.</div>
                </div>
              </div>
              {!updateState.installing && (
                <button className="win-btn" onClick={() => setUpdateState((p) => ({ ...p, open: false }))}>
                  ✕
                </button>
              )}
            </div>

            <div className="update-body">
              {updateState.checking && (
                <p style={{ color: "var(--muted)" }}>
                  {lang === "fa" ? "در حال بررسی نسخه‌های جدید..." : "Checking for new releases..."}
                </p>
              )}

              {updateState.error && (
                <div className="error-banner" style={{ borderRadius: 8 }}>
                  {updateState.error}
                </div>
              )}

              {updateState.info && !updateState.checking && (
                <>
                  <div className="version-pill">
                    <span>v{updateState.info.current_version}</span>
                    {updateState.info.update_available && updateState.info.available_version && (
                      <>
                        <span>→</span>
                        <span style={{ color: "var(--cyan)" }}>v{updateState.info.available_version}</span>
                      </>
                    )}
                  </div>

                  {updateState.info.update_available ? (
                    <>
                      <ChangelogChangesView
                        changelog={parseRemoteReleaseNotes(
                          updateState.info.notes,
                          updateState.info.available_version,
                          lang
                        )}
                        lang={lang}
                        persianDigits={persianDigits}
                        compact
                      />

                      {updateState.installing && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                            <span>{lang === "fa" ? "در حال دانلود و نصب..." : "Downloading & installing..."}</span>
                            <span>{formatDisplayDigits(`${updateState.progressPct}%`, persianDigits)}</span>
                          </div>
                          <div className="progress-track">
                            <div className="progress-fill" style={{ width: `${updateState.progressPct}%` }} />
                          </div>
                        </div>
                      )}

                      {updateState.installed ? (
                        <div className="exit-actions">
                          <button className="btn active" onClick={() => void handleRestartNow()}>
                            {lang === "fa" ? "راه‌اندازی مجدد اکنون" : "Restart Now"}
                          </button>
                        </div>
                      ) : (
                        <div className="exit-actions">
                          <button
                            className="btn"
                            disabled={updateState.installing}
                            onClick={() => setUpdateState((p) => ({ ...p, open: false }))}
                          >
                            {lang === "fa" ? "بعداً" : "Later"}
                          </button>
                          <button
                            className="btn active"
                            disabled={updateState.installing}
                            onClick={() => void handleInstallUpdate()}
                          >
                            {lang === "fa" ? "دانلود و نصب" : "Download & Install"}
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    !updateState.error && (
                      <p style={{ color: "var(--success)" }}>
                        {lang === "fa" ? "شما آخرین نسخه Nodera را دارید." : "You are up to date with the latest Nodera release."}
                      </p>
                    )
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showAiModal && (
        <AiAutoDesignerModal
          lang={lang}
          floorPlan={
            activePage.floor_plan ??
            activePage.layers.find((l) => l.visible && l.floor_plan)?.floor_plan ??
            null
          }
          cadEntities={activePage.cad_entities ?? []}
          cadScalePxPerM={cadScalePxPerM}
          onClose={() => {
            setShowAiModal(false);
            setGuidedFloorFlow(null);
          }}
          onImportFloorPlan={handleImportFloorPlan}
          onApplyPlan={handleApplyAiPlan}
          guidedFloorContext={
            guidedFloorFlow && guidedFloorFlow.result.floors[guidedFloorFlow.floorIndex]
              ? {
                  floorIndex: guidedFloorFlow.floorIndex,
                  totalFloors: guidedFloorFlow.result.floors.length,
                  floorName:
                    lang === "fa"
                      ? guidedFloorFlow.result.floors[guidedFloorFlow.floorIndex].nameFa
                      : guidedFloorFlow.result.floors[guidedFloorFlow.floorIndex].nameEn,
                  targetCameraCount:
                    guidedFloorFlow.result.floors[guidedFloorFlow.floorIndex].totalCameras,
                  onNextFloor: () => {
                    const currentFloor = guidedFloorFlow.result.floors[guidedFloorFlow.floorIndex];
                    const activeFp =
                      activePage.floor_plan ??
                      activePage.layers.find((l) => l.visible && l.floor_plan)?.floor_plan ??
                      null;
                    const nextMaps = activeFp?.data_url
                      ? [
                          ...guidedFloorFlow.placedMaps,
                          {
                            floorName: lang === "fa" ? currentFloor.nameFa : currentFloor.nameEn,
                            imageDataUrl: activeFp.data_url,
                            summary:
                              lang === "fa"
                                ? `${currentFloor.totalCameras} دوربین · متراژ ${currentFloor.areaM2} مترمربع`
                                : `${currentFloor.totalCameras} cameras · ${currentFloor.areaM2} m²`,
                          },
                        ]
                      : guidedFloorFlow.placedMaps;
                    setGuidedFloorFlow({
                      ...guidedFloorFlow,
                      floorIndex: guidedFloorFlow.floorIndex + 1,
                      placedMaps: nextMaps,
                    });
                  },
                  onFinishFlow: () => {
                    const currentFloor = guidedFloorFlow.result.floors[guidedFloorFlow.floorIndex];
                    const activeFp =
                      activePage.floor_plan ??
                      activePage.layers.find((l) => l.visible && l.floor_plan)?.floor_plan ??
                      null;
                    const finalMaps = activeFp?.data_url
                      ? [
                          ...guidedFloorFlow.placedMaps,
                          {
                            floorName: lang === "fa" ? currentFloor.nameFa : currentFloor.nameEn,
                            imageDataUrl: activeFp.data_url,
                            summary:
                              lang === "fa"
                                ? `${currentFloor.totalCameras} دوربین · متراژ ${currentFloor.areaM2} مترمربع`
                                : `${currentFloor.totalCameras} cameras · ${currentFloor.areaM2} m²`,
                          },
                        ]
                      : guidedFloorFlow.placedMaps;
                    openBrandedPdfReport(guidedFloorFlow.result, lang, { placedMaps: finalMaps });
                    setGuidedFloorFlow(null);
                    setShowAiModal(false);
                  },
                }
              : null
          }
        />
      )}

      {showEquipmentCalcModal && (
        <EquipmentCalculatorModal
          lang={lang}
          onClose={() => setShowEquipmentCalcModal(false)}
          onProceedToFloorPlacement={(calcResult) => {
            setShowEquipmentCalcModal(false);
            setGuidedFloorFlow({
              result: calcResult,
              floorIndex: 0,
              placedMaps: [],
            });
            setShowAiModal(true);
          }}
        />
      )}

      {showStartScreen && (
        <NoderaStartScreen
          lang={lang}
          dontShowAgain={dontShowStartScreen}
          onToggleDontShowAgain={(next) => {
            setDontShowStartScreen(next);
            try {
              window.localStorage.setItem(START_SCREEN_DISMISSED_KEY, next ? "1" : "0");
            } catch {
              // Ignore storage errors.
            }
          }}
          onSelectEquipmentCalculator={() => {
            setShowStartScreen(false);
            setShowEquipmentCalcModal(true);
          }}
          onSelectMapPlacement={() => {
            setShowStartScreen(false);
            setShowAiModal(true);
          }}
          onSelectFreeDrafting={() => {
            setShowStartScreen(false);
          }}
        />
      )}

      {/* Post-Update & Settings Bilingual "What's New" Modal */}
      <WhatsNewModal
        open={whatsNewState.open}
        currentVersion={APP_VERSION}
        lang={lang}
        persianDigits={persianDigits}
        allowHistoryBrowse={whatsNewState.allowHistory}
        onClose={handleCloseWhatsNew}
      />
    </div>
  );
}
