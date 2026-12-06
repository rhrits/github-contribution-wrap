import { createMaster, createSession, scheduleScore } from "./synth";
import type { Score } from "./types";

/** -1.05 dBFS, a hair under -1 so float rounding can never land above it. */
const PEAK_TARGET = 10 ** (-1.05 / 20);
/** Never lift a quiet render by more than this (keeps near-silent material from blowing up). */
const MAX_GAIN = 4;
const WINDOW_SEC = 1;
/** Schedule each window this far before it starts. */
const LEAD_SEC = 0.1;

/**
 * Render the score into a stereo AudioBuffer of exactly round(durationSec * sampleRate) frames,
 * with a short fade-in, a faded tail, and the peak normalised to -1 dBFS.
 */
export async function renderOffline(score: Score, durationSec: number, sampleRate = 48000): Promise<AudioBuffer> {
  const sr = Math.round(sampleRate);
  const length = Math.max(1, Math.round(durationSec * sr));
  const end = length / sr;
  // Positional form: older Safari builds do not accept the options-object constructor.
  const ctx = new OfflineAudioContext(2, length, sr);
  const master = createMaster(ctx);
  const session = createSession(ctx, master.input, score);
  // Not-yet-started nodes still cost render time, so schedule a window at a time via suspend()
  // instead of building the whole graph up front (that is ~10x slower for a 45 s piece).
  const lastBeat = end / session.spb;
  const windowBeats = Math.max(1, WINDOW_SEC / session.spb);
  scheduleScore(ctx, session, score, 0, 0, Math.min(windowBeats, lastBeat));
  for (let from = windowBeats; from < lastBeat; from += windowBeats) {
    const at = from * session.spb - LEAD_SEC;
    const to = Math.min(from + windowBeats, lastBeat);
    const startBeat = from;
    ctx.suspend(Math.floor((at * sr) / 128) * (128 / sr)).then(() => {
      scheduleScore(ctx, session, score, 0, startBeat, to);
      return ctx.resume();
    });
  }

  const g = master.out.gain;
  const level = g.value;
  const fade = Math.min(1.5, end / 4);
  g.setValueAtTime(0, 0);
  g.linearRampToValueAtTime(level, Math.min(0.01, end / 2));
  g.setValueAtTime(level, end - fade);
  g.linearRampToValueAtTime(0, end);

  const buffer = await ctx.startRendering();
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i += 1) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak > 0) {
    const k = Math.min(MAX_GAIN, PEAK_TARGET / peak);
    for (let c = 0; c < buffer.numberOfChannels; c += 1) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < d.length; i += 1) d[i] *= k;
    }
  }
  return buffer;
}
