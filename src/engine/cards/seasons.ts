/**
 * SEASONS — "The Seasons". Month totals as a rainfall ring (bars on wide): the rainy season
 * (best month) lights up, and Mote naps on the dry spell (quiet month).
 */
import { drawMascot, mascotBounds } from "@/engine/art/mascots";
import { MONTH_LABEL } from "@/lib/wrap/stats";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  cardLayout,
  clamp,
  drawText,
  easeOutBack,
  element,
  fitBlock,
  footer,
  formatInt,
  handNote,
  monoLabel,
  monthBars,
  monthRing,
  paperBackground,
  pick,
  riso,
  span,
  splitH,
  splitV,
  weatherIcon,
  weatherKind,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, title: 0.15, chart: 0.35, light: 1.55, center: 1.3, note: 1.85, copy: 1.5, dry: 1.9, mascot: 2.05, footer: 0.4 };
const CHART_IN = 1.3;

type Lo = {
  header: Rect;
  footer: Rect;
  title: Rect;
  chart: Rect;
  copy: Rect;
  ring: boolean;
};

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const g = L.gap;
  if (rc.aspect === "tall") {
    const story = rc.h / rc.w > 1.6;
    const [title, chart, copy] = splitV(body, [{ px: (story ? 150 : 120) * s }, 1, { px: body.h * (story ? 0.21 : 0.19) }], g);
    return { header: L.header, footer: L.footer, title, chart, copy, ring: true };
  }
  if (rc.aspect === "square") {
    const [title, row] = splitV(body, [{ px: 110 * s }, 1], g);
    const [chart, copy] = splitH(row, [0.6, 0.4], g);
    return { header: L.header, footer: L.footer, title, chart, copy, ring: true };
  }
  const [left, copy] = splitH(body, [0.62, 0.38], g * 1.6);
  const [title, chart] = splitV(left, [{ px: (rc.format.id === "og" ? 110 : 140) * s }, 1], g * 0.6);
  return { header: L.header, footer: L.footer, title, chart, copy, ring: false };
}

function drawTitle(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 20, wide: 20 });
  withRise(rc, T.title, 0, () => monoLabel(rc, `Monthly rainfall · ${rc.year.year}`, r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600, maxWidth: r.w }));
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 96, square: 72, wide: 84 }), minSize: 30, color: palette.ink };
  const top = r.y + ks * s * 1.9;
  const b = fitBlock(rc, "The Seasons", st, r.w, r.y + r.h - top, 1);
  withRise(rc, T.title, 1, () => drawText(rc, b.lines[0], r.x - b.size * s * 0.02, top + b.size * s * 0.82, { ...st, size: b.size }));
}

/** Ring geometry for a chart rect (leaves room around it for the note and the napping cloud). */
function ringGeo(rc: RenderContext, r: Rect) {
  const radius = Math.min(r.w * 0.47, r.h * 0.47);
  return { cx: r.x + r.w / 2, cy: r.y + r.h / 2, radius };
}

const angleOf = (i: number) => -Math.PI / 2 + ((i + 0.5) / 12) * Math.PI * 2;

/** Bar geometry, mirroring monthBars' column layout, so the mascot can sit on a bar. */
function barTop(rc: RenderContext, r: Rect, i: number) {
  const s = rc.s;
  const months = rc.year.months;
  const max = Math.max(0, ...months.map((m) => m.total));
  const pitch = r.w / 12;
  const labelPx = clamp(pitch * 0.36, 11 * s, 20 * s);
  const base = r.y + r.h - labelPx * 1.8;
  const top = r.y + labelPx * 1.6;
  const frac = max ? months[i].total / max : 0;
  return { x: r.x + i * pitch + pitch / 2, y: base - Math.max(5 * s, (base - top) * frac), pitch };
}

