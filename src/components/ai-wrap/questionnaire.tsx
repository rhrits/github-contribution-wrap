"use client";

import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, IconButton, Slider, Toggle } from "@/components/ui";
import {
  FAILS,
  FREQUENCIES,
  MAX_TEXT,
  MODES,
  OTHER_TOOL_ID,
  PROMPT_STYLES,
  TOOLS,
  TRUSTS,
  USES,
  WHENS,
  WORD_IDEAS,
  isAnswered,
  normaliseAnswers,
  toolDef,
  usableTools,
  visibleQuestions,
  type AiAnswers,
  type Option,
  type QuestionId,
  type UseId,
} from "@/lib/ai-wrap/questions";
import styles from "./ai-wrap.module.css";

type QuestionnaireProps = {
  answers: AiAnswers;
  onChange: (answers: AiAnswers) => void;
  /** Start at the first unanswered question instead of the beginning. */
  resume: boolean;
  onDone: () => void;
  /** Back from the first question. */
  onLeave: () => void;
  onClose: () => void;
};

const DEFAULT_SHARE = 50;
const ADVANCE_MS = 190;

function firstOpen(answers: AiAnswers): QuestionId {
  const list = visibleQuestions(answers);
  return (list.find((q) => !isAnswered(q.id, answers)) ?? list[0]).id;
}

/** Arrow keys move focus between the options of a group. */
function onOptionKeys(event: KeyboardEvent<HTMLDivElement>) {
  const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
  if (!delta) return;
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (!target || !target.hasAttribute("data-opt")) return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-opt]"));
  const at = items.indexOf(target);
  if (at < 0) return;
  event.preventDefault();
  items[(at + delta + items.length) % items.length].focus();
}

type ChoiceProps<Id extends string> = {
  label: string;
  options: readonly Option<Id>[];
  value: Id | null;
  onPick: (id: Id) => void;
};

