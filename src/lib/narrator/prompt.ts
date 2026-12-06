import { displayName, formatCount, friendlyDay, friendlyMonth } from "./facts";
import type { NarratorFacts } from "./types";

export const SYSTEM_PROMPT = [
  "You are the warm, deadpan weather presenter for Commit Isle, an island where a developer's GitHub contributions are the weather:",
  "quiet days are clear skies, busy days are rain and storms, long streaks are heatwaves, the busiest day is the big storm.",
  "Write a playful roast of the developer's year as a 2-3 sentence weather forecast.",
  "Be funny and kind. Never insult anyone and never call a quiet year lazy; rest days are good weather.",
  "Use only the facts given. Do not invent numbers, dates, projects or events.",
  "Plain text only: no emoji, no hashtags, no lists, no quotes around the answer, under 60 words.",
].join(" ");

export function factsPrompt(facts: NarratorFacts): string {
  const lines = [
    `Developer: ${displayName(facts)} (GitHub @${facts.login})`,
    `Year: ${facts.year}`,
    `Total contributions: ${formatCount(facts.total)}`,
    `Days with at least one contribution: ${formatCount(facts.activeDays)}`,
    `Longest streak: ${formatCount(facts.streak)} days`,
  ];
  const day = friendlyDay(facts.busiestDay);
  if (day && facts.busiestCount > 0) lines.push(`Busiest day: ${day} with ${formatCount(facts.busiestCount)} contributions`);
  const month = friendlyMonth(facts.bestMonth);
  if (month) lines.push(`Busiest month: ${month}`);
  if (facts.bestWeekday) lines.push(`Busiest weekday: ${facts.bestWeekday}`);
  if (facts.topLanguage) lines.push(`Main language: ${facts.topLanguage}`);
  lines.push(`Climate type: ${facts.persona} (${facts.personaLine})`);
  lines.push(`Wind scale rank: ${facts.tier}`);
  return `${lines.join("\n")}\n\nWrite the forecast now.`;
}

const UNKIND = /\b(lazy|laziness|pathetic|loser|useless|worthless|stupid|idiot|dumb|failure|failed|shame|embarrass\w*|disappoint\w*|slacker|unemploy\w*|garbage|trash)\b/i;
const MARKUP = /(https?:|www\.|<\/?[a-z]|```|#\w|\p{Extended_Pictographic})/iu;

function allowedNumbers(facts: NarratorFacts): Set<string> {
  const allowed = new Set<string>();
  for (let n = 0; n <= 10; n += 1) allowed.add(String(n));
  const values = [
    facts.year, facts.year - 1, facts.year + 1, facts.total, facts.streak, facts.activeDays, facts.busiestCount,
    friendlyDay(facts.busiestDay), facts.busiestDay, facts.bestMonth, facts.topLanguage, facts.persona, facts.personaLine, facts.tier, facts.login, facts.name,
  ];
  for (const value of values) {
    if (value === null || value === undefined) continue;
    for (const match of String(value).replace(/,/g, "").matchAll(/\d+(?:\.\d+)?/g)) allowed.add(String(Number(match[0])));
  }
  return allowed;
}

/**
 * Cleans model output and returns it only if it is safe to show: right length, no markup,
 * no unkind words, and no number that is not in the facts. Returns null otherwise.
 */
export function acceptModelText(raw: string, facts: NarratorFacts): string | null {
  let text = raw
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, " ")
    .replace(/^\s*(forecast|answer|roast)\s*:\s*/i, "")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  text = text.replace(/^["“']([\s\S]*)["”']$/, "$1").trim();
  if (text.length < 40 || text.length > 420) return null;
  if (MARKUP.test(text) || UNKIND.test(text)) return null;
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > 4) return null;
  if (!/[.!?]["”']?$/.test(text)) return null;
  const allowed = allowedNumbers(facts);
  for (const match of text.replace(/(\d),(\d{3})/g, "$1$2").matchAll(/\d+(?:\.\d+)?/g)) {
    if (!allowed.has(String(Number(match[0])))) return null;
  }
  return text;
}
