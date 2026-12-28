import ExcelJS from "exceljs";
import noderaLogoUrl from "../assets/nodera-logo.png";
import type { EquipmentCalculationResult } from "./equipmentCalculator";

export interface PlacedFloorMapImage {
  floorName: string;
  imageDataUrl: string;
  summary?: string;
}

const BRAND_NAVY = "FF0F172A";
const BRAND_BLUE = "FF168BFF";
const BRAND_CYAN = "FF06B6D4";
const BRAND_PURPLE = "FF8B5CF6";
const ZEBRA_FILL = "FFF1F5F9";
const BORDER_GRAY = "FFCBD5E1";

function formatReportDate(lang: "en" | "fa"): string {
  const now = new Date();
  try {
    return lang === "fa"
      ? new Intl.DateTimeFormat("fa-IR", {
          year: "numeric",
          month: "long",
          day: "numeric",
        }).format(now)
      : new Intl.DateTimeFormat("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
        }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function styleHeaderRow(row: ExcelJS.Row, fillArgb: string) {
  row.height = 28;
  row.eachCell((cell) => {
    cell.font = {
      name: "Vazirmatn",
      size: 11,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: fillArgb },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: "center",
      wrapText: true,
    };
    cell.border = {
      top: { style: "thin", color: { argb: BORDER_GRAY } },
      bottom: { style: "medium", color: { argb: BRAND_CYAN } },
      left: { style: "thin", color: { argb: BORDER_GRAY } },
      right: { style: "thin", color: { argb: BORDER_GRAY } },
    };
  });
}

function styleDataRow(row: ExcelJS.Row, isZebra: boolean, isFa: boolean) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = {
      name: "Vazirmatn",
      size: 10,
      color: { argb: "FF0F172A" },
    };
    if (isZebra) {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: ZEBRA_FILL },
      };
    }
    cell.alignment = {
      vertical: "middle",
      horizontal: isFa ? "right" : "left",
      wrapText: true,
    };
    cell.border = {
      top: { style: "thin", color: { argb: BORDER_GRAY } },
      bottom: { style: "thin", color: { argb: BORDER_GRAY } },
      left: { style: "thin", color: { argb: BORDER_GRAY } },
      right: { style: "thin", color: { argb: BORDER_GRAY } },
    };
  });
}

function addBrandBanner(
  sheet: ExcelJS.Worksheet,
  colCount: number,
  title: string,
  subtitle: string,
  isFa: boolean,
) {
  sheet.mergeCells(1, 1, 1, colCount);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = `Nodera — ${title}`;
  titleCell.font = {
    name: "Vazirmatn",
    size: 15,
    bold: true,
    color: { argb: "FFFFFFFF" },
  };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: BRAND_NAVY },
  };
  titleCell.alignment = {
    vertical: "middle",
    horizontal: isFa ? "right" : "left",
    indent: 1,
  };
  sheet.getRow(1).height = 34;

  sheet.mergeCells(2, 1, 2, colCount);
  const subCell = sheet.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = {
    name: "Vazirmatn",
    size: 10,
    color: { argb: "FFFFFFFF" },
  };
  subCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: BRAND_PURPLE },
  };
  subCell.alignment = {
    vertical: "middle",
    horizontal: isFa ? "right" : "left",
    indent: 1,
  };
  sheet.getRow(2).height = 22;
  sheet.addRow([]);
}

/**
 * Generates a real branded `.xlsx` ArrayBuffer using ExcelJS with 4 sheets:
 * Summary, Equipment, Per-Floor Breakdown, and Storage Calculations.
 */
