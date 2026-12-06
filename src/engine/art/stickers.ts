import type { Ctx2D } from "@/engine/types";
import type { Palette } from "@/engine/palettes";
import type { CanvasFonts } from "@/lib/fonts";
import { STICKER_CATALOG } from "@/lib/wrap/narrative";
import { clamp, spring } from "@/engine/ease";
import { hashString } from "@/engine/rng";
import { drawGlyph, type GlyphName } from "./glyphs";
import { drawMascot, mascotBounds, type MascotId, type MascotPose } from "./mascots";
import { alpha, ctxOf, deepInk, makeCanvas, mix, roundRectPath, scratch, starPath, transformScale, type AnyCanvas } from "./util";

type Shape = "pill" | "ticket" | "tag" | "circle" | "burst" | "shield" | "scallop" | "square";

/** fill: index into palette.accents, or "ink" for a deep-ink badge with accent lettering. */
type StickerSpec = { label: string; glyph?: GlyphName; shape: Shape; fill: 0 | 1 | 2 | 3 | "ink"; mascot?: { id: MascotId; pose: MascotPose } };

export const EXTRA_STICKERS: { id: string; label: string }[] = [
  { id: "lgtm", label: "LGTM" },
  { id: "ship-it", label: "Ship It" },
  { id: "force-push", label: "git push --force (emotionally)" },
  { id: "sleep-404", label: "404: sleep not found" },
  { id: "merge-survivor", label: "Merge Conflict Survivor" },
  { id: "not-a-bug", label: "It's Not A Bug" },
  { id: "touching-grass-soon", label: "Touching Grass Soon" },
  { id: "rubber-duck", label: "Rubber Duck Approved" },
  { id: "works-in-prod", label: "Works In Prod" },
  { id: "one-more-commit", label: "Just One More Commit" },
  { id: "green-squares", label: "Green Squares Only" },
  { id: "git-blame-me", label: "git blame: me" },
  { id: "it-compiles", label: "It Compiles, Ship It" },
  { id: "todo-later", label: "TODO: Fix Later" },
  { id: "coffee-to-code", label: "Coffee In, Code Out" },
  { id: "main-character", label: "Main Branch Energy" },
  { id: "night-owl", label: "3 AM Commit Club" },
  { id: "certified-yapper", label: "Certified Commit Yapper" },
  { id: "bug-farmer", label: "Organic Bug Farmer" },
  { id: "rebase-brave", label: "Rebased & Unafraid" },
  { id: "hot-fix", label: "Hotfix Hero" },
  { id: "rain-check", label: "Rain Check: Never" },
  { id: "ctrl-z", label: "Ctrl+Z Is My Therapist" },
  { id: "stack-overflow", label: "Powered By Stack Overflow" },
];

const MASCOT_STICKERS: Record<string, { id: MascotId; pose: MascotPose; label: string }> = {
  "mascot-pip": { id: "pip", pose: "happy", label: "Pip" },
  "mascot-ember": { id: "ember", pose: "proud", label: "Ember" },
  "mascot-sprout": { id: "sprout", pose: "proud", label: "Sprout" },
  "mascot-mote": { id: "mote", pose: "sleepy", label: "Mote" },
};

const CATALOG_STYLE: Record<string, Pick<StickerSpec, "shape" | "fill">> = {
  "works-on-my-machine": { shape: "circle", fill: 2 },
  "touched-grass": { shape: "pill", fill: 3 },
  "lightning-day": { shape: "burst", fill: "ink" },
  "weekend-warrior": { shape: "ticket", fill: 1 },
  "monday-survivor": { shape: "shield", fill: 0 },
  "friday-deployer": { shape: "burst", fill: 0 },
  "streak-freak": { shape: "pill", fill: 0 },
  "hundred-day-sun": { shape: "scallop", fill: 0 },
  "new-year-new-repo": { shape: "ticket", fill: 3 },
  "holiday-shipper": { shape: "circle", fill: 2 },
  "leap-day-legend": { shape: "shield", fill: 3 },
  "polyglot-forecast": { shape: "tag", fill: "ink" },
  "star-gazer": { shape: "scallop", fill: 2 },
  "forked-lightning": { shape: "square", fill: 3 },
  "readme-enjoyer": { shape: "tag", fill: 1 },
  "final-final": { shape: "pill", fill: "ink" },
  "hello-world": { shape: "square", fill: 1 },
  "vintage-cloud": { shape: "shield", fill: 2 },
  "perfect-week": { shape: "circle", fill: 3 },
  "calm-mind": { shape: "scallop", fill: 1 },
};

