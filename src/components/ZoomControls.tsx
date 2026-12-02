import React, { useEffect, useRef, useState } from "react";
import {
  formatZoomPercent,
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_PRESETS,
} from "../editor/geometry";

export interface ZoomControlsProps {
  zoom: number;
  lang: "en" | "fa";
  persianDigits: boolean;
  hasSelection: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onSelectZoom: (targetZoom: number) => void;
  onFitView: (selectionOnly: boolean) => void;
}

export const ZoomControls: React.FC<ZoomControlsProps> = ({
  zoom,
  lang,
  persianDigits,
  hasSelection,
  onZoomIn,
  onZoomOut,
  onSelectZoom,
  onFitView,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const atMin = zoom <= MIN_ZOOM + 1e-4;
  const atMax = zoom >= MAX_ZOOM - 1e-4;
  const currentPct = Math.round(zoom * 100);
  const zoomLabel = formatZoomPercent(zoom, persianDigits);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div
      ref={containerRef}
      className="zoom-hud"
      role="toolbar"
      aria-label={lang === "fa" ? "کنترل‌های بزرگ‌نمایی" : "Zoom controls"}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {menuOpen && (
        <div
          className="zoom-menu"
          role="menu"
          aria-label={lang === "fa" ? "درصدهای آماده بزرگ‌نمایی" : "Zoom presets"}
        >
          {ZOOM_PRESETS.map((preset) => {
            const presetPct = Math.round(preset * 100);
            const isActive = currentPct === presetPct;
            return (
              <button
                key={preset}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                className={`zoom-menu-item ${isActive ? "active" : ""}`}
                onClick={() => {
                  onSelectZoom(preset);
                  setMenuOpen(false);
                }}
              >
                <span className="zoom-menu-label">
                  <span className="zoom-menu-check" aria-hidden="true">
                    {isActive ? "✓" : ""}
                  </span>
                  <span className="zoom-menu-value">
                    {formatZoomPercent(preset, persianDigits)}
                  </span>
                </span>
                {preset === 1.0 && <span className="menu-shortcut">Ctrl+0</span>}
              </button>
            );
          })}

          <div className="menu-sep" />

          <button
            type="button"
            role="menuitem"
            className="zoom-menu-item"
            onClick={() => {
              onFitView(false);
              setMenuOpen(false);
            }}
          >
            <span className="zoom-menu-label">
              <span className="zoom-menu-check" aria-hidden="true" />
              <span>{lang === "fa" ? "نمای کامل" : "Fit to View"}</span>
            </span>
            <span className="menu-shortcut">Shift+1</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="zoom-menu-item"
            disabled={!hasSelection}
            onClick={() => {
              onFitView(true);
              setMenuOpen(false);
            }}
          >
            <span className="zoom-menu-label">
              <span className="zoom-menu-check" aria-hidden="true" />
              <span>{lang === "fa" ? "تطبیق با انتخاب" : "Fit Selection"}</span>
            </span>
            <span className="menu-shortcut">Shift+2</span>
          </button>
        </div>
      )}

      <button
        type="button"
        className="zoom-hud-btn"
        disabled={atMin}
        onClick={onZoomOut}
        title={lang === "fa" ? "کوچک‌نمایی (Ctrl −)" : "Zoom Out (Ctrl −)"}
        aria-label={lang === "fa" ? "کوچک‌نمایی" : "Zoom Out"}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M3 7h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>

      <button
        type="button"
        className={`zoom-pct-btn ${menuOpen ? "open" : ""}`}
        onClick={() => setMenuOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={
          lang === "fa"
            ? "انتخاب درصد بزرگ‌نمایی یا بازگشت به ۱۰۰٪ (Ctrl+0)"
            : "Zoom presets or reset to 100% (Ctrl+0)"
        }
      >
        <span className="zoom-pct-text">{zoomLabel}</span>
        <svg
          className={`zoom-pct-chevron ${menuOpen ? "open" : ""}`}
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2.25 6.25L5 3.5L7.75 6.25"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <button
        type="button"
        className="zoom-hud-btn"
        disabled={atMax}
        onClick={onZoomIn}
        title={lang === "fa" ? "بزرگ‌نمایی (Ctrl +)" : "Zoom In (Ctrl +)"}
        aria-label={lang === "fa" ? "بزرگ‌نمایی" : "Zoom In"}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path
            d="M7 3v8M3 7h8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </button>

      <span className="zoom-hud-sep" aria-hidden="true" />

      <button
        type="button"
        className="zoom-hud-btn"
        onClick={() => onFitView(false)}
        title={lang === "fa" ? "نمای کامل (Shift+1)" : "Fit to View (Shift+1)"}
        aria-label={lang === "fa" ? "نمای کامل" : "Fit to View"}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path
            d="M2.25 5V3a.75.75 0 0 1 .75-.75h2M9 2.25h2a.75.75 0 0 1 .75.75v2M11.75 9v2a.75.75 0 0 1-.75.75H9M5 11.75H3a.75.75 0 0 1-.75-.75V9"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </div>
  );
};
