/**
 * CLEAR SKIES — rest framed as good weather. The count of zero days lands big, Mote naps in a
 * hammock under the sun (or the moon, on night stock), and the longest calm is a stub with its
 * dates and a battery that charges up. Soft, airy, never a scolding.
 */
import { drawMascot } from "@/engine/art/mascots";
import { stickerBounds } from "@/engine/art/stickers";
import { formatDay } from "@/lib/wrap/stats";
import type { CardDef, Rect, RenderContext } from "../types";
import { safeSticker } from "./almanac";
import {
  alpha,
  almanacHeader,
  appear,
  breath,
  cardLayout,
  clamp,
  drawText,
  easeOutBack,
  element,
  fitBlock,
  footer,
  halftone,
  hash2,
  inset,
  mix,
  monoLabel,
  odometer,
  paperBackground,
  pick,
  riso,
  roundRectPath,
  splitH,
  splitV,
  ticketPath,
  grain,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, sky: 0.0, kicker: 0.15, number: 0.25, unit: 0.55, line: 0.85, scene: 0.2, mote: 0.9, calm: 1.1, battery: 1.35, sticker: 1.9, footer: 0.4 };

type Lo = { header: Rect; footer: Rect; title: Rect; scene: Rect; calm: Rect };

const zeroDays = (rc: RenderContext) => Math.max(0, rc.year.elapsedDays - rc.year.activeDays);
const gapLen = (rc: RenderContext) => rc.year.longestGap.length;

function restLine(rc: RenderContext) {
  if (zeroDays(rc) === 0) return "Not one day off. The hammock misses you.";
  return "Rest is part of the climate.";
}

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  let title: Rect;
  let scene: Rect;
  let calm: Rect;
  if (rc.aspect === "tall") {
    const calmH = clamp(body.h * 0.17, 170 * s, 230 * s);
    [title, scene, calm] = splitV(body, [{ px: Math.min(body.h * 0.4, 580 * s) }, 1, { px: calmH }], L.gap);
  } else if (rc.aspect === "square") {
    let bottom: Rect;
    [title, bottom] = splitV(body, [{ px: body.h * 0.4 }, 1], L.gap * 0.5);
    [scene, calm] = splitH(bottom, [1.25, 1], L.gap);
    calm = { x: calm.x, y: calm.y + calm.h * 0.22, w: calm.w, h: calm.h * 0.78 };
  } else {
    let left: Rect;
    [left, scene] = splitH(body, [0.47, 0.53], L.gap * 1.5);
    [title, calm] = splitV(left, [1, { px: clamp(left.h * 0.36, 150 * s, 250 * s) }], L.gap);
  }
  return { header: L.header, footer: L.footer, title, scene, calm };
}

