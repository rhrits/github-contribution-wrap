/** Motion language primitives. All functions are pure and seekable (closed-form in time). */

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
/** Progress 0..1 of `t` through the window [start, start + duration]. */
export const span = (t: number, start: number, duration: number) => clamp((t - start) / duration);

export function bezier(x1: number, y1: number, x2: number, y2: number) {
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i += 1) {
      const cx = 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3 - x;
      const d = 3 * x1 * (1 - t) ** 2 + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
      if (Math.abs(d) < 1e-6) break;
      t -= cx / d;
    }
    return 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  };
}

/** The default "premium" ease. */
export const easeOutExpo = bezier(0.16, 1, 0.3, 1);
export const easeInOut = bezier(0.65, 0, 0.35, 1);
export const easeOutBack = (p: number) => {
  const c = 1.70158;
  const q = clamp(p) - 1;
  return 1 + (c + 1) * q ** 3 + c * q ** 2;
};

/** Damped spring 0 → 1 with overshoot. `t` is seconds since the move started. */
export function spring(t: number, { k = 180, c = 12 }: { k?: number; c?: number } = {}) {
  if (t <= 0) return 0;
  const w0 = Math.sqrt(k);
  const z = Math.min(0.999, c / (2 * w0));
  const wd = w0 * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
}

/** Named durations (seconds) so every card moves with the same rhythm. */
export const MOTION = {
  rise: 0.6,
  riseStagger: 0.03,
  cascadePerChar: 0.04,
  cascadeMax: 0.9,
  odometer: 1.4,
  slap: 0.38,
  breath: 2.4,
  /** Every card must be fully settled by this time (seconds after it starts). */
  settle: 2.6,
} as const;
