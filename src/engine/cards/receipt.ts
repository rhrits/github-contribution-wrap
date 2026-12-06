/**
 * RECEIPT — "Forecast Receipt". The year as a thermal-paper receipt from the Commit Isle Weather
 * Bureau: zig-zag torn ends, mono line items with dotted leaders, a total line, a barcode made
 * from the login and "THANK YOU FOR SHIPPING". It lies slightly rotated on the paper desk under a
 * strip of tape while a mascot peeks out from behind it. Wide formats set a headline beside it.
 * The receipt "prints": its lines appear top to bottom, then the total lands.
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
  grain,
  hashString,
  mascotFor,
  monoLabel,
  mulberry32,
  paperBackground,
  pick,
  splitH,
  splitV,
  tape,
  userOf,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, title: 0.2, sub: 0.6, receipt: 0.25, lines: 0.55, lineStep: 0.07, total: 1.75, barcode: 1.95, thanks: 2.1, tape: 0.5, mascot: 1.5, footer: 0.4 };

/** Thermal paper and its print ink: an object on the desk, the same on every palette. */
const PAPER = "#FBF8F0";
const INK = "#2B2631";

type Item = { label: string; value: string };

function items(rc: RenderContext): Item[] {
  const y = rc.year;
  const out: Item[] = [
    { label: "Contributions", value: formatInt(y.total) },
    { label: "Active days", value: `${y.activeDays} / ${y.elapsedDays}` },
    { label: "Heatwave", value: y.longestStreak.length ? `${y.longestStreak.length} ${y.longestStreak.length === 1 ? "day" : "days"}` : "none" },
    { label: "Big storm", value: y.busiestDay && y.busiestDay.count > 0 ? `${formatInt(y.busiestDay.count)} · ${formatDay(y.busiestDay.date)}` : "none" },
    { label: "Rainy season", value: y.total > 0 && y.bestMonth ? y.bestMonth.label : "none" },
    { label: "Stormiest weekday", value: y.total > 0 && y.bestWeekday ? y.bestWeekday.label : "none" },
    { label: "Clear-sky days", value: formatInt(Math.max(0, y.elapsedDays - y.activeDays)) },
    { label: "Climate type", value: y.persona.name },
    { label: "Storm rating", value: `Cat. ${y.power.name}` },
  ];
  // The link card is short: keep the headline items only.
  return rc.format.id === "og" ? out.filter((it) => it.label !== "Clear-sky days" && it.label !== "Active days" && it.label !== "Big storm") : out;
}

/** Receipt height in units of its font size, for fitting. */
const RECEIPT_UNITS_W = 30;
const receiptUnitsH = (n: number) => 4 + 6.2 + 1.2 + n * 1.75 + 1.4 + 3.4 + 1.4 + 5.6 + 5.2 + 2.6;

type Lo = { header: Rect; footer: Rect; headline: Rect | null; receipt: Rect; unit: number; mascot: { x: number; y: number; size: number } | null };

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const n = items(rc).length;
  const uh = receiptUnitsH(n);
  let headline: Rect | null;
  let area: Rect;
  if (rc.aspect === "tall") {
    [headline, area] = splitV(body, [{ px: Math.min(body.h * 0.16, 230 * s) }, 1], L.gap);
  } else {
    // Receipt on the left, the headline beside it like a note next to a till slip.
    [area, headline] = splitH(body, [0.5, 0.5], L.gap * 1.5);
  }
  // The -2° tilt lifts one corner by about 4% of the width; keep that inside the area too.
  const unit = Math.min(area.h / (uh + 1.2 + RECEIPT_UNITS_W * 0.04), (area.w * 0.86) / RECEIPT_UNITS_W, 30 * s);
  const w = unit * RECEIPT_UNITS_W;
  const h = unit * uh;
  const receipt = { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
  let mascot: Lo["mascot"] = null;
  if (rc.options.show.mascot) {
    const size = clamp(w * 0.3, 70 * s, 170 * s);
    // Peeks out from behind the receipt's right edge, a little below the middle.
    // Tall: from behind the right edge; side by side: from the left, away from the headline.
    const fromRight = rc.aspect === "tall";
    mascot = { x: fromRight ? receipt.x + receipt.w + size * 0.12 : receipt.x - size * 0.12, y: receipt.y + receipt.h * 0.62, size };
  }
  return { header: L.header, footer: L.footer, headline, receipt, unit, mascot };
}

