/**
 * TOTAL — "Total Precipitation". One number: the year's contributions as rainfall. A kiln window
 * (fire + embers behind glass) holds a thermometer that fills in step with the odometer; last
 * year's level is marked on the scale so "wetter / drier" is visible as well as written.
 */
import { drawEmbers, drawFire } from "@/engine/art/fire";
import { drawMascot, mascotBounds, type MascotPose } from "@/engine/art/mascots";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  breath,
  cardLayout,
  clamp,
  drawText,
  easeOutExpo,
  element,
  fitBlock,
  footer,
  formatInt,
  gauge,
  glassPane,
  halftone,
  hash2,
  inset,
  measureText,
  mix,
  monoLabel,
  odometer,
  paperBackground,
  pick,
  pill,
  riso,
  roundRectPath,
  span,
  speechBubble,
  splitH,
  splitV,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, kicker: 0.15, window: 0.25, count: 0.45, copy: 1.0, growth: 1.55, active: 1.7, mascot: 1.4, bubble: 1.95, footer: 0.4 };

type Lo = {
  header: Rect;
  footer: Rect;
  number: Rect;
  window: Rect;
  copy: Rect;
  mascot: { x: number; y: number; size: number; room: number } | null;
};

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  let number: Rect;
  let window: Rect;
  let copy: Rect;
  if (rc.aspect === "tall") {
    let row: Rect;
    [number, row] = splitV(body, [{ px: Math.min(body.h * 0.3, 400 * s) }, 1], L.gap);
    [window, copy] = splitH(row, [0.44, 0.56], L.gap * 1.6);
  } else if (rc.aspect === "square") {
    let left: Rect;
    [left, window] = splitH(body, [0.6, 0.4], L.gap * 1.4);
    [number, copy] = splitV(left, [0.42, 0.58], L.gap * 0.6);
  } else {
    let right: Rect;
    [window, right] = splitH(body, [0.3, 0.7], L.gap * 2);
    [number, copy] = splitV(right, [0.5, 0.5], L.gap * 0.4);
  }
  let mascot: Lo["mascot"] = null;
  if (rc.options.show.mascot) {
    const size = pick(rc, { tall: 150, square: 112, wide: 130 }) * s;
    const box = mascotBounds("mote", size);
    mascot = { x: copy.x + copy.w - box.w / 2, y: copy.y + copy.h, size, room: copy.w * 0.7 };
  }
  return { header: L.header, footer: L.footer, number, window, copy, mascot };
}

/** Next "nice" scale ceiling for the gauge (10, 25, 50, 100, 250 …). */
function niceCeil(v: number) {
  const steps = [1, 2.5, 5, 10];
  let mag = 1;
  while (mag * 10 < v) mag *= 10;
  for (const k of steps) if (k * mag >= v) return Math.max(10, k * mag);
  return Math.max(10, mag * 10);
}

const fmtScale = (n: number) => (n >= 10000 ? `${n / 1000}k` : Number.isInteger(n) ? formatInt(n) : n.toFixed(1));

/** Slanted riso rain over the whole sheet; heavier for wetter years, none for a clear year. */
function rain(rc: RenderContext) {
  const { ctx, s, palette, t, w, h } = rc;
  const activity = clamp(rc.year.total / 3000);
  if (rc.year.total === 0) return;
  const n = Math.round((24 + 90 * activity) * rc.quality);
  const k = appear(rc, 0, 1.2);
  ctx.save();
  ctx.globalAlpha *= k * (palette.dark ? 0.32 : 0.22);
  riso(rc, [palette.accents[2]], (ink) => {
    ctx.strokeStyle = ink;
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1, 2.2 * s);
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
      const len = (30 + 50 * hash2(i, rc.seed + 3)) * s;
      const speed = (260 + 200 * hash2(i, rc.seed + 5)) * s;
      const x0 = hash2(i, rc.seed) * (w + h * 0.3);
      const y = (((hash2(i, rc.seed + 1) * (h + len * 2) + t * speed) % (h + len * 2)) + h + len * 2) % (h + len * 2) - len;
      const x = x0 - y * 0.26;
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.26, y + len);
    }
    ctx.stroke();
  });
  ctx.restore();
}

