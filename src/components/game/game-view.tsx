"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Palette } from "@/engine/palettes";
import { composeScore, getAudio } from "@/lib/audio";
import { CANVAS_FONTS } from "@/lib/fonts";
import type { YearStats } from "@/lib/wrap/types";
import { GameEngine } from "@/game/engine";
import { detectTier, prefersReducedMotion } from "@/game/quality";
import { buildTrack } from "@/game/track";
import type { GameEvent, HudState, RunResult } from "@/game/types";
import { Hud } from "./hud";
import { RunSummary } from "./run-summary";
import styles from "./game.module.css";

type Props = {
  year: YearStats;
  login: string;
  palette: Palette;
  coarse: boolean;
  onFinish: (result: RunResult) => void;
  onExit: () => void;
  onRestart: () => void;
};

const SCORE_SECONDS = 32;

function playSfx(event: GameEvent) {
  const sfx = getAudio().sfx;
  switch (event.type) {
    case "pickup":
      sfx.pickup(event.storm ? 4 : event.level);
      break;
    case "combo":
      sfx.combo(event.multiplier);
      break;
    case "miss":
    case "hit":
      sfx.miss();
      break;
    case "ring":
      sfx.pickup(2);
      break;
    case "gate":
      sfx.gate();
      break;
    case "boost":
      sfx.boost();
      break;
    case "streak":
      sfx.combo(8);
      break;
    case "fanfare":
      sfx.fanfare();
      break;
    default:
      break;
  }
}

const audioSubscribe = (listener: () => void) => getAudio().subscribe(listener);
const audioMuted = () => getAudio().isMuted();
const audioMutedServer = () => false;

/** Mounts the engine, owns HUD state and the end-of-run summary. Loaded lazily (three.js lives here). */
export default function GameView({ year, login, palette, coarse, onFinish, onExit, onRestart }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  // Frozen for the lifetime of one run (the launcher remounts with a new key for "Run again"), so a
  // parent re-render with fresh-but-equal props never restarts the engine mid-run.
  const [run] = useState(() => ({ year, login, palette, plan: buildTrack(year, login) }));
  const { plan } = run;
  const [hud, setHud] = useState<HudState | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [lost, setLost] = useState(false);
  const muted = useSyncExternalStore(audioSubscribe, audioMuted, audioMutedServer);

  useEffect(() => {
    const container = stageRef.current;
    if (!container) return;
    let engine: GameEngine;
    try {
      engine = new GameEngine({
        container,
        plan: run.plan,
        palette: run.palette,
        fonts: CANVAS_FONTS,
        login: run.login,
        tier: detectTier(),
        reducedMotion: prefersReducedMotion(),
        onHud: setHud,
        onEvent: playSfx,
        onFinish: setResult,
        onContextLost: () => setLost(true),
      });
    } catch {
      // No WebGL at all: offer the wrap instead of a blank screen.
      queueMicrotask(() => setLost(true));
      return;
    }
    engineRef.current = engine;
    engine.start();
    const audio = getAudio();
    audio.play(composeScore(run.year, run.login, "synthwave", SCORE_SECONDS), { loop: true });
    return () => {
      audio.stop();
      engine.dispose();
      engineRef.current = null;
    };
  }, [run]);

  const skip = useCallback(() => {
    const engine = engineRef.current;
    getAudio().stop();
    const partial: RunResult = engine
      ? engine.skip()
      : { score: 0, collected: 0, available: year.total, percent: 0, grade: "C", bestMultiplier: 1, streakLit: 0, caughtBusiestDay: false, bestMonth: null, durationSec: 0, skipped: true };
    onFinish(partial);
  }, [onFinish, year.total]);

  const exit = useCallback(() => {
    getAudio().stop();
    onExit();
  }, [onExit]);

  const togglePause = useCallback(() => engineRef.current?.togglePause(), []);
  const flare = useCallback(() => engineRef.current?.requestFlare(), []);
  const toggleMute = useCallback(() => getAudio().setMuted(!getAudio().isMuted()), []);
  const getDayStates = useCallback(() => engineRef.current?.getDayStates() ?? null, []);

  return (
    <>
      <div ref={stageRef} className={styles.stage} />
      {hud && !result && !lost ? (
        <Hud
          hud={hud}
          plan={plan}
          palette={palette}
          coarse={coarse}
          muted={muted}
          getDayStates={getDayStates}
          onPause={togglePause}
          onFlare={flare}
          onMute={toggleMute}
          onSkip={skip}
        />
      ) : null}
      {hud?.paused && !result && !lost ? (
        <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Paused">
          <section className={`${styles.glass} ${styles.panel}`}>
            <p className={styles.mono}>Forecast on hold</p>
            <h2>Paused</h2>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={togglePause} autoFocus>
                Resume
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={skip}>
                Skip to wrap
              </button>
              <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={exit}>
                Exit
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {lost && !result ? (
        <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Graphics unavailable">
          <section className={`${styles.glass} ${styles.panel}`}>
            <p className={styles.mono}>Signal lost over Commit Isle</p>
            <h2>The sky went dark</h2>
            <p className={styles.lede}>This device stopped drawing the 3D scene. Your wrap is safe and ready.</p>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={skip} autoFocus>
                Skip to wrap
              </button>
              <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={exit}>
                Exit
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {result ? (
        <RunSummary
          result={result}
          year={year}
          onOpen={() => {
            onFinish(result);
          }}
          onAgain={onRestart}
          onExit={exit}
        />
      ) : null}
    </>
  );
}
