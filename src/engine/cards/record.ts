/**
 * RECORD — "The Record Card". The all-time summary as a collectible climate record: a framed
 * trading-card plate with the owner's identity, a climate rating burning behind glass (its own
 * ladder, from Tide Pool to Weather System), the lifetime total, four field stats, every year's
 * heat strip, the calendar-month climate ring and up to three unlocked stickers.
 */
import { drawEmbers, drawFire } from "@/engine/art/fire";
import { drawMascot, mascotBounds } from "@/engine/art/mascots";
import { drawSticker, stickerBounds } from "@/engine/art/stickers";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  avatarBadge,
  cardLayout,
  clamp,
  displayName,
  drawText,
  element,
  fitBlock,
  fitText,
  footer,
  formatInt,
  glassPane,
  grid,
  handleText,
  inset,
  measureText,
  mix,
  monoLabel,
  monthRing,
  odometer,
  paperBackground,
  pick,
  pill,
  roundRectPath,
  showAvatar,
  splitH,
  splitV,
  withRise,
  type TextStyle,
} from "../core";
import { CLIMATE_ISSUE, dateRange, yearStrips, yearsOldestFirst } from "./lifetime";

/** The all-time climate rating, by lifetime contributions. */
export const RECORD_LADDER = [
  { id: "tide-pool", name: "Tide Pool", min: 0, line: "Calm waters, room to grow." },
  { id: "trade-route", name: "Trade Route", min: 250, line: "Steady winds, regular sailings." },
  { id: "monsoon-belt", name: "Monsoon Belt", min: 1500, line: "Seasons of serious rain." },
  { id: "storm-coast", name: "Storm Coast", min: 5000, line: "Weathered and well charted." },
  { id: "eye-of-the-storm", name: "Eye of the Storm", min: 15000, line: "Calm at the centre of it all." },
  { id: "weather-system", name: "Weather System", min: 40000, line: "You are the forecast." },
] as const;

export function recordRating(total: number) {
  let rank = 0;
  RECORD_LADDER.forEach((tier, i) => {
    if (total >= tier.min) rank = i;
  });
  return { ...RECORD_LADDER[rank], rank: rank + 1, of: RECORD_LADDER.length };
}

/** Rarest first: the three stickers that make the record feel earned. */
const STICKER_PRIORITY = [
  "hundred-day-sun", "lightning-day", "vintage-cloud", "streak-freak", "star-gazer", "perfect-week", "leap-day-legend",
  "holiday-shipper", "new-year-new-repo", "forked-lightning", "polyglot-forecast", "friday-deployer", "weekend-warrior",
  "monday-survivor", "readme-enjoyer", "final-final", "hello-world", "touched-grass", "calm-mind", "works-on-my-machine",
];

function recordStickers(rc: RenderContext) {
  const owned = new Set(rc.data.years.flatMap((y) => y.stickers.map((st) => st.id)));
  return STICKER_PRIORITY.filter((id) => owned.has(id)).slice(0, 3);
}

const T = { header: 0.05, frame: 0.1, identity: 0.3, total: 0.45, rating: 0.6, ignite: 0.8, stats: 1.0, strips: 0.9, ring: 1.2, pills: 1.5, stickers: 1.9, mascot: 1.6, footer: 0.4 };

type Layout = {
  header: Rect;
  footer: Rect;
  card: Rect;
  identity: Rect;
  identityStack: boolean;
  total: Rect;
  rating: Rect;
  stats: Rect;
  statCount: 2 | 4;
  strips: Rect;
  ring: Rect | null;
  stickers: { x: number; y: number; size: number; rotation: number }[];
  mascot: { x: number; y: number; size: number } | null;
};

