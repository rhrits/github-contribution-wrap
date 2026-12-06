import { hashString, mulberry32 } from "@/engine/rng";
import type { YearStats } from "@/lib/wrap/types";
import type { Note, Score, SectionKind, VibeId, Voice } from "./types";
import { PENTA_MAJOR, PENTA_MINOR, VIBE_DEFS, type VibeDef } from "./vibes";

const STEPS = 16;
const BEATS_PER_BAR = 4;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Bjorklund-equivalent spread of `k` hits over `n` steps. */
function euclid(k: number, n: number, rotate = 0): boolean[] {
  const hits = clamp(Math.round(k), 0, n);
  return Array.from({ length: n }, (_, i) => ((i + rotate) * hits) % n < hits);
}

/** Lowest MIDI pitch >= `floor` with pitch class `pc`. */
const place = (pc: number, floor: number) => floor + mod(pc - floor, 12);

/**
 * Music is the master clock: pick a whole number of 4/4 bars and derive the tempo from it, so the
 * piece lasts exactly `durationSec` and every bar boundary is a clean cut point.
 */
function fitTempo(durationSec: number, def: VibeDef, activity: number) {
  const [lo, hi] = def.bpm;
  const target = lo + (hi - lo) * Math.sqrt(clamp(activity, 0, 1));
  const maxBars = Math.max(3, Math.ceil((durationSec * hi) / 240) + 1);
  let bars = 3;
  let bestCost = Infinity;
  for (let n = 3; n <= maxBars; n += 1) {
    const bpm = (240 * n) / durationSec;
    const outside = bpm < lo ? lo - bpm : bpm > hi ? bpm - hi : 0;
    const cost = Math.abs(bpm - target) + outside * 8;
    if (cost < bestCost) {
      bestCost = cost;
      bars = n;
    }
  }
  return { bars, bpm: (240 * bars) / durationSec };
}

function contour(rng: () => number): number[] {
  const moves = [-2, -1, -1, 0, 1, 1, 2];
  const out = [0];
  for (let i = 1; i < STEPS; i += 1) out.push(clamp(out[i - 1] + moves[Math.floor(rng() * moves.length)], -3, 4));
  return out;
}

/** Melodic rhythm mask on the 16-step grid for a given slot size. */
function slotMask(grid: number, rng: () => number): boolean[] {
  const slots = STEPS / grid;
  const pattern = euclid(Math.ceil(slots * 0.55), slots, Math.floor(rng() * slots));
  pattern[0] = true;
  return Array.from({ length: STEPS }, (_, s) => s % grid === 0 && pattern[s / grid]);
}

