"use client";

import { Check, Flame } from "lucide-react";
import { STREAK_CAP, challengeStates, type LoginStreak, type SaveState } from "@/game/economy";
import styles from "./game.module.css";
import { Coin } from "./hud";
import s from "./systems.module.css";

type ListProps = {
  save: SaveState;
  date: Date;
  /** Leave out for a read-only list (the pay slip). */
  onClaim?: (index: number) => void;
};

/** Today's three daily challenges with their progress. */
export function ChallengeList({ save, date, onClaim }: ListProps) {
  const challenges = challengeStates(save, date);
  return (
    <ul className={s.challenges}>
      {challenges.map((challenge, index) => (
        <li key={challenge.title} className={s.challenge} data-done={challenge.done}>
          <span className={s.challengeTitle}>{challenge.title}</span>
          {challenge.claimed ? (
            <span className={s.challengeReward}>
              <Check size={13} aria-hidden /> Claimed
            </span>
          ) : challenge.done && onClaim ? (
            <button type="button" className={`${styles.btn} ${styles.primary} ${s.claim}`} onClick={() => onClaim(index)} aria-label={`Claim ${challenge.coins} coins for: ${challenge.title}`}>
              Claim {challenge.coins}
            </button>
          ) : (
            <span className={s.challengeReward}>
              <Coin size={13} /> {challenge.coins} · {challenge.xp} XP
            </span>
          )}
          <span className={s.challengeBar} role="meter" aria-label={`${challenge.title}: ${challenge.progress} of ${challenge.goal}`} aria-valuemin={0} aria-valuemax={challenge.goal} aria-valuenow={challenge.progress}>
            <i style={{ width: `${(challenge.progress / challenge.goal) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The login streak on the pay slip: one pip per day up to the cap, what today paid, and a line naming
 * today's challenges. One element, so the slip's fixed rows only gain a single short one.
 */
export function StreakLine({ streak, challenges }: { streak: LoginStreak; challenges: string[] }) {
  const lit = Math.min(STREAK_CAP, streak.days);
  return (
    <div className={s.streak}>
      <p>
        <span>
          <Flame size={14} aria-hidden style={{ verticalAlign: "-2px" }} /> Day {streak.days} in a row
          <span className={s.streakDays} aria-hidden>
            {Array.from({ length: STREAK_CAP }, (_, i) => (
              <i key={i} data-on={i < lit} />
            ))}
          </span>
        </span>
        {streak.coins > 0 ? (
          <b>
            +<Coin size={15} /> {streak.coins}
          </b>
        ) : (
          <span className={styles.mono}>Bonus paid today</span>
        )}
      </p>
      {challenges.length ? <small className={styles.mono}>Today: {challenges.join(" · ")}</small> : null}
    </div>
  );
}

type Props = {
  save: SaveState;
  date: Date;
  onClaim: (index: number) => void;
  onClose: () => void;
};

/** The daily challenges sheet, opened from the pause menu. */
export function Challenges({ save, date, onClaim, onClose }: Props) {
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Daily challenges">
      <section className={`${styles.glass} ${styles.panel}`}>
        <p className={styles.mono}>Same three for everyone · new ones at midnight</p>
        <h2>Daily challenges</h2>
        <ChallengeList save={save} date={date} onClaim={onClaim} />
        <p className={styles.lede}>
          {save.streak.days > 1 ? `You have played ${save.streak.days} days in a row. ` : ""}Come back tomorrow for a bigger streak bonus, up to day {STREAK_CAP}.
        </p>
        <div className={styles.actions}>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onClose} autoFocus>
            Back
          </button>
        </div>
      </section>
    </div>
  );
}
