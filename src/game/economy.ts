import type { YearStats } from "@/lib/wrap/types";
import { readJson, writeJson } from "./storage";

/**
 * Git GTA's economy. Coins come from real commits (one payday per calendar day of contributions) and
 * from street work (cubes, pull-request jobs, bug bounties). Everything is kept per GitHub login in
 * localStorage; nothing is sent anywhere.
 */

export const COINS_PER_COMMIT = 10;
/** First visit pays this many most recent days at once. */
const STARTER_DAYS = 7;
/** A returning player is never paid for more than this many missed days. */
const MAX_BACKPAY_DAYS = 31;

export type ItemKind = "food" | "gear" | "car" | "wear";

export type ItemEffect =
  | { type: "heal"; amount: number }
  | { type: "boost" }
  | { type: "buff"; buff: BuffId; seconds: number }
  | { type: "none" };

export type BuffId = "espresso" | "focus";

export type Item = {
  id: string;
  kind: ItemKind;
  name: string;
  blurb: string;
  price: number;
  /** Player level needed to buy it. */
  level: number;
  /** Food is used up when bought; gear, cars and clothes are owned for good. */
  effect: ItemEffect;
  /** Which stall sells it. Cars are sold in the garage, clothes at the boutique (ids start "wear:"). */
  stall: "chai" | "snacks" | "gear" | "garage" | "boutique";
};

export const ITEMS: Item[] = [
  { id: "chai", kind: "food", name: "Cutting chai", blurb: "Hot, sweet, restores 25 health and tops up your boost.", price: 10, level: 1, effect: { type: "heal", amount: 0.25 }, stall: "chai" },
  { id: "filter-coffee", kind: "food", name: "Filter coffee", blurb: "Espresso rush: run and drive 20% faster for a minute.", price: 25, level: 1, effect: { type: "buff", buff: "espresso", seconds: 60 }, stall: "chai" },
  { id: "bun-maska", kind: "food", name: "Bun maska", blurb: "Buttered bun. Restores 40 health.", price: 15, level: 1, effect: { type: "heal", amount: 0.4 }, stall: "chai" },
  { id: "samosa", kind: "food", name: "Samosa plate", blurb: "Two samosas and chutney. Restores 60 health.", price: 20, level: 1, effect: { type: "heal", amount: 0.6 }, stall: "snacks" },
  { id: "vada-pav", kind: "food", name: "Vada pav", blurb: "Full health, straight away.", price: 35, level: 1, effect: { type: "heal", amount: 1 }, stall: "snacks" },
  { id: "energy-bar", kind: "food", name: "Deep-work bar", blurb: "Focus: double XP for 90 seconds.", price: 40, level: 2, effect: { type: "buff", buff: "focus", seconds: 90 }, stall: "snacks" },
  { id: "nitro", kind: "food", name: "Nitro can", blurb: "Fills the boost tank to the brim.", price: 15, level: 1, effect: { type: "boost" }, stall: "snacks" },
  { id: "vest", kind: "gear", name: "Type-safe vest", blurb: "Bugs hurt 40% less. Yours to keep.", price: 150, level: 2, effect: { type: "none" }, stall: "gear" },
  { id: "zapper-2", kind: "gear", name: "Debugger Mk II", blurb: "Your zapper hits twice as hard.", price: 220, level: 3, effect: { type: "none" }, stall: "gear" },
  { id: "rapid", kind: "gear", name: "Hot-reload trigger", blurb: "The zapper recharges twice as fast.", price: 260, level: 4, effect: { type: "none" }, stall: "gear" },
  { id: "magnet", kind: "gear", name: "Cube magnet", blurb: "Collects commit cubes from 1.5 m further out.", price: 300, level: 4, effect: { type: "none" }, stall: "gear" },
  { id: "tank", kind: "gear", name: "Twin boost tank", blurb: "Boost recharges twice as fast from cubes.", price: 180, level: 3, effect: { type: "none" }, stall: "gear" },
  { id: "tyres", kind: "gear", name: "Monsoon tyres", blurb: "No more sliding on wet roads.", price: 120, level: 2, effect: { type: "none" }, stall: "gear" },
];

export function itemById(id: string): Item | null {
  return ITEMS.find((item) => item.id === id) ?? null;
}

