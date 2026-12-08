"use client";

import {
  Brain,
  Bug,
  CalendarDays,
  Camera,
  Coffee,
  Coins,
  DoorOpen,
  Dumbbell,
  ExternalLink,
  Footprints,
  GitPullRequest,
  Heart,
  Map as MapIcon,
  Megaphone,
  Newspaper,
  Package,
  Pause,
  Plane,
  Play,
  Shirt,
  Sparkles,
  Star,
  Utensils,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { Palette } from "@/engine/palettes";
import { MONTH_SHORT } from "@/lib/wrap/stats";
import { formatCount, urlOf } from "@/game/city-data";
import type { BuffId, LevelInfo, StreetEvent } from "@/game/economy";
import { PITCH, ROAD } from "@/game/layout";
import type { BuildingInfo, DayTime, HudState, StallKind, WeatherMode } from "@/game/types";
import { islandRect, regionRect, type WorldMap } from "@/game/world-map";
import styles from "./game.module.css";
import { drawPlaneMark } from "./map-glyphs";
import systems from "./systems.module.css";
import { TouchControls, type DriveControls } from "./touch-controls";
import { WeatherSwitch } from "./weather-switch";

type Props = {
  hud: HudState;
  world: WorldMap;
  palette: Palette;
  coarse: boolean;
  muted: boolean;
  controls: DriveControls;
  onPause: () => void;
  onMute: () => void;
  onSkip: () => void;
  onDismissCard: () => void;
  onEnter: () => void;
  onFoot: () => void;
  onMap: () => void;
  /** Zapper (on foot). */
  onFire: () => void;
  onTaunt: () => void;
  onPhoto: () => void;
  /** Opens the stall in `hud.stall`. */
  onShop: () => void;
  /** Steps into the boxing ring beside the player (`hud.ring`). */
  onBox: () => void;
  /** Tosses a coin into the fountain beside the player (`hud.fountain`). */
  onToss: () => void;
  onWeather: (mode: WeatherMode) => void;
  onDayTime: (time: DayTime) => void;
  /** Today's street event. */
  event: StreetEvent;
};

const STALL_ACTION: Record<StallKind, { label: string; icon: LucideIcon }> = {
  chai: { label: "Buy chai", icon: Coffee },
  snacks: { label: "Buy snacks", icon: Utensils },
  gear: { label: "Gear shop", icon: Wrench },
  jobs: { label: "PR desk", icon: GitPullRequest },
  boutique: { label: "Wardrobe", icon: Shirt },
};

const BUFF: Record<BuffId, { label: string; icon: LucideIcon }> = {
  espresso: { label: "Espresso rush", icon: Coffee },
  focus: { label: "Focus", icon: Brain },
};

const HEAT_STEPS = [1, 2, 3];
const SHOT = 0.2;

function clamp01(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function clock(seconds: number) {
  const whole = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function metres(distance: number) {
  const whole = Math.max(0, Math.round(distance));
  return whole >= 1000 ? `${(whole / 1000).toFixed(1)} km` : `${whole} m`;
}

/** The game's coin: a struck brass disc. */
export function Coin({ size = 16 }: { size?: number }) {
  return (
    <svg className={styles.coin} viewBox="0 0 20 20" width={size} height={size} aria-hidden>
      <circle cx="10" cy="10" r="8.6" fill="#ffc93f" stroke="#1f1a2e" strokeWidth="1.6" />
      <circle cx="10" cy="10" r="5.2" fill="none" stroke="#a8650a" strokeWidth="1.1" />
      <path d="M10 7.4v5.2" stroke="#a8650a" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Coins and level on one paper plate. The coin count bumps and shows what changed. */
function Wallet({ coins, level }: { coins: number; level: LevelInfo }) {
  const [seen, setSeen] = useState(coins);
  const [delta, setDelta] = useState<{ id: number; amount: number } | null>(null);
  if (coins !== seen) {
    setSeen(coins);
    setDelta({ id: (delta?.id ?? 0) + 1, amount: coins - seen });
  }
  const share = level.need > 0 ? clamp01(level.into / level.need) : 0;
  return (
    <div className={styles.wallet} data-guide="wallet" role="status" aria-label={`${coins} coins. Level ${level.level}, ${level.title}, ${level.into} of ${level.need} XP`}>
      <span className={styles.coins}>
        <Coin size={18} />
        <b key={`coins-${delta?.id ?? 0}`} className={delta ? styles.coinBump : undefined}>
          {coins.toLocaleString("en-US")}
        </b>
        {delta ? (
          <i key={`delta-${delta.id}`} className={styles.coinDelta} data-loss={delta.amount < 0} aria-hidden>
            {delta.amount > 0 ? "+" : "−"}
            {Math.abs(delta.amount).toLocaleString("en-US")}
          </i>
        ) : null}
      </span>
      <span className={styles.level}>
        <b key={level.level} className={styles.levelBadge}>
          {level.level}
        </b>
        <span className={styles.levelText}>
          <span className={styles.mono}>{level.title}</span>
          <span className={styles.xp}>
            <i style={{ width: `${share * 100}%` }} />
          </span>
        </span>
      </span>
    </div>
  );
}

const MAP_W = 108;
const MAP_H = 81;
/** Pixels per metre on the radar. */
const RADAR = 0.24;

/** A north-up radar of the streets around the player: regions, bridges and the current objective. */
function Radar({ hud, world, palette }: { hud: HudState; world: WorldMap; palette: Palette }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const scale = canvas.width / MAP_W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, MAP_W, MAP_H);
    ctx.fillStyle = "rgba(50, 85, 164, 0.35)";
    ctx.fillRect(0, 0, MAP_W, MAP_H);
    const sx = (x: number) => MAP_W / 2 + (x - hud.x) * RADAR;
    const sz = (z: number) => MAP_H / 2 + (z - hud.z) * RADAR;
    const halfW = MAP_W / 2 / RADAR;
    const halfH = MAP_H / 2 / RADAR;
    const visible = (r: { x0: number; z0: number; x1: number; z1: number }) => r.x1 > hud.x - halfW && r.x0 < hud.x + halfW && r.z1 > hud.z - halfH && r.z0 < hud.z + halfH;
    const fill = (r: { x0: number; z0: number; x1: number; z1: number }) => ctx.fillRect(sx(r.x0), sz(r.z0), (r.x1 - r.x0) * RADAR, (r.z1 - r.z0) * RADAR);
    ctx.fillStyle = "rgba(243, 236, 221, 0.3)";
    for (const island of world.islands) {
      const rect = islandRect(island);
      if (visible(rect)) fill(rect);
    }
    for (const bridge of world.bridges) if (visible(bridge)) fill(bridge);
    for (const field of world.airfields) if (visible(field.rect)) fill(field.rect);
    for (const region of world.regions) {
      const rect = regionRect(region);
      if (!visible(rect)) continue;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = region.source.tint;
      fill(rect);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "rgba(31, 26, 46, 0.55)";
      ctx.lineWidth = 1;
      ctx.strokeRect(sx(rect.x0), sz(rect.z0), (rect.x1 - rect.x0) * RADAR, (rect.z1 - rect.z0) * RADAR);
    }
    // Streets, so the radar reads as a town plan and not a flat tint.
    ctx.fillStyle = "rgba(31, 26, 46, 0.5)";
    for (const island of world.islands) {
      const rect = islandRect(island);
      if (!visible(rect)) continue;
      for (let i = Math.max(island.bx0, Math.floor((hud.x - halfW) / PITCH)); i <= Math.min(island.bx0 + island.w, Math.ceil((hud.x + halfW) / PITCH)); i += 1) {
        ctx.fillRect(sx(i * PITCH), sz(rect.z0), ROAD * RADAR, (rect.z1 - rect.z0) * RADAR);
      }
      for (let j = Math.max(island.bz0, Math.floor((hud.z - halfH) / PITCH)); j <= Math.min(island.bz0 + island.h, Math.ceil((hud.z + halfH) / PITCH)); j += 1) {
        ctx.fillRect(sx(rect.x0), sz(j * PITCH), (rect.x1 - rect.x0) * RADAR, ROAD * RADAR);
      }
    }
    // Airfields carry a plane mark; one that is off the radar but close sticks to its edge.
    for (const field of world.airfields) {
      const fx = sx(field.x);
      const fz = sz(field.z);
      if (fx < -MAP_W || fx > MAP_W * 2 || fz < -MAP_H || fz > MAP_H * 2) continue;
      drawPlaneMark(ctx, Math.max(7, Math.min(MAP_W - 7, fx)), Math.max(7, Math.min(MAP_H - 7, fz)), 5.5);
    }
    if (hud.phase !== "done" && hud.targetDistance > 0) {
      const tx = Math.max(5, Math.min(MAP_W - 5, sx(hud.targetX)));
      const tz = Math.max(5, Math.min(MAP_H - 5, sz(hud.targetZ)));
      ctx.strokeStyle = "#fff7e6";
      ctx.fillStyle = palette.accents[0];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(tx, tz, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(MAP_W / 2, MAP_H / 2);
    // Map x runs east and y runs south; heading 0 faces south (+z) and grows toward east.
    ctx.rotate(-hud.heading);
    ctx.fillStyle = "#fff7e6";
    ctx.strokeStyle = "#1f1a2e";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(4, -4);
    ctx.lineTo(-4, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [hud.x, hud.z, hud.heading, hud.targetX, hud.targetZ, hud.targetDistance, hud.phase, world, palette]);
  return <canvas ref={ref} width={MAP_W * 2} height={MAP_H * 2} aria-hidden />;
}

function BuildingCard({ info, onClose, onEnter }: { info: BuildingInfo; onClose: () => void; onEnter: () => void }) {
  const { entry } = info;
  if (!entry) {
    return (
      <aside className={styles.card} aria-label="GitHub Today newsstand">
        <div className={styles.cardHead}>
          <h3 className={styles.cardName}>GitHub Today</h3>
          <button type="button" className={styles.cardClose} onClick={onClose} aria-label="Close card">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className={`${styles.cardMeta} ${styles.mono}`}>
          <span>Newsstand</span>
          <span>{info.district}</span>
        </div>
        <p className={styles.cardDesc}>Trending repositories, rising projects and headlines from the GitHub blog.</p>
        <div className={styles.cardActions}>
          <button type="button" className={styles.enter} onClick={onEnter}>
            <Newspaper size={14} aria-hidden /> Read the news
          </button>
        </div>
      </aside>
    );
  }
  const url = urlOf(entry);
  const slash = entry.name.indexOf("/");
  return (
    <aside className={styles.card} aria-label={`${entry.name}`}>
      <div className={styles.cardHead}>
        <h3 className={styles.cardName}>
          {entry.kind === "repo" && slash > 0 ? (
            <>
              <small>{entry.name.slice(0, slash + 1)}</small>
              {entry.name.slice(slash + 1)}
            </>
          ) : (
            entry.name
          )}
        </h3>
        <button type="button" className={styles.cardClose} onClick={onClose} aria-label="Close card">
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className={`${styles.cardMeta} ${styles.mono}`}>
        {entry.kind === "repo" ? <span>★ {formatCount(entry.count)} stars</span> : <span>{formatCount(entry.count)} followers</span>}
        {entry.kind === "repo" ? entry.lang ? <span>{entry.lang}</span> : null : <span>{entry.kind === "org" ? "Organisation" : "Person"}</span>}
        <span>{info.district}</span>
      </div>
      {entry.desc ? <p className={styles.cardDesc}>{entry.desc}</p> : null}
      <div className={styles.cardActions}>
        <button type="button" className={styles.enter} onClick={onEnter}>
          <DoorOpen size={14} aria-hidden /> Enter
        </button>
        {url ? (
          <a className={styles.visit} href={url} target="_blank" rel="noopener noreferrer">
            GitHub <ExternalLink size={13} aria-hidden />
          </a>
        ) : null}
      </div>
    </aside>
  );
}

export function Hud({
  hud,
  world,
  palette,
  coarse,
  muted,
  controls,
  onPause,
  onMute,
  onSkip,
  onDismissCard,
  onEnter,
  onFoot,
  onMap,
  onFire,
  onTaunt,
  onPhoto,
  onShop,
  onBox,
  onToss,
  onWeather,
  onDayTime,
  event,
}: Props) {
  const mission = hud.phase === "mission";
  const seconds = hud.timeLeft === null ? 0 : Math.ceil(hud.timeLeft);
  const urgent = mission && seconds <= 8;
  const share = hud.monthTotal > 0 ? hud.monthCollected / hud.monthTotal : 0;
  const flying = hud.air !== "none";
  // One button covers getting in and out of the car and everything about the plane.
  const footLabel =
    hud.air === "plane" ? "Jump" : hud.air === "fall" ? "Open chute" : hud.air === "taxi" ? "Get out" : hud.nearPlane ? "Fly" : hud.onFoot ? (hud.nearCar ? "Get in" : "Find car") : "Step out";
  const footHint =
    hud.air === "plane"
      ? "Jump out of the plane"
      : hud.air === "fall"
        ? "Open the parachute"
        : hud.air === "taxi"
          ? "Climb out of the plane"
          : hud.nearPlane
            ? "Climb into the plane"
            : hud.onFoot
              ? hud.nearCar
                ? "Get back in the car"
                : "Where is my car?"
              : "Step out of the car";
  const canEnter = hud.nearby !== null || (hud.talk?.login ?? null) !== null;
  // Next to a building with no card open, E still walks in: a quiet hint says so, and nothing else pops up.
  const door = hud.nearby === null ? hud.door : null;
  const health = clamp01(hud.health);
  const charge = clamp01(hud.charge);
  const heat = Math.max(0, Math.min(3, Math.ceil(hud.heat)));
  const job = hud.job;
  const stall = hud.stall ? STALL_ACTION[hud.stall.kind] : null;
  const StallIcon = stall?.icon;
  const quiet = event.id === "none";

  // A mouse click leaves focus on the button, and Space (boost, zap) would press it again.
  const releaseFocus = (click: ReactMouseEvent<HTMLDivElement>) => {
    if (click.detail > 0 && click.target instanceof Element) click.target.closest("button")?.blur();
  };

  return (
    <div className={styles.layer} onClickCapture={releaseFocus}>
      <div className={styles.hudGrid}>
        <div className={styles.hudLeft} data-job={job !== null}>
          <div className={`${styles.chip} ${styles.mission} ${urgent ? styles.urgent : ""}`} data-guide="mission" role="status">
            <span className={styles.mono}>
              {MONTH_SHORT[hud.month]} · {hud.weather}
            </span>
            {mission ? (
              <>
                <strong>
                  {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
                  <small>
                    {hud.monthCollected}/{hud.monthTotal} days
                  </small>
                </strong>
                <div className={styles.bar}>
                  <i style={{ width: `${clamp01(share) * 100}%` }} />
                </div>
              </>
            ) : hud.phase === "roam" ? (
              <strong>
                {metres(hud.targetDistance)}
                <small>{hud.landingDistance !== null ? "to the landing ring" : job ? "to the drop-off" : "to the gate"}</small>
              </strong>
            ) : (
              <strong>Year done</strong>
            )}
            <span className={`${styles.mono} ${styles.district}`}>{hud.district}</span>
          </div>

          <button type="button" className={`${styles.glass} ${styles.map}`} data-guide="radar" onClick={onMap} aria-label={`Open the world map. You are in ${hud.district}, ${hud.island}`}>
            <Radar hud={hud} world={world} palette={palette} />
            <span className={styles.pips} aria-hidden>
              {hud.monthStates.map((state, month) => (
                <i key={MONTH_SHORT[month]} data-state={state} />
              ))}
            </span>
            <span className={`${styles.mono} ${styles.mapLabel}`}>{hud.loading ? `Loading ${hud.loading}…` : hud.island}</span>
          </button>

          {job ? (
            <div className={styles.job} role="status" aria-label={`Delivery: ${job.title}. ${metres(job.distance)} to go, ${clock(job.timeLeft)} left, pays ${job.reward} coins`}>
              <span className={`${styles.mono} ${styles.jobTitle}`}>
                <Package size={12} aria-hidden />
                <span>{job.title}</span>
              </span>
              {job.sub ? <span className={styles.jobSub}>{job.sub}</span> : null}
              <span className={styles.jobStats}>
                <b>{metres(job.distance)}</b>
                <b data-urgent={job.timeLeft <= 10}>{clock(job.timeLeft)}</b>
                <b>
                  <Coin size={13} />
                  {job.reward}
                </b>
              </span>
            </div>
          ) : null}

          <span className={`${styles.eventChip} ${styles.mono}`} data-quiet={quiet} title={event.blurb} aria-label={`Today's street event: ${event.title}. ${event.blurb}`}>
            {quiet ? <CalendarDays size={12} aria-hidden /> : <Sparkles size={12} aria-hidden />}
            <span>{event.title}</span>
          </span>
        </div>

        <div className={styles.hudRight}>
          <Wallet coins={hud.coins} level={hud.level} />

          <div className={styles.buttons}>
            <button type="button" className={styles.iconBtn} data-guide="pause" onClick={onPause} aria-label={hud.paused ? "Resume" : "Pause and menu"}>
              {hud.paused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
            </button>
            <button type="button" className={styles.iconBtn} onClick={onMute} aria-label={muted ? "Sound on" : "Mute"} aria-pressed={muted}>
              {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
            </button>
            <WeatherSwitch mode={hud.weatherMode} time={hud.dayTime} label={hud.weather} onMode={onWeather} onTime={onDayTime} />
            <button type="button" className={styles.iconBtn} onClick={onPhoto} aria-label="Take a photo">
              <Camera size={18} aria-hidden />
            </button>
          </div>

          <div className={styles.vitals}>
            <div className={`${styles.meter} ${styles.health} ${health < 0.3 ? styles.healthLow : ""}`} role="meter" aria-label="Health" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(health * 100)}>
              <Heart size={13} aria-hidden />
              <span className={styles.meterTrack}>
                <i style={{ width: `${health * 100}%` }} />
              </span>
            </div>
            {hud.onFoot ? (
              <div className={`${styles.meter} ${styles.charge}`} role="meter" aria-label="Zapper charge" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(charge * 100)}>
                <Zap size={13} aria-hidden />
                <span className={`${styles.meterTrack} ${styles.meterCells}`}>
                  <i style={{ width: `${charge * 100}%` }} />
                </span>
              </div>
            ) : null}
          </div>

          {heat > 0 || hud.bugs > 0 || hud.buffs.length > 0 ? (
            <div className={styles.statusRow}>
              {heat > 0 ? (
                <span className={`${styles.pill} ${styles.heat}`} role="status" aria-label={`Heat ${heat} of 3`}>
                  {HEAT_STEPS.map((step) => (
                    <Star key={step} size={12} data-on={step <= heat} aria-hidden />
                  ))}
                </span>
              ) : null}
              {hud.bugs > 0 ? (
                <span className={`${styles.pill} ${styles.bugs}`} aria-label={`${hud.bugs} bugs nearby`}>
                  <Bug size={12} aria-hidden />
                  {hud.bugs}
                </span>
              ) : null}
              {hud.buffs.map((buff) => {
                const meta = BUFF[buff.id];
                const BuffIcon = meta?.icon ?? Sparkles;
                return (
                  <span key={buff.id} className={`${styles.pill} ${styles.buff}`} aria-label={`${meta?.label ?? buff.id}, ${clock(buff.left)} left`}>
                    <BuffIcon size={12} aria-hidden />
                    {clock(buff.left)}
                  </span>
                );
              })}
            </div>
          ) : null}

          <div className={styles.scoreBox}>
            <span className={styles.score} aria-label={`Score ${hud.score}`}>
              {hud.score.toLocaleString("en-US")}
            </span>
            <span key={hud.multiplier} className={`${styles.mult} ${hud.multiplier > 1 ? styles.multPop : ""}`}>
              ×{hud.multiplier}
              <i style={{ width: `${clamp01(hud.combo) * 100}%` }} />
            </span>
          </div>

          <button type="button" className={`${styles.btn} ${styles.ghost} ${styles.skip}`} onClick={onSkip}>
            Skip to my wrap
          </button>
        </div>

        <div className={styles.hudCentre}>
          {hud.nearby ? <BuildingCard key={hud.nearby.id} info={hud.nearby} onClose={onDismissCard} onEnter={onEnter} /> : null}

          {door && !coarse ? (
            <button type="button" className={systems.doorHint} onClick={onEnter} aria-label={`Enter ${door}`}>
              <kbd>E</kbd>
              <span>Enter {door}</span>
            </button>
          ) : null}

          {hud.talk ? (
            <div key={hud.talk.id} className={styles.talk} role="status">
              <span className={styles.mono}>{hud.talk.login ? `@${hud.talk.login}` : "Passer-by"}</span>
              <p>{hud.talk.line}</p>
              {hud.talk.login ? (
                <button type="button" className={styles.enter} onClick={onEnter}>
                  Visit profile
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {hud.toast ? (
        <div key={`toast-${hud.toast.id}`} className={styles.toast} aria-live="polite">
          <strong>{hud.toast.title}</strong>
          <span className={`${styles.chip} ${styles.mono}`}>{hud.toast.sub}</span>
        </div>
      ) : null}

      {flying ? (
        <div className={styles.flight} aria-label={`Altitude ${hud.altitude} metres, airspeed ${hud.airspeed} kilometres per hour`}>
          <span>
            <small>Alt</small>
            <b>{hud.altitude}</b>
            <small>m</small>
          </span>
          <span>
            <small>Air</small>
            <b>{hud.airspeed}</b>
            <small>km/h</small>
          </span>
          {hud.dropping ? <em>Jump when ready</em> : hud.landingDistance !== null && (hud.air === "fall" || hud.air === "chute") ? <em>Ring {metres(hud.landingDistance)}</em> : null}
        </div>
      ) : null}

      <div className={`${styles.actionRow} ${coarse ? styles.actionRowTouch : ""}`}>
        {canEnter ? (
          <button type="button" className={`${styles.action} ${styles.actionHot}`} onClick={onEnter} aria-label={hud.nearby ? "Enter the building" : "Visit profile"}>
            <DoorOpen size={18} aria-hidden />
            <span>Enter</span>
          </button>
        ) : door && coarse ? (
          <button type="button" className={systems.enterPill} onClick={onEnter} aria-label={`Enter ${door}`}>
            <DoorOpen size={14} aria-hidden />
            <span>Enter</span>
          </button>
        ) : null}
        {hud.ring ? (
          <button type="button" className={`${styles.action} ${styles.actionHot}`} onClick={onBox} aria-label="Step into the boxing ring">
            <Dumbbell size={18} aria-hidden />
            <span>{coarse ? "Box" : "E · Box"}</span>
          </button>
        ) : null}
        {hud.fountain ? (
          <button
            type="button"
            className={`${styles.action} ${hud.fountain.wait > 0 ? "" : styles.actionHot}`}
            onClick={onToss}
            aria-label={hud.fountain.wait > 0 ? `Toss a coin into the fountain. Ready in ${hud.fountain.wait} seconds` : `Toss a coin into the fountain for ${hud.fountain.cost} coins`}
          >
            <Coins size={18} aria-hidden />
            <span>{hud.fountain.wait > 0 ? `Wish · ${hud.fountain.wait}s` : `Toss a coin · ${hud.fountain.cost}`}</span>
          </button>
        ) : null}
        {stall && StallIcon && hud.stall ? (
          <button type="button" className={`${styles.action} ${styles.actionHot}`} onClick={onShop} aria-label={`${stall.label} at ${hud.stall.name}`}>
            <StallIcon size={18} aria-hidden />
            <span>{stall.label}</span>
          </button>
        ) : null}
        {hud.onFoot ? (
          <button type="button" className={styles.action} onClick={onTaunt} aria-label="Taunt">
            <Megaphone size={18} aria-hidden />
            <span>Taunt</span>
          </button>
        ) : null}
        {hud.phase !== "done" && hud.air !== "chute" ? (
          <button type="button" className={`${styles.action} ${flying || hud.nearPlane ? styles.actionHot : ""}`} data-guide="foot" onClick={onFoot} aria-label={footHint}>
            {flying || hud.nearPlane ? <Plane size={18} aria-hidden /> : <Footprints size={18} aria-hidden />}
            <span>{footLabel}</span>
          </button>
        ) : null}
        <button type="button" className={`${styles.action} ${styles.actionMap}`} onClick={onMap} aria-label="World map">
          <MapIcon size={18} aria-hidden />
          <span>Map</span>
        </button>
      </div>

      {coarse ? (
        <TouchControls controls={controls} boost={hud.boost} boosting={hud.boosting} charge={charge} onFoot={hud.onFoot} air={hud.air} />
      ) : (
        <div className={styles.bottom}>
          <div className={styles.status} data-guide="keys">
            <span className={styles.speed}>
              {flying ? hud.airspeed : hud.speed}
              <small>KM/H</small>
            </span>
            <span className={`${styles.mono} ${styles.hint}`}>
              {hud.air === "taxi" ? (
                "W throttle up and take off · S brake · A/D steer · F climb out when stopped"
              ) : hud.air === "plane" ? (
                hud.dropping ? (
                  "F jump when ready · the plane flies itself to the drop"
                ) : (
                  "W climb · S descend and land · A/D bank · F jump out · M map"
                )
              ) : hud.air === "fall" ? (
                "A/D steer · W track forward · S slow · Space or F open the parachute"
              ) : hud.air === "chute" ? (
                "A/D steer · W dive · S flare · land in the glowing ring for a bonus"
              ) : hud.onFoot ? (
                "WASD walk · Shift run · Space zap · Q taunt · E shop/enter · F car"
              ) : (
                <>
                  WASD drive · Space boost · Enter a building · F step out · M map · Esc menu
                  <br />V weather · N time · C photo
                </>
              )}
            </span>
          </div>
          {flying ? (
            hud.air === "plane" || hud.air === "fall" ? (
              <button type="button" data-guide="boost" className={`${styles.flare} ${styles.flareReady}`} style={{ ["--fill" as string]: "1" }} onClick={onFoot} aria-label={footHint}>
                <span>
                  <b>{hud.air === "plane" ? "Jump" : "Chute"}</b>
                  {hud.air === "plane" ? "F" : "Space"}
                </span>
              </button>
            ) : null
          ) : hud.onFoot ? (
            <button
              type="button"
              data-guide="boost"
              className={`${styles.flare} ${styles.zap} ${charge >= SHOT ? styles.zapReady : ""}`}
              style={{ ["--fill" as string]: String(charge) }}
              onClick={onFire}
              aria-label="Fire the zapper"
            >
              <span>
                <b>Zap</b>
                {charge >= SHOT ? "Space" : `${Math.round(charge * 100)}%`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              data-guide="boost"
              className={`${styles.flare} ${hud.boost >= 1 / 3 && !hud.boosting ? styles.flareReady : ""}`}
              style={{ ["--fill" as string]: String(hud.boost) }}
              onClick={controls.boost}
              aria-label="Boost"
            >
              <span>
                <b>Push</b>
                {hud.boosting ? "Go!" : hud.boost >= 1 / 3 ? "Space" : `${Math.round(hud.boost * 100)}%`}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
