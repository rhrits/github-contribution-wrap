import { MOTION } from "../ease";
import { hashString } from "../rng";
import type { Aspect, CardDef, CardOptions, Ctx2D, ElementTransform, FrameInput, HitBox, Rect, RenderContext } from "../types";

/** Time a still (PNG / thumbnail) is drawn at: every intro settled, loops mid-phase. */
export const SETTLED_T = Math.max(MOTION.settle + 1.2, 4);

export function aspectOf(w: number, h: number): Aspect {
  if (h / w >= 1.2) return "tall";
  if (w / h >= 1.2) return "wide";
  return "square";
}

export function cardOptions(frame: FrameInput, cardId: string): CardOptions {
  const per = frame.perCard[cardId];
  return { show: frame.show, transforms: per?.transforms ?? {}, stickers: per?.stickers ?? [] };
}

export function createRenderContext(
  ctx: Ctx2D,
  frame: FrameInput,
  card: CardDef,
  t: number,
  o: { still?: boolean; duration?: number; hits?: HitBox[] | null } = {},
): RenderContext {
  const { w, h, format } = frame;
  const k = w / format.w;
  const still = !!o.still;
  const login = frame.data.payload.user.login.toLowerCase();
  return {
    ctx,
    w,
    h,
    s: Math.min(w, h) / 1080,
    format,
    aspect: aspectOf(w, h),
    safe: {
      x: format.safe.left * k,
      y: format.safe.top * k,
      w: w - (format.safe.left + format.safe.right) * k,
      h: h - (format.safe.top + format.safe.bottom) * k,
    },
    t: still ? SETTLED_T : t,
    duration: Math.max(o.duration ?? card.duration, MOTION.settle + 1),
    still,
    palette: frame.palette,
    fonts: frame.fonts,
    data: frame.data,
    year: frame.year,
    options: cardOptions(frame, card.id),
    avatar: frame.avatar,
    seed: hashString(`${login}|${frame.year.year}|${card.id}`),
    quality: Math.max(0.15, Math.min(1, frame.quality)),
    hits: o.hits ?? null,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Movable elements
 * ---------------------------------------------------------------------------------------------- */

const IDENTITY: ElementTransform = { dx: 0, dy: 0, scale: 1, rotation: 0 };

export function transformOf(rc: RenderContext, id: string): ElementTransform {
  return rc.options.transforms[id] ?? IDENTITY;
}

/**
 * THE way cards draw anything the user may move, scale, rotate or hide.
 * `rect` is the element's untransformed box (what the hit box and the rotation pivot use); `draw`
 * receives it and draws in card coordinates. User transforms: dx/dy are fractions of rc.w/rc.h,
 * scale and rotation (radians) pivot on the rect centre. `o.rotation` is the element's own
 * designed tilt (e.g. a taped photo at -4°); it is applied by element() so the hit box matches.
 */
export function element(
  rc: RenderContext,
  id: string,
  label: string,
  rect: Rect,
  draw: (rect: Rect) => void,
  o: { rotation?: number } = {},
): void {
  const tf = transformOf(rc, id);
  if (tf.hidden) return;
  const { ctx } = rc;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const tx = cx + tf.dx * rc.w;
  const ty = cy + tf.dy * rc.h;
  const scale = tf.scale > 0 ? tf.scale : 1;
  const rotation = (o.rotation ?? 0) + (tf.rotation || 0);
  ctx.save();
  ctx.translate(tx, ty);
  if (rotation) ctx.rotate(rotation);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);
  draw(rect);
  ctx.restore();
  if (rc.hits) {
    // Boxes are recorded in canvas pixels relative to whatever transform the caller set up
    // before renderCard (renderCard resets to identity, so these are output pixels).
    const w = rect.w * scale;
    const h = rect.h * scale;
    rc.hits.push({ id, kind: "element", label, rect: { x: tx - w / 2, y: ty - h / 2, w, h }, rotation });
  }
}

/** Axis-aligned bounds, in output pixels, of `rect` under the ctx's current transform. */
export function screenRect(ctx: Ctx2D, rect: Rect): Rect {
  const m = ctx.getTransform();
  const pts = [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x, rect.y + rect.h],
    [rect.x + rect.w, rect.y + rect.h],
  ].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Uniform scale of the ctx's current transform (for sizes passed to identity-space helpers). */
export function currentScale(ctx: Ctx2D) {
  const m = ctx.getTransform();
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
}

/* ------------------------------------------------------------------------------------------------
 * Layout
 *
 * Convention for every card (see the comment block in cards/index.ts):
 *   const L = cardLayout(rc)           → header / body / footer bands inside the safe area
 *   L.main / L.aside                   → the body split: stacked on tall & square, side by side on wide
 *   pick(rc, { tall, square, wide })   → per-aspect numbers (sizes in design px, fractions…)
 * All sizes are design pixels × rc.s; rects are canvas pixels.
 * ---------------------------------------------------------------------------------------------- */

export const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
export const centerOf = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const rectAround = (cx: number, cy: number, w: number, h: number): Rect => ({ x: cx - w / 2, y: cy - h / 2, w, h });

type Pad = number | { top?: number; right?: number; bottom?: number; left?: number; x?: number; y?: number };

/** Shrink a rect by padding (canvas px). Negative padding grows it. */
export function inset(r: Rect, pad: Pad): Rect {
  const p =
    typeof pad === "number"
      ? { top: pad, right: pad, bottom: pad, left: pad }
      : {
          top: pad.top ?? pad.y ?? 0,
          bottom: pad.bottom ?? pad.y ?? 0,
          left: pad.left ?? pad.x ?? 0,
          right: pad.right ?? pad.x ?? 0,
        };
  return { x: r.x + p.left, y: r.y + p.top, w: Math.max(0, r.w - p.left - p.right), h: Math.max(0, r.h - p.top - p.bottom) };
}

/**
 * Split vertically into stacked rows. Each entry is a weight (fraction of the free space) or a
 * fixed size given as `{ px }` in canvas pixels.
 */
export function splitV(r: Rect, parts: (number | { px: number })[], gap = 0): Rect[] {
  const sizes = solve(r.h, parts, gap);
  let y = r.y;
  return sizes.map((h) => {
    const out = { x: r.x, y, w: r.w, h };
    y += h + gap;
    return out;
  });
}

/** Split horizontally into side-by-side columns. Same rules as splitV. */
export function splitH(r: Rect, parts: (number | { px: number })[], gap = 0): Rect[] {
  const sizes = solve(r.w, parts, gap);
  let x = r.x;
  return sizes.map((w) => {
    const out = { x, y: r.y, w, h: r.h };
    x += w + gap;
    return out;
  });
}

function solve(total: number, parts: (number | { px: number })[], gap: number) {
  const fixed = parts.reduce<number>((sum, p) => sum + (typeof p === "number" ? 0 : p.px), 0);
  const weights = parts.reduce<number>((sum, p) => sum + (typeof p === "number" ? p : 0), 0) || 1;
  const free = Math.max(0, total - fixed - gap * (parts.length - 1));
  return parts.map((p) => (typeof p === "number" ? (free * p) / weights : p.px));
}

/** cols × rows cells, row-major. */
export function grid(r: Rect, cols: number, rows: number, gap = 0): Rect[] {
  const cw = (r.w - gap * (cols - 1)) / cols;
  const ch = (r.h - gap * (rows - 1)) / rows;
  const out: Rect[] = [];
  for (let j = 0; j < rows; j += 1) for (let i = 0; i < cols; i += 1) out.push({ x: r.x + i * (cw + gap), y: r.y + j * (ch + gap), w: cw, h: ch });
  return out;
}

/** Largest rect of aspect `ratio` (w/h) inside `r`, aligned by ax/ay (0 = start, .5 = centre, 1 = end). */
export function fit(r: Rect, ratio: number, ax = 0.5, ay = 0.5): Rect {
  let w = r.w;
  let h = w / ratio;
  if (h > r.h) {
    h = r.h;
    w = h * ratio;
  }
  return { x: r.x + (r.w - w) * ax, y: r.y + (r.h - h) * ay, w, h };
}

/** Per-aspect value. `square` falls back to `tall` when omitted. */
export function pick<T>(rc: { aspect: Aspect }, v: { tall: T; square?: T; wide: T }): T {
  if (rc.aspect === "wide") return v.wide;
  if (rc.aspect === "square") return v.square ?? v.tall;
  return v.tall;
}

export type CardLayout = {
  /** The safe area minus a small breathing margin. */
  content: Rect;
  header: Rect;
  /** Everything between header and footer. */
  body: Rect;
  footer: Rect;
  /** The hero part of the body (big number / visual). */
  main: Rect;
  /** Supporting part of the body (chart, notes). Below main on tall/square, right of it on wide. */
  aside: Rect;
  /** How main / aside are arranged. */
  flow: "rows" | "cols";
  /** Standard gap between blocks, canvas px. */
  gap: number;
};

/**
 * The standard card skeleton. Sizes are design px (× rc.s applied here).
 * `aside` is the share of the body given to the aside block (0 → main takes the whole body).
 */
export function cardLayout(
  rc: RenderContext,
  o: { header?: number; footer?: number; aside?: number | { tall?: number; square?: number; wide?: number }; gap?: number; margin?: number } = {},
): CardLayout {
  const s = rc.s;
  const gap = (o.gap ?? 28) * s;
  const content = inset(rc.safe, (o.margin ?? pick(rc, { tall: 8, square: 8, wide: 8 })) * s);
  const headerH = (o.header ?? 56) * s;
  const footerH = rc.options.show.watermark ? (o.footer ?? 52) * s : Math.min((o.footer ?? 52) * s, 18 * s);
  const [header, body, footer] = splitV(content, [{ px: headerH }, 1, { px: footerH }], gap);
  const asideShare =
    typeof o.aside === "number"
      ? o.aside
      : pick(rc, { tall: o.aside?.tall ?? 0.42, square: o.aside?.square ?? o.aside?.tall ?? 0.4, wide: o.aside?.wide ?? 0.44 });
  const flow = rc.aspect === "wide" ? "cols" : "rows";
  let main = body;
  let aside: Rect = { x: body.x, y: body.y + body.h, w: body.w, h: 0 };
  if (asideShare > 0) {
    [main, aside] = flow === "cols" ? splitH(body, [1 - asideShare, asideShare], gap * 1.5) : splitV(body, [1 - asideShare, asideShare], gap);
  }
  return { content, header, body, footer, main, aside, flow, gap };
}
