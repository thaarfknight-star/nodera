# Changelog

## [1.34.1] - 2026-12-27

### Fixed
- **AI Auto-Placed Camera FOV Heading Direction**: Fixed a double-rotation bug when applying AI-generated cameras to the 2D Map (`rotation_deg` + `fov.heading_deg` were both set to `cam.yaw_deg`, doubling the angle and pointing FOV cones outward into walls). Cameras now set `rotation_deg: 0` with normalized `fov.heading_deg` so every FOV cone aims accurately into its room.
- **Corner Candidate Forward Wall-Clearance Check**: Added a 1.2m forward line-of-sight probe on corner/wall camera candidates in `crates/nodera-ai` so candidate headings never graze adjacent walls.

## [1.34.0] - 2026-12-27

### Added
- **Local AI CCTV & Network Auto-Designer (`crates/nodera-ai`)**: Brand-new 100% offline, CPU-only, zero-GPU pure-Rust AI engine built from scratch for Nodera (`< 10 MB` binary target preserved).
- **Floor-Plan Geometry & Automatic Zone Classification**: Supports vector (`DWG`, `DXF`, `CAD`, `SVG`) and raster (`PDF`, `PNG`, `JPG`, `WEBP`) floor plans; extracts walls, columns, and doors, classifies spaces (`Entrance`, `Corridor`, `Hall`, `Room`, `Parking`, `ServerRoom`), assigns **IEC 62676-4 DORI** targets, and supports both **AI Auto-Suggest** and **User-Specified** Monitoring/Server Room placement.
- **Minimum-Camera Placement Optimizer & DORI Heatmap**: Uses 2D wall/column visibility raycasting, IEC 62676-4 PPM math, weighted Greedy Set-Cover, and redundancy pruning to compute the minimum camera count, optimal types (`Bullet`, `Dome`, `Turret`, `Fisheye360`, `LPR`, `PTZ`), yaw/tilt angles, clipped visibility polygons, and blind-spot heatmap.
- **Automatic Network Topology & Bilingual BOM Solver**: Clusters PoE switches respecting 90m Cat6 runs, 20% spare ports, and PoE watt budgets; places `SW-CORE-01` (`★ MAIN`) in the Server Room with Single-Mode Fiber (`FiberSM`) uplinks, optional Wi-Fi 6 APs (with wall attenuation), NVR/HDD/UPS/Rack sizing, and full bilingual (`EN`/`FA`) BOM with CSV export.
- **Dual-Mode AI Studio UI**: Accessible via `✨ AI Auto-Design` in the top bar with both **⚡ 1-Click Auto-Design** and **🧭 Step-by-Step Wizard**, live interactive preview, clickable server-room pin, per-camera toggles, and direct editable Apply to 2D Map + optional 3D scene sync.

## [1.33.0] - 2026-12-26

### Added
- **Switch Connections Inspector & Main/Parent Switch Across All Modes**: Selecting any switch in **2D Map**, **2D Network**, or **3D Viewport** now displays all connected **Switches**, **Cameras**, **Child Switches**, and **Other Devices** (with cable type, length, and 1-click selection), plus controls to designate a switch as the **Main / Core Switch (`★ MAIN`)** and assign its **Parent / Uplink Switch (`↑ Parent`)**.
- **On-Canvas & 3D Floating Switch Badges**: Switches marked as Main/Core Switch display a gold `★ MAIN` badge across Map, Network, and 3D views alongside parent uplink and live connected switch/camera counts.
- **CAD / Drafting Mode Switch Topology Tab**: Added a dedicated `Switches` tab to the Technical Drafting right inspector dock so Main Switch status, parent hierarchy, and connected switches/cameras remain visible and editable in CAD mode as well.

## [1.32.1] - 2026-12-16

### Fixed
- **3D Equipment Visual Scale Rendering**: Passed `equipVisualScale` into the main WebGL viewport `render()` call, PNG export renders, and React effect dependency arrays so changing the `3D Equip Scale` selector (`1×`–`5×`) immediately resizes all 3D equipment models on screen.

## [1.32.0] - 2026-12-16

