import type { CSSProperties, ReactNode } from "react";
import styles from "./mascot.module.css";

export type MascotId = "pip" | "ember" | "sprout" | "mote";
export type MascotPose = "idle" | "happy" | "sleepy" | "cheer";

export const MASCOT_NAMES: Record<MascotId, string> = {
  pip: "Pip the commit cube",
  ember: "Ember the streak flame",
  sprout: "Sprout the branch plant",
  mote: "Mote the sleepy cloud",
};

const INK = "#1F1A2E";
const HALO = "#FFFAF0";
const STROKE = 4.5;

type MascotProps = {
  id: MascotId;
  pose?: MascotPose;
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** Accessible name; omit for decorative use. */
  title?: string;
  /** Freeze all motion (used in static renders). */
  still?: boolean;
};

/** One of the four Commit Isle mascots as inline SVG with die-cut halo, breathing and blinking. */
export function Mascot({ id, pose = "idle", size = 120, className, style, title, still = false }: MascotProps) {
  const art = ART[id];
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={[styles.mascot, styles[id], styles[pose], still ? styles.still : "", className ?? ""].join(" ")}
      style={style}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <ellipse className={styles.shadow} cx="60" cy="113" rx={art.shadow} ry="4.5" fill={INK} opacity="0.16" />
      <g className={styles.body}>
        <g className={styles.halo}>{art.silhouette(HALO, 15)}</g>
        {pose === "cheer" ? <Arms id={id} /> : null}
        {art.body}
        <Face cx={art.face[0]} cy={art.face[1]} pose={pose} spread={art.spread} />
      </g>
      {pose === "sleepy" ? (
        <g className={styles.zzz} fill={INK} fontFamily="var(--fs)" fontSize="14">
          <text x="92" y="30">z</text>
          <text x="101" y="18" fontSize="10">z</text>
        </g>
      ) : null}
      {pose === "cheer" || pose === "happy" ? <Sparkles /> : null}
    </svg>
  );
}

type Art = {
  silhouette: (fill: string, width: number) => ReactNode;
  body: ReactNode;
  face: [number, number];
  spread: number;
  shadow: number;
};

const PIP_TOP = "M26 42 L40 27 H98 L84 42 Z";
const PIP_SIDE = "M84 42 L98 27 V86 L84 101 Z";
const PIP_PATH = "M26 42 L40 27 H98 V86 L84 101 H26 Z";

const EMBER_OUTER =
  "M60 8 C70 26 94 40 92 72 C90 96 76 108 60 108 C42 108 28 96 28 74 C28 56 40 50 44 32 C50 42 52 46 55 44 C58 34 55 22 60 8 Z";
const EMBER_INNER = "M60 48 C68 60 80 70 78 86 C77 98 69 103 60 103 C50 103 42 97 42 86 C42 74 54 66 60 48 Z";

const SPROUT_POT = "M34 66 H86 L80 106 Q79 109 76 109 H44 Q41 109 40 106 Z";
const SPROUT_STEM = "M60 66 V30 M60 52 C60 44 76 46 76 36";
const LEAF_L = "M60 34 C48 34 38 26 36 16 C48 14 58 22 60 34 Z";
const LEAF_R = "M76 38 C86 40 96 34 100 24 C88 20 78 26 76 38 Z";

const MOTE_PATH =
  "M30 92 C14 92 10 70 26 64 C22 44 44 34 56 44 C62 26 92 28 94 50 C110 50 114 74 100 82 C102 90 96 94 88 92 Z";

const ART: Record<MascotId, Art> = {
  pip: {
    silhouette: (fill, width) => (
      <path d={PIP_PATH} fill={fill} stroke={fill} strokeWidth={width} strokeLinejoin="round" />
    ),
    body: (
      <g stroke={INK} strokeWidth={STROKE} strokeLinejoin="round" strokeLinecap="round">
        <path d="M58 27 V12" fill="none" />
        <circle cx="58" cy="10" r="6" fill="#FF48B0" />
        <rect x="26" y="42" width="58" height="59" rx="7" fill="#FF8A3D" />
        <path d={PIP_TOP} fill="#FFC56B" />
        <path d={PIP_SIDE} fill="#E8432E" />
        <path d="M34 52 H44" stroke="#FFF7D6" strokeWidth="3.5" opacity="0.9" />
        <path d="M40 101 V108 M70 101 V108" />
      </g>
    ),
    face: [55, 72],
    spread: 11,
    shadow: 34,
  },
  ember: {
    silhouette: (fill, width) => (
      <path d={EMBER_OUTER} fill={fill} stroke={fill} strokeWidth={width} strokeLinejoin="round" />
    ),
    body: (
      <g stroke={INK} strokeWidth={STROKE} strokeLinejoin="round" strokeLinecap="round">
        <path className={styles.flicker} d={EMBER_OUTER} fill="#FF5B23" />
        <path className={styles.flickerInner} d={EMBER_INNER} fill="#FFD23F" strokeWidth="3.5" />
        <path d="M45 40 C42 50 38 58 38 66" fill="none" stroke="#FFF7D6" strokeWidth="3.5" opacity="0.85" />
      </g>
    ),
    face: [60, 84],
    spread: 9,
    shadow: 30,
  },
  sprout: {
    silhouette: (fill, width) => (
      <g fill={fill} stroke={fill} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round">
        <path d={SPROUT_POT} />
        <path d={SPROUT_STEM} fill="none" />
        <path d={LEAF_L} />
        <path d={LEAF_R} />
        <rect x="30" y="60" width="60" height="14" rx="5" />
      </g>
    ),
    body: (
      <g stroke={INK} strokeWidth={STROKE} strokeLinejoin="round" strokeLinecap="round">
        <g className={styles.sway}>
          <path d={SPROUT_STEM} fill="none" />
          <path d={LEAF_L} fill="#19B5C9" />
          <path d={LEAF_R} fill="#0F8B8D" />
          <circle cx="60" cy="52" r="4.5" fill="#FF48B0" />
          <circle cx="76" cy="38" r="4" fill="#FFD23F" />
        </g>
        <path d={SPROUT_POT} fill="#E8432E" />
        <rect x="30" y="60" width="60" height="14" rx="5" fill="#FF8A3D" />
        <path d="M40 84 L44 102" stroke="#FFC56B" strokeWidth="3.5" opacity="0.85" />
      </g>
    ),
    face: [61, 89],
    spread: 10,
    shadow: 28,
  },
  mote: {
    silhouette: (fill, width) => (
      <path d={MOTE_PATH} fill={fill} stroke={fill} strokeWidth={width} strokeLinejoin="round" />
    ),
    body: (
      <g stroke={INK} strokeWidth={STROKE} strokeLinejoin="round" strokeLinecap="round">
        <path d={MOTE_PATH} fill="#E6DDF7" />
        <path d="M34 60 C36 52 44 48 50 50" fill="none" stroke="#FFFAF0" strokeWidth="4" />
        <path d="M44 92 C60 96 78 96 90 91" fill="none" stroke="#B9A8E0" strokeWidth="3.5" opacity="0.9" />
      </g>
    ),
    face: [62, 70],
    spread: 11,
    shadow: 36,
  },
};

