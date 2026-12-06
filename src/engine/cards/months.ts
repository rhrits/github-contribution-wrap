/**
 * MONTHS — "Month by Month". The card that walks the video through the year: an almanac flip-pad
 * turns one page per month (equal slices of duration − 1.5 s), each page a mini-calendar, its
 * total counting up and a one-word weather verdict, with a 12-tick rail filling below and Pip
 * walking along it. Stills (PNG) draw a contact sheet of all twelve months instead.
 */
import { drawMascot, mascotBounds, type MascotPose } from "@/engine/art/mascots";
import { WEATHER_WORDS } from "@/lib/wrap/narrative";
import type { MonthStat } from "@/lib/wrap/types";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  cardLayout,
  clamp,
  drawText,
  easeInOut,
  easeOutExpo,
  element,
  fitBlock,
  footer,
  formatInt,
  grid,
  heatColor,
  inset,
  mix,
  monoLabel,
  monthStrip,
  odometer,
  paperBackground,
  paperSheet,
  pick,
  pill,
  roundRectPath,
  splitH,
  splitV,
  stamp,
  weatherIcon,
  withRise,
  type TextStyle,
  type WeatherKind,
} from "../core";

const T = { header: 0.05, title: 0.15, page: 0.2, rail: 0.35, footer: 0.4 };
/** First page turns in at INTRO; the last page holds for the remaining time. */
const INTRO = 0.6;
const ICONS: WeatherKind[] = ["sun", "drizzle", "rain", "storm", "bolt"];

/** Weather level 0-4 of a month relative to the year's wettest month. */
function verdictLevel(m: MonthStat, max: number) {
  if (m.total <= 0 || max <= 0) return 0;
  const v = m.total / max;
  return v < 0.25 ? 1 : v < 0.5 ? 2 : v < 0.8 ? 3 : 4;
}

const notYet = (m: MonthStat) => m.days.length === 0;

function timing(rc: RenderContext) {
  const slice = Math.max(0.3, (rc.duration - 1.5) / 12);
  const flip = Math.min(0.26, slice * 0.38);
  const at = rc.t - INTRO;
  const index = clamp(Math.floor(at / slice), 0, 11);
  const local = at - index * slice;
  const flipP = index < 11 ? easeInOut(clamp((local - (slice - flip)) / flip)) : 0;
  const start = (i: number) => INTRO + i * slice;
  return { slice, flip, index, local, flipP, start, end: INTRO + 12 * slice };
}

type Lo = { header: Rect; footer: Rect; title: Rect; page: Rect; rail: Rect };

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const g = L.gap;
  if (rc.still) {
    const [title, page] = splitV(body, [{ px: pick(rc, { tall: 130, square: 104, wide: rc.format.id === "og" ? 84 : 118 }) * s }, 1], g * 0.7);
    return { header: L.header, footer: L.footer, title, page, rail: { ...page, h: 0 } };
  }
  const railH = pick(rc, { tall: 110, square: 92, wide: rc.format.id === "og" ? 78 : 96 }) * s;
  const [title, page, rail] = splitV(body, [{ px: pick(rc, { tall: 64, square: 52, wide: 52 }) * s }, 1, { px: railH }], g * 0.8);
  return { header: L.header, footer: L.footer, title, page, rail };
}

function drawKicker(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 20, wide: 20 });
  if (!rc.still) {
    const st: TextStyle = { family: "display", size: pick(rc, { tall: 54, square: 44, wide: 46 }), minSize: 24, color: palette.ink };
    withRise(rc, T.title, 0, () => {
      const m = drawText(rc, "Month by Month", r.x, r.y + r.h * 0.78, { ...st, maxWidth: r.w * 0.62 });
      monoLabel(rc, `${rc.year.year} · page by page`, r.x + r.w, r.y + r.h * 0.74, { size: ks * 0.9, color: palette.accentText, weight: 600, align: "right", maxWidth: r.w - m.width - 24 * s });
    });
    return;
  }
  withRise(rc, T.title, 0, () => monoLabel(rc, `Twelve pages of ${rc.year.year}${rc.year.inProgress ? " (so far)" : ""}`, r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600, maxWidth: r.w }));
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 88, square: 64, wide: 72 }), minSize: 26, color: palette.ink };
  const top = r.y + ks * s * 1.9;
  const b = fitBlock(rc, "Month by Month", st, r.w, r.y + r.h - top, 1);
  withRise(rc, T.title, 1, () => drawText(rc, b.lines[0], r.x - b.size * s * 0.02, top + b.size * s * 0.82, { ...st, size: b.size }));
}

