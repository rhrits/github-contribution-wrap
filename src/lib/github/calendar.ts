import type { ContributionDay, ContributionYear } from "@/lib/wrap/types";

const DAY_MS = 86_400_000;

export function daysInYear(year: number): number {
  return (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_MS;
}

export function clampLevel(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.min(4, Math.max(0, Math.round(level)));
}

/**
 * Returns every day of `year` in date order, taking values from `source` and filling gaps with zero.
 * Callers decide beforehand whether the source covered enough of the year to be trusted.
 */
export function completeYear(year: number, source: Iterable<ContributionDay>): ContributionDay[] {
  const byDate = new Map<string, ContributionDay>();
  for (const day of source) if (day.date.startsWith(`${year}-`)) byDate.set(day.date, day);
  const days: ContributionDay[] = [];
  const start = Date.UTC(year, 0, 1);
  for (let index = 0; index < daysInYear(year); index += 1) {
    const date = new Date(start + index * DAY_MS).toISOString().slice(0, 10);
    const found = byDate.get(date);
    days.push(found
      ? { date, count: Math.max(0, Math.round(found.count)), level: clampLevel(found.level) }
      : { date, count: 0, level: 0 });
  }
  return days;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
}

function collapse(text: string): string {
  return decodeEntities(text.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i"));
  return match ? match[1] : null;
}

function countFromTip(text: string): number | null {
  const cleaned = collapse(text);
  if (/^no contributions/i.test(cleaned)) return 0;
  const match = cleaned.match(/^([\d,]+)\s+contributions?\b/i);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

export type ParsedCalendar = {
  days: ContributionDay[];
  /** Total from the "N contributions in YYYY" heading, null if absent. */
  headingTotal: number | null;
  /** Cells whose tooltip could not be matched or read. */
  unreadCells: number;
};

/**
 * Parses github.com/users/{login}/contributions. Cells and their `<tool-tip for="…">` are joined by id
 * because GitHub renders the tooltips after the table, not next to each cell.
 */
export function parseContributionHtml(html: string): ParsedCalendar {
  const tips = new Map<string, number>();
  for (const match of html.matchAll(/<tool-tip\b([^>]*)>([\s\S]*?)<\/tool-tip>/gi)) {
    const target = attribute(match[1], "for");
    const count = countFromTip(match[2]);
    if (target && count !== null) tips.set(target, count);
  }

  const days: ContributionDay[] = [];
  let unreadCells = 0;
  for (const match of html.matchAll(/<td\b[^>]*\bdata-date="\d{4}-\d{2}-\d{2}"[^>]*>/gi)) {
    const tag = match[0];
    const date = attribute(tag, "data-date");
    if (!date) continue;
    const level = clampLevel(Number(attribute(tag, "data-level") ?? 0));
    const id = attribute(tag, "id");
    const count = id ? tips.get(id) : undefined;
    if (count === undefined) unreadCells += 1;
    days.push({ date, level, count: count ?? (level > 0 ? level : 0) });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  const heading = html.match(/id="js-contribution-activity-description"[^>]*>([\s\S]*?)<\/h2>/i);
  let headingTotal: number | null = null;
  if (heading) {
    const number = collapse(heading[1]).match(/^([\d,]+)\s+contributions?/i);
    if (number) headingTotal = Number(number[1].replace(/,/g, ""));
  }
  return { days, headingTotal, unreadCells };
}

type JogruberPayload = {
  total?: Record<string, number>;
  contributions?: { date: string; count: number; level: number }[];
};

/** Splits the github-contributions-api.jogruber.de v4 `?y=all` payload into years. */
export function parseJogruber(payload: unknown): ContributionYear[] {
  const data = (payload ?? {}) as JogruberPayload;
  const byYear = new Map<number, ContributionDay[]>();
  for (const day of data.contributions ?? []) {
    if (typeof day?.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) continue;
    const year = Number(day.date.slice(0, 4));
    const list = byYear.get(year) ?? [];
    list.push({ date: day.date, count: Number(day.count) || 0, level: Number(day.level) || 0 });
    byYear.set(year, list);
  }
  return [...byYear.entries()].map(([year, list]) => {
    const days = completeYear(year, list);
    const summed = days.reduce((sum, day) => sum + day.count, 0);
    const reported = Number(data.total?.[String(year)]);
    return { year, days, total: Number.isFinite(reported) && reported >= summed ? reported : summed };
  });
}
