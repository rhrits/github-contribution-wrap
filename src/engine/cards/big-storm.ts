/**
 * BIG STORM — "The Big Storm". One date, one number: the busiest day. Lightning strikes the storm
 * report (flash frame, bolt, a short shake), the count slams in, and a polaroid of that month's
 * calendar is taped on with the day circled. A year with no storm gets calm seas instead.
 */
import { drawMascot, mascotBounds } from "@/engine/art/mascots";
import { formatDay } from "@/lib/wrap/stats";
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
  halftone,
  hash2,
  inset,
  mix,
  monoLabel,
  monthStrip,
  paperBackground,
  paperSheet,
  perforation,
  pick,
  riso,
  risoShape,
  splitH,
  splitV,
  tape,
  ticketPath,
  weatherIcon,
  withRise,
  withSlap,
  type TextStyle,
} from "../core";

const T = { header: 0.05, sky: 0, ticket: 0.2, strike: 0.75, count: 0.95, polaroid: 1.35, copy: 1.5, line2: 1.75, mascot: 1.1, footer: 0.4 };

type Lo = {
  header: Rect;
  footer: Rect;
  sky: Rect;
  ticket: Rect;
  polaroid: Rect;
  copy: Rect;
  mascot: { x: number; y: number; size: number } | null;
};

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const g = L.gap;
  let sky: Rect;
  let ticket: Rect;
  let polaroid: Rect;
  let copy: Rect;
  if (rc.aspect === "tall") {
    const story = rc.h / rc.w > 1.6;
    let mid: Rect;
    [sky, mid, copy] = splitV(body, [{ px: body.h * (story ? 0.2 : 0.17) }, 1, { px: body.h * (story ? 0.21 : 0.22) }], g);
    // Leave a stretch of open air between cloud and ticket for the bolt.
    const drop = mid.h * 0.1;
    ticket = { x: mid.x, y: mid.y + drop, w: mid.w * 0.74, h: mid.h - drop };
    const pw = mid.w * 0.34;
    polaroid = { x: mid.x + mid.w - pw, y: ticket.y - pw * 0.4, w: pw, h: pw * 1.14 };
  } else if (rc.aspect === "square") {
    let row: Rect;
    [sky, row] = splitV(body, [{ px: body.h * 0.2 }, 1], g * 0.5);
    let right: Rect;
    [ticket, right] = splitH(row, [0.56, 0.44], g * 1.2);
    const pw = right.w * 0.7;
    [polaroid, copy] = splitV(right, [{ px: pw * 1.14 }, 1], g);
    polaroid = { ...polaroid, x: right.x + right.w * 0.24, w: pw };
  } else {
    let rest: Rect;
    [sky, rest] = splitV(body, [{ px: body.h * 0.22 }, 1], g * 0.4);
    let right: Rect;
    [ticket, right] = splitH(rest, [0.4, 0.6], g * 1.6);
    let pr: Rect;
    [copy, pr] = splitH(right, [0.62, 0.38], g * 1.2);
    const pw = Math.min(pr.w, (pr.h * 0.92) / 1.14);
    polaroid = { x: pr.x + (pr.w - pw) / 2, y: pr.y + pr.h * 0.04, w: pw, h: pw * 1.14 };
  }
  let mascot: Lo["mascot"] = null;
  if (rc.options.show.mascot) {
    const size = pick(rc, { tall: 140, square: 110, wide: 120 }) * s;
    const box = mascotBounds("pip", size);
    if (rc.aspect === "tall") mascot = { x: copy.x + copy.w - box.w / 2, y: copy.y + copy.h, size };
    else if (rc.aspect === "square") mascot = { x: copy.x + copy.w - box.w / 2, y: copy.y + copy.h, size };
    else mascot = { x: copy.x + copy.w - box.w * 0.6, y: copy.y + copy.h, size };
  }
  return { header: L.header, footer: L.footer, sky, ticket, polaroid, copy, mascot };
}

const stormy = (rc: RenderContext) => !!rc.year.busiestDay;

/** Seconds since the strike (negative before it). */
const sinceStrike = (rc: RenderContext) => rc.t - T.strike;

