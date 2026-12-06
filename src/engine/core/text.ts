import { MOTION, clamp, easeOutExpo, span, spring } from "../ease";
import { hash2 } from "../rng";
import type { CanvasFonts } from "@/lib/fonts";
import type { Ctx2D, Rect, RenderContext } from "../types";
import { slap } from "./motion";

/**
 * Typography. Sizes are DESIGN px (scaled by rc.s here); positions are canvas px.
 * Tracking is in em (0.06 = +6%), drawn manually because ctx.letterSpacing is not universal.
 */

export type Family = keyof CanvasFonts;

export type TextStyle = {
  family?: Family;
  /** Design px. */
  size: number;
  weight?: number | string;
  color?: string;
  align?: "left" | "center" | "right";
  baseline?: "alphabetic" | "top" | "middle" | "bottom";
  /** Extra space between characters, in em. */
  tracking?: number;
  uppercase?: boolean;
  /** Canvas px: the text shrinks (down to minSize) to fit. */
  maxWidth?: number;
  /** Design px floor for maxWidth shrinking. */
  minSize?: number;
  /** Line height multiplier for multi-line helpers. */
  lineHeight?: number;
};

export function font(rc: RenderContext, family: Family, designPx: number, weight: number | string = 400) {
  return `${weight} ${Math.max(1, designPx * rc.s).toFixed(2)}px ${rc.fonts[family]}`;
}

export function setFont(rc: RenderContext, family: Family, designPx: number, weight: number | string = 400) {
  rc.ctx.font = font(rc, family, designPx, weight);
  return designPx * rc.s;
}

const prep = (text: string, st: TextStyle) => (st.uppercase ? text.toUpperCase() : text);

function applyStyle(rc: RenderContext, st: TextStyle, size = st.size) {
  const family = st.family ?? "body";
  const weight = st.weight ?? (family === "mono" ? 500 : 400);
  rc.ctx.font = font(rc, family, size, weight);
  return size * rc.s;
}

/** x offset of every character (kerning-preserving) plus total width, for the ctx's current font. */
function layoutChars(ctx: Ctx2D, text: string, trackPx: number) {
  const chars = Array.from(text);
  const xs: number[] = [];
  let prefix = "";
  for (let i = 0; i < chars.length; i += 1) {
    xs.push(i === 0 ? 0 : ctx.measureText(prefix).width + i * trackPx);
    prefix += chars[i];
  }
  const width = ctx.measureText(text).width + Math.max(0, chars.length - 1) * trackPx;
  return { chars, xs, width };
}

/** Width in canvas px of `text` in `st` (ignores maxWidth). */
export function measureText(rc: RenderContext, text: string, st: TextStyle) {
  const px = applyStyle(rc, st);
  const str = prep(text, st);
  const n = Array.from(str).length;
  return rc.ctx.measureText(str).width + Math.max(0, n - 1) * (st.tracking ?? 0) * px;
}

/** Design-px size at which `text` fits `maxWidth` (never larger than st.size, never below minSize). */
export function fitText(rc: RenderContext, text: string, st: TextStyle, maxWidth: number) {
  const w = measureText(rc, text, st);
  if (w <= maxWidth || w === 0) return st.size;
  return Math.max(st.minSize ?? st.size * 0.3, st.size * (maxWidth / w) * 0.995);
}

/** Convert a baseline choice into an alphabetic-baseline y (so manual glyph layout stays consistent). */
function alphabeticY(y: number, px: number, baseline: TextStyle["baseline"]) {
  switch (baseline) {
    case "top":
      return y + px * 0.8;
    case "middle":
      return y + px * 0.34;
    case "bottom":
      return y - px * 0.22;
    default:
      return y;
  }
}

export type TextMetrics2 = { width: number; px: number; size: number; x: number; y: number };