/** One per level, 1 to 25. The first five are also the boxing ranks. */
export const LEVEL_TITLES = [
  "Intern",
  "Junior Dev",
  "Developer",
  "Senior Dev",
  "Staff Engineer",
  "Principal",
  "Tech Lead",
  "Architect",
  "Maintainer",
  "Core Team",
  "Release Manager",
  "Distinguished Engineer",
  "Fellow",
  "Open Source Hero",
  "Kernel Hacker",
  "Compiler Whisperer",
  "Benevolent Dictator",
  "Rubber Duck Sage",
  "Git Wizard",
  "Merge Master",
  "Uptime Guardian",
  "10x Myth",
  "Legend",
  "Living Legend",
  "Root",
];

/** Coins paid for reaching `level`. */
export function levelReward(level: number): number {
  return 20 + Math.max(1, Math.floor(level)) * 10;
}

export type LevelInfo = {
  level: number;
  title: string;
  /** XP earned inside the current level, and the XP the level takes. */
  into: number;
  need: number;
};

/** Level n takes 120 × n XP, so level 2 is at 120, level 3 at 360, level 4 at 720… */
export function levelOf(xp: number): LevelInfo {
  let level = 1;
  let left = Math.max(0, Math.floor(xp));
  while (left >= level * 120 && level < 99) {
    left -= level * 120;
    level += 1;
  }
  return { level, title: LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, level - 1)], into: left, need: level * 120 };
}

/** A level-up: where the player is now, and the coins it paid. */
export type LevelUp = LevelInfo & { reward: number };

export type PayDay = { date: string; count: number; coins: number };

/** Consecutive calendar days the game was opened. `coins` is today's bonus, 0 when it was already paid today. */
export type LoginStreak = { days: number; coins: number };

export const STREAK_COINS_PER_DAY = 5;
/** The bonus stops growing after this many days in a row. */
export const STREAK_CAP = 7;

export type PayReport = {
  days: PayDay[];
  coins: number;
  /** Contributions on the newest day in the data (today, as far as GitHub has reported it). */
  today: PayDay | null;
  /** True the first time this login plays. */
  first: boolean;
  streak: LoginStreak;
};

export type SaveState = {
  coins: number;
  xp: number;
  /** Item and car ids owned for good. */
  owned: string[];
  /** ISO date of the newest contribution day already paid out. */
  paidThrough: string;
  /** Contributions already paid for `paidThrough` (a day keeps paying as you commit more). */
  paidCount: number;
  stats: { bugs: number; jobs: number; knockouts: number; earned: number; spent: number };
  /** Bouts fought, bouts won, and how many boxing ranks have been beaten (ranks 0..rank are open). */
  boxing: { bouts: number; wins: number; rank: number };
  /** Progress on the daily challenges of day number `day`; stale once the day changes. */
  daily: { day: number; progress: number[]; claimed: boolean[] };
  /** Last day number the game was opened, and the run of consecutive days ending there. */
  streak: { day: number; days: number };
};

export const DAILY_CHALLENGES = 3;

const EMPTY: SaveState = {
  coins: 0,
  xp: 0,
  owned: [],
  paidThrough: "",
  paidCount: 0,
  stats: { bugs: 0, jobs: 0, knockouts: 0, earned: 0, spent: 0 },
  boxing: { bouts: 0, wins: 0, rank: 0 },
  daily: { day: 0, progress: [0, 0, 0], claimed: [false, false, false] },
  streak: { day: 0, days: 0 },
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function num(value: unknown, max = 1e9) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : 0;
}

/** Stored data is never trusted. */
function sanitize(raw: unknown): SaveState {
  if (!raw || typeof raw !== "object") return EMPTY;
  const source = raw as Record<string, unknown>;
  const part = (value: unknown) => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const stats = part(source.stats);
  const boxing = part(source.boxing);
  const daily = part(source.daily);
  const streak = part(source.streak);
  const slots = Array.from({ length: DAILY_CHALLENGES }, (_, i) => i);
  const progress = Array.isArray(daily.progress) ? (daily.progress as unknown[]) : [];
  const claimed = Array.isArray(daily.claimed) ? (daily.claimed as unknown[]) : [];
  return {
    coins: num(source.coins),
    xp: num(source.xp),
    owned: Array.isArray(source.owned) ? source.owned.filter((id): id is string => typeof id === "string" && id.length < 40).slice(0, 100) : [],
    paidThrough: typeof source.paidThrough === "string" && ISO_DATE.test(source.paidThrough) ? source.paidThrough : "",
    paidCount: num(source.paidCount),
    stats: { bugs: num(stats.bugs), jobs: num(stats.jobs), knockouts: num(stats.knockouts), earned: num(stats.earned), spent: num(stats.spent) },
    boxing: { bouts: num(boxing.bouts), wins: num(boxing.wins), rank: num(boxing.rank, 99) },
    daily: { day: num(daily.day), progress: slots.map((i) => num(progress[i], 9999)), claimed: slots.map((i) => claimed[i] === true) },
    streak: { day: num(streak.day), days: num(streak.days, 100000) },
  };
}

