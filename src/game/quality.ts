import type { QualityTier } from "./types";

type NavigatorWithMemory = Navigator & { deviceMemory?: number };

/** Phones and tablets: a touch screen with no hover, or a mobile browser. */
function isHandheld(nav: Navigator) {
  const coarse = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  return coarse || /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || "");
}

/**
 * "low" for anything handheld and for small laptops. Core and memory counts alone miss phones: most
 * report eight cores and browsers cap the reported memory at 8 GB, yet their GPUs are a fraction of a laptop's.
 */
export function detectTier(): QualityTier {
  if (typeof navigator === "undefined") return "high";
  const nav = navigator as NavigatorWithMemory;
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  if (cores <= 4 || memory <= 4 || isHandheld(nav)) return "low";
  return "high";
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The pixel ratio the game starts at. */
export function maxPixelRatio(tier: QualityTier) {
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.min(dpr, tier === "low" ? 1 : 1.5);
}

/** The sharpest the game may get once it has shown it has frames to spare. */
export function peakPixelRatio(tier: QualityTier) {
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.min(dpr, tier === "low" ? 1.25 : 2);
}

/** Averages frame times over about a second, skipping the frames just after a change. */
class FrameWindow {
  private sum = 0;
  private frames = 0;
  private cooldown = 90;

  /** The average frame time when a window just closed, otherwise null. */
  push(frameMs: number): number | null {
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
    return average;
  }

  rest(frames: number) {
    this.cooldown = frames;
    this.sum = 0;
    this.frames = 0;
  }
}

/**
 * Steps a quality level down when the rolling frame time stays above budget, and back up, slowly, after a
 * run of windows with room to spare. A step up that has to be undone straight away doubles the wait before
 * the next try, so a device that cannot hold the higher level settles instead of oscillating.
 */
class Governor {
  private readonly window = new FrameWindow();
  private calm = 0;
  private patience = 6;
  private sinceRaise = 99;

  constructor(
    public level: number,
    private readonly floor: number,
    private readonly peak: number,
    private readonly step: number,
    private readonly budgetMs: number,
  ) {}

  get atFloor() {
    return this.level <= this.floor;
  }

  /** `hold` keeps the level from dropping (another governor still has room to give). Returns the new level when it changed. */
  sample(frameMs: number, hold = false): number | null {
    const average = this.window.push(frameMs);
    if (average === null) return null;
    this.sinceRaise += 1;
    if (average > this.budgetMs) {
      this.calm = 0;
      if (hold || this.level <= this.floor) return null;
      if (this.sinceRaise <= 3) this.patience = Math.min(120, this.patience * 2);
      this.level = Math.max(this.floor, this.level - this.step);
      this.window.rest(60);
      return this.level;
    }
    // Room to spare: comfortably inside a 60 Hz frame.
    if (average < Math.min(18.5, this.budgetMs * 0.8)) this.calm += 1;
    else this.calm = 0;
    if (this.calm >= this.patience && this.level < this.peak) {
      this.calm = 0;
      this.sinceRaise = 0;
      this.level = Math.min(this.peak, this.level + this.step);
      this.window.rest(60);
      return this.level;
    }
    return null;
  }
}

/** The renderer's pixel ratio: 0.25 steps between `floor` and `peak`, starting at `ratio`. */
export class AdaptiveResolution {
  private readonly governor: Governor;

  constructor(ratio: number, floor = 0.75, peak = ratio, budgetMs = 22) {
    this.governor = new Governor(ratio, Math.min(floor, ratio), Math.max(peak, ratio), 0.25, budgetMs);
  }

  get ratio() {
    return this.governor.level;
  }

  /** True once there is no resolution left to give up. */
  get atFloor() {
    return this.governor.atFloor;
  }

  /** Returns the new ratio when it changed, otherwise null. */
  sample(frameMs: number): number | null {
    return this.governor.sample(frameMs);
  }
}

/**
 * The draw distance as a share of the full one. It only starts shrinking (fog and streaming radius
 * together) after the resolution has reached its floor, and creeps back out when frames are cheap again.
 */
export class AdaptiveRange {
  private readonly governor: Governor;

  constructor(tier: QualityTier) {
    this.governor = new Governor(1, tier === "low" ? 0.7 : 0.82, 1, 0.06, tier === "low" ? 24 : 22);
  }

  get scale() {
    return this.governor.level;
  }

  /** Returns the new scale when it changed, otherwise null. */
  sample(frameMs: number, resolutionAtFloor: boolean): number | null {
    return this.governor.sample(frameMs, !resolutionAtFloor);
  }
}
