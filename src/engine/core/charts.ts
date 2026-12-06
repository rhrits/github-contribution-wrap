import { clamp, easeOutBack, easeOutExpo } from "../ease";
import type { Palette } from "../palettes";
import { hash2, noise1 } from "../rng";
import type { Ctx2D, Rect, RenderContext } from "../types";
import type { ContributionDay, LanguageShare, MonthStat, WeekdayStat, YearStats } from "@/lib/wrap/types";
import { alpha, luma, mix, ramp } from "./color";
import { roundRectPath, risoShape, speckle } from "./materials";
import { drawText, formatInt, monoLabel } from "./text";

/**
 * Data marks. Every chart takes a rect (canvas px) and an `appear` progress 0..1 (compute it with
 * appear(rc, start, duration) from ./motion) so cards choreograph them. Zero data always draws a
 * calm, finished-looking chart (clear skies), never an empty box.
 */

const MONTH_INITIAL = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_INITIAL = ["S", "M", "T", "W", "T", "F", "S"];

/** Contribution level colour (0-4). */
export const heatColor = (palette: Palette, level: number) => palette.heat[Math.max(0, Math.min(4, Math.round(level)))];
/** Continuous heat ramp 0..1 (0 = clear, 1 = hottest). */
export const heatAt = (palette: Palette, v: number) => (v <= 0 ? palette.heat[0] : ramp(palette.heat.slice(1), clamp(v)));

/** Text colour that reads on a heat cell. */
const onHeatFor = (palette: Palette, fill: string) => (Math.abs(luma(fill) - luma(palette.ink)) > 0.38 ? palette.ink : palette.onHeat);

/** Add a slightly irregular riso square to `path`. */
function wobblyCell(path: Path2D, x: number, y: number, size: number, seed: number, wobble = 0.07) {
  const j = (k: number) => (hash2(seed, k) - 0.5) * 2 * wobble * size;
  const r = size * 0.16;
  const x0 = x + j(1);
  const y0 = y + j(2);
  const x1 = x + size + j(3);
  const y1 = y + j(4);
  const x2 = x + size + j(5);
  const y2 = y + size + j(6);
  const x3 = x + j(7);
  const y3 = y + size + j(8);
  path.moveTo(x0 + r, y0);
  path.lineTo(x1 - r, y1);
  path.quadraticCurveTo(x1, y1, x1, y1 + r);
  path.lineTo(x2, y2 - r);
  path.quadraticCurveTo(x2, y2, x2 - r, y2);
  path.lineTo(x3 + r, y3);
  path.quadraticCurveTo(x3, y3, x3, y3 - r);
  path.lineTo(x0, y0 + r);
  path.quadraticCurveTo(x0, y0, x0 + r, y0);
  path.closePath();
}

/* ------------------------------------------------------------------------------------------------
 * Calendar heatmap
 * ---------------------------------------------------------------------------------------------- */

export type HeatmapLayout = {
  cell: number;
  gap: number;
  /** Bounds of the cells (no labels). */
  grid: Rect;
  vertical: boolean;
  /** Cell rect for a date, or null when the date is not on the grid. */
  rectOf: (date: string) => Rect | null;
};

/**
 * Classic 53 × 7 contribution calendar. Horizontal (weeks → x) on wide/square rects, vertical
 * (weeks → y) on tall rects so the cells stay big on 9:16. Reveal sweeps week by week.
 */
