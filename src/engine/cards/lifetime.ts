/**
 * LIFETIME — "Lifetime Rainfall". The all-time total as the hero odometer reading as one sentence
 * ("{lifetime} contributions across {activeDays} days."), three taped field slips (longest heatwave
 * with dates, stormiest weekday, years on record) and every year's calendar stacked as one thin
 * heat strip per year, so the whole history reads at a glance like a rain-gauge chart roll.
 *
 * Also exports the all-time furniture shared with the other "Climate Record" cards (record.ts).
 */
import { drawMascot, mascotBounds } from "@/engine/art/mascots";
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
  easeOutExpo,
  element,
  fitBlock,
  footer,
  formatInt,
  handNote,
  heatColor,
  inset,
  measureText,
  monoLabel,
  odometer,
  paperBackground,
  paperSheet,
  pick,
  speckle,
  speechBubble,
  splitH,
  splitV,
  tape,
  withRise,
  type TextStyle,
} from "../core";

/* ------------------------------------------------------------------------------------------------
 * Shared all-time helpers
 * ---------------------------------------------------------------------------------------------- */

/** Masthead line for the all-time story (the default one names the selected year). */
export const CLIMATE_ISSUE = "The Commit Almanac · The Climate Record · Commit Isle";

/** Every year on record, oldest first. */
export const yearsOldestFirst = (rc: RenderContext) => [...rc.data.years].sort((a, b) => a.year - b.year);

/** "Mar 4, 2015". */
export const longDate = (date: string) => formatDay(date, { month: "short", day: "numeric", year: "numeric" });

/** "Mar 4 – Jun 9, 2023" (or across years: "Dec 28, 2022 – Jan 9, 2023"). */
export function dateRange(start: string, end: string) {
  if (start === end) return longDate(start);
  if (start.slice(0, 4) === end.slice(0, 4)) return `${formatDay(start)} – ${longDate(end)}`;
  return `${longDate(start)} – ${longDate(end)}`;
}

/** First / last year on record, e.g. "2010–2026" (a single year when they match). */
export function yearSpan(rc: RenderContext) {
  const ys = rc.data.years.map((y) => y.year);
  if (!ys.length) return String(rc.year.year);
  const a = Math.min(...ys);
  const b = Math.max(...ys);
  return a === b ? String(a) : `${a}–${b}`;
}

const dayIndexCache = new WeakMap<YearStats, { day: ContributionDay; doy: number }[]>();

function dayIndex(year: YearStats) {
  let hit = dayIndexCache.get(year);
  if (!hit) {
    const jan1 = Date.UTC(year.year, 0, 1);
    hit = year.days.map((day) => ({ day, doy: Math.round((Date.parse(`${day.date}T00:00:00Z`) - jan1) / 86_400_000) }));
    dayIndexCache.set(year, hit);
  }
  return hit;
}

const MONTH_INITIAL = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/**
 * The all-years heatmap: one thin strip per year (oldest on top), each day a 1/366 slice coloured
 * by its level, aligned by day of year so the seasons line up down the stack. Rows sweep in left to
 * right, staggered by year. Zero years print as a calm pale band.
 */
