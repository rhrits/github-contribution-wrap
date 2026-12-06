export type NarratorEngine = "template" | "chrome-ai" | "webgpu";

export type NarratorFacts = {
  login: string;
  name: string | null;
  year: number;
  total: number;
  /** Longest streak in days. */
  streak: number;
  activeDays: number;
  /** "March" (or a YYYY-MM-DD / month index string; it is normalised). */
  bestMonth: string | null;
  /** "Tuesday". */
  bestWeekday: string | null;
  /** "March 14" or "2026-03-14". */
  busiestDay: string | null;
  busiestCount: number;
  topLanguage: string | null;
  persona: string;
  personaLine: string;
  tier: string;
};

export type NarratorDetection = {
  engine: NarratorEngine;
  /** One-time download the user should agree to; null when nothing is downloaded or the size is unknown. */
  downloadMB: number | null;
  /** Short human description for the consent button / tooltip. */
  label: string;
};

export type NarrateOptions = {
  /** 0..1 while a model downloads or loads. */
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
  /** Run this engine (as returned by detectNarrator and agreed to by the user) instead of re-detecting. */
  engine?: NarratorEngine;
};

export type NarrateResult = { text: string; engine: NarratorEngine };
