"use client";

import { useMemo, type PointerEvent } from "react";

/**
 * Pointer-driven 3D tilt. Spread the returned handlers on an element whose CSS reads
 * `--tilt-x` / `--tilt-y` (angles) and `--glare-x` / `--glare-y` (percentages).
 * Mouse only, and it does nothing when the user prefers reduced motion.
 */
export function useTilt<T extends HTMLElement>(maxDeg = 5) {
  return useMemo(() => {
    const clear = (el: HTMLElement) => {
      for (const name of ["--tilt-x", "--tilt-y", "--glare-x", "--glare-y"]) el.style.removeProperty(name);
    };
    return {
      onPointerMove(event: PointerEvent<T>) {
        if (event.pointerType !== "mouse") return;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const el = event.currentTarget;
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height) return;
        const px = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
        const py = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
        el.style.setProperty("--tilt-x", `${((0.5 - py) * 2 * maxDeg).toFixed(2)}deg`);
        el.style.setProperty("--tilt-y", `${((px - 0.5) * 2 * maxDeg).toFixed(2)}deg`);
        el.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
        el.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
      },
      onPointerLeave(event: PointerEvent<T>) {
        clear(event.currentTarget);
      },
    };
  }, [maxDeg]);
}
