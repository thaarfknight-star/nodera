import React from "react";
import noderaLogoUrl from "../assets/nodera-logo.png";

export const START_SCREEN_DISMISSED_KEY = "nodera_start_screen_dismissed_v1";

interface NoderaStartScreenProps {
  lang: "en" | "fa";
  dontShowAgain: boolean;
  onToggleDontShowAgain: (next: boolean) => void;
  onSelectEquipmentCalculator: () => void;
  onSelectMapPlacement: () => void;
  onSelectFreeDrafting: () => void;
}

export const NoderaStartScreen: React.FC<NoderaStartScreenProps> = ({
  lang,
  dontShowAgain,
  onToggleDontShowAgain,
  onSelectEquipmentCalculator,
  onSelectMapPlacement,
  onSelectFreeDrafting,
}) => {
  const isFa = lang === "fa";

  const cards = [
    {
      id: "calculator",
      icon: "🧮",
      accent: "var(--cyan)",
      titleFa: "محاسبه‌ی لیست تجهیزات",
      titleEn: "Equipment List Calculator",
      descFa:
        "پاسخ به ۶ سؤال ساده درباره طبقات، متراژ و روزهای ضبط ← دریافت لیست کامل دوربین، NVR، هارد، PoE و خروجی Excel/PDF",
      descEn:
        "Answer 6 quick questions about floors, area & retention → get complete camera, NVR, HDD, PoE BOM & Excel/PDF export",
      badgeFa: "شروع پیشنهادی برای برآورد سریع",
      badgeEn: "Recommended for fast sizing",
      onClick: onSelectEquipmentCalculator,
    },
    {
      id: "placement",
      icon: "🗺️",
      accent: "var(--accent)",
      titleFa: "جانمایی روی نقشه",
      titleEn: "AI Floor-Plan Placement",
      descFa:
        "آپلود نقشه (عکس، PDF یا DWG/DXF)، تشخیص خودکار محدوده‌ی ساختمان، تأیید شما و جانمایی هوشمند دوربین‌ها با پوشش هندسی",
      descEn:
        "Upload a floor plan (image, PDF, DWG/DXF), verify the detected boundary, and auto-place cameras with ray-casting coverage",
      badgeFa: "هوش مصنوعی ۱۰۰٪ آفلاین",
      badgeEn: "100% Offline Local AI",
      onClick: onSelectMapPlacement,
    },
    {
      id: "drafting",
      icon: "✏️",
      accent: "var(--violet)",
      titleFa: "ترسیم آزاد",
      titleEn: "Freehand Drafting",
      descFa:
        "ورود مستقیم به محیط طراحی دو‌بعدی و سه‌بعدی Nodera برای ترسیم دستی نقشه، کابل‌کشی و چیدمان تجهیزات شبکه و دوربین",
      descEn:
        "Jump straight into Nodera's 2D & 3D workspace for manual floor-plan drafting, cabling, and CCTV/network layout",
      badgeFa: "محیط کامل 2D / 3D",
      badgeEn: "Full 2D / 3D Studio",
      onClick: onSelectFreeDrafting,
    },
  ];

  return (
    <div
      className="ai-modal-backdrop"
      dir={isFa ? "rtl" : "ltr"}
      style={{
        fontFamily: isFa ? '"Vazirmatn", "Exo 2", sans-serif' : '"Exo 2", "Vazirmatn", sans-serif',
        zIndex: 90,
      }}
    >
      <div
        style={{
          width: "min(960px, 94vw)",
          background: "var(--panel)",
          color: "var(--text)",
          border: "1px solid var(--border-strong)",
          borderRadius: 20,
          overflow: "hidden",
          boxShadow: "0 28px 72px rgba(0, 0, 0, 0.55)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "26px 28px 20px",
            background: "var(--titlebar-gradient)",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <img
              src={noderaLogoUrl}
              alt="Nodera"
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                objectFit: "contain",
              }}
            />
            <div>
              <h1 style={{ fontSize: 21, fontWeight: 700, margin: 0 }}>
                {isFa ? "خوش آمدید به Nodera" : "Welcome to Nodera"}
              </h1>
              <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 4 }}>
                {isFa
                  ? "از کدام مسیر می‌خواهید پروژه‌ی دوربین مداربسته و شبکه را شروع کنید؟"
                  : "Choose how you'd like to start your CCTV & network project:"}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="ai-close-btn"
            onClick={onSelectFreeDrafting}
            aria-label="Close"
            title={isFa ? "ورود به محیط ترسیم" : "Enter Workspace"}
          >
            ✕
          </button>
        </div>

        {/* 3 Big Action Cards */}
        <div
          style={{
            padding: "24px 28px",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
            gap: 16,
          }}
        >
          {cards.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={card.onClick}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                gap: 12,
                padding: "22px 20px",
                borderRadius: 14,
                background: "var(--surface)",
                border: "1px solid var(--border-strong)",
                borderTop: `3px solid ${card.accent}`,
                color: "var(--text)",
                textAlign: isFa ? "right" : "left",
                cursor: "pointer",
                transition: "transform 160ms ease, border-color 160ms ease, background 160ms ease",
              }}
            >
              <div
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 12,
                  background: "var(--panel-alt)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 24,
                }}
              >
                {card.icon}
              </div>
              <div style={{ fontSize: 16.5, fontWeight: 700 }}>
                {isFa ? card.titleFa : card.titleEn}
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.7, flex: 1 }}>
                {isFa ? card.descFa : card.descEn}
              </div>
              <span
                style={{
                  fontSize: 11,
                  padding: "3px 10px",
                  borderRadius: 999,
                  background: "var(--panel)",
                  border: "1px solid var(--border)",
                  color: card.accent,
                  fontWeight: 600,
                }}
              >
                {isFa ? card.badgeFa : card.badgeEn}
              </span>
            </button>
          ))}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: "12px 28px 16px",
            borderTop: "1px solid var(--border)",
            background: "var(--surface)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 12,
            color: "var(--muted)",
          }}
        >
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => onToggleDontShowAgain(e.target.checked)}
            />
            <span>
              {isFa
                ? "این صفحه را در اجراهای بعدی نشان نده (هر زمان از نوار بالا قابل باز کردن است)"
                : "Don't show on startup (always accessible from the top bar)"}
            </span>
          </label>
          <span style={{ fontFamily: '"Exo 2", sans-serif' }}>Nodera Studio</span>
        </div>
      </div>
    </div>
  );
};
