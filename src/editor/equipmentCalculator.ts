import {
  BuildingUsageKind,
  CameraStencilId,
  DEFAULT_EQUIPMENT_CALCULATOR_CONFIG,
  EquipmentCalculatorConfig,
  FloorLevelKind,
  NvrCalcSpec,
  PoeSwitchTier,
  RaidMode,
  RecordingMode,
  VideoCodec,
} from "../data/equipmentCalculatorConfig";

export interface FloorInputItem {
  id: string;
  levelKind: FloorLevelKind;
  nameFa: string;
  nameEn: string;
  areaM2: number;
  unitCount?: number;
  avgUnitAreaM2?: number;
  usage: BuildingUsageKind;
}

export interface EquipmentWizardInput {
  projectName: string;
  floors: FloorInputItem[];
  retentionDays: number;
  recordingMode: RecordingMode;
  codec: VideoCodec;
  raidMode: RaidMode;
}

export interface FloorCameraLine {
  stencilId: CameraStencilId;
  nameFa: string;
  nameEn: string;
  quantity: number;
  bitrateMbpsEach: number;
  poeWattsEach: number;
  reasonFa: string;
  reasonEn: string;
}

export interface FloorCalculationBreakdown {
  floorId: string;
  levelKind: FloorLevelKind;
  nameFa: string;
  nameEn: string;
  areaM2: number;
  unitCount?: number;
  usage: BuildingUsageKind;
  cameras: FloorCameraLine[];
  totalCameras: number;
  totalBitrateMbps: number;
  totalPoeWatts: number;
  estimatedCableMeters: number;
}

export interface NvrSelectionItem {
  nvrId: "nvr_32ch" | "nvr_64ch";
  nameFa: string;
  nameEn: string;
  channels: 32 | 64;
  bays: number;
  quantity: number;
}

export interface NvrPlanResult {
  items: NvrSelectionItem[];
  totalUnits: number;
  totalChannels: number;
  totalBays: number;
  totalMaxIncomingMbps: number;
  totalPowerWatts: number;
  reasonFa: string;
  reasonEn: string;
}

export interface StoragePlanResult {
  retentionDays: number;
  recordingMode: RecordingMode;
  codec: VideoCodec;
  raidMode: RaidMode;
  overheadPercent: number;
  codecFactor: number;
  motionFactor: number;
  effectiveTotalBitrateMbps: number;
  rawCapacityGb: number;
  requiredCapacityGb: number;
  requiredCapacityTb: number;
  recommendedDriveSizeTb: number;
  usableDrivesNeeded: number;
  parityDrivesNeeded: number;
  totalDrivesRecommended: number;
  installedUsableTb: number;
  installedRawTb: number;
  availableBays: number;
  fitsInNvrBays: boolean;
  formulaNoteFa: string;
  formulaNoteEn: string;
}

export interface PoePlanResult {
  switches: Array<{ tier: PoeSwitchTier; quantity: number }>;
  totalSwitchUnits: number;
  totalPorts: number;
  requiredPortsWithSpare: number;
  totalCameraPoeWatts: number;
  requiredPoeBudgetWatts: number;
  installedPoeBudgetWatts: number;
  switchPowerOverheadWatts: number;
}

export interface AccessoriesPlanResult {
  cat6Meters: number;
  cat6Boxes: number;
  rackU: number;
  rackUsedU: number;
  patchPanels: number;
  upsVa: number;
  upsBackupMinutes: number;
  totalSystemWatts: number;
  wallBrackets: number;
  junctionBoxes: number;
}

export interface EquipmentBomRow {
  rowNo: number;
  categoryFa: string;
  categoryEn: string;
  nameFa: string;
  nameEn: string;
  modelSpec: string;
  quantity: number;
  unitFa: string;
  unitEn: string;
  noteFa: string;
  noteEn: string;
}

export interface EquipmentCalculationResult {
  input: EquipmentWizardInput;
  totalCameras: number;
  cameraTotals: Array<{
    stencilId: CameraStencilId;
    nameFa: string;
    nameEn: string;
    specText: string;
    quantity: number;
    totalBitrateMbps: number;
    totalPoeWatts: number;
  }>;
  floors: FloorCalculationBreakdown[];
  nvr: NvrPlanResult;
  storage: StoragePlanResult;
  poe: PoePlanResult;
  accessories: AccessoriesPlanResult;
  bomRows: EquipmentBomRow[];
}

export const WIZARD_DRAFT_STORAGE_KEY = "nodera_equipment_wizard_draft_v1";

export function createDefaultWizardInput(): EquipmentWizardInput {
  return {
    projectName: "پروژه دوربین مداربسته",
    floors: [
      {
        id: "floor-basement-1",
        levelKind: "basement",
        nameFa: "زیرزمین (پارکینگ)",
        nameEn: "Basement (Parking)",
        areaM2: 180,
        usage: "parking",
      },
      {
        id: "floor-ground",
        levelKind: "ground",
        nameFa: "طبقه همکف",
        nameEn: "Ground Floor",
        areaM2: 160,
        unitCount: 2,
        avgUnitAreaM2: 75,
        usage: "residential",
      },
      {
        id: "floor-upper-1",
        levelKind: "upper",
        nameFa: "طبقه ۱",
        nameEn: "Floor 1",
        areaM2: 160,
        unitCount: 2,
        avgUnitAreaM2: 75,
        usage: "residential",
      },
      {
        id: "floor-exterior",
        levelKind: "exterior",
        nameFa: "محوطه / حیاط",
        nameEn: "Yard / Exterior",
        areaM2: 120,
        usage: "exterior",
      },
    ],
    retentionDays: 30,
    recordingMode: "continuous",
    codec: "H.265",
    raidMode: "none",
  };
}

