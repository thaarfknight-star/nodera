import React, { useCallback, useEffect, useMemo, useState } from "react";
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

interface PrinterInfo {
  name: string;
  is_default: boolean;
  status: string;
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
  onExportStandaloneExe: () => Promise<void>;
  onExportNoderaView: () => Promise<void>;
  onExportInteractiveHtml: () => Promise<void>;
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

/** Parse 1-based page range string like "1-3, 5" into sorted unique 0-based indices. */
function parseCustomPageRange(input: string, totalPages: number): number[] {
  if (totalPages <= 0) return [];
  const out = new Set<number>();
  for (const part of input.split(",")) {
    const token = part.trim();
    if (!token) continue;
    if (token.includes("-")) {
      const [aStr, bStr] = token.split("-");
      const a = Math.max(1, Math.min(totalPages, parseInt(aStr.trim(), 10) || 1));
      const b = Math.max(1, Math.min(totalPages, parseInt(bStr.trim(), 10) || totalPages));
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let p = lo; p <= hi; p += 1) out.add(p - 1);
    } else {
      const n = parseInt(token, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= totalPages) {
        out.add(n - 1);
      }
    }
  }
  return Array.from(out).sort((x, y) => x - y);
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
  onExportStandaloneExe,
  onExportNoderaView,
  onExportInteractiveHtml,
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

