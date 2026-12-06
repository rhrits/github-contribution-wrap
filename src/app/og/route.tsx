import { ImageResponse } from "next/og";
import { isValidUsername, normalizeUsername } from "@/lib/github/username";
import { OG_SIZE } from "@/lib/seo";

const PAPER = "#F3ECDD";
const PAPER_HI = "#FBF6EA";
const INK = "#1F1A2E";
const SOFT = "#6B5A47";
const EMBER = "#FF5B23";
const GREENS = ["#E4DACA", "#9BE9A8", "#40C463", "#30A14E", "#216E39"];
const COLS = 22;
const ROWS = 7;
const CELL = 19;
const GAP = 5;

const CHIPS = [
  { label: "Story", bg: "#FF5B23" },
  { label: "Studio", bg: "#FF48B0" },
  { label: "Game", bg: "#FFD23F" },
  { label: "MP4", bg: "#9BE9A8" },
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
          padding: "44px 56px 40px",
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
          <div style={{ display: "flex", flexDirection: "column", width: 500 }}>
            {login ? (
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 22, letterSpacing: 4, color: SOFT }}>THE FORECAST FOR</div>
                <div style={{ display: "flex", fontSize: handleSize, fontWeight: 700, letterSpacing: -2, lineHeight: 1.1, color: "#B23A0B" }}>@{login}</div>
                <div style={{ display: "flex", fontSize: 44, fontWeight: 700, letterSpacing: -1, lineHeight: 1.12, marginTop: 6 }}>GitHub Wrapped 2026, read as weather.</div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", fontSize: 68, fontWeight: 700, letterSpacing: -2.5, lineHeight: 1.04 }}>
                <div style={{ display: "flex" }}>Your GitHub Wrapped,</div>
                <div style={{ display: "flex", color: "#B23A0B" }}>read as weather.</div>
              </div>
            )}
            <div style={{ display: "flex", fontSize: 24, lineHeight: 1.35, color: INK, marginTop: 18 }}>
              Your year in review: heatmap, streaks, shareable cards, video and a 3D game. Free.
            </div>
          </div>

          <div style={{ display: "flex", transform: "rotate(2deg)" }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                padding: "20px 22px 18px",
                backgroundColor: PAPER_HI,
                border: `4px solid ${INK}`,
                borderRadius: 18,
                boxShadow: `10px 12px 0 ${INK}`,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 17, letterSpacing: 3, color: SOFT, marginBottom: 14 }}>
                <div style={{ display: "flex" }}>{login ? `@${login}`.slice(0, 22).toUpperCase() : "PLATE I"}</div>
                <div style={{ display: "flex" }}>COMMIT ISLE</div>
              </div>
              <div style={{ display: "flex" }}>
                {grid.map((week, x) => (
                  <div key={x} style={{ display: "flex", flexDirection: "column", marginRight: x === COLS - 1 ? 0 : GAP }}>
                    {week.map((level, y) => (
                      <div key={y} style={{ width: CELL, height: CELL, borderRadius: 5, marginBottom: y === ROWS - 1 ? 0 : GAP, backgroundColor: GREENS[level] }} />
                    ))}
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", fontSize: 15, letterSpacing: 2, color: SOFT, marginTop: 14 }}>
                <div style={{ display: "flex", marginRight: 8 }}>CLEAR</div>
                {GREENS.map((color) => (
                  <div key={color} style={{ width: 15, height: 15, borderRadius: 4, marginRight: 5, backgroundColor: color }} />
                ))}
                <div style={{ display: "flex", marginLeft: 3 }}>THUNDER</div>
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
                  padding: "9px 22px",
                  marginRight: 12,
                  borderRadius: 999,
                  border: `3px solid ${INK}`,
                  backgroundColor: chip.bg,
                  boxShadow: `3px 4px 0 ${INK}`,
                  fontSize: 23,
                  fontWeight: 700,
                }}
              >
                {chip.label}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: 20, color: SOFT }}>Free · public data only · built by Hritik Raj (@rhrits)</div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
    },
  );
}
