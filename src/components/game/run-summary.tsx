"use client";

import { MONTH_LABEL, formatDay } from "@/lib/wrap/stats";
import type { YearStats } from "@/lib/wrap/types";
import type { RunResult } from "@/game/types";
import styles from "./game.module.css";
import { formatDuration } from "./theme";

type Props = {
  result: RunResult;
  year: YearStats;
  onOpen: () => void;
  onAgain: () => void;
  onExit: () => void;
};

const GRADE_LINE: Record<RunResult["grade"], string> = {
  S: "Mayor of Commit City. Barely a cube left on the streets.",
  A: "A sharp drive. Most of your year is in the boot.",
  B: "A solid lap of the city. Plenty of cubes came home.",
  C: "A scenic cruise. The streets keep the rest for next time.",
};

export function RunSummary({ result, year, onOpen, onAgain, onExit }: Props) {
  const streak = year.longestStreak.length;
  const empty = result.available === 0;
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Run summary">
      <section className={`${styles.glass} ${styles.panel}`}>
        <span className={styles.tape} aria-hidden />
        <p className={styles.mono}>Run complete · {year.year} driven</p>
        <div className={styles.summaryHead}>
          <div>
            {empty ? (
              <>
                <div className={styles.big}>Calm</div>
                <p className={styles.lede}>A whole year of clear skies. You took the scenic route.</p>
              </>
            ) : (
              <>
                <div className={styles.big}>{result.percent}%</div>
                <p className={styles.lede}>
                  {result.collected.toLocaleString("en-US")} of your {result.available.toLocaleString("en-US")} contributions collected
                </p>
              </>
            )}
          </div>
          <div className={styles.grade} aria-label={`Grade ${result.grade}`}>
            {result.grade}
          </div>
        </div>
        <p className={styles.hand}>{GRADE_LINE[result.grade]}</p>
        <dl className={styles.stats}>
          <div className={`${styles.chip} ${styles.stat}`}>
            <dt className={styles.mono}>Score</dt>
            <dd>{result.score.toLocaleString("en-US")}</dd>
          </div>
          <div className={`${styles.chip} ${styles.stat}`}>
            <dt className={styles.mono}>Best multiplier</dt>
            <dd>×{result.bestMultiplier}</dd>
          </div>
          <div className={`${styles.chip} ${styles.stat}`}>
            <dt className={styles.mono}>Longest streak</dt>
            <dd>{streak > 0 ? `${result.streakLit} / ${streak} days` : "No streak"}</dd>
          </div>
          <div className={`${styles.chip} ${styles.stat}`}>
            <dt className={styles.mono}>Big storm{year.busiestDay ? ` · ${formatDay(year.busiestDay.date)}` : ""}</dt>
            <dd>{year.busiestDay ? (result.caughtBusiestDay ? "Caught it" : "Slipped by") : "Clear all year"}</dd>
          </div>
          <div className={`${styles.chip} ${styles.stat}`}>
            <dt className={styles.mono}>Best month</dt>
            <dd>{result.bestMonth ? `${MONTH_LABEL[result.bestMonth.index]} · ${result.bestMonth.percent}%` : "All calm"}</dd>
          </div>
          <div className={`${styles.chip} ${styles.stat}`}>
            <dt className={styles.mono}>Drive time</dt>
            <dd>{formatDuration(result.durationSec)}</dd>
          </div>
        </dl>
        <div className={styles.actions}>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onOpen} autoFocus>
            Open your wrap
          </button>
          <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={onAgain}>
            Run again
          </button>
          <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={onExit}>
            Exit
          </button>
        </div>
      </section>
    </div>
  );
}
