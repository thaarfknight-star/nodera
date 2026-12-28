export type FloorLevelKind = "basement" | "ground" | "upper" | "exterior";

export type BuildingUsageKind =
  | "residential"
  | "office"
  | "commercial"
  | "industrial"
  | "parking"
  | "exterior";

export type RecordingMode = "continuous" | "motion";
export type VideoCodec = "H.265" | "H.265+" | "H.264";
export type RaidMode = "none" | "raid1" | "raid5" | "raid6";

export type CameraStencilId =
  | "cam_dome_5mp"
  | "cam_dome_8mp"
  | "cam_bullet_5mp_fixed"
  | "cam_bullet_5mp_motorized"
  | "cam_bullet_8mp_fixed"
  | "cam_bullet_8mp_motorized";

export interface CameraCalcSpec {
  stencilId: CameraStencilId;
  nameFa: string;
  nameEn: string;
  kind: "dome" | "bullet";
  resolutionMp: 5 | 8;
  lensType: "fixed" | "motorized";
  bitrateMbpsH265: number;
  poeWatts: number;
  fovDeg: number;
  rangeM: number;
  specText: string;
}

export interface NvrCalcSpec {
  id: "nvr_32ch" | "nvr_64ch";
  channels: 32 | 64;
  bays: number;
  maxIncomingMbps: number;
  powerWatts: number;
  relativeCost: number;
  nameFa: string;
  nameEn: string;
}

export interface PoeSwitchTier {
  ports: number;
  poeBudgetWatts: number;
  rackU: number;
  powerOverheadWatts: number;
  nameFa: string;
  nameEn: string;
}

export interface UsageCoverageRule {
  usage: BuildingUsageKind;
  labelFa: string;
  labelEn: string;
  descriptionFa: string;
  descriptionEn: string;
  areaPerCameraM2: number;
  minCameras: number;
  primaryModel: CameraStencilId;
  secondaryModel: CameraStencilId;
  longRangeModel: CameraStencilId;
  longRangeAreaThresholdM2: number;
}

export interface EquipmentCalculatorConfig {
  version: number;
  cameras: Record<CameraStencilId, CameraCalcSpec>;
  nvrs: {
    nvr_32ch: NvrCalcSpec;
    nvr_64ch: NvrCalcSpec;
  };
  codecBitrateMultipliers: Record<VideoCodec, number>;
  recordingModeMultipliers: Record<RecordingMode, number>;
  storageOverheadPercent: number;
  availableHddSizesTb: number[];
  poeSwitchTiers: PoeSwitchTier[];
  poeSparePortPercent: number;
  poeWattHeadroomFactor: number;
  cableAvgRunMetersPerCamera: Record<FloorLevelKind, number>;
  cableVerticalRiserMetersPerFloor: number;
  cableSlackFactor: number;
  cableBoxLengthMeters: number;
  upsBackupMinutes: number;
  upsPowerFactor: number;
  upsSafetyMargin: number;
  usageRules: Record<BuildingUsageKind, UsageCoverageRule>;
}

export const EQUIPMENT_CALC_CONFIG_STORAGE_KEY = "nodera_equipment_calc_config_v1";

