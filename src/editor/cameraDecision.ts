import type {
  AiBomLineItem,
  AiCameraPlacementPlan,
  AiNetworkBomPlan,
  AiFullDesignPlan,
  AiPlacedCamera,
  AiRecommendedCameraKind,
  AiSpaceKind,
  AiUserCameraPreference,
} from "./aiTypes";

export interface CameraModelSpec {
  stencil_id: string;
  kind: AiRecommendedCameraKind;
  resolution_mp: 5 | 8;
  lens_type: "fixed" | "motorized";
  fov_deg: number;
  range_m: number;
  resolution_px: number;
  poe_watts: number;
  bitrate_mbps: number;
  label_en: string;
  label_fa: string;
  spec_summary: string;
  badge: string;
}

export const CAMERA_MODEL_OPTIONS: CameraModelSpec[] = [
  {
    stencil_id: "cam_dome_5mp",
    kind: "dome",
    resolution_mp: 5,
    lens_type: "fixed",
    fov_deg: 103,
    range_m: 20,
    resolution_px: 2592,
    poe_watts: 7,
    bitrate_mbps: 4.0,
    label_en: "Dome 5MP (Fixed Lens)",
    label_fa: "دام ۵ مگاپیکسل (لنز ثابت)",
    spec_summary: "5MP H.265, 2.8mm Fixed, 103° FOV, 20m, 4.0 Mbps, 7W PoE",
    badge: "5MP FIX",
  },
  {
    stencil_id: "cam_dome_8mp",
    kind: "dome",
    resolution_mp: 8,
    lens_type: "fixed",
    fov_deg: 108,
    range_m: 25,
    resolution_px: 3840,
    poe_watts: 9,
    bitrate_mbps: 6.0,
    label_en: "Dome 8MP / 4K (Fixed Lens)",
    label_fa: "دام ۸ مگاپیکسل 4K (لنز ثابت)",
    spec_summary: "8MP 4K H.265, 2.8mm Fixed, 108° FOV, 25m, 6.0 Mbps, 9W PoE",
    badge: "8MP FIX",
  },
  {
    stencil_id: "cam_bullet_5mp_fixed",
    kind: "bullet",
    resolution_mp: 5,
    lens_type: "fixed",
    fov_deg: 84,
    range_m: 30,
    resolution_px: 2592,
    poe_watts: 8,
    bitrate_mbps: 4.0,
    label_en: "Bullet 5MP (Fixed Lens)",
    label_fa: "بولت ۵ مگاپیکسل (لنز ثابت)",
    spec_summary: "5MP H.265, 3.6mm Fixed, 84° FOV, 30m, 4.0 Mbps, 8W PoE, IP67",
    badge: "5MP FIX",
  },
  {
    stencil_id: "cam_bullet_5mp_motorized",
    kind: "bullet",
    resolution_mp: 5,
    lens_type: "motorized",
    fov_deg: 72,
    range_m: 50,
    resolution_px: 2592,
    poe_watts: 12,
    bitrate_mbps: 4.5,
    label_en: "Bullet 5MP (Motorized Lens)",
    label_fa: "بولت ۵ مگاپیکسل (لنز موتورایز)",
    spec_summary: "5MP H.265, 2.7–13.5mm Motorized, 31°–103° FOV, 50m, 4.5 Mbps, 12W PoE, IP67",
    badge: "5MP MOT",
  },
  {
    stencil_id: "cam_bullet_8mp_fixed",
    kind: "bullet",
    resolution_mp: 8,
    lens_type: "fixed",
    fov_deg: 88,
    range_m: 35,
    resolution_px: 3840,
    poe_watts: 10,
    bitrate_mbps: 6.0,
    label_en: "Bullet 8MP / 4K (Fixed Lens)",
    label_fa: "بولت ۸ مگاپیکسل 4K (لنز ثابت)",
    spec_summary: "8MP 4K H.265, 3.6mm Fixed, 88° FOV, 35m, 6.0 Mbps, 10W PoE, IP67",
    badge: "8MP FIX",
  },
  {
    stencil_id: "cam_bullet_8mp_motorized",
    kind: "bullet",
    resolution_mp: 8,
    lens_type: "motorized",
    fov_deg: 74,
    range_m: 60,
    resolution_px: 3840,
    poe_watts: 14,
    bitrate_mbps: 6.5,
    label_en: "Bullet 8MP / 4K (Motorized Lens)",
    label_fa: "بولت ۸ مگاپیکسل 4K (لنز موتورایز)",
    spec_summary: "8MP 4K H.265, 2.7–13.5mm Motorized, 32°–108° FOV, 60m, 6.5 Mbps, 14W PoE, IP67",
    badge: "8MP MOT",
  },
];

const PREFS_STORAGE_KEY = "nodera_ai_camera_preferences_v1";

