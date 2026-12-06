/**
 * STICKER SHEET — every sticker unlocked this year, slapped one by one onto a die-cut backing sheet
 * (silicone liner, kiss-cut marks, a curled "PEEL HERE" corner and a sheet number). The packing
 * adapts to the count: one big sticker for one unlock, a tight rotated grid for twenty.
 */
import { drawMascot, mascotBounds } from "@/engine/art/mascots";
import { drawSticker, stickerBounds } from "@/engine/art/stickers";
import type { StickerUnlock } from "@/lib/wrap/types";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  cardLayout,
  clamp,
  drawText,
  element,
  fitBlock,
  footer,
  hash2,
  inset,
  mascotFor,
  mix,
  monoLabel,
  paperBackground,
  pick,
  splitH,
  splitV,
  userOf,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, title: 0.15, sheet: 0.3, first: 0.7, caption: 0.5, mascot: 1.6, footer: 0.4 };
/** All stickers land within this window, however many there are. */
const SLAP_WINDOW = 1.7;

type Lo = {
  header: Rect;
  footer: Rect;
  title: Rect;
  sheet: Rect;
  caption: Rect;
  mascot: { x: number; y: number; size: number } | null;
};

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const g = L.gap;
  let title: Rect;
  let sheet: Rect;
  let caption: Rect;
  let mascot: Lo["mascot"] = null;
  const size = pick(rc, { tall: 120, square: 96, wide: 120 }) * s;
  const box = mascotBounds(mascotFor(rc), size);
  if (rc.aspect === "tall") {
    [title, sheet, caption] = splitV(body, [{ px: pick(rc, { tall: rc.h / rc.w > 1.6 ? 190 : 150, wide: 0 }) * s }, 1, { px: Math.max(box.h * 0.9, 90 * s) }], g);
    if (rc.options.show.mascot) mascot = { x: caption.x + caption.w - box.w / 2, y: caption.y + caption.h, size };
  } else if (rc.aspect === "square") {
    [title, sheet] = splitV(body, [{ px: 120 * s }, 1], g * 0.8);
    caption = { x: title.x, y: title.y + title.h - 26 * s, w: title.w * 0.7, h: 26 * s };
    if (rc.options.show.mascot) mascot = { x: title.x + title.w - box.w / 2, y: title.y + title.h + 8 * s, size };
  } else {
    let left: Rect;
    [left, sheet] = splitH(body, [0.32, 0.68], g * 1.4);
    [title, caption] = splitV(left, [1, { px: left.h * 0.42 }], g);
    if (rc.options.show.mascot) mascot = { x: left.x + box.w * 0.6, y: left.y + left.h, size };
  }
  return { header: L.header, footer: L.footer, title, sheet, caption, mascot };
}

function titleText(rc: RenderContext) {
  const u = userOf(rc);
  const { show } = rc.options;
  const name = show.name && u.name?.trim() ? u.name.trim().split(/\s+/)[0] : show.handle ? `@${u.login}` : null;
  if (!name) return `Your ${rc.year.year} sticker sheet`;
  return `${name}${/s$/i.test(name) ? "’" : "’s"} ${rc.year.year} sticker sheet`;
}

function drawTitle(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 20, wide: 20 });
  withRise(rc, T.title, 0, () => monoLabel(rc, "Unlocked on Commit Isle", r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600, maxWidth: r.w }));
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 80, square: 56, wide: 76 }), minSize: 24, lineHeight: 1.02, color: palette.ink };
  const top = r.y + ks * s * 1.9;
  const maxW = rc.aspect === "square" ? r.w * 0.8 : r.w;
  const b = fitBlock(rc, titleText(rc), st, maxW, r.y + r.h - top - (rc.aspect === "square" ? 30 * s : 0), rc.aspect === "wide" ? 4 : 2);
  b.lines.forEach((line, i) => withRise(rc, T.title, i + 1, () => drawText(rc, line, r.x - b.size * s * 0.02, top + b.size * s * 0.84 + i * b.lineHeight, { ...st, size: b.size })));
}

function drawCaption(rc: RenderContext, r: Rect, mascotW: number) {
  const { s, palette } = rc;
  const n = rc.year.stickers.length;
  const head = `${n} ${n === 1 ? "sticker" : "stickers"} unlocked in ${rc.year.year}`;
  const sub = n <= 2 ? "Every collection starts with one." : n >= 12 ? "A full sheet. Laptop lid not included." : "Peel, stick, show off.";
  const w = rc.aspect === "tall" ? r.w - mascotW : r.w;
  if (rc.aspect === "square") {
    withRise(rc, T.caption, 0, () => monoLabel(rc, head, r.x, r.y + r.h * 0.7, { size: 16, weight: 600, color: palette.inkSoft, maxWidth: r.w }));
    return;
  }
  const size = pick(rc, { tall: 22, square: 18, wide: 20 });
  const top = rc.aspect === "wide" ? r.y + r.h * 0.05 : r.y + r.h * 0.3;
  withRise(rc, T.caption, 0, () => monoLabel(rc, head, r.x, top + size * s, { size, weight: 700, color: palette.ink, maxWidth: w }));
  withRise(rc, T.caption, 1, () => drawText(rc, sub, r.x, top + size * s * 2.9, { family: "hand", size: size * 1.45, weight: 500, color: palette.accentText, maxWidth: w }));
}

