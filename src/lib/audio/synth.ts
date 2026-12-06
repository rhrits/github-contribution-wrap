import { mulberry32 } from "@/engine/rng";
import type { Note, Score } from "./types";
import { VIBE_DEFS, type VibeDef } from "./vibes";

/**
 * Hand-written Web Audio voices. Everything takes a `BaseAudioContext`, so the same scheduling code
 * drives the live `AudioContext` and the `OfflineAudioContext` used for video export. Nodes, buffers
 * and periodic waves belong to one context, hence the per-context caches.
 */

export const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);

type Cache = {
  noise?: AudioBuffer;
  metal?: AudioBuffer;
  crackle?: AudioBuffer;
  pulse?: PeriodicWave;
  impulses: Map<number, AudioBuffer>;
};
const caches = new WeakMap<BaseAudioContext, Cache>();

function cache(ctx: BaseAudioContext): Cache {
  let c = caches.get(ctx);
  if (!c) {
    c = { impulses: new Map() };
    caches.set(ctx, c);
  }
  return c;
}

/** Deterministic white noise so two exports of the same score are identical. */
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const c = cache(ctx);
  if (!c.noise) {
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    const r = mulberry32(7);
    for (let i = 0; i < d.length; i += 1) d[i] = r() * 2 - 1;
    c.noise = b;
  }
  return c.noise;
}

/** Short looped noise: the metallic "periodic noise" of 8-bit consoles. */
function metalBuffer(ctx: BaseAudioContext): AudioBuffer {
  const c = cache(ctx);
  if (!c.metal) {
    const b = ctx.createBuffer(1, 93, ctx.sampleRate);
    const d = b.getChannelData(0);
    const r = mulberry32(93);
    for (let i = 0; i < d.length; i += 1) d[i] = r() < 0.5 ? -1 : 1;
    c.metal = b;
  }
  return c.metal;
}

function crackleBuffer(ctx: BaseAudioContext): AudioBuffer {
  const c = cache(ctx);
  if (!c.crackle) {
    const len = ctx.sampleRate * 4;
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    const r = mulberry32(33);
    for (let i = 0; i < len; i += 1) {
      d[i] = (r() * 2 - 1) * 0.02;
      if (r() < 6 / ctx.sampleRate) {
        const amp = 0.25 + r() * 0.75;
        const width = 2 + Math.floor(r() * 24);
        for (let k = 0; k < width && i + k < len; k += 1) d[i + k] += amp * (1 - k / width) * (k % 2 ? -1 : 1);
      }
    }
    c.crackle = b;
  }
  return c.crackle;
}

function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const c = cache(ctx);
  const key = Math.round(seconds * 10);
  let b = c.impulses.get(key);
  if (!b) {
    const len = Math.max(1, Math.floor((key / 10) * ctx.sampleRate));
    b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const d = b.getChannelData(ch);
      const r = mulberry32(101 + ch);
      for (let i = 0; i < len; i += 1) d[i] = (r() * 2 - 1) * (1 - i / len) ** 3.2;
    }
    c.impulses.set(key, b);
  }
  return b;
}

/** 25% duty pulse, the classic NES lead tone. */
function pulseWave(ctx: BaseAudioContext): PeriodicWave {
  const c = cache(ctx);
  if (!c.pulse) {
    const n = 48;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k += 1) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.25);
    c.pulse = ctx.createPeriodicWave(real, imag);
  }
  return c.pulse;
}

// ---------------------------------------------------------------- master + session

export type Master = { input: GainNode; out: GainNode };

/** Sum → subsonic cut → glue compressor → fast limiter → destination. */
export function createMaster(ctx: BaseAudioContext): Master {
  const input = new GainNode(ctx, { gain: 0.6 });
  const hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: 28, Q: 0.7 });
  const glue = new DynamicsCompressorNode(ctx, { threshold: -18, knee: 8, ratio: 3, attack: 0.012, release: 0.22 });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.1 });
  const out = new GainNode(ctx, { gain: 0.9 });
  input.connect(hp).connect(glue).connect(limiter).connect(out).connect(ctx.destination);
  return { input, out };
}

