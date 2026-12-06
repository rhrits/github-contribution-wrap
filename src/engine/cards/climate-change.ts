/**
 * CLIMATE CHANGE — year over year. Every year on record as a warming stripe (coloured by its total)
 * with the yearly line drawn across them; the biggest single jump gets a handwritten note and an
 * arrow. Copy: "From {firstYearTotal} to {latestTotal}. The planet's warming. So are you."
 * (kind variant when it went down: "Seasons change. So do priorities.")
 */
import { drawMascot, mascotBounds, type MascotId, type MascotPose } from "@/engine/art/mascots";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  almanacHeader,
  appear,
  cardLayout,
  clamp,
  countUp,
  drawText,
  element,
  fitBlock,
  footer,
  formatInt,
  handNote,
  heatAt,
  monoLabel,
  paperBackground,
  pick,
  speckle,
  speechBubble,
  weatherIcon,
  weatherKind,
  splitH,
  splitV,
  withRise,
  yearLine,
  type TextStyle,
} from "../core";
import { CLIMATE_ISSUE } from "./lifetime";

const T = { header: 0.05, kicker: 0.15, head: 0.3, sub: 0.95, chart: 0.5, note: 1.8, mascot: 1.4, bubble: 2.0, footer: 0.4 };

type Trend = "warming" | "cooling" | "steady" | "calm";

type Climate = {
  first: { year: number; total: number };
  latest: { year: number; total: number; inProgress: boolean };
  trend: Trend;
  jump: { year: number; delta: number } | null;
  perYear: { year: number; total: number }[];
};

function climateOf(rc: RenderContext): Climate {
  const a = rc.data.allTime;
  const perYear = (a.perYear.length ? a.perYear : [...rc.data.years].reverse()).map((y) => ({ year: y.year, total: y.total }));
  const newest = rc.data.years[0] ?? rc.year;
  const firstActive = perYear.find((y) => y.total > 0) ?? perYear[0] ?? { year: newest.year, total: 0 };
  const latest = { year: newest.year, total: newest.total, inProgress: newest.inProgress };
  let jump: Climate["jump"] = null;
  for (let i = 1; i < perYear.length; i += 1) {
    const delta = perYear[i].total - perYear[i - 1].total;
    if (delta > 0 && (!jump || delta > jump.delta)) jump = { year: perYear[i].year, delta };
  }
  const trend: Trend = !a.total ? "calm" : latest.total > firstActive.total ? "warming" : latest.total < firstActive.total ? "cooling" : "steady";
  return { first: firstActive, latest, trend, jump, perYear };
}

const PUNCH: Record<Trend, string> = {
  warming: "The planet's warming. So are you.",
  cooling: "Seasons change. So do priorities.",
  steady: "Holding steady. Reliable as the tides.",
  calm: "Clear skies, year after year. A stable climate.",
};

const CAST: Record<Trend, { id: MascotId; pose: MascotPose; line: string }> = {
  warming: { id: "ember", pose: "cool", line: "Is it hot in here?" },
  cooling: { id: "mote", pose: "happy", line: "Cooler weather suits you." },
  steady: { id: "pip", pose: "proud", line: "Steady as she goes." },
  calm: { id: "mote", pose: "sleepy", line: "Mild. Lovely." },
};

type Layout = {
  header: Rect;
  footer: Rect;
  title: Rect;
  note: Rect;
  chart: Rect;
  mascot: { x: number; y: number; size: number } | null;
  /** Right edge the subline may use (Mote / Ember stands beside it on tall & square). */
  subRight: number;
};

function layout(rc: RenderContext): Layout {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  let title: Rect;
  let note: Rect;
  let chart: Rect;
  let mascot: Layout["mascot"] = null;
  let subRight: number;
  if (rc.aspect === "wide") {
    const [left, right] = splitH(body, [0.4, 0.6], L.gap * 2);
    title = left;
    [note, chart] = splitV(right, [{ px: clamp(right.h * 0.2, 70 * s, 130 * s) }, 1], L.gap * 0.4);
    subRight = left.x + left.w;
    if (rc.options.show.mascot) {
      const size = 112 * s;
      mascot = { x: left.x + mascotBounds("ember", size).w * 0.5, y: left.y + left.h, size };
    }
  } else {
    const titleH = pick(rc, { tall: clamp(body.h * 0.3, 300 * s, 420 * s), square: body.h * 0.36, wide: 0 });
    [title, note, chart] = splitV(body, [{ px: titleH }, { px: pick(rc, { tall: 110, square: 84, wide: 0 }) * s }, 1], L.gap * 0.5);
    subRight = title.x + title.w;
    if (rc.options.show.mascot) {
      const size = pick(rc, { tall: 120, square: 92, wide: 0 }) * s;
      const b = mascotBounds("ember", size);
      mascot = { x: title.x + title.w - b.w * 0.5, y: title.y + title.h, size };
      subRight = mascot.x - b.w * 0.6;
    }
  }
  return { header: L.header, footer: L.footer, title, note, chart, mascot, subRight };
}

