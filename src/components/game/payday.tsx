"use client";

import { CalendarDays, Sparkles } from "lucide-react";
import { useState } from "react";
import { MONTH_SHORT } from "@/lib/wrap/stats";
import { dailyChallenges, levelOf, type PayReport, type SaveState, type StreetEvent } from "@/game/economy";
import { StreakLine } from "./challenges";
import styles from "./game.module.css";
import { Coin } from "./hud";
import o from "./overlays.module.css";

type Props = {
  report: PayReport;
  save: SaveState;
  event: StreetEvent;
  login: string;
  onClose: () => void;
};

/** "2026-12-07" → "7 Dec", read as a plain calendar date (no time zone). */
function shortDay(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  const name = MONTH_SHORT[month - 1];
  return name && Number.isFinite(day) ? `${day} ${name}` : iso;
}

function localIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function commits(count: number) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "commit" : "commits"}`;
}

/** The pay slip shown when the game opens: real commits turned into coins, one line per day. */
export function Payday({ report, save, event, login, onClose }: Props) {
  const [todayIso] = useState(localIso);
  const [now] = useState(() => new Date());
  const level = levelOf(save.xp);
  const today = report.today;
  const todayLabel = today ? (today.date === todayIso ? "Today" : shortDay(today.date)) : "Today";
  const share = level.need > 0 ? Math.max(0, Math.min(1, level.into / level.need)) : 0;
  const quiet = event.id === "none";
  // Newest first: today's line is the one people look for.
  const days = [...report.days].reverse();

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Payday">
      <section className={o.slip}>
        <header className={o.slipHead}>
          <p className={styles.mono}>
            Pay slip · @{login}
            {report.first ? " · welcome bonus" : ""}
          </p>
          <h2>Payday</h2>
        </header>

        <div className={o.today}>
          <span className={styles.mono}>{todayLabel}</span>
          <strong>
            {today ? commits(today.count) : "No commits yet"}
            {today && today.count > 0 ? (
              <span>
                <Coin size={20} /> {today.coins.toLocaleString("en-US")} coins
              </span>
            ) : null}
          </strong>
        </div>

        {days.length ? (
          <div className={o.payBook}>
            <p className={`${styles.mono} ${o.slipNote}`}>{report.first ? "Your last week of commits, cashed in" : "Cashed in since your last visit"}</p>
            <ul className={o.payLines} tabIndex={days.length > 5 ? 0 : undefined}>
              {days.map((day) => (
                <li key={day.date}>
                  <span>{shortDay(day.date)}</span>
                  <span>{commits(day.count)}</span>
                  <b>+{day.coins.toLocaleString("en-US")}</b>
                </li>
              ))}
            </ul>
            <p className={o.payTotal}>
              <span className={styles.mono}>Total</span>
              <b>
                <Coin size={20} /> {report.coins.toLocaleString("en-US")}
              </b>
            </p>
          </div>
        ) : (
          <p className={`${o.payBook} ${o.kind}`}>No commits to cash in yet today. Street work pays too.</p>
        )}

        <div className={o.slipWallet}>
          <div>
            <span className={styles.mono}>Wallet</span>
            <b>
              <Coin size={18} /> {save.coins.toLocaleString("en-US")}
            </b>
          </div>
          <div>
            <span className={styles.mono}>
              Level {level.level} · {level.title}
            </span>
            <span className={o.slipXp} role="meter" aria-label="XP toward the next level" aria-valuemin={0} aria-valuemax={level.need} aria-valuenow={level.into}>
              <i style={{ width: `${share * 100}%` }} />
            </span>
            <small className={styles.mono}>
              {level.into}/{level.need} XP
            </small>
          </div>
        </div>

        <StreakLine streak={report.streak} challenges={dailyChallenges(now).map((challenge) => challenge.title)} />

        <p className={o.slipEvent} data-quiet={quiet}>
          {quiet ? <CalendarDays size={16} aria-hidden /> : <Sparkles size={16} aria-hidden />}
          <span>
            <b>{event.title}</b> {event.blurb}
          </span>
        </p>

        <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onClose} autoFocus>
          Collect
        </button>
      </section>
    </div>
  );
}
