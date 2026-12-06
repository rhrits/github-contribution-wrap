/**
 * HEATWAVE — "Heatwave". The longest streak as a kiln ticket: the kiln burns as hot as the streak
 * is long (behind glass), and the stub is punched once per day of it. The streak is also lit up on
 * a small year map. Ember keeps watch: cool for long streaks, sleepy for tiny ones.
 */
import { drawEmbers, drawFire } from "@/engine/art/fire";
import { drawMascot, mascotBounds, type MascotPose } from "@/engine/art/mascots";
import { formatDay } from "@/lib/wrap/stats";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  cardLayout,
  clamp,
  drawText,
  easeOutBack,
  easeOutExpo,
  element,
  fitBlock,
  footer,
  formatInt,
  glassPane,
  halftone,
  heatmapGrid,
  inset,
  measureText,
  mix,
  monoLabel,
  odometer,
  paperBackground,
  paperSheet,
  perforation,
  pick,
  riso,
  roundRectPath,
  span,
  splitH,
  splitV,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, kiln: 0.15, ignite: 0.4, ticket: 0.45, count: 0.6, holes: 0.9, dates: 1.2, map: 1.0, copy: 1.5, line2: 1.75, mascot: 1.3, footer: 0.4 };
const HOLE_CAP = 60;

type Lo = {
  header: Rect;
  footer: Rect;
  kiln: Rect;
  ticket: Rect;
  map: Rect;
  copy: Rect;
  mascot: { x: number; y: number; size: number } | null;
};

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const g = L.gap;
  let kiln: Rect;
  let ticket: Rect;
  let map: Rect;
  let copy: Rect;
  if (rc.aspect === "tall") {
    const story = rc.h / rc.w > 1.6;
    let tk: Rect;
    [kiln, tk, map, copy] = splitV(body, [story ? 0.95 : 0.8, 1.05, { px: body.h * (story ? 0.11 : 0.12) }, { px: body.h * (story ? 0.18 : 0.19) }], g);
    // The ticket is pinned over the kiln's lower edge.
    ticket = { x: tk.x + tk.w * 0.04, y: tk.y - kiln.h * 0.16, w: tk.w * 0.92, h: tk.h + kiln.h * 0.16 };
  } else if (rc.aspect === "square") {
    let top: Rect;
    [top, map, copy] = splitV(body, [1, { px: body.h * 0.16 }, { px: body.h * 0.2 }], g * 0.8);
    let tk: Rect;
    [kiln, tk] = splitH(top, [0.4, 0.6], g);
    ticket = { x: tk.x - kiln.w * 0.12, y: tk.y + top.h * 0.04, w: tk.w + kiln.w * 0.12, h: top.h * 0.92 };
  } else {
    let right: Rect;
    [kiln, right] = splitH(body, [0.34, 0.66], g * 1.4);
    [ticket, map, copy] = splitV(right, [1.25, { px: right.h * 0.2 }, { px: right.h * 0.2 }], g * 0.7);
  }
  let mascot: Lo["mascot"] = null;
  if (rc.options.show.mascot) {
    const size = pick(rc, { tall: 130, square: 100, wide: 120 }) * s;
    const box = mascotBounds("ember", size);
    if (rc.aspect === "wide") mascot = { x: kiln.x + box.w * 0.55, y: kiln.y + kiln.h + box.h * 0.08, size };
    else mascot = { x: copy.x + copy.w - box.w / 2, y: copy.y + copy.h, size };
  }
  return { header: L.header, footer: L.footer, kiln, ticket, map, copy, mascot };
}

const streakOf = (rc: RenderContext) => rc.year.longestStreak;

