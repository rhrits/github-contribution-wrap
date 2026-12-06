import type { CanvasFonts } from "@/lib/fonts";
import type { Palette } from "@/engine/palettes";
import type { YearStats } from "@/lib/wrap/types";

export type Grade = "S" | "A" | "B" | "C";

export type RunResult = {
  score: number;
  /** Real contributions whose day-cubes were collected. */
  collected: number;
  /** Real contributions in the year (the run's available cubes). */
  available: number;
  /** collected / available × 100, rounded. */
  percent: number;
  grade: Grade;
  bestMultiplier: number;
  /** Days of the year's longest streak whose cubes were collected. */
  streakLit: number;
  caughtBusiestDay: boolean;
  bestMonth: { index: number; percent: number } | null;
  durationSec: number;
  skipped: boolean;
};

/** One entry of the open-source dataset: a repository, a person or an organisation. */
export type OssEntry = {
  kind: "repo" | "user" | "org";
  /** `owner/name` for repositories, the login otherwise. */
  name: string;
  /** Stars for repositories, followers for accounts. */
  count: number;
  lang: string;
  desc: string;
};

export type OssData = {
  repos: OssEntry[];
  accounts: OssEntry[];
};

export type DistrictSpec = {
  title: string;
  /** Hex colour that tints the district's buildings. */
  tint: string;
  /** One slot per building lot; null renders an unlabelled building. */
  entries: (OssEntry | null)[];
};

export type BuildingInfo = {
  id: number;
  entry: OssEntry;
  district: string;
};

export type PlanDay = {
  date: string;
  count: number;
  /** Heat level 1-4. */
  level: number;
  weekday: number;
  /** Top busiest days of the year: special pickups. */
  storm: boolean;
  busiest: boolean;
  inStreak: boolean;
};

export type MonthPlan = {
  index: number;
  label: string;
  /** Calendar days of the month that have elapsed. 0 means the month is not played. */
  dayCount: number;
  /** Active days only, in date order. */
  days: PlanDay[];
  total: number;
};

export type YearPlan = {
  year: number;
  months: MonthPlan[];
  /** Month indices that are played, in order. */
  order: number[];
  available: number;
  streakLength: number;
};

export type QualityTier = "high" | "low";

export type GamePhase = "roam" | "mission" | "done";

export type GameEvent =
  | { type: "pickup"; level: number; storm: boolean }
  | { type: "combo"; multiplier: number }
  | { type: "crash" }
  | { type: "gate" }
  | { type: "month"; perfect: boolean }
  | { type: "boost" }
  | { type: "fanfare" };

/** 0 not played yet, 1 current, 2 finished, 3 finished with every cube, 4 not part of this run. */
export type MonthState = 0 | 1 | 2 | 3 | 4;

export type HudState = {
  phase: GamePhase;
  paused: boolean;
  month: number;
  district: string;
  /** Seconds left in the month mission; null while driving to the gate. */
  timeLeft: number | null;
  monthCollected: number;
  monthTotal: number;
  score: number;
  multiplier: number;
  /** 0..1 of the combo window that is left. */
  combo: number;
  /** 0..1 */
  boost: number;
  boosting: boolean;
  /** km/h, rounded. */
  speed: number;
  monthStates: MonthState[];
  /** Position on the map, 0..1 on both axes, and heading in radians. */
  x: number;
  z: number;
  heading: number;
  targetX: number;
  targetZ: number;
  /** Metres to the current objective. */
  targetDistance: number;
  toast: { id: number; title: string; sub: string } | null;
  nearby: BuildingInfo | null;
  weather: string;
};

export type EngineOptions = {
  container: HTMLElement;
  year: YearStats;
  plan: YearPlan;
  districts: DistrictSpec[];
  palette: Palette;
  fonts: CanvasFonts;
  login: string;
  tier?: QualityTier;
  reducedMotion?: boolean;
  onHud?: (hud: HudState) => void;
  onEvent?: (event: GameEvent) => void;
  onFinish?: (result: RunResult) => void;
  onContextLost?: () => void;
};
