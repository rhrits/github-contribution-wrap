"use client";

import { HEAT_FROM_PALETTE, HEAT_SCHEMES, heatRamp, paletteById, type Palette } from "@/engine/palettes";
import { setHeatId, useHeatId } from "@/lib/studio/heat";
import styles from "./heat-picker.module.css";

/** Heatmap colour chooser. Reads and writes the app-wide heat preference itself. */
export function HeatPicker({ palette, compact = false }: { palette: Palette; compact?: boolean }) {
  const heatId = useHeatId();
  const base = paletteById(palette.id);
  const options = [...HEAT_SCHEMES.map((scheme) => ({ id: scheme.id, name: scheme.name })), { id: HEAT_FROM_PALETTE, name: `${base.name} inks` }];
  return (
    <div className={[styles.row, compact ? styles.compact : ""].join(" ")} role="group" aria-label="Heatmap colour">
      {options.map((option) => {
        const ramp = heatRamp(base, option.id);
        return (
          <button
            key={option.id}
            type="button"
            className={styles.chip}
            aria-pressed={heatId === option.id}
            aria-label={`${option.name} heatmap`}
            title={option.name}
            onClick={() => setHeatId(option.id)}
          >
            {ramp.slice(1).map((color, index) => (
              <i key={index} style={{ background: color }} />
            ))}
          </button>
        );
      })}
    </div>
  );
}

export function heatName(palette: Palette) {
  if (palette.heatId === HEAT_FROM_PALETTE) return `${palette.name} inks`;
  return HEAT_SCHEMES.find((scheme) => scheme.id === palette.heatId)?.name ?? "GitHub green";
}