export type Session = {
  def: VibeDef;
  spb: number;
  /** Whole-session level, used for crossfades. */
  bus: GainNode;
  music: GainNode;
  /** Sidechained group (bass, pads): dips on every kick. */
  duck: GainNode;
  verb: GainNode;
  echo: GainNode;
  dispose(): void;
};

export function createSession(ctx: BaseAudioContext, dest: AudioNode, score: Score): Session {
  const def = VIBE_DEFS[score.vibe];
  const spb = 60 / score.bpm;
  const bus = new GainNode(ctx, { gain: 1 });
  const music = new GainNode(ctx, { gain: 1 });
  const duck = new GainNode(ctx, { gain: 1 });
  duck.connect(music).connect(bus).connect(dest);

  const verb = new GainNode(ctx, { gain: def.reverbSend });
  verb
    .connect(new BiquadFilterNode(ctx, { type: "highpass", frequency: 220 }))
    .connect(new ConvolverNode(ctx, { buffer: impulse(ctx, def.reverbSec) }))
    .connect(bus);

  const echo = new GainNode(ctx, { gain: def.delaySend });
  const delay = new DelayNode(ctx, { maxDelayTime: 4, delayTime: Math.min(3.9, def.delayBeats * spb) });
  const damp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 3200 });
  const feedback = new GainNode(ctx, { gain: def.delayFeedback });
  echo.connect(delay).connect(damp).connect(feedback).connect(delay);
  damp.connect(new BiquadFilterNode(ctx, { type: "highpass", frequency: 260 })).connect(bus);

  return {
    def,
    spb,
    bus,
    music,
    duck,
    verb,
    echo,
    dispose() {
      feedback.disconnect();
      bus.disconnect();
    },
  };
}

// ---------------------------------------------------------------- envelope + routing helpers

/** Linear attack then exponential-ish decay (setTarget never needs a non-zero target). */
function perc(p: AudioParam, t: number, peak: number, attack: number, decay: number) {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(0, t + attack, decay / 5);
}

/** `releaseAt` is an absolute context time. */
function adsr(p: AudioParam, t: number, peak: number, a: number, d: number, sustain: number, releaseAt: number, r: number) {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  p.setTargetAtTime(peak * sustain, t + a, d / 3);
  p.setTargetAtTime(0, Math.max(releaseAt, t + a + 0.005), r / 4);
}

function route(ctx: BaseAudioContext, s: Session, node: AudioNode, pan: number, ducked: boolean, verb: number, echo: number) {
  let tail = node;
  if (pan) tail = node.connect(new StereoPannerNode(ctx, { pan }));
  tail.connect(ducked ? s.duck : s.music);
  if (verb > 0) tail.connect(new GainNode(ctx, { gain: verb })).connect(s.verb);
  if (echo > 0) tail.connect(new GainNode(ctx, { gain: echo })).connect(s.echo);
}

function osc(ctx: BaseAudioContext, type: OscillatorType, freq: number, detune = 0) {
  return new OscillatorNode(ctx, { type, frequency: freq, detune });
}

function noiseSource(ctx: BaseAudioContext, offset: number, metal = false) {
  const src = new AudioBufferSourceNode(ctx, { buffer: metal ? metalBuffer(ctx) : noiseBuffer(ctx), loop: true });
  return { src, offset: metal ? 0 : offset % 1.9 };
}

// ---------------------------------------------------------------- voices