/** Riso storm clouds across the sky band (or a calm sun over flat sea when there was no storm). */
function drawSky(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.sky, 1.0);
  ctx.save();
  ctx.globalAlpha *= k;
  if (!stormy(rc)) {
    const cx = r.x + r.w * 0.72;
    const cy = r.y + r.h * 0.62;
    const rad = Math.min(r.h * 0.42, r.w * 0.16);
    const sun = new Path2D();
    sun.arc(cx, cy, rad, 0, Math.PI * 2);
    risoShape(rc, sun, [palette.accents[3], alpha(palette.accents[0], 0.35)], { bounds: r });
    ctx.fillStyle = palette.bg;
    for (let i = 0; i < 4; i += 1) ctx.fillRect(cx - rad * 1.2, cy + rad * (0.15 + i * 0.22), rad * 2.4, (3 + i * 2) * s);
    riso(rc, [alpha(palette.accents[2], 0.75)], (ink) => {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3 * s;
      ctx.lineCap = "round";
      for (let i = 0; i < 4; i += 1) {
        const yy = r.y + r.h * (0.86 + i * 0.05);
        ctx.beginPath();
        for (let x = r.x; x <= r.x + r.w; x += 8 * s) ctx.lineTo(x, yy + Math.sin(x / (40 * s) + i + rc.t * 0.8) * 3 * s);
        ctx.stroke();
      }
    });
    ctx.restore();
    return;
  }
  const dark = palette.dark ? mix(palette.bgShade, palette.ink, 0.18) : mix(palette.ink, palette.bg, 0.25);
  // A cloud deck: two rows of puffs around a solid band, kept inside the sky band.
  const cloud = new Path2D();
  const n = Math.max(5, Math.round(r.w / (130 * s)));
  const pitch = r.w / n;
  for (let row = 0; row < 2; row += 1) {
    for (let i = 0; i < n + row; i += 1) {
      const x = r.x + (i + (row ? 0 : 0.5)) * pitch + (hash2(i + row * 40, rc.seed) - 0.5) * 24 * s;
      const y = r.y + r.h * (row ? 0.62 : 0.36) + (hash2(i + row * 40, rc.seed + 1) - 0.5) * r.h * 0.12;
      const rad = Math.min(r.h * 0.34, pitch * (0.5 + 0.22 * hash2(i + row * 40, rc.seed + 2)));
      cloud.moveTo(x + rad, y);
      cloud.arc(x, y, rad, 0, Math.PI * 2);
    }
  }
  cloud.rect(r.x, r.y + r.h * 0.36, r.w, r.h * 0.26);
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x - 30 * s, r.y, r.w + 60 * s, r.h);
  ctx.clip();
  risoShape(rc, cloud, [dark, alpha(palette.accents[2], 0.4)], { bounds: r, speckle: 0.015 });
  halftone(rc, r, (u, v) => 0.55 + v * 0.45, { clip: cloud, color: alpha(palette.dark ? palette.ink : palette.bg, 0.16), cell: 9 });
  ctx.restore();
  // Rain under the cloud deck.
  ctx.strokeStyle = alpha(palette.accents[2], palette.dark ? 0.5 : 0.4);
  ctx.lineWidth = 2 * s;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < 40; i += 1) {
    const x = r.x + hash2(i, rc.seed + 5) * r.w;
    const len = (16 + 20 * hash2(i, rc.seed + 6)) * s;
    const y = r.y + r.h * 0.7 + (((hash2(i, rc.seed + 7) * r.h * 0.5 + rc.t * 220 * s) % (r.h * 0.5)) + r.h * 0.5) % (r.h * 0.5);
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.2, y + len);
  }
  ctx.stroke();
  ctx.restore();
}

