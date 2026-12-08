"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Palette } from "@/engine/palettes";
import { composeScore, getAudio } from "@/lib/audio";
import { CANVAS_FONTS } from "@/lib/fonts";
import type { YearStats } from "@/lib/wrap/types";
import { fetchPulse } from "@/game/api";
import { challengeStates, saveStore, streetEvent, type Item, type PayReport } from "@/game/economy";
import { GameEngine } from "@/game/engine";
import { DEFAULT_LOADOUT, OUTFIT_SETS, carOwned, carSpec, garmentOf, loadLoadout, ownedLook, saveLoadout, wearId, type CarId, type Loadout, type WearSlot } from "@/game/loadout";
import { TOUR_STEPS } from "@/game/guide-steps";
import { buildPlan } from "@/game/plan";
import { detectTier, prefersReducedMotion } from "@/game/quality";
import { getSettings, getSettingsServer, setSetting, subscribeSettings } from "@/game/settings";
import { getSaved, getSavedServer, subscribeSaved, type Place } from "@/game/storage";
import type { GameEvent, GameRequest, HudState, RunResult, StallInfo } from "@/game/types";
import { WorldData, type SearchHit } from "@/game/world-data";
import { WorldMap } from "@/game/world-map";
import { BoxingHud } from "./boxing-hud";
import { Challenges } from "./challenges";
import { Directory } from "./directory";
import { GameGuide, GuidePanel } from "./game-guide";
import { Garage } from "./garage";
import { Hud } from "./hud";
import { Lobby } from "./lobby";
import { NewsBoard, pulseHeadlines } from "./news-board";
import { Payday } from "./payday";
import { PhotoCard } from "./photo";
import { RunSummary } from "./run-summary";
import { SavedPlaces } from "./saved-places";
import { Shop } from "./shop";
import type { DriveControls } from "./touch-controls";
import { WorldMapView } from "./world-map";
import styles from "./game.module.css";
import systems from "./systems.module.css";

type Props = {
  year: YearStats;
  login: string;
  palette: Palette;
  coarse: boolean;
  /** Increments on "Run again". */
  edition: number;
  onFinish: (result: RunResult) => void;
  onExit: () => void;
  onRestart: () => void;
};

const SCORE_SECONDS = 32;

function playSfx(event: GameEvent) {
  const sfx = getAudio().sfx;
  switch (event.type) {
    case "pickup":
      sfx.pickup(event.storm ? 4 : event.level);
      break;
    case "combo":
      sfx.combo(event.multiplier);
      break;
    case "crash":
      sfx.miss();
      break;
    case "gate":
      sfx.gate();
      break;
    case "month":
      if (event.perfect) sfx.combo(8);
      else sfx.gate();
      break;
    case "boost":
      sfx.boost();
      break;
    case "fanfare":
      sfx.fanfare();
      break;
    case "door":
      sfx.tap();
      break;
    case "shoot":
      sfx.zap();
      break;
    case "hit":
      sfx.tap();
      break;
    case "kill":
      sfx.splat();
      break;
    case "hurt":
    case "knockout":
      sfx.ouch();
      break;
    case "coin":
      sfx.coin();
      break;
    case "levelup":
      sfx.fanfare();
      break;
    case "job":
      if (event.done) sfx.combo(8);
      else sfx.gate();
      break;
    case "thunder":
      sfx.thunder();
      break;
    case "prop":
      sfx.prop();
      break;
    case "jump":
      sfx.wind();
      break;
    case "chute":
      sfx.chute();
      break;
    case "landing":
      if (event.bullseye) sfx.combo(6);
      else sfx.tap();
      break;
    case "punch":
      sfx.punch(event.heavy);
      break;
    case "bell":
      sfx.bell();
      break;
    case "splash":
      sfx.splash();
      break;
    default:
      break;
  }
}

const audioSubscribe = (listener: () => void) => getAudio().subscribe(listener);
const audioMuted = () => getAudio().isMuted();
const audioMutedServer = () => false;

type Modal = "pause" | "garage" | "map" | "directory" | "news" | "saved" | "lobby" | "shop" | "photo" | "challenges" | "guide";

/** Logins whose payday has been shown since the page loaded, so "Run again" does not show it twice. */
const paydayShown = new Set<string>();
/** What is open, and what closing it goes back to (the pause menu, or straight back to the street). */
type Screen = { modal: Modal; from: "pause" | "game" };

