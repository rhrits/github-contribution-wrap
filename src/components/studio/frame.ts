import { EXTRA_CARD_IDS, cardById, storyCards, type CardDef, type Format, type FrameInput, type StoryId } from "@/engine";
import type { Palette } from "@/engine/palettes";
import { CANVAS_FONTS } from "@/lib/fonts";
import type { NarratorFacts } from "@/lib/narrator/narrator";
import type { StudioState } from "@/lib/studio/store";
import type { WrapData, YearStats } from "@/lib/wrap/types";

export type YearSelection = number | "all";

/** What a year selection means for the engine: which story, which year stats, which cards. */
export type Scope = {
  storyId: StoryId;
  /** FrameInput.year — the newest year for the all-time story. */
  year: YearStats;
  /** Story cards in order, then the extra shareable cards (year scope only). */
  cards: CardDef[];
  /** "2025", "2026 so far" or "All time". */
  label: string;
  /** For file names. */
  fileYear: number | "all";
};

export function scopeOf(data: WrapData, selection: YearSelection): Scope {
  if (selection === "all") {
    return { storyId: "alltime", year: data.years[0], cards: storyCards("alltime"), label: "All time", fileYear: "all" };
  }
  const year = data.years[selection] ?? data.years[0];
  const story = storyCards("year");
  const extras = EXTRA_CARD_IDS.map(cardById).filter((card): card is CardDef => !!card && !story.some((c) => c.id === card.id));
  return { storyId: "year", year, cards: [...story, ...extras], label: yearLabel(year), fileYear: year.year };
}

export function yearLabel(year: YearStats) {
  return year.inProgress ? `${year.year} so far` : String(year.year);
}

/**
 * The single place a FrameInput is assembled: story, stage, thumbnails and exporters all go
 * through it so an export is pixel-for-pixel the preview at a larger size.
 */
export function buildFrame(o: {
  format: Format;
  w: number;
  h: number;
  palette: Palette;
  data: WrapData;
  year: YearStats;
  state: Pick<StudioState, "show" | "perCard">;
  avatar: CanvasImageSource | null;
  quality: number;
}): FrameInput {
  return {
    format: o.format,
    w: Math.max(1, Math.round(o.w)),
    h: Math.max(1, Math.round(o.h)),
    palette: o.palette,
    fonts: CANVAS_FONTS,
    data: o.data,
    year: o.year,
    show: o.state.show,
    perCard: o.state.perCard,
    avatar: o.state.show.avatar ? o.avatar : null,
    quality: o.quality,
  };
}

/** Largest w×h with the format's aspect that fits inside box (both in the same unit). */
export function fitAspect(format: Format, boxW: number, boxH: number) {
  const scale = Math.min(boxW / format.w, boxH / format.h);
  return { w: Math.max(1, Math.floor(format.w * scale)), h: Math.max(1, Math.floor(format.h * scale)) };
}

/** Backing-store size for a preview canvas: CSS size × DPR, capped so huge screens stay fast. */
export function backingSize(format: Format, cssW: number, cssH: number, maxLong: number) {
  const dpr = typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2.5);
  let w = cssW * dpr;
  let h = cssH * dpr;
  const long = Math.max(w, h);
  if (long > maxLong) {
    w *= maxLong / long;
    h *= maxLong / long;
  }
  // Keep the exact format aspect so layouts match the export.
  const k = Math.min(w / format.w, h / format.h);
  return { w: Math.max(1, Math.round(format.w * k)), h: Math.max(1, Math.round(format.h * k)) };
}

export function narratorFacts(data: WrapData, year: YearStats): NarratorFacts {
  const user = data.payload.user;
  return {
    login: user.login,
    name: user.name,
    year: year.year,
    total: year.total,
    streak: year.longestStreak.length,
    activeDays: year.activeDays,
    bestMonth: year.bestMonth && year.bestMonth.total > 0 ? year.bestMonth.label : null,
    bestWeekday: year.bestWeekday && year.bestWeekday.total > 0 ? year.bestWeekday.label : null,
    busiestDay: year.busiestDay && year.busiestDay.count > 0 ? year.busiestDay.date : null,
    busiestCount: year.busiestDay?.count ?? 0,
    topLanguage: data.payload.languages[0]?.name ?? null,
    persona: year.persona.name,
    personaLine: year.persona.line,
    tier: year.power.name,
  };
}

export function wrapUrl(login: string) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/?u=${encodeURIComponent(login)}`;
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
