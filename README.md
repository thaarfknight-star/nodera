<h1 align="center">NODERA</h1>

<p align="center">
  <b>Think. Connect. Visualize.</b><br>
  A fast, lightweight, clean-room <b>Rust</b> alternative to Microsoft Visio for network topology, 19" server rack elevations, and CCTV FOV diagrams — targeting &lt;10 MB binary size, &lt;80 MB idle RAM, and &lt;500 ms startup.
</p>

<p align="center">
  <a href="https://github.com/thaarfknight-star/nodera/actions/workflows/ci.yml"><img src="https://github.com/thaarfknight-star/nodera/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Rust-stable-orange" alt="Rust stable">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-168BFF" alt="Windows 10 | 11">
  <img src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-8B5CF6" alt="MIT OR Apache-2.0">
</p>

## Architecture

- `crates/nodera-core` — UI-independent document model, 2D CAD geometry/camera/grid, data-driven stencil & port contracts, smart connector routing, unlimited Undo/Redo command stack, and Persian/Latin numeral formatting.
- `crates/nodera-render` — Data-driven Simple/Gradient themes (Dark & Light), corrected Nodera isometric ribbon-N vector brand geometry, and Persian/Arabic RTL BiDi + contextual letter shaping.
- `crates/nodera-io` — Atomic `.nodera` (ZIP + compressed JSON) format, plus MS-VSDX / SVG / PNG / PDF / BOM CSV & Excel pipelines.
- `crates/nodera-app` — Native `nodera.exe` desktop UI (`eframe`/`egui` + `winres` multi-size `.ico`).

## Build & Test

```bash
cargo test --workspace
cargo build --release --bin nodera
```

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
