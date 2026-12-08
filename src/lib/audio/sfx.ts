import { mulberry32 } from "@/engine/rng";
import { mtof } from "./synth";

/** Key the effects are pitched to: the playing score's tonic and pentatonic. */
export type Tuning = { rootPc: number; pentatonic: number[] };

export type SfxKind = "pickup" | "combo" | "miss" | "gate" | "boost" | "fanfare" | "tap" | "zap" | "splat" | "coin" | "thunder" | "ouch" | "punch" | "bell" | "splash" | "prop" | "wind" | "chute";

/** Pentatonic ladder from around C5 upward. */
function degree(tuning: Tuning, i: number) {
  const p = tuning.pentatonic;
  const octave = Math.floor(i / p.length);
  return 72 + tuning.rootPc - (tuning.rootPc > 6 ? 12 : 0) + p[((i % p.length) + p.length) % p.length] + 12 * octave;
}

let noise: { ctx: BaseAudioContext; buffer: AudioBuffer } | null = null;
function noiseBuffer(ctx: BaseAudioContext) {
  if (noise?.ctx !== ctx) {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
    const d = buffer.getChannelData(0);
    const r = mulberry32(5);
    for (let i = 0; i < d.length; i += 1) d[i] = r() * 2 - 1;
    noise = { ctx, buffer };
  }
  return noise.buffer;
}

function tone(
  ctx: BaseAudioContext,
  out: AudioNode,
  midi: number,
  t: number,
  o: { type?: OscillatorType; vel?: number; dur?: number; attack?: number; bend?: number; fm?: number; pan?: number },
) {
  const { type = "triangle", vel = 0.3, dur = 0.12, attack = 0.004, bend = 0, fm = 0, pan = 0 } = o;
  const f = mtof(midi);
  const osc = new OscillatorNode(ctx, { type, frequency: f });
  if (bend) {
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(mtof(midi + bend), t + dur);
  }
  const amp = new GainNode(ctx, { gain: 0 });
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(vel, t + attack);
  amp.gain.setTargetAtTime(0, t + attack, dur / 4);
  const end = t + attack + dur + 0.05;
  if (fm) {
    const m = new OscillatorNode(ctx, { frequency: f * fm });
    const idx = new GainNode(ctx, { gain: 0 });
    idx.gain.setValueAtTime(f * 1.5, t);
    idx.gain.setTargetAtTime(0, t, dur / 3);
    m.connect(idx).connect(osc.frequency);
    m.start(t);
    m.stop(end);
  }
  osc.connect(amp);
  (pan ? amp.connect(new StereoPannerNode(ctx, { pan })) : amp).connect(out);
  osc.start(t);
  osc.stop(end);
}

function whoosh(ctx: BaseAudioContext, out: AudioNode, t: number, dur: number, from: number, to: number, vel: number) {
  const src = new AudioBufferSourceNode(ctx, { buffer: noiseBuffer(ctx), loop: true });
  const bp = new BiquadFilterNode(ctx, { type: "bandpass", Q: 1.8, frequency: from });
  bp.frequency.setValueAtTime(from, t);
  bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  const amp = new GainNode(ctx, { gain: 0 });
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(vel, t + dur * 0.4);
  amp.gain.linearRampToValueAtTime(0, t + dur);
  src.connect(bp).connect(amp).connect(out);
  src.start(t);
  src.stop(t + dur + 0.02);
}

