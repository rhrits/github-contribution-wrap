/**
 * GREAT YEAR — "The Great Storm Year". The best year on record as an enormous numeral etched on a
 * kiln window with real fire roaring behind the glass, that year's calendar small beneath it and
 * the single biggest storm (busiest day ever) logged underneath.
 * Copy: "{bestYear}: {bestTotal}. The legendary season."
 */
import { drawEmbers, drawFire } from "@/engine/art/fire";
import { drawMascot, mascotBounds } from "@/engine/art/mascots";
import type { YearStats } from "@/lib/wrap/types";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  badge,
  cardLayout,
  cascadeText,
  clamp,
  countUp,
  drawText,
  easeOutExpo,
  element,
  fit,
  fitBlock,
  footer,
  formatInt,
  glassPane,
  halftone,
  heatmapGrid,
  inset,
  mix,
  monoLabel,
  paperBackground,
  pick,
  riso,
  span,
  speechBubble,
  splitH,
  splitV,
  weatherIcon,
  withRise,
  type TextStyle,
} from "../core";
import { CLIMATE_ISSUE, longDate } from "./lifetime";

const T = { header: 0.05, kicker: 0.15, kiln: 0.2, ignite: 0.45, year: 0.6, badge: 1.75, copy: 0.95, heatmap: 1.1, storm: 1.4, mascot: 1.5, bubble: 2.1, footer: 0.4 };

type Season = { year: YearStats; total: number; legendary: boolean };

function seasonOf(rc: RenderContext): Season {
  const best = rc.data.allTime.bestYear;
  const year = (best && rc.data.years.find((y) => y.year === best.year)) || rc.data.years[0] || rc.year;
  return { year, total: best?.total ?? 0, legendary: !!best };
}

type Layout = {
  header: Rect;
  footer: Rect;
  kiln: Rect;
  copy: Rect;
  heatmap: Rect;
  storm: Rect;
  mascot: { x: number; y: number; size: number; bubble: boolean } | null;
};

function layout(rc: RenderContext): Layout {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  let kilnArea: Rect;
  let copy: Rect;
  let heatmap: Rect;
  let storm: Rect;
  if (rc.aspect === "tall") {
    [kilnArea, copy, heatmap, storm] = splitV(body, [0.56, { px: clamp(body.h * 0.15, 150 * s, 230 * s) }, 0.13, { px: 70 * s }], L.gap);
  } else if (rc.aspect === "square") {
    const [top, bottom] = splitV(body, [0.64, 0.36], L.gap);
    let right: Rect;
    [kilnArea, right] = splitH(top, [0.5, 0.5], L.gap * 1.4);
    [copy, storm] = splitV(right, [0.72, 0.28], L.gap * 0.5);
    heatmap = bottom;
  } else {
    let right: Rect;
    [kilnArea, right] = splitH(body, [0.42, 0.58], L.gap * 2);
    [copy, heatmap, storm] = splitV(right, [0.42, 0.4, 0.18], L.gap * 0.8);
  }
  // Tall: the kiln steps left so Ember and the bubble get the space beside it.
  const kiln = fit(kilnArea, pick(rc, { tall: 0.8, square: 0.78, wide: 0.82 }), rc.aspect === "tall" ? 0.12 : 0.5, 0.5);
  let mascot: Layout["mascot"] = null;
  if (rc.options.show.mascot) {
    if (rc.aspect === "tall") {
      const size = 140 * s;
      const b = mascotBounds("ember", size);
      mascot = { x: Math.min(kiln.x + kiln.w + b.w * 0.45, L.content.x + L.content.w - b.w * 0.5), y: kiln.y + kiln.h, size, bubble: true };
    } else {
      // In front of the kiln's lower-left pane, below the etched year.
      const size = pick(rc, { tall: 84, square: 84, wide: 92 }) * s;
      const b = mascotBounds("ember", size);
      mascot = { x: kiln.x + kiln.w * 0.07 + b.w * 0.5, y: kiln.y + kiln.h - Math.max(28 * s, kiln.h * 0.08) * 0.4, size, bubble: false };
    }
  }
  return { header: L.header, footer: L.footer, kiln, copy, heatmap, storm, mascot };
}

/** Arched kiln-window outline. */
function archPath(r: Rect) {
  const ra = Math.min(r.w / 2, r.h * 0.45);
  const p = new Path2D();
  p.moveTo(r.x, r.y + r.h);
  p.lineTo(r.x, r.y + ra);
  p.arc(r.x + r.w / 2, r.y + ra, r.w / 2, Math.PI, 0);
  p.lineTo(r.x + r.w, r.y + r.h);
  p.closePath();
  return p;
}

