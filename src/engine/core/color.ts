/** Tiny colour toolkit for palette maths (hex / rgb() / rgba() in, rgba() strings out). */

export type RGBA = [number, number, number, number];

const cache = new Map<string, RGBA>();

export function parseColor(color: string): RGBA {
  const hit = cache.get(color);
  if (hit) return hit;
  let out: RGBA = [0, 0, 0, 1];
  const c = color.trim();
  if (c.startsWith("#")) {
    let hex = c.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((ch) => ch + ch).join("");
    const n = parseInt(hex.slice(0, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    out = [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
  } else {
    const m = c.match(/rgba?\(([^)]+)\)/i);
    if (m) {
      const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      out = [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
    }
  }
  cache.set(color, out);
  return out;
}

export function rgba([r, g, b, a]: RGBA) {
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${Math.round(a * 1000) / 1000})`;
}

/** Same colour with a new alpha (multiplied with the colour's own alpha). */
export function alpha(color: string, a: number) {
  const [r, g, b, a0] = parseColor(color);
  return rgba([r, g, b, a0 * Math.max(0, Math.min(1, a))]);
}

export function mix(a: string, b: string, p: number) {
  const x = parseColor(a);
  const y = parseColor(b);
  const q = Math.max(0, Math.min(1, p));
  return rgba([x[0] + (y[0] - x[0]) * q, x[1] + (y[1] - x[1]) * q, x[2] + (y[2] - x[2]) * q, x[3] + (y[3] - x[3]) * q]);
}

/** Relative luminance-ish 0..1 (perceptual weights, no gamma). */
export function luma(color: string) {
  const [r, g, b] = parseColor(color);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** Sample a list of colour stops at 0..1. */
export function ramp(stops: readonly string[], p: number) {
  if (stops.length === 1) return stops[0];
  const q = Math.max(0, Math.min(1, p)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(q));
  return mix(stops[i], stops[i + 1], q - i);
}

/** Whichever of two colours contrasts more with `bg`. */
export function contrastOn(bg: string, light: string, dark: string) {
  const l = luma(bg);
  return Math.abs(l - luma(light)) >= Math.abs(l - luma(dark)) ? light : dark;
}