/* ------------------------------------------------------------------------------------------------
 * Flip-pad
 * ---------------------------------------------------------------------------------------------- */

/** Spiral binding along the top of the pad. */
function binding(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const n = Math.max(6, Math.round(r.w / (46 * s)));
  const step = r.w / n;
  ctx.save();
  ctx.strokeStyle = palette.dark ? mix(palette.ink, palette.bg, 0.3) : palette.ink;
  ctx.lineWidth = Math.max(2, 4 * s);
  ctx.lineCap = "round";
  for (let i = 0; i < n; i += 1) {
    const x = r.x + step * (i + 0.5);
    ctx.fillStyle = palette.dark ? "#0B0910" : alpha(palette.ink, 0.75);
    ctx.beginPath();
    ctx.arc(x, r.y + 16 * s, 5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, r.y + 4 * s, 7 * s, 16 * s, 0, Math.PI * 0.95, Math.PI * 2.05);
    ctx.stroke();
  }
  ctx.restore();
}

type PageGeo = { name: Rect; weather: Rect; strip: Rect; total: Rect };

function pageGeo(rc: RenderContext, page: Rect): PageGeo {
  const s = rc.s;
  const inner = inset(page, { top: 44 * s, x: pick(rc, { tall: 40, square: 34, wide: 40 }) * s, bottom: 28 * s });
  if (rc.aspect === "tall") {
    const [name, weather, strip, total] = splitV(inner, [{ px: inner.h * 0.17 }, { px: inner.h * 0.13 }, 1, { px: inner.h * 0.15 }], 18 * s);
    return { name, weather, strip, total };
  }
  const [left, strip] = splitH(inner, [0.46, 0.54], 30 * s);
  const [name, weather, total] = splitV(left, [1.1, 0.9, 1], 14 * s);
  return { name, weather, strip, total };
}