/** Brick kiln with a glass-fronted firebox; fire scales with the streak. */
function drawKiln(rc: RenderContext, r: Rect) {
  const { ctx, s, palette, t } = rc;
  const st = streakOf(rc);
  const heat = clamp(st.length / 30);
  const brick = palette.dark ? mix(palette.accents[0], palette.bg, 0.55) : mix(palette.accents[0], palette.ink, 0.35);
  const mortar = palette.dark ? palette.bgShade : mix(palette.bg, palette.ink, 0.1);
  const frame = roundRectPath(r, 14 * s);
  ctx.save();
  ctx.clip(frame);
  ctx.fillStyle = mortar;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const bh = Math.max(14 * s, r.h * 0.07);
  const bw = bh * 2.3;
  riso(rc, [brick, alpha(palette.accents[1], 0.3)], (ink) => {
    ctx.fillStyle = ink;
    for (let row = 0, y = r.y; y < r.y + r.h; row += 1, y += bh) {
      for (let x = r.x - (row % 2 ? bw / 2 : 0); x < r.x + r.w; x += bw) ctx.fill(roundRectPath({ x: x + 2 * s, y: y + 2 * s, w: bw - 4 * s, h: bh - 4 * s }, 2 * s));
    }
  });
  ctx.restore();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(2, 4 * s);
  ctx.stroke(frame);

  // Firebox (arched mouth) behind glass.
  const box = inset(r, { x: r.w * 0.12, top: r.h * 0.2, bottom: r.h * 0.12 });
  const mouth = new Path2D();
  const ar = Math.min(box.w / 2, box.h * 0.5);
  mouth.moveTo(box.x, box.y + box.h);
  mouth.lineTo(box.x, box.y + ar);
  mouth.ellipse(box.x + box.w / 2, box.y + ar, box.w / 2, ar, 0, Math.PI, 0);
  mouth.lineTo(box.x + box.w, box.y + box.h);
  mouth.closePath();
  const ignite = easeOutExpo(span(t, T.ignite, 1.2));
  ctx.save();
  ctx.clip(mouth);
  const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
  g.addColorStop(0, "#120C18");
  g.addColorStop(1, mix(palette.fire[4], "#120C18", 0.3 + 0.6 * (1 - heat * ignite)));
  ctx.fillStyle = g;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  halftone(rc, box, (u, v) => 1 - v * 0.3, { color: alpha(palette.accents[0], 0.14), cell: 8 });
  if (st.length > 0 && ignite > 0) {
    // A long, low firebox burns as a row of fires; a tall one as a single blaze.
    const count = box.w / box.h > 1.8 && heat > 0.3 ? 3 : 1;
    const intensity = ignite * (0.15 + 0.85 * heat);
    const fw = Math.min((box.w * 0.9) / count, (box.h * 1.05) / (0.8 + 2.2 * intensity)) * (0.45 + 0.55 * heat);
    for (let i = 0; i < count; i += 1) {
      const x = box.x + (box.w * (i + 0.5)) / count;
      drawFire(ctx, { x, y: box.y + box.h * 1.02, width: fw * (i === 1 ? 1.1 : 0.95), intensity: intensity * (i === 1 || count === 1 ? 1 : 0.85), t, seed: rc.seed + i * 17, palette, quality: rc.quality });
    }
  }
  drawEmbers(ctx, box, { t, seed: rc.seed + 3, density: ignite * (0.2 + 1.4 * heat), palette, quality: rc.quality });
  ctx.restore();
  ctx.save();
  ctx.clip(mouth);
  glassPane(rc, box, { radius: 6, shadow: false, strength: 0.7 });
  ctx.restore();
  ctx.strokeStyle = palette.dark ? "#0B0910" : palette.ink;
  ctx.lineWidth = Math.max(3, 7 * s);
  ctx.stroke(mouth);
  // Dial plate on the chimney breast.
  const lab = clamp((r.h * 0.05) / s, 11, 18);
  const plateText = st.length ? `Kiln at ${Math.round(600 + 700 * heat)}°` : "Kiln resting";
  const pw = Math.min(r.w * 0.8, measureMono(rc, plateText, lab) + 28 * s);
  const plate = { x: r.x + (r.w - pw) / 2, y: r.y + r.h * 0.08 - lab * s * 0.9, w: pw, h: lab * s * 1.8 };
  ctx.fillStyle = palette.accents[3];
  ctx.fill(roundRectPath(plate, 4 * s));
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.stroke(roundRectPath(plate, 4 * s));
  monoLabel(rc, plateText, r.x + r.w / 2, plate.y + plate.h / 2, { size: lab, align: "center", baseline: "middle", color: palette.onAccent, weight: 700, maxWidth: pw - 12 * s });
}

