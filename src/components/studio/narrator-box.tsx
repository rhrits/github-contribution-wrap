"use client";

import { Shuffle, Sparkles, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { detectNarrator, narrate, templateRoast, type NarratorDetection, type NarratorFacts } from "@/lib/narrator/narrator";
import styles from "./panels.module.css";

type NarratorState =
  | { step: "idle" }
  | { step: "detecting" }
  | { step: "consent"; detection: NarratorDetection }
  | { step: "running"; detection: NarratorDetection; progress: number | null }
  | { step: "failed"; message: string };

/** A different template line for the same facts (the template is seeded by login + year). */
function shuffled(facts: NarratorFacts, round: number, avoid: string): string {
  for (let i = 0; i < 8; i += 1) {
    const salt = `${facts.login}~${round + i}`;
    const text = templateRoast({ ...facts, login: salt }).split(`@${salt}`).join(`@${facts.login}`);
    if (text !== avoid) return text;
  }
  return templateRoast(facts);
}

const ENGINE_NAME: Record<string, string> = { "chrome-ai": "Chrome's built-in AI", webgpu: "a small model on your GPU", template: "the almanac forecaster" };

export function NarratorBox({ facts, roast, onRoast }: { facts: NarratorFacts; roast: string | null; onRoast: (text: string | null) => void }) {
  const base = useMemo(() => templateRoast(facts), [facts]);
  const text = roast ?? base;
  const [round, setRound] = useState(1);
  const [state, setState] = useState<NarratorState>({ step: "idle" });
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const ask = async () => {
    setState({ step: "detecting" });
    const detection = await detectNarrator();
    setState({ step: "consent", detection });
  };

  const run = async (detection: NarratorDetection) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ step: "running", detection, progress: null });
    const result = await narrate(facts, {
      engine: detection.engine,
      signal: controller.signal,
      onProgress: (p) => {
        if (!controller.signal.aborted) setState({ step: "running", detection, progress: p });
      },
    });
    if (controller.signal.aborted) return;
    abortRef.current = null;
    onRoast(result.text);
    setState(
      result.engine === "template" && detection.engine !== "template"
        ? { step: "failed", message: "The model couldn't write one this time, so the almanac forecaster stepped in." }
        : { step: "idle" },
    );
  };

  const cancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState({ step: "idle" });
  };

  return (
    <section className={styles.section} aria-labelledby="almanac-note">
      <h3 className={styles.heading} id="almanac-note">
        Almanac note
      </h3>
      <blockquote className={styles.note2} aria-live="polite">
        {text}
      </blockquote>
      <div className={styles.row}>
        <Button
          size="sm"
          variant="paper"
          icon={<Shuffle size={15} aria-hidden="true" />}
          onClick={() => {
            onRoast(shuffled(facts, round, text));
            setRound((r) => r + 8);
          }}
          disabled={state.step === "running"}
        >
          Shuffle
        </Button>
        {state.step === "idle" || state.step === "failed" ? (
          <Button size="sm" variant="ghost" icon={<Sparkles size={15} aria-hidden="true" />} onClick={() => void ask()}>
            AI narrator
          </Button>
        ) : null}
        {state.step === "detecting" ? (
          <Button size="sm" variant="ghost" loading loadingLabel="Checking this device…">
            AI narrator
          </Button>
        ) : null}
        {roast ? (
          <Button size="sm" variant="ghost" icon={<Undo2 size={15} aria-hidden="true" />} onClick={() => onRoast(null)} disabled={state.step === "running"}>
            Original
          </Button>
        ) : null}
      </div>
      <p className={styles.fine}>Used as the caption when you share.</p>

      {state.step === "consent" ? (
        <div className={styles.consent} role="group" aria-label="AI narrator">
          {state.detection.engine === "template" ? (
            <>
              <p>This browser has no on-device AI we can use, so the almanac forecaster (instant, offline) keeps writing your notes.</p>
              <div className={styles.row}>
                <Button size="sm" variant="paper" onClick={() => setState({ step: "idle" })}>
                  OK
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>
                <strong>Runs on your device with {ENGINE_NAME[state.detection.engine]}.</strong> {state.detection.label}.
                {state.detection.downloadMB ? ` That is a one-time download of about ${state.detection.downloadMB} MB.` : ""} Only your
                public numbers are used and nothing is sent to us.
              </p>
              <div className={styles.row}>
                <Button size="sm" variant="ember" onClick={() => void run(state.detection)}>
                  {state.detection.downloadMB ? `Download & write` : "Write my note"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setState({ step: "idle" })}>
                  No thanks
                </Button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {state.step === "running" ? (
        <div className={styles.consent}>
          <ProgressBar
            value={state.progress}
            label={state.progress !== null && state.progress < 1 ? "Fetching the model" : "Writing your forecast"}
          />
          <div className={styles.row}>
            <Button size="sm" variant="ghost" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {state.step === "failed" ? <p className={styles.fine}>{state.message}</p> : null}
    </section>
  );
}