function kick(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const kit = s.def.kit;
  const [f0, f1, sweep, decay, level] = {
    dusty: [120, 48, 0.09, 0.34, 0.75],
    punchy: [165, 44, 0.1, 0.42, 0.5],
    chip: [240, 55, 0.06, 0.14, 0.95],
    soft: [90, 42, 0.12, 0.6, 0.7],
  }[kit];
  const o = osc(ctx, kit === "chip" ? "triangle" : "sine", f0);
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
  const amp = new GainNode(ctx, { gain: 0 });
  perc(amp.gain, t, n.vel * level, 0.002, decay);
  o.connect(amp);
  route(ctx, s, amp, 0, false, kit === "soft" ? 0.4 : 0, 0);
  o.start(t);
  o.stop(t + decay + 0.1);
  if (kit === "dusty" || kit === "punchy") {
    const { src, offset } = noiseSource(ctx, n.beat * 0.37);
    const click = new GainNode(ctx, { gain: 0 });
    perc(click.gain, t, n.vel * 0.18, 0.001, 0.012);
    src.connect(new BiquadFilterNode(ctx, { type: "bandpass", frequency: 3500, Q: 0.8 })).connect(click);
    route(ctx, s, click, 0, false, 0, 0);
    src.start(t, offset);
    src.stop(t + 0.03);
  }
  if (s.def.duck < 1) {
    const g = s.duck.gain;
    g.setValueAtTime(1, t);
    g.linearRampToValueAtTime(s.def.duck, t + 0.008);
    g.linearRampToValueAtTime(1, t + Math.min(0.55 * s.spb, 0.32));
  }
}

function snare(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const kit = s.def.kit;
  const decay = kit === "chip" ? 0.09 : kit === "punchy" ? 0.22 : 0.17;
  const { src, offset } = noiseSource(ctx, n.beat * 0.53, kit === "chip");
  const amp = new GainNode(ctx, { gain: 0 });
  perc(amp.gain, t, n.vel * (kit === "chip" ? 0.35 : 0.75), 0.001, decay);
  const filter =
    kit === "chip"
      ? new BiquadFilterNode(ctx, { type: "highpass", frequency: 1200 })
      : new BiquadFilterNode(ctx, { type: "bandpass", frequency: kit === "dusty" ? 1600 : 2000, Q: 0.7 });
  src.connect(filter).connect(amp);
  route(ctx, s, amp, 0, false, kit === "punchy" ? 1.4 : 0.7, 0);
  src.start(t, offset);
  src.stop(t + decay + 0.1);
  if (kit !== "chip") {
    const body = osc(ctx, "triangle", kit === "punchy" ? 190 : 175);
    body.frequency.setValueAtTime(kit === "punchy" ? 210 : 190, t);
    body.frequency.exponentialRampToValueAtTime(150, t + 0.06);
    const bAmp = new GainNode(ctx, { gain: 0 });
    perc(bAmp.gain, t, n.vel * 0.5, 0.001, 0.09);
    body.connect(bAmp);
    route(ctx, s, bAmp, 0, false, 0.4, 0);
    body.start(t);
    body.stop(t + 0.2);
  }
}

function hat(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const kit = s.def.kit;
  const metal = kit === "chip";
  const { src, offset } = noiseSource(ctx, n.beat * 0.71, metal);
  const amp = new GainNode(ctx, { gain: 0 });
  const decay = kit === "soft" ? 0.09 : metal ? 0.035 : 0.05;
  const attack = kit === "soft" ? 0.018 : 0.001;
  perc(amp.gain, t, n.vel * (kit === "soft" ? 1 : kit === "dusty" ? 0.65 : metal ? 0.5 : 0.9), attack, decay);
  const filter =
    kit === "soft"
      ? new BiquadFilterNode(ctx, { type: "bandpass", frequency: 6500, Q: 1.2 })
      : new BiquadFilterNode(ctx, { type: "highpass", frequency: metal ? 6000 : kit === "dusty" ? 6500 : 8000 });
  src.connect(filter);
  if (kit === "dusty") filter.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: 10000 })).connect(amp);
  else filter.connect(amp);
  route(ctx, s, amp, n.pan, false, 0.2, 0);
  src.start(t, offset);
  src.stop(t + attack + decay + 0.05);
}

function impact(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const kit = s.def.kit;
  const decay = kit === "chip" ? 0.45 : 1.6;
  const { src, offset } = noiseSource(ctx, n.beat * 0.29, kit === "chip");
  const amp = new GainNode(ctx, { gain: 0 });
  perc(amp.gain, t, n.vel * (kit === "soft" ? 0.15 : 0.25), 0.002, decay);
  src.connect(new BiquadFilterNode(ctx, { type: "highpass", frequency: kit === "chip" ? 2500 : 4200 })).connect(amp);
  route(ctx, s, amp, 0, false, 0.9, 0);
  src.start(t, offset);
  src.stop(t + decay + 0.1);
}

