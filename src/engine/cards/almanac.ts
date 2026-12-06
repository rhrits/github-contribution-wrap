/**
 * ALMANAC — "The Almanac Page". The closing summary and the main share card: one printed page
 * that holds the whole year. Hierarchy: the total (hero) → storm rating with its ladder →
 * a dotted-leader ledger (heatwave, rainy season, stormiest day, climate type, flagged extras)
 * → a compact full-year calendar. Identity per show flags; up to 3 unlocked stickers slapped on.
 * Arranged differently on tall, square and wide rather than as an even grid.
 */
import { drawSticker, stickerBounds } from "@/engine/art/stickers";
import { POWER_LADDER } from "@/lib/wrap/narrative";
import { formatDay } from "@/lib/wrap/stats";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  avatarBadge,
  cardLayout,
  clamp,
  ctxOf,
  currentScale,
  displayName,
  drawText,
  easeOutBack,
  easeOutExpo,
  element,
  fitBlock,
  footer,
  formatInt,
  handleText,
  heatAt,
  heatmapGrid,
  inset,
  makeCanvas,
  measureText,
  mix,
  monoLabel,
  odometer,
  paperBackground,
  paperSheet,
  pick,
  risoFill,
  roundRectPath,
  showAvatar,
  splitH,
  splitV,
  span,
  tape,
  topLanguages,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, frame: 0.0, identity: 0.15, year: 0.35, total: 0.3, rating: 0.7, ladder: 0.85, ledger: 1.0, heatmap: 1.1, stickers: 1.9, footer: 0.4 };

type Row = { label: string; value: string };

type Lo = {
  header: Rect;
  footer: Rect;
  identity: Rect;
  total: Rect;
  rating: Rect;
  ledger: Rect;
  ledgerCols: number;
  ledgerRows: number;
  heatmap: Rect;
  stickers: { x: number; y: number; size: number; rot: number }[];
};

function ledgerRows(rc: RenderContext): Row[] {
  const y = rc.year;
  const { show } = rc.options;
  const p = rc.data.payload;
  const rows: Row[] = [];
  const streak = y.longestStreak.length;
  rows.push({ label: "Heatwave", value: streak > 0 ? `${streak} ${streak === 1 ? "day" : "days"}` : "None yet" });
  rows.push({ label: "Rainy season", value: y.total > 0 && y.bestMonth ? y.bestMonth.label : "Clear all year" });
  rows.push({ label: "Stormiest day", value: y.total > 0 && y.bestWeekday ? `${y.bestWeekday.label}s` : "All calm" });
  rows.push({ label: "Climate type", value: y.persona.name });
  if (show.languages && p.languages.length) rows.push({ label: "Prevailing wind", value: topLanguages(p.languages, 2).filter((l) => l.name !== "Other").map((l) => l.name).join(", ") });
  if (show.stars && p.totalStars > 0) rows.push({ label: "Stars", value: `★ ${formatInt(p.totalStars)}` });
  if (show.followers) rows.push({ label: "Followers", value: formatInt(p.user.followers) });
  if (show.repoCount) rows.push({ label: "Stations", value: formatInt(p.user.publicRepos) });
  if (y.busiestDay && y.busiestDay.count > 0) rows.push({ label: "Big storm", value: `${formatInt(y.busiestDay.count)} on ${formatDay(y.busiestDay.date)}` });
  rows.push({ label: "Active days", value: `${y.activeDays} of ${y.elapsedDays}` });
  return rows;
}

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0, gap: pick(rc, { tall: 26, square: 22, wide: 26 }) });
  const body = L.body;
  const gap = L.gap;
  const story = rc.aspect === "tall" && rc.h / rc.w > 1.5;
  let identity: Rect;
  let total: Rect;
  let rating: Rect;
  let ledger: Rect;
  let heatmap: Rect;
  let ledgerCols: number;
  let ledgerRowsN: number;
  if (rc.aspect === "wide") {
    const [left, right] = splitH(body, [0.44, 0.56], gap * 1.6);
    [identity, total, rating] = splitV(left, [{ px: left.h * 0.22 }, 1, { px: left.h * 0.3 }], gap);
    const og = rc.format.id === "og";
    ledgerCols = 2;
    ledgerRowsN = og ? 3 : 4;
    [ledger, heatmap] = splitV(right, [1, { px: right.h * 0.4 }], gap);
  } else if (story) {
    ledgerCols = 1;
    ledgerRowsN = 7;
    [identity, total, rating, ledger, heatmap] = splitV(body, [{ px: 150 * s }, { px: 250 * s }, { px: 170 * s }, 1, { px: 160 * s }], gap);
  } else {
    // 4:5 and 1:1: the total and the rating share a row; the ledger runs in two columns.
    ledgerCols = 2;
    ledgerRowsN = rc.aspect === "tall" ? 4 : 3;
    let hero: Rect;
    const idH = pick(rc, { tall: 130, square: 110, wide: 110 }) * s;
    const heroH = body.h * (rc.aspect === "tall" ? 0.27 : 0.28);
    const hmH = body.h * (rc.aspect === "tall" ? 0.17 : 0.2);
    [identity, hero, ledger, heatmap] = splitV(body, [{ px: idH }, { px: heroH }, 1, { px: hmH }], gap);
    [total, rating] = splitH(hero, [1.1, 1], gap);
  }
  // Up to three stickers, slapped over the calendar's corners and (where the total has the full
  // width) beside the hero number; never over the ledger or the rating.
  const st = pick(rc, { tall: story ? 150 : 128, square: 116, wide: 130 }) * s;
  const stickers = [
    { x: heatmap.x + heatmap.w - st * 0.35, y: heatmap.y + Math.max(st * 0.3, heatmap.h * 0.42), size: st, rot: 0.1 },
    { x: heatmap.x + st * 0.22, y: heatmap.y + heatmap.h - st * 0.02, size: st * 0.92, rot: -0.12 },
  ];
  if (story || rc.aspect === "wide") stickers.push({ x: total.x + total.w - st * 0.55, y: total.y + total.h * 0.55, size: st * 1.05, rot: 0.08 });
  return { header: L.header, footer: L.footer, identity, total, rating, ledger, ledgerCols, ledgerRows: ledgerRowsN, heatmap, stickers };
}

