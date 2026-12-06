"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Palette } from "@/engine/palettes";
import { getAudio } from "@/lib/audio";
import { formatDay } from "@/lib/wrap/stats";
import type { YearStats } from "@/lib/wrap/types";
import type { RunResult } from "@/game/types";
import styles from "./game.module.css";
import { gameVars } from "./theme";

export type { RunResult } from "@/game/types";

const loadView = () => import("./game-view");

const GameView = dynamic(loadView, {
  ssr: false,
  loading: () => (
    <div className={styles.loading}>
      <p className={styles.mono}>Firing the kiln…</p>
    </div>
  ),
});

function subscribeCoarse(listener: () => void) {
  const query = window.matchMedia("(pointer: coarse)");
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

const coarseSnapshot = () => window.matchMedia("(pointer: coarse)").matches;
const coarseServer = () => false;

export type GameLauncherProps = {
  year: YearStats;
  login: string;
  palette: Palette;
  onFinish: (result: RunResult) => void;
  onExit: () => void;
};

/** Full-viewport Emberline mode: splash → lazily loaded 3D run → summary. */
export function GameLauncher({ year, login, palette, onFinish, onExit }: GameLauncherProps) {
  const [stage, setStage] = useState<"splash" | "play">("splash");
  const [runKey, setRunKey] = useState(0);
  const coarse = useSyncExternalStore(subscribeCoarse, coarseSnapshot, coarseServer);

  // No page scroll, zoom bounce or pull-to-refresh while the mode is open.
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const previous = { htmlOverscroll: html.style.overscrollBehavior, bodyOverflow: body.style.overflow, bodyOverscroll: body.style.overscrollBehavior };
    html.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
    return () => {
      html.style.overscrollBehavior = previous.htmlOverscroll;
      body.style.overscrollBehavior = previous.bodyOverscroll;
      body.style.overflow = previous.bodyOverflow;
    };
  }, []);

  const start = useCallback(() => {
    // The tap is the audio-unlock gesture; unlock must be called synchronously inside it.
    getAudio()
      .unlock()
      .catch(() => undefined);
    setStage("play");
  }, []);

  const restart = useCallback(() => setRunKey((key) => key + 1), []);

  const quiet = year.activeDays < 30 || year.total < 60;
  const busiest = year.busiestDay;

  return (
    <div className={styles.root} style={gameVars(palette)} role="application" aria-label="Emberline, a 3D run through your year">
      {stage === "splash" ? (
        <div className={styles.splash}>
          <section className={`${styles.glass} ${styles.splashCard}`}>
            <span className={styles.tape} aria-hidden />
            <p className={styles.mono}>Commit Isle · Field trial {year.year}</p>
            <h1 className={styles.title}>Emberline</h1>
            <p className={styles.lede}>
              Storm-chase your {year.year} on the Kiln Glider. Every day is a slot on the sky-road, every contribution an ember to
              catch, month by month, all the way to the isle.
            </p>
            <div className={styles.chips}>
              <span className={`${styles.chip} ${styles.mono}`}>{year.total.toLocaleString("en-US")} embers</span>
              <span className={`${styles.chip} ${styles.mono}`}>{year.activeDays} stormy days</span>
              {busiest ? <span className={`${styles.chip} ${styles.mono}`}>Big storm · {formatDay(busiest.date)}</span> : null}
            </div>
            <ul className={styles.howto}>
              {coarse ? (
                <>
                  <li>
                    <span className={styles.key}>Drag</span> anywhere to steer across the seven weekday lanes
                  </li>
                  <li>
                    <span className={styles.key}>Flare</span> tap the glowing button for a burst of speed
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <span className={styles.key}>A D / ← →</span> steer across the seven weekday lanes
                  </li>
                  <li>
                    <span className={styles.key}>Space</span> fire the flare when the meter glows
                  </li>
                  <li>
                    <span className={styles.key}>Esc</span> pause
                  </li>
                </>
              )}
              <li>
                <span className={styles.key}>Rings</span> clear-sky updrafts; pumice just slows you down
              </li>
            </ul>
            <p className={styles.hand}>
              {quiet
                ? "Mote here! A quiet year means calm skies and extra updrafts. Let's float."
                : "Mote here! Let go for a moment and I'll steer. Nobody falls off this road."}
            </p>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={start} onPointerEnter={() => void loadView()}>
                Start run
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={onExit}>
                Back
              </button>
            </div>
            <p className={styles.mono} style={{ opacity: 0.75 }}>
              About 90 seconds · sound on
            </p>
          </section>
        </div>
      ) : (
        <GameView key={runKey} year={year} login={login} palette={palette} coarse={coarse} onFinish={onFinish} onExit={onExit} onRestart={restart} />
      )}
    </div>
  );
}