/** The ticket: torn left edge, perforated stub, the count, the dates and one punched hole per day. */
function drawTicket(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const st = streakOf(rc);
  const paper = palette.dark ? mix(palette.bgShade, palette.ink, 0.07) : "#FFF8EC";
  const sheet = paperSheet(rc, r, { torn: { left: true, right: true }, color: paper, seed: rc.seed + 11 });
  ctx.save();
  ctx.clip(sheet);
  ctx.fillStyle = palette.accents[0];
  ctx.fillRect(r.x, r.y, r.w, Math.max(6 * s, r.h * 0.035));
  ctx.restore();
  const wide = r.w / r.h > 1.6;
  const pad = Math.min(r.w, r.h) * 0.07;
  const inner = inset(r, { x: pad * 1.2, top: pad * 1.1, bottom: pad });
  // Stub split: holes on a stub to the right on wide tickets, below on narrow ones.
  const [main, stub] = wide ? splitH(inner, [0.58, 0.42], pad * 1.6) : splitV(inner, [0.66, 0.34], pad * 1.4);
  if (wide) perforation(rc, stub.x - pad * 0.8, r.y + 14 * s, stub.x - pad * 0.8, r.y + r.h - 14 * s, { color: palette.bg });
  else perforation(rc, r.x + 20 * s, stub.y - pad * 0.7, r.x + r.w - 20 * s, stub.y - pad * 0.7, { color: palette.bg });

  const lab = clamp((main.h * 0.07) / s, 12, 22);
  monoLabel(rc, "Admit one · Heatwave", main.x, main.y + lab * s, { size: lab, weight: 700, color: palette.accentText, maxWidth: main.w });
  const countBox = { x: main.x, y: main.y + lab * s * 1.8, w: main.w, h: main.h - lab * s * 1.8 - lab * s * 3.2 };
  const cs = Math.min((countBox.h * 0.95) / s, fitBlock(rc, formatInt(st.length), { family: "display", size: 420 }, countBox.w * 0.6, countBox.h, 1).size);
  const base = countBox.y + countBox.h * 0.5 + cs * s * 0.36;
  const num = odometer(rc, st.length, countBox.x - cs * s * 0.03, base, { family: "display", size: cs, color: palette.ink }, { start: T.count });
  const unit = clamp(cs * 0.17, 14, 30);
  const ux = countBox.x + Math.max(num.width, measureDigits(rc, st.length, cs)) + 18 * s;
  monoLabel(rc, st.length === 1 ? "day" : "days", ux, base - cs * s * 0.45, { size: unit, weight: 700, color: palette.ink, maxWidth: main.x + main.w - ux });
  monoLabel(rc, "in a row", ux, base - cs * s * 0.45 + unit * s * 1.5, { size: unit * 0.85, color: palette.inkSoft, maxWidth: main.x + main.w - ux });
  withRise(rc, T.dates, 0, () => {
    const dy = main.y + main.h - lab * s * 0.6;
    const text = st.start && st.end ? (st.start === st.end ? formatDay(st.start, { month: "long", day: "numeric" }) : `${formatDay(st.start)}  →  ${formatDay(st.end)}`) : "No dates to punch";
    drawText(rc, text, main.x, dy, { family: "mono", size: lab * 1.15, weight: 600, color: palette.ink, tracking: 0.04, maxWidth: main.w });
  });

  // Punched holes, one per day.
  const n = Math.min(st.length, HOLE_CAP);
  const extra = st.length - n;
  const area = inset(stub, { bottom: extra > 0 ? lab * s * 2 : 0 });
  if (n === 0) {
    drawText(rc, "Unpunched. Saved for next year.", area.x + area.w / 2, area.y + area.h / 2, { family: "hand", size: clamp((area.h * 0.18) / s, 14, 30), color: palette.inkSoft, align: "center", baseline: "middle", maxWidth: area.w });
    return;
  }
  const aspect = area.w / Math.max(1, area.h);
  let cols = Math.max(1, Math.ceil(Math.sqrt(n * aspect)));
  let rows = Math.ceil(n / cols);
  while (rows > 1 && (cols - 1) * rows >= n) cols -= 1;
  rows = Math.ceil(n / cols);
  const pitch = Math.min(area.w / cols, area.h / rows, 90 * s);
  const rad = pitch * 0.32;
  const gx = area.x + (area.w - pitch * cols) / 2;
  const gy = area.y + (area.h - pitch * rows) / 2;
  const step = Math.min(0.06, 1.2 / n);
  for (let i = 0; i < n; i += 1) {
    const k = easeOutBack(clamp((rc.t - T.holes - i * step) / 0.18));
    const cx = gx + (i % cols + 0.5) * pitch;
    const cy = gy + (Math.floor(i / cols) + 0.5) * pitch;
    // Faint ring where the hole will go, then the punch.
    ctx.strokeStyle = alpha(palette.ink, 0.18);
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
    if (k <= 0) continue;
    // A punched hole lets the kiln glow through: ember colour with a shadowed upper rim.
    ctx.save();
    ctx.fillStyle = mix(palette.fire[3], palette.fire[1], n > 1 ? i / (n - 1) : 0.5);
    ctx.beginPath();
    ctx.arc(cx, cy, rad * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = alpha("#120C18", 0.45);
    ctx.beginPath();
    ctx.arc(cx, cy, rad * k, Math.PI * 1.05, Math.PI * 1.95);
    ctx.arc(cx, cy + rad * 0.28 * k, rad * 0.92 * k, Math.PI * 1.9, Math.PI * 1.1, true);
    ctx.fill();
    ctx.strokeStyle = alpha(palette.ink, 0.5);
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.stroke();
    ctx.restore();
  }
  if (extra > 0 && rc.t > T.holes + n * step) {
    monoLabel(rc, `+ ${formatInt(extra)} more days`, stub.x + stub.w / 2, stub.y + stub.h - lab * s * 0.4, { size: lab, align: "center", weight: 700, color: palette.accentText });
  }
}

function measureMono(rc: RenderContext, text: string, size: number) {
  return measureText(rc, text, { family: "mono", size, weight: 700, tracking: 0.06, uppercase: true });
}

function measureDigits(rc: RenderContext, n: number, size: number) {
  rc.ctx.font = `400 ${size * rc.s}px ${rc.fonts.display}`;
  return rc.ctx.measureText(formatInt(n)).width;
}

function drawMap(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const st = streakOf(rc);
  const lab = clamp((r.h * 0.12) / s, 11, 16);
  monoLabel(rc, st.length ? "Where it burned" : "No burn marks this year", r.x, r.y + lab * s, { size: lab, weight: 600, color: palette.inkSoft });
  heatmapGrid(rc, rc.year, inset(r, { top: lab * s * 1.6 }), {
    appear: appear(rc, T.map, 1.0, (p) => p),
    orientation: "horizontal",
    highlight: st.length > 0 ? { start: st.start, end: st.end } : null,
    labels: r.h > 90 * s,
  });
}

function copyText(rc: RenderContext) {
  const st = streakOf(rc);
  const fmt: Intl.DateTimeFormatOptions = { month: rc.aspect === "wide" ? "short" : "long", day: "numeric" };
  if (st.length >= 2 && st.start && st.end) {
    return {
      head: `${formatInt(st.length)} days in a row, from ${formatDay(st.start, fmt)} to ${formatDay(st.end, fmt)}.`,
      sub: "The grass was green. Not touched. Just green.",
    };
  }
  if (st.length === 1 && st.start) return { head: `One warm day: ${formatDay(st.start, { month: "long", day: "numeric" })}.`, sub: "Every heatwave starts somewhere." };
  return { head: "No heatwave this year.", sub: "Mild and breezy. Perfect weather for a walk." };
}

function drawCopy(rc: RenderContext, r: Rect, mascotW: number) {
  const { s, palette } = rc;
  const { head, sub } = copyText(rc);
  const w = rc.aspect === "wide" ? r.w : r.w - mascotW * 0.9;
  const headSt: TextStyle = { family: "display", size: pick(rc, { tall: 50, square: 36, wide: 44 }), minSize: 18, lineHeight: 1.08, color: palette.ink };
  const subSt: TextStyle = { family: "hand", size: pick(rc, { tall: 34, square: 26, wide: 30 }), minSize: 14, weight: 500, lineHeight: 1.15, color: palette.accentText };
  const hb = fitBlock(rc, head, headSt, w, r.h * 0.62, 3);
  let y = r.y + hb.size * s * 0.9;
  hb.lines.forEach((line, i) => withRise(rc, T.copy, i, () => drawText(rc, line, r.x, y + i * hb.lineHeight, { ...headSt, size: hb.size })));
  y += (hb.lines.length - 1) * hb.lineHeight + hb.size * s * 0.3 + subSt.size * s * 1.1;
  const sb = fitBlock(rc, sub, subSt, w, Math.max(subSt.size * s, r.y + r.h - y + subSt.size * s), 2);
  sb.lines.forEach((line, i) => withRise(rc, T.line2, i, () => drawText(rc, line, r.x, y + i * sb.lineHeight, { ...subSt, size: sb.size })));
}

function emberPose(rc: RenderContext): MascotPose {
  const n = streakOf(rc).length;
  if (n <= 2) return "sleepy";
  if (n >= 14) return "cool";
  return "happy";
}

export const heatwave: CardDef = {
  id: "heatwave",
  title: "Heatwave",
  idea: "The longest streak as a kiln ticket, punched once for every day in a row.",
  scope: "year",
  duration: 5.5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "kiln", label: "Kiln" },
    { id: "ticket", label: "Ticket" },
    { id: "map", label: "Year map" },
    { id: "copy", label: "Forecast copy" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 07 · Heatwave", start: T.header }));
    element(rc, "kiln", "Kiln", lo.kiln, (r) => withRise(rc, T.kiln, 0, () => drawKiln(rc, r)));
    element(rc, "ticket", "Ticket", lo.ticket, (r) => withRise(rc, T.ticket, 0, () => drawTicket(rc, r)), { rotation: pick(rc, { tall: -0.025, square: -0.03, wide: -0.02 }) });
    element(rc, "map", "Year map", lo.map, (r) => drawMap(rc, r));
    const mascotW = lo.mascot ? mascotBounds("ember", lo.mascot.size).w : 0;
    element(rc, "copy", "Forecast copy", lo.copy, (r) => drawCopy(rc, r, mascotW));
    if (lo.mascot) {
      const m = lo.mascot;
      const box = mascotBounds("ember", m.size);
      element(rc, "mascot", "Mascot", { x: m.x - box.w / 2, y: m.y - box.h, w: box.w, h: box.h }, () =>
        drawMascot(rc.ctx, "ember", { x: m.x, y: m.y, size: m.size, pose: emberPose(rc), t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot }),
      );
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate VII · Longest streak ${formatInt(streakOf(rc).length)}d`, start: T.footer }));
  },
};
