import { glassPanel } from "@/engine/art/glass";
import type { MascotId } from "@/engine/art/mascots";
import type { Rect, RenderContext } from "../types";
import { alpha, mix } from "./color";
import { currentScale, screenRect } from "./context";
import { halftone, paperSheet, roundRectPath, tape } from "./materials";
import { rise, slap } from "./motion";
import { drawText, formatInt, measureText, monoLabel, odometer, type Family, type TextStyle } from "./text";

/** Footer site label. The "wrap." prefix is drawn as the wordmark. */
export const SITE_LABEL = "wrap. — the commit almanac";

const MASCOTS: MascotId[] = ["pip", "ember", "sprout", "mote"];

/** The persona's mascot (falls back to Pip). */
export function mascotFor(rc: RenderContext): MascotId {
  const id = rc.year.persona?.mascot as MascotId;
  return MASCOTS.includes(id) ? id : "pip";
}

/** Signature colour of each mascot in the current palette. */
export function mascotColor(rc: RenderContext, id: MascotId = mascotFor(rc)) {
  const a = rc.palette.accents;
  return { pip: a[0], ember: rc.palette.fire[2], sprout: a[3], mote: a[2] }[id];
}

/* ------------------------------------------------------------------------------------------------
 * Identity
 * ---------------------------------------------------------------------------------------------- */

export const userOf = (rc: RenderContext) => rc.data.payload.user;

/** Name for titles: the display name if shown, else @handle if shown, else a kind neutral title. */
export function displayName(rc: RenderContext) {
  const u = userOf(rc);
  const { show } = rc.options;
  if (show.name && u.name?.trim()) return u.name.trim();
  if (show.handle) return `@${u.login}`;
  return "Commit Isle";
}

/** "@login" when the handle may be shown, else null. */
export function handleText(rc: RenderContext) {
  return rc.options.show.handle ? `@${rc.data.payload.user.login}` : null;
}

/** First name (or handle) for forecast copy like "the 2025 forecast for Ada". */
export function shortName(rc: RenderContext) {
  const u = userOf(rc);
  if (rc.options.show.name && u.name?.trim()) return u.name.trim().split(/\s+/)[0];
  if (rc.options.show.handle) return `@${u.login}`;
  return "you";
}

/**
 * "Name · @handle" respecting show.name / show.handle (name hidden → handle alone, both hidden → nothing).
 * Returns the drawn width (0 when nothing is shown).
 */
export function identityLine(
  rc: RenderContext,
  x: number,
  y: number,
  o: { align?: "left" | "center" | "right"; size?: number; color?: string; maxWidth?: number } = {},
) {
  const u = userOf(rc);
  const { show } = rc.options;
  const name = show.name && u.name?.trim() ? u.name.trim() : null;
  const handle = show.handle ? `@${u.login}` : null;
  const text = [name, handle].filter(Boolean).join("  ·  ");
  if (!text) return 0;
  return drawText(rc, text, x, y, {
    family: "mono",
    size: o.size ?? 20,
    weight: 500,
    tracking: 0.04,
    color: o.color ?? rc.palette.inkSoft,
    align: o.align ?? "left",
    maxWidth: o.maxWidth,
  }).width;
}

/* ------------------------------------------------------------------------------------------------
 * Avatar
 * ---------------------------------------------------------------------------------------------- */

export type AvatarStyle = "circle" | "polaroid" | "halftone";

function coverDraw(rc: RenderContext, img: CanvasImageSource, r: Rect) {
  const anyImg = img as { width?: number | SVGAnimatedLength; height?: number | SVGAnimatedLength; naturalWidth?: number; naturalHeight?: number };
  const iw = Number(anyImg.naturalWidth || anyImg.width) || 1;
  const ih = Number(anyImg.naturalHeight || anyImg.height) || 1;
  const k = Math.max(r.w / iw, r.h / ih);
  rc.ctx.drawImage(img, r.x + (r.w - iw * k) / 2, r.y + (r.h - ih * k) / 2, iw * k, ih * k);
}

