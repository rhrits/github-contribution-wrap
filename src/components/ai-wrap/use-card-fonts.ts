"use client";

import { useEffect, useState } from "react";
import { CANVAS_FONTS, type CanvasFonts } from "@/lib/fonts";

const WEIGHTS: Record<keyof CanvasFonts, number[]> = {
  display: [400],
  sticker: [400],
  body: [400, 500, 600, 700],
  mono: [600, 700],
  hand: [500],
};

let pending: Promise<void> | null = null;

/** Loads every face the canvas cards use (never rejects). */
export function loadCardFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  if (!pending) {
    const jobs: Promise<unknown>[] = [];
    (Object.keys(WEIGHTS) as (keyof CanvasFonts)[]).forEach((family) => {
      WEIGHTS[family].forEach((weight) => jobs.push(document.fonts.load(`${weight} 32px ${CANVAS_FONTS[family]}`, "Ag01%")));
    });
    pending = Promise.allSettled(jobs).then(() => undefined);
  }
  return pending;
}

/** True once the canvas fonts are usable; canvases should redraw when it flips. */
export function useCardFonts(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void loadCardFonts().then(() => {
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return ready;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
