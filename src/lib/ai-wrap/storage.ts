import { parseAnswers, type AiAnswers } from "./questions";

/** What is kept in localStorage: the answers and whether the questionnaire was finished. */
export type AiWrapSave = { answers: AiAnswers; done: boolean };

const VERSION = 1;
const listeners = new Set<() => void>();
/** Fallback for browsers where localStorage throws (private mode, blocked storage). */
const memory = new Map<string, string>();
const parsed = new Map<string, { raw: string | null; value: AiWrapSave | null }>();

export function storageKey(login: string | null): string {
  const id = (login ?? "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return `wrap:ai:${id || "anon"}`;
}

function readRaw(key: string): string | null {
  try {
    const value = window.localStorage.getItem(key);
    if (value !== null) return value;
  } catch {
    // fall through to memory
  }
  return memory.get(key) ?? null;
}

/** Snapshot for useSyncExternalStore: referentially stable until the stored string changes. */
export function readSave(key: string): AiWrapSave | null {
  if (typeof window === "undefined") return null;
  const raw = readRaw(key);
  const hit = parsed.get(key);
  if (hit && hit.raw === raw) return hit.value;
  let value: AiWrapSave | null = null;
  if (raw) {
    try {
      const data = JSON.parse(raw) as { v?: unknown; answers?: unknown; done?: unknown } | null;
      if (data && typeof data === "object" && data.v === VERSION) value = { answers: parseAnswers(data.answers), done: data.done === true };
    } catch {
      value = null;
    }
  }
  parsed.set(key, { raw, value });
  return value;
}

export function writeSave(key: string, save: AiWrapSave | null): void {
  if (typeof window === "undefined") return;
  if (save) {
    const raw = JSON.stringify({ v: VERSION, answers: save.answers, done: save.done });
    memory.set(key, raw);
    try {
      window.localStorage.setItem(key, raw);
    } catch {
      // storage full or blocked: the in-memory copy keeps this session working
    }
  } else {
    memory.delete(key);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // nothing to remove
    }
  }
  for (const listener of listeners) listener();
}

export function subscribeSave(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith("wrap:ai:")) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
