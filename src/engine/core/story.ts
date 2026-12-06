import { ALL_STICKER_IDS, drawSticker, stickerBounds } from "@/engine/art/stickers";
import { CARDS, STORIES } from "../cards";
import { easeInOut, clamp } from "../ease";
import { hash2, hashString, noise1 } from "../rng";
import type { CanvasFonts } from "@/lib/fonts";
import type { CardDef, CardScope, Ctx2D, FrameInput, HitBox, StoryId, StorySegment } from "../types";
import { createRenderContext } from "./context";
import { paperBackground } from "./materials";
import { slap } from "./motion";

/** Seconds two consecutive story cards overlap while the transition plays. */
export const TRANSITION = 0.5;
/** Placed-sticker size (longest side, design px) at scale 1. */
export const STICKER_SIZE = 240;

export function cardById(id: string): CardDef | null {
  return CARDS.find((card) => card.id === id) ?? null;
}

export function cardsForScope(scope: CardScope): CardDef[] {
  return CARDS.filter((card) => card.scope === scope);
}

/** Registered cards of a story, in story order (ids not registered yet are skipped). */
export function storyCards(storyId: StoryId): CardDef[] {
  return STORIES[storyId].map(cardById).filter((card): card is CardDef => !!card);
}

/**
 * Segments overlap by TRANSITION: segment i+1 starts TRANSITION seconds before segment i ends,
 * and its card's local time starts at 0 under the transition.
 */
export function storyTimeline(storyId: StoryId): StorySegment[] {
  let start = 0;
  return storyCards(storyId).map((card) => {
    const seg = { cardId: card.id, start, duration: card.duration };
    start += card.duration - TRANSITION;
    return seg;
  });
}

export function storyDuration(storyId: StoryId) {
  const tl = storyTimeline(storyId);
  const last = tl[tl.length - 1];
  return last ? last.start + last.duration : 0;
}

const FALLBACK: CardDef = { id: "__blank", title: "", idea: "", scope: "year", duration: 4, elements: [], render: (rc) => paperBackground(rc) };

/**
 * Draw one card (and the user's placed stickers on it). The canvas must be frame.w × frame.h
 * pixels; renderCard draws in identity space and restores the ctx afterwards (an existing clip is
 * respected, which is how story transitions composite two cards).
 */
export function renderCard(
  ctx: Ctx2D,
  cardId: string,
  frame: FrameInput,
  o: { t: number; still?: boolean; duration?: number; hits?: HitBox[] | null },
) {
  const card = cardById(cardId) ?? { ...FALLBACK, id: cardId };
  const rc = createRenderContext(ctx, frame, card, o.t, o);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = frame.palette.bg;
  ctx.fillRect(0, 0, frame.w, frame.h);
  try {
    card.render(rc);
  } catch (error) {
    console.error(`[engine] card "${cardId}" failed to render`, error);
  }
  ctx.restore();

  if (!rc.options.show.stickers || !rc.options.stickers.length) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  rc.options.stickers.forEach((st, i) => {
    if (!ALL_STICKER_IDS.includes(st.stickerId)) return;
    const size = STICKER_SIZE * rc.s * (st.scale > 0 ? st.scale : 1);
    const x = st.x * rc.w;
    const y = st.y * rc.h;
    const sl = slap(rc, 0.9 + i * 0.12);
    if (sl.alpha > 0) {
      ctx.save();
      ctx.globalAlpha = sl.alpha;
      ctx.translate(x, y);
      ctx.scale(sl.scale, sl.scale);
      ctx.translate(-x, -y);
      drawSticker(ctx, st.stickerId, { x, y, size, rotation: st.rotation + sl.rotation, palette: rc.palette, fonts: rc.fonts, t: rc.t });
      ctx.restore();
    }
    if (rc.hits) {
      const b = stickerBounds(st.stickerId, size, rc.fonts);
      rc.hits.push({ id: st.key, kind: "sticker", label: st.stickerId, rect: { x: x - b.w / 2, y: y - b.h / 2, w: b.w, h: b.h }, rotation: st.rotation });
    }
  });
  ctx.restore();
}

