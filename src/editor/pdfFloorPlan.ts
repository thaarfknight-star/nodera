import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export interface RenderedPdfPage {
  pngDataUrl: string;
  width: number;
  height: number;
  pageNumber: number;
  numPages: number;
}

let workerConfigured = false;
const pdfBytesCache = new Map<string, Uint8Array>();

function decodeBase64DataUrl(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(",");
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function hasCachedPdf(cacheKey: string): boolean {
  return pdfBytesCache.has(cacheKey);
}

export function clearCachedPdf(cacheKey: string): void {
  pdfBytesCache.delete(cacheKey);
}

/**
 * Renders a single page of an architectural PDF floor plan to a crisp high-DPI PNG data URL.
 * Caches raw bytes in memory so multi-page PDF blueprints can switch floors instantly.
 */
export async function renderPdfFloorPlanPage(
  source: { dataUrl?: string; cacheKey: string },
  pageNumber = 1
): Promise<RenderedPdfPage> {
  let bytes = pdfBytesCache.get(source.cacheKey);
  if (!bytes) {
    if (!source.dataUrl) {
      throw new Error("PDF data is not cached; please re-import the PDF file.");
    }
    bytes = decodeBase64DataUrl(source.dataUrl);
    pdfBytesCache.set(source.cacheKey, bytes);
  }

  const pdfjs = await import("pdfjs-dist");
  if (!workerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }

  // Pass a copy because pdf.js transfers/detaches the underlying ArrayBuffer
  const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const clampedPage = Math.max(1, Math.min(numPages, pageNumber));
  const page = await pdf.getPage(clampedPage);

  const baseViewport = page.getViewport({ scale: 1.0 });
  // Render at crisp architectural DPI (target ~2400px on longest edge, capped at 3200px)
  const longest = Math.max(baseViewport.width, baseViewport.height, 1);
  const renderScale = Math.max(1.25, Math.min(2.4, 1920 / longest));
  const viewport = page.getViewport({ scale: renderScale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    await loadingTask.destroy();
    throw new Error("Failed to initialize 2D canvas context for PDF rendering.");
  }

  // White paper background so architectural dark-mode inversion works cleanly
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, canvas, viewport }).promise;
  let pngDataUrl = canvas.toDataURL("image/webp", 0.90);
  if (!pngDataUrl.startsWith("data:image/webp")) {
    pngDataUrl = canvas.toDataURL("image/png");
  }
  await loadingTask.destroy();

  // Normalize canvas underlay width to ~1600 world units preserving exact PDF aspect ratio
  const targetW = 1600;
  const aspect = baseViewport.height / Math.max(1, baseViewport.width);

  return {
    pngDataUrl,
    width: targetW,
    height: Math.max(240, Math.round(targetW * aspect)),
    pageNumber: clampedPage,
    numPages,
  };
}
