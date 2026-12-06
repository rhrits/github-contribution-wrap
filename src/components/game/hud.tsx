"use client";

import { DoorOpen, ExternalLink, Footprints, Map as MapIcon, Newspaper, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Palette } from "@/engine/palettes";
import { MONTH_LABEL, MONTH_SHORT } from "@/lib/wrap/stats";
import { formatCount, urlOf } from "@/game/city-data";
import { PITCH, ROAD } from "@/game/layout";
import type { BuildingInfo, HudState } from "@/game/types";
import { islandRect, regionRect, type WorldMap } from "@/game/world-map";
import styles from "./game.module.css";
import { TouchControls, type DriveControls } from "./touch-controls";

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
};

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

export function Hud({ hud, world, palette, coarse, muted, controls, onPause, onMute, onSkip, onDismissCard, onEnter, onFoot, onMap }: Props) {
  const mission = hud.phase === "mission";
  const seconds = hud.timeLeft === null ? 0 : Math.ceil(hud.timeLeft);
  const urgent = mission && seconds <= 8;
  const share = hud.monthTotal > 0 ? hud.monthCollected / hud.monthTotal : 0;
  const footLabel = hud.onFoot ? (hud.nearCar ? "Get in" : "Find car") : "Step out";
  const canEnter = hud.nearby !== null || (hud.talk?.login ?? null) !== null;

  return (
    <div className={styles.layer}>
      <div className={styles.top}>
        <div className={`${styles.chip} ${styles.mission} ${urgent ? styles.urgent : ""}`} role="status">
          <span className={styles.mono}>
            {MONTH_LABEL[hud.month]} · {hud.weather}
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
                <i style={{ width: `${share * 100}%` }} />
              </div>
            </>
          ) : hud.phase === "roam" ? (
            <strong>
              {hud.targetDistance} m<small>to the gate</small>
            </strong>
          ) : (
            <strong>Year done</strong>
          )}
          <span className={`${styles.mono} ${styles.district}`}>{hud.district}</span>
        </div>
        <div className={styles.buttons}>
          <button type="button" className={styles.iconBtn} onClick={onPause} aria-label={hud.paused ? "Resume" : "Pause and menu"}>
            {hud.paused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
          </button>
          <button type="button" className={styles.iconBtn} onClick={onMute} aria-label={muted ? "Sound on" : "Mute"} aria-pressed={muted}>
            {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
          </button>
        </div>
        <div className={styles.scoreBox}>
          <span className={styles.score} aria-label={`Score ${hud.score}`}>
            {hud.score.toLocaleString("en-US")}
          </span>
          <span key={hud.multiplier} className={`${styles.mult} ${hud.multiplier > 1 ? styles.multPop : ""}`}>
            ×{hud.multiplier}
            <i style={{ width: `${hud.combo * 100}%` }} />
          </span>
        </div>
      </div>

      <div className={styles.second}>
        <button type="button" className={`${styles.glass} ${styles.map}`} onClick={onMap} aria-label={`Open the world map. You are in ${hud.district}, ${hud.island}`}>
          <Radar hud={hud} world={world} palette={palette} />
          <span className={styles.pips} aria-hidden>
            {hud.monthStates.map((state, month) => (
              <i key={MONTH_SHORT[month]} data-state={state} />
            ))}
          </span>
          <span className={`${styles.mono} ${styles.mapLabel}`}>{hud.island}</span>
        </button>
        <div className={styles.sideStack}>
          <button type="button" className={`${styles.btn} ${styles.ghost} ${styles.skip}`} onClick={onSkip}>
            Skip to my wrap
          </button>
          {hud.loading ? <span className={`${styles.chip} ${styles.mono} ${styles.loadingChip}`}>Loading {hud.loading}…</span> : null}
        </div>
      </div>

      {hud.nearby ? <BuildingCard key={hud.nearby.id} info={hud.nearby} onClose={onDismissCard} onEnter={onEnter} /> : null}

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

      {hud.toast ? (
        <div key={`toast-${hud.toast.id}`} className={styles.toast} aria-live="polite">
          <strong>{hud.toast.title}</strong>
          <span className={`${styles.chip} ${styles.mono}`}>{hud.toast.sub}</span>
        </div>
      ) : null}

      <div className={`${styles.actionRow} ${coarse ? styles.actionRowTouch : ""}`}>
        {canEnter ? (
          <button type="button" className={`${styles.action} ${styles.actionHot}`} onClick={onEnter} aria-label={hud.nearby ? "Enter the building" : "Visit profile"}>
            <DoorOpen size={18} aria-hidden />
            <span>Enter</span>
          </button>
        ) : null}
        {hud.phase !== "done" ? (
          <button type="button" className={styles.action} onClick={onFoot} aria-label={hud.onFoot ? (hud.nearCar ? "Get back in the car" : "Where is my car?") : "Step out of the car"}>
            <Footprints size={18} aria-hidden />
            <span>{footLabel}</span>
          </button>
        ) : null}
        <button type="button" className={styles.action} onClick={onMap} aria-label="World map">
          <MapIcon size={18} aria-hidden />
          <span>Map</span>
        </button>
      </div>

      {coarse ? (
        <TouchControls controls={controls} boost={hud.boost} boosting={hud.boosting} onFoot={hud.onFoot} />
      ) : (
        <div className={styles.bottom}>
          <div className={styles.status}>
            <span className={styles.speed}>
              {hud.speed}
              <small>KM/H</small>
            </span>
            <span className={`${styles.mono} ${styles.hint}`}>
              {hud.onFoot ? "WASD walk · Shift run · Enter a door · F back in the car · M map" : "WASD drive · Space boost · Enter a building · F step out · M map · Esc menu"}
            </span>
          </div>
          {hud.onFoot ? null : (
            <button
              type="button"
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
