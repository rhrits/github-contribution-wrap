/**
 * Small canvas kit for the AI-wrap cards. Everything draws in a 1080-unit-wide design space and is a
 * pure function of its inputs: no Math.random, no clocks, no ctx.filter (Safari).
 */
import { makeCanvas } from "@/engine/art";
import { ctxOf, deepInk, grain, type AnyCanvas } from "@/engine/art/util";
import { alpha, mix } from "@/engine/core/color";
import { clamp, easeOutExpo, span, spring } from "@/engine/ease";
import type { Palette } from "@/engine/palettes";
import { mulberry32 } from "@/engine/rng";
import type { Ctx2D } from "@/engine/types";
import type { CanvasFonts } from "@/lib/fonts";

export const DESIGN_W = 1080;
/** A time at which every entrance animation has finished. */
export const SETTLED = 60;
export const MARGIN = 84;
export const TAU = Math.PI * 2;

export type Family = keyof CanvasFonts;

export type Kit = {
  ctx: Ctx2D;
  p: Palette;
  f: CanvasFonts;
  /** Design-space size (W is always DESIGN_W). */
  W: number;
  H: number;
  /** Seconds since the card appeared. */
  t: number;
  seed: number;
  /** Device pixels per design unit. */
  scale: number;
  /** Outline colour for shapes filled with an accent (always a deep ink). */
  deep: string;
  /** Raised paper colour for panels. */
  lift: string;
  /** Hard drop-shadow colour. */
  shadow: string;
};

export function createKit(ctx: Ctx2D, palette: Palette, fonts: CanvasFonts, w: number, h: number, t: number, seed: number): Kit {
  const scale = w / DESIGN_W;
  return {
    ctx,
    p: palette,
    f: fonts,
    W: DESIGN_W,
    H: h / scale,
    t,
    seed,
    scale,
    deep: deepInk(palette),
    lift: palette.dark ? mix(palette.bg, palette.ink, 0.1) : mix(palette.bg, "#FFFAF0", 0.72),
    shadow: palette.dark ? "rgba(0,0,0,0.55)" : palette.ink,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Paper stock (cached per pixel size + palette)
 * ---------------------------------------------------------------------------------------------- */

const stocks = new Map<string, AnyCanvas>();
const STOCK_LIMIT = 8;

function buildStock(w: number, h: number, p: Palette): AnyCanvas {
  const canvas = makeCanvas(w, h);
  const g = ctxOf(canvas);
  const s = w / DESIGN_W;
  g.fillStyle = p.bg;
  g.fillRect(0, 0, w, h);

  // Uneven ink coverage: a few soft blotches of the shade colour.
  const rand = mulberry32(0xa1a1 ^ (w * 31 + h));
  for (let i = 0; i < 7; i += 1) {
    const x = rand() * w;
    const y = rand() * h;
    const r = (0.25 + rand() * 0.35) * w;
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, alpha(p.bgShade, 0.55));
    blot.addColorStop(1, alpha(p.bgShade, 0));
    g.fillStyle = blot;
    g.fillRect(0, 0, w, h);
  }

  const pattern = g.createPattern(grain() as CanvasImageSource, "repeat");
  if (pattern) {
    g.save();
    g.globalCompositeOperation = p.dark ? "overlay" : "multiply";
    g.globalAlpha = p.dark ? 0.07 : 0.13;
    g.fillStyle = pattern;
    g.fillRect(0, 0, w, h);
    g.restore();
  }

  const vignette = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.58);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, p.dark ? "rgba(0,0,0,0.3)" : alpha(p.ink, 0.07));
  g.fillStyle = vignette;
  g.fillRect(0, 0, w, h);

  // Printer's tick frame.
  g.strokeStyle = alpha(p.inkSoft, 0.45);
  g.lineWidth = Math.max(1, 2 * s);
  g.setLineDash([3 * s, 12 * s]);
  g.strokeRect(24 * s, 24 * s, w - 48 * s, h - 48 * s);
  g.setLineDash([]);
  return canvas;
}

