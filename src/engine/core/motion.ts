import { MOTION, clamp, easeOutExpo, span, spring } from "../ease";
import type { RenderContext } from "../types";

/**
 * The motion language as ready-made values. Every helper is closed-form in rc.t, so stills
 * (rc.still → t past MOTION.settle) always land on the exact settled state.
 */

export type Rise = { alpha: number; dy: number; p: number };

/** Rise: 600 ms, 24 design px, easeOutExpo, 30 ms stagger per `index`. */
export function rise(rc: RenderContext, start: number, index = 0): Rise {
  const p = easeOutExpo(span(rc.t, start + index * MOTION.riseStagger, MOTION.rise));
  return { alpha: clamp(p * 1.4), dy: (1 - p) * 24 * rc.s, p };
}

/** Apply a Rise around `draw` (alpha + upward offset). */
export function withRise(rc: RenderContext, start: number, index: number, draw: () => void) {
  const r = rise(rc, start, index);
  if (r.alpha <= 0) return;
  const { ctx } = rc;
  ctx.save();
  ctx.globalAlpha *= r.alpha;
  ctx.translate(0, r.dy);
  draw();
  ctx.restore();
}

export type Slap = { scale: number; alpha: number; rotation: number; p: number };

/** Slap: 380 ms spring (k 400, c 18) from 1.35× with a small extra twist. For stickers and badges. */
export function slap(rc: RenderContext, start: number): Slap {
  const local = rc.t - start;
  if (local <= 0) return { scale: 1.35, alpha: 0, rotation: 0.12, p: 0 };
  const k = spring(local, { k: 400, c: 18 });
  return { scale: 1.35 - 0.35 * k, alpha: clamp(local / 0.08), rotation: 0.12 * (1 - k), p: clamp(local / MOTION.slap) };
}

/** Apply a Slap pivoting on (cx, cy). */
export function withSlap(rc: RenderContext, start: number, cx: number, cy: number, draw: () => void) {
  const sl = slap(rc, start);
  if (sl.alpha <= 0) return;
  const { ctx } = rc;
  ctx.save();
  ctx.globalAlpha *= sl.alpha;
  ctx.translate(cx, cy);
  ctx.rotate(sl.rotation);
  ctx.scale(sl.scale, sl.scale);
  ctx.translate(-cx, -cy);
  draw();
  ctx.restore();
}

/** Dolly: background scale 1 → 1.04 across the whole card (1 for stills). */
export function dolly(rc: RenderContext) {
  if (rc.still) return 1;
  return 1 + 0.04 * clamp(rc.t / rc.duration);
}

/** Breath: -1..1 sine loop (period MOTION.breath), phase-shifted by `phase` (0..1). */
export function breath(rc: RenderContext, phase = 0, period: number = MOTION.breath) {
  return Math.sin(((rc.t / period + phase) % 1) * Math.PI * 2);
}

/** 0..1 eased progress through [start, start + duration]. */
export function appear(rc: RenderContext, start: number, duration = 0.9, ease: (p: number) => number = easeOutExpo) {
  return ease(span(rc.t, start, duration));
}