### Added
- **3D Cable Types Parity with Map Mode**: All 12 Map cable types (`Cat6 PoE`, `Cat6`, `Cat6A`, `Cat5e`, `Fiber SM`, `Fiber MM`, `Power`, `Coaxial`, `Console`, `USB`, `Wi-Fi`, `Wireless PtP`) are now available in the 3D toolbar with matching color-coded 3D polylines, dashed wireless/manual lines, and inline `Type · X.Xm` badges.
- **2D Map Mode FOV Cone Modes**: Added the 4-mode FOV cone selector (`FOV: Color`, `FOV: Selected`, `FOV: Wire`, `FOV: Off`) to 2D Map mode with a 12-color distinct per-camera palette, mid-range distance arcs, optical center axis, 360° Fisheye concentric rings, and `FOV° · Range` badges.
- **Adjustable 3D Equipment Visual Scale**: Added a `3D Equip Scale` multiplier (`1×`, `2×`, `2.5×` default, `3.5×`, `5×`) in the 3D viewport toolbar so cameras, switches, racks, and monitors are clearly visible at architectural scale without altering saved coordinates or cable endpoints.

## [1.31.0] - 2026-12-16

### Changed
- **English Default on First Install**: New installations now start in English (`en`, LTR) by default (with Latin digits), while Persian (`fa`, RTL) remains one click away in Settings and existing user preferences are preserved.
- **Refined Design System & Craft Polish**: Upgraded OLED dark and crisp light color tokens with WCAG AA contrast, language-aware typography (`Exo 2` for English, `Vazirmatn` for Persian) with `tabular-nums` on all numeric readouts, visible `:focus-visible` keyboard rings, palette-themed scrollbars and selection surfaces, tighter 4px/8px layout rhythm, tactile button micro-interactions, and full `prefers-reduced-motion` support.

## [1.30.0] - 2026-12-15

### Added
- **Full 3D ↔ 2D Map Equipment Parity (72 Multi-Color 3D Models)**: Expanded `nodera-3d` from 11 monochrome shapes to **72 detailed, multi-part, color-accurate 3D equipment models** matching every category in Nodera's 2D Map stencil library (CCTV & Surveillance, Network & Switching, Fiber Optic, Racks & Accessories, Wireless & RF, Access Control & Security, Servers & Storage, and Endpoints / Operator Room).
- **WebGL2 Per-Vertex Hardware Coloring**: Added per-vertex color support (`aColor` / `uHasVertexColor`) to `MeshData` and `webglRenderer.ts` so every 3D device renders with authentic chassis colors, RJ45/SFP+ ports, status LEDs, coated glass camera lenses, IR rings, fiber accents, and glowing displays (Video Walls, NVRs, UPS LCDs, Monitors).
- **Searchable 3D Equipment Catalog**: Upgraded the 3D Command Panel Equipment tab with a bilingual search bar and 8 category filter pills matching Map mode 1-to-1.
- **Extended CCTV Camera Detection**: All 8 3D camera types (Bullet, Dome, PTZ, Fisheye, Turret, LPR, Box, Wireless) now automatically render 3D FOV cones and participate in ray-cast blind-spot coverage analysis.

## [1.29.0] - 2026-12-15

### Scale-Aware Real-World 3D Cable Meterage & Persistent Model Scale
- **Scale-Aware Cable Meterage Calculation**: 3D cable lengths on the viewport, Scene Explorer, Cable Inspector, and status bar total now automatically multiply by the active Model Scale (`1:1`, `1:2`, `1:5`, `1:10`, `1:20`, `1:50`, `1:100`, etc.) so large sites like stadiums can be edited comfortably at `1:5` while reporting exact real-world cable meterage.
- **Persistent `model_scale` in `.nodera3d` & `.nodera` v2**: Added `model_scale` to `Scene3D` and `SavedScene3D` (backward compatible, defaults to `1.0`) plus a quick Model Scale selector directly in the 3ds Max Main Toolbar.

## [1.28.0] - 2026-12-15

