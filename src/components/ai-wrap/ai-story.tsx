"use client";

import { Download, Pause, Play, RotateCcw, Share2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Button, toast } from "@/components/ui";
import { AI_CARDS, AI_FORMATS, drawAiCard, type AiCardId, type AiCardInput, type AiFormatId } from "@/lib/ai-wrap/cards";
import { SETTLED } from "@/lib/ai-wrap/kit";
import { shareText } from "@/lib/ai-wrap/persona";
import { downloadBlob, exportImage, shareFile } from "@/lib/media";
import { loadCardFonts, prefersReducedMotion, useCardFonts } from "./use-card-fonts";
import styles from "./ai-wrap.module.css";

type AiStoryProps = {
  input: AiCardInput;
  onExit: () => void;
  onEdit: () => void;
  onRestart: () => void;
};

type Phase = "cover" | "playing" | "end";
type Busy = "share" | "card" | AiFormatId | null;

const TOTAL = AI_CARDS.length;
const HOLD_MS = 220;
const MAX_BACKING_W = 1080;
const RATIO = 9 / 16;

function slug(value: string) {
  return (
    value
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "me"
  );
}

async function renderPng(input: AiCardInput, card: AiCardId, format: AiFormatId): Promise<File> {
  await loadCardFonts();
  const { w, h } = AI_FORMATS[format];
  const blob = await exportImage({ width: w, height: h, draw: (ctx) => drawAiCard(ctx, card, input, { w, h }, SETTLED) });
  const name = `wrap-ai-${slug(input.login ?? input.name ?? "me")}-${input.year}-${card}-${w}x${h}.png`;
  return new File([blob], name, { type: "image/png" });
}

