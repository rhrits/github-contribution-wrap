import { hash2, hashString, mulberry32, noise1 } from "../rng";
import type { Ctx2D, Rect, RenderContext } from "../types";
import { alpha, luma, mix } from "./color";
import { dolly, slap } from "./motion";
import { drawText, type TextStyle } from "./text";

/**
 * Ember Almanac print materials: paper, torn sheets, tape, halftone, riso inks, stamps, routes.
 * Static textures (grain tiles, speckle tiles, paper stock) are seeded and cached; everything is
 * deterministic, and nothing uses ctx.filter.
 */

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** A scratch canvas that works on the main thread and in workers. */
export function makeCanvas(w: number, h: number): AnyCanvas {
  const W = Math.max(1, Math.ceil(w));
  const H = Math.max(1, Math.ceil(h));
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(W, H);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  return c;
}

export function ctxOf(canvas: AnyCanvas) {
  return canvas.getContext("2d") as Ctx2D;
}

/** Small bounded cache (insertion-order eviction). */
class Bounded<V> {
  private map = new Map<string, V>();
  constructor(private max: number) {}
  get(key: string, make: () => V) {
    const hit = this.map.get(key);
    if (hit !== undefined) return hit;
    const value = make();
    this.map.set(key, value);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
    return value;
  }
}

const userSeed = (rc: RenderContext) => hashString(rc.data.payload.user.login.toLowerCase());

/* ------------------------------------------------------------------------------------------------
 * Grain & speckle tiles
 * ---------------------------------------------------------------------------------------------- */

const tiles = new Bounded<AnyCanvas>(16);

