"use client";

import { Check, GitPullRequest, Heart, Lock, MapPin, Tag, Timer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dailyDeal, ITEMS, levelOf, priceOf, type Item, type SaveState } from "@/game/economy";
import type { StallInfo, StallKind } from "@/game/types";
import styles from "./game.module.css";
import { Coin } from "./hud";
import o from "./overlays.module.css";

type Props = {
  stall: StallInfo;
  save: SaveState;
  /** 0..1 */
  health: number;
  date: Date;
  onBuy: (item: Item) => void;
  onTakeJob: () => void;
  hasJob: boolean;
  onClose: () => void;
  /** Coins a delivery pays, lowest and highest. Shown on the pull-request desk. */
  rewardRange?: [number, number];
};

const KIND_LABEL: Record<StallKind, string> = { chai: "Chai stall", snacks: "Snack stall", gear: "Gear shop", jobs: "Pull-request desk", boutique: "Boutique" };
const KIND_LINE: Record<StallKind, string> = {
  chai: "Hot cups for tired engineers. Food works the moment you buy it.",
  snacks: "Fried, filling and fast. Food works the moment you buy it.",
  gear: "Upgrades you keep for good, on every run.",
  jobs: "Somebody has to carry the pull requests.",
  boutique: "Shirts, shoes and whole outfits. Try anything on before you pay.",
};

function effectLabel(item: Item): string {
  switch (item.effect.type) {
    case "heal":
      return `+${Math.round(item.effect.amount * 100)} health`;
    case "boost":
      return "Full boost";
    case "buff":
      return `${item.effect.seconds} s ${item.effect.buff === "espresso" ? "speed" : "double XP"}`;
    default:
      return "";
  }
}

