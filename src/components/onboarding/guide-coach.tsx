"use client";

import { ArrowRight, Check, X } from "lucide-react";
import { Mascot } from "@/components/brand/mascot";
import { Button } from "@/components/ui/button";
import type { Guide, GuideStep } from "./guide-store";
import { GUIDE_STEPS, stepInfo } from "./steps";
import styles from "./guide.module.css";

type GuideCoachProps = {
  guide: Guide;
  onStart: (step: GuideStep) => void;
};

/** Compact "what next" card for the hub. Renders nothing once the user hides the guide. */
export function GuideCoach({ guide, onStart }: GuideCoachProps) {
  if (guide.state.hidden) return null;
  const next = guide.next ? stepInfo(guide.next) : null;
  const nextIndex = next ? GUIDE_STEPS.findIndex((step) => step.id === next.id) : -1;

  return (
    <aside className={styles.coach} aria-label="Guide">
      <div className={styles.coachHead}>
        <p className="t-label">
          Guide · {guide.doneCount} of 3 done
        </p>
        <button type="button" className={styles.close} onClick={guide.hide} aria-label="Hide the guide" title="Hide the guide">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <ol className={styles.pips}>
        {GUIDE_STEPS.map((step, index) => {
          const done = guide.state.done.includes(step.id);
          return (
            <li key={step.id} className={[styles.pip, done ? styles.pipDone : "", step.id === next?.id ? styles.pipNext : ""].join(" ")}>
              <button type="button" className={styles.pipButton} onClick={() => onStart(step.id)} aria-label={`Step ${index + 1}: ${step.title}${done ? " (done)" : ""}`}>
                <span className={styles.pipDot} aria-hidden="true">
                  {done ? <Check size={14} strokeWidth={3.5} /> : index + 1}
                </span>
                <span className={styles.pipLabel}>{step.title}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {next ? (
        <div className={styles.coachNext}>
          <Mascot id={next.mascot} pose="happy" size={52} className={styles.coachMascot} />
          <div className={styles.coachText}>
            <p className={styles.coachTitle}>
              {guide.doneCount === 0 ? "Start here" : "Next up"}: step {nextIndex + 1}, {next.title.toLowerCase()}
            </p>
            <p className={styles.coachBody}>{next.body}</p>
          </div>
          <Button variant="ember" className={styles.coachGo} iconRight={<ArrowRight size={18} aria-hidden="true" />} onClick={() => onStart(next.id)}>
            {next.cta}
          </Button>
        </div>
      ) : (
        <div className={styles.coachNext}>
          <Mascot id="mote" pose="happy" size={52} className={styles.coachMascot} />
          <div className={styles.coachText}>
            <p className={styles.coachTitle}>All three done. The almanac is yours.</p>
            <p className={styles.coachBody}>Open anything again from the cards below, or try another season.</p>
          </div>
          <Button variant="paper" className={styles.coachGo} onClick={guide.hide}>
            Got it
          </Button>
        </div>
      )}
    </aside>
  );
}
