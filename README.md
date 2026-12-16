<p align="center">
  <img src="docs/media/social-preview.png" alt="Nodera Preview" width="100%" />
</p>

<h1 align="center">NODERA</h1>

<p align="center">
  <b>Think. Connect. Visualize.</b><br>
  A free, open-source, clean-room <b>Rust + Tauri v2</b> alternative to Microsoft Visio for network topologies, 19&quot; server rack elevations, and CCTV FOV planning — shipping as a <b>1.98 MB</b> Windows installer with native MS-VSDX support, BOM Excel/CSV export, and full Persian RTL typography.
</p>

<p align="center">
  <a href="https://github.com/thaarfknight-star/nodera/releases/latest"><b>Download</b></a> ·
  <a href="#install">Install</a> ·
  <a href="#features">Features</a> ·
  <a href="#equipment-library">Equipment Library</a> ·
  <a href="#themes">Themes</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#development">Development</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="https://github.com/thaarfknight-star/nodera/actions/workflows/ci.yml"><img src="https://github.com/thaarfknight-star/nodera/actions/workflows/ci.yml/badge.svg" alt="CI & Release"></a>
  <a href="https://github.com/thaarfknight-star/nodera/releases/latest"><img src="https://img.shields.io/github/v/release/thaarfknight-star/nodera?color=8B5CF6&label=release" alt="Latest release"></a>
  <a href="https://github.com/thaarfknight-star/nodera/releases"><img src="https://img.shields.io/github/downloads/thaarfknight-star/nodera/total?color=00E5E5" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-168BFF" alt="Windows 10 | 11">
  <img src="https://img.shields.io/badge/Tauri%20v2-Rust%20%2B%20React-8B5CF6" alt="Tauri v2 + Rust + React">
  <a href="Cargo.toml"><img src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-D946EF" alt="MIT OR Apache-2.0"></a>
</p>

<p align="center">
  <b>English</b> ·
  <a href="docs/readme/README.fa.md">فارسی</a>
</p>

<table>
  <tr>
    <td width="33%" valign="top">
      <b>Ultra-lightweight Rust core</b><br>
      No Electron, no .NET runtime. Ships as a <b>1.98 MB</b> Windows NSIS installer (<code>4.8 MB</code> unpacked binary) with instant startup and native <code>.nodera</code> file association.
    </td>
    <td width="33%" valign="top">
      <b>Built for Network &amp; CCTV Engineers</b><br>
      50+ data-driven vector stencils across 6 categories — 19&quot; racks with automatic U-slot snapping &amp; Watts totals, numbered switch ports, smart auto-routing connectors, and adjustable CCTV FOV cones.
    </td>
    <td width="33%" valign="top">
      <b>Visio (.vsdx), BOM &amp; Persian RTL</b><br>
      Clean-room MS-VSDX import/export, vector SVG/PNG/PDF exports (Dark/Light/Transparent), live BOM table with CSV &amp; Excel (<code>.xlsx</code>) export, and full Persian/Arabic RTL + Vazirmatn support.
    </td>
  </tr>
</table>

## Install

