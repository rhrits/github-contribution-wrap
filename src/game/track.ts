import { hashString, mulberry32 } from "@/engine/rng";
import type { YearStats } from "@/lib/wrap/types";
import { MONTH_LABEL, monthOf, weekdayOf } from "@/lib/wrap/stats";
import type { MonthGate, PlanDay, TrackItem, TrackPlan } from "./types";

export const LANES = 7;
export const LANE_WIDTH = 1.7;
export const ROAD_HALF_WIDTH = 3 * LANE_WIDTH + 1.25;
export const SAMPLE_STEP = 2;
/** Metres of day slots. Fixed so every year takes the same ~90 s whatever its size. */
export const DAYS_LENGTH = 2150;
export const RUNWAY = 46;
export const FINALE_APPROACH = 120;

export function laneOffset(lane: number) {
  return (lane - (LANES - 1) / 2) * LANE_WIDTH;
}

const smooth = (p: number) => p * p * (3 - 2 * p);

/**
 * Lays the year out as a serpentine road: each day is a slot, its weekday picks one of seven
 * lanes, and every other week runs the lanes backwards so a busy week is a full zigzag sweep.
 * Curves and climbs come from weekly and monthly totals; everything is seeded by login + year.
 */
export function buildTrack(year: YearStats, login: string): TrackPlan {
  const seed = hashString(`${login.toLowerCase()}:${year.year}`);
  const rng = mulberry32(seed);
  const source = year.days.length ? year.days : [{ date: `${year.year}-01-01`, count: 0, level: 0 }];
  const dayCount = source.length;
  const spacing = DAYS_LENGTH / Math.max(dayCount, 1);
  const firstWeekday = weekdayOf(source[0].date);

  const days: PlanDay[] = source.map((day, index) => ({
    date: day.date,
    count: day.count,
    level: Math.max(0, Math.min(4, day.level)),
    month: monthOf(day.date),
    weekday: weekdayOf(day.date),
    week: Math.floor((index + firstWeekday) / 7),
    s: RUNWAY + index * spacing,
  }));
  const weeks = days[days.length - 1].week + 1;
  const daysLength = RUNWAY + (dayCount - 1) * spacing;
  const length = daysLength + FINALE_APPROACH;

  const total = days.reduce((sum, day) => sum + day.count, 0);
  const activeDays = days.filter((day) => day.count > 0).length;
  const quiet = activeDays < 30 || total < 60;

  // Month intensity drives elevation and speed.
  const monthTotals = Array.from({ length: 12 }, () => 0);
  for (const day of days) monthTotals[day.month] += day.count;
  const bestMonthTotal = Math.max(1, ...monthTotals);
  const monthIntensity = monthTotals.map((value) => value / bestMonthTotal);

  // Week headings: busy weeks bend harder; the sign is seeded but pulled back toward the start
  // direction so the road never folds over itself.
  const weekTotals = Array.from({ length: weeks }, () => 0);
  for (const day of days) weekTotals[day.week] += day.count;
  const nonZero = weekTotals.filter((value) => value > 0).sort((a, b) => a - b);
  const median = nonZero.length ? nonZero[Math.floor(nonZero.length / 2)] : 1;
  const headingAt: number[] = [0];
  let heading = 0;
  for (let week = 0; week < weeks; week += 1) {
    const magnitude = Math.max(Math.min(Math.abs(weekTotals[week] / median - 1) * 0.25, 0.35), 0.08 + rng() * 0.12);
    let sign = rng() < 0.5 ? -1 : 1;
    if (heading > 0.65) sign = -1;
    else if (heading < -0.65) sign = 1;
    heading += sign * magnitude;
    headingAt.push(heading);
  }

  const weekLength = 7 * spacing;
  const weekStart = RUNWAY - firstWeekday * spacing;
  const headingOf = (s: number) => {
    if (s <= Math.max(RUNWAY, weekStart)) return 0;
    const w = (s - weekStart) / weekLength;
    const index = Math.min(Math.floor(w), weeks);
    if (index >= weeks) return headingAt[weeks];
    return headingAt[index] + (headingAt[index + 1] - headingAt[index]) * smooth(w - index);
  };

  const monthCentres: { s: number; y: number }[] = [{ s: 0, y: 0 }];
  for (let month = 0; month < 12; month += 1) {
    const inMonth = days.filter((day) => day.month === month);
    if (!inMonth.length) continue;
    const s = (inMonth[0].s + inMonth[inMonth.length - 1].s) / 2;
    monthCentres.push({ s, y: monthIntensity[month] * 14 + (rng() - 0.5) * 3 });
  }
  monthCentres.push({ s: length, y: monthCentres[monthCentres.length - 1].y + 4 });
  const elevationOf = (s: number) => {
    let index = 0;
    while (index < monthCentres.length - 2 && monthCentres[index + 1].s < s) index += 1;
    const a = monthCentres[index];
    const b = monthCentres[index + 1];
    const p = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
    return a.y + (b.y - a.y) * smooth(p) + Math.sin(s * 0.021 + seed) * 1.2;
  };

  const sampleCount = Math.ceil(length / SAMPLE_STEP) + 2;
  const samples = new Float32Array(sampleCount * 4);
  let x = 0;
  let z = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const s = i * SAMPLE_STEP;
    const h = headingOf(s);
    samples[i * 4] = x;
    samples[i * 4 + 1] = elevationOf(s);
    samples[i * 4 + 2] = z;
    samples[i * 4 + 3] = h;
    x += Math.sin(h) * SAMPLE_STEP;
    z -= Math.cos(h) * SAMPLE_STEP;
  }

  // Items.
  const items: TrackItem[] = [];
  let busiestDay = -1;
  for (let i = 0; i < days.length; i += 1) if (days[i].count > 0 && (busiestDay < 0 || days[i].count > days[busiestDay].count)) busiestDay = i;

  const laneOf = (day: PlanDay) => (day.week % 2 === 0 ? day.weekday : LANES - 1 - day.weekday);

  // Zero-day runs: long ones become calm clear-sky flights with updraft rings.
  const clearSkies: { from: number; to: number }[] = [];
  const minClear = quiet ? 3 : 6;
  const inClear = new Uint8Array(days.length);
  for (let i = 0; i < days.length; ) {
    if (days[i].count > 0) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < days.length && days[j].count === 0) j += 1;
    if (j - i >= minClear) {
      clearSkies.push({ from: days[i].s - spacing * 0.5, to: days[j - 1].s + spacing * 0.5 });
      for (let k = i; k < j; k += 1) inClear[k] = 1;
    }
    i = j;
  }

  let lastStone = -10;
  for (let i = 0; i < days.length; i += 1) {
    const day = days[i];
    const lat = laneOffset(laneOf(day));
    if (day.count > 0) {
      items.push({ kind: "ember", s: day.s, lat, day: i, level: Math.max(1, day.level), storm: i === busiestDay });
    } else if (!inClear[i]) {
      const early = day.s < RUNWAY + 12 * spacing;
      if (!early && i - lastStone > 2 && rng() < (quiet ? 0.18 : 0.32)) {
        items.push({ kind: "stone", s: day.s, lat, day: i, level: 0, storm: false });
        lastStone = i;
      }
    }
  }
  // Rings weave through clear skies on a slow sine, roughly every 13 m whatever the spacing.
  for (const sky of clearSkies) {
    const span = sky.to - sky.from;
    const count = Math.max(2, Math.floor(span / 13));
    const phase = rng() * Math.PI * 2;
    for (let k = 0; k < count; k += 1) {
      const s = sky.from + ((k + 0.5) / count) * span;
      items.push({ kind: "ring", s, lat: Math.sin(phase + k * 0.55) * LANE_WIDTH * 2.2, day: -1, level: 0, storm: false });
    }
  }
  // A quiet year still gets a festive opening run of rings on the runway.
  if (quiet) {
    for (let k = 0; k < 3; k += 1) items.push({ kind: "ring", s: 14 + k * 9, lat: (k - 1) * LANE_WIDTH * 1.5, day: -1, level: 0, storm: false });
  }
  items.sort((a, b) => a.s - b.s);

  const gates: MonthGate[] = [];
  for (let month = 0; month < 12; month += 1) {
    const first = days.find((day) => day.month === month);
    if (!first) continue;
    const s = Math.max(10, first.s - spacing * 0.5 - 2);
    gates.push({ month, s, label: MONTH_LABEL[month].toUpperCase(), total: monthTotals[month] });
  }

  const streaks: { from: number; to: number }[] = [];
  let longestStreak: { from: number; to: number } | null = null;
  for (let i = 0; i < days.length; ) {
    if (days[i].count === 0) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < days.length && days[j].count > 0) j += 1;
    const run = { from: i, to: j - 1 };
    if (j - i >= 3) streaks.push(run);
    if (!longestStreak || j - i > longestStreak.to - longestStreak.from + 1) longestStreak = run;
    i = j;
  }

  return {
    seed,
    samples,
    sampleCount,
    daysLength,
    length,
    spacing,
    days,
    weeks,
    items,
    gates,
    clearSkies,
    monthIntensity,
    longestStreak,
    streaks,
    busiestDay,
    total,
    activeDays,
    quiet,
  };
}

