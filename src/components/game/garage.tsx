"use client";

import { useState } from "react";
import { levelOf, type SaveState } from "@/game/economy";
import { CARS, HAIR_COLORS, HAIR_STYLES, HATS, OUTFIT_COLORS, PAINTS, SKINS, carOwned, carSpec, type CarId, type CarSpec, type Character, type Loadout } from "@/game/loadout";
import own from "./garage.module.css";
import styles from "./game.module.css";

type Props = {
  loadout: Loadout;
  /** True before the first drive: the button starts the run instead of closing the panel. */
  first: boolean;
  /** Wallet, XP and the cars bought so far. */
  save: SaveState;
  /** Called for every pick, owned or not, so the 3D scene can preview a locked car. */
  onChange: (loadout: Loadout) => void;
  /** Buy the selected premium car. The `save` prop updates when it goes through. */
  onBuy: (carId: CarId) => void;
  onClose: () => void;
};

const coins = (amount: number) => `${amount.toLocaleString("en-US")} ${amount === 1 ? "coin" : "coins"}`;

const COLOR_NAMES: Record<string, string> = {
  "#ff5b23": "Ember orange",
  "#ffd23f": "Sun yellow",
  "#2f9e6b": "Fern green",
  "#3b7de0": "Ink blue",
  "#b06ad8": "Violet",
  "#ff6fb5": "Riso pink",
  "#f3ecdd": "Paper white",
  "#262633": "Soot black",
  "#6b7388": "Slate",
  "#f6d7bd": "Skin tone 1",
  "#e9c7a5": "Skin tone 2",
  "#c99670": "Skin tone 3",
  "#a06a44": "Skin tone 4",
  "#6f4428": "Skin tone 5",
  "#4a2c1a": "Skin tone 6",
  "#1c1a22": "Black",
  "#4b3020": "Dark brown",
  "#8a5a2b": "Chestnut",
  "#d9b25f": "Blond",
  "#b8432f": "Auburn",
  "#e9e4da": "Silver",
};

function Swatches({ label, colors, value, onPick }: { label: string; colors: string[]; value: string; onPick: (hex: string) => void }) {
  return (
    <fieldset className={styles.field}>
      <legend className={styles.mono}>{label}</legend>
      <div className={styles.swatches}>
        {colors.map((hex) => (
          <button
            key={hex}
            type="button"
            className={styles.swatch}
            style={{ background: hex }}
            aria-label={COLOR_NAMES[hex] ?? hex}
            aria-pressed={value.toLowerCase() === hex.toLowerCase()}
            onClick={() => onPick(hex)}
          />
        ))}
      </div>
    </fieldset>
  );
}

