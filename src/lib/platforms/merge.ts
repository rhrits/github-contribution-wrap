import { relevel } from "@/lib/wrap/stats";
import type { ContributionDay } from "@/lib/wrap/types";
import type { DayCount } from "./types";

export type DaySummary = {
  total: number;
  activeDays: number;
  best: ContributionDay | null;
  longestStreak: number;
};

function isoOf(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

/** Every calendar day of `year` up to `today` (inclusive), with counts from the sparse list and fresh 0-4 levels. */
export function fillYear(year: number, sparse: DayCount[], today: string): ContributionDay[] {
  const counts = new Map<string, number>();
  for (const day of sparse) counts.set(day.date, (counts.get(day.date) ?? 0) + day.count);
  const days: ContributionDay[] = [];
  const end = Date.UTC(year, 11, 31);
  for (let time = Date.UTC(year, 0, 1); time <= end; time += 86_400_000) {
    const date = isoOf(time);
    if (date > today) break;
    days.push({ date, count: counts.get(date) ?? 0, level: 0 });
  }
  return relevel(days);
}

/** Sums several sources day by day into one full year. */
export function mergeYear(year: number, sources: DayCount[][], today: string): ContributionDay[] {
  return fillYear(year, sources.flat(), today);
}

export function summarize(days: ContributionDay[]): DaySummary {
  let total = 0;
  let activeDays = 0;
  let best: ContributionDay | null = null;
  let longestStreak = 0;
  let run = 0;
  for (const day of days) {
    total += day.count;
    if (day.count > 0) {
      activeDays += 1;
      run += 1;
      if (run > longestStreak) longestStreak = run;
      if (!best || day.count > best.count) best = day;
    } else {
      run = 0;
    }
  }
  return { total, activeDays, best, longestStreak };
}

/** Totals per calendar month, Jan..Dec. */
export function monthTotals(days: ContributionDay[]): number[] {
  const months = Array.from({ length: 12 }, () => 0);
  for (const day of days) months[Number(day.date.slice(5, 7)) - 1] += day.count;
  return months;
}

/** For each week column, the month (0-11) whose label starts there, or null. */
export function monthColumns(weeks: (ContributionDay | null)[][]): (number | null)[] {
  let last = -1;
  return weeks.map((week) => {
    const first = week.find((day): day is ContributionDay => day !== null);
    if (!first) return null;
    const month = Number(first.date.slice(5, 7)) - 1;
    // A label only fits where the month still has a couple of columns ahead of it.
    if (month === last || Number(first.date.slice(8, 10)) > 14) return null;
    last = month;
    return month;
  });
}