/** A soft airy wash over the paper: pale sky at the top, two drifting cloud puffs. */
function sky(rc: RenderContext) {
  const { ctx, w, h, s, palette, t } = rc;
  const k = appear(rc, T.sky, 1.2);
  const g = ctx.createLinearGradient(0, 0, 0, h * 0.7);
  g.addColorStop(0, alpha(palette.accents[2], (palette.dark ? 0.16 : 0.1) * k));
  g.addColorStop(1, alpha(palette.accents[2], 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  if (palette.dark) {
    // Night stock: a sprinkle of stars instead of daytime puffs.
    ctx.save();
    for (let i = 0; i < 46; i += 1) {
      const x = hash2(i, rc.seed) * w;
      const y = hash2(i + 99, rc.seed) * h * 0.62;
      const tw = 0.55 + 0.45 * Math.sin(t * (1 + hash2(i, 3)) + i);
      ctx.globalAlpha = k * tw * (0.35 + 0.5 * hash2(i, 5));
      ctx.fillStyle = i % 5 === 0 ? palette.accents[3] : palette.ink;
      ctx.beginPath();
      ctx.arc(x, y, (1 + hash2(i, 7) * 2.2) * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  const drift = rc.still ? 0 : t * 6 * s;
  puff(rc, w * 0.78 + drift, h * 0.2, 120 * s, k * 0.8);
  puff(rc, w * 0.12 - drift * 0.6, h * 0.46, 90 * s, k * 0.6);
}

function puff(rc: RenderContext, x: number, y: number, r: number, a: number) {
  const { ctx, palette } = rc;
  const p = new Path2D();
  for (const [dx, dy, rr] of [
    [-0.55, 0.1, 0.42],
    [0, -0.12, 0.6],
    [0.55, 0.08, 0.45],
    [0.2, 0.2, 0.42],
    [-0.25, 0.22, 0.38],
  ]) {
    p.moveTo(x + dx * r + rr * r, y + dy * r);
    p.arc(x + dx * r, y + dy * r, rr * r, 0, Math.PI * 2);
  }
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.fillStyle = mix(palette.bg, "#FFFFFF", 0.55);
  ctx.fill(p);
  ctx.restore();
}

function drawTitle(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 20, wide: 20 });
  withRise(rc, T.kicker, 0, () => monoLabel(rc, "Clear skies · days off the grid", r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600, maxWidth: r.w }));
  const n = zeroDays(rc);
  const numSize = pick(rc, { tall: 340, square: 230, wide: 280 });
  const unit = n === 1 ? "clear-sky day." : "clear-sky days.";
  const unitSize = pick(rc, { tall: 64, square: 54, wide: 62 });
  const lineSize = pick(rc, { tall: 36, square: 30, wide: 36 });
  const avail = r.h - ks * s * 2;
  // Leave room for the unit and the rest line under the number.
  const nb = fitBlock(rc, n.toLocaleString("en-US"), { family: "display", size: numSize, minSize: 60 }, r.w, avail - (unitSize * 1.25 + lineSize * 1.7) * s - numSize * s * 0.2, 1);
  const numBase = r.y + ks * s * 2 + nb.size * s * 0.84;
  odometer(rc, n, r.x - nb.size * s * 0.03, numBase, { family: "display", size: nb.size, color: palette.ink }, { start: T.number });
  const unitBlock = fitBlock(rc, unit, { family: "display", size: unitSize, minSize: 24 }, r.w, unitSize * s * 1.1, 1);
  // Young Serif numerals are old-style (3, 5, 9 descend), so the unit sits well below the baseline.
  const unitBase = numBase + nb.size * s * 0.2 + unitBlock.size * s * 0.95;
  withRise(rc, T.unit, 0, () => drawText(rc, unit, r.x, unitBase, { family: "display", size: unitBlock.size, color: palette.ink }));
  const st: TextStyle = { family: "body", size: lineSize, minSize: 16, weight: 500, lineHeight: 1.2, color: palette.inkSoft };
  const lb = fitBlock(rc, restLine(rc), st, r.w, Math.max(lineSize * s, r.y + r.h - unitBase - 10 * s), 2);
  lb.lines.forEach((line, i) => withRise(rc, T.line, i, () => drawText(rc, line, r.x, unitBase + lb.size * s * 1.55 + i * lb.lineHeight, { ...st, size: lb.size })));
}

/** Sun (moon at night), two posts, a striped hammock and Mote asleep in it. */
function drawScene(rc: RenderContext, r: Rect) {
  const { ctx, s, palette, t } = rc;
  const k = appear(rc, T.scene, 1.0);
  const groundY = r.y + r.h * 0.9;
  const unit = Math.min(r.w, r.h * 1.25);

  // Sun / moon.
  const sr0 = Math.min(unit * 0.2, r.h * 0.17);
  const sr = sr0 * (0.85 + 0.15 * easeOutBack(k));
  const sx = r.x + r.w * 0.72;
  const sy = r.y + sr0 * 1.75;
  if (k > 0) {
    ctx.save();
    ctx.globalAlpha *= clamp(k * 1.4);
    const disc = new Path2D();
    disc.arc(sx, sy, sr, 0, Math.PI * 2);
    if (!palette.dark) {
      const spin = rc.still ? 0 : t * 0.08;
      ctx.strokeStyle = alpha(palette.accents[3], 0.9);
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(2, sr * 0.07);
      for (let i = 0; i < 12; i += 1) {
        const a = spin + (i / 12) * Math.PI * 2;
        const r0 = sr * 1.25;
        const r1 = sr * (i % 2 ? 1.5 : 1.7);
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0);
        ctx.lineTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1);
        ctx.stroke();
      }
      riso(rc, [palette.accents[3], alpha(palette.accents[0], 0.25)], (ink) => {
        ctx.fillStyle = ink;
        ctx.fill(disc);
      });
      halftone(rc, { x: sx - sr, y: sy - sr, w: sr * 2, h: sr * 2 }, (u, v) => 0.55 + 0.45 * Math.hypot(u - 0.3, v - 0.3), { clip: disc, color: alpha(palette.accents[0], 0.45), cell: 8 });
    } else {
      const glow = ctx.createRadialGradient(sx, sy, sr * 0.8, sx, sy, sr * 2.2);
      glow.addColorStop(0, alpha(palette.accents[3], 0.18));
      glow.addColorStop(1, alpha(palette.accents[3], 0));
      ctx.fillStyle = glow;
      ctx.fillRect(sx - sr * 2.2, sy - sr * 2.2, sr * 4.4, sr * 4.4);
      const moon = new Path2D();
      moon.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.save();
      ctx.fillStyle = mix(palette.accents[3], "#FFF6D6", 0.4);
      ctx.fill(moon);
      ctx.clip(moon);
      ctx.fillStyle = palette.bg;
      ctx.beginPath();
      ctx.arc(sx + sr * 0.45, sy - sr * 0.25, sr * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // Ground: a gentle dune.
  const dune = new Path2D();
  dune.moveTo(r.x - 20 * s, groundY);
  dune.bezierCurveTo(r.x + r.w * 0.3, groundY - r.h * 0.06, r.x + r.w * 0.7, groundY - r.h * 0.05, r.x + r.w + 20 * s, groundY + r.h * 0.01);
  dune.lineTo(r.x + r.w + 20 * s, r.y + r.h + 6 * s);
  dune.lineTo(r.x - 20 * s, r.y + r.h + 6 * s);
  dune.closePath();
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.5);
  riso(rc, [mix(palette.bg, palette.accents[3], palette.dark ? 0.12 : 0.3)], (ink) => {
    ctx.fillStyle = ink;
    ctx.fill(dune);
  });
  grain(rc, r, { clip: dune, strength: 0.5 });
  ctx.restore();

  // Posts and hammock.
  const p1 = { x: r.x + r.w * 0.12, top: r.y + r.h * 0.48 };
  const p2 = { x: r.x + r.w * 0.88, top: r.y + r.h * 0.45 };
  const postW = Math.max(6 * s, unit * 0.028);
  const grow = easeOutBack(appear(rc, T.scene + 0.2, 0.8));
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.5);
  for (const p of [p1, p2]) {
    const top = groundY - (groundY - p.top) * grow;
    ctx.fillStyle = palette.dark ? mix(palette.inkSoft, palette.bg, 0.3) : mix(palette.inkSoft, palette.bg, 0.15);
    ctx.fill(roundRectPath({ x: p.x - postW / 2, y: top, w: postW, h: groundY - top + 6 * s }, postW / 2));
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(1.5, 2.5 * s);
    ctx.stroke(roundRectPath({ x: p.x - postW / 2, y: top, w: postW, h: groundY - top + 6 * s }, postW / 2));
  }
  ctx.restore();

  const hk = appear(rc, T.scene + 0.5, 0.8);
  if (hk <= 0) return;
  const sway = rc.still ? 0 : breath(rc, 0.1, 3.6) * unit * 0.012;
  const endL = { x: p1.x + r.w * 0.12, y: p1.top + r.h * 0.1 };
  const endR = { x: p2.x - r.w * 0.12, y: p2.top + r.h * 0.1 };
  const endY = (endL.y + endR.y) / 2;
  const bedY = endY + r.h * 0.2 + sway;
  const midX = (endL.x + endR.x) / 2 + sway * 0.6;
  const thick = unit * 0.06;
  // A quadratic's midpoint sits halfway between its ends and its control point.
  const ctl = (y: number) => 2 * y - endY;
  ctx.save();
  ctx.globalAlpha *= hk;
  // Ropes.
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, 2.5 * s);
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.top + 4 * s);
  ctx.lineTo(endL.x, endL.y);
  ctx.moveTo(p2.x, p2.top + 4 * s);
  ctx.lineTo(endR.x, endR.y);
  ctx.stroke();
  // Bed of the hammock (back half).
  const bed = new Path2D();
  bed.moveTo(endL.x, endL.y);
  bed.quadraticCurveTo(midX, ctl(bedY - thick * 1.4), endR.x, endR.y);
  bed.quadraticCurveTo(midX, ctl(bedY + thick), endL.x, endL.y);
  bed.closePath();
  stripes(rc, bed, { x: endL.x, y: endL.y - thick, w: endR.x - endL.x, h: bedY + thick * 2 - endL.y + 10 * s });
  ctx.restore();

  // Mote, asleep in the bed.
  const size = clamp(unit * 0.34, 60 * s, 260 * s);
  const mx = midX - size * 0.05;
  const my = bedY + thick * 0.4;
  if (rc.options.show.mascot) drawMascot(ctx, "mote", { x: mx, y: my, size, pose: "sleepy", t, seed: rc.seed, palette, enterAt: T.mote });

  // Front lip of the hammock over Mote's lower half.
  ctx.save();
  ctx.globalAlpha *= hk;
  const lip = new Path2D();
  lip.moveTo(endL.x, endL.y);
  lip.quadraticCurveTo(midX, ctl(bedY - size * 0.12), endR.x, endR.y);
  lip.quadraticCurveTo(midX, ctl(bedY + thick), endL.x, endL.y);
  lip.closePath();
  stripes(rc, lip, { x: endL.x, y: endL.y - thick, w: endR.x - endL.x, h: bedY + thick * 2 - endL.y + 10 * s });
  ctx.restore();
}