function zigzagPath(r: Rect, tooth: number) {
  const p = new Path2D();
  const n = Math.max(6, Math.round(r.w / tooth));
  const step = r.w / n;
  p.moveTo(r.x, r.y + tooth * 0.5);
  for (let i = 0; i < n; i += 1) {
    p.lineTo(r.x + step * (i + 0.5), r.y);
    p.lineTo(r.x + step * (i + 1), r.y + tooth * 0.5);
  }
  p.lineTo(r.x + r.w, r.y + r.h - tooth * 0.5);
  for (let i = n - 1; i >= 0; i -= 1) {
    p.lineTo(r.x + step * (i + 0.5), r.y + r.h);
    p.lineTo(r.x + step * i, r.y + r.h - tooth * 0.5);
  }
  p.closePath();
  return p;
}

function barcode(rc: RenderContext, x: number, y: number, w: number, h: number) {
  const { ctx } = rc;
  const rand = mulberry32(hashString(userOf(rc).login.toLowerCase()));
  const widths: number[] = [];
  let total = 0;
  while (total < 200) {
    const b = 1 + Math.floor(rand() * 3);
    const g = 1 + Math.floor(rand() * 2);
    widths.push(b, g);
    total += b + g;
  }
  const k = w / total;
  ctx.fillStyle = INK;
  let cx = x;
  for (let i = 0; i < widths.length; i += 2) {
    ctx.fillRect(cx, y, widths[i] * k, h);
    cx += (widths[i] + widths[i + 1]) * k;
  }
}

function dashed(rc: RenderContext, x: number, y: number, w: number, u: number) {
  const { ctx } = rc;
  ctx.fillStyle = alpha(INK, 0.7);
  for (let dx = x; dx < x + w; dx += u * 0.6) ctx.fillRect(dx, y, u * 0.32, Math.max(1, u * 0.08));
}

