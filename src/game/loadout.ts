import { readJson, writeJson } from "./storage";

export type CarId = "hatch" | "pickup" | "sports" | "van" | "scooter" | "bike" | "muscle" | "monster" | "super";

export type CarSpec = {
  id: CarId;
  name: string;
  blurb: string;
  /** m/s */
  topSpeed: number;
  boostSpeed: number;
  /** m/s² */
  accel: number;
  /** Peak yaw rate in rad/s. */
  turn: number;
  /** 0..1: how much steering is kept at top speed. */
  grip: number;
  /** Collision radius in metres. */
  radius: number;
  /** Extra pickup reach in metres. */
  reach: number;
  /** How much speed survives a bump, 0..1. */
  weight: number;
  /** 1..5 bars for the garage. */
  stats: { speed: number; accel: number; grip: number };
  /** Coins to buy it in the garage; 0 for the cars everyone starts with. */
  price: number;
  /** Player level needed to buy it. */
  level: number;
};

export const CARS: CarSpec[] = [
  { id: "hatch", name: "Commit Hatch", blurb: "The all-rounder. Forgiving in corners.", topSpeed: 25, boostSpeed: 37, accel: 15, turn: 2.35, grip: 0.58, radius: 1.5, reach: 0, weight: 0.5, stats: { speed: 3, accel: 3, grip: 4 }, price: 0, level: 1 },
  { id: "pickup", name: "Merge Truck", blurb: "Heavy and steady. Shrugs off bumps.", topSpeed: 22, boostSpeed: 33, accel: 12, turn: 2, grip: 0.66, radius: 1.7, reach: 0.4, weight: 0.85, stats: { speed: 2, accel: 2, grip: 4 }, price: 0, level: 1 },
  { id: "sports", name: "Fast-Forward", blurb: "Quickest in a straight line. Twitchy at speed.", topSpeed: 31, boostSpeed: 43, accel: 20, turn: 2.2, grip: 0.42, radius: 1.5, reach: 0, weight: 0.4, stats: { speed: 5, accel: 4, grip: 2 }, price: 0, level: 1 },
  { id: "van", name: "Monorepo Van", blurb: "Slow, wide, and scoops cubes from further out.", topSpeed: 21, boostSpeed: 31, accel: 11, turn: 1.9, grip: 0.7, radius: 1.75, reach: 0.9, weight: 0.8, stats: { speed: 2, accel: 1, grip: 5 }, price: 0, level: 1 },
  { id: "scooter", name: "Hotfix Scooter", blurb: "Tiny and nimble. Turns on a coin, tops out early.", topSpeed: 19, boostSpeed: 30, accel: 22, turn: 3.2, grip: 0.8, radius: 0.9, reach: 0, weight: 0.3, stats: { speed: 1, accel: 5, grip: 5 }, price: 0, level: 1 },
  { id: "bike", name: "Rebase Racer", blurb: "A motorbike that threads any gap. Quick off the line, light in a bump.", topSpeed: 29, boostSpeed: 41, accel: 24, turn: 2.9, grip: 0.62, radius: 0.95, reach: 0, weight: 0.3, stats: { speed: 4, accel: 5, grip: 3 }, price: 180, level: 2 },
  { id: "muscle", name: "Force Push", blurb: "Big engine, long bonnet. Fast and heavy, wide in the corners.", topSpeed: 30, boostSpeed: 44, accel: 19, turn: 2.1, grip: 0.5, radius: 1.6, reach: 0.1, weight: 0.7, stats: { speed: 4, accel: 4, grip: 3 }, price: 320, level: 3 },
  { id: "monster", name: "The Monolith", blurb: "Giant wheels. Nothing slows it down and it scoops cubes from far out.", topSpeed: 24, boostSpeed: 36, accel: 14, turn: 2, grip: 0.74, radius: 1.95, reach: 1.1, weight: 0.97, stats: { speed: 3, accel: 3, grip: 5 }, price: 480, level: 5 },
  { id: "super", name: "Zero Downtime", blurb: "The fastest thing on the islands, and it still holds the road.", topSpeed: 35, boostSpeed: 48, accel: 23, turn: 2.4, grip: 0.6, radius: 1.5, reach: 0, weight: 0.45, stats: { speed: 5, accel: 5, grip: 4 }, price: 750, level: 6 },
];

