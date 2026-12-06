import type { CSSProperties } from "react";
import type { Palette } from "@/engine/palettes";

/** CSS variables for the game chrome. Paper chips stay bone-coloured on dark palettes too. */
export function gameVars(palette: Palette): CSSProperties {
  const paper = palette.dark ? palette.ink : palette.bg;
  const paperInk = palette.dark ? palette.bg : palette.ink;
  return {
    "--g-paper": paper,
    "--g-paper-ink": paperInk,
    "--g-ink": "#fff7e6",
    "--g-accent": palette.accents[0],
    "--g-accent-2": palette.accents[1],
    "--g-accent-4": palette.accents[3],
    "--g-on-accent": palette.onAccent,
    "--g-fire": palette.fire[2],
    "--g-heat": palette.heat[3],
    "--g-glass": palette.dark ? palette.glassTint : "rgba(31, 26, 46, 0.42)",
    "--g-glass-ink": "#fff7e6",
  } as CSSProperties;
}

export function formatDuration(seconds: number) {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
