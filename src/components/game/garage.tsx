"use client";

import { useState } from "react";
import { CARS, HAIR_COLORS, HAIR_STYLES, HATS, OUTFIT_COLORS, PAINTS, SKINS, type Character, type Loadout } from "@/game/loadout";
import styles from "./game.module.css";

type Props = {
  loadout: Loadout;
  /** True before the first drive: the button starts the run instead of closing the panel. */
  first: boolean;
  onChange: (loadout: Loadout) => void;
  onClose: () => void;
};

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

/** Pick a car, its paint and the driver. The 3D scene behind the panel shows the choice live. */
export function Garage({ loadout, first, onChange, onClose }: Props) {
  const [tab, setTab] = useState<"car" | "driver">("car");
  const look = loadout.character;
  const setLook = (patch: Partial<Character>) => onChange({ ...loadout, character: { ...look, ...patch } });

  return (
    <div className={styles.dock} role="dialog" aria-modal="true" aria-label="Garage">
      <section className={`${styles.glass} ${styles.garage}`}>
        <header className={styles.garageHead}>
          <div>
            <p className={styles.mono}>The garage · saved on this device</p>
            <h2>Pick your ride</h2>
          </div>
          <div className={styles.tabs} role="tablist" aria-label="Garage sections">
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
                {CARS.map((car) => (
                  <button key={car.id} type="button" className={styles.car} aria-pressed={loadout.car === car.id} onClick={() => onChange({ ...loadout, car: car.id })}>
                    <b>{car.name}</b>
                    <span>{car.blurb}</span>
                    <span className={styles.barRow}>
                      <Bars label="Speed" value={car.stats.speed} />
                      <Bars label="Accel" value={car.stats.accel} />
                      <Bars label="Grip" value={car.stats.grip} />
                    </span>
                  </button>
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
        <div className={styles.actions}>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onClose} autoFocus>
            {first ? "Hit the road" : "Done"}
          </button>
        </div>
      </section>
    </div>
  );
}
