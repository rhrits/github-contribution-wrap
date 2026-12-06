import type { QualityTier } from "./types";

type NavigatorWithMemory = Navigator & { deviceMemory?: number };

export function detectTier(): QualityTier {
  if (typeof navigator === "undefined") return "high";
  const nav = navigator as NavigatorWithMemory;
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  if (cores <= 4 || memory <= 4) return "low";
  return "high";
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function maxPixelRatio(tier: QualityTier) {
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.min(dpr, tier === "low" ? 1 : 1.5);
}

/**
 * Drops the pixel ratio in 0.25 steps when the rolling frame time stays above budget.
 * Never climbs back up: oscillating resolution is more noticeable than a slightly soft frame.
 */
export class AdaptiveResolution {
  private sum = 0;
  private frames = 0;
  private cooldown = 90;

  constructor(
    public ratio: number,
    private readonly floor = 0.75,
    private readonly budgetMs = 22,
  ) {}

  /** Returns the new ratio when it changed, otherwise null. */
  sample(frameMs: number): number | null {
    if (this.cooldown > 0) {
      this.cooldown -= 1;
      return null;
    }
    this.sum += Math.min(frameMs, 100);
    this.frames += 1;
    if (this.frames < 60) return null;
    const average = this.sum / this.frames;
    this.sum = 0;
    this.frames = 0;
    if (average > this.budgetMs && this.ratio > this.floor) {
      this.ratio = Math.max(this.floor, this.ratio - 0.25);
      this.cooldown = 60;
      return this.ratio;
    }
    return null;
  }
}