### Zero-Lag 3D FOV Cones, Free Move/Rotate Mode, Door & Window Editor & Real-Scale Large Viewport Support
- **Fixed 3D Camera FOV Cones Shifting During Pan/Orbit**: Synchronized the 3D view-projection matrix (`computeViewProjMatrix`) between the WebGL2 renderer and SVG overlay during React render so FOV cones, cables, gizmos, and labels stay 100% locked pixel-for-pixel to their 3D cameras with zero frame lag.
- **Free Move (`G`) & Free Rotate (`T`) Modes in 3D**: Added Free Move (drag any equipment, wall, or object freely across the ground plane, `Shift+Drag` for vertical `Y`) and Free Rotate (drag freely in Yaw/Pitch, `Shift+Drag` for horizontal Yaw), plus a center free-drag sphere on the 3D Gizmo.
- **Interactive Door & Window Size/Position Editor**: Selecting any wall now provides live controls for every door and window opening—type (Door/Window), position along wall (`offset_m`), width (`width_m`), height (`height_m`), sill height (`sill_m`), plus quick add/delete with full Undo/Redo.
- **Large Real-World 1:1 Scene Support**: Expanded WebGL2 far clip plane (`4000m`) and orbit zoom range (`1500m`) so full-size stadiums and multi-hundred-meter sites render cleanly without clipping.

## [1.27.0] - 2026-12-15

### 3ds Max-Style Tabbed Command Panel, Direct Mouse-Drag Cable Editing & Global Shortcuts (`Ctrl+Z` / `Ctrl+R` / `Ctrl+O`)
- **Autodesk 3ds Max-Inspired Tabbed UI**: Replaced the crowded horizontal 3D toolbar with a slim single-row Main Toolbar (Undo/Redo, Transform tools, Shading, FOV/Cable quick controls) paired with a 4-tab right-side **Command Panel** (`Create`, `Modify`, `Display`, `Render`) with organized sub-tabs (`Building`, `CCTV/Net`, `Shapes`) and a searchable collapsible **Scene Explorer** listing both Objects and Cables.
- **Direct Mouse-Drag Cable Editing (3D & 2D)**: Drag any orange waypoint handle on a selected 3D cable directly with the mouse across the viewport (`Shift+Drag` adjusts vertical height `Y`), press-and-drag mid-segment `+` handles to insert and shape bends in one fluid gesture, and double-click bends to remove them—with full Undo/Redo support in Rust `Scene3D`.
- **Global Keyboard Shortcuts Across All Modes (EN & FA Keyboards)**: Standardized `Ctrl+Z` (Undo), `Ctrl+R` (Redo, preventing WebView refresh), and `Ctrl+O` (Open File) across Map, Network, Drafting, and 3D modes using layout-independent `e.code` key matching.

## [1.26.0] - 2026-12-15

### Readable 3D Camera FOV Cones, Responsive Simple UI, Editable Auto/Manual Cables & Unified `.nodera` v2 Format
- **Distinct & Readable 3D Camera FOV Cones**: Replaced overlapping uniform-cyan FOV cones with a 12-color categorical camera palette, crisp frustum edges, dashed ground footprints, compact camera tags (`C1 • 78°`), automatic focus dimming when selecting a camera, and a 4-mode toolbar selector (`Color-Coded`, `Selected Only`, `Wireframe`, `Off`).
- **Responsive, Compact UI for All Monitors & DPI Scales**: Fixed multi-row ribbon toolbar wrapping into a single-row horizontally scrollable bar, added collapsible Scene Explorer and Properties panels (`Scene` / `Properties` toggle buttons), and added responsive breakpoints for smaller laptops and 150% Windows scaling.
- **Auto + Manual + Editable Cable Routing Across All Modes**: Drag any bend handle or click mid-segment `+` handles on ANY selected 2D cable (Map or Network) to customize even auto-routed cables (with 1-click Reset to Auto); in 3D mode, switch between Auto Ceiling Tray and Manual Waypoint routing, click any 3D cable to select, insert mid-segment 3D bends, edit `X/Y/Z` waypoints in the Inspector, or reset to auto.
- **Unified All-in-One `.nodera` v2 Project Format**: Single `.nodera` container (`FORMAT_VERSION = 2`) now bundles Map + Network (`document.json`), Technical Drafting (`cad.json`), and 3D Scene (`scene3d.json` + embedded 2D floor plan) inside one file with full backward compatibility for v1 `.nodera` and standalone `.nodera3d` files.

