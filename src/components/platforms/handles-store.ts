import { PLATFORMS } from "@/lib/platforms/registry";
import type { PlatformId } from "@/lib/platforms/types";

export type Handles = Partial<Record<PlatformId, string>>;

const EMPTY: Handles = Object.freeze({});
const cache = new Map<string, Handles>();
const listeners = new Set<() => void>();

function storageKey(login: string) {
  return `wrap:platforms:${login.toLowerCase()}`;
}

function read(login: string): Handles {
  try {
    const raw = window.localStorage.getItem(storageKey(login));
    if (!raw) return EMPTY;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return EMPTY;
    const record = parsed as Record<string, unknown>;
    const handles: Handles = {};
    for (const { id } of PLATFORMS) {
      const value = record[id];
      if (typeof value === "string" && value) handles[id] = value.slice(0, 64);
    }
    return handles;
  } catch {
    return EMPTY;
  }
}

export function subscribeHandles(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Stable per-login snapshot for `useSyncExternalStore`. */
export function getHandles(login: string): Handles {
  const key = login.toLowerCase();
  let handles = cache.get(key);
  if (!handles) {
    handles = read(login);
    cache.set(key, handles);
  }
  return handles;
}

export function getServerHandles(): Handles {
  return EMPTY;
}

export function setHandle(login: string, id: PlatformId, value: string) {
  const next: Handles = { ...getHandles(login) };
  if (value) next[id] = value;
  else delete next[id];
  cache.set(login.toLowerCase(), next);
  try {
    if (Object.keys(next).length) window.localStorage.setItem(storageKey(login), JSON.stringify(next));
    else window.localStorage.removeItem(storageKey(login));
  } catch {
    // Private mode or a full quota: the handles still work for this visit.
  }
  listeners.forEach((listener) => listener());
}
