"use client";

import { useEffect, useState } from "react";
import { levelOf, type SaveState } from "@/game/economy";
import {
  CARS,
  HAIR_COLORS,
  HAIR_STYLES,
  HATS,
  OUTFIT_COLORS,
  OUTFIT_SETS,
  PAINTS,
  SHOE_COLORS,
  SKINS,
  WARDROBE,
  carOwned,
  carSpec,
  garmentOf,
  setOwned,
  unownedWear,
  wearOwned,
  wearSlot,
  wearingSet,
  wornIn,
  type CarId,
  type CarSpec,
  type Character,
  type Loadout,
  type WearSlot,
} from "@/game/loadout";
import type { StallInfo } from "@/game/types";
import own from "./garage.module.css";
import styles from "./game.module.css";

type Props = {
  loadout: Loadout;
  /** True before the first drive: the button starts the run instead of closing the panel. */
  first: boolean;
  /** Wallet, XP and the cars and clothes bought so far. */
  save: SaveState;
  /** Called for every pick, owned or not, so the 3D scene can preview a locked car or garment. */
  onChange: (loadout: Loadout) => void;
  /** Buy the selected premium car. The `save` prop updates when it goes through. */
  onBuy: (carId: CarId) => void;
  /** Buy a garment, or a whole outfit set. */
  onBuyWear: (slot: WearSlot | "set", id: string) => void;
  /** Set when the panel was opened at a street boutique: only the wardrobe is shown. */
  boutique?: StallInfo | null;
  /** Tells the 3D scene what to frame: the car, or the character while the wardrobe is open. */
  onFocus?: (focus: "car" | "character") => void;
  onClose: () => void;
};

type Rack = "body" | WearSlot | "sets";

const RACKS: { id: Rack; label: string }[] = [
  { id: "body", label: "Body" },
  { id: "top", label: "Tops" },
  { id: "bottom", label: "Bottoms" },
  { id: "shoes", label: "Shoes" },
  { id: "eyewear", label: "Eyewear" },
  { id: "accessory", label: "Extras" },
  { id: "sets", label: "Outfits" },
];

/** The colour each slot can be dyed, if any. */
const DYES: Partial<Record<WearSlot, { label: string; field: "top" | "bottom" | "shoeColor" | "accent"; colors: string[] }>> = {
  top: { label: "Top colour", field: "top", colors: OUTFIT_COLORS },
  bottom: { label: "Bottom colour", field: "bottom", colors: OUTFIT_COLORS },
  shoes: { label: "Shoe colour", field: "shoeColor", colors: SHOE_COLORS },
  accessory: { label: "Accent colour: ties, scarves, bags, trim", field: "accent", colors: OUTFIT_COLORS },
};

/** Something on the rail with a price: one garment or a whole outfit. */
type Offer = { slot: WearSlot | "set"; id: string; label: string; price: number; level: number };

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

function Lock() {
  return (
    <svg className={own.lock} viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 5V3.6a3 3 0 0 1 6 0V5h.6a.9.9 0 0 1 .9.9v4.2a.9.9 0 0 1-.9.9H2.4a.9.9 0 0 1-.9-.9V5.9a.9.9 0 0 1 .9-.9Zm1.4 0h3.2V3.6a1.6 1.6 0 0 0-3.2 0Z" fill="currentColor" />
    </svg>
  );
}

/** A garment or an outfit on the rail: free, owned, for sale, or locked behind a level. */
function WearCard({ label, blurb, price, needLevel, owned, selected, level, note, onPick }: { label: string; blurb: string; price: number; needLevel: number; owned: boolean; selected: boolean; level: number; note?: string; onPick: () => void }) {
  const locked = !owned && level < needLevel;
  return (
    <button type="button" className={`${styles.car} ${own.card} ${own.wear}`} aria-pressed={selected} data-locked={!owned} onClick={onPick}>
      <span className={own.cardHead}>
        <b>{label}</b>
        {owned ? (
          price > 0 || note ? <span className={`${own.tag} ${own.tagOwned}`}>Owned</span> : null
        ) : price > 0 ? (
          <span className={own.tag}>
            <i className={own.coin} aria-hidden="true" />
            {price.toLocaleString("en-US")}
          </span>
        ) : (
          <span className={own.tag}>Set only</span>
        )}
      </span>
      <span className={own.wearBlurb}>{blurb}</span>
      {!owned && (locked || note) ? (
        <span className={own.need} data-met={!locked}>
          {locked ? <Lock /> : null}
          {locked ? `Needs level ${needLevel}` : note}
        </span>
      ) : null}
    </button>
  );
}