## [1.25.1] - 2026-12-14

### Universal `.nodera3d` File Open, Drag-and-Drop & Windows File Association
- **Universal `File > Open` & Backstage Support**: Main Open dialog now lists `Nodera Files (*.nodera; *.nodera3d; *.noderaview)` and `Nodera 3D Scene (*.nodera3d)`, automatically switching to Nodera3D Studio, loading the 3D scene and embedded 2D floor plan, and auto-framing the camera.
- **Drag-and-Drop, Recent Files & CLI Double-Click**: Added native window drag-and-drop, Recent Files `.nodera3d` routing, and command-line launch argument handling for `.nodera3d` files (plus UTF-8 BOM tolerance and native OS Open/Save dialogs in the 3D toolbar).
- **Windows Installer File Associations**: Registered `.nodera3d` (`Nodera.Scene3D`) and `.noderaview` (`Nodera.ReadOnlyView`) alongside `.nodera` in `nodera-installer-core` for direct double-click opening in Windows Explorer.

## [1.25.0] - 2026-12-14

### Native `.nodera3d` 3D Scene Save & Open (with Embedded 2D Floor Plan)
- **Save & Open `.nodera3d` Scenes**: Added `n3d_export_scene_json` and `n3d_import_scene_json` in `nodera-3d` / `nodera-app` plus **Open `.nodera3d`** and **Save `.nodera3d`** toolbar actions in Nodera3D Studio.
- **Embedded 2D Floor Plan Underlay & Auto-Framing**: `.nodera3d` files preserve all 3D buildings, wall cutouts, equipment, CCTV FOV metadata, 3D cable runs, lights, and an optional embedded 2D floor plan texture (`plan_2d`), automatically framing the orbit camera on load.

## [1.24.0] - 2026-12-09

### Drafting Studio UI/UX Overhaul (ترسیم فنی مدرن با الهام از CADCraft)
- **Slim Studio Top Bar & Left Collapsible Tool Sets Dock**: Replaced the bulky multi-row ribbon with a compact quick-action bar and a collapsible left accordion dock (`Draw`, `Modify`, `Annotate`) giving 1-click access to all 38+ CAD tools while maximizing drawing canvas area.
- **Right Dual-Stack Inspector Dock**: Unified **Layers** (top) and live **Properties** (bottom) side-by-side simultaneously, with instant tabs for **Blocks/Hatch** and **DimStyle**.
- **Floating Translucent Command Bar**: Docked cleanly at the bottom-center of the viewport with live **Command AutoComplete** (`Tab` / `↑` / `↓`), clickable active-command **`[Keywords]` pills** (`Undo`, `Close`, `Finish`, `Cancel`), collapsible history, and Ortho/Polar-aware **Direct Distance Entry**.
- **Modern Viewport HUD**: Added top-left viewport summary pill (`View | Scale | Space | Active Tool`), sleek top-right **Circular Compass ViewCube** with expandable 10-view selector, bottom-left **UCS X/Y Axis Triad**, and unified bottom status bar with **`Model | Layout1`** space tabs.
- **Bug Fix**: Fixed `HATCH` boundary completion in `finishPolyline` so closed hatch regions commit as true hatch entities instead of polylines.

## [1.23.1] — Updated Setup & Updater Brand Logo
### English
- Replaced the outdated neon logo (`crates/nodera-setup/ui/assets/logo.png`) in Nodera Setup & Updater UI with the current Nodera brand icon and synced `nodera-setup` manifest version.

### فارسی
- جایگزینی لوگوی قدیمی در پنجره نصاب (Setup) و آپدیتر (Updater) Nodera با لوگوی جدید و رسمی برنامه.

## [1.8.2] — New Minimalist Network-N Brand Icon
### English
- Replaced Nodera's icon pack (`.ico`, `512/1024` PNG, app titlebar, Backstage, and unified Setup UI) with the new ultra-minimalist continuous Network-N emblem.

### فارسی
- جایگزینی کامل پک لوگوی Nodera با لوگوی جدید و مینیمال ترکیبی از حرف N و شبکه.

