import type { CSSProperties } from "react";
import styles from "./progress-bar.module.css";

type ProgressBarProps = {
  /** 0..1, or null for an indeterminate shimmer. */
  value: number | null;
  /** Current stage, shown above the bar and announced. */
  label?: string;
  /** Accessible name when `label` is not set. */
  ariaLabel?: string;
  className?: string;
};

/** Ember-filled progress track with a fire shimmer. */
export function ProgressBar({ value, label, ariaLabel, className }: ProgressBarProps) {
  const share = value === null ? null : Math.max(0, Math.min(1, value));
  return (
    <div className={[styles.wrap, className ?? ""].join(" ")}>
      {label || share !== null ? (
        <div className={styles.head}>
          <span className={styles.label} aria-live="polite">
            {label}
          </span>
          {share !== null ? <span className={styles.pct}>{Math.round(share * 100)}%</span> : null}
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-label={label ?? ariaLabel ?? "Progress"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share === null ? undefined : Math.round(share * 100)}
        className={[styles.track, share === null ? styles.indeterminate : ""].join(" ")}
      >
        <div className={styles.fill} style={{ "--p": share ?? 0.4 } as CSSProperties} />
      </div>
    </div>
  );
}