/** One of these per calendar day, the same for every player: a discount and a street event. */
export type DailyDeal = { itemId: string; percentOff: number };

export type StreetEvent = { id: "hackathon" | "deploy-friday" | "bug-bash" | "chai-hour" | "none"; title: string; blurb: string; xpBoost: number; bountyBoost: number; bugBoost: number };

const EVENTS: Record<StreetEvent["id"], StreetEvent> = {
  hackathon: { id: "hackathon", title: "Hackathon weekend", blurb: "Double XP on everything, all weekend.", xpBoost: 2, bountyBoost: 1, bugBoost: 1 },
  "deploy-friday": { id: "deploy-friday", title: "Deploy Friday", blurb: "Twice the bugs on the streets, twice the bounty.", xpBoost: 1, bountyBoost: 2, bugBoost: 2 },
  "bug-bash": { id: "bug-bash", title: "Bug bash", blurb: "Bounties pay 50% more today.", xpBoost: 1, bountyBoost: 1.5, bugBoost: 1.3 },
  "chai-hour": { id: "chai-hour", title: "Chai hour", blurb: "Everything at the chai stalls is half price.", xpBoost: 1, bountyBoost: 1, bugBoost: 1 },
  none: { id: "none", title: "A quiet day", blurb: "No street event today. Good day for pull requests.", xpBoost: 1, bountyBoost: 1, bugBoost: 1 },
};

function dayNumber(date: Date) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

/* ---------------- daily challenges ---------------- */

export type ChallengeKind = "bugs" | "jobs" | "month" | "boxing" | "wish" | "parachute";

export type Challenge = { kind: ChallengeKind; title: string; goal: number; coins: number; xp: number };

/** The parachute challenge is counted by the engine's `land()`. False takes it out of the daily draw. */
export const PARACHUTE_CHALLENGE = true;

const CHALLENGE_POOL: Challenge[] = [
  { kind: "bugs", title: "Squash 8 bugs", goal: 8, coins: 40, xp: 60 },
  { kind: "bugs", title: "Squash 15 bugs", goal: 15, coins: 70, xp: 100 },
  { kind: "jobs", title: "Deliver a pull request", goal: 1, coins: 40, xp: 60 },
  { kind: "jobs", title: "Deliver 3 pull requests", goal: 3, coins: 110, xp: 150 },
  { kind: "month", title: "Clear a month perfectly", goal: 1, coins: 60, xp: 90 },
  { kind: "boxing", title: "Win a boxing bout", goal: 1, coins: 60, xp: 90 },
  { kind: "wish", title: "Toss 3 coins into a fountain", goal: 3, coins: 35, xp: 50 },
  { kind: "parachute", title: "Land a parachute jump", goal: 1, coins: 50, xp: 80 },
];

/** Today's challenges: the same three for every player, never two of the same kind. */
export function dailyChallenges(date: Date): Challenge[] {
  const pool = CHALLENGE_POOL.filter((challenge) => PARACHUTE_CHALLENGE || challenge.kind !== "parachute");
  const n = dayNumber(date);
  const picked: Challenge[] = [];
  for (let step = 0; picked.length < DAILY_CHALLENGES && step < 64; step += 1) {
    // An integer hash of the day and the draw, so tomorrow's three are not today's shifted along by one.
    let mixed = Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(step + 1, 0x85ebca6b);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
    const challenge = pool[((mixed ^ (mixed >>> 13)) >>> 0) % pool.length];
    if (!picked.some((other) => other.kind === challenge.kind)) picked.push(challenge);
  }
  // The hash cannot realistically miss 64 times; if it does, the day is topped up in pool order.
  for (const challenge of pool) {
    if (picked.length >= DAILY_CHALLENGES) break;
    if (!picked.some((other) => other.kind === challenge.kind)) picked.push(challenge);
  }
  return picked;
}

export type ChallengeState = Challenge & { progress: number; done: boolean; claimed: boolean };

/** Today's challenges with a save's progress on them. A save from another day counts as untouched. */
export function challengeStates(state: SaveState, date: Date): ChallengeState[] {
  const fresh = state.daily.day !== dayNumber(date);
  return dailyChallenges(date).map((challenge, i) => {
    const progress = fresh ? 0 : Math.min(challenge.goal, state.daily.progress[i] ?? 0);
    return { ...challenge, progress, done: progress >= challenge.goal, claimed: !fresh && state.daily.claimed[i] === true };
  });
}