export function yearStrips(
  rc: RenderContext,
  years: YearStats[],
  r: Rect,
  o: { appear?: number; labels?: boolean; totals?: boolean; axis?: boolean; highlightYear?: number | null; maxPitch?: number } = {},
) {
  const { ctx, s, palette } = rc;
  const progress = o.appear ?? 1;
  const list = years.length ? years : [rc.year];
  const n = list.length;
  const axisH = o.axis === false ? 0 : clamp(r.h * 0.06, 14 * s, 26 * s);
  const avail = (r.h - axisH) / n;
  const labelPx0 = clamp(Math.min(avail, (o.maxPitch ?? 64) * s) * 0.5, 9 * s, 20 * s);
  const labelSt0: TextStyle = { family: "mono", size: labelPx0 / s, weight: 500, color: palette.inkSoft };
  const labelW = o.labels === false ? 0 : measureText(rc, "2026", labelSt0) + labelPx0 * 0.9;
  const totalW = o.totals ? measureText(rc, "00,000", { ...labelSt0, size: (labelPx0 * 0.86) / s }) + labelPx0 * 0.8 : 0;
  const sx = r.x + labelW;
  const sw = Math.max(10, r.w - labelW - totalW);
  // With room for it (few years), every year becomes a full 7-row calendar; otherwise each year
  // is one thin strip with a 1/366 slice per day.
  const colW = sw / 54;
  const cellH = Math.min(colW, (avail * 0.84) / 7);
  const calendar = cellH >= 6 * s;
  const pitch = calendar ? Math.min(avail, (cellH * 7) / 0.84) : Math.min((o.maxPitch ?? 64) * s, avail);
  const labelPx = calendar ? labelPx0 : clamp(pitch * 0.5, 9 * s, 20 * s);
  const labelSt: TextStyle = { ...labelSt0, size: labelPx / s };
  const used = axisH + pitch * n;
  const top = r.y + axisH + (r.h - used) / 2;
  const stripH = calendar ? cellH * 7 : Math.max(2 * s, pitch * (pitch > 18 * s ? 0.7 : 0.78));
  const dayW = sw / 366;

  if (axisH) {
    ctx.save();
    ctx.globalAlpha *= clamp(progress * 3);
    MONTH_START.forEach((d, m) => {
      const x = sx + d * dayW;
      drawText(rc, MONTH_INITIAL[m], x + dayW * 15, top - axisH * 0.35, { family: "mono", size: Math.min(16, (axisH * 0.62) / s), weight: 500, color: palette.inkSoft, align: "center" });
      if (m && !calendar) {
        ctx.fillStyle = alpha(palette.ink, 0.14);
        ctx.fillRect(x, top - axisH * 0.15, Math.max(1, s), pitch * n + axisH * 0.15);
      }
    });
    ctx.restore();
  }

  const levels = palette.heat.map(() => new Path2D());
  const all = new Path2D();
  const rows: { year: number; y: number; h: number }[] = [];
  list.forEach((year, i) => {
    const y = top + i * pitch + (pitch - stripH) / 2;
    rows.push({ year: year.year, y, h: stripH });
    const k = easeOutExpo(clamp(progress * (1 + n * 0.05) - i * 0.05));
    if (k <= 0) return;
    const limit = sx + sw * k;
    const index = dayIndex(year);
    if (!index.length) return;
    if (calendar) {
      const wd0 = new Date(Date.UTC(year.year, 0, 1)).getUTCDay();
      const cw = colW * 0.82;
      const ch = cellH * 0.82;
      for (const { day, doy } of index) {
        const slot = doy + wd0;
        const x = sx + Math.floor(slot / 7) * colW;
        if (x >= limit) break;
        const cy = y + (slot % 7) * cellH;
        levels[Math.max(0, Math.min(4, day.level))].rect(x, cy, cw, ch);
        all.rect(x, cy, cw, ch);
      }
      return;
    }
    const first = sx + index[0].doy * dayW;
    const last = Math.min(limit, sx + (index[index.length - 1].doy + 1) * dayW);
    if (last > first) {
      levels[0].rect(first, y, last - first, stripH);
      all.rect(first, y, last - first, stripH);
    }
    for (const { day, doy } of index) {
      if (day.level <= 0) continue;
      const x = sx + doy * dayW;
      if (x >= limit) break;
      levels[Math.min(4, day.level)].rect(x, y, dayW + 0.6, stripH);
    }
  });
  ctx.save();
  levels.forEach((path, level) => {
    ctx.fillStyle = heatColor(palette, level);
    ctx.fill(path);
  });
  ctx.restore();
  speckle(rc, all, { x: sx, y: top, w: sw, h: pitch * n }, { density: 0.03 });

  if (o.labels !== false || o.totals) {
    rows.forEach((row, i) => {
      const a = clamp(progress * (1 + n * 0.05) * 1.6 - i * 0.05);
      if (a <= 0) return;
      const hot = o.highlightYear === row.year;
      const my = row.y + row.h / 2;
      ctx.save();
      ctx.globalAlpha *= a;
      if (o.labels !== false) {
        drawText(rc, String(row.year), r.x, my, { ...labelSt, baseline: "middle", weight: hot ? 700 : 500, color: hot ? palette.accentText : palette.inkSoft });
      }
      if (o.totals) {
        const total = list[i].total;
        drawText(rc, formatInt(total), r.x + r.w, my, { ...labelSt, size: (labelPx * 0.86) / s, baseline: "middle", align: "right", weight: hot ? 700 : 500, color: hot ? palette.accentText : total ? palette.ink : palette.inkSoft });
      }
      ctx.restore();
    });
  }
  return { rows, strip: { x: sx, y: top, w: sw, h: pitch * n }, pitch };
}