/** Jagged bolt from (x0, y0) down to (x1, y1), drawn to `p`. */
function drawBolt(rc: RenderContext, x0: number, y0: number, x1: number, y1: number, p: number, glow: number) {
  const { ctx, s, palette } = rc;
  const n = 5;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const pts: [number, number][] = [[x0, y0]];
  for (let i = 1; i < n; i += 1) {
    const u = i / n;
    const off = (i % 2 ? 1 : -1) * len * (0.1 + 0.08 * hash2(i, rc.seed + 31)) * (1 - u * 0.3);
    pts.push([x0 + (x1 - x0) * u + off, y0 + (y1 - y0) * u]);
  }
  pts.push([x1, y1]);
  const m = Math.max(1, Math.ceil(pts.length * p));
  const path = (list: [number, number][]) => {
    ctx.beginPath();
    list.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  };
  const shown = pts.slice(0, m + 1);
  const branchAt = pts[2];
  const branch: [number, number][] = [branchAt, [branchAt[0] + len * 0.18, branchAt[1] + len * 0.14], [branchAt[0] + len * 0.24, branchAt[1] + len * 0.32]];
  ctx.save();
  ctx.lineJoin = "miter";
  ctx.lineCap = "round";
  if (glow > 0) {
    ctx.strokeStyle = alpha(palette.accents[3], 0.35 * glow);
    ctx.lineWidth = 44 * s;
    path(shown);
    ctx.stroke();
  }
  ctx.strokeStyle = palette.dark ? "#0B0910" : palette.ink;
  ctx.lineWidth = 24 * s;
  path(shown);
  ctx.stroke();
  if (p >= 0.6) {
    ctx.lineWidth = 14 * s;
    path(branch);
    ctx.stroke();
  }
  ctx.strokeStyle = palette.accents[3];
  ctx.lineWidth = 12 * s;
  path(shown);
  ctx.stroke();
  if (p >= 0.6) {
    ctx.lineWidth = 6 * s;
    path(branch);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTicket(rc: RenderContext, r: Rect, sky: Rect) {
  const { ctx, s, palette } = rc;
  const y = rc.year;
  const day = y.busiestDay;
  const ts = sinceStrike(rc);
  // Bolt first, so the ticket sits on its tip.
  if (day && ts > 0) {
    const p = clamp(ts / 0.12);
    const glow = rc.still ? 0.6 : 0.6 + 0.4 * Math.exp(-ts * 3);
    drawBolt(rc, r.x + r.w * 0.4, sky.y + sky.h * 0.5, r.x + r.w * 0.62, r.y + 10 * s, p, glow);
  }
  const path = ticketPath(rc, r, { notch: 22, notchAt: 0.42, corner: 18 });
  const paper = palette.dark ? mix(palette.bgShade, palette.ink, 0.06) : "#FFFBF2";
  ctx.save();
  ctx.shadowColor = palette.dark ? "rgba(0,0,0,0.5)" : alpha(palette.ink, 0.22);
  ctx.shadowBlur = 18 * s;
  ctx.shadowOffsetY = 8 * s;
  ctx.fillStyle = paper;
  ctx.fill(path);
  ctx.restore();
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = day ? palette.accents[0] : palette.accents[2];
  ctx.fillRect(r.x, r.y, r.w, Math.max(8 * s, r.h * 0.05));
  halftone(rc, { x: r.x, y: r.y + r.h * 0.42, w: r.w, h: r.h * 0.58 }, (u, v) => 0.75 + v * 0.25, { color: alpha(palette.accents[0], 0.14), cell: 7 });
  ctx.restore();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, 3 * s);
  ctx.stroke(path);
  const ny = r.y + r.h * 0.42;
  perforation(rc, r.x + 30 * s, ny, r.x + r.w - 30 * s, ny, { color: palette.bg });

  const pad = Math.min(r.w, r.h) * 0.08;
  const inner = inset(r, { x: pad, top: r.h * 0.05 + pad * 0.8 });
  const lab = clamp((r.w * 0.034) / s, 12, 22);
  const dayNo = day ? Math.floor((Date.parse(`${day.date}T00:00:00Z`) - Date.UTC(y.year, 0, 1)) / 86400000) + 1 : 0;
  const repNo = day ? `No. ${String(dayNo).padStart(3, "0")}` : "None filed";
  const rep = monoLabel(rc, "Storm report", inner.x, inner.y + lab * s, { size: lab, weight: 700, color: palette.accentText });
  monoLabel(rc, `· ${repNo}`, rep.x + rep.width + 10 * s, inner.y + lab * s, { size: lab, color: palette.inkSoft, weight: 600 });
  const topBand = { x: inner.x, y: inner.y + lab * s * 2.2, w: inner.w, h: ny - (inner.y + lab * s * 2.2) - pad * 0.6 };
  if (day) {
    const weekday = formatDay(day.date, { weekday: "long" });
    const date = formatDay(day.date, { month: "long", day: "numeric" });
    const wl = clamp((topBand.h * 0.13) / s, 13, 30);
    monoLabel(rc, `${weekday} · ${y.year}`, topBand.x, topBand.y + wl * s * 1.1, { size: wl, weight: 700, color: palette.ink, tracking: 0.14 });
    const dst: TextStyle = { family: "display", size: (topBand.h * 0.6) / s, minSize: 20, color: palette.ink, lineHeight: 1 };
    const room = topBand.h - wl * s * 1.9;
    const db = fitBlock(rc, date, dst, topBand.w * (rc.aspect === "tall" ? 0.72 : 1), room / 0.95, 1);
    drawText(rc, db.lines[0], topBand.x - db.size * s * 0.02, topBand.y + wl * s * 1.9 + Math.min(room, db.size * s) * 0.86, { ...dst, size: db.size });
  } else {
    const icon = Math.min(topBand.h * 0.7, topBand.w * 0.3);
    weatherIcon(ctx, "sun", topBand.x + icon / 2, topBand.y + topBand.h / 2, icon, palette);
    const dst: TextStyle = { family: "display", size: (topBand.h * 0.3) / s, minSize: 18, color: palette.ink, lineHeight: 1.02 };
    const db = fitBlock(rc, "Calm seas all year", dst, topBand.w - icon - 20 * s, topBand.h * 0.9, 2);
    const ty = topBand.y + (topBand.h - db.height) / 2 + db.size * s * 0.82;
    db.lines.forEach((line, i) => drawText(rc, line, topBand.x + icon + 20 * s, ty + i * db.lineHeight, { ...dst, size: db.size }));
  }

  // The stub: the count, slammed in on the strike.
  const stub = { x: inner.x, y: ny + pad * 0.7, w: inner.w, h: r.y + r.h - ny - pad * 1.3 };
  const count = day ? day.count : 0;
  const cs = Math.min((stub.h * 0.78) / s, fitBlock(rc, formatInt(count), { family: "display", size: 400 }, stub.w * 0.62, stub.h, 1).size);
  const base = stub.y + stub.h * 0.5 + cs * s * 0.36;
  const drawCount = () => {
    const m = drawText(rc, formatInt(count), stub.x, base, { family: "display", size: cs, color: day ? palette.ink : alpha(palette.ink, 0.5) });
    const sl = clamp(cs * 0.16, 12, 26);
    monoLabel(rc, count === 1 ? "contribution" : "contributions", m.x + m.width + 16 * s, base - cs * s * 0.42, { size: sl, weight: 700, color: palette.inkSoft, maxWidth: stub.x + stub.w - (m.x + m.width + 16 * s) });
    monoLabel(rc, day ? "in one day" : "storms on record", m.x + m.width + 16 * s, base - cs * s * 0.42 + sl * s * 1.6, { size: sl * 0.85, color: palette.inkSoft, maxWidth: stub.x + stub.w - (m.x + m.width + 16 * s) });
  };
  if (day) withSlap(rc, T.count, stub.x + stub.w * 0.3, base - cs * s * 0.3, drawCount);
  else withRise(rc, T.count, 0, drawCount);
}

function drawPolaroid(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const y = rc.year;
  const day = y.busiestDay;
  paperSheet(rc, r, { color: palette.dark ? mix(palette.ink, palette.bg, 0.1) : "#FFFCF4" });
  const pad = r.w * 0.07;
  const photo = { x: r.x + pad, y: r.y + pad, w: r.w - pad * 2, h: r.w - pad * 2 };
  rc.ctx.fillStyle = palette.dark ? palette.bgShade : mix(palette.bg, palette.ink, 0.04);
  rc.ctx.fillRect(photo.x, photo.y, photo.w, photo.h);
  const capY = photo.y + photo.h + (r.h - (photo.y + photo.h - r.y)) * 0.6;
  const ink = palette.dark ? palette.bg : palette.ink;
  if (day) {
    const m = y.months[Number(day.date.slice(5, 7)) - 1];
    monthStrip(rc, m, y.year, inset(photo, photo.w * 0.05), { highlightDate: day.date, numbers: photo.w > 220 * s, appear: appear(rc, T.polaroid, 0.8, (p) => p) });
    drawText(rc, `${m.label}: the big one`, r.x + r.w / 2, capY, { family: "hand", size: clamp((r.w * 0.075) / s, 14, 30), weight: 600, color: ink, align: "center", maxWidth: photo.w });
  } else {
    weatherIcon(rc.ctx, "sun", photo.x + photo.w / 2, photo.y + photo.h / 2, photo.w * 0.6, palette);
    drawText(rc, "Not a cloud", r.x + r.w / 2, capY, { family: "hand", size: clamp((r.w * 0.075) / s, 14, 30), weight: 600, color: ink, align: "center", maxWidth: photo.w });
  }
  tape(rc, r.x + r.w / 2, r.y + 2 * s, r.w * 0.45, 0.05);
}

function drawCopy(rc: RenderContext, r: Rect, mascotW: number) {
  const { s, palette } = rc;
  const day = rc.year.busiestDay;
  const head = day ? `${formatInt(day.count)} ${day.count === 1 ? "contribution" : "contributions"} on ${formatDay(day.date, { month: "long", day: "numeric" })}.` : "No storms recorded.";
  const sub = day ? (day.count < 5 ? "A gentle squall, but it counted." : "Meteorologists are still investigating.") : "A year of calm seas.";
  const headSt: TextStyle = { family: "display", size: pick(rc, { tall: 60, square: 40, wide: 64 }), minSize: 22, lineHeight: 1.06, color: palette.ink };
  const w = rc.aspect === "wide" ? r.w : r.w - mascotW * 0.85;
  const hb = fitBlock(rc, head, headSt, w, r.h * 0.6, 3);
  let cy = r.y + hb.size * s * 0.9 + (rc.aspect === "wide" ? r.h * 0.12 : 0);
  hb.lines.forEach((line, i) => withRise(rc, T.copy, i, () => drawText(rc, line, r.x, cy + i * hb.lineHeight, { ...headSt, size: hb.size })));
  cy += (hb.lines.length - 1) * hb.lineHeight + hb.size * s * 0.4;
  const bodySt: TextStyle = { family: "hand", size: pick(rc, { tall: 36, square: 28, wide: 34 }), minSize: 16, weight: 500, lineHeight: 1.2, color: palette.accentText };
  cy += bodySt.size * s * 1.2;
  const bb = fitBlock(rc, sub, bodySt, w, Math.max(bodySt.size * s, r.y + r.h - cy + bodySt.size * s), 2);
  bb.lines.forEach((line, i) => withRise(rc, T.line2, i, () => drawText(rc, line, r.x, cy + i * bb.lineHeight, { ...bodySt, size: bb.size })));
}

export const bigStorm: CardDef = {
  id: "big-storm",
  title: "The Big Storm",
  idea: "The single busiest day of the year, struck by lightning.",
  scope: "year",
  duration: 5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "ticket", label: "Storm report" },
    { id: "polaroid", label: "Polaroid" },
    { id: "copy", label: "Forecast copy" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const { ctx, s } = rc;
    const lo = layout(rc);
    paperBackground(rc);
    drawSky(rc, lo.sky);
    // The strike shakes the sheet for a moment.
    const ts = sinceStrike(rc);
    const shaking = stormy(rc) && !rc.still && ts > 0 && ts < 0.5;
    ctx.save();
    if (shaking) {
      const amp = 9 * s * Math.exp(-ts * 7);
      ctx.translate(Math.sin(ts * 95) * amp, Math.cos(ts * 70) * amp * 0.6);
    }
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 06 · Storm watch", start: T.header }));
    element(rc, "ticket", "Storm report", lo.ticket, (r) => withRise(rc, T.ticket, 0, () => drawTicket(rc, r, lo.sky)));
    element(rc, "polaroid", "Polaroid", lo.polaroid, (r) => withRise(rc, T.polaroid, 0, () => drawPolaroid(rc, r)), { rotation: pick(rc, { tall: 0.07, square: 0.05, wide: 0.06 }) });
    const mascotW = lo.mascot ? mascotBounds("pip", lo.mascot.size).w : 0;
    element(rc, "copy", "Forecast copy", lo.copy, (r) => drawCopy(rc, r, mascotW));
    if (lo.mascot) {
      const m = lo.mascot;
      const box = mascotBounds("pip", m.size);
      element(rc, "mascot", "Mascot", { x: m.x - box.w / 2, y: m.y - box.h, w: box.w, h: box.h }, () =>
        drawMascot(ctx, "pip", { x: m.x, y: m.y, size: m.size, pose: stormy(rc) ? "shocked" : "sleepy", t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot }),
      );
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate VI · ${rc.year.busiestDay ? "Storm on record" : "Calm seas"}`, start: T.footer }));
    ctx.restore();
    // Flash frame.
    if (stormy(rc) && !rc.still && ts > 0 && ts < 0.6) {
      ctx.save();
      ctx.fillStyle = rc.palette.dark ? "rgba(255,246,220,1)" : "rgba(255,252,240,1)";
      ctx.globalAlpha = 0.85 * Math.exp(-ts * 9) * (ts < 0.06 ? 1 : 0.9);
      ctx.fillRect(0, 0, rc.w, rc.h);
      ctx.restore();
    }
  },
};