/**
 * Pick a car, its paint and the driver. The 3D scene behind the panel shows the choice live. Premium
 * cars and clothes can be tried before they are bought, but not taken out of the shop. Opened from a
 * street boutique, the panel is the wardrobe alone.
 */
export function Garage({ loadout, first, save, onChange, onBuy, onBuyWear, boutique = null, onFocus, onClose }: Props) {
  const [tab, setTab] = useState<"car" | "wardrobe">(boutique ? "wardrobe" : "car");
  const [rack, setRack] = useState<Rack>(boutique ? "top" : "body");
  const look = loadout.character;
  const setLook = (patch: Partial<Character>) => onChange({ ...loadout, character: { ...look, ...patch } });
  const level = levelOf(save.xp);
  const car = carSpec(loadout.car);
  const carIsOwned = carOwned(car.id, save.owned);
  const dressing = tab === "wardrobe";

  useEffect(() => {
    onFocus?.(dressing ? "character" : "car");
  }, [dressing, onFocus]);
  useEffect(() => () => onFocus?.("car"), [onFocus]);

  // What the buy button sells: the outfit or garment being looked at first, otherwise anything else tried on.
  const trying = unownedWear(look, save.owned);
  const tryingSet = OUTFIT_SETS.find((set) => wearingSet(look, set) && !setOwned(set, save.owned)) ?? null;
  const offerSlot = rack !== "body" && rack !== "sets" && trying.includes(rack) ? rack : (trying[0] ?? null);
  const offerGarment = offerSlot ? garmentOf(offerSlot, wornIn(look, offerSlot)) : null;
  // A garment that only comes in a set is sold as that set.
  const offerSet = tryingSet && (rack === "sets" || !offerGarment || offerGarment.setOnly) ? tryingSet : offerGarment?.setOnly ? (OUTFIT_SETS.find((set) => !setOwned(set, save.owned) && Object.values(set.look).includes(offerGarment.id)) ?? null) : null;
  const wearOffer: Offer | null = offerSet ? { slot: "set", ...offerSet } : offerSlot && offerGarment ? { slot: offerSlot, ...offerGarment } : null;
  const offer: Offer | null = dressing ? wearOffer : null;

  const buying = dressing ? offer : carIsOwned ? null : { label: car.name, price: car.price, level: car.level };
  const levelShort = buying ? level.level < buying.level : false;
  const coinsShort = buying ? Math.max(0, buying.price - save.coins) : 0;
  const leave = boutique ? "Back to the street" : first ? "Hit the road" : "Done";
  const dye = rack !== "body" && rack !== "sets" ? DYES[rack] : undefined;

  return (
    <div className={styles.dock} role="dialog" aria-modal="true" aria-label={boutique ? `${boutique.name}, boutique` : "Garage"}>
      <section className={`${styles.glass} ${styles.garage}`}>
        <header className={styles.garageHead}>
          <div>
            <p className={styles.mono}>{boutique ? "Boutique · try before you buy" : "The garage · saved on this device"}</p>
            <h2>{boutique ? boutique.name : dressing ? "Dress the part" : "Pick your ride"}</h2>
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
          {boutique ? null : (
            <div className={`${styles.tabs} ${own.tabs}`} role="tablist" aria-label="Garage sections">
              <button type="button" role="tab" aria-selected={tab === "car"} className={styles.tab} onClick={() => setTab("car")}>
                Car
              </button>
              <button type="button" role="tab" aria-selected={dressing} className={styles.tab} onClick={() => setTab("wardrobe")}>
                Wardrobe
              </button>
            </div>
          )}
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
              <div className={own.racks} role="tablist" aria-label="Wardrobe rails">
                {RACKS.map((entry) => {
                  const marked = entry.id === "sets" ? tryingSet !== null : entry.id !== "body" && trying.includes(entry.id);
                  return (
                    <button key={entry.id} type="button" role="tab" aria-selected={rack === entry.id} className={`${styles.option} ${own.rack}`} onClick={() => setRack(entry.id)}>
                      {entry.label}
                      {marked ? <i className={own.trying} role="img" aria-label="trying on, not bought" /> : null}
                    </button>
                  );
                })}
              </div>
              {rack === "body" ? (
                <>
                  <Swatches label="Skin" colors={SKINS} value={look.skin} onPick={(skin) => setLook({ skin })} />
                  <Options label="Hair" options={HAIR_STYLES} value={look.hairStyle} onPick={(hairStyle) => setLook({ hairStyle })} />
                  <Swatches label="Hair colour" colors={HAIR_COLORS} value={look.hairColor} onPick={(hairColor) => setLook({ hairColor })} />
                  <Options label="Hat" options={HATS} value={look.hat} onPick={(hat) => setLook({ hat })} />
                  {look.hat !== "none" ? <Swatches label="Hat colour" colors={OUTFIT_COLORS} value={look.hatColor} onPick={(hatColor) => setLook({ hatColor })} /> : null}
                </>
              ) : rack === "sets" ? (
                <div className={own.sets}>
                  {OUTFIT_SETS.map((set) => (
                    <WearCard
                      key={set.id}
                      label={set.label}
                      blurb={set.blurb}
                      price={set.price}
                      needLevel={set.level}
                      owned={setOwned(set, save.owned)}
                      selected={wearingSet(look, set)}
                      level={level.level}
                      note="Buy once, then mix every piece"
                      onPick={() => setLook(set.look)}
                    />
                  ))}
                </div>
              ) : (
                <>
                  <div className={own.wears}>
                    {WARDROBE[rack].map((garment) => (
                      <WearCard
                        key={garment.id}
                        label={garment.label}
                        blurb={garment.blurb}
                        price={garment.price}
                        needLevel={garment.level}
                        owned={wearOwned(rack, garment.id, save.owned)}
                        selected={wornIn(look, rack) === garment.id}
                        level={level.level}
                        note={garment.setOnly ? "Comes with the Rubber-duck onesie outfit" : undefined}
                        onPick={() => onChange({ ...loadout, character: wearSlot(look, rack, garment.id) })}
                      />
                    ))}
                  </div>
                  {dye ? <Swatches label={dye.label} colors={dye.colors} value={look[dye.field]} onPick={(hex) => setLook({ [dye.field]: hex })} /> : null}
                </>
              )}
            </>
          )}
        </div>
        <div className={own.foot}>
          {buying ? (
            <p className={own.note} role="status">
              {levelShort
                ? `${buying.label} unlocks at level ${buying.level}; you are level ${level.level}. Zap bugs and deliver pull requests to level up.`
                : coinsShort > 0
                  ? `You are ${coins(coinsShort)} short for the ${buying.label}. Every commit pays 10 coins.`
                  : dressing
                    ? `Buy the ${buying.label} to keep it on.`
                    : `Buy the ${buying.label} to drive it away.`}
              {dressing ? " Clothes you have not bought go back on the rail when you leave." : ""}
            </p>
          ) : !carIsOwned ? (
            <p className={own.note} role="status">
              The {car.name} is not yours yet. Buy it on the Car tab, or pick another ride.
            </p>
          ) : null}
          <div className={styles.actions}>
            {buying ? (
              <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={levelShort || coinsShort > 0} onClick={() => (offer ? onBuyWear(offer.slot, offer.id) : onBuy(car.id))}>
                {levelShort ? `Reach level ${buying.level}` : `Buy · ${coins(buying.price)}`}
              </button>
            ) : null}
            <button type="button" className={`${styles.btn} ${buying || !carIsOwned ? own.quiet : styles.primary}`} disabled={!carIsOwned} onClick={onClose} autoFocus={carIsOwned && !buying}>
              {leave}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
