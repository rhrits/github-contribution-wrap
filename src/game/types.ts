import type { CanvasFonts } from "@/lib/fonts";
import type { Palette } from "@/engine/palettes";
import type { YearStats } from "@/lib/wrap/types";
import type { BuffId, LevelInfo, SaveStore } from "./economy";
import type { Loadout } from "./loadout";
import type { WorldData } from "./world-data";
import type { WorldMap } from "./world-map";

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

export type BuildingInfo = {
  id: string;
  /** Null for a newsstand or billboard. */
  entry: OssEntry | null;
  special: "news" | null;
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
  | { type: "fanfare" }
  | { type: "door" }
  | { type: "shoot" }
  | { type: "hit" }
  | { type: "kill" }
  | { type: "hurt" }
  | { type: "knockout" }
  | { type: "coin" }
  | { type: "levelup" }
  | { type: "job"; done: boolean }
  | { type: "thunder" };

/** 0 not played yet, 1 current, 2 finished, 3 finished with every cube, 4 not part of this run. */
export type MonthState = 0 | 1 | 2 | 3 | 4;

/** Things the player asked for with a key or button that the React layer has to act on. */
export type GameRequest =
  | { type: "menu" }
  | { type: "map" }
  | { type: "enter"; info: BuildingInfo }
  | { type: "profile"; login: string }
  | { type: "shop"; stall: StallInfo }
  | { type: "photo" };

/** What the sky is doing. "auto" follows the season of the month being played. */
export type WeatherMode = "auto" | "clear" | "rain" | "storm" | "snow" | "fog";
export const WEATHER_MODES: { id: WeatherMode; label: string }[] = [
  { id: "auto", label: "Season" },
  { id: "clear", label: "Clear" },
  { id: "rain", label: "Rain" },
  { id: "storm", label: "Storm" },
  { id: "snow", label: "Snow" },
  { id: "fog", label: "Fog" },
];

/** "auto" is day for light palettes and night for dark ones (how the game looked before the switch). */
export type DayTime = "auto" | "day" | "sunset" | "night";
export const DAY_TIMES: { id: DayTime; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "day", label: "Day" },
  { id: "sunset", label: "Sunset" },
  { id: "night", label: "Night" },
];

/** chai and snacks sell food, gear sells upgrades, jobs is the pull-request desk. */
export type StallKind = "chai" | "snacks" | "gear" | "jobs";

export type StallInfo = { id: string; kind: StallKind; name: string };

/** A pull-request delivery in progress. */
export type JobHud = {
  /** e.g. "PR #482 · vercel/next.js" */
  title: string;
  sub: string;
  reward: number;
  /** Metres to the drop-off, and seconds left. */
  distance: number;
  timeLeft: number;
};

export type Talk = {
  /** Changes when a different passer-by is speaking. */
  id: number;
  line: string;
  /** A dataset login when this passer-by stands in for a real account. */
  login: string | null;
};

export type HudState = {
  phase: GamePhase;
  paused: boolean;
  /** True while the garage is open: the world is drawn but nothing moves. */
  showroom: boolean;
  onFoot: boolean;
  /** On foot and close enough to the car to get back in. */
  nearCar: boolean;
  month: number;
  /** Region under the player. */
  district: string;
  island: string;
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
  /** World position in metres and heading in radians. */
  x: number;
  z: number;
  heading: number;
  targetX: number;
  targetZ: number;
  /** Metres to the current objective. */
  targetDistance: number;
  toast: { id: number; title: string; sub: string } | null;
  nearby: BuildingInfo | null;
  talk: Talk | null;
  /** Title of a nearby region whose data is still downloading. */
  loading: string | null;
  /** Label of the weather that is showing, e.g. "Monsoon" or "Storm". */
  weather: string;
  weatherMode: WeatherMode;
  dayTime: DayTime;
  coins: number;
  level: LevelInfo;
  /** 0..1 */
  health: number;
  /** 0..1 zapper charge; a shot needs 0.2. */
  charge: number;
  /** Bugs within sight of the player. */
  bugs: number;
  /** 0..3: rises when the player knocks bystanders over, and brings linter drones. */
  heat: number;
  buffs: { id: BuffId; left: number }[];
  /** A stall within reach (on foot or parked beside it). */
  stall: StallInfo | null;
  job: JobHud | null;
};

export type EngineOptions = {
  container: HTMLElement;
  year: YearStats;
  plan: YearPlan;
  world: WorldMap;
  data: WorldData;
  loadout: Loadout;
  save: SaveStore;
  palette: Palette;
  fonts: CanvasFonts;
  login: string;
  tier?: QualityTier;
  reducedMotion?: boolean;
  /** Start with the garage open instead of driving. */
  showroom?: boolean;
  onHud?: (hud: HudState) => void;
  onEvent?: (event: GameEvent) => void;
  onRequest?: (request: GameRequest) => void;
  onFinish?: (result: RunResult) => void;
  onContextLost?: () => void;
};