Download the latest Windows installer from [Releases](https://github.com/thaarfknight-star/nodera/releases/latest):

- **Windows 10 / 11 (64-bit)**: run `Nodera_<version>_x64-setup.exe` (NSIS installer, `~1.98 MB`).
- Automatically registers the `.nodera` file association and uses Windows' built-in Edge WebView2 (no heavy runtimes to download).
- **Auto-updates**: Built with `tauri-plugin-updater`, checking the rolling `update-feed/latest.json` release automatically.

## Features

- **Infinite Vector Canvas**: Smooth cursor-centered zoom & pan, grid & snap, rulers, multi-page tabs, unlimited Undo/Redo command history, and a floating glass Zoom/Flow/BOM dock.
- **Smart Auto-Routing Connectors**: Straight, Orthogonal (Manhattan), and Curved (Bézier) links that snap to real hardware ports, auto-reroute when equipment moves, show live animated packet-flow pulses (`⚡ Flow`), and display automatic labels (UTP / Fiber / Wireless / VPN / Power, speed, VLAN, cable length).
- **19&quot; Server Rack Intelligence**: Selectable `6U`, `9U`, `12U`, and `42U` racks with automatic U-slot snapping, EIA-310 U numbering, and live free-U &amp; total power (Watts) calculation.
- **CCTV Field-of-View (FOV) Planning**: Adjustable vector FOV cones per camera (angle `15°–360°`, range in meters, heading rotation, and transparent tint).
- **4 Ready-Made Templates**: *Building CCTV Plan (FOV + PoE)*, *Office LAN with VLANs*, *Server Room 42U Rack Elevation*, and *Multi-Floor Wireless Network* (multi-page).
- **Standards-Compliant I/O**:
  - Native **`.nodera`** (atomic ZIP + deflate-compressed JSON).
  - Clean-room **`.vsdx`** (MS-VSDX / OPC ZIP + streaming `quick-xml`) reader &amp; writer.
  - **SVG**, **PNG** (`tiny-skia`), and vector **PDF 1.4** export (Dark, Light, or Transparent background + optional watermark).
  - Automatic **BOM** preview modal + **CSV** (UTF-8 BOM for Excel Persian) &amp; native **Excel (`.xlsx`)** export.

## Equipment Library

All equipment is pure data-driven vector geometry (zero raster images) with Level-of-Detail (LOD) rendering:

| Category | Included Stencils |
| --- | --- |
| **Rack &amp; Infrastructure** | 19&quot; Racks (`6U`, `9U`, `12U`, `42U`), Patch Panel `24P`, Cable Manager `1U`, Blank Panel `1U`, UPS `2U`, PDU `1U`, Fan Tray `1U`, Shelf `1U`, Fiber ODF `1U` |
| **Active Network** | Switches (`8P PoE`, `16P`, `24P PoE+`, `48P L3` with real numbered ports + SFP), Router, Firewall (NGFW), Load Balancer, Modem/ONT, Wireless Controller, Ceiling &amp; Wall APs, PTP/PTMP Radio, Media Converter |
| **CCTV &amp; Security** | Bullet, Dome, PTZ Speed Dome, Turret, Fisheye `360°`, Box/Cube, LPR License Plate, NVR `16ch`, Monitor / Video Wall (with adjustable FOV cones) |
| **Access Control** | RFID Card Reader, Fingerprint, Face Recognition, Door Controller, Magnetic Lock, Exit Button, Alarm Panel, PIR Sensor, Siren, Video Intercom |
| **Server &amp; Storage** | Rack Server `2U`, Tower Server, NAS, SAN Array, Database Server, VM / Container, Cloud / Internet |
| **Endpoints** | Desktop PC, Laptop, Mobile / Tablet, Network Printer, IP Phone (VoIP), IoT / Smart Sensor, TV / Projector |

## Themes

Two independent visual styles — both supporting **Dark (`#050609`)** and **Light (`#F4F7FB`)** modes plus selectable brand accents (`#168BFF`, `#00E5E5`, `#8B5CF6`, `#D946EF`):

| Style | Visual Profile |
| --- | --- |
| **Simple (Flat)** *(Default)* | Crisp flat surfaces, zero gradient render cost, high readability for dense engineering diagrams |
| **Gradient** | Official Nodera brand gradient (`#D946EF → #8B5CF6 → #00E5E5`) on key controls, active tabs, and ambient canvas glow |

## Architecture

Clean-room 4-crate Rust workspace (`opt-level = "z"`, `lto = "fat"`, `codegen-units = 1`, `strip = true`):

| Crate | Responsibility |
| --- | --- |
| `crates/nodera-core` | UI-independent document model, 2D CAD geometry/camera/grid, smart connector routing, 19&quot; rack U-snapper, 50+ data-driven stencils, 4 templates, unlimited Undo/Redo command history, Persian/Latin numeral formatter |
| `crates/nodera-render` | Data-driven Simple/Gradient theme tokens, corrected 4-rib isometric N vector brand geometry, Persian/Arabic RTL BiDi &amp; contextual letter shaping (`unicode-bidi` + `rustybuzz`) |
| `crates/nodera-io` | Atomic `.nodera` ZIP container, clean-room MS-VSDX (`quick-xml` + `zip`), SVG / `tiny-skia` PNG / PDF 1.4 exporters, and BOM CSV / native `.xlsx` generator |
| `crates/nodera-app` | Tauri v2 + `tauri-plugin-updater` backend (`nodera.exe`) + React 18 / TypeScript / Vite SVG workspace (`src/`) |

## Development

**Prerequisites:** Node.js 20+, Rust (stable), and the [Tauri v2 Windows prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
git clone https://github.com/thaarfknight-star/nodera.git
cd nodera
npm install
npm run build
cargo test --workspace
npx @tauri-apps/cli@2 build --bundles nsis
```

## Privacy &amp; Security

Nodera runs 100% locally on your computer, collects **zero telemetry**, and never uploads your diagrams or equipment lists. The only optional network request is checking GitHub Releases (`update-feed/latest.json`) when checking for app updates.

## Contributors

<table>
  <tr>
    <td align="center" width="200">
      <a href="https://github.com/thaarfknight-star">
        <img src="https://github.com/thaarfknight-star.png?size=96" width="72" height="72" alt="thaarfknight-star"><br>
        <b>thaarfknight-star</b>
      </a><br>
      <sub>Creator &amp; Maintainer</sub>
    </td>
    <td align="center" width="200">
      <a href="https://github.com/apps/gemini-code-assist">
        <img src="https://www.gstatic.com/lamda/images/gemini_sparkle_v002_d4735304ff6292a690345.svg" width="72" height="72" alt="Gemini"><br>
        <b>Gemini</b>
      </a><br>
      <sub>AI Co-Developer</sub>
    </td>
  </tr>
</table>

## License

Dual-licensed under **MIT** or **Apache-2.0**, at your option (`MIT OR Apache-2.0`).

<p align="center">
  <a href="https://github.com/thaarfknight-star/nodera/stargazers"><img src="docs/media/star-history.svg" alt="Nodera Star History" width="680"></a>
</p>

### Signed Auto-Updates (`tauri-plugin-updater`)

Generate a Tauri updater keypair with `npx tauri signer generate -w ~/.tauri/nodera.key`, paste the generated public key into `crates/nodera-app/tauri.conf.json` (`plugins.updater.pubkey`), and add `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) to GitHub Actions Secrets.

---

## More Open-Source Apps by Me

| App | Description |
| --- | --- |
| **[Notera](https://github.com/thaarfknight-star/notera)** | Fast, 100% offline-first encrypted OneNote alternative for Windows with Surface Pen & SQLite FTS5 |
| **[Nexora](https://github.com/thaarfknight-star/nexora)** | Open-source floating Dynamic Island & adaptive desktop HUD for Windows 10/11 (Rust + Tauri v2) |