export function streetEvent(date: Date): StreetEvent {
  const weekday = date.getDay();
  if (weekday === 0 || weekday === 6) return EVENTS.hackathon;
  if (weekday === 5) return EVENTS["deploy-friday"];
  if (weekday === 3) return EVENTS["bug-bash"];
  if (weekday === 1) return EVENTS["chai-hour"];
  return EVENTS.none;
}

export function dailyDeal(date: Date): DailyDeal {
  const n = dayNumber(date);
  const item = ITEMS[((n * 7 + 3) % ITEMS.length + ITEMS.length) % ITEMS.length];
  return { itemId: item.id, percentOff: 30 + ((n * 13) % 3) * 10 };
}

/** What an item costs today, after the daily deal and the street event. */
export function priceOf(item: Item, date: Date): number {
  let price = item.price;
  const deal = dailyDeal(date);
  if (deal.itemId === item.id) price = price * (1 - deal.percentOff / 100);
  if (streetEvent(date).id === "chai-hour" && item.stall === "chai") price = Math.min(price, item.price / 2);
  return Math.max(1, Math.round(price));
}

/** A player's wallet, XP and belongings. Works as a React external store. */
export class SaveStore {
  private state: SaveState;
  private readonly key: string;
  private readonly listeners = new Set<() => void>();