export function composeScore(year: YearStats, login: string, vibe: VibeId, durationSec: number): Score {
  const def = VIBE_DEFS[vibe];
  const who = `${login.trim().toLowerCase()}:${year.year}`;
  const seed = hashString(`${who}:${vibe}`);
  const rng = mulberry32(seed);
  // The theme (key, motifs) is shared by every vibe so a user's song stays recognisable across styles.
  const theme = mulberry32(hashString(who));

  const dur = Number.isFinite(durationSec) && durationSec > 2 ? durationSec : 2;
  const days = year.days;
  const n = days.length;
  const levels = days.map((d) => clamp(Math.round(d.level), 0, 4));
  const empty = n === 0 || year.total <= 0 || levels.every((l) => l === 0);
  const intensity = empty ? 0 : clamp(Math.log10(year.total + 1) / Math.log10(8000), 0, 1);

  const half = Math.floor(n / 2);
  let firstHalf = 0;
  let secondHalf = 0;
  days.forEach((d, i) => {
    if (i < half) firstHalf += d.count;
    else secondHalf += d.count;
  });
  const bright = secondHalf >= firstHalf;
  const rootPc = Math.floor(theme() * 12);
  const scale = [...(bright ? def.modes.bright : def.modes.dark)];
  const pentatonic = bright ? PENTA_MAJOR : PENTA_MINOR;

  const { bars, bpm } = fitTempo(dur, def, empty ? 0.25 : year.activeShare);
  const body = bars - 2;

  // ---- read the calendar: 16 steps per body bar, each step a slice of days ----
  const themeMask = euclid(5, STEPS, Math.floor(theme() * STEPS));
  const stepLevels: number[][] = [];
  const dataEnergy: number[] = [];
  for (let bi = 0; bi < body; bi += 1) {
    if (empty) {
      // A clear-sky year: calm verses (no snare, downbeat kick) so the seeded drop still lifts.
      stepLevels.push(themeMask.map((on) => (on ? 1 : 0)));
      dataEnergy.push(0.05);
      continue;
    }
    const lo = Math.floor((bi * n) / body);
    const hi = Math.max(lo + 1, Math.floor(((bi + 1) * n) / body));
    const row: number[] = [];
    for (let s = 0; s < STEPS; s += 1) {
      const a = Math.min(n - 1, lo + Math.floor((s * (hi - lo)) / STEPS));
      const b = Math.max(a + 1, lo + Math.floor(((s + 1) * (hi - lo)) / STEPS));
      let sum = 0;
      for (let i = a; i < b; i += 1) sum += levels[i];
      const mean = sum / (b - a);
      row.push(mean > 0 ? clamp(Math.round(mean), 1, 4) : 0);
    }
    stepLevels.push(row);
    let sum = 0;
    for (let i = lo; i < hi; i += 1) sum += levels[i];
    dataEnergy.push(sum / (hi - lo) / 4);
  }

  // ---- arrangement ----
  const barOfDay = (date: string | null | undefined) => {
    if (!date || !n) return -1;
    const idx = days.findIndex((d) => d.date >= date);
    return idx < 0 ? body - 1 : clamp(Math.floor((idx * body) / n), 0, body - 1);
  };
  const dropBody = empty || !year.busiestDay ? Math.min(body - 1, Math.floor(body * 0.6)) : barOfDay(year.busiestDay.date);
  const kinds: SectionKind[] = Array.from({ length: body }, () => "verse");
  if (!empty && year.longestStreak.length >= 5) {
    const a = barOfDay(year.longestStreak.start);
    const b = barOfDay(year.longestStreak.end);
    for (let bi = Math.max(0, a); bi <= b; bi += 1) kinds[bi] = "streak";
  }
  if (!empty) dataEnergy.forEach((e, bi) => e < 0.06 && (kinds[bi] = "breakdown"));
  kinds[dropBody] = "drop";
  if (dropBody > 0) kinds[dropBody - 1] = "build";
  if (!kinds.includes("breakdown") && body >= 4) {
    let pick = -1;
    for (let bi = 1; bi < body; bi += 1) {
      if (kinds[bi] === "drop" || kinds[bi] === "build") continue;
      if (pick < 0 || dataEnergy[bi] < dataEnergy[pick]) pick = bi;
    }
    if (pick >= 0) kinds[pick] = "breakdown";
  }
  const sections: SectionKind[] = ["intro", ...kinds, "outro"];
  const arrEnergy = (kind: SectionKind, e: number) =>
    kind === "drop" ? 1 : kind === "build" ? 0.75 : kind === "breakdown" ? 0.15 : kind === "streak" ? Math.max(0.55, e) : kind === "verse" ? clamp(0.25 + e * 0.6, 0.25, 0.8) : 0.3;
  const energy = sections.map((kind, bar) => arrEnergy(kind, bar >= 1 && bar <= body ? dataEnergy[bar - 1] : 0));

  // ---- harmony ----
  const progs = bright ? def.progressions.bright : def.progressions.dark;
  const prog = progs[Math.floor(rng() * progs.length)];
  const semi = (i: number) => scale[mod(i, 7)] + 12 * Math.floor(i / 7);
  const degreeOf = (bar: number) => (bar === bars - 1 ? 0 : prog[mod(bar - 1 - dropBody, prog.length)]);
  const chordPcs = (bar: number) => def.chordTones.map((t) => mod(rootPc + semi(degreeOf(bar) + t), 12));

  // ---- melody material ----
  const ladder: number[] = [];
  for (let m = def.leadRange[0]; m <= def.leadRange[1]; m += 1) if (pentatonic.includes(mod(m - rootPc, 12))) ladder.push(m);
  const motifs = [contour(theme), contour(theme)];
  const masks = [slotMask(def.leadGrid, theme), slotMask(def.leadGrid, theme)];
  const fineMask = slotMask(Math.max(1, def.leadGrid / 2), theme);
  const nearest = (target: number, ok: (m: number) => boolean = () => true) => {
    let best = -1;
    ladder.forEach((m, i) => {
      if (ok(m) && (best < 0 || Math.abs(m - target) < Math.abs(ladder[best] - target))) best = i;
    });
    return best < 0 ? 0 : best;
  };
  const centre = (def.leadRange[0] + def.leadRange[1]) / 2;

  const notes: Note[] = [];
  /** Section level for rhythm and melody voices, so verses sit clearly under the drop. */
  let barGain = 1;
  const SCALED: ReadonlySet<Voice> = new Set<Voice>(["kick", "snare", "hat", "bass", "lead", "arp"]);
  const swingOf = (s: number) => (s % 4 === 2 ? def.swing : s % 2 === 1 ? def.swing * 0.5 : 0);
  const push = (bar: number, step: number, voice: Voice, midi: number, vel: number, durBeats: number, pan = 0) => {
    notes.push({
      beat: bar * BEATS_PER_BAR + (step + swingOf(Math.round(step))) / 4,
      voice,
      midi,
      vel: clamp(SCALED.has(voice) ? vel * barGain : vel, 0.02, 1),
      dur: durBeats,
      pan,
    });
  };

  for (let bar = 0; bar < bars; bar += 1) {
    const kind = sections[bar];
    const bi = bar - 1;
    const e = energy[bar];
    const pcs = chordPcs(bar);
    const voicing = pcs.map((pc, i) => place(pc, 53) + (def.pad === "glass" && i === 3 ? 12 : 0)).sort((a, b) => a - b);
    const bassMidi = place(pcs[0], 36);
    const lift = kind === "drop" || kind === "streak" || kind === "build";
    barGain = { intro: 0.8, verse: 0.6 + 0.35 * e, streak: 0.85, build: 0.85, drop: 1, breakdown: 1, outro: 0.9 }[kind];

    // pad
    const padVel = { intro: 0.7, verse: 0.45 + 0.3 * e, streak: 0.7, build: 0.75, drop: 0.85, breakdown: 0.9, outro: 0.8 }[kind];
    voicing.forEach((m, i) => push(bar, 0, "pad", m, padVel, BEATS_PER_BAR, (i % 2 ? 0.25 : -0.25) * (i ? 1 : 0)));
    if (def.crackle || def.rain) push(bar, 0, "crackle", 0, 0.6, BEATS_PER_BAR);

    // riser into the drop, impact on it
    if ((kind === "build" || (bar === 0 && dropBody === 0)) && kind !== "outro") push(bar, 0, "riser", 0, def.calm ? 0.5 : 0.75, BEATS_PER_BAR);
    if (kind === "drop") push(bar, 0, "impact", 0, 0.85, 4);
    if (kind === "outro") push(bar, 0, "impact", 0, 0.5, 4);

    // arpeggio
    const arpOn = def.arp === "always" ? kind !== "outro" : def.arp === "lift" && lift;
    if (arpOn) {
      const quiet = kind === "intro" || kind === "breakdown";
      const grid = quiet || def.calm || def.id === "marimba" || def.id === "breaks" ? 2 : 1;
      const up = voicing.map((m) => m + 12);
      const seq = [...up, ...up.slice(1, -1).reverse()];
      for (let s = 0, k = 0; s < STEPS; s += grid, k += 1) {
        const vel = (quiet ? 0.3 : 0.45) + (s % 4 === 0 ? 0.12 : 0) + (kind === "build" ? (0.2 * s) / STEPS : 0);
        push(bar, s, "arp", seq[k % seq.length], vel, (grid / 4) * 0.9, k % 2 ? 0.35 : -0.35);
      }
    }

    // drums
    let kicks: number[] = [];
    if (kind === "drop") kicks = def.dropKick;
    else if (kind === "build") kicks = def.kick.length ? [0, 4, 8, 12] : [0, 8];
    else if (kind === "verse" || kind === "streak") kicks = e < 0.3 && kind === "verse" ? def.kick.slice(0, 1) : def.kick;
    else if (kind === "outro") kicks = def.kick.length ? [0] : [];
    kicks.forEach((s) => push(bar, s, "kick", 36, s === 0 ? 1 : 0.85, 0.5));

    if (kind === "drop" || kind === "streak" || kind === "build" || (kind === "verse" && e >= 0.3)) {
      def.snare.forEach((s) => push(bar, s, "snare", 0, kind === "drop" ? 0.95 : 0.8, 0.25));
      if (def.id === "lofi" && kind !== "build" && rng() < 0.5) push(bar, 15, "snare", 0, 0.22, 0.25);
    }
    if (kind === "build" && def.snare.length) for (let s = 12; s < STEPS; s += 1) push(bar, s, "snare", 0, 0.35 + (s - 12) * 0.15, 0.25);

    if (kind !== "intro" && kind !== "breakdown" && kind !== "outro") {
      const extra =
        def.calm
          ? euclid(kind === "drop" ? 8 : e >= 0.4 ? Math.round(e * 6) : 0, STEPS, 2)
          : euclid(Math.round(intensity * 3 + e * 4) + (kind === "streak" ? 6 : 0) + (kind === "drop" ? 4 : 0), STEPS, 1);
      for (let s = 0; s < STEPS; s += 1) {
        const base = def.hats.includes(s);
        if (!base && !extra[s]) continue;
        const ramp = kind === "build" ? 0.6 + (0.4 * s) / STEPS : 1;
        push(bar, s, "hat", 0, (base ? 0.55 + (s % 4 === 0 ? 0.1 : 0) : 0.3) * ramp, 0.25, 0.2);
      }
    }

    // bass
    if (kind === "outro") push(bar, 0, "bass", bassMidi, 0.7, BEATS_PER_BAR);
    else if (def.bass === "drone") {
      if (kind !== "intro" || !empty) push(bar, 0, "bass", bassMidi, kind === "drop" ? 0.85 : 0.35 + e * 0.4, BEATS_PER_BAR + 0.2);
    } else if (kind !== "intro" && kind !== "breakdown") {
      if (def.bass === "sub") {
        const hits = kicks.length ? kicks : [0];
        hits.forEach((s, i) => {
          const next = i + 1 < hits.length ? hits[i + 1] : STEPS;
          push(bar, s, "bass", bassMidi, 0.85, ((next - s) / 4) * 0.95);
        });
      } else if (def.bass === "pulse") {
        const grid = kind === "drop" ? 1 : e < 0.3 ? 4 : 2;
        for (let s = 0, k = 0; s < STEPS; s += grid, k += 1) {
          const oct = (kind === "drop" || kind === "streak") && k % 2 === 1 ? 12 : 0;
          push(bar, s, "bass", bassMidi + oct, s % 4 === 0 ? 0.9 : 0.7, (grid / 4) * 0.8);
        }
      } else if (def.bass === "reese") {
        // Long rolling notes that answer the break: root, then a syncopated push up a fifth or octave.
        const hits = kind === "drop" || kind === "streak" ? [[0, 0], [6, 0], [10, 7], [14, 12]] : e < 0.3 ? [[0, 0]] : [[0, 0], [10, 7]];
        hits.forEach(([s, off], i) => {
          const next = i + 1 < hits.length ? hits[i + 1][0] : STEPS;
          push(bar, s, "bass", bassMidi + off, i ? 0.75 : 0.9, ((next - s) / 4) * 0.92);
        });
      } else {
        const pattern = e < 0.3 && kind === "verse" ? [0, 7, 0, 7] : [0, 0, 7, 0, 12, 0, 7, 0];
        const grid = STEPS / pattern.length;
        pattern.forEach((off, k) => push(bar, k * grid, "bass", bassMidi + off, k % 2 ? 0.7 : 0.85, (grid / 4) * 0.85));
      }
    }

    // lead
    if (kind === "intro") {
      if (!empty && kinds[0] !== "breakdown") {
        const a = nearest(centre);
        push(bar, 12, "lead", ladder[Math.max(0, a - 2)], 0.4, 0.5);
        push(bar, 14, "lead", ladder[Math.max(0, a - 1)], 0.45, 0.5);
      }
      continue;
    }
    if (kind === "outro") {
      push(bar, 0, "lead", ladder[nearest(centre, (m) => mod(m - rootPc, 12) === 0)], 0.55, BEATS_PER_BAR);
      continue;
    }
    const row = stepLevels[bi];
    const motif = motifs[bi % 4 === 3 ? 1 : 0];
    const mask = masks[bi % 4 === 3 ? 1 : 0];
    const anchor = nearest(centre + (e - 0.4) * 6);
    const grid = kind === "breakdown" ? Math.max(def.leadGrid, 4) : kind === "drop" ? Math.max(1, def.leadGrid / 2) : def.leadGrid;
    const hits: { s: number; lvl: number }[] = [];
    for (let s = 0; s < STEPS; s += grid) {
      const lvl = row[s];
      if (lvl <= 0) continue;
      const on = kind === "drop" ? mask[s] || (fineMask[s] && lvl >= 2) : mask[s] || (lvl >= 4 && kind !== "breakdown");
      if (on) hits.push({ s, lvl });
    }
    if (!hits.length && kind !== "breakdown") hits.push({ s: 0, lvl: 1 });
    const pcsSet = new Set(pcs);
    hits.forEach(({ s, lvl }, i) => {
      let idx = clamp(anchor + motif[s], 0, ladder.length - 1);
      if (s % 8 === 0) idx = nearest(ladder[idx], (m) => pcsSet.has(mod(m, 12)));
      const next = i + 1 < hits.length ? hits[i + 1].s : STEPS;
      const durBeats = Math.min(next - s, def.leadMaxBeats * 4) / 4;
      let vel = 0.5 + 0.1 * lvl + (s % 4 === 0 ? 0.08 : 0) + (kind === "drop" ? 0.08 : 0);
      if (kind === "breakdown") vel *= 0.75;
      const pan = (rng() - 0.5) * 0.3;
      push(bar, s, "lead", ladder[idx], vel, durBeats, pan);
      // The drop doubles the lead an octave up for extra lift.
      if (kind === "drop") push(bar, s, "lead", ladder[idx] + 12, vel * 0.45, durBeats, -pan);
    });
  }

  notes.sort((a, b) => a.beat - b.beat);
  return {
    vibe,
    seed,
    bpm,
    beatsPerBar: BEATS_PER_BAR,
    bars,
    lengthBeats: bars * BEATS_PER_BAR,
    durationSec: (bars * BEATS_PER_BAR * 60) / bpm,
    rootPc,
    scale,
    pentatonic: [...pentatonic],
    bright,
    sections,
    energy,
    dropBar: dropBody + 1,
    notes,
  };
}

/** Seconds of each bar's downbeat (bar 0 at 0). Cut slides on these. */
export function barTimes(score: Score): number[] {
  const barSec = (score.beatsPerBar * 60) / score.bpm;
  return Array.from({ length: score.bars }, (_, i) => i * barSec);
}
