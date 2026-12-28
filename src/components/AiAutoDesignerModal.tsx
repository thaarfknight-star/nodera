import React, { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { CadEntity, FloorPlanUnderlay } from "../editor/types";
import type {
  AiCameraOptimizerConfig,
  AiCameraPlacementPlan,
  AiFloorPlanAnalysis,
  AiFullDesignPlan,
  AiNetworkBomConfig,
  AiNetworkBomPlan,
  AiPlacedCamera,
  AiPlanBoundary,
  AiPoint2,
  AiUserCameraPreference,
  AiRasterFloorPlanInput,
  AiServerRoomMode,
  AiVectorFloorPlanInput,
  AiVectorSegmentInput,
} from "../editor/aiTypes";
import {
  createDefaultRectZone,
  insertVertexOnLongestEdge,
  removePolygonVertex,
} from "../editor/boundaryUtils";
import {
  applyCameraOverrideToParts,
  CAMERA_MODEL_OPTIONS,
  clearLearnedCameraPreferences,
  loadLearnedCameraPreferences,
  recordCameraOverride,
} from "../editor/cameraDecision";

interface AiAutoDesignerModalProps {
  lang: "en" | "fa";
  floorPlan: FloorPlanUnderlay | null;
  cadEntities: CadEntity[];
  cadScalePxPerM: number;
  onClose: () => void;
  onImportFloorPlan: () => Promise<void>;
  onApplyPlan: (
    plan: AiFullDesignPlan,
    options: { syncTo3D: boolean; clearExisting: boolean }
  ) => Promise<void> | void;
  guidedFloorContext?: {
    floorIndex: number;
    totalFloors: number;
    floorName: string;
    targetCameraCount: number;
    onNextFloor: () => void;
    onFinishFlow: () => void;
  } | null;
}

type UiMode = "one_click" | "wizard";
type WizardStep = 1 | 2 | 3 | 4;
type InputSource = "floor_plan" | "cad_vectors";

const HEATMAP_COLORS: Record<number, string> = {
  1: "rgba(239, 68, 68, 0.34)", // BlindSpot (red)
  2: "rgba(245, 158, 11, 0.25)", // Detection (amber)
  3: "rgba(59, 130, 246, 0.26)", // Observation (blue)
  4: "rgba(16, 185, 129, 0.28)", // Recognition (emerald)
  5: "rgba(34, 211, 238, 0.32)", // Identification (cyan)
};

async function rasterizeDataUrlToLuma(
  dataUrl: string,
  basePixelsPerMeter: number
): Promise<{ width: number; height: number; luma: number[]; metersPerPixel: number | null }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const maxDim = 520;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(16, Math.round((img.naturalWidth || 100) * scale));
      const h = Math.max(16, Math.round((img.naturalHeight || 100) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas 2D context unavailable"));
        return;
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h).data;
      const luma = new Array<number>(w * h);
      for (let i = 0; i < w * h; i++) {
        const r = pixels[i * 4];
        const g = pixels[i * 4 + 1];
        const b = pixels[i * 4 + 2];
        luma[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      }
      const mpp =
        basePixelsPerMeter > 0 && scale > 0 ? 1 / (basePixelsPerMeter * scale) : null;
      resolve({ width: w, height: h, luma, metersPerPixel: mpp });
    };
    img.onerror = () => reject(new Error("Failed to decode floor plan image"));
    img.src = dataUrl;
  });
}

function buildVectorInput(
  cadEntities: CadEntity[],
  cadScalePxPerM: number,
  serverRoomMode: AiServerRoomMode
): AiVectorFloorPlanInput {
  const pxPerM = cadScalePxPerM > 0 ? cadScalePxPerM : 40;
  const segments: AiVectorSegmentInput[] = [];
  for (const ent of cadEntities) {
    if (ent.kind === "dimension" || ent.kind === "label") continue;
    const layer =
      ent.kind === "wall"
        ? "A-WALL"
        : ent.kind === "door"
          ? "A-DOOR"
          : ent.kind === "column"
            ? "A-COLUMN"
            : "A-WALL";
    if (ent.kind === "rect") {
      const x1 = ent.x1 / pxPerM;
      const y1 = ent.y1 / pxPerM;
      const x2 = ent.x2 / pxPerM;
      const y2 = ent.y2 / pxPerM;
      segments.push(
        { start: { x: x1, y: y1 }, end: { x: x2, y: y1 }, layer },
        { start: { x: x2, y: y1 }, end: { x: x2, y: y2 }, layer },
        { start: { x: x2, y: y2 }, end: { x: x1, y: y2 }, layer },
        { start: { x: x1, y: y2 }, end: { x: x1, y: y1 }, layer }
      );
    } else {
      segments.push({
        start: { x: ent.x1 / pxPerM, y: ent.y1 / pxPerM },
        end: { x: ent.x2 / pxPerM, y: ent.y2 / pxPerM },
        layer,
      });
    }
  }
  return {
    segments,
    unit_to_meters: 1.0,
    server_room_mode: serverRoomMode,
  };
}

