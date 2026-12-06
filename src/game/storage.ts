/** Small localStorage-backed stores for the game: saved places. Safe when storage is unavailable. */

export type PlaceKind = "repo" | "user" | "org";

/** Anything with a lobby: a repository (`owner/name`) or an account (login). */
export type Place = { kind: PlaceKind; name: string };

export type SavedPlace = Place & { savedAt: number };

const SAVED_KEY = "git-gta:saved-places:v1";
const MAX_SAVED = 200;
const EMPTY: SavedPlace[] = [];

let saved: SavedPlace[] | null = null;
const listeners = new Set<() => void>();

export function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a full quota: the choice simply lasts for this page only.
  }
}

function parse(raw: unknown): SavedPlace[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedPlace[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { kind, name, savedAt } = item as { kind?: unknown; name?: unknown; savedAt?: unknown };
    if ((kind !== "repo" && kind !== "user" && kind !== "org") || typeof name !== "string" || !name || name.length > 200) continue;
    out.push({ kind, name, savedAt: typeof savedAt === "number" ? savedAt : 0 });
  }
  return out.slice(0, MAX_SAVED);
}

function current(): SavedPlace[] {
  if (saved === null) saved = typeof window === "undefined" ? [] : parse(readJson(SAVED_KEY));
  return saved;
}

/** For useSyncExternalStore. */
export function subscribeSaved(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Stable reference until the list changes. Newest first. */
export function getSaved(): SavedPlace[] {
  return current();
}

export function getSavedServer(): SavedPlace[] {
  return EMPTY;
}

export function isSaved(list: SavedPlace[], place: Place) {
  const name = place.name.toLowerCase();
  return list.some((item) => (item.kind === "repo") === (place.kind === "repo") && item.name.toLowerCase() === name);
}

/** Adds the place, or removes it when it is already saved. */
export function toggleSaved(place: Place) {
  const list = current();
  const name = place.name.toLowerCase();
  const without = list.filter((item) => !((item.kind === "repo") === (place.kind === "repo") && item.name.toLowerCase() === name));
  saved = without.length !== list.length ? without : [{ kind: place.kind, name: place.name, savedAt: Date.now() }, ...list].slice(0, MAX_SAVED);
  writeJson(SAVED_KEY, saved);
  for (const listener of listeners) listener();
}
