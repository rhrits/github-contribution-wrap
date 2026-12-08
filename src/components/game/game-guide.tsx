"use client";

import {
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Coins,
  DoorOpen,
  Droplets,
  Dumbbell,
  Flag,
  Footprints,
  Hand,
  Keyboard,
  Lightbulb,
  Map as MapIcon,
  MapPin,
  Menu,
  Plane,
  Store,
  Umbrella,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { GUIDE_GROUPS, TOUR_STEPS, tipApplies, tipFor, type GuideIcon, type Tip } from "@/game/guide-steps";
import { setSetting, type Settings } from "@/game/settings";
import type { HudState } from "@/game/types";
import styles from "./game.module.css";
import g from "./guide.module.css";
import systems from "./systems.module.css";

const ICONS: Record<GuideIcon, LucideIcon> = {
  car: Car,
  gate: Flag,
  foot: Footprints,
  zap: Zap,
  door: DoorOpen,
  stall: Store,
  plane: Plane,
  chute: Umbrella,
  boxing: Dumbbell,
  fountain: Droplets,
  coins: Coins,
  map: MapIcon,
  weather: CloudSun,
  menu: Menu,
};

/** The welcome card waits for the opening toast to clear. */
const WELCOME_DELAY = 4200;
/** How long a finished "do it" step stays up before the tour moves on. */
const DONE_HOLD = 900;
const TIP_DELAY = 500;
const TIP_SECONDS = 8;
/** A tip whose subject is gone (the player walked away, or took off) lingers this long. */
const TIP_LINGER = 2500;
/** Gap between a highlighted control, its ring and the card. */
const RING_PAD = 6;
const CARD_GAP = 12;
/** Viewport height below which the card goes beside a control instead of above or below it. */
const SHORT_SCREEN = 460;

type Box = { left: number; top: number; right: number; bottom: number };

function pixels(value: string) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** The two ways to do something, with the one for this input type first and emphasised. */
function Controls({ keys, touch, coarse }: { keys: string; touch: string; coarse: boolean }) {
  const keyboard = (
    <span key="keys" className={g.control} data-main={!coarse}>
      <Keyboard size={14} aria-hidden />
      <span>
        <span className={g.srOnly}>Keyboard: </span>
        {keys}
      </span>
    </span>
  );
  const finger = (
    <span key="touch" className={g.control} data-main={coarse}>
      <Hand size={14} aria-hidden />
      <span>
        <span className={g.srOnly}>Touch: </span>
        {touch}
      </span>
    </span>
  );
  return <div className={g.controls}>{coarse ? [finger, keyboard] : [keyboard, finger]}</div>;
}

/** First session: a small card that offers the tour. The game keeps running underneath. */
function Welcome({ onTour, onSkip }: { onTour: () => void; onSkip: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), WELCOME_DELAY);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (late) ref.current?.focus({ preventScroll: true });
  }, [late]);
  if (!late) return null;
  return (
    <section ref={ref} className={g.welcome} role="region" aria-label="Welcome to Git GTA" tabIndex={-1}>
      <p className={styles.mono}>First time in town?</p>
      <h3>Take a two-minute tour</h3>
      <p>
        {TOUR_STEPS.length} short steps: driving, walking, flying, boxing, shops and the map. You keep playing while it runs.
      </p>
      <div className={g.welcomeActions}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onTour}>
          Take the tour
        </button>
        <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={onSkip}>
          Skip
        </button>
      </div>
    </section>
  );
}

type CoachProps = {
  hud: HudState;
  modal: string | null;
  coarse: boolean;
  visible: boolean;
  index: number;
  onStep: (index: number | null) => void;
};