export const AiAutoDesignerModal: React.FC<AiAutoDesignerModalProps> = ({
  lang,
  floorPlan,
  cadEntities,
  cadScalePxPerM,
  onClose,
  onImportFloorPlan,
  onApplyPlan,
  guidedFloorContext,
}) => {
  const isFa = lang === "fa";

  const hasFloorPlan = Boolean(floorPlan && floorPlan.data_url);
  const hasCad = cadEntities.length > 0;

  const [uiMode, setUiMode] = useState<UiMode>("one_click");
  const [wizardStep, setWizardStep] = useState<WizardStep>(1);
  const [source, setSource] = useState<InputSource>(hasFloorPlan ? "floor_plan" : "cad_vectors");

  // Server room placement mode (AutoSuggest vs UserSpecified)
  const [serverRoomModeKind, setServerRoomModeKind] = useState<"auto_suggest" | "user_specified">(
    "auto_suggest"
  );
  const [customServerPt, setCustomServerPt] = useState<AiPoint2 | null>(null);
  const [pickingServerRoom, setPickingServerRoom] = useState(false);

  // Camera optimizer editable settings
  const [camConfig, setCamConfig] = useState<AiCameraOptimizerConfig>({
    target_coverage_percent: 95,
    default_mount_height_m: 3.0,
    default_resolution_px: 2560,
    sample_spacing_m: 1.2,
    heatmap_cell_size_m: 0.75,
    enforce_door_identification: true,
    allow_fisheye_in_halls: true,
    max_cameras: 64,
    min_boundary_margin_m: 0.35,
  });

  // Network & BOM editable settings
  const [netConfig, setNetConfig] = useState<AiNetworkBomConfig>({
    retention_days: 30,
    max_cat6_run_m: 90,
    spare_port_percent: 20,
    ups_backup_minutes: 30,
    ups_power_factor: 0.7,
    ups_safety_margin: 1.25,
    include_wifi_aps: false,
    wifi_target_range_m: 16,
    cable_slack_factor: 1.2,
    hdd_drive_tb: 8,
  });

  // Results state
  const [analysis, setAnalysis] = useState<AiFloorPlanAnalysis | null>(null);
  const [cameraPlan, setCameraPlan] = useState<AiCameraPlacementPlan | null>(null);
  const [networkBom, setNetworkBom] = useState<AiNetworkBomPlan | null>(null);
  const [disabledCameraIds, setDisabledCameraIds] = useState<Set<number>>(new Set());
  const [learnedPrefs, setLearnedPrefs] = useState<AiUserCameraPreference[]>(() =>
    loadLearnedCameraPreferences()
  );
  const [learnedNotice, setLearnedNotice] = useState<string | null>(null);

  // Milestone 1: Detected & user-editable Plan Boundary + mandatory confirmation gate
  const [editableBoundary, setEditableBoundary] = useState<AiPlanBoundary | null>(null);
  const [boundaryConfirmed, setBoundaryConfirmed] = useState(false);
  const [showBoundaryLayer, setShowBoundaryLayer] = useState(true);
  const [draggingVertex, setDraggingVertex] = useState<{
    target: "building" | "exterior" | "excluded";
    polyIdx: number;
    vertIdx: number;
  } | null>(null);

  // Preview toggles & apply options
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showFovPolys, setShowFovPolys] = useState(true);
  const [showCables, setShowCables] = useState(true);
  const [syncTo3D, setSyncTo3D] = useState(true);
  const [clearExisting, setClearExisting] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);

  const serverRoomModePayload: AiServerRoomMode = useMemo(() => {
    if (serverRoomModeKind === "user_specified" && customServerPt) {
      return { mode: "user_specified", point: customServerPt };
    }
    return { mode: "auto_suggest" };
  }, [serverRoomModeKind, customServerPt]);

  const activeCameras = useMemo(() => {
    if (!cameraPlan) return [];
    return cameraPlan.cameras.filter((c) => !disabledCameraIds.has(c.id));
  }, [cameraPlan, disabledCameraIds]);

  const prepareInput = async (): Promise<
    | { kind: "raster"; payload: AiRasterFloorPlanInput }
    | { kind: "vector"; payload: AiVectorFloorPlanInput }
  > => {
    if (source === "floor_plan") {
      if (!floorPlan || !floorPlan.data_url) {
        throw new Error(
          isFa
            ? "ابتدا یک نقشه (PNG/JPG/PDF/DWG/SVG) وارد پروژه کنید."
            : "Please import a floor plan (PNG/JPG/PDF/DWG/SVG) first."
        );
      }
      const raster = await rasterizeDataUrlToLuma(
        floorPlan.data_url,
        floorPlan.pixels_per_meter || 0
      );
      return {
        kind: "raster",
        payload: {
          width: raster.width,
          height: raster.height,
          luma: raster.luma,
          meters_per_pixel: raster.metersPerPixel,
          server_room_mode: serverRoomModePayload,
        },
      };
    }
    if (cadEntities.length === 0) {
      throw new Error(
        isFa
          ? "هیچ خط یا دیوار برداری (CAD) در صفحه فعال یافت نشد."
          : "No CAD vector walls/entities found on the active page."
      );
    }
    return {
      kind: "vector",
      payload: buildVectorInput(cadEntities, cadScalePxPerM, serverRoomModePayload),
    };
  };

  const buildDefaultBoundary = (res: AiFloorPlanAnalysis): AiPlanBoundary => {
    if (res.plan_boundary && res.plan_boundary.building_polygon.length >= 3) {
      return {
        ...res.plan_boundary,
        building_polygon: res.plan_boundary.building_polygon.map((pt) => ({ ...pt })),
        exterior_zones: (res.plan_boundary.exterior_zones || []).map((z) => z.map((pt) => ({ ...pt }))),
        excluded_zones: (res.plan_boundary.excluded_zones || []).map((z) => z.map((pt) => ({ ...pt }))),
        min_edge_margin_m: res.plan_boundary.min_edge_margin_m ?? camConfig.min_boundary_margin_m ?? 0.35,
      };
    }
    const pad = 0.25;
    return {
      building_polygon: [
        { x: pad, y: pad },
        { x: Math.max(pad + 1, res.width_m - pad), y: pad },
        { x: Math.max(pad + 1, res.width_m - pad), y: Math.max(pad + 1, res.depth_m - pad) },
        { x: pad, y: Math.max(pad + 1, res.depth_m - pad) },
      ],
      exterior_zones: [],
      excluded_zones: [],
      min_edge_margin_m: camConfig.min_boundary_margin_m ?? 0.35,
      removed_outliers_count: 0,
      confidence: 0.7,
    };
  };

  const handleDetectBoundary = async () => {
    setBusy(true);
    setErrorMsg(null);
    const t0 = performance.now();
    try {
      const inp = await prepareInput();
      const res: AiFloorPlanAnalysis =
        inp.kind === "raster"
          ? await invoke<AiFloorPlanAnalysis>("nai_analyze_raster_plan", { input: inp.payload })
          : await invoke<AiFloorPlanAnalysis>("nai_analyze_vector_plan", { input: inp.payload });
      setAnalysis(res);
      setEditableBoundary(buildDefaultBoundary(res));
      setBoundaryConfirmed(false);
      setShowBoundaryLayer(true);
      setCameraPlan(null);
      setNetworkBom(null);
      setDisabledCameraIds(new Set());
      setElapsedMs(Math.round(performance.now() - t0));
      if (uiMode === "wizard") setWizardStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmBoundaryAndPlace = async (alsoSolveNetwork: boolean) => {
    if (!analysis || !editableBoundary) return;
    setBusy(true);
    setErrorMsg(null);
    const t0 = performance.now();
    try {
      const effectiveCamConfig: AiCameraOptimizerConfig = {
        ...camConfig,
        boundary_override: editableBoundary,
        min_boundary_margin_m: editableBoundary.min_edge_margin_m,
        user_preferences: learnedPrefs,
      };
      const camRes = await invoke<AiCameraPlacementPlan>("nai_optimize_cameras", {
        analysis,
        config: effectiveCamConfig,
      });
      setBoundaryConfirmed(true);
      setCameraPlan(camRes);
      setDisabledCameraIds(new Set());

      if (alsoSolveNetwork) {
        const netRes = await invoke<AiNetworkBomPlan>("nai_solve_network_bom", {
          analysis,
          cameraPlan: camRes,
          config: netConfig,
        });
        setNetworkBom(netRes);
      } else {
        setNetworkBom(null);
        setWizardStep(3);
      }
      setElapsedMs(Math.round(performance.now() - t0));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOverrideCameraModel = (cam: AiPlacedCamera, newStencilId: string) => {
    if (!cameraPlan || !newStencilId || cam.stencil_id === newStencilId) return;
    const { cameraPlan: nextCam, networkBom: nextNet } = applyCameraOverrideToParts(
      cameraPlan,
      networkBom,
      cam.id,
      newStencilId
    );
    setCameraPlan(nextCam);
    if (nextNet) setNetworkBom(nextNet);
    if (cam.space_kind) {
      const updatedPrefs = recordCameraOverride(cam.space_kind, newStencilId);
      setLearnedPrefs(updatedPrefs);
      const chosen = CAMERA_MODEL_OPTIONS.find((m) => m.stencil_id === newStencilId);
      setLearnedNotice(
        isFa
          ? `اصلاح ذخیره شد: AI برای فضاهای مشابه از «${chosen?.label_fa ?? newStencilId}» استفاده خواهد کرد.`
          : `Saved preference: AI will use "${chosen?.label_en ?? newStencilId}" for similar zones.`
      );
    }
  };

  const handleResetLearnedPrefs = () => {
    clearLearnedCameraPreferences();
    setLearnedPrefs([]);
    setLearnedNotice(
      isFa ? "حافظه ترجیحات مدل دوربین پاک شد." : "Learned camera preferences cleared."
    );
  };

  const handleRunOneClick = async () => {
    // Mandatory Milestone 1 gate: always detect & show Plan Boundary first; never place cameras before user confirms.
    if (!analysis || !editableBoundary || !boundaryConfirmed) {
      await handleDetectBoundary();
      return;
    }
    await handleConfirmBoundaryAndPlace(true);
  };

  const handleStep1Analyze = async () => {
    await handleDetectBoundary();
  };

  const handleStep2OptimizeCameras = async () => {
    await handleConfirmBoundaryAndPlace(false);
  };

  const handleStep3SolveNetwork = async () => {
    if (!analysis || !cameraPlan) return;
    setBusy(true);
    setErrorMsg(null);
    const t0 = performance.now();
    try {
      const filteredPlan: AiCameraPlacementPlan = {
        ...cameraPlan,
        cameras: activeCameras,
        total_cameras: activeCameras.length,
        total_poe_watts: activeCameras.reduce((s, c) => s + c.poe_watts, 0),
        total_bitrate_mbps: activeCameras.reduce((s, c) => s + c.bitrate_mbps, 0),
      };
      const res = await invoke<AiNetworkBomPlan>("nai_solve_network_bom", {
        analysis,
        cameraPlan: filteredPlan,
        config: netConfig,
      });
      setNetworkBom(res);
      setElapsedMs(Math.round(performance.now() - t0));
      setWizardStep(4);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportBomCsv = () => {
    if (!networkBom) return;
    const header = isFa
      ? "دسته,تجهیز,مشخصات,تعداد,واحد"
      : "Category,Item,Specification,Quantity,Unit";
    const rows = networkBom.bom.map((b) =>
      [
        b.category,
        isFa ? b.item_fa : b.item_en,
        b.spec,
        String(b.quantity),
        b.unit,
      ]
        .map((cell) => `"${cell.replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = "\uFEFF" + [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "nodera-ai-bom.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApply = async () => {
    if (!analysis || !cameraPlan || !networkBom) return;
    const filteredCameraPlan: AiCameraPlacementPlan = {
      ...cameraPlan,
      cameras: activeCameras,
      total_cameras: activeCameras.length,
      total_poe_watts: activeCameras.reduce((s, c) => s + c.poe_watts, 0),
      total_bitrate_mbps: activeCameras.reduce((s, c) => s + c.bitrate_mbps, 0),
    };
    await onApplyPlan(
      {
        analysis,
        cameras: filteredCameraPlan,
        network_bom: networkBom,
      },
      { syncTo3D, clearExisting }
    );
    onClose();
  };

  const handlePreviewClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!pickingServerRoom || !analysis) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    const pt: AiPoint2 = {
      x: Math.round(nx * analysis.width_m * 100) / 100,
      y: Math.round(ny * analysis.depth_m * 100) / 100,
    };
    setCustomServerPt(pt);
    setServerRoomModeKind("user_specified");
    setPickingServerRoom(false);
    // Update live analysis preview immediately so the pin moves right away.
    setAnalysis({
      ...analysis,
      suggested_server_room: pt,
      server_room_source: "user_specified",
    });
  };

  const clientToPlanPoint = (
    e: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>
  ): AiPoint2 | null => {
    if (!analysis) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return {
      x: Math.round(nx * analysis.width_m * 100) / 100,
      y: Math.round(ny * analysis.depth_m * 100) / 100,
    };
  };

  const handlePreviewPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingVertex || !editableBoundary) return;
    const pt = clientToPlanPoint(e);
    if (!pt) return;
    setBoundaryConfirmed(false);
    setEditableBoundary((prev) => {
      if (!prev) return prev;
      if (draggingVertex.target === "building") {
        const nextPoly = prev.building_polygon.map((v, i) =>
          i === draggingVertex.vertIdx ? pt : v
        );
        return { ...prev, building_polygon: nextPoly };
      }
      if (draggingVertex.target === "exterior") {
        const nextZones = prev.exterior_zones.map((z, zi) =>
          zi === draggingVertex.polyIdx
            ? z.map((v, vi) => (vi === draggingVertex.vertIdx ? pt : v))
            : z
        );
        return { ...prev, exterior_zones: nextZones };
      }
      const nextExcl = prev.excluded_zones.map((z, zi) =>
        zi === draggingVertex.polyIdx
          ? z.map((v, vi) => (vi === draggingVertex.vertIdx ? pt : v))
          : z
      );
      return { ...prev, excluded_zones: nextExcl };
    });
  };

  const handlePreviewPointerUp = () => {
    if (draggingVertex) setDraggingVertex(null);
  };

  const canApply = Boolean(analysis && cameraPlan && networkBom);

  return (
    <div className="ai-modal-backdrop" onClick={onClose}>
      <div
        className="ai-modal-shell"
        dir={isFa ? "rtl" : "ltr"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ai-modal-header">
          <div>
            <div className="ai-modal-title">
              ✨{" "}
              {isFa
                ? "هوش مصنوعی محلی طراحی دوربین و شبکه Nodera"
                : "Nodera Local AI CCTV & Network Designer"}
            </div>
            <div className="ai-modal-subtitle">
              {isFa
                ? "۱۰۰٪ آفلاین و محلی روی CPU — تحلیل نقشه، DORI، حداقل دوربین، سوئیچ PoE و لیست تجهیزات (BOM)"
                : "100% Offline CPU Engine — Floor-Plan Analysis, IEC 62676-4 DORI, Min Cameras, PoE Switches & BOM"}
              {elapsedMs !== null && (
                <span className="ai-latency-pill">
                  ⚡ {elapsedMs} ms
                </span>
              )}
            </div>
          </div>

          <div className="ai-mode-tabs">
            <button
              className={`ai-mode-tab ${uiMode === "one_click" ? "active" : ""}`}
              onClick={() => setUiMode("one_click")}
            >
              ⚡ {isFa ? "طراحی تک‌کلیک" : "1-Click Auto"}
            </button>
            <button
              className={`ai-mode-tab ${uiMode === "wizard" ? "active" : ""}`}
              onClick={() => setUiMode("wizard")}
            >
              🧭 {isFa ? "ویزارد مرحله‌به‌مرحله" : "Step-by-Step Wizard"}
            </button>
            <button className="ai-close-btn" onClick={onClose} title="Close">
              ✕
            </button>
          </div>
        </div>

        {guidedFloorContext && (
          <div
            style={{
              padding: "10px 18px",
              background: "linear-gradient(90deg, rgba(6,182,212,0.16), rgba(139,92,246,0.16))",
              borderBottom: "1px solid rgba(6,182,212,0.38)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
              fontSize: 12.5,
            }}
          >
            <div>
              <strong>
                🏢{" "}
                {isFa
                  ? `جانمایی طبقه‌به‌طبقه — طبقه ${guidedFloorContext.floorIndex + 1} از ${guidedFloorContext.totalFloors}: ${guidedFloorContext.floorName}`
                  : `Floor-by-Floor Placement — Floor ${guidedFloorContext.floorIndex + 1} of ${guidedFloorContext.totalFloors}: ${guidedFloorContext.floorName}`}
              </strong>
              <span className="ai-muted" style={{ marginInlineStart: 10 }}>
                {isFa
                  ? `(برآورد لیست: ${guidedFloorContext.targetCameraCount} دوربین — آپلود نقشه ← تشخیص محدوده ← تأیید ← جانمایی)`
                  : `(Estimated: ${guidedFloorContext.targetCameraCount} cameras — Upload → Detect Boundary → Confirm → Place)`}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="ai-secondary-btn"
                style={{ fontSize: 11.5, padding: "4px 10px" }}
                onClick={onImportFloorPlan}
              >
                📁 {isFa ? "آپلود نقشه این طبقه" : "Upload This Floor Plan"}
              </button>
              {guidedFloorContext.floorIndex + 1 < guidedFloorContext.totalFloors ? (
                <button
                  type="button"
                  className="ai-primary-btn"
                  style={{ fontSize: 11.5, padding: "4px 10px" }}
                  onClick={guidedFloorContext.onNextFloor}
                >
                  {isFa ? "طبقه بعد ←" : "Next Floor →"}
                </button>
              ) : (
                <button
                  type="button"
                  className="ai-primary-btn"
                  style={{ fontSize: 11.5, padding: "4px 10px" }}
                  onClick={guidedFloorContext.onFinishFlow}
                >
                  ✓ {isFa ? "پایان و خروجی PDF با نقشه‌ها" : "Finish & Export PDF with Maps"}
                </button>
              )}
            </div>
          </div>
        )}
        <div className="ai-modal-body">
          {/* Left Controls Column */}
          <div className="ai-controls-col">
            {uiMode === "wizard" && (
              <div className="ai-wizard-steps">
                {[
                  { n: 1 as WizardStep, fa: "۱. نقشه و اتاق سرور", en: "1. Map & Room" },
                  { n: 2 as WizardStep, fa: "۲. دوربین و DORI", en: "2. Cameras" },
                  { n: 3 as WizardStep, fa: "۳. شبکه و BOM", en: "3. Network/BOM" },
                  { n: 4 as WizardStep, fa: "۴. اعمال روی پروژه", en: "4. Apply" },
                ].map((st) => (
                  <button
                    key={st.n}
                    className={`ai-step-chip ${wizardStep === st.n ? "active" : ""}`}
                    onClick={() => setWizardStep(st.n)}
                  >
                    {isFa ? st.fa : st.en}
                  </button>
                ))}
              </div>
            )}

            {/* Source & Server Room */}
            {(uiMode === "one_click" || wizardStep === 1) && (
              <div className="ai-card">
                <div className="ai-card-title">
                  {isFa ? "۱. منبع نقشه و اتاق سرور" : "1. Floor Plan Source & Server Room"}
                </div>
                <div className="ai-row-btns">
                  <button
                    className={`ai-seg-btn ${source === "floor_plan" ? "active" : ""}`}
                    onClick={() => setSource("floor_plan")}
                  >
                    🖼 {isFa ? "نقشه پس‌زمینه (PNG/PDF/DWG)" : "Floor Plan Image"}
                  </button>
                  <button
                    className={`ai-seg-btn ${source === "cad_vectors" ? "active" : ""}`}
                    onClick={() => setSource("cad_vectors")}
                  >
                    📐 {isFa ? "دیوارهای برداری (CAD)" : "CAD Vectors"} ({cadEntities.length})
                  </button>
                </div>

                {source === "floor_plan" && !hasFloorPlan && (
                  <div className="ai-warn-box">
                    <span>
                      {isFa
                        ? "هنوز نقشه‌ای در صفحه فعال وارد نشده است."
                        : "No floor plan is loaded on the active page yet."}
                    </span>
                    <button
                      className="ai-secondary-btn"
                      onClick={() => void onImportFloorPlan()}
                    >
                      📂 {isFa ? "ورود نقشه (DWG/DXF/PDF/PNG)" : "Import Floor Plan"}
                    </button>
                  </div>
                )}

                <label className="ai-field-label">
                  {isFa ? "محل اتاق سرور / مانیتورینگ:" : "Monitoring / Server Room:"}
                </label>
                <div className="ai-row-btns">
                  <button
                    className={`ai-seg-btn ${serverRoomModeKind === "auto_suggest" ? "active" : ""}`}
                    onClick={() => {
                      setServerRoomModeKind("auto_suggest");
                      setPickingServerRoom(false);
                    }}
                  >
                    🤖 {isFa ? "پیشنهاد خودکار AI" : "AI Auto-Suggest"}
                  </button>
                  <button
                    className={`ai-seg-btn ${serverRoomModeKind === "user_specified" ? "active" : ""}`}
                    onClick={() => {
                      setServerRoomModeKind("user_specified");
                      if (analysis) setPickingServerRoom(true);
                    }}
                  >
                    📍 {isFa ? "انتخاب دستی روی نقشه" : "Pick on Map"}
                  </button>
                </div>
                {serverRoomModeKind === "user_specified" && (
                  <div className="ai-hint">
                    {pickingServerRoom
                      ? isFa
                        ? "روی نقشه پیش‌نمایش کلیک کنید تا محل اتاق سرور ثبت شود."
                        : "Click anywhere on the preview map to place the Server Room."
                      : customServerPt
                        ? isFa
                          ? `اتاق سرور انتخابی: (${customServerPt.x}m, ${customServerPt.y}m)`
                          : `Selected Server Room: (${customServerPt.x}m, ${customServerPt.y}m)`
                        : isFa
                          ? "پس از تحلیل نقشه، روی پیش‌نمایش کلیک کنید."
                          : "Analyze the plan first, then click on the preview to set location."}
                  </div>
                )}
              </div>
            )}

            {/* Camera & DORI Settings */}
            {(uiMode === "one_click" || wizardStep === 2) && (
              <div className="ai-card">
                <div className="ai-card-title">
                  {isFa ? "۲. تنظیمات دوربین و استاندارد DORI" : "2. Camera & IEC 62676-4 DORI"}
                </div>
                <div className="ai-grid-2">
                  <label className="ai-input-group">
                    <span>{isFa ? "هدف پوشش (%)" : "Target Coverage (%)"}</span>
                    <input
                      type="number"
                      min={60}
                      max={99}
                      value={camConfig.target_coverage_percent}
                      onChange={(e) =>
                        setCamConfig((c) => ({
                          ...c,
                          target_coverage_percent: Number(e.target.value) || 95,
                        }))
                      }
                    />
                  </label>
                  <label className="ai-input-group">
                    <span>{isFa ? "ارتفاع نصب (متر)" : "Mount Height (m)"}</span>
                    <input
                      type="number"
                      step={0.2}
                      min={2.2}
                      max={12}
                      value={camConfig.default_mount_height_m}
                      onChange={(e) =>
                        setCamConfig((c) => ({
                          ...c,
                          default_mount_height_m: Number(e.target.value) || 3.0,
                        }))
                      }
                    />
                  </label>
                  <label className="ai-input-group">
                    <span>{isFa ? "رزولوشن افقی (px)" : "Resolution Width (px)"}</span>
                    <select
                      value={camConfig.default_resolution_px}
                      onChange={(e) =>
                        setCamConfig((c) => ({
                          ...c,
                          default_resolution_px: Number(e.target.value),
                        }))
                      }
                    >
                      <option value={1920}>2MP (1920px)</option>
                      <option value={2560}>4MP (2560px)</option>
                      <option value={3840}>8MP / 4K (3840px)</option>
                    </select>
                  </label>
                  <label className="ai-input-group">
                    <span>{isFa ? "سقف دوربین" : "Max Cameras"}</span>
                    <input
                      type="number"
                      min={1}
                      max={128}
                      value={camConfig.max_cameras}
                      onChange={(e) =>
                        setCamConfig((c) => ({
                          ...c,
                          max_cameras: Number(e.target.value) || 64,
                        }))
                      }
                    />
                  </label>
                </div>
                <label className="ai-check">
                  <input
                    type="checkbox"
                    checked={camConfig.enforce_door_identification}
                    onChange={(e) =>
                      setCamConfig((c) => ({ ...c, enforce_door_identification: e.target.checked }))
                    }
                  />
                  <span>
                    {isFa
                      ? "پوشش DORI تشخیص چهره/پلاک روی ورودی‌ها و درها"
                      : "Enforce High-DORI Identification on Entrances/Doors"}
                  </span>
                </label>
                <label className="ai-check">
                  <input
                    type="checkbox"
                    checked={camConfig.allow_fisheye_in_halls}
                    onChange={(e) =>
                      setCamConfig((c) => ({ ...c, allow_fisheye_in_halls: e.target.checked }))
                    }
                  />
                  <span>
                    {isFa
                      ? "مجاز بودن دوربین ۳۶۰ درجه سقفی (Fisheye) در سالن‌های بزرگ"
                      : "Allow 360° Fisheye Cameras in Large Halls"}
                  </span>
                </label>
              </div>
            )}

            {/* Network & BOM Settings */}
            {(uiMode === "one_click" || wizardStep === 3) && (
              <div className="ai-card">
                <div className="ai-card-title">
                  {isFa ? "۳. شبکه، ذخیره‌سازی و UPS" : "3. Network, Storage & UPS"}
                </div>
                <div className="ai-grid-2">
                  <label className="ai-input-group">
                    <span>{isFa ? "ذخیره‌سازی (روز)" : "Retention (Days)"}</span>
                    <input
                      type="number"
                      min={7}
                      max={180}
                      value={netConfig.retention_days}
                      onChange={(e) =>
                        setNetConfig((n) => ({ ...n, retention_days: Number(e.target.value) || 30 }))
                      }
                    />
                  </label>
                  <label className="ai-input-group">
                    <span>{isFa ? "حد کابل Cat6 (متر)" : "Max Cat6 Run (m)"}</span>
                    <input
                      type="number"
                      min={50}
                      max={95}
                      value={netConfig.max_cat6_run_m}
                      onChange={(e) =>
                        setNetConfig((n) => ({ ...n, max_cat6_run_m: Number(e.target.value) || 90 }))
                      }
                    />
                  </label>
                  <label className="ai-input-group">
                    <span>{isFa ? "بک‌آپ UPS (دقیقه)" : "UPS Backup (min)"}</span>
                    <input
                      type="number"
                      min={10}
                      max={180}
                      value={netConfig.ups_backup_minutes}
                      onChange={(e) =>
                        setNetConfig((n) => ({
                          ...n,
                          ups_backup_minutes: Number(e.target.value) || 30,
                        }))
                      }
                    />
                  </label>
                  <label className="ai-input-group">
                    <span>{isFa ? "ظرفیت هر هارد (TB)" : "HDD Size (TB)"}</span>
                    <select
                      value={netConfig.hdd_drive_tb}
                      onChange={(e) =>
                        setNetConfig((n) => ({ ...n, hdd_drive_tb: Number(e.target.value) }))
                      }
                    >
                      <option value={4}>4 TB</option>
                      <option value={6}>6 TB</option>
                      <option value={8}>8 TB</option>
                      <option value={10}>10 TB</option>
                      <option value={12}>12 TB</option>
                    </select>
                  </label>
                </div>
                <label className="ai-check">
                  <input
                    type="checkbox"
                    checked={netConfig.include_wifi_aps}
                    onChange={(e) =>
                      setNetConfig((n) => ({ ...n, include_wifi_aps: e.target.checked }))
                    }
                  />
                  <span>
                    {isFa
                      ? "جانمایی خودکار اکسس‌پوینت Wi-Fi 6 (با محاسبه تضعیف دیوار)"
                      : "Include Auto Wi-Fi 6 Access Points (with Wall Attenuation)"}
                  </span>
                </label>
              </div>
            )}

            {/* Action Buttons */}
            {errorMsg && <div className="ai-error-box">⚠️ {errorMsg}</div>}

            <div className="ai-action-stack">
              {uiMode === "one_click" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {!analysis ? (
                    <button
                      className="ai-primary-btn"
                      disabled={busy || (source === "floor_plan" ? !hasFloorPlan : !hasCad)}
                      onClick={() => void handleDetectBoundary()}
                    >
                      {busy
                        ? isFa
                          ? "⏳ در حال تشخیص محدوده واقعی نقشه..."
                          : "⏳ Detecting Plan Boundary..."
                        : isFa
                          ? "🔍 مرحله ۱: تشخیص محدوده نقشه (بدون کادر و جدول)"
                          : "🔍 Step 1: Detect Real Plan Boundary"}
                    </button>
                  ) : !boundaryConfirmed ? (
                    <button
                      className="ai-success-btn"
                      disabled={busy}
                      onClick={() => void handleConfirmBoundaryAndPlace(true)}
                    >
                      {busy
                        ? isFa
                          ? "⏳ در حال جانمایی دوربین‌ها داخل محدوده..."
                          : "⏳ Placing Cameras Inside Boundary..."
                        : isFa
                          ? "✅ تأیید محدوده سبز و شروع جانمایی هوشمند"
                          : "✅ Confirm Green Boundary & Run Placement"}
                    </button>
                  ) : (
                    <button
                      className="ai-primary-btn"
                      disabled={busy}
                      onClick={() => void handleConfirmBoundaryAndPlace(true)}
                    >
                      {busy
                        ? isFa
                          ? "⏳ در حال بازمحاسبه..."
                          : "⏳ Recalculating..."
                        : isFa
                          ? "🔄 اجرای مجدد جانمایی با محدوده فعلی"
                          : "🔄 Re-run Placement with Confirmed Boundary"}
                    </button>
                  )}
                </div>
              ) : (
                <div className="ai-row-btns">
                  {wizardStep === 1 && (
                    <button
                      className="ai-primary-btn"
                      disabled={busy}
                      onClick={() => void handleStep1Analyze()}
                    >
                      {busy ? "⏳ ..." : isFa ? "گام ۱: تحلیل نقشه و فضاها ←" : "Step 1: Analyze Plan →"}
                    </button>
                  )}
                  {wizardStep === 2 && (
                    <button
                      className="ai-primary-btn"
                      disabled={busy || !analysis}
                      onClick={() => void handleStep2OptimizeCameras()}
                    >
                      {busy
                        ? "⏳ ..."
                        : isFa
                          ? "✅ تأیید محدوده سبز و جانمایی دوربین‌ها ←"
                          : "✅ Confirm Boundary & Place Cameras →"}
                    </button>
                  )}
                  {wizardStep === 3 && (
                    <button
                      className="ai-primary-btn"
                      disabled={busy || !cameraPlan}
                      onClick={() => void handleStep3SolveNetwork()}
                    >
                      {busy
                        ? "⏳ ..."
                        : isFa
                          ? "گام ۳: محاسبه سوئیچ‌ها، کابل و BOM ←"
                          : "Step 3: Solve Network & BOM →"}
                    </button>
                  )}
                </div>
              )}

              {canApply && (
                <div className="ai-apply-box">
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={syncTo3D}
                      onChange={(e) => setSyncTo3D(e.target.checked)}
                    />
                    <span>
                      {isFa
                        ? "همگام‌سازی خودکار دوربین‌ها، سوئیچ‌ها و کابل‌ها به نمای سه‌بعدی (3D)"
                        : "Also sync cameras, switches & cables to 3D Scene"}
                    </span>
                  </label>
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={clearExisting}
                      onChange={(e) => setClearExisting(e.target.checked)}
                    />
                    <span>
                      {isFa
                        ? "پاک کردن تجهیزات قبلی صفحه قبل از چیدمان جدید"
                        : "Replace existing shapes/cables on active page"}
                    </span>
                  </label>
                  <button className="ai-success-btn" onClick={() => void handleApply()}>
                    ✅{" "}
                    {isFa
                      ? `اعمال روی نقشه (${activeCameras.length} دوربین + ${networkBom?.switches.length ?? 0} سوئیچ قابل ادیت)`
                      : `Apply to Map (${activeCameras.length} Cameras + ${networkBom?.switches.length ?? 0} Switches)`}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right Preview + Metrics + BOM Column */}
          <div className="ai-preview-col">
            {/* KPI Summary Strip */}
            {analysis && (
              <div className="ai-kpi-strip">
                <div className="ai-kpi">
                  <span className="ai-kpi-val">{analysis.zones.length}</span>
                  <span className="ai-kpi-lbl">{isFa ? "فضا" : "Zones"}</span>
                </div>
                <div className="ai-kpi">
                  <span className="ai-kpi-val">{activeCameras.length}</span>
                  <span className="ai-kpi-lbl">{isFa ? "دوربین" : "Cameras"}</span>
                </div>
                <div className="ai-kpi">
                  <span className="ai-kpi-val">
                    {cameraPlan ? `${cameraPlan.coverage_percent}%` : "—"}
                  </span>
                  <span className="ai-kpi-lbl">{isFa ? "پوشش کل" : "Coverage"}</span>
                </div>
                <div className="ai-kpi">
                  <span className="ai-kpi-val">
                    {networkBom ? networkBom.switches.length : "—"}
                  </span>
                  <span className="ai-kpi-lbl">{isFa ? "سوئیچ PoE" : "Switches"}</span>
                </div>
                <div className="ai-kpi">
                  <span className="ai-kpi-val">
                    {networkBom ? `${networkBom.total_cat6_m}m` : "—"}
                  </span>
                  <span className="ai-kpi-lbl">Cat6</span>
                </div>
                <div className="ai-kpi">
                  <span className="ai-kpi-val">
                    {networkBom ? `${networkBom.ups.recommended_va} VA` : "—"}
                  </span>
                  <span className="ai-kpi-lbl">UPS</span>
                </div>
              </div>
            )}

            {/* Interactive SVG Preview */}
            <div className="ai-preview-frame">
              <div className="ai-preview-toolbar">
                <span>
                  {isFa ? "پیش‌نمایش زنده هوش مصنوعی" : "Live AI Layout Preview"}
                  {pickingServerRoom && (
                    <strong style={{ color: "#22d3ee", marginInlineStart: 8 }}>
                      📍 {isFa ? "حالت انتخاب اتاق سرور فعال است" : "Click to set Server Room"}
                    </strong>
                  )}
                </span>
                <div className="ai-preview-toggles">
                  <label>
                    <input
                      type="checkbox"
                      checked={showBoundaryLayer}
                      onChange={(e) => setShowBoundaryLayer(e.target.checked)}
                    />
                    {isFa ? "محدوده نقشه" : "Boundary"}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={showHeatmap}
                      onChange={(e) => setShowHeatmap(e.target.checked)}
                    />
                    {isFa ? "نقشه DORI" : "DORI Map"}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={showFovPolys}
                      onChange={(e) => setShowFovPolys(e.target.checked)}
                    />
                    FOV
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={showCables}
                      onChange={(e) => setShowCables(e.target.checked)}
                    />
                    {isFa ? "کابل‌ها" : "Cables"}
                  </label>
                </div>
              </div>

              {analysis && editableBoundary && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 10px",
                    fontSize: 11.5,
                    background: boundaryConfirmed
                      ? "rgba(16, 185, 129, 0.12)"
                      : "rgba(16, 185, 129, 0.18)",
                    borderBottom: "1px solid rgba(16, 185, 129, 0.35)",
                  }}
                >
                  <span style={{ fontWeight: 700, color: "#10b981" }}>
                    {boundaryConfirmed
                      ? isFa
                        ? "✓ محدوده نقشه تأیید شد"
                        : "✓ Plan boundary confirmed"
                      : isFa
                        ? "🟢 محدوده سبز را بررسی کنید (گوشه‌ها را بکشید؛ دبل‌کلیک برای حذف گوشه) و سپس تأیید بزنید:"
                        : "🟢 Inspect green boundary (drag corners; double-click to remove) then confirm:"}
                  </span>
                  {editableBoundary.removed_outliers_count > 0 && (
                    <span style={{ opacity: 0.85 }}>
                      {isFa
                        ? `(${editableBoundary.removed_outliers_count} خط کادر/جدول حذف شد)`
                        : `(${editableBoundary.removed_outliers_count} border/title outliers removed)`}
                    </span>
                  )}
                  <button
                    type="button"
                    className="ai-mini-btn"
                    onClick={() => {
                      setBoundaryConfirmed(false);
                      setEditableBoundary((prev) =>
                        prev
                          ? { ...prev, building_polygon: insertVertexOnLongestEdge(prev.building_polygon) }
                          : prev
                      );
                    }}
                  >
                    + {isFa ? "گوشه" : "Corner"}
                  </button>
                  <button
                    type="button"
                    className="ai-mini-btn"
                    onClick={() => {
                      setBoundaryConfirmed(false);
                      setEditableBoundary((prev) =>
                        prev
                          ? {
                              ...prev,
                              exterior_zones: [
                                ...prev.exterior_zones,
                                createDefaultRectZone(analysis.width_m, analysis.depth_m, "exterior"),
                              ],
                            }
                          : prev
                      );
                    }}
                  >
                    + {isFa ? "محوطه بیرونی" : "Exterior Yard"}
                  </button>
                  <button
                    type="button"
                    className="ai-mini-btn"
                    onClick={() => {
                      setBoundaryConfirmed(false);
                      setEditableBoundary((prev) =>
                        prev
                          ? {
                              ...prev,
                              excluded_zones: [
                                ...prev.excluded_zones,
                                createDefaultRectZone(analysis.width_m, analysis.depth_m, "excluded"),
                              ],
                            }
                          : prev
                      );
                    }}
                  >
                    + {isFa ? "ناحیه حذفی" : "Exclude Area"}
                  </button>
                  {(editableBoundary.exterior_zones.length > 0 ||
                    editableBoundary.excluded_zones.length > 0) && (
                    <button
                      type="button"
                      className="ai-mini-btn"
                      onClick={() => {
                        setBoundaryConfirmed(false);
                        setEditableBoundary((prev) =>
                          prev ? { ...prev, exterior_zones: [], excluded_zones: [] } : prev
                        );
                      }}
                    >
                      {isFa ? "پاک‌سازی نواحی اضافه" : "Clear Extra Zones"}
                    </button>
                  )}
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 4, marginInlineStart: "auto" }}>
                    <span>{isFa ? "فاصله از لبه:" : "Edge margin:"}</span>
                    <input
                      type="number"
                      min={0}
                      max={2}
                      step={0.05}
                      value={editableBoundary.min_edge_margin_m}
                      onChange={(e) => {
                        const v = Math.max(0, Math.min(2, Number(e.target.value) || 0));
                        setBoundaryConfirmed(false);
                        setEditableBoundary((prev) => (prev ? { ...prev, min_edge_margin_m: v } : prev));
                        setCamConfig((c) => ({ ...c, min_boundary_margin_m: v }));
                      }}
                      style={{ width: 52, padding: "1px 4px", fontSize: 11 }}
                    />
                    <span>m</span>
                  </label>
                </div>
              )}

              {analysis ? (
                <svg
                  className={`ai-preview-svg ${pickingServerRoom ? "picking" : ""}`}
                  viewBox={`0 0 ${Math.max(1, analysis.width_m)} ${Math.max(1, analysis.depth_m)}`}
                  preserveAspectRatio="xMidYMid meet"
                  onClick={handlePreviewClick}
                  onPointerMove={handlePreviewPointerMove}
                  onPointerUp={handlePreviewPointerUp}
                  onPointerLeave={handlePreviewPointerUp}
                >
                  {/* Milestone 1: Translucent Green Plan Boundary Overlay + Draggable Vertices */}
                  {showBoundaryLayer && editableBoundary && (
                    <g>
                      {editableBoundary.building_polygon.length >= 3 && (
                        <>
                          <polygon
                            points={editableBoundary.building_polygon.map((p) => `${p.x},${p.y}`).join(" ")}
                            fill="rgba(16, 185, 129, 0.20)"
                            stroke="#10b981"
                            strokeWidth={Math.max(0.12, analysis.width_m * 0.0045)}
                            strokeLinejoin="round"
                          />
                          {editableBoundary.building_polygon.map((pt, vi) => (
                            <circle
                              key={`bpoly-v-${vi}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={Math.max(0.32, analysis.width_m * 0.013)}
                              fill="#10b981"
                              stroke="#ffffff"
                              strokeWidth={Math.max(0.06, analysis.width_m * 0.0025)}
                              style={{ cursor: "grab" }}
                              onPointerDown={(ev) => {
                                ev.stopPropagation();
                                setDraggingVertex({ target: "building", polyIdx: 0, vertIdx: vi });
                              }}
                              onDoubleClick={(ev) => {
                                ev.stopPropagation();
                                setBoundaryConfirmed(false);
                                setEditableBoundary((prev) =>
                                  prev
                                    ? { ...prev, building_polygon: removePolygonVertex(prev.building_polygon, vi) }
                                    : prev
                                );
                              }}
                            />
                          ))}
                        </>
                      )}

                      {/* Exterior Defined Yard Polygons (cyan dashed) */}
                      {editableBoundary.exterior_zones.map((ez, zi) => (
                        <g key={`ez-${zi}`}>
                          <polygon
                            points={ez.map((p) => `${p.x},${p.y}`).join(" ")}
                            fill="rgba(6, 182, 212, 0.16)"
                            stroke="#06b6d4"
                            strokeWidth={Math.max(0.1, analysis.width_m * 0.004)}
                            strokeDasharray="0.45 0.25"
                          />
                          {ez.map((pt, vi) => (
                            <circle
                              key={`ez-${zi}-v-${vi}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={Math.max(0.28, analysis.width_m * 0.011)}
                              fill="#06b6d4"
                              stroke="#ffffff"
                              strokeWidth={Math.max(0.05, analysis.width_m * 0.002)}
                              style={{ cursor: "grab" }}
                              onPointerDown={(ev) => {
                                ev.stopPropagation();
                                setDraggingVertex({ target: "exterior", polyIdx: zi, vertIdx: vi });
                              }}
                            />
                          ))}
                        </g>
                      ))}

                      {/* Excluded Cutout Polygons (red dashed) */}
                      {editableBoundary.excluded_zones.map((ex, zi) => (
                        <g key={`ex-${zi}`}>
                          <polygon
                            points={ex.map((p) => `${p.x},${p.y}`).join(" ")}
                            fill="rgba(239, 68, 68, 0.18)"
                            stroke="#ef4444"
                            strokeWidth={Math.max(0.1, analysis.width_m * 0.004)}
                            strokeDasharray="0.4 0.25"
                          />
                          {ex.map((pt, vi) => (
                            <circle
                              key={`ex-${zi}-v-${vi}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={Math.max(0.28, analysis.width_m * 0.011)}
                              fill="#ef4444"
                              stroke="#ffffff"
                              strokeWidth={Math.max(0.05, analysis.width_m * 0.002)}
                              style={{ cursor: "grab" }}
                              onPointerDown={(ev) => {
                                ev.stopPropagation();
                                setDraggingVertex({ target: "excluded", polyIdx: zi, vertIdx: vi });
                              }}
                            />
                          ))}
                        </g>
                      ))}
                    </g>
                  )}
                  {/* DORI Heatmap */}
                  {showHeatmap &&
                    cameraPlan &&
                    cameraPlan.heatmap.grid_w > 0 &&
                    cameraPlan.heatmap.cells.map((code, idx) => {
                      if (code === 0) return null;
                      const gx = idx % cameraPlan.heatmap.grid_w;
                      const gy = Math.floor(idx / cameraPlan.heatmap.grid_w);
                      const cs = cameraPlan.heatmap.cell_size_m;
                      return (
                        <rect
                          key={`hm-${idx}`}
                          x={gx * cs}
                          y={gy * cs}
                          width={cs}
                          height={cs}
                          fill={HEATMAP_COLORS[code] ?? "transparent"}
                        />
                      );
                    })}

                  {/* Camera Visibility Polygons */}
                  {showFovPolys &&
                    activeCameras.map((cam) => (
                      <polygon
                        key={`fov-${cam.id}`}
                        points={cam.visibility_polygon.map((p) => `${p.x},${p.y}`).join(" ")}
                        fill="rgba(34, 211, 238, 0.18)"
                        stroke="rgba(34, 211, 238, 0.7)"
                        strokeWidth={Math.max(0.05, analysis.width_m * 0.002)}
                      />
                    ))}

                  {/* Walls */}
                  {analysis.walls.map((w) => (
                    <line
                      key={`w-${w.id}`}
                      x1={w.start.x}
                      y1={w.start.y}
                      x2={w.end.x}
                      y2={w.end.y}
                      stroke="#e2e8f0"
                      strokeWidth={Math.max(0.14, w.thickness_m)}
                      strokeLinecap="round"
                    />
                  ))}

                  {/* Columns */}
                  {analysis.columns.map((c) => (
                    <rect
                      key={`col-${c.id}`}
                      x={c.center.x - c.width_m * 0.5}
                      y={c.center.y - c.depth_m * 0.5}
                      width={c.width_m}
                      height={c.depth_m}
                      fill="#94a3b8"
                    />
                  ))}

                  {/* Cables */}
                  {showCables &&
                    networkBom?.cables.map((cab) => (
                      <polyline
                        key={`cab-${cab.id}`}
                        points={cab.waypoints.map((p) => `${p.x},${p.y}`).join(" ")}
                        fill="none"
                        stroke={cab.cable_type === "FiberSM" ? "#f59e0b" : "#38bdf8"}
                        strokeWidth={Math.max(0.06, analysis.width_m * 0.003)}
                        strokeDasharray={cab.cable_type === "FiberSM" ? "0.4 0.2" : undefined}
                        opacity={0.85}
                      />
                    ))}

                  {/* Server Room Pin */}
                  {analysis.suggested_server_room && (
                    <g>
                      <circle
                        cx={analysis.suggested_server_room.x}
                        cy={analysis.suggested_server_room.y}
                        r={Math.max(0.45, analysis.width_m * 0.018)}
                        fill="#a855f7"
                        stroke="#ffffff"
                        strokeWidth={Math.max(0.06, analysis.width_m * 0.003)}
                      />
                    </g>
                  )}

                  {/* Switches */}
                  {networkBom?.switches.map((sw) => (
                    <rect
                      key={`sw-${sw.id}`}
                      x={sw.position.x - Math.max(0.32, analysis.width_m * 0.012)}
                      y={sw.position.y - Math.max(0.32, analysis.width_m * 0.012)}
                      width={Math.max(0.64, analysis.width_m * 0.024)}
                      height={Math.max(0.64, analysis.width_m * 0.024)}
                      rx={0.12}
                      fill={sw.is_main ? "#eab308" : "#10b981"}
                      stroke="#0f172a"
                      strokeWidth={Math.max(0.05, analysis.width_m * 0.002)}
                    />
                  ))}

                  {/* Cameras */}
                  {activeCameras.map((cam) => (
                    <circle
                      key={`cam-${cam.id}`}
                      cx={cam.position.x}
                      cy={cam.position.y}
                      r={Math.max(0.28, analysis.width_m * 0.011)}
                      fill="#06b6d4"
                      stroke="#ffffff"
                      strokeWidth={Math.max(0.05, analysis.width_m * 0.0025)}
                    />
                  ))}
                </svg>
              ) : (
                <div className="ai-preview-empty">
                  ✨{" "}
                  {isFa
                    ? "برای شروع، روی دکمه «اجرای طراحی کامل هوشمند» یا «گام ۱» کلیک کنید."
                    : "Click 'Run Full Local AI Auto-Design' or 'Step 1' to analyze your floor plan."}
                </div>
              )}
            </div>

            {/* Editable Camera Decision List (toggle + override model + AI learning) */}
            {cameraPlan && cameraPlan.cameras.length > 0 && (
              <div className="ai-subpanel">
                <div className="ai-subpanel-hdr">
                  <span>
                    📷 {isFa ? "دوربین‌های پیشنهادی AI (دلیل انتخاب و اصلاح مدل)" : "AI Camera Decisions (Reason & Model Override)"}
                  </span>
                  <span className="ai-muted" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span>
                      {isFa
                        ? `تطابق DORI: ${cameraPlan.dori_compliance_percent}% | ورودی‌ها: ${cameraPlan.door_coverage_percent}%`
                        : `DORI: ${cameraPlan.dori_compliance_percent}% | Doors: ${cameraPlan.door_coverage_percent}%`}
                    </span>
                    {learnedPrefs.length > 0 && (
                      <button
                        type="button"
                        className="ai-secondary-btn"
                        style={{ fontSize: 11, padding: "2px 8px" }}
                        onClick={handleResetLearnedPrefs}
                        title={isFa ? "حذف اصلاحات ذخیره‌شده کاربر" : "Clear saved camera overrides"}
                      >
                        {isFa ? `پاکسازی حافظه (${learnedPrefs.length})` : `Reset Learned (${learnedPrefs.length})`}
                      </button>
                    )}
                  </span>
                </div>
                {learnedNotice && (
                  <div
                    style={{
                      fontSize: 11,
                      color: "#38bdf8",
                      marginBottom: 8,
                      padding: "4px 8px",
                      borderRadius: 6,
                      background: "rgba(56, 189, 248, 0.08)",
                    }}
                  >
                    ✨ {learnedNotice}
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 230, overflowY: "auto" }}>
                  {cameraPlan.cameras.map((cam) => {
                    const enabled = !disabledCameraIds.has(cam.id);
                    const currentStencil =
                      cam.stencil_id ||
                      (cam.kind === "dome" ? "cam_dome_5mp" : "cam_bullet_5mp_fixed");
                    return (
                      <div
                        key={cam.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          padding: "6px 8px",
                          borderRadius: 8,
                          border: "1px solid rgba(148,163,184,0.22)",
                          opacity: enabled ? 1 : 0.45,
                          background: enabled ? "rgba(15,23,42,0.28)" : "rgba(15,23,42,0.12)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "flex-start", gap: 8, minWidth: 0, flex: 1 }}>
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={() => {
                              setDisabledCameraIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(cam.id)) next.delete(cam.id);
                                else next.add(cam.id);
                                return next;
                              });
                            }}
                            style={{ marginTop: 3 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
                              <strong>{cam.label}</strong>
                              <span className="ai-muted">
                                {cam.fov_deg}° · {cam.range_m}m · {cam.poe_watts}W
                              </span>
                              {cam.from_user_preference && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    padding: "1px 6px",
                                    borderRadius: 999,
                                    background: "rgba(34, 211, 238, 0.18)",
                                    color: "#22d3ee",
                                  }}
                                >
                                  {isFa ? "یادگرفته‌شده" : "Learned"}
                                </span>
                              )}
                            </div>
                            <div className="ai-muted" style={{ fontSize: 11, marginTop: 2, lineHeight: 1.4 }}>
                              {isFa ? cam.reason_fa : cam.reason_en}
                            </div>
                          </div>
                        </div>
                        <select
                          value={currentStencil}
                          onChange={(e) => handleOverrideCameraModel(cam, e.target.value)}
                          disabled={!enabled}
                          style={{
                            fontSize: 11,
                            padding: "4px 6px",
                            borderRadius: 6,
                            maxWidth: 195,
                          }}
                          title={isFa ? "تغییر مدل دوربین (در حافظه AI ذخیره می‌شود)" : "Override camera model (saved for AI learning)"}
                        >
                          {CAMERA_MODEL_OPTIONS.map((opt) => (
                            <option key={opt.stencil_id} value={opt.stencil_id}>
                              {isFa ? opt.label_fa : opt.label_en}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Bilingual BOM Table */}
            {networkBom && networkBom.bom.length > 0 && (
              <div className="ai-subpanel">
                <div className="ai-subpanel-hdr">
                  <span>
                    📋 {isFa ? "لیست کامل تجهیزات و متره (BOM)" : "Bill of Materials (BOM)"}
                  </span>
                  <button className="ai-secondary-btn" onClick={handleExportBomCsv}>
                    ⬇ {isFa ? "خروجی CSV" : "Export CSV"}
                  </button>
                </div>
                <div className="ai-bom-table-wrap">
                  <table className="ai-bom-table">
                    <thead>
                      <tr>
                        <th>{isFa ? "تجهیز" : "Item"}</th>
                        <th>{isFa ? "مشخصات" : "Spec"}</th>
                        <th>{isFa ? "تعداد" : "Qty"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {networkBom.bom.map((row, idx) => (
                        <tr key={idx}>
                          <td>{isFa ? row.item_fa : row.item_en}</td>
                          <td className="ai-muted">{row.spec}</td>
                          <td>
                            <strong>{row.quantity}</strong> {row.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