/** Single line of text with tracking, alignment and shrink-to-fit. Returns the drawn metrics. */
export function drawText(rc: RenderContext, text: string, x: number, y: number, st: TextStyle): TextMetrics2 {
  const { ctx } = rc;
  const str = prep(text, st);
  const size = st.maxWidth ? fitText(rc, str, { ...st, uppercase: false }, st.maxWidth) : st.size;
  const px = applyStyle(rc, st, size);
  const track = (st.tracking ?? 0) * px;
  const by = alphabeticY(y, px, st.baseline);
  ctx.fillStyle = st.color ?? rc.palette.ink;
  ctx.textBaseline = "alphabetic";
  let width: number;
  let left: number;
  if (!track) {
    width = ctx.measureText(str).width;
    left = st.align === "center" ? x - width / 2 : st.align === "right" ? x - width : x;
    ctx.textAlign = "left";
    ctx.fillText(str, left, by);
  } else {
    const lay = layoutChars(ctx, str, track);
    width = lay.width;
    left = st.align === "center" ? x - width / 2 : st.align === "right" ? x - width : x;
    ctx.textAlign = "left";
    for (let i = 0; i < lay.chars.length; i += 1) ctx.fillText(lay.chars[i], left + lay.xs[i], by);
  }
  return { width, px, size, x: left, y: by };
}