export function AiStory({ input, onExit, onEdit, onRestart }: AiStoryProps) {
  const ready = useCardFonts();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fillRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const rafRef = useRef(0);
  /** Playback clock. Lives in a ref so the frame loop never waits for React. */
  const clock = useRef({ phase: "cover" as Phase, index: 0, elapsed: 0, last: 0, running: false });
  const holdRef = useRef<{ timer: number; held: boolean; x: number; y: number; id: number } | null>(null);
  const resumeOnVisible = useRef(false);
  const prepared = useRef<{ input: AiCardInput; file: File } | null>(null);

  const [phase, setPhaseState] = useState<Phase>("cover");
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [view, setView] = useState({ w: 0, h: 0 });
  const [busy, setBusy] = useState<Busy>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);

  const css = useMemo(() => {
    if (!view.w || !view.h) return { w: 0, h: 0 };
    const pad = view.w >= 640 ? 24 : 0;
    const maxW = view.w - pad * 2;
    const maxH = view.h - pad * 2;
    const w = Math.floor(Math.min(maxW, maxH * RATIO));
    return { w, h: Math.floor(w / RATIO) };
  }, [view]);

  const backing = useMemo(() => {
    if (!css.w) return { w: 1, h: 1 };
    const dpr = typeof window === "undefined" ? 1 : Math.min(3, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.min(MAX_BACKING_W, Math.round(css.w * dpr)));
    return { w, h: Math.round(w / RATIO) };
  }, [css]);

  const live = useRef({ input, backing });
  useLayoutEffect(() => {
    live.current = { input, backing };
  });

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setView({ w: node.clientWidth, h: node.clientHeight }));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  /* ---------------------------------------------------------------- drawing */

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const c = clock.current;
    const L = live.current;
    if (!canvas || L.backing.w <= 1) return;
    if (canvas.width !== L.backing.w || canvas.height !== L.backing.h) {
      canvas.width = L.backing.w;
      canvas.height = L.backing.h;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const cardIndex = c.phase === "cover" ? 0 : c.phase === "end" ? TOTAL - 1 : c.index;
    const still = c.phase !== "playing" || prefersReducedMotion();
    drawAiCard(ctx, AI_CARDS[cardIndex].id, L.input, L.backing, still ? SETTLED : c.elapsed);
    for (let i = 0; i < TOTAL; i += 1) {
      const node = fillRefs.current[i];
      if (!node) continue;
      let p = 0;
      if (c.phase === "end" || (c.phase === "playing" && i < c.index)) p = 1;
      else if (c.phase === "playing" && i === c.index) p = Math.min(1, c.elapsed / AI_CARDS[i].duration);
      node.style.transform = `scaleX(${p})`;
    }
  }, []);

  const setPhase = useCallback((next: Phase) => {
    clock.current.phase = next;
    setPhaseState(next);
  }, []);

  const finish = useCallback(() => {
    const c = clock.current;
    c.running = false;
    c.index = TOTAL - 1;
    setIndex(TOTAL - 1);
    setPaused(false);
    setPhase("end");
  }, [setPhase]);

  const kick = useCallback(() => {
    if (rafRef.current) return;
    const step = (now: number) => {
      rafRef.current = 0;
      const c = clock.current;
      if (c.running) {
        c.elapsed += Math.min(0.1, Math.max(0, (now - c.last) / 1000));
        c.last = now;
        if (c.elapsed >= AI_CARDS[c.index].duration) {
          if (c.index + 1 >= TOTAL) {
            finish();
            return;
          }
          c.index += 1;
          c.elapsed = 0;
          setIndex(c.index);
        }
      }
      draw();
      if (c.running) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [draw, finish]);

  // Repaint when anything visual changes (answers, palette, size, phase, fonts).
  useEffect(() => {
    if (clock.current.running) kick();
    else draw();
  }, [input, backing, phase, ready, draw, kick]);

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    },
    [],
  );

  /* ---------------------------------------------------------------- transport */

  const run = useCallback(() => {
    const c = clock.current;
    c.running = true;
    c.last = performance.now();
    setPaused(false);
    kick();
  }, [kick]);

  const hold = useCallback(() => {
    const c = clock.current;
    if (c.phase !== "playing" || !c.running) return;
    c.running = false;
    setPaused(true);
  }, []);

  const resume = useCallback(() => {
    const c = clock.current;
    if (c.phase !== "playing" || c.running) return;
    run();
  }, [run]);

  const goTo = useCallback(
    (target: number) => {
      const c = clock.current;
      c.index = Math.max(0, Math.min(TOTAL - 1, target));
      c.elapsed = 0;
      setIndex(c.index);
      setPhase("playing");
      run();
    },
    [run, setPhase],
  );

  const next = useCallback(() => {
    const c = clock.current;
    if (c.phase === "cover") goTo(0);
    else if (c.phase === "playing") {
      if (c.index + 1 < TOTAL) goTo(c.index + 1);
      else finish();
    }
  }, [goTo, finish]);

  const prev = useCallback(() => {
    const c = clock.current;
    if (c.phase === "playing") goTo(c.index - 1);
    else if (c.phase === "end") goTo(TOTAL - 1);
  }, [goTo]);

  const togglePause = useCallback(() => {
    const c = clock.current;
    if (c.phase === "cover") goTo(0);
    else if (c.phase === "playing") {
      if (c.running) hold();
      else resume();
    }
  }, [goTo, hold, resume]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select")) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        next();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        prev();
      } else if (event.key === " " || event.key === "k" || event.key === "Enter") {
        if (target?.closest("button, a")) return;
        event.preventDefault();
        togglePause();
      } else if (event.key === "Escape") {
        onExit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, togglePause, onExit]);

  // Pause while the tab is hidden; pick up again when it comes back.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (clock.current.running) {
          resumeOnVisible.current = true;
          hold();
        }
      } else if (resumeOnVisible.current) {
        resumeOnVisible.current = false;
        resume();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [hold, resume]);

  /* ---------------------------------------------------------------- gestures on the slide */

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const timer = window.setTimeout(() => {
      if (holdRef.current) holdRef.current.held = true;
      hold();
    }, HOLD_MS);
    holdRef.current = { timer, held: false, x: event.clientX, y: event.clientY, id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const h = holdRef.current;
    holdRef.current = null;
    if (!h || h.id !== event.pointerId) return;
    window.clearTimeout(h.timer);
    const dx = event.clientX - h.x;
    const dy = event.clientY - h.y;
    if (h.held) {
      resume();
      return;
    }
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) next();
      else prev();
      return;
    }
    if (Math.abs(dy) > 40) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(1, rect.width);
    if (x < 1 / 3) prev();
    else next();
  };

  const onPointerCancel = () => {
    const h = holdRef.current;
    holdRef.current = null;
    if (!h) return;
    window.clearTimeout(h.timer);
    if (h.held) resume();
  };

  /* ---------------------------------------------------------------- export + share */

  // The share sheet must open inside the tap, so the summary PNG is rendered ahead of time.
  useEffect(() => {
    if (phase !== "end") return;
    let live = true;
    renderPng(input, "summary", "story")
      .then((file) => {
        if (live) prepared.current = { input, file };
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [phase, input]);

  const save = async (what: Busy, card: AiCardId, format: AiFormatId) => {
    if (busy) return;
    setBusy(what);
    try {
      const file = await renderPng(input, card, format);
      downloadBlob(file, file.name);
      toast(`Saved ${AI_FORMATS[format].w}×${AI_FORMATS[format].h} PNG to your downloads.`, { tone: "success" });
    } catch (error) {
      console.error("[ai-wrap] export failed", error);
      toast("Couldn't print that card. Please try again.", { tone: "error" });
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    if (busy) return;
    setBusy("share");
    try {
      const file = prepared.current && prepared.current.input === input ? prepared.current.file : await renderPng(input, "summary", "story");
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const result = await shareFile(file, shareText(input.answers, input.year), origin);
      if (result === "unsupported") {
        downloadBlob(file, file.name);
        toast("Sharing isn't available in this browser, so the card was downloaded instead.", { tone: "info" });
      }
    } catch (error) {
      console.error("[ai-wrap] share failed", error);
      toast("Couldn't share the card. Try a download instead.", { tone: "error" });
    } finally {
      setBusy(null);
    }
  };

  const restart = () => {
    if (confirmRestart) onRestart();
    else setConfirmRestart(true);
  };

  const current = AI_CARDS[phase === "cover" ? 0 : phase === "end" ? TOTAL - 1 : index];
  const who = input.name?.trim() || (input.login ? `@${input.login}` : "you");

  return (
    <div ref={rootRef} className={styles.player} role="region" aria-roledescription="story" aria-label={`Year with AI forecast for ${who}`}>
      {css.w > 0 ? (
        <div className={styles.frame} style={{ width: css.w, height: css.h }}>
          <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label={`Card ${AI_CARDS.indexOf(current) + 1} of ${TOTAL}: ${current.title}`} />

          {phase === "playing" ? (
            <div
              className={styles.tapzone}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onContextMenu={(event) => event.preventDefault()}
              aria-hidden="true"
            />
          ) : null}

          <div className={styles.top}>
            <div className={styles.bars} aria-hidden="true">
              {AI_CARDS.map((card, i) => (
                <span key={card.id} className={styles.bar}>
                  <span
                    ref={(node) => {
                      fillRefs.current[i] = node;
                    }}
                    className={styles.fill}
                  />
                </span>
              ))}
            </div>
            <div className={styles.topRow}>
              <span className={styles.who}>Year with AI · self-reported</span>
              <div className={styles.topRight}>
                {phase === "playing" ? (
                  <button type="button" className={styles.round} onClick={togglePause} aria-label={paused ? "Play" : "Pause"}>
                    {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
                  </button>
                ) : null}
                <button type="button" className={styles.round} onClick={onExit} aria-label="Close and go back">
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {phase === "playing" ? (
            <div className={styles.bottom}>
              <button type="button" className={styles.save} onClick={() => void save("card", current.id, "story")} disabled={busy !== null}>
                <Download size={15} aria-hidden="true" />
                {busy === "card" ? "Printing…" : "Save this card"}
              </button>
              {paused ? <span className={styles.pausedTag}>Paused · tap play or hold to peek</span> : null}
            </div>
          ) : null}

          {phase === "cover" ? (
            <div className={styles.overlay}>
              <button type="button" className={styles.begin} onClick={() => goTo(0)} autoFocus>
                <span className={styles.kicker}>Your year with AI</span>
                <span className={styles.beginTitle}>Tap to read your forecast</span>
                <span className={styles.beginHint}>{TOTAL} cards · tap the sides to skip · hold to pause</span>
                <span className={styles.beginIcon} aria-hidden="true">
                  <Play size={26} />
                </span>
              </button>
            </div>
          ) : null}

          {phase === "end" ? (
            <div className={[styles.overlay, styles.endOverlay].join(" ")}>
              <div className={styles.endCard}>
                <p className={styles.kicker}>End of the forecast</p>
                <p className={styles.endLine}>That&apos;s your year with AI. Send it out into the weather.</p>
                <Button variant="ember" block icon={<Share2 size={18} aria-hidden="true" />} onClick={() => void share()} loading={busy === "share"} loadingLabel="Printing…" autoFocus>
                  Share the summary
                </Button>
                <p className={styles.endLabel}>Download the summary (PNG)</p>
                <div className={styles.sizes}>
                  {(Object.keys(AI_FORMATS) as AiFormatId[]).map((format) => (
                    <Button
                      key={format}
                      variant="paper"
                      size="sm"
                      onClick={() => void save(format, "summary", format)}
                      loading={busy === format}
                      disabled={busy !== null && busy !== format}
                      aria-label={`Download summary, ${AI_FORMATS[format].label}, ${AI_FORMATS[format].w} by ${AI_FORMATS[format].h} pixels`}
                    >
                      {AI_FORMATS[format].label.split(" ")[1]}
                    </Button>
                  ))}
                </div>
                <div className={styles.endLinks}>
                  <Button variant="ghost" size="sm" icon={<RotateCcw size={15} aria-hidden="true" />} onClick={() => goTo(0)}>
                    Replay
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onEdit}>
                    Edit answers
                  </Button>
                  <Button variant="ghost" size="sm" onClick={restart} onBlur={() => setConfirmRestart(false)}>
                    {confirmRestart ? "Sure? Tap again" : "Start over"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onExit}>
                    Back
                  </Button>
                </div>
                <p className={styles.endNote}>Self-reported from your answers, not measured. Left arrow steps back through the cards.</p>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {phase === "playing" ? `Card ${index + 1} of ${TOTAL}: ${current.title}` : ""}
      </p>
    </div>
  );
}
