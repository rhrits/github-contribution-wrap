"use client";

import { ExternalLink, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Palette } from "@/engine/palettes";
import { MONTH_LABEL, MONTH_SHORT } from "@/lib/wrap/stats";
import { formatCount, urlOf } from "@/game/city-data";
import { districtCell } from "@/game/layout";
import type { BuildingInfo, HudState } from "@/game/types";
import styles from "./game.module.css";
import { TouchControls, type DriveControls } from "./touch-controls";

type Props = {
  hud: HudState;
  palette: Palette;
  coarse: boolean;
  muted: boolean;
  controls: DriveControls;
  onPause: () => void;
  onMute: () => void;
  onSkip: () => void;
  onDismissCard: () => void;
};

const MAP_W = 108;
const MAP_H = 81;

/** Twelve districts in month order, with the car and the current objective. */
function MiniMap({ hud, palette }: { hud: HudState; palette: Palette }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const scale = canvas.width / MAP_W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, MAP_W, MAP_H);
    const cw = MAP_W / 4;
    const ch = MAP_H / 3;
    ctx.font = "600 8px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    hud.monthStates.forEach((state, month) => {
      const { col, row } = districtCell(month);
      const fill = state === 1 ? palette.accents[0] : state === 3 ? palette.heat[4] : state === 2 ? palette.heat[2] : state === 4 ? "rgba(243,236,221,0.07)" : "rgba(243,236,221,0.2)";
      ctx.fillStyle = fill;
      ctx.fillRect(col * cw + 1, row * ch + 1, cw - 2, ch - 2);
      ctx.fillStyle = state === 1 ? palette.onAccent : state === 3 ? palette.onHeat : "rgba(255,247,230,0.92)";
      ctx.fillText(MONTH_SHORT[month].toUpperCase(), col * cw + cw / 2, row * ch + ch / 2 + 0.5);
    });
    if (hud.phase !== "done") {
      ctx.strokeStyle = "#fff7e6";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(hud.targetX * MAP_W, hud.targetZ * MAP_H, 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(hud.x * MAP_W, hud.z * MAP_H);
    // Map x runs east and y runs south; heading 0 faces south (+z) and grows toward east.
    ctx.rotate(-hud.heading);
    ctx.fillStyle = "#fff7e6";
    ctx.strokeStyle = "#1f1a2e";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(4, -4);
    ctx.lineTo(-4, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [hud, palette]);
  return <canvas ref={ref} width={MAP_W * 2} height={MAP_H * 2} aria-hidden />;
}

function BuildingCard({ info, onClose }: { info: BuildingInfo; onClose: () => void }) {
  const { entry } = info;
  const url = urlOf(entry);
  const slash = entry.name.indexOf("/");
  return (
    <aside className={styles.card} aria-label={`${entry.name} on GitHub`}>
      <div className={styles.cardHead}>
        <h3 className={styles.cardName}>
          {entry.kind === "repo" && slash > 0 ? (
            <>
              <small>{entry.name.slice(0, slash + 1)}</small>
              {entry.name.slice(slash + 1)}
            </>
          ) : (
            entry.name
          )}
        </h3>
        <button type="button" className={styles.cardClose} onClick={onClose} aria-label="Close card">
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className={`${styles.cardMeta} ${styles.mono}`}>
        {entry.kind === "repo" ? <span>★ {formatCount(entry.count)} stars</span> : <span>{formatCount(entry.count)} followers</span>}
        {entry.kind === "repo" ? entry.lang ? <span>{entry.lang}</span> : null : <span>{entry.kind === "org" ? "Organisation" : "Maintainer"}</span>}
        <span>{info.district}</span>
      </div>
      {entry.desc ? <p className={styles.cardDesc}>{entry.desc}</p> : null}
      {url ? (
        <a className={styles.visit} href={url} target="_blank" rel="noopener noreferrer">
          Visit on GitHub <ExternalLink size={13} aria-hidden />
        </a>
      ) : null}
    </aside>
  );
}

export function Hud({ hud, palette, coarse, muted, controls, onPause, onMute, onSkip, onDismissCard }: Props) {
  const mission = hud.phase === "mission";
  const seconds = hud.timeLeft === null ? 0 : Math.ceil(hud.timeLeft);
  const urgent = mission && seconds <= 8;
  const share = hud.monthTotal > 0 ? hud.monthCollected / hud.monthTotal : 0;

  return (
    <div className={styles.layer}>
      <div className={styles.top}>
        <div className={`${styles.chip} ${styles.mission} ${urgent ? styles.urgent : ""}`} role="status">
          <span className={styles.mono}>
            {MONTH_LABEL[hud.month]} · {hud.weather}
          </span>
          {mission ? (
            <>
              <strong>
                0:{String(seconds).padStart(2, "0")}
                <small>
                  {hud.monthCollected}/{hud.monthTotal} days
                </small>
              </strong>
              <div className={styles.bar}>
                <i style={{ width: `${share * 100}%` }} />
              </div>
            </>
          ) : hud.phase === "roam" ? (
            <strong>
              {hud.targetDistance} m<small>to the gate</small>
            </strong>
          ) : (
            <strong>Year done</strong>
          )}
          <span className={`${styles.mono} ${styles.district}`}>{hud.district}</span>
        </div>
        <div className={styles.buttons}>
          <button type="button" className={styles.iconBtn} onClick={onPause} aria-label={hud.paused ? "Resume" : "Pause and menu"}>
            {hud.paused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
          </button>
          <button type="button" className={styles.iconBtn} onClick={onMute} aria-label={muted ? "Sound on" : "Mute"} aria-pressed={muted}>
            {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
          </button>
        </div>
        <div className={styles.scoreBox}>
          <span className={styles.score} aria-label={`Score ${hud.score}`}>
            {hud.score.toLocaleString("en-US")}
          </span>
          <span key={hud.multiplier} className={`${styles.mult} ${hud.multiplier > 1 ? styles.multPop : ""}`}>
            ×{hud.multiplier}
            <i style={{ width: `${hud.combo * 100}%` }} />
          </span>
        </div>
      </div>

      <div className={styles.second}>
        <div className={`${styles.glass} ${styles.map}`}>
          <MiniMap hud={hud} palette={palette} />
        </div>
        <button type="button" className={`${styles.btn} ${styles.ghost} ${styles.skip}`} onClick={onSkip}>
          Skip to my wrap
        </button>
      </div>

      {hud.nearby ? <BuildingCard key={hud.nearby.id} info={hud.nearby} onClose={onDismissCard} /> : null}

      {hud.toast ? (
        <div key={`toast-${hud.toast.id}`} className={styles.toast} aria-live="polite">
          <strong>{hud.toast.title}</strong>
          <span className={`${styles.chip} ${styles.mono}`}>{hud.toast.sub}</span>
        </div>
      ) : null}

      {coarse ? (
        <TouchControls controls={controls} boost={hud.boost} boosting={hud.boosting} />
      ) : (
        <div className={styles.bottom}>
          <div className={styles.status}>
            <span className={styles.speed}>
              {hud.speed}
              <small>KM/H</small>
            </span>
            <span className={`${styles.mono} ${styles.hint}`}>WASD or arrows drive · Space boost · Esc menu · click a building</span>
          </div>
          <button
            type="button"
            className={`${styles.flare} ${hud.boost >= 1 / 3 && !hud.boosting ? styles.flareReady : ""}`}
            style={{ ["--fill" as string]: String(hud.boost) }}
            onClick={controls.boost}
            aria-label="Boost"
          >
            <span>
              <b>Push</b>
              {hud.boosting ? "Go!" : hud.boost >= 1 / 3 ? "Space" : `${Math.round(hud.boost * 100)}%`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