const EXTRA_STYLE: Record<string, Omit<StickerSpec, "label">> = {
  lgtm: { shape: "burst", fill: 3, glyph: "star" },
  "ship-it": { shape: "ticket", fill: 0 },
  "force-push": { shape: "pill", fill: "ink" },
  "sleep-404": { shape: "square", fill: 2, glyph: "coffee" },
  "merge-survivor": { shape: "shield", fill: 1, glyph: "fork" },
  "not-a-bug": { shape: "scallop", fill: 3, glyph: "bug" },
  "touching-grass-soon": { shape: "tag", fill: 3, glyph: "leaf" },
  "rubber-duck": { shape: "circle", fill: 2, glyph: "duck" },
  "works-in-prod": { shape: "pill", fill: 1, glyph: "sparkle" },
  "one-more-commit": { shape: "ticket", fill: "ink" },
  "green-squares": { shape: "square", fill: 3, glyph: "seedling" },
  "git-blame-me": { shape: "pill", fill: "ink" },
  "it-compiles": { shape: "burst", fill: 0, glyph: "sparkle" },
  "todo-later": { shape: "tag", fill: 3, glyph: "hourglass" },
  "coffee-to-code": { shape: "circle", fill: 1, glyph: "coffee" },
  "main-character": { shape: "ticket", fill: 1, glyph: "star" },
  "night-owl": { shape: "shield", fill: "ink", glyph: "snowflake" },
  "certified-yapper": { shape: "scallop", fill: 0, glyph: "frog" },
  "bug-farmer": { shape: "circle", fill: 3, glyph: "bug" },
  "rebase-brave": { shape: "shield", fill: 2, glyph: "fork" },
  "hot-fix": { shape: "burst", fill: 1, glyph: "fire" },
  "rain-check": { shape: "ticket", fill: 2, glyph: "raindrop" },
  "ctrl-z": { shape: "pill", fill: 3, glyph: "lotus" },
  "stack-overflow": { shape: "tag", fill: 0, glyph: "scroll" },
};

export const ALL_STICKER_IDS: string[] = [
  ...STICKER_CATALOG.map((sticker) => sticker.id),
  ...EXTRA_STICKERS.map((sticker) => sticker.id),
  ...Object.keys(MASCOT_STICKERS),
];

function specFor(id: string): StickerSpec {
  const mascot = MASCOT_STICKERS[id];
  if (mascot) return { label: mascot.label, shape: "circle", fill: 0, mascot: { id: mascot.id, pose: mascot.pose } };
  const entry = STICKER_CATALOG.find((sticker) => sticker.id === id);
  if (entry) return { label: entry.label, glyph: entry.glyph as GlyphName, ...(CATALOG_STYLE[id] ?? { shape: "pill", fill: 0 }) };
  const extra = EXTRA_STICKERS.find((sticker) => sticker.id === id);
  if (extra) return { label: extra.label, ...(EXTRA_STYLE[id] ?? { shape: "pill", fill: 0 }) };
  return { label: id.replace(/[-_]+/g, " "), shape: "pill", fill: 0 };
}

const ASPECT: Record<Shape, number> = { pill: 2.6, ticket: 2.3, tag: 2.5, circle: 1, burst: 1, shield: 0.86, scallop: 1, square: 1 };

