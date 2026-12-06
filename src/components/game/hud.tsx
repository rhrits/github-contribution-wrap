"use client";

import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Palette } from "@/engine/palettes";
import { MONTH_LABEL } from "@/lib/wrap/stats";
import type { HudState, TrackPlan } from "@/game/types";
import styles from "./game.module.css";

type Props = {
  hud: HudState;
  plan: TrackPlan;
  palette: Palette;
  coarse: boolean;
  muted: boolean;
  getDayStates: () => Uint8Array | null;
  onPause: () => void;
  onFlare: () => void;
  onMute: () => void;
  onSkip: () => void;
};

const CELL = 6;
const GAP = 1;

function hexAlpha(hex: string, alpha: number) {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** The year as a 7-row strip that lights up day by day as embers are caught. */
function ProgressStrip({ plan, palette, version, week, getDayStates }: { plan: TrackPlan; palette: Palette; version: number; week: number; getDayStates: () => Uint8Array | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const states = getDayStates();
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !states) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(243,236,221,0.16)";
    ctx.fillRect(week * (CELL + GAP), 0, CELL + GAP, canvas.height);
    plan.days.forEach((day, index) => {
      const state = states[index];
      const x = day.week * (CELL + GAP);
      const y = day.weekday * (CELL + GAP);
      const level = Math.max(1, day.level);
      if (state === 3) ctx.fillStyle = palette.heat[level];
      else if (state === 2) ctx.fillStyle = hexAlpha(palette.heat[level], 0.32);
      else if (state === 1) ctx.fillStyle = "rgba(243,236,221,0.3)";
      else ctx.fillStyle = "rgba(243,236,221,0.1)";
      ctx.fillRect(x, y, CELL, CELL);
    });
  }, [plan, palette, version, week, getDayStates]);
  return <canvas ref={ref} width={plan.weeks * (CELL + GAP)} height={7 * (CELL + GAP)} aria-hidden />;
}

export function Hud({ hud, plan, palette, coarse, muted, getDayStates, onPause, onFlare, onMute, onSkip }: Props) {
  const dayIndex = Math.max(0, Math.min(plan.days.length - 1, Math.round(hud.progress * (plan.days.length - 1))));
  const week = plan.days[dayIndex]?.week ?? 0;
  const running = hud.phase === "run" || hud.phase === "intro";

  return (
    <div className={styles.layer}>
      <div className={styles.top}>
        <div className={`${styles.chip} ${styles.dateChip}`}>
          <span className={styles.mono}>{MONTH_LABEL[hud.month]}</span>
          <strong>{hud.dateLabel}</strong>
        </div>
        <div className={styles.buttons}>
          <button type="button" className={styles.iconBtn} onClick={onPause} aria-label={hud.paused ? "Resume" : "Pause"}>
            {hud.paused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
          </button>
          <button type="button" className={styles.iconBtn} onClick={onMute} aria-label={muted ? "Sound on" : "Mute"} aria-pressed={muted}>
            {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
          </button>
          <button type="button" className={`${styles.btn} ${styles.ghost} ${styles.skip}`} onClick={onSkip}>
            Skip to wrap
          </button>
        </div>
        <div className={styles.scoreBox}>
          <span className={styles.score} aria-label={`Score ${hud.score}`}>
            {hud.score.toLocaleString("en-US")}
          </span>
          <span key={hud.multiplier} className={`${styles.mult} ${hud.multiplier > 1 ? styles.multPop : ""}`}>
            ×{hud.multiplier}
          </span>
        </div>
      </div>

      <div className={`${styles.glass} ${styles.strip}`}>
        <ProgressStrip plan={plan} palette={palette} version={hud.daysVersion} week={week} getDayStates={getDayStates} />
        <div className={`${styles.mono} ${styles.stripLabel}`}>
          <span>Jan</span>
          <span>{Math.round(hud.progress * 100)}% of the year</span>
          <span>Dec</span>
        </div>
      </div>

      {hud.mote ? (
        <p key={`mote-${hud.mote.id}`} className={`${styles.mote} ${styles.hand}`} role="status">
          {hud.mote.text}
        </p>
      ) : null}

      {hud.gateToast && running ? (
        <div key={`gate-${hud.gateToast.id}`} className={styles.toast} aria-live="polite">
          <span className={`${styles.chip} ${styles.mono}`}>Gate {hud.gateToast.month + 1} of 12</span>
          <strong>{hud.gateToast.label}</strong>
        </div>
      ) : null}

      {hud.phase === "intro" && hud.countdown > 0 ? (
        <div key={`count-${hud.countdown}`} className={styles.countdown} aria-live="assertive">
          {hud.countdown}
        </div>
      ) : null}

      <div className={styles.bottom}>
        <div className={styles.status}>
          {hud.autopilot ? <span className={`${styles.chip} ${styles.mono}`}>Mote is steering · {coarse ? "drag" : "press A/D"} to take over</span> : null}
          {hud.clearSky ? <span className={`${styles.chip} ${styles.mono}`}>Clear skies · ride the updrafts</span> : null}
          {hud.boosting ? <span className={`${styles.chip} ${styles.mono}`}>Flare!</span> : null}
          {!coarse ? <span className={`${styles.mono} ${styles.hint}`}>A/D steer · Space flare · Esc pause</span> : null}
        </div>
        <button
          type="button"
          className={`${styles.flare} ${hud.flareReady ? styles.flareReady : ""}`}
          style={{ ["--fill" as string]: String(hud.flare) }}
          onPointerDown={(event) => {
            event.preventDefault();
            onFlare();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") onFlare();
          }}
          aria-label={hud.flareReady ? "Fire flare" : `Flare charging, ${Math.round(hud.flare * 100)} percent`}
          aria-disabled={!hud.flareReady}
        >
          <span>
            <b>Flare</b>
            {hud.flareReady ? "Ready" : `${Math.round(hud.flare * 100)}%`}
          </span>
        </button>
      </div>
    </div>
  );
}
