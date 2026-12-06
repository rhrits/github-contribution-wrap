"use client";

import type { CSSProperties } from "react";
import type { Palette } from "@/engine/palettes";
import styles from "./swatch.module.css";

type SwatchProps = {
  palette: Palette;
  selected: boolean;
  onSelect: (id: string) => void;
  /** Show the palette name under the dot. */
  showName?: boolean;
  size?: number;
};

/** Palette dot: paper stock with its ink ring and a wedge of each accent. */
export function Swatch({ palette, selected, onSelect, showName = false, size = 40 }: SwatchProps) {
  const [a, b, c, d] = palette.accents;
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${palette.name} palette`}
      title={palette.name}
      className={[styles.swatch, selected ? styles.selected : ""].join(" ")}
      onClick={() => onSelect(palette.id)}
    >
      <span
        className={styles.dot}
        aria-hidden="true"
        style={
          {
            "--size": `${size}px`,
            "--paper": palette.bg,
            "--ring": palette.ink,
            background: `conic-gradient(from 200deg, ${a} 0 25%, ${b} 0 50%, ${c} 0 75%, ${d} 0)`,
          } as CSSProperties
        }
      >
        <span className={styles.core} style={{ background: palette.bg }}>
          <span className={styles.heat} style={{ background: palette.heat[3] }} />
        </span>
      </span>
      {showName ? <span className={styles.name}>{palette.name}</span> : null}
    </button>
  );
}