type Slot = { id: string; reason: string; x: number; y: number; size: number; rotation: number; cell: Rect };

/** Best grid for `n` stickers in `r`: the arrangement whose smallest sticker is largest. */
function packStickers(rc: RenderContext, list: StickerUnlock[], r: Rect, captionH: number): Slot[] {
  const n = list.length;
  if (!n) return [];
  const aspects = list.map((st) => {
    const b = stickerBounds(st.id, 100, rc.fonts);
    return b.w / b.h;
  });
  const fitSize = (a: number, cw: number, ch: number) => (a >= 1 ? Math.min(cw, ch * a) : Math.min(ch, cw / a));
  let best = { cols: 1, rows: n, min: 0 };
  for (let cols = 1; cols <= n; cols += 1) {
    const rows = Math.ceil(n / cols);
    const cw = r.w / cols;
    const ch = r.h / rows - captionH;
    if (ch <= 0) continue;
    const min = Math.min(...aspects.map((a) => fitSize(a, cw * 0.88, ch * 0.88)));
    if (min > best.min) best = { cols, rows, min };
  }
  const { cols, rows } = best;
  const cw = r.w / cols;
  const ch = r.h / rows;
  const slots: Slot[] = [];
  list.forEach((st, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? n - row * cols : cols;
    const col = i % cols;
    // A short last row is centred.
    const x0 = r.x + (r.w - inRow * cw) / 2;
    const cell = { x: x0 + col * cw, y: r.y + row * ch, w: cw, h: ch };
    const body = { ...cell, h: ch - captionH };
    const size = fitSize(aspects[i], body.w * 0.9, body.h * 0.9) * (0.95 + 0.08 * hash2(i, rc.seed + 2));
    const jitter = Math.min(cw, ch) * 0.04;
    slots.push({
      id: st.id,
      reason: st.reason,
      x: body.x + body.w / 2 + (hash2(i, rc.seed + 3) - 0.5) * 2 * jitter,
      y: body.y + body.h / 2 + (hash2(i, rc.seed + 4) - 0.5) * 2 * jitter,
      size,
      rotation: (hash2(i, rc.seed + 5) - 0.5) * 0.24,
      cell,
    });
  });
  return slots;
}