function Face({ cx, cy, pose, spread }: { cx: number; cy: number; pose: MascotPose; spread: number }) {
  const left = cx - spread;
  const right = cx + spread;
  return (
    <g className={styles.face}>
      <g fill="#FF48B0" opacity="0.55">
        <ellipse cx={left - 6} cy={cy + 8} rx="5" ry="3" />
        <ellipse cx={right + 6} cy={cy + 8} rx="5" ry="3" />
      </g>
      {pose === "happy" ? (
        <g fill="none" stroke={INK} strokeWidth="3.6" strokeLinecap="round">
          <path d={`M${left - 4} ${cy + 1} Q${left} ${cy - 5} ${left + 4} ${cy + 1}`} />
          <path d={`M${right - 4} ${cy + 1} Q${right} ${cy - 5} ${right + 4} ${cy + 1}`} />
        </g>
      ) : pose === "sleepy" ? (
        <g fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round">
          <path d={`M${left - 4} ${cy} Q${left} ${cy + 4} ${left + 4} ${cy}`} />
          <path d={`M${right - 4} ${cy} Q${right} ${cy + 4} ${right + 4} ${cy}`} />
        </g>
      ) : (
        <g className={styles.eyes}>
          <ellipse cx={left} cy={cy} rx="4.2" ry={pose === "cheer" ? 6.2 : 5.4} fill={INK} />
          <ellipse cx={right} cy={cy} rx="4.2" ry={pose === "cheer" ? 6.2 : 5.4} fill={INK} />
          <circle cx={left + 1.4} cy={cy - 2} r="1.5" fill="#FFFAF0" />
          <circle cx={right + 1.4} cy={cy - 2} r="1.5" fill="#FFFAF0" />
        </g>
      )}
      {pose === "cheer" ? (
        <path
          d={`M${cx - 6} ${cy + 8} H${cx + 6} Q${cx + 6} ${cy + 17} ${cx} ${cy + 17} Q${cx - 6} ${cy + 17} ${cx - 6} ${cy + 8} Z`}
          fill="#7A1E3A"
          stroke={INK}
          strokeWidth="3"
          strokeLinejoin="round"
        />
      ) : pose === "sleepy" ? (
        <ellipse cx={cx} cy={cy + 10} rx="2.6" ry="3" fill="#7A1E3A" stroke={INK} strokeWidth="2.4" />
      ) : (
        <path
          d={pose === "happy" ? `M${cx - 7} ${cy + 8} Q${cx} ${cy + 16} ${cx + 7} ${cy + 8}` : `M${cx - 4.5} ${cy + 9} Q${cx} ${cy + 13} ${cx + 4.5} ${cy + 9}`}
          fill="none"
          stroke={INK}
          strokeWidth="3.4"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

const ARM_ANCHORS: Record<MascotId, [number, number, number, number]> = {
  pip: [26, 74, 98, 66],
  ember: [30, 80, 90, 80],
  sprout: [36, 86, 84, 86],
  mote: [18, 76, 104, 72],
};

function Arms({ id }: { id: MascotId }) {
  const [lx, ly, rx, ry] = ARM_ANCHORS[id];
  return (
    <g className={styles.arms} fill="none" stroke={INK} strokeWidth={STROKE} strokeLinecap="round">
      <path d={`M${lx} ${ly} Q${lx - 12} ${ly - 8} ${lx - 10} ${ly - 24}`} />
      <path d={`M${rx} ${ry} Q${rx + 12} ${ry - 8} ${rx + 10} ${ry - 24}`} />
    </g>
  );
}

function Sparkles() {
  return (
    <g className={styles.sparkles} fill="#FFD23F" stroke={INK} strokeWidth="2.2" strokeLinejoin="round">
      <path d="M14 22 L17 29 L24 32 L17 35 L14 42 L11 35 L4 32 L11 29 Z" />
      <path d="M104 46 L106 51 L111 53 L106 55 L104 60 L102 55 L97 53 L102 51 Z" />
    </g>
  );
}