export type TrackFrame = { x: number; y: number; z: number; heading: number; pitch: number };

/** Interpolated centre-line frame at distance `s`. Writes into `out` to avoid allocation. */
export function frameAt(plan: TrackPlan, s: number, out: TrackFrame): TrackFrame {
  if (s < 0) {
    // Straight lead-in behind the start so the camera never sees the road's first edge.
    const sm = plan.samples;
    out.heading = sm[3];
    out.x = sm[0] + Math.sin(sm[3]) * s;
    out.y = sm[1];
    out.z = sm[2] - Math.cos(sm[3]) * s;
    out.pitch = 0;
    return out;
  }
  const f = Math.max(0, Math.min(plan.sampleCount - 2.001, s / SAMPLE_STEP));
  const i = Math.floor(f);
  const t = f - i;
  const a = i * 4;
  const b = a + 4;
  const sm = plan.samples;
  out.x = sm[a] + (sm[b] - sm[a]) * t;
  out.y = sm[a + 1] + (sm[b + 1] - sm[a + 1]) * t;
  out.z = sm[a + 2] + (sm[b + 2] - sm[a + 2]) * t;
  out.heading = sm[a + 3] + (sm[b + 3] - sm[a + 3]) * t;
  out.pitch = Math.atan2(sm[b + 1] - sm[a + 1], SAMPLE_STEP);
  return out;
}

/** World position of a lateral offset at a track frame (right vector = (cos h, 0, sin h)). */
export function lateralPoint(frame: TrackFrame, lat: number, lift: number, out: { x: number; y: number; z: number }) {
  out.x = frame.x + Math.cos(frame.heading) * lat;
  out.y = frame.y + lift;
  out.z = frame.z + Math.sin(frame.heading) * lat;
  return out;
}