export const DEFAULT_EQUIPMENT_CALCULATOR_CONFIG: EquipmentCalculatorConfig = {
  version: 1,
  cameras: {
    cam_dome_5mp: {
      stencilId: "cam_dome_5mp",
      nameFa: "دوربین دام ۵ مگاپیکسل (لنز ثابت)",
      nameEn: "Dome 5MP (Fixed Lens)",
      kind: "dome",
      resolutionMp: 5,
      lensType: "fixed",
      bitrateMbpsH265: 4.0,
      poeWatts: 7,
      fovDeg: 103,
      rangeM: 20,
      specText: "5MP H.265, 2.8mm Fixed, 103° FOV, 20m, 4.0 Mbps, 7W PoE",
    },
    cam_dome_8mp: {
      stencilId: "cam_dome_8mp",
      nameFa: "دوربین دام ۸ مگاپیکسل 4K (لنز ثابت)",
      nameEn: "Dome 8MP / 4K (Fixed Lens)",
      kind: "dome",
      resolutionMp: 8,
      lensType: "fixed",
      bitrateMbpsH265: 6.0,
      poeWatts: 9,
      fovDeg: 108,
      rangeM: 25,
      specText: "8MP 4K H.265, 2.8mm Fixed, 108° FOV, 25m, 6.0 Mbps, 9W PoE",
    },
    cam_bullet_5mp_fixed: {
      stencilId: "cam_bullet_5mp_fixed",
      nameFa: "دوربین بولت ۵ مگاپیکسل (لنز ثابت)",
      nameEn: "Bullet 5MP (Fixed Lens)",
      kind: "bullet",
      resolutionMp: 5,
      lensType: "fixed",
      bitrateMbpsH265: 4.0,
      poeWatts: 8,
      fovDeg: 84,
      rangeM: 30,
      specText: "5MP H.265, 3.6mm Fixed, 84° FOV, 30m, 4.0 Mbps, 8W PoE, IP67",
    },
    cam_bullet_5mp_motorized: {
      stencilId: "cam_bullet_5mp_motorized",
      nameFa: "دوربین بولت ۵ مگاپیکسل (لنز موتورایز)",
      nameEn: "Bullet 5MP (Motorized Lens)",
      kind: "bullet",
      resolutionMp: 5,
      lensType: "motorized",
      bitrateMbpsH265: 4.5,
      poeWatts: 12,
      fovDeg: 72,
      rangeM: 50,
      specText: "5MP H.265, 2.7–13.5mm Motorized, 31°–103° FOV, 50m, 4.5 Mbps, 12W PoE, IP67",
    },
    cam_bullet_8mp_fixed: {
      stencilId: "cam_bullet_8mp_fixed",
      nameFa: "دوربین بولت ۸ مگاپیکسل 4K (لنز ثابت)",
      nameEn: "Bullet 8MP / 4K (Fixed Lens)",
      kind: "bullet",
      resolutionMp: 8,
      lensType: "fixed",
      bitrateMbpsH265: 6.0,
      poeWatts: 10,
      fovDeg: 88,
      rangeM: 35,
      specText: "8MP 4K H.265, 3.6mm Fixed, 88° FOV, 35m, 6.0 Mbps, 10W PoE, IP67",
    },
    cam_bullet_8mp_motorized: {
      stencilId: "cam_bullet_8mp_motorized",
      nameFa: "دوربین بولت ۸ مگاپیکسل 4K (لنز موتورایز)",
      nameEn: "Bullet 8MP / 4K (Motorized Lens)",
      kind: "bullet",
      resolutionMp: 8,
      lensType: "motorized",
      bitrateMbpsH265: 6.5,
      poeWatts: 14,
      fovDeg: 74,
      rangeM: 60,
      specText: "8MP 4K H.265, 2.7–13.5mm Motorized, 32°–108° FOV, 60m, 6.5 Mbps, 14W PoE, IP67",
    },
  },
  nvrs: {
    nvr_32ch: {
      id: "nvr_32ch",
      channels: 32,
      bays: 4,
      maxIncomingMbps: 256,
      powerWatts: 80,
      relativeCost: 1.0,
      nameFa: "دستگاه ضبط NVR ۳۲ کانال (۴ هارد)",
      nameEn: "32-Channel NVR (4-Bay)",
    },
    nvr_64ch: {
      id: "nvr_64ch",
      channels: 64,
      bays: 8,
      maxIncomingMbps: 384,
      powerWatts: 120,
      relativeCost: 1.65,
      nameFa: "دستگاه ضبط NVR ۶۴ کانال (۸ هارد)",
      nameEn: "64-Channel NVR (8-Bay)",
    },
  },
  codecBitrateMultipliers: {
    "H.265": 1.0,
    "H.265+": 0.72,
    "H.264": 1.65,
  },
  recordingModeMultipliers: {
    continuous: 1.0,
    motion: 0.45,
  },
  storageOverheadPercent: 15,
  availableHddSizesTb: [4, 6, 8, 10, 12, 16],
  poeSwitchTiers: [
    {
      ports: 8,
      poeBudgetWatts: 120,
      rackU: 1,
      powerOverheadWatts: 18,
      nameFa: "سوئیچ PoE ۸ پورت گیگابیت (۱۲۰ وات)",
      nameEn: "8-Port Gigabit PoE Switch (120W)",
    },
    {
      ports: 16,
      poeBudgetWatts: 250,
      rackU: 1,
      powerOverheadWatts: 28,
      nameFa: "سوئیچ PoE ۱۶ پورت گیگابیت (۲۵۰ وات)",
      nameEn: "16-Port Gigabit PoE Switch (250W)",
    },
    {
      ports: 24,
      poeBudgetWatts: 370,
      rackU: 1,
      powerOverheadWatts: 38,
      nameFa: "سوئیچ PoE ۲۴ پورت گیگابیت (۳۷۰ وات)",
      nameEn: "24-Port Gigabit PoE Switch (370W)",
    },
  ],
  poeSparePortPercent: 20,
  poeWattHeadroomFactor: 1.2,
  cableAvgRunMetersPerCamera: {
    basement: 24,
    ground: 22,
    upper: 28,
    exterior: 36,
  },
  cableVerticalRiserMetersPerFloor: 4.0,
  cableSlackFactor: 1.2,
  cableBoxLengthMeters: 305,
  upsBackupMinutes: 30,
  upsPowerFactor: 0.7,
  upsSafetyMargin: 1.25,
  usageRules: {
    residential: {
      usage: "residential",
      labelFa: "مسکونی",
      labelEn: "Residential",
      descriptionFa: "آپارتمان، راهروها، لابی و پاگرد طبقات",
      descriptionEn: "Apartments, hallways, lobbies & landings",
      areaPerCameraM2: 75,
      minCameras: 2,
      primaryModel: "cam_dome_5mp",
      secondaryModel: "cam_bullet_5mp_fixed",
      longRangeModel: "cam_bullet_5mp_motorized",
      longRangeAreaThresholdM2: 350,
    },
    office: {
      usage: "office",
      labelFa: "اداری",
      labelEn: "Office",
      descriptionFa: "دفاتر کار، اتاق جلسه، پذیرش و راهرو",
      descriptionEn: "Offices, meeting rooms, reception & corridors",
      areaPerCameraM2: 60,
      minCameras: 2,
      primaryModel: "cam_dome_5mp",
      secondaryModel: "cam_dome_8mp",
      longRangeModel: "cam_bullet_8mp_fixed",
      longRangeAreaThresholdM2: 320,
    },
    commercial: {
      usage: "commercial",
      labelFa: "تجاری / فروشگاهی",
      labelEn: "Commercial / Retail",
      descriptionFa: "فروشگاه، صندوق، ویترین و فضاهای پرتردد (نیاز به جزئیات بالا)",
      descriptionEn: "Retail, checkout counters & high-traffic zones (high detail)",
      areaPerCameraM2: 45,
      minCameras: 3,
      primaryModel: "cam_dome_8mp",
      secondaryModel: "cam_bullet_8mp_fixed",
      longRangeModel: "cam_bullet_8mp_motorized",
      longRangeAreaThresholdM2: 260,
    },
    industrial: {
      usage: "industrial",
      labelFa: "صنعتی / انبار",
      labelEn: "Industrial / Warehouse",
      descriptionFa: "سوله، خط تولید، انبار و راهروهای بلند",
      descriptionEn: "Warehouses, factories & long aisles",
      areaPerCameraM2: 110,
      minCameras: 2,
      primaryModel: "cam_bullet_8mp_motorized",
      secondaryModel: "cam_dome_8mp",
      longRangeModel: "cam_bullet_8mp_motorized",
      longRangeAreaThresholdM2: 200,
    },
    parking: {
      usage: "parking",
      labelFa: "پارکینگ",
      labelEn: "Parking",
      descriptionFa: "رمپ ورود/خروج (پلاک‌خوانی)، ستون‌ها و مسیر خودروها",
      descriptionEn: "Ramps (plate capture), drive lanes & bays",
      areaPerCameraM2: 95,
      minCameras: 2,
      primaryModel: "cam_bullet_5mp_motorized",
      secondaryModel: "cam_dome_5mp",
      longRangeModel: "cam_bullet_8mp_motorized",
      longRangeAreaThresholdM2: 280,
    },
    exterior: {
      usage: "exterior",
      labelFa: "محوطه / حیاط",
      labelEn: "Yard / Exterior",
      descriptionFa: "ورودی ساختمان، دیوار پیرامونی و فضای باز",
      descriptionEn: "Building perimeter, gates & open courtyard",
      areaPerCameraM2: 130,
      minCameras: 2,
      primaryModel: "cam_bullet_5mp_fixed",
      secondaryModel: "cam_bullet_8mp_fixed",
      longRangeModel: "cam_bullet_8mp_motorized",
      longRangeAreaThresholdM2: 220,
    },
  },
};

