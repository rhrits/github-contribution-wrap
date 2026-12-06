import type { VibeId } from "./types";

export const MODES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
} as const;

export const PENTA_MAJOR = [0, 2, 4, 7, 9];
export const PENTA_MINOR = [0, 3, 5, 7, 10];

export type LeadTimbre = "keys" | "saw" | "pulse" | "bell" | "piano" | "pluck" | "mallet";
export type BassTimbre = "sub" | "pulse" | "triangle" | "drone" | "reese";
export type PadTimbre = "warm" | "supersaw" | "glass" | "chip";
export type DrumKit = "dusty" | "punchy" | "chip" | "soft";

export type VibeDef = {
  id: VibeId;
  name: string;
  blurb: string;
  bpm: [number, number];
  modes: { bright: readonly number[]; dark: readonly number[] };
  /** Degree loops (0 = tonic) in the chosen mode; one chord per bar. */
  progressions: { bright: number[][]; dark: number[][] };
  /** Stacked-third indices for chord tones: [0,2,4] triad, [0,2,4,6] seventh, [0,2,4,8] add9. */
  chordTones: number[];
  lead: LeadTimbre;
  /** MIDI range the lead melody lives in. */
  leadRange: [number, number];
  /** Melodic grid in 16th steps (2 = 8th notes, 4 = quarters). */
  leadGrid: number;
  /** Longest a lead note may ring, in beats. */
  leadMaxBeats: number;
  bass: BassTimbre;
  pad: PadTimbre;
  /** Where the 16th-note chord arpeggio plays. */
  arp: "always" | "lift" | "never";
  kit: DrumKit;
  kick: number[];
  dropKick: number[];
  snare: number[];
  hats: number[];
  /** Offbeat delay in 16th steps (applied to odd 8ths and odd 16ths). */
  swing: number;
  reverbSec: number;
  reverbSend: number;
  delayBeats: number;
  delayFeedback: number;
  delaySend: number;
  /** 1 = no ducking; lower = deeper sidechain dip on each kick. */
  duck: number;
  crackle: boolean;
  /** Steady rain bed under the whole piece (uses the crackle voice). */
  rain?: boolean;
  /** Calm arrangement: sparse hats, half-time arpeggio, gentler riser. */
  calm?: boolean;
};

