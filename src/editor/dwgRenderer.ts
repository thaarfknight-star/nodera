import type { LibreDwgEx } from "@mlightcad/libredwg-web";

export interface RenderedDwgResult {
  dataUrl: string;
  width: number;
  height: number;
  entityCount: number;
}

let cachedInstancePromise: Promise<LibreDwgEx> | null = null;

async function getLibreDwg(): Promise<LibreDwgEx> {
  if (!cachedInstancePromise) {
    cachedInstancePromise = (async () => {
      const mod = await import("@mlightcad/libredwg-web");
      return await mod.LibreDwg.create("/wasm");
    })();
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
 * Parse SVG viewBox or width/height attributes to preserve exact architectural aspect ratio.
 */
function extractSvgDimensions(svg: string): { width: number; height: number } {
  const vbMatch = svg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
      const maxDim = 1400;
      const scale = maxDim / Math.max(parts[2], parts[3]);
      return {
        width: Math.max(240, Math.round(parts[2] * scale)),
        height: Math.max(180, Math.round(parts[3] * scale)),
      };
    }
  }
  const wMatch = svg.match(/\bwidth\s*=\s*["']([\d.]+)/i);
  const hMatch = svg.match(/\bheight\s*=\s*["']([\d.]+)/i);
  const w = wMatch ? Number(wMatch[1]) : 1400;
  const h = hMatch ? Number(hMatch[1]) : 960;
  if (w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h)) {
    const scale = 1400 / Math.max(w, h);
    return {
      width: Math.max(240, Math.round(w * scale)),
      height: Math.max(180, Math.round(h * scale)),
    };
  }
  return { width: 1400, height: 960 };
}

/**
 * Ensure white/near-white CAD strokes from dark-background AutoCAD files render crisply
 * in Light Mode (and invert cleanly in Dark Mode via Nodera's GPU floor-plan cache).
 */
function normalizeCadSvgForLightCanvas(svg: string): string {
  return svg
    .replace(/stroke\s*=\s*["'](#fff|#ffffff|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))["']/gi, 'stroke="#1E293B"')
    .replace(/stroke\s*:\s*(#fff|#ffffff|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))/gi, "stroke:#1E293B")
    .replace(/fill\s*=\s*["'](#fff|#ffffff|white)["']/gi, 'fill="none"');
}

/**
 * Decode an AutoCAD `.dwg` (or binary `.dxf`) file entirely offline in-process using
 * LibreDWG WebAssembly (`@mlightcad/libredwg-web`) and return a normalized SVG data URL.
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
    const db = libredwg.convert(dwgPtr);
    const entityCount = Array.isArray(db?.entities) ? db.entities.length : 0;
    const rawSvg = libredwg.dwg_to_svg(db);

    if (rawSvg && rawSvg.includes("<svg") && rawSvg.length > 80) {
      const normalizedSvg = normalizeCadSvgForLightCanvas(rawSvg);
      const { width, height } = extractSvgDimensions(normalizedSvg);
      return {
        dataUrl: `data:image/svg+xml;base64,${utf8ToBase64(normalizedSvg)}`,
        width,
        height,
        entityCount,
      };
    }

    // Fallback: extract embedded BMP/PNG preview thumbnail from inside the DWG if vector conversion was empty
    const thumb = libredwg.dwg_bmp(dwgPtr);
    if (thumb && thumb.data && thumb.data.length > 32) {
      const mime = thumb.type === 6 ? "image/png" : "image/bmp";
      return {
        dataUrl: `data:${mime};base64,${uint8ToBase64(thumb.data)}`,
        width: 1400,
        height: 960,
        entityCount,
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