function aspectOf(id: string) {
  const spec = specFor(id);
  if (spec.mascot) {
    const b = mascotBounds(spec.mascot.id, 1);
    return b.w / b.h;
  }
  if ((spec.shape === "pill" || spec.shape === "ticket") && !spec.glyph) return spec.label.length > 18 ? 3.1 : 2.4;
  return ASPECT[spec.shape];
}

/** Unrotated size of a sticker whose longest side is `size`. */
export function stickerBounds(stickerId: string, size: number, fonts: CanvasFonts) {
  void fonts;
  const a = aspectOf(stickerId);
  return a >= 1 ? { w: size, h: size / a } : { w: size * a, h: size };
}

/* ------------------------------------------------------------------ text helpers */

function fitText(ctx: Ctx2D, text: string, family: string, maxW: number, maxH: number, maxLines: number) {
  const words = text.split(/\s+/);
  let best = { lines: [text], size: 1 };
  for (let n = 1; n <= Math.min(maxLines, words.length); n += 1) {
    const lines = splitBalanced(ctx, words, n, family);
    ctx.font = `100px ${family}`;
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    const size = Math.min((maxW / widest) * 100, maxH / (n * 1.02));
    if (size > best.size * 1.04) best = { lines, size };
  }
  return best;
}

function splitBalanced(ctx: Ctx2D, words: string[], n: number, family: string) {
  if (n === 1) return [words.join(" ")];
  ctx.font = `100px ${family}`;
  const total = ctx.measureText(words.join(" ")).width;
  const lines: string[] = [];
  let current: string[] = [];
  for (const word of words) {
    const candidate = [...current, word].join(" ");
    if (current.length && ctx.measureText(candidate).width > total / n * 1.08 && lines.length < n - 1) {
      lines.push(current.join(" "));
      current = [word];
    } else current.push(word);
  }
  lines.push(current.join(" "));
  return lines;
}

function drawLines(ctx: Ctx2D, lines: string[], size: number, family: string, cx: number, cy: number, color: string) {
  ctx.font = `${size}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  const lh = size * 1.0;
  lines.forEach((line, i) => ctx.fillText(line, cx, cy + (i - (lines.length - 1) / 2) * lh + size * 0.04));
}

function arcText(ctx: Ctx2D, text: string, family: string, cx: number, cy: number, radius: number, maxSize: number, color: string) {
  ctx.font = `100px ${family}`;
  const spacing = 0.06;
  const raw = ctx.measureText(text).width / 100 + text.length * spacing;
  const maxArc = Math.PI * 1.05 * radius;
  const size = Math.min(maxSize, maxArc / raw);
  ctx.font = `${size}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  const widths = [...text].map((ch) => ctx.measureText(ch).width + size * spacing);
  const total = widths.reduce((a, b) => a + b, 0);
  let angle = -Math.PI / 2 - total / radius / 2;
  [...text].forEach((ch, i) => {
    const a = angle + widths[i] / 2 / radius;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    angle += widths[i] / radius;
  });
}

/* ------------------------------------------------------------------ badge art */

