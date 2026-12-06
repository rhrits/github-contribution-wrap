/**
 * WEEKDAYS — "Weekend Weather". The year read by day of the week: a 7-day forecast (bars with
 * weather pictograms, the weekend shaded) and the 12 × 7 day-wise heatmap underneath it.
 * The reveal: the stormiest weekday lands in giant type while its bar lights up.
 */
import { drawMascot, mascotBounds, type MascotPose } from "@/engine/art/mascots";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  cardLayout,
  cascadeText,
  clamp,
  drawText,
  element,
  fitBlock,
  handNote,
  footer,
  heatAt,
  inset,
  measureText,
  mix,
  monoLabel,
  paperBackground,
  paperSheet,
  pick,
  risoFill,
  roundRectPath,
  splitH,
  splitV,
  weekdayBars,
  weekdayMonthMatrix,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, kicker: 0.15, day: 0.25, rest: 0.7, board: 0.35, bars: 0.5, weekend: 1.25, copy: 1.35, matrix: 0.95, mascot: 1.6, footer: 0.4 };

type Lo = {
  header: Rect;
  footer: Rect;
  headline: Rect;
  copy: Rect;
  board: Rect;
  matrix: Rect;
  mascot: { x: number; y: number; size: number } | null;
};

const dayWord = (rc: RenderContext) => (rc.year.total > 0 && rc.year.bestWeekday ? `${rc.year.bestWeekday.label}s` : "Every day");
const restWord = (rc: RenderContext) => (rc.year.total > 0 && rc.year.bestWeekday ? "were your stormiest." : "was clear and calm.");
const weekendPct = (rc: RenderContext) => Math.round(clamp(rc.year.weekendShare) * 100);

function weekendCopy(rc: RenderContext) {
  if (rc.year.total === 0) return "Not a cloud on the weekends either.";
  const pct = weekendPct(rc);
  if (pct === 0) return "0% of your rain fell on weekends. Bone dry.";
  return `${pct}% of your rain fell on weekends.`;
}

function pipPose(rc: RenderContext): MascotPose {
  if (rc.year.total === 0) return "sleepy";
  const pct = weekendPct(rc);
  if (pct >= 35) return "cool";
  if (pct <= 8) return "proud";
  return "happy";
}

const daySize = (rc: RenderContext) => pick(rc, { tall: 150, square: 120, wide: 150 });
const restSize = (rc: RenderContext) => pick(rc, { tall: 58, square: 48, wide: 58 });
const kickSize = (rc: RenderContext) => pick(rc, { tall: 22, square: 20, wide: 20 });

/** Height the headline block needs at width w (kicker + day word + rest line). */
function headlineHeight(rc: RenderContext, w: number, maxH: number) {
  const s = rc.s;
  const kick = kickSize(rc) * s * 2;
  const day = fitBlock(rc, dayWord(rc), { family: "display", size: daySize(rc), minSize: 40, lineHeight: 0.95 }, w, maxH * 0.6, 1);
  const rest = fitBlock(rc, restWord(rc), { family: "display", size: restSize(rc), minSize: 24, lineHeight: 1.05 }, w, maxH * 0.3, 2);
  return Math.min(maxH, kick + day.size * s * 1.02 + rest.height + 18 * s);
}

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const gap = L.gap;
  const mSize = pick(rc, { tall: 118, square: 118, wide: 110 }) * s;
  let headline: Rect;
  let copy: Rect;
  let board: Rect;
  let matrix: Rect;
  let mascot: Lo["mascot"] = null;
  // Story stacks the two marks; 4:5 and 1:1 set them side by side (the matrix turns vertical).
  if (rc.aspect === "tall" && rc.h / rc.w > 1.5) {
    const copyH = 64 * s;
    const hh = headlineHeight(rc, body.w, body.h * 0.3);
    [headline, copy, board, matrix] = splitV(body, [{ px: hh }, { px: copyH }, 1, 1.2], gap * 0.8);
    if (rc.options.show.mascot) mascot = { x: body.x + body.w - mSize * 0.62, y: copy.y + copy.h, size: mSize };
  } else if (rc.aspect !== "wide") {
    const copyH = 52 * s;
    const hh = headlineHeight(rc, body.w * 0.78, body.h * 0.3);
    let row: Rect;
    [headline, copy, row] = splitV(body, [{ px: hh }, { px: copyH }, 1], gap * 0.7);
    [board, matrix] = splitH(row, [1.25, 1], gap);
    if (rc.options.show.mascot) mascot = { x: body.x + body.w - mSize * 0.7, y: headline.y + headline.h * 0.98, size: mSize };
  } else {
    const [left, right] = splitH(body, [0.42, 0.58], gap * 2);
    const copyH = 70 * s;
    const hh = headlineHeight(rc, left.w, left.h * 0.4);
    [headline, copy, matrix] = splitV(left, [{ px: hh }, { px: copyH }, 1], gap * 0.8);
    board = right;
    if (rc.options.show.mascot) mascot = { x: left.x + left.w - mSize * 0.6, y: copy.y + copy.h, size: mSize };
  }
  return { header: L.header, footer: L.footer, headline, copy, board, matrix, mascot };
}

