"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_HEAT_ID, HEAT_FROM_PALETTE, HEAT_SCHEMES } from "@/engine/palettes";

/** The heatmap colour scheme is one app-wide preference, kept in localStorage. */
const KEY = "wrap:heat";
const listeners = new Set<() => void>();
let current: string | null = null;

function valid(id: string | null) {
  return id === HEAT_FROM_PALETTE || HEAT_SCHEMES.some((scheme) => scheme.id === id) ? (id as string) : DEFAULT_HEAT_ID;
}

function read() {
  if (current === null) {
    try {
      current = valid(window.localStorage.getItem(KEY));
    } catch {
      current = DEFAULT_HEAT_ID;
    }
  }
  return current;
}

export function setHeatId(id: string) {
  current = valid(id);
  try {
    window.localStorage.setItem(KEY, current);
  } catch {
    // private mode: keep it for this visit only
  }
  listeners.forEach((listener) => listener());
}

export function useHeatId() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => DEFAULT_HEAT_ID,
  );
}
