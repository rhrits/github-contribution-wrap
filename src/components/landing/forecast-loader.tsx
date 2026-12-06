"use client";

import { useEffect, useState } from "react";
import { Mascot, type MascotId } from "@/components/brand/mascot";
import { Wordmark } from "@/components/brand/wordmark";
import { ProgressBar } from "@/components/ui/progress-bar";
import styles from "./forecast-loader.module.css";

const LINES = [
  "Unrolling the barometer…",
  "Counting raindrops on the calendar…",
  "Asking the kiln how hot it got…",
  "Measuring the longest heatwave…",
  "Pressing embers between the pages…",
  "Inking the isobars…",
  "Looking for the rainy season…",
  "Waking the mascots…",
];

const CAST: MascotId[] = ["mote", "ember", "pip", "sprout"];
const STEP_MS = 1800;

/** Full-screen "reading the skies" state while a profile loads. */
export function ForecastLoader({ login }: { login: string }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setStep((value) => value + 1), STEP_MS);
    return () => window.clearInterval(timer);
  }, []);

  const line = LINES[step % LINES.length];
  const mascot = CAST[Math.floor(step / 2) % CAST.length];

  return (
    <div className={styles.loader} aria-busy="true">
      <div className={styles.top}>
        <Wordmark size={24} />
        <span className="t-label">Forecast in progress</span>
      </div>

      <div className={styles.center}>
        <div className={styles.lantern}>
          <div className={["fire-glow", styles.fire].join(" ")} aria-hidden="true" />
          <div className={styles.embers} aria-hidden="true">
            {Array.from({ length: 9 }, (_, index) => (
              <i key={index} style={{ left: `${12 + index * 9.5}%`, animationDelay: `${-index * 0.37}s` }} />
            ))}
          </div>
          <div className={["glass", styles.pane].join(" ")}>
            <div key={mascot} className={styles.mascot}>
              <Mascot id={mascot} pose={mascot === "mote" ? "sleepy" : "happy"} size={112} />
            </div>
          </div>
        </div>

        <h1 className={["t-display", styles.title].join(" ")}>
          Reading the skies over <span className={styles.login}>@{login}</span>
        </h1>
        <p role="status" aria-live="polite" className={styles.lineWrap}>
          <span key={step} className={["t-hand", styles.line].join(" ")}>
            {line}
          </span>
        </p>
        <div className={styles.progress}>
          <ProgressBar value={null} ariaLabel={`Loading the forecast for @${login}`} />
        </div>
      </div>

      <p className={["t-label", styles.foot].join(" ")}>Public calendar only · printed on your device</p>
    </div>
  );
}
