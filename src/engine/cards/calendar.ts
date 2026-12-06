/**
 * CALENDAR — "The Year Map". The classic contribution graph as the island's survey map: revealed
 * week by week, the big storm circled with a handwritten note, the longest heatwave underlined.
 * Tall/square: the flat map is the hero with a small extruded "seen from the volcano" model.
 * Wide/og: the extruded model on a perspective floor is the hero and the flat map sits beside it.
 */
import { drawIsoHeatmap, drawPerspectiveFloor } from "@/engine/art/floor";
import { formatDay } from "@/lib/wrap/stats";
import type { ContributionDay, YearStats } from "@/lib/wrap/types";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  cardLayout,
  clamp,
  drawText,
  element,
  fitBlock,
  footer,
  formatInt,
  handNote,
  hash2,
  heatmapGrid,
  inset,
  mix,
  monoLabel,
  paperBackground,
  pick,
  riso,
  roundRectPath,
  splitH,
  splitV,
  withRise,
  type HeatmapLayout,
  type TextStyle,
} from "../core";

const T = { header: 0.05, title: 0.15, grid: 0.3, iso: 0.55, legend: 1.1, notes: 1.7, streak: 2.0, footer: 0.4 };
const GRID_SWEEP = 1.8;

type Lo = {
  header: Rect;
  footer: Rect;
  title: Rect;
  /** Grid + its annotations (one movable element). */
  map: Rect;
  /** Tall: the two folds (Jan–Jun, Jul–Dec). Otherwise one full-year grid. */
  grids: Rect[];
  notes: Rect;
  island: Rect | null;
  legend: Rect;
};

const isOg = (rc: RenderContext) => rc.format.id === "og" || rc.w / rc.h > 1.85;
/** Heatmap label size for a pitch (mirrors heatmapGrid's own rule). */
const labelFor = (rc: RenderContext, pitch: number) => clamp(pitch * 0.85, 9 * rc.s, 16 * rc.s);
const FOLD = 27;

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const g = L.gap;
  if (rc.aspect === "tall") {
    const story = rc.h / rc.w > 1.6;
    const parts = story ? [{ px: 150 * s }, 1, { px: body.h * 0.2 }] : [{ px: 120 * s }, 1];
    const [title, rest, islandBand] = splitV(body, parts, g);
    // The year is folded in two vertical halves so each cell is ~2× the size of a 53-row strip.
    let p = Math.min((rest.h - 32 * s) / FOLD, (rest.w * 0.68 - 2 * 44 * s) / 14);
    const lab = labelFor(rc, p);
    p = Math.min((rest.h - lab * 1.9) / FOLD, (rest.w * 0.68 - 2 * lab * 2.6) / 14);
    const halfW = lab * 2.6 + 7 * p;
    const halfH = lab * 1.9 + FOLD * p;
    const [g1, notes, g2] = splitH({ ...rest, h: halfH }, [{ px: halfW }, 1, { px: halfW }], g * 0.9);
    const notesCol = { ...notes, h: rest.h };
    const [noteArea, legend] = splitV(notesCol, [1, { px: 110 * s }], g * 0.5);
    return { header: L.header, footer: L.footer, title, map: { x: rest.x, y: rest.y, w: rest.w, h: halfH }, grids: [g1, g2], notes: noteArea, island: islandBand ?? null, legend };
  }
  if (rc.aspect === "square") {
    const [title, gridRow, notes, island] = splitV(body, [{ px: 104 * s }, { px: 170 * s }, { px: 96 * s }, 1], g * 0.8);
    // The model runs from upper left to lower right, leaving its upper right free for the legend.
    const legend = { x: island.x + island.w * 0.56, y: island.y + 4 * s, w: island.w * 0.44, h: 64 * s };
    return { header: L.header, footer: L.footer, title, map: { x: gridRow.x, y: gridRow.y, w: gridRow.w, h: notes.y + notes.h - gridRow.y }, grids: [gridRow], notes, island, legend };
  }
  const og = isOg(rc);
  const [island, right] = splitH(body, [0.58, 0.42], g * 1.4);
  if (og) {
    const [title, grid, legend, notes] = splitV(right, [{ px: 120 * s }, { px: right.w * 0.2 }, { px: 60 * s }, 1], g * 0.5);
    return { header: L.header, footer: L.footer, title, map: { x: grid.x, y: grid.y, w: grid.w, h: notes.y + notes.h - grid.y }, grids: [grid], notes, island, legend };
  }
  // Landscape: the flat map folded into two stacked half-years beside the 3D hero.
  let p = Math.min((right.w - 50 * s) / FOLD, 21 * s);
  const lab = labelFor(rc, p);
  p = Math.min((right.w - lab * 3.2) / FOLD, 21 * s);
  const foldH = lab * 1.9 + 7 * p;
  const foldW = lab * 3.2 + FOLD * p;
  const [title, f1, f2, legend, notes] = splitV(right, [{ px: 128 * s }, { px: foldH }, { px: foldH }, { px: 66 * s }, 1], g * 0.6);
  const grids = [f1, f2].map((r) => ({ ...r, w: foldW }));
  return { header: L.header, footer: L.footer, title, map: { x: f1.x, y: f1.y, w: right.w, h: notes.y + notes.h - f1.y }, grids, notes, island, legend };
}