  // Full Office-style Print controls
  const [printMarkup, setPrintMarkup] = useState<boolean>(false);
  const [printers, setPrinters] = useState<PrinterInfo[]>([
    { name: "Microsoft Print to PDF", is_default: true, status: "Ready" },
  ]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>("Microsoft Print to PDF");
  const [refreshingPrinters, setRefreshingPrinters] = useState<boolean>(false);
  const [copies, setCopies] = useState<number>(1);
  const [twoSided, setTwoSided] = useState<"default" | "one-sided" | "long-edge" | "short-edge">("default");
  const [grayscale, setGrayscale] = useState<boolean>(false);
  const [pageScope, setPageScope] = useState<"all" | "current" | "custom">("all");
  const [customRange, setCustomRange] = useState<string>("1");
  const [pageParity, setPageParity] = useState<"all" | "odd" | "even">("all");
  const [orientationMode, setOrientationMode] = useState<"auto" | "portrait" | "landscape">("auto");
  const [pagesPerSheet, setPagesPerSheet] = useState<1 | 2 | 4 | 6 | 9>(1);
  const [scaleToPaper, setScaleToPaper] = useState<"none" | "fit" | "A4" | "Letter" | "A3" | "A5" | "Legal">("none");
  const [printBg, setPrintBg] = useState<"light" | "dark">("light");

  // Multi-page SVG preview state
  const [renderedSvgs, setRenderedSvgs] = useState<string[]>([]);
  const [previewSheetIdx, setPreviewSheetIdx] = useState<number>(0);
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

  const loadPrinters = useCallback(async () => {
    setRefreshingPrinters(true);
    try {
      const list = await invoke<PrinterInfo[]>("list_system_printers");
      if (list && list.length > 0) {
        setPrinters(list);
        const def = list.find((p) => p.is_default) ?? list[0];
        setSelectedPrinter((prev) => (list.some((p) => p.name === prev) ? prev : def.name));
      }
    } catch {
      // keep fallback Microsoft Print to PDF
    } finally {
      setRefreshingPrinters(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "print") {
      void loadPrinters();
    }
  }, [tab, loadPrinters]);

  const totalPages = Math.max(1, doc.pages.length);

  // Compute selected 0-based page indices based on Pages + Parity dropdowns
  const selectedPageIndices = useMemo(() => {
    let base: number[];
    if (pageScope === "current") {
      base = [Math.max(0, Math.min(totalPages - 1, doc.active_page_index))];
    } else if (pageScope === "custom") {
      base = parseCustomPageRange(customRange, totalPages);
    } else {
      base = Array.from({ length: totalPages }, (_, i) => i);
    }
    if (pageParity === "odd") {
      return base.filter((idx) => (idx + 1) % 2 === 1);
    }
    if (pageParity === "even") {
      return base.filter((idx) => (idx + 1) % 2 === 0);
    }
    return base;
  }, [pageScope, customRange, pageParity, totalPages, doc.active_page_index]);

  // Render crisp SVG for every selected page whenever Print tab or selection changes
  useEffect(() => {
    if (tab !== "print") return;
    if (selectedPageIndices.length === 0) {
      setRenderedSvgs([]);
      setPreviewSheetIdx(0);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    invoke<string[]>("render_pages_svg", {
      doc,
      pageIndices: selectedPageIndices,
      options: { background: printBg, watermark: printMarkup, padding: 36 },
    })
      .then((svgs) => {
        if (!cancelled) {
          setRenderedSvgs(svgs);
          setPreviewSheetIdx(0);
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
  }, [tab, doc, selectedPageIndices, printBg, printMarkup]);

  // Group rendered SVGs into N-up sheets (1, 2, 4, 6, 9 per sheet)
  const sheets = useMemo(() => {
    const out: { pageNum: number; svg: string; title: string }[][] = [];
    for (let i = 0; i < renderedSvgs.length; i += pagesPerSheet) {
      const chunk: { pageNum: number; svg: string; title: string }[] = [];
      for (let j = i; j < Math.min(renderedSvgs.length, i + pagesPerSheet); j += 1) {
        const pageIdx = selectedPageIndices[j] ?? j;
        chunk.push({
          pageNum: pageIdx + 1,
          svg: renderedSvgs[j],
          title: doc.pages[pageIdx]?.name ?? `${doc.title} #${pageIdx + 1}`,
        });
      }
      out.push(chunk);
    }
    return out;
  }, [renderedSvgs, pagesPerSheet, selectedPageIndices, doc.pages, doc.title]);

  // Effective orientation (Auto detects from first SVG viewBox or width/height)
  const effectiveOrientation = useMemo<"landscape" | "portrait">(() => {
    if (orientationMode !== "auto") return orientationMode;
    const firstSvg = renderedSvgs[0] ?? "";
    const vb = firstSvg.match(/viewBox="[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)"/);
    if (vb) {
      const w = parseFloat(vb[1]);
      const h = parseFloat(vb[2]);
      if (w > 0 && h > 0) return w >= h ? "landscape" : "portrait";
    }
    return "landscape";
  }, [orientationMode, renderedSvgs]);

  const effectivePaper = useMemo<"A4" | "Letter" | "A3" | "A5" | "Legal">(() => {
    if (scaleToPaper === "A4" || scaleToPaper === "Letter" || scaleToPaper === "A3" || scaleToPaper === "A5" || scaleToPaper === "Legal") {
      return scaleToPaper;
    }
    return "A4";
  }, [scaleToPaper]);

  const sheetAspect = useMemo(() => {
    const base =
      effectivePaper === "Letter"
        ? 8.5 / 11
        : effectivePaper === "Legal"
          ? 8.5 / 14
          : 210 / 297;
    return effectiveOrientation === "landscape" ? 1 / base : base;
  }, [effectivePaper, effectiveOrientation]);

  const nupCols = pagesPerSheet === 1 ? 1 : pagesPerSheet === 2 ? 2 : pagesPerSheet === 4 ? 2 : 3;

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
    styleEl.textContent = `@page { size: ${effectivePaper} ${effectiveOrientation}; margin: 10mm; }`;
    window.print();
  };

  const fileName = currentFilePath ? currentFilePath.split(/[\\/]/).pop() ?? doc.title : doc.title;
  const currentSheet = sheets[Math.min(previewSheetIdx, Math.max(0, sheets.length - 1))] ?? [];
  const printedCopies = Math.max(1, Math.min(99, copies || 1));

  return (
    <div className="backstage-overlay" dir={isFa ? "rtl" : "ltr"}>
      {/* Dedicated print-only multi-sheet root */}
      <div
        className={`nodera-print-root ${scaleToPaper === "none" ? "actual" : "fit"} ${grayscale ? "grayscale" : ""}`}
        aria-hidden="true"
      >
        {Array.from({ length: printedCopies }).map((_, copyIdx) =>
          sheets.map((sheet, sIdx) => (
            <div key={`${copyIdx}-${sIdx}`} className="nodera-print-sheet">
              {printMarkup && (
                <div className="nodera-print-header">
                  <span>
                    {doc.title} — {selectedPrinter}
                    {twoSided !== "default" ? ` (${twoSided})` : ""}
                  </span>
                  <span>
                    Nodera v{appVersion} · {sIdx + 1}/{sheets.length}
                  </span>
                </div>
              )}
              <div
                className="nodera-print-grid"
                style={{ gridTemplateColumns: `repeat(${nupCols}, minmax(0, 1fr))` }}
              >
                {sheet.map((cell) => (
                  <div key={cell.pageNum} className="nodera-print-cell">
                    <div className="nodera-print-svg" dangerouslySetInnerHTML={{ __html: cell.svg }} />
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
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
                  <div className="bs-tpl-desc">
                    {(isFa ? tpl.description_fa : tpl.description_en) ?? tpl.category ?? (isFa ? "قالب آماده Nodera" : "Nodera template")}
                  </div>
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
                  <div className="bs-tpl-desc">
                    {(isFa ? tpl.description_fa : tpl.description_en) ?? tpl.category ?? (isFa ? "قالب آماده Nodera" : "Nodera template")}
                  </div>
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

        {/* FULL OFFICE-STYLE PRINT STUDIO */}
        {tab === "print" && (
          <div className="backstage-pane backstage-print-layout">
            <div className="backstage-print-controls">
              <h1 className="bs-print-title">{isFa ? "چاپ" : "Print"}</h1>

              {/* 1. Print Markup */}
              <label className="bs-check-row">
                <input
                  type="checkbox"
                  checked={printMarkup}
                  onChange={(e) => setPrintMarkup(e.target.checked)}
                />
                <span>{isFa ? "چاپ اطلاعات و نشانگرها (Print Markup)" : "Print Markup"}</span>
              </label>

              {/* 2. Primary Print Button */}
              <button
                className="bs-office-print-btn"
                onClick={handleTriggerPrint}
                disabled={previewLoading || selectedPageIndices.length === 0}
              >
                {isFa ? "چاپ" : "Print"}
              </button>

              {/* 3. Printer + Refresh printers */}
              <div className="bs-print-field">
                <label>{isFa ? "چاپگر (Printer)" : "Printer"}</label>
                <select
                  className="bs-select"
                  value={selectedPrinter}
                  onChange={(e) => setSelectedPrinter(e.target.value)}
                >
                  {printers.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                      {p.is_default ? (isFa ? " (پیش‌فرض)" : " (Default)") : ""}
                    </option>
                  ))}
                </select>
                <div>
                  <button
                    className="bs-outline-btn"
                    onClick={() => void loadPrinters()}
                    disabled={refreshingPrinters}
                  >
                    {refreshingPrinters
                      ? isFa
                        ? "در حال جستجو..."
                        : "Refreshing..."
                      : isFa
                        ? "تازه‌سازی چاپگرها"
                        : "Refresh printers"}
                  </button>
                </div>
              </div>

              {/* 4. Copies */}
              <div className="bs-inline-field">
                <label htmlFor="nodera-print-copies">{isFa ? "تعداد نسخه‌ها (Copies)" : "Copies"}</label>
                <input
                  id="nodera-print-copies"
                  className="bs-copies-input"
                  type="number"
                  min={1}
                  max={99}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Math.min(99, parseInt(e.target.value, 10) || 1)))}
                />
              </div>

              {/* 5. Two-sided printing */}
              <div className="bs-print-field">
                <label>{isFa ? "چاپ دورو (Two-sided printing)" : "Two-sided printing"}</label>
                <select
                  className="bs-select"
                  value={twoSided}
                  onChange={(e) => setTwoSided(e.target.value as typeof twoSided)}
                >
                  <option value="default">{isFa ? "پیش‌فرض چاپگر" : "Printer default"}</option>
                  <option value="one-sided">{isFa ? "چاپ یک‌رو" : "Print one-sided"}</option>
                  <option value="long-edge">{isFa ? "دورو (چرخش از لبه بلند)" : "Flip pages on long edge"}</option>
                  <option value="short-edge">{isFa ? "دورو (چرخش از لبه کوتاه)" : "Flip pages on short edge"}</option>
                </select>
              </div>

              {/* 6. Grayscale */}
              <label className="bs-check-row">
                <input
                  type="checkbox"
                  checked={grayscale}
                  onChange={(e) => setGrayscale(e.target.checked)}
                />
                <span>{isFa ? "چاپ سیاه و سفید (Grayscale)" : "Grayscale"}</span>
              </label>

              {/* 7. Save these pages as PDF... */}
              <button
                className="bs-pdf-full-btn"
                onClick={() => void onExportDiagram("pdf", printBg)}
              >
                {isFa ? "ذخیره این صفحات به عنوان PDF..." : "Save these pages as PDF..."}
              </button>

              {/* 8. Pages (Scope + Range + Parity) */}
              <div className="bs-print-field">
                <label>{isFa ? "صفحات (Pages)" : "Pages"}</label>
                <select
                  className="bs-select"
                  value={pageScope}
                  onChange={(e) => setPageScope(e.target.value as typeof pageScope)}
                >
                  <option value="all">{isFa ? "همه صفحات" : "All pages"}</option>
                  <option value="current">{isFa ? "فقط صفحه فعلی" : "Current page"}</option>
                  <option value="custom">{isFa ? "بازه دلخواه (مثلاً 1-3, 5)" : "Custom range"}</option>
                </select>

                {pageScope === "custom" && (
                  <input
                    className="bs-select"
                    type="text"
                    value={customRange}
                    onChange={(e) => setCustomRange(e.target.value)}
                    placeholder={isFa ? "مثلاً 1-2, 4" : "e.g. 1-2, 4"}
                    dir="ltr"
                  />
                )}

                <select
                  className="bs-select"
                  value={pageParity}
                  onChange={(e) => setPageParity(e.target.value as typeof pageParity)}
                >
                  <option value="all">{isFa ? "همه صفحات در بازه" : "All pages in the range"}</option>
                  <option value="odd">{isFa ? "فقط صفحات فرد" : "Odd pages only"}</option>
                  <option value="even">{isFa ? "فقط صفحات زوج" : "Even pages only"}</option>
                </select>
              </div>

              {/* 9. Orientation */}
              <div className="bs-print-field">
                <label>{isFa ? "جهت صفحه (Orientation)" : "Orientation"}</label>
                <select
                  className="bs-select"
                  value={orientationMode}
                  onChange={(e) => setOrientationMode(e.target.value as typeof orientationMode)}
                >
                  <option value="auto">{isFa ? "جهت خودکار (Auto)" : "Auto orientation"}</option>
                  <option value="portrait">{isFa ? "عمودی (Portrait)" : "Portrait"}</option>
                  <option value="landscape">{isFa ? "افقی (Landscape)" : "Landscape"}</option>
                </select>
              </div>

              {/* 10. Pages per sheet */}
              <div className="bs-print-field">
                <label>{isFa ? "صفحه در هر برگ (Pages per sheet)" : "Pages per sheet"}</label>
                <select
                  className="bs-select"
                  value={pagesPerSheet}
                  onChange={(e) => setPagesPerSheet(Number(e.target.value) as typeof pagesPerSheet)}
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={4}>4</option>
                  <option value={6}>6</option>
                  <option value={9}>9</option>
                </select>
              </div>

              {/* 11. Scale to paper size */}
              <div className="bs-print-field">
                <label>{isFa ? "مقیاس روی کاغذ (Scale to paper size)" : "Scale to paper size"}</label>
                <select
                  className="bs-select"
                  value={scaleToPaper}
                  onChange={(e) => setScaleToPaper(e.target.value as typeof scaleToPaper)}
                >
                  <option value="none">{isFa ? "بدون تغییر مقیاس (No Scaling)" : "No Scaling"}</option>
                  <option value="fit">{isFa ? "تناسب با صفحه (Fit to Page)" : "Fit to Page"}</option>
                  <option value="A4">A4 (210 × 297 mm)</option>
                  <option value="Letter">Letter (8.5 × 11 in)</option>
                  <option value="A3">A3 (297 × 420 mm)</option>
                  <option value="A5">A5 (148 × 210 mm)</option>
                  <option value="Legal">Legal (8.5 × 14 in)</option>
                </select>
              </div>

              {/* Background quick toggle */}
              <div className="bs-print-field">
                <label>{isFa ? "پس‌زمینه چاپ" : "Background"}</label>
                <div className="bs-seg-row">
                  <button
                    className={`btn ${printBg === "light" ? "active" : ""}`}
                    onClick={() => setPrintBg("light")}
                  >
                    {isFa ? "سفید (مناسب چاپ)" : "Print White"}
                  </button>
                  <button
                    className={`btn ${printBg === "dark" ? "active" : ""}`}
                    onClick={() => setPrintBg("dark")}
                  >
                    {isFa ? "تیره" : "Dark"}
                  </button>
                </div>
              </div>

              {/* 12. Live Page Count Summary */}
              <div className="bs-print-summary">
                {isFa
                  ? `${selectedPageIndices.length} از ${totalPages} صفحه چاپ می‌شود (${sheets.length} برگ × ${printedCopies} نسخه)`
                  : `${selectedPageIndices.length} of ${totalPages} pages will print (${sheets.length} sheet${sheets.length === 1 ? "" : "s"} × ${printedCopies})`}
              </div>
            </div>

            {/* Live Multi-Sheet Preview Stage */}
            <div className="backstage-print-preview-stage">
              <div
                className={`backstage-print-sheet ${printBg === "dark" ? "dark-sheet" : "light-sheet"} ${grayscale ? "grayscale" : ""}`}
                style={{ aspectRatio: String(sheetAspect) }}
              >
                {printMarkup && (
                  <div className="bs-sheet-header">
                    <span>{doc.title}</span>
                    <span>
                      Nodera v{appVersion} · {previewSheetIdx + 1}/{Math.max(1, sheets.length)}
                    </span>
                  </div>
                )}
                <div className="bs-sheet-body">
                  {previewLoading ? (
                    <div className="bs-sheet-status">{isFa ? "در حال آماده‌سازی پیش‌نمایش..." : "Rendering print preview..."}</div>
                  ) : previewError ? (
                    <div className="bs-sheet-status">{previewError}</div>
                  ) : currentSheet.length === 0 ? (
                    <div className="bs-sheet-status">{isFa ? "صفحه‌ای در این بازه انتخاب نشده است." : "No pages selected in this range."}</div>
                  ) : (
                    <div
                      className="bs-sheet-grid"
                      style={{ gridTemplateColumns: `repeat(${nupCols}, minmax(0, 1fr))` }}
                    >
                      {currentSheet.map((cell) => (
                        <div key={cell.pageNum} className="bs-sheet-cell">
                          <div className="bs-sheet-svg" dangerouslySetInnerHTML={{ __html: cell.svg }} />
                          {pagesPerSheet > 1 && (
                            <div className="bs-cell-num">{cell.pageNum}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="bs-preview-footer">
                {sheets.length > 1 && (
                  <div className="bs-sheet-pager">
                    <button
                      className="btn"
                      disabled={previewSheetIdx <= 0}
                      onClick={() => setPreviewSheetIdx((i) => Math.max(0, i - 1))}
                    >
                      {isFa ? "قبلی" : "Prev"}
                    </button>
                    <span>
                      {previewSheetIdx + 1} / {sheets.length}
                    </span>
                    <button
                      className="btn"
                      disabled={previewSheetIdx >= sheets.length - 1}
                      onClick={() => setPreviewSheetIdx((i) => Math.min(sheets.length - 1, i + 1))}
                    >
                      {isFa ? "بعدی" : "Next"}
                    </button>
                  </div>
                )}
                <div className="bs-preview-caption">
                  {selectedPrinter} · {effectivePaper} ·{" "}
                  {effectiveOrientation === "landscape" ? (isFa ? "افقی" : "Landscape") : isFa ? "عمودی" : "Portrait"}
                  {grayscale ? (isFa ? " · سیاه و سفید" : " · Grayscale") : ""}
                </div>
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
              <button className="backstage-action-card primary" onClick={() => void onExportStandaloneExe()}>
                <span className="bs-ac-ico">📦</span>
                <div>
                  <div className="bs-ac-title">
                    {isFa ? "فایل اجرایی مستقل فقط‌خواندنی (.exe)" : "Standalone Read-Only App (.exe)"}
                  </div>
                  <div className="bs-ac-desc">
                    {isFa
                      ? "یک فایل .exe مستقل بدون نیاز به نصب Nodera؛ بازشدن مستقیم در حالت قفل‌شده با تمام لایه‌ها، IPها و تست پینگ"
                      : "Self-contained Windows .exe with zero installation — opens locked in Read-Only Viewer Mode with layers, IP specs & Ping"}
                  </div>
                </div>
              </button>
              <button className="backstage-action-card primary" onClick={() => void onExportNoderaView()}>
                <span className="bs-ac-ico">🔒</span>
                <div>
                  <div className="bs-ac-title">
                    {isFa ? "نمایشگر فقط‌خواندنی Nodera (.noderaview)" : "Nodera Read-Only Viewer (.noderaview)"}
                  </div>
                  <div className="bs-ac-desc">
                    {isFa
                      ? "مشاهده کامل نقشه، لایه‌ها، IP/مشخصات تجهیزات و تست پینگ در Nodera بدون امکان ویرایش"
                      : "View full map, layers, equipment IP/specs & live Ping inside Nodera — editing locked"}
                  </div>
                </div>
              </button>
              <button className="backstage-action-card primary" onClick={() => void onExportInteractiveHtml()}>
                <span className="bs-ac-ico">🌐</span>
                <div>
                  <div className="bs-ac-title">
                    {isFa ? "نمایشگر کلاینت بدون نیاز به نصب (.html)" : "Client Read-Only Viewer (.html — No Install)"}
                  </div>
                  <div className="bs-ac-desc">
                    {isFa
                      ? "فایل مستقل فقط‌خواندنی با لایه‌ها، مشخصات تجهیزات و تست پینگ — بازشدن در هر مرورگر بدون نصب Nodera"
                      : "Standalone offline read-only viewer with layers, equipment specs & Ping — opens in any browser"}
                  </div>
                </div>
              </button>
              <button className="backstage-action-card" onClick={() => void onExportDiagram("pdf", themeMode)}>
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
