"use client";

import { MoveHorizontal, Plane, Zap } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { AirState } from "@/game/types";
import styles from "./game.module.css";

export type DriveControls = {
  steer: (value: number) => void;
  pedal: (which: "gas" | "brake", down: boolean) => void;
  boost: () => void;
  /** Zapper trigger (on foot): true while the button is held. */
  fire: (down: boolean) => void;
  /** The flight button: jump out of the plane, or open the parachute. */
  air: () => void;
};

/** What the two pedals do in each air state: [gas, brake], each a label and a spoken hint. */
const AIR_PEDALS: Record<Exclude<AirState, "none">, [gas: [string, string], brake: [string, string]]> = {
  taxi: [
    ["Go", "Throttle up and take off"],
    ["Brake", "Brake"],
  ],
  plane: [
    ["Climb", "Speed up and climb"],
    ["Dive", "Slow down and descend"],
  ],
  fall: [
    ["Track", "Track forward"],
    ["Slow", "Slow down"],
  ],
  chute: [
    ["Dive", "Dive faster"],
    ["Flare", "Flare for a soft landing"],
  ],
};

type Props = {
  controls: DriveControls;
  boost: number;
  boosting: boolean;
  /** 0..1 zapper charge; a shot needs 0.2. */
  charge: number;
  /** Walking: the pedals read Walk and Back, and the boost slot is the zapper trigger. */
  onFoot: boolean;
  /** In the plane or under a parachute the pedals climb and dive, and the boost slot is the jump button. */
  air: AirState;
};

const STICK_RANGE = 42;
const SHOT = 0.2;

/** Left thumb steers on a joystick, right thumb has gas, brake and boost (or the zapper). Multi-touch via pointer capture. */
export function TouchControls({ controls, boost, boosting, charge, onFoot, air }: Props) {
  const knobRef = useRef<HTMLDivElement>(null);
  const stick = useRef<{ id: number; x: number } | null>(null);
  const [gas, setGas] = useState(false);
  const [brake, setBrake] = useState(false);
  const [firing, setFiring] = useState(false);
  const ready = boost >= 1 / 3 && !boosting;
  const armed = charge >= SHOT;
  const pedals = air === "none" ? null : AIR_PEDALS[air];

  // A held trigger must not outlive the button: getting in the car or opening a menu releases it.
  useEffect(() => {
    if (!onFoot) return;
    return () => {
      controls.fire(false);
      setFiring(false);
    };
  }, [onFoot, controls]);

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

  const hold = (press: (down: boolean) => void) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      press(true);
    },
    onPointerUp: () => press(false),
    onPointerCancel: () => press(false),
    onContextMenu: (event: ReactMouseEvent) => event.preventDefault(),
  });

  const pedal = (which: "gas" | "brake", set: (down: boolean) => void) =>
    hold((down) => {
      controls.pedal(which, down);
      set(down);
    });

  const trigger = hold((down) => {
    controls.fire(down);
    setFiring(down);
  });

  return (
    <>
      <div className={styles.stickZone} onPointerDown={stickDown} onPointerMove={stickMove} onPointerUp={stickUp} onPointerCancel={stickUp} aria-hidden>
        <div className={styles.stickBase} data-guide="stick">
          <MoveHorizontal size={20} style={{ position: "absolute", opacity: 0.5 }} />
          <div ref={knobRef} className={styles.stickKnob} />
        </div>
      </div>
      <div className={styles.pedals} data-guide="pedals">
        <div className={styles.boostSlot} data-guide="boost">
          {air !== "none" ? (
            air === "plane" || air === "fall" ? (
              <button
                type="button"
                className={`${styles.flare} ${styles.flareReady}`}
                style={{ ["--fill" as string]: "1" }}
                onPointerDown={(event) => {
                  event.preventDefault();
                  controls.air();
                }}
                aria-label={air === "plane" ? "Jump out of the plane" : "Open the parachute"}
              >
                <span>
                  <Plane size={18} aria-hidden />
                  <b>{air === "plane" ? "Jump" : "Chute"}</b>
                </span>
              </button>
            ) : null
          ) : onFoot ? (
            <button
              type="button"
              className={`${styles.flare} ${styles.zap} ${armed ? styles.zapReady : ""} ${firing ? styles.pedalDown : ""}`}
              style={{ ["--fill" as string]: String(Math.max(0, Math.min(1, charge))) }}
              aria-label={armed ? "Fire the zapper. Hold to keep firing" : "Zapper recharging"}
              {...trigger}
            >
              <span>
                <Zap size={18} aria-hidden />
                <b>Zap</b>
              </span>
            </button>
          ) : (
            <button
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
          )}
        </div>
        <button type="button" className={`${styles.pedal} ${styles.brake} ${brake ? styles.pedalDown : ""}`} aria-label={pedals ? pedals[1][1] : onFoot ? "Walk backwards" : "Brake and reverse"} {...pedal("brake", setBrake)}>
          {pedals ? pedals[1][0] : onFoot ? "Back" : "Brake"}
        </button>
        <button type="button" className={`${styles.pedal} ${styles.gas} ${gas ? styles.pedalDown : ""}`} aria-label={pedals ? pedals[0][1] : onFoot ? "Walk forwards" : "Accelerate"} {...pedal("gas", setGas)}>
          {pedals ? pedals[0][0] : onFoot ? "Walk" : "Gas"}
        </button>
      </div>
    </>
  );
}