function drawTitle(rc: RenderContext, r: Rect, c: Climate, subRight: number) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 19, wide: 20 });
  const span = c.first.year === c.latest.year ? String(c.latest.year) : `${c.first.year} → ${c.latest.year}${c.latest.inProgress ? " (so far)" : ""}`;
  withRise(rc, T.kicker, 0, () => monoLabel(rc, `Climate change · ${span}`, r.x, r.y + ks * s, { size: ks, weight: 600, color: palette.accentText, maxWidth: r.w }));
  const top = r.y + ks * s * 2;
  const finalHead = `From ${formatInt(c.first.total)} to ${formatInt(c.latest.total)}.`;
  const hs: TextStyle = { family: "display", size: pick(rc, { tall: 120, square: 92, wide: 110 }), minSize: 30, lineHeight: 1.0, color: palette.ink };
  const subSize = pick(rc, { tall: 44, square: 34, wide: 42 });
  const room = r.y + r.h - top - subSize * s * 2.6;
  const hb = fitBlock(rc, finalHead, hs, r.w, room, rc.aspect === "wide" ? 3 : 2);
  // Count both numbers up while keeping the settled line break.
  const live = (line: string) =>
    line
      .replace(formatInt(c.first.total), countUp(rc, c.first.total, T.head + 0.1, formatInt, 1.1))
      .replace(formatInt(c.latest.total), countUp(rc, c.latest.total, T.head + 0.3, formatInt, 1.4));
  hb.lines.forEach((line, i) => withRise(rc, T.head, i, () => drawText(rc, live(line), r.x - hb.size * s * 0.02, top + hb.size * s * 0.84 + i * hb.lineHeight, { ...hs, size: hb.size })));
  const st: TextStyle = { family: "body", size: subSize, minSize: 16, weight: 500, lineHeight: 1.14, color: palette.ink };
  const subTop = top + hb.height + subSize * s * 0.4;
  const sb = fitBlock(rc, PUNCH[c.trend], st, Math.max(120 * s, subRight - r.x), Math.max(subSize * s, r.y + r.h - subTop), rc.aspect === "wide" ? 3 : 2);
  sb.lines.forEach((line, i) => withRise(rc, T.sub, i, () => drawText(rc, line, r.x, subTop + sb.size * s * 0.92 + i * sb.lineHeight, { ...st, size: sb.size })));
}

/** Chart rect → forecast icon row, line plot, warming-stripes band. */
function chartParts(rc: RenderContext, r: Rect, n: number) {
  const { s } = rc;
  const pitch = r.w / Math.max(1, n);
  const icon = clamp(pitch * 0.72, 18 * s, pick(rc, { tall: 64, square: 52, wide: 56 }) * s);
  const band = clamp(r.h * 0.16, 26 * s, 90 * s);
  const [icons, line, stripes] = splitV(r, [{ px: icon * 1.1 }, 1, { px: band }], 6 * s);
  return { icons, line, stripes, icon };
}

/** Warming stripes: one band per year, coloured by its total, sweeping in left to right. */
function drawStripes(rc: RenderContext, r: Rect, c: Climate, xs: number[], p: number) {
  const { ctx, s, palette } = rc;
  const max = Math.max(1, ...c.perYear.map((y) => y.total));
  const n = xs.length;
  const path = new Path2D();
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w * clamp(p * 1.2), r.h);
  ctx.clip();
  xs.forEach((x, i) => {
    const x0 = i === 0 ? r.x : (xs[i - 1] + x) / 2;
    const x1 = i === n - 1 ? r.x + r.w : (x + xs[i + 1]) / 2;
    const v = c.perYear[i].total / max;
    ctx.fillStyle = v > 0 ? heatAt(palette, 0.08 + v * 0.92) : palette.heat[0];
    ctx.fillRect(x0, r.y, x1 - x0 + 0.5, r.h);
    path.rect(x0, r.y, x1 - x0 + 0.5, r.h);
  });
  ctx.restore();
  speckle(rc, path, r, { density: 0.02 });
  ctx.save();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