function monogram(rc: RenderContext, r: Rect, shape: Path2D) {
  const { ctx, palette } = rc;
  const color = mascotColor(rc);
  const u = userOf(rc);
  const letter = (rc.options.show.name && u.name?.trim() ? u.name.trim() : u.login).charAt(0).toUpperCase() || "W";
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = color;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  halftone(rc, r, (uu, vv) => 0.55 + 0.45 * Math.hypot(uu - 0.3, vv - 0.25), { color: alpha(palette.ink, 0.22), cell: 7 });
  ctx.restore();
  drawText(rc, letter, r.x + r.w / 2, r.y + r.h * 0.54, { family: "display", size: (r.h * 0.6) / rc.s, color: palette.onAccent, align: "center", baseline: "middle" });
}

/** Whether the avatar slot should be drawn at all (respects show.avatar). */
export const showAvatar = (rc: RenderContext) => rc.options.show.avatar;

/**
 * Avatar inside `r` (square). circle: ringed disc · polaroid: paper frame + tape · halftone:
 * riso dot portrait. Falls back to a mascot-coloured monogram when rc.avatar is null.
 * Does nothing (returns false) when show.avatar is off.
 */
export function avatarBadge(rc: RenderContext, r: Rect, o: { style?: AvatarStyle; caption?: string | null; tapeColor?: string } = {}) {
  if (!showAvatar(rc)) return false;
  const { ctx, s, palette } = rc;
  const style = o.style ?? "circle";
  if (style === "polaroid") {
    const pad = r.w * 0.07;
    const bottom = o.caption ? r.w * 0.2 : pad;
    const frame = { x: r.x, y: r.y, w: r.w, h: r.w + bottom - pad };
    paperSheet(rc, frame, { color: palette.dark ? mix(palette.ink, palette.bg, 0.08) : "#FFFCF4", torn: false });
    const photo = { x: r.x + pad, y: r.y + pad, w: r.w - pad * 2, h: r.w - pad * 2 };
    const shape = roundRectPath(photo, 2 * s);
    if (rc.avatar) {
      ctx.save();
      ctx.clip(shape);
      coverDraw(rc, rc.avatar, photo);
      // Warm riso cast so the photo sits in the print.
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = alpha(palette.accents[3], 0.18);
      ctx.fillRect(photo.x, photo.y, photo.w, photo.h);
      ctx.restore();
    } else monogram(rc, photo, shape);
    if (o.caption) {
      drawText(rc, o.caption, frame.x + frame.w / 2, photo.y + photo.h + bottom * 0.62, {
        family: "hand",
        size: (bottom * 0.5) / s,
        weight: 600,
        color: palette.dark ? palette.bg : palette.ink,
        align: "center",
        maxWidth: photo.w,
      });
    }
    tape(rc, r.x + r.w / 2, r.y + 2 * s, r.w * 0.5, -0.06, o.tapeColor);
    return true;
  }
  const shape = new Path2D();
  shape.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, 0, Math.PI * 2);
  ctx.save();
  ctx.fillStyle = palette.ink;
  ctx.translate(4 * s, 5 * s);
  ctx.fill(shape);
  ctx.restore();
  if (style === "halftone") {
    ctx.save();
    ctx.clip(shape);
    ctx.fillStyle = mix(mascotColor(rc), palette.bg, 0.35);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.restore();
    if (rc.avatar) halftone(rc, r, rc.avatar, { clip: shape, color: palette.dark ? palette.bg : palette.ink, cell: Math.max(5, r.w / s / 34) });
    else monogram(rc, r, shape);
  } else if (rc.avatar) {
    ctx.save();
    ctx.clip(shape);
    coverDraw(rc, rc.avatar, r);
    ctx.restore();
  } else monogram(rc, r, shape);
  ctx.save();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(2, r.w * 0.025);
  ctx.stroke(shape);
  ctx.restore();
  return true;
}

/* ------------------------------------------------------------------------------------------------
 * Almanac furniture
 * ---------------------------------------------------------------------------------------------- */

