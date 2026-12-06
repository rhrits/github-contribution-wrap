import type {
  AllTimeStats,
  ContributionDay,
  MonthStat,
  StreakStat,
  WeekdayStat,
  WrapData,
  WrapPayload,
  YearStats,
} from "./types";
import { assignPersona, powerTier, unlockStickers } from "./narrative";

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_LABEL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const WEEKDAY_LABEL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** YearStats before the narrative layer (persona, power tier, stickers) is attached. */
export type YearCore = Omit<YearStats, "persona" | "power" | "stickers">;

export function todayIso(now: Date = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function weekdayOf(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function monthOf(date: string) {
  return Number(date.slice(5, 7)) - 1;
}

export function formatDay(date: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

export function weeksFromDays(days: ContributionDay[]) {
  if (!days.length) return [] as (ContributionDay | null)[][];
  const padded: (ContributionDay | null)[] = Array.from({ length: weekdayOf(days[0].date) }, () => null);
  padded.push(...days);
  while (padded.length % 7 !== 0) padded.push(null);
  const weeks: (ContributionDay | null)[][] = [];
  for (let index = 0; index < padded.length; index += 7) weeks.push(padded.slice(index, index + 7));
  return weeks;
}

function emptyStreak(): StreakStat {
  return { length: 0, start: null, end: null };
}

/** Longest run of days matching `predicate` in a date-sorted list. */
function longestRun(days: ContributionDay[], predicate: (day: ContributionDay) => boolean): StreakStat {
  let best = emptyStreak();
  let runStart = -1;
  for (let index = 0; index <= days.length; index += 1) {
    const hit = index < days.length && predicate(days[index]);
    if (hit && runStart === -1) runStart = index;
    if (!hit && runStart !== -1) {
      const length = index - runStart;
      if (length > best.length) best = { length, start: days[runStart].date, end: days[index - 1].date };
      runStart = -1;
    }
  }
  return best;
}

/** Streak that is still alive at the end of the list (today may still be empty). */
function trailingStreak(days: ContributionDay[]): StreakStat {
  let end = days.length - 1;
  if (end >= 0 && days[end].count === 0) end -= 1;
  let start = end;
  while (start >= 0 && days[start].count > 0) start -= 1;
  const length = end - start;
  if (length <= 0) return emptyStreak();
  return { length, start: days[start + 1].date, end: days[end].date };
}

function weekdayStats(days: ContributionDay[]): WeekdayStat[] {
  const stats = WEEKDAY_SHORT.map((short, index) => ({
    index,
    short,
    label: WEEKDAY_LABEL[index],
    total: 0,
    average: 0,
    activeDays: 0,
    seen: 0,
  }));
  for (const day of days) {
    const slot = stats[weekdayOf(day.date)];
    slot.total += day.count;
    slot.seen += 1;
    if (day.count > 0) slot.activeDays += 1;
  }
  return stats.map(({ seen, ...rest }) => ({ ...rest, average: seen ? rest.total / seen : 0 }));
}

function pickBest<T extends { total: number }>(items: T[]): T | null {
  let best: T | null = null;
  for (const item of items) if (item.total > 0 && (!best || item.total > best.total)) best = item;
  return best;
}

function busiestOf(days: ContributionDay[]) {
  let best: ContributionDay | null = null;
  for (const day of days) if (day.count > 0 && (!best || day.count > best.count)) best = day;
  return best;
}

/**
 * GitHub's own 0-4 buckets are quartiles of the busiest day, so one huge day flattens everything
 * else into level 1. Re-bucket by where each day sits among the year's active days instead
 * (bottom 35% → 1, next 30% → 2, next 22% → 3, top 13% → 4) so the heatmap shows real texture.
 */
export function relevel(days: ContributionDay[]): ContributionDay[] {
  const active = days.filter((day) => day.count > 0).map((day) => day.count).sort((a, b) => a - b);
  if (!active.length) return days.map((day) => (day.level === 0 ? day : { ...day, level: 0 }));
  const at = (q: number) => active[Math.min(active.length - 1, Math.floor(q * active.length))];
  const cuts = [at(0.35), at(0.65), at(0.87)];
  return days.map((day) => {
    let level = 0;
    if (day.count > 0) {
      level = 1;
      for (const cut of cuts) if (day.count > cut) level += 1;
      // A year where almost every active day has the same count still deserves a peak.
      if (day.count === active[active.length - 1] && active[active.length - 1] > active[0]) level = 4;
    }
    return level === day.level ? day : { ...day, level };
  });
}

function sortDays(days: ContributionDay[]) {
  return [...days].sort((a, b) => a.date.localeCompare(b.date));
}

export function computeYearCore(
  year: number,
  rawDays: ContributionDay[],
  reportedTotal: number,
  previousTotal: number | null,
  now: Date = new Date(),
): YearCore {
  const today = todayIso(now);
  const inProgress = year === now.getUTCFullYear();
  const days = relevel(sortDays(rawDays).filter((day) => day.date.startsWith(String(year)) && day.date <= today));
  const summed = days.reduce((sum, day) => sum + day.count, 0);
  // GitHub's heading total can include private contributions that are also in the cells; prefer the
  // cell sum when cells carry counts so every chart adds up to the headline number.
  const total = summed > 0 ? summed : reportedTotal;
  const activeDays = days.filter((day) => day.count > 0).length;

  const months: MonthStat[] = MONTH_SHORT.map((short, index) => ({
    index,
    short,
    label: MONTH_LABEL[index],
    total: 0,
    activeDays: 0,
    days: [],
    peak: 0,
  }));
  const weekdayByMonth = MONTH_SHORT.map(() => [0, 0, 0, 0, 0, 0, 0]);
  const quarters = [0, 0, 0, 0];
  let weekend = 0;
  for (const day of days) {
    const month = months[monthOf(day.date)];
    const weekday = weekdayOf(day.date);
    month.total += day.count;
    month.days.push(day);
    if (day.count > 0) month.activeDays += 1;
    if (day.count > month.peak) month.peak = day.count;
    weekdayByMonth[month.index][weekday] += day.count;
    quarters[Math.floor(month.index / 3)] += day.count;
    if (weekday === 0 || weekday === 6) weekend += day.count;
  }

  const elapsedMonths = months.filter((month) => month.days.length > 0);
  const bestMonth = pickBest(months);
  let quietMonth: MonthStat | null = null;
  for (const month of elapsedMonths) if (!quietMonth || month.total < quietMonth.total) quietMonth = month;

  const weekdays = weekdayStats(days);
  const weeks = weeksFromDays(days);
  const weeklyTotals = weeks.map((week) => week.reduce((sum, day) => sum + (day?.count ?? 0), 0));
  const weeklyMean = weeklyTotals.length ? weeklyTotals.reduce((a, b) => a + b, 0) / weeklyTotals.length : 0;
  const weeklyVariance = weeklyTotals.length
    ? weeklyTotals.reduce((sum, value) => sum + (value - weeklyMean) ** 2, 0) / weeklyTotals.length
    : 0;

  return {
    year,
    inProgress,
    total,
    days,
    weeks,
    activeDays,
    elapsedDays: days.length,
    activeShare: days.length ? activeDays / days.length : 0,
    averagePerActiveDay: activeDays ? total / activeDays : 0,
    months,
    bestMonth,
    quietMonth,
    weekdays,
    bestWeekday: pickBest(weekdays),
    weekdayByMonth,
    weekendShare: summed ? weekend / summed : 0,
    longestStreak: longestRun(days, (day) => day.count > 0),
    currentStreak: inProgress ? trailingStreak(days) : emptyStreak(),
    longestGap: longestRun(days, (day) => day.count === 0),
    busiestDay: busiestOf(days),
    quarters,
    previousTotal,
    growth: previousTotal && previousTotal > 0 ? (total - previousTotal) / previousTotal : null,
    monthConcentration: total && bestMonth ? bestMonth.total / total : 0,
    burstiness: weeklyMean ? Math.sqrt(weeklyVariance) / weeklyMean : 0,
  };
}

export function computeAllTime(payload: WrapPayload, years: YearStats[], now: Date = new Date()): AllTimeStats {
  const oldestFirst = [...years].sort((a, b) => a.year - b.year);
  const allDays = oldestFirst.flatMap((year) => year.days);
  const withActivity = oldestFirst.filter((year) => year.total > 0);
  const firstDay = allDays.find((day) => day.count > 0) ?? null;
  const months = MONTH_SHORT.map((short, index) => ({
    index,
    short,
    label: MONTH_LABEL[index],
    total: oldestFirst.reduce((sum, year) => sum + year.months[index].total, 0),
  }));
  const weekdays = weekdayStats(allDays);
  let bestYear: { year: number; total: number } | null = null;
  for (const year of oldestFirst) if (year.total > 0 && (!bestYear || year.total > bestYear.total)) bestYear = { year: year.year, total: year.total };
  const created = payload.user.createdAt ? new Date(payload.user.createdAt) : null;

  return {
    total: oldestFirst.reduce((sum, year) => sum + year.total, 0),
    yearsActive: withActivity.length,
    firstYear: withActivity[0]?.year ?? null,
    firstContribution: firstDay?.date ?? null,
    bestYear,
    perYear: oldestFirst.map((year) => ({ year: year.year, total: year.total, activeDays: year.activeDays })),
    activeDays: allDays.filter((day) => day.count > 0).length,
    longestStreak: longestRun(allDays, (day) => day.count > 0),
    busiestDay: busiestOf(allDays),
    weekdays,
    bestWeekday: pickBest(weekdays),
    months,
    accountAgeYears: created ? (now.getTime() - created.getTime()) / (365.25 * 86_400_000) : null,
  };
}

/** Turn the server payload into everything the story, cards, video, game and music need. */
export function buildWrapData(payload: WrapPayload, now: Date = new Date()): WrapData {
  const totals = new Map(payload.years.map((year) => [year.year, year.total]));
  const years: YearStats[] = [...payload.years]
    .sort((a, b) => b.year - a.year)
    .map((entry) => {
      const core = computeYearCore(entry.year, entry.days, entry.total, totals.get(entry.year - 1) ?? null, now);
      return {
        ...core,
        persona: assignPersona(core),
        power: powerTier(core),
        stickers: unlockStickers(core, payload),
      };
    });
  return { payload, years, allTime: computeAllTime(payload, years, now) };
}

export function compactNumber(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return value.toLocaleString("en-US");
}
