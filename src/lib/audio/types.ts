export type VibeId = "lofi" | "synthwave" | "chiptune" | "ambient" | "piano" | "breaks" | "marimba";

export type Voice =
  | "kick"
  | "snare"
  | "hat"
  | "bass"
  | "lead"
  | "pad"
  | "arp"
  | "riser"
  | "impact"
  | "crackle";

export type Note = {
  /** Start, in beats from the top of the piece (swing already applied). */
  beat: number;
  voice: Voice;
  /** MIDI pitch; ignored by unpitched voices. */
  midi: number;
  /** 0..1 */
  vel: number;
  /** Length in beats. */
  dur: number;
  /** -1..1 */
  pan: number;
};

/** What a bar does in the arrangement. */
export type SectionKind = "intro" | "verse" | "streak" | "build" | "drop" | "breakdown" | "outro";

export type Score = {
  vibe: VibeId;
  seed: number;
  bpm: number;
  beatsPerBar: number;
  bars: number;
  lengthBeats: number;
  /** Exact length in seconds: bars * beatsPerBar * 60 / bpm. */
  durationSec: number;
  /** Tonic as a MIDI pitch class 0-11. */
  rootPc: number;
  /** Seven-note mode, semitones above the tonic. */
  scale: number[];
  /** Five-note pentatonic used by the lead and SFX, semitones above the tonic. */
  pentatonic: number[];
  /** True when the second half of the year was at least as busy as the first. */
  bright: boolean;
  /** One entry per bar. */
  sections: SectionKind[];
  /** Arrangement energy per bar, 0..1. */
  energy: number[];
  /** Bar index of the drop (the busiest day's bar). */
  dropBar: number;
  /** Sorted by beat. */
  notes: Note[];
};