/** Masthead line: "THE COMMIT ALMANAC · VOL. {year} · COMMIT ISLE" + optional right text, over a double rule. */
export function almanacHeader(rc: RenderContext, r: Rect, o: { issue?: string; right?: string; start?: number; color?: string } = {}) {
  const { ctx, s, palette } = rc;
  const rs = rise(rc, o.start ?? 0.05);
  if (rs.alpha <= 0) return;
  const color = o.color ?? palette.ink;
  const issue = o.issue ?? `The Commit Almanac · Vol. ${rc.year.year} · Commit Isle`;
  const size = Math.min(18, (r.h * 0.4) / s);
  const st: Partial<TextStyle> = { size, color, weight: 600, tracking: 0.08 };
  ctx.save();
  ctx.globalAlpha *= rs.alpha;
  ctx.translate(0, rs.dy * 0.5);
  const base = r.y + r.h * 0.5;
  const rightW = o.right ? measureText(rc, o.right, { family: "mono", size, weight: 600, tracking: 0.08, uppercase: true }) : 0;
  const room = r.w - (rightW ? rightW + 32 * s : 0);
  const fitsBoth = measureText(rc, issue, { family: "mono", size, weight: 600, tracking: 0.08, uppercase: true }) <= room;
  monoLabel(rc, issue, r.x, base, { ...st, maxWidth: fitsBoth ? room : r.w });
  if (o.right && fitsBoth) monoLabel(rc, o.right, r.x + r.w, base, { ...st, align: "right" });
  const ry = r.y + r.h - 6 * s;
  ctx.fillStyle = color;
  ctx.fillRect(r.x, ry, r.w * rs.p, Math.max(1, 3 * s));
  ctx.fillRect(r.x, ry + 6 * s, r.w * rs.p, Math.max(1, 1 * s));
  ctx.restore();
}

/** Footer: optional left note + "WRAP." wordmark and site label on the right. Respects show.watermark. */
export function footer(rc: RenderContext, r: Rect, o: { note?: string; start?: number; color?: string } = {}) {
  if (!rc.options.show.watermark) return;
  const { ctx, s, palette } = rc;
  const rs = rise(rc, o.start ?? 0.3);
  if (rs.alpha <= 0) return;
  const color = o.color ?? palette.ink;
  ctx.save();
  ctx.globalAlpha *= rs.alpha;
  ctx.translate(0, rs.dy * 0.4);
  const base = r.y + r.h * 0.72;
  const size = Math.min(30, (r.h * 0.62) / s);
  const rest = SITE_LABEL.replace(/^wrap\.\s*/i, "");
  const restW = measureText(rc, rest, { family: "mono", size: size * 0.5, weight: 500, tracking: 0.06, uppercase: true });
  const restX = r.x + r.w;
  monoLabel(rc, rest, restX, base, { size: size * 0.5, color: alpha(color, 0.75), align: "right" });
  const mark = drawText(rc, "WRAP", restX - restW - 18 * s, base, { family: "display", size, color, align: "right" });
  drawText(rc, ".", restX - restW - 18 * s, base, { family: "display", size, color: palette.accents[0] });
  if (o.note) monoLabel(rc, o.note, r.x, base, { size: size * 0.5, color: alpha(color, 0.75), maxWidth: Math.max(0, mark.x - r.x - 24 * s) });
  ctx.restore();
}

/** Mono label above an odometer number. (x, y) = top-left (or top-centre/right by align). Returns the block height. */
export function statBlock(
  rc: RenderContext,
  x: number,
  y: number,
  o: {
    label: string;
    value: number;
    start: number;
    size?: number;
    align?: "left" | "center" | "right";
    color?: string;
    family?: Family;
    format?: (n: number) => string;
    suffix?: string;
    maxWidth?: number;
  },
) {
  const { s, palette } = rc;
  const size = o.size ?? 96;
  const labelSize = Math.max(14, Math.min(22, size * 0.2));
  const lr = rise(rc, o.start);
  rc.ctx.save();
  rc.ctx.globalAlpha *= lr.alpha;
  monoLabel(rc, o.label, x, y + labelSize * s + lr.dy * 0.5, { size: labelSize, align: o.align, maxWidth: o.maxWidth });
  rc.ctx.restore();
  const ny = y + labelSize * s * 1.6 + size * s * 0.84;
  const st: TextStyle = { family: o.family ?? "display", size, color: o.color ?? palette.ink, align: o.align ?? "left", maxWidth: o.maxWidth };
  const m = odometer(rc, o.value, x, ny, st, { start: o.start + 0.1, format: o.format ?? formatInt });
  if (o.suffix) {
    const sx = (o.align ?? "left") === "left" ? m.x + m.width + 10 * s : o.align === "right" ? x : m.x + m.width + 10 * s;
    drawText(rc, o.suffix, sx, ny, { family: "mono", size: Math.max(14, size * 0.22), weight: 600, color: palette.inkSoft, align: o.align === "right" ? "right" : "left" });
  }
  return { height: labelSize * s * 1.6 + size * s * 1.05, width: m.width };
}