/* ------------------------------------------------------------------------------------------------
 * Story playback + transitions
 * ---------------------------------------------------------------------------------------------- */

type TransitionKind = "iris" | "cells" | "slats" | "tear";
const KINDS: TransitionKind[] = ["iris", "cells", "slats", "tear"];

function transitionKind(storyId: StoryId, index: number): TransitionKind {
  if (index === 0) return "tear";
  return KINDS[Math.floor(hash2(index, hashString(storyId)) * KINDS.length)];
}

/** Clip region revealing the incoming card at progress p (0..1). */
function revealPath(kind: TransitionKind, p: number, w: number, h: number, seed: number): Path2D {
  const path = new Path2D();
  if (kind === "iris") {
    path.arc(w / 2, h * 0.46, Math.hypot(w, h) * 0.56 * p, 0, Math.PI * 2);
    return path;
  }
  if (kind === "cells") {
    const size = Math.min(w, h) / 8;
    const cols = Math.ceil(w / size);
    const rows = Math.ceil(h / size);
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        // Sweep left→right like the calendar reveal, with seeded jitter.
        const th = (i / cols) * 0.55 + hash2(i * 31 + j, seed) * 0.3;
        const k = clamp((p - th) / 0.15);
        if (k <= 0) continue;
        const sz = size * k;
        path.rect(i * size + (size - sz) / 2, j * size + (size - sz) / 2, sz + 0.5, sz + 0.5);
      }
    }
    return path;
  }
  if (kind === "slats") {
    const vertical = w >= h;
    const n = 7;
    const band = (vertical ? w : h) / n;
    for (let i = 0; i < n; i += 1) {
      const k = easeInOut(clamp(p * 1.6 - i * 0.1));
      if (k <= 0) continue;
      if (vertical) path.rect(i * band + (band * (1 - k)) / 2, 0, band * k + 0.5, h);
      else path.rect(0, i * band + (band * (1 - k)) / 2, w, band * k + 0.5);
    }
    return path;
  }
  return tearPolygon(p, w, h, seed).path;
}

function tearPolygon(p: number, w: number, h: number, seed: number) {
  const s = Math.min(w, h) / 1080;
  const slant = w * 0.12;
  const ex = w + slant - (w + slant * 2) * p;
  const pts: { x: number; y: number }[] = [];
  const step = 9 * s;
  for (let y = -10, i = 0; y <= h + 10 + step; y += step, i += 1) {
    const amp = (6 + 8 * noise1(i * 0.13, seed)) * s;
    pts.push({ x: ex + slant * (y / h - 0.5) - amp * noise1(i * 0.5, seed + 7) - (hash2(i, seed) - 0.5) * 4 * s, y });
  }
  const path = new Path2D();
  path.moveTo(w + slant * 2, -10);
  pts.forEach((q) => path.lineTo(q.x, q.y));
  path.lineTo(w + slant * 2, h + 10);
  path.closePath();
  return { path, pts };
}