function drawChart(rc: RenderContext, lo: Lo) {
  const { ctx, s, palette } = rc;
  const y = rc.year;
  const best = y.bestMonth;
  const k = appear(rc, T.chart, CHART_IN, (p) => p);
  const light = easeOutBack(span(rc.t, T.light, 0.6));
  const r = lo.chart;
  if (lo.ring) {
    const { cx, cy, radius } = ringGeo(rc, r);
    // The rainy season's glow, behind the ring.
    if (best && light > 0) {
      const a = angleOf(best.index);
      const gx = cx + Math.cos(a) * radius * 0.62;
      const gy = cy + Math.sin(a) * radius * 0.62;
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius * 0.7);
      g.addColorStop(0, alpha(palette.accents[3], (palette.dark ? 0.45 : 0.6) * clamp(light)));
      g.addColorStop(1, alpha(palette.accents[3], 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - radius * 1.4, cy - radius * 1.4, radius * 2.8, radius * 2.8);
    }
    monthRing(rc, y.months, cx, cy, radius, { appear: k, highlight: best ? best.index : null });
    // Centre: the rainy season's pictogram and name.
    withRise(rc, T.center, 0, () => {
      const inner = radius * 0.38;
      const max = Math.max(0, ...y.months.map((m) => m.total));
      weatherIcon(ctx, best ? weatherKind(best.total / (max || 1)) : "sun", cx, cy - inner * 0.38, inner * 0.62, palette);
      const name = best ? best.label : "Clear";
      drawText(rc, name, cx, cy + inner * 0.36, { family: "display", size: (inner * 0.36) / s, color: palette.ink, align: "center", maxWidth: inner * 1.6 });
      monoLabel(rc, best ? "Rainy season" : "All year", cx, cy + inner * 0.66, { size: clamp((inner * 0.11) / s, 10, 16), align: "center", color: palette.inkSoft, weight: 600 });
    });
    if (best && best.total > 0) {
      const a = angleOf(best.index);
      const ex = cx + Math.cos(a) * radius * 0.86;
      const ey = cy + Math.sin(a) * radius * 0.86;
      const right = Math.cos(a) >= 0;
      const nx = clamp(ex + (right ? 1 : -1) * radius * 0.28, r.x + 120 * s, r.x + r.w - 120 * s);
      const ny = clamp(ey + (Math.sin(a) >= 0 ? 1 : -1) * radius * 0.18, r.y + 30 * s, r.y + r.h - 10 * s);
      handNote(rc, `${formatInt(best.total)} drops`, nx, ny, { size: pick(rc, { tall: 32, square: 26, wide: 28 }), color: palette.accentText, align: right ? "left" : "right", start: T.note, arrow: { x: ex, y: ey, bend: right ? -0.3 : 0.3 } });
    }
    return;
  }
  monthBars(rc, y.months, r, { appear: k, highlight: best ? best.index : null });
  if (best && light > 0) {
    const b = barTop(rc, r, best.index);
    riso(rc, [alpha(palette.accents[3], 0.9)], (ink) => {
      ctx.save();
      ctx.globalAlpha *= clamp(light);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4 * s;
      ctx.lineCap = "round";
      for (let i = 0; i < 5; i += 1) {
        const a = -Math.PI / 2 + (i - 2) * 0.42;
        const r0 = b.pitch * 0.42;
        const r1 = r0 + b.pitch * 0.22 * light;
        ctx.beginPath();
        ctx.moveTo(b.x + Math.cos(a) * r0, b.y - 34 * s + Math.sin(a) * r0);
        ctx.lineTo(b.x + Math.cos(a) * r1, b.y - 34 * s + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
    });
  }
}

/** Where the napping cloud sits: on the quiet month's segment (ring) or bar. */
function mascotSpot(rc: RenderContext, lo: Lo) {
  const q = rc.year.quietMonth;
  const best = rc.year.bestMonth;
  if (!q || !best || q.index === best.index) return null;
  const s = rc.s;
  if (lo.ring) {
    const { cx, cy, radius } = ringGeo(rc, lo.chart);
    // Nap on the quiet month's own (short) segment, inside the ring of month labels.
    const size = clamp(radius * 0.2, 44 * s, 96 * s);
    const box = mascotBounds("mote", size);
    const a = angleOf(q.index);
    const d = radius * 0.4 + box.h * 0.62;
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d + box.h * 0.5;
    return { x, y, size };
  }
  const b = barTop(rc, lo.chart, q.index);
  const size = clamp(b.pitch * 0.5, 40 * s, 80 * s);
  return { x: b.x, y: b.y - 4 * s, size };
}

function drawCopy(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const y = rc.year;
  const best = y.bestMonth;
  const q = y.quietMonth;
  const head = best ? `Rainy season: ${best.label}.` : "No rainy season this year.";
  const sub = !best
    ? "Clear skies, every month. The island sunbathed."
    : q && q.index !== best.index
      ? `Dry spell: ${MONTH_LABEL[q.index]}. ${q.total === 0 ? "Not a drop. " : ""}Even clouds take PTO.`
      : "One wet month, and the rest was sunshine.";
  const wide = rc.aspect === "wide";
  const headSt: TextStyle = { family: "display", size: pick(rc, { tall: 72, square: 50, wide: 62 }), minSize: 24, lineHeight: 1.05, color: palette.ink };
  const hb = fitBlock(rc, head, headSt, r.w, r.h * 0.46, rc.aspect === "tall" ? 2 : 3);
  let cy = r.y + (wide ? r.h * 0.18 : 0) + hb.size * s * 0.86;
  hb.lines.forEach((line, i) => withRise(rc, T.copy, i, () => drawText(rc, line, r.x, cy + i * hb.lineHeight, { ...headSt, size: hb.size })));
  cy += (hb.lines.length - 1) * hb.lineHeight + hb.size * s * 0.3;
  const bodySt: TextStyle = { family: "body", size: pick(rc, { tall: 36, square: 28, wide: 32 }), minSize: 16, weight: 500, lineHeight: 1.22, color: palette.ink };
  cy += bodySt.size * s * 1.25;
  const bb = fitBlock(rc, sub, bodySt, r.w, Math.max(bodySt.size * s, r.y + r.h - cy), 3);
  bb.lines.forEach((line, i) => withRise(rc, T.dry, i, () => drawText(rc, line, r.x, cy + i * bb.lineHeight, { ...bodySt, size: bb.size })));
  cy += (bb.lines.length - 1) * bb.lineHeight;
  if (best && cy + 60 * s < r.y + r.h) {
    const share = Math.round(y.monthConcentration * 100);
    withRise(rc, T.dry + 0.2, 0, () => monoLabel(rc, `${share}% of the year's rain fell in ${best.short}`, r.x, cy + 50 * s, { size: pick(rc, { tall: 20, square: 16, wide: 18 }), maxWidth: r.w }));
  }
}

export const seasons: CardDef = {
  id: "seasons",
  title: "The Seasons",
  idea: "Month totals as rainfall: the rainy season lights up, the dry spell gets a nap.",
  scope: "year",
  duration: 5.5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Title" },
    { id: "chart", label: "Months" },
    { id: "mascot", label: "Mascot" },
    { id: "copy", label: "Forecast copy" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 04 · Seasons", start: T.header }));
    element(rc, "title", "Title", lo.title, (r) => drawTitle(rc, r));
    element(rc, "chart", "Months", lo.chart, () => drawChart(rc, lo));
    const spot = rc.options.show.mascot ? mascotSpot(rc, lo) : null;
    if (spot) {
      const box = mascotBounds("mote", spot.size);
      element(rc, "mascot", "Mascot", { x: spot.x - box.w / 2, y: spot.y - box.h, w: box.w, h: box.h }, () =>
        drawMascot(rc.ctx, "mote", { x: spot.x, y: spot.y, size: spot.size, pose: "sleepy", t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot }),
      );
    }
    element(rc, "copy", "Forecast copy", lo.copy, (r) => drawCopy(rc, r));
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate IV · ${formatInt(rc.year.total)} drops in 12 months`, start: T.footer }));
  },
};