function riser(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const dur = n.dur * s.spb;
  const { src, offset } = noiseSource(ctx, n.beat * 0.19, s.def.kit === "chip");
  const bp = new BiquadFilterNode(ctx, { type: "bandpass", Q: 2.5, frequency: 300 });
  bp.frequency.setValueAtTime(300, t);
  bp.frequency.exponentialRampToValueAtTime(7000, t + dur);
  const amp = new GainNode(ctx, { gain: 0 });
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(n.vel * 0.05, t + dur * 0.5);
  amp.gain.linearRampToValueAtTime(n.vel * 0.4, t + dur - 0.01);
  amp.gain.linearRampToValueAtTime(0, t + dur);
  src.connect(bp).connect(amp);
  route(ctx, s, amp, 0, false, 0.8, 0.3);
  src.start(t, offset);
  src.stop(t + dur + 0.02);
}

function crackle(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const dur = n.dur * s.spb;
  const src = new AudioBufferSourceNode(ctx, { buffer: crackleBuffer(ctx), loop: true });
  const amp = new GainNode(ctx, { gain: 0 });
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(n.vel * 1.1, t + 0.02);
  amp.gain.setValueAtTime(n.vel * 1.1, t + dur - 0.02);
  amp.gain.linearRampToValueAtTime(0, t + dur);
  src.connect(new BiquadFilterNode(ctx, { type: "bandpass", frequency: s.def.rain ? 5200 : 2500, Q: 0.5 })).connect(amp);
  route(ctx, s, amp, 0, false, 0, 0);
  src.start(t, (n.beat * 0.61) % 3.9);
  src.stop(t + dur + 0.01);
  if (s.def.rain) {
    // Rain bed: the droplets above over a steady band of filtered hiss.
    const { src: hiss, offset } = noiseSource(ctx, n.beat * 0.43);
    const bed = new GainNode(ctx, { gain: 0 });
    bed.gain.setValueAtTime(0, t);
    bed.gain.linearRampToValueAtTime(n.vel * 0.07, t + 0.02);
    bed.gain.setValueAtTime(n.vel * 0.07, t + dur - 0.02);
    bed.gain.linearRampToValueAtTime(0, t + dur);
    hiss
      .connect(new BiquadFilterNode(ctx, { type: "highpass", frequency: 1800 }))
      .connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: 7500 }))
      .connect(bed);
    route(ctx, s, bed, 0, false, 0.2, 0);
    hiss.start(t, offset);
    hiss.stop(t + dur + 0.01);
  }
}

function bass(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const f = mtof(n.midi);
  const hold = t + n.dur * s.spb;
  const amp = new GainNode(ctx, { gain: 0 });
  let end = hold + 0.3;
  switch (s.def.bass) {
    case "sub": {
      const o = osc(ctx, "triangle", f);
      o.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: 420, Q: 0.7 })).connect(amp);
      adsr(amp.gain, t, n.vel * 0.25, 0.008, 0.3, 0.75, hold, 0.08);
      o.start(t);
      o.stop(end);
      break;
    }
    case "pulse": {
      const o = osc(ctx, "sawtooth", f);
      const lp = new BiquadFilterNode(ctx, { type: "lowpass", Q: 5, frequency: f * 7 });
      lp.frequency.setValueAtTime(f * 7, t);
      lp.frequency.setTargetAtTime(f * 2.2, t, 0.07);
      o.connect(lp).connect(amp);
      adsr(amp.gain, t, n.vel * 0.25, 0.004, 0.15, 0.8, hold, 0.04);
      o.start(t);
      o.stop(end);
      break;
    }
    case "triangle": {
      const o = osc(ctx, "triangle", f);
      o.connect(amp);
      adsr(amp.gain, t, n.vel * 0.21, 0.002, 0.05, 1, hold, 0.02);
      o.start(t);
      o.stop(end);
      break;
    }
    case "reese": {
      // Two detuned saws beating against each other over a sine sub.
      const lp = new BiquadFilterNode(ctx, { type: "lowpass", Q: 1.5, frequency: 520 });
      lp.frequency.setValueAtTime(900, t);
      lp.frequency.setTargetAtTime(380, t, 0.18);
      for (const [type, detune, gain] of [["sawtooth", -14, 0.5], ["sawtooth", 14, 0.5], ["sine", 0, 1]] as const) {
        const o = osc(ctx, type, f, detune);
        o.connect(new GainNode(ctx, { gain })).connect(type === "sine" ? amp : lp);
        o.start(t);
        o.stop(end);
      }
      lp.connect(amp);
      adsr(amp.gain, t, n.vel * 0.2, 0.012, 0.2, 0.85, hold, 0.06);
      break;
    }
    case "drone": {
      end = hold + 1.6;
      const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 520 });
      for (const [type, detune] of [["sine", 0], ["triangle", 6]] as const) {
        const o = osc(ctx, type, f, detune);
        o.connect(lp);
        o.start(t);
        o.stop(end);
      }
      lp.connect(amp);
      adsr(amp.gain, t, n.vel * 0.13, 0.6, 0.5, 0.9, hold, 1.2);
      break;
    }
  }
  route(ctx, s, amp, 0, s.def.bass !== "triangle", 0, 0);
}