## [1.8.1] — Camera FOV Cone Rotation Fix
### English
- Fixed camera Field-of-View (FOV) cone orientation so rotating a camera smoothly rotates its FOV cone on both the live canvas and SVG/PNG/PDF exports & print previews.
- Fixed `Ctrl+P` (in both English and Persian keyboard layouts via `e.code === "KeyP"` + capture phase) to open Nodera's Print Studio page instead of triggering the raw WebView print dialog.

### فارسی
- رفع ثابت ماندن زاویه دید دوربین (FOV) هنگام چرخاندن دوربین روی بوم، پیش‌نمایش چاپ و خروجی‌های SVG/PNG/PDF.

## [1.8.0] — Complete Office Print Studio
### English
- Added full Print Studio controls matching Office/Windows print workflows: Print Markup, real Windows printer discovery (`list_system_printers`) + Refresh printers, Copies, Two-sided printing, Grayscale, Save these pages as PDF, Pages scope & Odd/Even filter, Auto/Portrait/Landscape Orientation, Pages per sheet (1/2/4/6/9 N-up), Scale to paper size (No Scaling, Fit, A4/Letter/A3/A5/Legal), and live multi-sheet preview (`render_pages_svg`).

### فارسی
- تکمیل تنظیمات استودیوی چاپ شامل انتخاب چاپگرهای سیستم و تازه‌سازی، تعداد نسخه‌ها، چاپ دورو، سیاه‌وسفید، Print Markup، بازه صفحات و فرد/زوج، جهت خودکار، چند صفحه در هر برگ (۱ تا ۹)، مقیاس کاغذ و پیش‌نمایش زنده چندصفحه‌ای.

## [1.7.0] — Office-Style File/Home Backstage, Print Studio & Version Sync
### English
- Added a full Office-style File & Home Backstage (`src/components/FileBackstage.tsx`) with Home, New/Templates, Open, Recent Files (search + pin), Save/Save As, Export, and Document Info.
- Added Print Studio (`Ctrl+P`) with live vector SVG preview (`render_diagram_svg`), paper size, orientation, background mode, and clean `@media print` output.
- Fixed stale `v1.4.0` version display by reading `APP_VERSION` directly from `package.json`.

### فارسی
- افزودن صفحه کامل فایل و خانه (Backstage) به سبک آفیس شامل خانه، قالب‌ها، فایل‌های اخیر (با جستجو و سنجاق)، ذخیره/ذخیره با نام، چاپ با پیش‌نمایش زنده و خروجی‌ها.
- رفع نمایش نسخه قدیمی `v1.4.0` با خواندن خودکار نسخه از `package.json`.

## [1.6.1] — Fix Embedded Frontend Bundle in Release Build
### English
- Enabled `custom-protocol` feature on `nodera-app` and `nodera-setup` in `scripts/build_release.ps1` so `nodera.exe` embeds the production `dist/` frontend instead of pointing to `localhost:1420`.

### فارسی
- فعال‌سازی ویژگی `custom-protocol` هنگام بیلد ریلیز در `scripts/build_release.ps1` تا فایل‌های رابط کاربری داخل `nodera.exe` جاسازی شوند و برنامه به `localhost:1420` متصل نشود.

## [1.6.0] - 2026-12-03
### Added
- **Unified Custom Setup + Updater (`nodera-installer-core` + `nodera-setup`):** Replaces NSIS and `tauri-plugin-updater` with a single custom Tauri v2 setup/updater matching Nodera's exact UI, sealed zstd block payload with SHA-256 verification & rollback, Ed25519+SHA-256 verified updates, silent CLI, and NSIS migration.

