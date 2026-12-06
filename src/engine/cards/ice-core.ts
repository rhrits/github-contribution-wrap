/**
 * ICE CORE — every year on record as one stratum of a core drilled out of Commit Isle, its
 * thickness the year's total. The core rises out of the borehole while the strata settle in,
 * oldest ice at the bottom; the thickest layer glows like a seam of embers. Copy: "{years} layers deep."
 */
import { drawEmbers, fireColor } from "@/engine/art/fire";
import { drawMascot, mascotBounds } from "@/engine/art/mascots";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  breath,
  cardLayout,
  cascadeText,
  clamp,
  drawText,
  easeOutExpo,
  element,
  fitBlock,
  footer,
  formatInt,
  halftone,
  handNote,
  hash2,
  mix,
  monoLabel,
  paperBackground,
  pick,
  riso,
  span,
  speechBubble,
  splitH,
  splitV,
  withRise,
  yearLayers,
  type TextStyle,
} from "../core";
import { CLIMATE_ISSUE, yearSpan } from "./lifetime";

const T = { header: 0.05, kicker: 0.15, title: 0.25, sub: 0.75, core: 0.3, layers: 0.45, glow: 1.7, note: 1.9, mascot: 1.2, bubble: 2.0, footer: 0.4 };

type Layout = {
  header: Rect;
  footer: Rect;
  title: Rect;
  core: Rect;
  /** Where the hand note about the thickest layer may sit. */
  note: Rect;
  noteAlign: "left" | "right";
  groundY: number;
  mascot: { x: number; y: number; size: number; dir: "left" | "right" } | null;
};

function layout(rc: RenderContext): Layout {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const groundH = pick(rc, { tall: 90, square: 70, wide: 74 }) * s;
  let title: Rect;
  let area: Rect;
  let note: Rect;
  let core: Rect;
  if (rc.aspect === "tall") {
    [title, area] = splitV(body, [{ px: clamp(body.h * 0.2, 200 * s, 300 * s) }, 1], L.gap);
    [note, core] = splitH(area, [0.36, 0.64], L.gap);
  } else {
    let left: Rect;
    [left, core] = splitH(body, rc.aspect === "wide" ? [0.54, 0.46] : [0.46, 0.54], L.gap * 1.5);
    [title, note] = splitV(left, [0.5, 0.5], L.gap);
  }
  const groundY = core.y + core.h - groundH;
  const coreRect = { x: core.x, y: core.y, w: core.w, h: groundY - core.y + 14 * s };
  let mascot: Layout["mascot"] = null;
  if (rc.options.show.mascot) {
    const size = pick(rc, { tall: 130, square: 100, wide: 104 }) * s;
    const b = mascotBounds("pip", size);
    mascot = rc.aspect === "tall"
      ? { x: note.x + b.w * 0.6, y: groundY + 6 * s, size, dir: "right" }
      : { x: note.x + note.w - b.w * 0.55, y: groundY + 6 * s, size, dir: "left" };
  }
  return { header: L.header, footer: L.footer, title, core: coreRect, note, noteAlign: rc.aspect === "tall" ? "left" : "left", groundY, mascot };
}