/** One fold of the year as a YearStats heatmapGrid can draw (weeks + the days inside them). */
function foldOf(y: YearStats, half: 0 | 1): YearStats {
  const weeks = half === 0 ? y.weeks.slice(0, FOLD) : y.weeks.slice(FOLD);
  const days = weeks.flat().filter((d): d is ContributionDay => !!d);
  return { ...y, weeks, days };
}

function drawTitle(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 20, wide: 20 });
  withRise(rc, T.title, 0, () => monoLabel(rc, `Survey of Commit Isle · ${rc.year.year}`, r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600, maxWidth: r.w }));
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 96, square: 72, wide: 84 }), minSize: 30, color: palette.ink, lineHeight: 1 };
  const top = r.y + ks * s * 1.9;
  const b = fitBlock(rc, "The Year Map", st, r.w, r.y + r.h - top, 1);
  withRise(rc, T.title, 1, () => drawText(rc, b.lines[0], r.x - b.size * s * 0.02, top + b.size * s * 0.82, { ...st, size: b.size }));
}

/** A loose hand-drawn stroke between two points (the streak underline). */
function scribble(rc: RenderContext, x1: number, y1: number, x2: number, y2: number, p: number) {
  if (p <= 0) return;
  const { ctx, s, palette } = rc;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const n = Math.max(6, Math.round(len / (10 * s)));
  riso(rc, [palette.accents[0], alpha(palette.accents[1], 0.5)], (ink, pass) => {
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.lineWidth = (pass ? 3 : 6) * s;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (let i = 0; i <= n * p; i += 1) {
      const u = i / n;
      const wob = (hash2(i, rc.seed + pass) - 0.5) * 3.5 * s;
      const x = x1 + (x2 - x1) * u + nx * wob;
      const y = y1 + (y2 - y1) * u + ny * wob;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  });
}

function noteSize(rc: RenderContext) {
  return isOg(rc) ? 30 : pick(rc, { tall: 32, square: 28, wide: 30 });
}

type MapGeo = { rectOf: (date: string) => Rect | null; layouts: HeatmapLayout[] };

/** Draw the grid(s). Tall draws two folds, each clipped to its own half of an over-long 53-week grid. */
function drawGrids(rc: RenderContext, lo: Lo, gridAppear: number): MapGeo {
  const { ctx, s } = rc;
  const y = rc.year;
  if (lo.grids.length === 1) {
    const hm = heatmapGrid(rc, y, lo.grids[0], { appear: gridAppear, orientation: "horizontal", markBusiest: true });
    return { rectOf: hm.rectOf, layouts: [hm] };
  }
  const vertical = rc.aspect === "tall";
  const layouts: HeatmapLayout[] = [];
  lo.grids.forEach((r, i) => {
    const half = foldOf(y, i as 0 | 1);
    // heatmapGrid always lays out 53 weeks; give it a rect 53/27 as long and keep only this fold.
    const along = vertical ? r.h : r.w;
    const lab = labelFor(rc, (along - 40 * s) / FOLD);
    const pad = lab * (vertical ? 1.9 : 3.2);
    const pitch = (along - pad) / FOLD;
    const long = pad + pitch * 53;
    const big = vertical ? { x: r.x, y: r.y, w: r.w, h: long } : { x: r.x, y: r.y, w: long, h: r.h };
    const keep = pad + pitch * half.weeks.length;
    const local = clamp(gridAppear * 2 - i);
    ctx.save();
    ctx.beginPath();
    if (vertical) ctx.rect(r.x - 40 * s, r.y - 40 * s, r.w + 80 * s, keep + 40 * s + 3 * s);
    else ctx.rect(r.x - 40 * s, r.y - 40 * s, keep + 40 * s + 3 * s, r.h + 80 * s);
    ctx.clip();
    layouts.push(heatmapGrid(rc, half, big, { appear: local, orientation: vertical ? "vertical" : "horizontal", markBusiest: true }));
    ctx.restore();
  });
  return { rectOf: (d) => layouts[0].rectOf(d) ?? layouts[1].rectOf(d), layouts };
}

/** The flat map, the circled storm and the underlined heatwave, with their notes. */
function drawMap(rc: RenderContext, lo: Lo) {
  const { s, palette } = rc;
  const y = rc.year;
  const tall = rc.aspect === "tall";
  const og = isOg(rc);
  const gridAppear = appear(rc, T.grid, GRID_SWEEP, (p) => p);
  const geo = drawGrids(rc, lo, gridAppear);
  const size = noteSize(rc);

  // Longest heatwave: underline along the weeks it spans (per fold when it crosses the fold).
  const st = y.longestStreak;
  let streakAnchor: { x: number; y: number } | null = null;
  if (st.length >= 2 && st.start && st.end) {
    const p = appear(rc, T.streak, 0.7);
    geo.layouts.forEach((hm, i) => {
      const dates = (geo.layouts.length > 1 ? foldOf(y, i as 0 | 1).days : y.days).map((d) => d.date).filter((d) => d >= st.start! && d <= st.end!);
      if (!dates.length) return;
      const a = hm.rectOf(dates[0]);
      const b = hm.rectOf(dates[dates.length - 1]);
      if (!a || !b) return;
      if (hm.vertical) {
        // Fold 1: underline on its right edge (towards the notes). Fold 2: on its left edge, past the labels.
        const x = i === 0 ? hm.grid.x + hm.grid.w + 12 * s : hm.grid.x - hm.gap - 10 * s;
        scribble(rc, x, a.y, x, b.y + b.h, p);
        if (!streakAnchor) streakAnchor = { x: i === 0 ? x + 6 * s : x - 6 * s, y: (a.y + b.y + b.h) / 2 };
      } else {
        const yy = hm.grid.y + hm.grid.h + 10 * s;
        scribble(rc, a.x, yy, b.x + b.w, yy, p);
        if (!streakAnchor) streakAnchor = { x: (a.x + b.x + b.w) / 2, y: yy + 6 * s };
      }
    });
  }
  const busy = y.busiestDay ? geo.rectOf(y.busiestDay.date) : null;
  const n = lo.notes;
  const color = palette.ink;
  const hot = palette.accentText;
  const stormText = y.busiestDay ? `Big storm: ${formatInt(y.busiestDay.count)} on ${formatDay(y.busiestDay.date)}` : "Clear skies all year. A calm map.";
  const streakText = st.length >= 2 ? `${st.length}-day heatwave` : null;
  const anchor = streakAnchor as { x: number; y: number } | null;

  if (tall) {
    // Notes live in the centre column, level with what they point at and apart from each other.
    const lineH = size * s * 1.25;
    const maxW = n.w - 16 * s;
    const cx = n.x + n.w / 2;
    let stormY = busy ? clamp(busy.y + busy.h / 2 - lineH * 0.5, n.y + lineH, n.y + n.h - lineH * 2.2) : n.y + n.h * 0.3;
    let streakY = anchor ? clamp(anchor.y, n.y + lineH, n.y + n.h - lineH * 2.2) : 0;
    if (anchor && Math.abs(streakY - stormY) < lineH * 3) {
      if (streakY >= stormY) streakY = stormY + lineH * 3;
      else streakY = stormY - lineH * 3;
      if (streakY > n.y + n.h - lineH * 2.2) {
        streakY = n.y + n.h - lineH * 2.2;
        stormY = streakY - lineH * 3;
      }
      if (streakY < n.y + lineH) {
        streakY = n.y + lineH;
        stormY = streakY + lineH * 3;
      }
    }
    const busyLeft = busy ? busy.x < cx : true;
    handNote(rc, stormText, cx, stormY, {
      size,
      color: busy ? hot : color,
      maxWidth: maxW,
      align: "center",
      start: T.notes,
      arrow: busy ? { x: busyLeft ? busy.x + busy.w + 10 * s : busy.x - 10 * s, y: busy.y + busy.h / 2, bend: busyLeft ? -0.2 : 0.2 } : undefined,
    });
    if (streakText && anchor) {
      handNote(rc, streakText, cx, streakY, { size, color, maxWidth: maxW, align: "center", start: T.streak + 0.3, rotation: 0.02, arrow: { x: anchor.x, y: anchor.y, bend: anchor.x < cx ? 0.2 : -0.2 } });
    }
    return;
  }
  if (rc.aspect === "square") {
    const ny = n.y + size * s * 1.5;
    handNote(rc, stormText, n.x + 6 * s, ny, { size, color: busy ? hot : color, maxWidth: n.w * 0.5, start: T.notes, arrow: busy ? { x: busy.x + busy.w / 2, y: busy.y + busy.h + 6 * s, bend: 0.25 } : undefined });
    if (streakText) handNote(rc, streakText, n.x + n.w, ny, { size, color, align: "right", maxWidth: n.w * 0.42, start: T.streak + 0.3, rotation: 0.02, arrow: anchor ? { x: anchor.x, y: anchor.y + 4 * s, bend: -0.25 } : undefined });
    return;
  }
  // Wide: notes stacked in their column.
  const lineH = size * s * 1.3;
  let ny = n.y + size * s * (og ? 1.0 : 1.4);
  const maxW = n.w - 10 * s;
  const box = handNote(rc, stormText, n.x + 6 * s, ny, { size, color: busy ? hot : color, maxWidth: maxW, start: T.notes });
  ny = box.y + box.h + lineH * (og ? 0.9 : 1.1);
  if (streakText && ny < n.y + n.h) {
    handNote(rc, streakText, n.x + 6 * s, ny, { size, color, maxWidth: maxW, start: T.streak + 0.3, rotation: 0.02 });
    ny += lineH * 1.6;
  }
  if (!og && ny + 20 * s < n.y + n.h) {
    withRise(rc, T.notes + 0.3, 0, () =>
      monoLabel(rc, `${formatInt(y.activeDays)} rainy days · ${formatInt(Math.max(0, y.elapsedDays - y.activeDays))} clear`, n.x + 6 * s, ny + 10 * s, { size: 18, maxWidth: n.w }),
    );
  }
}

function drawLegend(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const size = clamp((r.h * 0.24) / s, 12, 18);
  const sw = Math.min(r.h * 0.5, 40 * s);
  withRise(rc, T.legend, 0, () => {
    const cy = r.y + r.h * 0.42;
    const left = monoLabel(rc, "Clear", r.x, cy, { size, baseline: "middle", color: palette.inkSoft, weight: 600 });
    let x = left.x + left.width + 14 * s;
    palette.heat.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fill(roundRectPath({ x: x + i * (sw + 6 * s), y: cy - sw / 2, w: sw, h: sw }, sw * 0.18));
    });
    x += 5 * (sw + 6 * s) + 8 * s;
    monoLabel(rc, "Thunder", x, cy, { size, baseline: "middle", color: palette.inkSoft, weight: 600 });
    monoLabel(rc, "Contributions per day", r.x, cy + sw / 2 + size * s * 1.5, { size: size * 0.82, color: alpha(palette.inkSoft, 0.85) });
  });
}