/** Fill a path with riso hammock stripes and outline it. */
function stripes(rc: RenderContext, path: Path2D, b: Rect) {
  const { ctx, s, palette } = rc;
  const inks = [palette.accents[0], mix(palette.bg, "#FFFFFF", 0.4), palette.accents[3], mix(palette.bg, "#FFFFFF", 0.4), palette.accents[1]];
  const sw = Math.max(6 * s, b.w / 22);
  ctx.save();
  ctx.clip(path);
  for (let i = 0, x = b.x - b.h; x < b.x + b.w + b.h; i += 1, x += sw) {
    ctx.fillStyle = inks[i % inks.length];
    ctx.beginPath();
    ctx.moveTo(x, b.y);
    ctx.lineTo(x + sw, b.y);
    ctx.lineTo(x + sw + b.h * 0.25, b.y + b.h);
    ctx.lineTo(x + b.h * 0.25, b.y + b.h);
    ctx.fill();
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, 3 * s);
  ctx.lineJoin = "round";
  ctx.stroke(path);
  ctx.restore();
}

/** The longest-calm stub: length, dates, and a charging battery. */
function drawCalm(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.calm, 0.7);
  if (k <= 0) return;
  const gap = gapLen(rc);
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.6);
  ctx.translate(0, (1 - k) * 24 * s);
  const path = ticketPath(rc, r, { notchAt: 0.5, notch: 16 });
  ctx.save();
  ctx.shadowColor = palette.dark ? "rgba(0,0,0,0.45)" : "rgba(40,25,10,0.14)";
  ctx.shadowBlur = 8 * s;
  ctx.shadowOffsetY = 3 * s;
  ctx.fillStyle = palette.dark ? palette.bgShade : mix(palette.bg, "#FFFDF7", 0.7);
  ctx.fill(path);
  ctx.restore();
  grain(rc, r, { clip: path, strength: palette.dark ? 0.1 : 0.35 });
  ctx.strokeStyle = alpha(palette.ink, 0.6);
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.stroke(path);

  const pad = Math.min(r.h * 0.16, 34 * s);
  const battW = Math.min(r.w * 0.26, r.h * 0.9);
  const textW = r.w - pad * 3 - battW;
  const inner = inset(r, pad);
  const ls = Math.min(18, (r.h * 0.1) / s);
  monoLabel(rc, "Longest calm", inner.x, inner.y + ls * s, { size: ls, weight: 700, color: palette.accentText });
  const big = gap > 0 ? `${gap} ${gap === 1 ? "day" : "days"}` : "None yet";
  const bigSize = fitBlock(rc, big, { family: "display", size: Math.min(80, (r.h * 0.36) / s) }, textW, r.h * 0.4, 1).size;
  const bigBase = inner.y + ls * s * 1.6 + bigSize * s * 0.86;
  odometer(rc, gap, inner.x, bigBase, { family: "display", size: bigSize, color: palette.ink }, { start: T.calm + 0.1, format: () => big });
  const sub =
    gap > 0 && rc.year.longestGap.start && rc.year.longestGap.end
      ? gap === 1
        ? `${formatDay(rc.year.longestGap.start)}. Batteries recharged.`
        : `${formatDay(rc.year.longestGap.start)} – ${formatDay(rc.year.longestGap.end)}. Batteries recharged.`
      : "The sun clocked in daily.";
  const subSize = Math.min(26, (r.h * 0.13) / s);
  const sb = fitBlock(rc, sub, { family: "body", size: subSize, minSize: 12, weight: 500, lineHeight: 1.15 }, textW, inner.y + inner.h - bigBase - 4 * s, 2);
  sb.lines.forEach((line, i) => drawText(rc, line, inner.x, bigBase + sb.size * s * 1.45 + i * sb.lineHeight, { family: "body", size: sb.size, weight: 500, color: palette.inkSoft }));

  // Battery, charging from empty to the calm's worth.
  const bh = Math.min(battW * 0.55, inner.h * 0.62);
  const bx = r.x + r.w - pad - battW;
  const by = r.y + (r.h - bh) / 2;
  const body = { x: bx, y: by, w: battW - bh * 0.14, h: bh };
  const charge = clamp(0.2 + gap / 12) * appear(rc, T.battery, 1.0);
  const bodyPath = roundRectPath(body, bh * 0.18);
  ctx.fillStyle = palette.dark ? alpha(palette.ink, 0.06) : alpha("#FFFFFF", 0.6);
  ctx.fill(bodyPath);
  const innerB = inset(body, bh * 0.12);
  ctx.save();
  ctx.clip(roundRectPath(innerB, bh * 0.08));
  riso(rc, [palette.accents[3], alpha(palette.accents[0], 0.35)], (ink) => {
    ctx.fillStyle = ink;
    ctx.fillRect(innerB.x, innerB.y, innerB.w * charge, innerB.h);
  });
  ctx.restore();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, bh * 0.07);
  ctx.stroke(bodyPath);
  ctx.fillStyle = palette.ink;
  ctx.fill(roundRectPath({ x: body.x + body.w + bh * 0.02, y: by + bh * 0.3, w: bh * 0.12, h: bh * 0.4 }, bh * 0.04));
  // Bolt.
  const cx = body.x + body.w / 2;
  const cy = by + bh / 2;
  const u = bh * 0.32;
  ctx.beginPath();
  ctx.moveTo(cx + u * 0.15, cy - u);
  ctx.lineTo(cx - u * 0.45, cy + u * 0.12);
  ctx.lineTo(cx - u * 0.02, cy + u * 0.12);
  ctx.lineTo(cx - u * 0.2, cy + u);
  ctx.lineTo(cx + u * 0.45, cy - u * 0.15);
  ctx.lineTo(cx + u * 0.02, cy - u * 0.15);
  ctx.closePath();
  ctx.fillStyle = palette.dark ? palette.bg : "#FFFBF2";
  ctx.fill();
  ctx.lineWidth = Math.max(1, bh * 0.04);
  ctx.stroke();
  ctx.restore();
}