function layout(rc: RenderContext): Layout {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const card = inset(L.body, { y: 4 * s });
  const og = rc.format.id === "og";
  const pad = pick(rc, { tall: 40, square: 34, wide: 40 }) * s;
  const size = pick(rc, { tall: 140, square: 112, wide: og ? 100 : 120 }) * s;
  const stickersOn = rc.options.show.stickers && recordStickers(rc).length > 0;
  // A band along the bottom edge is kept for the stickers so they never sit on data.
  const inner = inset(card, { x: pad, top: pad * 1.5, bottom: stickersOn ? Math.max(pad, size * 0.52) : pad });
  const gap = L.gap * 0.8;
  let identity: Rect;
  let total: Rect;
  let rating: Rect;
  let stats: Rect;
  let strips: Rect;
  let ring: Rect | null;
  let identityStack = false;
  let statCount: 2 | 4 = 4;
  if (rc.aspect === "tall") {
    let bottom: Rect;
    [identity, total, rating, stats, bottom] = splitV(inner, [0.15, 0.21, 0.14, 0.2, 0.3], gap);
    [strips, ring] = splitH(bottom, [0.62, 0.38], gap * 1.4);
  } else if (rc.aspect === "square") {
    const [left, right] = splitH(inner, [0.56, 0.44], gap * 1.6);
    [identity, total, stats] = splitV(left, [0.25, 0.3, 0.45], gap);
    // The corner sticker overlaps the frame above the rating plate.
    [rating, ring, strips] = splitV(stickersOn ? inset(right, { top: size * 0.4 }) : right, [0.3, 0.36, 0.34], gap);
  } else {
    const [a, b, c] = splitH(inner, [0.3, 0.37, 0.33], gap * 1.8);
    [identity, rating] = splitV(a, [0.56, 0.44], gap);
    identityStack = true;
    [total, stats] = splitV(b, [0.42, 0.58], gap);
    if (og) {
      // The link preview is small: two big stats instead of four, and no month ring.
      ring = null;
      strips = c;
      statCount = 2;
    } else {
      [ring, strips] = splitV(c, [0.45, 0.55], gap);
    }
  }
  const stickers = [
    { x: card.x + card.w - size * 0.3, y: card.y + size * 0.14, size, rotation: 0.12 },
    { x: card.x + card.w - size * 1.35, y: card.y + card.h - size * 0.1, size: size * 0.84, rotation: -0.1 },
    { x: card.x + card.w - size * 0.45, y: card.y + card.h - size * 0.08, size: size * 0.8, rotation: 0.08 },
  ];
  if (stickersOn && !identityStack) identity = inset(identity, { right: size * 0.45 });
  let mascot: Layout["mascot"] = null;
  if (rc.options.show.mascot) {
    const ms = pick(rc, { tall: 96, square: 78, wide: og ? 64 : 86 }) * s;
    mascot = { x: rating.x + rating.w - mascotBounds("pip", ms).w * 0.35, y: rating.y + rating.h + 6 * s, size: ms };
  }
  return { header: L.header, footer: L.footer, card, identity, identityStack, total, rating, stats, statCount, strips, ring, stickers, mascot };
}

/** The collectible frame: cream plate, double rule, serial strip (static backdrop). */
function drawFrame(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.frame, 0.8);
  if (k <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.4);
  ctx.translate(0, (1 - k) * 24 * s);
  const radius = 26 * s;
  const plate = roundRectPath(r, radius);
  ctx.save();
  ctx.shadowColor = palette.dark ? "rgba(0,0,0,0.55)" : alpha(palette.ink, 0.18);
  ctx.shadowBlur = 24 * s;
  ctx.shadowOffsetY = 10 * s;
  ctx.fillStyle = palette.dark ? mix(palette.bgShade, palette.ink, 0.03) : "#FBF6EA";
  ctx.fill(plate);
  ctx.restore();
  ctx.lineWidth = Math.max(2, 4 * s);
  ctx.strokeStyle = palette.ink;
  ctx.stroke(plate);
  const innerR = inset(r, 12 * s);
  ctx.lineWidth = Math.max(1, 1.6 * s);
  ctx.strokeStyle = alpha(palette.accentText, 0.8);
  ctx.stroke(roundRectPath(innerR, radius - 10 * s));
  // Serial strip on the top rule.
  const serial = `Climate record · No. ${String(rc.seed % 100000).padStart(5, "0")}`;
  const ls = pick(rc, { tall: 15, square: 13, wide: 14 });
  const tw = measureText(rc, serial, { family: "mono", size: ls, weight: 600, tracking: 0.12, uppercase: true });
  const sx = r.x + 44 * s;
  ctx.fillStyle = palette.dark ? mix(palette.bgShade, palette.ink, 0.03) : "#FBF6EA";
  ctx.fillRect(sx - 10 * s, innerR.y - 8 * s, tw + 20 * s, 16 * s);
  monoLabel(rc, serial, sx, innerR.y + ls * s * 0.36, { size: ls, weight: 600, tracking: 0.12, color: palette.accentText });
  ctx.restore();
}

