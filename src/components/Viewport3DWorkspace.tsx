import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  computeViewProjMatrix,
  isCameraNode,
  isSwitchNode,
  mat4Identity,
  presetOrbitForView,
  projectToScreen,
  unprojectScreenRay,
  type BuildingSpec,
  type CoverageReport,
  type DisplayMode3D,
  EQUIPMENT_CATALOG_3D,
  EQUIPMENT_CATEGORIES_3D,
  type EquipmentCategory3D,
  type EquipmentKind,
  type ExternalScene3D,
  type GizmoMode3D,
  type ImportedPlan2D,
  type SavedPlan2D,
  type MeshData,
  type NodeKind,
  type NodeTextureMeta,
  type OpeningKind,
  type OrbitCamera,
  type PbrMaterial,
  type PrimitiveSpec,
  type SceneNode,
  type SceneSnapshot,
  type StandardViewName,
  type Vec3,
} from "../three/types";
import { NoderaWebGL2Renderer } from "../three/webglRenderer";

interface Viewport3DWorkspaceProps {
  lang: "fa" | "en";
  themeMode: "dark" | "light";
  externalScene?: ExternalScene3D | null;
  onSceneOpened?: (path: string) => void;
}

type BuilderItemType =
  | "wall"
  | "floor_slab"
  | "column"
  | "stairs"
  | "box"
  | "cylinder"
  | "sphere"
  | "cone"
  | "plane"
  | "pyramid";

type Unit3D = "m" | "cm" | "mm";

const UNIT_FACTORS: Record<Unit3D, number> = { m: 1, cm: 100, mm: 1000 };
const SCALE_OPTIONS = ["1:1", "1:2", "1:5", "1:10", "1:20", "1:25", "1:50", "1:100", "1:200", "1:500"] as const;

function parseScaleFactor(label: string): number {
  const parts = label.split(":");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0) {
      return den / num;
    }
  }
  return 1;
}

function rgbFloatToHex(rgb: [number, number, number]): string {
  return (
    "#" +
    rgb
      .map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, "0"))
      .join("")
  );
}

function hexToRgbFloat(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [0.7, 0.7, 0.75];
  return [
    (parseInt(clean.slice(0, 2), 16) || 0) / 255,
    (parseInt(clean.slice(2, 4), 16) || 0) / 255,
    (parseInt(clean.slice(4, 6), 16) || 0) / 255,
  ];
}

