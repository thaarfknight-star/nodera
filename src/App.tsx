import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import React, { useEffect, useMemo, useRef, useState } from "react";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface FovConfig {
  enabled: boolean;
  angle_deg: number;
  range_meters: number;
  heading_deg: number;
  color_rgba: [number, number, number, number];
}

interface EquipmentMeta {
  display_name: string;
  ip_address: string;
  mac_address: string;
  model: string;
  brand: string;
  serial_number: string;
  location: string;
  vlan: string;
  active: boolean;
  rack_u_height: number | null;
  power_watts: number | null;
  notes: string;
}

interface ShapeStyle {
  fill: [number, number, number, number];
  stroke: [number, number, number, number];
  stroke_width: number;
  corner_radius: number;
  shadow: boolean;
  text_color: [number, number, number, number];
  font_size: number;
  font_family: string;
  use_theme_colors: boolean;
}

interface Shape {
  id: number;
  kind: "Rectangle" | "RoundedRect" | "Ellipse" | "Diamond" | "Text" | "Stencil";
  stencil_id: string | null;
  rect: Rect;
  rotation_deg: number;
  layer_id: number;
  group_id: number | null;
  text: string;
  style: ShapeStyle;
  meta: EquipmentMeta;
  fov: FovConfig | null;
}

interface Connector {
  id: number;
  kind: "Straight" | "Orthogonal" | "Curved";
  media: "Utp" | "Fiber" | "Serial" | "Wireless" | "Vpn" | "Power";
  from: { shape_id: number; port_id: string };
  to: { shape_id: number; port_id: string };
  label: string;
  speed_label: string;
  vlan: string;
  length_meters: number | null;
  color: [number, number, number, number];
  width: number;
}

interface Page {
  id: number;
  name: string;
  layers: { id: number; name: string; visible: boolean; locked: boolean }[];
  shapes: Shape[];
  connectors: Connector[];
  camera: { pan_x: number; pan_y: number; zoom: number };
}

interface DocumentModel {
  schema_version: number;
  title: string;
  pages: Page[];
  active_page_index: number;
  grid: {
    visible: boolean;
    snap_enabled: boolean;
    spacing: number;
    show_rulers: boolean;
    show_guides: boolean;
  };
  next_id: number;
}

interface StencilDef {
  id: string;
  name_en: string;
  name_fa: string;
  category: string;
  keywords: string[];
  default_size: { w: number; h: number };
  rack_units: number | null;
  default_watts: number | null;
  supports_fov: boolean;
  ports: { id: string; label: string; nx: number; ny: number; direction: string; kind: string }[];
}

const BRAND_ACCENTS = ["#168BFF", "#00E5E5", "#8B5CF6", "#D946EF"];

const DEFAULT_STYLE: ShapeStyle = {
  fill: [18, 22, 34, 240],
  stroke: [22, 139, 255, 255],
  stroke_width: 1.8,
  corner_radius: 10,
  shadow: false,
  text_color: [244, 247, 251, 255],
  font_size: 13,
  font_family: "Vazirmatn",
  use_theme_colors: false,
};

function createInitialDoc(): DocumentModel {
  return {
    schema_version: 1,
    title: "Network & CCTV Plan",
    active_page_index: 0,
    next_id: 20,
    grid: { visible: true, snap_enabled: true, spacing: 20, show_rulers: true, show_guides: true },
    pages: [
      {
        id: 1,
        name: "صفحه ۱ / Main",
        layers: [{ id: 1, name: "Layer 1", visible: true, locked: false }],
        camera: { pan_x: 60, pan_y: 40, zoom: 1 },
        shapes: [
          {
            id: 10,
            kind: "Stencil",
            stencil_id: "rack_12u",
            rect: { x: 60, y: 60, w: 240, h: 280 },
            rotation_deg: 0,
            layer_id: 1,
            group_id: null,
            text: "رک اتاق سرور ۱۲U",
            style: { ...DEFAULT_STYLE },
            meta: {
              display_name: "Main Rack",
              ip_address: "",
              mac_address: "",
              model: "19\" 12U",
              brand: "Nodera",
              serial_number: "",
              location: "Server Room",
              vlan: "",
              active: true,
              rack_u_height: 12,
              power_watts: 0,
              notes: "",
            },
            fov: null,
          },
          {
            id: 11,
            kind: "Stencil",
            stencil_id: "switch_24p_poe",
            rect: { x: 76, y: 104, w: 208, h: 42 },
            rotation_deg: 0,
            layer_id: 1,
            group_id: null,
            text: "سوئیچ ۲۴ پورت PoE+",
            style: { ...DEFAULT_STYLE },
            meta: {
              display_name: "SW-CORE-01",
              ip_address: "192.168.10.2",
              mac_address: "",
              model: "SG350-24P",
              brand: "Cisco",
              serial_number: "",
              location: "Server Room",
              vlan: "10,20",
              active: true,
              rack_u_height: 1,
              power_watts: 240,
              notes: "",
            },
            fov: null,
          },
          {
            id: 12,
            kind: "Stencil",
            stencil_id: "cam_bullet",
            rect: { x: 470, y: 110, w: 74, h: 44 },
            rotation_deg: 0,
            layer_id: 1,
            group_id: null,
            text: "دوربین ورودی ۱",
            style: { ...DEFAULT_STYLE },
            meta: {
              display_name: "CAM-01",
              ip_address: "192.168.20.11",
              mac_address: "",
              model: "DS-2CD2043G2",
              brand: "Hikvision",
              serial_number: "",
              location: "Main Gate",
              vlan: "20",
              active: true,
              rack_u_height: null,
              power_watts: 12,
              notes: "",
            },
            fov: {
              enabled: true,
              angle_deg: 92,
              range_meters: 18,
              heading_deg: 15,
              color_rgba: [0, 229, 229, 46],
            },
          },
        ],
        connectors: [
          {
            id: 15,
            kind: "Orthogonal",
            media: "Utp",
            from: { shape_id: 11, port_id: "SFP1" },
            to: { shape_id: 12, port_id: "eth_poe" },
            label: "",
            speed_label: "1G PoE",
            vlan: "20",
            length_meters: 24,
            color: [22, 139, 255, 255],
            width: 2,
          },
        ],
      },
    ],
  };
}