function drawIdentity(rc: RenderContext, r: Rect, stack: boolean) {
  const { s, palette } = rc;
  const u = rc.data.payload.user;
  const name = displayName(rc);
  const handle = handleText(rc);
  const showHandleLine = !!handle && name !== handle;
  const pills = pillTexts(rc);
  const pillSize = pick(rc, { tall: 16, square: 14, wide: 15 });
  const pillH = pills.length ? pillSize * s * 2.6 : 0;
  let av = 0;
  let x = r.x;
  let box = r;
  if (showAvatar(rc)) {
    if (stack) {
      av = Math.min(r.h * 0.5, r.w * 0.5, 190 * s);
      withRise(rc, T.identity, 0, () => avatarBadge(rc, { x: r.x, y: r.y, w: av, h: av }, { style: "circle" }));
      box = inset(r, { top: av + 18 * s });
    } else {
      av = Math.min(r.h * 0.9, pick(rc, { tall: 150, square: 120, wide: 170 }) * s);
      withRise(rc, T.identity, 0, () => avatarBadge(rc, { x: r.x, y: r.y + (r.h - av) / 2, w: av, h: av }, { style: "circle" }));
      x += av + 22 * s;
      box = { x, y: r.y, w: r.x + r.w - x, h: r.h };
    }
  }
  const w = box.w;
  const ns: TextStyle = { family: "display", size: pick(rc, { tall: 60, square: 46, wide: 54 }), minSize: 20, lineHeight: 1.0, color: palette.ink };
  const hs0 = pick(rc, { tall: 20, square: 17, wide: 18 });
  const room = box.h - (showHandleLine ? hs0 * s * 1.8 : 0) - pillH;
  const block = fitBlock(rc, name, ns, w, Math.max(ns.minSize! * s, room), 2);
  const hs = Math.min(hs0, Math.max(12, block.size * 0.4));
  const totalH = block.height + (showHandleLine ? hs * s * 1.8 : 0) + pillH;
  const top = box.y + (stack ? 0 : Math.max(0, (box.h - totalH) / 2));
  block.lines.forEach((line, i) => withRise(rc, T.identity + 0.08, i, () => drawText(rc, line, box.x, top + block.size * s * 0.82 + i * block.lineHeight, { ...ns, size: block.size })));
  let y = top + block.height;
  if (showHandleLine) {
    const joined = u.createdAt ? `${handle} · since ${new Date(u.createdAt).getUTCFullYear()}` : handle;
    withRise(rc, T.identity + 0.2, 0, () => monoLabel(rc, joined, box.x, y + hs * s * 1.5, { size: hs, weight: 500, color: palette.inkSoft, maxWidth: w }));
    y += hs * s * 1.8;
  }
  if (pills.length) drawPills(rc, box.x, y + pillH * 0.55, w, pills, pillSize);
}

function drawTotal(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const a = rc.data.allTime;
  const ls = pick(rc, { tall: 18, square: 16, wide: 17 });
  withRise(rc, T.total, 0, () => monoLabel(rc, "Lifetime rainfall", r.x, r.y + ls * s, { size: ls, weight: 600, color: palette.accentText, maxWidth: r.w }));
  const unit = "contributions on record";
  const us = pick(rc, { tall: 26, square: 22, wide: 24 });
  const avail = r.h - ls * s * 1.6 - us * s * 1.4;
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 150, square: 110, wide: 130 }), color: palette.ink };
  const size = Math.min(st.size, fitText(rc, formatInt(a.total), st, r.w), (avail / s) * 0.86);
  const base = r.y + ls * s * 1.6 + size * s * 0.82;
  odometer(rc, a.total, r.x - size * s * 0.02, base, { ...st, size }, { start: T.total + 0.1, duration: 1.5 });
  // Young Serif's old-style figures descend: the unit line clears them.
  withRise(rc, T.total + 0.5, 0, () => drawText(rc, unit, r.x, base + size * s * 0.2 + us * s * 1.05, { family: "body", size: us, weight: 500, color: palette.inkSoft, maxWidth: r.w }));
}

