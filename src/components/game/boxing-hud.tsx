"use client";

import { ChevronLeft, ChevronRight, Lock, Pause, Shield, Trophy } from "lucide-react";
import { useEffect, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { BOX_TIERS, ROUNDS, type BoxMove } from "@/game/boxing";
import type { BoxingHud as BoxingState, HudState } from "@/game/types";
import styles from "./game.module.css";
import { Coin } from "./hud";
import s from "./systems.module.css";

type Props = {
  boxing: BoxingState;
  coins: number;
  coarse: boolean;
  toast: HudState["toast"];
  /** Pays the fee and rings the bell at this rank. */
  onStart: (tier: number) => void;
  /** Steps out of the ring; during a bout this forfeits it. */
  onLeave: () => void;
  onAct: (move: BoxMove | "left" | "right") => void;
  /** True while the guard button is held. */
  onGuard: (down: boolean) => void;
  onPause: () => void;
};

function clamp01(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function Corner({ name, health, stamina, side }: { name: string; health: number; stamina: number; side: "left" | "right" }) {
  const hp = clamp01(health);
  return (
    <div className={s.corner} data-side={side}>
      <span className={s.cornerName}>{name}</span>
      <span className={s.hp} data-low={hp < 0.3} role="meter" aria-label={`${name} health`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hp * 100)}>
        <i style={{ width: `${hp * 100}%` }} />
      </span>
      <span className={s.stamina} role="meter" aria-label={`${name} stamina`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamp01(stamina) * 100)}>
        <i style={{ width: `${clamp01(stamina) * 100}%` }} />
      </span>
    </div>
  );
}

function headline(boxing: BoxingState) {
  if (boxing.result === "win") return boxing.knockout ? "Knockout! You win" : "You win on points";
  if (boxing.result === "loss") return boxing.knockout ? "Knocked out" : "Lost on points";
  return "A draw";
}