/** Island cross-section the core is drilled from: turf line, hatched rock, the borehole lip. */
function drawGround(rc: RenderContext, x0: number, x1: number, y: number, h: number, hole: { x: number; w: number }) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, 0.05, 0.9);
  const surf = (x: number) => y + Math.sin(x / (90 * s) + rc.seed) * 5 * s + (hash2(Math.round(x / (40 * s)), rc.seed) - 0.5) * 3 * s;
  const path = new Path2D();
  path.moveTo(x0, y + h);
  for (let x = x0; x <= x1 + 1; x += 12 * s) path.lineTo(x, surf(x));
  path.lineTo(x1, y + h);
  path.closePath();
  ctx.save();
  ctx.globalAlpha *= k;
  const soil = palette.dark ? [mix(palette.bgShade, palette.accents[0], 0.1), alpha(palette.accents[3], 0.05)] : [mix(palette.bgShade, palette.ink, 0.12), alpha(palette.accents[3], 0.25)];
  riso(rc, soil, (ink) => {
    ctx.fillStyle = ink;
    ctx.fill(path);
  });
  halftone(rc, { x: x0, y, w: x1 - x0, h }, (u, v) => 0.3 + v * 0.5, { clip: path, color: alpha(palette.ink, palette.dark ? 0.3 : 0.22), cell: 8 });
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, 3 * s);
  ctx.beginPath();
  for (let x = x0; x <= x1 + 1; x += 12 * s) {
    if (x === x0) ctx.moveTo(x, surf(x));
    else ctx.lineTo(x, surf(x));
  }
  ctx.stroke();
  // Borehole: a dark ellipse the core stands in.
  ctx.fillStyle = mix(palette.ink, palette.bg, palette.dark ? 0.55 : 0.1);
  ctx.beginPath();
  ctx.ellipse(hole.x + hole.w / 2, y + 2 * s, hole.w * 0.62, Math.min(16 * s, hole.w * 0.12), 0, 0, Math.PI * 2);
  ctx.fill();
  // Grass tufts on the turf.
  ctx.strokeStyle = palette.accents[3];
  ctx.lineWidth = Math.max(1, 2.2 * s);
  for (let i = 0; i < 14; i += 1) {
    const gx = x0 + hash2(i, rc.seed + 9) * (x1 - x0);
    if (Math.abs(gx - (hole.x + hole.w / 2)) < hole.w * 0.8) continue;
    const gy = surf(gx);
    ctx.beginPath();
    ctx.moveTo(gx - 5 * s, gy - 8 * s);
    ctx.lineTo(gx, gy);
    ctx.lineTo(gx + 4 * s, gy - 10 * s);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTitle(rc: RenderContext, r: Rect, layers: number) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 19, wide: 20 });
  withRise(rc, T.kicker, 0, () => monoLabel(rc, `Ice core sample · drilled ${yearSpan(rc)}`, r.x, r.y + ks * s, { size: ks, weight: 600, color: palette.accentText, maxWidth: r.w }));
  const text = `${layers} layer${layers === 1 ? "" : "s"} deep.`;
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 150, square: 112, wide: 120 }), minSize: 40, lineHeight: 0.98, color: palette.ink };
  const subSize = pick(rc, { tall: 30, square: 24, wide: 26 });
  const top = r.y + ks * s * 2;
  const block = fitBlock(rc, text, st, r.w, r.y + r.h - top - subSize * s * 2, 2);
  block.lines.forEach((line, i) => cascadeText(rc, line, r.x - block.size * s * 0.02, top + block.size * s * 0.82 + i * block.lineHeight, { ...st, size: block.size }, T.title + i * 0.2));
  const a = rc.data.allTime;
  const sub = a.total ? `${formatInt(a.total)} contributions, packed into ice.` : "Clear ice, every single year.";
  withRise(rc, T.sub, 0, () =>
    drawText(rc, sub, r.x, top + block.height + subSize * s * 1.35, { family: "body", size: subSize, weight: 500, color: palette.inkSoft, maxWidth: r.w, minSize: 14 }),
  );
}