/** One page of the pad. `lt` = seconds since this page's turn began (negative: still underneath). */
function drawPage(rc: RenderContext, page: Rect, m: MonthStat, i: number, start: number, slice: number, reveal: number) {
  const { ctx, s, palette } = rc;
  const y = rc.year;
  const max = Math.max(0, ...y.months.map((mm) => mm.total));
  const geo = pageGeo(rc, page);
  const future = notYet(m);
  const level = verdictLevel(m, max);
  paperSheet(rc, page, { torn: { bottom: true }, seed: rc.seed + i, color: palette.dark ? palette.bgShade : mix(palette.bg, "#FFFDF7", 0.6) });
  // A heat-coloured edge band so pages read as different weather at a glance.
  ctx.fillStyle = future ? alpha(palette.ink, 0.12) : heatColor(palette, Math.max(1, level));
  ctx.fillRect(page.x, page.y, page.w, 14 * s);
  // Calendar and verdict arrive while the page above lifts off; the count runs once it is on top.
  const lt = rc.t - reveal;
  const k = (d: number, dur: number) => (lt >= d + dur ? 1 : easeOutExpo(clamp((lt - d) / dur)));

  // Month name + page number.
  const n = geo.name;
  const numSize = clamp((n.h * 0.2) / s, 12, 22);
  monoLabel(rc, `${String(i + 1).padStart(2, "0")} / 12 · ${y.year}`, n.x, n.y + numSize * s, { size: numSize, color: palette.accentText, weight: 600 });
  const nameSt: TextStyle = { family: "display", size: (n.h * 0.78) / s, minSize: 20, color: palette.ink };
  const nb = fitBlock(rc, m.label, nameSt, n.w, n.h - numSize * s * 1.6, 1);
  drawText(rc, m.label, n.x - nb.size * s * 0.02, n.y + n.h - nb.size * s * 0.12, { ...nameSt, size: nb.size });

  // Weather verdict.
  const w = geo.weather;
  const wk = k(0.08, 0.35);
  if (wk > 0) {
    ctx.save();
    ctx.globalAlpha *= wk;
    const icon = Math.min(w.h * 0.95, 110 * s);
    const ix = w.x + icon / 2;
    const iy = w.y + w.h / 2;
    ctx.save();
    if (future) ctx.globalAlpha *= 0.45;
    ctx.translate(ix, iy);
    ctx.scale(0.7 + 0.3 * wk, 0.7 + 0.3 * wk);
    weatherIcon(ctx, future ? "cloud" : ICONS[level], 0, 0, icon, palette);
    ctx.restore();
    const word = future ? "Not yet forecast" : WEATHER_WORDS[level];
    const tx = w.x + icon + 18 * s;
    monoLabel(rc, "Verdict", tx, iy - w.h * 0.16, { size: clamp((w.h * 0.14) / s, 11, 18), color: palette.inkSoft, weight: 600 });
    drawText(rc, word, tx, iy + w.h * 0.3, { family: future ? "hand" : "display", size: (w.h * (future ? 0.34 : 0.46)) / s, color: future ? palette.inkSoft : palette.ink, maxWidth: w.x + w.w - tx });
    ctx.restore();
  }

  // Mini calendar.
  const st = geo.strip;
  monthStrip(rc, m, y.year, st, { appear: k(0.05, Math.min(0.5, slice * 0.6)), title: false, highlightDate: y.busiestDay && y.busiestDay.date.slice(5, 7) === String(i + 1).padStart(2, "0") ? y.busiestDay.date : null });

  // Total.
  const t = geo.total;
  const size = clamp((t.h * 0.62) / s, 24, 120);
  const by = t.y + t.h * 0.7;
  if (future) {
    drawText(rc, "—", t.x, by, { family: "display", size, color: alpha(palette.ink, 0.35) });
    return;
  }
  if (rc.t < start) return;
  const num = odometer(rc, m.total, t.x, by, { family: "display", size, color: palette.ink, maxWidth: t.w * 0.55 }, { start: start + 0.1, duration: Math.max(0.3, slice * 0.6) });
  const ty = by - num.px * 0.5;
  monoLabel(rc, m.total === 1 ? "drop" : "drops", num.x + num.width + 14 * s, ty, { size: clamp(size * 0.2, 12, 22), weight: 600, color: palette.inkSoft });
  monoLabel(rc, `${m.activeDays} rainy · peak ${formatInt(m.peak)}`, num.x + num.width + 14 * s, ty + clamp(size * 0.2, 12, 22) * s * 1.7, { size: clamp(size * 0.16, 11, 18), color: palette.inkSoft, maxWidth: t.x + t.w - (num.x + num.width + 14 * s) });
}

function drawPad(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const y = rc.year;
  const tm = timing(rc);
  const page = inset(r, { top: 18 * s });
  // Pad thickness: the stack of pages still to turn.
  const left = 11 - tm.index;
  for (let j = Math.min(left, 5); j >= 1; j -= 1) {
    const off = j * 4 * s;
    ctx.fillStyle = palette.dark ? mix(palette.bgShade, "#000000", 0.1 * j) : mix(palette.bg, palette.ink, 0.04 * j);
    ctx.fill(roundRectPath({ x: page.x + off * 0.5, y: page.y + off, w: page.w - off, h: page.h }, 4 * s));
  }
  const cur = tm.index;
  if (tm.flipP > 0 && cur < 11) drawPage(rc, page, y.months[cur + 1], cur + 1, tm.start(cur + 1), tm.slice, tm.start(cur + 1) - tm.flip);
  // The current page lifts and folds up over the binding.
  ctx.save();
  if (tm.flipP > 0) {
    const sy = Math.max(0.001, 1 - tm.flipP);
    ctx.translate(0, page.y);
    ctx.transform(1, 0, -0.08 * tm.flipP, sy, 0, 0);
    ctx.translate(0, -page.y);
  }
  drawPage(rc, page, y.months[cur], cur, tm.start(cur), tm.slice, tm.start(cur) - tm.flip);
  if (tm.flipP > 0) {
    ctx.fillStyle = alpha(palette.dark ? "#000000" : palette.ink, 0.25 * tm.flipP);
    ctx.fillRect(page.x, page.y, page.w, page.h);
  }
  ctx.restore();
  binding(rc, { x: page.x, y: page.y - 6 * s, w: page.w, h: 30 * s });

  // The year filed: a stamp once the last page has had its moment.
  const done = tm.end + 0.25;
  if (rc.t > done) {
    const rad = Math.min(page.w, page.h) * 0.16;
    stamp(rc, page.x + page.w - rad * 1.1, page.y + rad * 1.35, rad, { ring: "Commit Almanac · Filed", center: y.inProgress ? "So far" : "Filed", sub: String(y.year), start: done, rotation: -0.16 });
  }
}