function drawKiln(rc: RenderContext, box: Rect, season: Season, sillShift = 0) {
  const { ctx, s, palette, t } = rc;
  const W = box.w;
  const frame = W * 0.07;
  const sillH = Math.max(28 * s, box.h * 0.08);
  const win = { x: box.x + frame, y: box.y + frame, w: W - frame * 2, h: box.h - frame - sillH };
  const winPath = archPath(win);
  const outer = archPath({ x: box.x, y: box.y, w: W, h: box.h - sillH * 0.5 });
  const iron = palette.dark ? mix(palette.ink, palette.bg, 0.7) : palette.ink;

  // Brick-and-iron surround, two inks.
  riso(rc, [iron, alpha(palette.accents[0], 0.5)], (ink, i) => {
    ctx.fillStyle = ink;
    if (i === 0) ctx.fill(outer);
    else {
      ctx.lineWidth = 3 * s;
      ctx.strokeStyle = ink;
      ctx.stroke(outer);
    }
  });
  halftone(rc, box, (u, v) => 0.55 + 0.4 * v, { clip: outer, color: alpha(palette.accents[0], palette.dark ? 0.35 : 0.3), cell: 7 });

  // Interior: soot, then fire, then embers.
  const heat = season.legendary ? clamp(0.45 + season.total / 9000, 0.45, 1) : 0.18;
  const ignite = easeOutExpo(span(t, T.ignite, 1.3));
  ctx.save();
  ctx.clip(winPath);
  const g = ctx.createRadialGradient(win.x + win.w / 2, win.y + win.h, 0, win.x + win.w / 2, win.y + win.h * 0.6, win.h);
  g.addColorStop(0, mix(palette.fire[3], "#1A1020", 0.3 + 0.55 * (1 - ignite)));
  g.addColorStop(1, "#120C18");
  ctx.fillStyle = g;
  ctx.fillRect(win.x, win.y, win.w, win.h);
  if (ignite > 0) {
    drawFire(ctx, { x: win.x + win.w / 2, y: win.y + win.h * 1.02, width: win.w * (season.legendary ? 0.62 : 0.32), intensity: ignite * heat, t, seed: rc.seed, palette, quality: rc.quality });
    drawEmbers(ctx, win, { t, seed: rc.seed + 1, density: ignite * (0.3 + heat), palette, quality: rc.quality });
  }
  ctx.restore();
  glassPane(rc, win, { radius: win.w / 2 / s, strength: 0.7 });

  // Window mullions.
  ctx.save();
  ctx.clip(winPath);
  ctx.fillStyle = alpha(iron, 0.85);
  ctx.fillRect(win.x + win.w / 2 - 2.5 * s, win.y, 5 * s, win.h);
  ctx.fillRect(win.x, win.y + win.h * 0.52, win.w, 5 * s);
  ctx.restore();
  ctx.save();
  ctx.lineWidth = Math.max(2, 4 * s);
  ctx.strokeStyle = iron;
  ctx.stroke(winPath);
  ctx.restore();

  // The year, etched across the glass in two plates.
  const year = String(season.year.year);
  const st: TextStyle = { family: "display", size: (win.w * 0.4) / s, align: "center", maxWidth: win.w * 0.92 };
  const yc = palette.dark ? palette.ink : "#FFF6E2";
  const base = win.y + win.h * 0.66;
  cascadeText(rc, year, win.x + win.w / 2 + 5 * s, base + 5 * s, { ...st, color: alpha(palette.accents[0], 0.9) }, T.year + 0.1);
  cascadeText(rc, year, win.x + win.w / 2, base, { ...st, color: yc }, T.year);

  // Sill plate.
  const sill = { x: box.x - W * 0.04, y: box.y + box.h - sillH, w: W * 1.08, h: sillH };
  ctx.fillStyle = iron;
  ctx.fillRect(sill.x, sill.y, sill.w, sill.h);
  monoLabel(rc, season.legendary ? "Kiln log · hottest season" : "Kiln log · pilot light", sill.x + sill.w * (0.5 + sillShift / 2), sill.y + sill.h / 2, {
    size: clamp((sillH * 0.36) / s, 10, 18),
    align: "center",
    baseline: "middle",
    color: palette.dark ? palette.ink : palette.bg,
    weight: 600,
    tracking: 0.14,
    maxWidth: sill.w * (0.9 - sillShift),
  });
  if (season.legendary && rc.options.show.stickers) {
    badge(rc, box.x + W * 0.82, box.y + box.h * 0.18, "Legendary", { size: clamp((W * 0.075) / s, 20, 36), rotation: 0.12, start: T.badge, fill: palette.accents[3] });
  }
}