/* ------------------------------------------------------------------------------------------------
 * The card
 * ---------------------------------------------------------------------------------------------- */

const T = { header: 0.05, kicker: 0.15, total: 0.3, copy: 0.9, slips: 1.05, strips: 0.55, mascot: 1.35, bubble: 1.85, footer: 0.4 };

type Slip = { label: string; value: string; note: string };

function slipsOf(rc: RenderContext): Slip[] {
  const a = rc.data.allTime;
  const st = a.longestStreak;
  const years = rc.data.years.length;
  const streak: Slip = st.length && st.start && st.end
    ? { label: "Longest heatwave", value: `${formatInt(st.length)} day${st.length === 1 ? "" : "s"}`, note: dateRange(st.start, st.end) }
    : { label: "Longest heatwave", value: "Not yet", note: "The kiln is still cold" };
  const day: Slip = a.bestWeekday && a.bestWeekday.total > 0
    ? { label: "Stormiest weekday", value: `${a.bestWeekday.label}s`, note: `${formatInt(a.bestWeekday.total)} all-time` }
    : { label: "Stormiest weekday", value: "None", note: "Every day was calm" };
  const span = yearSpan(rc);
  const rec: Slip = { label: "On record", value: `${years} year${years === 1 ? "" : "s"}`, note: span };
  return [streak, day, rec];
}

type LifetimeLayout = {
  header: Rect;
  footer: Rect;
  hero: Rect;
  slips: Rect[];
  strips: Rect;
  mascot: { x: number; y: number; size: number } | null;
};

function layout(rc: RenderContext): LifetimeLayout {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  let hero: Rect;
  let slipsBox: Rect;
  let strips: Rect;
  let slips: Rect[];
  if (rc.aspect === "tall") {
    const heroH = clamp(body.h * 0.34, 260 * s, 440 * s);
    const slipH = clamp(body.h * 0.15, 150 * s, 200 * s);
    [hero, slipsBox, strips] = splitV(body, [{ px: heroH }, { px: slipH }, 1], L.gap * 1.1);
    slips = splitH(slipsBox, [1, 1, 1], L.gap * 0.7);
  } else if (rc.aspect === "square") {
    let row: Rect;
    [hero, row] = splitV(body, [{ px: body.h * 0.34 }, 1], L.gap);
    [strips, slipsBox] = splitH(row, [0.64, 0.36], L.gap * 1.2);
    slips = splitV(slipsBox, [1, 1, 1], L.gap * 0.5);
  } else {
    let left: Rect;
    [left, strips] = splitH(body, [0.44, 0.56], L.gap * 2);
    [hero, slipsBox] = splitV(left, [0.62, 0.38], L.gap);
    slips = splitH(slipsBox, [1, 1, 1], L.gap * 0.6);
  }
  // Mote peeks over the top of a field slip (drawn behind it): the last slip on tall / wide, the
  // first one of the side column on square.
  let mascot: LifetimeLayout["mascot"] = null;
  if (rc.options.show.mascot) {
    const size = pick(rc, { tall: 120, square: 92, wide: 100 }) * s;
    const b = mascotBounds("mote", size);
    const slip = rc.aspect === "square" ? slips[0] : slips[2];
    mascot = { x: Math.min(slip.x + slip.w * 0.62, slip.x + slip.w - b.w * 0.5), y: slip.y + b.h * 0.14, size };
  }
  return { header: L.header, footer: L.footer, hero, slips, strips: inset(strips, { top: 4 * s }), mascot };
}