function drawRating(rc: RenderContext, r: Rect, reserveRight: number) {
  const { ctx, s, palette, t } = rc;
  const rating = recordRating(rc.data.allTime.total);
  const heat = rating.rank / rating.of;
  const ignite = appear(rc, T.ignite, 1.2);
  const radius = 18 * s;
  const path = roundRectPath(r, radius);
  ctx.save();
  ctx.clip(path);
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, palette.dark ? "#1A1020" : mix(palette.fire[3], palette.bg, 0.55));
  g.addColorStop(1, palette.dark ? mix(palette.fire[4], "#1A1020", 0.5) : mix(palette.fire[2], palette.bg, 0.35));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  if (ignite > 0) {
    const n = Math.max(1, Math.round(r.w / Math.max(r.h * 0.9, 1)));
    for (let i = 0; i < n; i += 1) {
      drawFire(ctx, { x: r.x + ((i + 0.5) * r.w) / n, y: r.y + r.h * 1.05, width: Math.min(r.h * 0.7, (r.w / n) * 0.9), intensity: ignite * (0.25 + 0.6 * heat), t: t + i * 0.37, seed: rc.seed + i, palette, quality: rc.quality });
    }
    drawEmbers(ctx, r, { t, seed: rc.seed + 5, density: ignite * (0.3 + heat), palette, quality: rc.quality });
  }
  ctx.restore();
  glassPane(rc, r, { radius: 18, strength: 0.8 });
  ctx.save();
  ctx.lineWidth = Math.max(1.5, 3 * s);
  ctx.strokeStyle = palette.ink;
  ctx.stroke(path);
  ctx.restore();
  const pad = clamp(r.h * 0.14, 12 * s, 26 * s);
  const inner = inset(r, { x: pad, y: pad, right: pad + reserveRight });
  const ls = clamp((inner.h * 0.14) / s, 11, 17);
  const textColor = palette.dark ? palette.ink : palette.ink;
  withRise(rc, T.rating + 0.2, 0, () => {
    monoLabel(rc, `Climate rating · ${rating.rank} of ${rating.of}`, inner.x, inner.y + ls * s, { size: ls, weight: 700, color: textColor, maxWidth: inner.w });
    const pipR = clamp(inner.h * 0.06, 4 * s, 9 * s);
    const ns: TextStyle = { family: "display", size: pick(rc, { tall: 64, square: 44, wide: 50 }), minSize: 18, lineHeight: 1, color: textColor };
    const nameTop = inner.y + ls * s * 1.7;
    const block = fitBlock(rc, rating.name, ns, inner.w, inner.h - ls * s * 1.7 - pipR * 4, 2);
    block.lines.forEach((line, i) => drawText(rc, line, inner.x, nameTop + block.size * s * 0.84 + i * block.lineHeight, { ...ns, size: block.size }));
    const py = Math.min(inner.y + inner.h - pipR, nameTop + block.height + pipR * 2.4);
    for (let i = 0; i < rating.of; i += 1) {
      const cx = inner.x + pipR + i * pipR * 3;
      const lit = i < rating.rank && appear(rc, T.rating + 0.5 + i * 0.1, 0.3) > 0.5;
      ctx.beginPath();
      ctx.arc(cx, py, pipR, 0, Math.PI * 2);
      ctx.fillStyle = lit ? textColor : alpha(palette.bg, 0.45);
      ctx.fill();
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.strokeStyle = textColor;
      ctx.stroke();
    }
  });
}

