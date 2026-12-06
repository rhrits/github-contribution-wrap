import { hashString, mulberry32 } from "@/engine/rng";
import { displayName, formatCount, friendlyDay, friendlyMonth, plural } from "./facts";
import type { NarratorFacts } from "./types";

/**
 * Deterministic "AI-free" narrator: a three-sentence forecast for Commit Isle.
 * Seeded by login + year, so a user always gets the same roast and two users rarely share one.
 * Quiet years are read as good weather, never as failure.
 */

type Line = (f: Ctx) => string;
type Ctx = NarratorFacts & {
  who: string;
  totalText: string;
  month: string | null;
  day: string | null;
};

type Band = "calm" | "light" | "steady" | "heavy" | "extreme";

function bandOf(total: number): Band {
  if (total < 50) return "calm";
  if (total < 300) return "light";
  if (total < 1200) return "steady";
  if (total < 3500) return "heavy";
  return "extreme";
}

const OPENERS: Record<Band, Line[]> = {
  calm: [
    (f) => `Commit Isle reports clear skies for ${f.who} through most of ${f.year}, with ${plural(f.total, "light shower")} and excellent visibility.`,
    (f) => `Good news from the coast: ${f.who}'s ${f.year} was ${plural(f.total, "drop")} of rain and a whole lot of sunshine.`,
    (f) => `The barometer barely twitched in ${f.year}: ${plural(f.total, "contribution")} from ${f.who}, and a sky the tourists would pay for.`,
    (f) => `${f.who}'s ${f.year} forecast reads like a holiday brochure: ${plural(f.total, "passing cloud")} and long, golden afternoons.`,
    (f) => `A gentle season over Commit Isle: ${f.who} sent ${plural(f.total, "contribution")} skyward and let the rest of ${f.year} recharge the batteries.`,
    (f) => `${f.who}'s ${f.year} on Commit Isle: ${plural(f.total, "contribution")}, blue skies, and the kind of quiet that grows good ideas.`,
    (f) => `The island's rain gauge caught ${plural(f.total, "drop")} from ${f.who} in ${f.year}, which the almanac rates as "delightfully dry".`,
    (f) => `Forecasters spent ${f.year} mostly drawing suns next to ${f.who}'s name, with ${plural(f.total, "small cloud")} for variety.`,
  ],
  light: [
    (f) => `Scattered drizzle across ${f.who}'s ${f.year}, adding up to ${f.totalText} contributions and not one cancelled picnic.`,
    (f) => `The almanac logs ${f.totalText} contributions for ${f.who} in ${f.year}: light rain, good soil, nothing the gutters couldn't handle.`,
    (f) => `${f.who} kept ${f.year} pleasantly damp with ${f.totalText} contributions, the kind of weather gardeners write poems about.`,
    (f) => `Light showers over Commit Isle all ${f.year}: ${f.totalText} contributions from ${f.who}, served with a side of sunshine.`,
    (f) => `Forecasters describe ${f.who}'s ${f.year} as "intermittent": ${f.totalText} contributions, umbrellas optional.`,
    (f) => `${f.who} watered ${f.year} with ${f.totalText} contributions, just enough to keep the ferns on Commit Isle very happy.`,
    (f) => `The ${f.year} report for ${f.who}: ${f.totalText} contributions, mild temperatures, and a soft patter on the tin roof.`,
    (f) => `A drizzly, well-behaved ${f.year} for ${f.who}: ${f.totalText} contributions and not a single flood warning.`,
  ],
  steady: [
    (f) => `Steady rain all ${f.year}: ${f.who} put down ${f.totalText} contributions and the reservoirs are, frankly, thriving.`,
    (f) => `${f.who}'s ${f.year} came in at ${f.totalText} contributions, which meteorologists call "proper weather" and neighbours call "a lot of keyboard noise".`,
    (f) => `A reliable front parked itself over ${f.who} in ${f.year} and dropped ${f.totalText} contributions without asking anyone.`,
    (f) => `The rain gauge on Commit Isle reads ${f.totalText} for ${f.who}'s ${f.year}, and it is asking for a bigger bucket.`,
    (f) => `${f.year} on Commit Isle: ${f.totalText} contributions from ${f.who}, a respectable wet season with the occasional rumble.`,
    (f) => `${f.who}'s ${f.year} rainfall totalled ${f.totalText} contributions, and the frogs have formed a fan club.`,
    (f) => `Wet and dependable: ${f.who} brought ${f.totalText} contributions to ${f.year}, like a cloud with a calendar invite.`,
    (f) => `The ${f.year} season closed with ${f.totalText} contributions from ${f.who}, and the island's gutters deserve a raise.`,
  ],
  heavy: [
    (f) => `Storm warnings stayed up for most of ${f.year}: ${f.who} unloaded ${f.totalText} contributions and the island is still drying out.`,
    (f) => `${f.totalText} contributions in ${f.year}: ${f.who} is no longer a weather report, ${f.who} is the weather.`,
    (f) => `The kilns on Commit Isle ran hot all ${f.year}, fed by ${f.totalText} contributions from ${f.who} and very little sleep.`,
    (f) => `Thunder rolled over ${f.who}'s ${f.year} to the tune of ${f.totalText} contributions; the seagulls have filed a noise complaint.`,
    (f) => `${f.who} turned ${f.year} into monsoon season with ${f.totalText} contributions, and the lighthouse keeper wants a word.`,
    (f) => `${f.who} kept ${f.year} under a permanent storm front: ${f.totalText} contributions and a lighthouse that never switched off.`,
    (f) => `Commit Isle measured ${f.totalText} contributions from ${f.who} in ${f.year}, and the weather balloon asked for a holiday.`,
    (f) => `Rough seas all ${f.year}: ${f.who} sent ${f.totalText} contributions crashing over the harbour wall.`,
  ],
  extreme: [
    (f) => `${f.totalText} contributions in ${f.year}: the island's instruments have melted and ${f.who} is the only reading left.`,
    (f) => `${f.who}'s ${f.year} has been reclassified from "weather" to "geological event" after ${f.totalText} contributions.`,
    (f) => `Commit Isle issued its first ever red alert for ${f.who}: ${f.totalText} contributions in ${f.year}, visible from orbit.`,
    (f) => `The volcano is jealous: ${f.who} erupted ${f.totalText} times in ${f.year} and showed no sign of dormancy.`,
    (f) => `Meteorologists ran out of adjectives at ${f.totalText} contributions; ${f.who}'s ${f.year} is now simply called "the event".`,
    (f) => `${f.who}'s ${f.year} broke the rain gauge, then the backup rain gauge, at ${f.totalText} contributions.`,
    (f) => `With ${f.totalText} contributions in ${f.year}, ${f.who} now has their own named weather system and a small fan base of seabirds.`,
    (f) => `Somewhere past ${f.totalText} contributions, ${f.who}'s ${f.year} stopped being a season and became a climate.`,
  ],
};