function drawNumber(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 20, wide: 22 });
  withRise(rc, T.kicker, 0, () => {
    const m = monoLabel(rc, "Total precipitation", r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600 });
    monoLabel(rc, `· ${rc.year.year}${rc.year.inProgress ? " so far" : ""}`, r.x + m.width + 12 * s, r.y + ks * s, { size: ks, weight: 600 });
  });
  const top = r.y + ks * s * 2.6;
  const text = formatInt(rc.year.total);
  const maxH = r.y + r.h - top;
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 330, square: 230, wide: 300 }), color: palette.ink };
  const size = Math.min(fitBlock(rc, text, { ...st, minSize: 40 }, r.w * 0.98, maxH / 0.92, 1).size, (maxH * 0.98) / s / 0.92);
  const base = top + size * s * 0.8;
  // A warm swash under the figure, printed as the count lands.
  const sw = appear(rc, T.count + 0.9, 0.7);
  const tw = measureText(rc, text, { ...st, size });
  if (sw > 0) {
    riso(rc, [alpha(palette.accents[3], palette.dark ? 0.35 : 0.8), alpha(palette.accents[1], 0.25)], (ink) => {
      rc.ctx.fillStyle = ink;
      rc.ctx.fill(roundRectPath({ x: r.x - 8 * s, y: base - size * s * 0.2, w: (tw + 16 * s) * sw, h: size * s * 0.22 }, 8 * s));
    });
  }
  odometer(rc, rc.year.total, r.x - size * s * 0.02, base, { ...st, size }, { start: T.count });
}

