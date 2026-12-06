/** Ember Almanac palettes. `heat` is the 5-step contribution ramp (level 0 → 4); this is each ink set's own ramp. The app applies a HeatScheme on top (GitHub green by default). */

export type Palette = {
  id: string;
  name: string;
  dark: boolean;
  /** Card base (paper stock, or night stock on dark palettes). */
  bg: string;
  /** Slightly deeper shade of the base for panels, folds and gradients. */
  bgShade: string;
  /** Primary text colour on `bg`. */
  ink: string;
  /** Muted text on `bg` (still AA for body sizes). */
  inkSoft: string;
  /** Four riso accent inks. accents[0] is the hero accent. Fill colours: put `onAccent` text on them. */
  accents: [string, string, string, string];
  /** Text colour to place on top of any accent fill. */
  onAccent: string;
  /** An accent that is safe to use as text on `bg`. */
  accentText: string;
  heat: [string, string, string, string, string];
  /** Text colour for labels drawn on heat levels 3-4. */
  onHeat: string;
  /** Glass pane tint (rgba). */
  glassTint: string;
  /** Fire ramp, hottest first, last stop is transparent smoke. */
  fire: string[];
  /** Which HeatScheme is applied (set by `withHeat`). */
  heatId?: string;
};

const FIRE = ["#fff7d6", "#ffd23f", "#ff8a00", "#ff3d00", "#a1003a", "rgba(40,0,60,0)"];

export const PALETTES: Palette[] = [
  {
    id: "almanac-day",
    name: "Almanac Day",
    dark: false,
    bg: "#F3ECDD",
    bgShade: "#E7DCC6",
    ink: "#1F1A2E",
    inkSoft: "#6B5A47",
    accents: ["#FF5B23", "#FF48B0", "#3255A4", "#FFD23F"],
    onAccent: "#1F1A2E",
    accentText: "#B23A0B",
    heat: ["#E4DACA", "#FFC56B", "#FF8A3D", "#E8432E", "#7A1E3A"],
    onHeat: "#F3ECDD",
    glassTint: "rgba(255,255,255,0.30)",
    fire: FIRE,
  },
  {
    id: "soot-night",
    name: "Soot Night",
    dark: true,
    bg: "#17131F",
    bgShade: "#221C2D",
    ink: "#F3ECDD",
    inkSoft: "#B5A894",
    accents: ["#FF7A2F", "#FF6FB5", "#7FA8FF", "#FFD23F"],
    onAccent: "#17131F",
    accentText: "#FF7A2F",
    heat: ["#2A2433", "#5C2A2E", "#B23A26", "#FF7A2F", "#FFD98A"],
    onHeat: "#17131F",
    glassTint: "rgba(23,19,31,0.38)",
    fire: FIRE,
  },
  {
    id: "cyanotype",
    name: "Cyanotype",
    dark: true,
    bg: "#1E3A8A",
    bgShade: "#19317A",
    ink: "#F4EFE3",
    inkSoft: "#B9C8EE",
    accents: ["#FFD23F", "#9EC5FF", "#FF6FB5", "#FFFFFF"],
    onAccent: "#14265C",
    accentText: "#FFD23F",
    heat: ["#24439A", "#3E63C9", "#7FA6F0", "#C9DCFF", "#FFF6D6"],
    onHeat: "#14265C",
    glassTint: "rgba(20,38,92,0.36)",
    fire: ["#ffffff", "#fff6d6", "#ffd23f", "#9ec5ff", "#3e63c9", "rgba(20,38,92,0)"],
  },
  {
    id: "bubblegum-riso",
    name: "Bubblegum Riso",
    dark: false,
    bg: "#FBE9EF",
    bgShade: "#F3DDE6",
    ink: "#2A1838",
    inkSoft: "#6E4A66",
    accents: ["#FF48B0", "#C2185B", "#3255A4", "#FFD23F"],
    onAccent: "#2A1838",
    accentText: "#C2185B",
    heat: ["#F3DDE6", "#FFB3D1", "#FF6FA8", "#C2185B", "#6E1557"],
    onHeat: "#FBE9EF",
    glassTint: "rgba(255,255,255,0.32)",
    fire: ["#fff7d6", "#ffd23f", "#ff6fa8", "#c2185b", "#6e1557", "rgba(42,24,56,0)"],
  },
  {
    id: "tide-glass",
    name: "Tide Glass",
    dark: false,
    bg: "#E6F2F1",
    bgShade: "#D6E8EA",
    ink: "#0F2A3A",
    inkSoft: "#46626F",
    accents: ["#19B5C9", "#FFB23F", "#9C7BEA", "#08697F"],
    onAccent: "#0F2A3A",
    accentText: "#08697F",
    heat: ["#D6E8EA", "#9ED8E6", "#3FA9D6", "#2463B8", "#1B2A6B"],
    onHeat: "#E6F2F1",
    glassTint: "rgba(255,255,255,0.34)",
    fire: ["#ffffff", "#fff0c2", "#ffb23f", "#19b5c9", "#2463b8", "rgba(27,42,107,0)"],
  },
];