const heroSize = (rc: RenderContext, r: Rect) => Math.min(pick(rc, { tall: 250, square: 190, wide: 210 }), (r.h * 0.56) / rc.s);

/** Right edge available to a text band [y0, y1] that must stay clear of `keepOut`. */
function rightLimit(r: Rect, keepOut: Rect | null, y0: number, y1: number, pad: number) {
  if (!keepOut || keepOut.y > y1 || keepOut.y + keepOut.h < y0) return r.x + r.w;
  return Math.max(r.x + r.w * 0.45, keepOut.x - pad);
}

function drawHero(rc: RenderContext, r: Rect, keepOut: Rect | null) {
  const { s, palette } = rc;
  const a = rc.data.allTime;
  const ks = pick(rc, { tall: 22, square: 19, wide: 20 });
  withRise(rc, T.kicker, 0, () => monoLabel(rc, `Lifetime rainfall · ${yearSpan(rc)}`, r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600, maxWidth: r.w }));
  const size = heroSize(rc, r);
  const numY = r.y + ks * s * 1.9 + size * s * 0.8;
  const numRight = rightLimit(r, keepOut, numY - size * s * 0.75, numY, 14 * s);
  odometer(rc, a.total, r.x - size * s * 0.03, numY, { family: "display", size, color: palette.ink, maxWidth: numRight - r.x }, { start: T.total, duration: 1.6 });
  const copy = a.total
    ? `contributions across ${formatInt(a.activeDays)} day${a.activeDays === 1 ? "" : "s"}.`
    : `contributions so far. ${rc.data.years.length} year${rc.data.years.length === 1 ? "" : "s"} of clear skies.`;
  const cs: TextStyle = { family: "body", size: pick(rc, { tall: 40, square: 32, wide: 36 }), minSize: 16, weight: 500, lineHeight: 1.15, color: palette.ink };
  const top = numY + size * s * 0.18;
  const copyRight = rightLimit(r, keepOut, top, top + cs.size * s * 2.3, 16 * s);
  const block = fitBlock(rc, copy, cs, Math.max(80 * s, copyRight - r.x), Math.max(cs.size * s, r.y + r.h - top), 2);
  block.lines.forEach((line, i) => withRise(rc, T.copy, i, () => drawText(rc, line, r.x, top + block.size * s * 0.95 + i * block.lineHeight, { ...cs, size: block.size })));
}

function drawSlip(rc: RenderContext, r: Rect, slip: Slip, i: number) {
  const { s, palette } = rc;
  withRise(rc, T.slips + i * 0.12, 0, () => {
    paperSheet(rc, r, { torn: { bottom: true }, seed: rc.seed + i * 17, color: palette.dark ? palette.bgShade : "#FFFBF2" });
    tape(rc, r.x + r.w * (0.3 + 0.4 * (i % 2)), r.y + 2 * s, Math.min(r.w * 0.42, 110 * s), i % 2 ? 0.06 : -0.05);
    const pad = clamp(r.w * 0.08, 10 * s, 24 * s);
    const inner = inset(r, { x: pad, top: pad * 1.3, bottom: pad });
    const ls = clamp(Math.min(inner.h * 0.13, inner.w * 0.075) / s, 11, 17);
    const vs = clamp((inner.h * 0.34) / s, 20, pick(rc, { tall: 54, square: 40, wide: 46 }));
    // Label, value and note sit as one block, centred in the slip.
    const blockH = ls * s * 1.6 + vs * s * 0.9 + ls * s * 2.1;
    const y0 = inner.y + Math.max(0, (inner.h - blockH) * 0.45);
    monoLabel(rc, slip.label, inner.x, y0 + ls * s, { size: ls, weight: 600, maxWidth: inner.w, color: palette.inkSoft });
    const vy = y0 + ls * s * 1.6 + vs * s * 0.9;
    drawText(rc, slip.value, inner.x, vy, { family: "display", size: vs, color: palette.ink, maxWidth: inner.w, minSize: 14 });
    drawText(rc, slip.note, inner.x, Math.min(inner.y + inner.h - 2 * s, vy + ls * s * 2.1), { family: "hand", size: ls * 1.15, weight: 600, color: palette.accentText, maxWidth: inner.w, minSize: 9 });
  });
}