const ZERO_OPENERS: Line[] = [
  (f) => `Not a single cloud over ${f.who} in ${f.year}: a perfect, uninterrupted holiday on Commit Isle.`,
  (f) => `${f.who}'s ${f.year} was the calmest on record, clear skies from January to December and not a drop of rain.`,
  (f) => `The almanac has one word for ${f.who}'s ${f.year}: sunshine, all of it, everywhere.`,
];

type Detail = { when: (f: Ctx) => boolean; lines: Line[] };

const DETAILS: Detail[] = [
  {
    when: (f) => f.streak >= 30,
    lines: [
      (f) => `A ${f.streak}-day heatwave kept the kilns glowing, and nobody on the island remembers what a day off looks like.`,
      (f) => `The ${f.streak}-day heatwave was so long the locals started calling it a climate.`,
      (f) => `${f.streak} days straight without a break in the heat: hydrate, stretch, and maybe look at a tree.`,
    ],
  },
  {
    when: (f) => f.streak >= 7 && f.streak < 30,
    lines: [
      (f) => `The longest heatwave lasted ${f.streak} days before ${f.who} remembered that sleep is also a feature.`,
      (f) => `A ${f.streak}-day warm spell proved ${f.who} can commit to things, at least for ${f.streak} days.`,
    ],
  },
  {
    when: (f) => Boolean(f.day) && f.busiestCount >= 10,
    lines: [
      (f) => `The big storm hit on ${f.day} with ${plural(f.busiestCount, "contribution")} in a single day; insurance does not cover that.`,
      (f) => `${f.day} brought ${plural(f.busiestCount, "contribution")} in one sitting, and the island's power grid has questions.`,
      (f) => `Nobody knows what happened on ${f.day}, but it left ${plural(f.busiestCount, "contribution")} and a faint smell of coffee.`,
    ],
  },
  {
    when: (f) => Boolean(f.month) && f.total >= 50,
    lines: [
      (f) => `${f.month} was the rainy season, when the umbrellas sold out and the commit log flooded.`,
      (f) => `Peak rainfall arrived in ${f.month}, which is either a coincidence or a deadline.`,
      (f) => `If you visited in ${f.month}, you would have needed boots.`,
    ],
  },
  {
    when: (f) => Boolean(f.bestWeekday) && f.total >= 50,
    lines: [
      (f) => `${f.bestWeekday}s were reliably the wettest day of the week, so plan your picnics accordingly.`,
      (f) => `Locals know to bring a coat on ${f.bestWeekday}s.`,
    ],
  },
  {
    when: (f) => Boolean(f.topLanguage),
    lines: [
      (f) => `Most of the rain fell in ${f.topLanguage}, which explains the particular colour of the puddles.`,
      (f) => `Lab results confirm the precipitation was mostly ${f.topLanguage}.`,
      (f) => `The clouds were seeded almost entirely with ${f.topLanguage}, which is a choice the island respects.`,
    ],
  },
  {
    when: (f) => f.activeDays >= 200,
    lines: [
      (f) => `It rained on ${plural(f.activeDays, "day")}, so the island's sundial has filed for early retirement.`,
      (f) => `${plural(f.activeDays, "day")} of rain means Commit Isle now ships with a built-in rainforest.`,
    ],
  },
  {
    when: (f) => f.activeDays > 0 && f.total < 300,
    lines: [
      (f) => `Rain fell on ${plural(f.activeDays, "day")}, and every one of them watered something worth growing.`,
      (f) => `${plural(f.activeDays, "day")} of showers, each one perfectly timed, like a well-placed comment in a tricky function.`,
    ],
  },
];