export function paper(k: Kit) {
  const w = Math.max(1, Math.round(k.W * k.scale));
  const h = Math.max(1, Math.round(k.H * k.scale));
  const key = `${w}x${h}|${k.p.bg}|${k.p.bgShade}|${k.p.ink}|${k.p.dark}`;
  let stock = stocks.get(key);
  if (!stock) {
    stock = buildStock(w, h, k.p);
    stocks.set(key, stock);
    if (stocks.size > STOCK_LIMIT) {
      const oldest = stocks.keys().next().value;
      if (oldest !== undefined) stocks.delete(oldest);
    }
  }
  k.ctx.drawImage(stock as CanvasImageSource, 0, 0, k.W, k.H);
}

/* ------------------------------------------------------------------------------------------------
 * Motion
 * ---------------------------------------------------------------------------------------------- */

export function enter(k: Kit, start: number, duration = 0.7) {
  return easeOutExpo(span(k.t, start, duration));
}

/** Fades and lifts `draw` into place starting at `start` seconds. */
export function rise(k: Kit, start: number, draw: () => void, dy = 46) {
  const p = enter(k, start);
  if (p <= 0.001) return;
  const { ctx } = k;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, p * 1.6);
  ctx.translate(0, (1 - p) * dy);
  draw();
  ctx.restore();
}

/** Springs `draw` (which draws around the origin) into place at (cx, cy). */
export function pop(k: Kit, start: number, cx: number, cy: number, draw: () => void, rotation = 0) {
  const e = k.t - start;
  if (e <= 0) return;
  const s = spring(e, { k: 210, c: 15 });
  if (s <= 0.001) return;
  const { ctx } = k;
  ctx.save();
  ctx.globalAlpha *= clamp(e * 7);
  ctx.translate(cx, cy);
  ctx.rotate(rotation * (0.4 + 0.6 * s));
  ctx.scale(s, s);
  draw();
  ctx.restore();
}

/* ------------------------------------------------------------------------------------------------
 * Text
 * ---------------------------------------------------------------------------------------------- */

export type TextStyle = {
  family?: Family;
  size: number;
  weight?: number;
  color?: string;
  align?: "left" | "center" | "right";
  baseline?: CanvasTextBaseline;
  /** Shrinks (down to `minScale`) and then ellipsizes to fit this width. */
  maxWidth?: number;
  minScale?: number;
  /** Extra letter spacing in em. */
  track?: number;
};

function setFont(k: Kit, st: TextStyle, size: number) {
  k.ctx.font = `${st.weight ?? 400} ${size}px ${k.f[st.family ?? "body"]}`;
}

export function widthOf(k: Kit, value: string, st: TextStyle, size = st.size) {
  setFont(k, st, size);
  const base = k.ctx.measureText(value).width;
  return st.track ? base + st.track * size * Math.max(0, Array.from(value).length - 1) : base;
}

/** Resolves the size (and, if needed, an ellipsized string) that fits `st.maxWidth`. */
export function fitted(k: Kit, value: string, st: TextStyle): { size: number; value: string } {
  if (!st.maxWidth) return { size: st.size, value };
  const min = st.size * (st.minScale ?? 0.5);
  let size = st.size;
  let width = widthOf(k, value, st, size);
  if (width > st.maxWidth) {
    size = Math.max(min, (size * st.maxWidth) / width);
    width = widthOf(k, value, st, size);
  }
  if (width <= st.maxWidth + 0.5) return { size, value };
  const chars = Array.from(value);
  while (chars.length > 1 && widthOf(k, `${chars.join("").trimEnd()}…`, st, size) > st.maxWidth) chars.pop();
  return { size, value: `${chars.join("").trimEnd()}…` };
}

