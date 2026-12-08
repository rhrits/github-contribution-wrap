import { playSfx, type SfxKind, type Tuning } from "./sfx";
import { createMaster, createSession, scheduleScore, type Master, type Session } from "./synth";
import type { Score } from "./types";
import { PENTA_MAJOR } from "./vibes";

export interface AudioController {
  /** Call inside a user gesture: creates/resumes the AudioContext and opts iOS out of the silent switch. */
  unlock(): Promise<void>;
  /** Replaces whatever is playing with a short crossfade. Before unlock() the score waits and starts on unlock. */
  play(score: Score, o?: { loop?: boolean }): void;
  stop(): void;
  isPlaying(): boolean;
  /** Seconds since the current play() started, output-latency compensated; null when stopped. */
  position(): number | null;
  /** Persisted in localStorage "wrap:sound". Muting suspends output without losing position. */
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  subscribe(listener: () => void): () => void;
  /** No-ops when muted or locked; pitched to the playing score; throttled. */
  sfx: {
    pickup(level: number): void;
    combo(multiplier: number): void;
    miss(): void;
    gate(): void;
    boost(): void;
    fanfare(): void;
    tap(): void;
    zap(): void;
    splat(): void;
    coin(): void;
    thunder(): void;
    ouch(): void;
    prop(): void;
    wind(): void;
    chute(): void;
    punch(heavy: boolean): void;
    bell(): void;
    splash(): void;
  };
}

const STORAGE_KEY = "wrap:sound";
const LOOKAHEAD_SEC = 0.2;
const TICK_MS = 25;
const START_DELAY = 0.08;
const CROSSFADE = 0.08;

/** Minimum spacing between two effects of the same kind, seconds. */
const SFX_GAP: Record<SfxKind, number> = {
  pickup: 0.035,
  combo: 0.12,
  miss: 0.15,
  gate: 0.1,
  boost: 0.25,
  fanfare: 1,
  tap: 0.03,
  zap: 0.05,
  splat: 0.08,
  coin: 0.2,
  thunder: 1.5,
  ouch: 0.25,
  prop: 0.6,
  wind: 0.5,
  chute: 0.3,
  punch: 0.05,
  bell: 0.5,
  splash: 0.2,
};

type Playback = {
  score: Score;
  loop: boolean;
  session: Session;
  t0: number;
  /** Start time of the current loop pass. */
  passT0: number;
  cursor: number;
  timer: ReturnType<typeof setInterval>;
};

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };
type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

class WebAudioController implements AudioController {
  private ctx: AudioContext | null = null;
  private master: Master | null = null;
  private sfxBus: GainNode | null = null;
  private muted: boolean | null = null;
  private current: Playback | null = null;
  private pending: { score: Score; loop: boolean } | null = null;
  private resumeOnVisible = false;
  private listeners = new Set<() => void>();
  private lastSfx: Partial<Record<SfxKind, number>> = {};
  private pickupChain = { count: 0, at: -1 };

  readonly sfx: AudioController["sfx"] = {
    pickup: (level) => {
      const ctx = this.ready();
      if (!ctx) return;
      const now = ctx.currentTime;
      this.pickupChain.count = now - this.pickupChain.at < 0.7 ? Math.min(this.pickupChain.count + 1, 7) : 0;
      this.pickupChain.at = now;
      this.fire("pickup", Math.max(0, Math.min(4, level)) + this.pickupChain.count);
    },
    combo: (multiplier) => this.fire("combo", multiplier),
    miss: () => this.fire("miss"),
    gate: () => this.fire("gate"),
    boost: () => this.fire("boost"),
    fanfare: () => this.fire("fanfare"),
    tap: () => this.fire("tap"),
    zap: () => this.fire("zap"),
    splat: () => this.fire("splat"),
    coin: () => this.fire("coin"),
    thunder: () => this.fire("thunder"),
    ouch: () => this.fire("ouch"),
    prop: () => this.fire("prop"),
    wind: () => this.fire("wind"),
    chute: () => this.fire("chute"),
    punch: (heavy) => this.fire("punch", heavy ? 1 : 0),
    bell: () => this.fire("bell"),
    splash: () => this.fire("splash"),
  };

  async unlock(): Promise<void> {
    if (typeof window === "undefined") return;
    // Everything up to the first await runs synchronously inside the gesture, which iOS requires.
    const nav = navigator as AudioSessionNavigator;
    try {
      if (nav.audioSession && nav.audioSession.type !== "playback") nav.audioSession.type = "playback";
    } catch {
      // Not settable in this browser.
    }
    const ctx = this.ensureContext();
    if (!ctx) return;
    // A one-frame buffer started inside the gesture unlocks output on older iOS releases.
    const blip = new AudioBufferSourceNode(ctx, { buffer: ctx.createBuffer(1, 1, ctx.sampleRate) });
    blip.connect(ctx.destination);
    blip.start();
    if (!this.isMuted() && ctx.state !== "running") {
      try {
        await ctx.resume();
      } catch {
        // Stays suspended; the next gesture retries.
      }
    }
    if (this.pending) {
      const { score, loop } = this.pending;
      this.pending = null;
      this.start(score, loop);
    }
    this.emit();
  }