function shapePath(ctx: Ctx2D, shape: Shape, x: number, y: number, w: number, h: number) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (shape) {
    case "pill":
      roundRectPath(ctx, x, y, w, h, h / 2);
      break;
    case "ticket": {
      const r = h * 0.14;
      const notch = h * 0.13;
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.arcTo(x + w, y, x + w, y + r, r);
      ctx.lineTo(x + w, cy - notch);
      ctx.arc(x + w, cy, notch, -Math.PI / 2, Math.PI / 2, true);
      ctx.lineTo(x + w, y + h - r);
      ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
      ctx.lineTo(x + r, y + h);
      ctx.arcTo(x, y + h, x, y + h - r, r);
      ctx.lineTo(x, cy + notch);
      ctx.arc(x, cy, notch, Math.PI / 2, -Math.PI / 2, true);
      ctx.lineTo(x, y + r);
      ctx.arcTo(x, y, x + r, y, r);
      ctx.closePath();
      break;
    }
    case "tag": {
      const r = h * 0.16;
      const point = h * 0.42;
      ctx.moveTo(x, cy);
      ctx.lineTo(x + point, y + r * 0.3);
      ctx.quadraticCurveTo(x + point + r * 0.4, y, x + point + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.arcTo(x + w, y, x + w, y + r, r);
      ctx.lineTo(x + w, y + h - r);
      ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
      ctx.lineTo(x + point + r, y + h);
      ctx.quadraticCurveTo(x + point + r * 0.4, y + h, x + point, y + h - r * 0.3);
      ctx.closePath();
      break;
    }
    case "circle":
      ctx.moveTo(cx + w / 2, cy);
      ctx.arc(cx, cy, w / 2, 0, Math.PI * 2);
      break;
    case "burst":
      starPath(ctx, cx, cy, w / 2, w * 0.43, 18, 0);
      break;
    case "scallop": {
      const bumps = 14;
      const R = w / 2 - w * 0.035;
      for (let i = 0; i <= bumps; i += 1) {
        const a0 = (i * Math.PI * 2) / bumps;
        const a1 = ((i + 1) * Math.PI * 2) / bumps;
        const am = (a0 + a1) / 2;
        if (i === 0) ctx.moveTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
        if (i < bumps) ctx.quadraticCurveTo(cx + Math.cos(am) * w * 0.56, cy + Math.sin(am) * w * 0.56, cx + Math.cos(a1) * R, cy + Math.sin(a1) * R);
      }
      ctx.closePath();
      break;
    }
    case "shield":
      ctx.moveTo(cx, y);
      ctx.quadraticCurveTo(cx + w * 0.3, y + h * 0.08, x + w, y + h * 0.06);
      ctx.lineTo(x + w, y + h * 0.45);
      ctx.bezierCurveTo(x + w, y + h * 0.75, cx + w * 0.2, y + h * 0.9, cx, y + h);
      ctx.bezierCurveTo(cx - w * 0.2, y + h * 0.9, x, y + h * 0.75, x, y + h * 0.45);
      ctx.lineTo(x, y + h * 0.06);
      ctx.quadraticCurveTo(cx - w * 0.3, y + h * 0.08, cx, y);
      ctx.closePath();
      break;
    case "square":
      roundRectPath(ctx, x, y, w, h, w * 0.2);
      break;
  }
}

