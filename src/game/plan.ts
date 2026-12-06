import { MONTH_LABEL, weekdayOf } from "@/lib/wrap/stats";
import type { YearStats } from "@/lib/wrap/types";
import type { MonthPlan, YearPlan } from "./types";

const STORM_DAYS = 5;

/** Turns a year of contributions into twelve month missions. */
export function buildPlan(year: YearStats): YearPlan {
  const ranked = year.days
    .filter((day) => day.count > 0)
    .sort((a, b) => b.count - a.count || a.date.localeCompare(b.date))
    .slice(0, STORM_DAYS);
  const storm = new Set(ranked.map((day) => day.date));
  const busiest = year.busiestDay?.date ?? ranked[0]?.date ?? null;
  const streak = year.longestStreak;

  const months: MonthPlan[] = Array.from({ length: 12 }, (_, index) => {
    const source = year.months.find((month) => month.index === index);
    const all = source?.days ?? [];
    const days = all
      .filter((day) => day.count > 0)
      .map((day) => ({
        date: day.date,
        count: day.count,
        level: Math.max(1, Math.min(4, day.level)),
        weekday: weekdayOf(day.date),
        storm: storm.has(day.date),
        busiest: day.date === busiest,
        inStreak: streak.start !== null && streak.end !== null && day.date >= streak.start && day.date <= streak.end,
      }));
    return {
      index,
      label: MONTH_LABEL[index],
      dayCount: all.length,
      days,
      total: days.reduce((sum, day) => sum + day.count, 0),
    };
  });

  let order = months.filter((month) => month.dayCount > 0).map((month) => month.index);
  if (!order.length) order = [0];

  return {
    year: year.year,
    months,
    order,
    available: months.reduce((sum, month) => sum + month.total, 0),
    streakLength: streak.length,
  };
}
