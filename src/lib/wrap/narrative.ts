import type { Persona, PowerTier, StickerUnlock, WrapPayload } from "./types";
import type { YearCore } from "./stats";

/**
 * The Commit Almanac: a developer's year read as weather.
 * Level 0 = clear sky, 1 = drizzle, 2 = rain, 3 = storm, 4 = thunderstorm.
 * Everything here is computed from the public calendar only.
 */

export const WEATHER_WORDS = ["Clear", "Drizzle", "Rain", "Storm", "Thunder"] as const;

export type MascotId = "pip" | "ember" | "sprout" | "mote";

type PersonaRule = Persona & { mascot: MascotId; test: (m: Metrics) => boolean };

type Metrics = {
  total: number;
  activeDays: number;
  weekendShare: number;
  streak: number;
  topTenShare: number;
  monthShare: number;
  activeWeekShare: number;
  secondHalfShare: number;
  growth: number | null;
  previousTotal: number | null;
  perActiveDay: number;
};

function metricsOf(core: YearCore): Metrics {
  const counts = core.days.map((day) => day.count).sort((a, b) => b - a);
  const topTen = counts.slice(0, 10).reduce((sum, value) => sum + value, 0);
  const weeksWithActivity = core.weeks.filter((week) => week.some((day) => day && day.count > 0)).length;
  const secondHalf = core.months.slice(6).reduce((sum, month) => sum + month.total, 0);
  return {
    total: core.total,
    activeDays: core.activeDays,
    weekendShare: core.weekendShare,
    streak: core.longestStreak.length,
    topTenShare: core.total ? topTen / core.total : 0,
    monthShare: core.monthConcentration,
    activeWeekShare: core.weeks.length ? weeksWithActivity / core.weeks.length : 0,
    secondHalfShare: core.total ? secondHalf / core.total : 0,
    growth: core.growth,
    previousTotal: core.previousTotal,
    perActiveDay: core.averagePerActiveDay,
  };
}

/** Checked in order; the first match wins. */
const PERSONAS: PersonaRule[] = [
  { id: "clear-skies", name: "Clear Skies", line: "Peaceful forecast. A rare, enviable climate.", mascot: "mote", test: (m) => m.total < 50 },
  { id: "heatwave", name: "Heatwave", line: "The squares never went grey. Hydrate.", mascot: "ember", test: (m) => m.streak >= 100 },
  {
    id: "cold-front-returns",
    name: "Cold Front Returns",
    line: "Comeback season. The sequel was better.",
    mascot: "sprout",
    test: (m) => m.previousTotal !== null && m.previousTotal < 50 && m.total >= Math.max(150, m.previousTotal * 3),
  },
  { id: "monsoon", name: "Monsoon", line: "Dry for months, then biblical.", mascot: "mote", test: (m) => m.monthShare >= 0.35 },
  { id: "flash-flood", name: "Flash Flood", line: "Ten days did half the work.", mascot: "pip", test: (m) => m.topTenShare >= 0.5 },
  { id: "weekend-front", name: "Weekend Front", line: "Weekdays: human. Weekends: shipping.", mascot: "pip", test: (m) => m.weekendShare >= 0.4 },
  {
    id: "office-hours-jet-stream",
    name: "Office-Hours Jet Stream",
    line: "Boundaries so healthy they should be a library.",
    mascot: "sprout",
    test: (m) => m.weekendShare <= 0.05 && m.activeDays >= 100,
  },
  { id: "spring-thaw", name: "Spring Thaw", line: "Slow start, hot finish.", mascot: "sprout", test: (m) => m.secondHalfShare >= 0.7 },
  { id: "early-bloom", name: "Early Bloom", line: "Peaked by June. Unbothered since.", mascot: "sprout", test: (m) => m.secondHalfShare <= 0.3 },
  {
    id: "rising-pressure",
    name: "Rising Pressure",
    line: "Doubled up. The barometer is nervous.",
    mascot: "ember",
    test: (m) => m.growth !== null && m.growth >= 1 && m.total >= 100,
  },
  { id: "steady-drizzle", name: "Steady Drizzle", line: "Small commits, often. Textbook.", mascot: "mote", test: (m) => m.activeDays >= 150 && m.perActiveDay <= 2 },
  { id: "trade-winds", name: "Trade Winds", line: "More reliable than the actual forecast.", mascot: "pip", test: (m) => m.activeWeekShare >= 0.85 },
];