function drawStats(rc: RenderContext, r: Rect, count: 2 | 4) {
  const { ctx, s, palette } = rc;
  const a = rc.data.allTime;
  const st = a.longestStreak;
  const items = [
    { label: "Years active", value: `${a.yearsActive} of ${a.perYear.length || rc.data.years.length}`, note: a.firstYear ? `since ${a.firstYear}` : "clear so far" },
    { label: "Best year", value: a.bestYear ? String(a.bestYear.year) : "Ahead", note: a.bestYear ? `${formatInt(a.bestYear.total)} drops` : "still forming" },
    { label: "Longest heatwave", value: `${formatInt(st.length)} day${st.length === 1 ? "" : "s"}`, note: st.start && st.end ? dateRange(st.start, st.end) : "kiln still cold" },
    { label: "Active days", value: formatInt(a.activeDays), note: a.bestWeekday && a.bestWeekday.total ? `mostly ${a.bestWeekday.label}s` : "all calm" },
  ];
  const shown = count === 2 ? [items[1], items[2]] : items;
  const cells = count === 2 ? grid(r, 2, 1, 0) : grid(r, 2, 2, 0);
  cells.forEach((cell, i) => {
    const it = shown[i];
    withRise(rc, T.stats, i, () => {
      const c = inset(cell, { right: 14 * s, y: 4 * s });
      const ls = clamp(Math.min(c.h * 0.15, c.w * 0.07) / s, 10, 16);
      // Hairline rules between cells, like a ledger.
      ctx.fillStyle = alpha(palette.ink, 0.18);
      if (count === 4 && i < 2) ctx.fillRect(cell.x, cell.y + cell.h - 1 * s, cell.w - 14 * s, Math.max(1, 1.2 * s));
      monoLabel(rc, it.label, c.x, c.y + ls * s * 1.1, { size: ls, weight: 600, maxWidth: c.w });
      const vs = clamp((c.h * 0.4) / s, 16, pick(rc, { tall: 56, square: 42, wide: count === 2 ? 60 : 46 }));
      const vy = c.y + ls * s * 1.5 + vs * s * 0.95;
      drawText(rc, it.value, c.x, vy, { family: "display", size: vs, color: palette.ink, maxWidth: c.w, minSize: 12 });
      drawText(rc, it.note, c.x, vy + ls * s * 1.6, { family: "hand", size: ls * 1.1, weight: 600, color: palette.accentText, maxWidth: c.w, minSize: 9 });
    });
  });
}

function drawRing(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const months = rc.data.allTime.months;
  const best = months.reduce<(typeof months)[number] | null>((m, x) => (x.total > (m?.total ?? 0) ? x : m), null);
  const ls = clamp(Math.min(r.w * 0.05, 16 * s) / s, 10, 16);
  const labelH = ls * s * 3.4;
  const radius = Math.max(10 * s, Math.min((r.w - 8 * s) / 2, (r.h - labelH) / 2));
  const cx = r.x + r.w / 2;
  const cy = r.y + radius;
  monthRing(rc, months, cx, cy, radius, { appear: appear(rc, T.ring, 1.2), inner: 0.42 });
  withRise(rc, T.ring + 0.5, 0, () => {
    monoLabel(rc, "Stormiest month", cx, cy + radius + ls * s * 1.5, { size: ls, align: "center", weight: 600, maxWidth: r.w });
    drawText(rc, best ? best.label : "None yet", cx, cy + radius + ls * s * 3.2, { family: "hand", size: ls * 1.35, weight: 600, align: "center", color: palette.accentText, maxWidth: r.w });
  });
}

function pillTexts(rc: RenderContext) {
  const { show } = rc.options;
  const u = rc.data.payload.user;
  const list: string[] = [];
  if (show.followers) list.push(`${formatInt(u.followers)} followers`);
  if (show.stars) list.push(`★ ${formatInt(rc.data.payload.totalStars)} stars`);
  if (show.repoCount) list.push(`${formatInt(u.publicRepos)} repos`);
  return list;
}