/** One forecast pictogram per year above its point. */
function drawForecastRow(rc: RenderContext, r: Rect, c: Climate, xs: number[], size: number) {
  const { ctx, palette } = rc;
  const max = Math.max(0, ...c.perYear.map((y) => y.total));
  const every = Math.max(1, Math.ceil((size * 1.05 * xs.length) / Math.max(1, r.w)));
  xs.forEach((x, i) => {
    if (i % every !== 0 && i !== xs.length - 1) return;
    const a = appear(rc, T.chart + 0.4 + (i / Math.max(1, xs.length)) * 0.9, 0.5);
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha *= a;
    weatherIcon(ctx, weatherKind(max ? c.perYear[i].total / max : 0), x, r.y + r.h / 2 + (1 - a) * 10 * rc.s, size, palette);
    ctx.restore();
  });
}

export const climateChange: CardDef = {
  id: "climate-change",
  title: "Climate Change",
  idea: "How your climate shifted year over year, from your first season to your latest.",
  scope: "alltime",
  duration: 6,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "From → to" },
    { id: "chart", label: "Warming stripes" },
    { id: "note", label: "Biggest jump note" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    const c = climateOf(rc);
    const { ctx, s, palette } = rc;
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { issue: CLIMATE_ISSUE, right: "No. 04 · Climate", start: T.header }));
    element(rc, "title", "From → to", lo.title, (r) => drawTitle(rc, r, c, lo.subRight));

    const hot = c.jump?.year ?? null;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 0, 0);
    ctx.clip();
    const parts = chartParts(rc, lo.chart, c.perYear.length);
    const dry = yearLine(rc, c.perYear, parts.line, { highlightYear: hot, color: palette.ink });
    ctx.restore();
    const target = dry.points.find((p) => p.year === hot) ?? null;

    element(rc, "chart", "Warming stripes", lo.chart, () => {
      const p = appear(rc, T.chart, 1.5);
      const xs = dry.points.map((q) => q.x);
      drawForecastRow(rc, parts.icons, c, xs, parts.icon);
      yearLine(rc, c.perYear, parts.line, { appear: p, highlightYear: hot, color: palette.accentText });
      drawStripes(rc, parts.stripes, c, xs, p);
    });

    // Without a jump to point at, the note moves into the calm, empty plot.
    const noteRect = c.jump && target ? lo.note : { x: parts.line.x + parts.line.w * 0.1, y: parts.line.y + parts.line.h * 0.3, w: parts.line.w * 0.8, h: parts.line.h * 0.3 };
    element(rc, "note", "Biggest jump note", noteRect, (r) => {
      const size = pick(rc, { tall: 32, square: 26, wide: 28 });
      if (c.jump && target) {
        const text = `+${formatInt(c.jump.delta)} in ${c.jump.year}. The big warm-up!`;
        // The note sits on the opposite side of its point so the arrow has room to travel.
        const leftSide = target.x > r.x + r.w * 0.5;
        const x = leftSide ? r.x : r.x + r.w;
        handNote(rc, text, x, r.y + size * s * 1.1, {
          size,
          align: leftSide ? "left" : "right",
          maxWidth: r.w * 0.62,
          color: palette.accentText,
          start: T.note,
          arrow: { x: target.x + (leftSide ? -8 : 8) * s, y: target.y - 14 * s, bend: leftSide ? -0.3 : 0.3 },
        });
      } else {
        const text = c.trend === "calm" ? "No jumps, no drops. Just calm." : "No big jumps. A gentle climate.";
        handNote(rc, text, r.x + r.w / 2, r.y + r.h * 0.45, { size: size * 1.2, align: "center", maxWidth: r.w, color: palette.accentText, start: T.note });
      }
    });

    if (lo.mascot) {
      const m = lo.mascot;
      const cast = CAST[c.trend];
      const b = mascotBounds(cast.id, m.size);
      element(rc, "mascot", "Mascot", { x: m.x - b.w / 2, y: m.y - b.h, w: b.w, h: b.h }, () => {
        drawMascot(ctx, cast.id, { x: m.x, y: m.y, size: m.size, pose: cast.pose, t: rc.t, seed: rc.seed, palette, enterAt: T.mascot });
        if (rc.aspect === "wide") {
          speechBubble(rc, cast.line, m.x + b.w * 0.2, m.y - b.h * 0.9, { dir: "right", size: 22, maxWidth: 260 * s, start: T.bubble });
        }
      });
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate IV · ${c.perYear.length} seasons`, start: T.footer }));
  },
};