function drawCopy(rc: RenderContext, r: Rect, season: Season) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 18, wide: 20 });
  withRise(rc, T.kicker, 0, () => monoLabel(rc, season.legendary ? "The great storm year" : "The great storm year · pending", r.x, r.y + ks * s, { size: ks, weight: 600, color: palette.accentText, maxWidth: r.w }));
  const top = r.y + ks * s * 1.9;
  const finalHead = `${season.year.year}: ${formatInt(season.total)}.`;
  const head = `${season.year.year}: ${countUp(rc, season.total, T.copy, formatInt, 1.3)}.`;
  const tail = season.legendary ? "The legendary season." : "The legendary season is still ahead.";
  const hs: TextStyle = { family: "display", size: pick(rc, { tall: 104, square: 70, wide: 96 }), minSize: 28, color: palette.ink };
  const avail = r.y + r.h - top;
  const hb = fitBlock(rc, finalHead, hs, r.w, avail * 0.58, 1);
  const hy = top + hb.size * s * 0.84;
  withRise(rc, T.copy, 0, () => drawText(rc, head, r.x, hy, { ...hs, size: hb.size }));
  const ts: TextStyle = { family: "body", size: pick(rc, { tall: 46, square: 32, wide: 42 }), minSize: 16, weight: 500, lineHeight: 1.12, color: palette.ink };
  const tb = fitBlock(rc, tail, ts, r.w, Math.max(ts.size * s, r.y + r.h - hy - hb.size * s * 0.25), 2);
  tb.lines.forEach((line, i) => withRise(rc, T.copy + 0.2, i, () => drawText(rc, line, r.x, hy + hb.size * s * 0.25 + tb.size * s * 0.95 + i * tb.lineHeight, { ...ts, size: tb.size })));
}

function drawStorm(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const day = rc.data.allTime.busiestDay;
  withRise(rc, T.storm, 0, () => {
    const icon = Math.min(r.h * 0.9, 64 * s);
    weatherIcon(ctx, day ? "bolt" : "sun", r.x + icon / 2, r.y + r.h / 2, icon, palette);
    const x = r.x + icon + 16 * s;
    const ls = clamp((r.h * 0.22) / s, 11, 18);
    monoLabel(rc, day ? "Biggest single storm ever" : "Biggest single storm", x, r.y + r.h * 0.38, { size: ls, weight: 600, maxWidth: r.x + r.w - x });
    const text = day ? `${longDate(day.date)} · ${formatInt(day.count)} in one day` : "None yet. Clear skies.";
    drawText(rc, text, x, r.y + r.h * 0.38 + ls * s * 0.6 + clamp((r.h * 0.4) / s, 16, 34) * s, {
      family: "hand",
      size: clamp((r.h * 0.4) / s, 16, 34),
      weight: 600,
      color: palette.accentText,
      maxWidth: r.x + r.w - x,
      minSize: 12,
    });
  });
}

export const greatYear: CardDef = {
  id: "great-year",
  title: "The Great Storm Year",
  idea: "Your best year ever, burning behind glass, and the biggest single storm on record.",
  scope: "alltime",
  duration: 5.5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "kiln", label: "Kiln window" },
    { id: "copy", label: "Best year" },
    { id: "heatmap", label: "Year calendar" },
    { id: "storm", label: "Biggest storm" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    const season = seasonOf(rc);
    const { s } = rc;
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { issue: CLIMATE_ISSUE, right: "No. 03 · Great year", start: T.header }));
    // Ember stands on the sill's left end on square / wide; the plate's lettering moves aside.
    const sillShift = lo.mascot && !lo.mascot.bubble ? 0.3 : 0;
    element(rc, "kiln", "Kiln window", lo.kiln, (r) => withRise(rc, T.kiln, 0, () => drawKiln(rc, r, season, sillShift)));
    element(rc, "copy", "Best year", lo.copy, (r) => drawCopy(rc, r, season));
    element(rc, "heatmap", "Year calendar", lo.heatmap, (r) => {
      const busiest = rc.data.allTime.busiestDay;
      heatmapGrid(rc, season.year, inset(r, { y: 4 * s }), {
        appear: appear(rc, T.heatmap, 1.2),
        orientation: "horizontal",
        markBusiest: !!busiest && busiest.date.startsWith(String(season.year.year)),
      });
    });
    element(rc, "storm", "Biggest storm", lo.storm, (r) => drawStorm(rc, r));
    if (lo.mascot) {
      const m = lo.mascot;
      const b = mascotBounds("ember", m.size);
      element(rc, "mascot", "Mascot", { x: m.x - b.w / 2, y: m.y - b.h, w: b.w, h: b.h }, () => {
        drawMascot(rc.ctx, "ember", { x: m.x, y: m.y, size: m.size, pose: season.legendary ? "cheer" : "sleepy", t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot });
        if (!m.bubble) return;
        speechBubble(rc, season.legendary ? "Hottest one yet!" : "Just a pilot light.", m.x + b.w * 0.1, m.y - b.h * 0.95, {
          dir: "right",
          size: pick(rc, { tall: 24, square: 20, wide: 22 }),
          maxWidth: 240 * s,
          start: T.bubble,
        });
      });
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate III · Season of ${season.year.year}`, start: T.footer }));
  },
};