/** Greedy word wrap. Overflowing last line gets an ellipsis. */
export function wrapLines(rc: RenderContext, text: string, st: TextStyle, maxWidth: number, maxLines = 99) {
  const words = prep(text, st).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  const fits = (s: string) => measureText(rc, s, { ...st, uppercase: false }) <= maxWidth;
  for (let i = 0; i < words.length; i += 1) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (!line || fits(next)) {
      line = next;
      continue;
    }
    lines.push(line);
    line = words[i];
    if (lines.length === maxLines) {
      line = "";
      // Out of room: ellipsize the last kept line.
      let last = `${lines[maxLines - 1]}…`;
      while (last.length > 2 && !fits(last)) last = `${last.slice(0, -2).trimEnd()}…`;
      lines[maxLines - 1] = last;
      break;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Wrapped paragraph. `y` is the first line's baseline position (per st.baseline). Returns the block height. */
export function drawParagraph(
  rc: RenderContext,
  text: string,
  x: number,
  y: number,
  st: TextStyle & { maxWidth: number; maxLines?: number },
) {
  const lines = wrapLines(rc, text, st, st.maxWidth, st.maxLines);
  const lh = st.size * rc.s * (st.lineHeight ?? 1.25);
  lines.forEach((line, i) => drawText(rc, line, x, y + i * lh, { ...st, uppercase: false, maxWidth: undefined }));
  return { lines, height: lines.length * lh, lineHeight: lh };
}

export type TextBlock = { size: number; lines: string[]; lineHeight: number; height: number; width: number };

/**
 * Largest size ≤ st.size (≥ st.minSize) at which `text` wraps into ≤ maxLines lines that each fit
 * maxWidth and whose total height fits maxHeight. Use for hero titles (names can be 3 or 40 chars).
 */
export function fitBlock(rc: RenderContext, text: string, st: TextStyle, maxWidth: number, maxHeight: number, maxLines = 2): TextBlock {
  const min = st.minSize ?? st.size * 0.25;
  const lhk = st.lineHeight ?? 1.02;
  for (let size = st.size; ; size *= 0.94) {
    const s2 = { ...st, size: Math.max(min, size) };
    const lines = wrapLines(rc, text, s2, maxWidth, 99);
    const widths = lines.map((line) => measureText(rc, line, { ...s2, uppercase: false }));
    const width = Math.max(0, ...widths);
    const lineHeight = s2.size * rc.s * lhk;
    const height = lineHeight * (lines.length - 1) + s2.size * rc.s;
    if ((lines.length <= maxLines && width <= maxWidth && height <= maxHeight) || size <= min) {
      if (lines.length > maxLines) {
        const kept = wrapLines(rc, text, s2, maxWidth, maxLines);
        return { size: s2.size, lines: kept, lineHeight, height: lineHeight * (kept.length - 1) + s2.size * rc.s, width };
      }
      return { size: s2.size, lines, lineHeight, height, width };
    }
  }
}

/** Uppercase, tracked Martian Mono caption. */
export function monoLabel(
  rc: RenderContext,
  text: string,
  x: number,
  y: number,
  o: Partial<TextStyle> = {},
) {
  return drawText(rc, text, x, y, {
    family: "mono",
    size: 18,
    weight: 500,
    tracking: 0.06,
    uppercase: true,
    color: rc.palette.inkSoft,
    ...o,
  });
}

/**
 * Char Cascade: every character springs up into place, staggered (MOTION.cascadePerChar, the
 * whole word within MOTION.cascadeMax). Settles to exactly drawText's output.
 */
export function cascadeText(rc: RenderContext, text: string, x: number, y: number, st: TextStyle, start: number) {
  const str = prep(text, st);
  const chars = Array.from(str);
  const step = Math.min(MOTION.cascadePerChar, MOTION.cascadeMax / Math.max(1, chars.length));
  const done = rc.t - (start + step * chars.length) > 1.1;
  if (done) return drawText(rc, str, x, y, { ...st, uppercase: false });
  const { ctx } = rc;
  const size = st.maxWidth ? fitText(rc, str, { ...st, uppercase: false }, st.maxWidth) : st.size;
  const px = applyStyle(rc, st, size);
  const lay = layoutChars(ctx, str, (st.tracking ?? 0) * px);
  const left = st.align === "center" ? x - lay.width / 2 : st.align === "right" ? x - lay.width : x;
  const by = alphabeticY(y, px, st.baseline);
  ctx.fillStyle = st.color ?? rc.palette.ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const base = ctx.globalAlpha;
  for (let i = 0; i < chars.length; i += 1) {
    const local = rc.t - start - i * step;
    if (local <= 0) continue;
    const k = spring(local, { k: 240, c: 17 });
    const cw = ctx.measureText(chars[i]).width;
    const cx = left + lay.xs[i] + cw / 2;
    const tilt = (hash2(i, 7) - 0.5) * 0.5 * (1 - k);
    ctx.save();
    ctx.globalAlpha = base * clamp(local / 0.14);
    ctx.translate(cx, by + (1 - k) * px * 0.5);
    ctx.rotate(tilt);
    ctx.fillText(chars[i], -cw / 2, 0);
    ctx.restore();
  }
  return { width: lay.width, px, size, x: left, y: by };
}

export const formatInt = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * Odometer: easeOutExpo count over MOTION.odometer with a per-digit roll; settles on the exact
 * `format(value)`. Non-integer formats (e.g. "6.5k") count up without the roll.
 */
export function odometer(
  rc: RenderContext,
  value: number,
  x: number,
  y: number,
  st: TextStyle,
  o: { start: number; duration?: number; format?: (n: number) => string },
) {
  const format = o.format ?? formatInt;
  const finalText = format(value);
  const p = span(rc.t, o.start, o.duration ?? MOTION.odometer);
  if (p >= 1 || value === 0) return drawText(rc, finalText, x, y, st);
  const current = value * easeOutExpo(p);
  if (!/^[\d,]+$/.test(finalText) || value < 0) return drawText(rc, format(Math.floor(current)), x, y, st);

  const { ctx } = rc;
  const size = st.maxWidth ? fitText(rc, finalText, st, st.maxWidth) : st.size;
  const px = applyStyle(rc, st, size);
  const lay = layoutChars(ctx, finalText, (st.tracking ?? 0) * px);
  const left = st.align === "center" ? x - lay.width / 2 : st.align === "right" ? x - lay.width : x;
  const by = alphabeticY(y, px, st.baseline);
  const lineH = px * 1.05;
  const top = by - px * 0.86;
  ctx.fillStyle = st.color ?? rc.palette.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const digitsTotal = lay.chars.filter((ch) => ch !== ",").length;
  let place = digitsTotal;
  let leftVisible = false;
  for (let i = 0; i < lay.chars.length; i += 1) {
    const ch = lay.chars[i];
    const cw = ctx.measureText(ch).width;
    const cx = left + lay.xs[i] + cw / 2;
    if (ch === ",") {
      if (leftVisible) ctx.fillText(",", cx, by);
      continue;
    }
    place -= 1;
    const unit = 10 ** place;
    const visible = place === 0 || current >= unit;
    const rollingIn = !visible && current >= unit - 1;
    leftVisible = visible;
    if (!visible && !rollingIn) continue;
    const digit = Math.floor(current / unit) % 10;
    const roll = place === 0 ? current - Math.floor(current) : clamp((current % unit) - (unit - 1));
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - cw, top, cw * 2, lineH);
    ctx.clip();
    if (!rollingIn) ctx.fillText(String(digit), cx, by - roll * lineH);
    ctx.fillText(String((digit + 1) % 10), cx, by + (1 - roll) * lineH);
    ctx.restore();
  }
  return { width: lay.width, px, size, x: left, y: by };
}

/** Plain count-up string (for places where a roll would be too busy). */
export function countUp(rc: RenderContext, value: number, start: number, format: (n: number) => string = formatInt, duration: number = MOTION.odometer) {
  const p = span(rc.t, start, duration);
  return p >= 1 ? format(value) : format(Math.floor(value * easeOutExpo(p)));
}

/**
 * Handwritten Shantell note (max 2 lines), slightly rotated, written on left→right from `start`.
 * Optional hand-drawn arrow to a target point. Returns the note box (unrotated).
 */
export function handNote(
  rc: RenderContext,
  text: string,
  x: number,
  y: number,
  o: {
    size?: number;
    color?: string;
    rotation?: number;
    maxWidth?: number;
    align?: "left" | "center" | "right";
    start?: number;
    arrow?: { x: number; y: number; bend?: number };
  } = {},
): Rect {
  const { ctx } = rc;
  const size = o.size ?? 30;
  const st: TextStyle = { family: "hand", size, weight: 500, color: o.color ?? rc.palette.ink, align: o.align ?? "left", lineHeight: 1.18 };
  const maxW = o.maxWidth ?? 520 * rc.s;
  const lines = wrapLines(rc, text, st, maxW, 2);
  const px = size * rc.s;
  const lh = px * 1.18;
  const widest = Math.max(...lines.map((line) => measureText(rc, line, st)), 1);
  const bx = st.align === "center" ? x - widest / 2 : st.align === "right" ? x - widest : x;
  const box = { x: bx, y: y - px * 0.85, w: widest, h: lh * (lines.length - 1) + px * 1.1 };
  const start = o.start ?? 0;
  const p = rc.still ? 1 : easeOutExpo(span(rc.t, start, 0.75));
  if (p <= 0) return box;
  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.rotate(o.rotation ?? -0.035);
  ctx.translate(-(box.x + box.w / 2), -(box.y + box.h / 2));
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x - px, box.y - px, (box.w + px * 2) * p, box.h + px * 2);
  ctx.clip();
  lines.forEach((line, i) => drawText(rc, line, x, y + i * lh, st));
  ctx.restore();
  if (o.arrow) {
    const ap = rc.still ? 1 : easeOutExpo(span(rc.t, start + 0.4, 0.6));
    const from = {
      x: o.arrow.x < box.x ? box.x - px * 0.3 : o.arrow.x > box.x + box.w ? box.x + box.w + px * 0.3 : box.x + box.w / 2,
      y: o.arrow.y < box.y ? box.y - px * 0.2 : o.arrow.y > box.y + box.h ? box.y + box.h + px * 0.1 : box.y + box.h / 2,
    };
    handArrow(rc, from.x, from.y, o.arrow.x, o.arrow.y, { color: st.color, progress: ap, bend: o.arrow.bend });
  }
  ctx.restore();
  return box;
}

