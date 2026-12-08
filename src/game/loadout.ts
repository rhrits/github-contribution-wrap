import { readJson, writeJson } from "./storage";

export type CarId = "hatch" | "pickup" | "sports" | "van" | "scooter" | "bike" | "muscle" | "monster" | "super" | "tourer" | "spider" | "berlinetta" | "wedge" | "hypercar";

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
  { id: "tourer", name: "Upstream GT", blurb: "A long bonnet and a longer stride. Crosses an island without breaking a sweat.", topSpeed: 34, boostSpeed: 47, accel: 20, turn: 2.25, grip: 0.68, radius: 1.6, reach: 0.1, weight: 0.72, stats: { speed: 4, accel: 4, grip: 4 }, price: 950, level: 7 },
  { id: "spider", name: "Open Source Spider", blurb: "No roof, nothing to hide. Light, eager, and every bump knocks it about.", topSpeed: 35, boostSpeed: 49, accel: 25, turn: 2.65, grip: 0.66, radius: 1.45, reach: 0, weight: 0.32, stats: { speed: 4, accel: 5, grip: 4 }, price: 1400, level: 8 },
  { id: "berlinetta", name: "Cherry Pick", blurb: "Engine behind you, road in front. Best in red, quick everywhere.", topSpeed: 37, boostSpeed: 51, accel: 25, turn: 2.5, grip: 0.63, radius: 1.5, reach: 0, weight: 0.45, stats: { speed: 5, accel: 5, grip: 4 }, price: 2000, level: 10 },
  { id: "wedge", name: "Bisect", blurb: "Twelve cylinders in a doorstop. Brutal in a straight line, a handful in a bend.", topSpeed: 40, boostSpeed: 55, accel: 27, turn: 2.2, grip: 0.46, radius: 1.55, reach: 0, weight: 0.6, stats: { speed: 5, accel: 5, grip: 2 }, price: 2900, level: 12 },
  { id: "hypercar", name: "Race Condition", blurb: "Built for the track: glued to the road, with a wing that stands up when you brake. Hates a bump.", topSpeed: 41, boostSpeed: 57, accel: 30, turn: 2.6, grip: 0.76, radius: 1.55, reach: 0, weight: 0.28, stats: { speed: 5, accel: 5, grip: 5 }, price: 4000, level: 14 },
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

/* ---------------- wardrobe ---------------- */

export type WearSlot = "top" | "bottom" | "shoes" | "eyewear" | "accessory";
export type TopStyle = "tee" | "stripe" | "shirt" | "kurta" | "jersey" | "hoodie" | "bomber" | "puffer" | "blazer" | "onesie";
export type BottomStyle = "jeans" | "shorts" | "chinos" | "track" | "skirt";
export type ShoeStyle = "sneakers" | "loafers" | "boots";
export type Eyewear = "none" | "glasses" | "shades";
export type Accessory = "none" | "watch" | "scarf" | "backpack";

export type Garment<T extends string = string> = {
  id: T;
  label: string;
  blurb: string;
  /** Coins at the boutique; 0 for the basics everyone starts with. */
  price: number;
  /** Player level needed to buy it. */
  level: number;
  /** Only comes as part of an outfit set. */
  setOnly?: boolean;
};

export const TOPS: Garment<TopStyle>[] = [
  { id: "tee", label: "Plain tee", blurb: "The one you already own five of.", price: 0, level: 1 },
  { id: "stripe", label: "Striped tee", blurb: "Three stripes, zero merge conflicts.", price: 40, level: 1 },
  { id: "shirt", label: "Button-up shirt", blurb: "Collar, buttons and a pocket for a pen.", price: 70, level: 1 },
  { id: "kurta", label: "Kurta", blurb: "Long, loose and ready for release day.", price: 110, level: 1 },
  { id: "jersey", label: "Football jersey", blurb: "Number 42 on the back. Plays for Team Main.", price: 140, level: 2 },
  { id: "hoodie", label: "Hoodie", blurb: "Hood, drawstrings and a pocket for cold hands.", price: 180, level: 2 },
  { id: "bomber", label: "Bomber jacket", blurb: "Zip front and ribbed cuffs. Ships fast.", price: 280, level: 3 },
  { id: "puffer", label: "Puffer jacket", blurb: "Quilted and warm, for long winter builds.", price: 360, level: 4 },
  { id: "blazer", label: "Blazer and tie", blurb: "Lapels, a tie and a pocket square. Review approved.", price: 520, level: 5 },
  { id: "onesie", label: "Duck onesie", blurb: "Hood with a beak. Explains your code back to you.", price: 0, level: 1, setOnly: true },
];

