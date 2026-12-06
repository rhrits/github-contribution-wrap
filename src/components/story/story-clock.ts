import { getAudio } from "@/lib/audio";

/**
 * The story's playhead. While music plays (unmuted, actually advancing) it follows the audio clock
 * so visuals and soundtrack stay locked; otherwise it runs on performance.now(). Switching between
 * the two rebases on the last reported time, so the playhead never jumps.
 */
export class StoryClock {
  private running = false;
  private base = 0;
  private perfAt = 0;
  private delta: number | null = null;
  private source: "perf" | "audio" = "perf";
  private lastPos = -1;
  private lastPosAt = 0;
  private last = 0;
  /** Whether the audio clock may drive the playhead (music was started by the story). */
  followAudio = false;

  get isRunning() {
    return this.running;
  }

  now(): number {
    if (!this.running) return this.base;
    const perfNow = performance.now();
    let pos: number | null = null;
    if (this.followAudio) {
      const audio = getAudio();
      if (!audio.isMuted() && audio.isPlaying()) pos = audio.position();
    }
    if (pos !== null) {
      if (pos !== this.lastPos) {
        this.lastPos = pos;
        this.lastPosAt = perfNow;
      } else if (perfNow - this.lastPosAt > 250) {
        // The audio clock is frozen (context suspended or still starting): don't stall the story.
        pos = null;
      }
    }
    const source = pos !== null ? "audio" : "perf";
    if (source !== this.source) {
      this.source = source;
      this.base = this.last;
      this.perfAt = perfNow;
      this.delta = null;
    }
    let t: number;
    if (pos !== null) {
      if (this.delta === null) this.delta = this.base - pos;
      t = pos + this.delta;
    } else {
      t = this.base + (perfNow - this.perfAt) / 1000;
    }
    this.last = t;
    return t;
  }

  seek(t: number) {
    this.base = t;
    this.last = t;
    this.perfAt = performance.now();
    this.delta = null;
  }

  play() {
    if (this.running) return;
    this.running = true;
    this.seek(this.base);
  }

  pause() {
    if (!this.running) return;
    this.base = this.now();
    this.last = this.base;
    this.running = false;
  }
}