function drawRail(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const y = rc.year;
  const tm = timing(rc);
  const max = Math.max(0, ...y.months.map((m) => m.total));
  const pitch = r.w / 12;
  const lineY = r.y + r.h * 0.62;
  const ra = appear(rc, T.rail, 0.6);
  ctx.save();
  ctx.globalAlpha *= ra;
  ctx.strokeStyle = alpha(palette.ink, 0.3);
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.beginPath();
  ctx.moveTo(r.x, lineY);
  ctx.lineTo(r.x + r.w, lineY);
  ctx.stroke();
  const progress = clamp((rc.t - INTRO) / (tm.slice * 12));
  ctx.strokeStyle = palette.accents[0];
  ctx.lineWidth = Math.max(2, 5 * s);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(r.x, lineY);
  ctx.lineTo(r.x + r.w * progress, lineY);
  ctx.stroke();
  const lab = clamp(pitch * 0.18 / s, 11, 18);
  for (let i = 0; i < 12; i += 1) {
    const m = y.months[i];
    const cx = r.x + pitch * (i + 0.5);
    const reached = rc.t >= tm.start(i);
    const current = i === tm.index && rc.t >= INTRO;
    const size = (current ? 30 : 20) * s * (rc.aspect === "wide" ? 0.9 : 1);
    const fill = !reached ? palette.bg : notYet(m) ? alpha(palette.ink, 0.15) : heatColor(palette, Math.max(1, verdictLevel(m, max)));
    const tick = roundRectPath({ x: cx - size / 2, y: lineY - size / 2, w: size, h: size }, size * 0.2);
    ctx.fillStyle = fill;
    ctx.fill(tick);
    ctx.strokeStyle = current ? palette.ink : alpha(palette.ink, 0.5);
    ctx.lineWidth = Math.max(1, (current ? 3 : 2) * s);
    ctx.stroke(tick);
    drawText(rc, m.short, cx, lineY + size / 2 + lab * s * 1.5, { family: "mono", size: lab, weight: current ? 700 : 500, color: current ? palette.accentText : palette.inkSoft, align: "center", uppercase: true });
  }
  ctx.restore();
}

/** Pip walks along the rail to the current month; pose follows that month's weather. */
function pipState(rc: RenderContext, r: Rect) {
  const s = rc.s;
  const y = rc.year;
  const tm = timing(rc);
  const max = Math.max(0, ...y.months.map((m) => m.total));
  const pitch = r.w / 12;
  const lineY = r.y + r.h * 0.62;
  const from = tm.index;
  const local = rc.t - INTRO - from * tm.slice;
  const move = easeInOut(clamp(local / Math.min(0.3, tm.slice * 0.5)));
  const prevX = r.x + pitch * (Math.max(0, from - 1) + 0.5);
  const curX = r.x + pitch * (from + 0.5);
  const x = rc.t < INTRO || from === 0 ? curX : prevX + (curX - prevX) * move;
  const m = y.months[from];
  const level = verdictLevel(m, max);
  const pose: MascotPose = notYet(m) ? "worried" : level === 0 ? "sleepy" : level >= 4 ? "shocked" : level >= 3 ? "cheer" : "happy";
  const size = pick(rc, { tall: 52, square: 44, wide: 44 }) * s;
  const hop = move < 1 && from > 0 ? Math.sin(move * Math.PI) * 18 * s : 0;
  const baseY = lineY - 16 * s;
  const box = mascotBounds("pip", size);
  return { x, y: baseY - hop, size, pose, box: { x: x - box.w / 2, y: baseY - box.h, w: box.w, h: box.h } };
}

/* ------------------------------------------------------------------------------------------------
 * Contact sheet (stills)
 * ---------------------------------------------------------------------------------------------- */

