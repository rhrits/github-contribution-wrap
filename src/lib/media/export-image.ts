import type { Ctx2D } from "@/engine/types";

export type ExportImageOptions = {
  width: number;
  height: number;
  draw: (ctx: Ctx2D) => void;
  type?: "image/png" | "image/jpeg";
  /** JPEG quality 0..1; ignored for PNG. */
  quality?: number;
};

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") {
    try {
      const canvas = new OffscreenCanvas(width, height);
      // Safari < 16.4 has OffscreenCanvas without a 2D context.
      if (canvas.getContext("2d")) return canvas;
    } catch {
      // fall through to a DOM canvas
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(",", 2);
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "image/png";
  const bytes = atob(body);
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = bytes.charCodeAt(i);
  return new Blob([out], { type: mime });
}

async function canvasToBlob(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob({ type, quality });
  }
  const element = canvas as HTMLCanvasElement;
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      element.toBlob(resolve, type, quality);
    } catch {
      resolve(null);
    }
  });
  if (blob && blob.size > 0) return blob;
  // Old Safari occasionally hands back null from toBlob for large canvases.
  return dataUrlToBlob(element.toDataURL(type, quality));
}

/**
 * Renders `draw` onto a canvas of exactly width×height pixels (devicePixelRatio is deliberately
 * ignored) and encodes it. The canvas is released afterwards so iOS can reclaim its memory.
 */
export async function exportImage(o: ExportImageOptions): Promise<Blob> {
  const width = Math.max(1, Math.round(o.width));
  const height = Math.max(1, Math.round(o.height));
  const type = o.type ?? "image/png";
  const canvas = createCanvas(width, height);
  try {
    const ctx = canvas.getContext("2d", { alpha: type === "image/png" }) as Ctx2D | null;
    if (!ctx) throw new Error(`Could not create a ${width}×${height} canvas (the device may be out of memory).`);
    o.draw(ctx);
    try {
      return await canvasToBlob(canvas, type, o.quality);
    } catch (error) {
      if (canvas instanceof HTMLCanvasElement) throw error;
      // convertToBlob failed (seen on some WebKit builds): copy to a DOM canvas and retry there.
      const fallback = document.createElement("canvas");
      fallback.width = width;
      fallback.height = height;
      try {
        fallback.getContext("2d")?.drawImage(canvas, 0, 0);
        return await canvasToBlob(fallback, type, o.quality);
      } finally {
        fallback.width = 0;
        fallback.height = 0;
      }
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
