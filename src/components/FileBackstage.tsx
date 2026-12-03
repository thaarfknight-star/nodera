import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { DocumentModel } from "../editor/types";
import logoImg from "../assets/nodera-logo.png";

export type BackstageTab = "home" | "new" | "open" | "saveAs" | "print" | "export" | "info";

export interface BackstageTemplate {
  id: string;
  name_en: string;
  name_fa: string;
  description_en?: string;
  description_fa?: string;
  category?: string;
}

interface FileBackstageProps {
  lang: "fa" | "en";
  appVersion: string;
  themeMode: "dark" | "light";
  editorMode: "diagram" | "network";
  doc: DocumentModel;
  currentFilePath: string | null;
  isDirty: boolean;
  recentFiles: string[];
  templates: BackstageTemplate[];
  initialTab?: BackstageTab;
  onClose: () => void;
  onNewDoc: () => void;
  onOpenDoc: () => Promise<void>;
  onOpenRecent: (path: string) => Promise<void>;
  onRemoveRecent: (path: string) => void;
  onSave: () => Promise<boolean>;
  onSaveAs: () => Promise<boolean>;
  onImportVsdx: () => Promise<void>;
  onExportVsdx: () => Promise<void>;
  onExportDiagram: (format: "svg" | "png" | "pdf", background: "dark" | "light" | "transparent") => Promise<void>;
  onOpenBom: () => Promise<void>;
  onLoadTemplate: (templateId: string) => Promise<void>;
  onOpenSettings: () => void;
}

const PINNED_KEY = "nodera.pinnedRecentFiles.v1";

function loadPinned(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function savePinned(list: string[]): void {
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota issues
  }
}

