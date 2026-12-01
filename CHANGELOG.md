# Changelog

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