export function heatmapGrid(
  rc: RenderContext,
  year: YearStats,
  r: Rect,
  o: {
    appear?: number;
    orientation?: "auto" | "horizontal" | "vertical";
    highlight?: { start: string | null; end: string | null } | null;
    markBusiest?: boolean;
    labels?: boolean;
    gap?: number;
  } = {},
): HeatmapLayout {
  const { ctx, s, palette } = rc;
  const appear = o.appear ?? 1;
  const vertical = o.orientation === "vertical" || (o.orientation !== "horizontal" && r.h > r.w * 1.15);
  const weeks: (ContributionDay | null)[][] = year.weeks.length ? year.weeks.map((w) => [...w]) : [];
  while (weeks.length < 53) weeks.push([null, null, null, null, null, null, null]);
  const lastReal = year.days.length ? year.days[year.days.length - 1].date : null;
  const firstWeekday = year.days.length ? new Date(`${year.days[0].date}T00:00:00Z`).getUTCDay() : 0;
  const cols = weeks.length;
  const labels = o.labels !== false;
  const pitchEst = Math.min((vertical ? r.h : r.w) / cols, (vertical ? r.w : r.h) / 7);
  const labelPx = clamp(pitchEst * 0.85, 9 * s, 16 * s);
  const padTop = labels ? labelPx * 1.9 : 0;
  const padLeft = labels ? labelPx * (vertical ? 2.6 : 3.2) : 0;
  const gapRatio = o.gap ?? 0.2;
  const along = vertical ? r.h - padTop : r.w - padLeft;
  const across = vertical ? r.w - padLeft : r.h - padTop;
  const pitch = Math.min(along / cols, across / 7);
  const cell = pitch * (1 - gapRatio);
  const gap = pitch - cell;
  const gw = vertical ? pitch * 7 - gap : pitch * cols - gap;
  const gh = vertical ? pitch * cols - gap : pitch * 7 - gap;
  const gx = r.x + padLeft + ((vertical ? r.w - padLeft : r.w - padLeft) - gw) / 2;
  const gy = r.y + padTop + ((vertical ? r.h - padTop : r.h - padTop) - gh) / 2;
  const pos = (week: number, day: number) => (vertical ? { x: gx + day * pitch, y: gy + week * pitch } : { x: gx + week * pitch, y: gy + day * pitch });

  const index = new Map<string, { week: number; day: number }>();
  weeks.forEach((week, wi) => week.forEach((d, di) => d && index.set(d.date, { week: wi, day: di })));
  const rectOf = (date: string) => {
    const at = index.get(date);
    if (!at) return null;
    const p = pos(at.week, at.day);
    return { x: p.x, y: p.y, w: cell, h: cell };
  };
  const layout: HeatmapLayout = { cell, gap, grid: { x: gx, y: gy, w: gw, h: gh }, vertical, rectOf };

  const inRange = (date: string) => !!o.highlight?.start && !!o.highlight.end && date >= o.highlight.start && date <= o.highlight.end;
  const dimOthers = !!o.highlight?.start;
  const wave = appear * (cols + 10);
  const paths = palette.heat.map(() => new Path2D());
  const dimPaths = palette.heat.map(() => new Path2D());
  const future = new Path2D();
  const hl = new Path2D();
  const all = new Path2D();
  for (let wi = 0; wi < cols; wi += 1) {
    const local = clamp((wave - wi) / 10);
    if (local <= 0) continue;
    const k = easeOutBack(local);
    for (let di = 0; di < 7; di += 1) {
      const d = weeks[wi][di];
      const p = pos(wi, di);
      const sz = cell * k;
      const off = (cell - sz) / 2;
      if (!d) {
        const before = wi === 0 && di < firstWeekday;
        if (!before && lastReal) future.rect(p.x + cell * 0.3, p.y + cell * 0.3, cell * 0.4 * k, cell * 0.4 * k);
        continue;
      }
      const target = dimOthers && !inRange(d.date) ? dimPaths : paths;
      wobblyCell(target[Math.max(0, Math.min(4, d.level))], p.x + off, p.y + off, sz, wi * 7 + di + rc.seed);
      wobblyCell(all, p.x + off, p.y + off, sz, wi * 7 + di + rc.seed);
      if (dimOthers && inRange(d.date)) hl.rect(p.x - gap * 0.5, p.y - gap * 0.5, cell + gap, cell + gap);
    }
  }
  ctx.save();
  ctx.fillStyle = alpha(palette.ink, 0.12);
  ctx.fill(future);
  if (dimOthers) {
    ctx.fillStyle = alpha(palette.accentText, palette.dark ? 0.35 : 0.22);
    ctx.fill(hl);
  }
  paths.forEach((path, level) => {
    ctx.fillStyle = palette.heat[level];
    ctx.fill(path);
  });
  dimPaths.forEach((path, level) => {
    ctx.fillStyle = mix(palette.heat[level], palette.heat[0], 0.6);
    ctx.fill(path);
  });
  ctx.restore();
  speckle(rc, all, { x: gx - cell, y: gy - cell, w: gw + cell * 2, h: gh + cell * 2 }, { density: 0.035 });

  if (labels) {
    const la = clamp(appear * 3);
    ctx.save();
    ctx.globalAlpha *= la;
    const st = { family: "mono" as const, size: labelPx / s, weight: 500, color: palette.inkSoft, uppercase: true, tracking: 0.04 };
    let lastMonth = -1;
    weeks.forEach((week, wi) => {
      const first = week.find((d) => d && d.date.slice(8) <= "07" && Number(d.date.slice(8)) <= 7);
      if (!first) return;
      const m = Number(first.date.slice(5, 7)) - 1;
      if (m === lastMonth) return;
      lastMonth = m;
      const p = pos(wi, 0);
      if (vertical) drawText(rc, MONTH_SHORT[m], gx - labelPx * 0.6, p.y + cell * 0.5, { ...st, align: "right", baseline: "middle" });
      else drawText(rc, MONTH_SHORT[m], p.x, gy - labelPx * 0.7, st);
    });
    for (let di = 0; di < 7; di += 1) {
      const p = pos(0, di);
      if (vertical) drawText(rc, DAY_INITIAL[di], p.x + cell / 2, gy - labelPx * 0.7, { ...st, align: "center" });
      else if (di % 2 === 1) drawText(rc, DAY_SHORT[di], gx - labelPx * 0.6, p.y + cell / 2, { ...st, align: "right", baseline: "middle" });
    }
    ctx.restore();
  }

  if (o.markBusiest && year.busiestDay && appear >= 0.6) {
    const br = rectOf(year.busiestDay.date);
    if (br) {
      const k = easeOutBack(clamp((appear - 0.6) / 0.4));
      const cx = br.x + br.w / 2;
      const cy = br.y + br.h / 2;
      ctx.save();
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = Math.max(2, cell * 0.14);
      ctx.beginPath();
      ctx.ellipse(cx, cy, cell * 1.05 * k, cell * 0.95 * k, -0.2, 0.15, Math.PI * 2 + 0.25);
      ctx.stroke();
      ctx.restore();
    }
  }
  return layout;
}

/* ------------------------------------------------------------------------------------------------
 * 12 × 7 weekday-by-month matrix
 * ---------------------------------------------------------------------------------------------- */

/** "Which day of the week" heatmap: months × weekdays, normalised to its own max. */
export function weekdayMonthMatrix(
  rc: RenderContext,
  year: YearStats,
  r: Rect,
  o: { appear?: number; orientation?: "auto" | "horizontal" | "vertical"; values?: boolean; markMax?: boolean } = {},
) {
  const { ctx, s, palette } = rc;
  const appear = o.appear ?? 1;
  const m = year.weekdayByMonth.length === 12 ? year.weekdayByMonth : Array.from({ length: 12 }, () => [0, 0, 0, 0, 0, 0, 0]);
  const vertical = o.orientation === "vertical" || (o.orientation !== "horizontal" && r.h > r.w * 1.1);
  const max = Math.max(0, ...m.flat());
  const cols = vertical ? 7 : 12;
  const rows = vertical ? 12 : 7;
  const labelPx = clamp(Math.min(r.w / cols, r.h / rows) * 0.36, 10 * s, 20 * s);
  const padTop = labelPx * 2;
  const padLeft = labelPx * (vertical ? 3 : 3.4);
  const pitch = Math.min((r.w - padLeft) / cols, (r.h - padTop) / rows);
  const cell = pitch * 0.86;
  const gw = pitch * cols - (pitch - cell);
  const gh = pitch * rows - (pitch - cell);
  const gx = r.x + padLeft + (r.w - padLeft - gw) / 2;
  const gy = r.y + padTop + (r.h - padTop - gh) / 2;
  let best = { mi: -1, di: -1, v: 0 };
  const all = new Path2D();
  for (let mi = 0; mi < 12; mi += 1) {
    for (let di = 0; di < 7; di += 1) {
      const v = m[mi][di];
      if (v > best.v) best = { mi, di, v };
      const col = vertical ? di : mi;
      const row = vertical ? mi : di;
      const local = clamp(appear * 1.6 - (col + row) / (cols + rows));
      if (local <= 0) continue;
      const k = easeOutBack(clamp(local * 2));
      const x = gx + col * pitch;
      const y = gy + row * pitch;
      const sz = cell * k;
      const path = new Path2D();
      wobblyCell(path, x + (cell - sz) / 2, y + (cell - sz) / 2, sz, mi * 7 + di + rc.seed, 0.05);
      all.addPath(path);
      const fill = heatAt(palette, max ? v / max : 0);
      ctx.fillStyle = fill;
      ctx.fill(path);
      if (o.values && v > 0 && cell > 34 * s && k > 0.9) {
        drawText(rc, v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v), x + cell / 2, y + cell / 2, {
          family: "mono",
          size: Math.min(16, (cell * 0.28) / s),
          weight: 600,
          color: onHeatFor(palette, fill),
          align: "center",
          baseline: "middle",
        });
      }
    }
  }
  speckle(rc, all, { x: gx, y: gy, w: gw, h: gh }, { density: 0.03 });
  const st = { family: "mono" as const, size: labelPx / s, weight: 500, color: palette.inkSoft, uppercase: true };
  ctx.save();
  ctx.globalAlpha *= clamp(appear * 3);
  for (let mi = 0; mi < 12; mi += 1) {
    const label = vertical || pitch > labelPx * 2.6 ? MONTH_SHORT[mi] : MONTH_INITIAL[mi];
    if (vertical) drawText(rc, label, gx - labelPx * 0.6, gy + mi * pitch + cell / 2, { ...st, align: "right", baseline: "middle" });
    else drawText(rc, label, gx + mi * pitch + cell / 2, gy - labelPx * 0.7, { ...st, align: "center" });
  }
  for (let di = 0; di < 7; di += 1) {
    const label = vertical ? (pitch > labelPx * 2.6 ? DAY_SHORT[di] : DAY_INITIAL[di]) : DAY_SHORT[di];
    if (vertical) drawText(rc, label, gx + di * pitch + cell / 2, gy - labelPx * 0.7, { ...st, align: "center" });
    else drawText(rc, label, gx - labelPx * 0.6, gy + di * pitch + cell / 2, { ...st, align: "right", baseline: "middle" });
  }
  ctx.restore();
  if (o.markMax !== false && best.v > 0 && appear > 0.85) {
    const col = vertical ? best.di : best.mi;
    const row = vertical ? best.mi : best.di;
    ctx.save();
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(2, 3 * s);
    ctx.globalAlpha *= clamp((appear - 0.85) / 0.15);
    ctx.strokeRect(gx + col * pitch - 4 * s, gy + row * pitch - 4 * s, cell + 8 * s, cell + 8 * s);
    ctx.restore();
  }
  return { grid: { x: gx, y: gy, w: gw, h: gh }, cell, pitch, vertical, max: best };
}