function drawSheet(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const y = rc.year;
  const [cols, rows] = rc.aspect === "tall" ? [3, 4] : rc.aspect === "square" ? [4, 3] : [6, 2];
  const og = rc.format.id === "og";
  const cells = grid(r, cols, rows, (og ? 12 : 20) * s);
  const max = Math.max(0, ...y.months.map((m) => m.total));
  const best = y.bestMonth?.index ?? -1;
  cells.forEach((c, i) => {
    const m = y.months[i];
    const future = notYet(m);
    const level = verdictLevel(m, max);
    withRise(rc, T.page, i, () => {
      paperSheet(rc, c, { seed: rc.seed + i * 7, color: palette.dark ? palette.bgShade : mix(palette.bg, "#FFFDF7", 0.6), shadow: true });
      ctx.fillStyle = future ? alpha(palette.ink, 0.1) : heatColor(palette, Math.max(1, level));
      ctx.fillRect(c.x, c.y, c.w, Math.max(4, 8 * s));
      const pad = Math.min(c.w, c.h) * 0.08;
      const inner = inset(c, { x: pad, top: pad + 6 * s, bottom: pad * 0.8 });
      const headH = Math.min(inner.h * 0.2, 44 * s);
      const footH = Math.min(inner.h * 0.18, 40 * s);
      drawText(rc, m.label, inner.x, inner.y + headH * 0.78, { family: "display", size: (headH * 0.8) / s, color: palette.ink, maxWidth: inner.w - headH * 1.2 });
      ctx.save();
      if (future) ctx.globalAlpha *= 0.45;
      weatherIcon(ctx, future ? "cloud" : ICONS[level], inner.x + inner.w - headH * 0.5, inner.y + headH * 0.45, headH, palette);
      ctx.restore();
      const strip = { x: inner.x, y: inner.y + headH + 4 * s, w: inner.w, h: inner.h - headH - footH - 8 * s };
      monthStrip(rc, m, y.year, strip, { title: false, numbers: false, appear: 1 });
      const fy = inner.y + inner.h - footH * 0.2;
      if (future) {
        drawText(rc, "not yet forecast", inner.x, fy, { family: "hand", size: (footH * 0.62) / s, color: palette.inkSoft, maxWidth: inner.w });
      } else {
        const num = drawText(rc, formatInt(m.total), inner.x, fy, { family: "display", size: (footH * 0.82) / s, color: palette.ink, maxWidth: inner.w * 0.55 });
        monoLabel(rc, WEATHER_WORDS[level], inner.x + inner.w, fy, { size: clamp((footH * 0.34) / s, 9, 16), align: "right", color: palette.inkSoft, weight: 600, maxWidth: inner.w - num.width - 10 * s });
      }
      if (i === best) {
        ctx.save();
        ctx.strokeStyle = palette.accents[0];
        ctx.lineWidth = Math.max(2, 5 * s);
        ctx.stroke(roundRectPath(inset(c, -4 * s), 6 * s));
        ctx.restore();
        pill(rc, c.x + c.w / 2, c.y + c.h + (og ? 2 : 4) * s, "Rainy season", { size: og ? 11 : clamp((c.w * 0.05) / s, 11, 16), align: "center" });
      }
    });
  });
}

export const months: CardDef = {
  id: "months",
  title: "Month by Month",
  idea: "An almanac flip-pad that turns through the twelve months of the year.",
  scope: "year",
  duration: 9,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Title" },
    { id: "pages", label: "Months" },
    { id: "rail", label: "Year rail" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 05 · Month by month", start: T.header }));
    element(rc, "title", "Title", lo.title, (r) => drawKicker(rc, r));
    if (rc.still) {
      element(rc, "pages", "Months", lo.page, (r) => drawSheet(rc, r));
    } else {
      element(rc, "pages", "Months", lo.page, (r) => withRise(rc, T.page, 0, () => drawPad(rc, r)));
      element(rc, "rail", "Year rail", lo.rail, (r) => drawRail(rc, r));
      if (rc.options.show.mascot) {
        const pip = pipState(rc, lo.rail);
        element(rc, "mascot", "Mascot", pip.box, () =>
          drawMascot(rc.ctx, "pip", { x: pip.x, y: pip.y, size: pip.size, pose: pip.pose, t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.rail }),
        );
      }
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate V · ${formatInt(rc.year.total)} drops, ${rc.year.months.filter((m) => !notYet(m)).length} months`, start: T.footer }));
  },
};

