import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import styles from "./panels.module.css";

type TapeSpot = "left" | "right" | "both" | "top";

type PaperPanelProps = HTMLAttributes<HTMLDivElement> & {
  torn?: "top" | "bottom" | "both";
  tape?: TapeSpot;
  /** Tape tint (any CSS colour); defaults to the sun accent. */
  tapeColor?: string;
  /** Slight tilt in degrees for collage layouts. */
  tilt?: number;
  /** Raised (lifted shadow) or flat. */
  lifted?: boolean;
};

/** A sheet of grained paper stock, optionally torn and taped down. */
export function PaperPanel({ torn, tape, tapeColor, tilt, lifted = true, className, style, children, ...rest }: PaperPanelProps) {
  const sheetClass = ["paper", styles.paper, torn ? `torn-${torn}` : styles.rounded, lifted && !torn ? styles.lifted : ""];
  if (!torn && !tape && !tilt) {
    return (
      <div className={[...sheetClass, className ?? ""].join(" ")} style={style} {...rest}>
        {children}
      </div>
    );
  }
  return (
    <div
      className={[styles.frame, torn && lifted ? "torn-shadow" : "", className ?? ""].join(" ")}
      style={{ ...style, "--tilt": `${tilt ?? 0}deg` } as CSSProperties}
      {...rest}
    >
      <div className={[...sheetClass, styles.fill].join(" ")}>{children}</div>
      {tape ? <Tapes spot={tape} color={tapeColor} /> : null}
    </div>
  );
}

function Tapes({ spot, color }: { spot: TapeSpot; color?: string }) {
  const style = (rot: number): CSSProperties => ({ "--tape-rot": `${rot}deg`, ...(color ? { "--tape": color } : {}) }) as CSSProperties;
  return (
    <>
      {spot === "left" || spot === "both" ? <span className={["tape", styles.tapeLeft].join(" ")} style={style(-32)} /> : null}
      {spot === "right" || spot === "both" ? <span className={["tape", styles.tapeRight].join(" ")} style={style(28)} /> : null}
      {spot === "top" ? <span className={["tape", styles.tapeTop].join(" ")} style={style(-3)} /> : null}
    </>
  );
}

type GlassPanelProps = HTMLAttributes<HTMLDivElement> & {
  /** Paint a flickering fire glow behind the pane (glass should always sit over fire or texture). */
  fire?: boolean;
  /** Where the fire sits, as a CSS position inside the wrapper. */
  firePosition?: "bottom" | "center";
  children: ReactNode;
};

/** Frosted lantern pane: blur, tint, light edge, sheen and grain. */
export function GlassPanel({ fire = false, firePosition = "bottom", className, children, ...rest }: GlassPanelProps) {
  if (!fire) {
    return (
      <div className={["glass", styles.glass, className ?? ""].join(" ")} {...rest}>
        {children}
      </div>
    );
  }
  return (
    <div className={[styles.lantern, className ?? ""].join(" ")} {...rest}>
      <div className={["fire-glow", styles.fire, styles[firePosition]].join(" ")} aria-hidden="true" />
      <div className={["glass", styles.glass, styles.pane].join(" ")}>{children}</div>
    </div>
  );
}
