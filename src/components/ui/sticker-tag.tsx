import type { CSSProperties, ReactNode } from "react";
import styles from "./sticker-tag.module.css";

export type StickerTone = "ember" | "pink" | "blue" | "sun" | "ink" | "paper";

type StickerTagProps = {
  children: ReactNode;
  tone?: StickerTone;
  /** Degrees; keep within ±8. */
  rotate?: number;
  size?: "sm" | "md" | "lg";
  shape?: "pill" | "badge" | "star";
  icon?: ReactNode;
  className?: string;
  style?: CSSProperties;
};

/** Die-cut vinyl label: chunky sticker type, paper halo, soft lift shadow. Decorative by default. */
export function StickerTag({
  children,
  tone = "ember",
  rotate = -4,
  size = "md",
  shape = "pill",
  icon,
  className,
  style,
}: StickerTagProps) {
  return (
    <span
      className={[styles.sticker, styles[tone], styles[size], styles[shape], className ?? ""].join(" ")}
      style={{ ...style, "--rot": `${rotate}deg` } as CSSProperties}
    >
      {icon ? <span className={styles.icon}>{icon}</span> : null}
      <span className={styles.text}>{children}</span>
    </span>
  );
}