function drawWindow(rc: RenderContext, r: Rect) {
  const { ctx, s, palette, t } = rc;
  const frame = palette.dark ? mix(palette.ink, palette.bg, 0.68) : palette.ink;
  const lw = Math.max(3, Math.min(r.w, r.h) * 0.035);
  const win = inset(r, lw * 0.8);
  const archR = win.w / 2;
  const arch = new Path2D();
  arch.moveTo(win.x, win.y + archR);
  arch.arc(win.x + archR, win.y + archR, archR, Math.PI, 0);
  arch.lineTo(win.x + win.w, win.y + win.h - 12 * s);
  arch.quadraticCurveTo(win.x + win.w, win.y + win.h, win.x + win.w - 12 * s, win.y + win.h);
  arch.lineTo(win.x + 12 * s, win.y + win.h);
  arch.quadraticCurveTo(win.x, win.y + win.h, win.x, win.y + win.h - 12 * s);
  arch.closePath();

  const activity = clamp(rc.year.total / 2500);
  const ignite = easeOutExpo(span(t, T.window + 0.2, 1.3));
  ctx.save();
  ctx.clip(arch);
  const g = ctx.createLinearGradient(0, win.y, 0, win.y + win.h);
  g.addColorStop(0, palette.dark ? "#0F0B16" : mix(palette.ink, "#120C18", 0.4));
  g.addColorStop(1, mix(palette.fire[3], "#1A1020", 0.45 + 0.4 * (1 - ignite)));
  ctx.fillStyle = g;
  ctx.fillRect(win.x, win.y, win.w, win.h);
  halftone(rc, win, (u, v) => 1 - v * 0.4, { color: alpha(palette.accents[0], 0.16), cell: 8 });
  if (ignite > 0) {
    if (rc.year.total) drawFire(ctx, { x: win.x + win.w / 2, y: win.y + win.h * 1.02, width: win.w * 0.8, intensity: rc.year.total ? ignite * (0.12 + 0.3 * activity) : 0, t, seed: rc.seed, palette, quality: rc.quality });
    drawEmbers(ctx, win, { t, seed: rc.seed + 9, density: ignite * (rc.year.total ? 0.4 + 1.2 * activity : 0.15), palette, quality: rc.quality });
  }
  ctx.save();
  glassPane(rc, win, { radius: 12, shadow: false });
  ctx.restore();
  ctx.restore();

  // The thermometer stands in front of the glass, crisp.
  const scaleMax = niceCeil(Math.max(rc.year.total, rc.year.previousTotal ?? 0) * 1.12);
  const gh = win.h - archR * 0.55 - win.h * 0.08;
  const gw = Math.min(win.w * 0.5, gh * 0.24);
  const gr = { x: win.x + win.w * 0.2, y: win.y + archR * 0.55, w: gw, h: gh };
  const fill = easeOutExpo(span(t, T.count, 1.4));
  const gm = gauge(rc, gr, rc.year.total / scaleMax, { kind: "thermo", appear: fill, color: palette.dark ? palette.accents[3] : palette.heat[4], ticks: 4 });
  const tubeTop = gr.y + gm.tube.w / 2;
  const tubeBottom = gr.y + gr.h - gm.tube.w * 0.95 * 1.7;
  const yOf = (v: number) => tubeBottom - (tubeBottom - tubeTop) * clamp(v / scaleMax);
  const labelX = gm.tube.x + gm.tube.w + 30 * s;
  const lsz = clamp((win.w * 0.055) / s, 11, 17);
  const tag = (text: string, y: number, color: string) => {
    const tw = measureText(rc, text, { family: "mono", size: lsz, weight: 700, tracking: 0.06, uppercase: true });
    ctx.fillStyle = alpha("#120C18", 0.72);
    ctx.fill(roundRectPath({ x: labelX - 6 * s, y: y - lsz * s * 0.85, w: tw + 12 * s, h: lsz * s * 1.7 }, 4 * s));
    monoLabel(rc, text, labelX, y, { size: lsz, color, baseline: "middle", weight: 700 });
  };
  const onGlass = "#F3ECDD";
  tag(fmtScale(scaleMax), yOf(scaleMax), onGlass);
  tag(fmtScale(scaleMax / 2), yOf(scaleMax / 2), onGlass);
  tag("0", yOf(0), onGlass);
  const prev = rc.year.previousTotal;
  if (prev !== null && prev > 0 && appear(rc, T.growth, 0.6) > 0) {
    const k = appear(rc, T.growth, 0.6);
    const py = yOf(prev);
    ctx.save();
    ctx.globalAlpha *= k;
    ctx.strokeStyle = "#FFD23F";
    ctx.lineWidth = Math.max(1.5, 3 * s);
    ctx.setLineDash([6 * s, 5 * s]);
    ctx.beginPath();
    ctx.moveTo(gm.tube.x - 10 * s, py);
    ctx.lineTo(gm.tube.x + gm.tube.w + 22 * s, py);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha *= k;
    // Keep the marker label clear of the scale labels it may sit near.
    const clash = [scaleMax, scaleMax / 2, 0].some((v) => Math.abs(yOf(v) - py) < lsz * s * 1.4);
    if (!clash) tag(String(rc.year.year - 1), py, "#FFD23F");
    ctx.restore();
  }

  // Iron arch frame + sill, printed in two inks.
  riso(rc, [frame, alpha(palette.accents[0], 0.5)], (ink, i) => {
    ctx.strokeStyle = ink;
    ctx.lineWidth = i ? lw * 0.4 : lw;
    ctx.lineJoin = "round";
    ctx.stroke(arch);
    if (i === 0) {
      ctx.lineWidth = lw * 0.5;
      ctx.beginPath();
      ctx.moveTo(win.x + win.w / 2, win.y);
      ctx.lineTo(win.x + win.w / 2, win.y + archR * 0.5);
      ctx.stroke();
    }
  });
  const plate = { x: win.x + win.w * 0.18, y: win.y + win.h - win.h * 0.065, w: win.w * 0.64, h: Math.max(22 * s, win.h * 0.05) };
  ctx.fillStyle = palette.accents[3];
  ctx.fill(roundRectPath(plate, 4 * s));
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.stroke(roundRectPath(plate, 4 * s));
  monoLabel(rc, "Kiln gauge · drops", plate.x + plate.w / 2, plate.y + plate.h / 2, {
    size: clamp((plate.h * 0.4) / s, 9, 15),
    align: "center",
    baseline: "middle",
    color: palette.onAccent,
    weight: 700,
    maxWidth: plate.w * 0.9,
  });
}