const QUIET_DETAILS: Line[] = [
  () => "Rested soil grows the best ideas, and this soil is extremely rested.",
  () => "Mote the cloud slept through most of it and woke up refreshed.",
  () => "The kilns cooled, the paths dried, and the island got a proper nap.",
];

const OUTLOOK_PREFIXES: Line[] = [
  (f) => `Outlook for ${f.year + 1}:`,
  (f) => `Long-range forecast for ${f.year + 1}:`,
  () => "Next year's chart:",
  () => "The almanac's guess for next year:",
];

const OUTLOOKS = [
  "more of the same, with a chance of refactoring",
  "warm, bright, and suspiciously productive",
  "patchy merges early, clearing to green builds by the afternoon",
  "scattered pull requests with a high chance of review comments",
  "a cold front of dependency upgrades, followed by sunshine",
  "humid, with a 40 percent chance of rewriting it in something new",
  "mostly sunny, with occasional gusts of side projects",
  "fog in the mornings, clearing once the coffee kicks in",
];

const QUIET_OUTLOOKS = [
  "whatever you want it to be, which is the best forecast there is",
  "a chance of showers whenever inspiration strikes",
  "calm seas and a fully charged battery",
  "bright spells, with a gentle breeze of new ideas",
];

const CLOSERS: Line[] = [
  (f) => `Classified as "${f.persona}": ${f.personaLine}`,
  (f) => `Final rating on the wind scale: ${f.tier}.`,
  (f) => `The almanac files this year under "${f.persona}", and no appeals will be heard.`,
  (f) => `Wind scale verdict: ${f.tier}. Please secure loose branches.`,
  (f) => `This has been your Commit Isle forecast; ${f.who}, back to you.`,
];

const QUIET_CLOSERS: Line[] = [
  (f) => `Classified as "${f.persona}": ${f.personaLine}`,
  () => "The island's official position: rest is weather too.",
];

/** Half the time a fixed closer, otherwise a prefix + outlook pair, for many combinations. */
function closerFor(f: Ctx, quiet: boolean, random: () => number): string {
  if (random() < 0.4) return pick(quiet ? QUIET_CLOSERS : CLOSERS, random)(f);
  const outlook = pick(quiet ? QUIET_OUTLOOKS : OUTLOOKS, random);
  return `${pick(OUTLOOK_PREFIXES, random)(f)} ${outlook}`;
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length) % items.length];
}

function tidy(sentence: string): string {
  const trimmed = sentence.replace(/\s+/g, " ").trim();
  const capitalised = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?"]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}

export function templateRoast(facts: NarratorFacts): string {
  const ctx: Ctx = {
    ...facts,
    total: Math.max(0, Math.round(facts.total)),
    streak: Math.max(0, Math.round(facts.streak)),
    activeDays: Math.max(0, Math.round(facts.activeDays)),
    busiestCount: Math.max(0, Math.round(facts.busiestCount)),
    who: displayName(facts),
    totalText: formatCount(facts.total),
    month: friendlyMonth(facts.bestMonth),
    day: friendlyDay(facts.busiestDay),
  };
  const random = mulberry32(hashString(`${facts.login.toLowerCase()}:${facts.year}:almanac`));

  if (ctx.total === 0) {
    return [pick(ZERO_OPENERS, random)(ctx), pick(QUIET_DETAILS, random)(ctx), closerFor(ctx, true, random)].map(tidy).join(" ");
  }

  const band = bandOf(ctx.total);
  const opener = pick(OPENERS[band], random)(ctx);
  const eligible = DETAILS.filter((detail) => detail.when(ctx));
  const detail = band === "calm" && random() < 0.5
    ? pick(QUIET_DETAILS, random)(ctx)
    : eligible.length
      ? pick(pick(eligible, random).lines, random)(ctx)
      : pick(QUIET_DETAILS, random)(ctx);
  const closer = closerFor(ctx, band === "calm", random);
  return [opener, detail, closer].map(tidy).join(" ");
}