export const BOTTOMS: Garment<BottomStyle>[] = [
  { id: "jeans", label: "Jeans", blurb: "Turned-up hems, goes with everything.", price: 0, level: 1 },
  { id: "shorts", label: "Shorts", blurb: "For summer sprints.", price: 50, level: 1 },
  { id: "chinos", label: "Chinos", blurb: "Slim and neat, ankles out.", price: 80, level: 1 },
  { id: "track", label: "Track pants", blurb: "Side stripes. Faster, probably.", price: 100, level: 2 },
  { id: "skirt", label: "Skirt", blurb: "A-line, swings when you walk.", price: 120, level: 2 },
];

export const SHOES: Garment<ShoeStyle>[] = [
  { id: "sneakers", label: "Sneakers", blurb: "White soles, well worn.", price: 0, level: 1 },
  { id: "loafers", label: "Loafers", blurb: "Slip on, ship it.", price: 130, level: 2 },
  { id: "boots", label: "Boots", blurb: "Chunky soles for the monsoon.", price: 190, level: 3 },
];

export const EYEWEAR: Garment<Eyewear>[] = [
  { id: "none", label: "None", blurb: "Nothing in the way.", price: 0, level: 1 },
  { id: "glasses", label: "Glasses", blurb: "Square frames. Reads diffs all day.", price: 60, level: 1 },
  { id: "shades", label: "Shades", blurb: "Dark mode for your face.", price: 150, level: 2 },
];

export const ACCESSORIES: Garment<Accessory>[] = [
  { id: "none", label: "None", blurb: "Travel light.", price: 0, level: 1 },
  { id: "watch", label: "Watch", blurb: "Tells you when the build is done.", price: 90, level: 1 },
  { id: "scarf", label: "Scarf", blurb: "One long tail, takes the accent colour.", price: 110, level: 2 },
  { id: "backpack", label: "Backpack", blurb: "Laptop, charger, emergency snacks.", price: 170, level: 2 },
];

export const SHOE_COLORS = [...OUTFIT_COLORS, "#4b3020"];

export const WARDROBE: Record<WearSlot, Garment[]> = { top: TOPS, bottom: BOTTOMS, shoes: SHOES, eyewear: EYEWEAR, accessory: ACCESSORIES };
export const WEAR_SLOTS: WearSlot[] = ["top", "bottom", "shoes", "eyewear", "accessory"];

export type Character = {
  skin: string;
  hairStyle: HairStyle;
  hairColor: string;
  /** Colour of the top; `topStyle` is its cut. */
  top: string;
  topStyle: TopStyle;
  /** Colour of the bottom; `bottomStyle` is its cut. */
  bottom: string;
  bottomStyle: BottomStyle;
  shoes: ShoeStyle;
  shoeColor: string;
  eyewear: Eyewear;
  accessory: Accessory;
  /** Ties, scarves, backpacks, jersey trim and watch faces. */
  accent: string;
  hat: Hat;
  hatColor: string;
};

/** The field of `Character` that holds each slot's garment id. */
const WEAR_FIELD = { top: "topStyle", bottom: "bottomStyle", shoes: "shoes", eyewear: "eyewear", accessory: "accessory" } as const satisfies Record<WearSlot, keyof Character>;

/** A whole look sold as one item. Buying it also unlocks each garment in it for mixing. */
export type OutfitSet = { id: string; label: string; blurb: string; price: number; level: number; look: Partial<Character> };

export const OUTFIT_SETS: OutfitSet[] = [
  {
    id: "open-source",
    label: "Open-source hoodie",
    blurb: "Green hoodie, jeans and a backpack full of side projects.",
    price: 380,
    level: 2,
    look: { topStyle: "hoodie", top: "#2f9e6b", bottomStyle: "jeans", bottom: "#3b7de0", shoes: "sneakers", shoeColor: "#f3ecdd", eyewear: "none", accessory: "backpack", accent: "#262633" },
  },
  {
    id: "all-nighter",
    label: "Hackathon all-nighter",
    blurb: "Puffer, track pants, glasses and headphones. Sleep is a stretch goal.",
    price: 560,
    level: 3,
    look: { topStyle: "puffer", top: "#262633", bottomStyle: "track", bottom: "#6b7388", shoes: "sneakers", shoeColor: "#ff5b23", eyewear: "glasses", accessory: "watch", accent: "#ffd23f", hat: "headphones", hatColor: "#ff5b23" },
  },
  {
    id: "speaker",
    label: "Conference speaker",
    blurb: "Crisp shirt, chinos, loafers, glasses and a scarf. Slides not included.",
    price: 780,
    level: 4,
    look: { topStyle: "shirt", top: "#f3ecdd", bottomStyle: "chinos", bottom: "#6b7388", shoes: "loafers", shoeColor: "#4b3020", eyewear: "glasses", accessory: "scarf", accent: "#ff5b23", hat: "none" },
  },
  {
    id: "duck",
    label: "Rubber-duck onesie",
    blurb: "Head-to-toe duck. The only place to get the onesie.",
    price: 1100,
    level: 5,
    look: { topStyle: "onesie", top: "#ffd23f", bottomStyle: "track", bottom: "#ffd23f", shoes: "sneakers", shoeColor: "#ff5b23", eyewear: "none", accessory: "none", accent: "#ff5b23", hat: "none" },
  },
  {
    id: "maintainer",
    label: "Maintainer suit",
    blurb: "Blazer, tie, pressed chinos, boots and shades. Merges with authority.",
    price: 1500,
    level: 6,
    look: { topStyle: "blazer", top: "#262633", bottomStyle: "chinos", bottom: "#262633", shoes: "boots", shoeColor: "#262633", eyewear: "shades", accessory: "watch", accent: "#b8432f", hat: "none" },
  },
];