/** One tour step: a ring around the real control and a compact card beside it. Never blocks the game. */
function Coach({ hud, modal, coarse, visible, index, onStep }: CoachProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  /** The step that has been seen not yet done: only that one may finish by itself. */
  const armed = useRef(-1);
  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;
  const anchor = !step.anchorWhen || step.anchorWhen(hud) ? (coarse ? step.touchAnchor : step.anchor) : null;
  const done = step.done ? step.done({ hud, modal }) : false;
  const Icon = ICONS[step.icon];

  useEffect(() => {
    if (!done) {
      armed.current = index;
      return;
    }
    if (armed.current !== index) return;
    const timer = window.setTimeout(() => onStep(last ? null : index + 1), DONE_HOLD);
    return () => window.clearTimeout(timer);
  }, [done, index, last, onStep]);

  // The card and the ring are placed by hand: the control they point at moves as the HUD changes.
  const place = useCallback(() => {
    const layer = layerRef.current;
    const ring = ringRef.current;
    const card = cardRef.current;
    if (!layer || !ring || !card) return;
    const frame = layer.getBoundingClientRect();
    const pad = getComputedStyle(layer);
    const safe: Box = { left: pixels(pad.paddingLeft), top: pixels(pad.paddingTop), right: frame.width - pixels(pad.paddingRight), bottom: frame.height - pixels(pad.paddingBottom) };
    const target = anchor ? document.querySelector(`[data-guide="${anchor}"]`) : null;
    const rect = target?.getBoundingClientRect();
    const box: Box | null = rect && rect.width > 0 && rect.height > 0 ? { left: rect.left - frame.left, top: rect.top - frame.top, right: rect.right - frame.left, bottom: rect.bottom - frame.top } : null;
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const clampX = (x: number) => Math.max(safe.left, Math.min(safe.right - w, x));
    const clampY = (y: number) => Math.max(safe.top, Math.min(safe.bottom - h, y));
    let left = clampX((frame.width - w) / 2);
    let top = clampY(Number.parseFloat(getComputedStyle(card).getPropertyValue("--rest")) * frame.height - h / 2 || safe.top);
    if (box) {
      ring.style.display = "block";
      ring.style.left = `${box.left - RING_PAD}px`;
      ring.style.top = `${box.top - RING_PAD}px`;
      ring.style.width = `${box.right - box.left + RING_PAD * 2}px`;
      ring.style.height = `${box.bottom - box.top + RING_PAD * 2}px`;
      const reach = RING_PAD + CARD_GAP;
      const middle = (box.left + box.right) / 2;
      const beside = box.left - reach - w >= safe.left ? box.left - reach - w : box.right + reach + w <= safe.right ? box.right + reach : null;
      if (frame.height <= SHORT_SCREEN && beside !== null) {
        // A phone on its side: beside the control, so the card covers neither it nor the HUD above it.
        top = clampY((box.top + box.bottom) / 2 - h / 2);
        left = beside;
      } else if (box.bottom + reach + h <= safe.bottom) {
        top = box.bottom + reach;
        left = clampX(middle - w / 2);
      } else if (box.top - reach - h >= safe.top) {
        top = box.top - reach - h;
        left = clampX(middle - w / 2);
      } else {
        // No room above or below (a short landscape screen): sit beside the control.
        top = clampY((box.top + box.bottom) / 2 - h / 2);
        left = box.left - reach - w >= safe.left ? box.left - reach - w : clampX(box.right + reach);
      }
    } else {
      ring.style.display = "none";
    }
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    card.style.visibility = "visible";
  }, [anchor]);

  useLayoutEffect(() => {
    if (!visible) return;
    place();
    const timer = window.setInterval(place, 300);
    window.addEventListener("resize", place);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", place);
    };
  }, [place, visible, index, done]);

  // Focus goes to the card once, when the tour opens, so Tab reaches its buttons first. It is a region and
  // not a dialog: the driving keys keep working while it is up.
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div ref={layerRef} className={g.layer} hidden={!visible}>
      <div ref={ringRef} className={g.ring} aria-hidden />
      <section ref={cardRef} className={g.coach} role="region" aria-label={`Game tour, step ${index + 1} of ${TOUR_STEPS.length}`} tabIndex={-1} data-done={done}>
        <header className={g.coachHead}>
          <span className={g.icon} aria-hidden>
            {done ? <Check size={18} /> : <Icon size={18} />}
          </span>
          <div>
            <p className={styles.mono}>
              Tour · {index + 1}/{TOUR_STEPS.length}
              {done ? " · Done" : ""}
            </p>
            <h3>{step.title}</h3>
          </div>
          <button type="button" className={g.close} onClick={() => onStep(null)} aria-label="Skip tour">
            <X size={16} aria-hidden />
          </button>
        </header>
        <div className={g.coachBody} aria-live="polite">
          <p key={step.id}>{step.body}</p>
        </div>
        <Controls keys={step.keys} touch={step.touch} coarse={coarse} />
        {step.where ? (
          <p className={g.where}>
            <MapPin size={13} aria-hidden />
            <span>{step.where}</span>
          </p>
        ) : null}
        <footer className={g.coachFoot}>
          <button type="button" className={g.step} onClick={() => onStep(index - 1)} disabled={index === 0} aria-label="Back">
            <ChevronLeft size={16} aria-hidden />
            <span>Back</span>
          </button>
          <button type="button" className={g.skip} onClick={() => onStep(null)}>
            Skip tour
          </button>
          <button type="button" className={`${g.step} ${g.next}`} onClick={() => onStep(last ? null : index + 1)}>
            <span>{last ? "Finish" : "Next"}</span>
            {last ? <Check size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
          </button>
        </footer>
      </section>
    </div>
  );
}

