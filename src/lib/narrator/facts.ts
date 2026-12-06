import type { NarratorFacts } from "./types";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-03-14" → "March 14"; anything else is returned trimmed. */
export function friendlyDay(value: string | null): string | null {
  if (!value) return null;
  const iso = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!iso) return value.trim() || null;
  return `${MONTHS[Number(iso[2]) - 1] ?? iso[2]} ${Number(iso[3])}`;
}

/** "3" / "2026-03" / "Mar" → "March"; unknown strings pass through. */
export function friendlyMonth(value: string | null): string | null {
  if (!value) return null;
  const text = value.trim();
  if (/^\d{1,2}$/.test(text)) return MONTHS[Number(text)] ?? null;
  const iso = text.match(/^\d{4}-(\d{2})/);
  if (iso) return MONTHS[Number(iso[1]) - 1] ?? null;
  const match = MONTHS.find((month) => month.toLowerCase().startsWith(text.toLowerCase().slice(0, 3)));
  return match ?? (text || null);
}

/** First name when it reads like one, otherwise the handle. Shouting names are calmed down. */
export function displayName(facts: Pick<NarratorFacts, "name" | "login">): string {
  const first = facts.name?.trim().split(/\s+/)[0] ?? "";
  if (!first || first.length > 20 || /[^\p{L}\p{M}'-]/u.test(first)) return `@${facts.login}`;
  if (first === first.toUpperCase() && first.length > 2) return first[0] + first.slice(1).toLowerCase();
  return first;
}

export function formatCount(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString("en-US");
}

export function plural(value: number, one: string, many = `${one}s`): string {
  return `${formatCount(value)} ${value === 1 ? one : many}`;
}