function toPersianDigits(s: string, enabled: boolean): string {
  if (!enabled) return s;
  const fa = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
  return s.replace(/\d/g, (d) => fa[Number(d)]);
}

function NoderaSymbol({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      <defs>
        <linearGradient id="ndBrandGrad" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#D946EF" />
          <stop offset="48%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#00E5E5" />
        </linearGradient>
      </defs>
      <g stroke="url(#ndBrandGrad)" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 22 L64 40 L64 16" />
        <path d="M16 88 L16 34 L74 56 L74 12" />
        <path d="M27 82 L27 47 L84 69 L84 8" />
        <path d="M38 76 L38 60 L84 79" />
      </g>
    </svg>
  );
}

export default function App() {
  const [doc, setDoc] = useState<DocumentModel>(createInitialDoc);
  const [undoStack, setUndoStack] = useState<DocumentModel[]>([]);
  const [redoStack, setRedoStack] = useState<DocumentModel[]>([]);
  const [stencils, setStencils] = useState<StencilDef[]>([]);
  const [themeStyle, setThemeStyle] = useState<"simple" | "gradient">("simple");
  const [themeMode, setThemeMode] = useState<"dark" | "light">("dark");
  const [accent, setAccent] = useState("#168BFF");
  const [persianDigits, setPersianDigits] = useState(true);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<string>("All");
  const [tool, setTool] = useState<string>("select");
  const [selectedId, setSelectedId] = useState<number | null>(12);
  const [connectFrom, setConnectFrom] = useState<number | null>(null);
  const [status, setStatus] = useState("آماده • Tauri v2 + Rust Core");
  const [exportBg, setExportBg] = useState<"dark" | "light" | "transparent">("dark");
  const [liveFlow, setLiveFlow] = useState(true);
  const [bomRows, setBomRows] = useState<
    { equipment_type: string; model: string; brand: string; quantity: number; total_watts: number; total_rack_u: number }[] | null
  >(null);
  const dragRef = useRef<{ id: number; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const panRef = useRef<{ startX: number; startY: number; origPanX: number; origPanY: number } | null>(null);

  const page = doc.pages[doc.active_page_index] ?? doc.pages[0];

  useEffect(() => {
    document.documentElement.setAttribute("data-theme-style", themeStyle);
    document.documentElement.setAttribute("data-theme-mode", themeMode);
    document.documentElement.style.setProperty("--nd-accent", accent);
  }, [themeStyle, themeMode, accent]);

  useEffect(() => {
    invoke<StencilDef[]>("get_builtin_stencils")
      .then(setStencils)
      .catch(() => {});
  }, []);

  const commitDoc = (next: DocumentModel) => {
    setUndoStack((u) => [...u.slice(-49), doc]);
    setRedoStack([]);
    setDoc(next);
  };

  const undo = () => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, doc]);
    setDoc(prev);
  };

  const redo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, doc]);
    setDoc(next);
  };

  const selectedShape = useMemo(
    () => page.shapes.find((s) => s.id === selectedId) ?? null,
    [page.shapes, selectedId],
  );

  const filteredStencils = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stencils.filter((st) => {
      if (catFilter !== "All" && st.category !== catFilter) return false;
      if (!q) return true;
      return (
        st.name_en.toLowerCase().includes(q) ||
        st.name_fa.includes(search.trim()) ||
        st.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [stencils, search, catFilter]);

  const updateSelected = (patch: Partial<Shape>) => {
    if (!selectedShape) return;
    const nextPages = doc.pages.map((p, i) =>
      i === doc.active_page_index
        ? { ...p, shapes: p.shapes.map((s) => (s.id === selectedShape.id ? { ...s, ...patch } : s)) }
        : p,
    );
    setDoc({ ...doc, pages: nextPages });
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (tool === "select" || tool === "connect") return;
    const bounds = e.currentTarget.getBoundingClientRect();
    const wx = (e.clientX - bounds.left - page.camera.pan_x) / page.camera.zoom;
    const wy = (e.clientY - bounds.top - page.camera.pan_y) / page.camera.zoom;
    const snap = (v: number) => (doc.grid.snap_enabled ? Math.round(v / doc.grid.spacing) * doc.grid.spacing : v);

    const st = stencils.find((s) => s.id === tool);
    const id = doc.next_id;
    const w = st ? st.default_size.w : 140;
    const h = st ? st.default_size.h : 72;
    const newShape: Shape = {
      id,
      kind: st ? "Stencil" : "RoundedRect",
      stencil_id: st ? st.id : null,
      rect: { x: snap(wx - w / 2), y: snap(wy - h / 2), w, h },
      rotation_deg: 0,
      layer_id: 1,
      group_id: null,
      text: st ? st.name_fa : "گره جدید",
      style: { ...DEFAULT_STYLE },
      meta: {
        display_name: st ? st.name_en : "Node",
        ip_address: "",
        mac_address: "",
        model: "",
        brand: "",
        serial_number: "",
        location: "",
        vlan: "",
        active: true,
        rack_u_height: st?.rack_units ?? null,
        power_watts: st?.default_watts ?? null,
        notes: "",
      },
      fov: st?.supports_fov
        ? { enabled: true, angle_deg: 90, range_meters: 15, heading_deg: 0, color_rgba: [0, 229, 229, 46] }
        : null,
    };

    const nextPages = doc.pages.map((p, i) =>
      i === doc.active_page_index ? { ...p, shapes: [...p.shapes, newShape] } : p,
    );
    commitDoc({ ...doc, next_id: id + 1, pages: nextPages });
    setSelectedId(id);
    setTool("select");
  };

  const handleShapePointerDown = (e: React.PointerEvent, s: Shape) => {
    e.stopPropagation();
    if (tool === "connect") {
      if (connectFrom === null) {
        setConnectFrom(s.id);
        setStatus("تجهیز مبدا انتخاب شد — روی مقصد کلیک کنید");
      } else if (connectFrom !== s.id) {
        const cid = doc.next_id;
        const conn: Connector = {
          id: cid,
          kind: "Orthogonal",
          media: "Utp",
          from: { shape_id: connectFrom, port_id: "right" },
          to: { shape_id: s.id, port_id: "left" },
          label: "",
          speed_label: "1G",
          vlan: "",
          length_meters: null,
          color: [22, 139, 255, 255],
          width: 2,
        };
        const nextPages = doc.pages.map((p, i) =>
          i === doc.active_page_index ? { ...p, connectors: [...p.connectors, conn] } : p,
        );
        commitDoc({ ...doc, next_id: cid + 1, pages: nextPages });
        setConnectFrom(null);
        setTool("select");
        setStatus("لینک هوشمند متصل شد");
      }
      return;
    }
    setSelectedId(s.id);
    dragRef.current = { id: s.id, startX: e.clientX, startY: e.clientY, origX: s.rect.x, origY: s.rect.y };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current) {
      const d = dragRef.current;
      const dx = (e.clientX - d.startX) / page.camera.zoom;
      const dy = (e.clientY - d.startY) / page.camera.zoom;
      const nextPages = doc.pages.map((p, i) =>
        i === doc.active_page_index
          ? {
              ...p,
              shapes: p.shapes.map((s) =>
                s.id === d.id ? { ...s, rect: { ...s.rect, x: d.origX + dx, y: d.origY + dy } } : s,
              ),
            }
          : p,
      );
      setDoc({ ...doc, pages: nextPages });
    } else if (panRef.current) {
      const p0 = panRef.current;
      const nextPages = doc.pages.map((p, i) =>
        i === doc.active_page_index
          ? { ...p, camera: { ...p.camera, pan_x: p0.origPanX + (e.clientX - p0.startX), pan_y: p0.origPanY + (e.clientY - p0.startY) } }
          : p,
      );
      setDoc({ ...doc, pages: nextPages });
    }
  };

  const handleSvgPointerUp = () => {
    dragRef.current = null;
    panRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    const nextZoom = Math.max(0.2, Math.min(4.5, page.camera.zoom * factor));
    const nextPages = doc.pages.map((p, i) =>
      i === doc.active_page_index ? { ...p, camera: { ...p.camera, zoom: nextZoom } } : p,
    );
    setDoc({ ...doc, pages: nextPages });
  };

  const runCheckUpdates = async () => {
    setStatus("Checking updates via tauri-plugin-updater...");
    try {
      const res = await invoke<{ update_available: boolean; available_version?: string; error?: string }>(
        "check_updates",
      );
      if (res.update_available) {
        setStatus(`Update v${res.available_version} available!`);
      } else if (res.error) {
        setStatus(`Updater: ${res.error}`);
      } else {
        setStatus("Nodera is up to date.");
      }
    } catch (err) {
      setStatus(String(err));
    }
  };

  const win = getCurrentWindow();

  return (
    <div className="nd-shell">
      {/* 1. Custom Branded Desktop Title Bar */}
      <header className="nd-titlebar" data-tauri-drag-region>
        <div className="nd-brand" data-tauri-drag-region>
          <NoderaSymbol size={24} />
          <span className="nd-brand-name">NODERA</span>
          <span className="nd-brand-tagline">Think. Connect. Visualize.</span>
        </div>

        <div className="nd-toolbar">
          <button
            className="nd-btn"
            onClick={() =>
              invoke<[string, DocumentModel] | null>("open_nodera_dialog")
                .then((r) => {
                  if (r) {
                    setDoc(r[1]);
                    setStatus(`Opened ${r[0]}`);
                  }
                })
                .catch((e) => setStatus(String(e)))
            }
          >
            Open .nodera
          </button>
          <button
            className="nd-btn primary"
            onClick={() =>
              invoke<string | null>("save_nodera_dialog", { doc })
                .then((p) => p && setStatus(`Saved ${p}`))
                .catch((e) => setStatus(String(e)))
            }
          >
            Save
          </button>
          <button
            className="nd-btn"
            onClick={() =>
              invoke<[string, DocumentModel] | null>("import_vsdx_dialog")
                .then((r) => {
                  if (r) {
                    setDoc(r[1]);
                    setStatus(`Imported VSDX: ${r[0]}`);
                  }
                })
                .catch((e) => setStatus(String(e)))
            }
          >
            Import .vsdx
          </button>
          <button
            className="nd-btn"
            onClick={() =>
              invoke<string | null>("export_vsdx_dialog", { doc })
                .then((p) => p && setStatus(`Exported VSDX: ${p}`))
                .catch((e) => setStatus(String(e)))
            }
          >
            Export .vsdx
          </button>
          {(["svg", "png", "pdf"] as const).map((fmt) => (
            <button
              key={fmt}
              className="nd-btn"
              onClick={() =>
                invoke<string | null>("export_diagram_dialog", {
                  doc,
                  format: fmt,
                  options: { background: exportBg, watermark: false, padding: 40 },
                })
                  .then((p) => p && setStatus(`Exported ${fmt.toUpperCase()}: ${p}`))
                  .catch((e) => setStatus(String(e)))
              }
            >
              {fmt.toUpperCase()}
            </button>
          ))}
          <button
            className="nd-btn"
            onClick={() =>
              invoke<string | null>("export_bom_dialog", { doc, format: "xlsx" })
                .then((p) => p && setStatus(`BOM Excel: ${p}`))
                .catch((e) => setStatus(String(e)))
            }
          >
            BOM .xlsx
          </button>
          <button
            className="nd-btn"
            onClick={() =>
              invoke<string | null>("export_bom_dialog", { doc, format: "csv" })
                .then((p) => p && setStatus(`BOM CSV: ${p}`))
                .catch((e) => setStatus(String(e)))
            }
          >
            BOM .csv
          </button>
          <button className="nd-btn" onClick={undo} disabled={!undoStack.length}>
            Undo
          </button>
          <button className="nd-btn" onClick={redo} disabled={!redoStack.length}>
            Redo
          </button>
          <button className="nd-btn" onClick={runCheckUpdates}>
            Updates
          </button>
        </div>

        <div className="nd-win-controls">
          <button className="nd-win-btn" onClick={() => win.minimize()}>
            —
          </button>
          <button className="nd-win-btn" onClick={() => win.toggleMaximize()}>
            □
          </button>
          <button className="nd-win-btn close" onClick={() => win.close()}>
            ✕
          </button>
        </div>
      </header>

      {/* 2. Main 3-Pane Workspace */}
      <div className="nd-workspace">
        {/* Left Equipment & Tools Sidebar */}
        <aside className="nd-sidebar">
          <div className="nd-section-title">Tools • ابزارها</div>
          <div className="nd-chip-row">
            <button className={`nd-chip ${tool === "select" ? "active" : ""}`} onClick={() => setTool("select")}>
              Select
            </button>
            <button
              className={`nd-chip ${tool === "connect" ? "active" : ""}`}
              onClick={() => {
                setTool("connect");
                setConnectFrom(null);
              }}
            >
              Connect UTP
            </button>
            <button className={`nd-chip ${tool === "basic" ? "active" : ""}`} onClick={() => setTool("basic")}>
              + Box
            </button>
          </div>

          <div className="nd-section-title">Theme • تم و ظاهر</div>
          <div className="nd-chip-row">
            <button
              className={`nd-chip ${themeStyle === "simple" ? "active" : ""}`}
              onClick={() => setThemeStyle("simple")}
            >
              Simple
            </button>
            <button
              className={`nd-chip ${themeStyle === "gradient" ? "active" : ""}`}
              onClick={() => setThemeStyle("gradient")}
            >
              Gradient
            </button>
            <button
              className="nd-chip"
              onClick={() => setThemeMode((m) => (m === "dark" ? "light" : "dark"))}
            >
              {themeMode === "dark" ? "Dark" : "Light"}
            </button>
          </div>
          <div className="nd-chip-row">
            {BRAND_ACCENTS.map((c) => (
              <button
                key={c}
                className={`nd-accent-dot ${accent === c ? "active" : ""}`}
                style={{ background: c }}
                onClick={() => setAccent(c)}
                title={c}
              />
            ))}
          </div>

          <div className="nd-section-title">Templates • الگوهای آماده</div>
          <div className="nd-chip-row">
            {[
              ["building_cctv", "CCTV"],
              ["office_lan_vlan", "LAN VLAN"],
              ["server_room_racks", "Rack 42U"],
              ["multifloor_wifi", "Wi-Fi"],
            ].map(([tid, lbl]) => (
              <button
                key={tid}
                className="nd-chip"
                onClick={() =>
                  invoke<DocumentModel>("load_template", { templateId: tid })
                    .then((d) => {
                      commitDoc(d);
                      setSelectedId(null);
                      setStatus(`Template loaded: ${lbl}`);
                    })
                    .catch((e) => setStatus(String(e)))
                }
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="nd-section-title">Equipment Library • تجهیزات</div>
          <input
            className="nd-input"
            placeholder="جستجو (سوئیچ / Rack / دوربین)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            dir="auto"
          />
          <div className="nd-chip-row">
            {[
              ["All", "همه"],
              ["RackInfrastructure", "رک"],
              ["ActiveNetwork", "شبکه"],
              ["CctvSecurity", "CCTV"],
              ["AccessControl", "تردد"],
              ["ServerStorage", "سرور"],
              ["Endpoints", "انتهایی"],
            ].map(([id, lbl]) => (
              <button
                key={id}
                className={`nd-chip ${catFilter === id ? "active" : ""}`}
                onClick={() => setCatFilter(id)}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {filteredStencils.map((st) => (
              <button
                key={st.id}
                className={`nd-stencil-card ${tool === st.id ? "active" : ""}`}
                onClick={() => setTool(st.id)}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>{st.name_en}</div>
                  <div style={{ fontSize: 11, color: "var(--nd-muted)" }} dir="rtl">
                    {st.name_fa}
                  </div>
                </div>
                {st.rack_units && <span style={{ fontSize: 10.5, color: "var(--nd-cyan)" }}>{st.rack_units}U</span>}
              </button>
            ))}
          </div>
        </aside>

        {/* Center Interactive SVG Vector Canvas */}
        <main className="nd-canvas-wrap">
          <svg
            width="100%"
            height="100%"
            onClick={handleCanvasClick}
            onPointerDown={(e) => {
              if (e.button === 1 || e.altKey) {
                panRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origPanX: page.camera.pan_x,
                  origPanY: page.camera.pan_y,
                };
              } else {
                setSelectedId(null);
              }
            }}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onWheel={handleWheel}
          >
            <defs>
              <pattern
                id="ndGrid"
                width={doc.grid.spacing * page.camera.zoom}
                height={doc.grid.spacing * page.camera.zoom}
                patternUnits="userSpaceOnUse"
                x={page.camera.pan_x % (doc.grid.spacing * page.camera.zoom)}
                y={page.camera.pan_y % (doc.grid.spacing * page.camera.zoom)}
              >
                <path
                  d={`M ${doc.grid.spacing * page.camera.zoom} 0 L 0 0 0 ${doc.grid.spacing * page.camera.zoom}`}
                  fill="none"
                  stroke="var(--nd-grid)"
                  strokeWidth="1"
                />
              </pattern>
            </defs>

            {doc.grid.visible && <rect width="100%" height="100%" fill="url(#ndGrid)" />}

            <g transform={`translate(${page.camera.pan_x}, ${page.camera.pan_y}) scale(${page.camera.zoom})`}>
              {/* FOV Cones */}
              {page.shapes.map((s) => {
                if (!s.fov?.enabled) return null;
                const cx = s.rect.x + s.rect.w / 2;
                const cy = s.rect.y + s.rect.h / 2;
                const r = Math.min(420, Math.max(30, s.fov.range_meters * 12));
                const half = ((s.fov.angle_deg * 0.5) * Math.PI) / 180;
                const hd = (s.fov.heading_deg * Math.PI) / 180;
                const x0 = cx + Math.cos(hd - half) * r;
                const y0 = cy + Math.sin(hd - half) * r;
                const x1 = cx + Math.cos(hd + half) * r;
                const y1 = cy + Math.sin(hd + half) * r;
                const large = s.fov.angle_deg > 180 ? 1 : 0;
                return (
                  <path
                    key={`fov-${s.id}`}
                    d={`M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`}
                    fill={`rgba(${s.fov.color_rgba[0]},${s.fov.color_rgba[1]},${s.fov.color_rgba[2]},${s.fov.color_rgba[3] / 255})`}
                    stroke="#00E5E5"
                    strokeWidth={1}
                  />
                );
              })}

              {/* Smart Orthogonal Connectors */}
              {page.connectors.map((c) => {
                const s1 = page.shapes.find((s) => s.id === c.from.shape_id);
                const s2 = page.shapes.find((s) => s.id === c.to.shape_id);
                if (!s1 || !s2) return null;
                const x1 = s1.rect.x + s1.rect.w;
                const y1 = s1.rect.y + s1.rect.h / 2;
                const x2 = s2.rect.x;
                const y2 = s2.rect.y + s2.rect.h / 2;
                const mx = (x1 + x2) / 2;
                const pts = `${x1},${y1} ${mx},${y1} ${mx},${y2} ${x2},${y2}`;
                const lbl = toPersianDigits(
                  [c.speed_label, c.vlan ? `VLAN ${c.vlan}` : "", c.length_meters ? `${c.length_meters}m` : ""]
                    .filter(Boolean)
                    .join(" • "),
                  persianDigits,
                );
                return (
                  <g key={c.id}>
                    <polyline
                      points={pts}
                      fill="none"
                      stroke={`rgb(${c.color[0]},${c.color[1]},${c.color[2]})`}
                      strokeWidth={c.width}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.85}
                    />
                    {liveFlow && (
                      <polyline
                        points={pts}
                        fill="none"
                        stroke="#00E5E5"
                        strokeWidth={Math.max(1.5, c.width * 0.8)}
                        strokeLinecap="round"
                        className="nd-link-flow"
                      />
                    )}
                    {lbl && (
                      <text x={mx} y={(y1 + y2) / 2 - 8} textAnchor="middle" fill="var(--nd-muted)" fontSize="11">
                        {lbl}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Shapes & Vector Equipment */}
              {page.shapes.map((s) => {
                const isSel = s.id === selectedId;
                const isRack = s.stencil_id?.startsWith("rack_");
                const isCam = s.stencil_id?.startsWith("cam_");
                const isSwitch = s.stencil_id?.startsWith("switch_") || s.stencil_id === "nvr_16ch";
                const strokeCol = isSel ? "var(--nd-cyan)" : isCam ? "#00E5E5" : "var(--nd-accent)";
                return (
                  <g
                    key={s.id}
                    onPointerDown={(e) => handleShapePointerDown(e, s)}
                    style={{ cursor: "grab" }}
                  >
                    <rect
                      x={s.rect.x}
                      y={s.rect.y}
                      width={s.rect.w}
                      height={s.rect.h}
                      rx={isCam ? s.rect.h / 2 : 7}
                      fill={isRack ? "rgba(12,15,24,0.82)" : "rgba(20,25,38,0.94)"}
                      stroke={strokeCol}
                      strokeWidth={isSel ? 2.4 : 1.5}
                    />
                    {/* LOD detail: LED + numbered ports when zoomed >= 0.65 */}
                    {page.camera.zoom >= 0.65 && (
                      <circle
                        cx={s.rect.x + 12}
                        cy={s.rect.y + 12}
                        r={3.5}
                        fill={s.meta.active ? "#34D399" : "#EF4444"}
                      />
                    )}
                    {isSwitch && page.camera.zoom >= 0.65 && (
                      <g>
                        {Array.from({ length: 12 }).map((_, pi) => (
                          <rect
                            key={pi}
                            x={s.rect.x + 26 + pi * 13}
                            y={s.rect.y + s.rect.h - 16}
                            width={9}
                            height={9}
                            rx={1.5}
                            fill="#090B12"
                            stroke="#4E5C7A"
                            strokeWidth={0.8}
                          />
                        ))}
                      </g>
                    )}
                    {isCam && (
                      <circle
                        cx={s.rect.x + s.rect.w * 0.72}
                        cy={s.rect.y + s.rect.h * 0.5}
                        r={9}
                        fill="#050609"
                        stroke="#00E5E5"
                        strokeWidth={1.6}
                      />
                    )}
                    <text
                      x={s.rect.x + s.rect.w / 2}
                      y={s.stencil_id ? s.rect.y + s.rect.h + 16 : s.rect.y + s.rect.h / 2 + 4}
                      textAnchor="middle"
                      fill="var(--nd-text)"
                      fontSize="12"
                      fontWeight="600"
                    >
                      {toPersianDigits(s.text, persianDigits)}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
          <div className="nd-floating-dock">
            <button
              className="nd-btn"
              onClick={() =>
                setDoc({
                  ...doc,
                  pages: doc.pages.map((p, i) =>
                    i === doc.active_page_index
                      ? { ...p, camera: { ...p.camera, zoom: Math.max(0.25, p.camera.zoom / 1.15) } }
                      : p,
                  ),
                })
              }
            >
              −
            </button>
            <button
              className="nd-btn"
              onClick={() =>
                setDoc({
                  ...doc,
                  pages: doc.pages.map((p, i) =>
                    i === doc.active_page_index ? { ...p, camera: { pan_x: 60, pan_y: 40, zoom: 1 } } : p,
                  ),
                })
              }
            >
              {toPersianDigits(`${Math.round(page.camera.zoom * 100)}%`, persianDigits)}
            </button>
            <button
              className="nd-btn"
              onClick={() =>
                setDoc({
                  ...doc,
                  pages: doc.pages.map((p, i) =>
                    i === doc.active_page_index
                      ? { ...p, camera: { ...p.camera, zoom: Math.min(4.0, p.camera.zoom * 1.15) } }
                      : p,
                  ),
                })
              }
            >
              +
            </button>
            <button
              className={`nd-chip ${liveFlow ? "active" : ""}`}
              onClick={() => setLiveFlow((v) => !v)}
            >
              {liveFlow ? "⚡ Flow ON" : "Flow OFF"}
            </button>
            <button
              className="nd-btn primary"
              onClick={() =>
                invoke<
                  { equipment_type: string; model: string; brand: string; quantity: number; total_watts: number; total_rack_u: number }[]
                >("get_bom_preview", { doc })
                  .then(setBomRows)
                  .catch((e) => setStatus(String(e)))
              }
            >
              BOM Table
            </button>
          </div>
        </main>

        {/* Right Properties Inspector */}
        <aside className="nd-inspector">
          <div className="nd-section-title">Properties • ویژگی‌ها</div>
          {selectedShape ? (
            <>
              <label style={{ fontSize: 11.5, color: "var(--nd-muted)" }}>Label (فارسی / English)</label>
              <input
                className="nd-input"
                dir="auto"
                value={selectedShape.text}
                onChange={(e) => updateSelected({ text: e.target.value })}
              />
              <div className="nd-prop-row">
                <span>IP</span>
                <input
                  className="nd-input"
                  style={{ width: 150 }}
                  value={selectedShape.meta.ip_address}
                  onChange={(e) =>
                    updateSelected({ meta: { ...selectedShape.meta, ip_address: e.target.value } })
                  }
                />
              </div>
              <div className="nd-prop-row">
                <span>VLAN</span>
                <input
                  className="nd-input"
                  style={{ width: 150 }}
                  value={selectedShape.meta.vlan}
                  onChange={(e) =>
                    updateSelected({ meta: { ...selectedShape.meta, vlan: e.target.value } })
                  }
                />
              </div>
              <div className="nd-prop-row">
                <span>Model</span>
                <input
                  className="nd-input"
                  style={{ width: 150 }}
                  value={selectedShape.meta.model}
                  onChange={(e) =>
                    updateSelected({ meta: { ...selectedShape.meta, model: e.target.value } })
                  }
                />
              </div>
              <label className="nd-prop-row">
                <span>Active LED</span>
                <input
                  type="checkbox"
                  checked={selectedShape.meta.active}
                  onChange={(e) =>
                    updateSelected({ meta: { ...selectedShape.meta, active: e.target.checked } })
                  }
                />
              </label>

              {selectedShape.fov && (
                <>
                  <div className="nd-section-title" style={{ marginTop: 8 }}>
                    CCTV FOV Cone • مخروط دید
                  </div>
                  <label className="nd-prop-row">
                    <span>Show FOV</span>
                    <input
                      type="checkbox"
                      checked={selectedShape.fov.enabled}
                      onChange={(e) =>
                        updateSelected({ fov: { ...selectedShape.fov!, enabled: e.target.checked } })
                      }
                    />
                  </label>
                  <label style={{ fontSize: 11.5 }}>
                    Angle ({selectedShape.fov.angle_deg}°)
                    <input
                      type="range"
                      min={15}
                      max={360}
                      value={selectedShape.fov.angle_deg}
                      onChange={(e) =>
                        updateSelected({ fov: { ...selectedShape.fov!, angle_deg: Number(e.target.value) } })
                      }
                      style={{ width: "100%" }}
                    />
                  </label>
                  <label style={{ fontSize: 11.5 }}>
                    Range ({selectedShape.fov.range_meters}m)
                    <input
                      type="range"
                      min={3}
                      max={60}
                      value={selectedShape.fov.range_meters}
                      onChange={(e) =>
                        updateSelected({ fov: { ...selectedShape.fov!, range_meters: Number(e.target.value) } })
                      }
                      style={{ width: "100%" }}
                    />
                  </label>
                  <label style={{ fontSize: 11.5 }}>
                    Heading ({selectedShape.fov.heading_deg}°)
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={selectedShape.fov.heading_deg}
                      onChange={(e) =>
                        updateSelected({ fov: { ...selectedShape.fov!, heading_deg: Number(e.target.value) } })
                      }
                      style={{ width: "100%" }}
                    />
                  </label>
                </>
              )}
            </>
          ) : (
            <div style={{ fontSize: 12, color: "var(--nd-muted)" }}>
              یک تجهیز یا شکل را روی بوم انتخاب کنید.
            </div>
          )}

          <div className="nd-section-title" style={{ marginTop: 12 }}>
            Export Options • تنظیمات خروجی
          </div>
          <div className="nd-chip-row">
            {(["dark", "light", "transparent"] as const).map((bg) => (
              <button
                key={bg}
                className={`nd-chip ${exportBg === bg ? "active" : ""}`}
                onClick={() => setExportBg(bg)}
              >
                {bg}
              </button>
            ))}
          </div>
          <label className="nd-prop-row">
            <span>ارقام فارسی (۱۲۳)</span>
            <input
              type="checkbox"
              checked={persianDigits}
              onChange={(e) => setPersianDigits(e.target.checked)}
            />
          </label>
        </aside>
      </div>

      {/* 3. Multi-Page & Status Bar */}
      <footer className="nd-statusbar">
        <div className="nd-pages">
          {doc.pages.map((p, idx) => (
            <button
              key={p.id}
              className={`nd-chip ${idx === doc.active_page_index ? "active" : ""}`}
              onClick={() => {
                setDoc({ ...doc, active_page_index: idx });
                setSelectedId(null);
              }}
            >
              {p.name}
            </button>
          ))}
          <button
            className="nd-chip"
            onClick={() => {
              const id = doc.next_id;
              const n = doc.pages.length + 1;
              commitDoc({
                ...doc,
                next_id: id + 1,
                active_page_index: doc.pages.length,
                pages: [
                  ...doc.pages,
                  {
                    id,
                    name: `صفحه ${n} / Page ${n}`,
                    layers: [{ id: 1, name: "Layer 1", visible: true, locked: false }],
                    shapes: [],
                    connectors: [],
                    camera: { pan_x: 60, pan_y: 40, zoom: 1 },
                  },
                ],
              });
            }}
          >
            +
          </button>
        </div>
        <div>
          {toPersianDigits(`${Math.round(page.camera.zoom * 100)}%`, persianDigits)} • {status}
        </div>
      </footer>

      {bomRows && (
        <div className="nd-modal-backdrop" onClick={() => setBomRows(null)}>
          <div className="nd-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>Bill of Materials (BOM) — لیست تجهیزات نقشه</strong>
              <button className="nd-btn" onClick={() => setBomRows(null)}>✕</button>
            </div>
            <div style={{ overflowY: "auto" }}>
              <table className="nd-bom-table">
                <thead>
                  <tr>
                    <th>Equipment</th>
                    <th>Model</th>
                    <th>Qty</th>
                    <th>Watts</th>
                    <th>Rack U</th>
                  </tr>
                </thead>
                <tbody>
                  {bomRows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.equipment_type}</td>
                      <td>{r.model || "—"}</td>
                      <td>{toPersianDigits(String(r.quantity), persianDigits)}</td>
                      <td>{toPersianDigits(`${r.total_watts}W`, persianDigits)}</td>
                      <td>{toPersianDigits(`${r.total_rack_u}U`, persianDigits)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