## [1.5.0] - 2026-12-02
### Added
- **Zoom Controls:** Floating Zoom In/Out HUD (`25%–400%` presets), Fit to View, cursor-centered smooth wheel/pinch zoom, and keyboard shortcuts (`Ctrl+±/0`, `Shift+1/2`) with Persian display digits.
- **Wireless Networking (Diagram & Network Modes):** Realistic stencils for Ceiling Wi-Fi 6/6E AP, Wireless Router, Outdoor PtP Dish, Mesh Node, 5G/LTE CPE, and wireless clients (Smartphone, Tablet, Laptop, IoT Sensor, Wireless Camera), optional coverage radius rings, and SSID/band/security validation & Ping hops.
- **Cable Types & Auto-Detection:** Explicit cable/link types (`Auto`, `Cat5e`, `Cat6`, `Cat6a`, `PoE`, `FiberSM`, `FiberMM`, `Coaxial`, `Console`, `USB`, `Power`, `WirelessWifi`, `WirelessPtP`) with automatic port-based inference and distinct styling across canvas, SVG, PNG, and PDF exports.
- **Nexora-Style Bilingual What's New Screen:** Active-language release notes in the Update Window, Settings, and automatic post-upgrade modal.

## [1.4.0] - 2026-12-02

### Port-Accurate Cabling & Realistic Hardware Stencils
- **Port-Accurate Obstacle-Aware Routing (`nodera-core/src/routing.rs`)**: Cables terminate on exact physical device ports (`Gi1/0/1`..`Gi1/0/48`, `SFP1`..`SFP4`, `WAN`, `LAN1`..`LAN4`, `GPON`, `eth_poe`), leave perpendicular with staggered stubs, route around intermediate device obstacles, separate parallel links into distinct lanes so cables never merge, and render crossing bridge jumps.
- **Strict Port Connection Validation & Legacy Auto-Migration**: Prevents connecting occupied ports twice, self-connections, RJ45-to-SFP without a media converter, and WAN-to-WAN; auto-migrates legacy `"left"`/`"right"` port IDs on load in `load_nodera` and `migrate_document_ports`.
- **Realistic Researched Hardware Library (`nodera-core/src/library.rs`)**: Redesigned all 48+ stencils with authentic proportions and front-panel details — 2-row odd-top / even-bottom 24P & 48P switches in blocks of 12 with rack ears, Console, and SFP+ cages; FTTH ONT modem, dual-antenna router, NGFW firewall, ceiling/wall APs, PtP dish, media converter, 1U NVR, 3-bay NAS, 2U rack server/SAN/UPS, PDU, patch panel, ODF, PC, laptop, smart TV, IP phone, printer, IoT, and access-control units.
- **Interactive Connected Port Visuals & Memoized Canvas**: Memoized `StencilRenderer` with colored plug caps, live link LEDs (green/amber/red), zoomed port number labels, click-port-to-select-cable sync, re-terminatable cable endpoints, and port-to-port Ping packet animation.
- **Templates & Tests**: Added `home_network` template, migrated all templates to real physical ports, and added Rust unit tests verifying unique primitives across all stencils, unique in-bounds ports, odd-top/even-bottom 24/48P numbering, obstacle-avoiding parallel lanes, and legacy port migration.

## [1.3.0] - 2026-12-02

### Frameless Equipment Labels, Distinct CCTV Silhouettes & Network Simulation Mode
- **Frameless Horizontal Equipment Labels**: Removed the box/border around equipment names on Canvas, SVG, PNG, and PDF exports; labels stay horizontal (never rotate with shapes) and use a canvas-matched `paint-order: stroke` halo for readability in both Dark and Light themes.
- **Distinct Camera Silhouettes**: Redrew all 7 `cam_*` stencils (`cam_bullet`, `cam_box`, `cam_lpr`, `cam_dome`, `cam_fisheye`, `cam_turret`, `cam_ptz`) with recognizable vector silhouettes, LOD detail tiers, lens-aligned FOV cone origins, and a Rust unit test asserting unique primitive sets.
- **New "Network" Mode (`Diagram | Network`)**: Added a Cisco Packet Tracer–style live connectivity engine in `nodera-core/src/network.rs` exposed via `validate_network`, `trace_path`, `ping`, and `test_cameras_to_nvr` Tauri commands, featuring color-coded live links, bottom diagnostics panel with click-to-focus, hop-by-hop animated Ping packet visualization, Cameras → NVR pass/fail table, device power-off & link-cut testing, hover mini-info cards, separate per-mode camera state, and a built-in CCTV demo with 3 working cameras + 1 deliberate VLAN/cable fault.

## [1.2.0] - 2026-12-02