/** 256² seeded paper-grain tile: luma ±14 around near-white, for multiply. */
function grainTile(seed: number, dark: boolean) {
  return tiles.get(`grain|${seed}|${dark}`, () => {
    const c = makeCanvas(256, 256);
    const g = ctxOf(c);
    const img = g.createImageData(256, 256);
    const rand = mulberry32(seed);
    for (let i = 0; i < 256 * 256; i += 1) {
      const n = (rand() - 0.5) * 28;
      const v = dark ? 128 + n * 2.2 : 241 + n;
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v * 0.985;
      img.data[i * 4 + 2] = v * 0.95;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // A few long-wavelength blotches so the stock is not a flat, digital noise.
    for (let i = 0; i < 18; i += 1) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 20 + rand() * 50;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, dark ? "rgba(255,255,255,0.05)" : "rgba(120,90,40,0.05)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          g.setTransform(1, 0, 0, 1, ox, oy);
          g.fillRect(x - r, y - r, r * 2, r * 2);
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    return c;
  });
}

/** Transparent tile with ~`density` coverage of tiny dots in `color` (riso speckle / stamp wear). */
function speckleTile(color: string, density: number, seed: number) {
  return tiles.get(`speckle|${color}|${density}|${seed}`, () => {
    const size = 128;
    const c = makeCanvas(size, size);
    const g = ctxOf(c);
    const rand = mulberry32(seed ^ 0x5eed);
    g.fillStyle = color;
    let covered = 0;
    while (covered < size * size * density) {
      const r = 0.45 + rand() * rand() * 1.6;
      const x = rand() * size;
      const y = rand() * size;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      covered += Math.PI * r * r;
    }
    return c;
  });
}

const patterns = new WeakMap<object, Map<AnyCanvas, CanvasPattern | null>>();
function patternFor(ctx: Ctx2D, tile: AnyCanvas) {
  let byCtx = patterns.get(ctx);
  if (!byCtx) {
    byCtx = new Map();
    patterns.set(ctx, byCtx);
  }
  if (!byCtx.has(tile)) byCtx.set(tile, ctx.createPattern(tile, "repeat"));
  return byCtx.get(tile) ?? null;
}

/** Overlay paper grain inside the current clip/path area `r`. */
export function grain(rc: RenderContext, r: Rect, o: { strength?: number; clip?: Path2D } = {}) {
  const { ctx } = rc;
  const pat = patternFor(ctx, grainTile(userSeed(rc), rc.palette.dark));
  if (!pat) return;
  ctx.save();
  if (o.clip) ctx.clip(o.clip);
  ctx.globalCompositeOperation = rc.palette.dark ? "overlay" : "multiply";
  ctx.globalAlpha *= o.strength ?? (rc.palette.dark ? 0.16 : 0.55);
  ctx.fillStyle = pat;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

/* ------------------------------------------------------------------------------------------------
 * Paper stock
 * ---------------------------------------------------------------------------------------------- */

const stocks = new Bounded<AnyCanvas>(4);

function buildStock(w: number, h: number, color: string, dark: boolean, ink: string, seed: number) {
  const c = makeCanvas(w, h);
  const g = ctxOf(c);
  const s = Math.min(w, h) / 1080;
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  const pat = g.createPattern(grainTile(seed, dark), "repeat");
  if (pat) {
    g.save();
    g.globalCompositeOperation = dark ? "overlay" : "multiply";
    g.globalAlpha = dark ? 0.16 : 0.55;
    g.fillStyle = pat;
    g.fillRect(0, 0, w, h);
    g.restore();
  }
  // Fibres: ~300 short curved strokes.
  const rand = mulberry32(seed ^ 0xf1b);
  const count = Math.round(300 * Math.max(0.4, (w * h) / (1080 * 1350)));
  g.lineCap = "round";
  for (let i = 0; i < count; i += 1) {
    const x = rand() * w;
    const y = rand() * h;
    const len = (6 + rand() * 20) * s;
    const a = rand() * Math.PI;
    const bend = (rand() - 0.5) * len * 0.6;
    g.strokeStyle = dark ? `rgba(255,240,220,${0.035 + rand() * 0.03})` : alpha(ink, 0.03 + rand() * 0.035);
    g.lineWidth = (0.6 + rand() * 0.8) * Math.max(1, s);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 - Math.sin(a) * bend, y + Math.sin(a) * len * 0.5 + Math.cos(a) * bend, x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  // Soot stock: occasional pale flecks (paper inclusions).
  if (dark) {
    for (let i = 0; i < count * 0.6; i += 1) {
      g.fillStyle = `rgba(255,236,210,${0.04 + rand() * 0.06})`;
      g.beginPath();
      g.arc(rand() * w, rand() * h, (0.4 + rand() * 1.1) * Math.max(1, s), 0, Math.PI * 2);
      g.fill();
    }
  }
  const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.58);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, dark ? "rgba(0,0,0,0.28)" : alpha(ink, 0.06));
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  return c;
}

/** Full-bleed paper (or soot/night stock on dark palettes) with grain, fibres and vignette, slow Dolly. */
export function paperBackground(rc: RenderContext, o: { color?: string; dolly?: boolean } = {}) {
  const { ctx, w, h, palette } = rc;
  const color = o.color ?? palette.bg;
  const seed = userSeed(rc);
  const W = Math.ceil(w);
  const H = Math.ceil(h);
  const stock = stocks.get(`${W}x${H}|${color}|${palette.dark}|${palette.ink}|${seed}`, () => buildStock(W, H, color, palette.dark, palette.ink, seed));
  const k = o.dolly === false ? 1 : dolly(rc);
  ctx.save();
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  if (k !== 1) {
    ctx.translate(w / 2, h / 2);
    ctx.scale(k, k);
    ctx.translate(-w / 2, -h / 2);
  }
  ctx.drawImage(stock, 0, 0, w, h);
  ctx.restore();
}

/* ------------------------------------------------------------------------------------------------
 * Sheets, torn edges, tape
 * ---------------------------------------------------------------------------------------------- */

export type Edges = { top?: boolean; right?: boolean; bottom?: boolean; left?: boolean };
type Pt = { x: number; y: number };

/** Points of a rect outline with seeded torn edges (always inside the rect). */
export function tornOutline(r: Rect, torn: Edges, s: number, seed: number): Pt[] {
  const corners: Pt[] = [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ];
  const flags = [torn.top, torn.right, torn.bottom, torn.left];
  const pts: Pt[] = [];
  const step = 6 * s;
  for (let e = 0; e < 4; e += 1) {
    const a = corners[e];
    const b = corners[(e + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    // Inward normal for a clockwise outline.
    const nx = -uy;
    const ny = ux;
    if (!flags[e]) {
      pts.push(a);
      continue;
    }
    const n = Math.max(2, Math.round(len / step));
    for (let i = 0; i < n; i += 1) {
      const d = (i / n) * len;
      const amp = (3 + 2 * noise1(i * 0.11, seed + e * 31)) * s;
      const off = amp * (0.25 + 0.75 * noise1(i * 0.45, seed + e * 97)) + (hash2(i, seed + e) - 0.5) * 2 * s;
      const edgeFade = Math.min(1, d / (step * 2), (len - d) / (step * 2));
      pts.push({ x: a.x + ux * d + nx * off * edgeFade, y: a.y + uy * d + ny * off * edgeFade });
    }
  }
  return pts;
}

function rotatePts(pts: Pt[], cx: number, cy: number, ang: number) {
  if (!ang) return pts;
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  return pts.map((p) => ({ x: cx + (p.x - cx) * c - (p.y - cy) * sn, y: cy + (p.x - cx) * sn + (p.y - cy) * c }));
}

function pathOf(pts: Pt[]) {
  const p = new Path2D();
  pts.forEach((q, i) => (i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y)));
  p.closePath();
  return p;
}

/**
 * A sheet of paper (with grain, optional torn edges, soft shadow and a pale fibre rim on torn
 * edges). Returns the sheet outline in canvas coordinates (rotation applied) for clipping.
 */
export function paperSheet(
  rc: RenderContext,
  r: Rect,
  o: { torn?: boolean | Edges; rotation?: number; shadow?: boolean; color?: string; seed?: number; grain?: boolean } = {},
): Path2D {
  const { ctx, s, palette } = rc;
  const torn: Edges = o.torn === true ? { top: true, right: true, bottom: true, left: true } : o.torn || {};
  const seed = o.seed ?? rc.seed;
  const pts = rotatePts(tornOutline(r, torn, s, seed), r.x + r.w / 2, r.y + r.h / 2, o.rotation ?? 0);
  const path = pathOf(pts);
  const color = o.color ?? (palette.dark ? palette.bgShade : mix(palette.bg, "#FFFDF7", 0.55));
  ctx.save();
  if (o.shadow !== false) {
    ctx.shadowColor = palette.dark ? "rgba(0,0,0,0.5)" : "rgba(40,25,10,0.16)";
    ctx.shadowBlur = 6 * s;
    ctx.shadowOffsetY = 3 * s;
  }
  ctx.fillStyle = color;
  ctx.fill(path);
  ctx.restore();
  if (o.grain !== false) grain(rc, { x: r.x - r.w, y: r.y - r.h, w: r.w * 3, h: r.h * 3 }, { clip: path, strength: palette.dark ? 0.12 : 0.4 });
  if (torn.top || torn.right || torn.bottom || torn.left) {
    ctx.save();
    ctx.clip(path);
    ctx.strokeStyle = palette.dark ? "rgba(255,240,220,0.18)" : "rgba(255,255,255,0.6)";
    ctx.lineWidth = 4 * s;
    ctx.lineJoin = "round";
    ctx.stroke(path);
    ctx.restore();
  }
  return path;
}

function tapePath(x: number, y: number, w: number, h: number, angle: number, tooth: number, seed: number) {
  // Zig-zag ends with ~4px teeth, built centred on (x, y).
  const teeth = Math.max(3, Math.round(h / (tooth * 1.6)));
  const pts: Pt[] = [];
  const hw = w / 2;
  const hh = h / 2;
  pts.push({ x: -hw + tooth * hash2(1, seed), y: -hh }, { x: hw - tooth * hash2(2, seed), y: -hh });
  for (let i = 1; i <= teeth; i += 1) pts.push({ x: hw - (i % 2 ? 0 : tooth) - tooth * 0.4 * hash2(i, seed + 3), y: -hh + (h * i) / teeth });
  pts.push({ x: -hw + tooth * hash2(9, seed), y: hh });
  for (let i = teeth - 1; i >= 1; i -= 1) pts.push({ x: -hw + (i % 2 ? tooth : 0) + tooth * 0.4 * hash2(i, seed + 5), y: -hh + (h * i) / teeth });
  return pathOf(rotatePts(pts.map((p) => ({ x: p.x + x, y: p.y + y })), x, y, angle));
}

/** Translucent masking tape centred at (x, y). `w` canvas px (design default 90 × 26). */
export function tape(rc: RenderContext, x: number, y: number, w: number, angle: number, color?: string) {
  const { ctx, s, palette } = rc;
  const h = Math.max(14 * s, Math.min(w * 0.3, 34 * s));
  const seed = Math.round(x * 7 + y * 13);
  const path = tapePath(x, y, w, h, angle, 4 * s, seed);
  ctx.save();
  ctx.shadowColor = "rgba(30,20,10,0.12)";
  ctx.shadowBlur = 2 * s;
  ctx.shadowOffsetY = 1 * s;
  ctx.fillStyle = color ?? (palette.dark ? "rgba(255,240,200,0.42)" : "rgba(255,240,200,0.55)");
  ctx.fill(path);
  ctx.restore();
  ctx.save();
  ctx.clip(path);
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(-w / 2, -h / 2, w, h * 0.28);
  ctx.strokeStyle = "rgba(120,90,40,0.06)";
  ctx.lineWidth = Math.max(1, s);
  for (let i = -w / 2; i < w / 2; i += 5 * s) {
    ctx.beginPath();
    ctx.moveTo(i, -h / 2);
    ctx.lineTo(i + 2 * s, h / 2);
    ctx.stroke();
  }
  ctx.restore();
  return path;
}

/** Patterned washi strip (stripes / dots / grid) at ~60% opacity. */
export function washi(
  rc: RenderContext,
  x: number,
  y: number,
  w: number,
  angle: number,
  o: { color?: string; pattern?: "stripes" | "dots" | "grid"; height?: number } = {},
) {
  const { ctx, s, palette } = rc;
  const h = o.height ?? Math.max(18 * s, Math.min(w * 0.22, 40 * s));
  const color = o.color ?? palette.accents[1];
  const path = tapePath(x, y, w, h, angle, 4 * s, Math.round(x * 3 + y));
  ctx.save();
  ctx.globalAlpha *= 0.62;
  ctx.fillStyle = color;
  ctx.fill(path);
  ctx.clip(path);
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = mix(color, "#FFFFFF", 0.55);
  const pattern = o.pattern ?? "stripes";
  if (pattern === "stripes") {
    for (let i = -w; i < w; i += 14 * s) {
      ctx.beginPath();
      ctx.moveTo(i, -h);
      ctx.lineTo(i + 6 * s, -h);
      ctx.lineTo(i + 6 * s + h * 2, h);
      ctx.lineTo(i + h * 2, h);
      ctx.fill();
    }
  } else if (pattern === "dots") {
    for (let i = -w / 2; i < w / 2; i += 12 * s) for (let j = -h / 2 + 6 * s; j < h / 2; j += 12 * s) {
      ctx.beginPath();
      ctx.arc(i + ((j / (12 * s)) % 2 ? 6 * s : 0), j, 2.6 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    for (let i = -w / 2; i < w / 2; i += 10 * s) ctx.fillRect(i, -h / 2, 1.5 * s, h);
    for (let j = -h / 2; j < h / 2; j += 10 * s) ctx.fillRect(-w / 2, j, w, 1.5 * s);
  }
  ctx.restore();
  return path;
}

/* ------------------------------------------------------------------------------------------------
 * Riso & halftone
 * ---------------------------------------------------------------------------------------------- */

/** Seeded 1-2 px misregistration for ink pass `i` (pass 0 is the key plate, never moved). */
export function misregister(rc: RenderContext, i: number, amount = 1.5): Pt {
  if (i === 0) return { x: 0, y: 0 };
  const seed = userSeed(rc);
  const a = hash2(i, seed) * Math.PI * 2;
  const d = (0.65 + 0.35 * hash2(i + 11, seed)) * amount * rc.s * 1.4;
  return { x: Math.cos(a) * d, y: Math.sin(a) * d };
}

/**
 * Print the same marks in several inks: `draw(ink, i)` runs once per ink, offset by the seeded
 * misregistration, multiplied on light stock (source-over on dark stock where multiply vanishes).
 */
export function riso(rc: RenderContext, inks: string[], draw: (ink: string, i: number) => void, o: { offset?: number; blend?: GlobalCompositeOperation } = {}) {
  const { ctx } = rc;
  inks.forEach((ink, i) => {
    const off = misregister(rc, i, o.offset);
    ctx.save();
    ctx.globalCompositeOperation = o.blend ?? (rc.palette.dark ? "source-over" : "multiply");
    ctx.translate(off.x, off.y);
    draw(ink, i);
    ctx.restore();
  });
}

/** Knock ~`density` speckles of paper colour out of a path (riso ink starvation / stamp wear). */
export function speckle(rc: RenderContext, path: Path2D, bounds: Rect, o: { density?: number; color?: string } = {}) {
  const { ctx } = rc;
  const pat = patternFor(ctx, speckleTile(o.color ?? rc.palette.bg, o.density ?? 0.03, userSeed(rc)));
  if (!pat) return;
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = pat;
  ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
  ctx.restore();
}

/** A path printed in two or three riso inks with misregistration and ~3% speckle. */
export function risoShape(
  rc: RenderContext,
  path: Path2D,
  inks: string[],
  o: { offset?: number; speckle?: number; bounds?: Rect; alpha?: number } = {},
) {
  const { ctx } = rc;
  ctx.save();
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  riso(rc, inks, (ink) => {
    ctx.fillStyle = ink;
    ctx.fill(path);
  }, o);
  ctx.restore();
  if ((o.speckle ?? 0.03) > 0) speckle(rc, path, o.bounds ?? { x: 0, y: 0, w: rc.w, h: rc.h }, { density: o.speckle ?? 0.03 });
}

export function roundRectPath(r: Rect, radius: number) {
  const p = new Path2D();
  const rad = Math.max(0, Math.min(radius, r.w / 2, r.h / 2));
  p.moveTo(r.x + rad, r.y);
  p.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
  p.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  p.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
  p.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
  p.closePath();
  return p;
}

/** risoShape for a (rounded) rect. */
export function risoFill(rc: RenderContext, r: Rect, inks: string[], o: { radius?: number; offset?: number; speckle?: number; alpha?: number } = {}) {
  const path = roundRectPath(r, o.radius ?? 0);
  risoShape(rc, path, inks, { ...o, bounds: r });
  return path;
}

/** Text printed in several inks with misregistration (headline treatment). */
export function risoText(rc: RenderContext, text: string, x: number, y: number, st: TextStyle, inks: string[], o: { offset?: number } = {}) {
  let out = { width: 0, px: 0, size: st.size, x, y };
  riso(rc, inks, (ink) => {
    out = drawText(rc, text, x, y, { ...st, color: ink });
  }, o);
  return out;
}

const lumaMaps = new WeakMap<object, Map<string, Float32Array>>();

function lumaMap(src: CanvasImageSource, cols: number, rows: number) {
  let byKey = lumaMaps.get(src as object);
  if (!byKey) {
    byKey = new Map();
    lumaMaps.set(src as object, byKey);
  }
  const key = `${cols}x${rows}`;
  const hit = byKey.get(key);
  if (hit) return hit;
  const c = makeCanvas(cols, rows);
  const g = ctxOf(c);
  const out = new Float32Array(cols * rows).fill(1);
  try {
    g.drawImage(src, 0, 0, cols, rows);
    const data = g.getImageData(0, 0, cols, rows).data;
    for (let i = 0; i < cols * rows; i += 1) {
      const a = data[i * 4 + 3] / 255;
      out[i] = 1 - a + a * ((0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255);
    }
  } catch {
    // A tainted image cannot be read; draw it as mid-grey dots instead.
    out.fill(0.5);
  }
  byKey.set(key, out);
  return out;
}

/**
 * Halftone dots at `angle` (default 45°), `cell` design px (default 6), radius = sqrt(1 − luma)
 * × cell/2. `source` is an image (drawn to cover `r`), a solid colour, or a luma function (u, v ∈ 0..1).
 */
export function halftone(
  rc: RenderContext,
  r: Rect,
  source: CanvasImageSource | string | ((u: number, v: number) => number),
  o: { cell?: number; angle?: number; color?: string; clip?: Path2D; gain?: number } = {},
) {
  const { ctx, s } = rc;
  const cell = Math.max(2, (o.cell ?? 6) * s);
  const ang = o.angle ?? Math.PI / 4;
  const gain = o.gain ?? 1;
  let sample: (u: number, v: number) => number;
  if (typeof source === "string") {
    const l = luma(source);
    sample = () => l;
  } else if (typeof source === "function") {
    sample = source;
  } else {
    const cols = Math.max(4, Math.min(220, Math.round(r.w / cell)));
    const rows = Math.max(4, Math.min(220, Math.round(r.h / cell)));
    const map = lumaMap(source, cols, rows);
    sample = (u, v) => map[Math.min(rows - 1, Math.floor(v * rows)) * cols + Math.min(cols - 1, Math.floor(u * cols))];
  }
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const half = Math.hypot(r.w, r.h) / 2;
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const path = new Path2D();
  for (let gy = -half; gy <= half; gy += cell) {
    for (let gx = -half; gx <= half; gx += cell) {
      const x = cx + gx * c - gy * sn;
      const y = cy + gx * sn + gy * c;
      if (x < r.x - cell || x > r.x + r.w + cell || y < r.y - cell || y > r.y + r.h + cell) continue;
      const l = sample(Math.min(1, Math.max(0, (x - r.x) / r.w)), Math.min(1, Math.max(0, (y - r.y) / r.h)));
      const rad = Math.sqrt(Math.max(0, 1 - l)) * cell * 0.5 * gain;
      if (rad < 0.25) continue;
      path.moveTo(x + rad, y);
      path.arc(x, y, Math.min(rad, cell * 0.72), 0, Math.PI * 2);
    }
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  if (o.clip) ctx.clip(o.clip);
  ctx.fillStyle = o.color ?? rc.palette.ink;
  ctx.fill(path);
  ctx.restore();
}

/* ------------------------------------------------------------------------------------------------
 * Print furniture
 * ---------------------------------------------------------------------------------------------- */

/** Row of perforation holes (+ faint fold line) between two points. */
export function perforation(rc: RenderContext, x1: number, y1: number, x2: number, y2: number, o: { color?: string; gap?: number; radius?: number } = {}) {
  const { ctx, s, palette } = rc;
  const gap = (o.gap ?? 14) * s;
  const rad = (o.radius ?? 3) * s;
  const len = Math.hypot(x2 - x1, y2 - y1);
  const n = Math.max(1, Math.floor(len / gap));
  ctx.save();
  ctx.strokeStyle = alpha(palette.ink, 0.12);
  ctx.lineWidth = Math.max(1, s);
  ctx.setLineDash([2 * s, 4 * s]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = o.color ?? palette.bgShade;
  ctx.beginPath();
  for (let i = 0; i <= n; i += 1) {
    const x = x1 + ((x2 - x1) * i) / n;
    const y = y1 + ((y2 - y1) * i) / n;
    ctx.moveTo(x + rad, y);
    ctx.arc(x, y, rad, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

/** Ticket outline: rounded corners plus semicircle notches on the left/right edges at `notchAt` (0..1 of height). */
export function ticketPath(rc: RenderContext, r: Rect, o: { notch?: number; notchAt?: number; corner?: number } = {}) {
  const s = rc.s;
  const n = (o.notch ?? 18) * s;
  const k = Math.max(0, Math.min(r.w / 2, r.h / 2, (o.corner ?? 14) * s));
  const ny = r.y + r.h * (o.notchAt ?? 0.62);
  const p = new Path2D();
  p.moveTo(r.x + k, r.y);
  p.lineTo(r.x + r.w - k, r.y);
  p.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + k, k);
  p.lineTo(r.x + r.w, ny - n);
  p.arc(r.x + r.w, ny, n, -Math.PI / 2, Math.PI / 2, true);
  p.lineTo(r.x + r.w, r.y + r.h - k);
  p.arcTo(r.x + r.w, r.y + r.h, r.x + r.w - k, r.y + r.h, k);
  p.lineTo(r.x + k, r.y + r.h);
  p.arcTo(r.x, r.y + r.h, r.x, r.y + r.h - k, k);
  p.lineTo(r.x, ny + n);
  p.arc(r.x, ny, n, Math.PI / 2, -Math.PI / 2, true);
  p.lineTo(r.x, r.y + k);
  p.arcTo(r.x, r.y, r.x + k, r.y, k);
  p.closePath();
  return p;
}

/** Text set along a circle, centred on angle `at` (radians, 0 = 12 o'clock). */
export function curvedText(rc: RenderContext, text: string, cx: number, cy: number, radius: number, st: TextStyle, at = 0) {
  const { ctx } = rc;
  const str = st.uppercase ? text.toUpperCase() : text;
  drawText(rc, "", 0, 0, st); // applies the font
  const track = (st.tracking ?? 0) * st.size * rc.s;
  const chars = Array.from(str);
  const widths = chars.map((ch) => ctx.measureText(ch).width + track);
  const total = widths.reduce((a, b) => a + b, 0) - track;
  let ang = at - total / radius / 2;
  ctx.save();
  ctx.fillStyle = st.color ?? rc.palette.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < chars.length; i += 1) {
    const a = ang + (widths[i] - track) / 2 / radius;
    ctx.save();
    ctx.translate(cx + Math.sin(a) * radius, cy - Math.cos(a) * radius);
    ctx.rotate(a);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
    ang += widths[i] / radius;
  }
  ctx.restore();
}

/**
 * Rubber stamp: double ring, ring text, centre word, distressed with paper-colour speckle.
 * Slaps in from `start`.
 */
export function stamp(
  rc: RenderContext,
  x: number,
  y: number,
  radius: number,
  o: { ring: string; center: string; sub?: string; color?: string; rotation?: number; start?: number },
) {
  const { ctx, s, palette } = rc;
  const sl = slap(rc, o.start ?? 0);
  if (sl.alpha <= 0) return;
  const color = o.color ?? palette.accentText;
  ctx.save();
  ctx.globalAlpha *= sl.alpha * 0.92;
  ctx.translate(x, y);
  ctx.rotate((o.rotation ?? -0.14) + sl.rotation);
  ctx.scale(sl.scale, sl.scale);
  ctx.globalCompositeOperation = palette.dark ? "source-over" : "multiply";
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, radius * 0.045);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = Math.max(1, radius * 0.02);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.7, 0, Math.PI * 2);
  ctx.stroke();
  const ringSize = (radius * 0.16) / s;
  curvedText(rc, o.ring, 0, 0, radius * 0.85, { family: "mono", size: ringSize, weight: 600, uppercase: true, tracking: 0.12, color }, 0);
  const star = (a: number) => {
    ctx.save();
    ctx.rotate(a);
    ctx.translate(0, -radius * 0.85);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const rr = i % 2 ? radius * 0.025 : radius * 0.06;
      const aa = (i / 10) * Math.PI * 2;
      ctx.lineTo(Math.sin(aa) * rr, -Math.cos(aa) * rr);
    }
    ctx.fill();
    ctx.restore();
  };
  star(Math.PI * 0.62);
  star(-Math.PI * 0.62);
  const centerSize = (radius * 0.34) / s;
  drawText(rc, o.center, 0, o.sub ? radius * 0.06 : radius * 0.12, { family: "display", size: centerSize, color, align: "center", maxWidth: radius * 1.2 });
  if (o.sub) drawText(rc, o.sub, 0, radius * 0.36, { family: "mono", size: ringSize * 0.9, weight: 600, uppercase: true, tracking: 0.1, color, align: "center", maxWidth: radius * 1.1 });
  ctx.restore();
  const disc = new Path2D();
  disc.arc(x, y, radius * 1.05 * sl.scale, 0, Math.PI * 2);
  speckle(rc, disc, { x: x - radius * 1.2, y: y - radius * 1.2, w: radius * 2.4, h: radius * 2.4 }, { density: 0.12 });
}

/** Smooth (Catmull-Rom) samples through points, with cumulative length. */
function smoothPolyline(points: Pt[], perSeg = 16) {
  const out: (Pt & { d: number })[] = [];
  let d = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let j = 0; j < perSeg; j += 1) {
      const t = j / perSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      if (out.length) d += Math.hypot(x - out[out.length - 1].x, y - out[out.length - 1].y);
      out.push({ x, y, d });
    }
  }
  const last = points[points.length - 1];
  if (out.length) d += Math.hypot(last.x - out[out.length - 1].x, last.y - out[out.length - 1].y);
  out.push({ ...last, d });
  return out;
}

/** Dotted expedition route through points, drawn up to `progress`, with a pin at the head. */
export function routeLine(
  rc: RenderContext,
  points: Pt[],
  o: { color?: string; dot?: number; gap?: number; progress?: number; pin?: boolean } = {},
) {
  if (points.length < 2) return;
  const { ctx, s, palette } = rc;
  const samples = smoothPolyline(points);
  const total = samples[samples.length - 1].d;
  const limit = total * (o.progress ?? 1);
  const gap = (o.gap ?? 16) * s;
  const dot = (o.dot ?? 3.2) * s;
  ctx.save();
  ctx.fillStyle = o.color ?? palette.ink;
  ctx.beginPath();
  let k = 0;
  let head: Pt = samples[0];
  for (let d = 0; d <= limit; d += gap) {
    while (k < samples.length - 2 && samples[k + 1].d < d) k += 1;
    const a = samples[k];
    const b = samples[k + 1];
    const u = b.d > a.d ? (d - a.d) / (b.d - a.d) : 0;
    head = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    ctx.moveTo(head.x + dot, head.y);
    ctx.arc(head.x, head.y, dot, 0, Math.PI * 2);
  }
  ctx.fill();
  if (o.pin !== false && limit > 0) {
    ctx.strokeStyle = o.color ?? palette.ink;
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(head.x - 9 * s, head.y - 9 * s);
    ctx.lineTo(head.x + 9 * s, head.y + 9 * s);
    ctx.moveTo(head.x + 9 * s, head.y - 9 * s);
    ctx.lineTo(head.x - 9 * s, head.y + 9 * s);
    ctx.stroke();
  }
  ctx.restore();
}

/** Compass rose (4-point star, ring ticks, N). */
export function compass(rc: RenderContext, x: number, y: number, radius: number, o: { color?: string; accent?: string; rotation?: number } = {}) {
  const { ctx, palette } = rc;
  const color = o.color ?? palette.ink;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(o.rotation ?? 0);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, radius * 0.025);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 32; i += 1) {
    const a = (i / 32) * Math.PI * 2;
    const r0 = radius * (i % 8 === 0 ? 0.62 : i % 2 ? 0.72 : 0.68);
    ctx.beginPath();
    ctx.moveTo(Math.sin(a) * r0, -Math.cos(a) * r0);
    ctx.lineTo(Math.sin(a) * radius * 0.78, -Math.cos(a) * radius * 0.78);
    ctx.stroke();
  }
  for (let i = 0; i < 4; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.fillStyle = i === 0 ? (o.accent ?? palette.accents[0]) : color;
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.74);
    ctx.lineTo(radius * 0.11, 0);
    ctx.lineTo(-radius * 0.11, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  drawText(rc, "N", x + Math.sin(o.rotation ?? 0) * radius * 0.98, y - Math.cos(o.rotation ?? 0) * radius * 0.98 + radius * 0.1, {
    family: "mono",
    size: (radius * 0.24) / rc.s,
    weight: 700,
    color,
    align: "center",
    baseline: "middle",
  });
}

/** Map-edge ruler ticks along all four sides of `r`, with optional corner coordinates. */
export function coordTicks(rc: RenderContext, r: Rect, o: { color?: string; step?: number; labels?: [string, string] } = {}) {
  const { ctx, s, palette } = rc;
  const step = (o.step ?? 24) * s;
  const color = o.color ?? alpha(palette.ink, 0.45);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, 1.4 * s);
  ctx.beginPath();
  const tick = (i: number) => (i % 5 === 0 ? 12 : 6) * s;
  for (let i = 0, x = r.x; x <= r.x + r.w + 0.5; i += 1, x += step) {
    ctx.moveTo(x, r.y);
    ctx.lineTo(x, r.y + tick(i));
    ctx.moveTo(x, r.y + r.h);
    ctx.lineTo(x, r.y + r.h - tick(i));
  }
  for (let i = 0, y = r.y; y <= r.y + r.h + 0.5; i += 1, y += step) {
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + tick(i), y);
    ctx.moveTo(r.x + r.w, y);
    ctx.lineTo(r.x + r.w - tick(i), y);
  }
  ctx.stroke();
  ctx.restore();
  if (o.labels) {
    monoTiny(rc, o.labels[0], r.x + 18 * s, r.y + 30 * s, color, "left");
    monoTiny(rc, o.labels[1], r.x + r.w - 18 * s, r.y + r.h - 20 * s, color, "right");
  }
}

function monoTiny(rc: RenderContext, text: string, x: number, y: number, color: string, align: "left" | "right") {
  drawText(rc, text, x, y, { family: "mono", size: 13, weight: 500, tracking: 0.08, uppercase: true, color, align });
}

/** Fake but stable island coordinates for a user, e.g. "14°22′N  61°07′W". */
export function islandCoords(rc: RenderContext) {
  const seed = userSeed(rc);
  const lat = 5 + hash2(1, seed) * 40;
  const lon = 20 + hash2(2, seed) * 140;
  const fmt = (v: number) => `${Math.floor(v)}°${String(Math.floor((v % 1) * 60)).padStart(2, "0")}′`;
  return `${fmt(lat)}N  ${fmt(lon)}W`;
}
