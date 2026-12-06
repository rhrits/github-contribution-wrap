"use client";

import { MoveHorizontal } from "lucide-react";
import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import styles from "./game.module.css";

export type DriveControls = {
  steer: (value: number) => void;
  pedal: (which: "gas" | "brake", down: boolean) => void;
  boost: () => void;
};

type Props = {
  controls: DriveControls;
  boost: number;
  boosting: boolean;
  /** Walking: the pedals read Walk and Back, and there is no boost. */
  onFoot: boolean;
};

const STICK_RANGE = 42;

/** Left thumb steers on a joystick, right thumb has gas, brake and boost. Multi-touch via pointer capture. */
export function TouchControls({ controls, boost, boosting, onFoot }: Props) {
  const knobRef = useRef<HTMLDivElement>(null);
  const stick = useRef<{ id: number; x: number } | null>(null);
  const [gas, setGas] = useState(false);
  const [brake, setBrake] = useState(false);
  const ready = boost >= 1 / 3 && !boosting;

  const setSteer = (value: number) => {
    controls.steer(value);
    if (knobRef.current) knobRef.current.style.transform = `translateX(${value * STICK_RANGE}px)`;
  };

  const stickDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const base = knobRef.current?.parentElement?.getBoundingClientRect();
    // Steering is relative to the pad's centre when the thumb lands on it, otherwise to where it landed.
    const onPad = base && event.clientX >= base.left && event.clientX <= base.right && event.clientY >= base.top && event.clientY <= base.bottom;
    const origin = onPad && base ? base.left + base.width / 2 : event.clientX;
    stick.current = { id: event.pointerId, x: origin };
    setSteer(Math.max(-1, Math.min(1, (event.clientX - origin) / STICK_RANGE)));
  };

  const stickMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = stick.current;
    if (!active || active.id !== event.pointerId) return;
    const raw = (event.clientX - active.x) / STICK_RANGE;
    const dead = Math.abs(raw) < 0.08 ? 0 : raw;
    setSteer(Math.max(-1, Math.min(1, dead)));
  };

  const stickUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (stick.current?.id !== event.pointerId) return;
    stick.current = null;
    setSteer(0);
  };

  const pedal = (which: "gas" | "brake", set: (down: boolean) => void) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      controls.pedal(which, true);
      set(true);
    },
    onPointerUp: () => {
      controls.pedal(which, false);
      set(false);
    },
    onPointerCancel: () => {
      controls.pedal(which, false);
      set(false);
    },
    onContextMenu: (event: ReactMouseEvent) => event.preventDefault(),
  });

  return (
    <>
      <div className={styles.stickZone} onPointerDown={stickDown} onPointerMove={stickMove} onPointerUp={stickUp} onPointerCancel={stickUp} aria-hidden>
        <div className={styles.stickBase}>
          <MoveHorizontal size={20} style={{ position: "absolute", opacity: 0.5 }} />
          <div ref={knobRef} className={styles.stickKnob} />
        </div>
      </div>
      <div className={styles.pedals}>
        <div className={styles.boostSlot} style={onFoot ? { visibility: "hidden" } : undefined}>
          <button
            tabIndex={onFoot ? -1 : 0}
            type="button"
            className={`${styles.flare} ${ready ? styles.flareReady : ""}`}
            style={{ ["--fill" as string]: String(boost) }}
            onPointerDown={(event) => {
              event.preventDefault();
              controls.boost();
            }}
            aria-label={ready ? "Boost" : "Boost charging"}
            aria-disabled={!ready}
          >
            <span>
              <b>Push</b>
              {boosting ? "Go!" : ready ? "Ready" : `${Math.round(boost * 100)}%`}
            </span>
          </button>
        </div>
        <button type="button" className={`${styles.pedal} ${styles.brake} ${brake ? styles.pedalDown : ""}`} aria-label={onFoot ? "Walk backwards" : "Brake and reverse"} {...pedal("brake", setBrake)}>
          {onFoot ? "Back" : "Brake"}
        </button>
        <button type="button" className={`${styles.pedal} ${styles.gas} ${gas ? styles.pedalDown : ""}`} aria-label={onFoot ? "Walk forwards" : "Accelerate"} {...pedal("gas", setGas)}>
          {onFoot ? "Walk" : "Gas"}
        </button>
      </div>
    </>
  );
}
