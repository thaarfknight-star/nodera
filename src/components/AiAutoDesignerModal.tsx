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
  AiPoint2,
  AiRasterFloorPlanInput,
  AiServerRoomMode,
  AiVectorFloorPlanInput,
  AiVectorSegmentInput,
} from "../editor/aiTypes";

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

  const handleRunOneClick = async () => {
    setBusy(true);
    setErrorMsg(null);
    const t0 = performance.now();
    try {
      const inp = await prepareInput();
      const full: AiFullDesignPlan =
        inp.kind === "raster"
          ? await invoke<AiFullDesignPlan>("nai_run_full_raster_design", {
              input: inp.payload,
              cameraConfig: camConfig,
              networkConfig: netConfig,
            })
          : await invoke<AiFullDesignPlan>("nai_run_full_vector_design", {
              input: inp.payload,
              cameraConfig: camConfig,
              networkConfig: netConfig,
            });
      setAnalysis(full.analysis);
      setCameraPlan(full.cameras);
      setNetworkBom(full.network_bom);
      setDisabledCameraIds(new Set());
      setElapsedMs(Math.round(performance.now() - t0));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStep1Analyze = async () => {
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
      setCameraPlan(null);
      setNetworkBom(null);
      setDisabledCameraIds(new Set());
      setElapsedMs(Math.round(performance.now() - t0));
      setWizardStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStep2OptimizeCameras = async () => {
    if (!analysis) return;
    setBusy(true);
    setErrorMsg(null);
    const t0 = performance.now();
    try {
      const res = await invoke<AiCameraPlacementPlan>("nai_optimize_cameras", {
        analysis,
        config: camConfig,
      });
      setCameraPlan(res);
      setNetworkBom(null);
      setDisabledCameraIds(new Set());
      setElapsedMs(Math.round(performance.now() - t0));
      setWizardStep(3);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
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
                <button
                  className="ai-primary-btn"
                  disabled={busy || (source === "floor_plan" ? !hasFloorPlan : !hasCad)}
                  onClick={() => void handleRunOneClick()}
                >
                  {busy
                    ? isFa
                      ? "⏳ در حال تحلیل و بهینه‌سازی..."
                      : "⏳ Analyzing & Optimizing..."
                    : isFa
                      ? "⚡ اجرای طراحی کامل هوشمند (تک‌کلیک)"
                      : "⚡ Run Full Local AI Auto-Design"}
                </button>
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
                          ? "گام ۲: بهینه‌سازی حداقل دوربین‌ها ←"
                          : "Step 2: Optimize Cameras →"}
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

              {analysis ? (
                <svg
                  className={`ai-preview-svg ${pickingServerRoom ? "picking" : ""}`}
                  viewBox={`0 0 ${Math.max(1, analysis.width_m)} ${Math.max(1, analysis.depth_m)}`}
                  preserveAspectRatio="xMidYMid meet"
                  onClick={handlePreviewClick}
                >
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

            {/* Editable Camera Toggle List (when cameras exist) */}
            {cameraPlan && cameraPlan.cameras.length > 0 && (
              <div className="ai-subpanel">
                <div className="ai-subpanel-hdr">
                  <span>
                    📷 {isFa ? "دوربین‌های پیشنهادی (قابل فعال/غیرفعال‌سازی)" : "Proposed Cameras (Toggle to Edit)"}
                  </span>
                  <span className="ai-muted">
                    {isFa
                      ? `تطابق DORI: ${cameraPlan.dori_compliance_percent}% | ورودی‌ها: ${cameraPlan.door_coverage_percent}%`
                      : `DORI: ${cameraPlan.dori_compliance_percent}% | Doors: ${cameraPlan.door_coverage_percent}%`}
                  </span>
                </div>
                <div className="ai-cam-chips">
                  {cameraPlan.cameras.map((cam) => {
                    const enabled = !disabledCameraIds.has(cam.id);
                    return (
                      <button
                        key={cam.id}
                        className={`ai-cam-chip ${enabled ? "on" : "off"}`}
                        onClick={() => {
                          setDisabledCameraIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(cam.id)) next.delete(cam.id);
                            else next.add(cam.id);
                            return next;
                          });
                        }}
                        title={isFa ? cam.reason_fa : cam.reason_en}
                      >
                        <strong>{cam.label}</strong> ({cam.kind}) · {cam.fov_deg}° · {cam.tilt_deg}°
                      </button>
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
