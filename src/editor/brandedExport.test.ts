import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildBrandedExcelBuffer, buildBrandedPdfHtml } from "./brandedExport";
import { calculateEquipmentPlan, createDefaultWizardInput } from "./equipmentCalculator";

describe("Branded Nodera Excel & PDF Export (Milestone 5)", () => {
  it("generates a valid RTL .xlsx workbook with all 4 required Persian sheets and BOM rows", async () => {
    const result = calculateEquipmentPlan(createDefaultWizardInput());
    const buffer = await buildBrandedExcelBuffer(result, "fa");
    expect(buffer.byteLength).toBeGreaterThan(2000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    const sheetNames = wb.worksheets.map((ws) => ws.name);
    expect(sheetNames).toEqual([
      "خلاصه",
      "تجهیزات",
      "تفکیک طبقه‌ها",
      "محاسبات ذخیره‌سازی",
    ]);

    for (const ws of wb.worksheets) {
      expect(ws.views[0]?.rightToLeft).toBe(true);
    }

    const equipSheet = wb.getWorksheet("تجهیزات");
    expect(equipSheet).toBeDefined();
    // 2 banner rows + 1 blank + 1 header + BOM rows
    expect(equipSheet!.rowCount).toBe(4 + result.bomRows.length);
  });

  it("generates branded PDF HTML with Nodera cover, Vazirmatn/Exo 2 fonts, tables, and optional floor maps", () => {
    const result = calculateEquipmentPlan(createDefaultWizardInput());
    const html = buildBrandedPdfHtml(result, "fa", {
      logoSrc: "data:image/png;base64,AAA",
      placedMaps: [
        {
          floorName: "طبقه همکف",
          imageDataUrl: "data:image/png;base64,BBB",
          summary: "پوشش ۹۶٪ — ۴ دوربین",
        },
      ],
    });

    expect(html).toContain('dir="rtl"');
    expect(html).toContain("Nodera");
    expect(html).toContain("Vazirmatn");
    expect(html).toContain("Exo 2");
    expect(html).toContain("data:image/png;base64,AAA");
    expect(html).toContain("data:image/png;base64,BBB");
    expect(html).toContain("طبقه همکف");
  });
});
