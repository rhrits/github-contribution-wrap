import { readJson, writeJson } from "./storage";

/**
 * Player preferences that are not tied to a GitHub login. Kept in localStorage; works as a React
 * external store (`subscribeSettings` + `getSettings`). Add a field here, its default below and one line
 * in `sanitize`, and it is stored and restored with the rest.
 */
export type Settings = {
  /** Show a building's card as soon as the player is next to it, without a click. */
  autoCards: boolean;
  /** The first-run guide has been finished or skipped. */
  guideDone: boolean;
  /** Show a one-line tip the first time the player meets a plane, a ring, a stall and so on. */
  tips: boolean;
  /** Ids of the first-time tips that have already been shown. */
  tipsSeen: string[];
};

export const DEFAULT_SETTINGS: Settings = { autoCards: false, guideDone: false, tips: true, tipsSeen: [] };

const MAX_TIPS = 32;

const KEY = "git-gta:settings:v1";

let settings: Settings | null = null;
const listeners = new Set<() => void>();

function flag(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

/** Short, distinct ids only. */
function idList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && /^[a-z-]{1,24}$/.test(item) && !out.includes(item) && out.length < MAX_TIPS) out.push(item);
  }
  return out;
}

/** Stored data is never trusted. */
function sanitize(raw: unknown): Settings {
  if (!raw || typeof raw !== "object") return DEFAULT_SETTINGS;
  const source = raw as Record<string, unknown>;
  return {
    autoCards: flag(source.autoCards, DEFAULT_SETTINGS.autoCards),
    guideDone: flag(source.guideDone, DEFAULT_SETTINGS.guideDone),
    tips: flag(source.tips, DEFAULT_SETTINGS.tips),
    tipsSeen: idList(source.tipsSeen),
  };
}

/** Stable reference until a setting changes. */
export function getSettings(): Settings {
  if (settings === null) settings = typeof window === "undefined" ? DEFAULT_SETTINGS : sanitize(readJson(KEY));
  return settings;
}

export function getSettingsServer(): Settings {
  return DEFAULT_SETTINGS;
}

/** For useSyncExternalStore. */
export function subscribeSettings(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  const current = getSettings();
  if (current[key] === value) return;
  settings = { ...current, [key]: value };
  writeJson(KEY, settings);
  for (const listener of listeners) listener();
}
