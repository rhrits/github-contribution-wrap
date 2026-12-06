"use client";

import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_SHOW, type ElementTransform, type FormatId, type PlacedSticker, type ShowFlags } from "@/engine/types";
import type { VibeId } from "@/lib/audio/types";

/**
 * The user's customisation of their wrap, shared by the story player, the studio and the exporters,
 * and persisted per GitHub login in localStorage.
 */
export type CardCustomisation = { transforms: Record<string, ElementTransform>; stickers: PlacedSticker[] };

export type StudioState = {
  show: ShowFlags;
  /** Keyed by card id. */
  perCard: Record<string, CardCustomisation>;
  formatId: FormatId;
  vibe: VibeId;
  /** Optional AI/template narrator line the user chose to keep, shown in share text. */
  roast: string | null;
};

export const DEFAULT_STUDIO_STATE: StudioState = {
  show: DEFAULT_SHOW,
  perCard: {},
  formatId: "story",
  vibe: "lofi",
  roast: null,
};

const EMPTY_CARD: CardCustomisation = { transforms: {}, stickers: [] };

const cache = new Map<string, StudioState>();
const listeners = new Map<string, Set<() => void>>();
const storageKey = (login: string) => `wrap:studio:${login.toLowerCase()}`;

function read(login: string): StudioState {
  const cached = cache.get(login);
  if (cached) return cached;
  let state = DEFAULT_STUDIO_STATE;
  try {
    const raw = window.localStorage.getItem(storageKey(login));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioState>;
      state = { ...DEFAULT_STUDIO_STATE, ...parsed, show: { ...DEFAULT_SHOW, ...parsed.show }, perCard: parsed.perCard ?? {} };
    }
  } catch {
    // Corrupt or unavailable storage: fall back to defaults.
  }
  cache.set(login, state);
  return state;
}

function write(login: string, state: StudioState) {
  cache.set(login, state);
  try {
    window.localStorage.setItem(storageKey(login), JSON.stringify(state));
  } catch {
    // Storage full or blocked: keep the in-memory state.
  }
  listeners.get(login)?.forEach((listener) => listener());
}

export function cardCustomisation(state: StudioState, cardId: string): CardCustomisation {
  return state.perCard[cardId] ?? EMPTY_CARD;
}

export function useStudioState(login: string) {
  const subscribe = useCallback(
    (listener: () => void) => {
      const set = listeners.get(login) ?? new Set();
      listeners.set(login, set);
      set.add(listener);
      return () => set.delete(listener);
    },
    [login],
  );
  const state = useSyncExternalStore(subscribe, () => read(login), () => DEFAULT_STUDIO_STATE);

  const update = useCallback(
    (change: Partial<StudioState> | ((current: StudioState) => StudioState)) => {
      const current = read(login);
      write(login, typeof change === "function" ? change(current) : { ...current, ...change });
    },
    [login],
  );

  const updateCard = useCallback(
    (cardId: string, change: (current: CardCustomisation) => CardCustomisation) => {
      const current = read(login);
      write(login, { ...current, perCard: { ...current.perCard, [cardId]: change(cardCustomisation(current, cardId)) } });
    },
    [login],
  );

  const reset = useCallback(() => write(login, { ...DEFAULT_STUDIO_STATE, formatId: read(login).formatId, vibe: read(login).vibe }), [login]);

  return { state, update, updateCard, reset };
}