function drawHeadline(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ks = kickSize(rc);
  withRise(rc, T.kicker, 0, () => monoLabel(rc, "Weekend weather · stormiest weekday", r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600, maxWidth: r.w }));
  const dayStyle: TextStyle = { family: "display", size: daySize(rc), minSize: 40, lineHeight: 0.95, color: palette.ink };
  const day = fitBlock(rc, dayWord(rc), dayStyle, r.w, r.h * 0.6, 1);
  const dayBase = r.y + ks * s * 2 + day.size * s * 0.82;
  // Highlighter swash under the weekday (on night stock: an underline).
  const sw = appear(rc, T.day + 0.45, 0.6);
  if (sw > 0) {
    const w = measureText(rc, day.lines[0], { ...dayStyle, size: day.size });
    const ds = day.size * s;
    const swash = palette.dark ? { x: r.x - 4 * s, y: dayBase + ds * 0.08, w: (w + 8 * s) * sw, h: ds * 0.12 } : { x: r.x - 8 * s, y: dayBase - ds * 0.36, w: (w + 16 * s) * sw, h: ds * 0.42 };
    risoFill(rc, swash, [alpha(palette.accents[3], 0.85), alpha(palette.accents[0], 0.3)], { radius: 6 * s, speckle: 0.04 });
  }
  cascadeText(rc, day.lines[0], r.x - day.size * s * 0.02, dayBase, { ...dayStyle, size: day.size }, T.day);
  const restStyle: TextStyle = { family: "display", size: restSize(rc), minSize: 24, lineHeight: 1.05, color: palette.ink };
  const rest = fitBlock(rc, restWord(rc), restStyle, r.w, r.y + r.h - dayBase, 2);
  rest.lines.forEach((line, i) =>
    withRise(rc, T.rest, i, () => drawText(rc, line, r.x, dayBase + rest.size * s * 1.2 + i * rest.lineHeight, { ...restStyle, size: rest.size })),
  );
}

function drawCopy(rc: RenderContext, r: Rect, maxW: number) {
  const { s, palette } = rc;
  const st: TextStyle = { family: "body", size: pick(rc, { tall: 34, square: 30, wide: 36 }), minSize: 16, weight: 500, lineHeight: 1.2, color: palette.ink };
  const block = fitBlock(rc, weekendCopy(rc), st, maxW, r.h, 2);
  const top = r.y + (r.h - block.height) / 2 + block.size * s * 0.8;
  block.lines.forEach((line, i) => withRise(rc, T.copy, i, () => drawText(rc, line, r.x, top + i * block.lineHeight, { ...st, size: block.size })));
}