/** One unlocked rest sticker, slapped on the stub's corner. */
function restSticker(rc: RenderContext, calm: Rect) {
  if (!rc.options.show.stickers) return null;
  const ids = rc.year.stickers.map((st) => st.id);
  const id = ["touched-grass", "calm-mind", "perfect-week"].find((x) => ids.includes(x));
  if (!id) return null;
  const size = pick(rc, { tall: 190, square: 150, wide: 170 }) * rc.s;
  const b = stickerBounds(id, size, rc.fonts);
  return { id, size, x: calm.x + calm.w - b.w * 0.42, y: calm.y - b.h * 0.18, w: b.w, h: b.h };
}

export const clearSkies: CardDef = {
  id: "clear-skies",
  title: "Clear Skies",
  idea: "Your days off as good weather: clear-sky days, the longest calm, Mote asleep in a hammock.",
  scope: "year",
  duration: 5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Clear-sky days" },
    { id: "scene", label: "Hammock" },
    { id: "calm", label: "Longest calm" },
    { id: "sticker", label: "Sticker" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    sky(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 09 · Rest", start: T.header }));
    element(rc, "scene", "Hammock", lo.scene, (r) => drawScene(rc, r));
    element(rc, "title", "Clear-sky days", lo.title, (r) => drawTitle(rc, r));
    element(rc, "calm", "Longest calm", lo.calm, (r) => drawCalm(rc, r));
    const st = restSticker(rc, lo.calm);
    if (st) {
      element(rc, "sticker", "Sticker", { x: st.x - st.w / 2, y: st.y - st.h / 2, w: st.w, h: st.h }, () =>
        safeSticker(rc, st.id, { x: st.x, y: st.y, size: st.size, rotation: 0.1, t: rc.t - T.sticker }),
      );
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate IX · ${rc.year.activeDays} days of weather`, start: T.footer }));
  },
};
