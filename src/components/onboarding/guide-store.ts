"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

export type GuideStep = "story" | "studio" | "game";

/** Recommended first-run order. */
export const GUIDE_ORDER: readonly GuideStep[] = ["story", "studio", "game"];

export type GuideState = {
  /** The welcome screen has been answered (started or skipped). */
  seen: boolean;
  /** The user asked not to see the guide on the hub. */
  hidden: boolean;
  /** Steps the user has opened at least once. */
  done: GuideStep[];
};

const DEFAULT_STATE: GuideState = { seen: false, hidden: false, done: [] };

const cache = new Map<string, GuideState>();
const listeners = new Set<() => void>();
const storageKey = (login: string) => `wrap:guide:${login.toLowerCase()}`;

function read(login: string): GuideState {
  const key = login.toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;
  let state = DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(storageKey(login));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GuideState>;
      const done = Array.isArray(parsed.done) ? GUIDE_ORDER.filter((step) => parsed.done?.includes(step)) : [];
      state = { seen: parsed.seen === true, hidden: parsed.hidden === true, done };
    }
  } catch {
    // Corrupt or unavailable storage: treat as a first visit.
  }
  cache.set(key, state);
  return state;
}

function write(login: string, state: GuideState) {
  cache.set(login.toLowerCase(), state);
  try {
    window.localStorage.setItem(storageKey(login), JSON.stringify(state));
  } catch {
    // Storage full or blocked: the guide still works for this visit.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export type Guide = {
  state: GuideState;
  /** The first step not opened yet, or null when all three are done. */
  next: GuideStep | null;
  /** 0-3 */
  doneCount: number;
  /** Mark a step as opened (also counts as having answered the welcome screen). */
  complete: (step: GuideStep) => void;
  /** Dismiss the welcome screen and keep the guide off the hub. */
  skip: () => void;
  /** Hide the hub coach card. */
  hide: () => void;
  /** Bring the hub coach card back (progress is kept). */
  show: () => void;
};

/** First-run guide progress, remembered per GitHub login in localStorage. */
export function useGuide(login: string | null): Guide {
  const state = useSyncExternalStore(
    subscribe,
    () => (login ? read(login) : DEFAULT_STATE),
    () => DEFAULT_STATE,
  );

  const complete = useCallback(
    (step: GuideStep) => {
      if (!login) return;
      const current = read(login);
      const done = GUIDE_ORDER.filter((id) => id === step || current.done.includes(id));
      write(login, { ...current, seen: true, done });
    },
    [login],
  );
  const skip = useCallback(() => {
    if (login) write(login, { ...read(login), seen: true, hidden: true });
  }, [login]);
  const hide = useCallback(() => {
    if (login) write(login, { ...read(login), seen: true, hidden: true });
  }, [login]);
  const show = useCallback(() => {
    if (login) write(login, { ...read(login), seen: true, hidden: false });
  }, [login]);

  return useMemo(
    () => ({
      state,
      next: GUIDE_ORDER.find((step) => !state.done.includes(step)) ?? null,
      doneCount: state.done.length,
      complete,
      skip,
      hide,
      show,
    }),
    [state, complete, skip, hide, show],
  );
}