export const FileBackstage: React.FC<FileBackstageProps> = ({
  lang,
  appVersion,
  themeMode,
  editorMode,
  doc,
  currentFilePath,
  isDirty,
  recentFiles,
  templates,
  initialTab = "home",
  onClose,
  onNewDoc,
  onOpenDoc,
  onOpenRecent,
  onRemoveRecent,
  onSave,
  onSaveAs,
  onImportVsdx,
  onExportVsdx,
  onExportDiagram,
  onOpenBom,
  onLoadTemplate,
  onOpenSettings,
}) => {
  const isFa = lang === "fa";
  const [tab, setTab] = useState<BackstageTab>(initialTab);
  const [search, setSearch] = useState("");
  const [pinned, setPinned] = useState<string[]>(() => loadPinned());
  const [savingNotice, setSavingNotice] = useState<string | null>(null);

  // Print state
  const [paperSize, setPaperSize] = useState<"A4" | "Letter" | "A3">("A4");
  const [orientation, setOrientation] = useState<"landscape" | "portrait">("landscape");
  const [printBg, setPrintBg] = useState<"light" | "dark" | "transparent">("light");
  const [fitToPage, setFitToPage] = useState<boolean>(true);
  const [showPrintHeader, setShowPrintHeader] = useState<boolean>(true);
  const [previewSvg, setPreviewSvg] = useState<string>("");
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Escape closes backstage
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Render crisp SVG preview whenever Print tab is active
  useEffect(() => {
    if (tab !== "print") return;
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    invoke<string>("render_diagram_svg", {
      doc,
      options: { background: printBg, watermark: false, padding: 36 },
    })
      .then((svg) => {
        if (!cancelled) {
          setPreviewSvg(svg);
          setPreviewLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewError(String(err));
          setPreviewLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tab, doc, printBg]);

  const togglePin = (path: string) => {
    setPinned((prev) => {
      const next = prev.includes(path) ? prev.filter((p) => p !== path) : [path, ...prev];
      savePinned(next);
      return next;
    });
  };

  const filteredRecent = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = recentFiles.filter((p) => !q || p.toLowerCase().includes(q));
    return [...list].sort((a, b) => {
      const pa = pinned.includes(a) ? 0 : 1;
      const pb = pinned.includes(b) ? 0 : 1;
      return pa - pb;
    });
  }, [recentFiles, pinned, search]);

  const activePage = doc.pages[doc.active_page_index] ?? doc.pages[0];
  const shapeCount = activePage?.shapes?.length ?? 0;
  const connectorCount = activePage?.connectors?.length ?? 0;

  const handleQuickSave = async () => {
    const ok = await onSave();
    if (ok) {
      setSavingNotice(isFa ? "سند با موفقیت ذخیره شد." : "Document saved successfully.");
      setTimeout(() => setSavingNotice(null), 2600);
    }
  };

  const handleTriggerPrint = () => {
    const styleId = "nodera-dynamic-print-page";
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@page { size: ${paperSize} ${orientation}; margin: 10mm; }`;
    window.print();
  };

  const sheetAspect = useMemo(() => {
    const base = paperSize === "Letter" ? 8.5 / 11 : 210 / 297;
    return orientation === "landscape" ? 1 / base : base;
  }, [paperSize, orientation]);

  const fileName = currentFilePath ? currentFilePath.split(/[\\/]/).pop() ?? doc.title : doc.title;

  return (
    <div className="backstage-overlay" dir={isFa ? "rtl" : "ltr"}>
      {/* Dedicated print-only sheet */}
      <div className={`nodera-print-root ${fitToPage ? "fit" : "actual"}`} aria-hidden="true">
        {showPrintHeader && (
          <div className="nodera-print-header">
            <span>{doc.title}</span>
            <span>Nodera v{appVersion}</span>
          </div>
        )}
        <div
          className="nodera-print-svg"
          dangerouslySetInnerHTML={{ __html: previewSvg }}
        />
      </div>

      {/* Office-style Backstage Rail */}
      <aside className="backstage-rail">
        <button className="backstage-back-btn" onClick={onClose} title={isFa ? "بازگشت به بوم (Esc)" : "Back to Canvas (Esc)"}>
          <span className="backstage-back-arrow">{isFa ? "→" : "←"}</span>
          <span>{isFa ? "بازگشت به بوم" : "Back"}</span>
        </button>

        <div className="backstage-brand-block">
          <img src={logoImg} alt="Nodera" />
          <div>
            <div className="backstage-brand-name">NODERA</div>
            <div className="backstage-brand-ver">v{appVersion}</div>
          </div>
        </div>

        <nav className="backstage-nav">
          <button className={`backstage-nav-item ${tab === "home" ? "active" : ""}`} onClick={() => setTab("home")}>
            <span className="bs-ico">⌂</span>
            <span>{isFa ? "خانه" : "Home"}</span>
          </button>
          <button className={`backstage-nav-item ${tab === "new" ? "active" : ""}`} onClick={() => setTab("new")}>
            <span className="bs-ico">＋</span>
            <span>{isFa ? "جدید" : "New"}</span>
          </button>
          <button className={`backstage-nav-item ${tab === "open" ? "active" : ""}`} onClick={() => setTab("open")}>
            <span className="bs-ico">📂</span>
            <span>{isFa ? "باز کردن" : "Open"}</span>
          </button>

          <div className="backstage-rail-sep" />

          <button className="backstage-nav-item" onClick={() => void handleQuickSave()}>
            <span className="bs-ico">💾</span>
            <span>{isFa ? "ذخیره" : "Save"}</span>
            {isDirty && <span className="bs-dot" />}
          </button>
          <button className={`backstage-nav-item ${tab === "saveAs" ? "active" : ""}`} onClick={() => setTab("saveAs")}>
            <span className="bs-ico">🗂</span>
            <span>{isFa ? "ذخیره با نام" : "Save As"}</span>
          </button>
          <button className={`backstage-nav-item ${tab === "print" ? "active" : ""}`} onClick={() => setTab("print")}>
            <span className="bs-ico">🖨</span>
            <span>{isFa ? "چاپ" : "Print"}</span>
          </button>
          <button className={`backstage-nav-item ${tab === "export" ? "active" : ""}`} onClick={() => setTab("export")}>
            <span className="bs-ico">⇪</span>
            <span>{isFa ? "خروجی" : "Export"}</span>
          </button>

          <div className="backstage-rail-sep" />

          <button className={`backstage-nav-item ${tab === "info" ? "active" : ""}`} onClick={() => setTab("info")}>
            <span className="bs-ico">ℹ</span>
            <span>{isFa ? "اطلاعات سند" : "Info"}</span>
          </button>
          <button
            className="backstage-nav-item"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
          >
            <span className="bs-ico">⚙</span>
            <span>{isFa ? "تنظیمات" : "Settings"}</span>
          </button>
        </nav>
      </aside>

      {/* Main Backstage Workspace */}
      <main className="backstage-main">
        {savingNotice && <div className="backstage-toast">{savingNotice}</div>}

        {/* HOME TAB */}
        {tab === "home" && (
          <div className="backstage-pane">
            <div className="backstage-header">
              <h1>{isFa ? "خوش آمدید به Nodera" : "Welcome to Nodera"}</h1>
              <p>
                {isFa
                  ? "یک نقشه جدید بسازید، از قالب‌های آماده شروع کنید یا آخرین فایل‌های خود را باز کنید."
                  : "Start a blank diagram, pick a template, or reopen your recent projects."}
              </p>
            </div>

            <div className="backstage-section-head">
              <h2>{isFa ? "شروع سریع" : "New"}</h2>
              <button className="backstage-link-btn" onClick={() => setTab("new")}>
                {isFa ? "همه قالب‌ها ←" : "More templates →"}
              </button>
            </div>

            <div className="backstage-template-grid">
              <button
                className="backstage-template-card blank"
                onClick={() => {
                  onNewDoc();
                  onClose();
                }}
              >
                <div className="bs-tpl-preview blank-preview">＋</div>
                <div className="bs-tpl-title">{isFa ? "سند خالی" : "Blank Diagram"}</div>
                <div className="bs-tpl-desc">{isFa ? "بوم تمیز برای طراحی آزاد" : "Clean canvas for a fresh start"}</div>
              </button>

              {templates.slice(0, 3).map((tpl) => (
                <button
                  key={tpl.id}
                  className="backstage-template-card"
                  onClick={() => {
                    void onLoadTemplate(tpl.id).then(() => onClose());
                  }}
                >
                  <div className="bs-tpl-preview">◈</div>
                  <div className="bs-tpl-title">{isFa ? tpl.name_fa : tpl.name_en}</div>
                  <div className="bs-tpl-desc">{(isFa ? tpl.description_fa : tpl.description_en) ?? tpl.category ?? (isFa ? 'قالب آماده Nodera' : 'Nodera template')}</div>
                </button>
              ))}
            </div>

            <div className="backstage-section-head" style={{ marginTop: 28 }}>
              <h2>{isFa ? "فایل‌های اخیر" : "Recent"}</h2>
              <input
                className="backstage-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isFa ? "جستجو در فایل‌های اخیر..." : "Search recent files..."}
              />
            </div>

            {filteredRecent.length === 0 ? (
              <div className="backstage-empty">
                {isFa
                  ? "هنوز فایل اخیری ثبت نشده است. برای باز کردن فایل از دکمه «باز کردن» استفاده کنید."
                  : "No recent files yet. Use Open to browse existing .nodera diagrams."}
              </div>
            ) : (
              <div className="backstage-recent-list">
                {filteredRecent.map((rf) => {
                  const name = rf.split(/[\\/]/).pop() ?? rf;
                  const isPinned = pinned.includes(rf);
                  return (
                    <div key={rf} className="backstage-recent-row">
                      <button
                        className="backstage-recent-open"
                        onClick={() => {
                          void onOpenRecent(rf).then(() => onClose());
                        }}
                      >
                        <span className="bs-file-badge">.nodera</span>
                        <div className="bs-file-meta">
                          <div className="bs-file-name">{name}</div>
                          <div className="bs-file-path" dir="ltr">{rf}</div>
                        </div>
                      </button>
                      <div className="backstage-recent-actions">
                        <button
                          className={`bs-icon-btn ${isPinned ? "pinned" : ""}`}
                          title={isFa ? (isPinned ? "برداشتن سنجاق" : "سنجاق کردن") : isPinned ? "Unpin" : "Pin"}
                          onClick={() => togglePin(rf)}
                        >
                          ★
                        </button>
                        <button
                          className="bs-icon-btn"
                          title={isFa ? "حذف از فهرست اخیر" : "Remove from recent"}
                          onClick={() => onRemoveRecent(rf)}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* NEW TAB */}
        {tab === "new" && (
          <div className="backstage-pane">
            <div className="backstage-header">
              <h1>{isFa ? "سند جدید و قالب‌ها" : "New Diagram & Templates"}</h1>
              <p>
                {isFa
                  ? "یک قالب آماده شبکه یا فلوچارت انتخاب کنید یا با یک بوم خالی شروع کنید."
                  : "Choose a ready-made network or diagram template, or start with a blank canvas."}
              </p>
            </div>

            <div className="backstage-template-grid">
              <button
                className="backstage-template-card blank"
                onClick={() => {
                  onNewDoc();
                  onClose();
                }}
              >
                <div className="bs-tpl-preview blank-preview">＋</div>
                <div className="bs-tpl-title">{isFa ? "سند خالی" : "Blank Diagram"}</div>
                <div className="bs-tpl-desc">{isFa ? "شروع از صفر با گرید فعلی" : "Start fresh with current grid"}</div>
              </button>

              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  className="backstage-template-card"
                  onClick={() => {
                    void onLoadTemplate(tpl.id).then(() => onClose());
                  }}
                >
                  <div className="bs-tpl-preview">◈</div>
                  <div className="bs-tpl-title">{isFa ? tpl.name_fa : tpl.name_en}</div>
                  <div className="bs-tpl-desc">{(isFa ? tpl.description_fa : tpl.description_en) ?? tpl.category ?? (isFa ? 'قالب آماده Nodera' : 'Nodera template')}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* OPEN TAB */}
        {tab === "open" && (
          <div className="backstage-pane">
            <div className="backstage-header">
              <h1>{isFa ? "باز کردن سند" : "Open"}</h1>
              <p>{isFa ? "فایل .nodera یا نقشه Visio (.vsdx) را از سیستم خود باز کنید." : "Open a .nodera file or import a Microsoft Visio (.vsdx) diagram."}</p>
            </div>

            <div className="backstage-action-cards">
              <button
                className="backstage-action-card primary"
                onClick={() => {
                  void onOpenDoc().then(() => onClose());
                }}
              >
                <span className="bs-ac-ico">📂</span>
                <div>
                  <div className="bs-ac-title">{isFa ? "مرور فایل‌های Nodera (.nodera)" : "Browse .nodera File"}</div>
                  <div className="bs-ac-desc">{isFa ? "باز کردن سند ذخیره‌شده از روی کامپیوتر" : "Open a saved diagram from this PC"}</div>
                </div>
              </button>

              <button
                className="backstage-action-card"
                onClick={() => {
                  void onImportVsdx().then(() => onClose());
                }}
              >
                <span className="bs-ac-ico">⇄</span>
                <div>
                  <div className="bs-ac-title">{isFa ? "ورود فایل Visio (.vsdx)" : "Import Microsoft Visio (.vsdx)"}</div>
                  <div className="bs-ac-desc">{isFa ? "تبدیل نقشه‌های Visio به سند قابل ویرایش Nodera" : "Convert Visio diagrams into editable Nodera docs"}</div>
                </div>
              </button>
            </div>

            <div className="backstage-section-head" style={{ marginTop: 26 }}>
              <h2>{isFa ? "فایل‌های اخیر" : "Recent Files"}</h2>
            </div>

            {filteredRecent.length === 0 ? (
              <div className="backstage-empty">{isFa ? "فایل اخیری موجود نیست." : "No recent files found."}</div>
            ) : (
              <div className="backstage-recent-list">
                {filteredRecent.map((rf) => {
                  const name = rf.split(/[\\/]/).pop() ?? rf;
                  return (
                    <div key={rf} className="backstage-recent-row">
                      <button
                        className="backstage-recent-open"
                        onClick={() => {
                          void onOpenRecent(rf).then(() => onClose());
                        }}
                      >
                        <span className="bs-file-badge">.nodera</span>
                        <div className="bs-file-meta">
                          <div className="bs-file-name">{name}</div>
                          <div className="bs-file-path" dir="ltr">{rf}</div>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SAVE AS TAB */}
        {tab === "saveAs" && (
          <div className="backstage-pane">
            <div className="backstage-header">
              <h1>{isFa ? "ذخیره و ذخیره با نام" : "Save & Save As"}</h1>
              <p>
                {currentFilePath
                  ? isFa
                    ? `مسیر فعلی: ${currentFilePath}`
                    : `Current location: ${currentFilePath}`
                  : isFa
                    ? "این سند هنوز روی دیسک ذخیره نشده است."
                    : "This document has not been saved to disk yet."}
              </p>
            </div>

            <div className="backstage-action-cards">
              <button className="backstage-action-card primary" onClick={() => void handleQuickSave()}>
                <span className="bs-ac-ico">💾</span>
                <div>
                  <div className="bs-ac-title">{isFa ? "ذخیره در مسیر فعلی" : "Save Current File"}</div>
                  <div className="bs-ac-desc">{isFa ? "ذخیره فوری تغییرات (Ctrl+S)" : "Save changes in place (Ctrl+S)"}</div>
                </div>
              </button>

              <button
                className="backstage-action-card"
                onClick={() => {
                  void onSaveAs().then((ok) => {
                    if (ok) {
                      setSavingNotice(isFa ? "سند در مسیر جدید ذخیره شد." : "Saved copy to new location.");
                      setTimeout(() => setSavingNotice(null), 2600);
                    }
                  });
                }}
              >
                <span className="bs-ac-ico">🗂</span>
                <div>
                  <div className="bs-ac-title">{isFa ? "ذخیره با نام جدید (.nodera)..." : "Save As (.nodera)..."}</div>
                  <div className="bs-ac-desc">{isFa ? "انتخاب نام و پوشه جدید روی سیستم" : "Choose a new filename and folder"}</div>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* PRINT TAB */}
        {tab === "print" && (
          <div className="backstage-pane backstage-print-layout">
            <div className="backstage-print-controls">
              <div className="backstage-header" style={{ marginBottom: 16 }}>
                <h1>{isFa ? "چاپ سند" : "Print"}</h1>
                <p>{fileName}</p>
              </div>

              <div className="bs-print-actions">
                <button className="btn active bs-print-primary" onClick={handleTriggerPrint} disabled={previewLoading}>
                  🖨 {isFa ? "چاپ سند" : "Print"}
                </button>
                <button
                  className="btn"
                  onClick={() => void onExportDiagram("pdf", printBg === "dark" ? "dark" : "light")}
                >
                  📄 {isFa ? "ذخیره به عنوان PDF" : "Save as PDF"}
                </button>
              </div>

              <div className="bs-print-field">
                <label>{isFa ? "اندازه کاغذ" : "Paper Size"}</label>
                <div className="bs-seg-row">
                  {(["A4", "Letter", "A3"] as const).map((sz) => (
                    <button
                      key={sz}
                      className={`btn ${paperSize === sz ? "active" : ""}`}
                      onClick={() => setPaperSize(sz)}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bs-print-field">
                <label>{isFa ? "جهت صفحه" : "Orientation"}</label>
                <div className="bs-seg-row">
                  <button
                    className={`btn ${orientation === "landscape" ? "active" : ""}`}
                    onClick={() => setOrientation("landscape")}
                  >
                    {isFa ? "افقی (Landscape)" : "Landscape"}
                  </button>
                  <button
                    className={`btn ${orientation === "portrait" ? "active" : ""}`}
                    onClick={() => setOrientation("portrait")}
                  >
                    {isFa ? "عمودی (Portrait)" : "Portrait"}
                  </button>
                </div>
              </div>

              <div className="bs-print-field">
                <label>{isFa ? "پس‌زمینه چاپ" : "Background"}</label>
                <div className="bs-seg-row">
                  <button
                    className={`btn ${printBg === "light" ? "active" : ""}`}
                    onClick={() => setPrintBg("light")}
                  >
                    {isFa ? "سفید (چاپ)" : "White"}
                  </button>
                  <button
                    className={`btn ${printBg === "dark" ? "active" : ""}`}
                    onClick={() => setPrintBg("dark")}
                  >
                    {isFa ? "تیره" : "Dark"}
                  </button>
                  <button
                    className={`btn ${printBg === "transparent" ? "active" : ""}`}
                    onClick={() => setPrintBg("transparent")}
                  >
                    {isFa ? "شفاف" : "Transparent"}
                  </button>
                </div>
              </div>

              <label className="bs-check-row">
                <input type="checkbox" checked={fitToPage} onChange={(e) => setFitToPage(e.target.checked)} />
                <span>{isFa ? "تناسب خودکار با صفحه (Fit to Page)" : "Fit diagram to page"}</span>
              </label>

              <label className="bs-check-row">
                <input
                  type="checkbox"
                  checked={showPrintHeader}
                  onChange={(e) => setShowPrintHeader(e.target.checked)}
                />
                <span>{isFa ? "نمایش عنوان سند در بالای صفحه" : "Show document title header"}</span>
              </label>
            </div>

            <div className="backstage-print-preview-stage">
              <div
                className={`backstage-print-sheet ${printBg === "dark" ? "dark-sheet" : "light-sheet"}`}
                style={{ aspectRatio: String(sheetAspect) }}
              >
                {showPrintHeader && (
                  <div className="bs-sheet-header">
                    <span>{doc.title}</span>
                    <span>Nodera v{appVersion}</span>
                  </div>
                )}
                <div className="bs-sheet-body">
                  {previewLoading ? (
                    <div className="bs-sheet-status">{isFa ? "در حال آماده‌سازی پیش‌نمایش..." : "Rendering print preview..."}</div>
                  ) : previewError ? (
                    <div className="bs-sheet-status">{previewError}</div>
                  ) : (
                    <div className="bs-sheet-svg" dangerouslySetInnerHTML={{ __html: previewSvg }} />
                  )}
                </div>
              </div>
              <div className="bs-preview-caption">
                {paperSize} · {orientation === "landscape" ? (isFa ? "افقی" : "Landscape") : isFa ? "عمودی" : "Portrait"}
              </div>
            </div>
          </div>
        )}

        {/* EXPORT TAB */}
        {tab === "export" && (
          <div className="backstage-pane">
            <div className="backstage-header">
              <h1>{isFa ? "خروجی گرفتن از سند" : "Export"}</h1>
              <p>{isFa ? "فرمت خروجی مورد نظر خود را انتخاب کنید." : "Export your active diagram in vector, raster, Visio, or BOM formats."}</p>
            </div>

            <div className="backstage-action-cards">
              <button className="backstage-action-card primary" onClick={() => void onExportDiagram("pdf", themeMode)}>
                <span className="bs-ac-ico">📄</span>
                <div>
                  <div className="bs-ac-title">PDF ({themeMode})</div>
                  <div className="bs-ac-desc">{isFa ? "خروجی برداری مناسب چاپ و اشتراک‌گذاری" : "Crisp vector PDF ready to share or print"}</div>
                </div>
              </button>
              <button className="backstage-action-card" onClick={() => void onExportDiagram("png", themeMode)}>
                <span className="bs-ac-ico">🖼</span>
                <div>
                  <div className="bs-ac-title">PNG ({themeMode})</div>
                  <div className="bs-ac-desc">{isFa ? "تصویر با کیفیت بالا با پس‌زمینه تم فعلی" : "High-resolution raster image with active theme"}</div>
                </div>
              </button>
              <button className="backstage-action-card" onClick={() => void onExportDiagram("png", "transparent")}>
                <span className="bs-ac-ico">◻</span>
                <div>
                  <div className="bs-ac-title">{isFa ? "PNG (پس‌زمینه شفاف)" : "PNG (Transparent)"}</div>
                  <div className="bs-ac-desc">{isFa ? "مناسب قرار دادن در اسلاید و مستندات" : "Ideal for slides and documentation"}</div>
                </div>
              </button>
              <button className="backstage-action-card" onClick={() => void onExportDiagram("svg", themeMode)}>
                <span className="bs-ac-ico">✦</span>
                <div>
                  <div className="bs-ac-title">SVG ({themeMode})</div>
                  <div className="bs-ac-desc">{isFa ? "فایل برداری مقیاس‌پذیر برای وب و ویرایشگرها" : "Scalable vector graphic for web & design tools"}</div>
                </div>
              </button>
              <button className="backstage-action-card" onClick={() => void onExportVsdx()}>
                <span className="bs-ac-ico">⇄</span>
                <div>
                  <div className="bs-ac-title">Microsoft Visio (.vsdx)</div>
                  <div className="bs-ac-desc">{isFa ? "خروجی سازگار با Microsoft Visio" : "Export compatible with Microsoft Visio"}</div>
                </div>
              </button>
              <button
                className="backstage-action-card"
                onClick={() => {
                  onClose();
                  void onOpenBom();
                }}
              >
                <span className="bs-ac-ico">▤</span>
                <div>
                  <div className="bs-ac-title">{isFa ? "لیست تجهیزات (BOM / Excel)" : "Bill of Materials (BOM)"}</div>
                  <div className="bs-ac-desc">{isFa ? "پیش‌نمایش و خروجی لیست تجهیزات شبکه" : "Preview and export network equipment BOM"}</div>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* INFO TAB */}
        {tab === "info" && (
          <div className="backstage-pane">
            <div className="backstage-header">
              <h1>{isFa ? "اطلاعات سند و برنامه" : "Document & App Info"}</h1>
              <p>{fileName}</p>
            </div>

            <div className="settings-card" style={{ maxWidth: 680 }}>
              <div className="info-row">
                <span>{isFa ? "عنوان سند" : "Title"}</span>
                <strong>{doc.title}</strong>
              </div>
              <div className="info-row">
                <span>{isFa ? "مسیر فایل" : "File Path"}</span>
                <span dir="ltr" style={{ fontSize: 12, opacity: 0.85 }}>
                  {currentFilePath ?? (isFa ? "ذخیره نشده" : "Not saved yet")}
                </span>
              </div>
              <div className="info-row">
                <span>{isFa ? "وضعیت ذخیره" : "Status"}</span>
                <span>{isDirty ? (isFa ? "تغییرات ذخیره‌نشده ●" : "Unsaved changes ●") : isFa ? "ذخیره‌شده ✓" : "Saved ✓"}</span>
              </div>
              <div className="info-row">
                <span>{isFa ? "حالت ویرایشگر" : "Editor Mode"}</span>
                <span>{editorMode === "network" ? (isFa ? "شبکه (Network)" : "Network") : isFa ? "نقشه (Diagram)" : "Diagram"}</span>
              </div>
              <div className="info-row">
                <span>{isFa ? "تعداد المان‌ها / اتصالات" : "Shapes / Connectors"}</span>
                <span>
                  {shapeCount} / {connectorCount} ({doc.pages.length} {isFa ? "صفحه" : "page(s)"})
                </span>
              </div>
              <div className="info-row">
                <span>{isFa ? "نسخه Nodera" : "Nodera Version"}</span>
                <strong style={{ fontFamily: "Exo 2, sans-serif" }}>v{appVersion}</strong>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