function SingleChoice<Id extends string>({ label, options, value, onPick }: ChoiceProps<Id>) {
  return (
    <div className={styles.options} role="radiogroup" aria-label={label} onKeyDown={onOptionKeys}>
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={value === option.id} data-opt="" className={styles.option} onClick={() => onPick(option.id)}>
          <span className={styles.radioDot} aria-hidden="true" />
          <span className={styles.optionText}>
            <span className={styles.optionLabel}>{option.label}</span>
            {option.hint ? <span className={styles.optionHint}>{option.hint}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

export function Questionnaire({ answers, onChange, resume, onDone, onLeave, onClose }: QuestionnaireProps) {
  const [stepId, setStepId] = useState<QuestionId>(() => (resume ? firstOpen(answers) : "tools"));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef(0);

  const questions = visibleQuestions(answers);
  const index = Math.max(0, questions.findIndex((q) => q.id === stepId));
  const question = questions[index];
  const answered = isAnswered(question.id, answers);
  const isLast = index === questions.length - 1;
  // The slider always shows a value, so "Continue" can commit it even if it was never touched.
  const canContinue = answered || (question.id === "share" && answers.codes);

  const patch = useCallback(
    (change: Partial<AiAnswers>) => {
      const next = normaliseAnswers({ ...answers, ...change });
      onChange(next);
      return next;
    },
    [answers, onChange],
  );

  const goAfter = useCallback(
    (from: AiAnswers) => {
      const list = visibleQuestions(from);
      const at = list.findIndex((q) => q.id === stepId);
      if (at >= 0 && at + 1 < list.length) setStepId(list[at + 1].id);
      else onDone();
    },
    [stepId, onDone],
  );

  const goNext = useCallback(() => {
    window.clearTimeout(timerRef.current);
    let current = answers;
    if (question.id === "share" && answers.codes && answers.aiShare === null) current = patch({ aiShare: DEFAULT_SHARE });
    goAfter(current);
  }, [answers, question.id, patch, goAfter]);

  const goBack = useCallback(() => {
    window.clearTimeout(timerRef.current);
    if (index > 0) setStepId(questions[index - 1].id);
    else onLeave();
  }, [index, questions, onLeave]);

  /** Single-choice screens move on by themselves after a beat, so the pick is seen first. */
  const pickAndAdvance = (change: Partial<AiAnswers>) => {
    const next = patch(change);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => goAfter(next), ADVANCE_MS);
  };

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    headingRef.current?.focus({ preventScroll: true });
  }, [stepId]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        goBack();
        return;
      }
      if (event.key !== "Enter") return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      // Buttons handle their own Enter; everywhere else it means "continue".
      if (target?.closest("button, a, [role='switch']")) return;
      if (canContinue) {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goBack, goNext, canContinue]);

  const toggleTool = (id: string) => {
    patch({ tools: answers.tools.includes(id) ? answers.tools.filter((item) => item !== id) : [...answers.tools, id] });
  };

  const toggleUse = (id: UseId) => {
    patch({ uses: answers.uses.includes(id) ? answers.uses.filter((item) => item !== id) : [...answers.uses, id] });
  };

  let body: ReactNode;
  switch (question.id) {
    case "tools": {
      const otherOn = answers.tools.includes(OTHER_TOOL_ID);
      const all = [...TOOLS.map((tool) => ({ id: tool.id, name: tool.name, mono: tool.mono })), { id: OTHER_TOOL_ID, name: "Something else", mono: "+" }];
      body = (
        <>
          <div className={[styles.options, styles.grid].join(" ")} role="group" aria-label="Assistants" onKeyDown={onOptionKeys}>
            {all.map((tool) => {
              const order = answers.tools.indexOf(tool.id);
              return (
                <button
                  key={tool.id}
                  type="button"
                  role="checkbox"
                  aria-checked={order >= 0}
                  data-opt=""
                  className={[styles.option, styles.compact].join(" ")}
                  onClick={() => toggleTool(tool.id)}
                >
                  <span className={styles.mono} aria-hidden="true">
                    {tool.mono}
                  </span>
                  <span className={styles.optionText}>
                    <span className={styles.optionLabel}>{tool.name}</span>
                  </span>
                  {order >= 0 ? (
                    <span className={styles.order} aria-hidden="true">
                      {order + 1}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {otherOn ? (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Name the other one</span>
              <input
                className={styles.input}
                type="text"
                value={answers.otherTool}
                maxLength={MAX_TEXT}
                placeholder="e.g. a homegrown agent"
                autoComplete="off"
                autoCapitalize="words"
                spellCheck={false}
                enterKeyHint="next"
                onChange={(event) => patch({ otherTool: event.target.value })}
              />
              <span className={styles.fieldMeta}>
                <span>Plain text only.</span>
                <span>
                  {Array.from(answers.otherTool).length}/{MAX_TEXT}
                </span>
              </span>
            </label>
          ) : null}
        </>
      );
      break;
    }
    case "main": {
      const options = usableTools(answers).map((id) => ({ id, label: toolDef(id, answers.otherTool).name }));
      body = <SingleChoice label={question.title} options={options} value={answers.main} onPick={(id) => pickAndAdvance({ main: id })} />;
      break;
    }
    case "uses": {
      const chosen = USES.filter((use) => answers.uses.includes(use.id));
      body = (
        <>
          <div className={[styles.options, styles.grid].join(" ")} role="group" aria-label="Use cases" onKeyDown={onOptionKeys}>
            {USES.map((use) => {
              const order = answers.uses.indexOf(use.id);
              return (
                <button
                  key={use.id}
                  type="button"
                  role="checkbox"
                  aria-checked={order >= 0}
                  data-opt=""
                  className={[styles.option, styles.compact].join(" ")}
                  onClick={() => toggleUse(use.id)}
                >
                  <span className={styles.optionText}>
                    <span className={styles.optionLabel}>{use.label}</span>
                  </span>
                  {order >= 0 ? (
                    <span className={styles.order} aria-hidden="true">
                      {order + 1}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {chosen.length >= 2 ? (
            <div className={styles.sub}>
              <p className={styles.subTitle} id="ai-top-use">
                And the big one?
              </p>
              <div className={styles.pills} role="radiogroup" aria-labelledby="ai-top-use" onKeyDown={onOptionKeys}>
                {chosen.map((use) => (
                  <button key={use.id} type="button" role="radio" aria-checked={answers.topUse === use.id} data-opt="" className={styles.pillOption} onClick={() => patch({ topUse: use.id })}>
                    {use.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </>
      );
      break;
    }
    case "frequency":
      body = <SingleChoice label={question.title} options={FREQUENCIES} value={answers.frequency} onPick={(id) => pickAndAdvance({ frequency: id })} />;
      break;
    case "when":
      body = <SingleChoice label={question.title} options={WHENS} value={answers.when} onPick={(id) => pickAndAdvance({ when: id })} />;
      break;
    case "share": {
      const value = answers.aiShare ?? DEFAULT_SHARE;
      body = (
        <div className={styles.shareBox}>
          {answers.codes ? (
            <>
              <p className={styles.bigNumber} aria-hidden="true">
                {value}%
              </p>
              <Slider label="AI-assisted share of your code" value={value} onChange={(next) => patch({ aiShare: next })} min={0} max={100} step={1} format={(v) => `${v}%`} />
            </>
          ) : null}
          <Toggle
            checked={!answers.codes}
            onChange={(off) => patch({ codes: !off })}
            label="I don't write code"
            description="We'll leave this number off your cards."
          />
        </div>
      );
      break;
    }
    case "prompt":
      body = <SingleChoice label={question.title} options={PROMPT_STYLES} value={answers.promptStyle} onPick={(id) => pickAndAdvance({ promptStyle: id })} />;
      break;
    case "mode":
      body = <SingleChoice label={question.title} options={MODES} value={answers.mode} onPick={(id) => pickAndAdvance({ mode: id })} />;
      break;
    case "trust":
      body = <SingleChoice label={question.title} options={TRUSTS} value={answers.trust} onPick={(id) => pickAndAdvance({ trust: id })} />;
      break;
    case "fail":
      body = <SingleChoice label={question.title} options={FAILS} value={answers.fail} onPick={(id) => pickAndAdvance({ fail: id })} />;
      break;
    case "word":
      body = (
        <>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Your word</span>
            <input
              className={styles.input}
              type="text"
              value={answers.word}
              maxLength={MAX_TEXT}
              placeholder="e.g. turbo"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              onChange={(event) => patch({ word: event.target.value })}
            />
            <span className={styles.fieldMeta}>
              <span>Plain text only. Keep it friendly: it goes on a shareable card.</span>
              <span>
                {Array.from(answers.word).length}/{MAX_TEXT}
              </span>
            </span>
          </label>
          <div className={styles.pills} role="group" aria-label="Ideas">
            {WORD_IDEAS.map((idea) => (
              <button key={idea} type="button" className={styles.pillOption} aria-pressed={answers.word.trim() === idea} onClick={() => patch({ word: idea })}>
                {idea}
              </button>
            ))}
          </div>
        </>
      );
      break;
  }

  const progress = (index + (answered ? 1 : 0)) / questions.length;

  return (
    <div className={styles.quiz}>
      <div className={styles.quizHead}>
        <IconButton label={index === 0 ? "Back to the intro" : "Previous question"} size="sm" onClick={goBack}>
          <ArrowLeft size={18} aria-hidden="true" />
        </IconButton>
        <div className={styles.progress} role="progressbar" aria-label="Questionnaire progress" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={index + 1} aria-valuetext={`Question ${index + 1} of ${questions.length}`}>
          <div className={styles.progressFill} style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <span className={styles.count} aria-hidden="true">
          {index + 1} / {questions.length}
        </span>
        <IconButton label="Close and go back" size="sm" variant="ghost" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </IconButton>
      </div>

      <div ref={bodyRef} className={styles.quizBody}>
        <div className={styles.step} key={question.id}>
          <p className={styles.kicker}>
            Question {index + 1} of {questions.length}
            {question.optional ? " · optional" : ""}
          </p>
          <h2 ref={headingRef} tabIndex={-1} className={styles.question}>
            {question.title}
          </h2>
          <p className={styles.help}>{question.help}</p>
          {body}
        </div>
      </div>

      <div className={styles.quizFoot}>
        <Button variant="ghost" size="sm" onClick={goBack}>
          Back
        </Button>
        <div className={styles.footRight}>
          {question.optional ? (
            <Button variant="ghost" size="sm" onClick={() => goAfter(answers)}>
              Skip
            </Button>
          ) : null}
          <Button variant="ember" onClick={goNext} disabled={!canContinue} iconRight={<ArrowRight size={18} aria-hidden="true" />}>
            {isLast ? "See my forecast" : "Continue"}
          </Button>
        </div>
      </div>
    </div>
  );
}