### Bug Fixes & UX Overhaul
- **Fixed Save / Export Serialization**: Aligned frontend `Camera` (`pan_x`, `pan_y`, `zoom`) and `GridConfig` (`snap_enabled`, `spacing`) with `nodera-core`, fixing `save_nodera_dialog`, `save_nodera_path`, VSDX, SVG/PNG/PDF, and BOM commands.
- **2× High-DPI NSIS Installer Banners**: Upgraded `installer-sidebar.bmp` (`328×628`) and `installer-header.bmp` (`300×114`) with 4× supersampling from the 1024px `Exact_Logo_Pack` logo for razor-sharp rendering on 125%–200% Windows scaling.
- **External Equipment Labels**: Moved stencil equipment names outside below each device (with readable theme-aware backdrop pills) on both canvas and SVG/PNG/PDF exports so labels never overlap ports or LEDs.
- **3-Button Unsaved Exit Dialog**: Added a dedicated modal (`Save & Exit`, `Don't Save`, `Cancel`) hooked to both the titlebar close button and OS `onCloseRequested` (Alt+F4 / taskbar close).
- **Dedicated Settings Page**: Removed the `View` menu and consolidated Appearance, Language, Canvas & Grid, Auto-Update Engine, and About/Copyright into a full Settings view.
- **Persistent Settings & Light Mode Titlebar**: Saved language, Dark/Light theme, Gradient/Simple style, Persian display digits, and grid settings in `localStorage` across restarts, and fixed Light-mode titlebar & inspector contrast.
- **Nexora-Style Update Window**: Added an animated update dialog with real-time `updater-progress` download bar, version diff pill, release notes, automatic silent startup check, and one-click `Restart Now`.

## [1.1.1] - 2026-12-01

### Signed Auto-Updates Ready
- Configured a real Tauri v2 minisign updater public key (`plugins.updater.pubkey`) in `crates/nodera-app/tauri.conf.json` so `tauri-plugin-updater` initializes cleanly on startup.
- Updated `nodera-app` smoke test to assert a non-placeholder updater public key.

## [1.1.0] - 2026-12-01

### P0 Reliability, Build & Installer Branding
- **Non-fatal Startup & Updater**: Replaced silent `.expect()` startup panic with visible crash logging (`%LOCALAPPDATA%\com.nodera.app\nodera-startup.log`) + native Windows `MessageBoxW`. Made `tauri-plugin-updater` initialization non-fatal when `plugins.updater.pubkey` is unconfigured, with documented `npx tauri signer generate` setup.
- **Branded Windows NSIS Installer**: Generated 24-bit uncompressed `installer-header.bmp` (150×57), `installer-sidebar.bmp` (164×314), and 7-size `nodera.ico` from the official `Exact_Logo_Pack` via reproducible `scripts/make_brand_assets.py`; enabled English & Farsi installer languages and `.nodera` file association.
- **Async File Dialogs**: Converted all `rfd::FileDialog` Tauri commands to `async` with `tauri::async_runtime::spawn_blocking` so the UI thread never blocks.
- **Local Bundled Fonts**: Bundled `Vazirmatn` (400/600) and `Exo 2` (400/600) `.woff2` locally (zero network font requests) and embedded `Vazirmatn-Regular.ttf` for offline SVG/PNG/PDF export.
- **Frameless Windows Behavior**: Added 8-direction resize borders, `isMaximized` icon state sync, double-click titlebar maximize/restore, and native window shadow.
- **CI & Packaging**: Added `@tauri-apps/cli` + `vitest` to `package.json`, removed `Cargo.lock` from `.gitignore`, added `scripts/check_versions.py` version-sync gate, and made `.github/scripts/publish.py` fail loudly on missing signatures for signed releases.