function lead(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const f = mtof(n.midi);
  const hold = t + n.dur * s.spb;
  const amp = new GainNode(ctx, { gain: 0 });
  const sources: OscillatorNode[] = [];
  let end = hold + 0.4;
  let sends: [number, number] = [0.5, 0.4];
  switch (s.def.lead) {
    case "keys": {
      // Two-operator FM electric piano: ratio-1 body plus a fast ratio-14 tine.
      const c = osc(ctx, "sine", f);
      const m1 = osc(ctx, "sine", f);
      const i1 = new GainNode(ctx, { gain: 0 });
      perc(i1.gain, t, f * 1.4 * n.vel, 0.002, 1.2);
      const m2 = osc(ctx, "sine", f * 14);
      const i2 = new GainNode(ctx, { gain: 0 });
      perc(i2.gain, t, f * 0.5 * n.vel, 0.001, 0.08);
      m1.connect(i1).connect(c.frequency);
      m2.connect(i2).connect(c.frequency);
      c.connect(amp);
      adsr(amp.gain, t, n.vel * 0.21, 0.004, 1.2, 0.35, hold, 0.25);
      sources.push(c, m1, m2);
      break;
    }
    case "saw": {
      const lp = new BiquadFilterNode(ctx, { type: "lowpass", Q: 2, frequency: f * 8 });
      lp.frequency.setValueAtTime(f * 8, t);
      lp.frequency.setTargetAtTime(f * 3, t, 0.12);
      for (const d of [-8, 8]) {
        const o = osc(ctx, "sawtooth", f, d);
        o.connect(lp);
        sources.push(o);
      }
      lp.connect(amp);
      adsr(amp.gain, t, n.vel * 0.2, 0.01, 0.2, 0.7, hold, 0.15);
      sends = [0.6, 1];
      break;
    }
    case "pulse": {
      const o = new OscillatorNode(ctx, { frequency: f });
      o.setPeriodicWave(pulseWave(ctx));
      const lfo = osc(ctx, "sine", 5.5);
      const depth = new GainNode(ctx, { gain: 0 });
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(14, t + 0.25);
      lfo.connect(depth).connect(o.detune);
      o.connect(amp);
      adsr(amp.gain, t, n.vel * 0.26, 0.003, 0.1, 0.8, hold - 0.02, 0.03);
      sources.push(o, lfo);
      sends = [0.2, 0.6];
      end = hold + 0.1;
      break;
    }
    case "piano": {
      // Felt piano: a few harmonics through a lowpass that closes as the note decays.
      const lp = new BiquadFilterNode(ctx, { type: "lowpass", Q: 0.5, frequency: f * 5 });
      lp.frequency.setValueAtTime(Math.min(9000, f * (3 + 4 * n.vel)), t);
      lp.frequency.setTargetAtTime(f * 1.6, t, 0.5);
      for (const [type, ratio, gain] of [["triangle", 1, 1], ["sine", 2.002, 0.4], ["sine", 3.006, 0.16], ["sine", 4.013, 0.07]] as const) {
        const o = osc(ctx, type, f * ratio);
        o.connect(new GainNode(ctx, { gain })).connect(lp);
        sources.push(o);
      }
      lp.connect(amp);
      adsr(amp.gain, t, n.vel * 0.2, 0.006, 1.6, 0.18, hold, 0.5);
      sends = [0.9, 0.25];
      end = hold + 1.2;
      break;
    }
    case "pluck": {
      const o = osc(ctx, "sawtooth", f);
      const sub = osc(ctx, "square", f / 2);
      const lp = new BiquadFilterNode(ctx, { type: "lowpass", Q: 4, frequency: f * 9 });
      lp.frequency.setValueAtTime(Math.min(11000, f * 9), t);
      lp.frequency.setTargetAtTime(f * 1.5, t, 0.09);
      o.connect(lp);
      sub.connect(new GainNode(ctx, { gain: 0.3 })).connect(lp);
      lp.connect(amp);
      adsr(amp.gain, t, n.vel * 0.2, 0.003, 0.35, 0.3, hold, 0.2);
      sources.push(o, sub);
      sends = [0.7, 1];
      break;
    }
    case "mallet": {
      // Marimba bar: fundamental plus the tuned 4th partial, which dies almost at once.
      const c = osc(ctx, "sine", f);
      const p4 = osc(ctx, "sine", f * 4);
      const p4Amp = new GainNode(ctx, { gain: 0 });
      perc(p4Amp.gain, t, 0.45, 0.001, 0.07);
      const knock = osc(ctx, "triangle", f * 9.2);
      const knockAmp = new GainNode(ctx, { gain: 0 });
      perc(knockAmp.gain, t, 0.12, 0.001, 0.02);
      c.connect(amp);
      p4.connect(p4Amp).connect(amp);
      knock.connect(knockAmp).connect(amp);
      perc(amp.gain, t, n.vel * 0.3, 0.002, 0.7);
      sources.push(c, p4, knock);
      sends = [0.5, 0.5];
      end = t + 1.1;
      break;
    }
    case "bell": {
      const c = osc(ctx, "sine", f);
      const m = osc(ctx, "sine", f * 3.5);
      const idx = new GainNode(ctx, { gain: 0 });
      perc(idx.gain, t, f * 2.2 * n.vel, 0.002, 1);
      m.connect(idx).connect(c.frequency);
      c.connect(amp);
      perc(amp.gain, t, n.vel * 0.25, 0.003, 4);
      sources.push(c, m);
      sends = [1, 0.7];
      end = Math.max(hold, t + 4) + 0.1;
      break;
    }
  }
  route(ctx, s, amp, n.pan, false, sends[0], sends[1]);
  for (const o of sources) {
    o.start(t);
    o.stop(end);
  }
}