/* ------------------------------------------------------------------------------------------------
 * Weather pictograms
 * ---------------------------------------------------------------------------------------------- */

export type WeatherKind = "sun" | "cloud" | "drizzle" | "rain" | "storm" | "bolt";

/** Weather for a 0..1 intensity (relative to the series max). */
export function weatherKind(v: number): WeatherKind {
  if (v <= 0) return "sun";
  if (v < 0.2) return "cloud";
  if (v < 0.4) return "drizzle";
  if (v < 0.62) return "rain";
  if (v < 0.86) return "storm";
  return "bolt";
}

/** Weather word for a GitHub level 0-4. */
export const WEATHER_BY_LEVEL: WeatherKind[] = ["sun", "drizzle", "rain", "storm", "bolt"];

function cloudPath(x: number, y: number, size: number) {
  const p = new Path2D();
  const u = size / 2;
  p.moveTo(x - u * 0.82, y + u * 0.28);
  p.arc(x - u * 0.5, y + u * 0.02, u * 0.3, Math.PI * 0.6, Math.PI * 1.45);
  p.arc(x - u * 0.08, y - u * 0.2, u * 0.42, Math.PI * 1.1, Math.PI * 1.85);
  p.arc(x + u * 0.42, y + u * 0.0, u * 0.32, Math.PI * 1.35, Math.PI * 0.35);
  p.lineTo(x - u * 0.6, y + u * 0.3);
  p.closePath();
  return p;
}

function boltPath(x: number, y: number, h: number) {
  const p = new Path2D();
  p.moveTo(x + h * 0.08, y);
  p.lineTo(x - h * 0.22, y + h * 0.55);
  p.lineTo(x + h * 0.02, y + h * 0.55);
  p.lineTo(x - h * 0.1, y + h);
  p.lineTo(x + h * 0.28, y + h * 0.38);
  p.lineTo(x + h * 0.04, y + h * 0.38);
  p.lineTo(x + h * 0.18, y);
  p.closePath();
  return p;
}