/** Extruded model of the year. `hero` adds the perspective floor and the plate frame. */
function drawIsland(rc: RenderContext, r: Rect, hero: boolean) {
  const { ctx, s, palette, t } = rc;
  const k = appear(rc, T.iso - 0.2, 0.8);
  if (k <= 0) return;
  ctx.save();
  ctx.globalAlpha *= k;
  if (hero) {
    const frame = roundRectPath(r, 22 * s);
    ctx.save();
    ctx.clip(frame);
    const sky = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    sky.addColorStop(0, palette.dark ? mix(palette.bgShade, "#000000", 0.25) : mix(palette.bgShade, palette.bg, 0.2));
    sky.addColorStop(1, palette.bgShade);
    ctx.fillStyle = sky;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    drawPerspectiveFloor(ctx, r, { t, palette, horizon: 0.3, speed: 0.4 });
    drawIsoHeatmap(ctx, inset(r, { x: r.w * 0.04, top: r.h * 0.22, bottom: r.h * 0.06 }), rc.year.weeks, { t, palette, seed: rc.seed, appear: T.iso, fireOnPeak: rc.year.total > 0, quality: rc.quality });
    ctx.restore();
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(1.5, 3 * s);
    ctx.stroke(frame);
    const cap = isOg(rc) ? 13 : 16;
    monoLabel(rc, "Seen from the volcano", r.x + 22 * s, r.y + 22 * s + cap * s, { size: cap, weight: 600, color: palette.ink });
    monoLabel(rc, `Fig. 1 · ${rc.year.year}`, r.x + r.w - 22 * s, r.y + 22 * s + cap * s, { size: cap, align: "right", color: palette.inkSoft });
  } else {
    const cap = 15;
    monoLabel(rc, "Fig. 2 · Seen from the volcano", r.x, r.y + cap * s, { size: cap, weight: 600, color: palette.inkSoft, maxWidth: r.w });
    drawIsoHeatmap(ctx, inset(r, { top: cap * s * 1.6 }), rc.year.weeks, { t, palette, seed: rc.seed, appear: T.iso, fireOnPeak: rc.year.total > 0, quality: rc.quality });
  }
  ctx.restore();
}

export const calendar: CardDef = {
  id: "calendar",
  title: "The Year Map",
  idea: "Every day of the year on one map, with the big storm circled and the heatwave underlined.",
  scope: "year",
  duration: 6,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Title" },
    { id: "map", label: "Year map" },
    { id: "island", label: "3D model" },
    { id: "legend", label: "Legend" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 03 · Survey", start: T.header }));
    element(rc, "title", "Title", lo.title, (r) => drawTitle(rc, r));
    if (lo.island) {
      const isl = lo.island;
      element(rc, "island", "3D model", isl, (r) => drawIsland(rc, r, rc.aspect === "wide"));
    }
    element(rc, "map", "Year map", lo.map, () => drawMap(rc, lo));
    element(rc, "legend", "Legend", lo.legend, (r) => drawLegend(rc, r));
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate III · ${formatInt(rc.year.total)} contributions`, start: T.footer }));
  },
};