function growthText(rc: RenderContext) {
  const g = rc.year.growth;
  if (g === null) return null;
  const prevYear = rc.year.year - 1;
  const pct = Math.round(Math.abs(g) * 100);
  if (pct === 0) return `Same rainfall as ${prevYear}`;
  return `${formatInt(pct)}% ${g > 0 ? "wetter" : "drier"} than ${prevYear}`;
}

function drawCopy(rc: RenderContext, r: Rect, mascotW: number) {
  const { s, palette } = rc;
  const y = rc.year;
  const head = y.total === 0 ? "Not a drop fell this year." : `${formatInt(y.total)} ${y.total === 1 ? "drop" : "drops"} fell this year.`;
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 78, square: 46, wide: 60 }), minSize: 24, lineHeight: 1.05, color: palette.ink };
  const block = fitBlock(rc, head, st, r.w, r.h * 0.42, 3);
  let cy = r.y + block.size * s * 0.86;
  block.lines.forEach((line, i) => withRise(rc, T.copy, i, () => drawText(rc, line, r.x, cy + i * block.lineHeight, { ...st, size: block.size })));
  cy += (block.lines.length - 1) * block.lineHeight + block.size * s * 0.5;

  const growth = growthText(rc);
  const pillSize = pick(rc, { tall: 22, square: 18, wide: 20 });
  if (growth) {
    cy += pillSize * s * 1.5;
    withRise(rc, T.growth, 0, () => {
      const wetter = (y.growth ?? 0) >= 0;
      pill(rc, r.x, cy, growth, { fill: wetter ? palette.accents[2] : palette.accents[3], color: wetter ? (palette.dark ? palette.onAccent : "#FFFBF2") : palette.onAccent, size: pillSize });
    });
    cy += pillSize * s * 1.1;
  }
  const bodySt: TextStyle = { family: "body", size: pick(rc, { tall: 32, square: 26, wide: 30 }), minSize: 16, weight: 500, lineHeight: 1.22, color: palette.ink };
  const active =
    y.total === 0
      ? `Clear skies on all ${formatInt(y.elapsedDays)} days. The island rested.`
      : `Rain fell on ${formatInt(y.activeDays)} of ${formatInt(y.elapsedDays)} days — ${Math.round(y.activeShare * 100)}% of the year.`;
  cy += bodySt.size * s * 1.3;
  const room = r.y + r.h - cy;
  const avail = rc.aspect === "tall" ? r.w : r.w - mascotW * 0.9;
  const ab = fitBlock(rc, active, bodySt, Math.max(avail, r.w * 0.55), Math.max(bodySt.size * s, room), 3);
  ab.lines.forEach((line, i) => withRise(rc, T.active, i, () => drawText(rc, line, r.x, cy + i * ab.lineHeight, { ...bodySt, size: ab.size })));
  cy += (ab.lines.length - 1) * ab.lineHeight;
  if (y.total > 0) ledger(rc, { x: r.x, y: cy + 34 * s, w: rc.aspect === "tall" ? r.w : Math.min(r.w - mascotW, 620 * s), h: r.y + r.h - cy - 34 * s });
}