export const iceCore: CardDef = {
  id: "ice-core",
  title: "The Ice Core",
  idea: "Every year since you joined as a layer of ice, thick where it rained hardest.",
  scope: "alltime",
  duration: 6.5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Layers deep" },
    { id: "core", label: "Ice core" },
    { id: "note", label: "Thickest layer note" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    const { ctx, s, palette } = rc;
    const a = rc.data.allTime;
    const perYear = a.perYear.length ? a.perYear : rc.data.years.map((y) => ({ year: y.year, total: y.total, activeDays: y.activeDays })).reverse();
    const hot = a.bestYear?.year ?? null;
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { issue: CLIMATE_ISSUE, right: "No. 02 · Ice core", start: T.header }));
    element(rc, "title", "Layers deep", lo.title, (r) => drawTitle(rc, r, perYear.length));

    const coreW = pick(rc, { tall: 0.5, square: 0.44, wide: 0.36 });
    const labelsOn = true;
    // Where the strata will settle (measured with everything clipped away, nothing drawn).
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 0, 0);
    ctx.clip();
    const dry = yearLayers(rc, perYear, lo.core, { appear: 1, highlightYear: hot, coreWidth: coreW, labels: labelsOn });
    ctx.restore();
    const band = dry.bands.find((b) => b.year === hot) ?? null;
    const hole = { x: dry.core.x, w: dry.core.w };
    const groundH = rc.h - lo.groundY;

    element(rc, "core", "Ice core", lo.core, (r) => {
      const rising = 1 - easeOutExpo(span(rc.t, T.core, 1.5));
      const lift = rising * r.h * 0.55;
      const glow = appear(rc, T.glow, 0.9);
      // The thickest layer's seam of embers, behind the ice.
      if (band && glow > 0) {
        const cy = (band.y0 + band.y1) / 2 + lift;
        const cx = dry.core.x + dry.core.w / 2;
        const rad = Math.min(dry.core.w * 1.05, (band.y1 - band.y0) * 2 + dry.core.w * 0.5) * (1 + 0.05 * breath(rc, 0.3));
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, fireColor(palette, 0.3, (palette.dark ? 0.75 : 0.55) * glow));
        g.addColorStop(0.5, fireColor(palette, 0.5, (palette.dark ? 0.3 : 0.2) * glow));
        g.addColorStop(1, fireColor(palette, 0.7, 0));
        ctx.save();
        ctx.fillStyle = g;
        ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
        drawEmbers(ctx, { x: cx - rad, y: band.y0 - rad * 0.9 + lift, w: rad * 2, h: rad * 1.4 }, { t: rc.t, seed: rc.seed, density: 0.9 * glow, palette, quality: rc.quality });
        ctx.restore();
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x - r.w, r.y - r.h, r.w * 3, lo.groundY - r.y + r.h + 4 * s);
      ctx.clip();
      ctx.translate(0, lift);
      yearLayers(rc, perYear, r, { appear: appear(rc, T.layers, 1.9), highlightYear: hot, coreWidth: coreW, labels: labelsOn });
      if (band && glow > 0) {
        // Inner heat: the hot band glows from within.
        ctx.save();
        ctx.globalCompositeOperation = palette.dark ? "lighter" : "screen";
        const g2 = ctx.createLinearGradient(0, band.y0, 0, band.y1);
        const hi = fireColor(palette, 0.15, 0.55 * glow * (0.8 + 0.2 * breath(rc, 0.6)));
        g2.addColorStop(0, fireColor(palette, 0.3, 0));
        g2.addColorStop(0.5, hi);
        g2.addColorStop(1, fireColor(palette, 0.3, 0));
        ctx.fillStyle = g2;
        ctx.fillRect(dry.core.x + 3 * s, band.y0, dry.core.w - 6 * s, band.y1 - band.y0);
        ctx.restore();
      }
      ctx.restore();
    });
    drawGround(rc, -10 * s, rc.w + 10 * s, lo.groundY, groundH, hole);

    element(rc, "note", "Thickest layer note", lo.note, (r) => {
      const size = pick(rc, { tall: 32, square: 26, wide: 28 });
      if (band && a.bestYear) {
        const text = `${a.bestYear.year}: the thickest ice. ${formatInt(a.bestYear.total)} drops.`;
        const tx = r.x;
        const ty = clamp((band.y0 + band.y1) / 2 - size * s * 1.6, r.y + size * s, r.y + r.h - size * s * 2.4);
        const arrow = { x: dry.core.x - 10 * s, y: (band.y0 + band.y1) / 2 };
        const room = Math.max(120 * s, Math.min(r.w, dry.core.x - r.x - 30 * s));
        if (rc.aspect === "tall") handNote(rc, text, tx, ty, { size, maxWidth: room, color: palette.accentText, start: T.note, arrow: { ...arrow, bend: -0.25 } });
        else {
          // Beside the core: the note sits in the left column and points across to the layer.
          handNote(rc, text, tx, r.y + size * s * 1.4, { size, maxWidth: r.w * 0.9, color: palette.accentText, start: T.note, arrow: { ...arrow, bend: 0.2 } });
        }
      } else {
        handNote(rc, "Clear ice all the way down.", r.x, r.y + size * s * 1.4, { size, maxWidth: r.w * 0.92, color: palette.accentText, start: T.note });
      }
    });

    if (lo.mascot) {
      const m = lo.mascot;
      const b = mascotBounds("pip", m.size);
      element(rc, "mascot", "Mascot", { x: m.x - b.w / 2, y: m.y - b.h, w: b.w, h: b.h }, () => {
        drawMascot(ctx, "pip", { x: m.x, y: m.y, size: m.size, pose: a.total ? "cool" : "sleepy", t: rc.t, seed: rc.seed, palette, enterAt: T.mascot });
        speechBubble(rc, a.total ? "Brr. Worth it." : "So peaceful.", m.x + (m.dir === "left" ? -b.w * 0.15 : b.w * 0.15), m.y - b.h * 0.9, {
          dir: m.dir,
          size: pick(rc, { tall: 24, square: 21, wide: 22 }),
          maxWidth: 260 * s,
          start: T.bubble,
        });
      });
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate II · ${perYear.length} strata`, start: T.footer }));
  },
};
