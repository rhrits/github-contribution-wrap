"use client";

import { Segmented } from "@/components/ui/segmented";
import { Swatch } from "@/components/ui/swatch";
import { HeatPicker, heatName } from "@/components/ui/heat-picker";
import { FORMATS, PALETTES, type FormatId, type ShowFlags } from "@/engine";
import type { Palette } from "@/engine/palettes";
import type { WrapData } from "@/lib/wrap/types";
import { ShowToggles } from "./show-toggles";
import styles from "./panels.module.css";

type StyleProps = {
  data: WrapData;
  show: ShowFlags;
  onShow: (key: keyof ShowFlags, value: boolean) => void;
  palette: Palette;
  onPalette: (id: string) => void;
  formatId: FormatId;
  onFormat: (id: FormatId) => void;
};

const SHORT: Record<FormatId, string> = { story: "Story", portrait: "Post", square: "Square", landscape: "Wide", og: "Link" };

export function FormatPicker({
  formatId,
  onFormat,
  size = "md",
  compact = false,
}: {
  formatId: FormatId;
  onFormat: (id: FormatId) => void;
  size?: "sm" | "md";
  compact?: boolean;
}) {
  return (
    <Segmented
      label="Format"
      size={size}
      scroll
      value={formatId}
      onChange={onFormat}
      options={FORMATS.map((f) => ({ value: f.id, label: compact ? SHORT[f.id] : f.label, ariaLabel: `${f.label}: ${f.hint}` }))}
    />
  );
}

export function PalettePicker({ palette, onPalette, size = 36 }: { palette: Palette; onPalette: (id: string) => void; size?: number }) {
  return (
    <div className={styles.swatches} role="group" aria-label="Palette">
      {PALETTES.map((p) => (
        <Swatch key={p.id} palette={p} selected={p.id === palette.id} onSelect={onPalette} size={size} />
      ))}
    </div>
  );
}

export function StylePanel({ data, show, onShow, palette, onPalette, formatId, onFormat }: StyleProps) {
  const format = FORMATS.find((f) => f.id === formatId) ?? FORMATS[0];
  return (
    <div className={styles.panel}>
      <section className={styles.section}>
        <h3 className={styles.heading}>What appears on your cards</h3>
        <p className={styles.note}>Everything comes from your public GitHub profile. Switch off anything you would rather keep to yourself.</p>
        <ShowToggles show={show} data={data} onChange={onShow} />
      </section>
      <section className={styles.section}>
        <h3 className={styles.heading}>Palette</h3>
        <PalettePicker palette={palette} onPalette={onPalette} />
        <p className={styles.note}>{palette.name}</p>
      </section>
      <section className={styles.section}>
        <h3 className={styles.heading}>Heatmap colour</h3>
        <HeatPicker palette={palette} />
        <p className={styles.note}>{heatName(palette)} · used by every contribution chart</p>
      </section>
      <section className={styles.section}>
        <h3 className={styles.heading}>Format</h3>
        <FormatPicker formatId={formatId} onFormat={onFormat} size="sm" />
        <p className={styles.note}>
          {format.w}×{format.h} · {format.hint}
        </p>
      </section>
    </div>
  );
}