export function cloneEquipmentCalculatorConfig(
  cfg: EquipmentCalculatorConfig = DEFAULT_EQUIPMENT_CALCULATOR_CONFIG,
): EquipmentCalculatorConfig {
  return JSON.parse(JSON.stringify(cfg)) as EquipmentCalculatorConfig;
}

export function loadEquipmentCalculatorConfig(
  storage: Pick<Storage, "getItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): EquipmentCalculatorConfig {
  const base = cloneEquipmentCalculatorConfig();
  if (!storage) return base;
  try {
    const raw = storage.getItem(EQUIPMENT_CALC_CONFIG_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<EquipmentCalculatorConfig>;
    return {
      ...base,
      ...parsed,
      cameras: {
        ...base.cameras,
        ...(parsed.cameras ?? {}),
      },
      nvrs: {
        nvr_32ch: { ...base.nvrs.nvr_32ch, ...(parsed.nvrs?.nvr_32ch ?? {}) },
        nvr_64ch: { ...base.nvrs.nvr_64ch, ...(parsed.nvrs?.nvr_64ch ?? {}) },
      },
      codecBitrateMultipliers: {
        ...base.codecBitrateMultipliers,
        ...(parsed.codecBitrateMultipliers ?? {}),
      },
      recordingModeMultipliers: {
        ...base.recordingModeMultipliers,
        ...(parsed.recordingModeMultipliers ?? {}),
      },
      usageRules: {
        ...base.usageRules,
        ...(parsed.usageRules ?? {}),
      },
    };
  } catch {
    return base;
  }
}

export function saveEquipmentCalculatorConfig(
  config: EquipmentCalculatorConfig,
  storage: Pick<Storage, "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): void {
  try {
    storage?.setItem(EQUIPMENT_CALC_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors.
  }
}

export function resetEquipmentCalculatorConfig(
  storage: Pick<Storage, "removeItem"> | null = typeof window !== "undefined"
    ? window.localStorage
    : null,
): EquipmentCalculatorConfig {
  try {
    storage?.removeItem(EQUIPMENT_CALC_CONFIG_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
  return cloneEquipmentCalculatorConfig();
}