export function findCameraModelSpec(stencilId: string | undefined): CameraModelSpec | undefined {
  if (!stencilId) return undefined;
  return CAMERA_MODEL_OPTIONS.find((m) => m.stencil_id === stencilId);
}

export function loadLearnedCameraPreferences(
  storage: Pick<Storage, "getItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): AiUserCameraPreference[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AiUserCameraPreference =>
        typeof item?.space_kind === "string" && typeof item?.preferred_stencil_id === "string",
    );
  } catch {
    return [];
  }
}

export function recordCameraOverride(
  spaceKind: AiSpaceKind,
  preferredStencilId: string,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined"
    ? window.localStorage
    : null,
): AiUserCameraPreference[] {
  const current = loadLearnedCameraPreferences(storage);
  const existingIdx = current.findIndex((p) => p.space_kind === spaceKind);
  let next: AiUserCameraPreference[];
  if (existingIdx >= 0) {
    const prev = current[existingIdx];
    const nextCount =
      prev.preferred_stencil_id === preferredStencilId ? (prev.correction_count ?? 1) + 1 : 1;
    next = current.map((p, i) =>
      i === existingIdx
        ? {
            space_kind: spaceKind,
            preferred_stencil_id: preferredStencilId,
            correction_count: nextCount,
          }
        : p,
    );
  } else {
    next = [
      ...current,
      {
        space_kind: spaceKind,
        preferred_stencil_id: preferredStencilId,
        correction_count: 1,
      },
    ];
  }
  try {
    storage?.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors in private browsing modes.
  }
  return next;
}

