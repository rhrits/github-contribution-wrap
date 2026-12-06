"use client";

import { ArrowRight, Clock3, Lock, PenLine, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Button, IconButton } from "@/components/ui";
import type { Palette } from "@/engine/palettes";
import { drawAiCard, type AiCardInput } from "@/lib/ai-wrap/cards";
import { SETTLED } from "@/lib/ai-wrap/kit";
import { EMPTY_ANSWERS, QUESTIONS, isComplete, type AiAnswers } from "@/lib/ai-wrap/questions";
import { readSave, storageKey, subscribeSave, writeSave } from "@/lib/ai-wrap/storage";
import { CANVAS_FONTS } from "@/lib/fonts";
import { AiStory } from "./ai-story";
import { Questionnaire } from "./questionnaire";
import { useCardFonts } from "./use-card-fonts";
import styles from "./ai-wrap.module.css";

export type AiWrapProps = { palette: Palette; login: string | null; displayName: string | null; onExit: () => void };

type Phase = "intro" | "quiz" | "story";

function paletteVars(palette: Palette): CSSProperties {
  return {
    "--paper": palette.bg,
    "--paper-shade": palette.bgShade,
    "--ink": palette.ink,
    "--ink-soft": palette.inkSoft,
    "--a0": palette.accents[0],
    "--a1": palette.accents[1],
    "--a2": palette.accents[2],
    "--a3": palette.accents[3],
    "--on-accent": palette.onAccent,
    "--accent-text": palette.accentText,
    colorScheme: palette.dark ? "dark" : "light",
  } as CSSProperties;
}

/** Still preview of the cover card for the intro screen. */
function CoverPreview({ input }: { input: AiCardInput }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ready = useCardFonts();
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    drawAiCard(ctx, "cover", input, { w: canvas.width, h: canvas.height }, SETTLED);
  }, [input, ready]);
  return <canvas ref={ref} width={540} height={960} aria-hidden="true" />;
}

/**
 * Full-screen "year with AI" mode: a short questionnaire, then a story of canvas cards built only
 * from those answers (AI tools expose no per-user usage data, so nothing here is measured).
 */
export function AiWrap({ palette, login, displayName, onExit }: AiWrapProps) {
  const key = storageKey(login);
  const saved = useSyncExternalStore(
    subscribeSave,
    () => readSave(key),
    () => null,
  );
  const [chosen, setChosen] = useState<Phase | null>(null);
  const [resume, setResume] = useState(false);
  const [year] = useState(() => new Date().getFullYear());

  const answers = saved?.answers ?? EMPTY_ANSWERS;
  const finished = saved !== null && saved.done && isComplete(saved.answers);
  const started = saved !== null && (saved.answers.tools.length > 0 || saved.answers.uses.length > 0);
  // A finished wrap opens straight on its story; an unfinished one can never show the story.
  const wanted: Phase = chosen ?? (finished ? "story" : "intro");
  const phase: Phase = wanted === "story" && !isComplete(answers) ? "quiz" : wanted;

  const input: AiCardInput = useMemo(
    () => ({ answers, palette, fonts: CANVAS_FONTS, name: displayName, login, year }),
    [answers, palette, displayName, login, year],
  );

  const change = useCallback((next: AiAnswers) => writeSave(key, { answers: next, done: false }), [key]);

  const complete = useCallback(() => {
    const latest = readSave(key);
    if (latest) writeSave(key, { answers: latest.answers, done: true });
    setChosen("story");
  }, [key]);

  const startOver = useCallback(() => {
    writeSave(key, null);
    setResume(false);
    setChosen("intro");
  }, [key]);

  const openQuiz = useCallback((fromSaved: boolean) => {
    setResume(fromSaved);
    setChosen("quiz");
  }, []);

  // Escape on the intro leaves the mode (the quiz and the story handle their own keys).
  useEffect(() => {
    if (phase !== "intro") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, onExit]);

  return (
    <div className={styles.root} data-palette={palette.id} style={paletteVars(palette)} role="dialog" aria-modal="true" aria-label="Your year with AI">
      {phase === "intro" ? (
        <div className={styles.intro}>
          <div className={styles.introInner}>
            <div className={styles.introTop}>
              <IconButton label="Close and go back" variant="ghost" onClick={onExit}>
                <X size={20} aria-hidden="true" />
              </IconButton>
            </div>
            <div className={styles.introText}>
              <p className={styles.kicker}>The AI Almanac · self-reported edition</p>
              <h1 className={styles.introTitle}>Your year with AI</h1>
              <p className={styles.introLead}>
                Claude, ChatGPT, Gemini, Cursor, GitHub Copilot and friends don&apos;t offer a public way to read your personal usage, so this wrap can&apos;t be measured. Instead, you
                tell us: answer {QUESTIONS.length} quick questions and we&apos;ll print your forecast as a set of shareable cards.
              </p>
              <ul className={styles.facts}>
                <li>
                  <span className={styles.factIcon} aria-hidden="true">
                    <Clock3 size={15} />
                  </span>
                  <span>
                    <strong>About 1 minute.</strong> Big buttons, one question at a time, most of them skippable.
                  </span>
                </li>
                <li>
                  <span className={styles.factIcon} aria-hidden="true">
                    <Lock size={15} />
                  </span>
                  <span>
                    <strong>Your answers stay in this browser.</strong> Nothing is uploaded or tracked.
                  </span>
                </li>
                <li>
                  <span className={styles.factIcon} aria-hidden="true">
                    <PenLine size={15} />
                  </span>
                  <span>
                    <strong>Self-reported, not measured.</strong> The cards say so too. Be as honest as you like.
                  </span>
                </li>
              </ul>
              <div className={styles.introActions}>
                {finished ? (
                  <Button variant="ember" size="lg" onClick={() => setChosen("story")} iconRight={<ArrowRight size={20} aria-hidden="true" />} autoFocus>
                    See my forecast
                  </Button>
                ) : (
                  <Button variant="ember" size="lg" onClick={() => openQuiz(started)} iconRight={<ArrowRight size={20} aria-hidden="true" />} autoFocus>
                    {started ? "Pick up where I left off" : "Start the questions"}
                  </Button>
                )}
                {started ? (
                  <Button variant="ghost" onClick={startOver}>
                    Start fresh
                  </Button>
                ) : null}
                <Button variant="ghost" onClick={onExit}>
                  Back
                </Button>
              </div>
            </div>
            <div className={styles.introArt}>
              <CoverPreview input={input} />
            </div>
          </div>
        </div>
      ) : null}

      {phase === "quiz" ? (
        <Questionnaire answers={answers} onChange={change} resume={resume} onDone={complete} onLeave={() => setChosen("intro")} onClose={onExit} />
      ) : null}

      {phase === "story" ? <AiStory input={input} onExit={onExit} onEdit={() => openQuiz(false)} onRestart={startOver} /> : null}
    </div>
  );
}
