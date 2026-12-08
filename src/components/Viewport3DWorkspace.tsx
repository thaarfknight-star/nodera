import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  isCameraNode,
  mat4Identity,
  projectToScreen,
  type CoverageReport,
  type BuildingSpec,
  type DisplayMode3D,
  type EquipmentKind,
  type GizmoMode3D,
  type OpeningKind,
  type MeshData,
  type OrbitCamera,
  type PbrMaterial,
  type PrimitiveSpec,
  type SceneNode,
  type SceneSnapshot,
  type Vec3,
} from "../three/types";
import { NoderaWebGL2Renderer } from "../three/webglRenderer";

interface Viewport3DWorkspaceProps {
  lang: "fa" | "en";
  themeMode: "dark" | "light";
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

export const Viewport3DWorkspace: React.FC<Viewport3DWorkspaceProps> = ({ lang, themeMode }) => {
  const isFa = lang === "fa";
  const isDark = themeMode === "dark";

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<NoderaWebGL2Renderer | null>(null);
  const meshKeysRef = useRef<Map<number, string>>(new Map());
  const vpMatrixRef = useRef<Float32Array>(mat4Identity());

  const [canvasSize, setCanvasSize] = useState({ w: 1000, h: 660 });
  const [scene, setScene] = useState<SceneSnapshot | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(2);
  const [displayMode, setDisplayMode] = useState<DisplayMode3D>("shaded_edges");
  const [gizmoMode, setGizmoMode] = useState<GizmoMode3D>("move");
  const [showGrid, setShowGrid] = useState(true);
  const [glError, setGlError] = useState<string | null>(null);
  const [tab3d, setTab3d] = useState<"building" | "equipment" | "primitives" | "render">("building");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  // Milestone 3: 3D FOV Cones, Blind-Spot Coverage Heatmap, Simulated Camera View, 3D Cables, Persian Billboards
  const [showFovCones, setShowFovCones] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [coverage, setCoverage] = useState<CoverageReport | null>(null);
  const [cameraViewId, setCameraViewId] = useState<number | null>(null);
  const [cableStartId, setCableStartId] = useState<number | null>(null);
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
    mode: "none" | "orbit" | "pan" | "gizmo";
    axis?: "x" | "y" | "z";
    startX: number;
    startY: number;
    startCam: OrbitCamera;
    startNode?: SceneNode;
  }>({
    mode: "none",
    startX: 0,
    startY: 0,
    startCam: { target: { x: 0, y: 1, z: 0 }, distance: 11.5, yaw: 0.72, pitch: 0.48, fovDeg: 45, ortho: false },
  });

  // Sync Scene3D + upload any new meshes to WebGL2 GPU cache
  const refreshScene = useCallback(async () => {
    try {
      const snap = await invoke<SceneSnapshot>("n3d_get_scene");
      setScene(snap);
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

  // Render WebGL2 frame whenever state/camera/theme changes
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
    );
  }, [camOverride, camera, canvasSize, displayMode, exposure, isDark, scene, selectedId, showGrid, transparentBg]);

  const selectedNode = useMemo(
    () => scene?.nodes.find((n) => n.id === selectedId) ?? null,
    [scene, selectedId],
  );

  // Add Primitive helper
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

