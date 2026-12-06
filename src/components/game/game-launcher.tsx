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
      <p className={styles.mono}>Opening the garage…</p>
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

/** Full-viewport Git GTA mode: splash → lazily loaded 3D city → summary. */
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

  const busiest = year.busiestDay;

  return (
    <div className={styles.root} style={gameVars(palette)} role="application" aria-label="Git GTA, a drive through a world built from open source and your year">
      {stage === "splash" ? (
        <div className={styles.splash}>
          <section className={`${styles.glass} ${styles.splashCard}`}>
            <span className={styles.tape} aria-hidden />
            <p className={styles.mono}>Open Source Isles · World Tour, Almanac edition · {year.year}</p>
            <h1 className={styles.title}>Git GTA</h1>
            <p className={styles.lede}>
              An open world built from real repositories and people, with streets paved in your {year.year} contribution graph. Drive to each
              month&apos;s gate and grab its cubes before the clock runs out, or just roam: walk into any building, cross the bridges, read the news.
            </p>
            <div className={styles.chips}>
              <span className={`${styles.chip} ${styles.mono}`}>{year.total.toLocaleString("en-US")} contributions</span>
              <span className={`${styles.chip} ${styles.mono}`}>{year.activeDays} active days</span>
              {busiest ? <span className={`${styles.chip} ${styles.mono}`}>Big storm · {formatDay(busiest.date)}</span> : null}
            </div>
            <ul className={styles.howto}>
              {coarse ? (
                <>
                  <li>
                    <span className={styles.key}>Left pad</span> slide your thumb to steer
                  </li>
                  <li>
                    <span className={styles.key}>Gas · Brake</span> right thumb; brake again to reverse
                  </li>
                  <li>
                    <span className={styles.key}>Enter · Step out · Map</span> buttons above the pedals
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <span className={styles.key}>W A S D / arrows</span> drive, brake and reverse
                  </li>
                  <li>
                    <span className={styles.key}>Space</span> push: a burst of speed, charged by cubes
                  </li>
                  <li>
                    <span className={styles.key}>Enter · F · M</span> walk into a building, step out of the car, world map
                  </li>
                  <li>
                    <span className={styles.key}>Esc</span> menu: directory, garage, news, saved places
                  </li>
                </>
              )}
              <li>
                <span className={styles.key}>Buildings</span> real repos and people: pull up, then go inside
              </li>
              <li>
                <span className={styles.key}>Combos</span> chain cubes for up to ×8; traffic and red barriers reset it
              </li>
            </ul>
            <p className={styles.hand}>Pip here, riding on the roof. No game over in this world: run out of time and we just roll on to the next month.</p>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={start} onPointerEnter={() => void loadView()}>
                Start driving
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={onExit}>
                Back
              </button>
            </div>
            <p className={styles.mono} style={{ opacity: 0.75 }}>
              About 5 minutes · finish any time · sound on
            </p>
          </section>
        </div>
      ) : (
        <GameView key={runKey} edition={runKey} year={year} login={login} palette={palette} coarse={coarse} onFinish={onFinish} onExit={onExit} onRestart={restart} />
      )}
    </div>
  );
}