export async function buildBrandedExcelBuffer(
  result: EquipmentCalculationResult,
  lang: "en" | "fa" = "fa",
): Promise<ArrayBuffer> {
  const isFa = lang === "fa";
  const dateStr = formatReportDate(lang);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Nodera";
  wb.created = new Date();

  const subtitle = isFa
    ? `پروژه: ${result.input.projectName}  |  تاریخ گزارش: ${dateStr}  |  طراحی هوشمند نظارت تصویری Nodera`
    : `Project: ${result.input.projectName}  |  Date: ${dateStr}  |  Nodera Intelligent CCTV Design`;

  // =========================================================================
  // Sheet 1: Summary (خلاصه)
  // =========================================================================
  const summarySheet = wb.addWorksheet(isFa ? "خلاصه" : "Summary", {
    views: [{ rightToLeft: isFa }],
  });
  summarySheet.columns = [
    { width: 32 },
    { width: 28 },
    { width: 48 },
  ];
  addBrandBanner(
    summarySheet,
    3,
    isFa ? "خلاصه مدیریتی لیست تجهیزات" : "Executive Equipment Summary",
    subtitle,
    isFa,
  );
  const sHdr = summarySheet.addRow(
    isFa ? ["شاخص", "مقدار", "توضیح"] : ["Metric", "Value", "Note"],
  );
  styleHeaderRow(sHdr, BRAND_BLUE);

  const summaryRows: Array<[string, string | number, string]> = isFa
    ? [
        ["نام پروژه", result.input.projectName, `تاریخ: ${dateStr}`],
        ["مجموع دوربین‌ها", `${result.totalCameras} عدد`, `${result.floors.length} طبقه / بخش`],
        [
          "دستگاه ضبط NVR",
          result.nvr.items.map((n) => `${n.quantity}× ${n.channels} کانال`).join(" + "),
          result.nvr.reasonFa,
        ],
        [
          "فضای ذخیره‌سازی موردنیاز",
          `${result.storage.requiredCapacityTb} TB (${result.storage.requiredCapacityGb} GB)`,
          `برای ${result.storage.retentionDays} روز با کدک ${result.storage.codec}`,
        ],
        [
          "هارد پیشنهادی",
          `${result.storage.totalDrivesRecommended} عدد × ${result.storage.recommendedDriveSizeTb}TB`,
          `ظرفیت قابل استفاده ${result.storage.installedUsableTb}TB (${result.storage.raidMode.toUpperCase()})`,
        ],
        [
          "سوئیچ PoE",
          `${result.poe.totalSwitchUnits} دستگاه (${result.poe.totalPorts} پورت)`,
          `مصرف کل دوربین‌ها ${result.poe.totalCameraPoeWatts}W / بودجه ${result.poe.installedPoeBudgetWatts}W`,
        ],
        [
          "کابل شبکه Cat6",
          `${result.accessories.cat6Meters} متر (${result.accessories.cat6Boxes} حلقه ۳۰۵ متری)`,
          "شامل ضریب مسیرکشی و افت کابل",
        ],
        [
          "رک شبکه و UPS",
          `رک ${result.accessories.rackU}U | UPS ${result.accessories.upsVa}VA`,
          `بار کل سیستم ${result.accessories.totalSystemWatts}W (~${result.accessories.upsBackupMinutes} دقیقه بک‌آپ)`,
        ],
      ]
    : [
        ["Project Name", result.input.projectName, `Date: ${dateStr}`],
        ["Total Cameras", `${result.totalCameras} pcs`, `${result.floors.length} floor(s)/zone(s)`],
        [
          "NVR Units",
          result.nvr.items.map((n) => `${n.quantity}× ${n.channels}CH`).join(" + "),
          result.nvr.reasonEn,
        ],
        [
          "Required Storage",
          `${result.storage.requiredCapacityTb} TB (${result.storage.requiredCapacityGb} GB)`,
          `For ${result.storage.retentionDays} days (${result.storage.codec})`,
        ],
        [
          "Recommended HDDs",
          `${result.storage.totalDrivesRecommended}× ${result.storage.recommendedDriveSizeTb}TB`,
          `${result.storage.installedUsableTb}TB usable (${result.storage.raidMode.toUpperCase()})`,
        ],
        [
          "PoE Switches",
          `${result.poe.totalSwitchUnits} unit(s) (${result.poe.totalPorts} ports)`,
          `Cameras ${result.poe.totalCameraPoeWatts}W / Budget ${result.poe.installedPoeBudgetWatts}W`,
        ],
        [
          "Cat6 Cabling",
          `${result.accessories.cat6Meters} m (${result.accessories.cat6Boxes}× 305m boxes)`,
          "Includes routing slack factor",
        ],
        [
          "Network Rack & UPS",
          `${result.accessories.rackU}U Rack | ${result.accessories.upsVa}VA UPS`,
          `Total load ${result.accessories.totalSystemWatts}W (~${result.accessories.upsBackupMinutes} min backup)`,
        ],
      ];

  summaryRows.forEach((vals, idx) => {
    const r = summarySheet.addRow(vals);
    styleDataRow(r, idx % 2 === 1, isFa);
  });

  // =========================================================================
  // Sheet 2: Equipment (تجهیزات) — exact requested columns:
  // ردیف، نام، مدل/مشخصات، تعداد، توضیح
  // =========================================================================
  const equipSheet = wb.addWorksheet(isFa ? "تجهیزات" : "Equipment", {
    views: [{ rightToLeft: isFa }],
  });
  equipSheet.columns = [
    { width: 9 },
    { width: 34 },
    { width: 42 },
    { width: 15 },
    { width: 44 },
  ];
  addBrandBanner(
    equipSheet,
    5,
    isFa ? "لیست کامل تجهیزات (BOM)" : "Complete Equipment List (BOM)",
    subtitle,
    isFa,
  );
  const eHdr = equipSheet.addRow(
    isFa
      ? ["ردیف", "نام", "مدل / مشخصات", "تعداد", "توضیح"]
      : ["#", "Name", "Model / Spec", "Qty", "Note"],
  );
  styleHeaderRow(eHdr, BRAND_BLUE);

  result.bomRows.forEach((row, idx) => {
    const r = equipSheet.addRow([
      row.rowNo,
      isFa ? row.nameFa : row.nameEn,
      row.modelSpec,
      `${row.quantity} ${isFa ? row.unitFa : row.unitEn}`,
      isFa ? row.noteFa : row.noteEn,
    ]);
    styleDataRow(r, idx % 2 === 1, isFa);
    r.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
    r.getCell(4).alignment = { vertical: "middle", horizontal: "center" };
  });

  // =========================================================================
  // Sheet 3: Per-Floor Breakdown (تفکیک طبقه‌ها)
  // =========================================================================
  const floorSheet = wb.addWorksheet(isFa ? "تفکیک طبقه‌ها" : "Per-Floor Breakdown", {
    views: [{ rightToLeft: isFa }],
  });
  floorSheet.columns = [
    { width: 22 },
    { width: 14 },
    { width: 32 },
    { width: 12 },
    { width: 14 },
    { width: 48 },
  ];
  addBrandBanner(
    floorSheet,
    6,
    isFa ? "تفکیک دوربین‌ها بر اساس هر طبقه" : "Per-Floor Camera Breakdown",
    subtitle,
    isFa,
  );
  const fHdr = floorSheet.addRow(
    isFa
      ? ["طبقه / بخش", "متراژ (مترمربع)", "مدل دوربین", "تعداد", "توان PoE (W)", "دلیل انتخاب AI"]
      : ["Floor / Zone", "Area (m²)", "Camera Model", "Qty", "PoE (W)", "AI Selection Rationale"],
  );
  styleHeaderRow(fHdr, BRAND_CYAN);

  let floorRowIdx = 0;
  for (const fl of result.floors) {
    for (const cam of fl.cameras) {
      const r = floorSheet.addRow([
        isFa ? fl.nameFa : fl.nameEn,
        fl.areaM2,
        isFa ? cam.nameFa : cam.nameEn,
        cam.quantity,
        cam.poeWattsEach * cam.quantity,
        isFa ? cam.reasonFa : cam.reasonEn,
      ]);
      styleDataRow(r, floorRowIdx % 2 === 1, isFa);
      r.getCell(2).alignment = { vertical: "middle", horizontal: "center" };
      r.getCell(4).alignment = { vertical: "middle", horizontal: "center" };
      r.getCell(5).alignment = { vertical: "middle", horizontal: "center" };
      floorRowIdx += 1;
    }
  }

  // =========================================================================
  // Sheet 4: Storage Calculations (محاسبات ذخیره‌سازی)
  // =========================================================================
  const storageSheet = wb.addWorksheet(isFa ? "محاسبات ذخیره‌سازی" : "Storage Calculations", {
    views: [{ rightToLeft: isFa }],
  });
  storageSheet.columns = [
    { width: 34 },
    { width: 28 },
    { width: 48 },
  ];
  addBrandBanner(
    storageSheet,
    3,
    isFa ? "جزئیات محاسبات ذخیره‌سازی و هارد" : "Storage & HDD Engineering Calculations",
    subtitle,
    isFa,
  );
  const stHdr = storageSheet.addRow(
    isFa ? ["پارامتر", "مقدار", "توضیح"] : ["Parameter", "Value", "Note"],
  );
  styleHeaderRow(stHdr, BRAND_PURPLE);

  const stRows: Array<[string, string | number, string]> = isFa
    ? [
        ["مجموع بیت‌ریت مؤثر", `${result.storage.effectiveTotalBitrateMbps} Mbps`, `کدک ${result.storage.codec} (ضریب ${result.storage.codecFactor})`],
        ["مدت نگهداری تصاویر", `${result.storage.retentionDays} روز`, "مدت زمان ذخیره روی هارد"],
        [
          "نوع ضبط و ضریب آن",
          result.storage.recordingMode === "continuous" ? "دائم (۲۴ ساعته)" : "بر اساس حرکت",
          `ضریب ضبط: ${result.storage.motionFactor}`,
        ],
        ["ضریب سربار اطمینان", `${result.storage.overheadPercent}٪`, "لحاظ‌شده برای نوسان بیت‌ریت و فایل‌سیستم"],
        ["حجم خام محاسبه‌شده", `${result.storage.rawCapacityGb} GB`, "پیش از اعمال ضریب سربار"],
        ["حجم نهایی موردنیاز", `${result.storage.requiredCapacityGb} GB (${result.storage.requiredCapacityTb} TB)`, result.storage.formulaNoteFa],
        ["مدل RAID انتخابی", result.storage.raidMode.toUpperCase(), `تعداد هارد محافظ: ${result.storage.parityDrivesNeeded}`],
        [
          "پیشنهاد هارد دیسک",
          `${result.storage.totalDrivesRecommended} × ${result.storage.recommendedDriveSizeTb}TB`,
          `ظرفیت قابل استفاده: ${result.storage.installedUsableTb}TB در ${result.storage.availableBays} اسلات Bay موجود`,
        ],
      ]
    : [
        ["Effective Total Bitrate", `${result.storage.effectiveTotalBitrateMbps} Mbps`, `Codec ${result.storage.codec} (factor ${result.storage.codecFactor})`],
        ["Retention Period", `${result.storage.retentionDays} days`, "Video retention on HDD"],
        [
          "Recording Mode",
          result.storage.recordingMode === "continuous" ? "Continuous (24/7)" : "Motion-Triggered",
          `Recording factor: ${result.storage.motionFactor}`,
        ],
        ["Safety Overhead", `${result.storage.overheadPercent}%`, "Covers bitrate spikes & filesystem overhead"],
        ["Raw Capacity", `${result.storage.rawCapacityGb} GB`, "Before overhead margin"],
        ["Final Required Capacity", `${result.storage.requiredCapacityGb} GB (${result.storage.requiredCapacityTb} TB)`, result.storage.formulaNoteEn],
        ["RAID Mode", result.storage.raidMode.toUpperCase(), `Parity drives: ${result.storage.parityDrivesNeeded}`],
        [
          "Recommended HDDs",
          `${result.storage.totalDrivesRecommended} × ${result.storage.recommendedDriveSizeTb}TB`,
          `Usable: ${result.storage.installedUsableTb}TB across ${result.storage.availableBays} available bays`,
        ],
      ];

  stRows.forEach((vals, idx) => {
    const r = storageSheet.addRow(vals);
    styleDataRow(r, idx % 2 === 1, isFa);
  });

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}