/** Everything on screen while the player is in a boxing ring: bars, the rank picker, the punch buttons. */
export function BoxingHud({ boxing, coins, coarse, toast, onStart, onLeave, onAct, onGuard, onPause }: Props) {
  const top = BOX_TIERS.length - 1;
  const open = Math.min(top, boxing.rank);
  const [picked, setPicked] = useState(Math.min(open, boxing.tier));
  const [guarding, setGuarding] = useState(false);
  const fighting = boxing.phase === "intro" || boxing.phase === "fight" || boxing.phase === "rest";
  const rival = BOX_TIERS[Math.min(top, fighting || boxing.phase === "over" ? boxing.tier : picked)];
  const choice = BOX_TIERS[Math.min(top, picked)];
  const seconds = Math.ceil(boxing.clock);

  // A held guard must not outlive its button: pausing or the final bell lets it go.
  useEffect(() => {
    if (!fighting) return;
    return () => {
      onGuard(false);
      setGuarding(false);
    };
  }, [fighting, onGuard]);

  // A mouse click leaves focus on the button, and Space (jab) would press it again.
  const releaseFocus = (click: ReactMouseEvent<HTMLDivElement>) => {
    if (click.detail > 0 && click.target instanceof Element) click.target.closest("button")?.blur();
  };

  /** Fires on touch-down for speed; a keyboard "click" (no pointer) still works. */
  const press = (move: BoxMove | "left" | "right") => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      onAct(move);
    },
    onClick: (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0) onAct(move);
    },
    onContextMenu: (event: ReactMouseEvent) => event.preventDefault(),
  });

  const guard = (down: boolean) => {
    onGuard(down);
    setGuarding(down);
  };

  return (
    <div className={styles.layer} onClickCapture={releaseFocus}>
      <div className={s.ringTop}>
        <Corner name="You" health={boxing.health} stamina={boxing.stamina} side="left" />
        <div className={s.bell} role="status" aria-label={fighting ? `Round ${boxing.round} of ${ROUNDS}, ${seconds} seconds` : "Boxing ring"}>
          <span className={styles.mono}>{boxing.phase === "rest" ? "Rest" : fighting ? `Round ${boxing.round}/${ROUNDS}` : "Ring"}</span>
          <strong>{boxing.phase === "fight" || boxing.phase === "rest" ? `0:${String(seconds).padStart(2, "0")}` : boxing.phase === "intro" ? "Ready" : `${boxing.wins}W`}</strong>
        </div>
        <Corner name={rival.name} health={boxing.rivalHealth} stamina={boxing.rivalStamina} side="right" />
      </div>

      <div className={s.ringTools}>
        {fighting ? (
          <button type="button" className={s.forfeit} onClick={onLeave} aria-label="Forfeit the bout and leave the ring">
            Forfeit
          </button>
        ) : null}
        <button type="button" className={styles.iconBtn} onClick={onPause} aria-label="Pause and menu">
          <Pause size={18} aria-hidden />
        </button>
      </div>

      {boxing.phase === "fight" && boxing.tell ? (
        <div className={s.tell} data-move={boxing.tell} role="status">
          {boxing.tell === "hook" ? "Hook!" : "Jab!"}
          <small>Dodge or guard</small>
        </div>
      ) : boxing.open ? (
        <div className={s.tell} data-open="true" role="status">
          Open!
          <small>Hit now</small>
        </div>
      ) : null}

      {fighting && boxing.note ? (
        <div key={boxing.note.id} className={s.callout} aria-live="polite">
          {boxing.note.text}
        </div>
      ) : null}

      {toast ? (
        <div key={`toast-${toast.id}`} className={styles.toast} aria-live="polite">
          <strong>{toast.title}</strong>
          <span className={`${styles.chip} ${styles.mono}`}>{toast.sub}</span>
        </div>
      ) : null}

      {fighting ? (
        <>
          <div className={s.ringPads}>
            <div className={s.padGroup}>
              <button type="button" className={s.punch} aria-label="Dodge left" {...press("left")}>
                <ChevronLeft size={22} aria-hidden />
                <small>{coarse ? "Dodge" : "A"}</small>
              </button>
              <button type="button" className={s.punch} aria-label="Dodge right" {...press("right")}>
                <ChevronRight size={22} aria-hidden />
                <small>{coarse ? "Dodge" : "D"}</small>
              </button>
            </div>
            <div className={s.padGroup}>
              <button
                type="button"
                className={s.punch}
                data-down={guarding}
                aria-label="Guard. Hold to block"
                aria-pressed={guarding}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  guard(true);
                }}
                onPointerUp={() => guard(false)}
                onPointerCancel={() => guard(false)}
                onContextMenu={(event) => event.preventDefault()}
              >
                <Shield size={20} aria-hidden />
                <small>{coarse ? "Guard" : "L"}</small>
              </button>
              <button type="button" className={`${s.punch} ${s.punchHook}`} aria-label="Hook: slow and heavy" {...press("hook")}>
                Hook
                <small>{coarse ? "Heavy" : "K"}</small>
              </button>
              <button type="button" className={`${s.punch} ${s.punchJab}`} aria-label="Jab: fast and light" {...press("jab")}>
                Jab
                <small>{coarse ? "Fast" : "J"}</small>
              </button>
            </div>
          </div>
          {coarse ? null : <p className={`${styles.mono} ${s.ringHint}`}>J or Space jab · K hook · hold L or S to guard · A / D dodge · Esc menu</p>}
        </>
      ) : (
        <section className={s.ringCard} aria-label={boxing.phase === "over" ? "Bout result" : "Pick a rank to fight"}>
          {boxing.phase === "over" ? (
            <>
              <p className={styles.mono}>
                {rival.name} · {boxing.wins} wins of {boxing.bouts} bouts
              </p>
              <h2>{headline(boxing)}</h2>
              {boxing.result === "win" ? (
                <p className={s.prize}>
                  <Trophy size={16} aria-hidden /> Prize: <Coin size={16} /> {boxing.prize.toLocaleString("en-US")} coins
                </p>
              ) : boxing.result === "draw" ? (
                <p>Level on the cards. Your entry fee is back in your wallet.</p>
              ) : (
                <p>Read the wind-up: guard the jabs, dodge the hooks, then hit back while they are open.</p>
              )}
            </>
          ) : (
            <>
              <p className={styles.mono}>
                Boxing ring · {boxing.wins} wins of {boxing.bouts} bouts
              </p>
              <h2>Pick your rival</h2>
              <p>Three rounds or a knockout. Jab fast, hook hard, guard, and dodge to open them up for a counter.</p>
            </>
          )}
          <ul className={s.ranks}>
            {BOX_TIERS.map((tier, index) => {
              const locked = index > open;
              return (
                <li key={tier.name}>
                  <button type="button" className={s.rank} aria-pressed={index === picked} disabled={locked} onClick={() => setPicked(index)} aria-label={`${tier.name}. Entry ${tier.fee} coins, prize ${tier.prize} coins${locked ? `. Locked: beat the ${BOX_TIERS[index - 1].name} first` : ""}`}>
                    <b>{tier.name}</b>
                    <span className={s.rankMeta}>
                      {locked ? (
                        <>
                          <Lock size={11} aria-hidden /> Locked
                        </>
                      ) : (
                        <>
                          Fee {tier.fee} · Prize <Coin size={12} /> {tier.prize}
                          {index === boxing.rank ? " ×2" : ""}
                        </>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className={s.ringActions}>
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => onStart(picked)} disabled={coins < choice.fee} autoFocus>
              {coins < choice.fee ? `Need ${choice.fee} coins` : boxing.phase === "over" && picked === boxing.tier ? `Rematch · ${choice.fee}` : `Fight · ${choice.fee} coins`}
            </button>
            <button type="button" className={s.leave} onClick={onLeave}>
              Leave ring
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