function drawReceipt(rc: RenderContext, r: Rect, u: number) {
  const { ctx, s, t } = rc;
  const k = appear(rc, T.receipt, 0.7);
  if (k <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.6);
  ctx.translate(0, (1 - k) * 60 * s);
  const tooth = u * 0.9;
  const shape = zigzagPath(r, tooth);
  ctx.save();
  ctx.shadowColor = rc.palette.dark ? "rgba(0,0,0,0.55)" : "rgba(40,25,10,0.22)";
  ctx.shadowBlur = 18 * s;
  ctx.shadowOffsetY = 8 * s;
  ctx.fillStyle = PAPER;
  ctx.fill(shape);
  ctx.restore();
  grain(rc, r, { clip: shape, strength: 0.45 });
  // Thermal fade toward the bottom and a faint curl shadow on one side.
  ctx.save();
  ctx.clip(shape);
  const curl = ctx.createLinearGradient(r.x, 0, r.x + r.w, 0);
  curl.addColorStop(0, "rgba(60,40,20,0.06)");
  curl.addColorStop(0.12, "rgba(60,40,20,0)");
  curl.addColorStop(0.9, "rgba(60,40,20,0)");
  curl.addColorStop(1, "rgba(60,40,20,0.08)");
  ctx.fillStyle = curl;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();

  const px = r.x + u * 1.6;
  const pw = r.w - u * 3.2;
  const cx = r.x + r.w / 2;
  const mono = (size: number, weight = 500): TextStyle => ({ family: "mono", size: (size * u) / s, weight, color: INK, uppercase: true, tracking: 0.04 });
  let y = r.y + u * 2.6;
  const line = (i: number, draw: () => void) => {
    const p = clamp((t - T.lines - i * T.lineStep) / 0.18);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha *= p;
    draw();
    ctx.restore();
  };
  let li = 0;
  // Header block.
  line(li++, () => drawText(rc, "Commit Isle", cx, y + u * 1.2, { ...mono(1.5, 800), family: "display", uppercase: false, align: "center", maxWidth: pw }));
  y += u * 2.1;
  line(li++, () => drawText(rc, "Weather Bureau", cx, y + u * 0.9, { ...mono(0.95, 700), align: "center", tracking: 0.2, maxWidth: pw }));
  y += u * 1.6;
  const u0 = userOf(rc);
  const who = rc.options.show.handle ? `@${u0.login}` : rc.options.show.name && u0.name ? u0.name : "Station guest";
  line(li++, () => {
    drawText(rc, `Station: ${who}`, px, y + u * 0.8, { ...mono(0.78), maxWidth: pw * 0.62 });
    drawText(rc, `Vol. ${rc.year.year}`, px + pw, y + u * 0.8, { ...mono(0.78), align: "right" });
  });
  y += u * 1.25;
  const last = rc.year.days.length ? rc.year.days[rc.year.days.length - 1].date : null;
  line(li++, () => {
    drawText(rc, "Period", px, y + u * 0.8, mono(0.78));
    drawText(rc, `Jan 1 – ${last ? formatDay(last) : "Dec 31"}`, px + pw, y + u * 0.8, { ...mono(0.78), align: "right" });
  });
  y += u * 1.25;
  line(li++, () => dashed(rc, px, y + u * 0.6, pw, u));
  y += u * 1.2;
  // Items.
  items(rc).forEach((it) => {
    line(li++, () => {
      const lw = drawText(rc, it.label, px, y + u * 1.0, mono(0.9)).width;
      const vw = drawText(rc, it.value, px + pw, y + u * 1.0, { ...mono(0.9, 700), align: "right", maxWidth: pw - lw - u * 1.5, minSize: 6 }).width;
      ctx.fillStyle = alpha(INK, 0.55);
      for (let dx = px + lw + u * 0.4; dx < px + pw - vw - u * 0.4; dx += u * 0.45) ctx.fillRect(dx, y + u * 0.92, Math.max(1, u * 0.09), Math.max(1, u * 0.09));
    });
    y += u * 1.75;
  });
  line(li++, () => dashed(rc, px, y + u * 0.6, pw, u));
  y += u * 1.4;
  // Total.
  const tk = clamp((t - T.total) / 0.25);
  if (tk > 0) {
    ctx.save();
    ctx.globalAlpha *= tk;
    const sc = 1 + (1 - tk) * 0.4;
    ctx.translate(cx, y + u * 1.6);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -(y + u * 1.6));
    drawText(rc, "Total rainfall", px, y + u * 2.2, mono(1.05, 800));
    drawText(rc, formatInt(rc.year.total), px + pw, y + u * 2.5, { family: "display", size: (2.3 * u) / s, color: INK, align: "right", maxWidth: pw * 0.5 });
    ctx.restore();
  }
  y += u * 3.4;
  line(li++, () => {
    dashed(rc, px, y + u * 0.3, pw, u);
    dashed(rc, px, y + u * 0.6, pw, u);
  });
  y += u * 1.4;
  // Barcode.
  const bk = clamp((t - T.barcode) / 0.3);
  if (bk > 0) {
    ctx.save();
    ctx.globalAlpha *= bk;
    const bw = pw * 0.86;
    barcode(rc, cx - bw / 2, y, bw * bk, u * 3.6);
    drawText(rc, (rc.options.show.handle ? u0.login : "commit-isle").split("").join(" "), cx, y + u * 4.7, { ...mono(0.7), align: "center", maxWidth: pw });
    ctx.restore();
  }
  y += u * 5.6;
  const hk = clamp((t - T.thanks) / 0.3);
  if (hk > 0) {
    ctx.save();
    ctx.globalAlpha *= hk;
    drawText(rc, "Thank you for shipping", cx, y + u * 1.3, { ...mono(1.15, 800), align: "center", maxWidth: pw });
    drawText(rc, "*** Keep for your records ***", cx, y + u * 2.9, { ...mono(0.7), align: "center", maxWidth: pw });
    drawText(rc, "No refunds on weather.", cx, y + u * 4.2, { ...mono(0.7), align: "center", uppercase: false, family: "hand", size: (0.95 * u) / s, maxWidth: pw });
    ctx.restore();
  }
  ctx.restore();

  // Tape across the top edge.
  const tp = appear(rc, T.tape, 0.4);
  if (tp > 0) {
    ctx.save();
    ctx.globalAlpha *= tp;
    tape(rc, cx + r.w * 0.05, r.y + u * 0.4, Math.min(r.w * 0.5, 220 * s), 0.05);
    ctx.restore();
  }
}