### P1 Core Editor & Export Fidelity
- **Real Stencil & Port Rendering**: Rendered all 54 built-in stencils from `VectorPrimitive` geometry with `min_zoom` LOD filtering and interactive port markers.
- **Smart Connectors**: Added live port-snapping, hover port badges, Straight/Orthogonal/Curved routing, connector selection, full Connector Inspector (kind, media, label, speed, VLAN, length, color, width), deletion, and 60fps live rerouting.
- **Exports with Stencils & Persian Text**: Upgraded SVG, PNG (`tiny-skia` + `ab_glyph`), and vector PDF 1.4 (`ab_glyph` glyph outlines) to draw full stencil primitives, ports, connectors, and BiDi-shaped Persian/Latin text.
- **19" Rack Elevation**: Fixed multi-U bottom-U numbering in `snap_unit_to_rack` and added live Used/Free U + Total Watts summary pills on rack cabinets.
- **Full Editing & File Workflow**: Unlimited Undo/Redo with drag coalescing, rubber-band & Shift multi-select, 8-handle resize, rotate handle, copy/paste/duplicate, group/ungroup, z-order, align/distribute, keyboard shortcuts, dirty-flag Save/Save As/Recent Files, `schema_version` validation, `.nodera` CLI argv open, Pages rename/delete/reorder, Layers panel, structured `File/Edit/View/Export/Help` menus, and display-only Persian digits.

### P2 Testing
- Added Vitest unit test suite (`src/editor/editor.test.ts`) and Rust smoke test validating `tauri.conf.json` NSIS & updater configuration.

## [1.0.1] - 2026-12-01

### Dynamic UI & Automated Nexora-Style Windows Release Pipeline
- **Animated Network Link Flow & Floating Glass Dock**: Added live animated packet-flow pulses along connectors (`Live Flow` toggle), glassmorphic floating Zoom/Fit/BOM dock, interactive live BOM Preview modal, and ambient radial glow in Gradient Dark mode.
- **Nexora-Style CI & Release Pipeline**: Upgraded `.github/workflows/ci.yml` + `.github/scripts/publish.py` with `ci`, `prepare-tag`, `build-windows` (`tauri-apps/tauri-action@v0`), and `publish` (automatic GitHub Release + rolling `update-feed/latest.json` for `tauri-plugin-updater`).

## [1.0.0] - 2026-12-01

### Milestone 4 — Complete Equipment Library, Templates & Windows NSIS Installer
- **54 Built-In Data-Driven Vector Stencils Across All 6 Categories**: Added full Access Control & Security (RFID, Fingerprint, Face Recognition, Door Controller, MagLock, Exit Button, Alarm Panel, PIR, Siren, Intercom), Server & Storage (Rack/Tower Servers, NAS, SAN, DB, VM/Container, Cloud), Endpoints (PC, Laptop, Mobile/Tablet, Printer, IP Phone, IoT, TV/Projector), plus expanded Rack/Network/CCTV hardware.
- **4 Ready-Made Templates**: Building CCTV Plan (with FOV cones & PoE), Office LAN with VLANs, 42U Server Room Rack Elevation, and Multi-Floor Wireless Network (multi-page).
- **Windows NSIS Installer & `.nodera` File Association**: Automated NSIS installer build with `.nodera` file registration and `tauri-plugin-updater` support.

## [0.3.0] - 2026-12-01

### Milestone 3 — Tauri v2 UI, MS-VSDX, Exports & BOM
- Migrated desktop UI to **Tauri v2 + React 18 + TypeScript + SVG** with `tauri-plugin-updater` (`4.8 MB` release binary).
- Added clean-room **MS-VSDX** (OPC ZIP + `quick-xml`) reader/writer, **SVG / PNG (`tiny-skia`) / PDF 1.4** exporters (Dark/Light/Transparent + watermark), **BOM CSV & Excel (`.xlsx`)** export, and **Simple & Gradient** themes (Dark & Light).

## [0.2.0] - 2026-12-01

### Milestone 2 — Smart Connectors, Port System & Rack/CCTV Stencils
- Added Straight/Orthogonal/Curved auto-rerouting connectors, 19" rack U-slot snapping with free-U & Watts summary, numbered switch ports, CCTV vector FOV cones, and LOD rendering.

## [0.1.0] - 2026-12-01

### Milestone 1 — Core Foundation
- Initialized 4-crate Rust workspace (`nodera-core`, `nodera-render`, `nodera-io`, `nodera-app`), infinite canvas, unlimited Undo/Redo command history, atomic `.nodera` ZIP format, corrected 4-rib isometric N vector brand logo, and Persian RTL BiDi shaping.
