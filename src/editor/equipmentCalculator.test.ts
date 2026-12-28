import { describe, expect, it } from "vitest";
import {
  cloneEquipmentCalculatorConfig,
  DEFAULT_EQUIPMENT_CALCULATOR_CONFIG,
} from "../data/equipmentCalculatorConfig";
import {
  calculateEquipmentPlan,
  createDefaultWizardInput,
  EquipmentWizardInput,
} from "./equipmentCalculator";

describe("Equipment Calculator Engine (Milestone 4)", () => {
  it("calculates exact HDD storage formula with 15% overhead and motion reduction", () => {
    const input: EquipmentWizardInput = {
      projectName: "Formula Test",
      floors: [
        {
          id: "f1",
          levelKind: "upper",
          nameFa: "طبقه ۱",
          nameEn: "Floor 1",
          areaM2: 150, // residential: ceil(150/75) = 2x cam_dome_5mp (4.0 Mbps each => 8.0 Mbps total)
          usage: "residential",
        },
      ],
      retentionDays: 30,
      recordingMode: "continuous",
      codec: "H.265",
      raidMode: "none",
    };

    const resContinuous = calculateEquipmentPlan(input, DEFAULT_EQUIPMENT_CALCULATOR_CONFIG);
    // 2 cameras * 4.0 Mbps = 8.0 Mbps
    // Raw GB = 8.0 * 3600 * 24 * 30 / 8 / 1000 = 2592 GB
    // With 15% overhead = 2592 * 1.15 = 2980.8 GB => 2.98 TB
    expect(resContinuous.totalCameras).toBe(2);
    expect(resContinuous.storage.effectiveTotalBitrateMbps).toBe(8);
    expect(resContinuous.storage.rawCapacityGb).toBe(2592);
    expect(resContinuous.storage.requiredCapacityGb).toBe(2980.8);
    expect(resContinuous.storage.requiredCapacityTb).toBe(2.98);
    expect(resContinuous.storage.recommendedDriveSizeTb).toBe(4);
    expect(resContinuous.storage.totalDrivesRecommended).toBe(1);

    // Motion recording (0.45 factor) should reduce capacity proportionally
    const resMotion = calculateEquipmentPlan(
      { ...input, recordingMode: "motion" },
      DEFAULT_EQUIPMENT_CALCULATOR_CONFIG,
    );
    expect(resMotion.storage.rawCapacityGb).toBeCloseTo(2592 * 0.45, 2);
    expect(resMotion.storage.requiredCapacityGb).toBeCloseTo(2980.8 * 0.45, 2);
  });

  it("defaults to 1 NVR for the building (32CH or 64CH) and only adds more when exceeded", () => {
    const defaultRes = calculateEquipmentPlan(createDefaultWizardInput());
    expect(defaultRes.nvr.totalUnits).toBe(1);
    expect(defaultRes.nvr.items[0].nvrId).toBe("nvr_32ch");

    // 40 cameras => 1x 64CH NVR (not 2x 32CH)
    const mediumInput: EquipmentWizardInput = {
      projectName: "Medium Tower",
      floors: Array.from({ length: 10 }, (_, idx) => ({
        id: `f-${idx}`,
        levelKind: "upper" as const,
        nameFa: `طبقه ${idx + 1}`,
        nameEn: `Floor ${idx + 1}`,
        areaM2: 300, // 4 cameras per floor => 40 cameras total
        usage: "residential" as const,
      })),
      retentionDays: 30,
      recordingMode: "continuous",
      codec: "H.265",
      raidMode: "none",
    };
    const medRes = calculateEquipmentPlan(mediumInput);
    expect(medRes.totalCameras).toBe(40);
    expect(medRes.nvr.totalUnits).toBe(1);
    expect(medRes.nvr.items[0].nvrId).toBe("nvr_64ch");

    // 80 cameras => must recommend >1 NVR (1x 64CH + 1x 32CH = 96CH) with explanation
    const largeInput: EquipmentWizardInput = {
      ...mediumInput,
      floors: Array.from({ length: 20 }, (_, idx) => ({
        id: `f-${idx}`,
        levelKind: "upper" as const,
        nameFa: `طبقه ${idx + 1}`,
        nameEn: `Floor ${idx + 1}`,
        areaM2: 300,
        usage: "residential" as const,
      })),
    };
    const largeRes = calculateEquipmentPlan(largeInput);
    expect(largeRes.totalCameras).toBe(80);
    expect(largeRes.nvr.totalUnits).toBe(2);
    expect(largeRes.nvr.totalChannels).toBe(96);
    expect(largeRes.nvr.reasonFa.length).toBeGreaterThan(20);
  });

  it("selects Motorized Bullet for large exteriors/parking and respects RAID5 parity bays", () => {
    const input: EquipmentWizardInput = {
      projectName: "Industrial Yard",
      floors: [
        {
          id: "yard",
          levelKind: "exterior",
          nameFa: "محوطه اصلی",
          nameEn: "Main Yard",
          areaM2: 600,
          usage: "exterior",
        },
        {
          id: "park",
          levelKind: "basement",
          nameFa: "پارکینگ",
          nameEn: "Parking",
          areaM2: 350,
          usage: "parking",
        },
      ],
      retentionDays: 60,
      recordingMode: "continuous",
      codec: "H.265",
      raidMode: "raid5",
    };

    const res = calculateEquipmentPlan(input);
    const hasMotorized = res.cameraTotals.some(
      (c) => c.stencilId === "cam_bullet_8mp_motorized" || c.stencilId === "cam_bullet_5mp_motorized",
    );
    expect(hasMotorized).toBe(true);
    expect(res.storage.parityDrivesNeeded).toBeGreaterThanOrEqual(1);
    expect(res.storage.totalDrivesRecommended).toBe(
      res.storage.usableDrivesNeeded + res.storage.parityDrivesNeeded,
    );
    expect(res.accessories.wallBrackets).toBe(res.totalCameras);
    expect(res.accessories.junctionBoxes).toBe(res.totalCameras);
  });

  it("reflects editable data-driven config overrides immediately", () => {
    const customCfg = cloneEquipmentCalculatorConfig();
    customCfg.storageOverheadPercent = 30;
    customCfg.cameras.cam_dome_5mp.bitrateMbpsH265 = 5.0;

    const input: EquipmentWizardInput = {
      projectName: "Config Override Test",
      floors: [
        {
          id: "f1",
          levelKind: "upper",
          nameFa: "طبقه ۱",
          nameEn: "Floor 1",
          areaM2: 150,
          usage: "residential",
        },
      ],
      retentionDays: 15,
      recordingMode: "continuous",
      codec: "H.265",
      raidMode: "none",
    };

    const baseRes = calculateEquipmentPlan(input, DEFAULT_EQUIPMENT_CALCULATOR_CONFIG);
    const customRes = calculateEquipmentPlan(input, customCfg);
    expect(customRes.storage.requiredCapacityGb).toBeGreaterThan(baseRes.storage.requiredCapacityGb);
    expect(customRes.storage.overheadPercent).toBe(30);
  });
});
