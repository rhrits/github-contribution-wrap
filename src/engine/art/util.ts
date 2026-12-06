import type { Ctx2D } from "@/engine/types";
import { mulberry32 } from "@/engine/rng";

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** Creates a 2D canvas that works on the main thread and in workers (OffscreenCanvas first). */
export function makeCanvas(w: number, h: number): AnyCanvas {
  const width = Math.max(1, Math.ceil(w));
  const height = Math.max(1, Math.ceil(h));
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function ctxOf(canvas: AnyCanvas, readback = false): Ctx2D {
  const options = readback ? { willReadFrequently: true } : undefined;
  const ctx = (canvas as HTMLCanvasElement).getContext("2d", options) as Ctx2D | null;
  if (!ctx) throw new Error("2D canvas context unavailable");
  return ctx;
}

const scratchPool = new Map<string, { canvas: AnyCanvas; ctx: Ctx2D }>();

/** Reusable scratch canvas, cleared and with an identity transform. Contents are invalid after the next call with the same key. */
export function scratch(key: string, w: number, h: number) {
  const width = Math.max(1, Math.ceil(w));
  const height = Math.max(1, Math.ceil(h));
  let entry = scratchPool.get(key);
  if (!entry) {
    const canvas = makeCanvas(width, height);
    entry = { canvas, ctx: ctxOf(canvas) };
    scratchPool.set(key, entry);
  }
  const { canvas, ctx } = entry;
  if (canvas.width < width || canvas.height < height) {
    canvas.width = Math.max(canvas.width, width);
    canvas.height = Math.max(canvas.height, height);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.shadowColor = "rgba(0,0,0,0)";
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return entry;
}

/* ---------- colour ---------- */

export type RGBA = [number, number, number, number];
const colorCache = new Map<string, RGBA>();

export function parseColor(input: string): RGBA {
  const cached = colorCache.get(input);
  if (cached) return cached;
  const value = input.trim().toLowerCase();
  let out: RGBA = [0, 0, 0, 1];
  if (value.startsWith("#")) {
    let hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join("");
    const n = parseInt(hex.slice(0, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    out = [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
  } else {
    const match = value.match(/rgba?\(([^)]+)\)/);
    if (match) {
      const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      out = [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
    }
  }
  colorCache.set(input, out);
  return out;
}

const toCss = ([r, g, b, a]: RGBA) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${+a.toFixed(3)})`;

/** Same colour with its alpha multiplied by `alpha`. */
export function alpha(color: string, value: number) {
  const c = parseColor(color);
  return toCss([c[0], c[1], c[2], c[3] * Math.max(0, Math.min(1, value))]);
}

export function mix(a: string, b: string, p: number) {
  const x = parseColor(a);
  const y = parseColor(b);
  return toCss([x[0] + (y[0] - x[0]) * p, x[1] + (y[1] - x[1]) * p, x[2] + (y[2] - x[2]) * p, x[3] + (y[3] - x[3]) * p]);
}

export function luminance(color: string) {
  const [r, g, b] = parseColor(color);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/* ---------- paths ---------- */

export function roundRectPath(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** Four-point sparkle centred on (x, y). */
export function sparklePath(ctx: Ctx2D, x: number, y: number, r: number) {
  const k = r * 0.22;
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + k, y - k, x + r, y);
  ctx.quadraticCurveTo(x + k, y + k, x, y + r);
  ctx.quadraticCurveTo(x - k, y + k, x - r, y);
  ctx.quadraticCurveTo(x - k, y - k, x, y - r);
  ctx.closePath();
}

export function starPath(ctx: Ctx2D, x: number, y: number, outer: number, inner: number, points: number, rotation = -Math.PI / 2) {
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}

/**
 * Stylised flame with a main tip and two side licks. (cx, by) is the centre of the base,
 * the flame grows upwards to by - h. `sway` (−1..1) bends the tips.
 */
export function flamePath(ctx: Ctx2D, cx: number, by: number, w: number, h: number, sway = 0, lick = 1) {
  const hw = w / 2;
  const s = sway * w * 0.18;
  ctx.moveTo(cx, by);
  ctx.bezierCurveTo(cx - hw * 1.02, by, cx - hw * 1.05, by - h * 0.32, cx - hw * 0.82, by - h * 0.5);
  ctx.quadraticCurveTo(cx - hw * 0.72 + s * 0.4, by - h * (0.6 + 0.14 * lick), cx - hw * 0.62 + s * 0.6, by - h * (0.62 + 0.16 * lick));
  ctx.quadraticCurveTo(cx - hw * 0.4, by - h * 0.52, cx - hw * 0.3, by - h * 0.56);
  ctx.bezierCurveTo(cx - hw * 0.22, by - h * 0.74, cx + s * 0.6 - hw * 0.12, by - h * 0.86, cx + s, by - h);
  ctx.bezierCurveTo(cx + s * 0.6 + hw * 0.3, by - h * 0.82, cx + hw * 0.36, by - h * 0.64, cx + hw * 0.3, by - h * 0.5);
  ctx.quadraticCurveTo(cx + hw * 0.5, by - h * 0.5, cx + hw * 0.6 + s * 0.6, by - h * (0.58 + 0.12 * lick));
  ctx.bezierCurveTo(cx + hw * 0.9, by - h * 0.44, cx + hw * 1.04, by - h * 0.2, cx + hw * 0.86, by - h * 0.08);
  ctx.quadraticCurveTo(cx + hw * 0.6, by, cx, by);
  ctx.closePath();
}

/* ---------- grain ---------- */

let grainTile: AnyCanvas | null = null;

/** 128 px seeded monochrome grain tile (transparent background), built once. */
export function grain(): AnyCanvas {
  if (grainTile) return grainTile;
  const size = 128;
  const canvas = makeCanvas(size, size);
  const ctx = ctxOf(canvas, true);
  const image = ctx.createImageData(size, size);
  const rand = mulberry32(0x5eed);
  for (let i = 0; i < size * size; i += 1) {
    const v = rand();
    const light = v > 0.5;
    image.data[i * 4] = light ? 255 : 20;
    image.data[i * 4 + 1] = light ? 250 : 16;
    image.data[i * 4 + 2] = light ? 240 : 30;
    image.data[i * 4 + 3] = Math.round(Math.abs(v - 0.5) * 2 * 255);
  }
  ctx.putImageData(image, 0, 0);
  grainTile = canvas;
  return canvas;
}

/** Uniform scale of the current transform (for shadow sizes, which ignore the transform). */
export function transformScale(ctx: Ctx2D) {
  const m = ctx.getTransform();
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
}

/** Outline colour used for characters and pictograms: always a deep ink, even on night palettes. */
export function deepInk(palette: { dark: boolean; ink: string; bg: string }) {
  return palette.dark ? "#120E18" : palette.ink;
}