/** A loose hand-drawn arrow (quadratic curve + two-stroke head). */
export function handArrow(
  rc: RenderContext,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  o: { color?: string; width?: number; progress?: number; bend?: number } = {},
) {
  const p = o.progress ?? 1;
  if (p <= 0) return;
  const { ctx } = rc;
  const bend = o.bend ?? 0.25;
  const mx = (x1 + x2) / 2 - (y2 - y1) * bend;
  const my = (y1 + y2) / 2 + (x2 - x1) * bend;
  const at = (u: number) => ({
    x: (1 - u) ** 2 * x1 + 2 * (1 - u) * u * mx + u * u * x2,
    y: (1 - u) ** 2 * y1 + 2 * (1 - u) * u * my + u * u * y2,
  });
  ctx.save();
  ctx.strokeStyle = o.color ?? rc.palette.ink;
  ctx.lineWidth = (o.width ?? 3) * rc.s;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  const n = 24;
  for (let i = 0; i <= n * p; i += 1) {
    const q = at(i / n);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  }
  ctx.stroke();
  if (p >= 0.98) {
    const end = at(1);
    const prev = at(0.9);
    const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
    const len = 16 * rc.s;
    ctx.beginPath();
    ctx.moveTo(end.x + Math.cos(ang + 2.6) * len, end.y + Math.sin(ang + 2.6) * len);
    ctx.lineTo(end.x, end.y);
    ctx.lineTo(end.x + Math.cos(ang - 2.5) * len * 0.9, end.y + Math.sin(ang - 2.5) * len * 0.9);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Speech bubble for a mascot. (x, y) is the tail tip (the mascot's mouth); the bubble sits above
 * it and extends towards `dir`. Pops in with a Slap from `start`. Returns the bubble rect.
 */
export function speechBubble(
  rc: RenderContext,
  text: string,
  x: number,
  y: number,
  o: {
    dir?: "left" | "right";
    maxWidth?: number;
    size?: number;
    start?: number;
    fill?: string;
    color?: string;
    family?: Family;
    /** Keep the bubble's bottom edge at or above this y (the tail stretches down to the tip). */
    maxBottom?: number;
  } = {},
): Rect {
  const { ctx, s, palette } = rc;
  const st: TextStyle = { family: o.family ?? "hand", size: o.size ?? 28, weight: 600, color: o.color ?? palette.ink, lineHeight: 1.15 };
  const lines = wrapLines(rc, text, st, o.maxWidth ?? 380 * s, 3);
  const px = st.size * s;
  const lh = px * 1.15;
  const padX = 22 * s;
  const padY = 16 * s;
  const tw = Math.max(...lines.map((line) => measureText(rc, line, st)), px);
  const bw = tw + padX * 2;
  const bh = lh * lines.length + padY * 2 - (lh - px);
  const tail = Math.max(26 * s, o.maxBottom !== undefined ? y - o.maxBottom : 0);
  const dir = o.dir ?? "right";
  const bx = dir === "right" ? x - 34 * s : x - bw + 34 * s;
  const by = y - tail - bh;
  const box = { x: bx, y: by, w: bw, h: bh };
  const sl = slap(rc, o.start ?? 0);
  if (sl.alpha <= 0) return box;
  ctx.save();
  ctx.globalAlpha *= sl.alpha;
  ctx.translate(x, y);
  ctx.scale(sl.scale, sl.scale);
  ctx.rotate(sl.rotation * 0.4);
  ctx.translate(-x, -y);
  const r = Math.min(26 * s, bh / 2);
  const tx = dir === "right" ? bx + 34 * s : bx + bw - 34 * s;
  const path = new Path2D();
  path.moveTo(bx + r, by);
  path.arcTo(bx + bw, by, bx + bw, by + bh, r);
  path.arcTo(bx + bw, by + bh, bx, by + bh, r);
  path.lineTo(tx + 14 * s, by + bh);
  path.quadraticCurveTo(tx + 4 * s, by + bh + tail * 0.6, x, y);
  path.quadraticCurveTo(tx - 6 * s, by + bh + tail * 0.3, tx - 14 * s, by + bh);
  path.arcTo(bx, by + bh, bx, by, r);
  path.arcTo(bx, by, bx + bw, by, r);
  path.closePath();
  ctx.fillStyle = palette.ink;
  ctx.save();
  ctx.translate(4 * s, 5 * s);
  ctx.fill(path);
  ctx.restore();
  ctx.fillStyle = o.fill ?? (palette.dark ? palette.ink : "#FFFBF2");
  ctx.fill(path);
  ctx.lineWidth = 3 * s;
  ctx.strokeStyle = palette.ink;
  ctx.lineJoin = "round";
  ctx.stroke(path);
  const textColor = o.color ?? (palette.dark ? palette.bg : palette.ink);
  lines.forEach((line, i) => drawText(rc, line, bx + bw / 2, by + padY + px * 0.82 + i * lh, { ...st, color: textColor, align: "center" }));
  ctx.restore();
  return box;
}