/** Printed page border: a double rule inset from the trim, drawn in on entry. */
function pageFrame(rc: RenderContext) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.frame, 1.0);
  const m = pick(rc, { tall: 26, square: 22, wide: 22 }) * s;
  const r = { x: m, y: m, w: rc.w - m * 2, h: rc.h - m * 2 };
  ctx.save();
  ctx.globalAlpha *= k * 0.8;
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1, 2.5 * s);
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.lineWidth = Math.max(1, 1 * s);
  ctx.strokeRect(r.x + 7 * s, r.y + 7 * s, r.w - 14 * s, r.h - 14 * s);
  // Corner fleurons: small filled diamonds.
  ctx.fillStyle = palette.accents[0];
  for (const [x, y] of [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x, r.y + r.h],
    [r.x + r.w, r.y + r.h],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x, y - 9 * s);
    ctx.lineTo(x + 9 * s, y);
    ctx.lineTo(x, y + 9 * s);
    ctx.lineTo(x - 9 * s, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawIdentity(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  let x = r.x;
  if (showAvatar(rc)) {
    const size = Math.min(r.h * 0.92, 150 * s);
    withRise(rc, T.identity, 0, () => avatarBadge(rc, { x: r.x, y: r.y + (r.h - size) / 2, w: size, h: size }, { style: "circle" }));
    x += size + 22 * s;
  }
  // Year plate on the right.
  const yearSize = Math.min(r.h * 0.62, 96 * s) / s;
  const yearW = measureText(rc, String(rc.year.year), { family: "display", size: yearSize }) + 30 * s;
  const plate = { x: r.x + r.w - yearW, y: r.y + (r.h - yearSize * s * 1.2) / 2, w: yearW, h: yearSize * s * 1.2 };
  const yk = easeOutBack(clamp((rc.t - T.year) / 0.5));
  if (yk > 0) {
    ctx.save();
    const cx = plate.x + plate.w / 2;
    const cy = plate.y + plate.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate(-0.04);
    ctx.scale(yk, yk);
    ctx.translate(-cx, -cy);
    risoFill(rc, plate, [palette.accents[0], alpha(palette.accents[1], 0.3)], { radius: 8 * s, speckle: 0.04 });
    drawText(rc, String(rc.year.year), cx, cy, { family: "display", size: yearSize, color: palette.onAccent, align: "center", baseline: "middle" });
    monoLabel(rc, "Vol.", plate.x + 10 * s, plate.y - 8 * s, { size: 14, weight: 700, color: palette.ink });
    ctx.restore();
  }
  const textW = plate.x - x - 20 * s;
  const name = displayName(rc);
  const handle = handleText(rc);
  const showsHandle = !!handle && name !== handle;
  const nameMax = showsHandle ? r.h * 0.66 : r.h * 0.84;
  const nb = fitBlock(rc, name, { family: "display", size: pick(rc, { tall: 76, square: 60, wide: 70 }), minSize: 22, lineHeight: 1 }, textW, nameMax, 2);
  const blockH = nb.height + (showsHandle ? 34 * s : 0);
  const top = r.y + (r.h - blockH) / 2;
  nb.lines.forEach((line, i) => withRise(rc, T.identity + 0.05, i, () => drawText(rc, line, x, top + nb.size * s * 0.82 + i * nb.lineHeight, { family: "display", size: nb.size, color: palette.ink })));
  if (showsHandle) withRise(rc, T.identity + 0.12, 0, () => monoLabel(rc, handle, x, top + nb.height + 28 * s, { size: 20, color: palette.inkSoft, maxWidth: textW, tracking: 0.04 }));
}

function drawTotal(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ls = pick(rc, { tall: 20, square: 17, wide: 18 });
  withRise(rc, T.total, 0, () => monoLabel(rc, `Total rainfall · ${rc.year.year}`, r.x, r.y + ls * s, { size: ls, weight: 700, color: palette.accentText, maxWidth: r.w }));
  const text = formatInt(rc.year.total);
  const nb = fitBlock(rc, text, { family: "display", size: pick(rc, { tall: 230, square: 150, wide: 190 }), minSize: 50 }, r.w, r.h - ls * s * 4.4, 1);
  const base = r.y + ls * s * 1.8 + nb.size * s * 0.8;
  odometer(rc, rc.year.total, r.x - nb.size * s * 0.02, base, { family: "display", size: nb.size, color: palette.ink }, { start: T.total + 0.1 });
  const sub = rc.year.total === 0 ? "contributions. A perfectly clear sky." : rc.year.total === 1 ? "contribution, read as weather" : "contributions, read as weather";
  withRise(rc, T.total + 0.4, 0, () => drawText(rc, sub, r.x, base + nb.size * s * 0.2 + ls * s * 1.5, { family: "body", size: ls * 1.35, weight: 500, color: palette.inkSoft, maxWidth: r.w }));
}

/** Storm rating: "Category {name}" and an 8-rung ladder of rising bars, progress into the next. */
function drawRating(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.rating, 0.7);
  if (k <= 0) return;
  const pw = rc.year.power;
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.5);
  ctx.translate(0, (1 - k) * 18 * s);
  paperSheet(rc, r, { torn: { bottom: true, right: true }, color: palette.dark ? palette.bgShade : mix(palette.bg, "#FFFDF7", 0.65), seed: rc.seed + 3 });
  tape(rc, r.x + r.w * 0.16, r.y + 2 * s, Math.min(110 * s, r.w * 0.25), -0.08);
  const pad = Math.min(24 * s, r.h * 0.12);
  const inner = inset(r, pad);
  const wideRow = inner.w > inner.h * 2.6;
  const [textR, ladderR] = wideRow ? splitH(inner, [1.1, 1], pad) : splitV(inner, [1, 0.85], pad * 0.5);
  const ls = Math.min(18, (textR.h * 0.16) / s);
  monoLabel(rc, "Storm rating", textR.x, textR.y + ls * s, { size: ls, weight: 700, color: palette.accentText, maxWidth: textR.w });
  const cat = `Category ${pw.name}`;
  const cb = fitBlock(rc, cat, { family: "display", size: 60, minSize: 18, lineHeight: 1 }, textR.w, textR.h - ls * s * 3.2, 2);
  cb.lines.forEach((line, i) => drawText(rc, line, textR.x, textR.y + ls * s * 1.7 + cb.size * s * 0.85 + i * cb.lineHeight, { family: "display", size: cb.size, color: palette.ink }));
  const next = POWER_LADDER[pw.rank];
  const note = next ? `Rank ${pw.rank} of ${pw.of} · ${Math.round(pw.progress * 100)}% to ${next.name}` : `Rank ${pw.rank} of ${pw.of} · top of the ladder`;
  monoLabel(rc, note, textR.x, textR.y + textR.h - 2 * s, { size: Math.min(15, ls * 0.85), color: palette.inkSoft, maxWidth: textR.w });

  // Ladder.
  const n = pw.of;
  const lk = easeOutExpo(span(rc.t, T.ladder, 1.1));
  const pitch = ladderR.w / n;
  const bw = pitch * 0.68;
  for (let i = 0; i < n; i += 1) {
    const h = ladderR.h * (0.22 + 0.78 * ((i + 1) / n));
    const x = ladderR.x + i * pitch + (pitch - bw) / 2;
    const y = ladderR.y + ladderR.h - h;
    const bar = { x, y, w: bw, h };
    const path = roundRectPath(bar, Math.min(bw * 0.25, 6 * s));
    const reached = i < pw.rank - 1;
    const current = i === pw.rank - 1;
    const nextRung = i === pw.rank;
    const p = clamp(lk * n - i);
    ctx.save();
    ctx.strokeStyle = alpha(palette.ink, 0.5);
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.setLineDash([4 * s, 3 * s]);
    ctx.stroke(path);
    ctx.restore();
    if (reached || current) {
      const fh = h * p;
      const fill = current ? palette.accents[0] : heatAt(palette, 0.15 + 0.6 * (i / n));
      if (fh > 0) risoFill(rc, { x, y: y + h - fh, w: bw, h: fh }, current ? [fill, alpha(palette.accents[1], 0.35)] : [fill], { radius: Math.min(bw * 0.25, 6 * s), speckle: 0.03 });
      if (current && p >= 1) {
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = Math.max(1.5, 3 * s);
        ctx.stroke(path);
      }
    } else if (nextRung && pw.progress > 0) {
      const fh = h * pw.progress * clamp(lk * n - pw.rank + 0.5);
      ctx.save();
      ctx.clip(path);
      ctx.fillStyle = alpha(palette.accents[0], 0.35);
      ctx.fillRect(x, y + h - fh, bw, fh);
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawLedger(rc: RenderContext, r: Rect, cols: number, maxRows: number) {
  const { ctx, s, palette } = rc;
  const rows = ledgerRows(rc).slice(0, cols * maxRows);
  const nRows = Math.ceil(rows.length / cols);
  const colGap = 36 * s;
  const cw = (r.w - colGap * (cols - 1)) / cols;
  const rh = Math.min(r.h / Math.max(1, nRows), 86 * s);
  const top = r.y + (r.h - rh * nRows) / 2;
  const valueSize = Math.min(pick(rc, { tall: 34, square: 26, wide: 30 }), (rh * 0.52) / s);
  const labelSize = Math.min(16, valueSize * 0.55);
  rows.forEach((row, i) => {
    const col = cols === 1 ? 0 : i % cols;
    const line = cols === 1 ? i : Math.floor(i / cols);
    const x = r.x + col * (cw + colGap);
    const base = top + line * rh + rh * 0.62;
    withRise(rc, T.ledger, i, () => {
      const lw = monoLabel(rc, row.label, x, base, { size: labelSize, weight: 600, color: palette.inkSoft }).width;
      const st: TextStyle = { family: "display", size: valueSize, color: palette.ink, align: "right", maxWidth: cw - lw - 40 * s, minSize: 12 };
      const vw = drawText(rc, row.value, x + cw, base, st).width;
      // Dotted leader between label and value.
      const from = x + lw + 10 * s;
      const to = x + cw - vw - 10 * s;
      ctx.fillStyle = alpha(palette.ink, 0.45);
      for (let dx = from; dx < to; dx += 9 * s) {
        ctx.beginPath();
        ctx.arc(dx, base - 3 * s, 1.4 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = alpha(palette.ink, 0.14);
      ctx.fillRect(x, top + (line + 1) * rh - 1 * s, cw, Math.max(1, 1 * s));
    });
  });
}

function drawHeatmap(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ls = pick(rc, { tall: 16, square: 14, wide: 15 });
  withRise(rc, T.heatmap, 0, () => monoLabel(rc, `The year at a glance · ${rc.year.activeDays} days of weather`, r.x, r.y + ls * s, { size: ls, weight: 700, color: palette.ink, maxWidth: r.w }));
  heatmapGrid(rc, rc.year, inset(r, { top: ls * s * 1.6 }), { appear: appear(rc, T.heatmap, 1.3), orientation: "horizontal", markBusiest: true, gap: 0.22 });
}

/** Device px below which a sticker is rasterised large and scaled down (see safeSticker). */
const MIN_STICKER_PX = 220;

/**
 * drawSticker, safe at preview sizes: the art layer's glyph outlines use arc radii that go
 * negative (IndexSizeError) when a sticker is rendered only a few dozen device px wide, so small
 * stickers are drawn on a scratch canvas at a safe size and scaled down onto the card.
 */
export function safeSticker(rc: RenderContext, id: string, o: { x: number; y: number; size: number; rotation: number; t?: number }) {
  const { ctx } = rc;
  const k = currentScale(ctx);
  const dev = o.size * k;
  if (dev >= MIN_STICKER_PX) {
    drawSticker(ctx, id, { ...o, palette: rc.palette, fonts: rc.fonts });
    return;
  }
  const f = MIN_STICKER_PX / Math.max(1, dev);
  const b = stickerBounds(id, o.size, rc.fonts);
  // Room for the slap-in overshoot (1.6×), rotation and the drop shadow.
  const box = Math.hypot(b.w, b.h) * 1.75;
  const px = Math.ceil(box * k * f);
  const c = makeCanvas(px, px);
  const g = ctxOf(c);
  g.translate(px / 2, px / 2);
  drawSticker(g, id, { x: 0, y: 0, size: o.size * k * f, rotation: o.rotation, t: o.t, palette: rc.palette, fonts: rc.fonts });
  ctx.drawImage(c as CanvasImageSource, o.x - box / 2, o.y - box / 2, box, box);
}

function stickerIds(rc: RenderContext) {
  if (!rc.options.show.stickers) return [];
  const ids = rc.year.stickers.map((st) => st.id);
  const special = ids.filter((id) => id !== "works-on-my-machine");
  return [...special, ...ids.filter((id) => id === "works-on-my-machine")];
}

export const almanac: CardDef = {
  id: "almanac",
  title: "The Almanac Page",
  idea: "The whole year on one printed page: total, storm rating, the ledger, the calendar and your stickers.",
  scope: "year",
  duration: 7,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "identity", label: "Name & photo" },
    { id: "total", label: "Total" },
    { id: "rating", label: "Storm rating" },
    { id: "ledger", label: "Ledger" },
    { id: "heatmap", label: "Calendar" },
    { id: "sticker-1", label: "Sticker 1" },
    { id: "sticker-2", label: "Sticker 2" },
    { id: "sticker-3", label: "Sticker 3" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    pageFrame(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 12 · The page", start: T.header }));
    element(rc, "identity", "Name & photo", lo.identity, (r) => drawIdentity(rc, r));
    element(rc, "total", "Total", lo.total, (r) => drawTotal(rc, r));
    element(rc, "rating", "Storm rating", lo.rating, (r) => drawRating(rc, r));
    element(rc, "ledger", "Ledger", lo.ledger, (r) => drawLedger(rc, r, lo.ledgerCols, lo.ledgerRows));
    element(rc, "heatmap", "Calendar", lo.heatmap, (r) => drawHeatmap(rc, r));
    stickerIds(rc).slice(0, lo.stickers.length).forEach((id, i) => {
      const p = lo.stickers[i];
      const b = stickerBounds(id, p.size, rc.fonts);
      element(
        rc,
        `sticker-${i + 1}`,
        `Sticker ${i + 1}`,
        { x: p.x - b.w / 2, y: p.y - b.h / 2, w: b.w, h: b.h },
        () => safeSticker(rc, id, { x: p.x, y: p.y, size: p.size, rotation: 0, t: rc.t - T.stickers - i * 0.16 }),
        { rotation: p.rot },
      );
    });
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate XII · ${rc.year.persona.name}`, start: T.footer }));
  },
};