/** Flat riso weather pictogram centred on (x, y) inside a `size` box. */
export function weatherIcon(ctx: Ctx2D, kind: WeatherKind, x: number, y: number, size: number, palette: Palette) {
  const u = size / 2;
  const line = Math.max(1, size * 0.05);
  const sunFill = palette.fire[1];
  const sunRay = palette.fire[2];
  const cloudFill = palette.dark ? mix(palette.ink, palette.bg, 0.15) : "#FFFBF2";
  const stormFill = palette.dark ? mix(palette.inkSoft, palette.bg, 0.35) : mix(palette.inkSoft, palette.bg, 0.25);
  const rainColor = palette.accents[2];
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = line;
  if (kind === "sun") {
    ctx.strokeStyle = sunRay;
    ctx.lineWidth = line * 1.5;
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * u * 0.62, y + Math.sin(a) * u * 0.62);
      ctx.lineTo(x + Math.cos(a) * u * 0.9, y + Math.sin(a) * u * 0.9);
      ctx.stroke();
    }
    ctx.fillStyle = sunFill;
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.arc(x, y, u * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }
  const cy = kind === "cloud" ? y + u * 0.05 : y - u * 0.18;
  if (kind === "cloud") {
    // A peeking sun keeps "cloud" friendly.
    ctx.fillStyle = sunFill;
    ctx.beginPath();
    ctx.arc(x + u * 0.38, cy - u * 0.32, u * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  const cloud = cloudPath(x, cy, size * 0.95);
  ctx.fillStyle = kind === "storm" || kind === "bolt" ? stormFill : cloudFill;
  ctx.fill(cloud);
  ctx.stroke(cloud);
  const base = cy + u * 0.38;
  if (kind === "drizzle" || kind === "rain" || kind === "storm") {
    const n = kind === "drizzle" ? 3 : 4;
    const len = kind === "drizzle" ? u * 0.16 : u * 0.3;
    ctx.strokeStyle = rainColor;
    ctx.lineWidth = line * 1.3;
    for (let i = 0; i < n; i += 1) {
      const dx = x - u * 0.45 + (i * u * 0.9) / (n - 1);
      for (let row = 0; row < (kind === "drizzle" ? 1 : 2); row += 1) {
        const yy = base + u * 0.14 + row * u * 0.3 + (i % 2) * u * 0.08;
        ctx.beginPath();
        ctx.moveTo(dx, yy);
        ctx.lineTo(dx - len * 0.35, yy + len);
        ctx.stroke();
      }
    }
  }
  if (kind === "storm" || kind === "bolt") {
    const h = kind === "bolt" ? u * 0.95 : u * 0.6;
    const bolt = boltPath(x + (kind === "storm" ? u * 0.15 : 0), base - u * 0.08, h);
    ctx.fillStyle = sunFill;
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = line;
    ctx.fill(bolt);
    ctx.stroke(bolt);
  }
  ctx.restore();
}

/* ------------------------------------------------------------------------------------------------
 * Bars
 * ---------------------------------------------------------------------------------------------- */

function inkBar(rc: RenderContext, r: Rect, color: string, hot: boolean) {
  const inks = hot && !rc.palette.dark ? [color, alpha(rc.palette.accents[1], 0.35)] : [color];
  risoShape(rc, roundRectPath(r, Math.min(r.w, r.h) * 0.18), inks, { bounds: r, offset: 1.4 });
}

/**
 * 7-day forecast: one bar per weekday, a weather pictogram above each by relative intensity.
 * Returns the bar rects so cards can annotate them.
 */
export function weekdayBars(
  rc: RenderContext,
  weekdays: WeekdayStat[],
  r: Rect,
  o: { appear?: number; metric?: "total" | "average"; highlight?: number | null; icons?: boolean; values?: boolean; mondayFirst?: boolean } = {},
) {
  const { s, palette, ctx } = rc;
  const appear = o.appear ?? 1;
  const order = o.mondayFirst === false ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0];
  const value = (d: WeekdayStat | undefined) => (d ? (o.metric === "average" ? d.average : d.total) : 0);
  const byIndex = new Map(weekdays.map((d) => [d.index, d]));
  const max = Math.max(0, ...weekdays.map(value));
  const icons = o.icons !== false;
  const pitch = r.w / 7;
  const bw = pitch * 0.62;
  const iconSize = Math.min(pitch * 0.78, r.h * 0.2);
  const labelH = clamp(pitch * 0.3, 14 * s, 26 * s);
  const valueH = o.values === false ? 0 : labelH;
  const top = r.y + (icons ? iconSize + 6 * s : 0) + valueH;
  const baseY = r.y + r.h - labelH * 1.5;
  const maxH = Math.max(4 * s, baseY - top);
  const bars: Rect[] = [];
  ctx.save();
  ctx.strokeStyle = alpha(palette.ink, 0.35);
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.beginPath();
  ctx.moveTo(r.x, baseY + 1 * s);
  ctx.lineTo(r.x + r.w, baseY + 1 * s);
  ctx.stroke();
  ctx.restore();
  order.forEach((di, i) => {
    const d = byIndex.get(di);
    const v = value(d);
    const frac = max ? v / max : 0;
    const local = clamp(appear * 1.5 - i * 0.07);
    const k = easeOutExpo(local);
    const h = Math.max(5 * s, maxH * frac) * k;
    const x = r.x + i * pitch + (pitch - bw) / 2;
    const bar = { x, y: baseY - h, w: bw, h };
    bars.push({ x, y: baseY - Math.max(5 * s, maxH * frac), w: bw, h: Math.max(5 * s, maxH * frac) });
    const hot = o.highlight === di;
    if (local > 0) inkBar(rc, bar, hot ? palette.accents[0] : heatAt(palette, 0.25 + frac * 0.6), hot);
    const cx = x + bw / 2;
    if (local > 0.3) {
      const a = clamp((local - 0.3) / 0.4);
      ctx.save();
      ctx.globalAlpha *= a;
      if (o.values !== false) {
        const label = o.metric === "average" ? v.toFixed(1) : formatInt(v);
        drawText(rc, label, cx, bar.y - 8 * s, { family: "mono", size: labelH / s * 0.72, weight: 600, color: hot ? palette.accentText : palette.ink, align: "center", maxWidth: pitch * 0.96 });
      }
      if (icons) {
        const iy = bar.y - valueH - iconSize / 2 - 4 * s;
        weatherIcon(ctx, weatherKind(frac), cx, iy + (1 - easeOutBack(a)) * 12 * s, iconSize, palette);
      }
      ctx.restore();
    }
    monoLabel(rc, (d?.short ?? DAY_SHORT[di]).slice(0, pitch > 60 * s ? 3 : 1), cx, baseY + labelH * 1.1, {
      size: labelH / s * 0.72,
      align: "center",
      color: hot ? palette.accentText : palette.inkSoft,
      weight: hot ? 700 : 500,
    });
  });
  return { bars, baseY };
}

