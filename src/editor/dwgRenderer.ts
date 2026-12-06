import type { LibreDwgEx } from "@mlightcad/libredwg-web";

export interface RenderedDwgResult {
  dataUrl: string;
  width: number;
  height: number;
  entityCount: number;
  /** Optional fallback ASCII DXF text produced by LibreDWG when direct SVG is empty/invalid. */
  dxfText?: string;
}

let cachedInstancePromise: Promise<LibreDwgEx> | null = null;

async function getLibreDwg(): Promise<LibreDwgEx> {
  if (!cachedInstancePromise) {
    cachedInstancePromise = (async () => {
      const mod = await import("@mlightcad/libredwg-web");
      try {
        // Prefer Vite's native bundled WASM asset URL first (guaranteed valid under tauri.localhost)
        return await mod.LibreDwg.create();
      } catch {
        // Fallback to our explicit /wasm/libredwg-web.wasm static copy
        return await mod.LibreDwg.create("/wasm");
      }
    })().catch((err) => {
      cachedInstancePromise = null;
      throw err;
    });
  }
  return cachedInstancePromise;
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const commaIdx = dataUrl.indexOf(",");
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return uint8ToBase64(bytes);
}

/**
 * Parse SVG viewBox and return normalized canvas dimensions plus raw viewBox extent.
 */
function parseSvgViewBox(svg: string): {
  valid: boolean;
  vbW: number;
  vbH: number;
  width: number;
  height: number;
} {
  const vbMatch = svg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (
      parts.length === 4 &&
      parts[2] > 0 &&
      parts[3] > 0 &&
      Number.isFinite(parts[0]) &&
      Number.isFinite(parts[1]) &&
      Number.isFinite(parts[2]) &&
      Number.isFinite(parts[3])
    ) {
      const maxDim = 1400;
      const scale = maxDim / Math.max(parts[2], parts[3]);
      return {
        valid: true,
        vbW: parts[2],
        vbH: parts[3],
        width: Math.max(240, Math.round(parts[2] * scale)),
        height: Math.max(180, Math.round(parts[3] * scale)),
      };
    }
  }
  return { valid: false, vbW: 0, vbH: 0, width: 1400, height: 960 };
}

/**
 * Sanitize and normalize LibreDWG's SVG output so WebView2 / Chromium ALWAYS parses and renders it:
 * 1. Strips illegal XML 1.0 control characters.
 * 2. Escapes bare `&` (e.g. `AHU-F10&G1`) which otherwise silently aborts SVG XML parsing!
 * 3. Replaces `width="100%" height="100%"` with explicit pixel dimensions for `<image>` & canvas baking.
 * 4. Replaces `stroke-width="0.1%"` with an explicit numeric world stroke-width so lines are crisp.
 * 5. Converts white strokes to dark architectural ink (`#1E293B`) for Light/Dark compatibility.
 */