export function clearLearnedCameraPreferences(
  storage: Pick<Storage, "removeItem"> | null = typeof window !== "undefined"
    ? window.localStorage
    : null,
): void {
  try {
    storage?.removeItem(PREFS_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Applies a user camera model override to an `AiFullDesignPlan` immediately,
 * updating the camera's real optical/power/bitrate specs, total PoE/bitrate, NVR storage,
 * and Cameras BOM rows without requiring a full re-run.
 */
/**
 * Applies a user camera model override directly to separate `cameraPlan` and optional `networkBom`
 * states (e.g. inside the interactive modal), updating optical/power/bitrate specs and BOM rows.
 */
export function applyCameraOverrideToParts(
  cameraPlan: AiCameraPlacementPlan,
  networkBom: AiNetworkBomPlan | null,
  cameraId: number,
  newStencilId: string,
): { cameraPlan: AiCameraPlacementPlan; networkBom: AiNetworkBomPlan | null } {
  const spec = findCameraModelSpec(newStencilId);
  if (!spec) return { cameraPlan, networkBom };

  const updatedCameras: AiPlacedCamera[] = cameraPlan.cameras.map((cam) => {
    if (cam.id !== cameraId) return cam;
    return {
      ...cam,
      kind: spec.kind,
      resolution_mp: spec.resolution_mp,
      lens_type: spec.lens_type,
      stencil_id: spec.stencil_id,
      fov_deg: spec.fov_deg,
      range_m: spec.range_m,
      resolution_px: spec.resolution_px,
      poe_watts: spec.poe_watts,
      bitrate_mbps: spec.bitrate_mbps,
      from_user_preference: true,
      reason_en: `User selected ${spec.label_en} (saved for future plans)`,
      reason_fa: `اصلاح دستی کاربر به ${spec.label_fa} (در حافظه AI ذخیره شد)`,
    };
  });

  const totalPoe = Math.round(updatedCameras.reduce((s, c) => s + c.poe_watts, 0) * 10) / 10;
  const totalBitrate = Math.round(updatedCameras.reduce((s, c) => s + c.bitrate_mbps, 0) * 10) / 10;

  const nextCameraPlan: AiCameraPlacementPlan = {
    ...cameraPlan,
    cameras: updatedCameras,
    total_poe_watts: totalPoe,
    total_bitrate_mbps: totalBitrate,
  };

  if (!networkBom) {
    return { cameraPlan: nextCameraPlan, networkBom: null };
  }

  const camCounts = new Map<string, { spec: CameraModelSpec; qty: number }>();
  const otherCams: AiBomLineItem[] = [];
  for (const cam of updatedCameras) {
    const found = findCameraModelSpec(cam.stencil_id);
    if (found) {
      const entry = camCounts.get(found.stencil_id);
      if (entry) entry.qty += 1;
      else camCounts.set(found.stencil_id, { spec: found, qty: 1 });
    } else {
      otherCams.push({
        category: "Cameras",
        item_en: `${cam.kind.toUpperCase()} Camera`,
        item_fa: `دوربین ${cam.kind}`,
        spec: `${cam.fov_deg}° FOV, ${cam.poe_watts}W PoE`,
        quantity: 1,
        unit: "pcs",
      });
    }
  }
  const cameraBomRows: AiBomLineItem[] = [
    ...Array.from(camCounts.values()).map(({ spec: m, qty }) => ({
      category: "Cameras",
      item_en: m.label_en,
      item_fa: m.label_fa,
      spec: m.spec_summary,
      quantity: qty,
      unit: "pcs",
    })),
    ...otherCams,
  ];
  const nonCameraBom = networkBom.bom.filter((b) => b.category !== "Cameras");

  const days = networkBom.nvr.retention_days || 30;
  const requiredTb =
    Math.round((((totalBitrate / 8) * 86400 * days) / 1_000_000) * 1.15 * 100) / 100;
  const driveTb = networkBom.nvr.hdd_drive_tb || 8;
  const hddCount = Math.max(1, Math.ceil(requiredTb / driveTb));

  const nextNetworkBom: AiNetworkBomPlan = {
    ...networkBom,
    nvr: {
      ...networkBom.nvr,
      total_bitrate_mbps: totalBitrate,
      required_storage_tb: requiredTb,
      recommended_hdd_count: hddCount,
      total_installed_tb: hddCount * driveTb,
    },
    bom: [...cameraBomRows, ...nonCameraBom],
  };

  return { cameraPlan: nextCameraPlan, networkBom: nextNetworkBom };
}

export function applyCameraOverrideToPlan(
  plan: AiFullDesignPlan,
  cameraId: number,
  newStencilId: string,
): AiFullDesignPlan {
  const spec = findCameraModelSpec(newStencilId);
  if (!spec) return plan;

  const updatedCameras: AiPlacedCamera[] = plan.cameras.cameras.map((cam) => {
    if (cam.id !== cameraId) return cam;
    return {
      ...cam,
      kind: spec.kind,
      resolution_mp: spec.resolution_mp,
      lens_type: spec.lens_type,
      stencil_id: spec.stencil_id,
      fov_deg: spec.fov_deg,
      range_m: spec.range_m,
      resolution_px: spec.resolution_px,
      poe_watts: spec.poe_watts,
      bitrate_mbps: spec.bitrate_mbps,
      from_user_preference: true,
      reason_en: `User selected ${spec.label_en} (saved for future plans)`,
      reason_fa: `اصلاح دستی کاربر به ${spec.label_fa} (در حافظه AI ذخیره شد)`,
    };
  });

  const totalPoe = Math.round(updatedCameras.reduce((s, c) => s + c.poe_watts, 0) * 10) / 10;
  const totalBitrate = Math.round(updatedCameras.reduce((s, c) => s + c.bitrate_mbps, 0) * 10) / 10;

  // Rebuild Cameras BOM rows while keeping all non-camera BOM items intact.
  const camCounts = new Map<string, { spec: CameraModelSpec; qty: number }>();
  const otherCams: AiBomLineItem[] = [];
  for (const cam of updatedCameras) {
    const found = findCameraModelSpec(cam.stencil_id);
    if (found) {
      const entry = camCounts.get(found.stencil_id);
      if (entry) entry.qty += 1;
      else camCounts.set(found.stencil_id, { spec: found, qty: 1 });
    } else {
      otherCams.push({
        category: "Cameras",
        item_en: `${cam.kind.toUpperCase()} Camera`,
        item_fa: `دوربین ${cam.kind}`,
        spec: `${cam.fov_deg}° FOV, ${cam.poe_watts}W PoE`,
        quantity: 1,
        unit: "pcs",
      });
    }
  }
  const cameraBomRows: AiBomLineItem[] = [
    ...Array.from(camCounts.values()).map(({ spec: m, qty }) => ({
      category: "Cameras",
      item_en: m.label_en,
      item_fa: m.label_fa,
      spec: m.spec_summary,
      quantity: qty,
      unit: "pcs",
    })),
    ...otherCams,
  ];
  const nonCameraBom = plan.network_bom.bom.filter((b) => b.category !== "Cameras");

  // Recompute required NVR storage with the updated total bitrate.
  const days = plan.network_bom.nvr.retention_days || 30;
  const requiredTb =
    Math.round(((totalBitrate / 8) * 86400 * days) / 1_000_000 * 1.15 * 100) / 100;
  const driveTb = plan.network_bom.nvr.hdd_drive_tb || 8;
  const hddCount = Math.max(1, Math.ceil(requiredTb / driveTb));

  return {
    ...plan,
    cameras: {
      ...plan.cameras,
      cameras: updatedCameras,
      total_poe_watts: totalPoe,
      total_bitrate_mbps: totalBitrate,
    },
    network_bom: {
      ...plan.network_bom,
      nvr: {
        ...plan.network_bom.nvr,
        total_bitrate_mbps: totalBitrate,
        required_storage_tb: requiredTb,
        recommended_hdd_count: hddCount,
        total_installed_tb: hddCount * driveTb,
      },
      bom: [...cameraBomRows, ...nonCameraBom],
    },
  };
}
