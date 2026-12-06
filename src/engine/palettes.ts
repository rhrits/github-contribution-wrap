/** Ember Almanac palettes. `heat` is the 5-step contribution ramp (level 0 → 4); never GitHub green. */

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