function pad(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const f = mtof(n.midi);
  const hold = t + n.dur * s.spb;
  const amp = new GainNode(ctx, { gain: 0 });
  const kind = s.def.pad;
  const [parts, cutoff, level, a, r]: [[OscillatorType, number, number][], number, number, number, number] =
    kind === "warm"
      ? [[["triangle", 0, 1], ["sawtooth", -7, 0.5], ["sawtooth", 7, 0.5]], 950, 0.05, 0.3, 0.8]
      : kind === "supersaw"
        ? [[["sawtooth", -11, 1], ["sawtooth", 0, 1], ["sawtooth", 11, 1]], 2300, 0.048, 0.45, 1]
        : kind === "glass"
          ? [[["sine", 0, 1], ["triangle", 5, 0.5], ["sine", 1200, 0.25]], 3000, 0.055, 1.1, 2]
          : [[["triangle", 0, 1], ["square", 0, 0.12]], 3000, 0.06, 0.01, 0.12];
  const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: cutoff, Q: 0.4 });
  const end = hold + r + 0.1;
  for (const [type, detune, gain] of parts) {
    const o = osc(ctx, type, f, detune);
    const g = new GainNode(ctx, { gain });
    o.connect(g).connect(lp);
    o.start(t);
    o.stop(end);
  }
  lp.connect(amp);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(n.vel * level, t + a);
  amp.gain.setValueAtTime(n.vel * level, Math.max(t + a, hold));
  amp.gain.linearRampToValueAtTime(0, Math.max(t + a, hold) + r);
  route(ctx, s, amp, n.pan, true, kind === "chip" ? 0.2 : 0.8, kind === "supersaw" ? 0.15 : 0);
}