function drawSheet(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const liner = palette.dark ? mix(palette.bgShade, palette.ink, 0.1) : "#FBF8F2";
  const radius = 22 * s;
  // Peel corner: the liner curls up at the lower right, showing its printed back.
  const curl = Math.min(r.w, r.h) * 0.13;
  const cx = r.x + r.w;
  const cy = r.y + r.h;
  const body = new Path2D();
  body.moveTo(r.x + radius, r.y);
  body.arcTo(cx, r.y, cx, cy, radius);
  body.lineTo(cx, cy - curl);
  body.lineTo(cx - curl, cy);
  body.arcTo(r.x, cy, r.x, r.y, radius);
  body.arcTo(r.x, r.y, cx, r.y, radius);
  body.closePath();
  ctx.save();
  ctx.shadowColor = palette.dark ? "rgba(0,0,0,0.55)" : alpha(palette.ink, 0.22);
  ctx.shadowBlur = 24 * s;
  ctx.shadowOffsetY = 10 * s;
  ctx.fillStyle = liner;
  ctx.fill(body);
  ctx.restore();
  // Gloss band and faint liner grid.
  ctx.save();
  ctx.clip(body);
  const gloss = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  gloss.addColorStop(0, "rgba(255,255,255,0)");
  gloss.addColorStop(0.45, palette.dark ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.7)");
  gloss.addColorStop(0.55, "rgba(255,255,255,0)");
  ctx.fillStyle = gloss;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = alpha(palette.accents[2], palette.dark ? 0.16 : 0.12);
  ctx.lineWidth = Math.max(1, s);
  const step = 28 * s;
  ctx.beginPath();
  for (let x = r.x + step; x < cx; x += step) {
    ctx.moveTo(x, r.y);
    ctx.lineTo(x, cy);
  }
  for (let y = r.y + step; y < cy; y += step) {
    ctx.moveTo(r.x, y);
    ctx.lineTo(cx, y);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = alpha(palette.ink, 0.55);
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.stroke(body);
  // The curl itself.
  const flap = new Path2D();
  flap.moveTo(cx, cy - curl);
  flap.quadraticCurveTo(cx - curl * 0.55, cy - curl * 0.55, cx - curl * 1.02, cy - curl * 0.98);
  flap.quadraticCurveTo(cx - curl * 0.55, cy - curl * 0.55, cx - curl, cy);
  flap.closePath();
  ctx.save();
  ctx.shadowColor = alpha("#000000", 0.25);
  ctx.shadowBlur = 8 * s;
  ctx.shadowOffsetX = -3 * s;
  ctx.shadowOffsetY = -3 * s;
  ctx.fillStyle = palette.dark ? mix(palette.bgShade, palette.ink, 0.22) : mix(palette.bg, palette.ink, 0.12);
  ctx.fill(flap);
  ctx.restore();
  ctx.strokeStyle = alpha(palette.ink, 0.55);
  ctx.stroke(flap);

  // Print on the liner: maker's line + sheet number, and corner kiss-cut registration marks.
  const lab = clamp((Math.min(r.w, r.h) * 0.026) / s, 10, 16);
  const pad = Math.max(18 * s, Math.min(r.w, r.h) * 0.045);
  const top = r.y + pad + lab * s * 0.8;
  monoLabel(rc, "Commit Isle sticker co. · die-cut vinyl", r.x + pad, top, { size: lab, color: palette.inkSoft, weight: 600, maxWidth: r.w * 0.6 });
  monoLabel(rc, `Sheet No. ${String((rc.seed % 900) + 100)} · ${rc.year.year}`, cx - pad, top, { size: lab, align: "right", color: palette.accentText, weight: 700, maxWidth: r.w * 0.36 });
  ctx.strokeStyle = alpha(palette.ink, 0.35);
  ctx.lineWidth = Math.max(1, 1.5 * s);
  const mark = 10 * s;
  for (const [x, y] of [
    [r.x + pad * 0.5, r.y + pad * 0.5],
    [cx - pad * 0.5, r.y + pad * 0.5],
    [r.x + pad * 0.5, cy - pad * 0.5],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x - mark, y);
    ctx.lineTo(x + mark, y);
    ctx.moveTo(x, y - mark);
    ctx.lineTo(x, y + mark);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(cx - curl * 0.62, cy - curl * 0.18);
  ctx.rotate(-Math.PI / 4);
  monoLabel(rc, "Peel here", 0, 0, { size: lab * 0.9, align: "center", weight: 700, color: palette.ink });
  ctx.restore();

  // Stickers.
  const list = rc.year.stickers;
  const area = inset(r, { x: pad, top: pad + lab * s * 2.2, bottom: pad + curl * 0.35 });
  const captions = list.length <= 6;
  const capH = captions ? Math.min(46 * s, area.h * 0.12) : 0;
  const slots = packStickers(rc, list, area, capH);
  const step2 = Math.min(0.22, SLAP_WINDOW / Math.max(1, slots.length));
  slots.forEach((sl, i) => {
    const start = T.first + i * step2;
    const local = rc.t - start;
    if (!rc.still && local < 0) return;
    drawSticker(ctx, sl.id, { x: sl.x, y: sl.y, size: sl.size, rotation: sl.rotation, palette, fonts: rc.fonts, t: rc.still || local > 1.2 ? undefined : local });
    if (captions && (rc.still || local > 0.3)) {
      const k = rc.still ? 1 : clamp((local - 0.3) / 0.3);
      ctx.save();
      ctx.globalAlpha *= k;
      const sh = stickerBounds(sl.id, sl.size, rc.fonts).h;
      drawText(rc, sl.reason, sl.cell.x + sl.cell.w / 2, Math.min(sl.cell.y + sl.cell.h - capH * 0.3, sl.y + sh / 2 + capH * 0.75), { family: "hand", size: clamp((capH * 0.42) / s, 12, 22), weight: 500, color: palette.inkSoft, align: "center", maxWidth: sl.cell.w * 0.94 });
      ctx.restore();
    }
  });
}

export const stickerSheet: CardDef = {
  id: "sticker-sheet",
  title: "Sticker Sheet",
  idea: "Every sticker unlocked this year, slapped onto one die-cut sheet.",
  scope: "year",
  duration: 5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Title" },
    { id: "sheet", label: "Sticker sheet" },
    { id: "caption", label: "Caption" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "Extra · Sticker sheet", start: T.header }));
    element(rc, "title", "Title", lo.title, (r) => drawTitle(rc, r));
    element(rc, "sheet", "Sticker sheet", lo.sheet, (r) => withRise(rc, T.sheet, 0, () => drawSheet(rc, r)), { rotation: pick(rc, { tall: -0.012, square: -0.01, wide: 0.012 }) });
    const id = mascotFor(rc);
    const mascotW = lo.mascot ? mascotBounds(id, lo.mascot.size).w : 0;
    element(rc, "caption", "Caption", lo.caption, (r) => drawCaption(rc, r, mascotW));
    if (lo.mascot) {
      const m = lo.mascot;
      const box = mascotBounds(id, m.size);
      element(rc, "mascot", "Mascot", { x: m.x - box.w / 2, y: m.y - box.h, w: box.w, h: box.h }, () =>
        drawMascot(rc.ctx, id, { x: m.x, y: m.y, size: m.size, pose: rc.year.stickers.length >= 6 ? "cheer" : "happy", t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot }),
      );
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Extra · ${rc.year.stickers.length} unlocked`, start: T.footer }));
  },
};
