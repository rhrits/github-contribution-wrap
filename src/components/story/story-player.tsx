"use client";

import { Download, Palette as PaletteIcon, Pause, PenLine, Play, RotateCcw, Volume2, VolumeX, WandSparkles, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { HeatPicker } from "@/components/ui/heat-picker";
import { PalettePicker } from "@/components/studio/style-panel";
import { usePrintConfirm } from "@/components/studio/print-confirm";
import { backingSize, buildFrame, fitAspect, prefersReducedMotion, scopeOf } from "@/components/studio/frame";
import { runExport } from "@/components/studio/exporters";
import { useEngineAssets } from "@/components/studio/use-engine-assets";
import { FORMATS, SETTLED_T, renderCard, renderStoryFrame, storyDuration, storyTimeline, type FrameInput, type StorySegment } from "@/engine";
import type { Palette } from "@/engine/palettes";
import type { RunResult } from "@/game/types";
import { composeScore, getAudio, type Score } from "@/lib/audio";
import { downloadBlob, fileName } from "@/lib/media";
import { useStudioState } from "@/lib/studio/store";
import type { WrapData } from "@/lib/wrap/types";
import { StoryClock } from "./story-clock";
import styles from "./story-player.module.css";

type StoryPlayerProps = {
  data: WrapData;
  yearIndex: number | "all";
  palette: Palette;
  onPaletteChange: (id: string) => void;
  runResult: RunResult | null;
  onExit: () => void;
  onOpenStudio: (cardId?: string) => void;
};

type Phase = "cover" | "playing" | "end";

const STORY_FORMAT = FORMATS.find((f) => f.id === "story") ?? FORMATS[0];
const HOLD_MS = 220;
const MAX_BACKING = 1280;

function segmentIndexAt(tl: StorySegment[], t: number) {
  let i = 0;
  while (i + 1 < tl.length && tl[i + 1].start <= t) i += 1;
  return i;
}

function useMuted() {
  return useSyncExternalStore(
    (cb) => getAudio().subscribe(cb),
    () => getAudio().isMuted(),
    () => false,
  );
}

export function StoryPlayer({ data, yearIndex, palette, onPaletteChange, runResult, onExit, onOpenStudio }: StoryPlayerProps) {
  const login = data.payload.user.login;
  const { state } = useStudioState(login);
  const { ready, avatar } = useEngineAssets(data.payload.user.avatarUrl);
  const scope = useMemo(() => scopeOf(data, yearIndex), [data, yearIndex]);
  const timeline = useMemo(() => storyTimeline(scope.storyId), [scope.storyId]);
  const duration = useMemo(() => storyDuration(scope.storyId), [scope.storyId]);
  const muted = useMuted();
  const printConfirm = usePrintConfirm(data);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fillRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const clock = useRef(new StoryClock());
  const scoreRef = useRef<Score | null>(null);
  const rafRef = useRef(0);
  const indexRef = useRef(0);
  const holdRef = useRef<{ timer: number; held: boolean; x: number; y: number; id: number } | null>(null);
  const resumeOnVisible = useRef(false);

  const [phase, setPhase] = useState<Phase>("cover");
  const [paused, setPaused] = useState(false);
  const [index, setIndex] = useState(0);
  const [view, setView] = useState({ w: 0, h: 0 });
  const [saving, setSaving] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);

  const css = useMemo(() => {
    if (!view.w) return { w: 0, h: 0 };
    const pad = view.w >= 640 ? 24 : 0;
    return fitAspect(STORY_FORMAT, view.w - pad * 2, view.h - pad * 2);
  }, [view]);
  const backing = useMemo(() => (css.w ? backingSize(STORY_FORMAT, css.w, css.h, MAX_BACKING) : { w: 1, h: 1 }), [css]);

  const frame: FrameInput = useMemo(
    () =>
      buildFrame({
        format: STORY_FORMAT,
        w: backing.w,
        h: backing.h,
        palette,
        data,
        year: scope.year,
        state,
        avatar,
        quality: 0.7,
      }),
    [backing, palette, data, scope.year, state, avatar],
  );

  const live = useRef({ frame, timeline, duration, phase, ready, storyId: scope.storyId });
  useLayoutEffect(() => {
    live.current = { frame, timeline, duration, phase, ready, storyId: scope.storyId };
  });

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const measure = () => setView({ w: node.clientWidth, h: node.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  /* ---------------------------------------------------------------- drawing */

  const paintBars = useCallback((t: number) => {
    const tl = live.current.timeline;
    tl.forEach((seg, i) => {
      const end = i + 1 < tl.length ? tl[i + 1].start : seg.start + seg.duration;
      const p = Math.max(0, Math.min(1, (t - seg.start) / Math.max(0.001, end - seg.start)));
      const node = fillRefs.current[i];
      if (node) node.style.transform = `scaleX(${p})`;
    });
  }, []);

  const drawAt = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      const L = live.current;
      if (!canvas || !L.ready || !L.timeline.length) return;
      if (canvas.width !== L.frame.w || canvas.height !== L.frame.h) {
        canvas.width = L.frame.w;
        canvas.height = L.frame.h;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const i = segmentIndexAt(L.timeline, t);
      if (L.phase === "cover") {
        renderCard(ctx, L.timeline[0].cardId, L.frame, { t: SETTLED_T, still: true });
      } else if (L.phase === "end") {
        const last = L.timeline[L.timeline.length - 1];
        renderCard(ctx, last.cardId, L.frame, { t: SETTLED_T, still: true });
      } else if (prefersReducedMotion()) {
        // Reduced motion: no transitions, each slide shown at its settled state.
        const seg = L.timeline[i];
        renderCard(ctx, seg.cardId, L.frame, { t: SETTLED_T, still: true, duration: seg.duration });
      } else {
        renderStoryFrame(ctx, L.storyId, t, L.frame);
      }
      paintBars(L.phase === "end" ? L.duration : t);
      if (i !== indexRef.current) {
        indexRef.current = i;
        setIndex(i);
      }
    },
    [paintBars],
  );

  const kick = useCallback(() => {
    if (rafRef.current) return;
    const step = () => {
      rafRef.current = 0;
      const c = clock.current;
      const t = c.now();
      if (t >= live.current.duration) {
        c.pause();
        c.seek(live.current.duration);
        setPhase("end");
        setPaused(false);
        return;
      }
      drawAt(t);
      if (c.isRunning) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [drawAt]);

  // Repaint when anything visual changes (palette, customisation, size, phase, fonts).
  useEffect(() => {
    if (clock.current.isRunning) kick();
    else drawAt(clock.current.now());
  }, [frame, phase, ready, drawAt, kick]);

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      getAudio().stop();
    },
    [],
  );

  /* ---------------------------------------------------------------- transport */

  const startMusic = useCallback(() => {
    if (!scoreRef.current) {
      try {
        scoreRef.current = composeScore(scope.year, login, state.vibe, Math.max(1, duration));
      } catch (error) {
        console.warn("[story] could not compose the soundtrack", error);
        return;
      }
    }
    getAudio().play(scoreRef.current, { loop: true });
    clock.current.followAudio = true;
  }, [scope.year, login, state.vibe, duration]);

  const play = useCallback(() => {
    clock.current.play();
    setPaused(false);
    kick();
  }, [kick]);

  const pause = useCallback(() => {
    clock.current.pause();
    setPaused(true);
  }, []);

  const resume = useCallback(() => {
    if (live.current.phase !== "playing" || clock.current.isRunning) return;
    startMusic();
    play();
  }, [play, startMusic]);

  const hold = useCallback(() => {
    if (live.current.phase !== "playing" || !clock.current.isRunning) return;
    pause();
    getAudio().stop();
  }, [pause]);

  const begin = useCallback(() => {
    const audio = getAudio();
    // unlock() must start inside this tap for iOS.
    void audio.unlock();
    scoreRef.current = null;
    startMusic();
    audio.sfx.tap();
    clock.current.seek(0);
    indexRef.current = -1;
    setPhase("playing");
    live.current.phase = "playing";
    play();
  }, [play, startMusic]);

  const seekTo = useCallback(
    (t: number) => {
      const c = clock.current;
      c.seek(Math.max(0, t));
      if (!c.isRunning) {
        startMusic();
        play();
      } else kick();
    },
    [kick, play, startMusic],
  );

  const next = useCallback(() => {
    const L = live.current;
    if (L.phase !== "playing") return;
    const i = segmentIndexAt(L.timeline, clock.current.now());
    if (i + 1 < L.timeline.length) seekTo(L.timeline[i + 1].start);
    else {
      clock.current.pause();
      clock.current.seek(L.duration);
      setPhase("end");
      setPaused(false);
    }
  }, [seekTo]);

  const prev = useCallback(() => {
    const L = live.current;
    if (L.phase !== "playing") return;
    const i = segmentIndexAt(L.timeline, clock.current.now());
    seekTo(L.timeline[Math.max(0, i - 1)].start);
  }, [seekTo]);

  const replay = useCallback(() => {
    scoreRef.current = null;
    clock.current.seek(0);
    indexRef.current = -1;
    setPhase("playing");
    live.current.phase = "playing";
    startMusic();
    play();
  }, [play, startMusic]);

  const togglePause = useCallback(() => {
    if (live.current.phase === "cover") begin();
    else if (live.current.phase === "playing") {
      if (clock.current.isRunning) hold();
      else resume();
    }
  }, [begin, hold, resume]);

  const exit = useCallback(() => {
    getAudio().stop();
    onExit();
  }, [onExit]);

  const toggleMute = useCallback(() => {
    const audio = getAudio();
    const nextMuted = !audio.isMuted();
    if (!nextMuted) void audio.unlock();
    audio.setMuted(nextMuted);
  }, []);

  // Keyboard: arrows, space, escape.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [role='dialog']")) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        next();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        prev();
      } else if (event.key === " " || event.key === "k") {
        if (target?.closest("button, a")) return;
        event.preventDefault();
        togglePause();
      } else if (event.key === "Escape") {
        exit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, togglePause, exit]);

  // Pause while the tab is hidden; pick up again when it comes back.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (clock.current.isRunning) {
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
    if (live.current.phase !== "playing") return;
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
    if (dy > 90 && Math.abs(dx) < dy) {
      exit();
      return;
    }
    if (h.held) {
      resume();
      return;
    }
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      // Horizontal swipe: left = next, right = previous.
      if (dx < 0) next();
      else prev();
      return;
    }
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

  /* ---------------------------------------------------------------- actions */

  const currentCardId = phase === "end" ? (timeline[timeline.length - 1]?.cardId ?? "") : (timeline[index]?.cardId ?? "");

  const saveCard = () => {
    const cardId = timeline[timeline.length - 1]?.cardId;
    if (!cardId) return;
    printConfirm.confirmThen(async () => {
      setSaving(true);
      try {
        const latest = buildFrame({ format: STORY_FORMAT, w: STORY_FORMAT.w, h: STORY_FORMAT.h, palette, data, year: scope.year, state, avatar, quality: 1 });
        const out = await runExport({
          what: "image",
          format: STORY_FORMAT,
          frame: latest,
          cardId,
          storyId: scope.storyId,
          musicYear: scope.year,
          login,
          vibe: null,
          signal: new AbortController().signal,
          onProgress: () => undefined,
        });
        downloadBlob(out.blob, fileName(login, scope.fileYear, cardId, STORY_FORMAT.id, out.extension));
        toast("Card saved to your downloads.", { tone: "success" });
      } catch (error) {
        console.error("[story] save failed", error);
        toast("Couldn't save the card. Try again from the studio.", { tone: "error" });
      } finally {
        setSaving(false);
      }
    });
  };

  const empty = !timeline.length || duration <= 0;
  const runChip = runResult ? (
    <span className={styles.runChip} title={`${runResult.percent}% of your embers caught`}>
      Run score <strong>{runResult.score.toLocaleString("en-US")}</strong> · {runResult.grade}
    </span>
  ) : null;

  return (
    <div ref={rootRef} className={styles.player} role="region" aria-roledescription="story" aria-label={`${scope.label} forecast for @${login}`}>
      {css.w > 0 ? (
        <div className={styles.frame} style={{ width: css.w, height: css.h }}>
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />

          {phase === "playing" ? (
            <div
              className={styles.tapzone}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onContextMenu={(e) => e.preventDefault()}
              aria-hidden="true"
            />
          ) : null}

          <div className={styles.top}>
            <div className={styles.bars} aria-hidden="true">
              {timeline.map((seg, i) => (
                <span key={`${seg.cardId}-${i}`} className={styles.bar}>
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
              <div className={styles.topLeft}>
                <span className={styles.who}>
                  {scope.label} · @{login}
                </span>
                {runChip}
              </div>
              <div className={styles.topRight}>
                {phase === "playing" ? (
                  <button type="button" className={styles.round} onClick={togglePause} aria-label={paused ? "Play" : "Pause"}>
                    {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
                  </button>
                ) : null}
                <button type="button" className={styles.round} onClick={() => setStyleOpen((open) => !open)} aria-label="Change colours" aria-expanded={styleOpen}>
                  <PaletteIcon size={18} aria-hidden="true" />
                </button>
                <button type="button" className={styles.round} onClick={toggleMute} aria-label={muted ? "Turn sound on" : "Mute"} aria-pressed={muted}>
                  {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
                </button>
                <button type="button" className={styles.round} onClick={exit} aria-label="Close story">
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {styleOpen ? (
            <div className={styles.stylePop} role="dialog" aria-label="Colours">
              <p className={styles.styleLabel}>Ink set · {palette.name}</p>
              <PalettePicker palette={palette} onPalette={onPaletteChange} size={28} />
              <p className={styles.styleLabel}>Heatmap colour</p>
              <HeatPicker palette={palette} compact />
            </div>
          ) : null}

          {phase === "playing" && currentCardId ? (
            <div className={styles.bottom}>
              <button type="button" className={styles.edit} onClick={() => onOpenStudio(currentCardId)}>
                <PenLine size={15} aria-hidden="true" />
                Edit this card
              </button>
              {paused ? <span className={styles.pausedTag}>Paused · tap play or hold to peek</span> : null}
            </div>
          ) : null}

          {phase === "cover" ? (
            <div className={styles.cover}>
              {empty ? (
                <div className={styles.card}>
                  <p className={styles.kicker}>Still at the printer</p>
                  <p className={styles.coverLine}>This story&apos;s cards aren&apos;t ready yet.</p>
                  <Button variant="paper" onClick={exit}>
                    Back to your almanac
                  </Button>
                </div>
              ) : (
                <button type="button" className={styles.begin} onClick={begin} disabled={!ready} autoFocus>
                  <span className={styles.kicker}>{scope.storyId === "alltime" ? "The long-range forecast" : `The ${scope.label} forecast`}</span>
                  <span className={styles.beginTitle}>{ready ? "Tap to begin your forecast" : "Warming up the press…"}</span>
                  <span className={styles.beginHint}>
                    {muted ? "Sound is off" : "Sound on"} · tap the sides to skip · hold to pause
                  </span>
                  <span className={styles.beginIcon} aria-hidden="true">
                    <Play size={26} />
                  </span>
                </button>
              )}
            </div>
          ) : null}

          {phase === "end" ? (
            <div className={styles.cover}>
              <div className={styles.card}>
                <p className={styles.kicker}>End of the forecast</p>
                <p className={styles.coverLine}>Make it yours, then send it out into the weather.</p>
                <div className={styles.endActions}>
                  <Button variant="ember" block icon={<WandSparkles size={18} aria-hidden="true" />} onClick={() => onOpenStudio(currentCardId || undefined)}>
                    Customise &amp; share
                  </Button>
                  <Button variant="paper" block icon={<Download size={18} aria-hidden="true" />} onClick={saveCard} loading={saving} loadingLabel="Printing…">
                    Save this card
                  </Button>
                  <div className={styles.endRow}>
                    <Button variant="ghost" icon={<RotateCcw size={17} aria-hidden="true" />} onClick={replay}>
                      Replay
                    </Button>
                    <Button variant="ghost" onClick={exit}>
                      Back to hub
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {phase === "playing" && timeline[index] ? `Card ${index + 1} of ${timeline.length}` : ""}
      </p>
      {printConfirm.sheet}
    </div>
  );
}
