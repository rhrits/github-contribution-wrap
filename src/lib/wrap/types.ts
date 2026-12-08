/**
 * Shared data contracts for the wrap.
 * Server (`/api/github/contributions`) returns a `WrapPayload`; everything else
 * (story, cards, video, game, music) consumes `YearStats` / `AllTimeStats`
 * computed on the client by `@/lib/wrap/stats`.
 */

export type ContributionDay = {
  /** ISO date, YYYY-MM-DD (UTC calendar day as GitHub reports it). */
  date: string;
  count: number;
  /** GitHub intensity bucket 0-4. */
  level: number;
};

export type ContributionYear = {
  year: number;
  total: number;
  days: ContributionDay[];
};

export type GithubUserCard = {
  login: string;
  name: string | null;
  avatarUrl: string;
  bio: string | null;
  htmlUrl: string;
  createdAt: string | null;
  followers: number;
  following: number;
  publicRepos: number;
  location: string | null;
  company: string | null;
  blog: string | null;
};

export type PublicRepo = {
  name: string;
  description: string | null;
  htmlUrl: string;
  stars: number;
  forks: number;
  language: string | null;
  topics: string[];
  createdAt: string | null;
  updatedAt: string;
};

export type LanguageShare = {
  name: string;
  /** 0..1, shares of the returned list sum to 1. */
  share: number;
  /** Hex color for the language. */
  color: string;
};

/**
 * Private numbers GitHub reports to a signed-in account about itself. Counts only: no repository
 * names, no code. Present solely on a wrap its owner loaded with private activity switched on.
 */
export type PrivateActivity = {
  /** Private repositories the account owns; null when GitHub did not report it. */
  privateRepos: number | null;
  /** Year → contributions GitHub counts in that year's calendar but keeps private. */
  restrictedByYear: Record<string, number>;
};

export type WrapPayload = {
  user: GithubUserCard;
  /** Newest year first. */
  years: ContributionYear[];
  repos: PublicRepo[];
  languages: LanguageShare[];
  totalStars: number;
  fetchedAt: string;
  /** Set when `years` include the owner's private contributions. */
  privateActivity?: PrivateActivity;
};

export type MonthStat = {
  /** 0-11 */
  index: number;
  /** "Jan" */
  short: string;
  /** "January" */
  label: string;
  total: number;
  activeDays: number;
  /** Days of that month, in order. */
  days: ContributionDay[];
  /** Highest single-day count in the month. */
  peak: number;
};

export type WeekdayStat = {
  /** 0 = Sunday … 6 = Saturday */
  index: number;
  short: string;
  label: string;
  total: number;
  /** Mean contributions on this weekday. */
  average: number;
  activeDays: number;
};

export type StreakStat = {
  length: number;
  start: string | null;
  end: string | null;
};

export type Persona = {
  id: string;
  name: string;
  line: string;
  /** Mascot id from the engine cast that represents the persona. */
  mascot: string;
};

export type PowerTier = {
  id: string;
  name: string;
  /** 1-based rank on the ladder, higher is stronger. */
  rank: number;
  /** Total tiers on the ladder. */
  of: number;
  line: string;
  /** 0..1 progress toward the next tier (1 on the top tier). */
  progress: number;
};

export type StickerUnlock = {
  id: string;
  label: string;
  /** Why it was unlocked, short. */
  reason: string;
};

export type YearStats = {
  year: number;
  /** True when the year is the current calendar year (still in progress). */
  inProgress: boolean;
  total: number;
  /** Days up to today only (future days removed). */
  days: ContributionDay[];
  /** Sunday-first week columns, null padding at both ends. */
  weeks: (ContributionDay | null)[][];
  activeDays: number;
  elapsedDays: number;
  /** 0..1 share of elapsed days with at least one contribution. */
  activeShare: number;
  averagePerActiveDay: number;
  months: MonthStat[];
  bestMonth: MonthStat | null;
  quietMonth: MonthStat | null;
  weekdays: WeekdayStat[];
  bestWeekday: WeekdayStat | null;
  /** [month 0-11][weekday 0-6] totals — the "day-wise" heatmap. */
  weekdayByMonth: number[][];
  /** 0..1 share of contributions made on Saturday/Sunday. */
  weekendShare: number;
  longestStreak: StreakStat;
  currentStreak: StreakStat;
  /** Longest run of days with zero contributions. */
  longestGap: StreakStat;
  busiestDay: ContributionDay | null;
  /** Totals per quarter, Q1..Q4. */
  quarters: number[];
  /** Total of the previous calendar year, if we have it. */
  previousTotal: number | null;
  /** (total - previousTotal) / previousTotal, null when not comparable. */
  growth: number | null;
  /** Share of the year's total made in the single best month, 0..1. */
  monthConcentration: number;
  /** Coefficient of variation of weekly totals — high means bursty. */
  burstiness: number;
  persona: Persona;
  power: PowerTier;
  stickers: StickerUnlock[];
};

export type AllTimeStats = {
  total: number;
  yearsActive: number;
  firstYear: number | null;
  firstContribution: string | null;
  bestYear: { year: number; total: number } | null;
  /** Oldest year first. */
  perYear: { year: number; total: number; activeDays: number }[];
  activeDays: number;
  longestStreak: StreakStat;
  busiestDay: ContributionDay | null;
  weekdays: WeekdayStat[];
  bestWeekday: WeekdayStat | null;
  /** Calendar-month totals summed over all years, Jan..Dec. */
  months: { index: number; short: string; label: string; total: number }[];
  accountAgeYears: number | null;
};

export type WrapData = {
  payload: WrapPayload;
  /** Stats for every available year, newest first. */
  years: YearStats[];
  allTime: AllTimeStats;
};
