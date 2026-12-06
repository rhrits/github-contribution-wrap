import styles from "./git-gta-art.module.css";

const GREENS = ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"];

/** Deterministic pseudo-random in [0, 1) so server and client draw the same city. */
function noise(a: number, b: number) {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

const COLS = 7;
const PERIOD = 8;
const ROWS = PERIOD * 3;
const UNIT = 14;

/** Road tiles: one calendar week per row, repeating every PERIOD rows so the scroll loops cleanly. */
const TILES = Array.from({ length: ROWS * COLS }, (_, index) => {
  const row = Math.floor(index / COLS);
  const col = index % COLS;
  const n = noise(row % PERIOD, col);
  const level = n > 0.82 ? 4 : n > 0.58 ? 3 : n > 0.36 ? 2 : n > 0.14 ? 1 : 0;
  return { row, col, level };
});

const BUILDINGS = Array.from({ length: 22 }, (_, index) => {
  const width = 14 + Math.round(noise(index, 3) * 12);
  const height = 26 + Math.round(noise(index, 7) * 62);
  return { x: index * 19 - 6, width, height };
});

const STARS = Array.from({ length: 26 }, (_, index) => ({
  x: Math.round(noise(index, 11) * 400),
  y: Math.round(noise(index, 17) * 70),
  r: 0.5 + noise(index, 23) * 0.9,
}));

/** Pure SVG/CSS night city with a road of GitHub-green contribution cubes. Decorative. */
export function GitGtaArt({ className }: { className?: string }) {
  return (
    <div className={[styles.art, className ?? ""].join(" ")} aria-hidden="true">
      <svg className={styles.sky} viewBox="0 0 400 150" preserveAspectRatio="xMidYMax slice" focusable="false">
        {STARS.map((star, index) => (
          <circle key={index} className={index % 3 === 0 ? styles.twinkle : undefined} cx={star.x} cy={star.y} r={star.r} fill="#e6edf3" opacity={0.75} />
        ))}
        <circle cx="322" cy="34" r="15" fill="#f0f6c8" opacity="0.92" />
        <circle cx="316" cy="30" r="13" fill="#141a33" />
        {BUILDINGS.map((building, index) => {
          const top = 150 - building.height;
          const cols = Math.max(1, Math.floor((building.width - 4) / 5));
          const rows = Math.max(1, Math.floor((building.height - 6) / 7));
          return (
            <g key={index}>
              <rect x={building.x} y={top} width={building.width} height={building.height} fill={index % 2 ? "#0b0f1c" : "#10162a"} />
              {Array.from({ length: cols * rows }, (_, w) => {
                const lit = noise(index * 31 + w, 5);
                if (lit < 0.55) return null;
                return (
                  <rect
                    key={w}
                    x={building.x + 3 + (w % cols) * 5}
                    y={top + 4 + Math.floor(w / cols) * 7}
                    width={2.6}
                    height={3.6}
                    fill={lit > 0.9 ? "#ffd866" : lit > 0.75 ? "#39d353" : "#26a641"}
                    opacity={lit > 0.75 ? 0.95 : 0.6}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
      <div className={styles.glow} />
      <div className={styles.ground}>
        <div className={styles.road}>
          <svg className={styles.tiles} viewBox={`0 0 ${COLS * UNIT} ${PERIOD * 2 * UNIT}`} preserveAspectRatio="none" focusable="false">
            <g className={styles.scroll}>
              {TILES.map(({ row, col, level }) => (
                <g key={`${row}-${col}`} transform={`translate(${col * UNIT + 1.5} ${(row - PERIOD) * UNIT + 1.5})`}>
                  <rect y={1.6} width={UNIT - 3} height={UNIT - 3} rx={2} fill="#04070d" />
                  <rect width={UNIT - 3} height={UNIT - 3} rx={2} fill={GREENS[level]} />
                </g>
              ))}
            </g>
          </svg>
        </div>
      </div>
      <svg className={styles.car} viewBox="0 0 64 44" focusable="false">
        <ellipse cx="32" cy="40" rx="27" ry="4" fill="#000" opacity="0.45" />
        <rect x="16" y="4" width="32" height="16" rx="6" fill="#ff6a3d" />
        <rect x="20" y="7" width="24" height="10" rx="3" fill="#141a33" />
        <rect x="6" y="16" width="52" height="20" rx="6" fill="#ff6a3d" />
        <rect x="6" y="28" width="52" height="8" rx="4" fill="#c9431f" />
        <rect x="9" y="20" width="12" height="5" rx="2" fill="#ff2d55" />
        <rect x="43" y="20" width="12" height="5" rx="2" fill="#ff2d55" />
        <rect x="26" y="26" width="12" height="6" rx="1" fill="#f0f6fc" />
        <rect x="9" y="34" width="10" height="7" rx="2" fill="#04070d" />
        <rect x="45" y="34" width="10" height="7" rx="2" fill="#04070d" />
      </svg>
    </div>
  );
}