export async function downloadBrandedExcel(
  result: EquipmentCalculationResult,
  lang: "en" | "fa" = "fa",
): Promise<string> {
  const buffer = await buildBrandedExcelBuffer(result, lang);
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const safeName = (result.input.projectName || "Nodera-Equipment")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .trim();
  const filename = `Nodera-BOM-${safeName}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return filename;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates a print-ready branded A4 PDF HTML document featuring Nodera logo, tagline,
 * cyan/blue/purple brand palette, Vazirmatn + Exo 2 typography, executive summary,
 * BOM & per-floor tables, and optional placed floor-plan map images.
 */
export function buildBrandedPdfHtml(
  result: EquipmentCalculationResult,
  lang: "en" | "fa" = "fa",
  options?: {
    placedMaps?: PlacedFloorMapImage[];
    logoSrc?: string;
  },
): string {
  const isFa = lang === "fa";
  const dateStr = formatReportDate(lang);
  const logo = options?.logoSrc || noderaLogoUrl;
  const placedMaps = options?.placedMaps ?? [];

  const bomRowsHtml = result.bomRows
    .map(
      (r) => `
      <tr>
        <td class="num">${r.rowNo}</td>
        <td class="strong">${escapeHtml(isFa ? r.nameFa : r.nameEn)}</td>
        <td class="muted">${escapeHtml(r.modelSpec)}</td>
        <td class="num strong">${r.quantity} ${escapeHtml(isFa ? r.unitFa : r.unitEn)}</td>
        <td class="muted">${escapeHtml(isFa ? r.noteFa : r.noteEn)}</td>
      </tr>`,
    )
    .join("");

  const floorRowsHtml = result.floors
    .flatMap((fl) =>
      fl.cameras.map(
        (cam) => `
      <tr>
        <td class="strong">${escapeHtml(isFa ? fl.nameFa : fl.nameEn)}</td>
        <td class="num">${fl.areaM2} m²</td>
        <td>${escapeHtml(isFa ? cam.nameFa : cam.nameEn)}</td>
        <td class="num strong">${cam.quantity}</td>
        <td class="muted">${escapeHtml(isFa ? cam.reasonFa : cam.reasonEn)}</td>
      </tr>`,
      ),
    )
    .join("");

  const mapsHtml =
    placedMaps.length > 0
      ? placedMaps
          .map(
            (m) => `
      <section class="page-break map-section">
        <h2>🗺️ ${escapeHtml(isFa ? `نقشه‌ی جانمایی دوربین‌ها — ${m.floorName}` : `Camera Placement Map — ${m.floorName}`)}</h2>
        ${m.summary ? `<p class="map-summary">${escapeHtml(m.summary)}</p>` : ""}
        <div class="map-frame">
          <img src="${m.imageDataUrl}" alt="${escapeHtml(m.floorName)}" />
        </div>
      </section>`,
          )
          .join("")
      : "";

  return `<!DOCTYPE html>
<html lang="${isFa ? "fa" : "en"}" dir="${isFa ? "rtl" : "ltr"}">
<head>
  <meta charset="UTF-8" />
  <title>Nodera — ${escapeHtml(result.input.projectName)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: #0f172a;
      background: #ffffff;
      font-family: ${isFa ? '"Vazirmatn", "Exo 2", sans-serif' : '"Exo 2", "Vazirmatn", sans-serif'};
      font-size: 12px;
      line-height: 1.65;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .cover {
      border-radius: 14px;
      padding: 28px 30px;
      background: linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #083344 100%);
      color: #f8fafc;
      position: relative;
      overflow: hidden;
      margin-bottom: 22px;
    }
    .cover::after {
      content: "";
      position: absolute;
      inset-inline: 0;
      bottom: 0;
      height: 5px;
      background: linear-gradient(90deg, #06b6d4 0%, #168bff 50%, #8b5cf6 100%);
    }
    .brand-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 18px;
    }
    .brand-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-logo {
      width: 48px;
      height: 48px;
      border-radius: 12px;
      object-fit: contain;
      background: rgba(255,255,255,0.08);
      padding: 4px;
    }
    .brand-name {
      font-family: "Exo 2", sans-serif;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 0.4px;
      background: linear-gradient(90deg, #22d3ee, #60a5fa, #c084fc);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .tagline { font-size: 11px; color: #cbd5e1; }
    .date-pill {
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(255,255,255,0.1);
      font-size: 11px;
      color: #e2e8f0;
    }
    .cover h1 { margin: 0 0 6px; font-size: 20px; }
    .cover-sub { margin: 0; font-size: 12.5px; color: #cbd5e1; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 20px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-top: 3px solid #168bff;
      border-radius: 10px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    .kpi-card.cyan { border-top-color: #06b6d4; }
    .kpi-card.purple { border-top-color: #8b5cf6; }
    .kpi-label { font-size: 10.5px; color: #475569; margin-bottom: 3px; }
    .kpi-val { font-size: 15px; font-weight: 700; color: #0f172a; }
    h2 {
      font-size: 14.5px;
      margin: 18px 0 8px;
      padding-bottom: 5px;
      border-bottom: 2px solid #06b6d4;
      color: #0f172a;
    }
    .callout {
      padding: 11px 14px;
      border-radius: 10px;
      background: #f1f5f9;
      border-inline-start: 4px solid #8b5cf6;
      margin-bottom: 14px;
      font-size: 11.5px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 16px;
      font-size: 11px;
    }
    thead th {
      background: #0f172a;
      color: #ffffff;
      padding: 7px 8px;
      text-align: ${isFa ? "right" : "left"};
      font-weight: 600;
    }
    tbody td {
      padding: 7px 8px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    tbody tr:nth-child(even) { background: #f8fafc; }
    .num { text-align: center; white-space: nowrap; }
    .strong { font-weight: 700; }
    .muted { color: #475569; }
    .page-break { page-break-before: always; }
    .map-frame {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 8px;
      text-align: center;
    }
    .map-frame img { max-width: 100%; max-height: 215mm; object-fit: contain; }
    .footer {
      margin-top: 22px;
      padding-top: 8px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <header class="cover">
    <div class="brand-row">
      <div class="brand-left">
        <img class="brand-logo" src="${logo}" alt="Nodera" />
        <div>
          <div class="brand-name">Nodera</div>
          <div class="tagline">${isFa ? "طراحی هوشمند سیستم‌های نظارت تصویری و شبکه" : "Intelligent CCTV & Network Design Platform"}</div>
        </div>
      </div>
      <div class="date-pill">${escapeHtml(dateStr)}</div>
    </div>
    <h1>${escapeHtml(isFa ? `گزارش مهندسی و لیست تجهیزات — ${result.input.projectName}` : `Engineering Report & Equipment BOM — ${result.input.projectName}`)}</h1>
    <p class="cover-sub">${escapeHtml(
      isFa
        ? `شامل ${result.floors.length} طبقه/بخش · مجموع ${result.totalCameras} دوربین · نگهداری ${result.storage.retentionDays} روزه (${result.storage.codec})`
        : `${result.floors.length} floor(s)/zone(s) · ${result.totalCameras} total cameras · ${result.storage.retentionDays}-day retention (${result.storage.codec})`,
    )}</p>
  </header>

  <section class="kpi-grid">
    <div class="kpi-card cyan">
      <div class="kpi-label">${isFa ? "مجموع دوربین‌ها" : "Total Cameras"}</div>
      <div class="kpi-val">${result.totalCameras} ${isFa ? "عدد" : "pcs"}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">${isFa ? "دستگاه ضبط NVR" : "NVR Units"}</div>
      <div class="kpi-val">${escapeHtml(result.nvr.items.map((n) => `${n.quantity}× ${n.channels}CH`).join(" + "))}</div>
    </div>
    <div class="kpi-card purple">
      <div class="kpi-label">${isFa ? "هارد پیشنهادی" : "Recommended HDD"}</div>
      <div class="kpi-val">${result.storage.totalDrivesRecommended}× ${result.storage.recommendedDriveSizeTb}TB</div>
    </div>
    <div class="kpi-card cyan">
      <div class="kpi-label">${isFa ? "سوئیچ PoE / کابل" : "PoE / Cat6"}</div>
      <div class="kpi-val">${result.poe.totalCameraPoeWatts}W · ${result.accessories.cat6Meters}m</div>
    </div>
  </section>

  <section class="callout">
    <div><strong>${isFa ? "خلاصه مدیریتی NVR:" : "NVR Executive Note:"}</strong> ${escapeHtml(isFa ? result.nvr.reasonFa : result.nvr.reasonEn)}</div>
    <div style="margin-top:4px;"><strong>${isFa ? "فرمول محاسبه هارد:" : "Storage Calculation:"}</strong> ${escapeHtml(isFa ? result.storage.formulaNoteFa : result.storage.formulaNoteEn)}</div>
  </section>

  <h2>📋 ${isFa ? "لیست کامل تجهیزات (BOM)" : "Bill of Materials (BOM)"}</h2>
  <table>
    <thead>
      <tr>
        <th>${isFa ? "ردیف" : "#"}</th>
        <th>${isFa ? "نام تجهیز" : "Item"}</th>
        <th>${isFa ? "مدل / مشخصات" : "Model / Spec"}</th>
        <th>${isFa ? "تعداد" : "Qty"}</th>
        <th>${isFa ? "توضیح" : "Note"}</th>
      </tr>
    </thead>
    <tbody>${bomRowsHtml}</tbody>
  </table>

  <h2>🏢 ${isFa ? "تفکیک دوربین‌ها بر اساس طبقه" : "Per-Floor Camera Breakdown"}</h2>
  <table>
    <thead>
      <tr>
        <th>${isFa ? "طبقه / بخش" : "Floor / Zone"}</th>
        <th>${isFa ? "متراژ" : "Area"}</th>
        <th>${isFa ? "مدل دوربین" : "Camera Model"}</th>
        <th>${isFa ? "تعداد" : "Qty"}</th>
        <th>${isFa ? "دلیل انتخاب" : "Rationale"}</th>
      </tr>
    </thead>
    <tbody>${floorRowsHtml}</tbody>
  </table>

  ${mapsHtml}

  <footer class="footer">
    <span>Nodera — ${isFa ? "تولیدشده با موتور هوشمند طراحی CCTV" : "Generated by Nodera Smart CCTV Engine"}</span>
    <span>${escapeHtml(dateStr)}</span>
  </footer>
</body>
</html>`;
}

export function openBrandedPdfReport(
  result: EquipmentCalculationResult,
  lang: "en" | "fa" = "fa",
  options?: { placedMaps?: PlacedFloorMapImage[] },
): boolean {
  const html = buildBrandedPdfHtml(result, lang, options);
  const printWin = window.open("", "_blank", "width=960,height=780");
  if (printWin) {
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    window.setTimeout(() => {
      try {
        printWin.print();
      } catch {
        // User can also press Ctrl+P directly in the opened preview window.
      }
    }, 350);
    return true;
  }

  // Fallback if popup is blocked: download the branded print-ready HTML report
  const blob = new Blob([html], { type: "text/html;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Nodera-Report-${(result.input.projectName || "Project").replace(/[\\/:*?"<>|]+/g, "-")}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return false;
}
