"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Palette } from "@/engine/palettes";
import { hashString } from "@/engine/rng";
import { composeScore, getAudio } from "@/lib/audio";
import { CANVAS_FONTS } from "@/lib/fonts";
import type { YearStats } from "@/lib/wrap/types";
import { buildDistricts, loadOssData } from "@/game/city-data";
import { GameEngine } from "@/game/engine";
import { buildPlan } from "@/game/plan";
import { detectTier, prefersReducedMotion } from "@/game/quality";
import type { DistrictSpec, GameEvent, HudState, OssData, RunResult } from "@/game/types";
import { Directory } from "./directory";
import { Hud } from "./hud";
import type { DriveControls } from "./touch-controls";
import { RunSummary } from "./run-summary";
import styles from "./game.module.css";

type Props = {
  year: YearStats;
  login: string;
  palette: Palette;
  coarse: boolean;
  /** Increments on "Run again": rotates which repositories get a building. */
  edition: number;
  onFinish: (result: RunResult) => void;
  onExit: () => void;
  onRestart: () => void;
};

const SCORE_SECONDS = 32;
const DATA_TIMEOUT_MS = 4500;

function playSfx(event: GameEvent) {
  const sfx = getAudio().sfx;
  switch (event.type) {
    case "pickup":
      sfx.pickup(event.storm ? 4 : event.level);
      break;
    case "combo":
      sfx.combo(event.multiplier);
      break;
    case "crash":
      sfx.miss();
      break;
    case "gate":
      sfx.gate();
      break;
    case "month":
      if (event.perfect) sfx.combo(8);
      else sfx.gate();
      break;
    case "boost":
      sfx.boost();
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

type City = { data: OssData | null; districts: DistrictSpec[] };

/** Loads the city data, mounts the engine, owns HUD state and the end-of-run summary. Loaded lazily (three.js lives here). */
export default function GameView({ year, login, palette, coarse, edition, onFinish, onExit, onRestart }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  // Frozen for the lifetime of one run (the launcher remounts with a new key for "Run again"), so a
  // parent re-render with fresh-but-equal props never restarts the engine mid-run.
  const [run] = useState(() => ({ year, login, palette, edition, plan: buildPlan(year) }));
  const [city, setCity] = useState<City | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [lost, setLost] = useState(false);
  const [directory, setDirectory] = useState(false);
  const muted = useSyncExternalStore(audioSubscribe, audioMuted, audioMutedServer);

  useEffect(() => {
    let live = true;
    const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), DATA_TIMEOUT_MS));
    Promise.race([loadOssData(), timeout]).then((data) => {
      if (!live) return;
      setCity({ data, districts: buildDistricts(data, (hashString(run.login.toLowerCase()) % 89) + run.edition) });
    });
    return () => {
      live = false;
    };
  }, [run]);

  useEffect(() => {
    const container = stageRef.current;
    if (!container || !city) return;
    let engine: GameEngine;
    try {
      engine = new GameEngine({
        container,
        year: run.year,
        plan: run.plan,
        districts: city.districts,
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
  }, [run, city]);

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

  const togglePause = useCallback(() => {
    setDirectory(false);
    engineRef.current?.togglePause();
  }, []);
  const finishRun = useCallback(() => engineRef.current?.finish(), []);
  const toggleMute = useCallback(() => getAudio().setMuted(!getAudio().isMuted()), []);
  const dismissCard = useCallback(() => engineRef.current?.clearSelection(), []);
  const controls = useMemo<DriveControls>(
    () => ({
      steer: (value) => engineRef.current?.setTouchSteer(value),
      pedal: (which, down) => engineRef.current?.setTouchPedal(which, down),
      boost: () => engineRef.current?.requestBoost(),
    }),
    [],
  );

  const paused = hud?.paused && !result && !lost;

  return (
    <>
      <div ref={stageRef} className={styles.stage} />
      {!city || (!hud && !lost) ? (
        <div className={styles.loading}>
          <p className={styles.mono}>Paving the streets with your commits…</p>
        </div>
      ) : null}
      {hud && !result && !lost ? (
        <Hud hud={hud} palette={palette} coarse={coarse} muted={muted} controls={controls} onPause={togglePause} onMute={toggleMute} onSkip={skip} onDismissCard={dismissCard} />
      ) : null}
      {paused && !directory ? (
        <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Paused">
          <section className={`${styles.glass} ${styles.panel}`}>
            <p className={styles.mono}>Engine idling</p>
            <h2>Paused</h2>
            <p className={styles.lede}>Finish now to get your grade for the months so far, or look up who lives in this city.</p>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={togglePause} autoFocus>
                Resume
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={finishRun}>
                Finish run
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={() => setDirectory(true)}>
                City directory
              </button>
              <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={skip}>
                Skip to my wrap
              </button>
              <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={exit}>
                Exit
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {paused && directory ? <Directory data={city?.data ?? null} onClose={() => setDirectory(false)} /> : null}
      {lost && !result ? (
        <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Graphics unavailable">
          <section className={`${styles.glass} ${styles.panel}`}>
            <p className={styles.mono}>Signal lost over Commit Isle</p>
            <h2>The city went dark</h2>
            <p className={styles.lede}>This device stopped drawing the 3D scene. Your wrap is safe and ready.</p>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={skip} autoFocus>
                Skip to my wrap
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
            getAudio().stop();
            onFinish(result);
          }}
          onAgain={onRestart}
          onExit={exit}
        />
      ) : null}
    </>
  );
}
