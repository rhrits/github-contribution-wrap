import { ImageResponse } from "next/og";
import { isValidUsername, normalizeUsername } from "@/lib/github/username";
import { OG_SIZE } from "@/lib/seo";

const PAPER = "#F3ECDD";
const PAPER_HI = "#FBF6EA";
const INK = "#1F1A2E";
const SOFT = "#6B5A47";
const EMBER = "#FF5B23";
const GREENS = ["#E4DACA", "#9BE9A8", "#40C463", "#30A14E", "#216E39"];
const COLS = 20;
const ROWS = 7;
const CELL = 16;
const GAP = 4;

const NIGHT = "#1B1A33";
const COIN = "#FFD23F";

const CHIPS = [
  { label: "Story", bg: "#FF5B23" },
  { label: "Share cards", bg: "#FF48B0" },
  { label: "Git GTA", bg: "#FFD23F" },
  { label: "100K repos", bg: "#9BE9A8" },
  { label: "Commit coins", bg: "#FBF6EA" },
  { label: "AI wrap", bg: "#B9A7F5" },
];

/** Skyline of the Git GTA card: [width, height, lit windows out of 6]. */
const TOWERS: [number, number, number][] = [
  [34, 70, 3],
  [28, 104, 5],
  [40, 58, 2],
  [30, 122, 4],
  [36, 84, 5],
  [26, 60, 1],
  [38, 98, 3],
  [30, 74, 4],
];

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * A decorative calendar: seeded from the login so every share card looks different, but it is not
 * that user's data (nothing is fetched here).
 */
function motif(seed: string): number[][] {
  let state = hash(seed) || 1;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const phase = next() * Math.PI * 2;
  return Array.from({ length: COLS }, (_, x) =>
    Array.from({ length: ROWS }, (_, y) => {
      const season = 0.5 + 0.5 * Math.sin((x / COLS) * Math.PI * 2.4 + phase);
      const weekday = y === 0 || y === ROWS - 1 ? 0.55 : 1;
      const v = next() * (0.35 + 0.65 * season) * weekday;
      return v < 0.12 ? 0 : v < 0.3 ? 1 : v < 0.48 ? 2 : v < 0.66 ? 3 : 4;
    }),
  );
}

