import { useEffect, useState } from "react";

interface CachedTextures {
  normalUrl: string;
  invertedUrl?: string;
  invertPromise?: Promise<string>;
}

const textureCache = new Map<string, CachedTextures>();

function dataUrlToBlobUrl(dataUrl: string): string {
  if (!dataUrl.startsWith("data:")) return dataUrl;
  try {
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx < 0) return dataUrl;
    const header = dataUrl.slice(5, commaIdx);
    const isBase64 = header.includes(";base64");
    const mime = header.split(";")[0] || "application/octet-stream";
    const body = dataUrl.slice(commaIdx + 1);
    if (isBase64) {
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return URL.createObjectURL(new Blob([bytes], { type: mime }));
    }
    return URL.createObjectURL(new Blob([decodeURIComponent(body)], { type: mime }));
  } catch {
    return dataUrl;
  }
}

function getOrCreateEntry(dataUrl: string): CachedTextures {
  const existing = textureCache.get(dataUrl);
  if (existing) return existing;
  const entry: CachedTextures = {
    normalUrl: dataUrlToBlobUrl(dataUrl),
  };
  textureCache.set(dataUrl, entry);
  return entry;
}

/**
 * Pre-bakes a dark-mode inverted version of the floor plan ONCE onto an offscreen canvas
 * so live SVG rendering never runs a slow per-frame CPU CSS `filter: invert(...)` during
 * pan, zoom, or opacity slider drags.
 */
function bakeInvertedTexture(entry: CachedTextures): Promise<string> {
  if (entry.invertedUrl) return Promise.resolve(entry.invertedUrl);
  if (entry.invertPromise) return entry.invertPromise;

  entry.invertPromise = new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 2048;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1400) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 950) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(entry.normalUrl);
          return;
        }
        ctx.filter = "invert(0.88) hue-rotate(180deg)";
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              entry.invertedUrl = URL.createObjectURL(blob);
              resolve(entry.invertedUrl);
            } else {
              resolve(entry.normalUrl);
            }
          },
          "image/webp",
          0.9
        );
      } catch {
        resolve(entry.normalUrl);
      }
    };
    img.onerror = () => resolve(entry.normalUrl);
    img.src = entry.normalUrl;
  });

  return entry.invertPromise;
}

/**
 * React hook returning a lightweight GPU-friendly `blob:` URL for a floor plan layer.
 * When `inverted` is true, returns the one-time pre-baked dark-mode texture with ZERO live CSS filter.
 */
export function useFloorPlanHref(dataUrl: string, inverted: boolean): string {
  const entry = getOrCreateEntry(dataUrl);
  const [href, setHref] = useState<string>(() =>
    inverted && entry.invertedUrl ? entry.invertedUrl : entry.normalUrl
  );

  useEffect(() => {
    const cur = getOrCreateEntry(dataUrl);
    if (!inverted) {
      setHref(cur.normalUrl);
      return;
    }
    if (cur.invertedUrl) {
      setHref(cur.invertedUrl);
      return;
    }
    setHref(cur.normalUrl);
    let cancelled = false;
    void bakeInvertedTexture(cur).then((url) => {
      if (!cancelled) setHref(url);
    });
    return () => {
      cancelled = true;
    };
  }, [dataUrl, inverted]);

  return href;
}
