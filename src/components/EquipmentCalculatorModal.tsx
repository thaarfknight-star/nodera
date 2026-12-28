import React, { useEffect, useMemo, useState } from "react";
import {
  BuildingUsageKind,
  EquipmentCalculatorConfig,
  FloorLevelKind,
  loadEquipmentCalculatorConfig,
  RaidMode,
  RecordingMode,
  resetEquipmentCalculatorConfig,
  saveEquipmentCalculatorConfig,
  VideoCodec,
} from "../data/equipmentCalculatorConfig";
import {
  calculateEquipmentPlan,
  createDefaultWizardInput,
  EquipmentCalculationResult,
  EquipmentWizardInput,
  FloorInputItem,
  loadWizardDraft,
  saveWizardDraft,
} from "../editor/equipmentCalculator";
import { downloadBrandedExcel, openBrandedPdfReport } from "../editor/brandedExport";

interface EquipmentCalculatorModalProps {
  lang: "en" | "fa";
  onClose: () => void;
  onProceedToFloorPlacement?: (result: EquipmentCalculationResult) => void;
}

type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;

const RETENTION_PRESETS = [7, 15, 30, 60, 90];

const USAGE_OPTIONS: Array<{
  kind: BuildingUsageKind;
  icon: string;
  fa: string;
  en: string;
  hintFa: string;
  hintEn: string;
}> = [
  {
    kind: "residential",
    icon: "🏠",
    fa: "مسکونی",
    en: "Residential",
    hintFa: "آپارتمان، راهرو، لابی و پاگرد",
    hintEn: "Apartments, hallways & lobby",
  },
  {
    kind: "office",
    icon: "🏢",
    fa: "اداری",
    en: "Office",
    hintFa: "دفاتر کار، پذیرش و اتاق جلسه",
    hintEn: "Offices, reception & meeting rooms",
  },
  {
    kind: "commercial",
    icon: "🛍️",
    fa: "تجاری",
    en: "Commercial",
    hintFa: "فروشگاه، صندوق و فضای پرتردد",
    hintEn: "Retail, checkout & high traffic",
  },
  {
    kind: "industrial",
    icon: "🏭",
    fa: "صنعتی / انبار",
    en: "Industrial",
    hintFa: "سوله، خط تولید و انبار بلند",
    hintEn: "Warehouse, factory & long aisles",
  },
  {
    kind: "parking",
    icon: "🚗",
    fa: "پارکینگ",
    en: "Parking",
    hintFa: "رمپ ورودی، ستون‌ها و مسیر خودرو",
    hintEn: "Ramps, drive lanes & bays",
  },
  {
    kind: "exterior",
    icon: "🌳",
    fa: "محوطه / حیاط",
    en: "Yard / Exterior",
    hintFa: "درب ورودی، حیاط و دیوار پیرامونی",
    hintEn: "Gates, courtyard & perimeter",
  },
];