  play(score: Score, o?: { loop?: boolean }): void {
    const loop = o?.loop ?? false;
    if (!this.ctx) {
      this.pending = { score, loop };
      this.emit();
      return;
    }
    this.start(score, loop);
    this.emit();
  }

  stop(): void {
    this.pending = null;
    this.release();
    this.emit();
  }

  isPlaying(): boolean {
    return this.current !== null;
  }

  position(): number | null {
    const ctx = this.ctx;
    const cur = this.current;
    if (!ctx || !cur) return null;
    const latency = (ctx.outputLatency || 0) || (ctx.baseLatency || 0);
    return Math.max(0, ctx.currentTime - cur.t0 - latency);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      window.localStorage.setItem(STORAGE_KEY, muted ? "off" : "on");
    } catch {
      // Private mode or storage disabled: keep the in-memory value.
    }
    const ctx = this.ctx;
    if (ctx) {
      if (muted) ctx.suspend().catch(() => undefined);
      else if (document.visibilityState !== "hidden") ctx.resume().catch(() => undefined);
    }
    this.emit();
  }

  isMuted(): boolean {
    if (this.muted === null) {
      let stored: string | null = null;
      try {
        stored = typeof window === "undefined" ? null : window.localStorage.getItem(STORAGE_KEY);
      } catch {
        stored = null;
      }
      this.muted = stored === "off";
    }
    return this.muted;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ------------------------------------------------------------------ internals

  private emit() {
    for (const l of [...this.listeners]) l();
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor({ latencyHint: "interactive" });
    this.ctx = ctx;
    this.master = createMaster(ctx);
    this.sfxBus = new GainNode(ctx, { gain: 0.8 });
    this.sfxBus.connect(this.master.input);
    // Safari reports a non-standard "interrupted" state (calls, Siri); it recovers on the next unlock().
    ctx.addEventListener("statechange", () => this.emit());
    document.addEventListener("visibilitychange", this.onVisibility);
    return ctx;
  }

  private onVisibility = () => {
    const ctx = this.ctx;
    if (!ctx) return;
    if (document.visibilityState === "hidden") {
      if (ctx.state === "running") {
        this.resumeOnVisible = true;
        ctx.suspend().catch(() => undefined);
      }
    } else if (this.resumeOnVisible) {
      this.resumeOnVisible = false;
      if (!this.isMuted()) ctx.resume().catch(() => undefined);
    }
  };

  private ready(): AudioContext | null {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || this.isMuted()) return null;
    return ctx;
  }

  private fire(kind: SfxKind, arg = 0) {
    const ctx = this.ready();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const last = this.lastSfx[kind];
    if (last !== undefined && now - last < SFX_GAP[kind]) return;
    this.lastSfx[kind] = now;
    const score = this.current?.score ?? this.pending?.score;
    const tuning: Tuning = score ? { rootPc: score.rootPc, pentatonic: score.pentatonic } : { rootPc: 0, pentatonic: PENTA_MAJOR };
    playSfx(ctx, this.sfxBus, tuning, kind, arg);
  }

  private start(score: Score, loop: boolean) {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    this.release();
    const session = createSession(ctx, master.input, score);
    const t0 = ctx.currentTime + START_DELAY;
    session.bus.gain.setValueAtTime(0, ctx.currentTime);
    session.bus.gain.linearRampToValueAtTime(1, t0 + 0.02);
    const playback: Playback = { score, loop, session, t0, passT0: t0, cursor: 0, timer: setInterval(() => tick(), TICK_MS) };
    const lengthSec = score.lengthBeats * session.spb;
    // "A Tale of Two Clocks": a coarse JS timer feeds a short audio-clock horizon.
    const tick = () => {
      for (;;) {
        const horizon = Math.min((ctx.currentTime + LOOKAHEAD_SEC - playback.passT0) / session.spb, score.lengthBeats);
        if (horizon > playback.cursor) {
          scheduleScore(ctx, session, score, playback.passT0, playback.cursor, horizon);
          playback.cursor = horizon;
        }
        if (playback.cursor < score.lengthBeats) return;
        if (!playback.loop) {
          if (ctx.currentTime >= playback.passT0 + lengthSec + 0.1 && this.current === playback) {
            this.release();
            this.emit();
          }
          return;
        }
        playback.passT0 += lengthSec;
        playback.cursor = 0;
      }
    };
    this.current = playback;
    tick();
  }

  private release() {
    const cur = this.current;
    this.current = null;
    if (!cur || !this.ctx) return;
    clearInterval(cur.timer);
    const now = this.ctx.currentTime;
    const g = cur.session.bus.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + CROSSFADE);
    setTimeout(() => cur.session.dispose(), (CROSSFADE + 0.5) * 1000);
  }
}

let instance: WebAudioController | null = null;

/** Lazy singleton. Never touches `window` until a method is called. */
export function getAudio(): AudioController {
  instance ??= new WebAudioController();
  return instance;
}
