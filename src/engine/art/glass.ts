import type { Ctx2D, Rect } from "@/engine/types";
import type { Palette } from "@/engine/palettes";
import { clamp } from "@/engine/ease";
import { alpha, grain, roundRectPath, scratch, transformScale } from "./util";

type DeviceBox = { x: number; y: number; w: number; h: number };

/** Axis-aligned device-pixel box of a user-space rect under the current transform, clamped to the canvas. */
function deviceBox(ctx: Ctx2D, rect: Rect): DeviceBox | null {
  const m = ctx.getTransform();
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [px, py] of [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x, rect.y + rect.h],
    [rect.x + rect.w, rect.y + rect.h],
  ]) {
    xs.push(m.a * px + m.c * py + m.e);
    ys.push(m.b * px + m.d * py + m.f);
  }
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(ctx.canvas.width, Math.ceil(Math.max(...xs)));
  const y1 = Math.min(ctx.canvas.height, Math.ceil(Math.max(...ys)));
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Blurs the device-pixel region `box` of ctx.canvas with a downscale pyramid and returns the
 * smallest level plus a function that upsamples it back. No ctx.filter (unsupported in Safari).
 */
function blurRegion(ctx: Ctx2D, box: DeviceBox, levels: number) {
  const steps: { canvas: CanvasImageSource; w: number; h: number }[] = [];
  let srcCanvas: CanvasImageSource = ctx.canvas;
  let sx = box.x;
  let sy = box.y;
  let sw = box.w;
  let sh = box.h;
  for (let i = 0; i < levels; i += 1) {
    const w = Math.max(1, Math.round(box.w / 2 ** (i + 1)));
    const h = Math.max(1, Math.round(box.h / 2 ** (i + 1)));
    const level = scratch(`glass-down-${i}`, w, h);
    level.ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, w, h);
    steps.push({ canvas: level.canvas, w, h });
    srcCanvas = level.canvas;
    sx = 0;
    sy = 0;
    sw = w;
    sh = h;
  }
  // Walk back up the pyramid so the upsample is smooth instead of blocky.
  for (let i = levels - 2; i >= 0; i -= 1) {
    const target = scratch(`glass-up-${i}`, steps[i].w, steps[i].h);
    const from = steps[i + 1];
    target.ctx.drawImage(from.canvas, 0, 0, from.w, from.h, 0, 0, steps[i].w, steps[i].h);
    steps[i] = { canvas: target.canvas, w: steps[i].w, h: steps[i].h };
  }
  return steps[0];
}

type GlassOptions = { radius: number; palette: Palette; s: number; shadow?: boolean; tint?: string; strength?: number };

/**
 * Frosted lantern pane over whatever is already drawn under `rect`.
 * Samples ctx.canvas directly, so draw everything that should show through first. Any
 * translate/scale transform is handled; rotations blur the rotated rect's bounding box.
 */
export function glassPanel(ctx: Ctx2D, rect: Rect, o: GlassOptions) {
  const { palette, s } = o;
  const radius = Math.min(o.radius, rect.w / 2, rect.h / 2);
  const strength = clamp(o.strength ?? 1, 0.2, 2);
  const box = deviceBox(ctx, rect);
  if (!box) return;
  const levels = Math.max(2, Math.min(6, Math.round(Math.log2(Math.max(4, 22 * s * strength * transformScale(ctx))))));
  const blurred = blurRegion(ctx, box, levels);
  const k = transformScale(ctx);

  ctx.save();
  if (o.shadow !== false) {
    ctx.save();
    ctx.shadowColor = palette.dark ? "rgba(0,0,0,0.5)" : alpha(palette.ink, 0.22);
    ctx.shadowBlur = 44 * s * k;
    ctx.shadowOffsetY = 16 * s * k;
    ctx.beginPath();
    roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, radius);
    ctx.fillStyle = palette.bgShade;
    ctx.fill();
    ctx.restore();
  }

  ctx.beginPath();
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, radius);
  ctx.save();
  ctx.clip();

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(blurred.canvas, 0, 0, blurred.w, blurred.h, box.x, box.y, box.w, box.h);
  ctx.restore();

  ctx.fillStyle = o.tint ?? palette.glassTint;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  // Sheen: bright top, fading by 45 %, plus a faint diagonal glint.
  const sheen = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
  sheen.addColorStop(0, `rgba(255,252,244,${palette.dark ? 0.16 : 0.32})`);
  sheen.addColorStop(0.45, "rgba(255,252,244,0)");
  sheen.addColorStop(1, palette.dark ? "rgba(0,0,0,0.12)" : alpha(palette.ink, 0.04));
  ctx.fillStyle = sheen;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  const glint = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h);
  glint.addColorStop(0.18, "rgba(255,252,244,0)");
  glint.addColorStop(0.24, `rgba(255,252,244,${palette.dark ? 0.07 : 0.14})`);
  glint.addColorStop(0.32, "rgba(255,252,244,0)");
  ctx.fillStyle = glint;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  // 4 % grain so the pane reads as material, not a flat overlay.
  const pattern = ctx.createPattern(grain() as CanvasImageSource, "repeat");
  if (pattern) {
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = pattern;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // Border: bright upper-left edge falling off to the lower right, plus an outer hairline.
  const lw = Math.max(1, 1.6 * s);
  const edge = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w * 0.6, rect.y + rect.h);
  edge.addColorStop(0, `rgba(255,252,244,${palette.dark ? 0.55 : 0.9})`);
  edge.addColorStop(0.5, `rgba(255,252,244,${palette.dark ? 0.14 : 0.35})`);
  edge.addColorStop(1, `rgba(255,252,244,${palette.dark ? 0.3 : 0.6})`);
  ctx.beginPath();
  roundRectPath(ctx, rect.x + lw / 2, rect.y + lw / 2, rect.w - lw, rect.h - lw, Math.max(0, radius - lw / 2));
  ctx.strokeStyle = edge;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.beginPath();
  roundRectPath(ctx, rect.x - lw / 2, rect.y - lw / 2, rect.w + lw, rect.h + lw, radius + lw / 2);
  ctx.strokeStyle = palette.dark ? "rgba(0,0,0,0.35)" : alpha(palette.ink, 0.14);
  ctx.lineWidth = Math.max(1, s);
  ctx.stroke();
  ctx.restore();
}