const FALLBACK_PERSONA: Persona = {
  id: "four-seasons",
  name: "Four Seasons",
  line: "Balanced, like a well-formatted diff.",
  mascot: "pip",
};

export function assignPersona(core: YearCore): Persona {
  const metrics = metricsOf(core);
  const match = PERSONAS.find((persona) => persona.test(metrics));
  if (!match) return FALLBACK_PERSONA;
  return { id: match.id, name: match.name, line: match.line, mascot: match.mascot };
}

export const POWER_LADDER = [
  { id: "still-air", name: "Still Air", min: 0, line: "A lovely day for a walk." },
  { id: "light-breeze", name: "Light Breeze", min: 50, line: "Enough to move the leaves." },
  { id: "fresh-breeze", name: "Fresh Breeze", min: 200, line: "Flags are flying." },
  { id: "gale", name: "Gale", min: 500, line: "Hold on to your hat." },
  { id: "storm", name: "Storm", min: 1000, line: "Shutters closed, editor open." },
  { id: "hurricane", name: "Hurricane", min: 2000, line: "Named storm. They gave it your handle." },
  { id: "supercell", name: "Supercell", min: 4000, line: "Visible from orbit." },
  { id: "weather-god", name: "Weather God", min: 8000, line: "You are the forecast." },
] as const;

export function powerTier(core: YearCore): PowerTier {
  let index = 0;
  for (let i = 0; i < POWER_LADDER.length; i += 1) if (core.total >= POWER_LADDER[i].min) index = i;
  const tier = POWER_LADDER[index];
  const next = POWER_LADDER[index + 1];
  return {
    id: tier.id,
    name: tier.name,
    rank: index + 1,
    of: POWER_LADDER.length,
    line: tier.line,
    progress: next ? Math.min(1, (core.total - tier.min) / (next.min - tier.min)) : 1,
  };
}

/** Every sticker the art layer can draw. `id` is the key used by the engine sticker renderer. */
export const STICKER_CATALOG = [
  { id: "works-on-my-machine", label: "It Works On My Machine", glyph: "cloud" },
  { id: "touched-grass", label: "Touched Grass", glyph: "leaf" },
  { id: "lightning-day", label: "Lightning Day", glyph: "bolt" },
  { id: "weekend-warrior", label: "Weekend Warrior", glyph: "deckchair" },
  { id: "monday-survivor", label: "Monday Survivor", glyph: "coffee" },
  { id: "friday-deployer", label: "Friday Deployer", glyph: "fire" },
  { id: "streak-freak", label: "Streak Freak", glyph: "thermometer" },
  { id: "hundred-day-sun", label: "100-Day Sun", glyph: "sun" },
  { id: "new-year-new-repo", label: "New Year, New Repo", glyph: "confetti" },
  { id: "holiday-shipper", label: "Holiday Shipper", glyph: "snowflake" },
  { id: "leap-day-legend", label: "Leap Day Legend", glyph: "frog" },
  { id: "polyglot-forecast", label: "Polyglot Forecast", glyph: "rainbow" },
  { id: "star-gazer", label: "Star Gazer", glyph: "star" },
  { id: "forked-lightning", label: "Forked Lightning", glyph: "fork" },
  { id: "readme-enjoyer", label: "README Enjoyer", glyph: "scroll" },
  { id: "final-final", label: "git commit -m 'final'", glyph: "raindrop" },
  { id: "hello-world", label: "Hello World", glyph: "seedling" },
  { id: "vintage-cloud", label: "Vintage Cloud", glyph: "hourglass" },
  { id: "perfect-week", label: "Perfect Week", glyph: "drops" },
  { id: "calm-mind", label: "Calm Mind", glyph: "lotus" },
] as const;

export type StickerId = (typeof STICKER_CATALOG)[number]["id"];