function drawBadge(ctx: Ctx2D, spec: StickerSpec, x: number, y: number, w: number, h: number, palette: Palette, fonts: CanvasFonts) {
  const ink = deepInk(palette);
  const fill = spec.fill === "ink" ? ink : palette.accents[spec.fill];
  const text = spec.fill === "ink" ? palette.accents[3] : palette.onAccent;
  const family = fonts.sticker;
  const lw = Math.max(1, Math.min(w, h) * 0.022);
  const m = Math.min(w, h);

  if (spec.mascot) {
    const b = mascotBounds(spec.mascot.id, 1);
    const size = (h / b.h) * 0.98;
    drawMascot(ctx, spec.mascot.id, { x: x + w / 2, y: y + h * 0.985, size, pose: spec.mascot.pose, t: 0, seed: 7, palette, glow: false });
    return;
  }

  // Base shape with a riso-style misregistered shadow plate.
  ctx.save();
  ctx.beginPath();
  shapePath(ctx, spec.shape, x, y, w, h);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.clip();
  ctx.beginPath();
  shapePath(ctx, spec.shape, x + m * 0.03, y + m * 0.04, w, h);
  ctx.rect(x - w, y - h, w * 3, h * 3);
  ctx.fillStyle = mix(fill, ink, 0.18);
  ctx.fill("evenodd");
  ctx.restore();
  ctx.beginPath();
  shapePath(ctx, spec.shape, x, y, w, h);
  ctx.lineWidth = lw * 1.6;
  ctx.strokeStyle = ink;
  ctx.lineJoin = "round";
  ctx.stroke();

  const inset = (k: number, dash = false) => {
    ctx.save();
    ctx.beginPath();
    shapePath(ctx, spec.shape, x + k, y + k, w - 2 * k, h - 2 * k);
    ctx.lineWidth = lw * 0.8;
    ctx.strokeStyle = alpha(text, 0.45);
    if (dash) ctx.setLineDash([lw * 2.5, lw * 2]);
    ctx.stroke();
    ctx.restore();
  };

  const wide = spec.shape === "pill" || spec.shape === "ticket" || spec.shape === "tag";
  if (wide) {
    inset(m * 0.09, spec.shape === "ticket");
    let left = x + (spec.shape === "tag" ? h * 0.42 : 0);
    if (spec.shape === "tag") {
      ctx.beginPath();
      ctx.arc(x + h * 0.36, y + h / 2, h * 0.075, 0, Math.PI * 2);
      ctx.fillStyle = palette.bg;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = ink;
      ctx.stroke();
      left += h * 0.06;
    }
    if (spec.glyph) {
      const gr = h * 0.33;
      const gx = left + h * 0.5;
      ctx.beginPath();
      ctx.arc(gx, y + h / 2, gr, 0, Math.PI * 2);
      ctx.fillStyle = palette.dark ? "#FFF8EA" : palette.bg;
      ctx.fill();
      ctx.lineWidth = lw * 1.2;
      ctx.strokeStyle = ink;
      ctx.stroke();
      drawGlyph(ctx, spec.glyph, gx, y + h / 2, gr * 0.72, ink);
      left = gx + gr + h * 0.06;
    } else left += h * 0.28;
    if (spec.shape === "ticket" && spec.glyph) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(left, y + h * 0.16);
      ctx.lineTo(left, y + h * 0.84);
      ctx.setLineDash([lw * 1.5, lw * 1.8]);
      ctx.lineWidth = lw;
      ctx.strokeStyle = alpha(text, 0.6);
      ctx.stroke();
      ctx.restore();
      left += h * 0.08;
    }
    const right = x + w - h * (spec.shape === "pill" ? 0.3 : 0.22);
    const fit = fitText(ctx, spec.label, family, right - left, h * 0.66, 3);
    drawLines(ctx, fit.lines, fit.size, family, (left + right) / 2, y + h / 2, text);
    return;
  }

  if (spec.shape === "circle" || spec.shape === "scallop") {
    const cx = x + w / 2;
    const cy = y + h / 2;
    inset(m * 0.075, spec.shape === "scallop");
    const glyphR = m * 0.2;
    if (spec.glyph) {
      ctx.beginPath();
      ctx.arc(cx, cy + m * 0.1, glyphR * 1.18, 0, Math.PI * 2);
      ctx.fillStyle = alpha(palette.dark ? "#FFF8EA" : palette.bg, 0.95);
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = ink;
      ctx.stroke();
      drawGlyph(ctx, spec.glyph, cx, cy + m * 0.1, glyphR * 0.85, ink);
    }
    arcText(ctx, spec.label.toUpperCase(), family, cx, cy, m * 0.33, m * 0.13, text);
    return;
  }

  // burst / shield / square: glyph above, label below.
  const shieldShift = spec.shape === "shield" ? -h * 0.04 : 0;
  const glyphY = y + h * (spec.glyph ? 0.35 : 0.5) + shieldShift;
  if (spec.shape !== "burst") inset(m * 0.075);
  if (spec.glyph) drawGlyph(ctx, spec.glyph, x + w / 2, glyphY, m * 0.18, ink);
  const labelW = w * (spec.shape === "burst" ? 0.6 : spec.shape === "shield" ? 0.7 : 0.76);
  const labelH = h * (spec.glyph ? 0.26 : 0.5);
  const fit = fitText(ctx, spec.label, family, labelW, labelH, 3);
  const labelY = spec.glyph ? y + h * (spec.shape === "shield" ? 0.66 : 0.7) : y + h / 2;
  drawLines(ctx, fit.lines, fit.size, family, x + w / 2, labelY, text);
}

/* ------------------------------------------------------------------ bitmap pipeline */