/** The 7-day forecast printed on a pinned sheet, weekend columns shaded. */
function drawBoard(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.board, 0.8);
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.5);
  paperSheet(rc, r, { torn: { bottom: true }, color: palette.dark ? palette.bgShade : mix(palette.bg, "#FFFDF7", 0.6) });
  const pad = pick(rc, { tall: 30, square: 24, wide: 28 }) * s;
  const inner = inset(r, { x: pad, top: pad * 0.9, bottom: pad * 0.7 });
  const titleSize = pick(rc, { tall: 18, square: 15, wide: 16 });
  monoLabel(rc, "7-day forecast", inner.x, inner.y + titleSize * s, { size: titleSize, weight: 700, color: palette.ink });
  if (rc.year.total > 0) {
    monoLabel(rc, "contributions by weekday", inner.x + inner.w, inner.y + titleSize * s, { size: titleSize * 0.85, align: "right", maxWidth: inner.w * 0.5 });
  }
  const label = rc.year.total > 0 && rc.year.bestWeekday ? "Stormiest" : "";
  const tagH = 26 * s;
  let chart = inset(inner, { top: titleSize * s * 2.4 + 30 * s, bottom: tagH });
  if (rc.year.total === 0) {
    // Nothing to stack: keep the suns low and say so by hand above them.
    const note = chart.h * 0.42;
    handNote(rc, "Seven sunny days. Not a drop.", chart.x + chart.w * 0.36, chart.y + note * 0.55, { size: pick(rc, { tall: 34, square: 28, wide: 34 }), align: "center", start: T.weekend, maxWidth: chart.w * 0.62 });
    chart = inset(chart, { top: note });
  }
  // Weekend band behind Sat + Sun (Monday-first order → the last two columns).
  const pitch = chart.w / 7;
  const bandTop = inner.y + titleSize * s * 1.9;
  const band = { x: chart.x + pitch * 5 + 2 * s, y: bandTop, w: pitch * 2 - 4 * s, h: chart.y + chart.h + tagH - bandTop };
  const wk = appear(rc, T.weekend, 0.6);
  if (wk > 0) {
    ctx.save();
    ctx.globalAlpha *= wk;
    const path = roundRectPath(band, 12 * s);
    ctx.fillStyle = alpha(palette.accents[2], palette.dark ? 0.16 : 0.1);
    ctx.fill(path);
    ctx.setLineDash([5 * s, 6 * s]);
    ctx.strokeStyle = alpha(palette.accents[2], 0.6);
    ctx.lineWidth = Math.max(1, 2 * s);
    ctx.stroke(path);
    ctx.restore();
  }
  const best = rc.year.total > 0 ? rc.year.bestWeekday?.index ?? null : null;
  const out = weekdayBars(rc, rc.year.weekdays, chart, { appear: appear(rc, T.bars, 1.6), highlight: best });
  if (wk > 0) {
    ctx.save();
    ctx.globalAlpha *= wk;
    monoLabel(rc, "Weekend", band.x + band.w / 2, band.y + band.h - 9 * s, { size: Math.min(14, titleSize * 0.8), align: "center", color: palette.accents[2], weight: 700 });
    ctx.restore();
  }
  // "Stormiest" flag above the lit bar.
  if (best !== null && label) {
    const order = [1, 2, 3, 4, 5, 6, 0];
    const bar = out.bars[order.indexOf(best)];
    const p = appear(rc, T.weekend + 0.15, 0.5);
    if (bar && p > 0) {
      ctx.save();
      ctx.globalAlpha *= p;
      const cx = bar.x + bar.w / 2;
      const ly = chart.y - 6 * s - (1 - p) * 10 * s;
      monoLabel(rc, `▼ ${label}`, cx, ly, { size: Math.min(15, titleSize * 0.9), align: "center", color: palette.accentText, weight: 700, maxWidth: pitch * 2.2 });
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawMatrix(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.matrix, 0.5);
  const ts = pick(rc, { tall: 18, square: 15, wide: 16 });
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.5);
  monoLabel(rc, "The year by weekday", r.x, r.y + ts * s, { size: ts, weight: 700, color: palette.ink, maxWidth: r.w * 0.55 });
  // Five-step legend, clear → thunder, right-aligned.
  const sw = ts * s * 0.9;
  const lst = { family: "mono" as const, size: ts * 0.7, tracking: 0.06, uppercase: true };
  const thunderW = measureText(rc, "Thunder", lst);
  const clearW = measureText(rc, "Clear", lst);
  const swW = sw * 5 + 4 * s * 4;
  const legendW = clearW + swW + thunderW + 20 * s;
  const titleW = measureText(rc, "The year by weekday", { family: "mono", size: ts, weight: 700, tracking: 0.06, uppercase: true });
  if (r.w > legendW + titleW + 30 * s) {
    const right = r.x + r.w;
    const base = r.y + ts * s * 0.95;
    monoLabel(rc, "Thunder", right, base, { size: ts * 0.7, align: "right" });
    const sx = right - thunderW - 10 * s - swW;
    for (let i = 0; i < 5; i += 1) {
      ctx.fillStyle = heatAt(palette, i / 4);
      ctx.fill(roundRectPath({ x: sx + i * (sw + 4 * s), y: base - sw * 0.85, w: sw, h: sw }, 3 * s));
    }
    monoLabel(rc, "Clear", sx - 10 * s, base, { size: ts * 0.7, align: "right" });
  }
  ctx.restore();
  const sideBySide = rc.aspect !== "wide" && rc.h / rc.w <= 1.5;
  weekdayMonthMatrix(rc, rc.year, inset(r, { top: ts * s * 1.9 }), { appear: appear(rc, T.matrix, 1.4), values: rc.format.id !== "og", orientation: sideBySide ? "vertical" : "horizontal" });
}

function drawPip(rc: RenderContext, m: NonNullable<Lo["mascot"]>) {
  drawMascot(rc.ctx, "pip", { x: m.x, y: m.y, size: m.size, pose: pipPose(rc), t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot });
}

export const weekdays: CardDef = {
  id: "weekdays",
  title: "Weekend Weather",
  idea: "Your week as a 7-day forecast: the stormiest weekday and how much rain fell on weekends.",
  scope: "year",
  duration: 6,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "headline", label: "Headline" },
    { id: "copy", label: "Weekend share" },
    { id: "forecast", label: "7-day forecast" },
    { id: "matrix", label: "Day-wise heatmap" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 08 · Weekends", start: T.header }));
    element(rc, "forecast", "7-day forecast", lo.board, (r) => drawBoard(rc, r));
    element(rc, "matrix", "Day-wise heatmap", lo.matrix, (r) => drawMatrix(rc, r));
    element(rc, "headline", "Headline", lo.headline, (r) => drawHeadline(rc, r));
    const copyW = lo.mascot && lo.mascot.y >= lo.copy.y + lo.copy.h - 1 ? lo.copy.w - lo.mascot.size * 1.6 : lo.copy.w;
    element(rc, "copy", "Weekend share", lo.copy, (r) => drawCopy(rc, r, copyW));
    if (lo.mascot) {
      const m = lo.mascot;
      const box = mascotBounds("pip", m.size);
      element(rc, "mascot", "Mascot", { x: m.x - box.w / 2, y: m.y - box.h, w: box.w, h: box.h }, () => drawPip(rc, m));
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate VIII · ${weekendPct(rc)}% weekend`, start: T.footer }));
  },
};