async function rasterizeSvgToPngDataUrl(svg: string, widthPx: number, heightPx: number, invertForDark: boolean): Promise<string> {
  const coloredSvg = invertForDark ? svg.replace(/#111827/g, "#38bdf8") : svg;
  const blob = new Blob([coloredSvg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = (e) => reject(e);
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    ctx.clearRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}


type FovDisplayMode3D = "color" | "selected" | "wireframe" | "off";

const FOV_CAMERA_PALETTE = [
  { stroke: "#0ea5e9", fill: "14, 165, 233" },
  { stroke: "#f97316", fill: "249, 115, 22" },
  { stroke: "#10b981", fill: "16, 185, 129" },
  { stroke: "#a855f7", fill: "168, 85, 247" },
  { stroke: "#ef4444", fill: "239, 68, 68" },
  { stroke: "#eab308", fill: "234, 179, 8" },
  { stroke: "#ec4899", fill: "236, 72, 153" },
  { stroke: "#14b8a6", fill: "20, 184, 166" },
  { stroke: "#6366f1", fill: "99, 102, 241" },
  { stroke: "#84cc16", fill: "132, 204, 22" },
  { stroke: "#f43f5e", fill: "244, 63, 94" },
  { stroke: "#06b6d4", fill: "6, 182, 212" },
];

export const Viewport3DWorkspace: React.FC<Viewport3DWorkspaceProps> = ({ lang, themeMode, externalScene = null, onSceneOpened }) => {
  const isFa = lang === "fa";
  const isDark = themeMode === "dark";

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textureInputRef = useRef<HTMLInputElement | null>(null);
  const rendererRef = useRef<NoderaWebGL2Renderer | null>(null);
  const meshKeysRef = useRef<Map<number, string>>(new Map());
  const vpMatrixRef = useRef<Float32Array>(mat4Identity());

  const [canvasSize, setCanvasSize] = useState({ w: 1000, h: 660 });
  const [scene, setScene] = useState<SceneSnapshot | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(2);
  const [displayMode, setDisplayMode] = useState<DisplayMode3D>("shaded_edges");
  const [gizmoMode, setGizmoMode] = useState<GizmoMode3D>("move");
  const [panToolActive, setPanToolActive] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState(true);
  const [glError, setGlError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [renderTick, setRenderTick] = useState(0);

  // Scale & Display Unit for 3D Mode
  const [scaleLabel, setScaleLabel] = useState<string>("1:1");
  const scaleFactor = useMemo(() => parseScaleFactor(scaleLabel), [scaleLabel]);
  const [unit3d, setUnit3d] = useState<Unit3D>("m");
  const [activeView, setActiveView] = useState<StandardViewName>("se_iso");

  // Custom Textures per node + Imported 2D Floor Plan from Drafting
  const [nodeTextures, setNodeTextures] = useState<Record<number, NodeTextureMeta>>({});
  const [importedPlan2d, setImportedPlan2d] = useState<ImportedPlan2D | null>(null);
  const plan2dDataUrlRef = useRef<string | null>(null);
  const scene3dInputRef = useRef<HTMLInputElement | null>(null);

  // Parametric Creation Configurator State (for configurable Wall, Stairs, Column, Floor, Primitives)
  const [builderType, setBuilderType] = useState<BuilderItemType | null>(null);
  const [builderParams, setBuilderParams] = useState({
    length: 5.0,
    width: 1.2,
    depth: 1.2,
    height: 3.0,
    thickness: 0.2,
    totalRun: 3.8,
    steps: 12,
    radius: 0.75,
  });

  // Milestone 3 + v1.26.0: Color-Coded 3D FOV Cones, Manual/Auto/Editable 3D Cables, Collapsible Panels
  const [fovMode, setFovMode] = useState<FovDisplayMode3D>("color");
  const [showLabels, setShowLabels] = useState(true);
  const [coverage, setCoverage] = useState<CoverageReport | null>(null);
  const [cameraViewId, setCameraViewId] = useState<number | null>(null);
  const [cableStartId, setCableStartId] = useState<number | null>(null);
  const [cableRouteMode, setCableRouteMode] = useState<"auto" | "manual">("auto");
  const [cableType3D, setCableType3D] = useState<string>("Cat6 PoE");
  const [equipVisualScale, setEquipVisualScale] = useState<number>(2.5);
  const [manualWaypoints, setManualWaypoints] = useState<Vec3[]>([]);
  const [selectedCableId, setSelectedCableId] = useState<number | null>(null);
  const [showExplorerPanel, setShowExplorerPanel] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1360 : true
  );
  const [showInspectorPanel, setShowInspectorPanel] = useState(true);
  const [cmdTab, setCmdTab] = useState<"create" | "modify" | "display" | "render">("create");
  const [createSubTab, setCreateSubTab] = useState<"building" | "equipment" | "primitives">("building");
  const [equipCategory, setEquipCategory] = useState<EquipmentCategory3D>("all");
  const [equipSearch, setEquipSearch] = useState("");
  const [explorerSearch, setExplorerSearch] = useState("");
  const [draggingCableWp, setDraggingCableWp] = useState<{
    cableId: number;
    wpIdx: number;
    baseY: number;
    startClientY: number;
    points: Vec3[];
  } | null>(null);
  const draggingCableWpRef = useRef<{
    cableId: number;
    wpIdx: number;
    baseY: number;
    startClientY: number;
    points: Vec3[];
  } | null>(null);
  // Milestone 4: Exposure, Transparent BG, 4K PNG Render, Walkthrough WASD, Turntable 360
  const [exposure, setExposure] = useState<number>(1.15);
  const [transparentBg, setTransparentBg] = useState<boolean>(false);
  const [turntable, setTurntable] = useState<boolean>(false);
  const [walkthrough, setWalkthrough] = useState<{ x: number; y: number; z: number; yaw: number; pitch: number } | null>(null);

  const [camera, setCamera] = useState<OrbitCamera>({
    target: { x: 0, y: 1.0, z: 0 },
    distance: 11.5,
    yaw: 0.72,
    pitch: 0.48,
    fovDeg: 45,
    ortho: false,
  });

  const dragRef = useRef<{
    mode: "none" | "orbit" | "pan" | "gizmo" | "free_move" | "free_rotate";
    axis?: "x" | "y" | "z";
    startX: number;
    startY: number;
    startCam: OrbitCamera;
    startNode?: SceneNode;
    grabOffset?: Vec3;
  }>({
    mode: "none",
    startX: 0,
    startY: 0,
    startCam: { target: { x: 0, y: 1, z: 0 }, distance: 11.5, yaw: 0.72, pitch: 0.48, fovDeg: 45, ortho: false },
  });

  // Sync Scene3D + upload any new/updated meshes to WebGL2 GPU cache
  const refreshScene = useCallback(async () => {
    try {
      const snap = await invoke<SceneSnapshot>("n3d_get_scene");
      setScene(snap);
      if (snap.model_scale && snap.model_scale > 0) {
        const rounded = Math.round(snap.model_scale);
        const lbl = rounded >= 1 ? `1:${rounded}` : `1:${snap.model_scale}`;
        setScaleLabel((prev) => (parseScaleFactor(prev) === snap.model_scale ? prev : lbl));
      }
      const renderer = rendererRef.current;
      if (renderer) {
        for (const node of snap.nodes) {
          const mkey = `${node.id}:${JSON.stringify(node.kind)}`;
          if (meshKeysRef.current.get(node.id) !== mkey) {
            const mesh = await invoke<MeshData | null>("n3d_get_mesh", { id: node.id });
            if (mesh) {
              renderer.uploadMesh(mkey, mesh);
              meshKeysRef.current.set(node.id, mkey);
            }
          }
        }
      }
      setRenderTick((t) => t + 1);
    } catch (err) {
      setGlError(String(err));
    }
  }, []);

  // Init WebGL2 renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const r = new NoderaWebGL2Renderer(canvas);
      rendererRef.current = r;
      setGlError(null);
      void refreshScene();
      return () => {
        r.dispose();
        rendererRef.current = null;
        meshKeysRef.current.clear();
      };
    } catch (err) {
      setGlError(String(err));
    }
  }, [refreshScene]);

  // ResizeObserver for HiDPI WebGL2 canvas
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

  const cameraViewNode = useMemo(
    () => (cameraViewId != null ? scene?.nodes.find((n) => n.id === cameraViewId) ?? null : null),
    [cameraViewId, scene],
  );

  const camOverride = useMemo(() => {
    if (walkthrough) {
      const target = {
        x: walkthrough.x + Math.sin(walkthrough.yaw) * Math.cos(walkthrough.pitch) * 4,
        y: walkthrough.y + Math.sin(walkthrough.pitch) * 4,
        z: walkthrough.z + Math.cos(walkthrough.yaw) * Math.cos(walkthrough.pitch) * 4,
      };
      return { eye: { x: walkthrough.x, y: walkthrough.y, z: walkthrough.z }, target, fovDeg: 68 };
    }
    if (!cameraViewNode) return null;
    const yawRad = (cameraViewNode.rotation_deg.y * Math.PI) / 180;
    const tiltRad = ((cameraViewNode.meta?.tilt_deg ?? -15) * Math.PI) / 180;
    const eye = {
      x: cameraViewNode.position.x + Math.sin(yawRad) * 0.25,
      y: cameraViewNode.position.y - 0.05,
      z: cameraViewNode.position.z + Math.cos(yawRad) * 0.25,
    };
    const target = {
      x: eye.x + Math.sin(yawRad) * Math.cos(tiltRad) * 5,
      y: eye.y + Math.sin(tiltRad) * 5,
      z: eye.z + Math.cos(yawRad) * Math.cos(tiltRad) * 5,
    };
    const fov = Math.max(30, Math.min(125, cameraViewNode.meta?.fov_deg ?? 78));
    return { eye, target, fovDeg: fov };
  }, [cameraViewNode, walkthrough]);

  // Compute VP matrix synchronously during render so SVG overlays (FOV cones, cables, gizmo, labels)
  // are 100% locked pixel-for-pixel to the WebGL2 frame with ZERO drift during pan/orbit/zoom!
  const vpMatrix = useMemo(
    () => computeViewProjMatrix(camera, canvasSize.w, canvasSize.h, camOverride),
    [camera, canvasSize.w, canvasSize.h, camOverride],
  );
  vpMatrixRef.current = vpMatrix;

  // Render WebGL2 frame whenever state/camera/theme/textures/plan changes
  useEffect(() => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer || !scene) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(canvasSize.w * dpr);
    canvas.height = Math.floor(canvasSize.h * dpr);
    vpMatrixRef.current = renderer.render(
      canvas.width,
      canvas.height,
      camera,
      scene.nodes,
      meshKeysRef.current,
      selectedId,
      displayMode,
      showGrid,
      isDark,
      camOverride,
      exposure,
      transparentBg,
      nodeTextures,
      importedPlan2d,
      equipVisualScale,
    );
  }, [
    camOverride,
    camera,
    canvasSize,
    displayMode,
    equipVisualScale,
    exposure,
    importedPlan2d,
    isDark,
    nodeTextures,
    renderTick,
    scene,
    selectedId,
    showGrid,
    transparentBg,
  ]);

  const selectedNode = useMemo(
    () => scene?.nodes.find((n) => n.id === selectedId) ?? null,
    [scene, selectedId],
  );

  // Open Parametric Builder for Wall/Floor/Column/Stairs/Primitives with sensible defaults
  const openBuilder = (type: BuilderItemType) => {
    setBuilderType(type);
    if (type === "wall") {
      setBuilderParams((p) => ({ ...p, length: 5.0, height: 3.0, thickness: 0.2 }));
    } else if (type === "floor_slab") {
      setBuilderParams((p) => ({ ...p, width: 8.0, depth: 8.0, thickness: 0.16 }));
    } else if (type === "column") {
      setBuilderParams((p) => ({ ...p, width: 0.4, depth: 0.4, height: 3.0 }));
    } else if (type === "stairs") {
      setBuilderParams((p) => ({ ...p, width: 1.2, height: 3.0, totalRun: 3.8, steps: 12 }));
    } else if (type === "box" || type === "pyramid") {
      setBuilderParams((p) => ({ ...p, width: 1.6, height: 1.6, depth: 1.6 }));
    } else if (type === "cylinder" || type === "cone") {
      setBuilderParams((p) => ({ ...p, radius: 0.65, height: 2.0 }));
    } else if (type === "sphere") {
      setBuilderParams((p) => ({ ...p, radius: 0.85 }));
    } else if (type === "plane") {
      setBuilderParams((p) => ({ ...p, width: 4.0, depth: 4.0 }));
    }
  };

  const addPrimitive = useCallback(
    async (label: string, spec: PrimitiveSpec, yPos: number, matIdx = 5) => {
      const presets = scene?.material_presets ?? [];
      const mat: PbrMaterial = presets[matIdx] ?? {
        name: "Default",
        base_color: [0.09, 0.55, 1.0],
        roughness: 0.4,
        metallic: 0.15,
        emissive: [0, 0, 0],
        opacity: 1.0,
      };
      const count = (scene?.nodes.length ?? 0) + 1;
      const offset = ((count % 5) - 2) * 1.4;
      const node = await invoke<SceneNode>("n3d_add_primitive", {
        name: `${label} ${count}`,
        spec,
        position: { x: offset, y: yPos, z: 0 },
        material: mat,
      });
      setSelectedId(node.id);
      await refreshScene();
    },
    [refreshScene, scene],
  );

  const addBuilding = useCallback(
    async (label: string, spec: BuildingSpec, yPos: number, matIdx = 0) => {
      const presets = scene?.material_presets ?? [];
      const mat: PbrMaterial = presets[matIdx] ?? {
        name: "Concrete",
        base_color: [0.68, 0.7, 0.73],
        roughness: 0.88,
        metallic: 0.02,
        emissive: [0, 0, 0],
        opacity: 1.0,
      };
      const count = (scene?.nodes.length ?? 0) + 1;
      const node = await invoke<SceneNode>("n3d_add_building", {
        name: `${label} ${count}`,
        spec,
        position: { x: 0, y: yPos, z: ((count % 4) - 1.5) * 1.6 },
        rotationDeg: { x: 0, y: 0, z: 0 },
        material: mat,
      });
      setSelectedId(node.id);
      await refreshScene();
    },
    [refreshScene, scene],
  );

  const confirmBuilderAdd = async () => {
    if (!builderType) return;
    const p = builderParams;
    if (builderType === "wall") {
      await addBuilding(
        isFa ? "دیوار" : "Wall",
        { building: "wall", length: Math.max(0.2, p.length), height: Math.max(0.2, p.height), thickness: Math.max(0.05, p.thickness), openings: [] },
        Math.max(0.2, p.height) * 0.5,
        0,
      );
    } else if (builderType === "floor_slab") {
      await addBuilding(
        isFa ? "کف/سقف" : "Floor",
        { building: "floor_slab", width: Math.max(0.2, p.width), depth: Math.max(0.2, p.depth), thickness: Math.max(0.04, p.thickness) },
        Math.max(0.04, p.thickness) * 0.5,
        0,
      );
    } else if (builderType === "column") {
      await addBuilding(
        isFa ? "ستون" : "Column",
        { building: "column", width: Math.max(0.1, p.width), depth: Math.max(0.1, p.depth), height: Math.max(0.2, p.height) },
        Math.max(0.2, p.height) * 0.5,
        0,
      );
    } else if (builderType === "stairs") {
      await addBuilding(
        isFa ? "پله" : "Stairs",
        {
          building: "stairs",
          width: Math.max(0.4, p.width),
          total_height: Math.max(0.4, p.height),
          total_run: Math.max(0.6, p.totalRun),
          steps: Math.max(2, Math.min(40, Math.round(p.steps))),
        },
        Math.max(0.4, p.height) * 0.5,
        1,
      );
    } else if (builderType === "box") {
      await addPrimitive(
        isFa ? "مکعب" : "Box",
        { shape: "box", width: Math.max(0.1, p.width), height: Math.max(0.1, p.height), depth: Math.max(0.1, p.depth) },
        Math.max(0.1, p.height) * 0.5,
        5,
      );
    } else if (builderType === "cylinder") {
      await addPrimitive(
        isFa ? "استوانه" : "Cylinder",
        { shape: "cylinder", radius: Math.max(0.05, p.radius), height: Math.max(0.1, p.height), segments: 24 },
        Math.max(0.1, p.height) * 0.5,
        3,
      );
    } else if (builderType === "sphere") {
      await addPrimitive(
        isFa ? "کره" : "Sphere",
        { shape: "sphere", radius: Math.max(0.05, p.radius), rings: 16, segments: 24 },
        Math.max(0.05, p.radius),
        2,
      );
    } else if (builderType === "cone") {
      await addPrimitive(
        isFa ? "مخروط" : "Cone",
        { shape: "cone", radius: Math.max(0.05, p.radius), height: Math.max(0.1, p.height), segments: 24 },
        Math.max(0.1, p.height) * 0.5,
        1,
      );
    } else if (builderType === "plane") {
      await addPrimitive(
        isFa ? "صفحه" : "Plane",
        { shape: "plane", width: Math.max(0.2, p.width), depth: Math.max(0.2, p.depth) },
        0.02,
        0,
      );
    } else if (builderType === "pyramid") {
      await addPrimitive(
        isFa ? "هرم" : "Pyramid",
        { shape: "pyramid", width: Math.max(0.1, p.width), height: Math.max(0.1, p.height), depth: Math.max(0.1, p.depth) },
        Math.max(0.1, p.height) * 0.5,
        4,
      );
    }
    setBuilderType(null);
  };

  const updateSelectedKind = useCallback(
    async (kind: NodeKind) => {
      if (!selectedNode) return;
      await invoke("n3d_update_kind", { id: selectedNode.id, kind });
      await refreshScene();
    },
    [refreshScene, selectedNode],
  );

  const addOpeningToSelectedWall = useCallback(
    async (kind: OpeningKind) => {
      if (!selectedNode || selectedNode.kind.kind !== "building" || selectedNode.kind.spec.building !== "wall") {
        setStatusMsg(isFa ? "ابتدا یک دیوار را در صحنه انتخاب کنید." : "Select a Wall first to cut a Door/Window opening.");
        return;
      }
      const wall = selectedNode.kind.spec;
      const existingCount = wall.openings.length;
      const offset = Math.min(wall.length - 0.8, 1.4 + existingCount * 1.6);
      await invoke("n3d_add_wall_opening", {
        wallId: selectedNode.id,
        opening:
          kind === "door"
            ? { offset_m: offset, width_m: 0.9, sill_m: 0.0, height_m: 2.1, kind: "door" }
            : { offset_m: offset, width_m: 1.3, sill_m: 0.9, height_m: 1.2, kind: "window" },
      });
      setStatusMsg(isFa ? `برش ${kind === "door" ? "درب" : "پنجره"} روی دیوار ایجاد شد.` : `${kind} opening cut into wall.`);
      await refreshScene();
    },
    [isFa, refreshScene, selectedNode],
  );

  const addEquipment = useCallback(
    async (label: string, equip: EquipmentKind, yPos: number, matIdx = 4) => {
      const presets = scene?.material_presets ?? [];
      const mat: PbrMaterial = presets[matIdx] ?? {
        name: "Rack Black",
        base_color: [0.15, 0.18, 0.23],
        roughness: 0.45,
        metallic: 0.65,
        emissive: [0, 0, 0],
        opacity: 1.0,
      };
      const count = (scene?.nodes.length ?? 0) + 1;
      const node = await invoke<SceneNode>("n3d_add_equipment", {
        name: `${label} ${count}`,
        equip,
        position: { x: ((count % 5) - 2) * 1.2, y: yPos, z: 0 },
        rotationDeg: { x: 0, y: 0, z: 0 },
        material: mat,
      });
      setSelectedId(node.id);
      await refreshScene();
    },
    [refreshScene, scene],
  );

  // Import 2D Plan from Drafting Mode as a crisp transparent ground plane underlay
  const import2DPlanFromDrafting = useCallback(async () => {
    try {
      const [ext, cadState, cleanSvg] = await Promise.all([
        invoke<{ min_x: number; min_y: number; max_x: number; max_y: number } | null>("cad_extents"),
        invoke<{ units: "mm" | "cm" | "m" | "inch" | "ft" }>("cad_get_state"),
        invoke<string>("cad_export_clean_plan_svg"),
      ]);
      if (!ext) {
        setStatusMsg(
          isFa
            ? "پلان ترسیم فنی خالی است — ابتدا در حالت ترسیم فنی نقشه بکشید."
            : "Drafting plan is empty — draw geometry in Drafting Mode first.",
        );
        return;
      }
      const unitToMeters: Record<string, number> = {
        mm: 0.001,
        cm: 0.01,
        m: 1.0,
        inch: 0.0254,
        ft: 0.3048,
      };
      const u2m = unitToMeters[cadState?.units ?? "m"] ?? 1.0;
      const worldW = Math.max(0.5, ext.max_x - ext.min_x);
      const worldH = Math.max(0.5, ext.max_y - ext.min_y);
      const pad = Math.max(worldW, worldH) * 0.04;
      const widthM = Math.max(1.0, (worldW + pad * 2) * u2m);
      const depthM = Math.max(1.0, (worldH + pad * 2) * u2m);

      const texW = 1600;
      const texH = Math.max(320, Math.min(2048, Math.round((texW * depthM) / widthM)));
      const pngDataUrl = await rasterizeSvgToPngDataUrl(cleanSvg, texW, texH, isDark);

      plan2dDataUrlRef.current = pngDataUrl;
      const texKey = `drafting-plan-2d-${Date.now()}`;
      rendererRef.current?.uploadTexture(texKey, pngDataUrl, true, () => {
        setRenderTick((t) => t + 1);
      });
      setImportedPlan2d({
        textureKey: texKey,
        name: isFa ? `پلان ۲بعدی (${widthM.toFixed(1)}×${depthM.toFixed(1)}m)` : `2D Plan (${widthM.toFixed(1)}×${depthM.toFixed(1)}m)`,
        widthM,
        depthM,
        opacity: 0.92,
        visible: true,
      });
      setCamera((c) => ({
        ...c,
        target: { x: 0, y: 0, z: 0 },
        distance: Math.max(6, Math.max(widthM, depthM) * 1.15),
      }));
      setStatusMsg(
        isFa
          ? `پلان ۲بعدی از ترسیم فنی با ابعاد واقعی ${widthM.toFixed(1)}×${depthM.toFixed(1)} متر وارد صحنه شد.`
          : `Imported 2D Drafting plan (${widthM.toFixed(1)}×${depthM.toFixed(1)}m) onto 3D ground plane.`,
      );
    } catch (err) {
      setStatusMsg(String(err));
    }
  }, [isDark, isFa]);

  // Handle Custom Texture Upload for Selected 3D Object
  const handleTextureFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selectedNode) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl) return;
      const key = `node-tex-${selectedNode.id}-${Date.now()}`;
      rendererRef.current?.uploadTexture(key, dataUrl, false, () => {
        setRenderTick((t) => t + 1);
      });
      setNodeTextures((prev) => ({
        ...prev,
        [selectedNode.id]: {
          key,
          name: file.name,
          dataUrl,
          scale: prev[selectedNode.id]?.scale ?? 1.0,
        },
      }));
      setStatusMsg(
        isFa ? `بافت «${file.name}» روی ${selectedNode.name} اعمال شد.` : `Applied texture "${file.name}" to ${selectedNode.name}.`,
      );
    };
    reader.readAsDataURL(file);
  };

  const applyStandardView = useCallback((view: StandardViewName) => {
    const p = presetOrbitForView(view);
    setActiveView(view);
    setCamera((c) => ({ ...c, yaw: p.yaw, pitch: p.pitch, ortho: p.ortho }));
  }, []);

  const downloadFile = useCallback((filename: string, content: string, mime = "text/plain;charset=utf-8") => {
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

  const renderPng = useCallback(
    (w: number, h: number, label: string) => {
      const canvas = canvasRef.current;
      const renderer = rendererRef.current;
      if (!canvas || !renderer || !scene) return;
      const prevW = canvas.width;
      const prevH = canvas.height;
      canvas.width = w;
      canvas.height = h;
      renderer.render(
        w,
        h,
        camera,
        scene.nodes,
        meshKeysRef.current,
        null,
        displayMode,
        showGrid && !transparentBg,
        isDark,
        camOverride,
        exposure,
        transparentBg,
        nodeTextures,
        importedPlan2d,
        equipVisualScale,
      );
      const dataUrl = canvas.toDataURL("image/png");
      canvas.width = prevW;
      canvas.height = prevH;
      renderer.render(
        prevW,
        prevH,
        camera,
        scene.nodes,
        meshKeysRef.current,
        selectedId,
        displayMode,
        showGrid,
        isDark,
        camOverride,
        exposure,
        transparentBg,
        nodeTextures,
        importedPlan2d,
        equipVisualScale,
      );
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `nodera3d-render-${label}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setStatusMsg(isFa ? `تصویر رندر ${label} ذخیره شد.` : `Exported ${label} PNG render.`);
    },
    [
      camOverride,
      camera,
      displayMode,
      equipVisualScale,
      exposure,
      importedPlan2d,
      isDark,
      isFa,
      nodeTextures,
      scene,
      selectedId,
      showGrid,
      transparentBg,
    ],
  );

  const export3dFormat = useCallback(
    async (fmt: "gltf" | "obj" | "stl") => {
      const cmd = fmt === "gltf" ? "n3d_export_gltf" : fmt === "obj" ? "n3d_export_obj" : "n3d_export_stl";
      const text = await invoke<string>(cmd);
      downloadFile(`nodera-scene.${fmt}`, text, fmt === "gltf" ? "model/gltf+json" : "text/plain");
      setStatusMsg(isFa ? `مدل سه‌بعدی با فرمت ${fmt.toUpperCase()} ذخیره شد.` : `Exported 3D scene as ${fmt.toUpperCase()}.`);
    },
    [downloadFile, isFa],
  );

  const appliedExternalNonceRef = useRef<number>(0);

  const applyRestoredScene3d = useCallback(
    async (restoredPlan: SavedPlan2D | null, displayName: string) => {
      meshKeysRef.current.clear();
      setSelectedId(null);
      setCoverage(null);
      setCameraViewId(null);
      setWalkthrough(null);
      if (restoredPlan && restoredPlan.data_url) {
        plan2dDataUrlRef.current = restoredPlan.data_url;
        const texKey = `imported-plan-2d-${Date.now()}`;
        rendererRef.current?.uploadTexture(texKey, restoredPlan.data_url, true, () => {
          setRenderTick((t) => t + 1);
        });
        setImportedPlan2d({
          textureKey: texKey,
          name: restoredPlan.name,
          widthM: restoredPlan.width_m,
          depthM: restoredPlan.depth_m,
          opacity: restoredPlan.opacity,
          visible: restoredPlan.visible,
        });
        const maxDim = Math.max(restoredPlan.width_m, restoredPlan.depth_m, 14);
        setCamera((c) => ({
          ...c,
          target: { x: 0, y: 1.5, z: 0 },
          distance: Math.min(900, Math.max(8, maxDim * 0.95)),
          pitch: 0.72,
          yaw: 0.52,
          ortho: false,
        }));
      } else {
        plan2dDataUrlRef.current = null;
        setImportedPlan2d(null);
      }
      await refreshScene();
      setStatusMsg(
        isFa ? `صحنه سه‌بعدی «${displayName}» با موفقیت باز شد.` : `Loaded 3D scene "${displayName}".`,
      );
    },
    [isFa, refreshScene],
  );

  useEffect(() => {
    if (!externalScene || externalScene.nonce === appliedExternalNonceRef.current) return;
    appliedExternalNonceRef.current = externalScene.nonce;
    const displayName =
      externalScene.path?.split(/[\\/]/).pop() || externalScene.title || "Nodera 3D Scene";
    void applyRestoredScene3d(externalScene.plan_2d, displayName);
  }, [externalScene, applyRestoredScene3d]);

  const saveScene3dFile = useCallback(async () => {
    try {
      const plan2d: SavedPlan2D | null =
        importedPlan2d && plan2dDataUrlRef.current
          ? {
              name: importedPlan2d.name,
              width_m: importedPlan2d.widthM,
              depth_m: importedPlan2d.depthM,
              opacity: importedPlan2d.opacity,
              visible: importedPlan2d.visible,
              data_url: plan2dDataUrlRef.current,
            }
          : null;
      const title = importedPlan2d?.name || "Nodera 3D Scene";
      try {
        const savedPath = await invoke<string | null>("save_nodera3d_dialog", { title, plan2d });
        if (savedPath) {
          onSceneOpened?.(savedPath);
          setStatusMsg(
            isFa ? `صحنه سه‌بعدی ذخیره شد: ${savedPath}` : `Saved 3D scene: ${savedPath}`,
          );
        }
        return;
      } catch {
        // Fallback for non-Tauri browser preview
      }
      const json = await invoke<string>("n3d_export_scene_json", { title, plan2d });
      downloadFile("nodera-scene.nodera3d", json, "application/json;charset=utf-8");
      setStatusMsg(isFa ? "صحنه سه‌بعدی با فرمت .nodera3d ذخیره شد." : "Saved 3D scene (.nodera3d).");
    } catch (err) {
      setStatusMsg(isFa ? `خطا در ذخیره صحنه سه‌بعدی: ${String(err)}` : `Save failed: ${String(err)}`);
    }
  }, [downloadFile, importedPlan2d, isFa, onSceneOpened]);

  const openScene3dFile = useCallback(async () => {
    try {
      const res = await invoke<{
        path: string;
        title: string;
        plan_2d: SavedPlan2D | null;
      } | null>("open_nodera3d_dialog");
      if (res) {
        onSceneOpened?.(res.path);
        const name = res.path.split(/[\\/]/).pop() || res.title || "Nodera 3D Scene";
        await applyRestoredScene3d(res.plan_2d, name);
      }
    } catch {
      // Fallback to HTML file input in non-Tauri browser preview
      scene3dInputRef.current?.click();
    }
  }, [applyRestoredScene3d, onSceneOpened]);

  const handleOpenScene3dSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const restoredPlan = await invoke<SavedPlan2D | null>("n3d_import_scene_json", { json: text });
        await applyRestoredScene3d(restoredPlan, file.name);
      } catch (err) {
        setStatusMsg(
          isFa ? `خطا در باز کردن فایل سه‌بعدی: ${String(err)}` : `Failed opening 3D scene: ${String(err)}`,
        );
      }
    },
    [applyRestoredScene3d, isFa],
  );

  const runCoverageAnalysis = useCallback(async () => {
    if (coverage) {
      setCoverage(null);
      setStatusMsg(null);
      return;
    }
    const rep = await invoke<CoverageReport>("n3d_analyze_coverage", { gridStepM: 0.75 });
    setCoverage(rep);
    setStatusMsg(
      isFa
        ? `پوشش دید: ${rep.coverage_percent.toFixed(1)}٪ (${rep.blind_spot_cells} نقطه کور)`
        : `Coverage: ${rep.coverage_percent.toFixed(1)}% (${rep.blind_spot_cells} blind cells)`,
    );
  }, [coverage, isFa]);

  const commitTransform = useCallback(
    async (node: SceneNode, pos: Vec3, rot: Vec3, sc: Vec3) => {
      await invoke("n3d_transform_node", {
        id: node.id,
        position: pos,
        rotationDeg: rot,
        scale: sc,
      });
      await refreshScene();
    },
    [refreshScene],
  );

  const focusSelected = useCallback(() => {
    if (selectedNode) {
      setCamera((c) => ({
        ...c,
        target: { ...selectedNode.position },
        distance: Math.max(4, Math.min(12, c.distance)),
      }));
    } else {
      setCamera((c) => ({ ...c, target: { x: 0, y: 1, z: 0 }, distance: 11.5 }));
    }
  }, [selectedNode]);

  // Turntable 360 animation
  useEffect(() => {
    if (!turntable) return;
    let raf = 0;
    const tick = () => {
      setCamera((c) => ({ ...c, yaw: c.yaw + 0.012 }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [turntable]);

  // Auto-open 3ds Max Modify tab whenever a node or 3D cable is selected
  useEffect(() => {
    if (selectedId != null || selectedCableId != null) {
      setCmdTab("modify");
      setShowInspectorPanel(true);
    }
  }, [selectedId, selectedCableId]);

  // Live 60fps mouse-drag for 3D cable waypoints (LMB = X/Z plane, Shift+LMB = vertical Y height)
  useEffect(() => {
    if (!draggingCableWp) return;
    const onMove = (ev: PointerEvent) => {
      const st = draggingCableWpRef.current;
      const canvas = canvasRef.current;
      if (!st || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const cur = st.points[st.wpIdx];
      if (!cur) return;

      let nextPt: Vec3 = { ...cur };
      if (ev.shiftKey) {
        const dy = (st.startClientY - ev.clientY) * 0.018;
        nextPt = {
          ...cur,
          y: Number(Math.max(0.05, Math.min(30, st.baseY + dy)).toFixed(2)),
        };
      } else {
        const ray = unprojectScreenRay(sx, sy, rect.width, rect.height, vpMatrixRef.current);
        if (ray && Math.abs(ray.dir.y) > 1e-4) {
          const t = (cur.y - ray.origin.y) / ray.dir.y;
          if (t > 0.05 && t < 500) {
            nextPt = {
              x: Number((ray.origin.x + ray.dir.x * t).toFixed(2)),
              y: cur.y,
              z: Number((ray.origin.z + ray.dir.z * t).toFixed(2)),
            };
          }
        }
      }
      const nextPoints = st.points.map((p, i) => (i === st.wpIdx ? nextPt : p));
      const updated = { ...st, points: nextPoints };
      draggingCableWpRef.current = updated;
      setDraggingCableWp(updated);
    };
    const onUp = () => {
      const st = draggingCableWpRef.current;
      draggingCableWpRef.current = null;
      setDraggingCableWp(null);
      if (st) {
        void invoke("n3d_update_cable_points", {
          cableId: st.cableId,
          points: st.points,
          manualMode: true,
        }).then(() => {
          setStatusMsg(
            isFa
              ? "مسیر کابل سه‌بعدی با موس ویرایش شد (Ctrl+Z برای بازگشت)."
              : "3D cable waypoint updated (Ctrl+Z to undo).",
          );
          return refreshScene();
        });
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [draggingCableWp != null, isFa, refreshScene]);

  // Familiar 3D Shortcuts: W/E/R (Move/Rotate/Scale), H (Pan), F (Focus), Delete, Ctrl+Z (Undo), Ctrl+R/Y (Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const inInput =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement;
      if (inInput) return;

      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (e.code === "KeyZ" || k === "z")) {
        e.preventDefault();
        void invoke<boolean>(e.shiftKey ? "n3d_redo" : "n3d_undo").then(() => refreshScene());
        return;
      }
      if (ctrl && (e.code === "KeyR" || e.code === "KeyY" || k === "r" || k === "y")) {
        e.preventDefault();
        void invoke<boolean>("n3d_redo").then(() => refreshScene());
        return;
      }
      if (ctrl) return;
      if (e.key === "Escape") {
        setCameraViewId(null);
        setCableStartId(null);
        setManualWaypoints([]);
        setSelectedCableId(null);
        setWalkthrough(null);
        setTurntable(false);
        setPanToolActive(false);
        setBuilderType(null);
        return;
      }
      if (walkthrough) {
        const spd = e.shiftKey ? 0.6 : 0.3;
        const fx = Math.sin(walkthrough.yaw);
        const fz = Math.cos(walkthrough.yaw);
        const rx = Math.cos(walkthrough.yaw);
        const rz = -Math.sin(walkthrough.yaw);
        if (k === "w") { setWalkthrough((w) => w && { ...w, x: w.x + fx * spd, z: w.z + fz * spd }); return; }
        if (k === "s") { setWalkthrough((w) => w && { ...w, x: w.x - fx * spd, z: w.z - fz * spd }); return; }
        if (k === "d") { setWalkthrough((w) => w && { ...w, x: w.x - rx * spd, z: w.z - rz * spd }); return; }
        if (k === "a") { setWalkthrough((w) => w && { ...w, x: w.x + rx * spd, z: w.z + rz * spd }); return; }
        if (k === "e") { setWalkthrough((w) => w && { ...w, y: w.y + spd }); return; }
        if (k === "q") { setWalkthrough((w) => w && { ...w, y: Math.max(0.4, w.y - spd) }); return; }
      }
      if (k === "h") setPanToolActive((v) => !v);
      else if (k === "w") { setPanToolActive(false); setGizmoMode("move"); }
      else if (k === "e") { setPanToolActive(false); setGizmoMode("rotate"); }
      else if (k === "r") { setPanToolActive(false); setGizmoMode("scale"); }
      else if (k === "g") { setPanToolActive(false); setGizmoMode("free_move"); }
      else if (k === "t") { setPanToolActive(false); setGizmoMode("free_rotate"); }
      else if (k === "f") focusSelected();
      else if ((e.key === "Delete" || e.key === "Backspace") && selectedCableId != null) {
        e.preventDefault();
        void invoke("n3d_delete_cable", { cableId: selectedCableId }).then(() => {
          setSelectedCableId(null);
          return refreshScene();
        });
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId != null) {
        e.preventDefault();
        void invoke("n3d_delete_nodes", { ids: [selectedId] }).then(() => {
          setSelectedId(null);
          return refreshScene();
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusSelected, refreshScene, selectedCableId, selectedId, walkthrough]);

  // Viewport pointer interaction (Smooth Screen-Plane Pan, Orbit, and Exact Ray-Mesh Picking)
  const onCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isPan =
      e.button === 1 ||
      (e.button === 2 && e.shiftKey) ||
      (e.button === 0 && (e.shiftKey || panToolActive));
    const isOrbit = !isPan && (e.button === 2 || (e.button === 0 && e.altKey));

    if (isPan) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { mode: "pan", startX: e.clientX, startY: e.clientY, startCam: { ...camera, target: { ...camera.target } } };
      return;
    }
    if (isOrbit) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { mode: "orbit", startX: e.clientX, startY: e.clientY, startCam: { ...camera, target: { ...camera.target } } };
      return;
    }

    // Left-click: Exact Ray-Triangle Mesh Picking (click ANYWHERE on the 3D object!)
    if (e.button === 0 && scene && rendererRef.current) {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hitId = rendererRef.current.pickNode(
        sx,
        sy,
        rect.width,
        rect.height,
        vpMatrixRef.current,
        scene.nodes,
        meshKeysRef.current,
        equipVisualScale,
      );
      if (cableStartId != null) {
        if (hitId != null && hitId !== cableStartId) {
          if (cableRouteMode === "manual" && manualWaypoints.length > 0) {
            void invoke("n3d_add_cable_manual", {
              fromId: cableStartId,
              toId: hitId,
              cableType: cableType3D,
              waypoints: manualWaypoints,
            }).then(() => {
              setCableStartId(null);
              setManualWaypoints([]);
              setStatusMsg(isFa ? "کابل دستی سه‌بعدی با نقاط میانی ثبت شد." : "Manual 3D cable routed with custom waypoints.");
              return refreshScene();
            });
          } else {
            void invoke("n3d_add_cable", {
              fromId: cableStartId,
              toId: hitId,
              cableType: cableType3D,
              trayY: 2.75,
            }).then(() => {
              setCableStartId(null);
              setManualWaypoints([]);
              setStatusMsg(isFa ? "کابل سه‌بعدی روی سینی سقف مسیریابی شد (قابل ویرایش)." : "3D ceiling-tray cable routed (click cable to edit).");
              return refreshScene();
            });
          }
          return;
        }
        if (cableRouteMode === "manual") {
          const ray = unprojectScreenRay(sx, sy, rect.width, rect.height, vpMatrixRef.current);
          if (ray && Math.abs(ray.dir.y) > 1e-4) {
            const targetY = 2.75;
            const t = (targetY - ray.origin.y) / ray.dir.y;
            if (t > 0 && t < 300) {
              const wp: Vec3 = {
                x: Number((ray.origin.x + ray.dir.x * t).toFixed(2)),
                y: targetY,
                z: Number((ray.origin.z + ray.dir.z * t).toFixed(2)),
              };
              setManualWaypoints((prev) => [...prev, wp]);
              setStatusMsg(
                isFa
                  ? `نقطه میانی ${manualWaypoints.length + 1} اضافه شد — برای اتمام روی تجهیز مقصد کلیک کنید.`
                  : `Waypoint ${manualWaypoints.length + 1} added — click destination equipment to finish.`,
              );
              return;
            }
          }
        }
      }
      if (hitId != null) {
        setSelectedCableId(null);
        if ((gizmoMode === "free_move" || gizmoMode === "free_rotate") && scene) {
          const hitNode = scene.nodes.find((n) => n.id === hitId);
          if (hitNode && !hitNode.locked) {
            let grabOffset: Vec3 = { x: 0, y: 0, z: 0 };
            if (gizmoMode === "free_move") {
              const ray = unprojectScreenRay(sx, sy, rect.width, rect.height, vpMatrixRef.current);
              if (ray && Math.abs(ray.dir.y) > 1e-4) {
                const t = (hitNode.position.y - ray.origin.y) / ray.dir.y;
                if (t > 0.05 && t < 3500) {
                  grabOffset = {
                    x: hitNode.position.x - (ray.origin.x + ray.dir.x * t),
                    y: 0,
                    z: hitNode.position.z - (ray.origin.z + ray.dir.z * t),
                  };
                }
              }
            }
            dragRef.current = {
              mode: gizmoMode,
              startX: e.clientX,
              startY: e.clientY,
              startCam: { ...camera },
              startNode: {
                ...hitNode,
                position: { ...hitNode.position },
                rotation_deg: { ...hitNode.rotation_deg },
                scale: { ...hitNode.scale },
              },
              grabOffset,
            };
          }
        }
      }
      setSelectedId(hitId);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d.mode === "none") return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.mode === "orbit") {
      if (walkthrough) {
        setWalkthrough((w) =>
          w ? { ...w, yaw: w.yaw - dx * 0.0005, pitch: Math.max(-1.1, Math.min(1.1, w.pitch - dy * 0.0005)) } : null,
        );
        return;
      }
      setCamera({
        ...d.startCam,
        yaw: d.startCam.yaw - dx * 0.008,
        pitch: Math.max(-1.54, Math.min(1.54, d.startCam.pitch + dy * 0.008)),
      });
    } else if (d.mode === "pan") {
      // Exact camera screen-plane basis vectors (works cleanly in TOP, FRONT, LEFT, RIGHT, and ISO!)
      const s = d.startCam.distance * 0.0018;
      const cosY = Math.cos(d.startCam.yaw);
      const sinY = Math.sin(d.startCam.yaw);
      const cosP = Math.cos(d.startCam.pitch);
      const sinP = Math.sin(d.startCam.pitch);

      // Camera right = (cosY, 0, -sinY)
      const rx = cosY;
      const ry = 0;
      const rz = -sinY;

      // Camera up = (-sinY * sinP, cosP, -cosY * sinP)
      const ux = -sinY * sinP;
      const uy = cosP;
      const uz = -cosY * sinP;

      setCamera({
        ...d.startCam,
        target: {
          x: d.startCam.target.x - dx * s * rx + dy * s * ux,
          y: d.startCam.target.y - dx * s * ry + dy * s * uy,
          z: d.startCam.target.z - dx * s * rz + dy * s * uz,
        },
      });
    } else if (d.mode === "free_move" && d.startNode) {
      const canvas = canvasRef.current;
      const pos = { ...d.startNode.position };
      if (e.shiftKey) {
        const yScale = Math.max(0.015, camera.distance * 0.0022);
        pos.y = Number((d.startNode.position.y - dy * yScale).toFixed(2));
      } else if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const ray = unprojectScreenRay(sx, sy, rect.width, rect.height, vpMatrixRef.current);
        if (ray && Math.abs(ray.dir.y) > 1e-4) {
          const t = (d.startNode.position.y - ray.origin.y) / ray.dir.y;
          if (t > 0.05 && t < 3500) {
            const off = d.grabOffset ?? { x: 0, y: 0, z: 0 };
            pos.x = Number((ray.origin.x + ray.dir.x * t + off.x).toFixed(2));
            pos.z = Number((ray.origin.z + ray.dir.z * t + off.z).toFixed(2));
          }
        }
      }
      setScene((prev) =>
        prev
          ? {
              ...prev,
              nodes: prev.nodes.map((n) => (n.id === d.startNode!.id ? { ...n, position: pos } : n)),
            }
          : prev,
      );
    } else if (d.mode === "free_rotate" && d.startNode) {
      const rot = { ...d.startNode.rotation_deg };
      rot.y = Number((d.startNode.rotation_deg.y + dx * 0.7).toFixed(1));
      if (!e.shiftKey) {
        rot.x = Number((d.startNode.rotation_deg.x + dy * 0.5).toFixed(1));
      }
      setScene((prev) =>
        prev
          ? {
              ...prev,
              nodes: prev.nodes.map((n) => (n.id === d.startNode!.id ? { ...n, rotation_deg: rot } : n)),
            }
          : prev,
      );
    } else if (d.mode === "gizmo" && d.startNode && d.axis) {
      const moveScale = Math.max(0.02, camera.distance * 0.0022);
      const delta = (dx - dy) * moveScale;
      const rotDelta = (dx - dy) * 0.7;
      const pos = { ...d.startNode.position };
      const rot = { ...d.startNode.rotation_deg };
      const sc = { ...d.startNode.scale };
      if (gizmoMode === "move" || gizmoMode === "free_move") {
        pos[d.axis] = Number((pos[d.axis] + delta).toFixed(2));
      } else if (gizmoMode === "rotate" || gizmoMode === "free_rotate") {
        rot[d.axis] = Number((rot[d.axis] + rotDelta).toFixed(1));
      } else {
        sc[d.axis] = Number(Math.max(0.1, sc[d.axis] + (dx - dy) * 0.008).toFixed(2));
      }
      setScene((prev) =>
        prev
          ? {
              ...prev,
              nodes: prev.nodes.map((n) =>
                n.id === d.startNode!.id ? { ...n, position: pos, rotation_deg: rot, scale: sc } : n,
              ),
            }
          : prev,
      );
    }
  };

  const onPointerUp = async () => {
    const d = dragRef.current;
    if ((d.mode === "gizmo" || d.mode === "free_move" || d.mode === "free_rotate") && d.startNode) {
      const latest = scene?.nodes.find((n) => n.id === d.startNode!.id);
      if (latest) {
        await commitTransform(latest, latest.position, latest.rotation_deg, latest.scale);
      }
    }
    dragRef.current.mode = "none";
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    setCamera((c) => ({ ...c, distance: Math.max(1.0, Math.min(1500, c.distance * factor)) }));
  };

  // Compute screen-space 3D Gizmo overlay for selected node
  const gizmoOverlay = useMemo(() => {
    if (!selectedNode || !selectedNode.visible) return null;
    const o = projectToScreen(selectedNode.position, vpMatrixRef.current, canvasSize.w, canvasSize.h);
    if (!o.visible) return null;
    const axisLen = Math.max(1.0, camera.distance * 0.14);
    const px = projectToScreen(
      { x: selectedNode.position.x + axisLen, y: selectedNode.position.y, z: selectedNode.position.z },
      vpMatrixRef.current,
      canvasSize.w,
      canvasSize.h,
    );
    const py = projectToScreen(
      { x: selectedNode.position.x, y: selectedNode.position.y + axisLen, z: selectedNode.position.z },
      vpMatrixRef.current,
      canvasSize.w,
      canvasSize.h,
    );
    const pz = projectToScreen(
      { x: selectedNode.position.x, y: selectedNode.position.y, z: selectedNode.position.z + axisLen },
      vpMatrixRef.current,
      canvasSize.w,
      canvasSize.h,
    );
    return { o, px, py, pz };
  }, [camera, canvasSize, selectedNode, renderTick]);

  const uFactor = UNIT_FACTORS[unit3d];
  const toDisplayUnit = (meters: number) => Number((meters * uFactor).toFixed(unit3d === "mm" ? 0 : 2));
  const fromDisplayUnit = (val: number) => val / uFactor;

  const selectedTex = selectedNode ? nodeTextures[selectedNode.id] : undefined;

  return (
    <div
      className="drafting-shell"
      onPointerMove={onPointerMove}
      onPointerUp={() => void onPointerUp()}
    >
      {/* Hidden File Input for Custom 3D Object Texture Import */}
      <input
        ref={textureInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp"
        style={{ display: "none" }}
        onChange={handleTextureFileSelected}
      />
      <input
        ref={scene3dInputRef}
        type="file"
        accept=".nodera3d,.json,application/json"
        style={{ display: "none" }}
        onChange={(e) => void handleOpenScene3dSelected(e)}
      />

      {/* Top 3ds Max-Style Slim Main Toolbar */}
      <div className="drafting-ribbon">
        <div className="max-toolbar">
          <div className="max-toolbar-group">
            <button
              className="btn"
              disabled={!scene?.can_undo}
              title={isFa ? "بازگشت (Ctrl+Z)" : "Undo (Ctrl+Z)"}
              onClick={() => void invoke("n3d_undo").then(() => refreshScene())}
            >
              ↶
            </button>
            <button
              className="btn"
              disabled={!scene?.can_redo}
              title={isFa ? "تکرار (Ctrl+R)" : "Redo (Ctrl+R)"}
              onClick={() => void invoke("n3d_redo").then(() => refreshScene())}
            >
              ↷
            </button>
          </div>

          <div className="max-toolbar-group">
            <button
              className={`btn ${panToolActive ? "active" : ""}`}
              title={isFa ? "جابجایی دوربین (H)" : "Pan (H)"}
              onClick={() => setPanToolActive((v) => !v)}
            >
              ✋ {isFa ? "جابجایی" : "Pan"}
            </button>
            <button
              className={`btn ${!panToolActive && gizmoMode === "move" ? "active" : ""}`}
              title={isFa ? "انتقال محوری (W)" : "Axis Move (W)"}
              onClick={() => { setPanToolActive(false); setGizmoMode("move"); }}
            >
              ✥ {isFa ? "انتقال" : "Move"}
            </button>
            <button
              className={`btn ${!panToolActive && gizmoMode === "free_move" ? "active" : ""}`}
              title={isFa ? "جابجایی آزاد با موس (G) — Shift+درگ برای ارتفاع Y" : "Free Move (G) — Shift+Drag for Y"}
              onClick={() => {
                setPanToolActive(false);
                setGizmoMode("free_move");
                setStatusMsg(isFa ? "حالت جابجایی آزاد فعال شد: روی هر جسم درگ کنید (Shift = ارتفاع Y)" : "Free Move active: drag any object freely (Shift = Y height)");
              }}
            >
              ⊹ {isFa ? "آزاد" : "Free Move"}
            </button>
            <button
              className={`btn ${!panToolActive && gizmoMode === "rotate" ? "active" : ""}`}
              title={isFa ? "چرخش محوری (E)" : "Axis Rotate (E)"}
              onClick={() => { setPanToolActive(false); setGizmoMode("rotate"); }}
            >
              ↻ {isFa ? "چرخش" : "Rotate"}
            </button>
            <button
              className={`btn ${!panToolActive && gizmoMode === "free_rotate" ? "active" : ""}`}
              title={isFa ? "چرخش آزاد با موس (T) — Shift برای چرخش افقی" : "Free Rotate (T) — Shift for Yaw only"}
              onClick={() => {
                setPanToolActive(false);
                setGizmoMode("free_rotate");
                setStatusMsg(isFa ? "حالت چرخش آزاد فعال شد: روی هر جسم درگ کنید (Shift = فقط چرخش افقی)" : "Free Rotate active: drag any object to rotate freely (Shift = Yaw only)");
              }}
            >
              ⟳ {isFa ? "چرخش آزاد" : "Free Rot"}
            </button>
            <button
              className={`btn ${!panToolActive && gizmoMode === "scale" ? "active" : ""}`}
              title={isFa ? "مقیاس (R)" : "Scale (R)"}
              onClick={() => { setPanToolActive(false); setGizmoMode("scale"); }}
            >
              ⤢ {isFa ? "مقیاس" : "Scale"}
            </button>
          </div>

          <div className="max-toolbar-group">
            <select
              className="select"
              value={displayMode}
              onChange={(e) => setDisplayMode(e.target.value as DisplayMode3D)}
              title={isFa ? "حالت نمایش سه‌بعدی" : "Viewport Shading"}
            >
              <option value="shaded_edges">{isFa ? "سایه‌دار + لبه" : "Shaded + Edges"}</option>
              <option value="shaded">{isFa ? "سایه‌دار" : "Shaded"}</option>
              <option value="wireframe">{isFa ? "سیمی" : "Wireframe"}</option>
              <option value="xray">{isFa ? "شفاف" : "X-Ray"}</option>
            </select>
            <select
              className="select"
              value={scaleLabel}
              onChange={(e) => {
                const next = e.target.value;
                setScaleLabel(next);
                void invoke("n3d_set_model_scale", { scale: parseScaleFactor(next) });
              }}
              title={isFa ? "مقیاس مدل (متراژ کابل‌ها بر این اساس محاسبه می‌شود)" : "Model Scale (cable lengths multiply by this scale)"}
            >
              {SCALE_OPTIONS.map((sc) => (
                <option key={sc} value={sc}>{isFa ? `مقیاس ${sc}` : `Scale ${sc}`}</option>
              ))}
            </select>
            <button className={`btn ${camera.ortho ? "active" : ""}`} onClick={() => setCamera((c) => ({ ...c, ortho: !c.ortho }))}>
              {camera.ortho ? "Ortho" : "Persp"}
            </button>
            <button className={`btn ${showGrid ? "active" : ""}`} onClick={() => setShowGrid((v) => !v)}>
              # {isFa ? "شبکه" : "Grid"}
            </button>
            <button className="btn" onClick={focusSelected} title={isFa ? "فوکوس (F)" : "Focus (F)"}>
              ⌖ {isFa ? "فوکوس" : "Focus"}
            </button>
          </div>

          <div className="max-toolbar-group">
            <select
              className="select"
              value={fovMode}
              onChange={(e) => setFovMode(e.target.value as FovDisplayMode3D)}
              title={isFa ? "حالت نمایش مخروط زاویه دید دوربین‌ها" : "3D Camera FOV Cone Display Mode"}
            >
              <option value="color">🔦 {isFa ? "مخروط: رنگی" : "FOV: Color"}</option>
              <option value="selected">🎯 {isFa ? "مخروط: انتخاب‌شده" : "FOV: Selected"}</option>
              <option value="wireframe">📐 {isFa ? "مخروط: خطی" : "FOV: Wire"}</option>
              <option value="off">🚫 {isFa ? "مخروط: خاموش" : "FOV: Off"}</option>
            </select>
            <select
              className="select"
              value={equipVisualScale}
              onChange={(e) => setEquipVisualScale(Number(e.target.value))}
              title={isFa ? "مقیاس نمایش تجهیزات سه‌بعدی برای دید بهتر" : "3D Equipment Visual Size"}
            >
              <option value={1}>📦 {isFa ? "تجهیزات: ۱× (واقعی)" : "Equip: 1×"}</option>
              <option value={2}>📦 {isFa ? "تجهیزات: ۲×" : "Equip: 2×"}</option>
              <option value={2.5}>📦 {isFa ? "تجهیزات: ۲.۵× (پیشنهادی)" : "Equip: 2.5×"}</option>
              <option value={3.5}>📦 {isFa ? "تجهیزات: ۳.۵× (بزرگ)" : "Equip: 3.5×"}</option>
              <option value={5}>📦 {isFa ? "تجهیزات: ۵× (استادیوم)" : "Equip: 5×"}</option>
            </select>
            <select
              className="select"
              value={cableType3D}
              onChange={(e) => setCableType3D(e.target.value)}
              title={isFa ? "نوع کابل سه‌بعدی (هم‌تراز با نقشه)" : "3D Cable Type (Matches Map)"}
            >
              <option value="Cat6 PoE">🟢 Cat6 PoE</option>
              <option value="Cat6">🔵 Cat6 (1G)</option>
              <option value="Cat6A">💠 Cat6A (10G)</option>
              <option value="Cat5e">🔷 Cat5e</option>
              <option value="Fiber SM">🟡 Fiber SM (OS2)</option>
              <option value="Fiber MM">🩵 Fiber MM (OM3/4)</option>
              <option value="Power">🔴 Power (AC/DC)</option>
              <option value="Coaxial">⚪ Coaxial</option>
              <option value="Console">🟠 Console</option>
              <option value="USB">🟣 USB 3.0</option>
              <option value="Wi-Fi">📡 Wireless Wi-Fi</option>
              <option value="Wireless PtP">📶 Wireless PtP</option>
            </select>
            <select
              className="select"
              value={cableRouteMode}
              onChange={(e) => setCableRouteMode(e.target.value as "auto" | "manual")}
              title={isFa ? "حالت مسیریابی کابل سه‌بعدی" : "3D Cable Routing Mode"}
            >
              <option value="auto">🔌 {isFa ? "کابل خودکار" : "Auto Cable"}</option>
              <option value="manual">✏ {isFa ? "کابل دستی" : "Manual Cable"}</option>
            </select>
            <button
              className={`btn ${cableStartId != null ? "active" : ""}`}
              onClick={() => {
                if (cableStartId != null) {
                  setCableStartId(null);
                  setManualWaypoints([]);
                } else if (selectedId != null) {
                  setCableStartId(selectedId);
                  setManualWaypoints([]);
                  setStatusMsg(
                    cableRouteMode === "manual"
                      ? isFa
                        ? "نقاط میانی مسیر را در صحنه کلیک کنید و در پایان روی تجهیز مقصد کلیک کنید."
                        : "Click intermediate waypoints in the scene, then click destination equipment."
                      : isFa
                        ? "روی تجهیز مقصد کلیک کنید تا کابل کشیده شود (با موس قابل درگ و ویرایش است)."
                        : "Click destination equipment to route cable (draggable with mouse).",
                  );
                } else {
                  setStatusMsg(isFa ? "ابتدا تجهیز مبدا را انتخاب کنید." : "Select source equipment first.");
                }
              }}
            >
              🔌 {cableStartId != null ? (isFa ? "لغو" : "Cancel") : isFa ? "رسم کابل" : "Draw Cable"}
            </button>
            <button className={`btn ${showLabels ? "active" : ""}`} onClick={() => setShowLabels((v) => !v)}>
              🏷 {isFa ? "برچسب" : "Labels"}
            </button>
          </div>

          <div className="max-toolbar-group" style={{ marginInlineStart: "auto" }}>
            <button
              className={`nodera-panel-toggle-btn ${showExplorerPanel ? "active" : ""}`}
              onClick={() => setShowExplorerPanel((v) => !v)}
              title={isFa ? "نمایش/مخفی کردن لیست صحنه" : "Toggle Scene Explorer"}
            >
              ☰ {isFa ? "صحنه" : "Scene"}
            </button>
            <button
              className={`nodera-panel-toggle-btn ${showInspectorPanel ? "active" : ""}`}
              onClick={() => setShowInspectorPanel((v) => !v)}
              title={isFa ? "نمایش/مخفی کردن پنل فرمان" : "Toggle Command Panel"}
            >
              ◧ {isFa ? "پنل فرمان" : "Command"}
            </button>
          </div>
        </div>

        {/* Parametric Dimensions Bar before placing Wall / Stairs / Column / Floor / Primitives */}
        {builderType && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 10,
              padding: "7px 14px",
              background: isDark ? "rgba(22, 139, 255, 0.14)" : "rgba(22, 139, 255, 0.08)",
              borderTop: "1px solid var(--border)",
              fontSize: 12,
            }}
          >
            <strong style={{ color: "var(--accent)" }}>
              {isFa ? "تنظیم ابعاد" : "Configure Dimensions"} ({unit3d}):
            </strong>

            {builderType === "wall" && (
              <>
                <label className="drafting-inline-field">
                  <span>{isFa ? "طول:" : "Length:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.length)} onChange={(e) => setBuilderParams((p) => ({ ...p, length: Math.max(0.1, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "ارتفاع:" : "Height:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.height)} onChange={(e) => setBuilderParams((p) => ({ ...p, height: Math.max(0.1, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "ضخامت:" : "Thickness:"}</span>
                  <input type="number" step="0.05" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.thickness)} onChange={(e) => setBuilderParams((p) => ({ ...p, thickness: Math.max(0.05, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
              </>
            )}

            {builderType === "floor_slab" && (
              <>
                <label className="drafting-inline-field">
                  <span>{isFa ? "طول (X):" : "Width:"}</span>
                  <input type="number" step="0.2" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.width)} onChange={(e) => setBuilderParams((p) => ({ ...p, width: Math.max(0.2, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "عرض (Z):" : "Depth:"}</span>
                  <input type="number" step="0.2" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.depth)} onChange={(e) => setBuilderParams((p) => ({ ...p, depth: Math.max(0.2, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "ضخامت:" : "Thickness:"}</span>
                  <input type="number" step="0.04" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.thickness)} onChange={(e) => setBuilderParams((p) => ({ ...p, thickness: Math.max(0.04, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
              </>
            )}

            {builderType === "column" && (
              <>
                <label className="drafting-inline-field">
                  <span>{isFa ? "عرض (X):" : "Width:"}</span>
                  <input type="number" step="0.05" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.width)} onChange={(e) => setBuilderParams((p) => ({ ...p, width: Math.max(0.1, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "عمق (Z):" : "Depth:"}</span>
                  <input type="number" step="0.05" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.depth)} onChange={(e) => setBuilderParams((p) => ({ ...p, depth: Math.max(0.1, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "ارتفاع (Y):" : "Height:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.height)} onChange={(e) => setBuilderParams((p) => ({ ...p, height: Math.max(0.2, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
              </>
            )}

            {builderType === "stairs" && (
              <>
                <label className="drafting-inline-field">
                  <span>{isFa ? "عرض:" : "Width:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 66 }} value={toDisplayUnit(builderParams.width)} onChange={(e) => setBuilderParams((p) => ({ ...p, width: Math.max(0.4, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "طول مسیر:" : "Run:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 66 }} value={toDisplayUnit(builderParams.totalRun)} onChange={(e) => setBuilderParams((p) => ({ ...p, totalRun: Math.max(0.5, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "ارتفاع کل:" : "Height:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 66 }} value={toDisplayUnit(builderParams.height)} onChange={(e) => setBuilderParams((p) => ({ ...p, height: Math.max(0.4, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "تعداد پله:" : "Steps:"}</span>
                  <input type="number" step="1" min="2" max="40" className="select" style={{ width: 58 }} value={builderParams.steps} onChange={(e) => setBuilderParams((p) => ({ ...p, steps: Math.max(2, Math.min(40, Math.round(Number(e.target.value) || 2))) }))} />
                </label>
              </>
            )}

            {(builderType === "box" || builderType === "pyramid") && (
              <>
                <label className="drafting-inline-field">
                  <span>{isFa ? "طول:" : "W:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 68 }} value={toDisplayUnit(builderParams.width)} onChange={(e) => setBuilderParams((p) => ({ ...p, width: Math.max(0.1, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "عرض:" : "D:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 68 }} value={toDisplayUnit(builderParams.depth)} onChange={(e) => setBuilderParams((p) => ({ ...p, depth: Math.max(0.1, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "ارتفاع:" : "H:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 68 }} value={toDisplayUnit(builderParams.height)} onChange={(e) => setBuilderParams((p) => ({ ...p, height: Math.max(0.1, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
              </>
            )}

            {(builderType === "cylinder" || builderType === "cone") && (
              <>
                <label className="drafting-inline-field">
                  <span>{isFa ? "شعاع:" : "Radius:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 68 }} value={toDisplayUnit(builderParams.radius)} onChange={(e) => setBuilderParams((p) => ({ ...p, radius: Math.max(0.05, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "ارتفاع:" : "Height:"}</span>
                  <input type="number" step="0.1" className="select" style={{ width: 68 }} value={toDisplayUnit(builderParams.height)} onChange={(e) => setBuilderParams((p) => ({ ...p, height: Math.max(0.1, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
              </>
            )}

            {builderType === "sphere" && (
              <label className="drafting-inline-field">
                <span>{isFa ? "شعاع:" : "Radius:"}</span>
                <input type="number" step="0.1" className="select" style={{ width: 72 }} value={toDisplayUnit(builderParams.radius)} onChange={(e) => setBuilderParams((p) => ({ ...p, radius: Math.max(0.05, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
              </label>
            )}

            {builderType === "plane" && (
              <>
                <label className="drafting-inline-field">
                  <span>{isFa ? "طول:" : "Width:"}</span>
                  <input type="number" step="0.2" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.width)} onChange={(e) => setBuilderParams((p) => ({ ...p, width: Math.max(0.2, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
                <label className="drafting-inline-field">
                  <span>{isFa ? "عرض:" : "Depth:"}</span>
                  <input type="number" step="0.2" className="select" style={{ width: 70 }} value={toDisplayUnit(builderParams.depth)} onChange={(e) => setBuilderParams((p) => ({ ...p, depth: Math.max(0.2, fromDisplayUnit(Number(e.target.value) || 0)) }))} />
                </label>
              </>
            )}

            <button className="btn net-bridge" onClick={() => void confirmBuilderAdd()}>
              ✓ {isFa ? "افزودن به صحنه" : "Add to Scene"}
            </button>
            <button className="btn" onClick={() => setBuilderType(null)}>
              {isFa ? "انصراف" : "Cancel"}
            </button>
          </div>
        )}
      </div>

      {/* Body: Left Scene Explorer | Center WebGL2 Viewport | Right Properties & Material Editor */}
      <div className="drafting-body">
        {/* Left Panel: Collapsible 3ds Max Scene Explorer (Objects + Cables + Search) */}
        <aside
          className={`drafting-panel ${showExplorerPanel ? "" : "collapsed"}`}
          style={{ width: 224, borderInlineStart: "none", borderInlineEnd: "1px solid var(--border)" }}
        >
          <div className="drafting-panel-header">
            <span>{isFa ? "صحنه (Scene Explorer)" : "Scene Explorer"}</span>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>
              {(scene?.nodes.length ?? 0) + (scene?.cables.length ?? 0)}
            </span>
          </div>
          <div style={{ padding: "6px 8px", borderBottom: "1px solid var(--border)" }}>
            <input
              className="input"
              placeholder={isFa ? "جستجو در صحنه..." : "Search scene..."}
              value={explorerSearch}
              onChange={(e) => setExplorerSearch(e.target.value)}
              style={{ width: "100%", fontSize: 11.5, padding: "4px 8px" }}
            />
          </div>
          <div className="drafting-layer-list">
            {(scene?.cables ?? []).length > 0 && (
              <div style={{ padding: "4px 8px", fontSize: 10.5, fontWeight: 700, color: "var(--muted)" }}>
                🔌 {isFa ? `کابل‌ها (${scene?.cables.length ?? 0})` : `Cables (${scene?.cables.length ?? 0})`}
              </div>
            )}
            {(scene?.cables ?? [])
              .filter((c) => !explorerSearch.trim() || `cable ${c.id} ${c.cable_type}`.toLowerCase().includes(explorerSearch.toLowerCase()))
              .map((c) => (
                <div
                  key={`exp-cab-${c.id}`}
                  className={`drafting-layer-row ${selectedCableId === c.id ? "current" : ""}`}
                  onClick={() => {
                    setSelectedCableId(c.id);
                    setSelectedId(null);
                    setCmdTab("modify");
                    setShowInspectorPanel(true);
                  }}
                >
                  <span className="drafting-layer-name">
                    🔌 {isFa ? `کابل #${c.id}` : `Cable #${c.id}`} ({(c.length_m * scaleFactor).toFixed(1)}m)
                  </span>
                </div>
              ))}
            <div style={{ padding: "4px 8px", fontSize: 10.5, fontWeight: 700, color: "var(--muted)" }}>
              🧊 {isFa ? `اجسام (${scene?.nodes.length ?? 0})` : `Objects (${scene?.nodes.length ?? 0})`}
            </div>
            {(scene?.nodes ?? [])
              .filter((n) => !explorerSearch.trim() || n.name.toLowerCase().includes(explorerSearch.toLowerCase()))
              .map((n) => (
              <div
                key={n.id}
                className={`drafting-layer-row ${selectedId === n.id ? "current" : ""}`}
                onClick={() => {
                  setSelectedId(n.id);
                  setSelectedCableId(null);
                }}
              >
                <span className="drafting-layer-name">🧊 {n.name}</span>
                <button
                  className={`mini-flag ${n.visible ? "on" : ""}`}
                  title="Visibility"
                  onClick={(e) => {
                    e.stopPropagation();
                    void invoke("n3d_toggle_node_flag", { id: n.id, field: "visible" }).then(() => refreshScene());
                  }}
                >
                  {n.visible ? "👁" : "—"}
                </button>
                <button
                  className="mini-flag"
                  title="Duplicate"
                  onClick={(e) => {
                    e.stopPropagation();
                    void invoke<SceneNode>("n3d_duplicate_node", { id: n.id }).then((copy) => {
                      setSelectedId(copy.id);
                      return refreshScene();
                    });
                  }}
                >
                  ❐
                </button>
                <button
                  className="mini-flag warn"
                  title="Delete"
                  onClick={(e) => {
                    e.stopPropagation();
                    void invoke("n3d_delete_nodes", { ids: [n.id] }).then(() => {
                      if (selectedId === n.id) setSelectedId(null);
                      return refreshScene();
                    });
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </aside>

        {/* Center WebGL2 Viewport */}
        <div className="drafting-canvas-wrap">
          {glError && (
            <div style={{ position: "absolute", inset: 16, zIndex: 10, padding: 14, background: "var(--panel)", border: "1px solid var(--danger)", borderRadius: 10 }}>
              WebGL2 Error: {glError}
            </div>
          )}
          <canvas
            ref={canvasRef}
            style={{ display: "block", width: "100%", height: "100%", cursor: panToolActive ? "grab" : "default" }}
            onPointerDown={onCanvasPointerDown}
            onWheel={onWheel}
            onContextMenu={(e) => e.preventDefault()}
          />

          {/* Milestone 3 SVG Projection Overlay */}
          {scene && (
            <svg
              width={canvasSize.w}
              height={canvasSize.h}
              style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
            >
              {/* 1. Ray-Cast Blind-Spot & Coverage Heatmap */}
              {coverage &&
                coverage.cells.map((cell, idx) => {
                  const p = projectToScreen({ x: cell.x, y: 0.04, z: cell.z }, vpMatrixRef.current, canvasSize.w, canvasSize.h);
                  if (!p.visible) return null;
                  const fill =
                    cell.camera_count === 0
                      ? "rgba(239, 68, 68, 0.36)"
                      : cell.camera_count === 1
                        ? "rgba(34, 197, 94, 0.38)"
                        : "rgba(0, 229, 229, 0.45)";
                  return <circle key={idx} cx={p.x} cy={p.y} r={5} fill={fill} />;
                })}

              {/* 2. Distinct Color-Coded 3D Camera FOV Cones (Clear, Non-Overlapping Visual Hierarchy) */}
              {fovMode !== "off" &&
                cameraViewId == null &&
                scene.nodes
                  .filter((n) => n.visible && isCameraNode(n))
                  .map((cam, camIdx) => {
                    const isSelectedCam = cam.id === selectedId;
                    const anyCamSelected =
                      selectedNode != null && isCameraNode(selectedNode);
                    if (fovMode === "selected" && anyCamSelected && !isSelectedCam) {
                      return null;
                    }
                    const o = projectToScreen(cam.position, vpMatrixRef.current, canvasSize.w, canvasSize.h);
                    if (!o.visible) return null;
                    const pal = FOV_CAMERA_PALETTE[camIdx % FOV_CAMERA_PALETTE.length];
                    const range = Math.max(2, cam.meta?.range_m ?? 10);
                    const fov = cam.meta?.fov_deg ?? 78;
                    const yaw = (cam.rotation_deg.y * Math.PI) / 180;
                    const tilt = ((cam.meta?.tilt_deg ?? -18) * Math.PI) / 180;

                    const fillAlpha =
                      fovMode === "wireframe"
                        ? 0
                        : isSelectedCam
                          ? 0.24
                          : anyCamSelected
                            ? 0.03
                            : 0.08;
                    const strokeAlpha = isSelectedCam ? 0.98 : anyCamSelected ? 0.28 : 0.78;
                    const strokeW = isSelectedCam ? 2.4 : 1.45;
                    const fillCss = fillAlpha > 0 ? `rgba(${pal.fill}, ${fillAlpha})` : "none";
                    const strokeCss = `rgba(${pal.fill}, ${strokeAlpha})`;

                    if (fov >= 350) {
                      const ringPts: string[] = [];
                      for (let i = 0; i < 24; i++) {
                        const a = (i / 24) * Math.PI * 2;
                        const wp = {
                          x: cam.position.x + Math.cos(a) * range,
                          y: 0.08,
                          z: cam.position.z + Math.sin(a) * range,
                        };
                        const sp = projectToScreen(wp, vpMatrixRef.current, canvasSize.w, canvasSize.h);
                        if (sp.visible) ringPts.push(`${sp.x},${sp.y}`);
                      }
                      return (
                        <g key={`fov-${cam.id}`}>
                          <polygon
                            points={ringPts.join(" ")}
                            fill={fillCss}
                            stroke={strokeCss}
                            strokeDasharray={isSelectedCam ? undefined : "6 3"}
                            strokeWidth={strokeW}
                          />
                          <circle cx={o.x} cy={o.y} r={isSelectedCam ? 5 : 3.5} fill={pal.stroke} />
                        </g>
                      );
                    }

                    const halfH = ((fov * 0.5) * Math.PI) / 180;
                    const halfV = halfH * 0.55;
                    const corners = [
                      { yw: yaw - halfH, pt: tilt + halfV },
                      { yw: yaw + halfH, pt: tilt + halfV },
                      { yw: yaw + halfH, pt: tilt - halfV },
                      { yw: yaw - halfH, pt: tilt - halfV },
                    ].map(({ yw, pt }) => {
                      const cy = Math.max(0.05, cam.position.y + Math.sin(pt) * range);
                      return projectToScreen(
                        {
                          x: cam.position.x + Math.sin(yw) * Math.cos(pt) * range,
                          y: cy,
                          z: cam.position.z + Math.cos(yw) * Math.cos(pt) * range,
                        },
                        vpMatrixRef.current,
                        canvasSize.w,
                        canvasSize.h,
                      );
                    });
                    if (corners.some((c) => !c.visible)) return null;

                    const groundLeft = projectToScreen(
                      {
                        x: cam.position.x + Math.sin(yaw - halfH) * range,
                        y: 0.06,
                        z: cam.position.z + Math.cos(yaw - halfH) * range,
                      },
                      vpMatrixRef.current,
                      canvasSize.w,
                      canvasSize.h,
                    );
                    const groundRight = projectToScreen(
                      {
                        x: cam.position.x + Math.sin(yaw + halfH) * range,
                        y: 0.06,
                        z: cam.position.z + Math.cos(yaw + halfH) * range,
                      },
                      vpMatrixRef.current,
                      canvasSize.w,
                      canvasSize.h,
                    );
                    const groundOrigin = projectToScreen(
                      { x: cam.position.x, y: 0.06, z: cam.position.z },
                      vpMatrixRef.current,
                      canvasSize.w,
                      canvasSize.h,
                    );

                    const badgeX = (o.x + corners[2].x + corners[3].x) / 3;
                    const badgeY = (o.y + corners[2].y + corners[3].y) / 3;
                    const shortTag = `C${camIdx + 1} • ${Math.round(fov)}°`;

                    return (
                      <g key={`fov-${cam.id}`}>
                        {groundLeft.visible && groundRight.visible && groundOrigin.visible && (
                          <polygon
                            points={`${groundOrigin.x},${groundOrigin.y} ${groundLeft.x},${groundLeft.y} ${groundRight.x},${groundRight.y}`}
                            fill={fillCss}
                            stroke={strokeCss}
                            strokeDasharray="5 3"
                            strokeWidth={isSelectedCam ? 1.8 : 1.1}
                          />
                        )}
                        <polygon
                          points={`${o.x},${o.y} ${corners[0].x},${corners[0].y} ${corners[1].x},${corners[1].y}`}
                          fill={fillCss}
                          stroke={strokeCss}
                          strokeWidth={strokeW}
                        />
                        <polygon
                          points={`${o.x},${o.y} ${corners[2].x},${corners[2].y} ${corners[3].x},${corners[3].y}`}
                          fill={fillCss}
                          stroke={strokeCss}
                          strokeWidth={strokeW}
                        />
                        <line x1={o.x} y1={o.y} x2={corners[0].x} y2={corners[0].y} stroke={strokeCss} strokeWidth={strokeW} />
                        <line x1={o.x} y1={o.y} x2={corners[1].x} y2={corners[1].y} stroke={strokeCss} strokeWidth={strokeW} />
                        <line x1={o.x} y1={o.y} x2={corners[2].x} y2={corners[2].y} stroke={strokeCss} strokeWidth={strokeW} />
                        <line x1={o.x} y1={o.y} x2={corners[3].x} y2={corners[3].y} stroke={strokeCss} strokeWidth={strokeW} />
                        <polygon
                          points={corners.map((c) => `${c.x},${c.y}`).join(" ")}
                          fill="none"
                          stroke={strokeCss}
                          strokeDasharray="4 3"
                          strokeWidth={isSelectedCam ? 1.8 : 1.1}
                        />
                        <circle cx={o.x} cy={o.y} r={isSelectedCam ? 5 : 3.5} fill={pal.stroke} stroke="#ffffff" strokeWidth={1} />
                        {(isSelectedCam || !anyCamSelected) && (
                          <g>
                            <rect
                              x={badgeX - 30}
                              y={badgeY - 9}
                              width={60}
                              height={16}
                              rx={4}
                              fill="rgba(11, 14, 22, 0.82)"
                              stroke={pal.stroke}
                              strokeWidth={1}
                            />
                            <text
                              x={badgeX}
                              y={badgeY + 2}
                              textAnchor="middle"
                              fontSize={9.5}
                              fontWeight={700}
                              fill={pal.stroke}
                            >
                              {shortTag}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}

              {/* 2b. Floating 3D Switch Badges (Main/Core Switch + Selected Switch Topology) */}
              {scene.nodes
                .filter((n) => n.visible && isSwitchNode(n) && (n.meta?.is_main_switch || n.id === selectedId || n.meta?.parent_switch_id))
                .map((sw) => {
                  const sp = projectToScreen(
                    { x: sw.position.x, y: sw.position.y + 0.55 * equipVisualScale, z: sw.position.z },
                    vpMatrixRef.current,
                    canvasSize.w,
                    canvasSize.h,
                  );
                  if (!sp.visible) return null;
                  const swName = sw.meta?.label || sw.name;
                  const isMain = Boolean(sw.meta?.is_main_switch);
                  const parentNode = sw.meta?.parent_switch_id
                    ? scene.nodes.find((n) => n.id === sw.meta?.parent_switch_id)
                    : null;
                  let connSw = 0;
                  let connCam = 0;
                  for (const cab of scene.cables) {
                    const otherId = cab.from_id === sw.id ? cab.to_id : cab.to_id === sw.id ? cab.from_id : null;
                    if (otherId == null) continue;
                    const other = scene.nodes.find((n) => n.id === otherId);
                    if (!other) continue;
                    if (isSwitchNode(other)) connSw += 1;
                    else if (isCameraNode(other)) connCam += 1;
                  }
                  const isSelSw = sw.id === selectedId;
                  const titleText = isMain
                    ? `${isFa ? "★ سوئیچ مادر" : "★ MAIN"} · ${swName}`
                    : swName;
                  const subParts: string[] = [];
                  if (parentNode) subParts.push(`↑ ${parentNode.meta?.label || parentNode.name}`);
                  if (isSelSw || isMain) subParts.push(`🔀 ${connSw} · 📷 ${connCam}`);
                  const subText = subParts.join("  ");
                  const boxW = Math.max(92, Math.min(220, Math.max(titleText.length, subText.length) * 6.4 + 18));
                  const boxH = subText ? 30 : 18;
                  return (
                    <g key={`sw-badge-3d-${sw.id}`} pointerEvents="none">
                      <rect
                        x={sp.x - boxW / 2}
                        y={sp.y - boxH - 6}
                        width={boxW}
                        height={boxH}
                        rx={6}
                        fill={isMain ? "rgba(120, 53, 15, 0.90)" : "rgba(15, 23, 42, 0.88)"}
                        stroke={isMain ? "#FBBF24" : isSelSw ? "#38BDF8" : "#64748B"}
                        strokeWidth={isSelSw || isMain ? 1.4 : 1}
                      />
                      <text
                        x={sp.x}
                        y={sp.y - boxH + 6}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={700}
                        fill={isMain ? "#FDE68A" : "#F8FAFC"}
                      >
                        {titleText}
                      </text>
                      {subText && (
                        <text
                          x={sp.x}
                          y={sp.y - boxH + 19}
                          textAnchor="middle"
                          fontSize={8.5}
                          fontWeight={600}
                          fill={isMain ? "#FEF3C7" : "#7DD3FC"}
                        >
                          {subText}
                        </text>
                      )}
                    </g>
                  );
                })}

              {/* 3. Interactive 3D Cable Runs (Direct Mouse-Drag Waypoints + Drag-to-Insert +) */}
              {scene.cables.map((cab) => {
                const activePts3d =
                  draggingCableWp && draggingCableWp.cableId === cab.id ? draggingCableWp.points : cab.points;
                const projected = activePts3d.map((pt, idx) => ({
                  idx,
                  pt3: pt,
                  sp: projectToScreen(pt, vpMatrixRef.current, canvasSize.w, canvasSize.h),
                }));
                const visiblePts = projected.filter((item) => item.sp.visible);
                if (visiblePts.length < 2) return null;
                const mid = visiblePts[Math.floor(visiblePts.length / 2)].sp;
                const isSelCab = cab.id === selectedCableId;
                const ct = (cab.cable_type || "Cat6 PoE").toLowerCase();
                const isWireless3D = ct.includes("wi-fi") || ct.includes("wifi") || ct.includes("ptp") || ct.includes("wireless");
                const typeColor = ct.includes("fiber") && (ct.includes("mm") || ct.includes("om"))
                  ? "#22d3ee"
                  : ct.includes("fiber") || ct.includes("os2")
                    ? "#facc15"
                    : ct.includes("power") || ct.includes("kva")
                      ? "#ef4444"
                      : ct.includes("poe")
                        ? "#22c55e"
                        : ct.includes("6a")
                          ? "#38bdf8"
                          : ct.includes("cat")
                            ? "#3b82f6"
                            : ct.includes("coax")
                              ? "#94a3b8"
                              : ct.includes("console")
                                ? "#f59e0b"
                                : ct.includes("usb")
                                  ? "#a855f7"
                                  : isWireless3D
                                    ? "#14b8a6"
                                    : "#22c55e";
                const cabColor = isSelCab ? "#ffffff" : typeColor;
                const shortType = cab.cable_type && cab.cable_type.length > 14 ? cab.cable_type.slice(0, 14) : (cab.cable_type || "Cat6 PoE");
                const badgeText = `${cab.manual_mode ? "✏ " : ""}${shortType} · ${(cab.length_m * scaleFactor).toFixed(1)}m`;
                const badgeW = Math.max(76, badgeText.length * 6.0 + 14);
                return (
                  <g
                    key={`cab-${cab.id}`}
                    style={{ pointerEvents: "auto", cursor: "pointer" }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedCableId(cab.id);
                      setSelectedId(null);
                      setCmdTab("modify");
                      setShowInspectorPanel(true);
                    }}
                  >
                    <polyline
                      points={visiblePts.map((p) => `${p.sp.x},${p.sp.y}`).join(" ")}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                    />
                    <polyline
                      points={visiblePts.map((p) => `${p.sp.x},${p.sp.y}`).join(" ")}
                      fill="none"
                      stroke={cabColor}
                      strokeWidth={isSelCab ? 3.8 : ct.includes("fiber") ? 3.0 : 2.4}
                      strokeDasharray={isWireless3D ? "4 5" : cab.manual_mode ? "7 3" : undefined}
                    />
                    <rect
                      x={mid.x - badgeW / 2}
                      y={mid.y - 11}
                      width={badgeW}
                      height={18}
                      rx={5}
                      fill="rgba(11,14,22,0.92)"
                      stroke={isSelCab ? "#38bdf8" : typeColor}
                      strokeWidth={isSelCab ? 1.5 : 0.9}
                    />
                    <text x={mid.x} y={mid.y + 1.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={cabColor}>
                      {badgeText}
                    </text>
                    {isSelCab &&
                      projected.map(({ idx, pt3, sp }) => {
                        if (!sp.visible) return null;
                        const isEndpoint = idx === 0 || idx === activePts3d.length - 1;
                        const isDraggingThis =
                          draggingCableWp?.cableId === cab.id && draggingCableWp?.wpIdx === idx;
                        return (
                          <g key={`wp-${cab.id}-${idx}`}>
                            <circle
                              cx={sp.x}
                              cy={sp.y}
                              r={isEndpoint ? 5 : isDraggingThis ? 9 : 7}
                              fill={isEndpoint ? "#22c55e" : "#f59e0b"}
                              stroke="#ffffff"
                              strokeWidth={1.7}
                              className="cable-waypoint-handle"
                              style={{ cursor: isEndpoint ? "default" : isDraggingThis ? "grabbing" : "grab" }}
                              onPointerDown={(ev) => {
                                if (isEndpoint) return;
                                ev.stopPropagation();
                                const dragInit = {
                                  cableId: cab.id,
                                  wpIdx: idx,
                                  baseY: pt3.y,
                                  startClientY: ev.clientY,
                                  points: activePts3d.map((p) => ({ ...p })),
                                };
                                draggingCableWpRef.current = dragInit;
                                setDraggingCableWp(dragInit);
                                setStatusMsg(
                                  isFa
                                    ? "در حال جابه‌جایی نقطه کابل (Shift + درگ = تغییر ارتفاع Y • دابل‌کلیک = حذف)"
                                    : "Dragging 3D waypoint (Shift+Drag = height Y • Double-click = remove)",
                                );
                              }}
                              onDoubleClick={(ev) => {
                                if (isEndpoint || activePts3d.length <= 2) return;
                                ev.stopPropagation();
                                const nextPts = activePts3d.filter((_, i) => i !== idx);
                                void invoke("n3d_update_cable_points", {
                                  cableId: cab.id,
                                  points: nextPts,
                                  manualMode: true,
                                }).then(() => refreshScene());
                              }}
                            />
                            {isDraggingThis && (
                              <text
                                x={sp.x}
                                y={sp.y - 14}
                                textAnchor="middle"
                                fontSize={10}
                                fontWeight={700}
                                fill="#fbbf24"
                              >
                                ({pt3.x.toFixed(1)}, Y:{pt3.y.toFixed(2)}, {pt3.z.toFixed(1)})
                              </text>
                            )}
                          </g>
                        );
                      })}
                    {isSelCab &&
                      !draggingCableWp &&
                      projected.slice(0, -1).map((item, idx) => {
                        const next = projected[idx + 1];
                        if (!item.sp.visible || !next.sp.visible) return null;
                        const mx = (item.sp.x + next.sp.x) * 0.5;
                        const my = (item.sp.y + next.sp.y) * 0.5;
                        return (
                          <g
                            key={`ins-${cab.id}-${idx}`}
                            className="cable-insert-handle"
                            style={{ cursor: "grab" }}
                            onPointerDown={(ev) => {
                              ev.stopPropagation();
                              const a3 = activePts3d[idx];
                              const b3 = activePts3d[idx + 1];
                              if (!a3 || !b3) return;
                              const mid3: Vec3 = {
                                x: Number(((a3.x + b3.x) * 0.5).toFixed(2)),
                                y: Number(((a3.y + b3.y) * 0.5).toFixed(2)),
                                z: Number(((a3.z + b3.z) * 0.5).toFixed(2)),
                              };
                              const nextPts = activePts3d.map((p) => ({ ...p }));
                              nextPts.splice(idx + 1, 0, mid3);
                              const dragInit = {
                                cableId: cab.id,
                                wpIdx: idx + 1,
                                baseY: mid3.y,
                                startClientY: ev.clientY,
                                points: nextPts,
                              };
                              draggingCableWpRef.current = dragInit;
                              setDraggingCableWp(dragInit);
                              setStatusMsg(
                                isFa
                                  ? "نقطه جدید اضافه شد — با موس بکشید (Shift+درگ = ارتفاع Y)."
                                  : "Waypoint inserted — drag directly in 3D (Shift+Drag = height Y).",
                              );
                            }}
                          >
                            <circle cx={mx} cy={my} r={7.5} fill="#0f172a" stroke="#38bdf8" strokeWidth={1.3} />
                            <text x={mx} y={my + 3.5} textAnchor="middle" fontSize={11} fontWeight={700} fill="#38bdf8">
                              +
                            </text>
                          </g>
                        );
                      })}
                  </g>
                );
              })}

              {/* 3b. Live Preview of Manual 3D Cable Waypoints */}
              {cableStartId != null && manualWaypoints.length > 0 && (() => {
                const startNode = scene.nodes.find((n) => n.id === cableStartId);
                if (!startNode) return null;
                const previewPts = [startNode.position, ...manualWaypoints]
                  .map((pt) => projectToScreen(pt, vpMatrixRef.current, canvasSize.w, canvasSize.h))
                  .filter((sp) => sp.visible);
                if (previewPts.length < 2) return null;
                return (
                  <g>
                    <polyline
                      points={previewPts.map((p) => `${p.x},${p.y}`).join(" ")}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                    />
                    {previewPts.map((p, i) => (
                      <circle key={`mp-${i}`} cx={p.x} cy={p.y} r={4.5} fill="#f59e0b" stroke="#fff" strokeWidth={1.2} />
                    ))}
                  </g>
                );
              })()}

              {/* 4. 3D Persian/RTL Equipment Billboard Labels */}
              {showLabels &&
                cameraViewId == null &&
                scene.nodes
                  .filter((n) => n.visible && n.kind.kind === "equipment")
                  .map((n) => {
                    const sp = projectToScreen(
                      { x: n.position.x, y: n.position.y + 0.55, z: n.position.z },
                      vpMatrixRef.current,
                      canvasSize.w,
                      canvasSize.h,
                    );
                    if (!sp.visible) return null;
                    const title = n.meta?.label || n.name;
                    const sub = n.meta?.ip ? `${n.meta.ip} • ${n.meta.status}` : n.meta?.model || "";
                    const w = Math.max(84, Math.max(title.length, sub.length) * 6.5 + 16);
                    return (
                      <g key={`lbl-${n.id}`}>
                        <rect
                          x={sp.x - w * 0.5}
                          y={sp.y - 34}
                          width={w}
                          height={sub ? 30 : 19}
                          rx={6}
                          fill={isDark ? "rgba(11, 14, 22, 0.88)" : "rgba(255, 255, 255, 0.92)"}
                          stroke={n.id === selectedId ? "#168bff" : "rgba(148, 163, 184, 0.45)"}
                          strokeWidth={1}
                        />
                        <text
                          x={sp.x}
                          y={sp.y - 20}
                          textAnchor="middle"
                          fontSize={11}
                          fontWeight={700}
                          fill={isDark ? "#f4f7fb" : "#0b1220"}
                          style={{ fontFamily: '"Vazirmatn", "Exo 2", sans-serif' }}
                        >
                          {title}
                        </text>
                        {sub && (
                          <text
                            x={sp.x}
                            y={sp.y - 8}
                            textAnchor="middle"
                            fontSize={9.5}
                            fill="#168bff"
                            style={{ fontFamily: '"Exo 2", monospace' }}
                          >
                            {sub}
                          </text>
                        )}
                      </g>
                    );
                  })}
            </svg>
          )}

          {/* Simulated CCTV Camera HUD */}
          {cameraViewNode && (
            <div
              style={{
                position: "absolute",
                top: 12,
                left: 14,
                background: "rgba(11, 14, 22, 0.84)",
                color: "#f8fafc",
                border: "1px solid #ef4444",
                borderRadius: 8,
                padding: "6px 12px",
                fontSize: 12,
                display: "flex",
                alignItems: "center",
                gap: 10,
                zIndex: 10,
              }}
            >
              <span style={{ color: "#ef4444", fontWeight: 700 }}>● REC</span>
              <span>{cameraViewNode.meta?.label || cameraViewNode.name}</span>
              <span style={{ color: "#38bdf8", fontFamily: "monospace" }}>{cameraViewNode.meta?.ip}</span>
              <span style={{ opacity: 0.75 }}>
                FOV {cameraViewNode.meta?.fov_deg}° • {cameraViewNode.meta?.range_m}m
              </span>
              <button className="st-toggle" onClick={() => setCameraViewId(null)}>
                {isFa ? "خروج (Esc)" : "Exit (Esc)"}
              </button>
            </div>
          )}

          {/* Interactive 3D Transform Gizmo SVG Overlay */}
          {gizmoOverlay && selectedNode && (
            <svg
              width={canvasSize.w}
              height={canvasSize.h}
              style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
            >
              {(
                [
                  ["x", gizmoOverlay.px, "#ef4444", "X"],
                  ["y", gizmoOverlay.py, "#22c55e", "Y"],
                  ["z", gizmoOverlay.pz, "#3b82f6", "Z"],
                ] as const
              ).map(([axis, tip, col, lbl]) => (
                <g
                  key={axis}
                  style={{ pointerEvents: "auto", cursor: "pointer" }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragRef.current = {
                      mode: "gizmo",
                      axis,
                      startX: e.clientX,
                      startY: e.clientY,
                      startCam: { ...camera },
                      startNode: {
                        ...selectedNode,
                        position: { ...selectedNode.position },
                        rotation_deg: { ...selectedNode.rotation_deg },
                        scale: { ...selectedNode.scale },
                      },
                    };
                  }}
                >
                  <line x1={gizmoOverlay.o.x} y1={gizmoOverlay.o.y} x2={tip.x} y2={tip.y} stroke={col} strokeWidth={3} />
                  <circle cx={tip.x} cy={tip.y} r={7} fill={col} stroke="#ffffff" strokeWidth={1.5} />
                  <text x={tip.x} y={tip.y + 3.5} textAnchor="middle" fontSize={9} fontWeight={700} fill="#ffffff">
                    {lbl}
                  </text>
                </g>
              ))}
              {/* Center Free-Move / Free-Rotate Handle */}
              <g
                style={{ pointerEvents: "auto", cursor: gizmoMode === "free_rotate" || gizmoMode === "rotate" ? "ew-resize" : "grab" }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const mode = gizmoMode === "rotate" || gizmoMode === "free_rotate" ? "free_rotate" : "free_move";
                  dragRef.current = {
                    mode,
                    startX: e.clientX,
                    startY: e.clientY,
                    startCam: { ...camera },
                    startNode: {
                      ...selectedNode,
                      position: { ...selectedNode.position },
                      rotation_deg: { ...selectedNode.rotation_deg },
                      scale: { ...selectedNode.scale },
                    },
                    grabOffset: { x: 0, y: 0, z: 0 },
                  };
                }}
              >
                <circle
                  cx={gizmoOverlay.o.x}
                  cy={gizmoOverlay.o.y}
                  r={8.5}
                  fill={gizmoMode === "rotate" || gizmoMode === "free_rotate" ? "#a855f7" : "#f59e0b"}
                  fillOpacity={0.85}
                  stroke="#ffffff"
                  strokeWidth={1.8}
                />
                <text x={gizmoOverlay.o.x} y={gizmoOverlay.o.y + 3.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#ffffff">
                  {gizmoMode === "rotate" || gizmoMode === "free_rotate" ? "⟳" : "⊹"}
                </text>
              </g>
            </svg>
          )}

          {/* AutoCAD-Style Standard Views & ViewCube Panel */}
          <div
            style={{
              position: "absolute",
              top: 12,
              right: 14,
              display: "flex",
              flexDirection: "column",
              gap: 4,
              background: isDark ? "rgba(15, 23, 42, 0.82)" : "rgba(255, 255, 255, 0.9)",
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: 6,
              backdropFilter: "blur(6px)",
              zIndex: 8,
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 700, color: "var(--muted)", textAlign: "center", marginBottom: 2 }}>
              {isFa ? "نماهای استاندارد (AutoCAD)" : "Standard Views"}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3 }}>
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
              ).map(([viewKey, label]) => (
                <button
                  key={viewKey}
                  className={`st-toggle ${activeView === viewKey ? "on" : ""}`}
                  style={{ fontSize: 10, padding: "3px 6px" }}
                  onClick={() => applyStandardView(viewKey)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Panel: Autodesk 3ds Max-Inspired Tabbed Command Panel */}
        <aside className={`max-cmd-panel ${showInspectorPanel ? "" : "collapsed"}`}>
          <div className="max-cmd-tabs">
            <button
              className={`max-cmd-tab ${cmdTab === "create" ? "active" : ""}`}
              onClick={() => setCmdTab("create")}
            >
              <span className="max-cmd-tab-icon">➕</span>
              <span>{isFa ? "ساخت" : "Create"}</span>
            </button>
            <button
              className={`max-cmd-tab ${cmdTab === "modify" ? "active" : ""}`}
              onClick={() => setCmdTab("modify")}
            >
              <span className="max-cmd-tab-icon">✎</span>
              <span>{isFa ? "ویرایش" : "Modify"}</span>
            </button>
            <button
              className={`max-cmd-tab ${cmdTab === "display" ? "active" : ""}`}
              onClick={() => setCmdTab("display")}
            >
              <span className="max-cmd-tab-icon">🎬</span>
              <span>{isFa ? "نمایش" : "Display"}</span>
            </button>
            <button
              className={`max-cmd-tab ${cmdTab === "render" ? "active" : ""}`}
              onClick={() => setCmdTab("render")}
            >
              <span className="max-cmd-tab-icon">📸</span>
              <span>{isFa ? "خروجی" : "Render"}</span>
            </button>
          </div>

          {cmdTab === "create" && (
            <div className="max-cmd-body">
              <div className="max-subtabs">
                <button
                  className={`max-subtab ${createSubTab === "building" ? "active" : ""}`}
                  onClick={() => setCreateSubTab("building")}
                >
                  {isFa ? "ساختمان" : "Building"}
                </button>
                <button
                  className={`max-subtab ${createSubTab === "equipment" ? "active" : ""}`}
                  onClick={() => setCreateSubTab("equipment")}
                >
                  {isFa ? "تجهیزات" : "CCTV/Net"}
                </button>
                <button
                  className={`max-subtab ${createSubTab === "primitives" ? "active" : ""}`}
                  onClick={() => setCreateSubTab("primitives")}
                >
                  {isFa ? "حجم‌ها" : "Shapes"}
                </button>
              </div>

              {createSubTab === "building" && (
                <>
                  <div className="max-rollout">
                    <div className="max-rollout-title">{isFa ? "سازه و معماری" : "Architecture"}</div>
                    <div className="max-create-grid">
                      <button className={`max-create-btn ${builderType === "wall" ? "active" : ""}`} onClick={() => openBuilder("wall")}>
                        🧱 {isFa ? "دیوار" : "Wall"}
                      </button>
                      <button className={`max-create-btn ${builderType === "floor_slab" ? "active" : ""}`} onClick={() => openBuilder("floor_slab")}>
                        ▭ {isFa ? "کف / سقف" : "Floor/Roof"}
                      </button>
                      <button className={`max-create-btn ${builderType === "column" ? "active" : ""}`} onClick={() => openBuilder("column")}>
                        ▮ {isFa ? "ستون" : "Column"}
                      </button>
                      <button className={`max-create-btn ${builderType === "stairs" ? "active" : ""}`} onClick={() => openBuilder("stairs")}>
                        🪜 {isFa ? "پله" : "Stairs"}
                      </button>
                      <button className="max-create-btn" onClick={() => void addOpeningToSelectedWall("door")}>
                        🚪 {isFa ? "برش درب" : "+ Door"}
                      </button>
                      <button className="max-create-btn" onClick={() => void addOpeningToSelectedWall("window")}>
                        🪟 {isFa ? "برش پنجره" : "+ Window"}
                      </button>
                    </div>
                  </div>

                  <div className="max-rollout">
                    <div className="max-rollout-title">{isFa ? "پلان ۲بعدی مرجع" : "2D Floor Plan Underlay"}</div>
                    <button className="btn net-bridge" onClick={() => void import2DPlanFromDrafting()}>
                      📐 {isFa ? "وارد کردن پلان از ترسیم فنی" : "Import Plan from Drafting"}
                    </button>
                    {importedPlan2d && (
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <button
                          className={`btn ${importedPlan2d.visible ? "active" : ""}`}
                          onClick={() => setImportedPlan2d((p) => (p ? { ...p, visible: !p.visible } : null))}
                        >
                          👁 {isFa ? "پلان" : "Plan"}
                        </button>
                        <input
                          type="range"
                          min="0.15"
                          max="1"
                          step="0.05"
                          value={importedPlan2d.opacity}
                          onChange={(e) => setImportedPlan2d((p) => (p ? { ...p, opacity: Number(e.target.value) } : null))}
                          style={{ flex: 1 }}
                        />
                        <button
                          className="btn"
                          onClick={() => {
                            rendererRef.current?.removeTexture(importedPlan2d.textureKey);
                            setImportedPlan2d(null);
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}

              {createSubTab === "equipment" && (
                <>
                  <div className="max-rollout">
                    <div className="max-rollout-title">
                      {isFa ? "کتابخانه کامل تجهیزات سه‌بعدی (هم‌تراز نقشه)" : "Full 3D Equipment Library (Map Parity)"}
                    </div>
                    <input
                      type="text"
                      value={equipSearch}
                      onChange={(e) => setEquipSearch(e.target.value)}
                      placeholder={isFa ? "🔍 جستجوی تجهیز (دوربین، سوئیچ، فیبر، رک...)" : "🔍 Search equipment (camera, switch, fiber...)"}
                      style={{
                        width: "100%",
                        padding: "6px 8px",
                        borderRadius: 6,
                        border: "1px solid var(--border)",
                        background: "var(--surface)",
                        color: "var(--text)",
                        fontSize: 11,
                        marginBottom: 6,
                        boxSizing: "border-box",
                      }}
                    />
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
                      {EQUIPMENT_CATEGORIES_3D.map((cat) => (
                        <button
                          key={cat.id}
                          className={`btn ${equipCategory === cat.id ? "active" : ""}`}
                          style={{ padding: "3px 7px", fontSize: 10 }}
                          onClick={() => setEquipCategory(cat.id)}
                        >
                          {isFa ? cat.labelFa : cat.labelEn}
                        </button>
                      ))}
                    </div>
                    <div className="max-create-grid" style={{ maxHeight: 420, overflowY: "auto" }}>
                      {EQUIPMENT_CATALOG_3D.filter((item) => {
                        if (equipCategory !== "all" && item.category !== equipCategory) return false;
                        const q = equipSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          item.labelFa.toLowerCase().includes(q) ||
                          item.labelEn.toLowerCase().includes(q) ||
                          item.equip.toLowerCase().includes(q)
                        );
                      }).map((item) => (
                        <button
                          key={item.equip}
                          className="max-create-btn"
                          title={isFa ? `${item.labelFa} (${item.labelEn})` : item.labelEn}
                          onClick={() => void addEquipment(item.labelEn, item.equip, item.defaultY, item.matIdx)}
                        >
                          {item.icon} {isFa ? item.labelFa : item.labelEn}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {createSubTab === "primitives" && (
                <div className="max-rollout">
                  <div className="max-rollout-title">{isFa ? "احجام هندسی استاندارد" : "Standard Primitives"}</div>
                  <div className="max-create-grid">
                    <button className={`max-create-btn ${builderType === "box" ? "active" : ""}`} onClick={() => openBuilder("box")}>
                      🧊 {isFa ? "مکعب" : "Box"}
                    </button>
                    <button className={`max-create-btn ${builderType === "cylinder" ? "active" : ""}`} onClick={() => openBuilder("cylinder")}>
                      🛢 {isFa ? "استوانه" : "Cylinder"}
                    </button>
                    <button className={`max-create-btn ${builderType === "sphere" ? "active" : ""}`} onClick={() => openBuilder("sphere")}>
                      ⚪ {isFa ? "کره" : "Sphere"}
                    </button>
                    <button className={`max-create-btn ${builderType === "cone" ? "active" : ""}`} onClick={() => openBuilder("cone")}>
                      ▲ {isFa ? "مخروط" : "Cone"}
                    </button>
                    <button className={`max-create-btn ${builderType === "plane" ? "active" : ""}`} onClick={() => openBuilder("plane")}>
                      ▱ {isFa ? "صفحه" : "Plane"}
                    </button>
                    <button className={`max-create-btn ${builderType === "pyramid" ? "active" : ""}`} onClick={() => openBuilder("pyramid")}>
                      △ {isFa ? "هرم" : "Pyramid"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {cmdTab === "display" && (
            <div className="max-cmd-body">
              <div className="max-rollout">
                <div className="max-rollout-title">{isFa ? "تحلیل دوربین و دید" : "CCTV & Coverage"}</div>
                <button className={`btn ${coverage ? "active" : ""}`} onClick={() => void runCoverageAnalysis()}>
                  🛡 {isFa ? "تحلیل نقاط کور" : "Blind-Spot Analysis"}
                </button>
                <button
                  className={`btn ${cameraViewId != null ? "active" : ""}`}
                  onClick={() => {
                    if (cameraViewId != null) {
                      setCameraViewId(null);
                    } else if (selectedNode && isCameraNode(selectedNode)) {
                      setCameraViewId(selectedNode.id);
                    } else {
                      const firstCam = scene?.nodes.find(isCameraNode);
                      if (firstCam) setCameraViewId(firstCam.id);
                      else setStatusMsg(isFa ? "ابتدا یک دوربین به صحنه اضافه کنید." : "Add a CCTV camera first.");
                    }
                  }}
                >
                  👁 {isFa ? "نمای مستقیم دوربین" : "Camera POV View"}
                </button>
              </div>
              <div className="max-rollout">
                <div className="max-rollout-title">{isFa ? "مقیاس و واحدها" : "Scale & Units"}</div>
                <div style={{ display: "flex", gap: 6 }}>
                  <select className="select" value={scaleLabel} onChange={(e) => { const next = e.target.value; setScaleLabel(next); void invoke("n3d_set_model_scale", { scale: parseScaleFactor(next) }); }} style={{ flex: 1 }}>
                    {SCALE_OPTIONS.map((sc) => (
                      <option key={sc} value={sc}>{sc}</option>
                    ))}
                  </select>
                  <select className="select" value={unit3d} onChange={(e) => setUnit3d(e.target.value as Unit3D)} style={{ width: 72 }}>
                    <option value="m">m</option>
                    <option value="cm">cm</option>
                    <option value="mm">mm</option>
                  </select>
                </div>
              </div>
              <div className="max-rollout">
                <div className="max-rollout-title">{isFa ? "حرکت و گشت‌وگذار" : "Navigation"}</div>
                <button
                  className={`btn ${walkthrough ? "active" : ""}`}
                  onClick={() => {
                    setTurntable(false);
                    setWalkthrough((w) => (w ? null : { x: 0, y: 1.65, z: 5.5, yaw: Math.PI, pitch: 0 }));
                    setStatusMsg(isFa ? "حالت Walkthrough فعال شد (WASD حرکت، Q/E ارتفاع، Esc خروج)" : "Walkthrough active (WASD move, Q/E height, Esc exit)");
                  }}
                >
                  🚶 {isFa ? "گشت‌وگذار (WASD)" : "Walkthrough (WASD)"}
                </button>
                <button className={`btn ${turntable ? "active" : ""}`} onClick={() => setTurntable((v) => !v)}>
                  🔄 {isFa ? "چرخش ۳۶۰ درجه (Turntable)" : "Turntable 360°"}
                </button>
              </div>
            </div>
          )}

          {cmdTab === "render" && (
            <div className="max-cmd-body">
              <div className="max-rollout">
                <div className="max-rollout-title">{isFa ? "رندر تصویر" : "Image Render"}</div>
                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>{isFa ? `نوردهی (${exposure.toFixed(2)})` : `Exposure (${exposure.toFixed(2)})`}</span>
                  <input type="range" min="0.5" max="2.2" step="0.05" value={exposure} onChange={(e) => setExposure(Number(e.target.value))} style={{ width: 110 }} />
                </label>
                <label className="drafting-inline-field">
                  <input type="checkbox" checked={transparentBg} onChange={(e) => setTransparentBg(e.target.checked)} />
                  <span>{isFa ? "پس‌زمینه شفاف (PNG)" : "Transparent Background"}</span>
                </label>
                <div className="max-create-grid">
                  <button className="btn net-bridge" onClick={() => renderPng(1920, 1080, "1080p")}>
                    📸 1080p
                  </button>
                  <button className="btn net-bridge" onClick={() => renderPng(3840, 2160, "4K")}>
                    🎬 4K PNG
                  </button>
                </div>
              </div>
              <div className="max-rollout">
                <div className="max-rollout-title">{isFa ? "خروجی سه‌بعدی و فایل" : "3D Files & Export"}</div>
                <div className="max-create-grid">
                  <button className="max-create-btn" onClick={() => void openScene3dFile()}>
                    📂 {isFa ? "باز کردن 3D" : "Open .nodera3d"}
                  </button>
                  <button className="max-create-btn" onClick={() => void saveScene3dFile()}>
                    💾 {isFa ? "ذخیره 3D" : "Save .nodera3d"}
                  </button>
                  <button className="max-create-btn" onClick={() => void export3dFormat("gltf")}>
                    ⬇ glTF 2.0
                  </button>
                  <button className="max-create-btn" onClick={() => void export3dFormat("obj")}>
                    ⬇ OBJ
                  </button>
                  <button className="max-create-btn" onClick={() => void export3dFormat("stl")}>
                    ⬇ STL
                  </button>
                </div>
              </div>
            </div>
          )}

          {cmdTab === "modify" && (
          <>
          {(() => {
            const selCab = selectedCableId != null ? scene?.cables.find((c) => c.id === selectedCableId) : null;
            if (!selectedNode && selCab) {
              return (
                <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10, overflowY: "auto" }}>
                  <div style={{ fontWeight: 700, color: "#38bdf8" }}>
                    🔌 {isFa ? `کابل سه‌بعدی #${selCab.id}` : `3D Cable #${selCab.id}`} ({(selCab.length_m * scaleFactor).toFixed(2)}m{scaleFactor !== 1 ? ` • ${scaleLabel}` : ""})
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                    {selCab.manual_mode
                      ? isFa
                        ? "حالت: مسیر دستی / ویرایش‌شده"
                        : "Mode: Manual / Edited"
                      : isFa
                        ? "حالت: خودکار (نقطه‌های نارنجی یا + را مستقیم با موس بکشید • Shift+درگ = ارتفاع Y)"
                        : "Mode: Auto Ceiling Tray (click + on cable or edit points below to customize)"}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      className="btn"
                      onClick={() =>
                        void invoke("n3d_reset_cable_auto", { cableId: selCab.id, trayY: 2.75 }).then(() => {
                          setStatusMsg(isFa ? "مسیر کابل به حالت خودکار بازگشت." : "Cable reset to automatic routing.");
                          return refreshScene();
                        })
                      }
                    >
                      ↺ {isFa ? "بازگشت به خودکار" : "Reset Auto"}
                    </button>
                    <button
                      className="btn"
                      style={{ color: "#ef4444" }}
                      onClick={() =>
                        void invoke("n3d_delete_cable", { cableId: selCab.id }).then(() => {
                          setSelectedCableId(null);
                          return refreshScene();
                        })
                      }
                    >
                      🗑 {isFa ? "حذف کابل" : "Delete"}
                    </button>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>
                    {isFa ? `نقاط مسیر (${selCab.points.length})` : `Waypoints (${selCab.points.length})`}
                  </div>
                  {selCab.points.map((pt, idx) => (
                    <div key={idx} style={{ display: "grid", gridTemplateColumns: "22px 1fr 1fr 1fr 24px", gap: 4, alignItems: "center" }}>
                      <span style={{ fontSize: 10, color: "var(--muted)" }}>#{idx + 1}</span>
                      {(["x", "y", "z"] as const).map((axis) => (
                        <input
                          key={axis}
                          type="number"
                          step="0.2"
                          className="select"
                          style={{ width: "100%", padding: "2px 4px", fontSize: 11, textAlign: "center" }}
                          value={Number(pt[axis].toFixed(2))}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isFinite(val)) return;
                            const nextPts = selCab.points.map((p, i) => (i === idx ? { ...p, [axis]: val } : p));
                            void invoke("n3d_update_cable_points", {
                              cableId: selCab.id,
                              points: nextPts,
                              manualMode: true,
                            }).then(() => refreshScene());
                          }}
                        />
                      ))}
                      {idx > 0 && idx < selCab.points.length - 1 ? (
                        <button
                          className="btn"
                          style={{ padding: "1px 4px", fontSize: 10 }}
                          title={isFa ? "حذف نقطه" : "Remove waypoint"}
                          onClick={() => {
                            const nextPts = selCab.points.filter((_, i) => i !== idx);
                            void invoke("n3d_update_cable_points", {
                              cableId: selCab.id,
                              points: nextPts,
                              manualMode: true,
                            }).then(() => refreshScene());
                          }}
                        >
                          ✕
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  ))}
                </div>
              );
            }
            return null;
          })()}
          {selectedNode ? (
            <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10, overflowY: "auto" }}>
              <div style={{ fontWeight: 700, color: "var(--accent)" }}>{selectedNode.name}</div>

              {/* Live Parametric Dimensions for Building & Primitive Nodes */}
              {selectedNode.kind.kind === "building" && (
                <div style={{ borderBottom: "1px solid var(--border)", paddingBottom: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontWeight: 700, fontSize: 12 }}>
                    📐 {isFa ? `ابعاد هندسی (${unit3d})` : `Parametric Dimensions (${unit3d})`}
                  </div>
                  {selectedNode.kind.spec.building === "wall" && (() => {
                    const spec = selectedNode.kind.spec;
                    return (
                      <>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
                          <label style={{ fontSize: 10, color: "var(--muted)" }}>
                            {isFa ? "طول" : "Length"}
                            <input
                              type="number"
                              step="0.1"
                              className="select"
                              style={{ width: "100%", textAlign: "center" }}
                              value={toDisplayUnit(spec.length)}
                              onChange={(e) => {
                                const v = fromDisplayUnit(Number(e.target.value));
                                if (v > 0.1) void updateSelectedKind({ kind: "building", spec: { ...spec, length: v } });
                              }}
                            />
                          </label>
                          <label style={{ fontSize: 10, color: "var(--muted)" }}>
                            {isFa ? "ارتفاع" : "Height"}
                            <input
                              type="number"
                              step="0.1"
                              className="select"
                              style={{ width: "100%", textAlign: "center" }}
                              value={toDisplayUnit(spec.height)}
                              onChange={(e) => {
                                const v = fromDisplayUnit(Number(e.target.value));
                                if (v > 0.1) void updateSelectedKind({ kind: "building", spec: { ...spec, height: v } });
                              }}
                            />
                          </label>
                          <label style={{ fontSize: 10, color: "var(--muted)" }}>
                            {isFa ? "ضخامت" : "Thick"}
                            <input
                              type="number"
                              step="0.05"
                              className="select"
                              style={{ width: "100%", textAlign: "center" }}
                              value={toDisplayUnit(spec.thickness)}
                              onChange={(e) => {
                                const v = fromDisplayUnit(Number(e.target.value));
                                if (v > 0.04) void updateSelectedKind({ kind: "building", spec: { ...spec, thickness: v } });
                              }}
                            />
                          </label>
                        </div>
                        <div className="max-rollout" style={{ marginTop: 6 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                            <span style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>
                              {isFa ? `درب و پنجره (${spec.openings.length})` : `Doors & Windows (${spec.openings.length})`}
                            </span>
                            <div style={{ display: "flex", gap: 4 }}>
                              <button className="st-toggle" onClick={() => void addOpeningToSelectedWall("door")}>
                                + 🚪
                              </button>
                              <button className="st-toggle" onClick={() => void addOpeningToSelectedWall("window")}>
                                + 🪟
                              </button>
                            </div>
                          </div>
                          {spec.openings.map((op, idx) => {
                            const patchOpening = (patch: Partial<typeof op>) => {
                              const nextOpenings = spec.openings.map((item, i) =>
                                i === idx ? { ...item, ...patch } : item,
                              );
                              void invoke("n3d_update_kind", {
                                id: selectedNode.id,
                                kind: {
                                  kind: "building",
                                  spec: { ...spec, openings: nextOpenings },
                                },
                              }).then(() => refreshScene());
                            };
                            return (
                              <div
                                key={idx}
                                style={{
                                  border: "1px solid var(--border)",
                                  borderRadius: 7,
                                  padding: 6,
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 5,
                                  background: "var(--panel)",
                                }}
                              >
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                                  <select
                                    className="select"
                                    value={op.kind}
                                    onChange={(e) =>
                                      patchOpening({
                                        kind: e.target.value as OpeningKind,
                                        sill_m: e.target.value === "door" ? 0 : Math.max(0.8, op.sill_m),
                                      })
                                    }
                                    style={{ fontSize: 11, padding: "2px 6px", width: "auto" }}
                                  >
                                    <option value="door">🚪 {isFa ? "درب" : "Door"}</option>
                                    <option value="window">🪟 {isFa ? "پنجره" : "Window"}</option>
                                  </select>
                                  <button
                                    className="mini-flag warn"
                                    title={isFa ? "حذف بازشو" : "Delete Opening"}
                                    onClick={() =>
                                      void invoke("n3d_remove_wall_opening", { wallId: selectedNode.id, openingIdx: idx }).then(() => refreshScene())
                                    }
                                  >
                                    ✕
                                  </button>
                                </div>
                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, fontSize: 10.5 }}>
                                  <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                    <span style={{ color: "var(--muted)" }}>{isFa ? "مکان روی دیوار (m)" : "Position (m)"}</span>
                                    <input
                                      type="number"
                                      step="0.1"
                                      min={0.2}
                                      max={Math.max(0.5, spec.length - 0.2)}
                                      value={Number(op.offset_m.toFixed(2))}
                                      onChange={(e) => patchOpening({ offset_m: Math.max(0.1, Number(e.target.value) || 0.1) })}
                                      className="input"
                                      style={{ padding: "2px 5px", fontSize: 11 }}
                                    />
                                  </label>
                                  <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                    <span style={{ color: "var(--muted)" }}>{isFa ? "عرض (m)" : "Width (m)"}</span>
                                    <input
                                      type="number"
                                      step="0.1"
                                      min={0.4}
                                      max={Math.max(0.5, spec.length - 0.2)}
                                      value={Number(op.width_m.toFixed(2))}
                                      onChange={(e) => patchOpening({ width_m: Math.max(0.4, Number(e.target.value) || 0.9) })}
                                      className="input"
                                      style={{ padding: "2px 5px", fontSize: 11 }}
                                    />
                                  </label>
                                  <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                    <span style={{ color: "var(--muted)" }}>{isFa ? "ارتفاع (m)" : "Height (m)"}</span>
                                    <input
                                      type="number"
                                      step="0.1"
                                      min={0.4}
                                      max={Math.max(0.5, spec.height - 0.1)}
                                      value={Number(op.height_m.toFixed(2))}
                                      onChange={(e) => patchOpening({ height_m: Math.max(0.4, Number(e.target.value) || 2.1) })}
                                      className="input"
                                      style={{ padding: "2px 5px", fontSize: 11 }}
                                    />
                                  </label>
                                  <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                    <span style={{ color: "var(--muted)" }}>{isFa ? "ارتفاع از کف (m)" : "Sill Height (m)"}</span>
                                    <input
                                      type="number"
                                      step="0.1"
                                      min={0}
                                      max={Math.max(0, spec.height - 0.5)}
                                      value={Number(op.sill_m.toFixed(2))}
                                      onChange={(e) => patchOpening({ sill_m: Math.max(0, Number(e.target.value) || 0) })}
                                      className="input"
                                      style={{ padding: "2px 5px", fontSize: 11 }}
                                    />
                                  </label>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    );
                  })()}

                  {selectedNode.kind.spec.building === "floor_slab" && (() => {
                    const spec = selectedNode.kind.spec;
                    return (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "طول" : "Width"}
                          <input type="number" step="0.2" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.width)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.1) void updateSelectedKind({ kind: "building", spec: { ...spec, width: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "عرض" : "Depth"}
                          <input type="number" step="0.2" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.depth)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.1) void updateSelectedKind({ kind: "building", spec: { ...spec, depth: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "ضخامت" : "Thick"}
                          <input type="number" step="0.04" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.thickness)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.02) void updateSelectedKind({ kind: "building", spec: { ...spec, thickness: v } }); }} />
                        </label>
                      </div>
                    );
                  })()}

                  {selectedNode.kind.spec.building === "column" && (() => {
                    const spec = selectedNode.kind.spec;
                    return (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "عرض" : "Width"}
                          <input type="number" step="0.05" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.width)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.05) void updateSelectedKind({ kind: "building", spec: { ...spec, width: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "عمق" : "Depth"}
                          <input type="number" step="0.05" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.depth)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.05) void updateSelectedKind({ kind: "building", spec: { ...spec, depth: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "ارتفاع" : "Height"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.height)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.1) void updateSelectedKind({ kind: "building", spec: { ...spec, height: v } }); }} />
                        </label>
                      </div>
                    );
                  })()}

                  {selectedNode.kind.spec.building === "stairs" && (() => {
                    const spec = selectedNode.kind.spec;
                    return (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "عرض" : "Width"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.width)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.3) void updateSelectedKind({ kind: "building", spec: { ...spec, width: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "طول مسیر" : "Run"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.total_run)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.4) void updateSelectedKind({ kind: "building", spec: { ...spec, total_run: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "ارتفاع کل" : "Height"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.total_height)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.3) void updateSelectedKind({ kind: "building", spec: { ...spec, total_height: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "تعداد پله" : "Steps"}
                          <input type="number" step="1" min="2" max="40" className="select" style={{ width: "100%", textAlign: "center" }} value={spec.steps} onChange={(e) => { const v = Math.max(2, Math.min(40, Math.round(Number(e.target.value) || 2))); void updateSelectedKind({ kind: "building", spec: { ...spec, steps: v } }); }} />
                        </label>
                      </div>
                    );
                  })()}
                </div>
              )}

              {selectedNode.kind.kind === "primitive" && (
                <div style={{ borderBottom: "1px solid var(--border)", paddingBottom: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontWeight: 700, fontSize: 12 }}>
                    📐 {isFa ? `ابعاد حجم (${unit3d})` : `Primitive Dimensions (${unit3d})`}
                  </div>
                  {(selectedNode.kind.spec.shape === "box" || selectedNode.kind.spec.shape === "pyramid") && (() => {
                    const spec = selectedNode.kind.spec;
                    return (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "طول" : "W"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.width)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.05) void updateSelectedKind({ kind: "primitive", spec: { ...spec, width: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "ارتفاع" : "H"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.height)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.05) void updateSelectedKind({ kind: "primitive", spec: { ...spec, height: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "عمق" : "D"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.depth)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.05) void updateSelectedKind({ kind: "primitive", spec: { ...spec, depth: v } }); }} />
                        </label>
                      </div>
                    );
                  })()}
                  {(selectedNode.kind.spec.shape === "cylinder" || selectedNode.kind.spec.shape === "cone") && (() => {
                    const spec = selectedNode.kind.spec;
                    return (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "شعاع" : "Radius"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.radius)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.05) void updateSelectedKind({ kind: "primitive", spec: { ...spec, radius: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "ارتفاع" : "Height"}
                          <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.height)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.05) void updateSelectedKind({ kind: "primitive", spec: { ...spec, height: v } }); }} />
                        </label>
                      </div>
                    );
                  })()}
                  {selectedNode.kind.spec.shape === "sphere" && (() => {
                    const spec = selectedNode.kind.spec;
                    return (
                      <label style={{ fontSize: 10, color: "var(--muted)" }}>
                        {isFa ? "شعاع" : "Radius"}
                        <input type="number" step="0.1" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.radius)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.05) void updateSelectedKind({ kind: "primitive", spec: { ...spec, radius: v } }); }} />
                      </label>
                    );
                  })()}
                  {selectedNode.kind.spec.shape === "plane" && (() => {
                    const spec = selectedNode.kind.spec;
                    return (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "طول" : "Width"}
                          <input type="number" step="0.2" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.width)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.1) void updateSelectedKind({ kind: "primitive", spec: { ...spec, width: v } }); }} />
                        </label>
                        <label style={{ fontSize: 10, color: "var(--muted)" }}>
                          {isFa ? "عرض" : "Depth"}
                          <input type="number" step="0.2" className="select" style={{ width: "100%", textAlign: "center" }} value={toDisplayUnit(spec.depth)} onChange={(e) => { const v = fromDisplayUnit(Number(e.target.value)); if (v > 0.1) void updateSelectedKind({ kind: "primitive", spec: { ...spec, depth: v } }); }} />
                        </label>
                      </div>
                    );
                  })()}
                </div>
              )}

              {(
                [
                  ["position", isFa ? "موقعیت (m)" : "Position (m)", 0.25],
                  ["rotation_deg", isFa ? "چرخش (°)" : "Rotation (°)", 15],
                  ["scale", isFa ? "مقیاس" : "Scale", 0.1],
                ] as const
              ).map(([field, label, step]) => (
                <div key={field} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontSize: 11, color: "var(--muted)" }}>{label}</span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
                    {(["x", "y", "z"] as const).map((axis) => (
                      <input
                        key={axis}
                        type="number"
                        step={step}
                        className="select"
                        style={{ width: "100%", textAlign: "center" }}
                        value={selectedNode[field][axis]}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isFinite(val)) return;
                          const next = {
                            ...selectedNode,
                            [field]: { ...selectedNode[field], [axis]: val },
                          };
                          void commitTransform(next, next.position, next.rotation_deg, next.scale);
                        }}
                      />
                    ))}
                  </div>
                </div>
              ))}

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontWeight: 700, fontSize: 12 }}>{isFa ? "اطلاعات تجهیز و دوربین" : "Device & Camera Info"}</div>
                <input
                  className="select"
                  placeholder={isFa ? "برچسب فارسی/انگلیسی" : "Label"}
                  value={selectedNode.meta?.label ?? ""}
                  onChange={(e) =>
                    void invoke("n3d_update_meta", {
                      id: selectedNode.id,
                      meta: { ...selectedNode.meta, label: e.target.value },
                    }).then(() => refreshScene())
                  }
                />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                  <input
                    className="select"
                    placeholder="IP"
                    value={selectedNode.meta?.ip ?? ""}
                    onChange={(e) =>
                      void invoke("n3d_update_meta", {
                        id: selectedNode.id,
                        meta: { ...selectedNode.meta, ip: e.target.value },
                      }).then(() => refreshScene())
                    }
                  />
                  <input
                    className="select"
                    placeholder={isFa ? "مدل" : "Model"}
                    value={selectedNode.meta?.model ?? ""}
                    onChange={(e) =>
                      void invoke("n3d_update_meta", {
                        id: selectedNode.id,
                        meta: { ...selectedNode.meta, model: e.target.value },
                      }).then(() => refreshScene())
                    }
                  />
                </div>
                {isCameraNode(selectedNode) && (
                  <>
                    <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                      <span>FOV ({selectedNode.meta?.fov_deg ?? 78}°)</span>
                      <input
                        type="range"
                        min="25"
                        max="360"
                        step="5"
                        value={selectedNode.meta?.fov_deg ?? 78}
                        onChange={(e) =>
                          void invoke("n3d_update_meta", {
                            id: selectedNode.id,
                            meta: { ...selectedNode.meta, fov_deg: Number(e.target.value) },
                          }).then(() => refreshScene())
                        }
                        style={{ width: 96 }}
                      />
                    </label>
                    <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                      <span>{isFa ? "برد" : "Range"} ({selectedNode.meta?.range_m ?? 12}m)</span>
                      <input
                        type="range"
                        min="2"
                        max="40"
                        step="1"
                        value={selectedNode.meta?.range_m ?? 12}
                        onChange={(e) =>
                          void invoke("n3d_update_meta", {
                            id: selectedNode.id,
                            meta: { ...selectedNode.meta, range_m: Number(e.target.value) },
                          }).then(() => refreshScene())
                        }
                        style={{ width: 96 }}
                      />
                    </label>
                    <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                      <span>{isFa ? "زاویه شیب" : "Tilt"} ({selectedNode.meta?.tilt_deg ?? -18}°)</span>
                      <input
                        type="range"
                        min="-85"
                        max="15"
                        step="3"
                        value={selectedNode.meta?.tilt_deg ?? -18}
                        onChange={(e) =>
                          void invoke("n3d_update_meta", {
                            id: selectedNode.id,
                            meta: { ...selectedNode.meta, tilt_deg: Number(e.target.value) },
                          }).then(() => refreshScene())
                        }
                        style={{ width: 96 }}
                      />
                    </label>
                  </>
                )}
                {scene && isSwitchNode(selectedNode) && (() => {
                  const allSwitches3d = scene.nodes
                    .filter((n) => isSwitchNode(n) && n.id !== selectedNode.id)
                    .sort((a, b) => Number(Boolean(b.meta?.is_main_switch)) - Number(Boolean(a.meta?.is_main_switch)));
                  const connectedSwitches: { node: SceneNode; cableType: string; lengthM: number }[] = [];
                  const connectedCameras: { node: SceneNode; cableType: string; lengthM: number }[] = [];
                  const connectedOthers: { node: SceneNode; cableType: string; lengthM: number }[] = [];
                  const seenIds = new Set<number>();
                  for (const cab of scene.cables) {
                    const otherId = cab.from_id === selectedNode.id ? cab.to_id : cab.to_id === selectedNode.id ? cab.from_id : null;
                    if (otherId == null || seenIds.has(otherId)) continue;
                    const other = scene.nodes.find((n) => n.id === otherId);
                    if (!other) continue;
                    seenIds.add(otherId);
                    const entry = { node: other, cableType: cab.cable_type || "Cat6", lengthM: cab.length_m };
                    if (isSwitchNode(other)) connectedSwitches.push(entry);
                    else if (isCameraNode(other)) connectedCameras.push(entry);
                    else connectedOthers.push(entry);
                  }
                  const childSwitches = scene.nodes.filter(
                    (n) => isSwitchNode(n) && n.id !== selectedNode.id && n.meta?.parent_switch_id === selectedNode.id,
                  );
                  return (
                    <div
                      style={{
                        marginTop: 6,
                        padding: 8,
                        borderRadius: 8,
                        background: "var(--panel-alt)",
                        border: selectedNode.meta?.is_main_switch ? "1px solid #F59E0B" : "1px solid var(--border)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 7,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 700, fontSize: 11.5 }}>
                        <span>🔀 {isFa ? "اتصالات سوئیچ و سوئیچ مادر" : "Switch Topology & Main Switch"}</span>
                        {selectedNode.meta?.is_main_switch && (
                          <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 99, background: "rgba(245,158,11,0.2)", color: "#FBBF24", border: "1px solid rgba(245,158,11,0.45)" }}>
                            ★ {isFa ? "سوئیچ مادر" : "MAIN"}
                          </span>
                        )}
                      </div>

                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedNode.meta?.is_main_switch)}
                          onChange={(e) =>
                            void invoke("n3d_update_meta", {
                              id: selectedNode.id,
                              meta: {
                                ...selectedNode.meta,
                                is_main_switch: e.target.checked,
                                parent_switch_id: e.target.checked ? null : (selectedNode.meta?.parent_switch_id ?? null),
                              },
                            }).then(() => refreshScene())
                          }
                        />
                        <span>{isFa ? "تنظیم به‌عنوان سوئیچ مادر / اصلی" : "Set as Main / Core Switch"}</span>
                      </label>

                      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
                        <span style={{ color: "var(--muted)" }}>{isFa ? "سوئیچ مادر / بالادستی:" : "Parent / Main Switch:"}</span>
                        <select
                          className="select"
                          value={selectedNode.meta?.parent_switch_id ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : null;
                            void invoke("n3d_update_meta", {
                              id: selectedNode.id,
                              meta: { ...selectedNode.meta, parent_switch_id: val },
                            }).then(() => refreshScene());
                          }}
                        >
                          <option value="">{isFa ? "— بدون سوئیچ مادر (مستقل) —" : "— None (Standalone) —"}</option>
                          {allSwitches3d.map((sw) => (
                            <option key={sw.id} value={sw.id}>
                              {sw.meta?.is_main_switch ? "★ " : ""}
                              {sw.meta?.label || sw.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11 }}>
                        <div style={{ fontWeight: 600, color: "var(--muted)" }}>
                          🔀 {isFa ? `سوئیچ‌های متصل (${connectedSwitches.length})` : `Connected Switches (${connectedSwitches.length})`}
                        </div>
                        {connectedSwitches.length === 0 ? (
                          <div style={{ fontSize: 10.5, color: "var(--muted)", opacity: 0.8 }}>
                            {isFa ? "هیچ سوئیچی با کابل متصل نیست" : "No switches connected via cable"}
                          </div>
                        ) : (
                          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            {connectedSwitches.map(({ node: other, cableType, lengthM }) => (
                              <button
                                key={other.id}
                                type="button"
                                className="btn"
                                style={{ justifyContent: "space-between", fontSize: 10.5, padding: "3px 6px", textAlign: "start" }}
                                onClick={() => setSelectedId(other.id)}
                              >
                                <span>
                                  {other.meta?.is_main_switch ? "★ " : ""}
                                  {other.meta?.label || other.name}
                                  {selectedNode.meta?.parent_switch_id === other.id ? (isFa ? " (مادر)" : " (Parent)") : ""}
                                </span>
                                <span style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
                                  {cableType} · {lengthM.toFixed(1)}m
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11 }}>
                        <div style={{ fontWeight: 600, color: "var(--muted)" }}>
                          📷 {isFa ? `دوربین‌های متصل (${connectedCameras.length})` : `Connected Cameras (${connectedCameras.length})`}
                        </div>
                        {connectedCameras.length === 0 ? (
                          <div style={{ fontSize: 10.5, color: "var(--muted)", opacity: 0.8 }}>
                            {isFa ? "هیچ دوربینی متصل نیست" : "No cameras connected"}
                          </div>
                        ) : (
                          <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: 130, overflowY: "auto" }}>
                            {connectedCameras.map(({ node: cam, cableType, lengthM }) => (
                              <button
                                key={cam.id}
                                type="button"
                                className="btn"
                                style={{ justifyContent: "space-between", fontSize: 10.5, padding: "3px 6px", textAlign: "start" }}
                                onClick={() => setSelectedId(cam.id)}
                              >
                                <span>{cam.meta?.label || cam.name}</span>
                                <span style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
                                  {cableType} · {lengthM.toFixed(1)}m
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {childSwitches.length > 0 && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11 }}>
                          <div style={{ fontWeight: 600, color: "var(--muted)" }}>
                            ↓ {isFa ? `سوئیچ‌های زیرمجموعه (${childSwitches.length})` : `Child Switches (${childSwitches.length})`}
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                            {childSwitches.map((ch) => (
                              <button
                                key={ch.id}
                                type="button"
                                className="btn"
                                style={{ fontSize: 10.5, padding: "2px 6px" }}
                                onClick={() => setSelectedId(ch.id)}
                              >
                                {ch.meta?.label || ch.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {connectedOthers.length > 0 && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11 }}>
                          <div style={{ fontWeight: 600, color: "var(--muted)" }}>
                            🖥 {isFa ? `سایر تجهیزات متصل (${connectedOthers.length})` : `Other Connected Devices (${connectedOthers.length})`}
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            {connectedOthers.map(({ node: dev, cableType, lengthM }) => (
                              <button
                                key={dev.id}
                                type="button"
                                className="btn"
                                style={{ justifyContent: "space-between", fontSize: 10.5, padding: "3px 6px", textAlign: "start" }}
                                onClick={() => setSelectedId(dev.id)}
                              >
                                <span>{dev.meta?.label || dev.name}</span>
                                <span style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
                                  {cableType} · {lengthM.toFixed(1)}m
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 12 }}>{isFa ? "متریال PBR و بافت (Texture)" : "PBR Material & Texture"}</div>

                {/* Custom Texture Import Controls */}
                <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, borderRadius: 8, background: "var(--panel-alt)", border: "1px solid var(--border)" }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <button
                      className="btn"
                      style={{ flex: 1, fontSize: 11 }}
                      onClick={() => textureInputRef.current?.click()}
                    >
                      🖼 {isFa ? "بارگذاری بافت (Texture)" : "Import Texture"}
                    </button>
                    {selectedTex && (
                      <button
                        className="btn"
                        title={isFa ? "حذف بافت" : "Remove Texture"}
                        onClick={() => {
                          rendererRef.current?.removeTexture(selectedTex.key);
                          setNodeTextures((prev) => {
                            const copy = { ...prev };
                            delete copy[selectedNode.id];
                            return copy;
                          });
                        }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  {selectedTex && (
                    <>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <img
                          src={selectedTex.dataUrl}
                          alt={selectedTex.name}
                          style={{ width: 32, height: 32, objectFit: "cover", borderRadius: 4, border: "1px solid var(--border)" }}
                        />
                        <span style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {selectedTex.name}
                        </span>
                      </div>
                      <label className="drafting-inline-field" style={{ justifyContent: "space-between", fontSize: 11 }}>
                        <span>{isFa ? "تکرار بافت:" : "Tiling:"} ({selectedTex.scale.toFixed(1)}x)</span>
                        <input
                          type="range"
                          min="0.2"
                          max="5"
                          step="0.1"
                          value={selectedTex.scale}
                          onChange={(e) => {
                            const sc = Number(e.target.value);
                            setNodeTextures((prev) => ({
                              ...prev,
                              [selectedNode.id]: { ...selectedTex, scale: sc },
                            }));
                          }}
                          style={{ width: 88 }}
                        />
                      </label>
                    </>
                  )}
                </div>

                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>{isFa ? "رنگ پایه:" : "Base Color:"}</span>
                  <input
                    type="color"
                    value={rgbFloatToHex(selectedNode.material.base_color)}
                    onChange={(e) =>
                      void invoke("n3d_update_material", {
                        id: selectedNode.id,
                        material: { ...selectedNode.material, base_color: hexToRgbFloat(e.target.value) },
                      }).then(() => refreshScene())
                    }
                    style={{ width: 32, height: 22, border: "none", background: "transparent", cursor: "pointer" }}
                  />
                </label>
                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>Roughness ({selectedNode.material.roughness.toFixed(2)})</span>
                  <input
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={selectedNode.material.roughness}
                    onChange={(e) =>
                      void invoke("n3d_update_material", {
                        id: selectedNode.id,
                        material: { ...selectedNode.material, roughness: Number(e.target.value) },
                      }).then(() => refreshScene())
                    }
                    style={{ width: 96 }}
                  />
                </label>
                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>Metallic ({selectedNode.material.metallic.toFixed(2)})</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={selectedNode.material.metallic}
                    onChange={(e) =>
                      void invoke("n3d_update_material", {
                        id: selectedNode.id,
                        material: { ...selectedNode.material, metallic: Number(e.target.value) },
                      }).then(() => refreshScene())
                    }
                    style={{ width: 96 }}
                  />
                </label>
                <label className="drafting-inline-field" style={{ justifyContent: "space-between" }}>
                  <span>Opacity ({selectedNode.material.opacity.toFixed(2)})</span>
                  <input
                    type="range"
                    min="0.15"
                    max="1"
                    step="0.05"
                    value={selectedNode.material.opacity}
                    onChange={(e) =>
                      void invoke("n3d_update_material", {
                        id: selectedNode.id,
                        material: { ...selectedNode.material, opacity: Number(e.target.value) },
                      }).then(() => refreshScene())
                    }
                    style={{ width: 96 }}
                  />
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, marginTop: 4 }}>
                  {(scene?.material_presets ?? []).map((preset) => (
                    <button
                      key={preset.name}
                      className="st-toggle"
                      onClick={() =>
                        void invoke("n3d_update_material", {
                          id: selectedNode.id,
                          material: preset,
                        }).then(() => refreshScene())
                      }
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : selectedCableId == null ? (
            <div style={{ padding: 14, color: "var(--muted)", fontSize: 12 }}>
              {isFa
                ? "روی هر جسم یا کابل سه‌بعدی در صحنه کلیک کنید تا تنظیمات و نقاط آن اینجا نمایش داده شود."
                : "Click any 3D object or cable in the scene to inspect and edit it here."}
            </div>
          ) : null}
          </>
          )}
        </aside>
      </div>

      {/* Status Bar */}
      <div className="drafting-statusbar">
        <span>
          Nodera3D WebGL2 &nbsp;|&nbsp; {isFa ? "مقیاس" : "Scale"}: {scaleLabel} ({unit3d}) &nbsp;|&nbsp; {scene?.total_triangles ?? 0} {isFa ? "مثلث" : "tris"} &nbsp;|&nbsp; 🔌 {((scene?.total_cable_meters ?? 0) * scaleFactor).toFixed(1)}m{statusMsg ? `  •  ${statusMsg}` : ""}
        </span>
        <span>
          {isFa
            ? "کلیک چپ: انتخاب دقیق جسم • H / Shift+چپ / وسط موس: جابجایی (Pan) • راست‌کلیک: چرخش • اسکرول: زوم"
            : "LMB: Pick Anywhere • H / Shift+LMB / MMB: Pan • RMB: Orbit • Wheel: Zoom"}
        </span>
      </div>
    </div>
  );
};