export const EquipmentCalculatorModal: React.FC<EquipmentCalculatorModalProps> = ({
  lang,
  onClose,
  onProceedToFloorPlacement,
}) => {
  const isFa = lang === "fa";

  const [step, setStep] = useState<WizardStep>(1);
  const [viewMode, setViewMode] = useState<"wizard" | "result">("wizard");
  const [showConfigDrawer, setShowConfigDrawer] = useState(false);
  const [showHelpTooltip, setShowHelpTooltip] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [declinedPlacement, setDeclinedPlacement] = useState(false);

  const [input, setInput] = useState<EquipmentWizardInput>(() => loadWizardDraft());
  const [config, setConfig] = useState<EquipmentCalculatorConfig>(() =>
    loadEquipmentCalculatorConfig()
  );

  // Auto-save wizard draft on every change
  useEffect(() => {
    saveWizardDraft(input);
  }, [input]);

  const result = useMemo<EquipmentCalculationResult>(
    () => calculateEquipmentPlan(input, config),
    [input, config]
  );

  const stepMeta: Record<
    WizardStep,
    {
      titleFa: string;
      titleEn: string;
      questionFa: string;
      questionEn: string;
      helpFa: string;
      helpEn: string;
      aiNoteFa: string;
      aiNoteEn: string;
    }
  > = {
    1: {
      titleFa: "طبقات و بخش‌های ساختمان",
      titleEn: "Building Floors & Zones",
      questionFa: "ساختمان شما از چه طبقات و بخش‌هایی تشکیل شده است؟",
      questionEn: "Which floors and outdoor areas does your building have?",
      helpFa:
        "مثال: برای یک ساختمان ۴ طبقه با پارکینگ و حیاط، ۱ زیرزمین، ۱ همکف، ۳ طبقه بالا و ۱ محوطه اضافه کنید. با پیش‌فرض فعلی هم می‌توانید مستقیم «بعدی» بزنید.",
      helpEn:
        "Example: For a 4-story building with parking and yard, add 1 Basement, 1 Ground, 3 Upper Floors, and 1 Exterior yard. You can also keep the smart defaults and click Next.",
      aiNoteFa:
        "بر اساس تعداد طبقات و وجود زیرزمین یا حیاط، ساختار دوربین‌های داخلی/خارجی و طول کابل عمودی (رایزر) را تخمین می‌زنم.",
      aiNoteEn:
        "Using your floor structure, I plan indoor vs. outdoor camera zones and vertical cable risers.",
    },
    2: {
      titleFa: "متراژ هر طبقه و واحدها",
      titleEn: "Floor Area & Units",
      questionFa: "متراژ تقریبی هر بخش چقدر است؟",
      questionEn: "What is the approximate area (m²) of each floor?",
      helpFa:
        "مثال: اگر طبقه همکف ۱۵۰ مترمربع و دارای ۲ واحد ۷۵ متری است، متراژ را ۱۵۰ و تعداد واحد را ۲ وارد کنید. تعداد واحد اختیاری است.",
      helpEn:
        "Example: If Ground Floor is 150 m² with 2 units of 75 m², enter 150 m² and 2 units (units are optional).",
      aiNoteFa:
        "متراژ و تعداد واحدها مشخص می‌کند هر طبقه چند دوربین برای پوشش کامل بدون نقطه کور نیاز دارد و آیا فضای باز به لنز موتورایز نیاز دارد یا خیر.",
      aiNoteEn:
        "Floor area and unit count determine camera density and whether long-range motorized lenses are needed.",
    },
    3: {
      titleFa: "نوع کاربری هر بخش",
      titleEn: "Usage Type per Floor",
      questionFa: "کاربری هر طبقه یا محوطه چیست؟",
      questionEn: "What is the usage type of each floor or area?",
      helpFa:
        "مثال: کاربری «تجاری» به دلیل نیاز به جزئیات چهره و صندوق، دوربین ۸ مگاپیکسل پیشنهاد می‌دهد؛ در حالی که راهروی «مسکونی» با دام ۵ مگاپیکسل پوشش عالی دارد.",
      helpEn:
        "Example: Commercial areas get 8MP cameras for high detail, while residential hallways use discreet 5MP Dome cameras.",
      aiNoteFa:
        "نوع کاربری به من کمک می‌کند دقیقاً بین دام (ظاهر مخفی و سقف کوتاه) و بولت ثابت یا موتورایز (دید بلند و فضای باز) تصمیم بگیرم.",
      aiNoteEn:
        "Usage type drives the decision between discreet interior Domes and fixed or motorized outdoor Bullets.",
    },
    4: {
      titleFa: "مدت نگهداری تصاویر",
      titleEn: "Recording Retention Period",
      questionFa: "تصاویر دوربین‌ها چند روز باید روی هارد ذخیره بمانند؟",
      questionEn: "How many days should video recordings be stored?",
      helpFa:
        "مثال: استاندارد رایج برای ساختمان‌های مسکونی و اداری ۳۰ روز (۱ ماه) است. برای اماکن حساس معمولاً ۶۰ یا ۹۰ روز انتخاب می‌شود.",
      helpEn:
        "Example: 30 days (1 month) is standard for residential/office buildings. High-security sites often use 60–90 days.",
      aiNoteFa:
        "مدت نگهداری مستقیماً در فرمول محاسبه‌ی حجم هارد (با ۱۵٪ ضریب سربار اطمینان) ضرب می‌شود تا فضای ذخیره‌سازی دقیق به دست آید.",
      aiNoteEn:
        "Retention days multiply directly into the storage formula (including 15% safety overhead) to size your HDDs accurately.",
    },
    5: {
      titleFa: "نوع ضبط، کدک و RAID",
      titleEn: "Recording Mode, Codec & RAID",
      questionFa: "تصاویر به‌صورت دائم ضبط شوند یا فقط هنگام حرکت؟",
      questionEn: "Should recording be continuous (24/7) or motion-triggered?",
      helpFa:
        "مثال: ضبط «بر اساس حرکت» در محیط‌های کم‌تردد تا ۵۵٪ در مصرف هارد صرفه‌جویی می‌کند. کدک پیش‌فرض H.265 بهترین تعادل کیفیت و حجم است.",
      helpEn:
        "Example: Motion recording saves up to 55% storage in low-traffic areas. H.265 is the recommended default codec.",
      aiNoteFa:
        "کدک H.265 حجم ذخیره‌سازی را نسبت به H.264 حدود ۴۰٪ کاهش می‌دهد. در صورت نیاز به حفاظت از داده‌ها در برابر خرابی هارد، می‌توانید RAID انتخاب کنید.",
      aiNoteEn:
        "H.265 cuts storage ~40% vs H.264. Enable optional RAID if you want redundancy against hard drive failure.",
    },
    6: {
      titleFa: "خلاصه و تأیید نهایی",
      titleEn: "Summary & Confirmation",
      questionFa: "پاسخ‌های شما آماده است؛ قبل از محاسبه بررسی و تأیید کنید.",
      questionEn: "Review your answers below before calculating the equipment list.",
      helpFa:
        "روی دکمه‌ی «ویرایش» کنار هر بخش بزنید تا مستقیم به همان مرحله برگردید، یا روی «محاسبه‌ی لیست تجهیزات» کلیک کنید.",
      helpEn:
        "Click Edit next to any section to adjust it, or click Calculate Equipment List to generate the full BOM.",
      aiNoteFa:
        "به‌محض تأیید، لیست کامل دوربین‌ها به تفکیک طبقه، دستگاه NVR ۳۲/۶۴ کانال، هارد، سوئیچ PoE، کابل، رک و UPS را آماده می‌کنم.",
      aiNoteEn:
        "Once confirmed, I will generate per-floor cameras, optimal 32/64CH NVR, HDDs, PoE switches, cabling, rack, and UPS.",
    },
  };

  const currentMeta = stepMeta[step];

  const addFloor = (levelKind: FloorLevelKind) => {
    setValidationError(null);
    const sameCount = input.floors.filter((f) => f.levelKind === levelKind).length;
    const id = `floor-${levelKind}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const defaults: Record<
      FloorLevelKind,
      { nameFa: string; nameEn: string; areaM2: number; usage: BuildingUsageKind }
    > = {
      basement: {
        nameFa: sameCount === 0 ? "زیرزمین (پارکینگ)" : `زیرزمین ${sameCount + 1}`,
        nameEn: sameCount === 0 ? "Basement (Parking)" : `Basement ${sameCount + 1}`,
        areaM2: 180,
        usage: "parking",
      },
      ground: {
        nameFa: sameCount === 0 ? "طبقه همکف" : `همکف ${sameCount + 1}`,
        nameEn: sameCount === 0 ? "Ground Floor" : `Ground Floor ${sameCount + 1}`,
        areaM2: 160,
        usage: "residential",
      },
      upper: {
        nameFa: `طبقه ${sameCount + 1}`,
        nameEn: `Floor ${sameCount + 1}`,
        areaM2: 150,
        usage: "residential",
      },
      exterior: {
        nameFa: sameCount === 0 ? "محوطه / حیاط" : `محوطه ${sameCount + 1}`,
        nameEn: sameCount === 0 ? "Yard / Exterior" : `Yard ${sameCount + 1}`,
        areaM2: 140,
        usage: "exterior",
      },
    };
    const d = defaults[levelKind];
    setInput((prev) => ({
      ...prev,
      floors: [
        ...prev.floors,
        {
          id,
          levelKind,
          nameFa: d.nameFa,
          nameEn: d.nameEn,
          areaM2: d.areaM2,
          usage: d.usage,
        },
      ],
    }));
  };

  const removeFloor = (id: string) => {
    setInput((prev) => ({
      ...prev,
      floors: prev.floors.filter((f) => f.id !== id),
    }));
  };

  const updateFloor = (id: string, patch: Partial<FloorInputItem>) => {
    setInput((prev) => ({
      ...prev,
      floors: prev.floors.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    }));
  };

  const handleNext = () => {
    setValidationError(null);
    setShowHelpTooltip(false);
    if (step === 1 && input.floors.length === 0) {
      setValidationError(
        isFa
          ? "لطفاً حداقل یک طبقه یا محوطه اضافه کنید."
          : "Please add at least one floor or exterior area."
      );
      return;
    }
    if (step === 2 && input.floors.some((f) => !f.areaM2 || f.areaM2 < 10)) {
      setValidationError(
        isFa
          ? "متراژ هر طبقه باید حداقل ۱۰ مترمربع باشد."
          : "Each floor area must be at least 10 m²."
      );
      return;
    }
    if (step === 4 && (!input.retentionDays || input.retentionDays < 1)) {
      setValidationError(
        isFa
          ? "مدت نگهداری تصاویر باید حداقل ۱ روز باشد."
          : "Retention period must be at least 1 day."
      );
      return;
    }
    if (step < 6) {
      setStep((step + 1) as WizardStep);
    } else {
      setViewMode("result");
    }
  };

  const handlePrev = () => {
    setValidationError(null);
    setShowHelpTooltip(false);
    if (step > 1) setStep((step - 1) as WizardStep);
  };

  const handleSaveConfig = (nextCfg: EquipmentCalculatorConfig) => {
    setConfig(nextCfg);
    saveEquipmentCalculatorConfig(nextCfg);
    setSavedToast(isFa ? "تنظیمات محاسبه ذخیره شد." : "Calculator parameters saved.");
    window.setTimeout(() => setSavedToast(null), 2200);
  };

  const handleResetConfig = () => {
    const fresh = resetEquipmentCalculatorConfig();
    setConfig(fresh);
    setSavedToast(isFa ? "تنظیمات به حالت پیش‌فرض برگشت." : "Parameters reset to defaults.");
    window.setTimeout(() => setSavedToast(null), 2200);
  };

  const handleResetWizard = () => {
    setInput(createDefaultWizardInput());
    setStep(1);
    setViewMode("wizard");
    setValidationError(null);
  };

  const handleExportExcel = async () => {
    setExportBusy(true);
    try {
      const filename = await downloadBrandedExcel(result, lang);
      setSavedToast(
        isFa ? `فایل اکسل برند‌شده «${filename}» دانلود شد.` : `Branded Excel "${filename}" downloaded.`
      );
      window.setTimeout(() => setSavedToast(null), 3200);
    } finally {
      setExportBusy(false);
    }
  };

  const handleExportPdf = () => {
    openBrandedPdfReport(result, lang);
    setSavedToast(
      isFa
        ? "پیش‌نمایش چاپ و ذخیره‌ی PDF برند‌شده Nodera باز شد."
        : "Branded Nodera PDF print/save view opened."
    );
    window.setTimeout(() => setSavedToast(null), 3200);
  };

  const levelBadgeFa: Record<FloorLevelKind, string> = {
    basement: "زیرزمین",
    ground: "همکف",
    upper: "طبقه بالا",
    exterior: "محوطه",
  };
  const levelBadgeEn: Record<FloorLevelKind, string> = {
    basement: "Basement",
    ground: "Ground",
    upper: "Upper",
    exterior: "Exterior",
  };

  return (
    <div
      className="ai-modal-backdrop"
      dir={isFa ? "rtl" : "ltr"}
      style={{ fontFamily: isFa ? '"Vazirmatn", "Exo 2", sans-serif' : '"Exo 2", "Vazirmatn", sans-serif' }}
    >
      <div
        className="ai-modal-shell"
        style={{
          width: "min(1120px, 95vw)",
          height: "min(860px, 92vh)",
          display: "flex",
          flexDirection: "column",
          background: "var(--panel)",
          color: "var(--text)",
          border: "1px solid var(--border-strong)",
          borderRadius: 16,
          overflow: "hidden",
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55)",
        }}
      >
        {/* Top Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 20px",
            background: "var(--titlebar-gradient)",
            borderBottom: "1px solid var(--border)",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: "var(--brand-gradient)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 18,
                color: "#fff",
              }}
            >
              🧮
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>
                {isFa ? "محاسبه‌ی هوشمند لیست تجهیزات (Nodera)" : "Smart Equipment Calculator (Nodera)"}
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                {viewMode === "wizard"
                  ? isFa
                    ? `مرحله ${step} از ۶ — ${currentMeta.titleFa}`
                    : `Step ${step} of 6 — ${currentMeta.titleEn}`
                  : isFa
                    ? `نتیجه محاسبه برای «${input.projectName}» (${result.totalCameras} دوربین)`
                    : `Calculation Result for "${input.projectName}" (${result.totalCameras} cameras)`}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              className="ai-secondary-btn"
              onClick={() => setShowConfigDrawer((v) => !v)}
              style={{ fontSize: 12, padding: "6px 10px" }}
            >
              ⚙️ {isFa ? "تنظیمات پارامترها" : "Parameters"}
            </button>
            <button
              type="button"
              className="ai-secondary-btn"
              onClick={handleResetWizard}
              style={{ fontSize: 12, padding: "6px 10px" }}
              title={isFa ? "شروع مجدد با پیش‌فرض هوشمند" : "Reset to smart defaults"}
            >
              ↺ {isFa ? "شروع مجدد" : "Reset"}
            </button>
            <button
              type="button"
              className="ai-close-btn"
              onClick={onClose}
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Progress Bar (Wizard Mode) */}
        {viewMode === "wizard" && (
          <div style={{ padding: "10px 20px 6px", background: "var(--surface)", borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>
              <span>{isFa ? `پیشرفت: مرحله ${step} از ۶` : `Progress: Step ${step} of 6`}</span>
              <span>{isFa ? "ذخیره‌ی خودکار فعال است ✓" : "Auto-save enabled ✓"}</span>
            </div>
            <div style={{ height: 6, borderRadius: 999, background: "var(--panel-alt)", overflow: "hidden" }}>
              <div
                style={{
                  width: `${(step / 6) * 100}%`,
                  height: "100%",
                  background: "var(--brand-gradient)",
                  transition: "width 240ms ease",
                }}
              />
            </div>
          </div>
        )}

        {/* Saved Toast */}
        {savedToast && (
          <div
            style={{
              padding: "6px 20px",
              fontSize: 12,
              background: "rgba(34, 197, 94, 0.14)",
              color: "var(--success)",
              borderBottom: "1px solid rgba(34, 197, 94, 0.28)",
            }}
          >
            ✓ {savedToast}
          </div>
        )}

        {/* Editable Parameters Drawer */}
        {showConfigDrawer && (
          <div
            style={{
              padding: "12px 20px",
              background: "var(--panel-alt)",
              borderBottom: "1px solid var(--border-strong)",
              fontSize: 12,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <strong>
                ⚙️ {isFa ? "پارامترهای قابل ویرایش موتور محاسبه (ذخیره‌ی محلی)" : "Editable Calculation Engine Parameters"}
              </strong>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="ai-secondary-btn" onClick={handleResetConfig} style={{ fontSize: 11, padding: "4px 8px" }}>
                  {isFa ? "بازگشت به پیش‌فرض" : "Restore Defaults"}
                </button>
                <button type="button" className="ai-secondary-btn" onClick={() => setShowConfigDrawer(false)} style={{ fontSize: 11, padding: "4px 8px" }}>
                  {isFa ? "بستن" : "Close"}
                </button>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 10 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: "var(--muted)" }}>{isFa ? "ضریب سربار هارد (٪)" : "Storage Overhead (%)"}</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={config.storageOverheadPercent}
                  onChange={(e) =>
                    handleSaveConfig({ ...config, storageOverheadPercent: Math.max(0, Number(e.target.value) || 0) })
                  }
                  style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", background: "var(--surface)", color: "var(--text)" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: "var(--muted)" }}>{isFa ? "ضریب ضبط حرکتی (۰.۱ تا ۱)" : "Motion Factor (0.1–1.0)"}</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={1}
                  value={config.recordingModeMultipliers.motion}
                  onChange={(e) =>
                    handleSaveConfig({
                      ...config,
                      recordingModeMultipliers: {
                        ...config.recordingModeMultipliers,
                        motion: Math.min(1, Math.max(0.1, Number(e.target.value) || 0.45)),
                      },
                    })
                  }
                  style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", background: "var(--surface)", color: "var(--text)" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: "var(--muted)" }}>{isFa ? "تعداد Bay NVR ۳۲ کانال" : "32CH NVR Drive Bays"}</span>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={config.nvrs.nvr_32ch.bays}
                  onChange={(e) =>
                    handleSaveConfig({
                      ...config,
                      nvrs: {
                        ...config.nvrs,
                        nvr_32ch: { ...config.nvrs.nvr_32ch, bays: Math.max(1, Math.round(Number(e.target.value) || 4)) },
                      },
                    })
                  }
                  style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", background: "var(--surface)", color: "var(--text)" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: "var(--muted)" }}>{isFa ? "تعداد Bay NVR ۶۴ کانال" : "64CH NVR Drive Bays"}</span>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={config.nvrs.nvr_64ch.bays}
                  onChange={(e) =>
                    handleSaveConfig({
                      ...config,
                      nvrs: {
                        ...config.nvrs,
                        nvr_64ch: { ...config.nvrs.nvr_64ch, bays: Math.max(2, Math.round(Number(e.target.value) || 8)) },
                      },
                    })
                  }
                  style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", background: "var(--surface)", color: "var(--text)" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: "var(--muted)" }}>{isFa ? "بیت‌ریت دام ۵MP (Mbps)" : "Dome 5MP Bitrate (Mbps)"}</span>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={16}
                  value={config.cameras.cam_dome_5mp.bitrateMbpsH265}
                  onChange={(e) =>
                    handleSaveConfig({
                      ...config,
                      cameras: {
                        ...config.cameras,
                        cam_dome_5mp: {
                          ...config.cameras.cam_dome_5mp,
                          bitrateMbpsH265: Math.max(1, Number(e.target.value) || 4),
                        },
                      },
                    })
                  }
                  style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", background: "var(--surface)", color: "var(--text)" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: "var(--muted)" }}>{isFa ? "بیت‌ریت ۸MP 4K (Mbps)" : "8MP 4K Bitrate (Mbps)"}</span>
                <input
                  type="number"
                  step={0.5}
                  min={2}
                  max={20}
                  value={config.cameras.cam_dome_8mp.bitrateMbpsH265}
                  onChange={(e) => {
                    const val = Math.max(2, Number(e.target.value) || 6);
                    handleSaveConfig({
                      ...config,
                      cameras: {
                        ...config.cameras,
                        cam_dome_8mp: { ...config.cameras.cam_dome_8mp, bitrateMbpsH265: val },
                        cam_bullet_8mp_fixed: { ...config.cameras.cam_bullet_8mp_fixed, bitrateMbpsH265: val },
                      },
                    });
                  }}
                  style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", background: "var(--surface)", color: "var(--text)" }}
                />
              </label>
            </div>
          </div>
        )}

        {/* Main Body */}
        {viewMode === "wizard" ? (
          <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 290px", minHeight: 0, overflow: "hidden" }}>
            {/* Step Content */}
            <div style={{ padding: "22px 26px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                <h2 style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.5 }}>
                  {isFa ? currentMeta.questionFa : currentMeta.questionEn}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowHelpTooltip((v) => !v)}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: "50%",
                    border: "1px solid var(--border-strong)",
                    background: showHelpTooltip ? "var(--accent)" : "var(--surface)",
                    color: showHelpTooltip ? "#fff" : "var(--text)",
                    cursor: "pointer",
                    flexShrink: 0,
                    fontWeight: 700,
                  }}
                  title={isFa ? "راهنما و مثال" : "Help & Example"}
                >
                  ؟
                </button>
              </div>

              {showHelpTooltip && (
                <div
                  style={{
                    padding: "10px 14px",
                    borderRadius: 10,
                    background: "rgba(6, 182, 212, 0.1)",
                    border: "1px solid rgba(6, 182, 212, 0.35)",
                    fontSize: 13,
                    lineHeight: 1.7,
                  }}
                >
                  💡 {isFa ? currentMeta.helpFa : currentMeta.helpEn}
                </div>
              )}

              {validationError && (
                <div
                  style={{
                    padding: "10px 14px",
                    borderRadius: 10,
                    background: "rgba(239, 68, 68, 0.12)",
                    border: "1px solid rgba(239, 68, 68, 0.4)",
                    color: "var(--danger)",
                    fontSize: 13,
                  }}
                >
                  ⚠️ {validationError}
                </div>
              )}

              {/* STEP 1: Floors */}
              {step === 1 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
                    <span style={{ color: "var(--muted)" }}>{isFa ? "نام پروژه (اختیاری)" : "Project Name (Optional)"}</span>
                    <input
                      type="text"
                      value={input.projectName}
                      onChange={(e) => setInput((p) => ({ ...p, projectName: e.target.value }))}
                      style={{
                        padding: "9px 12px",
                        borderRadius: 8,
                        border: "1px solid var(--border-strong)",
                        background: "var(--surface)",
                        color: "var(--text)",
                        fontSize: 14,
                      }}
                    />
                  </label>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button type="button" className="ai-secondary-btn" onClick={() => addFloor("basement")}>
                      + {isFa ? "افزودن زیرزمین" : "Add Basement"}
                    </button>
                    <button type="button" className="ai-secondary-btn" onClick={() => addFloor("ground")}>
                      + {isFa ? "افزودن طبقه همکف" : "Add Ground Floor"}
                    </button>
                    <button type="button" className="ai-secondary-btn" onClick={() => addFloor("upper")}>
                      + {isFa ? "افزودن طبقه بالا" : "Add Upper Floor"}
                    </button>
                    <button type="button" className="ai-secondary-btn" onClick={() => addFloor("exterior")}>
                      + {isFa ? "افزودن محوطه / حیاط" : "Add Yard / Exterior"}
                    </button>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {input.floors.map((floor) => (
                      <div
                        key={floor.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "10px 12px",
                          borderRadius: 10,
                          background: "var(--surface)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            padding: "3px 8px",
                            borderRadius: 999,
                            background: "rgba(22, 139, 255, 0.14)",
                            color: "var(--accent)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {isFa ? levelBadgeFa[floor.levelKind] : levelBadgeEn[floor.levelKind]}
                        </span>
                        <input
                          type="text"
                          value={isFa ? floor.nameFa : floor.nameEn}
                          onChange={(e) =>
                            updateFloor(
                              floor.id,
                              isFa ? { nameFa: e.target.value } : { nameEn: e.target.value }
                            )
                          }
                          style={{
                            flex: 1,
                            padding: "6px 10px",
                            borderRadius: 6,
                            border: "1px solid var(--border)",
                            background: "var(--panel)",
                            color: "var(--text)",
                            fontSize: 13,
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => removeFloor(floor.id)}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "var(--danger)",
                            cursor: "pointer",
                            fontSize: 14,
                            padding: "4px 8px",
                          }}
                          title={isFa ? "حذف این طبقه" : "Remove floor"}
                        >
                          🗑️
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* STEP 2: Areas & Units */}
              {step === 2 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {input.floors.map((floor) => (
                    <div
                      key={floor.id}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1.4fr 1fr 1fr 1fr",
                        gap: 10,
                        alignItems: "center",
                        padding: "12px 14px",
                        borderRadius: 10,
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{isFa ? floor.nameFa : floor.nameEn}</div>
                        <div style={{ fontSize: 11, color: "var(--muted)" }}>
                          {isFa ? levelBadgeFa[floor.levelKind] : levelBadgeEn[floor.levelKind]}
                        </div>
                      </div>
                      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
                        <span style={{ color: "var(--muted)" }}>{isFa ? "متراژ کل (مترمربع)" : "Total Area (m²)"}</span>
                        <input
                          type="number"
                          min={10}
                          max={50000}
                          value={floor.areaM2}
                          onChange={(e) => updateFloor(floor.id, { areaM2: Math.max(0, Number(e.target.value) || 0) })}
                          style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", background: "var(--panel)", color: "var(--text)" }}
                        />
                      </label>
                      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
                        <span style={{ color: "var(--muted)" }}>{isFa ? "تعداد واحد (اختیاری)" : "Units (optional)"}</span>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={floor.unitCount ?? ""}
                          placeholder="—"
                          onChange={(e) =>
                            updateFloor(floor.id, {
                              unitCount: e.target.value ? Math.max(0, Number(e.target.value)) : undefined,
                            })
                          }
                          style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--panel)", color: "var(--text)" }}
                        />
                      </label>
                      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
                        <span style={{ color: "var(--muted)" }}>{isFa ? "متراژ هر واحد (اختیاری)" : "Unit m² (optional)"}</span>
                        <input
                          type="number"
                          min={0}
                          max={5000}
                          value={floor.avgUnitAreaM2 ?? ""}
                          placeholder="—"
                          onChange={(e) =>
                            updateFloor(floor.id, {
                              avgUnitAreaM2: e.target.value ? Math.max(0, Number(e.target.value)) : undefined,
                            })
                          }
                          style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--panel)", color: "var(--text)" }}
                        />
                      </label>
                    </div>
                  ))}
                </div>
              )}

              {/* STEP 3: Usage per floor */}
              {step === 3 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  {input.floors.map((floor) => (
                    <div
                      key={floor.id}
                      style={{
                        padding: "12px 14px",
                        borderRadius: 10,
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}>
                        {isFa ? floor.nameFa : floor.nameEn}{" "}
                        <span style={{ fontWeight: 400, fontSize: 12, color: "var(--muted)" }}>
                          ({floor.areaM2} {isFa ? "مترمربع" : "m²"})
                        </span>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8 }}>
                        {USAGE_OPTIONS.map((opt) => {
                          const active = floor.usage === opt.kind;
                          return (
                            <button
                              key={opt.kind}
                              type="button"
                              onClick={() => updateFloor(floor.id, { usage: opt.kind })}
                              style={{
                                padding: "8px 10px",
                                borderRadius: 8,
                                border: active ? "1.5px solid var(--cyan)" : "1px solid var(--border)",
                                background: active ? "rgba(6, 182, 212, 0.14)" : "var(--panel)",
                                color: "var(--text)",
                                cursor: "pointer",
                                textAlign: isFa ? "right" : "left",
                                fontSize: 12,
                              }}
                              title={isFa ? opt.hintFa : opt.hintEn}
                            >
                              <div style={{ fontWeight: 600 }}>
                                {opt.icon} {isFa ? opt.fa : opt.en}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* STEP 4: Retention Days */}
              {step === 4 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    {RETENTION_PRESETS.map((days) => {
                      const active = input.retentionDays === days;
                      return (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setInput((p) => ({ ...p, retentionDays: days }))}
                          style={{
                            padding: "12px 20px",
                            borderRadius: 10,
                            border: active ? "2px solid var(--cyan)" : "1px solid var(--border-strong)",
                            background: active ? "rgba(6, 182, 212, 0.16)" : "var(--surface)",
                            color: "var(--text)",
                            fontWeight: 700,
                            fontSize: 14,
                            cursor: "pointer",
                          }}
                        >
                          {isFa ? `${days} روز` : `${days} Days`}
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
                      <span style={{ color: "var(--muted)" }}>{isFa ? "یا تعداد روز دلخواه:" : "Or custom days:"}</span>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={input.retentionDays}
                        onChange={(e) =>
                          setInput((p) => ({ ...p, retentionDays: Math.max(1, Number(e.target.value) || 30) }))
                        }
                        style={{
                          width: 150,
                          padding: "9px 12px",
                          borderRadius: 8,
                          border: "1px solid var(--border-strong)",
                          background: "var(--surface)",
                          color: "var(--text)",
                          fontSize: 15,
                        }}
                      />
                    </label>
                    <div style={{ fontSize: 13, color: "var(--muted)", paddingBottom: 10 }}>
                      {isFa
                        ? `معادل حدود ${(input.retentionDays / 30).toFixed(1)} ماه`
                        : `≈ ${(input.retentionDays / 30).toFixed(1)} month(s)`}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 5: Recording Mode, Codec, Optional RAID */}
              {step === 5 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                      {isFa ? "روش ضبط تصاویر" : "Recording Mode"}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      {(
                        [
                          {
                            mode: "continuous" as RecordingMode,
                            titleFa: "ضبط دائم (۲۴ ساعته)",
                            titleEn: "Continuous (24/7)",
                            descFa: "ثبت بدون وقفه در تمام ساعات شبانه‌روز (اطمینان حداکثری)",
                            descEn: "Non-stop recording all day & night (maximum coverage)",
                          },
                          {
                            mode: "motion" as RecordingMode,
                            titleFa: "ضبط بر اساس حرکت (Motion)",
                            titleEn: "Motion-Triggered",
                            descFa: `ذخیره فقط هنگام تشخیص حرکت (کاهش مصرف هارد تا حدود ${Math.round((1 - config.recordingModeMultipliers.motion) * 100)}٪)`,
                            descEn: `Records only on motion (~${Math.round((1 - config.recordingModeMultipliers.motion) * 100)}% less disk usage)`,
                          },
                        ] as const
                      ).map((item) => {
                        const active = input.recordingMode === item.mode;
                        return (
                          <button
                            key={item.mode}
                            type="button"
                            onClick={() => setInput((p) => ({ ...p, recordingMode: item.mode }))}
                            style={{
                              padding: "14px",
                              borderRadius: 10,
                              border: active ? "2px solid var(--cyan)" : "1px solid var(--border-strong)",
                              background: active ? "rgba(6, 182, 212, 0.14)" : "var(--surface)",
                              color: "var(--text)",
                              textAlign: isFa ? "right" : "left",
                              cursor: "pointer",
                            }}
                          >
                            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
                              {isFa ? item.titleFa : item.titleEn}
                            </div>
                            <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>
                              {isFa ? item.descFa : item.descEn}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                      {isFa ? "کدک فشرده‌سازی ویدئو (پیش‌فرض H.265)" : "Video Codec (Default: H.265)"}
                    </div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {(["H.265", "H.265+", "H.264"] as VideoCodec[]).map((codec) => {
                        const active = input.codec === codec;
                        return (
                          <button
                            key={codec}
                            type="button"
                            onClick={() => setInput((p) => ({ ...p, codec }))}
                            style={{
                              padding: "10px 18px",
                              borderRadius: 8,
                              border: active ? "2px solid var(--violet)" : "1px solid var(--border-strong)",
                              background: active ? "rgba(139, 92, 246, 0.16)" : "var(--surface)",
                              color: "var(--text)",
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            {codec}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                      {isFa ? "افزونگی هارد RAID (اختیاری)" : "Optional RAID Redundancy"}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {(
                        [
                          { id: "none" as RaidMode, labelFa: "بدون RAID (حداکثر فضا)", labelEn: "No RAID (Max Capacity)" },
                          { id: "raid1" as RaidMode, labelFa: "RAID 1 (آینه‌ای)", labelEn: "RAID 1 (Mirror)" },
                          { id: "raid5" as RaidMode, labelFa: "RAID 5 (۱ هارد محافظ)", labelEn: "RAID 5 (1 Parity)" },
                          { id: "raid6" as RaidMode, labelFa: "RAID 6 (۲ هارد محافظ)", labelEn: "RAID 6 (2 Parity)" },
                        ] as const
                      ).map((r) => {
                        const active = input.raidMode === r.id;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setInput((p) => ({ ...p, raidMode: r.id }))}
                            style={{
                              padding: "8px 12px",
                              borderRadius: 8,
                              border: active ? "1.5px solid var(--cyan)" : "1px solid var(--border)",
                              background: active ? "rgba(6, 182, 212, 0.14)" : "var(--surface)",
                              color: "var(--text)",
                              fontSize: 12,
                              cursor: "pointer",
                            }}
                          >
                            {isFa ? r.labelFa : r.labelEn}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 6: Summary & Confirmation */}
              {step === 6 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div
                    style={{
                      padding: "14px 16px",
                      borderRadius: 10,
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                      <strong>{isFa ? "طبقات و کاربری‌ها" : "Floors & Usage"}</strong>
                      <button type="button" className="ai-secondary-btn" onClick={() => setStep(1)} style={{ fontSize: 11, padding: "2px 8px" }}>
                        {isFa ? "ویرایش" : "Edit"}
                      </button>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
                      {input.floors.map((f) => {
                        const u = USAGE_OPTIONS.find((x) => x.kind === f.usage);
                        return (
                          <div key={f.id} style={{ display: "flex", justifyContent: "space-between", color: "var(--text-secondary)" }}>
                            <span>
                              {u?.icon} {isFa ? f.nameFa : f.nameEn}
                            </span>
                            <span>
                              {f.areaM2} {isFa ? "مترمربع" : "m²"} · {isFa ? u?.fa : u?.en}
                              {f.unitCount ? (isFa ? ` · ${f.unitCount} واحد` : ` · ${f.unitCount} units`) : ""}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: "14px 16px",
                      borderRadius: 10,
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 10,
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <span style={{ color: "var(--muted)" }}>{isFa ? "مدت نگهداری: " : "Retention: "}</span>
                      <strong>{isFa ? `${input.retentionDays} روز` : `${input.retentionDays} days`}</strong>
                      <button type="button" onClick={() => setStep(4)} style={{ marginInlineStart: 8, background: "none", border: "none", color: "var(--cyan)", cursor: "pointer", fontSize: 11 }}>
                        {isFa ? "ویرایش" : "Edit"}
                      </button>
                    </div>
                    <div>
                      <span style={{ color: "var(--muted)" }}>{isFa ? "ضبط و کدک: " : "Mode & Codec: "}</span>
                      <strong>
                        {input.recordingMode === "continuous"
                          ? isFa
                            ? "دائم"
                            : "Continuous"
                          : isFa
                            ? "حرکتی"
                            : "Motion"}{" "}
                        · {input.codec} · {input.raidMode.toUpperCase()}
                      </strong>
                      <button type="button" onClick={() => setStep(5)} style={{ marginInlineStart: 8, background: "none", border: "none", color: "var(--cyan)", cursor: "pointer", fontSize: 11 }}>
                        {isFa ? "ویرایش" : "Edit"}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Polite Concise AI Assistant Side-Panel */}
            <aside
              style={{
                padding: "20px 18px",
                background: "var(--surface)",
                borderInlineStart: "1px solid var(--border)",
                display: "flex",
                flexDirection: "column",
                gap: 14,
                overflowY: "auto",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 18 }}>✨</span>
                <strong style={{ fontSize: 13 }}>
                  {isFa ? "دستیار هوشمند Nodera" : "Nodera AI Guide"}
                </strong>
              </div>
              <p style={{ fontSize: 12.5, lineHeight: 1.75, color: "var(--text-secondary)" }}>
                {isFa ? currentMeta.aiNoteFa : currentMeta.aiNoteEn}
              </p>

              <div
                style={{
                  marginTop: "auto",
                  padding: "12px",
                  borderRadius: 10,
                  background: "var(--panel)",
                  border: "1px solid var(--border)",
                  fontSize: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ fontWeight: 700, color: "var(--cyan)" }}>
                  {isFa ? "پیش‌نمایش لحظه‌ای" : "Live Preview"}
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "var(--muted)" }}>{isFa ? "تعداد دوربین تخمینی:" : "Est. Cameras:"}</span>
                  <strong>{result.totalCameras}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "var(--muted)" }}>{isFa ? "دستگاه NVR:" : "NVR:"}</span>
                  <strong>
                    {result.nvr.items.map((n) => `${n.quantity}× ${n.channels}CH`).join(" + ")}
                  </strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "var(--muted)" }}>{isFa ? "فضای هارد لازم:" : "Required Storage:"}</span>
                  <strong>{result.storage.requiredCapacityTb} TB</strong>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          /* RESULT VIEW */
          <div style={{ flex: 1, overflowY: "auto", padding: "20px 24px", display: "flex", flexDirection: "column", gap: 18 }}>
            {/* KPI Summary Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
              {[
                {
                  labelFa: "مجموع دوربین‌ها",
                  labelEn: "Total Cameras",
                  value: `${result.totalCameras} ${isFa ? "عدد" : "pcs"}`,
                },
                {
                  labelFa: "دستگاه ضبط NVR",
                  labelEn: "NVR Units",
                  value: result.nvr.items.map((n) => `${n.quantity}× ${n.channels}CH`).join(" + "),
                },
                {
                  labelFa: "هارد پیشنهادی",
                  labelEn: "Recommended HDD",
                  value: `${result.storage.totalDrivesRecommended}× ${result.storage.recommendedDriveSizeTb}TB`,
                },
                {
                  labelFa: "سوئیچ PoE / توان",
                  labelEn: "PoE Switches / Budget",
                  value: `${result.poe.totalSwitchUnits}× (${result.poe.totalCameraPoeWatts}W)`,
                },
                {
                  labelFa: "کابل Cat6 تخمینی",
                  labelEn: "Estimated Cat6",
                  value: `${result.accessories.cat6Meters}m (${result.accessories.cat6Boxes} ${isFa ? "حلقه" : "box"})`,
                },
              ].map((kpi, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: "12px 14px",
                    borderRadius: 10,
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                  }}
                >
                  <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>
                    {isFa ? kpi.labelFa : kpi.labelEn}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "var(--cyan)" }}>{kpi.value}</div>
                </div>
              ))}
            </div>

            {/* NVR & Storage Calculation Formula Card */}
            <div
              style={{
                padding: "14px 16px",
                borderRadius: 12,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
                fontSize: 13,
              }}
            >
              <div style={{ fontWeight: 700 }}>
                💾 {isFa ? "تحلیل NVR و محاسبه‌ی هارد دیسک" : "NVR Selection & HDD Storage Formula"}
              </div>
              <div style={{ color: "var(--text-secondary)", lineHeight: 1.65 }}>
                <strong>NVR:</strong> {isFa ? result.nvr.reasonFa : result.nvr.reasonEn}
              </div>
              <div style={{ color: "var(--text-secondary)", lineHeight: 1.65 }}>
                <strong>{isFa ? "فرمول ذخیره‌سازی:" : "Storage Formula:"}</strong>{" "}
                {isFa ? result.storage.formulaNoteFa : result.storage.formulaNoteEn}
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                {isFa
                  ? `پیشنهاد: ${result.storage.totalDrivesRecommended} عدد هارد ${result.storage.recommendedDriveSizeTb} ترابایت (${result.storage.installedUsableTb}TB قابل استفاده) در ${result.storage.availableBays} اسلات Bay موجود (${result.storage.raidMode.toUpperCase()}).`
                  : `Recommended: ${result.storage.totalDrivesRecommended}× ${result.storage.recommendedDriveSizeTb}TB HDD (${result.storage.installedUsableTb}TB usable) across ${result.storage.availableBays} available bays (${result.storage.raidMode.toUpperCase()}).`}
              </div>
            </div>

            {/* Per-Floor Breakdown */}
            <div
              style={{
                padding: "14px 16px",
                borderRadius: 12,
                background: "var(--surface)",
                border: "1px solid var(--border)",
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>
                🏢 {isFa ? "تفکیک دوربین‌ها در هر طبقه (به همراه دلیل انتخاب)" : "Per-Floor Camera Breakdown & Rationale"}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {result.floors.map((fl) => (
                  <div
                    key={fl.floorId}
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "var(--panel)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                      <span>
                        {isFa ? fl.nameFa : fl.nameEn} ({fl.areaM2} {isFa ? "مترمربع" : "m²"})
                      </span>
                      <span style={{ color: "var(--cyan)" }}>
                        {fl.totalCameras} {isFa ? "دوربین" : "cameras"} · {fl.totalPoeWatts}W · ~{fl.estimatedCableMeters}m
                      </span>
                    </div>
                    {fl.cameras.map((cam) => (
                      <div
                        key={cam.stencilId}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 10,
                          fontSize: 12,
                          padding: "4px 0",
                          borderTop: "1px dashed var(--border)",
                        }}
                      >
                        <span>
                          <strong>{cam.quantity}×</strong> {isFa ? cam.nameFa : cam.nameEn}
                        </span>
                        <span style={{ color: "var(--muted)", textAlign: isFa ? "left" : "right" }}>
                          {isFa ? cam.reasonFa : cam.reasonEn}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            {/* Full Equipment BOM Table */}
            <div
              style={{
                padding: "14px 16px",
                borderRadius: 12,
                background: "var(--surface)",
                border: "1px solid var(--border)",
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>
                📋 {isFa ? "لیست کامل تجهیزات (BOM)" : "Complete Equipment List (BOM)"}
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="ai-bom-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr>
                      <th>{isFa ? "ردیف" : "#"}</th>
                      <th>{isFa ? "نام تجهیز" : "Item"}</th>
                      <th>{isFa ? "مدل / مشخصات" : "Model / Spec"}</th>
                      <th>{isFa ? "تعداد" : "Qty"}</th>
                      <th>{isFa ? "توضیح" : "Note"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.bomRows.map((row) => (
                      <tr key={row.rowNo}>
                        <td>{row.rowNo}</td>
                        <td style={{ fontWeight: 600 }}>{isFa ? row.nameFa : row.nameEn}</td>
                        <td style={{ color: "var(--muted)" }}>{row.modelSpec}</td>
                        <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                          {row.quantity} {isFa ? row.unitFa : row.unitEn}
                        </td>
                        <td style={{ color: "var(--muted)" }}>{isFa ? row.noteFa : row.noteEn}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Branded Excel & PDF Export Bar */}
            <div
              style={{
                padding: "14px 16px",
                borderRadius: 12,
                background: "var(--panel-alt)",
                border: "1px solid var(--border-strong)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  📤 {isFa ? "خروجی رسمی با برند Nodera" : "Branded Nodera Exports"}
                </div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>
                  {isFa
                    ? "اکسل ۴ شیته (فونت وزیرمتن، RTL) و گزارش PDF چاپی با لوگو و خلاصه مدیریتی"
                    : "4-sheet styled Excel (.xlsx) & print-ready branded PDF report"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="ai-primary-btn"
                  onClick={() => void handleExportExcel()}
                  disabled={exportBusy}
                >
                  📊 {isFa ? (exportBusy ? "در حال ساخت Excel..." : "خروجی Excel (.xlsx)") : "Export Excel (.xlsx)"}
                </button>
                <button
                  type="button"
                  className="ai-secondary-btn"
                  onClick={handleExportPdf}
                >
                  📄 {isFa ? "خروجی PDF برند‌شده" : "Export Branded PDF"}
                </button>
              </div>
            </div>

            {/* Post-List AI Follow-Up Question (Section 6) */}
            <div
              style={{
                padding: "16px 18px",
                borderRadius: 12,
                background: "linear-gradient(135deg, rgba(6,182,212,0.12), rgba(139,92,246,0.12))",
                border: "1px solid rgba(6,182,212,0.4)",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 14 }}>
                <span>✨</span>
                <span>
                  {isFa
                    ? "آیا می‌خواهید بر اساس این لیست، نقشه‌ی هر طبقه را بدهید تا جانمایی دوربین‌ها انجام شود؟"
                    : "Would you like to upload each floor's plan based on this list to auto-place the cameras?"}
                </span>
              </div>
              {!declinedPlacement ? (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {onProceedToFloorPlacement && (
                    <button
                      type="button"
                      className="ai-primary-btn"
                      onClick={() => onProceedToFloorPlacement(result)}
                    >
                      ✅ {isFa ? "بله، شروع جانمایی طبقه‌به‌طبقه" : "Yes, Start Floor-by-Floor Placement"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="ai-secondary-btn"
                    onClick={() => setDeclinedPlacement(true)}
                  >
                    {isFa ? "خیر، فقط لیست تجهیزات کافی است" : "No, Equipment List Only"}
                  </button>
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: "var(--success)" }}>
                  ✓{" "}
                  {isFa
                    ? "بسیار خب! لیست تجهیزات شما آماده است. می‌توانید در هر زمان خروجی Excel یا PDF بگیرید یا پنجره را ببندید."
                    : "Got it! Your equipment list is ready. You can export Excel/PDF anytime or close this window."}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "12px 20px",
            background: "var(--surface)",
            borderTop: "1px solid var(--border)",
            gap: 10,
          }}
        >
          {viewMode === "wizard" ? (
            <>
              <button
                type="button"
                className="ai-secondary-btn"
                onClick={handlePrev}
                disabled={step === 1}
                style={{ opacity: step === 1 ? 0.45 : 1 }}
              >
                {isFa ? "→ قبلی" : "← Previous"}
              </button>
              <button
                type="button"
                className="ai-primary-btn"
                onClick={handleNext}
              >
                {step === 6
                  ? isFa
                    ? "🧮 محاسبه‌ی لیست تجهیزات"
                    : "🧮 Calculate Equipment List"
                  : isFa
                    ? "بعدی ←"
                    : "Next →"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="ai-secondary-btn"
                onClick={() => setViewMode("wizard")}
              >
                ✏️ {isFa ? "ویرایش پاسخ‌ها" : "Edit Answers"}
              </button>
              <div style={{ display: "flex", gap: 8 }}>
                {onProceedToFloorPlacement && (
                  <button
                    type="button"
                    className="ai-primary-btn"
                    onClick={() => onProceedToFloorPlacement(result)}
                  >
                    🗺️ {isFa ? "جانمایی دوربین‌ها روی نقشه طبقات" : "Place Cameras on Floor Plans"}
                  </button>
                )}
                <button type="button" className="ai-secondary-btn" onClick={onClose}>
                  {isFa ? "بستن" : "Done"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