/** 12 month bars. Columns by default; horizontal rows when the rect is much taller than wide. */
export function monthBars(
  rc: RenderContext,
  months: { short: string; total: number }[],
  r: Rect,
  o: { appear?: number; highlight?: number | null; values?: boolean; orientation?: "auto" | "columns" | "rows" } = {},
) {
  const { s, palette } = rc;
  const appear = o.appear ?? 1;
  const rows = o.orientation === "rows" || (o.orientation !== "columns" && r.h > r.w * 1.3);
  const list = months.length ? months : MONTH_SHORT.map((short) => ({ short, total: 0 }));
  const max = Math.max(0, ...list.map((m) => m.total));
  const n = list.length;
  const labelPx = clamp((rows ? r.h / n : r.w / n) * 0.36, 11 * s, 20 * s);
  const st = { family: "mono" as const, size: labelPx / s, weight: 500, color: palette.inkSoft, uppercase: true };
  const rects: Rect[] = [];
  if (rows) {
    const pitch = r.h / n;
    const bh = pitch * 0.64;
    const left = r.x + labelPx * 3.2;
    const valueW = o.values === false ? 0 : labelPx * 4.2;
    const maxW = r.x + r.w - left - valueW;
    list.forEach((m, i) => {
      const frac = max ? m.total / max : 0;
      const k = easeOutExpo(clamp(appear * 1.5 - i * 0.04));
      const w = Math.max(5 * s, maxW * frac) * k;
      const y = r.y + i * pitch + (pitch - bh) / 2;
      const hot = o.highlight === i;
      rects.push({ x: left, y, w: Math.max(5 * s, maxW * frac), h: bh });
      if (k > 0) inkBar(rc, { x: left, y, w, h: bh }, hot ? palette.accents[0] : heatAt(palette, 0.25 + frac * 0.6), hot);
      drawText(rc, m.short, left - labelPx * 0.6, y + bh / 2, { ...st, align: "right", baseline: "middle", color: hot ? palette.accentText : palette.inkSoft });
      if (o.values !== false && k > 0.5) drawText(rc, formatInt(m.total), left + w + labelPx * 0.5, y + bh / 2, { ...st, color: hot ? palette.accentText : palette.ink, baseline: "middle", weight: 600 });
    });
  } else {
    const pitch = r.w / n;
    const bw = pitch * 0.64;
    const base = r.y + r.h - labelPx * 1.8;
    const top = r.y + (o.values === false ? 0 : labelPx * 1.6);
    const maxH = base - top;
    list.forEach((m, i) => {
      const frac = max ? m.total / max : 0;
      const k = easeOutExpo(clamp(appear * 1.5 - i * 0.04));
      const h = Math.max(5 * s, maxH * frac) * k;
      const x = r.x + i * pitch + (pitch - bw) / 2;
      const hot = o.highlight === i;
      rects.push({ x, y: base - Math.max(5 * s, maxH * frac), w: bw, h: Math.max(5 * s, maxH * frac) });
      if (k > 0) inkBar(rc, { x, y: base - h, w: bw, h }, hot ? palette.accents[0] : heatAt(palette, 0.25 + frac * 0.6), hot);
      drawText(rc, pitch > labelPx * 2.6 ? m.short : m.short[0], x + bw / 2, base + labelPx * 1.3, { ...st, align: "center", color: hot ? palette.accentText : palette.inkSoft });
      if (o.values !== false && k > 0.5 && (pitch > labelPx * 2.4 || hot)) {
        drawText(rc, m.total >= 10000 ? `${(m.total / 1000).toFixed(0)}k` : formatInt(m.total), x + bw / 2, base - h - labelPx * 0.5, {
          ...st,
          align: "center",
          weight: 600,
          color: hot ? palette.accentText : palette.ink,
        });
      }
    });
  }
  return { rects, rows };
}

