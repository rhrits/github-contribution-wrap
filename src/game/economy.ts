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

export type ItemKind = "food" | "gear" | "car";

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
  /** Food is used up when bought; gear and cars are owned for good. */
  effect: ItemEffect;
  /** Which stall sells it. Cars are sold in the garage. */
  stall: "chai" | "snacks" | "gear" | "garage";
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

export const LEVEL_TITLES = ["Intern", "Junior Dev", "Developer", "Senior Dev", "Staff Engineer", "Principal", "Maintainer", "Core Team", "Benevolent Dictator", "Legend"];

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

export type PayDay = { date: string; count: number; coins: number };

export type PayReport = {
  days: PayDay[];
  coins: number;
  /** Contributions on the newest day in the data (today, as far as GitHub has reported it). */
  today: PayDay | null;
  /** True the first time this login plays. */
  first: boolean;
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
};

const EMPTY: SaveState = { coins: 0, xp: 0, owned: [], paidThrough: "", paidCount: 0, stats: { bugs: 0, jobs: 0, knockouts: 0, earned: 0, spent: 0 } };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function num(value: unknown, max = 1e9) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : 0;
}

/** Stored data is never trusted. */
function sanitize(raw: unknown): SaveState {
  if (!raw || typeof raw !== "object") return EMPTY;
  const source = raw as Record<string, unknown>;
  const stats = (source.stats && typeof source.stats === "object" ? source.stats : {}) as Record<string, unknown>;
  return {
    coins: num(source.coins),
    xp: num(source.xp),
    owned: Array.isArray(source.owned) ? source.owned.filter((id): id is string => typeof id === "string" && id.length < 40).slice(0, 100) : [],
    paidThrough: typeof source.paidThrough === "string" && ISO_DATE.test(source.paidThrough) ? source.paidThrough : "",
    paidCount: num(source.paidCount),
    stats: { bugs: num(stats.bugs), jobs: num(stats.jobs), knockouts: num(stats.knockouts), earned: num(stats.earned), spent: num(stats.spent) },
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

  /** Adds coins and XP. Returns the new level when this pushed the player up one, otherwise null. */
  earn(coins: number, xp: number, stat?: "bugs" | "jobs" | "knockouts"): LevelInfo | null {
    const before = levelOf(this.state.xp).level;
    const c = Math.max(0, Math.round(coins));
    const stats = { ...this.state.stats, earned: this.state.stats.earned + c };
    if (stat) stats[stat] += 1;
    this.set({ ...this.state, coins: this.state.coins + c, xp: this.state.xp + Math.max(0, Math.round(xp)), stats });
    const after = levelOf(this.state.xp);
    return after.level > before ? after : null;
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
  payday(year: YearStats): PayReport {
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
    return { days: paid, coins, today: newest ? { date: newest.date, count: newest.count, coins: newest.count * COINS_PER_COMMIT } : null, first };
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