export function carSpec(id: CarId): CarSpec {
  return CARS.find((car) => car.id === id) ?? CARS[0];
}

/** Free cars are always owned; a premium car is owned once `owned` holds `"car:" + id`. */
export function carOwned(id: CarId, owned: string[]): boolean {
  return carSpec(id).price <= 0 || owned.includes(`car:${id}`);
}

export const PAINTS = ["#ff5b23", "#ffd23f", "#2f9e6b", "#3b7de0", "#b06ad8", "#ff6fb5", "#f3ecdd", "#262633"];

export const SKINS = ["#f6d7bd", "#e9c7a5", "#c99670", "#a06a44", "#6f4428", "#4a2c1a"];
export const HAIR_COLORS = ["#1c1a22", "#4b3020", "#8a5a2b", "#d9b25f", "#b8432f", "#e9e4da", "#3b7de0", "#ff6fb5"];
export const OUTFIT_COLORS = ["#ff5b23", "#ffd23f", "#2f9e6b", "#3b7de0", "#b06ad8", "#ff6fb5", "#f3ecdd", "#262633", "#6b7388"];

export type HairStyle = "short" | "long" | "bun" | "mohawk" | "bald";
export type Hat = "none" | "cap" | "beanie" | "tophat" | "headphones";

export const HAIR_STYLES: { id: HairStyle; label: string }[] = [
  { id: "short", label: "Short" },
  { id: "long", label: "Long" },
  { id: "bun", label: "Bun" },
  { id: "mohawk", label: "Mohawk" },
  { id: "bald", label: "Bald" },
];

export const HATS: { id: Hat; label: string }[] = [
  { id: "none", label: "None" },
  { id: "cap", label: "Cap" },
  { id: "beanie", label: "Beanie" },
  { id: "tophat", label: "Top hat" },
  { id: "headphones", label: "Headphones" },
];

export type Character = {
  skin: string;
  hairStyle: HairStyle;
  hairColor: string;
  top: string;
  bottom: string;
  hat: Hat;
  hatColor: string;
};

export type Loadout = { car: CarId; paint: string; character: Character };

export const DEFAULT_LOADOUT: Loadout = {
  car: "hatch",
  paint: PAINTS[0],
  character: { skin: SKINS[1], hairStyle: "short", hairColor: HAIR_COLORS[1], top: OUTFIT_COLORS[3], bottom: OUTFIT_COLORS[7], hat: "cap", hatColor: OUTFIT_COLORS[0] },
};

const KEY = "git-gta:loadout:v1";
const HEX = /^#[0-9a-f]{6}$/i;

function hex(value: unknown, fallback: string) {
  return typeof value === "string" && HEX.test(value) ? value : fallback;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Stored data is never trusted: anything unexpected falls back to the default. */
export function sanitizeLoadout(raw: unknown): Loadout {
  const d = DEFAULT_LOADOUT;
  if (!raw || typeof raw !== "object") return d;
  const source = raw as { car?: unknown; paint?: unknown; character?: unknown };
  const c = (source.character && typeof source.character === "object" ? source.character : {}) as Record<string, unknown>;
  return {
    car: oneOf(source.car, CARS.map((car) => car.id), d.car),
    paint: hex(source.paint, d.paint),
    character: {
      skin: hex(c.skin, d.character.skin),
      hairStyle: oneOf(c.hairStyle, HAIR_STYLES.map((style) => style.id), d.character.hairStyle),
      hairColor: hex(c.hairColor, d.character.hairColor),
      top: hex(c.top, d.character.top),
      bottom: hex(c.bottom, d.character.bottom),
      hat: oneOf(c.hat, HATS.map((hat) => hat.id), d.character.hat),
      hatColor: hex(c.hatColor, d.character.hatColor),
    },
  };
}

export function loadLoadout(): Loadout {
  if (typeof window === "undefined") return DEFAULT_LOADOUT;
  return sanitizeLoadout(readJson(KEY));
}

export function saveLoadout(loadout: Loadout) {
  writeJson(KEY, loadout);
}