function drawHeadline(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const tall = rc.aspect === "tall";
  const ks = pick(rc, { tall: 22, square: 20, wide: 22 });
  const title = "Your year, itemised.";
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 96, square: 74, wide: 110 }), minSize: 30, lineHeight: 1.0, color: palette.ink };
  const subSt: TextStyle = { family: "body", size: pick(rc, { tall: 30, square: 26, wide: 32 }), minSize: 14, weight: 500, lineHeight: 1.25, color: palette.inkSoft };
  const sub = `Printed by the Commit Isle Weather Bureau. ${formatInt(rc.year.total)} contributions, ${rc.year.power.name.toLowerCase()} conditions, climate type ${rc.year.persona.name}.`;
  const block = fitBlock(rc, title, st, r.w, tall ? r.h - ks * s * 2.2 : r.h * 0.45, tall ? 1 : 3);
  const subH = tall ? 0 : subSt.size * s * 4;
  const total = ks * s * 2 + block.height + (tall ? 0 : subH + 20 * s);
  const top = tall ? r.y : r.y + Math.max(0, (r.h - total) / 2);
  withRise(rc, T.title, 0, () => monoLabel(rc, `Forecast receipt · Vol. ${rc.year.year}`, r.x, top + ks * s, { size: ks, weight: 700, color: palette.accentText, maxWidth: r.w }));
  const by = top + ks * s * 2 + block.size * s * 0.82;
  block.lines.forEach((line, i) => withRise(rc, T.title + 0.05, i + 1, () => drawText(rc, line, r.x, by + i * block.lineHeight, { ...st, size: block.size })));
  if (!tall) {
    const sb = fitBlock(rc, sub, subSt, r.w * 0.94, subH, 3);
    const sy = by + (block.lines.length - 1) * block.lineHeight + block.size * s * 0.3 + sb.size * s * 1.4;
    sb.lines.forEach((line, i) => withRise(rc, T.sub, i, () => drawText(rc, line, r.x, sy + i * sb.lineHeight, { ...subSt, size: sb.size })));
  }
}

export const receipt: CardDef = {
  id: "receipt",
  title: "Forecast Receipt",
  idea: "Your year as a thermal-paper receipt from the Commit Isle Weather Bureau.",
  scope: "year",
  duration: 5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "headline", label: "Headline" },
    { id: "mascot", label: "Mascot" },
    { id: "receipt", label: "Receipt" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "Receipt · Keep it", start: T.header }));
    if (lo.headline) element(rc, "headline", "Headline", lo.headline, (r) => drawHeadline(rc, r));
    if (lo.mascot) {
      const m = lo.mascot;
      const id = mascotFor(rc);
      const b = mascotBounds(id, m.size);
      element(rc, "mascot", "Mascot", { x: m.x - b.w / 2, y: m.y - b.h, w: b.w, h: b.h }, () =>
        drawMascot(rc.ctx, id, { x: m.x, y: m.y, size: m.size, pose: "happy", t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot }),
      );
    }
    element(rc, "receipt", "Receipt", lo.receipt, (r) => drawReceipt(rc, r, lo.unit), { rotation: -0.035 });
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: "Extra · Forecast receipt", start: T.footer }));
  },
};
