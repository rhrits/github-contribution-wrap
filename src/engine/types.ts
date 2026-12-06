/**
 * ENGINE CONTRACT — read this before writing anything in src/engine.
 *
 * Every card is drawn with Canvas 2D as a pure function of a RenderContext. The same code renders
 * the live preview, the PNG and every frame of the exported video, so render code must be
 * deterministic: no Math.random, no Date.now / performance.now, no state kept between frames,
 * and no `ctx.filter` (Safari does not support it). Use `@/engine/rng` and `@/engine/ease`.
 */
import type { CanvasFonts } from "@/lib/fonts";
import type { WrapData, YearStats } from "@/lib/wrap/types";
import type { Palette } from "./palettes";

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Rect = { x: number; y: number; w: number; h: number };

export type FormatId = "story" | "portrait" | "square" | "landscape" | "og";

export type Format = {
  id: FormatId;
  label: string;
  /** Where this size is meant to be posted. */
  hint: string;
  w: number;
  h: number;
  /** Pixels to keep free of important content on each edge (platform UI overlays). */
  safe: { top: number; right: number; bottom: number; left: number };
  /** Whether a video export makes sense in this format. */
  video: boolean;
};

export const FORMATS: Format[] = [
  { id: "story", label: "Story 9:16", hint: "Instagram Stories & Reels, WhatsApp Status, Shorts", w: 1080, h: 1920, safe: { top: 220, right: 72, bottom: 300, left: 72 }, video: true },
  { id: "portrait", label: "Post 4:5", hint: "Instagram & Threads feed, LinkedIn", w: 1080, h: 1350, safe: { top: 72, right: 72, bottom: 72, left: 72 }, video: true },
  { id: "square", label: "Square 1:1", hint: "Instagram, X, WhatsApp chat", w: 1080, h: 1080, safe: { top: 64, right: 64, bottom: 64, left: 64 }, video: true },
  { id: "landscape", label: "Wide 16:9", hint: "X, LinkedIn, YouTube", w: 1920, h: 1080, safe: { top: 72, right: 96, bottom: 72, left: 96 }, video: true },
  { id: "og", label: "Link card", hint: "1200×630 preview image", w: 1200, h: 630, safe: { top: 48, right: 56, bottom: 48, left: 56 }, video: false },
];

export function formatById(id: FormatId) {
  return FORMATS.find((format) => format.id === id) ?? FORMATS[0];
}

/** What the user chose to reveal. Repo count is OFF by default; the user must opt in. */
export type ShowFlags = {
  avatar: boolean;
  name: boolean;
  handle: boolean;
  followers: boolean;
  stars: boolean;
  languages: boolean;
  repoCount: boolean;
  mascot: boolean;
  stickers: boolean;
  watermark: boolean;
};

export const DEFAULT_SHOW: ShowFlags = {
  avatar: true,
  name: true,
  handle: true,
  followers: false,
  stars: true,
  languages: true,
  repoCount: false,
  mascot: true,
  stickers: true,
  watermark: true,
};

/** User adjustment of one movable element. dx/dy are fractions of the canvas width/height. */
export type ElementTransform = { dx: number; dy: number; scale: number; rotation: number; hidden?: boolean };

/** A sticker the user dropped on a card. x/y are the centre, as fractions of the canvas size. */
export type PlacedSticker = { key: string; stickerId: string; x: number; y: number; scale: number; rotation: number };

export type CardOptions = {
  show: ShowFlags;
  /** Keyed by element id (unique within a card). */
  transforms: Record<string, ElementTransform>;
  stickers: PlacedSticker[];
};

/** Screen-space box of a movable element, recorded while rendering so the studio can hit-test it. */
export type HitBox = { id: string; kind: "element" | "sticker"; label: string; rect: Rect; rotation: number };

export type Aspect = "tall" | "square" | "wide";

export type RenderContext = {
  ctx: Ctx2D;
  w: number;
  h: number;
  /** Scale factor: min(w, h) / 1080. Multiply every design-pixel size by it. */
  s: number;
  format: Format;
  /** tall: h/w ≥ 1.2 · wide: w/h ≥ 1.2 · otherwise square. Layouts must handle all three. */
  aspect: Aspect;
  /** Content area inside the platform safe zones, in canvas pixels. */
  safe: Rect;
  /** Seconds since this card started. Intro motion must be settled by MOTION.settle. */
  t: number;
  /** Seconds this card stays on screen inside a story (≥ MOTION.settle + 1). */
  duration: number;
  /** True for PNG export / thumbnails: draw the settled state (t is set past the intro). */
  still: boolean;
  palette: Palette;
  fonts: CanvasFonts;
  data: WrapData;
  /** The selected year. All-time cards read `data.allTime` and `data.years` instead. */
  year: YearStats;
  options: CardOptions;
  /** Avatar bitmap, already loaded and CORS-clean; null while loading or when unavailable. */
  avatar: CanvasImageSource | null;
  /** Stable per user+year+card seed. */
  seed: number;
  /** 0..1 — scale particle counts by this. 1 for exports. */
  quality: number;
  /** When non-null, movable elements push their final screen boxes here. */
  hits: HitBox[] | null;
};

export type CardScope = "year" | "alltime";

export type CardElementInfo = { id: string; label: string };

export type CardDef = {
  id: string;
  /** Short name shown in the studio, e.g. "Heatwave". */
  title: string;
  /** One line describing the single idea this card carries. */
  idea: string;
  scope: CardScope;
  /** Seconds on screen in the story / video. */
  duration: number;
  /** Movable elements this card draws through `element()`, for the studio's layer list. */
  elements: CardElementInfo[];
  render: (rc: RenderContext) => void;
};

/** Everything the engine needs to draw one frame, minus the per-card timing. */
export type FrameInput = {
  format: Format;
  /** Output pixel size; may be a scaled-down preview of the format (same aspect ratio). */
  w: number;
  h: number;
  palette: Palette;
  fonts: CanvasFonts;
  data: WrapData;
  year: YearStats;
  show: ShowFlags;
  /** Per-card user customisation, keyed by card id. */
  perCard: Record<string, { transforms: Record<string, ElementTransform>; stickers: PlacedSticker[] }>;
  avatar: CanvasImageSource | null;
  quality: number;
};

export type StoryId = "year" | "alltime";

export type StorySegment = { cardId: string; start: number; duration: number };