/** The id a bought garment or set is stored under in `SaveState.owned`. */
export function wearId(slot: WearSlot | "set", id: string) {
  return `wear:${slot}:${id}`;
}

export function garmentOf(slot: WearSlot, id: string): Garment {
  return WARDROBE[slot].find((garment) => garment.id === id) ?? WARDROBE[slot][0];
}

export function wornIn(character: Character, slot: WearSlot): string {
  return character[WEAR_FIELD[slot]];
}

export function setOwned(set: OutfitSet, owned: string[]): boolean {
  return owned.includes(wearId("set", set.id));
}

/** Free basics are always owned; the rest once bought on their own or as part of a set. */
export function wearOwned(slot: WearSlot, id: string, owned: string[]): boolean {
  const garment = garmentOf(slot, id);
  if (garment.price <= 0 && !garment.setOnly) return true;
  if (owned.includes(wearId(slot, id))) return true;
  return OUTFIT_SETS.some((set) => set.look[WEAR_FIELD[slot]] === id && setOwned(set, owned));
}

/** Slots where the character is trying on something that has not been bought. */
export function unownedWear(character: Character, owned: string[]): WearSlot[] {
  return WEAR_SLOTS.filter((slot) => !wearOwned(slot, wornIn(character, slot), owned));
}

export function wearSlot(character: Character, slot: WearSlot, id: string): Character {
  return { ...character, [WEAR_FIELD[slot]]: garmentOf(slot, id).id };
}

/** Puts unbought garments back on the rail. Returns the same object when everything worn is owned. */
export function ownedLook(character: Character, owned: string[]): Character {
  let look = character;
  for (const slot of unownedWear(character, owned)) look = wearSlot(look, slot, WARDROBE[slot][0].id);
  return look;
}

export function wearingSet(character: Character, set: OutfitSet): boolean {
  return (Object.keys(set.look) as (keyof Character)[]).every((key) => character[key] === set.look[key]);
}

export type Loadout = { car: CarId; paint: string; character: Character };

export const DEFAULT_LOADOUT: Loadout = {
  car: "hatch",
  paint: PAINTS[0],
  character: {
    skin: SKINS[1],
    hairStyle: "short",
    hairColor: HAIR_COLORS[1],
    top: OUTFIT_COLORS[3],
    topStyle: "tee",
    bottom: OUTFIT_COLORS[7],
    bottomStyle: "jeans",
    shoes: "sneakers",
    shoeColor: OUTFIT_COLORS[7],
    eyewear: "none",
    accessory: "none",
    accent: OUTFIT_COLORS[0],
    hat: "cap",
    hatColor: OUTFIT_COLORS[0],
  },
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
      // Loadouts saved before the wardrobe have no garment fields: they get the free basics they wore.
      topStyle: oneOf(c.topStyle, TOPS.map((garment) => garment.id), d.character.topStyle),
      bottom: hex(c.bottom, d.character.bottom),
      bottomStyle: oneOf(c.bottomStyle, BOTTOMS.map((garment) => garment.id), d.character.bottomStyle),
      shoes: oneOf(c.shoes, SHOES.map((garment) => garment.id), d.character.shoes),
      shoeColor: hex(c.shoeColor, d.character.shoeColor),
      eyewear: oneOf(c.eyewear, EYEWEAR.map((garment) => garment.id), d.character.eyewear),
      accessory: oneOf(c.accessory, ACCESSORIES.map((garment) => garment.id), d.character.accessory),
      accent: hex(c.accent, d.character.accent),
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
