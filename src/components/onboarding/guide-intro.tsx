"use client";

import { ArrowRight, Check } from "lucide-react";
import { useEffect, useRef } from "react";
import { Mascot } from "@/components/brand/mascot";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import type { Guide, GuideStep } from "./guide-store";
import { GUIDE_STEPS, stepInfo } from "./steps";
import styles from "./guide.module.css";

type GuideIntroProps = {
  /** Display name or login of the loaded profile. */
  name: string;
  guide: Guide;
  onStart: (step: GuideStep) => void;
  onSkip: () => void;
};

/** First-run welcome: the three things to do, in order, with one obvious button. */
export function GuideIntro({ name, guide, onStart, onSkip }: GuideIntroProps) {
  const next = guide.next ?? "story";
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);

  return (
    <div className={styles.intro}>
      <header className={["page-width", styles.introBar].join(" ")}>
        <Wordmark size={24} />
        <button type="button" className={styles.linkButton} onClick={onSkip}>
          Skip the guide
        </button>
      </header>

      <main className={["page-width", styles.introMain].join(" ")}>
        <p className={["t-label", styles.kicker].join(" ")}>Your forecast is ready</p>
        <h1 ref={headingRef} tabIndex={-1} className={["t-display", styles.introTitle].join(" ")}>
          Welcome, {name}. Here&apos;s what to do.
        </h1>
        <p className={["t-hand", styles.introNote].join(" ")}>Three stops, in this order. You can leave any of them whenever you like.</p>

        <ol className={styles.steps}>
          {GUIDE_STEPS.map((step, index) => {
            const done = guide.state.done.includes(step.id);
            const current = step.id === next;
            return (
              <li key={step.id} className={[styles.step, current ? styles.stepCurrent : "", done ? styles.stepDone : ""].join(" ")}>
                <span className={styles.stepNo} aria-hidden="true">
                  {done ? <Check size={20} strokeWidth={3} /> : index + 1}
                </span>
                <div className={styles.stepText}>
                  <p className={["t-label", styles.stepMeta].join(" ")}>
                    Step {index + 1} of 3 · {done ? "done" : step.time}
                  </p>
                  <h2 className={["t-display", styles.stepTitle].join(" ")}>{step.title}</h2>
                  <p className={styles.stepBody}>{step.body}</p>
                </div>
                <Mascot id={step.mascot} pose={current ? "cheer" : "idle"} size={56} className={styles.stepMascot} />
              </li>
            );
          })}
        </ol>

        <div className={styles.introActions}>
          <Button variant="ember" size="lg" block iconRight={<ArrowRight size={20} aria-hidden="true" />} onClick={() => onStart(next)}>
            {guide.doneCount === 0 ? "Start: watch the forecast" : `Next: ${stepInfo(next).cta.toLowerCase()}`}
          </Button>
          <button type="button" className={[styles.linkButton, styles.skip].join(" ")} onClick={onSkip}>
            Skip, just show me everything
          </button>
        </div>
      </main>
    </div>
  );
}