export function loadWizardDraft(
  storage: Pick<Storage, "getItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): EquipmentWizardInput {
  if (!storage) return createDefaultWizardInput();
  try {
    const raw = storage.getItem(WIZARD_DRAFT_STORAGE_KEY);
    if (!raw) return createDefaultWizardInput();
    const parsed = JSON.parse(raw) as Partial<EquipmentWizardInput>;
    if (!Array.isArray(parsed.floors) || parsed.floors.length === 0) {
      return createDefaultWizardInput();
    }
    return {
      ...createDefaultWizardInput(),
      ...parsed,
      floors: parsed.floors,
    };
  } catch {
    return createDefaultWizardInput();
  }
}

export function saveWizardDraft(
  draft: EquipmentWizardInput,
  storage: Pick<Storage, "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): void {
  try {
    storage?.setItem(WIZARD_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors.
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function computeFloorCameras(
  floor: FloorInputItem,
  config: EquipmentCalculatorConfig,
): FloorCameraLine[] {
  const rule = config.usageRules[floor.usage] ?? config.usageRules.residential;
  const effectiveArea = Math.max(20, Number(floor.areaM2) || 60);

  // Baseline camera count from area + optional unit corridor bump
  const areaCount = Math.ceil(effectiveArea / Math.max(15, rule.areaPerCameraM2));
  const unitBonus =
    floor.unitCount && floor.unitCount > 2
      ? Math.ceil((floor.unitCount - 2) / 3)
      : 0;
  const totalCount = Math.max(rule.minCameras, areaCount + unitBonus);

  const lines: FloorCameraLine[] = [];
  const pushOrMerge = (stencilId: CameraStencilId, qty: number, reasonFa: string, reasonEn: string) => {
    if (qty <= 0) return;
    const spec = config.cameras[stencilId];
    const existing = lines.find((l) => l.stencilId === stencilId);
    if (existing) {
      existing.quantity += qty;
    } else {
      lines.push({
        stencilId,
        nameFa: spec.nameFa,
        nameEn: spec.nameEn,
        quantity: qty,
        bitrateMbpsEach: spec.bitrateMbpsH265,
        poeWattsEach: spec.poeWatts,
        reasonFa,
        reasonEn,
      });
    }
  };

  const isLongArea = effectiveArea >= rule.longRangeAreaThresholdM2;

  if (floor.levelKind === "exterior" || floor.usage === "exterior") {
    if (isLongArea) {
      const motCount = Math.max(2, Math.ceil(totalCount * 0.6));
      const fixedCount = totalCount - motCount;
      pushOrMerge(
        "cam_bullet_8mp_motorized",
        motCount,
        "فضای باز وسیع و دید طولانی پیرامونی (نیاز به زوم دقیق موتورایز و وضوح ۸ مگاپیکسل)",
        "Large open yard & long perimeter sightlines (8MP motorized zoom)",
      );
      pushOrMerge(
        "cam_bullet_5mp_fixed",
        fixedCount,
        "پوشش زوایای ثابت ورودی و نقاط نزدیک محوطه",
        "Fixed coverage for gates & near-field yard corners",
      );
    } else {
      const entryCount = Math.min(1, totalCount);
      const restCount = totalCount - entryCount;
      pushOrMerge(
        "cam_bullet_8mp_fixed",
        entryCount,
        "ورودی اصلی محوطه با نیاز به تشخیص چهره و جزئیات پلاک (۸ مگاپیکسل)",
        "Main yard entrance requiring face/plate detail (8MP)",
      );
      pushOrMerge(
        "cam_bullet_5mp_fixed",
        restCount,
        "دوربین بولت ضدآب IP67 مناسب محوطه و دیوارهای کوتاه تا متوسط",
        "Weatherproof IP67 fixed bullet for medium-range yard coverage",
      );
    }
    return lines;
  }

  if (floor.usage === "parking") {
    const rampCount = Math.max(1, Math.min(2, Math.ceil(totalCount * 0.35)));
    const interiorCount = totalCount - rampCount;
    const rampModel: CameraStencilId = isLongArea
      ? "cam_bullet_8mp_motorized"
      : "cam_bullet_5mp_motorized";
    pushOrMerge(
      rampModel,
      rampCount,
      "رمپ ورود/خروج و مسیر طولانی پارکینگ (لنز موتورایز برای تنظیم دقیق زاویه و خوانایی پلاک)",
      "Parking ramp & long drive lane (motorized lens for precise plate focus)",
    );
    pushOrMerge(
      "cam_dome_5mp",
      interiorCount,
      "سقف کوتاه پارکینگ و پوشش فضاهای بین ستون‌ها (دام ۵ مگاپیکسل با دید عریض)",
      "Low-ceiling parking bays & between columns (wide-angle 5MP Dome)",
    );
    return lines;
  }

  if (floor.usage === "commercial") {
    const detailCount = Math.max(1, Math.ceil(totalCount * 0.65));
    const entryCount = totalCount - detailCount;
    pushOrMerge(
      "cam_dome_8mp",
      detailCount,
      "فضای تجاری/فروشگاهی با نیاز به جزئیات بالا در صندوق و مسیر مشتریان (دام ۸ مگاپیکسل)",
      "Commercial/retail interior needing high detail at checkout & aisles (8MP Dome)",
    );
    pushOrMerge(
      isLongArea ? "cam_bullet_8mp_motorized" : "cam_bullet_8mp_fixed",
      entryCount,
      isLongArea
        ? "ورودی و راهروی طویل تجاری با دید متمرکز و زوم موتورایز"
        : "ورودی اصلی فروشگاه برای ثبت دقیق چهره مراجعین",
      isLongArea
        ? "Long retail entrance/aisle with motorized optical zoom"
        : "Main storefront entry for crisp visitor identification",
    );
    return lines;
  }

  if (floor.usage === "industrial") {
    const aisleCount = Math.max(1, Math.ceil(totalCount * 0.7));
    const officeCornerCount = totalCount - aisleCount;
    pushOrMerge(
      "cam_bullet_8mp_motorized",
      aisleCount,
      "سوله و انبار با طول دید زیاد و ارتفاع نصب بالا (بولت ۸ مگاپیکسل موتورایز)",
      "Warehouse/factory with long aisles & high mounting (8MP Motorized Bullet)",
    );
    pushOrMerge(
      "cam_dome_8mp",
      officeCornerCount,
      "بخش کنترل، بارگیری داخلی یا اتاق سرپرستی (دام ۸ مگاپیکسل)",
      "Control office or indoor loading bay (8MP Dome)",
    );
    return lines;
  }

  if (floor.usage === "office") {
    const entryDetailCount = floor.levelKind === "ground" ? Math.max(1, Math.min(2, totalCount)) : 1;
    const corridorCount = Math.max(0, totalCount - entryDetailCount);
    pushOrMerge(
      "cam_dome_8mp",
      entryDetailCount,
      "پذیرش و ورودی طبقه اداری برای تشخیص واضح چهره (دام ۸ مگاپیکسل)",
      "Office reception & floor entrance for clear face identification (8MP Dome)",
    );
    pushOrMerge(
      "cam_dome_5mp",
      corridorCount,
      "راهروها و فضاهای داخلی اداری با ظاهر مرتب و مخفی‌تر (دام ۵ مگاپیکسل)",
      "Office corridors & interior rooms with discreet ceiling mount (5MP Dome)",
    );
    return lines;
  }

  // Default: residential
  if (floor.levelKind === "ground") {
    const lobbyEntryCount = Math.min(1, totalCount);
    const hallCount = totalCount - lobbyEntryCount;
    pushOrMerge(
      "cam_bullet_5mp_fixed",
      lobbyEntryCount,
      "ورودی اصلی لابی همکف با تمرکز مستقیم روی درب ورود (بولت ۵ مگاپیکسل)",
      "Main ground-floor lobby entry focused on doorway (5MP Fixed Bullet)",
    );
    pushOrMerge(
      "cam_dome_5mp",
      hallCount,
      "لابی، آسانسور و راهروی داخلی مسکونی (دام ۵ مگاپیکسل با دید عریض و ظاهر مرتب)",
      "Residential lobby, elevator & hallway (wide, discreet 5MP Dome)",
    );
  } else {
    pushOrMerge(
      "cam_dome_5mp",
      totalCount,
      "راهرو و پاگرد طبقه‌ی مسکونی با سقف کوتاه و نیاز به ظاهر مخفی‌تر (دام ۵ مگاپیکسل)",
      "Residential floor hallway & landing with discreet ceiling Dome (5MP)",
    );
  }

  return lines;
}

function parityBaysForNvr(usableDrivesPerNvr: number, raidMode: RaidMode): number {
  if (raidMode === "none") return 0;
  if (raidMode === "raid1") return usableDrivesPerNvr; // 1:1 mirror
  if (raidMode === "raid5") return usableDrivesPerNvr > 0 ? 1 : 0;
  if (raidMode === "raid6") return usableDrivesPerNvr > 0 ? 2 : 0;
  return 0;
}

function maxUsableDrivesInBays(baysPerNvr: number, raidMode: RaidMode): number {
  if (raidMode === "none") return baysPerNvr;
  if (raidMode === "raid1") return Math.floor(baysPerNvr / 2);
  if (raidMode === "raid5") return Math.max(0, baysPerNvr - 1);
  if (raidMode === "raid6") return Math.max(0, baysPerNvr - 2);
  return baysPerNvr;
}

function selectNvrPlan(
  totalCameras: number,
  effectiveBitrateMbps: number,
  requiredCapacityTb: number,
  raidMode: RaidMode,
  config: EquipmentCalculatorConfig,
): NvrPlanResult {
  const n32: NvrCalcSpec = config.nvrs.nvr_32ch;
  const n64: NvrCalcSpec = config.nvrs.nvr_64ch;
  const maxDriveTb = Math.max(...config.availableHddSizesTb, 16);

  const singleFits = (spec: NvrCalcSpec): boolean => {
    const usableBays = maxUsableDrivesInBays(spec.bays, raidMode);
    const maxStorageTb = usableBays * maxDriveTb;
    return (
      totalCameras <= spec.channels &&
      effectiveBitrateMbps <= spec.maxIncomingMbps &&
      requiredCapacityTb <= maxStorageTb
    );
  };

  // Default preference: 1 NVR for the entire building (preferring 32CH if it fits, else 64CH)
  if (singleFits(n32)) {
    return {
      items: [
        {
          nvrId: "nvr_32ch",
          nameFa: n32.nameFa,
          nameEn: n32.nameEn,
          channels: 32,
          bays: n32.bays,
          quantity: 1,
        },
      ],
      totalUnits: 1,
      totalChannels: 32,
      totalBays: n32.bays,
      totalMaxIncomingMbps: n32.maxIncomingMbps,
      totalPowerWatts: n32.powerWatts,
      reasonFa:
        "۱ دستگاه NVR ۳۲ کانال برای کل ساختمان کافی است و کمترین هزینه و پیچیدگی نگهداری را دارد.",
      reasonEn:
        "A single 32-channel NVR covers the entire building with lowest cost and simplest management.",
    };
  }

  if (singleFits(n64)) {
    const needs64ReasonFa =
      totalCameras > 32
        ? `تعداد دوربین‌ها (${totalCameras} عدد) از ظرفیت NVR ۳۲ کانال بیشتر است؛ بنابراین ۱ دستگاه NVR ۶۴ کانال برای کل ساختمان پیشنهاد شد.`
        : effectiveBitrateMbps > n32.maxIncomingMbps
          ? `پهنای باند ورودی کل (${round1(effectiveBitrateMbps)} Mbps) از سقف NVR ۳۲ کانال (${n32.maxIncomingMbps} Mbps) بیشتر است؛ بنابراین ۱ دستگاه NVR ۶۴ کانال پیشنهاد شد.`
          : `فضای ذخیره‌سازی موردنیاز (${round2(requiredCapacityTb)} TB) بیش از ظرفیت ${n32.bays} هارد در NVR ۳۲ کانال است؛ بنابراین ۱ دستگاه NVR ۶۴ کانال (${n64.bays}-Bay) پیشنهاد شد.`;

    const needs64ReasonEn =
      totalCameras > 32
        ? `Camera count (${totalCameras}) exceeds 32CH capacity, so 1× 64-channel NVR is selected for the whole building.`
        : effectiveBitrateMbps > n32.maxIncomingMbps
          ? `Incoming bitrate (${round1(effectiveBitrateMbps)} Mbps) exceeds 32CH limit (${n32.maxIncomingMbps} Mbps), so 1× 64CH NVR is selected.`
          : `Required storage (${round2(requiredCapacityTb)} TB) exceeds ${n32.bays}-bay 32CH NVR capacity, so 1× 64CH (${n64.bays}-bay) NVR is selected.`;

    return {
      items: [
        {
          nvrId: "nvr_64ch",
          nameFa: n64.nameFa,
          nameEn: n64.nameEn,
          channels: 64,
          bays: n64.bays,
          quantity: 1,
        },
      ],
      totalUnits: 1,
      totalChannels: 64,
      totalBays: n64.bays,
      totalMaxIncomingMbps: n64.maxIncomingMbps,
      totalPowerWatts: n64.powerWatts,
      reasonFa: needs64ReasonFa,
      reasonEn: needs64ReasonEn,
    };
  }

  // More than 1 NVR is required: search optimal (count64, count32) combination minimizing cost then count
  const max64 = Math.ceil(Math.max(totalCameras / 64, effectiveBitrateMbps / n64.maxIncomingMbps, requiredCapacityTb / Math.max(1, maxUsableDrivesInBays(n64.bays, raidMode) * maxDriveTb))) + 1;

  let best: { c64: number; c32: number; cost: number; units: number } | null = null;
  for (let c64 = 0; c64 <= max64; c64++) {
    for (let c32 = 0; c32 <= 4; c32++) {
      if (c64 === 0 && c32 === 0) continue;
      const ch = c64 * 64 + c32 * 32;
      const bw = c64 * n64.maxIncomingMbps + c32 * n32.maxIncomingMbps;
      const usableBays =
        c64 * maxUsableDrivesInBays(n64.bays, raidMode) +
        c32 * maxUsableDrivesInBays(n32.bays, raidMode);
      const maxTb = usableBays * maxDriveTb;
      if (ch >= totalCameras && bw >= effectiveBitrateMbps && maxTb >= requiredCapacityTb) {
        const cost = c64 * n64.relativeCost + c32 * n32.relativeCost;
        const units = c64 + c32;
        if (
          !best ||
          cost < best.cost - 1e-6 ||
          (Math.abs(cost - best.cost) < 1e-6 && units < best.units)
        ) {
          best = { c64, c32, cost, units };
        }
      }
    }
  }

  const chosen = best ?? { c64: Math.max(2, max64), c32: 0, cost: 0, units: Math.max(2, max64) };
  const items: NvrSelectionItem[] = [];
  if (chosen.c64 > 0) {
    items.push({
      nvrId: "nvr_64ch",
      nameFa: n64.nameFa,
      nameEn: n64.nameEn,
      channels: 64,
      bays: n64.bays,
      quantity: chosen.c64,
    });
  }
  if (chosen.c32 > 0) {
    items.push({
      nvrId: "nvr_32ch",
      nameFa: n32.nameFa,
      nameEn: n32.nameEn,
      channels: 32,
      bays: n32.bays,
      quantity: chosen.c32,
    });
  }

  const reasonsFa: string[] = [];
  const reasonsEn: string[] = [];
  if (totalCameras > 64) {
    reasonsFa.push(`تعداد کل دوربین‌ها (${totalCameras} عدد) از ظرفیت ۶۴ کانال یک NVR بیشتر است`);
    reasonsEn.push(`total cameras (${totalCameras}) exceed a single 64CH NVR`);
  }
  if (effectiveBitrateMbps > n64.maxIncomingMbps) {
    reasonsFa.push(
      `بار پهنای باند شبکه (${round1(effectiveBitrateMbps)} Mbps) از سقف یک دستگاه (${n64.maxIncomingMbps} Mbps) فراتر رفته است`,
    );
    reasonsEn.push(
      `network bitrate (${round1(effectiveBitrateMbps)} Mbps) exceeds single-NVR limit (${n64.maxIncomingMbps} Mbps)`,
    );
  }
  if (
    requiredCapacityTb >
    maxUsableDrivesInBays(n64.bays, raidMode) * maxDriveTb
  ) {
    reasonsFa.push(`فضای ذخیره‌سازی (${round2(requiredCapacityTb)} TB) نیاز به تعداد Bay بیشتر دارد`);
    reasonsEn.push(`storage (${round2(requiredCapacityTb)} TB) requires more drive bays`);
  }

  return {
    items,
    totalUnits: chosen.c64 + chosen.c32,
    totalChannels: chosen.c64 * 64 + chosen.c32 * 32,
    totalBays: chosen.c64 * n64.bays + chosen.c32 * n32.bays,
    totalMaxIncomingMbps: chosen.c64 * n64.maxIncomingMbps + chosen.c32 * n32.maxIncomingMbps,
    totalPowerWatts: chosen.c64 * n64.powerWatts + chosen.c32 * n32.powerWatts,
    reasonFa: `بیش از یک NVR پیشنهاد شد زیرا ${reasonsFa.join(" و ")}. ترکیب بهینه برای کمترین هزینه و تعداد انتخاب شده است.`,
    reasonEn: `Multiple NVRs recommended because ${reasonsEn.join(" and ")}. Optimized for lowest cost and unit count.`,
  };
}

function selectHddPlan(
  requiredCapacityTb: number,
  nvr: NvrPlanResult,
  raidMode: RaidMode,
  config: EquipmentCalculatorConfig,
): {
  driveSizeTb: number;
  usableDrivesNeeded: number;
  parityDrivesNeeded: number;
  totalDrives: number;
  fitsInBays: boolean;
} {
  const sizes = [...config.availableHddSizesTb].sort((a, b) => a - b);
  const availableBays = nvr.totalBays;

  for (const sizeTb of sizes) {
    const usableNeeded = Math.max(1, Math.ceil(requiredCapacityTb / sizeTb));
    // Distribute across NVR units to compute parity bays accurately
    const parityNeeded =
      raidMode === "none"
        ? 0
        : raidMode === "raid1"
          ? usableNeeded
          : nvr.totalUnits * parityBaysForNvr(1, raidMode);
    const totalNeeded = usableNeeded + parityNeeded;
    if (totalNeeded <= availableBays) {
      return {
        driveSizeTb: sizeTb,
        usableDrivesNeeded: usableNeeded,
        parityDrivesNeeded: parityNeeded,
        totalDrives: totalNeeded,
        fitsInBays: true,
      };
    }
  }

  // Fallback to largest available HDD size
  const largest = sizes[sizes.length - 1] ?? 16;
  const usableNeeded = Math.max(1, Math.ceil(requiredCapacityTb / largest));
  const parityNeeded =
    raidMode === "none"
      ? 0
      : raidMode === "raid1"
        ? usableNeeded
        : nvr.totalUnits * parityBaysForNvr(1, raidMode);
  const totalNeeded = usableNeeded + parityNeeded;
  return {
    driveSizeTb: largest,
    usableDrivesNeeded: usableNeeded,
    parityDrivesNeeded: parityNeeded,
    totalDrives: totalNeeded,
    fitsInBays: totalNeeded <= availableBays,
  };
}

function selectPoeSwitches(
  totalCameras: number,
  totalCameraPoeWatts: number,
  config: EquipmentCalculatorConfig,
): PoePlanResult {
  const requiredPortsWithSpare = Math.max(
    1,
    Math.ceil(totalCameras * (1 + config.poeSparePortPercent / 100)),
  );
  const requiredPoeBudgetWatts = Math.ceil(totalCameraPoeWatts * config.poeWattHeadroomFactor);

  const sortedTiers = [...config.poeSwitchTiers].sort((a, b) => a.ports - b.ports);
  const largestTier = sortedTiers[sortedTiers.length - 1];

  // Try a single switch first if possible
  const singleFit = sortedTiers.find(
    (t) => t.ports >= requiredPortsWithSpare && t.poeBudgetWatts >= requiredPoeBudgetWatts,
  );
  if (singleFit) {
    return {
      switches: [{ tier: singleFit, quantity: 1 }],
      totalSwitchUnits: 1,
      totalPorts: singleFit.ports,
      requiredPortsWithSpare,
      totalCameraPoeWatts: round1(totalCameraPoeWatts),
      requiredPoeBudgetWatts,
      installedPoeBudgetWatts: singleFit.poeBudgetWatts,
      switchPowerOverheadWatts: singleFit.powerOverheadWatts,
    };
  }

  // Otherwise pack with largest tier + smallest remainder tier
  const fullUnits = Math.max(
    Math.floor(requiredPortsWithSpare / largestTier.ports),
    Math.floor(requiredPoeBudgetWatts / largestTier.poeBudgetWatts),
  );
  let remPorts = requiredPortsWithSpare - fullUnits * largestTier.ports;
  let remWatts = requiredPoeBudgetWatts - fullUnits * largestTier.poeBudgetWatts;

  const map = new Map<number, { tier: PoeSwitchTier; quantity: number }>();
  if (fullUnits > 0) {
    map.set(largestTier.ports, { tier: largestTier, quantity: fullUnits });
  }

  while (remPorts > 0 || remWatts > 0) {
    const nextTier =
      sortedTiers.find((t) => t.ports >= remPorts && t.poeBudgetWatts >= remWatts) ?? largestTier;
    const entry = map.get(nextTier.ports);
    if (entry) entry.quantity += 1;
    else map.set(nextTier.ports, { tier: nextTier, quantity: 1 });
    remPorts -= nextTier.ports;
    remWatts -= nextTier.poeBudgetWatts;
  }

  const switches = Array.from(map.values()).sort((a, b) => b.tier.ports - a.tier.ports);
  return {
    switches,
    totalSwitchUnits: switches.reduce((s, x) => s + x.quantity, 0),
    totalPorts: switches.reduce((s, x) => s + x.tier.ports * x.quantity, 0),
    requiredPortsWithSpare,
    totalCameraPoeWatts: round1(totalCameraPoeWatts),
    requiredPoeBudgetWatts,
    installedPoeBudgetWatts: switches.reduce((s, x) => s + x.tier.poeBudgetWatts * x.quantity, 0),
    switchPowerOverheadWatts: switches.reduce((s, x) => s + x.tier.powerOverheadWatts * x.quantity, 0),
  };
}

export function calculateEquipmentPlan(
  input: EquipmentWizardInput,
  config: EquipmentCalculatorConfig = DEFAULT_EQUIPMENT_CALCULATOR_CONFIG,
): EquipmentCalculationResult {
  const safeDays = Math.max(1, Math.round(Number(input.retentionDays) || 30));
  const codecFactor = config.codecBitrateMultipliers[input.codec] ?? 1.0;
  const motionFactor = config.recordingModeMultipliers[input.recordingMode] ?? 1.0;
  const overheadFactor = 1 + (config.storageOverheadPercent ?? 15) / 100;

  let upperFloorIndex = 0;
  const floorBreakdowns: FloorCalculationBreakdown[] = input.floors.map((floor) => {
    const cameras = computeFloorCameras(floor, config);
    const totalCameras = cameras.reduce((s, c) => s + c.quantity, 0);
    const totalBitrateMbps = round1(
      cameras.reduce((s, c) => s + c.bitrateMbpsEach * c.quantity, 0),
    );
    const totalPoeWatts = round1(cameras.reduce((s, c) => s + c.poeWattsEach * c.quantity, 0));

    const avgRun = config.cableAvgRunMetersPerCamera[floor.levelKind] ?? 25;
    let riser = 0;
    if (floor.levelKind === "upper") {
      upperFloorIndex += 1;
      riser = upperFloorIndex * config.cableVerticalRiserMetersPerFloor;
    } else if (floor.levelKind === "basement") {
      riser = config.cableVerticalRiserMetersPerFloor;
    }
    const estimatedCableMeters = Math.ceil(totalCameras * (avgRun + riser) * config.cableSlackFactor);

    return {
      floorId: floor.id,
      levelKind: floor.levelKind,
      nameFa: floor.nameFa,
      nameEn: floor.nameEn,
      areaM2: floor.areaM2,
      unitCount: floor.unitCount,
      usage: floor.usage,
      cameras,
      totalCameras,
      totalBitrateMbps,
      totalPoeWatts,
      estimatedCableMeters,
    };
  });

  // Aggregate cameras across all floors
  const camMap = new Map<CameraStencilId, number>();
  for (const fb of floorBreakdowns) {
    for (const line of fb.cameras) {
      camMap.set(line.stencilId, (camMap.get(line.stencilId) ?? 0) + line.quantity);
    }
  }
  const cameraTotals = Array.from(camMap.entries()).map(([stencilId, quantity]) => {
    const spec = config.cameras[stencilId];
    return {
      stencilId,
      nameFa: spec.nameFa,
      nameEn: spec.nameEn,
      specText: spec.specText,
      quantity,
      totalBitrateMbps: round1(spec.bitrateMbpsH265 * quantity),
      totalPoeWatts: round1(spec.poeWatts * quantity),
    };
  });

  const totalCameras = cameraTotals.reduce((s, c) => s + c.quantity, 0);
  const baseTotalBitrateMbps = cameraTotals.reduce((s, c) => s + c.totalBitrateMbps, 0);
  const totalCameraPoeWatts = cameraTotals.reduce((s, c) => s + c.totalPoeWatts, 0);

  // Exact HDD formula:
  // Capacity(GB) = Bitrate(Mbps) * 3600 * 24 * days / 8 / 1000 * (1 + overhead) * codecFactor * motionFactor
  const effectiveTotalBitrateMbps = round2(baseTotalBitrateMbps * codecFactor);
  const rawCapacityGb = round2(
    ((effectiveTotalBitrateMbps * 3600 * 24 * safeDays) / 8 / 1000) * motionFactor,
  );
  const requiredCapacityGb = round2(rawCapacityGb * overheadFactor);
  const requiredCapacityTb = round2(requiredCapacityGb / 1000);

  const nvr = selectNvrPlan(
    totalCameras,
    effectiveTotalBitrateMbps,
    requiredCapacityTb,
    input.raidMode,
    config,
  );

  const hddPick = selectHddPlan(requiredCapacityTb, nvr, input.raidMode, config);
  const installedUsableTb = hddPick.usableDrivesNeeded * hddPick.driveSizeTb;
  const installedRawTb = hddPick.totalDrives * hddPick.driveSizeTb;

  const storage: StoragePlanResult = {
    retentionDays: safeDays,
    recordingMode: input.recordingMode,
    codec: input.codec,
    raidMode: input.raidMode,
    overheadPercent: config.storageOverheadPercent,
    codecFactor,
    motionFactor,
    effectiveTotalBitrateMbps,
    rawCapacityGb,
    requiredCapacityGb,
    requiredCapacityTb,
    recommendedDriveSizeTb: hddPick.driveSizeTb,
    usableDrivesNeeded: hddPick.usableDrivesNeeded,
    parityDrivesNeeded: hddPick.parityDrivesNeeded,
    totalDrivesRecommended: hddPick.totalDrives,
    installedUsableTb,
    installedRawTb,
    availableBays: nvr.totalBays,
    fitsInNvrBays: hddPick.fitsInBays,
    formulaNoteFa: `${effectiveTotalBitrateMbps} Mbps × ۸۶۴۰۰ × ${safeDays} روز ÷ ۸۰۰۰ × ضریب ضبط (${motionFactor}) × ضریب سربار (${overheadFactor.toFixed(2)}) = ${requiredCapacityGb.toLocaleString("fa-IR")} GB (${requiredCapacityTb} TB)`,
    formulaNoteEn: `${effectiveTotalBitrateMbps} Mbps × 86400 × ${safeDays} days / 8000 × motion(${motionFactor}) × overhead(${overheadFactor.toFixed(2)}) = ${requiredCapacityGb.toLocaleString()} GB (${requiredCapacityTb} TB)`,
  };

  const poe = selectPoeSwitches(totalCameras, totalCameraPoeWatts, config);

  const cat6Meters = floorBreakdowns.reduce((s, f) => s + f.estimatedCableMeters, 0);
  const cat6Boxes = Math.max(1, Math.ceil(cat6Meters / config.cableBoxLengthMeters));

  const patchPanels = Math.max(1, Math.ceil(totalCameras / 24));
  const nvrRackU = nvr.totalUnits * 2;
  const switchRackU = poe.switches.reduce((s, x) => s + x.tier.rackU * x.quantity, 0);
  const rackUsedU = nvrRackU + switchRackU + patchPanels + 2; // +1U shelf +1U power strip/cable mgmt
  const rackSizes = [6, 9, 12, 15, 18, 22, 27, 42];
  const rackU = rackSizes.find((u) => u >= rackUsedU + 2) ?? 42;

  const totalSystemWatts = Math.ceil(
    nvr.totalPowerWatts + totalCameraPoeWatts + poe.switchPowerOverheadWatts + hddPick.totalDrives * 9,
  );
  const rawUpsVa = (totalSystemWatts * config.upsSafetyMargin) / config.upsPowerFactor;
  const upsSizes = [650, 1000, 1500, 2000, 3000, 5000, 6000, 10000];
  const upsVa = upsSizes.find((va) => va >= rawUpsVa) ?? Math.ceil(rawUpsVa / 1000) * 1000;

  const accessories: AccessoriesPlanResult = {
    cat6Meters,
    cat6Boxes,
    rackU,
    rackUsedU,
    patchPanels,
    upsVa,
    upsBackupMinutes: config.upsBackupMinutes,
    totalSystemWatts,
    wallBrackets: totalCameras,
    junctionBoxes: totalCameras,
  };

  // Build unified BOM rows
  const bomRows: EquipmentBomRow[] = [];
  let rowNo = 1;
  for (const cam of cameraTotals) {
    bomRows.push({
      rowNo: rowNo++,
      categoryFa: "دوربین‌ها",
      categoryEn: "Cameras",
      nameFa: cam.nameFa,
      nameEn: cam.nameEn,
      modelSpec: cam.specText,
      quantity: cam.quantity,
      unitFa: "عدد",
      unitEn: "pcs",
      noteFa: `مصرف کل ${cam.totalPoeWatts}W | بیت‌ریت ${cam.totalBitrateMbps} Mbps`,
      noteEn: `Total ${cam.totalPoeWatts}W PoE | ${cam.totalBitrateMbps} Mbps`,
    });
  }

  for (const n of nvr.items) {
    bomRows.push({
      rowNo: rowNo++,
      categoryFa: "ضبط و ذخیره‌سازی",
      categoryEn: "Recording & Storage",
      nameFa: n.nameFa,
      nameEn: n.nameEn,
      modelSpec: `${n.channels}CH, ${n.bays}-Bay SATA`,
      quantity: n.quantity,
      unitFa: "دستگاه",
      unitEn: "unit",
      noteFa: nvr.reasonFa,
      noteEn: nvr.reasonEn,
    });
  }

  bomRows.push({
    rowNo: rowNo++,
    categoryFa: "ضبط و ذخیره‌سازی",
    categoryEn: "Recording & Storage",
    nameFa: `هارد دیسک نظارتی ${storage.recommendedDriveSizeTb} ترابایت`,
    nameEn: `${storage.recommendedDriveSizeTb}TB Surveillance HDD`,
    modelSpec: `WD Purple / SkyHawk ${storage.recommendedDriveSizeTb}TB (${storage.raidMode.toUpperCase()})`,
    quantity: storage.totalDrivesRecommended,
    unitFa: "عدد",
    unitEn: "pcs",
    noteFa: `ظرفیت قابل استفاده ${storage.installedUsableTb}TB برای ${storage.retentionDays} روز (نیاز: ${storage.requiredCapacityTb}TB)`,
    noteEn: `${storage.installedUsableTb}TB usable for ${storage.retentionDays}d (required: ${storage.requiredCapacityTb}TB)`,
  });

  for (const sw of poe.switches) {
    bomRows.push({
      rowNo: rowNo++,
      categoryFa: "شبکه و تغذیه",
      categoryEn: "Network & Power",
      nameFa: sw.tier.nameFa,
      nameEn: sw.tier.nameEn,
      modelSpec: `${sw.tier.ports}× PoE+ Gigabit, ${sw.tier.poeBudgetWatts}W Budget`,
      quantity: sw.quantity,
      unitFa: "دستگاه",
      unitEn: "unit",
      noteFa: `پشتیبانی از ${totalCameras} دوربین + ${config.poeSparePortPercent}٪ پورت رزرو`,
      noteEn: `Covers ${totalCameras} cameras + ${config.poeSparePortPercent}% spare ports`,
    });
  }

  bomRows.push({
    rowNo: rowNo++,
    categoryFa: "کابل‌کشی و تجهیزات جانبی",
    categoryEn: "Cabling & Accessories",
    nameFa: "کابل شبکه Cat6 تمام‌مس (حلقه ۳۰۵ متری)",
    nameEn: "Cat6 Pure Copper UTP Cable (305m Box)",
    modelSpec: `Cat6 23AWG — تخمین کل ${cat6Meters} متر`,
    quantity: cat6Boxes,
    unitFa: "حلقه",
    unitEn: "box",
    noteFa: `شامل ${Math.round((config.cableSlackFactor - 1) * 100)}٪ ضریب افت و مسیرکشی`,
    noteEn: `Includes ${Math.round((config.cableSlackFactor - 1) * 100)}% routing slack`,
  });

  bomRows.push({
    rowNo: rowNo++,
    categoryFa: "کابل‌کشی و تجهیزات جانبی",
    categoryEn: "Cabling & Accessories",
    nameFa: `رک شبکه ${rackU} یونیت (به همراه پچ‌پنل و پاور ماژول)`,
    nameEn: `${rackU}U Network Rack (with Patch Panel & PDU)`,
    modelSpec: `${rackU}U (${rackUsedU}U اشغال‌شده + فضای رزرو)`,
    quantity: 1,
    unitFa: "دستگاه",
    unitEn: "unit",
    noteFa: `شامل ${patchPanels} عدد پچ‌پنل ۲۴ پورت`,
    noteEn: `Includes ${patchPanels}× 24-port patch panel(s)`,
  });

  bomRows.push({
    rowNo: rowNo++,
    categoryFa: "شبکه و تغذیه",
    categoryEn: "Network & Power",
    nameFa: `منبع تغذیه اضطراری UPS ${upsVa}VA`,
    nameEn: `UPS ${upsVa}VA Line-Interactive`,
    modelSpec: `${upsVa}VA / بار کل سیستم ${totalSystemWatts}W (~${config.upsBackupMinutes} دقیقه بک‌آپ)`,
    quantity: 1,
    unitFa: "دستگاه",
    unitEn: "unit",
    noteFa: "محافظت NVR و سوئیچ‌های PoE در برابر قطعی برق",
    noteEn: "Protects NVR and PoE switches during outages",
  });

  bomRows.push({
    rowNo: rowNo++,
    categoryFa: "کابل‌کشی و تجهیزات جانبی",
    categoryEn: "Cabling & Accessories",
    nameFa: "براکت / پایه نصب دوربین",
    nameEn: "Camera Mounting Bracket",
    modelSpec: "پایه دیواری/سقفی متناسب با دوربین‌های دام و بولت",
    quantity: accessories.wallBrackets,
    unitFa: "عدد",
    unitEn: "pcs",
    noteFa: "۱ عدد به ازای هر دوربین",
    noteEn: "1 per camera",
  });

  bomRows.push({
    rowNo: rowNo++,
    categoryFa: "کابل‌کشی و تجهیزات جانبی",
    categoryEn: "Cabling & Accessories",
    nameFa: "جانکشن باکس ضدآب (باکس تقسیم)",
    nameEn: "Waterproof Junction Box",
    modelSpec: "IP66 مناسب محافظت اتصالات RJ45 و برق",
    quantity: accessories.junctionBoxes,
    unitFa: "عدد",
    unitEn: "pcs",
    noteFa: "۱ عدد به ازای هر دوربین",
    noteEn: "1 per camera",
  });

  return {
    input: {
      ...input,
      retentionDays: safeDays,
    },
    totalCameras,
    cameraTotals,
    floors: floorBreakdowns,
    nvr,
    storage,
    poe,
    accessories,
    bomRows,
  };
}