/** Radial 12-month ring; the best (or `highlight`) month is lit. */
export function monthRing(
  rc: RenderContext,
  months: { short: string; total: number }[],
  cx: number,
  cy: number,
  radius: number,
  o: { appear?: number; highlight?: number | null; inner?: number; labels?: boolean } = {},
) {
  const { ctx, s, palette } = rc;
  const appear = o.appear ?? 1;
  const list = months.length ? months : MONTH_SHORT.map((short) => ({ short, total: 0 }));
  const max = Math.max(0, ...list.map((m) => m.total));
  const inner = radius * (o.inner ?? 0.38);
  const outerMax = radius * (o.labels === false ? 1 : 0.84);
  const best = o.highlight ?? (max ? list.findIndex((m) => m.total === max) : -1);
  const n = list.length;
  ctx.save();
  ctx.strokeStyle = alpha(palette.ink, 0.18);
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.setLineDash([3 * s, 5 * s]);
  ctx.beginPath();
  ctx.arc(cx, cy, outerMax, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  list.forEach((m, i) => {
    const frac = max ? m.total / max : 0;
    const k = easeOutExpo(clamp(appear * 1.6 - i * 0.05));
    const a0 = -Math.PI / 2 + (i / n) * Math.PI * 2 + 0.035;
    const a1 = -Math.PI / 2 + ((i + 1) / n) * Math.PI * 2 - 0.035;
    const outer = inner + Math.max(6 * s, (outerMax - inner) * frac) * k;
    const path = new Path2D();
    path.arc(cx, cy, outer, a0, a1);
    path.arc(cx, cy, inner, a1, a0, true);
    path.closePath();
    const hot = i === best;
    if (k > 0) risoShape(rc, path, hot ? [palette.accents[0], ...(palette.dark ? [] : [alpha(palette.accents[3], 0.6)])] : [heatAt(palette, 0.2 + frac * 0.65)], { bounds: { x: cx - radius, y: cy - radius, w: radius * 2, h: radius * 2 } });
    if (o.labels !== false) {
      const am = (a0 + a1) / 2;
      drawText(rc, MONTH_INITIAL[i], cx + Math.cos(am) * radius * 0.94, cy + Math.sin(am) * radius * 0.94, {
        family: "mono",
        size: Math.max(11, (radius * 0.085) / s),
        weight: hot ? 700 : 500,
        color: hot ? palette.accentText : palette.inkSoft,
        align: "center",
        baseline: "middle",
      });
    }
  });
  return { best };
}

/** One month as a mini calendar (7 columns, Sunday first) with day numbers. */
export function monthStrip(
  rc: RenderContext,
  month: MonthStat,
  year: number,
  r: Rect,
  o: { appear?: number; highlightDate?: string | null; numbers?: boolean; title?: boolean } = {},
) {
  const { ctx, s, palette } = rc;
  const appear = o.appear ?? 1;
  const daysIn = new Date(Date.UTC(year, month.index + 1, 0)).getUTCDate();
  const first = new Date(Date.UTC(year, month.index, 1)).getUTCDay();
  const byDay = new Map(month.days.map((d) => [Number(d.date.slice(8)), d]));
  const rows = Math.ceil((first + daysIn) / 7);
  const titleH = o.title === false ? 0 : Math.min(r.h * 0.16, 40 * s);
  const headH = Math.min(r.h * 0.08, 22 * s);
  const pitch = Math.min(r.w / 7, (r.h - titleH - headH) / rows);
  const cell = pitch * 0.86;
  const gw = pitch * 7;
  const gx = r.x + (r.w - gw) / 2;
  const gy = r.y + titleH + headH;
  if (titleH) drawText(rc, month.label, gx + (pitch - cell) / 2, r.y + titleH * 0.7, { family: "display", size: (titleH * 0.8) / s, color: palette.ink });
  for (let di = 0; di < 7; di += 1) {
    drawText(rc, DAY_INITIAL[di], gx + di * pitch + pitch / 2, gy - headH * 0.35, { family: "mono", size: Math.max(9, (headH * 0.62) / s), color: palette.inkSoft, align: "center" });
  }
  const all = new Path2D();
  for (let d = 1; d <= daysIn; d += 1) {
    const slot = first + d - 1;
    const col = slot % 7;
    const row = Math.floor(slot / 7);
    const local = clamp(appear * 1.5 - (d / daysIn) * 0.5);
    if (local <= 0) continue;
    const k = easeOutBack(clamp(local * 2));
    const x = gx + col * pitch + (pitch - cell) / 2;
    const y = gy + row * pitch;
    const day = byDay.get(d);
    const future = !day;
    const sz = cell * k;
    const path = new Path2D();
    wobblyCell(path, x + (cell - sz) / 2, y + (cell - sz) / 2, sz, d + month.index * 31 + rc.seed, 0.05);
    const fill = future ? alpha(palette.heat[0], 0.45) : heatColor(palette, day.level);
    ctx.fillStyle = fill;
    ctx.fill(path);
    if (!future) all.addPath(path);
    if (o.highlightDate && day?.date === o.highlightDate) {
      ctx.save();
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = Math.max(2, cell * 0.08);
      ctx.stroke(path);
      ctx.restore();
    }
    if (o.numbers !== false && cell > 22 * s) {
      drawText(rc, String(d), x + cell * 0.14, y + cell * 0.34, {
        family: "mono",
        size: Math.min(15, (cell * 0.24) / s),
        weight: 500,
        color: future ? alpha(palette.inkSoft, 0.7) : alpha(onHeatFor(palette, fill), 0.85),
      });
    }
  }
  speckle(rc, all, r, { density: 0.03 });
  return { cell, pitch, grid: { x: gx, y: gy, w: gw, h: pitch * rows } };
}

/* ------------------------------------------------------------------------------------------------
 * Languages
 * ---------------------------------------------------------------------------------------------- */

/** Top `n` languages plus a merged "Other". */
export function topLanguages(langs: LanguageShare[], n = 5, otherColor = "#9A8F80"): LanguageShare[] {
  const sorted = [...langs].sort((a, b) => b.share - a.share);
  const top = sorted.slice(0, n);
  const rest = sorted.slice(n).reduce((sum, l) => sum + l.share, 0);
  return rest > 0.005 ? [...top, { name: "Other", share: rest, color: otherColor }] : top;
}

/** Stacked language bar (riso segments). Empty list → a dashed, labelled placeholder. */
export function languageBar(rc: RenderContext, langs: LanguageShare[], r: Rect, o: { appear?: number } = {}) {
  const { ctx, s, palette } = rc;
  const appear = o.appear ?? 1;
  if (!langs.length) {
    ctx.save();
    ctx.strokeStyle = alpha(palette.ink, 0.35);
    ctx.lineWidth = Math.max(1, 2 * s);
    ctx.setLineDash([6 * s, 6 * s]);
    ctx.stroke(roundRectPath(r, r.h / 2));
    ctx.restore();
    monoLabel(rc, "No languages on record", r.x + r.w / 2, r.y + r.h / 2, { align: "center", baseline: "middle", size: Math.min(16, (r.h * 0.4) / s) });
    return;
  }
  const total = langs.reduce((sum, l) => sum + l.share, 0) || 1;
  const gap = 4 * s;
  let x = r.x;
  const width = r.w - gap * (langs.length - 1);
  const clip = roundRectPath(r, r.h * 0.3);
  ctx.save();
  ctx.clip(clip);
  langs.forEach((l, i) => {
    const w = (width * l.share) / total;
    const k = easeOutExpo(clamp(appear * 1.4 - i * 0.08));
    if (k > 0) risoShape(rc, roundRectPath({ x, y: r.y, w: Math.max(1, w * k), h: r.h }, 3 * s), [l.color], { bounds: r });
    x += w + gap;
  });
  ctx.restore();
}

/** Legend rows: swatch, language name, share %. */
export function languageLegend(rc: RenderContext, langs: LanguageShare[], r: Rect, o: { appear?: number; cols?: number; size?: number } = {}) {
  const { ctx, s, palette } = rc;
  const appear = o.appear ?? 1;
  if (!langs.length) return;
  const cols = o.cols ?? (r.w > 700 * s ? 3 : 2);
  const rows = Math.ceil(langs.length / cols);
  const cw = r.w / cols;
  const rh = Math.min(r.h / rows, 48 * s);
  const size = o.size ?? Math.min(24, (rh * 0.5) / s);
  langs.forEach((l, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const a = clamp(appear * 2 - i * 0.12);
    if (a <= 0) return;
    const x = r.x + col * cw;
    const y = r.y + row * rh + rh / 2;
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.fillStyle = l.color;
    ctx.beginPath();
    ctx.arc(x + size * 0.4 * s, y, size * 0.34 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = alpha(palette.ink, 0.5);
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.stroke();
    const pct = `${Math.round(l.share * 100)}%`;
    const pw = cw - size * 1.1 * s;
    drawText(rc, l.name, x + size * 1.05 * s, y, { family: "body", size, weight: 600, color: palette.ink, baseline: "middle", maxWidth: pw * 0.62 });
    drawText(rc, pct, x + cw - 16 * s, y, { family: "mono", size: size * 0.78, weight: 500, color: palette.inkSoft, baseline: "middle", align: "right" });
    ctx.restore();
  });
}

/* ------------------------------------------------------------------------------------------------
 * All-time
 * ---------------------------------------------------------------------------------------------- */

type YearTotal = { year: number; total: number };

/** "Ice core": one stratum per year (oldest at the bottom), thickness by total. */
export function yearLayers(
  rc: RenderContext,
  perYear: YearTotal[],
  r: Rect,
  o: { appear?: number; highlightYear?: number | null; labels?: boolean; coreWidth?: number } = {},
) {
  const { ctx, s, palette } = rc;
  const appear = o.appear ?? 1;
  const list = perYear.length ? [...perYear].sort((a, b) => a.year - b.year) : [{ year: rc.year.year, total: 0 }];
  const n = list.length;
  const max = Math.max(0, ...list.map((y) => y.total));
  const sum = list.reduce((acc, y) => acc + y.total, 0);
  const labels = o.labels !== false;
  const coreW = r.w * (o.coreWidth ?? (labels ? 0.46 : 1));
  const cx = r.x + (labels ? coreW / 2 : r.w / 2);
  const capH = Math.min(coreW * 0.14, 30 * s);
  const top = r.y + capH;
  const bottom = r.y + r.h - capH;
  const usable = bottom - top;
  const minT = Math.min(usable / n, Math.max(usable * 0.035, 8 * s));
  const free = Math.max(0, usable - minT * n);
  const thick = list.map((y) => minT + (sum ? (free * y.total) / sum : free / n));
  const left = cx - coreW / 2;
  const bounds = { x: left, y: r.y, w: coreW, h: r.h };
  const body = new Path2D();
  body.ellipse(cx, bottom, coreW / 2, capH, 0, 0, Math.PI);
  body.lineTo(left, top);
  body.ellipse(cx, top, coreW / 2, capH, 0, Math.PI, 0, true);
  body.closePath();
  ctx.save();
  ctx.fillStyle = alpha(palette.ink, 0.08);
  ctx.fill(body);
  ctx.clip(body);
  let y = bottom + capH;
  const bands: { year: number; y0: number; y1: number }[] = [];
  list.forEach((entry, i) => {
    const t = i === 0 ? thick[i] + capH : thick[i];
    const k = easeOutExpo(clamp(appear * (n * 0.5 + 1) - i * 0.5));
    const y1 = y;
    const y0 = y - t;
    bands.push({ year: entry.year, y0, y1 });
    y = y0;
    if (k <= 0) return;
    const drop = (1 - k) * -40 * s;
    const frac = max ? entry.total / max : 0;
    const hot = o.highlightYear === entry.year;
    // Quiet years still read as pale ice, never as a hole in the core.
    const fill = hot ? palette.accents[0] : entry.total ? heatAt(palette, 0.12 + frac * 0.82) : mix(palette.heat[0], palette.ink, 0.12 + (i % 2) * 0.06);
    const path = new Path2D();
    const seed = entry.year;
    const steps = 16;
    path.moveTo(left - 2, y1 + 1);
    for (let j = 0; j <= steps; j += 1) {
      const xx = left + (coreW * j) / steps;
      path.lineTo(xx, y0 + drop + (noise1(j * 0.6, seed) - 0.5) * Math.min(t * 0.5, 8 * s) + Math.sin((j / steps) * Math.PI) * capH * 0.6);
    }
    path.lineTo(left + coreW + 2, y1 + 1);
    path.closePath();
    ctx.globalAlpha = k;
    ctx.fillStyle = fill;
    ctx.fill(path);
    // Trapped air: a sprinkle of pale bubbles.
    ctx.fillStyle = alpha(palette.dark ? palette.ink : "#FFFFFF", 0.35);
    const bubbles = Math.min(14, Math.round(t / (6 * s)));
    for (let b = 0; b < bubbles; b += 1) {
      ctx.beginPath();
      ctx.arc(left + hash2(b, seed) * coreW, y0 + drop + hash2(b + 50, seed) * t, (0.8 + hash2(b + 99, seed) * 2.2) * s, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
  const sheen = ctx.createLinearGradient(left, 0, left + coreW, 0);
  sheen.addColorStop(0, "rgba(255,255,255,0)");
  sheen.addColorStop(0.18, "rgba(255,255,255,0.28)");
  sheen.addColorStop(0.3, "rgba(255,255,255,0.05)");
  sheen.addColorStop(0.85, "rgba(0,0,0,0.0)");
  sheen.addColorStop(1, "rgba(0,0,0,0.16)");
  ctx.fillStyle = sheen;
  ctx.fillRect(left, r.y, coreW, r.h);
  ctx.restore();
  speckle(rc, body, bounds, { density: 0.025 });
  ctx.save();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, 2.5 * s);
  ctx.stroke(body);
  ctx.beginPath();
  ctx.ellipse(cx, top, coreW / 2, capH, 0, 0, Math.PI);
  ctx.stroke();
  ctx.restore();
  if (labels) {
    const lx = left + coreW + 24 * s;
    const minGap = 22 * s;
    let lastY = Infinity;
    bands.forEach((band, i) => {
      const a = clamp(appear * (n * 0.5 + 1) - i * 0.5);
      const my = (band.y0 + band.y1) / 2;
      if (a <= 0 || lastY - my < minGap) return;
      lastY = my;
      const hot = o.highlightYear === band.year;
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.strokeStyle = alpha(palette.ink, 0.4);
      ctx.lineWidth = Math.max(1, s);
      ctx.beginPath();
      ctx.moveTo(left + coreW + 4 * s, my);
      ctx.lineTo(lx - 6 * s, my);
      ctx.stroke();
      // Year + total share the label column: ~10 mono chars must fit its width.
      const fs = Math.max(10, Math.min(22, (Math.min(band.y1 - band.y0, 40 * s) * 0.6) / s, (r.x + r.w - lx) / s / 9.5));
      drawText(rc, String(band.year), lx, my, { family: "mono", size: fs, weight: hot ? 700 : 500, color: hot ? palette.accentText : palette.ink, baseline: "middle" });
      drawText(rc, formatInt(list[i].total), r.x + r.w, my, { family: "mono", size: fs * 0.85, color: palette.inkSoft, baseline: "middle", align: "right" });
      ctx.restore();
    });
  }
  return { bands, core: bounds };
}

/** Year-over-year line with dots and labels. */
export function yearLine(
  rc: RenderContext,
  perYear: YearTotal[],
  r: Rect,
  o: { appear?: number; highlightYear?: number | null; labels?: boolean; color?: string } = {},
) {
  const { ctx, s, palette } = rc;
  const appear = o.appear ?? 1;
  const list = perYear.length ? [...perYear].sort((a, b) => a.year - b.year) : [{ year: rc.year.year, total: 0 }];
  const max = Math.max(1, ...list.map((y) => y.total));
  const labelPx = clamp(r.w / Math.max(6, list.length) * 0.22, 12 * s, 20 * s);
  const plot = { x: r.x + labelPx, y: r.y + labelPx * 2.2, w: r.w - labelPx * 2, h: r.h - labelPx * 4.4 };
  const pts = list.map((y, i) => ({
    x: list.length === 1 ? plot.x + plot.w / 2 : plot.x + (plot.w * i) / (list.length - 1),
    y: plot.y + plot.h * (1 - y.total / max),
    ...y,
  }));
  const color = o.color ?? palette.accents[0];
  ctx.save();
  ctx.strokeStyle = alpha(palette.ink, 0.25);
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.setLineDash([3 * s, 6 * s]);
  for (const f of [0, 0.5, 1]) {
    ctx.beginPath();
    ctx.moveTo(r.x, plot.y + plot.h * f);
    ctx.lineTo(r.x + r.w, plot.y + plot.h * f);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.rect(r.x - 20 * s, r.y - 20 * s, (r.w + 40 * s) * clamp(appear * 1.2), r.h + 40 * s);
  ctx.clip();
  const area = new Path2D();
  area.moveTo(pts[0].x, plot.y + plot.h);
  pts.forEach((p) => area.lineTo(p.x, p.y));
  area.lineTo(pts[pts.length - 1].x, plot.y + plot.h);
  area.closePath();
  ctx.fillStyle = alpha(color, 0.16);
  ctx.fill(area);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, 5 * s);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  ctx.restore();
  pts.forEach((p, i) => {
    const a = clamp(appear * 1.2 * (pts.length + 1) - i - 0.5);
    if (a <= 0) return;
    const hot = o.highlightYear === p.year;
    ctx.save();
    ctx.globalAlpha *= clamp(a);
    ctx.fillStyle = hot ? palette.accents[0] : palette.bg;
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(1.5, 3 * s);
    ctx.beginPath();
    ctx.arc(p.x, p.y, (hot ? 11 : 7) * s * easeOutBack(clamp(a)), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (o.labels !== false) {
      const every = Math.ceil(pts.length / Math.max(1, Math.floor(r.w / (labelPx * 4))));
      if (i % every === 0 || i === pts.length - 1 || hot) {
        drawText(rc, `'${String(p.year).slice(2)}`, p.x, r.y + r.h - labelPx * 0.4, { family: "mono", size: labelPx / s, color: hot ? palette.accentText : palette.inkSoft, align: "center", weight: hot ? 700 : 500 });
      }
      if (hot || (pts.length <= 6 && p.total > 0)) {
        drawText(rc, formatInt(p.total), p.x, p.y - labelPx * 1.0, { family: "mono", size: labelPx / s, weight: 600, color: hot ? palette.accentText : palette.ink, align: "center" });
      }
    }
    ctx.restore();
  });
  return { points: pts.map((p) => ({ x: p.x, y: p.y, year: p.year })) };
}

/** Minimal line (with optional fill) over a rect. */
export function sparkline(rc: RenderContext, values: number[], r: Rect, o: { appear?: number; color?: string; fill?: boolean; width?: number; dot?: boolean } = {}) {
  const { ctx, s, palette } = rc;
  if (!values.length) return;
  const max = Math.max(1, ...values);
  const color = o.color ?? palette.ink;
  const n = values.length;
  const pt = (i: number) => ({ x: r.x + (n === 1 ? r.w / 2 : (r.w * i) / (n - 1)), y: r.y + r.h * (1 - values[i] / max) });
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x - 10 * s, r.y - 10 * s, (r.w + 20 * s) * clamp(o.appear ?? 1), r.h + 20 * s);
  ctx.clip();
  if (o.fill) {
    ctx.beginPath();
    ctx.moveTo(r.x, r.y + r.h);
    for (let i = 0; i < n; i += 1) ctx.lineTo(pt(i).x, pt(i).y);
    ctx.lineTo(r.x + r.w, r.y + r.h);
    ctx.closePath();
    ctx.fillStyle = alpha(color, 0.18);
    ctx.fill();
  }
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    if (i) ctx.lineTo(pt(i).x, pt(i).y);
    else ctx.moveTo(pt(i).x, pt(i).y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = (o.width ?? 3) * s;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
  if (o.dot !== false) {
    const last = pt(n - 1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(last.x, last.y, 5 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Rain gauge (glass tube) or thermometer (tube + bulb), filled to `value` 0..1 × appear.
 * Ticks on the right; returns the fill level y for annotations.
 */
export function gauge(
  rc: RenderContext,
  r: Rect,
  value: number,
  o: { kind?: "rain" | "thermo"; appear?: number; color?: string; ticks?: number } = {},
) {
  const { ctx, s, palette, t } = rc;
  const kind = o.kind ?? "rain";
  const p = clamp(value) * (o.appear ?? 1);
  const color = o.color ?? (kind === "rain" ? palette.accents[2] : palette.accents[0]);
  const tubeW = Math.min(r.w * 0.5, kind === "thermo" ? r.w * 0.36 : r.w * 0.5);
  const cx = r.x + tubeW / 2 + 4 * s;
  const bulbR = kind === "thermo" ? tubeW * 0.95 : 0;
  const top = r.y + tubeW / 2;
  const bottom = r.y + r.h - (kind === "thermo" ? bulbR * 1.7 : tubeW * 0.2);
  const tube = new Path2D();
  if (kind === "thermo") {
    tube.moveTo(cx - tubeW / 2, top);
    tube.arc(cx, top, tubeW / 2, Math.PI, 0);
    const ang = Math.asin(Math.min(1, tubeW / 2 / bulbR));
    tube.lineTo(cx + tubeW / 2, bottom + bulbR * 0.7 - Math.cos(ang) * bulbR);
    tube.arc(cx, bottom + bulbR * 0.7, bulbR, -Math.PI / 2 + ang, Math.PI * 1.5 - ang);
    tube.closePath();
  } else {
    tube.addPath(roundRectPath({ x: cx - tubeW / 2, y: r.y, w: tubeW, h: bottom - r.y + tubeW * 0.2 }, tubeW * 0.22));
  }
  const fillTop = bottom - (bottom - top) * p;
  ctx.save();
  ctx.fillStyle = palette.dark ? alpha(palette.ink, 0.08) : alpha("#FFFFFF", 0.5);
  ctx.fill(tube);
  ctx.save();
  ctx.clip(tube);
  ctx.fillStyle = color;
  ctx.beginPath();
  const wave = kind === "rain" ? 3 * s : 0;
  ctx.moveTo(r.x - 10, r.y + r.h + bulbR * 2);
  for (let x = cx - tubeW / 2 - 2; x <= cx + tubeW / 2 + 2; x += 3 * s) ctx.lineTo(x, fillTop + Math.sin(x * 0.08 / s + t * 3) * wave);
  ctx.lineTo(r.x + r.w + 10, r.y + r.h + bulbR * 2);
  ctx.closePath();
  ctx.fill();
  if (kind === "thermo") {
    ctx.beginPath();
    ctx.arc(cx, bottom + bulbR * 0.7, bulbR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(cx - tubeW * 0.32, r.y, tubeW * 0.12, r.h);
  ctx.restore();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, 3 * s);
  ctx.stroke(tube);
  const ticks = o.ticks ?? 5;
  ctx.lineWidth = Math.max(1, 2 * s);
  for (let i = 0; i <= ticks * 2; i += 1) {
    const y = bottom - ((bottom - top) * i) / (ticks * 2);
    ctx.beginPath();
    ctx.moveTo(cx + tubeW / 2 + 6 * s, y);
    ctx.lineTo(cx + tubeW / 2 + (i % 2 ? 14 : 24) * s, y);
    ctx.stroke();
  }
  ctx.restore();
  return { fillY: fillTop, tube: { x: cx - tubeW / 2, y: r.y, w: tubeW, h: r.h } };
}