function sanitizeAndNormalizeCadSvg(rawSvg: string, width: number, height: number, vbW: number, vbH: number): string {
  // Remove illegal XML 1.0 control chars
  // eslint-disable-next-line no-control-regex
  let svg = rawSvg.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
  // Escape bare ampersands that are not already valid XML entities
  svg = svg.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;");
  // Replace percentage width/height with explicit pixel dimensions
  svg = svg
    .replace(/\bwidth\s*=\s*["']100%["']/i, `width="${width}"`)
    .replace(/\bheight\s*=\s*["']100%["']/i, `height="${height}"`);
  // Replace percentage stroke-width with explicit numeric world stroke-width
  const strokeW = Math.max(0.05, Math.max(vbW, vbH) * 0.0014);
  svg = svg.replace(/stroke-width\s*=\s*["']0\.1%["']/gi, `stroke-width="${strokeW.toFixed(4)}"`);
  // Normalize white/near-white AutoCAD strokes to dark architectural ink
  svg = svg
    .replace(/stroke\s*=\s*["'](#fff|#ffffff|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))["']/gi, 'stroke="#1E293B"')
    .replace(/stroke\s*:\s*(#fff|#ffffff|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))/gi, "stroke:#1E293B")
    .replace(/fill\s*=\s*["'](#fff|#ffffff|white)["']/gi, 'fill="none"');
  return svg;
}

function isValidSvgXml(svg: string): boolean {
  try {
    if (typeof DOMParser === "undefined") return true;
    const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
    return parsed.getElementsByTagName("parsererror").length === 0;
  } catch {
    return true;
  }
}

/**
 * Decode an AutoCAD `.dwg` (or binary `.dxf`) file entirely offline in-process using
 * LibreDWG WebAssembly (`@mlightcad/libredwg-web`) with 3-tier automatic fallback:
 *  1) Direct sanitized & XML-validated vector SVG
 *  2) LibreDWG DWG->ASCII DXF conversion (parsed by Nodera's Rust CAD engine)
 *  3) Embedded BMP/PNG preview thumbnail extraction
 */
export async function renderDwgFloorPlan(
  dataUrl: string,
  isDxf = false
): Promise<RenderedDwgResult> {
  const libredwg = await getLibreDwg();
  const buffer = dataUrlToArrayBuffer(dataUrl);
  const fileType = isDxf ? 1 : 0; // Dwg_File_Type.DXF = 1, DWG = 0
  const dwgPtr = libredwg.dwg_read_data(buffer, fileType);
  if (dwgPtr == null) {
    throw new Error("Unable to parse DWG binary structure (corrupted or unsupported DWG header).");
  }

  try {
    // Tier 1: Direct vector SVG conversion with full XML sanitization & validation
    try {
      const db = libredwg.convert(dwgPtr);
      const entityCount = Array.isArray(db?.entities) ? db.entities.length : 0;
      const rawSvg = libredwg.dwg_to_svg(db);
      if (rawSvg && rawSvg.includes("<svg")) {
        const vb = parseSvgViewBox(rawSvg);
        if (vb.valid) {
          const cleanSvg = sanitizeAndNormalizeCadSvg(rawSvg, vb.width, vb.height, vb.vbW, vb.vbH);
          if (isValidSvgXml(cleanSvg)) {
            return {
              dataUrl: `data:image/svg+xml;base64,${utf8ToBase64(cleanSvg)}`,
              width: vb.width,
              height: vb.height,
              entityCount,
            };
          }
        }
      }
    } catch {
      // Fall through to Tier 2 (DXF conversion)
    }

    // Tier 2: Convert DWG -> ASCII DXF via LibreDWG WASM and let Nodera's Rust parser render it
    try {
      const dxfBytes = libredwg.dwg_write_dxf(buffer);
      if (dxfBytes && dxfBytes.length > 100) {
        const dxfText = new TextDecoder("utf-8", { fatal: false }).decode(dxfBytes);
        if (dxfText.includes("ENTITIES")) {
          return {
            dataUrl: "",
            width: 1400,
            height: 960,
            entityCount: 0,
            dxfText,
          };
        }
      }
    } catch {
      // Fall through to Tier 3 (embedded thumbnail)
    }

    // Tier 3: Extract embedded BMP/PNG preview thumbnail from inside the DWG
    const thumb = libredwg.dwg_bmp(dwgPtr);
    if (thumb && thumb.data && thumb.data.length > 32) {
      const mime = thumb.type === 6 ? "image/png" : "image/bmp";
      return {
        dataUrl: `data:${mime};base64,${uint8ToBase64(thumb.data)}`,
        width: 1400,
        height: 960,
        entityCount: 0,
      };
    }

    throw new Error("DWG file contained no drawable CAD entities or embedded preview.");
  } finally {
    try {
      libredwg.dwg_free(dwgPtr);
    } catch {
      // ignore cleanup errors
    }
  }
}