type LensOptions = { x: number; y: number; r: number; palette: Palette; s: number; zoom?: number };

/** Round magnifier: enlarges what is under it, with a rim, inner shade and specular highlight. */
export function glassLens(ctx: Ctx2D, o: LensOptions) {
  const { x, y, r, palette, s } = o;
  const zoom = o.zoom ?? 1.15;
  const box = deviceBox(ctx, { x: x - r, y: y - r, w: r * 2, h: r * 2 });
  if (!box) return;
  const copy = scratch("lens-copy", box.w, box.h);
  copy.ctx.drawImage(ctx.canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  const k = transformScale(ctx);

  ctx.save();
  ctx.save();
  ctx.shadowColor = palette.dark ? "rgba(0,0,0,0.5)" : alpha(palette.ink, 0.25);
  ctx.shadowBlur = 30 * s * k;
  ctx.shadowOffsetY = 12 * s * k;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = palette.bgShade;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.save();
  ctx.clip();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  ctx.drawImage(copy.canvas, 0, 0, box.w, box.h, cx - (box.w * zoom) / 2, cy - (box.h * zoom) / 2, box.w * zoom, box.h * zoom);
  ctx.restore();

  ctx.fillStyle = alpha(palette.glassTint, 0.35);
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  const vignette = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, palette.dark ? "rgba(0,0,0,0.45)" : alpha(palette.ink, 0.22));
  ctx.fillStyle = vignette;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);

  // Specular: soft crescent upper-left, small hot spot.
  ctx.beginPath();
  ctx.ellipse(x - r * 0.32, y - r * 0.42, r * 0.42, r * 0.2, -0.6, 0, Math.PI * 2);
  const spec = ctx.createLinearGradient(x - r * 0.6, y - r * 0.7, x, y - r * 0.2);
  spec.addColorStop(0, "rgba(255,252,244,0.55)");
  spec.addColorStop(1, "rgba(255,252,244,0)");
  ctx.fillStyle = spec;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + r * 0.42, y + r * 0.48, r * 0.06, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,252,244,0.5)";
  ctx.fill();
  ctx.restore();

  // Rim: a thick bezel with a bright upper edge.
  const bezel = Math.max(2, r * 0.07);
  ctx.beginPath();
  ctx.arc(x, y, r - bezel / 2, 0, Math.PI * 2);
  const rim = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  rim.addColorStop(0, "rgba(255,252,244,0.95)");
  rim.addColorStop(0.5, palette.dark ? "rgba(255,252,244,0.25)" : alpha(palette.inkSoft, 0.5));
  rim.addColorStop(1, "rgba(255,252,244,0.7)");
  ctx.strokeStyle = rim;
  ctx.lineWidth = bezel;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r + Math.max(0.5, s * 0.5), 0, Math.PI * 2);
  ctx.strokeStyle = palette.dark ? "rgba(0,0,0,0.5)" : alpha(palette.ink, 0.3);
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.stroke();
  ctx.restore();
}