export const DEFAULT_PALETTE = PALETTES[0];

export function paletteById(id: string | null | undefined) {
  return PALETTES.find((palette) => palette.id === id) ?? DEFAULT_PALETTE;
}

/**
 * Heatmap colour schemes, independent of the ink set. `light`/`dark` are levels 1-4 for light and
 * dark paper; level 0 (an empty day) always comes from the ink set so cells sit on the page.
 */
export type HeatScheme = { id: string; name: string; light: [string, string, string, string]; dark: [string, string, string, string] };

export const HEAT_SCHEMES: HeatScheme[] = [
  { id: "github", name: "GitHub green", light: ["#9BE9A8", "#40C463", "#30A14E", "#216E39"], dark: ["#0E4429", "#006D32", "#26A641", "#39D353"] },
  { id: "forest", name: "Deep forest", light: ["#A9D8B0", "#4E9F68", "#1F6B41", "#0B3B24"], dark: ["#12382A", "#1B5E3F", "#2E8B57", "#7BD389"] },
  { id: "lime", name: "Lime pop", light: ["#E0F58A", "#B5E61D", "#6DBE00", "#2F6B00"], dark: ["#33450A", "#5C8A00", "#9BE400", "#E3FF7A"] },
  { id: "mint", name: "Aurora mint", light: ["#B5F0DA", "#5FD9B0", "#1FA381", "#0D5E55"], dark: ["#12403A", "#1F6B55", "#2FB387", "#8CF5CB"] },
  { id: "ember", name: "Ember", light: ["#FFC56B", "#FF8A3D", "#E8432E", "#7A1E3A"], dark: ["#5C2A2E", "#B23A26", "#FF7A2F", "#FFD98A"] },
  { id: "ocean", name: "Ocean", light: ["#A9D6F5", "#4FA3E3", "#1F6FC4", "#143A82"], dark: ["#12305C", "#1F5AA8", "#3F8FE8", "#A6D2FF"] },
  { id: "grape", name: "Grape", light: ["#D9C2F7", "#A97BEA", "#7440C9", "#431C82"], dark: ["#2E1B52", "#5A2EA6", "#8E5CF0", "#D2B8FF"] },
  { id: "rose", name: "Rose", light: ["#FFB3D1", "#FF6FA8", "#C2185B", "#6E1557"], dark: ["#4A1535", "#8F1F5C", "#E0438C", "#FFB3D1"] },
  { id: "sunshine", name: "Sunshine", light: ["#FFE9A0", "#FFC93F", "#F08A00", "#9C4A00"], dark: ["#4A3208", "#8A5A00", "#E0A100", "#FFE27A"] },
  { id: "mono", name: "Ink", light: ["#C9C3BC", "#8F8982", "#55504C", "#1F1A2E"], dark: ["#3A3742", "#6B6875", "#A9A6B2", "#F3ECDD"] },
];

/** "ink-set" keeps the palette's own ramp. */
export const HEAT_FROM_PALETTE = "ink-set";
export const DEFAULT_HEAT_ID = "github";

export function heatRamp(palette: Palette, heatId: string | null | undefined): Palette["heat"] {
  if (heatId === HEAT_FROM_PALETTE) return palette.heat;
  const scheme = HEAT_SCHEMES.find((item) => item.id === heatId) ?? HEAT_SCHEMES[0];
  const steps = palette.dark ? scheme.dark : scheme.light;
  return [palette.heat[0], ...steps];
}

/** The palette with a heat scheme applied. Returns the same object for the same inputs. */
const heatCache = new Map<string, Palette>();
export function withHeat(palette: Palette, heatId: string | null | undefined): Palette {
  const id = heatId === HEAT_FROM_PALETTE ? HEAT_FROM_PALETTE : (HEAT_SCHEMES.find((item) => item.id === heatId) ?? HEAT_SCHEMES[0]).id;
  const key = `${palette.id}|${id}`;
  let out = heatCache.get(key);
  if (!out) {
    out = { ...palette, heat: heatRamp(palette, id), heatId: id };
    heatCache.set(key, out);
  }
  return out;
}