export function unlockStickers(core: YearCore, payload: WrapPayload): StickerUnlock[] {
  const unlocked: StickerUnlock[] = [];
  const add = (id: StickerId, reason: string) => {
    const entry = STICKER_CATALOG.find((sticker) => sticker.id === id);
    if (entry) unlocked.push({ id, label: entry.label, reason });
  };
  const year = String(core.year);
  const active = (date: string) => core.days.some((day) => day.date === date && day.count > 0);
  const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
  const topDays = [...core.days].filter((day) => day.count > 0).sort((a, b) => b.count - a.count).slice(0, 3);
  const weekendActive = core.days.filter((day) => day.count > 0 && [0, 6].includes(weekday(day.date))).length;
  const created = payload.user.createdAt ? new Date(payload.user.createdAt) : null;
  const languages = new Set(
    payload.repos.filter((repo) => repo.updatedAt.startsWith(year) && repo.language).map((repo) => repo.language),
  );

  add("works-on-my-machine", "Issued to every developer, every year.");
  if (core.total < 50) add("calm-mind", "A quiet, clear-sky year.");
  if (core.longestGap.length >= 14) add("touched-grass", `${core.longestGap.length} clear-sky days in a row.`);
  if ((core.busiestDay?.count ?? 0) >= 50) add("lightning-day", `${core.busiestDay?.count} contributions in one day.`);
  if (weekendActive >= 10) add("weekend-warrior", `${weekendActive} active weekend days.`);
  if (core.bestWeekday?.index === 1) add("monday-survivor", "Monday was the stormiest weekday.");
  if (topDays.some((day) => weekday(day.date) === 5)) add("friday-deployer", "A top-three day landed on a Friday.");
  if (core.longestStreak.length >= 30) add("streak-freak", `${core.longestStreak.length}-day streak.`);
  if (core.longestStreak.length >= 100) add("hundred-day-sun", "A streak past 100 days.");
  if (active(`${year}-01-01`)) add("new-year-new-repo", "Contributed on January 1.");
  if (active(`${year}-12-25`) || active(`${year}-12-31`)) add("holiday-shipper", "Shipped over the holidays.");
  if (active(`${year}-02-29`)) add("leap-day-legend", "Contributed on February 29.");
  if (languages.size >= 4) add("polyglot-forecast", `${languages.size} languages in repos touched this year.`);
  if (payload.repos.some((repo) => repo.stars >= 100)) add("star-gazer", "A repo with 100+ stars.");
  if (payload.repos.some((repo) => repo.forks >= 25)) add("forked-lightning", "A repo with 25+ forks.");
  if (payload.repos.some((repo) => repo.name.toLowerCase() === payload.user.login.toLowerCase())) {
    add("readme-enjoyer", "Has a profile README repo.");
  }
  if (core.bestMonth?.index === 11) add("final-final", "December was the rainy season.");
  if (created && created.getUTCFullYear() === core.year) add("hello-world", "Account created this year.");
  if (created && core.year - created.getUTCFullYear() >= 10) add("vintage-cloud", "Ten or more years on GitHub.");
  // Monday-to-Sunday week with every day active.
  const days = core.days;
  for (let index = 0; index + 6 < days.length; index += 1) {
    if (weekday(days[index].date) !== 1) continue;
    if (days.slice(index, index + 7).every((day) => day.count > 0)) {
      add("perfect-week", "A Monday-to-Sunday week with every day active.");
      break;
    }
  }
  return unlocked;
}

function pct(value: number) {
  return `${Math.round(value * 100)}%`;
}

/** One-word climate for the opening slide. */
export function climateWord(core: YearCore) {
  if (core.total < 50) return "calm";
  if (core.activeShare >= 0.7) return "relentless";
  if (core.burstiness >= 1.4) return "volatile";
  if (core.activeShare >= 0.4) return "humid";
  return "changeable";
}

export type ShareTarget = "x" | "threads" | "whatsapp" | "linkedin" | "generic";

export function shareCopy(target: ShareTarget, core: YearCore, persona: Persona, power: PowerTier, payload: WrapPayload, url: string) {
  const total = core.total.toLocaleString("en-US");
  const streak = core.longestStreak.length;
  const top = core.bestMonth?.label ?? "every month";
  switch (target) {
    case "x":
      return `My ${core.year} dev forecast: ${total} contributions, a ${streak}-day heatwave and a Category ${power.name} storm. Climate type: ${persona.name}. What's your weather? ${url}`;
    case "threads":
      return `Apparently I'm a ${persona.name}. ${persona.line} Rainy season was ${top}. Get your forecast → ${url}`;
    case "whatsapp":
      return `My GitHub weather report says "${persona.line}" ${total} contributions in ${core.year}. Check yours: ${url}`;
    case "linkedin": {
      const language = payload.languages[0]?.name;
      return `My ${core.year} in code: ${total} contributions across ${core.activeDays} days${language ? `, mostly ${language}` : ""}. Longest streak: ${streak} days, ${pct(core.weekendShare)} of it on weekends. Grateful for the stormy weeks and the calm ones too. ${url}`;
    }
    default:
      return `${payload.user.name || payload.user.login}'s ${core.year} forecast: ${total} contributions, ${persona.name}, Category ${power.name}. ${url}`;
  }
}