export const lifetime: CardDef = {
  id: "lifetime",
  title: "Lifetime Rainfall",
  idea: "Every contribution you ever made as one rainfall total, with every year's calendar stacked underneath.",
  scope: "alltime",
  duration: 5.5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "total", label: "Lifetime total" },
    { id: "streak", label: "Longest heatwave" },
    { id: "weekday", label: "Stormiest weekday" },
    { id: "years", label: "Years on record" },
    { id: "strips", label: "All-years heatmap" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    const { s } = rc;
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { issue: CLIMATE_ISSUE, right: "No. 05 · Rainfall", start: T.header }));
    const m = lo.mascot;
    const mb = m ? mascotBounds("mote", m.size) : null;
    const bubbleSize = pick(rc, { tall: 24, square: 20, wide: 21 });
    const bubbleW = Math.min(240 * s, lo.hero.w * 0.4);
    const line = rc.data.allTime.total ? "That's a lot of rain." : "Clear skies. Bliss.";
    const tip = m && mb ? { x: m.x - mb.w * 0.1, y: m.y - mb.h * 0.86 } : null;
    const bubbleOpts = { dir: "left" as const, size: bubbleSize, maxWidth: bubbleW - 44 * s };
    // Measured without drawing (start = ∞): the number and copy keep clear of Mote's bubble.
    const keepOut = tip ? speechBubble(rc, line, tip.x, tip.y, { ...bubbleOpts, start: Infinity }) : null;
    element(rc, "total", "Lifetime total", lo.hero, (r) => drawHero(rc, r, keepOut));
    if (m && mb && tip) {
      element(rc, "mascot", "Mascot", { x: m.x - mb.w / 2, y: m.y - mb.h, w: mb.w, h: mb.h }, () => {
        drawMascot(rc.ctx, "mote", { x: m.x, y: m.y, size: m.size, pose: rc.data.allTime.total ? "happy" : "sleepy", t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot });
        speechBubble(rc, line, tip.x, tip.y, { ...bubbleOpts, start: T.bubble });
      });
    }
    const slips = slipsOf(rc);
    (["streak", "weekday", "years"] as const).forEach((id, i) => {
      const labels = { streak: "Longest heatwave", weekday: "Stormiest weekday", years: "Years on record" };
      element(rc, id, labels[id], lo.slips[i], (r) => drawSlip(rc, r, slips[i], i));
    });
    const years = yearsOldestFirst(rc);
    const best = rc.data.allTime.bestYear?.year ?? null;
    element(rc, "strips", "All-years heatmap", lo.strips, (r) => {
      const res = yearStrips(rc, years, r, { appear: appear(rc, T.strips, 1.6), totals: r.w > 420 * s, highlightYear: best });
      if (!rc.data.allTime.total) {
        const g = res.strip;
        handNote(rc, "Not a drop on any page yet. Clear skies, every year.", g.x + g.w / 2, g.y + g.h / 2, {
          size: pick(rc, { tall: 34, square: 26, wide: 28 }),
          align: "center",
          maxWidth: g.w * 0.8,
          color: rc.palette.accentText,
          start: T.strips + 1,
        });
      }
    });
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate V · ${formatInt(rc.data.allTime.total)} drops`, start: T.footer }));
  },
};