type Bitmap = { canvas: AnyCanvas; w: number; h: number };
const cache = new Map<string, Bitmap>();
const CACHE_LIMIT = 160;

function fontReady(family: string) {
  if (typeof document === "undefined" || !document.fonts) return true;
  try {
    return document.fonts.check(`20px ${family}`);
  } catch {
    return true;
  }
}

function renderSticker(id: string, size: number, palette: Palette, fonts: CanvasFonts): Bitmap {
  const px = Math.max(16, Math.round(size));
  const key = `${id}|${px}|${palette.id}|${palette.heatId ?? ""}|${fonts.sticker}|${fontReady(fonts.sticker) ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const spec = specFor(id);
  const { w: bw, h: bh } = stickerBounds(id, px, fonts);
  const W = Math.ceil(bw);
  const H = Math.ceil(bh);
  const d = Math.max(2, px * 0.035);

  // 1. Artwork.
  const art = scratch("sticker-art", W, H);
  drawBadge(art.ctx, spec, d, d, W - 2 * d, H - 2 * d, palette, fonts);

  // 2. Die-cut backing: dilate the silhouette, paint it vinyl white, put the art on top.
  const out = makeCanvas(W, H);
  const o = ctxOf(out, true);
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    o.drawImage(art.canvas as CanvasImageSource, 0, 0, W, H, Math.cos(a) * d, Math.sin(a) * d, W, H);
  }
  for (let i = 0; i < 12; i += 1) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    o.drawImage(art.canvas as CanvasImageSource, 0, 0, W, H, Math.cos(a) * d * 0.55, Math.sin(a) * d * 0.55, W, H);
  }
  o.globalCompositeOperation = "source-in";
  o.fillStyle = "#FFFBF2";
  o.fillRect(0, 0, W, H);
  o.globalCompositeOperation = "source-over";
  o.drawImage(art.canvas as CanvasImageSource, 0, 0, W, H, 0, 0, W, H);

  // 3. Vinyl gloss.
  o.globalCompositeOperation = "source-atop";
  const gloss = o.createLinearGradient(0, 0, W * 0.7, H);
  gloss.addColorStop(0, "rgba(255,255,255,0.32)");
  gloss.addColorStop(0.32, "rgba(255,255,255,0.06)");
  gloss.addColorStop(0.36, "rgba(255,255,255,0.22)");
  gloss.addColorStop(0.42, "rgba(255,255,255,0)");
  gloss.addColorStop(1, "rgba(40,20,30,0.08)");
  o.fillStyle = gloss;
  o.fillRect(0, 0, W, H);
  o.globalCompositeOperation = "source-over";

  // 4. Peel corner at the extreme lower-right of the silhouette.
  const data = o.getImageData(0, 0, W, H).data;
  let kmax = 0;
  for (let yy = 0; yy < H; yy += 1) {
    for (let xx = W - 1; xx >= 0; xx -= 1) {
      if (data[(yy * W + xx) * 4 + 3] > 140) {
        kmax = Math.max(kmax, xx + yy);
        break;
      }
    }
  }
  const peel = Math.min(W, H) * 0.075;
  const k = kmax - peel;
  const L = 4 * (W + H);
  // Half-plane x + y > k as a big triangle whose hypotenuse lies on the fold line.
  const beyondFold = (c: Ctx2D) => {
    c.beginPath();
    c.moveTo(k + L, -L);
    c.lineTo(k - L, L);
    c.lineTo(k + L, L);
    c.closePath();
  };
  const corner = scratch("sticker-corner", W, H);
  corner.ctx.drawImage(out as CanvasImageSource, 0, 0);
  corner.ctx.globalCompositeOperation = "destination-in";
  beyondFold(corner.ctx);
  corner.ctx.fill();
  o.globalCompositeOperation = "destination-out";
  beyondFold(o);
  o.fill();
  o.globalCompositeOperation = "source-over";

  // Flap: the cut-off corner reflected across the fold line x + y = k, showing the backing.
  const flap = scratch("sticker-flap", W, H);
  flap.ctx.setTransform(0, -1, -1, 0, k, k);
  flap.ctx.drawImage(corner.canvas as CanvasImageSource, 0, 0);
  flap.ctx.setTransform(1, 0, 0, 1, 0, 0);
  flap.ctx.globalCompositeOperation = "source-in";
  const fx = k / 2;
  const back = flap.ctx.createLinearGradient(fx, fx, fx - peel * 0.7, fx - peel * 0.7);
  back.addColorStop(0, "#D9D2C4");
  back.addColorStop(0.35, "#F4EFE6");
  back.addColorStop(1, "#FFFDF8");
  flap.ctx.fillStyle = back;
  flap.ctx.fillRect(0, 0, W, H);
  o.save();
  o.shadowColor = "rgba(31,26,46,0.32)";
  o.shadowBlur = peel * 0.25;
  o.shadowOffsetX = -peel * 0.06;
  o.shadowOffsetY = -peel * 0.06;
  o.drawImage(flap.canvas as CanvasImageSource, 0, 0, W, H, 0, 0, W, H);
  o.restore();

  const bitmap = { canvas: out, w: W, h: H };
  cache.set(key, bitmap);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  return bitmap;
}

type StickerOptions = { x: number; y: number; size: number; rotation: number; palette: Palette; fonts: CanvasFonts; t?: number };

/**
 * Draws a die-cut vinyl sticker centred on (x, y). `rotation` is in radians. When `t` (seconds
 * since it was slapped on) is given, plays the slap-in: drops from 1.6× with a landing shadow and
 * a gloss sweep; otherwise draws it settled.
 */
export function drawSticker(ctx: Ctx2D, stickerId: string, o: StickerOptions) {
  const t = o.t;
  if (t !== undefined && t < 0) return;
  const k = transformScale(ctx);
  const bitmap = renderSticker(stickerId, o.size * k, o.palette, o.fonts);
  const w = bitmap.w / k;
  const h = bitmap.h / k;
  let scale = 1;
  let rot = o.rotation;
  let land = 1;
  let opacity = 1;
  if (t !== undefined) {
    const p = spring(t, { k: 400, c: 18 });
    scale = 1 + 0.6 * (1 - p);
    const dir = hashString(stickerId) % 2 ? 1 : -1;
    rot += dir * (1 - p) * 0.21;
    land = clamp(p);
    opacity = clamp(t / 0.08);
  }
  const shadowScale = o.size * k;
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(o.x, o.y);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  ctx.shadowColor = o.palette.dark ? "rgba(0,0,0,0.5)" : alpha(o.palette.ink, 0.3);
  ctx.shadowBlur = shadowScale * (0.05 + (1 - land) * 0.1);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = shadowScale * (0.025 + (1 - land) * 0.08);
  ctx.drawImage(bitmap.canvas as CanvasImageSource, -w / 2, -h / 2, w, h);
  ctx.shadowColor = "rgba(0,0,0,0)";

  if (t !== undefined && t > 0.25 && t < 1.0) {
    const p = (t - 0.25) / 0.75;
    const sheen = scratch("sticker-sheen", bitmap.w, bitmap.h);
    sheen.ctx.drawImage(bitmap.canvas as CanvasImageSource, 0, 0);
    sheen.ctx.globalCompositeOperation = "source-in";
    const band = sheen.ctx.createLinearGradient(0, 0, bitmap.w, bitmap.h);
    const c = -0.2 + p * 1.4;
    band.addColorStop(clamp(c - 0.12), "rgba(255,255,255,0)");
    band.addColorStop(clamp(c), "rgba(255,255,255,0.55)");
    band.addColorStop(clamp(c + 0.12), "rgba(255,255,255,0)");
    sheen.ctx.fillStyle = band;
    sheen.ctx.fillRect(0, 0, bitmap.w, bitmap.h);
    ctx.drawImage(sheen.canvas as CanvasImageSource, 0, 0, bitmap.w, bitmap.h, -w / 2, -h / 2, w, h);
  }
  ctx.restore();
}