export const VIBE_DEFS: Record<VibeId, VibeDef> = {
  lofi: {
    id: "lofi",
    name: "Lo-fi Drizzle",
    blurb: "Dusty keys, lazy swing and vinyl rain on the window.",
    bpm: [72, 88],
    modes: { bright: MODES.major, dark: MODES.dorian },
    progressions: {
      bright: [[0, 5, 1, 4], [3, 2, 1, 0], [0, 3, 2, 5]],
      dark: [[0, 3, 0, 6], [2, 3, 0, 0], [0, 6, 3, 3]],
    },
    chordTones: [0, 2, 4, 6],
    lead: "keys",
    leadRange: [57, 81],
    leadGrid: 2,
    leadMaxBeats: 1,
    bass: "sub",
    pad: "warm",
    arp: "never",
    kit: "dusty",
    kick: [0, 7, 10],
    dropKick: [0, 3, 7, 10],
    snare: [4, 12],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    swing: 0.45,
    reverbSec: 1.8,
    reverbSend: 0.22,
    delayBeats: 0.75,
    delayFeedback: 0.28,
    delaySend: 0.12,
    duck: 0.6,
    crackle: true,
  },
  synthwave: {
    id: "synthwave",
    name: "Neon Heatwave",
    blurb: "Four-on-the-floor, gated snares and a sunset arpeggio.",
    bpm: [96, 118],
    modes: { bright: MODES.major, dark: MODES.aeolian },
    progressions: {
      bright: [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4]],
      dark: [[0, 5, 2, 6], [0, 6, 5, 6], [0, 3, 5, 4]],
    },
    chordTones: [0, 2, 4],
    lead: "saw",
    leadRange: [62, 86],
    leadGrid: 2,
    leadMaxBeats: 1,
    bass: "pulse",
    pad: "supersaw",
    arp: "lift",
    kit: "punchy",
    kick: [0, 4, 8, 12],
    dropKick: [0, 4, 8, 12],
    snare: [4, 12],
    hats: [2, 6, 10, 14],
    swing: 0,
    reverbSec: 2.4,
    reverbSend: 0.26,
    delayBeats: 0.75,
    delayFeedback: 0.42,
    delaySend: 0.22,
    duck: 0.45,
    crackle: false,
  },
  chiptune: {
    id: "chiptune",
    name: "8-bit Thunder",
    blurb: "Pulse-wave hero theme with arpeggios at full tilt.",
    bpm: [120, 150],
    modes: { bright: MODES.major, dark: MODES.aeolian },
    progressions: {
      bright: [[0, 3, 4, 0], [0, 5, 3, 4], [3, 4, 0, 0]],
      dark: [[0, 5, 6, 0], [0, 3, 6, 2], [0, 6, 5, 4]],
    },
    chordTones: [0, 2, 4],
    lead: "pulse",
    leadRange: [67, 91],
    leadGrid: 2,
    leadMaxBeats: 1,
    bass: "triangle",
    pad: "chip",
    arp: "always",
    kit: "chip",
    kick: [0, 8],
    dropKick: [0, 4, 8, 12],
    snare: [4, 12],
    hats: [0, 4, 8, 12],
    swing: 0,
    reverbSec: 0.8,
    reverbSend: 0.05,
    delayBeats: 0.5,
    delayFeedback: 0.25,
    delaySend: 0.1,
    duck: 1,
    crackle: false,
  },
  ambient: {
    id: "ambient",
    name: "Clear-sky Ambient",
    blurb: "Glass pads and slow bells drifting over the island.",
    bpm: [60, 72],
    modes: { bright: MODES.lydian, dark: MODES.dorian },
    progressions: {
      bright: [[0, 1, 0, 5], [0, 5, 1, 0], [4, 1, 0, 0]],
      dark: [[0, 3, 0, 3], [0, 2, 3, 0], [6, 3, 0, 0]],
    },
    chordTones: [0, 2, 4, 8],
    lead: "bell",
    leadRange: [64, 91],
    leadGrid: 4,
    leadMaxBeats: 3,
    bass: "drone",
    pad: "glass",
    arp: "lift",
    kit: "soft",
    kick: [],
    dropKick: [0, 8],
    snare: [],
    hats: [],
    swing: 0,
    reverbSec: 4.5,
    reverbSend: 0.45,
    delayBeats: 1.5,
    delayFeedback: 0.5,
    delaySend: 0.25,
    duck: 0.8,
    crackle: false,
    calm: true,
  },
  piano: {
    id: "piano",
    name: "Rainy-day Piano",
    blurb: "A felt piano by the window while the rain keeps time.",
    bpm: [62, 78],
    modes: { bright: MODES.major, dark: MODES.aeolian },
    progressions: {
      bright: [[0, 4, 5, 3], [0, 2, 3, 4], [3, 0, 4, 5]],
      dark: [[0, 5, 2, 6], [0, 3, 5, 4], [5, 6, 0, 0]],
    },
    chordTones: [0, 2, 4, 8],
    lead: "piano",
    leadRange: [60, 86],
    leadGrid: 2,
    leadMaxBeats: 2,
    bass: "sub",
    pad: "warm",
    arp: "always",
    kit: "soft",
    kick: [],
    dropKick: [0, 10],
    snare: [],
    hats: [],
    swing: 0.2,
    reverbSec: 3.2,
    reverbSend: 0.38,
    delayBeats: 1,
    delayFeedback: 0.3,
    delaySend: 0.12,
    duck: 0.9,
    crackle: false,
    rain: true,
    calm: true,
  },
  breaks: {
    id: "breaks",
    name: "Cloudburst Breaks",
    blurb: "Liquid drum and bass: fast breakbeats under a rolling low end.",
    bpm: [158, 174],
    modes: { bright: MODES.lydian, dark: MODES.dorian },
    progressions: {
      bright: [[0, 0, 4, 4], [0, 0, 5, 3], [3, 3, 0, 0]],
      dark: [[0, 0, 5, 5], [0, 0, 3, 6], [5, 5, 6, 6]],
    },
    chordTones: [0, 2, 4, 6],
    lead: "pluck",
    leadRange: [64, 88],
    leadGrid: 4,
    leadMaxBeats: 2,
    bass: "reese",
    pad: "glass",
    arp: "lift",
    kit: "punchy",
    kick: [0, 10],
    dropKick: [0, 6, 10],
    snare: [4, 12],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    swing: 0,
    reverbSec: 2.2,
    reverbSend: 0.24,
    delayBeats: 1.5,
    delayFeedback: 0.38,
    delaySend: 0.2,
    duck: 0.5,
    crackle: false,
  },
  marimba: {
    id: "marimba",
    name: "Trade-wind Marimba",
    blurb: "Wooden mallets, shakers and a warm island breeze.",
    bpm: [96, 112],
    modes: { bright: MODES.major, dark: MODES.dorian },
    progressions: {
      bright: [[0, 3, 4, 3], [0, 5, 3, 4], [3, 4, 0, 5]],
      dark: [[0, 3, 0, 4], [0, 6, 3, 4], [3, 6, 0, 0]],
    },
    chordTones: [0, 2, 4],
    lead: "mallet",
    leadRange: [60, 84],
    leadGrid: 2,
    leadMaxBeats: 1,
    bass: "sub",
    pad: "warm",
    arp: "always",
    kit: "dusty",
    kick: [0, 6, 8],
    dropKick: [0, 6, 8, 14],
    snare: [4, 12],
    hats: [0, 2, 3, 4, 6, 8, 10, 11, 12, 14],
    swing: 0.18,
    reverbSec: 1.6,
    reverbSend: 0.2,
    delayBeats: 0.75,
    delayFeedback: 0.3,
    delaySend: 0.16,
    duck: 0.75,
    crackle: false,
  },
};

export const VIBES: { id: VibeId; name: string; blurb: string }[] = (Object.keys(VIBE_DEFS) as VibeId[]).map((id) => ({
  id,
  name: VIBE_DEFS[id].name,
  blurb: VIBE_DEFS[id].blurb,
}));