  const extrudeFromDrafting = useCallback(async () => {
    try {
      const count = await invoke<number>("n3d_extrude_from_drafting", {
        wallHeight: 3.0,
        wallThickness: 0.2,
      });
      setStatusMsg(
        isFa
          ? `${count} المان سه‌بعدی از پلان ترسیم فنی ساخته شد!`
          : `Extruded ${count} 3D elements from Drafting Mode plan!`,
      );
      await refreshScene();
    } catch (err) {
      setStatusMsg(String(err));
    }
  }, [isFa, refreshScene]);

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
      );
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `nodera3d-render-${label}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setStatusMsg(isFa ? `تصویر رندر ${label} ذخیره شد.` : `Exported ${label} PNG render.`);
    },
    [camOverride, camera, displayMode, exposure, isDark, isFa, scene, selectedId, showGrid, transparentBg],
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

  // Familiar 3D Shortcuts: W/E/R (Move/Rotate/Scale), F (Focus), Delete, Ctrl+Z/Y
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const inInput =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement;
      if (inInput) return;

      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z") {
        e.preventDefault();
        void invoke<boolean>(e.shiftKey ? "n3d_redo" : "n3d_undo").then(() => refreshScene());
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === "y") {
        e.preventDefault();
        void invoke<boolean>("n3d_redo").then(() => refreshScene());
        return;
      }
      if (e.key === "Escape") {
        setCameraViewId(null);
        setCableStartId(null);
        setWalkthrough(null);
        setTurntable(false);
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
      if (k === "w") setGizmoMode("move");
      else if (k === "e") setGizmoMode("rotate");
      else if (k === "r") setGizmoMode("scale");
      else if (k === "f") focusSelected();
      else if ((e.key === "Delete" || e.key === "Backspace") && selectedId != null) {
        e.preventDefault();
        void invoke("n3d_delete_nodes", { ids: [selectedId] }).then(() => {
          setSelectedId(null);
          return refreshScene();
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusSelected, refreshScene, selectedId, walkthrough]);

  // Viewport pointer interaction (Orbit, Pan, Pick)
  const onCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isOrbit = e.button === 2 || (e.button === 0 && e.altKey);
    const isPan = e.button === 1 || (e.button === 2 && e.shiftKey);
    if (isPan) {
      e.preventDefault();
      dragRef.current = { mode: "pan", startX: e.clientX, startY: e.clientY, startCam: { ...camera } };
      return;
    }
    if (isOrbit) {
      e.preventDefault();
      dragRef.current = { mode: "orbit", startX: e.clientX, startY: e.clientY, startCam: { ...camera } };
      return;
    }
    // Left-click pick nearest projected node center
    if (e.button === 0 && scene) {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      let bestId: number | null = null;
      let bestDist = 48;
      for (const n of scene.nodes) {
        if (!n.visible) continue;
        const p = projectToScreen(n.position, vpMatrixRef.current, canvasSize.w, canvasSize.h);
        if (!p.visible) continue;
        const d = Math.hypot(p.x - sx, p.y - sy);
        if (d < bestDist) {
          bestDist = d;
          bestId = n.id;
        }
      }
      if (cableStartId != null && bestId != null && bestId !== cableStartId) {
        void invoke("n3d_add_cable", {
          fromId: cableStartId,
          toId: bestId,
          cableType: "Cat6 PoE",
          trayY: 2.75,
        }).then(() => {
          setCableStartId(null);
          setStatusMsg(isFa ? "کابل سه‌بعدی روی سینی سقف مسیریابی شد." : "3D ceiling-tray cable routed.");
          return refreshScene();
        });
        return;
      }
      setSelectedId(bestId);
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
        pitch: Math.max(-1.48, Math.min(1.48, d.startCam.pitch + dy * 0.008)),
      });
    } else if (d.mode === "pan") {
      const s = d.startCam.distance * 0.0018;
      const cosY = Math.cos(d.startCam.yaw);
      const sinY = Math.sin(d.startCam.yaw);
      setCamera({
        ...d.startCam,
        target: {
          x: d.startCam.target.x - dx * s * cosY,
          y: d.startCam.target.y + dy * s,
          z: d.startCam.target.z + dx * s * sinY,
        },
      });
    } else if (d.mode === "gizmo" && d.startNode && d.axis) {
      const delta = (dx - dy) * 0.02;
      const pos = { ...d.startNode.position };
      const rot = { ...d.startNode.rotation_deg };
      const sc = { ...d.startNode.scale };
      if (gizmoMode === "move") {
        pos[d.axis] = Number((pos[d.axis] + delta).toFixed(2));
      } else if (gizmoMode === "rotate") {
        rot[d.axis] = Number((rot[d.axis] + delta * 35).toFixed(1));
      } else {
        sc[d.axis] = Number(Math.max(0.1, sc[d.axis] + delta * 0.4).toFixed(2));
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
    if (d.mode === "gizmo" && d.startNode) {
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
    setCamera((c) => ({ ...c, distance: Math.max(1.5, Math.min(120, c.distance * factor)) }));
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
  }, [camera, canvasSize, selectedNode]);

  return (
    <div
      className="drafting-shell"
      onPointerMove={onPointerMove}
      onPointerUp={() => void onPointerUp()}
    >
      {/* Top Nodera3D Toolbar (Unified Nodera Theme) */}
      <div className="drafting-ribbon">
        <div className="drafting-ribbon-tabs">
          <button className={`drafting-tab ${tab3d === "building" ? "active" : ""}`} onClick={() => setTab3d("building")}>
            🏗 {isFa ? "ساختمان و پلان" : "Building"}
          </button>
          <button className={`drafting-tab ${tab3d === "equipment" ? "active" : ""}`} onClick={() => setTab3d("equipment")}>
            📡 {isFa ? "تجهیزات شبکه و دوربین" : "Rack & CCTV"}
          </button>
          <button className={`drafting-tab ${tab3d === "primitives" ? "active" : ""}`} onClick={() => setTab3d("primitives")}>
            🧊 {isFa ? "حجم‌های پایه" : "Primitives"}
          </button>
          <button className={`drafting-tab ${tab3d === "render" ? "active" : ""}`} onClick={() => setTab3d("render")}>
            🎬 {isFa ? "رندر، Walkthrough و خروجی" : "Render, Walkthrough & Export"}
          </button>
        </div>
        <div className="drafting-ribbon-bar">
          {tab3d === "building" && (
            <div className="drafting-group">
              <button
                className="btn"
                onClick={() =>
                  void addBuilding(
                    "Wall",
                    { building: "wall", length: 5.0, height: 3.0, thickness: 0.2, openings: [] },
                    1.5,
                    0,
                  )
                }
              >
                🧱 {isFa ? "دیوار" : "Wall"}
              </button>
              <button className="btn" onClick={() => void addOpeningToSelectedWall("door")}>
                🚪 {isFa ? "+ برش درب" : "+ Door Cutout"}
              </button>
              <button className="btn" onClick={() => void addOpeningToSelectedWall("window")}>
                🪟 {isFa ? "+ برش پنجره" : "+ Window Cutout"}
              </button>
              <button
                className="btn"
                onClick={() =>
                  void addBuilding("Floor", { building: "floor_slab", width: 8.0, depth: 8.0, thickness: 0.16 }, 0.08, 0)
                }
              >
                ▭ {isFa ? "کف / سقف" : "Floor/Roof"}
              </button>
              <button
                className="btn"
                onClick={() =>
                  void addBuilding("Column", { building: "column", width: 0.4, depth: 0.4, height: 3.0 }, 1.5, 0)
                }
              >
                ▮ {isFa ? "ستون" : "Column"}
              </button>
              <button
                className="btn"
                onClick={() =>
                  void addBuilding("Stairs", { building: "stairs", width: 1.2, total_height: 3.0, total_run: 3.8, steps: 12 }, 1.5, 1)
                }
              >
                🪜 {isFa ? "پله" : "Stairs"}
              </button>
              <button className="btn net-bridge" onClick={() => void extrudeFromDrafting()}>
                🏗 {isFa ? "تبدیل پلان ۲بعدی به ۳بعدی" : "Extrude 2D Plan"}
              </button>
            </div>
          )}

          {tab3d === "equipment" && (
            <div className="drafting-group">
              <button className="btn" onClick={() => void addEquipment("Rack 42U", "rack19_u42", 1.0, 4)}>
                🗄 {isFa ? "رک ۱۹ اینچ" : "Rack 42U"}
              </button>
              <button className="btn" onClick={() => void addEquipment("Switch 24P", "switch24", 1.1, 4)}>
                🔀 {isFa ? "سوئیچ" : "Switch"}
              </button>
              <button className="btn" onClick={() => void addEquipment("Server 2U", "server2_u", 0.9, 4)}>
                🖥 {isFa ? "سرور" : "Server"}
              </button>
              <button className="btn" onClick={() => void addEquipment("UPS", "ups_tower", 0.24, 4)}>
                🔋 UPS
              </button>
              <button className="btn" onClick={() => void addEquipment("NVR", "nvr_box", 0.85, 4)}>
                📼 NVR
              </button>
              <button className="btn" onClick={() => void addEquipment("Bullet Cam", "camera_bullet", 2.6, 3)}>
                📹 {isFa ? "بولت" : "Bullet"}
              </button>
              <button className="btn" onClick={() => void addEquipment("Dome Cam", "camera_dome", 2.85, 3)}>
                🎥 {isFa ? "دام" : "Dome"}
              </button>
              <button className="btn" onClick={() => void addEquipment("PTZ Cam", "camera_ptz", 2.65, 3)}>
                📡 PTZ
              </button>
              <button className="btn" onClick={() => void addEquipment("Fisheye", "camera_fisheye", 2.88, 3)}>
                👁 Fisheye
              </button>
              <button className="btn" onClick={() => void addEquipment("Wi-Fi AP", "access_point", 2.88, 5)}>
                📶 AP
              </button>
              <button className="btn" onClick={() => void addEquipment("Desk", "desk_monitor", 0.74, 1)}>
                🖥 {isFa ? "میز و مانیتور" : "Desk"}
              </button>
            </div>
          )}

          {tab3d === "render" && (
            <div className="drafting-group">
              <button className="btn net-bridge" onClick={() => renderPng(1920, 1080, "1080p")}>
                📸 {isFa ? "رندر PNG (1080p)" : "Render 1080p"}
              </button>
              <button className="btn net-bridge" onClick={() => renderPng(3840, 2160, "4K")}>
                🎬 {isFa ? "رندر PNG 4K" : "Render 4K"}
              </button>
              <label className="drafting-inline-field">
                <input
                  type="checkbox"
                  checked={transparentBg}
                  onChange={(e) => setTransparentBg(e.target.checked)}
                />
                <span>{isFa ? "پس‌زمینه شفاف" : "Transparent BG"}</span>
              </label>
              <label className="drafting-inline-field">
                <span>Exposure ({exposure.toFixed(2)})</span>
                <input
                  type="range"
                  min="0.5"
                  max="2.2"
                  step="0.05"
                  value={exposure}
                  onChange={(e) => setExposure(Number(e.target.value))}
                  style={{ width: 76 }}
                />
              </label>
              <button
                className={`btn ${walkthrough ? "active" : ""}`}
                onClick={() => {
                  setTurntable(false);
                  setWalkthrough((w) => (w ? null : { x: 0, y: 1.65, z: 5.5, yaw: Math.PI, pitch: 0 }));
                  setStatusMsg(isFa ? "حالت Walkthrough فعال شد (WASD حرکت، Q/E ارتفاع، Esc خروج)" : "Walkthrough active (WASD move, Q/E up/down, Esc exit)");
                }}
              >
                🚶 {isFa ? "گشت‌وگذار WASD" : "Walkthrough"}
              </button>
              <button className={`btn ${turntable ? "active" : ""}`} onClick={() => setTurntable((v) => !v)}>
                🔄 Turntable 360°
              </button>
              <button className="btn" onClick={() => void export3dFormat("gltf")}>
                ⬇ glTF 2.0
              </button>
              <button className="btn" onClick={() => void export3dFormat("obj")}>
                ⬇ OBJ
              </button>
              <button className="btn" onClick={() => void export3dFormat("stl")}>
                ⬇ STL
              </button>
            </div>
          )}

          {tab3d === "primitives" && (
            <div className="drafting-group">
              <button
                className="btn"
                onClick={() => void addPrimitive("Box", { shape: "box", width: 1.6, height: 1.6, depth: 1.6 }, 0.8, 5)}
              >
                🧊 {isFa ? "مکعب" : "Box"}
              </button>
              <button
                className="btn"
                onClick={() => void addPrimitive("Cylinder", { shape: "cylinder", radius: 0.6, height: 2.0, segments: 24 }, 1.0, 3)}
              >
                🛢 {isFa ? "استوانه" : "Cylinder"}
              </button>
              <button
                className="btn"
                onClick={() => void addPrimitive("Sphere", { shape: "sphere", radius: 0.85, rings: 16, segments: 24 }, 0.85, 2)}
              >
                ⚪ {isFa ? "کره" : "Sphere"}
              </button>
              <button
                className="btn"
                onClick={() => void addPrimitive("Cone", { shape: "cone", radius: 0.8, height: 1.8, segments: 24 }, 0.9, 1)}
              >
                ▲ {isFa ? "مخروط" : "Cone"}
              </button>
              <button
                className="btn"
                onClick={() => void addPrimitive("Plane", { shape: "plane", width: 4.0, depth: 4.0 }, 0.02, 0)}
              >
                ▱ {isFa ? "صفحه" : "Plane"}
              </button>
              <button
                className="btn"
                onClick={() => void addPrimitive("Pyramid", { shape: "pyramid", width: 1.6, height: 1.8, depth: 1.6 }, 0.9, 4)}
              >
                △ {isFa ? "هرم" : "Pyramid"}
              </button>
            </div>
          )}

          <div className="drafting-group">
            <button className={`btn ${gizmoMode === "move" ? "active" : ""}`} onClick={() => setGizmoMode("move")}>
              ✥ {isFa ? "انتقال (W)" : "Move (W)"}
            </button>
            <button className={`btn ${gizmoMode === "rotate" ? "active" : ""}`} onClick={() => setGizmoMode("rotate")}>
              ↻ {isFa ? "چرخش (E)" : "Rotate (E)"}
            </button>
            <button className={`btn ${gizmoMode === "scale" ? "active" : ""}`} onClick={() => setGizmoMode("scale")}>
              ⤢ {isFa ? "مقیاس (R)" : "Scale (R)"}
            </button>
          </div>

          <div className="drafting-group">
            <select
              className="select"
              value={displayMode}
              onChange={(e) => setDisplayMode(e.target.value as DisplayMode3D)}
              style={{ background: "var(--panel-alt)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 7, padding: "4px 8px", fontSize: 12 }}
            >
              <option value="shaded_edges">{isFa ? "سایه‌دار + لبه‌ها" : "Shaded + Edges"}</option>
              <option value="shaded">{isFa ? "سایه‌دار (Shaded)" : "Shaded"}</option>
              <option value="wireframe">{isFa ? "سیمی (Wireframe)" : "Wireframe"}</option>
              <option value="xray">{isFa ? "شفاف (X-Ray)" : "X-Ray"}</option>
            </select>
            <button className={`btn ${camera.ortho ? "active" : ""}`} onClick={() => setCamera((c) => ({ ...c, ortho: !c.ortho }))}>
              {camera.ortho ? "Ortho" : "Persp"}
            </button>
            <button className={`btn ${showGrid ? "active" : ""}`} onClick={() => setShowGrid((v) => !v)}>
              # {isFa ? "شبکه" : "Grid"}
            </button>
            <button className="btn" onClick={focusSelected}>
              ⌖ {isFa ? "فوکوس (F)" : "Focus (F)"}
            </button>
          </div>

          <div className="drafting-group">
            <button className={`btn ${showFovCones ? "active" : ""}`} onClick={() => setShowFovCones((v) => !v)}>
              🔦 {isFa ? "مخروط دید" : "FOV Cones"}
            </button>
            <button className={`btn ${coverage ? "active" : ""}`} onClick={() => void runCoverageAnalysis()}>
              🛡 {isFa ? "تحلیل نقاط کور" : "Blind Spots"}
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
              👁 {isFa ? "نمای دوربین" : "Cam View"}
            </button>
            <button
              className={`btn ${cableStartId != null ? "active" : ""}`}
              onClick={() => {
                if (cableStartId != null) {
                  setCableStartId(null);
                } else if (selectedId != null) {
                  setCableStartId(selectedId);
                  setStatusMsg(isFa ? "روی تجهیز مقصد کلیک کنید تا کابل ۳بعدی کشیده شود." : "Click destination equipment to route 3D cable.");
                } else {
                  setStatusMsg(isFa ? "ابتدا تجهیز مبدا را انتخاب کنید." : "Select source equipment first.");
                }
              }}
            >
              🔌 {isFa ? "کابل ۳بعدی" : "3D Cable"}
            </button>
            <button className={`btn ${showLabels ? "active" : ""}`} onClick={() => setShowLabels((v) => !v)}>
              🏷 {isFa ? "برچسب" : "Labels"}
            </button>
          </div>

          <div className="drafting-group">
            <button
              className="btn"
              disabled={!scene?.can_undo}
              onClick={() => void invoke("n3d_undo").then(() => refreshScene())}
            >
              ↶
            </button>
            <button
              className="btn"
              disabled={!scene?.can_redo}
              onClick={() => void invoke("n3d_redo").then(() => refreshScene())}
            >
              ↷
            </button>
          </div>
        </div>
      </div>

      {/* Body: Left Scene Explorer | Center WebGL2 Viewport | Right Properties & Material Editor */}
      <div className="drafting-body">
        {/* Left Panel: Scene Explorer */}
        <aside className="drafting-panel" style={{ width: 230, borderInlineStart: "none", borderInlineEnd: "1px solid var(--border)" }}>
          <div className="drafting-panel-header">
            <span>{isFa ? "صحنه (Scene Explorer)" : "Scene Explorer"}</span>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>{scene?.nodes.length ?? 0}</span>
          </div>
          <div className="drafting-layer-list">
            {(scene?.nodes ?? []).map((n) => (
              <div
                key={n.id}
                className={`drafting-layer-row ${selectedId === n.id ? "current" : ""}`}
                onClick={() => setSelectedId(n.id)}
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
            style={{ display: "block", width: "100%", height: "100%", cursor: "grab" }}
            onPointerDown={onCanvasPointerDown}
            onWheel={onWheel}
            onContextMenu={(e) => e.preventDefault()}
          />

          {/* Milestone 3 SVG Projection Overlay: Coverage Heatmap, 3D Volumetric FOV Cones, 3D Cables & Persian/RTL Billboards */}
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

              {/* 2. Volumetric 3D Camera FOV Cones */}
              {showFovCones &&
                cameraViewId == null &&
                scene.nodes.filter((n) => n.visible && isCameraNode(n)).map((cam) => {
                  const o = projectToScreen(cam.position, vpMatrixRef.current, canvasSize.w, canvasSize.h);
                  if (!o.visible) return null;
                  const range = Math.max(2, cam.meta?.range_m ?? 10);
                  const fov = cam.meta?.fov_deg ?? 78;
                  const yaw = (cam.rotation_deg.y * Math.PI) / 180;
                  const tilt = ((cam.meta?.tilt_deg ?? -18) * Math.PI) / 180;
                  if (fov >= 350) {
                    const ringPts: string[] = [];
                    for (let i = 0; i < 20; i++) {
                      const a = (i / 20) * Math.PI * 2;
                      const wp = { x: cam.position.x + Math.cos(a) * range, y: 0.08, z: cam.position.z + Math.sin(a) * range };
                      const sp = projectToScreen(wp, vpMatrixRef.current, canvasSize.w, canvasSize.h);
                      if (sp.visible) ringPts.push(`${sp.x},${sp.y}`);
                    }
                    return (
                      <polygon
                        key={`fov-${cam.id}`}
                        points={ringPts.join(" ")}
                        fill="rgba(0, 229, 229, 0.16)"
                        stroke="#00e5e5"
                        strokeWidth={1.2}
                      />
                    );
                  }
                  const halfH = ((fov * 0.5) * Math.PI) / 180;
                  const halfV = halfH * 0.6;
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
                  return (
                    <g key={`fov-${cam.id}`}>
                      <polygon
                        points={`${o.x},${o.y} ${corners[0].x},${corners[0].y} ${corners[1].x},${corners[1].y}`}
                        fill="rgba(0, 229, 229, 0.14)"
                        stroke="rgba(0, 229, 229, 0.65)"
                        strokeWidth={1}
                      />
                      <polygon
                        points={`${o.x},${o.y} ${corners[2].x},${corners[2].y} ${corners[3].x},${corners[3].y}`}
                        fill="rgba(0, 229, 229, 0.16)"
                        stroke="rgba(0, 229, 229, 0.65)"
                        strokeWidth={1}
                      />
                      <polygon
                        points={corners.map((c) => `${c.x},${c.y}`).join(" ")}
                        fill="rgba(22, 139, 255, 0.10)"
                        stroke="rgba(0, 229, 229, 0.55)"
                        strokeDasharray="4 3"
                        strokeWidth={1}
                      />
                    </g>
                  );
                })}

              {/* 3. 3D Ceiling-Tray Cable Runs */}
              {scene.cables.map((cab) => {
                const pts = cab.points
                  .map((pt) => projectToScreen(pt, vpMatrixRef.current, canvasSize.w, canvasSize.h))
                  .filter((s) => s.visible);
                if (pts.length < 2) return null;
                const mid = pts[Math.floor(pts.length / 2)];
                return (
                  <g key={`cab-${cab.id}`}>
                    <polyline
                      points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                      fill="none"
                      stroke="#22c55e"
                      strokeWidth={2.4}
                    />
                    <rect x={mid.x - 26} y={mid.y - 11} width={52} height={17} rx={4} fill="rgba(11,14,22,0.85)" />
                    <text x={mid.x} y={mid.y + 1} textAnchor="middle" fontSize={10} fontWeight={700} fill="#22c55e">
                      {cab.length_m.toFixed(1)}m
                    </text>
                  </g>
                );
              })}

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
                  <line
                    x1={gizmoOverlay.o.x}
                    y1={gizmoOverlay.o.y}
                    x2={tip.x}
                    y2={tip.y}
                    stroke={col}
                    strokeWidth={3}
                  />
                  <circle cx={tip.x} cy={tip.y} r={7} fill={col} stroke="#ffffff" strokeWidth={1.5} />
                  <text
                    x={tip.x}
                    y={tip.y + 3.5}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight={700}
                    fill="#ffffff"
                  >
                    {lbl}
                  </text>
                </g>
              ))}
            </svg>
          )}

          {/* Quick ViewCube & Preset Views */}
          <div style={{ position: "absolute", top: 12, right: 14, display: "flex", flexDirection: "column", gap: 4 }}>
            <button
              className="st-toggle"
              onClick={() => setCamera((c) => ({ ...c, yaw: 0.72, pitch: 0.48, ortho: false }))}
            >
              ISO
            </button>
            <button
              className="st-toggle"
              onClick={() => setCamera((c) => ({ ...c, yaw: 0, pitch: 1.46, ortho: true }))}
            >
              TOP
            </button>
            <button
              className="st-toggle"
              onClick={() => setCamera((c) => ({ ...c, yaw: 0, pitch: 0.02, ortho: true }))}
            >
              FRONT
            </button>
            <button
              className="st-toggle"
              onClick={() => setCamera((c) => ({ ...c, yaw: -Math.PI * 0.5, pitch: 0.02, ortho: true }))}
            >
              LEFT
            </button>
          </div>
        </div>

        {/* Right Panel: Properties & PBR Material Editor */}
        <aside className="drafting-panel">
          <div className="drafting-panel-header">
            <span>{isFa ? "ویژگی‌ها و متریال PBR" : "Properties & PBR Material"}</span>
          </div>
          {selectedNode ? (
            <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10, overflowY: "auto" }}>
              <div style={{ fontWeight: 700, color: "var(--accent)" }}>{selectedNode.name}</div>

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
              </div>

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 12 }}>{isFa ? "متریال PBR" : "PBR Material"}</div>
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
          ) : (
            <div style={{ padding: 14, color: "var(--muted)" }}>
              {isFa ? "یک جسم سه‌بعدی را در صحنه انتخاب کنید." : "Select a 3D object in the viewport or Scene Explorer."}
            </div>
          )}
        </aside>
      </div>

      {/* Status Bar */}
      <div className="drafting-statusbar">
        <span>
          Nodera3D WebGL2 &nbsp;|&nbsp; {scene?.total_triangles ?? 0} {isFa ? "مثلث" : "tris"} &nbsp;|&nbsp; 🔌 {(scene?.total_cable_meters ?? 0).toFixed(1)}m{statusMsg ? `  •  ${statusMsg}` : ""}
        </span>
        <span>
          {isFa
            ? "W/E/R: گیزما • F: فوکوس • Alt+چپ / راست‌کلیک: چرخش دوربین • وسط موس: جابجایی"
            : "W/E/R: Gizmo • F: Focus • Alt+LMB / RMB: Orbit • MMB: Pan • Wheel: Zoom"}
        </span>
      </div>
    </div>
  );
};