/** Draws one line of text; returns its width and resolved size. */
export function text(k: Kit, raw: string, x: number, y: number, st: TextStyle): { width: number; size: number } {
  const { ctx } = k;
  const { size, value } = fitted(k, raw, st);
  setFont(k, st, size);
  ctx.fillStyle = st.color ?? k.p.ink;
  ctx.textBaseline = st.baseline ?? "alphabetic";
  const width = widthOf(k, value, st, size);
  const align = st.align ?? "left";
  if (!st.track) {
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
    return { width, size };
  }
  // Manual tracking: ctx.letterSpacing is missing in older Safari.
  ctx.textAlign = "left";
  let cx = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
  for (const ch of Array.from(value)) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + st.track * size;
  }
  return { width, size };
}

/** Uppercase mono specimen label. */
export function label(k: Kit, value: string, x: number, y: number, o: Partial<TextStyle> = {}) {
  return text(k, value.toUpperCase(), x, y, { family: "mono", size: 24, weight: 600, track: 0.08, color: k.p.inkSoft, ...o });
}

export function wrapLines(k: Kit, value: string, st: TextStyle, size: number, maxWidth: number): string[] {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && widthOf(k, next, st, size) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export type ParagraphStyle = TextStyle & { maxWidth: number; lineHeight?: number; maxLines?: number };

/** Wrapped text; (x, y) is the first baseline. Shrinks a little before truncating to `maxLines`. */
export function paragraph(k: Kit, value: string, x: number, y: number, st: ParagraphStyle): { height: number; lines: number; size: number } {
  const maxLines = st.maxLines ?? 99;
  let size = st.size;
  let lines = wrapLines(k, value, st, size, st.maxWidth);
  const floor = st.size * (st.minScale ?? 0.7);
  while (lines.length > maxLines && size > floor) {
    size *= 0.95;
    lines = wrapLines(k, value, st, size, st.maxWidth);
  }
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[\s.,;:]+$/, "")}…`;
  }
  const lh = size * (st.lineHeight ?? 1.28);
  lines.forEach((line, i) => {
    text(k, line, x, y + i * lh, { ...st, size, maxWidth: st.maxWidth + 2, minScale: 0.5 });
  });
  return { height: lines.length * lh, lines: lines.length, size };
}

/** Misregistered two-ink title: an accent ghost printed slightly off the ink layer. */
export function risoParagraph(k: Kit, value: string, x: number, y: number, st: ParagraphStyle, ghost: string) {
  const off = st.size * 0.035;
  k.ctx.save();
  k.ctx.globalAlpha *= 0.9;
  paragraph(k, value, x + off, y + off, { ...st, color: ghost });
  k.ctx.restore();
  return paragraph(k, value, x, y, st);
}

/* ------------------------------------------------------------------------------------------------
 * Shapes
 * ---------------------------------------------------------------------------------------------- */

export function rr(ctx: Ctx2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export type SheetStyle = { fill?: string; radius?: number; stroke?: string | null; lineWidth?: number; shadow?: number };

/** Paper panel with a hard offset shadow and an ink keyline. */
export function sheet(k: Kit, x: number, y: number, w: number, h: number, o: SheetStyle = {}) {
  const { ctx } = k;
  const radius = o.radius ?? 26;
  const shadow = o.shadow ?? 9;
  if (shadow > 0) {
    ctx.fillStyle = k.shadow;
    rr(ctx, x + shadow * 0.8, y + shadow, w, h, radius);
    ctx.fill();
  }
  ctx.fillStyle = o.fill ?? k.lift;
  rr(ctx, x, y, w, h, radius);
  ctx.fill();
  if (o.stroke !== null) {
    ctx.strokeStyle = o.stroke ?? (k.p.dark ? alpha(k.p.ink, 0.85) : k.p.ink);
    ctx.lineWidth = o.lineWidth ?? 3.5;
    ctx.stroke();
  }
}

export type PillStyle = { fill?: string; color?: string; size?: number; align?: "left" | "center" | "right"; stroke?: string | null; padX?: number; maxWidth?: number };

/** Mono capsule tag; (x, y) is the left/centre/right of its vertical middle. Returns its width. */
export function pill(k: Kit, value: string, x: number, y: number, o: PillStyle = {}) {
  const size = o.size ?? 24;
  const padX = o.padX ?? size * 0.9;
  const st: TextStyle = { family: "mono", size, weight: 600, track: 0.07, color: o.color ?? k.p.ink, baseline: "middle", maxWidth: o.maxWidth ? o.maxWidth - padX * 2 : undefined };
  const fit = fitted(k, value.toUpperCase(), st);
  const tw = widthOf(k, fit.value, st, fit.size);
  const w = tw + padX * 2;
  const h = size * 2.1;
  const align = o.align ?? "left";
  const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
  const { ctx } = k;
  rr(ctx, left, y - h / 2, w, h, h / 2);
  if (o.fill) {
    ctx.fillStyle = o.fill;
    ctx.fill();
  }
  if (o.stroke !== null) {
    ctx.strokeStyle = o.stroke ?? (o.color ?? k.p.ink);
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  text(k, fit.value, left + padX, y + size * 0.06, { ...st, size: fit.size, maxWidth: undefined });
  return w;
}

/** Neutral monogram chip: a filled disc with one or two letters (never a logo). */
export function monogram(k: Kit, cx: number, cy: number, r: number, letters: string, fill: string, o: { color?: string; ring?: boolean } = {}) {
  const { ctx } = k;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = k.deep;
  ctx.lineWidth = Math.max(2.5, r * 0.07);
  ctx.stroke();
  if (o.ring) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, 0, TAU);
    ctx.strokeStyle = alpha(k.deep, 0.28);
    ctx.lineWidth = Math.max(1.5, r * 0.025);
    ctx.setLineDash([r * 0.05, r * 0.09]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  text(k, letters, cx, cy + r * 0.06, { family: "sticker", size: r * 0.92, color: o.color ?? k.p.onAccent, align: "center", baseline: "middle", maxWidth: r * 1.45 });
}

/** Riso sun: a flat disc that breaks into stripes toward the horizon. */
export function risoSun(k: Kit, cx: number, cy: number, r: number, color: string, grow = 1) {
  if (grow <= 0.001) return;
  const { ctx } = k;
  const radius = r * grow;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TAU);
  ctx.clip();
  const g = ctx.createLinearGradient(0, cy - radius, 0, cy + radius);
  g.addColorStop(0, mix(color, k.p.accents[3], 0.35));
  g.addColorStop(1, color);
  ctx.fillStyle = g;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.fillStyle = k.p.bg;
  for (let i = 0; i < 6; i += 1) {
    const y = cy + radius * (0.2 + i * 0.14);
    ctx.fillRect(cx - radius, y, radius * 2, radius * (0.012 + i * 0.011));
  }
  ctx.restore();
}

export function dashedLine(k: Kit, x1: number, y1: number, x2: number, y2: number, color = alpha(k.p.ink, 0.3), width = 2.5) {
  const { ctx } = k;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash([4, 10]);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/** Strip of washi tape centred on (x, y). */
export function tape(k: Kit, x: number, y: number, w: number, angle: number, color: string) {
  const { ctx } = k;
  const h = w * 0.3;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = alpha(color, 0.78);
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2);
  ctx.lineTo(w / 2 - 6, -h / 2);
  ctx.lineTo(w / 2, -h / 4);
  ctx.lineTo(w / 2 - 6, 0);
  ctx.lineTo(w / 2, h / 4);
  ctx.lineTo(w / 2 - 6, h / 2);
  ctx.lineTo(-w / 2, h / 2);
  ctx.lineTo(-w / 2 + 6, h / 4);
  ctx.lineTo(-w / 2, 0);
  ctx.lineTo(-w / 2 + 6, -h / 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = alpha("#FFFFFF", 0.22);
  ctx.fillRect(-w / 2 + 8, -h / 2 + h * 0.18, w - 16, h * 0.14);
  ctx.restore();
}

export type IconKind = "sun" | "dusk" | "moon" | "cloud" | "all";

/** Tiny time-of-day pictograms, drawn in a box of `size` centred on (cx, cy). */
export function icon(k: Kit, kind: IconKind, cx: number, cy: number, size: number, color: string) {
  const { ctx } = k;
  const r = size / 2;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.09);
  ctx.lineCap = "round";
  if (kind === "sun" || kind === "cloud") {
    const sr = kind === "sun" ? r * 0.42 : r * 0.3;
    const sx = kind === "sun" ? cx : cx + r * 0.3;
    const sy = kind === "sun" ? cy : cy - r * 0.3;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * sr * 1.5, sy + Math.sin(a) * sr * 1.5);
      ctx.lineTo(sx + Math.cos(a) * sr * 2.05, sy + Math.sin(a) * sr * 2.05);
      ctx.stroke();
    }
    if (kind === "cloud") {
      ctx.fillStyle = k.p.bg;
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy + r * 0.32, r * 0.42, 0, TAU);
      ctx.arc(cx + r * 0.12, cy + r * 0.2, r * 0.52, 0, TAU);
      ctx.arc(cx + r * 0.5, cy + r * 0.38, r * 0.36, 0, TAU);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy + r * 0.32, r * 0.3, 0, TAU);
      ctx.arc(cx + r * 0.12, cy + r * 0.2, r * 0.4, 0, TAU);
      ctx.arc(cx + r * 0.5, cy + r * 0.38, r * 0.24, 0, TAU);
      ctx.rect(cx - r * 0.3, cy + r * 0.3, r * 0.8, r * 0.32);
      ctx.fill();
    }
  } else if (kind === "dusk") {
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.25, r * 0.55, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.95, cy + r * 0.25);
    ctx.lineTo(cx + r * 0.95, cy + r * 0.25);
    ctx.moveTo(cx - r * 0.6, cy + r * 0.6);
    ctx.lineTo(cx + r * 0.6, cy + r * 0.6);
    ctx.stroke();
  } else if (kind === "moon") {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.7, 0, TAU);
    ctx.fill();
    ctx.fillStyle = k.p.bg;
    ctx.beginPath();
    ctx.arc(cx + r * 0.34, cy - r * 0.22, r * 0.62, 0, TAU);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.7, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.38);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + r * 0.3, cy + r * 0.18);
    ctx.stroke();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------------------------------------
 * Almanac furniture
 * ---------------------------------------------------------------------------------------------- */

/** Running head with a double rule. Returns the y just below it. */
export function header(k: Kit, y: number, left: string, right: string) {
  const { ctx } = k;
  label(k, left, MARGIN, y, { size: 22, color: k.p.ink, maxWidth: k.W - MARGIN * 2 - 260 });
  label(k, right, k.W - MARGIN, y, { size: 22, color: k.p.ink, align: "right" });
  ctx.fillStyle = k.p.ink;
  ctx.fillRect(MARGIN, y + 20, k.W - MARGIN * 2, 5);
  ctx.fillStyle = alpha(k.p.ink, 0.5);
  ctx.fillRect(MARGIN, y + 30, k.W - MARGIN * 2, 2);
  return y + 32;
}

/** Colophon: the honesty line on the left, the wordmark on the right. */
export function footer(k: Kit, y: number, note = "Self-reported · not measured") {
  label(k, note, MARGIN, y, { size: 19, color: k.p.inkSoft });
  const tail = "— the commit almanac";
  const tailStyle: TextStyle = { family: "mono", size: 19, weight: 600, track: 0.08, color: k.p.inkSoft, align: "right" };
  const tw = widthOf(k, tail.toUpperCase(), tailStyle);
  text(k, tail.toUpperCase(), k.W - MARGIN, y, tailStyle);
  text(k, "WRAP.", k.W - MARGIN - tw - 12, y, { family: "display", size: 34, color: k.p.ink, align: "right" });
}

export { alpha, mix, clamp };