function drawPills(rc: RenderContext, x0: number, y: number, maxW: number, list: string[], size: number) {
  const { s, palette } = rc;
  let x = x0;
  list.forEach((text, i) => {
    const w = measureText(rc, text, { family: "mono", size, weight: 600, tracking: 0.06, uppercase: true }) + size * 1.6 * s;
    if (x + w > x0 + maxW + 1) return;
    withRise(rc, T.pills, i, () => pill(rc, x, y, text, { size, fill: i % 2 ? palette.accents[2] : palette.accents[3], color: i % 2 ? "#FFFBF2" : palette.onAccent }));
    x += w + 10 * s;
  });
}

export const record: CardDef = {
  id: "record",
  title: "The Record Card",
  idea: "Your whole climate on one collectible card: rating, lifetime rain, best year and every year's weather.",
  scope: "alltime",
  duration: 7,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "identity", label: "Name & photo" },
    { id: "total", label: "Lifetime total" },
    { id: "rating", label: "Climate rating" },
    { id: "stats", label: "Record stats" },
    { id: "strips", label: "All-years heatmap" },
    { id: "ring", label: "Month climate" },
    { id: "mascot", label: "Mascot" },
    { id: "sticker-1", label: "Sticker" },
    { id: "sticker-2", label: "Sticker" },
    { id: "sticker-3", label: "Sticker" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    const { s, palette } = rc;
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { issue: CLIMATE_ISSUE, right: "No. 06 · The record", start: T.header }));
    drawFrame(rc, lo.card);
    element(rc, "identity", "Name & photo", lo.identity, (r) => drawIdentity(rc, r, lo.identityStack));
    element(rc, "total", "Lifetime total", lo.total, (r) => drawTotal(rc, r));
    // Pip perches on the plate's right end; the tier name keeps clear of it.
    const reserve = lo.mascot ? Math.max(0, lo.rating.x + lo.rating.w - (lo.mascot.x - mascotBounds("pip", lo.mascot.size).w * 0.42)) : 0;
    element(rc, "rating", "Climate rating", lo.rating, (r) => withRise(rc, T.rating, 0, () => drawRating(rc, r, reserve)));
    element(rc, "stats", "Record stats", lo.stats, (r) => drawStats(rc, r, lo.statCount));
    const years = yearsOldestFirst(rc);
    element(rc, "strips", "All-years heatmap", lo.strips, (r) => {
      const ls = clamp(Math.min(r.w * 0.045, 16 * s) / s, 10, 16);
      withRise(rc, T.strips, 0, () => monoLabel(rc, `Every year · ${years.length} on record`, r.x, r.y + ls * s, { size: ls, weight: 600, color: palette.accentText, maxWidth: r.w }));
      yearStrips(rc, years, inset(r, { top: ls * s * 1.8 }), { appear: appear(rc, T.strips, 1.4), axis: r.h > 160 * s, highlightYear: rc.data.allTime.bestYear?.year ?? null, maxPitch: 40 });
    });
    if (lo.ring) element(rc, "ring", "Month climate", lo.ring, (r) => drawRing(rc, r));
    if (lo.mascot) {
      const m = lo.mascot;
      const b = mascotBounds("pip", m.size);
      element(rc, "mascot", "Mascot", { x: m.x - b.w / 2, y: m.y - b.h, w: b.w, h: b.h }, () =>
        drawMascot(rc.ctx, "pip", { x: m.x, y: m.y, size: m.size, pose: "proud", t: rc.t, seed: rc.seed, palette, enterAt: T.mascot }),
      );
    }
    if (rc.options.show.stickers) {
      recordStickers(rc).forEach((id, i) => {
        const st = lo.stickers[i];
        const b = stickerBounds(id, st.size, rc.fonts);
        element(rc, `sticker-${i + 1}`, "Sticker", { x: st.x - b.w / 2, y: st.y - b.h / 2, w: b.w, h: b.h }, () =>
          drawSticker(rc.ctx, id, { x: st.x, y: st.y, size: st.size, rotation: 0, palette, fonts: rc.fonts, t: rc.t - (T.stickers + i * 0.15) }),
          { rotation: st.rotation },
        );
      });
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate VI · ${recordRating(rc.data.allTime.total).name}`, start: T.footer }));
  },
};