/** One-line tips, each shown once: the first plane, ring, fountain, stall, door and flight. */
function Tips({ hud, coarse, seen, live }: { hud: HudState; coarse: boolean; seen: readonly string[]; live: boolean }) {
  const [shown, setShown] = useState<Tip | null>(null);
  const next = live && !shown ? tipFor(hud, seen) : null;

  // The candidate has to hold for a moment (driving past a stall is not meeting it), then it counts as seen.
  useEffect(() => {
    if (!next) return;
    const timer = window.setTimeout(() => {
      setShown(next);
      setSetting("tipsSeen", [...seen, next.id]);
    }, TIP_DELAY);
    return () => window.clearTimeout(timer);
  }, [next, seen]);

  const current = shown !== null && tipApplies(shown.id, hud);
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(null), current ? TIP_SECONDS * 1000 : TIP_LINGER);
    return () => window.clearTimeout(timer);
  }, [shown, current]);

  const Icon = shown ? ICONS[shown.icon] : Lightbulb;
  // A month on the clock or a menu hides the tip; it is not shown again afterwards.
  const quiet = !live || hud.phase === "mission";
  return (
    <div className={`${g.tips} ${coarse ? g.tipsTouch : ""}`} role="status" aria-live="polite">
      {shown && !quiet ? (
        <p key={shown.id} className={g.tip} style={{ ["--tip-seconds" as string]: `${TIP_SECONDS}s` }}>
          <span className={g.tipIcon} aria-hidden>
            <Icon size={15} />
          </span>
          <span>
            <span className={g.srOnly}>Tip: </span>
            {coarse ? shown.touch : shown.keys}
          </span>
        </p>
      ) : null}
    </div>
  );
}

type Props = {
  hud: HudState;
  coarse: boolean;
  settings: Settings;
  /** The street HUD is on screen: no overlay, no pay slip, no boxing ring. */
  visible: boolean;
  /** The overlay that is open, so a step can tell the player opened the thing it describes. */
  modal: string | null;
  /** First session and the tour has not been offered yet. */
  offer: boolean;
  /** Index of the tour step that is showing, or null. */
  tour: number | null;
  /** Moves the tour; null (or past the last step) ends it and marks the guide done. */
  onTour: (step: number | null) => void;
};

/** The in-game guide over the street HUD: the first-run offer, the tour and the one-time tips. */
export function GameGuide({ hud, coarse, settings, visible, modal, offer, tour, onTour }: Props) {
  const skip = useCallback(() => onTour(null), [onTour]);
  const start = useCallback(() => onTour(0), [onTour]);
  if (tour !== null) return <Coach hud={hud} modal={modal} coarse={coarse} visible={visible} index={Math.max(0, Math.min(TOUR_STEPS.length - 1, tour))} onStep={onTour} />;
  return (
    <div className={g.layer} hidden={!visible}>
      {offer && visible ? <Welcome onTour={start} onSkip={skip} /> : null}
      <Tips hud={hud} coarse={coarse} seen={settings.tipsSeen} live={visible && !offer && settings.tips} />
    </div>
  );
}

type PanelProps = {
  coarse: boolean;
  tips: boolean;
  onTips: (on: boolean) => void;
  onReplay: () => void;
  onClose: () => void;
};

/** "How to play" in the pause menu: every feature with its key and its touch control. */
export function GuidePanel({ coarse, tips, onTips, onReplay, onClose }: PanelProps) {
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="How to play">
      <section className={`${styles.glass} ${g.panel}`}>
        <header className={g.panelHead}>
          <div>
            <p className={styles.mono}>Git GTA · field guide</p>
            <h2 className={styles.sheetTitle}>How to play</h2>
          </div>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onClose} autoFocus>
            Close
          </button>
        </header>
        <div className={g.panelBody} tabIndex={0} role="group" aria-label="Controls and features">
          {GUIDE_GROUPS.map((group) => {
            const Icon = ICONS[group.icon];
            return (
              <section key={group.id} className={g.group} aria-labelledby={`guide-${group.id}`}>
                <h3 id={`guide-${group.id}`}>
                  <Icon size={16} aria-hidden />
                  {group.title}
                </h3>
                <ul>
                  {group.entries.map((entry) => (
                    <li key={entry.title}>
                      <div>
                        <b>{entry.title}</b>
                        <span>{entry.text}</span>
                      </div>
                      <Controls keys={entry.keys} touch={entry.touch} coarse={coarse} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        <footer className={g.panelFoot}>
          <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={onReplay}>
            Replay the tour
          </button>
          <button type="button" className={`${systems.switch} ${g.tipSwitch}`} role="switch" aria-checked={tips} onClick={() => onTips(!tips)}>
            <span>
              Show tips
              <small>{tips ? "On: a one-line tip the first time you find something new." : "Off: no first-time tips."}</small>
            </span>
            <span className={systems.switchTrack} aria-hidden />
          </button>
        </footer>
      </section>
    </div>
  );
}