/** Rounded pill label. (x, y) = left (or centre/right) of its vertical middle. Returns its rect. */
export function pill(
  rc: RenderContext,
  x: number,
  y: number,
  text: string,
  o: { fill?: string; color?: string; size?: number; family?: Family; align?: "left" | "center" | "right"; outline?: boolean } = {},
): Rect {
  const { ctx, s, palette } = rc;
  const size = o.size ?? 18;
  const family = o.family ?? "mono";
  const st: TextStyle = { family, size, weight: family === "mono" ? 600 : 600, tracking: family === "mono" ? 0.06 : 0, uppercase: family === "mono" };
  const tw = measureText(rc, text, st);
  const padX = size * 0.8 * s;
  const h = size * 1.9 * s;
  const w = tw + padX * 2;
  const left = o.align === "center" ? x - w / 2 : o.align === "right" ? x - w : x;
  const r = { x: left, y: y - h / 2, w, h };
  const path = roundRectPath(r, h / 2);
  ctx.save();
  ctx.fillStyle = o.fill ?? palette.accents[0];
  ctx.fill(path);
  if (o.outline !== false) {
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(1.5, 2.5 * s);
    ctx.stroke(path);
  }
  ctx.restore();
  drawText(rc, text, left + padX, y, { ...st, color: o.color ?? palette.onAccent, baseline: "middle" });
  return r;
}

/** Die-cut Bagel Fat One badge with a paper outline, slapped in at `start`. (cx, cy) = centre. */
export function badge(
  rc: RenderContext,
  cx: number,
  cy: number,
  text: string,
  o: { fill?: string; color?: string; size?: number; rotation?: number; start?: number } = {},
): Rect {
  const { ctx, s, palette } = rc;
  const size = o.size ?? 34;
  const st: TextStyle = { family: "sticker", size, color: o.color ?? palette.onAccent };
  const tw = measureText(rc, text, st);
  const padX = size * 0.7 * s;
  const h = size * 1.6 * s;
  const w = tw + padX * 2;
  const r = { x: cx - w / 2, y: cy - h / 2, w, h };
  const sl = slap(rc, o.start ?? 0);
  if (sl.alpha <= 0) return r;
  ctx.save();
  ctx.globalAlpha *= sl.alpha;
  ctx.translate(cx, cy);
  ctx.rotate((o.rotation ?? -0.06) + sl.rotation);
  ctx.scale(sl.scale, sl.scale);
  ctx.translate(-cx, -cy);
  const outer = roundRectPath({ x: r.x - 7 * s, y: r.y - 7 * s, w: w + 14 * s, h: h + 14 * s }, h / 2 + 7 * s);
  ctx.save();
  ctx.shadowColor = "rgba(20,10,0,0.22)";
  ctx.shadowBlur = 8 * s;
  ctx.shadowOffsetY = 4 * s;
  ctx.fillStyle = palette.dark ? mix(palette.ink, palette.bg, 0.05) : "#FFFCF4";
  ctx.fill(outer);
  ctx.restore();
  ctx.fillStyle = o.fill ?? palette.accents[0];
  ctx.fill(roundRectPath(r, h / 2));
  drawText(rc, text, cx, cy, { ...st, align: "center", baseline: "middle" });
  ctx.restore();
  return r;
}

/**
 * glassPanel from the art layer, made transform-safe: works inside element() (it blurs the
 * on-canvas pixels under the element's screen box, so call it after the fire/texture it covers).
 */
export function glassPane(rc: RenderContext, r: Rect, o: { radius?: number; tint?: string; shadow?: boolean; strength?: number } = {}) {
  const { ctx } = rc;
  const k = currentScale(ctx);
  const sr = screenRect(ctx, r);
  ctx.save();
  // Clip to the real (possibly rotated) pane first; the blur itself works on the screen-space box.
  ctx.clip(roundRectPath(r, (o.radius ?? 24) * rc.s));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  glassPanel(ctx, sr, { radius: (o.radius ?? 24) * rc.s * k, palette: rc.palette, s: rc.s * k, shadow: o.shadow, tint: o.tint, strength: o.strength });
  ctx.restore();
}