type Universe = { data: WorldData; world: WorldMap };

/** Index of the airfield closest to a point, or null in a world without one. */
function nearestAirfield(world: WorldMap, x: number, z: number): number | null {
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const field of world.airfields) {
    const distance = Math.hypot(field.x - x, field.z - z);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = field.index;
    }
  }
  return best;
}

/** Loads the world, mounts the engine, owns HUD state and every overlay. Loaded lazily (three.js lives here). */
export default function GameView({ year, login, palette, coarse, edition, onFinish, onExit, onRestart }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  // Frozen for the lifetime of one run (the launcher remounts with a new key for "Run again"), so a
  // parent re-render with fresh-but-equal props never restarts the engine mid-run.
  const [run] = useState(() => ({ year, login, palette, edition, plan: buildPlan(year) }));
  const [universe, setUniverse] = useState<Universe | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [lost, setLost] = useState(false);
  const [loadout, setLoadout] = useState<Loadout>(loadLoadout);
  const [screen, setScreen] = useState<Screen | null>({ modal: "garage", from: "game" });
  const [started, setStarted] = useState(false);
  const [lobby, setLobby] = useState<Place[]>([]);
  const [stall, setStall] = useState<StallInfo | null>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [pay, setPay] = useState<PayReport | null>(null);
  /** The guide tour's current step, or null when it is not running. */
  const [tour, setTour] = useState<number | null>(null);
  const [today] = useState(() => new Date());
  const event = useMemo(() => streetEvent(today), [today]);
  const store = useMemo(() => saveStore(run.login), [run.login]);
  const save = useSyncExternalStore(store.subscribe, store.get, store.get);
  const muted = useSyncExternalStore(audioSubscribe, audioMuted, audioMutedServer);
  const saved = useSyncExternalStore(subscribeSaved, getSaved, getSavedServer);
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getSettingsServer);
  const loadoutRef = useRef(loadout);
  const screenRef = useRef(screen);

  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);

  // Commits made since the last visit are cashed in when the game opens.
  useEffect(() => {
    const key = run.login.toLowerCase();
    const report = store.payday(run.year, today);
    const seen = paydayShown.has(key);
    paydayShown.add(key);
    if (!seen || report.coins > 0) queueMicrotask(() => setPay(report));
  }, [run, store, today]);

  useEffect(() => {
    let live = true;
    WorldData.load().then((data) => {
      if (live) setUniverse({ data, world: new WorldMap(data.sources, data.groups) });
    });
    return () => {
      live = false;
    };
  }, []);

  const openLobby = useCallback((place: Place, from?: "pause" | "game") => {
    setLobby([place]);
    setScreen((current) => ({ modal: "lobby", from: from ?? (current ? current.from : "game") }));
  }, []);

  const changeLoadout = useCallback((next: Loadout) => {
    loadoutRef.current = next;
    setLoadout(next);
    saveLoadout(next);
    engineRef.current?.setLoadout(next);
  }, []);

  const closeScreen = useCallback(() => {
    // A premium car or garment can be tried in the garage, but not taken out before it is bought.
    if (screenRef.current?.modal === "garage") {
      const current = loadoutRef.current;
      const owned = store.get().owned;
      const car = carOwned(current.car, owned) ? current.car : DEFAULT_LOADOUT.car;
      const character = ownedLook(current.character, owned);
      if (car !== current.car || character !== current.character) changeLoadout({ ...current, car, character });
    }
    setScreen((current) => (!current || current.modal === "pause" || current.from === "game" ? null : { modal: "pause", from: "game" }));
    setLobby([]);
    setStall(null);
    setPhoto(null);
  }, [changeLoadout, store]);

  const takePhoto = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    void engine.snapshot().then((blob) => {
      if (!blob) return;
      setPhoto(blob);
      setScreen((current) => ({ modal: "photo", from: current?.modal === "pause" ? "pause" : "game" }));
    });
  }, []);

  // The tour is offered once, on the first session, after the garage and the pay slip are out of the way.
  const guideOffer = started && !settings.guideDone && tour === null;

  /** Moves the guide tour to a step; null or a step past the end closes it for good. */
  const stepTour = useCallback((step: number | null) => {
    if (step !== null && step >= 0 && step < TOUR_STEPS.length) {
      setTour(step);
      return;
    }
    setTour(null);
    setSetting("guideDone", true);
  }, []);

  const replayTour = useCallback(() => {
    setScreen(null);
    setTour(0);
  }, []);

  // Switching tips back on shows every one of them again.
  const setTips = useCallback((on: boolean) => {
    if (on) setSetting("tipsSeen", []);
    setSetting("tips", on);
  }, []);

  // The engine reports keys and taps it cannot act on itself; the ref keeps the handler current.
  const onRequest = useCallback(
    (request: GameRequest) => {
      const current = screenRef.current;
      if (request.type === "menu") {
        // Esc skips the tour (or its offer) before it opens the menu.
        if (!current && (tour !== null || guideOffer) && !pay) stepTour(null);
        else if (!current) setScreen({ modal: "pause", from: "game" });
        else if (current.modal === "garage" && !started) return;
        else closeScreen();
      } else if (current) {
        return;
      } else if (request.type === "map") {
        setScreen({ modal: "map", from: "game" });
      } else if (request.type === "shop") {
        setStall(request.stall);
        // A boutique opens the wardrobe, with the character in the showroom.
        setScreen({ modal: request.stall.kind === "boutique" ? "garage" : "shop", from: "game" });
      } else if (request.type === "photo") {
        takePhoto();
      } else if (request.type === "profile") {
        openLobby({ kind: "user", name: request.login }, "game");
      } else if (request.info.entry) {
        openLobby({ kind: request.info.entry.kind, name: request.info.entry.name }, "game");
      } else {
        setScreen({ modal: "news", from: "game" });
      }
    },
    [closeScreen, guideOffer, openLobby, pay, started, stepTour, takePhoto, tour],
  );
  const requestRef = useRef(onRequest);
  useEffect(() => {
    requestRef.current = onRequest;
  }, [onRequest]);

  useEffect(() => {
    const container = stageRef.current;
    if (!container || !universe) return;
    let engine: GameEngine;
    try {
      engine = new GameEngine({
        container,
        year: run.year,
        plan: run.plan,
        world: universe.world,
        data: universe.data,
        loadout: loadoutRef.current,
        save: store,
        palette: run.palette,
        fonts: CANVAS_FONTS,
        login: run.login,
        tier: detectTier(),
        reducedMotion: prefersReducedMotion(),
        showroom: true,
        onHud: setHud,
        onEvent: playSfx,
        onRequest: (request) => requestRef.current(request),
        onFinish: setResult,
        onContextLost: () => setLost(true),
      });
    } catch {
      // No WebGL at all: offer the wrap instead of a blank screen.
      queueMicrotask(() => setLost(true));
      return;
    }
    engineRef.current = engine;
    engine.setPaused(true);
    engine.start();
    const audio = getAudio();
    audio.play(composeScore(run.year, run.login, "synthwave", SCORE_SECONDS), { loop: true });
    let live = true;
    // Billboards carry real headlines when the pulse route answers; otherwise they keep the house tips.
    // Every 45 seconds the boards move on to the next eight; every tenth turn the news is fetched again.
    let turn = 0;
    const postHeadlines = () => {
      const at = turn;
      turn += 1;
      fetchPulse(at > 0 && at % 10 === 0)
        .then((pulse) => {
          if (live) engine.setHeadlines(pulseHeadlines(pulse, at));
        })
        .catch(() => undefined);
    };
    postHeadlines();
    const headlineTimer = window.setInterval(postHeadlines, 45_000);
    if (process.env.NODE_ENV !== "production") (window as unknown as { __gta?: GameEngine }).__gta = engine;
    return () => {
      live = false;
      window.clearInterval(headlineTimer);
      audio.stop();
      engine.dispose();
      engineRef.current = null;
    };
  }, [run, universe, store]);

  const ready = hud !== null;
  // One place decides whether the engine simulates: any overlay pauses it; the garage keeps it drawing.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !ready) return;
    engine.setShowroom(screen?.modal === "garage");
    engine.setPaused(screen !== null);
  }, [screen, ready]);

  const buy = useCallback(
    (item: Item) => {
      if (!store.buy(item, today)) return;
      getAudio().sfx.coin();
      engineRef.current?.applyItem(item);
    },
    [store, today],
  );

  const buyCar = useCallback(
    (id: CarId) => {
      const spec = carSpec(id);
      if (store.buy({ id: `car:${id}`, kind: "car", name: spec.name, blurb: spec.blurb, price: spec.price, level: spec.level, effect: { type: "none" }, stall: "garage" }, today)) getAudio().sfx.fanfare();
    },
    [store, today],
  );

  const claimChallenge = useCallback(
    (index: number) => {
      const paid = store.claimChallenge(index, today);
      if (!paid) return;
      if (paid.up) getAudio().sfx.fanfare();
      else getAudio().sfx.coin();
    },
    [store, today],
  );

  const boxAct = useCallback((move: "jab" | "hook" | "left" | "right") => engineRef.current?.boxAct(move), []);
  const boxGuard = useCallback((down: boolean) => engineRef.current?.setBoxGuard(down), []);
  const leaveRing = useCallback(() => {
    setScreen(null);
    engineRef.current?.leaveRing();
  }, []);

  const buyWear = useCallback(
    (slot: WearSlot | "set", id: string) => {
      const goods = slot === "set" ? OUTFIT_SETS.find((set) => set.id === id) : garmentOf(slot, id);
      if (!goods || goods.id !== id || goods.price <= 0) return;
      if (store.buy({ id: wearId(slot, id), kind: "wear", name: goods.label, blurb: goods.blurb, price: goods.price, level: goods.level, effect: { type: "none" }, stall: "boutique" }, today)) getAudio().sfx.fanfare();
    },
    [store, today],
  );

  const focusShowroom = useCallback((focus: "car" | "character") => engineRef.current?.setShowroomFocus(focus), []);

  const takeJob = useCallback(() => {
    engineRef.current?.takeJob();
    closeScreen();
  }, [closeScreen]);

  const openShop = useCallback(() => {
    engineRef.current?.interact();
  }, []);

  const skip = useCallback(() => {
    const engine = engineRef.current;
    getAudio().stop();
    const partial: RunResult = engine
      ? engine.skip()
      : { score: 0, collected: 0, available: year.total, percent: 0, grade: "C", bestMultiplier: 1, streakLit: 0, caughtBusiestDay: false, bestMonth: null, durationSec: 0, skipped: true };
    onFinish(partial);
  }, [onFinish, year.total]);

  const exit = useCallback(() => {
    getAudio().stop();
    onExit();
  }, [onExit]);

  const togglePause = useCallback(() => setScreen((current) => (current ? null : { modal: "pause", from: "game" })), []);
  const open = useCallback((modal: Modal) => setScreen((current) => ({ modal, from: current?.modal === "pause" ? "pause" : (current?.from ?? "game") })), []);
  const finishRun = useCallback(() => {
    setScreen(null);
    engineRef.current?.setPaused(false);
    engineRef.current?.finish();
  }, []);
  const toggleMute = useCallback(() => getAudio().setMuted(!getAudio().isMuted()), []);
  const dismissCard = useCallback(() => engineRef.current?.clearSelection(), []);
  const controls = useMemo<DriveControls>(
    () => ({
      steer: (value) => engineRef.current?.setTouchSteer(value),
      pedal: (which, down) => engineRef.current?.setTouchPedal(which, down),
      boost: () => engineRef.current?.requestBoost(),
      fire: (down) => engineRef.current?.setTouchFire(down),
      air: () => engineRef.current?.toggleFoot(),
    }),
    [],
  );

  const travel = useCallback((regionId: string, index: number | null) => {
    const engine = engineRef.current;
    // Another island is reached by air: the player arrives over it in the plane and jumps. The same island is instant.
    if (engine && (engine.sameIsland(regionId) ? engine.travelTo(regionId, index) : engine.dropInto(regionId, index))) {
      setLobby([]);
      setScreen(null);
    }
  }, []);

  const driveToHit = useCallback((hit: SearchHit) => travel(hit.regionId, hit.index), [travel]);

  const goAirfield = useCallback((index: number) => {
    if (engineRef.current?.travelToAirfield(index)) {
      setLobby([]);
      setScreen(null);
    }
  }, []);

  const place = lobby.length ? lobby[lobby.length - 1] : null;
  const canTravel = hud ? hud.phase !== "mission" : false;
  // "Drive there" is offered when the place is in a shard that is already in memory.
  const placeHit = useMemo(() => (place && universe ? universe.data.locate(place.kind, place.name) : null), [place, universe]);

  const dailies = useMemo(() => challengeStates(save, today), [save, today]);
  const claimable = dailies.filter((challenge) => challenge.done && !challenge.claimed).length;
  const challengesDone = dailies.filter((challenge) => challenge.done).length;

  const overlays = !result && !lost && universe && hud ? screen : null;
  const modal = overlays?.modal ?? null;
  const airfield = universe && hud ? nearestAirfield(universe.world, hud.x, hud.z) : null;

  return (
    <>
      <div ref={stageRef} className={styles.stage} />
      {!universe || (!hud && !lost) ? (
        <div className={styles.loading}>
          <p className={styles.mono}>Charting the islands and paving the streets with your commits…</p>
        </div>
      ) : null}
      {hud && hud.boxing && universe && !result && !lost && modal === null && !pay ? (
        <BoxingHud
          boxing={hud.boxing}
          coins={save.coins}
          coarse={coarse}
          toast={hud.toast}
          onStart={(tier) => engineRef.current?.startBout(tier)}
          onLeave={leaveRing}
          onAct={boxAct}
          onGuard={boxGuard}
          onPause={togglePause}
        />
      ) : null}
      {hud && !hud.boxing && universe && !result && !lost && modal === null && !pay ? (
        <Hud
          hud={hud}
          world={universe.world}
          palette={palette}
          coarse={coarse}
          muted={muted}
          controls={controls}
          onPause={togglePause}
          onMute={toggleMute}
          onSkip={skip}
          onDismissCard={dismissCard}
          onEnter={() => engineRef.current?.interact()}
          onFoot={() => engineRef.current?.toggleFoot()}
          onMap={() => open("map")}
          onFire={() => engineRef.current?.fire()}
          onTaunt={() => engineRef.current?.taunt()}
          onPhoto={takePhoto}
          onShop={openShop}
          onBox={() => engineRef.current?.enterRing()}
          onToss={() => engineRef.current?.tossCoin()}
          onWeather={(mode) => engineRef.current?.setWeather(mode)}
          onDayTime={(time) => engineRef.current?.setDayTime(time)}
          event={event}
        />
      ) : null}
      {hud && universe && !result && !lost ? (
        <GameGuide hud={hud} coarse={coarse} settings={settings} visible={modal === null && !pay && !hud.boxing} modal={modal} offer={guideOffer} tour={tour} onTour={stepTour} />
      ) : null}
      {pay && overlays ? <Payday report={pay} save={save} event={event} login={run.login} onClose={() => setPay(null)} /> : null}
      {modal === "garage" && !pay ? (
        <Garage
          loadout={loadout}
          first={!started}
          save={save}
          onBuy={buyCar}
          onBuyWear={buyWear}
          boutique={stall?.kind === "boutique" ? stall : null}
          onFocus={focusShowroom}
          onChange={changeLoadout}
          onClose={() => {
            setStarted(true);
            closeScreen();
          }}
        />
      ) : null}
      {modal === "pause" ? (
        <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Paused">
          <section className={`${styles.glass} ${styles.panel} ${styles.pausePanel}`}>
            <p className={styles.mono}>Engine idling · {hud?.district}</p>
            <h2>Paused</h2>
            <p className={styles.lede}>
              {save.coins.toLocaleString("en-US")} coins · {store.level.title}. Finish now to get your grade for the months so far, or look around the world first.
            </p>
            <div className={styles.menu}>
              <button type="button" className={`${styles.btn} ${styles.primary} ${styles.menuWide}`} onClick={togglePause} autoFocus>
                Resume
              </button>
              {hud?.boxing ? (
                <button type="button" className={`${styles.btn} ${styles.secondary} ${styles.menuWide}`} onClick={leaveRing}>
                  {hud.boxing.phase === "lobby" || hud.boxing.phase === "over" ? "Leave the ring" : "Forfeit the bout"}
                </button>
              ) : null}
              <button type="button" className={`${styles.btn} ${styles.secondary} ${styles.menuWide}`} onClick={() => open("challenges")}>
                Daily challenges{claimable ? ` · ${claimable} to claim` : ` · ${challengesDone}/3`}
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={() => open("map")}>
                World map
              </button>
              {airfield !== null && !hud?.boxing ? (
                <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={() => goAirfield(airfield)} disabled={!canTravel} title={canTravel ? undefined : "Unlocks when the month on the clock ends"}>
                  Nearest airfield
                </button>
              ) : null}
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={() => open("directory")}>
                Directory
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={() => open("news")}>
                GitHub Today
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={() => open("saved")}>
                Saved places{saved.length ? ` (${saved.length})` : ""}
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={() => open("garage")}>
                Garage
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={takePhoto}>
                Take a photo
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={() => open("guide")}>
                How to play
              </button>
              <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={finishRun}>
                Finish run
              </button>
              <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={skip}>
                Skip to my wrap
              </button>
              <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={exit}>
                Exit
              </button>
            </div>
            <button type="button" className={systems.switch} role="switch" aria-checked={settings.autoCards} onClick={() => setSetting("autoCards", !settings.autoCards)}>
              <span>
                Auto-show building cards
                <small>{settings.autoCards ? "On: a card opens whenever you are next to a building." : "Off: click or tap a building to see its card. E still walks in."}</small>
              </span>
              <span className={systems.switchTrack} aria-hidden />
            </button>
          </section>
        </div>
      ) : null}
      {modal === "guide" ? <GuidePanel coarse={coarse} tips={settings.tips} onTips={setTips} onReplay={replayTour} onClose={closeScreen} /> : null}
      {modal === "challenges" ? <Challenges save={save} date={today} onClaim={claimChallenge} onClose={closeScreen} /> : null}
      {modal === "directory" && universe ? (
        <Directory data={universe.data} world={universe.world} canTravel={canTravel} onEnter={(target) => openLobby(target)} onDrive={driveToHit} onClose={closeScreen} />
      ) : null}
      {modal === "map" && universe && hud ? (
        <WorldMapView
          world={universe.world}
          data={universe.data}
          palette={palette}
          at={{ x: hud.x, z: hud.z, heading: hud.heading, targetX: hud.targetX, targetZ: hud.targetZ, hasTarget: hud.phase === "roam" }}
          canTravel={canTravel}
          onTravel={(regionId) => travel(regionId, null)}
          onAirfield={goAirfield}
          onClose={closeScreen}
        />
      ) : null}
      {modal === "shop" && stall && hud ? (
        <Shop stall={stall} save={save} health={hud.health} date={today} onBuy={buy} onTakeJob={takeJob} hasJob={hud.job !== null} rewardRange={[35, 150]} onClose={closeScreen} />
      ) : null}
      {modal === "photo" && photo && hud ? (
        <PhotoCard
          image={photo}
          login={run.login}
          caption={`${hud.district}, ${hud.island}`}
          stats={{ coins: save.coins, level: store.level, district: hud.district, weather: hud.weather }}
          onClose={closeScreen}
        />
      ) : null}
      {modal === "news" ? <NewsBoard onClose={closeScreen} onVisit={(target) => openLobby(target)} /> : null}
      {modal === "saved" ? <SavedPlaces onEnter={(target) => openLobby(target)} onClose={closeScreen} /> : null}
      {modal === "lobby" && place ? (
        <Lobby
          key={`${place.kind}:${place.name}`}
          place={place}
          canGoBack={lobby.length > 1}
          onBack={() => setLobby((stack) => (stack.length > 1 ? stack.slice(0, -1) : stack))}
          onClose={closeScreen}
          onVisit={(target) => setLobby((stack) => [...stack, target])}
          onDriveThere={placeHit && canTravel ? () => travel(placeHit.regionId, placeHit.index) : undefined}
        />
      ) : null}
      {lost && !result ? (
        <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Graphics unavailable">
          <section className={`${styles.glass} ${styles.panel}`}>
            <p className={styles.mono}>Signal lost over the islands</p>
            <h2>The city went dark</h2>
            <p className={styles.lede}>This device stopped drawing the 3D scene. Your wrap is safe and ready.</p>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={skip} autoFocus>
                Skip to my wrap
              </button>
              <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={exit}>
                Exit
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {result ? (
        <RunSummary
          result={result}
          year={year}
          onOpen={() => {
            getAudio().stop();
            onFinish(result);
          }}
          onAgain={onRestart}
          onExit={exit}
        />
      ) : null}
    </>
  );
}