function Options<T extends string>({ label, options, value, onPick }: { label: string; options: { id: T; label: string }[]; value: T; onPick: (id: T) => void }) {
  return (
    <fieldset className={styles.field}>
      <legend className={styles.mono}>{label}</legend>
      <div className={styles.options}>
        {options.map((option) => (
          <button key={option.id} type="button" className={styles.option} aria-pressed={value === option.id} onClick={() => onPick(option.id)}>
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Bars({ label, value }: { label: string; value: number }) {
  return (
    <span className={styles.bars} aria-label={`${label} ${value} of 5`}>
      <em>{label}</em>
      {[1, 2, 3, 4, 5].map((n) => (
        <i key={n} data-on={n <= value} />
      ))}
    </span>
  );
}

function CarCard({ car, selected, owned, level, onPick }: { car: CarSpec; selected: boolean; owned: boolean; level: number; onPick: () => void }) {
  const premium = car.price > 0;
  return (
    <button type="button" className={`${styles.car} ${own.card}`} aria-pressed={selected} data-locked={!owned} onClick={onPick}>
      <span className={own.cardHead}>
        <b>{car.name}</b>
        {premium ? (
          owned ? (
            <span className={`${own.tag} ${own.tagOwned}`}>Owned</span>
          ) : (
            <span className={own.tag}>
              <i className={own.coin} aria-hidden="true" />
              {car.price.toLocaleString("en-US")}
            </span>
          )
        ) : null}
      </span>
      <span>{car.blurb}</span>
      <span className={styles.barRow}>
        <Bars label="Speed" value={car.stats.speed} />
        <Bars label="Accel" value={car.stats.accel} />
        <Bars label="Grip" value={car.stats.grip} />
      </span>
      {premium && !owned ? (
        <span className={own.need} data-met={level >= car.level}>
          <svg className={own.lock} viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 5V3.6a3 3 0 0 1 6 0V5h.6a.9.9 0 0 1 .9.9v4.2a.9.9 0 0 1-.9.9H2.4a.9.9 0 0 1-.9-.9V5.9a.9.9 0 0 1 .9-.9Zm1.4 0h3.2V3.6a1.6 1.6 0 0 0-3.2 0Z" fill="currentColor" />
          </svg>
          {level >= car.level ? `Level ${car.level} reached · ${coins(car.price)}` : `Needs level ${car.level} · ${coins(car.price)}`}
        </span>
      ) : null}
    </button>
  );
}

/**
 * Pick a car, its paint and the driver. The 3D scene behind the panel shows the choice live. Premium
 * cars can be looked at before they are bought, but not driven away.
 */
export function Garage({ loadout, first, save, onChange, onBuy, onClose }: Props) {
  const [tab, setTab] = useState<"car" | "driver">("car");
  const look = loadout.character;
  const setLook = (patch: Partial<Character>) => onChange({ ...loadout, character: { ...look, ...patch } });
  const level = levelOf(save.xp);
  const car = carSpec(loadout.car);
  const owned = carOwned(car.id, save.owned);
  const levelShort = level.level < car.level;
  const coinsShort = Math.max(0, car.price - save.coins);
  const leave = first ? "Hit the road" : "Done";

  return (
    <div className={styles.dock} role="dialog" aria-modal="true" aria-label="Garage">
      <section className={`${styles.glass} ${styles.garage}`}>
        <header className={styles.garageHead}>
          <div>
            <p className={styles.mono}>The garage · saved on this device</p>
            <h2>Pick your ride</h2>
          </div>
          <p className={own.wallet} aria-label={`Wallet: ${coins(save.coins)}. Level ${level.level}, ${level.title}.`}>
            <span className={own.walletCoins}>
              <i className={own.coin} aria-hidden="true" />
              {save.coins.toLocaleString("en-US")}
            </span>
            <span className={own.walletLevel}>
              Lv {level.level} · {level.title}
            </span>
          </p>
          <div className={`${styles.tabs} ${own.tabs}`} role="tablist" aria-label="Garage sections">
            <button type="button" role="tab" aria-selected={tab === "car"} className={styles.tab} onClick={() => setTab("car")}>
              Car
            </button>
            <button type="button" role="tab" aria-selected={tab === "driver"} className={styles.tab} onClick={() => setTab("driver")}>
              Driver
            </button>
          </div>
        </header>
        <div className={styles.garageBody}>
          {tab === "car" ? (
            <>
              <div className={styles.cars}>
                {CARS.map((spec) => (
                  <CarCard
                    key={spec.id}
                    car={spec}
                    selected={loadout.car === spec.id}
                    owned={carOwned(spec.id, save.owned)}
                    level={level.level}
                    onPick={() => onChange({ ...loadout, car: spec.id })}
                  />
                ))}
              </div>
              <Swatches label="Paint" colors={PAINTS} value={loadout.paint} onPick={(paint) => onChange({ ...loadout, paint })} />
            </>
          ) : (
            <>
              <Swatches label="Skin" colors={SKINS} value={look.skin} onPick={(skin) => setLook({ skin })} />
              <Options label="Hair" options={HAIR_STYLES} value={look.hairStyle} onPick={(hairStyle) => setLook({ hairStyle })} />
              <Swatches label="Hair colour" colors={HAIR_COLORS} value={look.hairColor} onPick={(hairColor) => setLook({ hairColor })} />
              <Swatches label="Top" colors={OUTFIT_COLORS} value={look.top} onPick={(top) => setLook({ top })} />
              <Swatches label="Trousers" colors={OUTFIT_COLORS} value={look.bottom} onPick={(bottom) => setLook({ bottom })} />
              <Options label="Hat" options={HATS} value={look.hat} onPick={(hat) => setLook({ hat })} />
              {look.hat !== "none" ? <Swatches label="Hat colour" colors={OUTFIT_COLORS} value={look.hatColor} onPick={(hatColor) => setLook({ hatColor })} /> : null}
            </>
          )}
        </div>
        <div className={own.foot}>
          {owned ? null : (
            <p className={own.note} role="status">
              {levelShort
                ? `Unlocks at level ${car.level}; you are level ${level.level}. Zap bugs and deliver pull requests to level up.`
                : coinsShort > 0
                  ? `You are ${coins(coinsShort)} short. Every commit pays 10 coins.`
                  : `Buy the ${car.name} to drive it away.`}
            </p>
          )}
          <div className={styles.actions}>
            {owned ? null : (
              <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={levelShort || coinsShort > 0} onClick={() => onBuy(car.id)}>
                {levelShort ? `Reach level ${car.level}` : `Buy · ${coins(car.price)}`}
              </button>
            )}
            <button type="button" className={`${styles.btn} ${owned ? styles.primary : own.quiet}`} disabled={!owned} onClick={onClose} autoFocus={owned}>
              {leave}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
