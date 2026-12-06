import type { CanvasFonts } from "@/lib/fonts";
import type { Palette } from "@/engine/palettes";

export type Grade = "S" | "A" | "B" | "C";

export type RunResult = {
  score: number;
  /** Real contributions whose day-ember was caught. */
  collected: number;
  /** Real contributions in the year (the run's available embers). */
  available: number;
  /** collected / available × 100, rounded. */
  percent: number;
  grade: Grade;
  bestMultiplier: number;
  /** Days of the year's longest streak whose embers were caught. */
  streakLit: number;
  caughtBusiestDay: boolean;
  bestMonth: { index: number; percent: number } | null;
  durationSec: number;
  skipped: boolean;
};

export type ItemKind = "ember" | "ring" | "stone";

export type TrackItem = {
  kind: ItemKind;
  /** Distance along the track, metres. */
  s: number;
  /** Lateral offset from the centre line, metres (+ is right). */
  lat: number;
  /** Day index into `TrackPlan.days`; -1 for items that do not belong to a day. */
  day: number;
  /** Heat level 1-4 for embers, 0 otherwise. */
  level: number;
  /** The year's busiest day (big storm ember, boosts). */
  storm: boolean;
};

export type MonthGate = {
  month: number;
  s: number;
  label: string;
  total: number;
};

export type PlanDay = {
  date: string;
  count: number;
  level: number;
  month: number;
  weekday: number;
  week: number;
  s: number;
};

export type TrackPlan = {
  seed: number;
  /** Track samples every SAMPLE_STEP metres: x, y, z, heading. */
  samples: Float32Array;
  sampleCount: number;
  /** Metres from s=0 to the last day slot. */
  daysLength: number;
  /** Total track length including the finale approach. */
  length: number;
  spacing: number;
  days: PlanDay[];
  weeks: number;
  /** Embers, rings and stones sorted by s. */
  items: TrackItem[];
  gates: MonthGate[];
  /** Ranges of s flown as calm clear-sky stretches. */
  clearSkies: { from: number; to: number }[];
  /** 0..1 intensity per month (month total / best month). */
  monthIntensity: number[];
  /** Day indices of the longest streak, inclusive. */
  longestStreak: { from: number; to: number } | null;
  /** Streak runs (>=3 active days) that pay a bonus when fully lit. */
  streaks: { from: number; to: number }[];
  busiestDay: number;
  total: number;
  activeDays: number;
  /** True when the year is so quiet the run leans on rings and Mote. */
  quiet: boolean;
};

export type QualityTier = "high" | "low";

export type GamePhase = "intro" | "run" | "finale" | "done";

export type GameEvent =
  | { type: "pickup"; level: number; storm: boolean }
  | { type: "combo"; multiplier: number }
  | { type: "miss" }
  | { type: "hit" }
  | { type: "ring" }
  | { type: "gate"; month: number }
  | { type: "boost" }
  | { type: "streak"; length: number }
  | { type: "finale" }
  | { type: "fanfare" };

export type MoteLine = { id: number; text: string };

export type HudState = {
  phase: GamePhase;
  paused: boolean;
  month: number;
  dateLabel: string;
  score: number;
  multiplier: number;
  /** 0..1 */
  flare: number;
  flareReady: boolean;
  boosting: boolean;
  autopilot: boolean;
  /** 0..1 through the year. */
  progress: number;
  /** Increments whenever `getDayStates()` changes. */
  daysVersion: number;
  gateToast: { id: number; month: number; label: string } | null;
  mote: MoteLine | null;
  countdown: number;
  clearSky: boolean;
};

/** Per-day state for the HUD strip: 0 ahead, 1 passed without an ember, 2 missed, 3 lit. */
export type DayState = 0 | 1 | 2 | 3;

/** Drives the engine's frames. Defaults to the renderer's animation loop. */
export type FrameSource = {
  start(callback: (timeMs: number) => void): void;
  stop(): void;
};

export type EngineOptions = {
  container: HTMLElement;
  plan: TrackPlan;
  palette: Palette;
  fonts: CanvasFonts;
  login: string;
  tier?: QualityTier;
  reducedMotion?: boolean;
  frameSource?: FrameSource;
  onHud?: (hud: HudState) => void;
  onEvent?: (event: GameEvent) => void;
  onFinish?: (result: RunResult) => void;
  onContextLost?: () => void;
};