  constructor(login: string) {
    this.key = `git-gta:save:v1:${login.toLowerCase()}`;
    this.state = typeof window === "undefined" ? EMPTY : sanitize(readJson(this.key));
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Stable reference until something changes. */
  get = (): SaveState => this.state;

  private set(next: SaveState) {
    this.state = next;
    writeJson(this.key, next);
    for (const listener of this.listeners) listener();
  }

  has(id: string) {
    return this.state.owned.includes(id);
  }

  get level() {
    return levelOf(this.state.xp);
  }

  /**
   * Adds coins and XP. Returns the new level when this pushed the player up, otherwise null. Every level
   * gained pays `levelReward` coins, already in the wallet when this returns.
   */
  earn(coins: number, xp: number, stat?: "bugs" | "jobs" | "knockouts"): LevelUp | null {
    const before = levelOf(this.state.xp).level;
    const after = levelOf(this.state.xp + Math.max(0, Math.round(xp)));
    let reward = 0;
    for (let level = before + 1; level <= after.level; level += 1) reward += levelReward(level);
    const c = Math.max(0, Math.round(coins)) + reward;
    const stats = { ...this.state.stats, earned: this.state.stats.earned + c };
    if (stat) stats[stat] += 1;
    this.set({ ...this.state, coins: this.state.coins + c, xp: this.state.xp + Math.max(0, Math.round(xp)), stats });
    return after.level > before ? { ...after, reward } : null;
  }

  /** Pays `coins` for something that is not an item (a boxing entry fee, a coin for the fountain). False when the wallet is short. */
  spend(coins: number): boolean {
    const c = Math.max(0, Math.round(coins));
    if (this.state.coins < c) return false;
    this.set({ ...this.state, coins: this.state.coins - c, stats: { ...this.state.stats, spent: this.state.stats.spent + c } });
    return true;
  }

  /** Counts a finished bout. Returns true when this win beat rank `tier` for the first time. */
  recordBout(tier: number, won: boolean): boolean {
    const boxing = this.state.boxing;
    const first = won && tier >= boxing.rank;
    this.set({ ...this.state, boxing: { bouts: boxing.bouts + 1, wins: boxing.wins + (won ? 1 : 0), rank: first ? tier + 1 : boxing.rank } });
    return first;
  }

  /**
   * Counts `amount` toward today's challenges of `kind`. Returns the challenge this completed, or null.
   * The reward is paid by `claimChallenge`.
   */
  progressChallenge(kind: ChallengeKind, date: Date, amount = 1): Challenge | null {
    const day = dayNumber(date);
    const fresh = this.state.daily.day !== day;
    const progress = fresh ? [0, 0, 0] : this.state.daily.progress.slice();
    const claimed = fresh ? [false, false, false] : this.state.daily.claimed;
    let finished: Challenge | null = null;
    let changed = false;
    dailyChallenges(date).forEach((challenge, i) => {
      if (challenge.kind !== kind || progress[i] >= challenge.goal) return;
      progress[i] = Math.min(challenge.goal, progress[i] + Math.max(0, Math.round(amount)));
      changed = true;
      if (progress[i] >= challenge.goal) finished = challenge;
    });
    if (changed) this.set({ ...this.state, daily: { day, progress, claimed } });
    return finished;
  }

  /** Pays out challenge `index` of today when it is done and not yet claimed. Returns the level-up, if any. */
  claimChallenge(index: number, date: Date): { challenge: Challenge; up: LevelUp | null } | null {
    const challenge = challengeStates(this.state, date)[index];
    if (!challenge || !challenge.done || challenge.claimed) return null;
    const claimed = this.state.daily.claimed.slice();
    claimed[index] = true;
    this.set({ ...this.state, daily: { ...this.state.daily, claimed } });
    return { challenge, up: this.earn(challenge.coins, challenge.xp) };
  }

  /** Takes coins away (a fine). Never goes below zero. Returns what was actually taken. */
  fine(coins: number): number {
    const taken = Math.min(this.state.coins, Math.max(0, Math.round(coins)));
    if (taken > 0) this.set({ ...this.state, coins: this.state.coins - taken });
    return taken;
  }

  /** Why an item cannot be bought right now, or null when it can. */
  blocker(item: Item, date: Date): "owned" | "level" | "coins" | null {
    if (item.kind !== "food" && this.has(item.id)) return "owned";
    if (this.level.level < item.level) return "level";
    if (this.state.coins < priceOf(item, date)) return "coins";
    return null;
  }

  /** Pays for an item. Gear and cars are added to `owned`; food is for the caller to apply. */
  buy(item: Item, date: Date): boolean {
    if (this.blocker(item, date)) return false;
    const price = priceOf(item, date);
    const owned = item.kind === "food" ? this.state.owned : [...this.state.owned, item.id];
    this.set({ ...this.state, coins: this.state.coins - price, owned, stats: { ...this.state.stats, spent: this.state.stats.spent + price } });
    return true;
  }

  /**
   * Pays out the commits that have not been paid yet. The first visit pays the last week; later visits
   * pay every day since, and top up today when more commits have landed since the last payout.
   */
  payday(year: YearStats, date: Date = new Date()): PayReport {
    const streak = this.login(date);
    const days = year.days;
    const first = this.state.paidThrough === "";
    const newest = days.length ? days[days.length - 1] : null;
    const paid: PayDay[] = [];
    if (newest) {
      const from = first ? Math.max(0, days.length - STARTER_DAYS) : Math.max(0, days.length - MAX_BACKPAY_DAYS);
      for (let i = from; i < days.length; i += 1) {
        const day = days[i];
        let count = day.count;
        if (!first) {
          if (day.date < this.state.paidThrough) continue;
          if (day.date === this.state.paidThrough) count = Math.max(0, day.count - this.state.paidCount);
        }
        if (count > 0) paid.push({ date: day.date, count, coins: count * COINS_PER_COMMIT });
      }
    }
    const coins = paid.reduce((sum, day) => sum + day.coins, 0);
    if (newest && (coins > 0 || first || newest.date > this.state.paidThrough)) {
      // An older year's data never moves the marker backwards.
      const keep = !first && newest.date < this.state.paidThrough;
      this.set({
        ...this.state,
        coins: this.state.coins + coins,
        paidThrough: keep ? this.state.paidThrough : newest.date,
        paidCount: keep ? this.state.paidCount : newest.count,
        stats: { ...this.state.stats, earned: this.state.stats.earned + coins },
      });
    }
    return { days: paid, coins, today: newest ? { date: newest.date, count: newest.count, coins: newest.count * COINS_PER_COMMIT } : null, first, streak };
  }

  /** Counts today toward the login streak and pays its bonus, once per calendar day. */
  private login(date: Date): LoginStreak {
    const day = dayNumber(date);
    const last = this.state.streak;
    if (last.day === day) return { days: Math.max(1, last.days), coins: 0 };
    const days = last.day === day - 1 ? last.days + 1 : 1;
    const coins = STREAK_COINS_PER_DAY * Math.min(days, STREAK_CAP);
    this.set({ ...this.state, coins: this.state.coins + coins, streak: { day, days }, stats: { ...this.state.stats, earned: this.state.stats.earned + coins } });
    return { days, coins };
  }
}

const stores = new Map<string, SaveStore>();

export function saveStore(login: string): SaveStore {
  const key = login.toLowerCase();
  let store = stores.get(key);
  if (!store) {
    store = new SaveStore(key);
    stores.set(key, store);
  }
  return store;
}