/** Almanac readings: mono rows with dotted leaders, as many as fit. */
function ledger(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const y = rc.year;
  const rows: [string, string][] = [
    ["Rainy days", formatInt(y.activeDays)],
    ["Avg. per rainy day", (Math.round(y.averagePerActiveDay * 10) / 10).toLocaleString("en-US")],
    ["Wettest day", y.busiestDay ? formatInt(y.busiestDay.count) : "—"],
    ["Rainy season", y.bestMonth ? y.bestMonth.label : "—"],
  ];
  const size = pick(rc, { tall: 20, square: 16, wide: 18 });
  const pitch = size * s * 2.3;
  const n = Math.min(rows.length, Math.floor(r.h / pitch));
  if (n < 2) return;
  for (let i = 0; i < n; i += 1) {
    withRise(rc, T.active + 0.15, i, () => {
      const by = r.y + i * pitch + size * s;
      const lab = monoLabel(rc, rows[i][0], r.x, by, { size, color: palette.inkSoft });
      const val = drawText(rc, rows[i][1], r.x + r.w, by + size * s * 0.1, { family: "display", size: size * 1.35, color: palette.ink, align: "right" });
      ctx.save();
      ctx.strokeStyle = alpha(palette.ink, 0.35);
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.setLineDash([2 * s, 6 * s]);
      ctx.beginPath();
      ctx.moveTo(lab.x + lab.width + 12 * s, by);
      ctx.lineTo(val.x - 12 * s, by);
      ctx.stroke();
      ctx.restore();
    });
  }
}

function mascotLine(rc: RenderContext): { pose: MascotPose; line: string } {
  const y = rc.year;
  if (y.total === 0) return { pose: "sleepy", line: "Not a cloud in sight." };
  if (y.total < 50) return { pose: "happy", line: "A gentle sprinkle." };
  if ((y.growth ?? 0) > 0.25) return { pose: "cheer", line: "Bring two umbrellas!" };
  return { pose: "happy", line: "Pitter-patter." };
}

export const total: CardDef = {
  id: "total",
  title: "Total Precipitation",
  idea: "The year's contributions as one rainfall figure, filling a kiln thermometer.",
  scope: "year",
  duration: 5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "number", label: "Total" },
    { id: "gauge", label: "Kiln gauge" },
    { id: "copy", label: "Forecast copy" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    rain(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 02 · Rainfall", start: T.header }));
    element(rc, "number", "Total", lo.number, (r) => drawNumber(rc, r));
    element(rc, "gauge", "Kiln gauge", lo.window, (r) => withRise(rc, T.window, 0, () => drawWindow(rc, r)));
    const mascotW = lo.mascot ? mascotBounds("mote", lo.mascot.size).w : 0;
    const copyRect = lo.mascot && rc.aspect === "tall" ? { ...lo.copy, h: lo.copy.h - mascotBounds("mote", lo.mascot.size).h - 90 * rc.s } : lo.copy;
    element(rc, "copy", "Forecast copy", copyRect, (r) => drawCopy(rc, r, mascotW));
    if (lo.mascot) {
      const m = lo.mascot;
      const box = mascotBounds("mote", m.size);
      const ml = mascotLine(rc);
      element(rc, "mascot", "Mascot", { x: m.x - box.w / 2, y: m.y - box.h, w: box.w, h: box.h }, () => {
        const bob = rc.still ? 0 : breath(rc, 0.3) * 4 * rc.s;
        drawMascot(rc.ctx, "mote", { x: m.x, y: m.y + bob, size: m.size, pose: ml.pose, t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot });
        if (rc.aspect === "tall") {
          speechBubble(rc, ml.line, m.x - box.w * 0.2, m.y - box.h * 0.9, { dir: "left", size: 26, maxWidth: Math.min(300 * rc.s, m.room), start: T.bubble });
        }
      });
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate II · ${rc.year.persona.name}`, start: T.footer }));
  },
};