/** Decoration drawn on top of the composite (rims, shadows) so transitions read as print. */
function decorate(ctx: Ctx2D, kind: TransitionKind, p: number, w: number, h: number, seed: number, frame: FrameInput) {
  const s = Math.min(w, h) / 1080;
  if (kind === "tear") {
    const { pts } = tearPolygon(p, w, h, seed);
    if (!pts.length) return;
    ctx.save();
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(20,10,0,0.18)";
    ctx.lineWidth = 14 * s;
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x - 6 * s, q.y) : ctx.moveTo(q.x - 6 * s, q.y)));
    ctx.stroke();
    ctx.strokeStyle = frame.palette.dark ? "rgba(255,240,220,0.5)" : "rgba(255,253,246,0.95)";
    ctx.lineWidth = 6 * s;
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.stroke();
    ctx.restore();
  } else if (kind === "iris" && p > 0 && p < 1) {
    ctx.save();
    ctx.strokeStyle = frame.palette.accents[0];
    ctx.lineWidth = 12 * s;
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.46, Math.hypot(w, h) * 0.56 * p, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Draw the story at absolute time `t` (seconds). During the last TRANSITION seconds of a card the
 * next card is composited through a clip path (iris, heatmap-cell dissolve, seven slats, or a paper
 * tear — chosen deterministically per boundary). Returns the card that is (becoming) current.
 */
export function renderStoryFrame(ctx: Ctx2D, storyId: StoryId, t: number, frame: FrameInput): { cardId: string; index: number } {
  const tl = storyTimeline(storyId);
  if (!tl.length) {
    renderCard(ctx, "__blank", frame, { t: 0 });
    return { cardId: "", index: -1 };
  }
  const time = clamp(t, 0, storyDuration(storyId));
  let i = 0;
  while (i + 1 < tl.length && tl[i + 1].start <= time) i += 1;
  const cur = tl[i];
  const local = time - cur.start;
  if (i > 0 && local < TRANSITION) {
    const prev = tl[i - 1];
    renderCard(ctx, prev.cardId, frame, { t: time - prev.start, duration: prev.duration });
    const kind = transitionKind(storyId, i);
    const p = easeInOut(local / TRANSITION);
    const seed = hashString(`${storyId}|${i}`);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clip(revealPath(kind, p, frame.w, frame.h, seed));
    renderCard(ctx, cur.cardId, frame, { t: local, duration: cur.duration });
    ctx.restore();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    decorate(ctx, kind, p, frame.w, frame.h, seed, frame);
    ctx.restore();
  } else {
    renderCard(ctx, cur.cardId, frame, { t: local, duration: cur.duration });
  }
  return { cardId: cur.cardId, index: i };
}

/* ------------------------------------------------------------------------------------------------
 * Studio helpers
 * ---------------------------------------------------------------------------------------------- */

/** Topmost hit box containing (x, y) (canvas px), honouring each box's rotation. `pad` widens boxes for touch. */
export function hitTest(hits: HitBox[], x: number, y: number, pad = 0): HitBox | null {
  for (let i = hits.length - 1; i >= 0; i -= 1) {
    const hb = hits[i];
    const cx = hb.rect.x + hb.rect.w / 2;
    const cy = hb.rect.y + hb.rect.h / 2;
    const c = Math.cos(-hb.rotation);
    const sn = Math.sin(-hb.rotation);
    const lx = (x - cx) * c - (y - cy) * sn;
    const ly = (x - cx) * sn + (y - cy) * c;
    if (Math.abs(lx) <= hb.rect.w / 2 + pad && Math.abs(ly) <= hb.rect.h / 2 + pad) return hb;
  }
  return null;
}

/** Load an avatar CORS-clean (crossOrigin anonymous). Resolves null on any failure or a tainted image. */
export function loadAvatar(url: string): Promise<CanvasImageSource | null> {
  if (!url) return Promise.resolve(null);
  if (typeof Image === "undefined") {
    if (typeof fetch === "undefined" || typeof createImageBitmap === "undefined") return Promise.resolve(null);
    return fetch(url, { mode: "cors" })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then((blob) => createImageBitmap(blob) as Promise<CanvasImageSource>)
      .catch(() => null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        const probe = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
        const g = probe.getContext("2d") as Ctx2D | null;
        g?.drawImage(img, 0, 0, 1, 1);
        g?.getImageData(0, 0, 1, 1);
        resolve(img);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Every family/weight the engine draws with. */
const FONT_WEIGHTS: Record<keyof CanvasFonts, number[]> = {
  display: [400],
  sticker: [400],
  body: [400, 500, 600, 700],
  mono: [400, 500, 600, 700],
  hand: [400, 500, 600],
};

/** Resolve once every engine font face is loaded (never rejects). */
export async function ensureFonts(fonts: CanvasFonts): Promise<void> {
  const set: FontFaceSet | undefined =
    typeof document !== "undefined" ? document.fonts : (globalThis as unknown as { fonts?: FontFaceSet }).fonts;
  if (!set) return;
  const jobs: Promise<unknown>[] = [];
  (Object.keys(FONT_WEIGHTS) as (keyof CanvasFonts)[]).forEach((family) => {
    FONT_WEIGHTS[family].forEach((weight) => jobs.push(set.load(`${weight} 32px ${fonts[family]}`, "Ag01")));
  });
  await Promise.allSettled(jobs);
}