/** Share card, 1200×630. `/og` is the site card; `/og?u=<login>` names a GitHub user. */
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("u") ?? "";
  const login = raw && isValidUsername(raw) ? normalizeUsername(raw) : "";
  const grid = motif(login.toLowerCase() || "wrap");
  const handleSize = login.length > 24 ? 50 : login.length > 15 ? 66 : 88;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "40px 56px 36px",
          backgroundColor: PAPER,
          backgroundImage: `radial-gradient(circle at 88% 12%, rgba(64,196,99,0.28), rgba(243,236,221,0) 46%), radial-gradient(circle at 4% 100%, rgba(255,91,35,0.2), rgba(243,236,221,0) 42%)`,
          color: INK,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: `4px solid ${INK}`, paddingBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <div style={{ fontSize: 54, fontWeight: 700, letterSpacing: -2, lineHeight: 1 }}>WRAP</div>
            <div style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: EMBER, marginLeft: 4, marginBottom: 5, boxShadow: "0 0 18px rgba(255,91,35,0.8)" }} />
          </div>
          <div style={{ display: "flex", fontSize: 20, letterSpacing: 4, color: SOFT }}>GITHUB WRAPPED 2026 · GITHUBWRAP.CODERSCOOKIES.COM</div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", width: 505 }}>
            {login ? (
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 22, letterSpacing: 4, color: SOFT }}>THE FORECAST FOR</div>
                <div style={{ display: "flex", fontSize: handleSize, fontWeight: 700, letterSpacing: -2, lineHeight: 1.1, color: "#B23A0B" }}>@{login}</div>
                <div style={{ display: "flex", fontSize: 40, fontWeight: 700, letterSpacing: -1, lineHeight: 1.12, marginTop: 6 }}>GitHub Wrapped 2026, read as weather.</div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", fontSize: 64, fontWeight: 700, letterSpacing: -2.5, lineHeight: 1.04 }}>
                <div style={{ display: "flex" }}>Your GitHub Wrapped,</div>
                <div style={{ display: "flex", color: "#B23A0B" }}>read as weather.</div>
              </div>
            )}
            <div style={{ display: "flex", fontSize: 23, lineHeight: 1.35, color: INK, marginTop: 16 }}>
              Heatmap, streaks, share cards and video. Then drive it in Git GTA: a 3D city of 100,000 real repos where your commits pay coins.
            </div>
          </div>

          <div style={{ display: "flex", position: "relative", width: 560, height: 392 }}>
            <div style={{ display: "flex", position: "absolute", left: 118, top: 0, transform: "rotate(2deg)" }}>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  padding: "18px 20px 16px",
                  backgroundColor: PAPER_HI,
                  border: `4px solid ${INK}`,
                  borderRadius: 18,
                  boxShadow: `9px 10px 0 ${INK}`,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, letterSpacing: 3, color: SOFT, marginBottom: 12 }}>
                  <div style={{ display: "flex" }}>{login ? `@${login}`.slice(0, 20).toUpperCase() : "PLATE I"}</div>
                  <div style={{ display: "flex" }}>COMMIT ISLE</div>
                </div>
                <div style={{ display: "flex" }}>
                  {grid.map((week, x) => (
                    <div key={x} style={{ display: "flex", flexDirection: "column", marginRight: x === COLS - 1 ? 0 : GAP }}>
                      {week.map((level, y) => (
                        <div key={y} style={{ width: CELL, height: CELL, borderRadius: 4, marginBottom: y === ROWS - 1 ? 0 : GAP, backgroundColor: GREENS[level] }} />
                      ))}
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", fontSize: 13, letterSpacing: 2, color: SOFT, marginTop: 12 }}>
                  <div style={{ display: "flex", marginRight: 8 }}>CLEAR</div>
                  {GREENS.map((color) => (
                    <div key={color} style={{ width: 13, height: 13, borderRadius: 4, marginRight: 5, backgroundColor: color }} />
                  ))}
                  <div style={{ display: "flex", marginLeft: 3 }}>THUNDER</div>
                </div>
              </div>
            </div>

            <div style={{ display: "flex", position: "absolute", left: 0, top: 168, transform: "rotate(-4deg)" }}>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  width: 350,
                  height: 214,
                  overflow: "hidden",
                  backgroundColor: NIGHT,
                  backgroundImage: "linear-gradient(180deg, #1B1A33 0%, #3A2A5E 62%, #7A3B5E 100%)",
                  border: `4px solid ${INK}`,
                  borderRadius: 18,
                  boxShadow: `9px 10px 0 ${INK}`,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px 0" }}>
                  <div style={{ display: "flex", fontSize: 26, fontWeight: 700, letterSpacing: -0.5, color: PAPER_HI }}>Git GTA</div>
                  <div style={{ display: "flex", alignItems: "center", padding: "4px 12px 4px 6px", borderRadius: 999, backgroundColor: COIN, border: `3px solid ${INK}`, fontSize: 17, fontWeight: 700, color: INK }}>
                    <div style={{ width: 18, height: 18, borderRadius: 9, border: `3px solid ${INK}`, backgroundColor: "#FFB300", marginRight: 7 }} />
                    +120 coins
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexGrow: 1, padding: "0 12px" }}>
                  {TOWERS.map(([width, height, lit], index) => (
                    <div key={index} style={{ display: "flex", flexWrap: "wrap", alignContent: "flex-start", width, height, padding: 4, backgroundColor: index % 2 ? "#2B2850" : "#39346A", borderTop: "3px solid #524B8F" }}>
                      {[0, 1, 2, 3, 4, 5].map((n) => (
                        <div key={n} style={{ width: 7, height: 9, margin: 2, backgroundColor: (n * 5 + index * 3) % 6 < lit ? COIN : "#1F1D3D" }} />
                      ))}
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", position: "relative", height: 40, backgroundColor: "#22212E", borderTop: `3px solid ${INK}` }}>
                  <div style={{ display: "flex", alignItems: "center", paddingLeft: 10 }}>
                    {[2, 4, 1, 3, 4, 2, 3, 1, 4, 2, 3, 4, 1, 2].map((level, n) => (
                      <div key={n} style={{ width: 18, height: 18, marginRight: 5, borderRadius: 4, backgroundColor: GREENS[level] }} />
                    ))}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", position: "absolute", left: 196, top: -24 }}>
                    <div style={{ width: 44, height: 16, borderRadius: "8px 8px 0 0", backgroundColor: "#27304A", border: `3px solid ${INK}` }} />
                    <div style={{ width: 82, height: 22, borderRadius: 7, backgroundColor: EMBER, border: `3px solid ${INK}`, marginTop: -3 }} />
                    <div style={{ display: "flex", justifyContent: "space-between", width: 62, marginTop: -8 }}>
                      <div style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: INK, border: "3px solid #B9BEC9" }} />
                      <div style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: INK, border: "3px solid #B9BEC9" }} />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: "flex", position: "absolute", left: 312, top: 308, transform: "rotate(3deg)" }}>
              <div style={{ display: "flex", flexDirection: "column", padding: "9px 16px", backgroundColor: PAPER_HI, border: `3px solid ${INK}`, borderRadius: 14, boxShadow: `5px 6px 0 ${INK}` }}>
                <div style={{ display: "flex", fontSize: 13, letterSpacing: 3, color: SOFT }}>THE WORLD</div>
                <div style={{ display: "flex", fontSize: 21, fontWeight: 700 }}>100K repos · 58K devs</div>
                <div style={{ display: "flex", fontSize: 15, color: SOFT }}>160 countries · shops · weather</div>
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex" }}>
            {CHIPS.map((chip) => (
              <div
                key={chip.label}
                style={{
                  display: "flex",
                  padding: "8px 17px",
                  marginRight: 10,
                  borderRadius: 999,
                  border: `3px solid ${INK}`,
                  backgroundColor: chip.bg,
                  boxShadow: `3px 4px 0 ${INK}`,
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                {chip.label}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: 19, color: SOFT }}>Free · by Hritik Raj (@rhrits)</div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
    },
  );
}