function Goods({ items, save, date, onBuy }: { items: Item[]; save: SaveState; date: Date; onBuy: (item: Item) => void }) {
  const level = levelOf(save.xp).level;
  const deal = dailyDeal(date);
  return (
    <ul className={o.goods}>
      {items.map((item) => {
        const price = priceOf(item, date);
        const owned = item.kind !== "food" && save.owned.includes(item.id);
        const locked = !owned && level < item.level;
        const short = !owned && !locked && save.coins < price ? price - save.coins : 0;
        const effect = effectLabel(item);
        const isDeal = deal.itemId === item.id && price < item.price;
        return (
          <li key={item.id} className={o.good} data-owned={owned} data-locked={locked}>
            <div className={o.goodText}>
              <b>{item.name}</b>
              <span className={o.goodTags}>
                {isDeal ? (
                  <em className={o.dealTag}>
                    <Tag size={10} aria-hidden /> Deal of the day
                  </em>
                ) : price < item.price ? (
                  <em className={o.dealTag}>Half price today</em>
                ) : null}
                {effect ? <em>{effect}</em> : null}
                {item.level > 1 ? <em data-locked={locked}>Level {item.level}</em> : null}
              </span>
              <span className={o.goodBlurb}>{item.blurb}</span>
            </div>
            <div className={o.goodBuy}>
              {owned ? null : (
                <span className={o.price} aria-label={price < item.price ? `${price} coins, was ${item.price}` : `${price} coins`}>
                  {price < item.price ? <s>{item.price}</s> : null}
                  <Coin size={15} />
                  <b>{price}</b>
                </span>
              )}
              {owned ? (
                <span className={o.ownedTag}>
                  <Check size={14} aria-hidden /> Owned
                </span>
              ) : (
                <button type="button" className={o.buy} disabled={locked || short > 0} onClick={() => onBuy(item)}>
                  {locked ? (
                    <>
                      <Lock size={13} aria-hidden /> Level {item.level}
                    </>
                  ) : short > 0 ? (
                    `${short} short`
                  ) : (
                    "Buy"
                  )}
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function JobDesk({ save, hasJob, range, onTakeJob }: { save: SaveState; hasJob: boolean; range: [number, number]; onTakeJob: () => void }) {
  return (
    <div className={o.jobDesk}>
      <ol className={o.slips}>
        <li>
          <GitPullRequest size={16} aria-hidden />
          <span>Take a pull request from the board. It names a real repository somewhere on the islands.</span>
        </li>
        <li>
          <MapPin size={16} aria-hidden />
          <span>Carry it to that building. The mission chip and the radar point the way.</span>
        </li>
        <li>
          <Timer size={16} aria-hidden />
          <span>Beat the clock to get it merged. Late pull requests go stale and pay nothing.</span>
        </li>
      </ol>
      <p className={o.reward}>
        <Coin size={18} />
        <b>
          {range[0]}–{range[1]}
        </b>
        <span>coins a delivery, plus XP. Longer trips pay more.</span>
      </p>
      <p className={styles.mono}>
        {save.stats.jobs === 0 ? "No deliveries yet" : `${save.stats.jobs.toLocaleString("en-US")} ${save.stats.jobs === 1 ? "delivery" : "deliveries"} merged so far`}
      </p>
      <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={hasJob} onClick={onTakeJob}>
        {hasJob ? "Finish your current job first" : "Take a job"}
      </button>
    </div>
  );
}

/** A street stall's counter: food, gear, or the pull-request desk. */
export function Shop({ stall, save, health, date, onBuy, onTakeJob, hasJob, onClose, rewardRange = [40, 120] }: Props) {
  const [bought, setBought] = useState<{ id: number; name: string } | null>(null);
  const level = levelOf(save.xp);
  const items = stall.kind === "jobs" ? [] : ITEMS.filter((item) => item.stall === stall.kind);
  const percent = Math.round(Math.max(0, Math.min(1, Number.isFinite(health) ? health : 0)) * 100);
  const food = stall.kind === "chai" || stall.kind === "snacks";
  const closeRef = useRef<HTMLButtonElement>(null);

  // On a short landscape phone the sheet scrolls; focus must not jump it to the bottom.
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  const buy = (item: Item) => {
    setBought((last) => ({ id: (last?.id ?? 0) + 1, name: item.name }));
    onBuy(item);
  };

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={`${stall.name}, ${KIND_LABEL[stall.kind]}`}>
      <section className={o.counter} data-kind={stall.kind}>
        <div className={o.awning} aria-hidden />
        <header className={o.counterHead}>
          <div className={o.counterTitle}>
            <p className={styles.mono}>{KIND_LABEL[stall.kind]}</p>
            <h2>{stall.name}</h2>
          </div>
          <div className={o.purse} role="status" aria-label={`${save.coins} coins, level ${level.level} ${level.title}`}>
            <span>
              <Coin size={18} />
              <b>{save.coins.toLocaleString("en-US")}</b>
            </span>
            <small className={styles.mono}>
              Lv {level.level} · {level.title}
            </small>
          </div>
          <button ref={closeRef} type="button" className={o.counterClose} onClick={onClose} aria-label="Close the stall">
            <X size={18} aria-hidden />
          </button>
        </header>
        <p className={o.counterLine}>{KIND_LINE[stall.kind]}</p>
        {food ? (
          <div className={o.healthLine}>
            <Heart size={14} aria-hidden />
            <span className={o.healthTrack}>
              <i style={{ width: `${percent}%` }} />
            </span>
            <span className={styles.mono}>{percent >= 100 ? "Full health" : `Health ${percent}`}</span>
          </div>
        ) : null}
        {stall.kind === "jobs" ? <JobDesk save={save} hasJob={hasJob} range={rewardRange} onTakeJob={onTakeJob} /> : <Goods items={items} save={save} date={date} onBuy={buy} />}
        <footer className={o.counterFoot}>
          <p key={bought?.id ?? 0} className={`${styles.mono} ${bought ? o.receipt : ""}`} aria-live="polite">
            {bought ? `Sold · ${bought.name}` : ""}
          </p>
          <button type="button" className={`${styles.btn} ${o.inkBtn}`} onClick={onClose}>
            Back to the street
          </button>
        </footer>
      </section>
    </div>
  );
}