/** Every effect is a few short-lived nodes into `out`; they never touch the music session. */
export function playSfx(ctx: BaseAudioContext, out: AudioNode, tuning: Tuning, kind: SfxKind, arg = 0) {
  const t = ctx.currentTime + 0.005;
  const deg = (i: number) => degree(tuning, i);
  switch (kind) {
    case "pickup": {
      // arg folds level (0-4) and the running pickup chain into one ladder position.
      const i = Math.max(0, Math.round(arg));
      tone(ctx, out, deg(i), t, { type: "sine", fm: 2, vel: 0.26, dur: 0.14 });
      tone(ctx, out, deg(i + 2), t + 0.055, { type: "sine", fm: 2, vel: 0.22, dur: 0.2 });
      break;
    }
    case "combo": {
      const count = Math.min(6, Math.max(2, Math.round(arg)));
      for (let k = 0; k < count; k += 1) {
        tone(ctx, out, deg(k + Math.min(arg, 8)), t + k * 0.045, { type: "square", vel: 0.09, dur: 0.07, pan: (k % 2 ? 0.3 : -0.3) });
      }
      tone(ctx, out, deg(count + Math.min(arg, 8) + 2), t + count * 0.045, { type: "sine", fm: 3, vel: 0.22, dur: 0.35 });
      break;
    }
    case "miss": {
      tone(ctx, out, degree(tuning, 0) - 24, t, { type: "sawtooth", vel: 0.12, dur: 0.24, bend: -7 });
      tone(ctx, out, degree(tuning, 0) - 36, t, { type: "sine", vel: 0.3, dur: 0.18, bend: -5 });
      break;
    }
    case "gate": {
      whoosh(ctx, out, t, 0.32, 500, 4500, 0.16);
      [0, 2, 4].forEach((k) => tone(ctx, out, deg(k) - 12, t + 0.06, { type: "triangle", vel: 0.12, dur: 0.25 }));
      break;
    }
    case "boost": {
      whoosh(ctx, out, t, 0.5, 300, 6000, 0.14);
      tone(ctx, out, deg(0) - 12, t, { type: "sawtooth", vel: 0.08, dur: 0.5, bend: 24 });
      tone(ctx, out, deg(0) - 24, t, { type: "square", vel: 0.05, dur: 0.5, bend: 24 });
      break;
    }
    case "fanfare": {
      [0, 1, 2, 5].forEach((k, i) =>
        tone(ctx, out, deg(k), t + i * 0.12, { type: "square", vel: 0.1, dur: i === 3 ? 0.9 : 0.1 }),
      );
      [0, 2, 4].forEach((k) => tone(ctx, out, deg(k) - 12, t + 0.36, { type: "triangle", vel: 0.16, dur: 1.2, attack: 0.02 }));
      tone(ctx, out, deg(5) + 12, t + 0.36, { type: "sine", fm: 3.5, vel: 0.14, dur: 1.4 });
      break;
    }
    case "tap": {
      tone(ctx, out, deg(4) + 12, t, { type: "sine", vel: 0.1, dur: 0.035, bend: -5 });
      break;
    }
    case "zap": {
      tone(ctx, out, deg(6) + 12, t, { type: "sawtooth", vel: 0.07, dur: 0.09, bend: -26 });
      tone(ctx, out, deg(4), t, { type: "square", vel: 0.05, dur: 0.07, bend: -19 });
      break;
    }
    case "splat": {
      whoosh(ctx, out, t, 0.14, 2600, 300, 0.2);
      tone(ctx, out, deg(0) - 12, t, { type: "sine", vel: 0.22, dur: 0.1, bend: -12 });
      tone(ctx, out, deg(3), t + 0.07, { type: "sine", fm: 2, vel: 0.16, dur: 0.16 });
      break;
    }
    case "coin": {
      tone(ctx, out, deg(4) + 12, t, { type: "square", vel: 0.06, dur: 0.05 });
      tone(ctx, out, deg(7) + 12, t + 0.06, { type: "square", vel: 0.07, dur: 0.22 });
      break;
    }
    case "thunder": {
      whoosh(ctx, out, t, 1.5, 420, 60, 0.4);
      tone(ctx, out, degree(tuning, 0) - 43, t + 0.04, { type: "sine", vel: 0.38, dur: 1.1, bend: -6 });
      break;
    }
    case "prop": {
      // A second of engine drone; the engine overlaps these while the plane is running.
      tone(ctx, out, degree(tuning, 0) - 36, t, { type: "sawtooth", vel: 0.035, dur: 1.1, attack: 0.25 });
      tone(ctx, out, degree(tuning, 0) - 29, t, { type: "square", vel: 0.014, dur: 1.1, attack: 0.25 });
      break;
    }
    case "wind": {
      whoosh(ctx, out, t, 1.6, 320, 1900, 0.16);
      break;
    }
    case "chute": {
      whoosh(ctx, out, t, 0.28, 2400, 260, 0.26);
      tone(ctx, out, degree(tuning, 0) - 24, t + 0.02, { type: "sine", vel: 0.26, dur: 0.16, bend: -9 });
      break;
    }
    case "ouch": {
      tone(ctx, out, degree(tuning, 0) - 15, t, { type: "square", vel: 0.11, dur: 0.12, bend: -9 });
      whoosh(ctx, out, t, 0.1, 900, 240, 0.12);
      break;
    }
    case "punch": {
      // arg 1 is a heavy punch: lower and longer.
      const heavy = arg >= 1;
      whoosh(ctx, out, t, heavy ? 0.13 : 0.08, heavy ? 1400 : 2200, 180, heavy ? 0.3 : 0.2);
      tone(ctx, out, degree(tuning, 0) - (heavy ? 36 : 29), t, { type: "sine", vel: heavy ? 0.42 : 0.28, dur: heavy ? 0.16 : 0.09, bend: -10 });
      break;
    }
    case "bell": {
      [0, 0.34].forEach((at) => {
        tone(ctx, out, deg(2) + 12, t + at, { type: "sine", fm: 3.5, vel: 0.2, dur: 0.9 });
        tone(ctx, out, deg(2) + 24, t + at, { type: "sine", vel: 0.07, dur: 0.6 });
      });
      break;
    }
    case "splash": {
      whoosh(ctx, out, t, 0.28, 3200, 500, 0.22);
      tone(ctx, out, deg(3), t + 0.02, { type: "sine", vel: 0.12, dur: 0.12, bend: 9 });
      tone(ctx, out, deg(5), t + 0.11, { type: "sine", vel: 0.08, dur: 0.1, bend: 7 });
      break;
    }
  }
}