function arp(ctx: BaseAudioContext, s: Session, n: Note, t: number) {
  const f = mtof(n.midi);
  const hold = t + n.dur * s.spb;
  const amp = new GainNode(ctx, { gain: 0 });
  let o: OscillatorNode;
  const extra: OscillatorNode[] = [];
  let end = hold + 0.15;
  if (s.def.id === "chiptune") {
    o = osc(ctx, "square", f);
    o.connect(amp);
    adsr(amp.gain, t, n.vel * 0.13, 0.002, 0.05, 0.7, hold, 0.02);
  } else if (s.def.id === "piano") {
    // Left-hand broken chord: soft, dark, long release.
    o = osc(ctx, "triangle", f);
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: f * 2.5, Q: 0.4 });
    o.connect(lp).connect(amp);
    perc(amp.gain, t, n.vel * 0.17, 0.008, 1.4);
    end = t + 1.6;
  } else if (s.def.id === "marimba") {
    o = osc(ctx, "sine", f);
    const p4 = osc(ctx, "sine", f * 4);
    const p4Amp = new GainNode(ctx, { gain: 0 });
    perc(p4Amp.gain, t, 0.35, 0.001, 0.05);
    p4.connect(p4Amp).connect(amp);
    extra.push(p4);
    o.connect(amp);
    perc(amp.gain, t, n.vel * 0.2, 0.002, 0.4);
    end = t + 0.7;
  } else if (s.def.id === "ambient") {
    o = osc(ctx, "sine", f);
    const m = osc(ctx, "sine", f * 2);
    const idx = new GainNode(ctx, { gain: 0 });
    perc(idx.gain, t, f * 0.8 * n.vel, 0.002, 0.6);
    m.connect(idx).connect(o.frequency);
    extra.push(m);
    o.connect(amp);
    perc(amp.gain, t, n.vel * 0.2, 0.004, 2);
    end = t + 2.1;
  } else {
    o = osc(ctx, "sawtooth", f);
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", Q: 3, frequency: f * 6 });
    lp.frequency.setValueAtTime(f * 6, t);
    lp.frequency.setTargetAtTime(f * 1.4, t, 0.05);
    o.connect(lp).connect(amp);
    adsr(amp.gain, t, n.vel * 0.25, 0.003, 0.12, 0.4, hold, 0.06);
  }
  route(ctx, s, amp, n.pan, false, 0.4, s.def.id === "chiptune" ? 0.3 : 0.8);
  for (const src of [o, ...extra]) {
    src.start(t);
    src.stop(end);
  }
}

const VOICES: Record<Note["voice"], (ctx: BaseAudioContext, s: Session, n: Note, t: number) => void> = {
  kick,
  snare,
  hat,
  bass,
  lead,
  pad,
  arp,
  riser,
  impact,
  crackle,
};

/** Index of the first note at or after `beat` (notes are sorted). */
function lowerBound(notes: Note[], beat: number) {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].beat < beat) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Schedule every note whose beat lies in [fromBeat, toBeat) at absolute context time
 * `t0 + beat * secondsPerBeat`. Works identically on live and offline contexts.
 */
export function scheduleScore(ctx: BaseAudioContext, session: Session, score: Score, t0: number, fromBeat = 0, toBeat = Infinity) {
  const notes = score.notes;
  for (let i = lowerBound(notes, fromBeat); i < notes.length && notes[i].beat < toBeat; i += 1) {
    const n = notes[i];
    VOICES[n.voice](ctx, session, n, t0 + n.beat * session.spb);
  }
}
