import { AdditiveBlending, Box3, BoxGeometry, Color, CylinderGeometry, DoubleSide, Fog, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { hash2, hashString } from "@/engine/rng";
import { formatDay } from "@/lib/wrap/stats";
import { BOX_TIERS, createBout, stepBout, tellOf, type Bout, type BoxIntent, type BoxMove, type Fighter } from "./boxing";
import { comeback, smallTalk, taunt } from "./dialogue";
import { streetEvent, type BuffId, type ChallengeKind, type Item, type LevelInfo, type SaveStore, type StreetEvent } from "./economy";
import { InputController, type InputAction } from "./input";
import { LOOPS, PITCH, ROAD, routeAt, type Route } from "./layout";
import { carSpec, type CarSpec, type Loadout } from "./loadout";
import { AdaptiveRange, AdaptiveResolution, maxPixelRatio, peakPixelRatio } from "./quality";
import { getSettings } from "./settings";
import { DAY_TIMES, WEATHER_MODES, type AirState, type BoxingHud, type BuildingInfo, type DayTime, type EngineOptions, type GamePhase, type Grade, type HudState, type MonthState, type QualityTier, type RunResult, type StallInfo, type Talk, type WeatherMode } from "./types";
import type { WorldData } from "./world-data";
import type { Region, WorldMap } from "./world-map";
import { createRings, poseBoxer, rivalLook, type Ring } from "./world/boxing";
import { createAircraft, type Aircraft } from "./world/aircraft";
import { createCharacter, type CharacterModel, type Pose } from "./world/character";
import { createChunks, type Building, type Chunks } from "./world/chunks";
import { createCombat } from "./world/combat";
import { Bin, SEASON_OF_MONTH, color, type Shared } from "./world/common";
import { createFountains, type Fountain } from "./world/fountain";
import { createGround } from "./world/ground";
import { createPedestrians, createTraffic, createTrees, foliageColor, pineColor, type TrafficBounds } from "./world/life";
import { createPickups, type Barrier, type Stack } from "./world/pickups";
import { createStalls, type Stall } from "./world/stalls";
import { createVehicle, type Vehicle } from "./world/vehicles";
import { createWeather } from "./world/weather";

const REVERSE_SPEED = 9;
const COMBO_WINDOW = 3.4;
const MAX_MULTIPLIER = 8;
const BOOST_COST = 1 / 3;
const GATE_RADIUS = 7.5;
const NEAR_BUILDING = 11;
const NEAR_ON_FOOT = 5;
const FOOT_RADIUS = 0.5;
const WALK_SPEED = 4.4;
const RUN_SPEED = 8.4;
const CAR_REACH = 4.6;
const TALK_REACH = 3.2;
const LOGIN = /^[\w-]+$/;
const SHOT_COST = 0.2;
const JOB_RADIUS = 8;

/** Flight. Speeds in m/s, heights in metres. */
type AirMode = "none" | "plane" | "fall" | "chute";
const NO_PLANE = -1;
const LEFT_PLANE = -2;
const PLANE_REACH = 7;
/** A parked plane's footprint as circles in its own frame: metres to port, metres toward the nose, radius. */
const PLANE_SOLIDS: readonly (readonly [number, number, number])[] = [
  [0, 1.8, 0.9],
  [0, 0.3, 1.1],
  [0, -1.4, 0.9],
  [0, -3, 0.8],
  [2, 0.35, 0.8],
  [-2, 0.35, 0.8],
  [3.6, 0.35, 0.8],
  [-3.6, 0.35, 0.8],
];
const TAKEOFF_SPEED = 24;
const PLANE_SLOW = 30;
const PLANE_CRUISE = 44;
const PLANE_TOP = 60;
const PLANE_BANK = 0.6;
const CEILING = 220;
const MIN_JUMP = 25;
const FALL_SPEED = 30;
const CHUTE_AUTO = 55;
const DROP_ALTITUDE = 170;
/** A drop pass starts this far short of the target and ends this far beyond it. */
const DROP_RUN = 300;
const DROP_PAST = 90;
const LANDING_RADIUS = 7.5;
const ROOF_PAD = 0.9;
const VALET_LANE = 2.6;
/** Metres from a ring's or a fountain's centre within which a walker can use it. */
const RING_REACH = 6.4;
const FOUNTAIN_REACH = 5.6;
const WISH_COST = 5;
const WISH_COOLDOWN = 20;

type Job = { title: string; sub: string; x: number; z: number; reward: number; timeLeft: number };

function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Git GTA: an open world of islands whose buildings are real repositories and people, with streets paved in
 * the player's contribution graph. Owns the three.js scene, the car and the character, the month missions
 * and scoring. The React layer mounts it, feeds touch input, and renders the HUD and every overlay.
 */
export class GameEngine {
  readonly input: InputController;
  readonly world: WorldMap;
  private readonly data: WorldData;
  private readonly opts: EngineOptions;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 1, 0.5, 1300);
  private readonly bin = new Bin();
  private readonly resolution: AdaptiveResolution;
  private readonly range: AdaptiveRange;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly reducedMotion: boolean;
  private readonly time = { value: 0 };
  private readonly seed: number;

  private readonly chunks: Chunks;
  private readonly ground: ReturnType<typeof createGround>;
  private readonly trees: ReturnType<typeof createTrees>;
  private readonly pedestrians: ReturnType<typeof createPedestrians>;
  private readonly traffic: ReturnType<typeof createTraffic>;
  private readonly pickups: ReturnType<typeof createPickups>;
  private readonly weather: ReturnType<typeof createWeather>;
  private readonly stalls: ReturnType<typeof createStalls>;
  private readonly combat: ReturnType<typeof createCombat>;
  private readonly beacon: Mesh;
  private readonly save: SaveStore;
  private readonly event: StreetEvent;
  private readonly tier: QualityTier;
  private readonly mascot: Mesh;
  private readonly foliageWant = new Color();
  private readonly pineWant = new Color();
  private vehicle: Vehicle;
  private character: CharacterModel;
  private spec: CarSpec;
  private treeVersion = -1;

  private running = false;
  private paused = false;
  private showroom: boolean;
  /** What the showroom camera circles: the car, or the character while the wardrobe is open. */
  private showroomFocus: "car" | "character" = "car";
  /** `orbit` when the character last changed clothes; they turn on the spot from there. */
  private turnFrom = 0;
  private disposed = false;
  private lastTime: number | null = null;
  private hudClock = 0;
  private nearClock = 0;

  /** The car. */
  private x = 0;
  private z = 0;
  private heading = 0;
  private speed = 0;
  private steerSmooth = 0;
  private pitch = 0;
  /** The character, when on foot. */
  private onFoot = false;
  private fx = 0;
  private fz = 0;
  private fHeading = 0;
  private fSpeed = 0;
  private stride = 0;

  private camHeading = 0;
  private camDistance = 9.5;
  private camHeight = 4.8;
  private boost = 0.34;
  private boostTimer = 0;
  private boostWasHeld = false;
  private bumpCooldown = 0;
  private shake = 0;
  private portrait = false;
  private orbit = 0.6;
  private trafficBounds: TrafficBounds = { i0: 0, i1: 0, j0: 0, j1: 0 };

  private phase: GamePhase = "roam";
  private step = 0;
  private month = 0;
  private route: Route;
  private stacks: Stack[] = [];
  private barriers: Barrier[] = [];
  private timeLeft = 0;
  private monthCollected = 0;
  private readonly monthStates: MonthState[];
  private readonly monthGot = new Array<number>(12).fill(0);
  private doneTimer = 0;
  private finished = false;

  private score = 0;
  private chain = 0;
  private multiplier = 1;
  private bestMultiplier = 1;
  private comboTimer = 0;
  private collected = 0;
  private streakLit = 0;
  private caughtBusiest = false;
  private runTime = 0;

  private toast: HudState["toast"] = null;
  private toastUntil = 0;
  private toastCounter = 0;
  private nearby: Building | null = null;
  private pinned: Building | null = null;
  private dismissed: Building | null = null;
  private pinnedUntil = 0;
  private pendingPin: { region: number; index: number; until: number } | null = null;
  private talk: Talk | null = null;
  /** The freshest billboard headline, for passers-by to mention. */
  private headline: string | null = null;

  private weatherMode: WeatherMode = "auto";
  private dayTime: DayTime = "auto";
  private lightsOn = false;
  private health = 1;
  private charge = 1;
  private fireCooldown = 0;
  private aimTimer = 0;
  private hurtTimer = 0;
  private cheerTimer = 0;
  /** Seconds of safety after a wipeout. */
  private shield = 0;
  private heat = 0;
  private heatTimer = 0;
  private readonly buffs = new Map<BuffId, number>();
  private nearStall: Stall | null = null;
  private job: Job | null = null;
  private tauntCounter = 0;
  private readonly player = { x: 0, z: 0, radius: 0.5, onFoot: false, speed: 0 };
  private readonly landSpot = { x: 0, z: 0 };

  /** Boxing rings, wishing fountains and daily challenges; their methods have sections of their own below. */
  private readonly rings: ReturnType<typeof createRings>;
  private readonly fountains: ReturnType<typeof createFountains>;
  private readonly today = new Date();
  private nearRing: Ring | null = null;
  private nearFountain: Fountain | null = null;
  private wishCooldown = 0;
  /** Non-null while the player is in a ring. `bout` is null until the first bell. */
  private inRing: { ring: Ring; bout: Bout | null; tier: number; settled: boolean; prize: number } | null = null;
  private rival: CharacterModel | null = null;
  private rivalTier = -1;
  /** How both boxers stand while no bout is on. */
  private readonly ready: Fighter = createBout(0).player;
  private readonly boxIntent: BoxIntent = { punch: null, dodge: 0, block: false };
  private readonly boxHeld = { jab: false, hook: false, dodge: 0 };
  private readonly boxTouch: BoxIntent = { punch: null, dodge: 0, block: false };

  private readonly look = new Vector3();
  private readonly ndc = new Vector2();
  private readonly raycaster = new Raycaster();
  private readonly box = new Box3();
  private readonly hit = new Vector3();
  private readonly spot = { x: 0, z: 0 };

  constructor(opts: EngineOptions) {
    this.opts = opts;
    this.world = opts.world;
    this.data = opts.data;
    const { container, palette, plan } = opts;
    const tier = opts.tier ?? "high";
    this.tier = tier;
    this.save = opts.save;
    this.event = streetEvent(new Date());
    this.reducedMotion = opts.reducedMotion ?? false;
    this.showroom = opts.showroom ?? false;
    this.seed = hashString(`${opts.login.toLowerCase()}:${plan.year}`);

    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none";
    container.appendChild(this.canvas);
    const ratio = maxPixelRatio(tier);
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: tier === "high" && ratio < 1.5, powerPreference: "high-performance", alpha: false, stencil: false });
    this.renderer.setPixelRatio(ratio);
    this.resolution = new AdaptiveResolution(ratio, tier === "low" ? 0.6 : 0.75, peakPixelRatio(tier));
    this.range = new AdaptiveRange(tier);
    this.canvas.addEventListener("webglcontextlost", this.onContextLost);

    const shared: Shared = { bin: this.bin, palette, fonts: opts.fonts, tier, reducedMotion: this.reducedMotion, seed: this.seed };
    const fogFar = tier === "low" ? 190 : 270;
    this.weather = createWeather(shared, this.scene, fogFar);
    this.ground = createGround(shared, opts.year, this.world, this.renderer.capabilities.getMaxAnisotropy());
    this.chunks = createChunks(shared, this.world, this.data, this.renderer, fogFar * 1.1);
    this.trees = createTrees(shared, this.time, tier === "low" ? 700 : 1700);
    this.pedestrians = createPedestrians(shared, (bx, bz) => this.world.islandOfBlock(bx, bz) !== null);
    this.traffic = createTraffic(shared, () => this.trafficBounds);
    this.pickups = createPickups(shared);
    this.stalls = createStalls(shared, (bx, bz) => this.world.islandOfBlock(bx, bz) !== null);
    this.combat = createCombat(shared);
    this.aircraft = createAircraft(shared, this.world);
    this.scene.add(this.aircraft.group);
    this.rings = createRings(shared, this.world);
    this.fountains = createFountains(shared, this.world);
    this.weather.onThunder = () => {
      if (!this.live()) return;
      this.opts.onEvent?.({ type: "thunder" });
      if (!this.reducedMotion) this.shake = Math.max(this.shake, 0.25);
    };
    this.beacon = new Mesh(
      new CylinderGeometry(2.4, 2.4, 70, 18, 1, true).translate(0, 35, 0),
      new MeshBasicMaterial({ color: color(palette.accents[0]), transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false }),
    );
    this.beacon.visible = false;
    this.bin.addTree(this.beacon);

    this.spec = carSpec(opts.loadout.car);
    this.vehicle = createVehicle(opts.loadout.car, opts.loadout.paint, palette.dark, tier === "low");
    this.character = createCharacter(opts.loadout.character);
    this.character.setArmed(false);
    this.mascot = new Mesh(new BoxGeometry(0.62, 0.62, 0.62), new MeshBasicMaterial({ color: color(palette.heat[3]) }));
    this.bin.addTree(this.mascot);
    this.vehicle.group.add(this.mascot);

    this.scene.add(this.weather.group, this.ground.group, this.chunks.group, this.trees.group, this.pedestrians.mesh, this.traffic.mesh, this.pickups.group, this.stalls.group, this.combat.group, this.beacon, this.vehicle.group, this.character.group);

    this.scene.add(this.rings.group, this.fountains.group);

    const start = this.world.regionSpawn(this.world.regions[0]);
    this.x = start.x;
    this.z = start.z;
    this.heading = start.heading;
    this.camHeading = start.heading;
    this.updateBounds();

    this.monthStates = Array.from({ length: 12 }, (_, month): MonthState => (plan.order.includes(month) ? 0 : 4));
    this.month = plan.order[0];
    this.route = this.routeNear(this.x, this.z, this.heading);
    this.enterMonth();
    this.trees.foliageMaterial.color.copy(this.foliageWant);
    this.trees.pineMaterial.color.copy(this.pineWant);

    this.input = new InputController(container, this.onAction, (clientX, clientY) => this.pick(clientX, clientY));
    this.resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.resize());
    this.resizeObserver?.observe(container);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.resize();
    if (document.fonts) {
      document.fonts.ready
        .then(() => {
          if (this.disposed) return;
          this.chunks.refreshSigns();
          this.pickups.refresh();
        })
        .catch(() => undefined);
    }
    if (!this.showroom) this.greet();
    this.chunks.update(1, this.x, this.z, true);
    this.placeActors(0);
    this.placeCamera(1, true);
  }

  /* ---------------- public API ---------------- */

  start() {
    if (this.disposed || this.running) return;
    this.running = true;
    this.syncLoop();
    this.emitHud();
  }

  setPaused(paused: boolean) {
    if (this.disposed || this.finished || this.paused === paused) return;
    this.paused = paused;
    this.input.reset();
    this.syncLoop();
    this.emitHud();
  }

  get isPaused() {
    return this.paused;
  }

  /** The garage: the world keeps drawing with the camera circling the car, but nothing moves. */
  setShowroom(on: boolean) {
    if (this.disposed || this.showroom === on) return;
    const first = this.showroom && !on && this.runTime === 0;
    this.showroom = on;
    this.input.reset();
    if (!on) {
      this.placeActors(0);
      this.placeCamera(1, true);
      if (first) this.greet();
    }
    this.syncLoop();
    this.emitHud();
  }

  /** The wardrobe frames the character instead of the car. */
  setShowroomFocus(focus: "car" | "character") {
    if (this.disposed) return;
    this.showroomFocus = focus;
    this.turnFrom = this.orbit;
  }

  setLoadout(loadout: Loadout) {
    if (this.disposed) return;
    this.turnFrom = this.orbit;
    this.vehicle.group.remove(this.mascot);
    this.scene.remove(this.vehicle.group, this.character.group);
    this.vehicle.dispose();
    this.character.dispose();
    this.spec = carSpec(loadout.car);
    this.vehicle = createVehicle(loadout.car, loadout.paint, this.opts.palette.dark, this.tier === "low");
    this.character = createCharacter(loadout.character);
    this.character.setArmed(this.onFoot && !this.inRing);
    this.vehicle.setLights(this.lightsOn);
    this.vehicle.group.add(this.mascot);
    this.scene.add(this.vehicle.group, this.character.group);
    this.speed = Math.min(this.speed, this.spec.topSpeed);
    this.placeActors(0);
    if (this.paused && !this.showroom) this.renderer.render(this.scene, this.camera);
  }

  setTouchSteer(value: number) {
    this.input.touch.steer = Math.max(-1, Math.min(1, value));
  }

  setTouchPedal(which: "gas" | "brake", down: boolean) {
    this.input.touch[which] = down;
  }

  requestBoost() {
    this.input.requestBoost();
  }

  clearSelection() {
    // With cards on click only, the building beside the player stays available to E after its card is closed.
    const auto = getSettings().autoCards;
    this.dismissed = auto ? (this.pinned ?? this.nearby) : null;
    this.pinned = null;
    if (auto) this.nearby = null;
    this.emitHud();
  }

  /** Walk into the building in front of the player, or follow up on a chat. */
  interact() {
    if (!this.live()) return;
    if (this.flightInteract()) return;
    const site = this.site;
    if (site) {
      if (site === "ring") this.enterRing();
      else this.tossCoin();
      return;
    }
    const info = this.info(this.pinned ?? this.nearby);
    const stall = this.nearStall;
    if (stall && (this.onFoot || !info)) {
      this.opts.onEvent?.({ type: "door" });
      this.opts.onRequest?.({ type: "shop", stall: { id: stall.id, kind: stall.kind, name: stall.name } });
    } else if (info) {
      this.opts.onEvent?.({ type: "door" });
      this.opts.onRequest?.({ type: "enter", info });
    } else if (this.talk?.login) {
      this.opts.onRequest?.({ type: "profile", login: this.talk.login });
    }
  }

  /** Get out of the car, or back in when standing next to it. */
  toggleFoot() {
    if (!this.live() || this.phase === "done") return;
    if (this.flightToggle()) {
      this.emitHud();
      return;
    }
    if (!this.onFoot) {
      if (Math.abs(this.speed) > 4) {
        this.say("Slow down first", "Stop the car to step out.", 1.8);
        return;
      }
      this.speed = 0;
      const side = this.spec.radius + 1.1;
      this.fx = this.x - Math.cos(this.heading) * side;
      this.fz = this.z + Math.sin(this.heading) * side;
      this.fHeading = this.heading;
      this.fSpeed = 0;
      this.onFoot = true;
      this.character.setArmed(true);
      this.settleFoot();
      this.say("On foot", "Space fires your zapper at bugs. Walk up to a stall or a door and press E.", 3.4);
    } else if (Math.hypot(this.fx - this.x, this.fz - this.z) <= CAR_REACH) {
      this.onFoot = false;
      this.character.setArmed(false);
      this.talk = null;
    } else {
      this.say("The car is parked", `${Math.round(Math.hypot(this.fx - this.x, this.fz - this.z))} m back. Walk to it to drive again.`, 2.4);
    }
    this.input.reset();
    this.emitHud();
  }

  /** False while a month's clock is running: finish the loop first. */
  get canTravel() {
    return !this.finished && this.phase !== "mission";
  }

  /** Fast travel: puts the car on the street by a region's plaza, or by one entry's building. */
  travelTo(regionId: string, entryIndex: number | null = null): boolean {
    if (this.disposed || !this.canTravel) return false;
    const region = this.world.region(regionId);
    if (!region) return false;
    this.leaveRing();
    const lot = entryIndex === null ? null : this.world.lotSpawn(region, entryIndex);
    const at = lot ?? this.world.regionSpawn(region);
    this.stowFlight();
    this.x = at.x;
    this.z = at.z;
    this.heading = at.heading;
    this.camHeading = at.heading;
    this.speed = 0;
    this.onFoot = false;
    this.character.setArmed(false);
    this.talk = null;
    this.nearStall = null;
    this.nearby = null;
    this.pinned = null;
    this.dismissed = null;
    this.pendingPin = lot && entryIndex !== null ? { region: region.index, index: entryIndex, until: this.time.value + 12 } : null;
    this.world.constrain(this.x, this.z, 1.8, this.spot);
    this.x = this.spot.x;
    this.z = this.spot.z;
    this.updateBounds();
    if (this.phase === "roam") {
      this.route = this.routeNear(this.x, this.z, this.heading);
      this.layMonth();
    }
    this.chunks.update(1, this.x, this.z, true);
    this.say(`Welcome to ${region.source.title}`, entryIndex !== null && !lot ? "That address has no building here yet, so this is the plaza." : this.world.islands[region.island].name, 3);
    this.placeActors(0);
    this.placeCamera(1, true);
    if (this.paused || this.showroom) this.renderer.render(this.scene, this.camera);
    this.emitHud();
    return true;
  }

  /* ---------------- weather, zapper, shops, jobs ---------------- */

  setWeather(mode: WeatherMode) {
    if (this.disposed) return;
    this.weatherMode = mode;
    this.weather.setMode(mode);
    this.emitHud();
  }

  setDayTime(time: DayTime) {
    if (this.disposed) return;
    this.dayTime = time;
    this.weather.setDayTime(time);
    this.emitHud();
  }

  setTouchFire(down: boolean) {
    this.input.touch.fire = down;
  }

  /** One shot of the zapper. On foot only; aims at the nearest bug that is roughly ahead. */
  fire() {
    if (!this.live() || this.phase === "done") return;
    if (!this.onFoot) {
      this.say("Step out to zap", "The zapper works on foot. In the car, just run the bugs over.", 2);
      return;
    }
    if (this.fireCooldown > 0 || this.charge < SHOT_COST) return;
    let heading = this.fHeading;
    let bestD = 26;
    for (const bug of this.combat.bugs) {
      if (!bug.alive) continue;
      const dx = bug.x - this.fx;
      const dz = bug.z - this.fz;
      const d = Math.hypot(dx, dz);
      if (d >= bestD || d < 0.3) continue;
      const aim = Math.atan2(dx, dz);
      if (Math.abs(wrapAngle(aim - this.fHeading)) > 0.5) continue;
      bestD = d;
      heading = aim;
    }
    this.combat.fire(this.fx + Math.sin(heading) * 0.6, this.fz + Math.cos(heading) * 0.6, heading, this.save.has("zapper-2") ? 2 : 1);
    this.charge -= SHOT_COST;
    this.fireCooldown = 0.24;
    this.aimTimer = 0.5;
    this.opts.onEvent?.({ type: "shoot" });
  }

  /** Shout something rude about someone's code. Anyone in earshot answers back. */
  taunt() {
    if (!this.live() || this.phase === "done") return;
    this.tauntCounter += 1;
    const line = taunt(this.tauntCounter * 3 + (this.seed % 7));
    let heard = false;
    for (const walker of this.pedestrians.walkers) {
      if (!walker.placed || walker.down > 0 || Math.hypot(walker.x - this.px, walker.z - this.pz) > 10) continue;
      walker.hold = 1.8;
      heard = true;
    }
    this.cheerTimer = 0.9;
    this.say(`“${line}”`, heard ? `Passer-by: “${comeback(this.tauntCounter * 5 + 1)}”` : "Nobody was close enough to hear that.", 3.2);
    this.emitHud();
  }

  /** Food and drink take effect the moment they are bought. Gear is read from the save when needed. */
  applyItem(item: Item) {
    if (this.disposed) return;
    const effect = item.effect;
    if (effect.type === "heal") {
      this.health = Math.min(1, this.health + effect.amount);
      if (item.id === "chai") this.boost = 1;
    } else if (effect.type === "boost") {
      this.boost = 1;
    } else if (effect.type === "buff") {
      this.buffs.set(effect.buff, effect.seconds);
    }
    this.cheerTimer = 1;
    this.say(item.name, item.kind === "food" ? "Just what you needed." : "Yours to keep. It is already working.", 2.4);
    this.emitHud();
  }

  get hasJob() {
    return this.job !== null;
  }

  /** Takes a pull-request delivery from a PR desk. Returns why not, or null when the job is on. */
  takeJob(): string | null {
    const refuse = (reason: string) => {
      this.say("No job right now", reason, 2.8);
      return reason;
    };
    if (this.disposed || this.finished) return "The run is over.";
    if (this.job) return refuse("Finish your current job first.");
    if (this.phase === "mission") return refuse("Finish the month loop first.");
    const region = this.world.regionAt(this.px, this.pz) ?? this.world.regionOfBlock(Math.floor(this.px / PITCH), Math.floor(this.pz / PITCH)) ?? this.world.regions[0];
    const rows = this.data.peek(region.source.id);
    const pool = Math.max(1, Math.min(region.built, rows ? rows.length : region.built));
    let best: { x: number; z: number; d: number; index: number } | null = null;
    for (let tries = 0; tries < 24; tries += 1) {
      const index = Math.floor(Math.random() * pool);
      const spot = this.world.lotSpawn(region, index);
      if (!spot) continue;
      const d = Math.hypot(spot.x - this.px, spot.z - this.pz);
      if (d < 60) continue;
      // Prefer a decent drive that is not across the whole island.
      const score = Math.abs(d - 260);
      if (!best || score < Math.abs(best.d - 260)) best = { x: spot.x, z: spot.z, d, index };
    }
    if (!best) return refuse("No reviews are waiting in this district. Try another PR desk.");
    const entry = rows ? rows[best.index] : null;
    const name = entry ? entry.name : region.source.title;
    const reward = Math.round(25 + best.d / 6);
    this.job = { title: `PR #${100 + Math.floor(Math.random() * 9000)} · ${name}`, sub: "Deliver the review to its building before it goes stale.", x: best.x, z: best.z, reward, timeLeft: best.d / 8 + 30 };
    this.beacon.position.set(best.x, 0, best.z);
    this.beacon.visible = true;
    this.opts.onEvent?.({ type: "job", done: false });
    this.say("Pull request picked up", `${name} · ${Math.round(best.d)} m away · ${reward} coins on delivery`, 3.6);
    this.emitHud();
    return null;
  }

  /** Draws a frame and returns it as a PNG, for the photo card. */
  snapshot(): Promise<Blob | null> {
    if (this.disposed) return Promise.resolve(null);
    // The guide arrow is a HUD aid, not part of the picture.
    const arrow = this.pickups.arrow;
    const shown = arrow.visible;
    arrow.visible = false;
    this.renderer.render(this.scene, this.camera);
    arrow.visible = shown;
    return new Promise((resolve) => this.canvas.toBlob(resolve, "image/png"));
  }

  /** Headlines for the in-world billboards. */
  setHeadlines(lines: string[]) {
    if (this.disposed) return;
    this.headline = lines[0] ?? null;
    this.chunks.setHeadlines(lines);
  }

  /** Streaming counters, for debugging and tests. */
  get stats() {
    const info = this.renderer.info;
    return { ...this.chunks.stats, calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, shards: this.data.loadedCount };
  }

  /** Ends the run now and reports it through onFinish (the "Finish run" button). */
  finish() {
    if (this.disposed || this.finished) return;
    this.leaveRing();
    this.conclude();
  }

  /** Result so far, flagged as skipped. Does not call onFinish. */
  skip(): RunResult {
    return this.result(true);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    this.renderer.setAnimationLoop(null);
    this.input.dispose();
    this.resizeObserver?.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.vehicle.dispose();
    this.character.dispose();
    this.rival?.dispose();
    this.bin.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  /* ---------------- loop ---------------- */

  /** True while the street game takes input: not paused, not in the garage, not over, and not in a boxing ring. */
  private live() {
    return this.awake() && !this.inRing;
  }

  private awake() {
    return !this.disposed && !this.paused && !this.showroom && !this.finished;
  }

  private syncLoop() {
    this.lastTime = null;
    const on = this.running && (!this.paused || this.showroom);
    this.renderer.setAnimationLoop(on ? this.onFrame : null);
  }

  private onAction = (action: InputAction) => {
    if (action === "menu") {
      this.opts.onRequest?.({ type: "menu" });
      return;
    }
    if (!this.live()) return;
    if (action === "map") this.opts.onRequest?.({ type: "map" });
    else if (action === "foot") this.toggleFoot();
    else if (action === "photo") this.opts.onRequest?.({ type: "photo" });
    else if (action === "taunt") this.taunt();
    else if (action === "weather") {
      const at = WEATHER_MODES.findIndex((mode) => mode.id === this.weatherMode);
      const next = WEATHER_MODES[(at + 1) % WEATHER_MODES.length];
      this.setWeather(next.id);
      this.say(`Weather: ${next.label}`, "V changes the weather, N the time of day.", 1.8);
    } else if (action === "daytime") {
      const at = DAY_TIMES.findIndex((time) => time.id === this.dayTime);
      const next = DAY_TIMES[(at + 1) % DAY_TIMES.length];
      this.setDayTime(next.id);
      this.say(`Time of day: ${next.label}`, "V changes the weather, N the time of day.", 1.8);
    } else this.interact();
  };

  private onVisibility = () => {
    if (document.hidden && !this.paused && !this.showroom && !this.finished) this.opts.onRequest?.({ type: "menu" });
  };

  private onContextLost = (event: Event) => {
    event.preventDefault();
    this.renderer.setAnimationLoop(null);
    this.opts.onContextLost?.();
  };

  private resize() {
    if (this.disposed) return;
    const width = Math.max(1, this.opts.container.clientWidth);
    const height = Math.max(1, this.opts.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.portrait = height > width;
    this.camera.fov = this.portrait ? 72 : 58;
    this.camera.updateProjectionMatrix();
    if (this.paused || !this.running) this.renderer.render(this.scene, this.camera);
  }

  private get px() {
    return this.flying ? this.ax : this.onFoot ? this.fx : this.x;
  }

  private get pz() {
    return this.flying ? this.az : this.onFoot ? this.fz : this.z;
  }

  private get pHeading() {
    return this.flying ? this.aHeading : this.onFoot ? this.fHeading : this.heading;
  }

  private onFrame = (timeMs: number) => {
    if (this.disposed) return;
    const last = this.lastTime;
    this.lastTime = timeMs;
    const frameMs = last === null ? 16.7 : timeMs - last;
    // Slow frames are simulated in several short steps so a struggling device still plays in real time.
    const dt = Math.min(0.25, Math.max(0.001, frameMs / 1000));
    const ratio = last === null ? null : this.resolution.sample(frameMs);
    if (ratio !== null) this.renderer.setPixelRatio(ratio);
    // Under sustained load with no resolution left to drop, the fog and the streaming radius close in a little.
    const range = last === null ? null : this.range.sample(frameMs, this.resolution.atFloor);
    if (range !== null) {
      this.weather.setRange(range);
      this.chunks.setRange(range);
    }

    if (this.showroom) {
      this.time.value += dt;
      this.streamWorld(dt);
      if (!this.reducedMotion) this.orbit += dt * 0.35;
      this.placeActors(0);
      // The wardrobe circles the character from close up; the garage circles the car.
      const dressing = this.showroomFocus === "character";
      const tx = dressing ? this.character.group.position.x : this.x;
      const tz = dressing ? this.character.group.position.z : this.z;
      let r = dressing ? (this.portrait ? 4.8 : 3.4) : Math.min(8, this.vehicle.length * 2 + 3.2) + (this.portrait ? 2 : 0);
      const ox = Math.sin(this.heading + this.orbit);
      const oz = Math.cos(this.heading + this.orbit);
      for (let tries = 0; tries < 3 && this.insideBuilding(tx + ox * r, tz + oz * r, 2.6); tries += 1) r *= 0.7;
      this.camera.position.set(tx + ox * r, dressing ? (this.portrait ? 2.5 : 1.7) : this.portrait ? 3.4 : 2.6, tz + oz * r);
      // On a phone the garage sheet covers the lower half, so the car is framed in the upper half.
      this.look.set(tx, dressing ? (this.portrait ? -0.5 : 1.05) : this.portrait ? -2.4 : 1, tz);
      this.camera.lookAt(this.look);
      this.stalls.update(dt, this.time.value, tx, tz);
      this.rings.update(this.time.value, this.x, this.z, null);
      if (this.fountains.update(dt, this.time.value, this.x, this.z)) this.bless();
      this.weather.update(dt, this.time.value, this.camera.position);
      this.syncSky();
      this.ground.update(this.time.value, this.camera.position.x, this.camera.position.z);
      this.renderer.render(this.scene, this.camera);
      this.hudClock += dt;
      if (this.hudClock > 0.25) {
        this.hudClock = 0;
        this.emitHud();
      }
      return;
    }

    if (this.inRing) {
      this.boxFrame(dt);
      return;
    }

    const steps = Math.ceil(dt / 0.04);
    const stepDt = dt / steps;
    if (!this.finished) this.runTime += dt;
    let travelled = 0;
    for (let i = 0; i < steps; i += 1) {
      this.time.value += stepDt;
      if (this.air !== "none") {
        this.fly(stepDt);
        continue;
      }
      if (this.onFoot) {
        this.walk(stepDt);
        this.collideFoot();
      } else {
        const before = this.speed;
        this.drive(stepDt);
        travelled += this.speed * stepDt;
        this.pitch += ((before - this.speed) * 0.012 - this.pitch) * Math.min(1, stepDt * 8);
        this.collide(this.time.value);
      }
      this.play(stepDt, this.time.value);
    }
    const time = this.time.value;

    this.streamWorld(dt);
    this.pedestrians.update(dt, time, this.px, this.pz, this.x, this.z, this.onFoot ? 0 : this.speed);
    this.traffic.update(dt, this.px, this.pz);
    this.pickups.update(time, this.phase === "mission");
    this.stalls.update(dt, time, this.px, this.pz);
    this.rings.update(time, this.px, this.pz, null);
    if (this.fountains.update(dt, time, this.px, this.pz)) this.bless();
    this.wishCooldown = Math.max(0, this.wishCooldown - dt);
    this.fight(dt);
    this.tickJob(dt, time);
    this.tickStatus(dt);
    this.updateArrow(time);
    this.tickFlight(dt, time);

    const lerp = 1 - Math.exp(-dt * 1.2);
    this.trees.foliageMaterial.color.lerp(this.foliageWant, lerp);
    this.trees.pineMaterial.color.lerp(this.pineWant, lerp);
    this.placeActors(travelled);

    this.placeCamera(dt, false);
    this.weather.update(dt, time, this.camera.position);
    this.syncSky();
    this.ground.update(time, this.camera.position.x, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);

    this.nearClock += dt;
    if (this.nearClock > 0.2) {
      this.nearClock = 0;
      this.updateBounds();
      this.findNearby(time);
      this.findTalk();
      const stall = this.stalls.nearest(this.px, this.pz, this.onFoot ? 3.8 : 7.5);
      this.nearStall = !this.onFoot && Math.abs(this.speed) > 6 ? null : stall;
      this.scanFlight();
      const walking = this.onFoot && this.air === "none";
      this.nearRing = walking ? this.rings.nearest(this.fx, this.fz, RING_REACH) : null;
      this.nearFountain = walking ? this.fountains.nearest(this.fx, this.fz, FOUNTAIN_REACH) : null;
    }
    if (this.toast && time > this.toastUntil) this.toast = null;
    this.hudClock += dt;
    if (this.hudClock > (this.tier === "low" ? 0.15 : 0.1)) {
      this.hudClock = 0;
      this.emitHud();
    }
    if (this.phase === "done" && !this.finished) {
      this.doneTimer -= dt;
      if (this.doneTimer <= 0) this.conclude();
    }
  };

  private streamWorld(dt: number) {
    this.chunks.update(dt, this.px, this.pz);
    if (this.chunks.treeVersion !== this.treeVersion) {
      this.treeVersion = this.chunks.treeVersion;
      this.trees.refill(this.chunks);
    }
  }

  /** Car lights follow the darkness of the sky; wet streets follow the rain. */
  private syncSky() {
    const lights = this.weather.dark > 0.4;
    if (lights !== this.lightsOn) {
      this.lightsOn = lights;
      this.vehicle.setLights(lights);
    }
    this.ground.setWet(this.weather.wet);
    this.chunks.setNight(this.weather.dark);
    this.airSky();
  }

  private isBlocked = (x: number, z: number) => this.insideBuilding(x, z, 1) || this.world.constrain(x, z, 0.3, this.landSpot);

  /** Coins and XP, with the street event and the focus buff applied to XP. */
  private gain(coins: number, xp: number, stat?: "bugs" | "jobs" | "knockouts") {
    const up = this.save.earn(coins, xp * this.event.xpBoost * (this.buffs.has("focus") ? 2 : 1), stat);
    if (coins > 0) this.opts.onEvent?.({ type: "coin" });
    if (up) {
      this.cheerTimer = 1.4;
      this.opts.onEvent?.({ type: "levelup" });
      this.say(`Level ${up.level}: ${up.title}`, `+${up.reward} coins. New gear and cars may have unlocked. Check the stalls and the garage.`, 4);
    }
  }

  private fight(dt: number) {
    const base = (this.tier === "low" ? 3 : 6) * this.event.bugBoost + this.heat * 2;
    this.combat.setTarget(this.phase === "done" ? 0 : Math.round(base));
    const p = this.player;
    p.x = this.px;
    p.z = this.pz;
    p.onFoot = this.onFoot;
    p.radius = this.onFoot ? FOOT_RADIUS : this.spec.radius;
    p.speed = this.onFoot ? this.fSpeed : this.speed;
    const tick = this.combat.update(dt, this.time.value, p, this.pedestrians.walkers, this.isBlocked);
    if (tick.hits > 0) this.opts.onEvent?.({ type: "hit" });
    if (tick.kills > 0) {
      const coins = Math.round(tick.bounty * this.event.bountyBoost);
      this.score += coins * 10;
      this.opts.onEvent?.({ type: "kill" });
      this.gain(coins, tick.kills * 12, "bugs");
      this.say(tick.kills > 1 ? `${tick.kills} bugs squashed` : "Bug squashed", `+${coins} coins bounty`, 1.6);
      this.challenge("bugs", tick.kills);
    }
    if (tick.hurt > 0 && this.onFoot && this.shield <= 0) {
      this.health -= tick.hurt * (this.save.has("vest") ? 0.6 : 1);
      this.hurtTimer = 0.4;
      if (!this.reducedMotion) this.shake = Math.max(this.shake, 0.3);
      this.opts.onEvent?.({ type: "hurt" });
      if (this.health <= 0) this.wipeout();
    }
    for (const index of tick.walkersHit) {
      this.pedestrians.knock(index);
      this.heat = Math.min(3, this.heat + 1);
      this.heatTimer = 25;
      const fine = this.save.fine(5);
      this.save.earn(0, 0, "knockouts");
      this.opts.onEvent?.({ type: "knockout" });
      this.say("That was a bystander!", `${fine ? `Fined ${fine} coins. ` : ""}Heat ${this.heat}/3: more bugs are on their way.`, 2.8);
    }
  }

  private wipeout() {
    const lost = this.save.fine(Math.min(150, Math.round(this.save.get().coins * 0.1)));
    this.health = 1;
    this.shield = 4;
    this.heat = 0;
    this.onFoot = false;
    this.character.setArmed(false);
    this.talk = null;
    this.input.reset();
    this.crash(0.8);
    this.say("Rolled back!", `The bugs got you, so you came round in your car.${lost ? ` Lost ${lost} coins.` : ""} A chai restores health.`, 4.5);
  }

  private tickJob(dt: number, time: number) {
    const job = this.job;
    if (!job) return;
    this.beacon.scale.setScalar(this.reducedMotion ? 1 : 1 + Math.sin(time * 3) * 0.08);
    job.timeLeft -= dt;
    if (this.air === "none" && Math.hypot(job.x - this.px, job.z - this.pz) < JOB_RADIUS) {
      this.job = null;
      this.beacon.visible = false;
      this.score += job.reward * 10;
      this.cheerTimer = 1.4;
      this.opts.onEvent?.({ type: "job", done: true });
      this.gain(job.reward, 40, "jobs");
      this.say("Pull request merged!", `${job.title} · +${job.reward} coins`, 3.4);
      this.challenge("jobs");
    } else if (job.timeLeft <= 0) {
      this.job = null;
      this.beacon.visible = false;
      this.say("The PR went stale", "The review timed out. Pick up another at any PR desk.", 3.2);
    }
  }

  private tickStatus(dt: number) {
    this.charge = Math.min(1, this.charge + dt * (this.save.has("rapid") ? 0.5 : 0.25));
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.aimTimer = Math.max(0, this.aimTimer - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    this.shield = Math.max(0, this.shield - dt);
    if (this.heat > 0) {
      this.heatTimer -= dt;
      if (this.heatTimer <= 0) {
        this.heat -= 1;
        this.heatTimer = 25;
      }
    }
    for (const [id, left] of this.buffs) {
      if (left - dt <= 0) this.buffs.delete(id);
      else this.buffs.set(id, left - dt);
    }
    // Catching your breath: health creeps back when no bug is close.
    if (this.health < 1 && this.combat.near(this.px, this.pz, 18) === 0) this.health = Math.min(1, this.health + dt * 0.012);
  }

  private updateBounds() {
    const island = this.world.islandAt(this.px, this.pz);
    this.trafficBounds = { i0: island.bx0, i1: island.bx0 + island.w, j0: island.bz0, j1: island.bz0 + island.h };
  }

  /** Puts the car, the mascot and the character where the simulation says they are. */
  private placeActors(travelled: number) {
    const still = this.reducedMotion;
    const time = this.time.value;
    const v = this.vehicle;
    v.group.position.set(this.x, 0, this.z);
    v.group.rotation.y = this.heading;
    const steer = this.onFoot || this.showroom || this.air !== "none" ? 0 : this.input.steer;
    this.steerSmooth += (steer - this.steerSmooth) * 0.25;
    const lean = Math.min(1, Math.abs(this.speed) / 20);
    // Positive roll tips the roof toward the driver's right, which is where a right turn (steer > 0) goes.
    const roll = still ? 0 : this.steerSmooth * lean * (v.leans ? 0.3 : -0.07);
    v.animate(travelled, this.steerSmooth, roll, still ? 0 : Math.max(-0.05, Math.min(0.05, this.pitch)));
    v.setBraking(!this.onFoot && !this.showroom && this.air === "none" && this.input.throttle < 0);
    v.setBoosting(!this.onFoot && !this.showroom && this.boostTimer > 0);
    this.mascot.visible = v.roof > 0;
    this.mascot.position.set(0, v.roof + 0.42 + (still ? 0 : Math.sin(time * 4) * 0.06), -0.25);
    this.mascot.rotation.y = still ? 0 : time * 2;

    const c = this.character;
    let pose: Pose = "idle";
    if (this.showroom) {
      c.group.visible = true;
      const side = this.spec.radius + 1.3;
      const dressing = this.showroomFocus === "character";
      // Trying clothes on at a boutique happens where the player stands; in the garage, beside the car.
      if (dressing && this.onFoot) c.group.position.set(this.fx, 0, this.fz);
      else c.group.position.set(this.x - Math.cos(this.heading) * side, 0, this.z + Math.sin(this.heading) * side);
      // They face the camera, and in the wardrobe turn slowly on the spot so the back shows too.
      c.group.rotation.set(0, this.heading + this.orbit + (dressing ? (this.orbit - this.turnFrom) * 1.5 : 0), 0);
      c.setShadow(true);
    } else if (this.onFoot) {
      c.group.visible = true;
      c.group.position.set(this.fx, 0, this.fz);
      c.group.rotation.set(0, this.fHeading, 0);
      c.setShadow(true);
      const moving = Math.abs(this.fSpeed) >= 0.3;
      pose = this.hurtTimer > 0 ? "hurt" : this.aimTimer > 0 ? "aim" : !moving ? (this.cheerTimer > 0 ? "cheer" : "idle") : Math.abs(this.fSpeed) > WALK_SPEED + 0.5 ? "run" : "walk";
    } else if (v.seat) {
      c.group.visible = true;
      const seatX = v.seat.x ?? 0;
      c.group.position.set(this.x + Math.sin(this.heading) * v.seat.z + Math.cos(this.heading) * seatX, v.seat.y - 0.76, this.z + Math.cos(this.heading) * v.seat.z - Math.sin(this.heading) * seatX);
      c.group.rotation.set(0, this.heading, roll);
      c.setShadow(false);
      // A seat off the centre line is a car seat; a saddle is astride.
      pose = v.seat.x === undefined ? "sit" : "drive";
    } else {
      c.group.visible = false;
    }
    c.animate(pose, this.stride, still);
    this.placeFlight();
  }

  /* ---------------- driving ---------------- */

  private drive(dt: number) {
    const input = this.input;
    const spec = this.spec;
    const held = input.boostHeld;
    if ((held && !this.boostWasHeld) || input.consumeBoost()) {
      if (this.boost >= BOOST_COST && this.boostTimer <= 0 && this.phase !== "done") {
        this.boost -= BOOST_COST;
        this.boostTimer = 1.7;
        this.opts.onEvent?.({ type: "boost" });
      }
    }
    this.boostWasHeld = held;
    const boosting = this.boostTimer > 0;
    if (boosting) this.boostTimer -= dt;
    this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);

    let throttle = this.phase === "done" ? 0 : input.throttle;
    if (boosting && throttle >= 0) throttle = 1;
    const pep = this.buffs.has("espresso") ? 1.2 : 1;
    const wet = this.save.has("tyres") ? 0 : this.weather.wet;
    const top = (boosting ? spec.boostSpeed : spec.topSpeed) * pep;
    if (throttle > 0) {
      // The engine only pulls up to the limit; above it (a boost just ended) the car coasts down below.
      if (this.speed < top) this.speed = Math.min(top, this.speed + (this.speed < 0 ? 34 : boosting ? spec.accel * 2 : spec.accel) * dt);
    } else if (throttle < 0) {
      this.speed -= (this.speed > 0.5 ? 36 * (1 - wet * 0.3) : 10) * dt;
    } else {
      const drag = (this.phase === "done" ? 14 : 5) * dt;
      this.speed = Math.abs(this.speed) <= drag ? 0 : this.speed - Math.sign(this.speed) * drag;
    }
    if (this.speed > top) this.speed = Math.max(top, this.speed - 20 * dt);
    if (this.speed < -REVERSE_SPEED) this.speed = -REVERSE_SPEED;

    const grip = Math.min(1, Math.abs(this.speed) / 7) * (1 - (1 - spec.grip) * Math.min(1, Math.abs(this.speed) / spec.boostSpeed)) * (1 - wet * 0.3);
    const steer = this.phase === "done" ? 0 : input.steer;
    this.heading = wrapAngle(this.heading - steer * spec.turn * grip * Math.sign(this.speed) * dt);
    this.x += Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
  }

  private walk(dt: number) {
    const input = this.input;
    const throttle = this.phase === "done" ? 0 : input.throttle;
    // The touch pedal has no run button, so it jogs.
    const top = (input.runHeld ? RUN_SPEED : input.touch.gas ? 6.4 : WALK_SPEED) * (this.buffs.has("espresso") ? 1.2 : 1);
    const want = throttle > 0 ? top : throttle < 0 ? -WALK_SPEED * 0.6 : 0;
    this.fSpeed += (want - this.fSpeed) * Math.min(1, dt * 9);
    if (Math.abs(this.fSpeed) < 0.05 && want === 0) this.fSpeed = 0;
    this.fHeading = wrapAngle(this.fHeading - (this.phase === "done" ? 0 : input.steer) * 2.9 * dt);
    this.fx += Math.sin(this.fHeading) * this.fSpeed * dt;
    this.fz += Math.cos(this.fHeading) * this.fSpeed * dt;
    this.stride += Math.abs(this.fSpeed) * dt * 2.6;
    // A queued boost tap is a car thing; do not let it fire the moment the player gets back in.
    input.consumeBoost();
    if (input.fireHeld) this.fire();
  }

  private crash(strength: number) {
    this.chain = 0;
    this.multiplier = 1;
    this.comboTimer = 0;
    this.shake = this.reducedMotion ? 0 : strength;
    this.opts.onEvent?.({ type: "crash" });
  }

  /**
   * Pushes a circle out of the building footprints of the block it is on. Returns the push direction of
   * the deepest contact in `spot` (unit vector) and true when anything was hit.
   */
  private pushOut(x: number, z: number, radius: number, out: { x: number; z: number; nx: number; nz: number }) {
    out.x = x;
    out.z = z;
    out.nx = 0;
    out.nz = 0;
    const bx = Math.floor(x / PITCH);
    const bz = Math.floor(z / PITCH);
    if (x - bx * PITCH <= ROAD - radius || z - bz * PITCH <= ROAD - radius) return false;
    const list = this.chunks.blockBuildings(bx, bz);
    if (!list) return false;
    let touched = false;
    for (const b of list) {
      const cx = Math.max(b.x - b.hw, Math.min(b.x + b.hw, out.x));
      const cz = Math.max(b.z - b.hd, Math.min(b.z + b.hd, out.z));
      let dx = out.x - cx;
      let dz = out.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      let depth: number;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        dx /= d;
        dz /= d;
        depth = radius - d;
      } else {
        // Centre is inside the footprint: leave through the nearest wall.
        const toX = b.hw - Math.abs(out.x - b.x);
        const toZ = b.hd - Math.abs(out.z - b.z);
        if (toX < toZ) {
          dx = out.x >= b.x ? 1 : -1;
          dz = 0;
          depth = toX + radius;
        } else {
          dx = 0;
          dz = out.z >= b.z ? 1 : -1;
          depth = toZ + radius;
        }
      }
      out.x += dx * depth;
      out.z += dz * depth;
      out.nx = dx;
      out.nz = dz;
      touched = true;
    }
    return touched;
  }

  private readonly contact = { x: 0, z: 0, nx: 0, nz: 0 };

  private collide(time: number) {
    const spec = this.spec;
    if (this.pushOut(this.x, this.z, spec.radius, this.contact)) {
      this.x = this.contact.x;
      this.z = this.contact.z;
      const impact = -(Math.sin(this.heading) * this.contact.nx + Math.cos(this.heading) * this.contact.nz) * Math.sign(this.speed);
      if (impact > 0.55 && Math.abs(this.speed) > 13) {
        this.speed *= -0.22;
        this.crash(0.5);
      } else if (impact > 0) {
        this.speed *= 1 - Math.min(1, impact) * 0.5;
      }
    }

    if (this.world.constrain(this.x, this.z, Math.max(1.2, spec.radius), this.spot)) {
      this.x = this.spot.x;
      this.z = this.spot.z;
      this.speed *= 0.9;
    }

    for (const stall of this.stalls.stalls) {
      const dx = this.x - stall.x;
      const dz = this.z - stall.z;
      const d = Math.hypot(dx, dz);
      const reach = stall.r + spec.radius;
      if (d >= reach || d < 1e-4) continue;
      this.x += (dx / d) * (reach - d);
      this.z += (dz / d) * (reach - d);
      this.speed *= 0.8;
    }

    this.clearSites(false);

    for (const barrier of this.barriers) {
      if (barrier.hitAt >= 0 || Math.hypot(barrier.x - this.x, barrier.z - this.z) > spec.radius + 0.8) continue;
      barrier.hitAt = time;
      this.speed *= 0.45 + spec.weight * 0.3;
      this.crash(0.4);
      if (this.phase === "mission") this.say("Merge conflict!", "Combo reset. Steer round the red barriers.", 2);
    }

    const reach = spec.radius + 1.4;
    for (const other of this.traffic.cars) {
      const dx = this.x - other.x;
      const dz = this.z - other.z;
      const d = Math.hypot(dx, dz);
      if (d >= reach || d < 1e-4) continue;
      const push = reach - d;
      this.x += (dx / d) * push;
      this.z += (dz / d) * push;
      if (this.bumpCooldown > 0) continue;
      this.bumpCooldown = 0.9;
      other.stun = 1.3;
      const closing = -(Math.sin(this.heading) * dx + Math.cos(this.heading) * dz) / d;
      this.speed *= closing * Math.sign(this.speed) > 0.3 ? -0.25 * (1 - spec.weight * 0.5) : 0.6 + spec.weight * 0.3;
      this.crash(0.6);
    }
  }

  private collideFoot() {
    if (this.pushOut(this.fx, this.fz, FOOT_RADIUS, this.contact)) {
      this.fx = this.contact.x;
      this.fz = this.contact.z;
    }
    // The parked car and passing traffic are solid; neither hurts.
    const blockers: { x: number; z: number; r: number }[] = [{ x: this.x, z: this.z, r: this.spec.radius * 0.8 + FOOT_RADIUS }];
    for (const other of this.traffic.cars) blockers.push({ x: other.x, z: other.z, r: 1.6 + FOOT_RADIUS });
    for (const stall of this.stalls.stalls) blockers.push({ x: stall.x, z: stall.z, r: stall.r * 0.75 + FOOT_RADIUS });
    for (const blocker of blockers) {
      const dx = this.fx - blocker.x;
      const dz = this.fz - blocker.z;
      const d = Math.hypot(dx, dz);
      if (d >= blocker.r || d < 1e-4) continue;
      this.fx += (dx / d) * (blocker.r - d);
      this.fz += (dz / d) * (blocker.r - d);
    }
    this.clearSites(true);
    this.settleFoot();
  }

  private settleFoot() {
    this.world.constrain(this.fx, this.fz, 0.7, this.spot);
    this.fx = this.spot.x;
    this.fz = this.spot.z;
  }

  /* ---------------- missions ---------------- */

  /** A loop of streets a couple of blocks ahead of (x, z), kept on the island the player is on. */
  private routeNear(x: number, z: number, heading: number): Route {
    const island = this.world.islandAt(x, z);
    const [w, d] = this.step === 0 ? LOOPS[0] : LOOPS[Math.floor(hash2(this.month * 31 + 7, this.seed) * LOOPS.length) % LOOPS.length];
    const pi = Math.round((x - ROAD / 2) / PITCH);
    const pj = Math.round((z - ROAD / 2) / PITCH);
    const fx = Math.round(Math.sin(heading));
    const fz = Math.round(Math.cos(heading));
    const clampI = (i: number) => Math.max(island.bx0, Math.min(island.bx0 + island.w - w, i));
    const clampJ = (j: number) => Math.max(island.bz0, Math.min(island.bz0 + island.h - d, j));
    const i0 = clampI(pi + fx * 2 - (fx < 0 ? w - 1 : 0));
    let j0 = clampJ(pj + fz * 2 + (fz === 0 ? 1 : 0));
    const gateX = (i0 + w / 2) * PITCH + ROAD / 2;
    // Never drop the gate on top of the player: the clock should start on purpose.
    if (Math.hypot(gateX - x, j0 * PITCH + ROAD / 2 - z) < 30) {
      const down = clampJ(j0 + 1);
      j0 = down !== j0 ? down : clampJ(j0 - 1);
    }
    return routeAt(i0, j0, w, d);
  }

  private layMonth() {
    const laid = this.pickups.setMonth(this.opts.plan.months[this.month], this.route, this.opts.plan.year);
    this.stacks = laid.stacks;
    this.barriers = laid.barriers;
  }

  private enterMonth() {
    this.layMonth();
    this.monthCollected = 0;
    this.timeLeft = 0;
    this.phase = "roam";
    this.monthStates[this.month] = 1;
    const season = SEASON_OF_MONTH[this.month];
    this.weather.setSeason(season);
    this.foliageWant.copy(foliageColor(season));
    this.pineWant.copy(pineColor(season));
  }

  private greet() {
    const region = this.world.regions[0];
    this.say(`Drive to the ${this.opts.plan.months[this.month].label} gate`, `You are in ${region.source.title}. Follow the arrow; the clock starts when you pass under it.`, 5);
  }

  private play(dt: number, time: number) {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.chain = 0;
        this.multiplier = 1;
      }
    }
    const x = this.px;
    const z = this.pz;
    if (this.phase === "roam") {
      const gate = this.pickups.gateAt;
      if (Math.hypot(gate.x - x, gate.z - z) < GATE_RADIUS) this.startMission();
      return;
    }
    if (this.phase !== "mission") return;

    const extra = (this.onFoot ? -0.6 : this.spec.reach) + (this.save.has("magnet") ? 1.5 : 0);
    for (const stack of this.stacks) {
      if (stack.collectedAt >= 0) continue;
      const reach = (stack.day.storm ? 3.3 : 2.6) + extra;
      if (Math.abs(stack.x - x) > reach || Math.abs(stack.z - z) > reach) continue;
      if (Math.hypot(stack.x - x, stack.z - z) > reach) continue;
      this.collect(stack, time);
    }
    if (this.phase !== "mission") return;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) this.completeMonth(false);
  }

  private startMission() {
    const month = this.opts.plan.months[this.month];
    this.opts.onEvent?.({ type: "gate" });
    if (!this.stacks.length) {
      this.score += 250;
      this.say(`${month.label}: clear skies`, "A rest month. Nothing to chase, +250 for showing up.", 3.2);
      this.completeMonth(true, true);
      return;
    }
    this.phase = "mission";
    // The clock is set for the slowest car, so every garage choice can clear a month.
    this.timeLeft = this.route.length / 11 + 6;
    this.say(`${month.label} is live`, `${this.stacks.length} days of cubes on the loop. Go!`, 2.6);
  }

  private collect(stack: Stack, time: number) {
    const day = stack.day;
    stack.collectedAt = time;
    this.monthCollected += 1;
    this.chain += 1;
    this.comboTimer = COMBO_WINDOW;
    const multiplier = Math.min(MAX_MULTIPLIER, 1 + Math.floor(this.chain / 4));
    if (multiplier > this.multiplier) this.opts.onEvent?.({ type: "combo", multiplier });
    this.multiplier = multiplier;
    this.bestMultiplier = Math.max(this.bestMultiplier, multiplier);
    this.score += (20 + day.level * 10 + Math.min(day.count, 40)) * multiplier * (day.storm ? 3 : 1);
    this.collected += day.count;
    this.monthGot[this.month] += day.count;
    if (day.inStreak) this.streakLit += 1;
    this.boost = Math.min(1, this.boost + (day.storm ? 0.5 : 0.07) * (this.save.has("tank") ? 2 : 1));
    this.gain(day.storm ? 10 : 1 + day.level, 4);
    this.opts.onEvent?.({ type: "pickup", level: day.level, storm: day.storm });
    if (day.storm) {
      this.timeLeft += 4;
      if (day.busiest) this.caughtBusiest = true;
      this.say(day.busiest ? "The big storm!" : "Storm day caught", `${formatDay(day.date)} · ${day.count} contributions · +4s`, 2.4);
    }
    if (this.monthCollected >= this.stacks.length) this.completeMonth(true);
  }

  private completeMonth(perfect: boolean, quiet = false) {
    const plan = this.opts.plan;
    const month = plan.months[this.month];
    this.monthStates[this.month] = perfect ? 3 : 2;
    if (!quiet) {
      const bonus = perfect ? 400 + Math.ceil(Math.max(0, this.timeLeft)) * 30 : 0;
      this.score += bonus;
      this.gain(perfect ? 60 : 20, perfect ? 80 : 30);
      this.opts.onEvent?.({ type: "month", perfect });
      this.say(
        perfect ? `${month.label} cleared!` : `${month.label}: time`,
        perfect ? `Every cube collected. +${bonus.toLocaleString("en-US")} bonus · +60 coins` : `${this.monthCollected} of ${this.stacks.length} days collected. On to the next gate.`,
        3.4,
      );
      if (perfect) this.challenge("month");
    }
    this.step += 1;
    if (this.step >= plan.order.length) {
      this.phase = "done";
      this.doneTimer = 1.6;
      this.pickups.hideAll();
      this.opts.onEvent?.({ type: "fanfare" });
      return;
    }
    this.month = plan.order[this.step];
    this.route = this.routeNear(this.px, this.pz, this.pHeading);
    this.enterMonth();
  }

  private result(skipped: boolean): RunResult {
    const plan = this.opts.plan;
    const ratio = plan.available > 0 ? this.collected / plan.available : this.step / Math.max(1, plan.order.length);
    const grade: Grade = ratio >= 0.85 ? "S" : ratio >= 0.65 ? "A" : ratio >= 0.4 ? "B" : "C";
    let bestMonth: RunResult["bestMonth"] = null;
    let bestTotal = 0;
    for (const month of plan.months) {
      if (month.total <= 0 || this.monthGot[month.index] <= 0) continue;
      const percent = Math.round((this.monthGot[month.index] / month.total) * 100);
      if (!bestMonth || percent > bestMonth.percent || (percent === bestMonth.percent && month.total > bestTotal)) {
        bestMonth = { index: month.index, percent };
        bestTotal = month.total;
      }
    }
    return {
      score: Math.round(this.score),
      collected: this.collected,
      available: plan.available,
      percent: plan.available > 0 ? Math.round((this.collected / plan.available) * 100) : 0,
      grade,
      bestMultiplier: this.bestMultiplier,
      streakLit: this.streakLit,
      caughtBusiestDay: this.caughtBusiest,
      bestMonth,
      durationSec: Math.round(this.runTime),
      skipped,
    };
  }

  private conclude() {
    this.finished = true;
    this.phase = "done";
    this.pickups.hideAll();
    this.emitHud();
    this.opts.onFinish?.(this.result(false));
  }

  /* ---------------- flight ---------------- */

  private readonly aircraft: Aircraft;
  private air: AirMode = "none";
  /** The player while airborne, and the plane while they are in it. */
  private ax = 0;
  private ay = 0;
  private az = 0;
  private aHeading = 0;
  /** Speed over the ground and vertical speed, in m/s. */
  private aSpeed = 0;
  private aVy = 0;
  private aBank = 0;
  private aPitch = 0;
  /** The plane is on its wheels. */
  private grounded = false;
  /** Seconds in the current air mode. */
  private airClock = 0;
  private chuteOpen = 0;
  private airKey = false;
  private droneClock = 0;
  private camDrop = 1.6;
  private strayed = false;
  private flownBefore = false;
  /** What the aircraft lamps were last told; null before the first frame. */
  private lampsOn: boolean | null = null;
  /** An airfield index, LEFT_PLANE or NO_PLANE: the plane the player could climb into right now. */
  private nearPlane = NO_PLANE;
  /** The plane itself: flown, left standing somewhere, or flying off for `ghost` seconds after a jump. */
  private readonly craft = { out: false, field: -1, x: 0, y: 0, z: 0, heading: 0, pitch: 0, bank: 0, speed: 0, ghost: 0 };
  /** A fast-travel pass: the plane flies itself toward (ex, ez) and the player is dropped there at the latest. */
  private drop: { ex: number; ez: number } | null = null;
  private landing: { x: number; z: number } | null = null;

  private get flying() {
    return this.air !== "none" && !this.showroom;
  }

  /** True when a region is on the island the player is on (or nearest to). */
  sameIsland(regionId: string) {
    const region = this.world.region(regionId);
    return region !== null && this.world.islandAt(this.px, this.pz).index === region.island;
  }

  /**
   * Fast travel by air: the player arrives in the plane, already at altitude and flying itself on a straight
   * pass over a region's plaza (or one entry's building), and jumps when ready. With reduced motion this is
   * the instant `travelTo` instead.
   */
  dropInto(regionId: string, entryIndex: number | null = null): boolean {
    if (this.reducedMotion) return this.travelTo(regionId, entryIndex);
    if (this.disposed || !this.canTravel || this.phase !== "roam") return false;
    const region = this.world.region(regionId);
    if (!region) return false;
    this.leaveRing();
    const lot = entryIndex === null ? null : this.world.lotSpawn(region, entryIndex);
    const at = lot ?? this.world.regionSpawn(region);
    // The pass comes in from wherever the player was.
    const far = Math.hypot(at.x - this.px, at.z - this.pz) > 1;
    const heading = far ? Math.atan2(at.x - this.px, at.z - this.pz) : 0;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    this.stowFlight();
    this.craft.field = this.nearestField(at.x, at.z);
    this.enterPlane(at.x - sin * DROP_RUN, DROP_ALTITUDE, at.z - cos * DROP_RUN, heading, PLANE_CRUISE);
    this.grounded = false;
    this.drop = { ex: at.x + sin * DROP_PAST, ez: at.z + cos * DROP_PAST };
    this.setLanding({ x: at.x, z: at.z });
    this.camHeading = heading;
    this.dismissed = null;
    this.pendingPin = lot && entryIndex !== null ? { region: region.index, index: entryIndex, until: this.time.value + 60 } : null;
    this.updateBounds();
    this.chunks.update(1, this.ax, this.az, true);
    this.opts.onEvent?.({ type: "prop" });
    this.say(`Dropping into ${region.source.title}`, "Jump when ready: press F or tap Jump. You go on your own at the end of the pass.", 5);
    this.placeActors(0);
    this.placeCamera(1, true);
    if (this.paused || this.showroom) this.renderer.render(this.scene, this.camera);
    this.emitHud();
    return true;
  }

  /**
   * Fast travel to an airfield, the one on the player's island unless `index` names another: the car arrives
   * on the tarmac beside the parked plane.
   */
  travelToAirfield(index?: number): boolean {
    if (this.disposed || !this.canTravel) return false;
    const island = this.world.islandAt(this.px, this.pz).index;
    const field = index === undefined ? this.world.airfields.find((candidate) => candidate.island === island) : this.world.airfields[index];
    if (!field) return false;
    this.stowFlight();
    this.leaveRing();
    // On the shore side of the threshold, pointing the same way as the runway.
    this.x = field.x - field.vx * 7;
    this.z = field.z - field.vz * 7;
    this.heading = field.heading;
    this.camHeading = field.heading;
    this.speed = 0;
    this.onFoot = false;
    this.character.setArmed(false);
    this.talk = null;
    this.nearStall = null;
    this.nearby = null;
    this.pinned = null;
    this.dismissed = null;
    this.pendingPin = null;
    this.updateBounds();
    if (this.phase === "roam") {
      this.route = this.routeNear(this.x, this.z, this.heading);
      this.layMonth();
    }
    this.chunks.update(1, this.x, this.z, true);
    this.say("At the airfield", `${this.world.islands[field.island].name}. Walk or drive up to the plane and press F to fly.`, 3.6);
    this.placeActors(0);
    this.placeCamera(1, true);
    if (this.paused || this.showroom) this.renderer.render(this.scene, this.camera);
    this.emitHud();
    return true;
  }

  private flightHud(): Pick<HudState, "air" | "altitude" | "airspeed" | "nearPlane" | "dropping" | "landingDistance"> {
    const up = this.air !== "none";
    const air: AirState = this.air === "plane" && this.grounded ? "taxi" : this.air;
    const ring = up ? this.landing : null;
    return {
      air,
      altitude: up ? Math.max(0, Math.round(this.ay)) : 0,
      airspeed: up ? Math.round(Math.hypot(this.aSpeed, this.aVy) * 3.6) : 0,
      nearPlane: !up && this.nearPlane !== NO_PLANE,
      dropping: this.drop !== null,
      landingDistance: ring ? Math.round(Math.hypot(ring.x - this.ax, ring.z - this.az)) : null,
    };
  }

  /** The F key and the on-screen button: board, climb out, jump, or open the parachute. True when it was a flight matter. */
  private flightToggle(): boolean {
    if (this.air === "plane") {
      if (!this.grounded) this.jump(false);
      else if (this.aSpeed > 3) this.say("Still rolling", "Brake to a stop to climb out, or take off and jump.", 2);
      else this.leavePlane();
      return true;
    }
    if (this.air === "fall") {
      this.openChute(false);
      return true;
    }
    if (this.air === "chute") return true;
    return this.board();
  }

  private flightInteract(): boolean {
    return this.air === "none" && this.board();
  }

  /** Runs with the other proximity checks: which plane is within reach, and whether a plane left behind goes home. */
  private scanFlight() {
    if (this.air !== "none") {
      this.nearStall = null;
      this.nearPlane = NO_PLANE;
      return;
    }
    const x = this.px;
    const z = this.pz;
    const craft = this.craft;
    let best = NO_PLANE;
    let bestD = this.onFoot ? PLANE_REACH : PLANE_REACH + this.spec.radius;
    if (craft.out && craft.ghost <= 0) {
      const d = Math.hypot(craft.x - x, craft.z - z);
      if (d > 240) this.stowCraft();
      else if (d < bestD) {
        bestD = d;
        best = LEFT_PLANE;
      }
    }
    for (const field of this.world.airfields) {
      if (craft.out && craft.field === field.index) continue;
      const d = Math.hypot(field.x - x, field.z - z);
      if (d < bestD) {
        bestD = d;
        best = field.index;
      }
    }
    this.nearPlane = best;
  }

  /** Climbs into the plane within reach. True when there was one, even if boarding was refused. */
  private board(): boolean {
    const which = this.nearPlane;
    if (which === NO_PLANE) return false;
    if (this.phase !== "roam") {
      this.say("The plane can wait", "Finish the month loop first, then come back and fly.", 2.6);
      return true;
    }
    if (!this.onFoot && Math.abs(this.speed) > 4) {
      this.say("Slow down first", "Stop the car to climb into the plane.", 1.8);
      return true;
    }
    const craft = this.craft;
    const field = which === LEFT_PLANE ? null : this.world.airfields[which];
    if (field) {
      this.stowCraft();
      craft.field = field.index;
      this.enterPlane(field.x, 0, field.z, field.heading, 0);
    } else {
      this.enterPlane(craft.x, 0, craft.z, craft.heading, 0);
    }
    this.grounded = true;
    this.opts.onEvent?.({ type: "prop" });
    this.say(
      this.flownBefore ? "In the cockpit" : "Your first flight!",
      "W or Gas speeds up and climbs. S or Brake descends and lands. A and D bank. In the air, F jumps out with a parachute.",
      this.flownBefore ? 4 : 8,
    );
    this.flownBefore = true;
    return true;
  }

  private enterPlane(x: number, y: number, z: number, heading: number, speed: number) {
    this.air = "plane";
    this.ax = x;
    this.ay = y;
    this.az = z;
    this.aHeading = heading;
    this.aSpeed = speed;
    this.aVy = 0;
    this.aBank = 0;
    this.aPitch = 0;
    this.airClock = 0;
    this.chuteOpen = 0;
    this.droneClock = 0.6;
    this.strayed = false;
    this.speed = 0;
    this.onFoot = false;
    this.character.setArmed(false);
    this.talk = null;
    this.nearby = null;
    this.pinned = null;
    this.nearStall = null;
    this.nearPlane = NO_PLANE;
    this.craft.out = true;
    this.craft.ghost = 0;
    if (this.craft.field >= 0) this.aircraft.park(this.craft.field, false);
  }

  /** Steps out of the plane where it stands. It stays there, ready to be boarded again. */
  private leavePlane() {
    const craft = this.craft;
    const heading = this.aHeading;
    this.fx = this.ax - Math.cos(heading) * 2.4;
    this.fz = this.az + Math.sin(heading) * 2.4;
    this.touchdown();
    craft.x = this.ax;
    craft.y = 0;
    craft.z = this.az;
    craft.heading = heading;
    craft.pitch = 0;
    craft.bank = 0;
    // Back on its own threshold it is simply the parked plane again.
    const home = craft.field >= 0 ? this.world.airfields[craft.field] : null;
    if (home && Math.hypot(home.x - craft.x, home.z - craft.z) < 6) this.stowCraft();
    const stranded = Math.hypot(this.fx - this.x, this.fz - this.z) > 60;
    if (stranded) this.valet();
    this.say("Out of the plane", stranded ? "Your car has been brought round. The plane waits here if you want it again." : "The plane waits here. Press F beside it to fly again.", 3.2);
  }

  private jump(auto: boolean) {
    if (this.ay < MIN_JUMP) {
      this.say("Too low to jump", `Climb above ${MIN_JUMP} m first.`, 2);
      return;
    }
    const craft = this.craft;
    craft.ghost = 6;
    craft.speed = Math.max(this.aSpeed, PLANE_CRUISE);
    this.air = "fall";
    this.airClock = 0;
    this.chuteOpen = 0;
    this.airKey = true;
    this.aSpeed *= 0.5;
    this.aVy = Math.min(this.aVy, 0) - 2;
    this.drop = null;
    if (!this.landing) this.setLanding(this.landingNear(this.ax, this.az));
    this.opts.onEvent?.({ type: "jump" });
    this.say(auto ? "Out you go!" : "Geronimo!", `A and D steer, W tracks forward. Space or F opens the parachute. It opens on its own at ${CHUTE_AUTO} m.`, 4);
  }

  private openChute(auto: boolean) {
    if (!auto && this.airClock < 0.4) return;
    this.air = "chute";
    this.airClock = 0;
    this.chuteOpen = 0;
    this.aSpeed = Math.min(this.aSpeed, 12);
    this.opts.onEvent?.({ type: "chute" });
    if (!this.reducedMotion) this.shake = Math.max(this.shake, 0.25);
    this.say("Parachute open", "A and D steer. W dives, S flares for a soft landing. Aim for the glowing ring.", 3.4);
  }

  /** Ends any air mode with the player standing on the nearest solid ground to where they were. */
  private touchdown() {
    if (this.air !== "plane") {
      this.fx = this.ax;
      this.fz = this.az;
    }
    this.air = "none";
    this.ay = 0;
    this.aVy = 0;
    this.drop = null;
    this.chuteOpen = 0;
    this.aircraft.hideChute();
    this.onFoot = true;
    this.fHeading = this.aHeading;
    this.fSpeed = 0;
    this.character.setArmed(true);
    if (this.pushOut(this.fx, this.fz, FOOT_RADIUS, this.contact)) {
      this.fx = this.contact.x;
      this.fz = this.contact.z;
    }
    this.settleFoot();
  }

  /** A parachute landing: pays for accuracy, brings the car, and moves the month gate if it was left far away. */
  private land() {
    const ring = this.landing;
    this.touchdown();
    this.setLanding(null);
    this.valet();
    const miss = ring ? Math.hypot(ring.x - this.fx, ring.z - this.fz) : Infinity;
    const bullseye = miss <= LANDING_RADIUS;
    this.cheerTimer = 1.4;
    this.opts.onEvent?.({ type: "landing", bullseye });
    this.challenge("parachute");
    if (bullseye) {
      this.score += 300;
      this.say("Bullseye landing!", "+30 coins for hitting the ring. Your car has been dropped off beside you.", 4.2);
      this.gain(30, 40);
    } else if (miss <= 30) {
      this.say("Close landing", `${Math.round(miss)} m from the ring: +10 coins. Your car has been dropped off beside you.`, 4.2);
      this.gain(10, 15);
    } else {
      this.say("Landed", "Your car has been dropped off beside you. Land in the glowing ring next time for a bonus.", 4.2);
    }
    const gate = this.pickups.gateAt;
    if (this.phase === "roam" && Math.hypot(gate.x - this.fx, gate.z - this.fz) > 320) {
      this.route = this.routeNear(this.x, this.z, this.heading);
      this.layMonth();
    }
  }

  /** Brings the car to the street nearest the player, so a flight never leaves them stranded. */
  private valet() {
    const x = this.fx;
    const z = this.fz;
    const rx = Math.round((x - ROAD / 2) / PITCH) * PITCH + ROAD / 2;
    const rz = Math.round((z - ROAD / 2) / PITCH) * PITCH + ROAD / 2;
    const alongZ = Math.abs(x - rx) <= Math.abs(z - rz);
    // The lane on the player's side of that street, a few metres up the road from them.
    let cx = alongZ ? rx + (x >= rx ? VALET_LANE : -VALET_LANE) : x + 5;
    let cz = alongZ ? z + 5 : rz + (z >= rz ? VALET_LANE : -VALET_LANE);
    let heading = alongZ ? 0 : Math.PI / 2;
    if (this.world.constrain(cx, cz, 1.8, this.spot) || Math.hypot(cx - x, cz - z) > 34) {
      // No street close by (an airfield, a bridge): park right beside them instead.
      heading = this.fHeading;
      this.world.constrain(x - Math.cos(heading) * 3.6, z + Math.sin(heading) * 3.6, 1.8, this.spot);
      cx = this.spot.x;
      cz = this.spot.z;
    }
    if (this.pushOut(cx, cz, this.spec.radius, this.contact)) {
      cx = this.contact.x;
      cz = this.contact.z;
    }
    this.x = cx;
    this.z = cz;
    this.heading = heading;
    this.speed = 0;
  }

  /** The plane clipped a building: the player is thrown clear under a canopy, or set down if already low. */
  private bail() {
    this.crash(0.6);
    this.stowCraft();
    this.drop = null;
    this.clearRoofs(0, true);
    if (this.ay > 15) {
      this.air = "chute";
      this.airClock = 0;
      this.chuteOpen = 0;
      this.aVy = -3;
      this.aSpeed = 6;
      if (!this.landing) this.setLanding(this.landingNear(this.ax, this.az));
      this.opts.onEvent?.({ type: "chute" });
      this.say("Clipped a building!", "You bailed out in time. Steer the parachute down. The plane is back at its airfield.", 4.2);
      return;
    }
    this.air = "fall";
    this.touchdown();
    this.setLanding(null);
    this.valet();
    this.say("Rough landing", "No harm done. The plane is back at its airfield and your car is beside you.", 4.2);
  }

  /** The plane went into the sea: the player comes round beside the parked plane at its airfield. */
  private ditch() {
    this.crash(0.5);
    const home = this.world.airfields[this.craft.field >= 0 ? this.craft.field : this.nearestField(this.ax, this.az)];
    this.stowCraft();
    this.setLanding(null);
    if (home) {
      this.ax = home.x - Math.cos(home.heading) * 2.6;
      this.az = home.z + Math.sin(home.heading) * 2.6;
      this.aHeading = home.heading;
    }
    this.air = "fall";
    this.touchdown();
    this.valet();
    this.camHeading = this.fHeading;
    this.updateBounds();
    this.chunks.update(1, this.fx, this.fz, true);
    this.placeCamera(1, true);
    this.say("Splash!", "Fished out and dried off. You are back at the airfield, and so is the plane.", 4.2);
  }

  /** Sends the flown plane home: it disappears and the one parked on its airfield is back. */
  private stowCraft() {
    const craft = this.craft;
    if (craft.field >= 0) this.aircraft.park(craft.field, true);
    craft.out = false;
    craft.field = -1;
    craft.ghost = 0;
    this.aircraft.hideCraft();
  }

  /** Drops every bit of flight state without ceremony, for fast travel. */
  private stowFlight() {
    this.stowCraft();
    this.air = "none";
    this.ay = 0;
    this.drop = null;
    this.chuteOpen = 0;
    this.aircraft.hideChute();
    this.setLanding(null);
  }

  private setLanding(ring: { x: number; z: number } | null) {
    this.landing = ring;
    if (ring) this.aircraft.placeRing(ring.x, ring.z);
    else this.aircraft.hideRing();
  }

  /** The landing ring for a jump at (x, z): on the street by the plaza of the region below, or the nearest one. */
  private landingNear(x: number, z: number) {
    let region = this.world.regionAt(x, z);
    if (!region) {
      let bestD = Infinity;
      for (const index of this.world.islandAt(x, z).regions) {
        const spawn = this.world.regionSpawn(this.world.regions[index]);
        const d = Math.hypot(spawn.x - x, spawn.z - z);
        if (d < bestD) {
          bestD = d;
          region = this.world.regions[index];
        }
      }
    }
    const spawn = this.world.regionSpawn(region ?? this.world.regions[0]);
    if (Math.hypot(spawn.x - x, spawn.z - z) <= this.ay * 1.1 + 40) return { x: spawn.x, z: spawn.z };
    // The plaza is further than a canopy can glide from this height: the street crossing a short way ahead instead.
    const ahead = Math.min(90, this.ay * 0.5);
    const cx = Math.round((x + Math.sin(this.aHeading) * ahead - ROAD / 2) / PITCH) * PITCH + ROAD / 2;
    const cz = Math.round((z + Math.cos(this.aHeading) * ahead - ROAD / 2) / PITCH) * PITCH + ROAD / 2;
    this.world.constrain(cx, cz, 3, this.spot);
    return { x: this.spot.x, z: this.spot.z };
  }

  private nearestField(x: number, z: number) {
    let best = -1;
    let bestD = Infinity;
    for (const field of this.world.airfields) {
      const d = Math.hypot(field.x - x, field.z - z);
      if (d < bestD) {
        bestD = d;
        best = field.index;
      }
    }
    return best;
  }

  /** One simulation step of whichever air mode is on. */
  private fly(dt: number) {
    this.airClock += dt;
    // A queued boost tap is a car thing.
    this.input.consumeBoost();
    if (this.air === "plane") this.flyPlane(dt);
    else if (this.air === "fall") this.freeFall(dt);
    else if (this.air === "chute") this.glide(dt);
  }

  private flyPlane(dt: number) {
    const input = this.input;
    const hands = this.drop === null && this.phase !== "done";
    const throttle = hands ? input.throttle : 0;
    let steer = hands ? input.steer : 0;
    if (this.grounded) {
      if (throttle > 0) this.aSpeed = Math.min(PLANE_TOP * 0.7, this.aSpeed + 11 * dt);
      else this.aSpeed = Math.max(0, this.aSpeed - (throttle < 0 ? 18 : 3) * dt);
      this.aHeading = wrapAngle(this.aHeading - steer * 0.9 * Math.min(1, this.aSpeed / 8) * dt);
      this.aBank += -this.aBank * Math.min(1, dt * 6);
      this.aPitch += ((throttle > 0 && this.aSpeed > TAKEOFF_SPEED * 0.7 ? 0.09 : 0) - this.aPitch) * Math.min(1, dt * 4);
      this.ax += Math.sin(this.aHeading) * this.aSpeed * dt;
      this.az += Math.cos(this.aHeading) * this.aSpeed * dt;
      this.ay = 0;
      this.aVy = 0;
      if (this.pushOut(this.ax, this.az, 2.2, this.contact)) {
        if (this.aSpeed > 12) {
          this.bail();
          return;
        }
        this.ax = this.contact.x;
        this.az = this.contact.z;
        this.aSpeed *= 0.6;
      }
      if (this.world.constrain(this.ax, this.az, 1.5, this.spot)) {
        this.ax = this.spot.x;
        this.az = this.spot.z;
        this.aSpeed *= 0.92;
      }
      if (throttle > 0 && this.aSpeed >= TAKEOFF_SPEED) {
        this.grounded = false;
        this.aVy = 3;
        this.say("Airborne", "Hold W or Gas to climb, S or Brake to come down. Press F to jump out.", 3.4);
      }
    } else {
      // Past the edge of the map the plane turns itself back toward the islands.
      const b = this.world.bounds;
      if (this.ax < b.x0 || this.ax > b.x1 || this.az < b.z0 || this.az > b.z1) {
        const off = wrapAngle(Math.atan2((b.x0 + b.x1) / 2 - this.ax, (b.z0 + b.z1) / 2 - this.az) - this.aHeading);
        steer = Math.abs(off) < 0.15 ? 0 : off > 0 ? -1 : 1;
        if (!this.strayed) this.say("Nothing but sea out here", "Turning back toward the islands.", 2.8);
        this.strayed = true;
      } else {
        this.strayed = false;
      }
      const want = throttle > 0 ? PLANE_TOP : throttle < 0 ? PLANE_SLOW : PLANE_CRUISE;
      this.aSpeed += (want - this.aSpeed) * (1 - Math.exp(-dt * 0.8));
      let climb = throttle > 0 ? 10 : throttle < 0 ? -12 : 0;
      if (this.drop) climb = Math.max(-6, Math.min(6, (DROP_ALTITUDE - this.ay) * 0.5));
      if (climb > 0) climb *= Math.max(0, Math.min(1, (CEILING - this.ay) / 30));
      // Close to the ground a descent flattens out into a gentle touchdown.
      if (climb < 0 && this.ay < 14) climb = Math.max(climb, -3 - this.ay * 0.65);
      this.aVy += (climb - this.aVy) * (1 - Math.exp(-dt * 2));
      this.ay = Math.min(CEILING, this.ay + this.aVy * dt);
      this.aBank += (steer * PLANE_BANK - this.aBank) * (1 - Math.exp(-dt * 3));
      this.aHeading = wrapAngle(this.aHeading - (this.aBank / PLANE_BANK) * 0.8 * dt);
      this.aPitch += (Math.atan2(this.aVy, Math.max(1, this.aSpeed)) - this.aPitch) * (1 - Math.exp(-dt * 4));
      this.ax += Math.sin(this.aHeading) * this.aSpeed * dt;
      this.az += Math.cos(this.aHeading) * this.aSpeed * dt;
      if (this.ay <= 0) {
        this.ay = 0;
        if (this.world.constrain(this.ax, this.az, 0.5, this.spot)) {
          this.ditch();
          return;
        }
        this.grounded = true;
        this.aVy = 0;
        this.say("Touchdown", "Brake to a stop and press F to climb out, or throttle up and go again.", 3.2);
      } else if (this.roofHit(1.6)) {
        this.bail();
        return;
      }
      const drop = this.drop;
      if (drop && (this.ax - drop.ex) * Math.sin(this.aHeading) + (this.az - drop.ez) * Math.cos(this.aHeading) > 0) {
        this.jump(true);
        return;
      }
    }
    this.droneClock -= dt;
    if (this.droneClock <= 0 && (!this.grounded || this.aSpeed > 2)) {
      this.droneClock = 0.85;
      this.opts.onEvent?.({ type: "prop" });
    }
  }

  private freeFall(dt: number) {
    const input = this.input;
    const throttle = input.throttle;
    const steer = input.steer;
    this.aVy += (-FALL_SPEED - this.aVy) * (1 - Math.exp(-dt * 0.8));
    const want = throttle > 0 ? 24 : throttle < 0 ? 3 : 11;
    this.aSpeed += (want - this.aSpeed) * (1 - Math.exp(-dt * 1.1));
    this.aBank += (steer * 0.5 - this.aBank) * (1 - Math.exp(-dt * 4));
    this.aPitch += ((throttle > 0 ? 0.3 : throttle < 0 ? -0.25 : 0) - this.aPitch) * (1 - Math.exp(-dt * 3));
    this.aHeading = wrapAngle(this.aHeading - steer * 1.7 * dt);
    this.ax += Math.sin(this.aHeading) * this.aSpeed * dt;
    this.az += Math.cos(this.aHeading) * this.aSpeed * dt;
    this.ay += this.aVy * dt;
    this.clearRoofs(dt, false);
    const key = input.fireHeld || input.boostHeld;
    const pulled = key && !this.airKey;
    this.airKey = key;
    if (pulled) this.openChute(false);
    if (this.air === "fall" && this.ay <= CHUTE_AUTO) this.openChute(true);
  }

  private glide(dt: number) {
    const input = this.input;
    const throttle = input.throttle;
    const steer = input.steer;
    this.chuteOpen = Math.min(1, this.chuteOpen + dt * 1.8);
    const sink = throttle > 0 ? -9 : throttle < 0 ? -2.6 : -5.2;
    this.aVy += (sink - this.aVy) * (1 - Math.exp(-dt * 3));
    const want = throttle > 0 ? 14 : throttle < 0 ? 3.5 : 8.5;
    this.aSpeed += (want - this.aSpeed) * (1 - Math.exp(-dt * 1.6));
    this.aBank += (steer * 0.4 - this.aBank) * (1 - Math.exp(-dt * 3));
    this.aPitch += -this.aPitch * (1 - Math.exp(-dt * 3));
    this.aHeading = wrapAngle(this.aHeading - (this.aBank / 0.4) * 1.25 * dt);
    this.ax += Math.sin(this.aHeading) * this.aSpeed * dt;
    this.az += Math.cos(this.aHeading) * this.aSpeed * dt;
    // Over water the wind carries the canopy to the nearest shore, fast enough to make it in time.
    if (this.ay < 90 && this.world.constrain(this.ax, this.az, 3, this.spot)) {
      const dx = this.spot.x - this.ax;
      const dz = this.spot.z - this.az;
      const d = Math.hypot(dx, dz);
      const left = this.ay / Math.max(2, -this.aVy);
      const step = Math.min(d, Math.min(34, Math.max(6, (d / Math.max(0.5, left)) * 1.4)) * dt);
      if (d > 1e-4) {
        this.ax += (dx / d) * step;
        this.az += (dz / d) * step;
      }
    }
    this.ay += this.aVy * dt;
    this.clearRoofs(dt, false);
    if (this.ay <= 0) {
      this.ay = 0;
      this.land();
    }
  }

  /**
   * Keeps a falling or gliding player out of buildings: one coming down over a roof is carried off its
   * nearest edge, and one below roof height slides down the wall. `hard` skips the gentle part.
   */
  private clearRoofs(dt: number, hard: boolean) {
    const list = this.chunks.blockBuildings(Math.floor(this.ax / PITCH), Math.floor(this.az / PITCH));
    if (!list) return;
    const warning = Math.max(14, -this.aVy * 1.2);
    for (const b of list) {
      const over = this.ay - b.h;
      if (over > warning) continue;
      const mx = b.hw + ROOF_PAD - Math.abs(this.ax - b.x);
      const mz = b.hd + ROOF_PAD - Math.abs(this.az - b.z);
      if (mx <= 0 || mz <= 0) continue;
      const step = hard || over <= 0.5 ? Infinity : 11 * dt;
      if (mx < mz) this.ax += (this.ax >= b.x ? 1 : -1) * Math.min(mx, step);
      else this.az += (this.az >= b.z ? 1 : -1) * Math.min(mz, step);
    }
  }

  /** True when the plane is inside a building's footprint (grown by `pad`) below its roof. */
  private roofHit(pad: number) {
    const list = this.chunks.blockBuildings(Math.floor(this.ax / PITCH), Math.floor(this.az / PITCH));
    if (!list) return false;
    for (const b of list) {
      if (this.ay < b.h + 1 && Math.abs(this.ax - b.x) < b.hw + pad && Math.abs(this.az - b.z) < b.hd + pad) return true;
    }
    return false;
  }

  /** Once a frame: the pilotless plane flying off after a jump, the propeller, lamps and wind socks. */
  private tickFlight(dt: number, time: number) {
    const craft = this.craft;
    if (craft.ghost > 0) {
      craft.ghost -= dt;
      craft.heading = wrapAngle(craft.heading - 0.22 * dt);
      craft.bank += (0.3 - craft.bank) * Math.min(1, dt * 1.5);
      craft.pitch += (0.1 - craft.pitch) * Math.min(1, dt * 1.5);
      craft.x += Math.sin(craft.heading) * craft.speed * dt;
      craft.z += Math.cos(craft.heading) * craft.speed * dt;
      craft.y += 5 * dt;
      if (craft.ghost <= 0) this.stowCraft();
    }
    const manned = this.air === "plane";
    const power = !craft.out ? 0 : craft.ghost > 0 || (manned && !this.grounded) ? 1 : manned ? 0.35 + 0.65 * Math.min(1, this.aSpeed / TAKEOFF_SPEED) : 0;
    this.aircraft.update(dt, time, power);
  }

  /** Runs after `placeActors`: poses the plane, the canopy, and the character while they are in the air. */
  private placeFlight() {
    const craft = this.craft;
    const calm = this.reducedMotion ? 0.4 : 1;
    if (this.air === "plane") {
      craft.x = this.ax;
      craft.y = this.ay;
      craft.z = this.az;
      craft.heading = this.aHeading;
      craft.pitch = this.aPitch;
      craft.bank = this.aBank;
    }
    if (craft.out) this.aircraft.placeCraft(craft.x, craft.y, craft.z, craft.heading, craft.pitch * calm, craft.bank * calm);
    const c = this.character;
    // Heading first, then the tilt, while the character is in the air; the default order everywhere else.
    const order = !this.showroom && (this.air === "fall" || this.air === "chute") ? "YXZ" : "XYZ";
    if (c.group.rotation.order !== order) c.group.rotation.order = order;
    if (this.air === "none" || this.showroom) return;
    if (this.air === "plane") {
      c.group.visible = false;
      return;
    }
    c.group.visible = true;
    c.setShadow(false);
    if (this.air === "fall") {
      // Belly to the ground, arms out ahead; the feet trail behind the point that is simulated.
      const tilt = Math.min(1, this.airClock * 2.5) * (1.25 + this.aPitch * calm);
      c.group.position.set(this.ax - Math.sin(this.aHeading) * 0.8, this.ay, this.az - Math.cos(this.aHeading) * 0.8);
      c.group.rotation.set(tilt, this.aHeading, this.aBank * calm);
      this.aircraft.hideChute();
    } else {
      const bank = this.aBank * 0.7 * calm;
      c.group.position.set(this.ax, this.ay, this.az);
      c.group.rotation.set(0.1, this.aHeading, bank);
      this.aircraft.placeChute(this.ax, this.ay, this.az, this.aHeading, bank, this.chuteOpen);
    }
    c.animate("cheer", 0, true);
  }

  /** Runs after the weather has set the fog: from the air it thins out so the ground stays in sight, and the lamps follow the sky. */
  private airSky() {
    const fog = this.scene.fog;
    if (fog instanceof Fog && this.flying && this.ay > 1) {
      const near = fog.near;
      fog.far = Math.hypot(fog.far, this.ay);
      fog.near = Math.min(fog.far * 0.7, near + this.ay * 0.6);
    }
    if (this.lampsOn !== this.lightsOn) {
      this.lampsOn = this.lightsOn;
      this.aircraft.setLights(this.lightsOn);
    }
  }

  /** The chase camera in the air: it pulls back and looks down more the higher the player is. */
  private airCamera(dt: number, snap: boolean) {
    const heading = this.aHeading;
    const follow = snap ? 1 : 1 - Math.exp(-dt * (this.air === "plane" ? 2.4 : 3.2));
    this.camHeading = wrapAngle(this.camHeading + wrapAngle(heading - this.camHeading) * follow);
    const high = Math.min(1, this.ay / 140);
    let wantDistance: number;
    let wantHeight: number;
    let wantDrop: number;
    if (this.air === "plane") {
      wantDistance = (this.portrait ? 17 : 13) + high * 13;
      wantHeight = 4.4 + high * 15;
      wantDrop = 1.6 - high * 9;
    } else if (this.air === "fall") {
      wantDistance = this.portrait ? 12 : 9.5;
      wantHeight = 8;
      wantDrop = -7;
    } else {
      wantDistance = this.portrait ? 15 : 12;
      wantHeight = 5.5 + high * 3;
      wantDrop = 2 - high * 7;
    }
    const ease = snap ? 1 : 1 - Math.exp(-dt * 2.5);
    this.camDistance += (wantDistance - this.camDistance) * ease;
    this.camHeight += (wantHeight - this.camHeight) * ease;
    this.camDrop += (wantDrop - this.camDrop) * ease;
    let distance = this.camDistance;
    const sx = Math.sin(this.camHeading);
    const sz = Math.cos(this.camHeading);
    let cy = Math.max(1.4, this.ay + this.camHeight);
    // Among the buildings the camera closes in rather than letting one swallow it.
    if (this.ay < 70) for (let tries = 0; tries < 4 && this.insideBuilding(this.ax - sx * distance, this.az - sz * distance, cy); tries += 1) distance *= 0.62;
    let cx = this.ax - sx * distance;
    let cz = this.az - sz * distance;
    if (this.shake > 0.01) {
      const t = this.time.value * 60;
      cx += Math.sin(t * 1.3) * this.shake * 0.5;
      cy += Math.cos(t * 1.7) * this.shake * 0.35;
      cz += Math.sin(t * 1.1 + 2) * this.shake * 0.5;
      this.shake *= Math.exp(-dt * 6);
    }
    this.camera.position.set(cx, cy, cz);
    this.look.set(this.ax + Math.sin(heading) * 5, this.ay + this.camDrop, this.az + Math.cos(heading) * 5);
    this.camera.lookAt(this.look);
  }

  /* ---------------- camera, picking, HUD ---------------- */

  private placeCamera(dt: number, snap: boolean) {
    if (this.flying) {
      this.airCamera(dt, snap);
      return;
    }
    const heading = this.pHeading;
    const follow = snap ? 1 : 1 - Math.exp(-dt * (this.onFoot ? 4.5 : 3.6));
    this.camHeading = wrapAngle(this.camHeading + wrapAngle(heading - this.camHeading) * follow);
    const boostKick = !this.reducedMotion && !this.onFoot && this.boostTimer > 0 ? 1 : 0;
    const wantDistance = this.onFoot ? (this.portrait ? 7 : 5.6) : (this.portrait ? 12 : 9.5) + this.vehicle.length - 2.15 + boostKick * 1.2;
    const wantHeight = this.onFoot ? (this.portrait ? 3.8 : 3) : this.portrait ? 6 : 4.8;
    const ease = snap ? 1 : 1 - Math.exp(-dt * 4);
    this.camDistance += (wantDistance - this.camDistance) * ease;
    this.camHeight += (wantHeight - this.camHeight) * ease;
    let distance = this.camDistance;
    const height = this.camHeight;
    const x = this.px;
    const z = this.pz;
    const sx = Math.sin(this.camHeading);
    const sz = Math.cos(this.camHeading);
    // Pull the camera in rather than letting a building swallow it.
    for (let tries = 0; tries < 4 && this.insideBuilding(x - sx * distance, z - sz * distance, height); tries += 1) distance *= 0.62;
    let cx = x - sx * distance;
    let cy = height;
    let cz = z - sz * distance;
    if (this.shake > 0.01) {
      const t = this.time.value * 60;
      cx += Math.sin(t * 1.3) * this.shake * 0.5;
      cy += Math.cos(t * 1.7) * this.shake * 0.35;
      cz += Math.sin(t * 1.1 + 2) * this.shake * 0.5;
      this.shake *= Math.exp(-dt * 6);
    }
    this.camera.position.set(cx, cy, cz);
    const ahead = this.onFoot ? 2 : 4;
    this.look.set(x + Math.sin(heading) * ahead, this.onFoot ? 1.5 : 1.7, z + Math.cos(heading) * ahead);
    this.camera.lookAt(this.look);
  }

  private insideBuilding(x: number, z: number, y: number) {
    const list = this.chunks.blockBuildings(Math.floor(x / PITCH), Math.floor(z / PITCH));
    if (!list) return false;
    for (const b of list) {
      if (y < b.h && Math.abs(x - b.x) < b.hw + 0.8 && Math.abs(z - b.z) < b.hd + 0.8) return true;
    }
    return false;
  }

  private updateArrow(time: number) {
    const arrow = this.pickups.arrow;
    const target = this.target();
    if (!target || this.phase === "done") {
      arrow.visible = false;
      return;
    }
    const dx = target.x - this.px;
    const dz = target.z - this.pz;
    arrow.visible = Math.hypot(dx, dz) > 8 && this.air !== "plane";
    arrow.position.set(this.px, (this.flying ? this.ay + 3.4 : this.onFoot ? 2.5 : this.vehicle.roof + 2.6) + (this.reducedMotion ? 0 : Math.sin(time * 5) * 0.15), this.pz);
    arrow.scale.setScalar(this.onFoot ? 0.5 : 1);
    arrow.rotation.y = Math.atan2(dx, dz);
  }

  /** The gate while roaming, the nearest remaining stack during a mission. */
  private target(): { x: number; z: number } | null {
    if (this.flying && this.landing) return this.landing;
    if (this.phase === "roam") return this.job ?? this.pickups.gateAt;
    if (this.phase !== "mission") return null;
    let best: Stack | null = null;
    let bestD = Infinity;
    for (const stack of this.stacks) {
      if (stack.collectedAt >= 0) continue;
      const d = (stack.x - this.px) ** 2 + (stack.z - this.pz) ** 2;
      if (d < bestD) {
        bestD = d;
        best = stack;
      }
    }
    return best;
  }

  /** Visits every building within `blocks` blocks of the player. */
  private around(blocks: number, visit: (b: Building) => void) {
    const bx = Math.floor(this.px / PITCH);
    const bz = Math.floor(this.pz / PITCH);
    for (let dz = -blocks; dz <= blocks; dz += 1) {
      for (let dx = -blocks; dx <= blocks; dx += 1) {
        const list = this.chunks.blockBuildings(bx + dx, bz + dz);
        if (list) for (const b of list) visit(b);
      }
    }
  }

  private findNearby(time: number) {
    if (this.air !== "none") {
      this.nearby = null;
      return;
    }
    const x = this.px;
    const z = this.pz;
    const heading = this.pHeading;
    if (this.pendingPin) {
      const want = this.pendingPin;
      if (time > want.until) this.pendingPin = null;
      else {
        this.around(2, (b) => {
          if (b.region === want.region && b.index === want.index) {
            this.pinned = b;
            this.pinnedUntil = time + 20;
            this.pendingPin = null;
          }
        });
      }
    }
    if (this.pinned && (time > this.pinnedUntil || Math.hypot(this.pinned.x - x, this.pinned.z - z) > 90)) this.pinned = null;
    let best: Building | null = null;
    let bestD = this.onFoot ? NEAR_ON_FOOT : NEAR_BUILDING;
    this.around(1, (b) => {
      if (!b.entry && b.special !== "news") return;
      const dx = Math.max(0, Math.abs(b.x - x) - b.hw);
      const dz = Math.max(0, Math.abs(b.z - z) - b.hd);
      if (dx > bestD || dz > bestD) return;
      // Favour what the player is facing so the card does not flicker between both sides of a street.
      const ahead = (b.x - x) * Math.sin(heading) + (b.z - z) * Math.cos(heading);
      const d = Math.hypot(dx, dz) - (ahead > 0 ? 2 : 0) - (b === this.nearby ? 2.5 : 0);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    });
    if (best !== this.dismissed) this.dismissed = null;
    // At speed the card would only flash past; it appears once the car slows near a building.
    this.nearby = this.dismissed || (!this.onFoot && Math.abs(this.speed) > 13) ? null : best;
  }

  /** On foot, the nearest passer-by within arm's reach stops for a word. */
  private findTalk() {
    if (!this.onFoot) {
      this.talk = null;
      return;
    }
    let best = -1;
    let bestD = TALK_REACH;
    this.pedestrians.walkers.forEach((walker, i) => {
      if (!walker.placed || walker.down > 0) return;
      const d = Math.hypot(walker.x - this.fx, walker.z - this.fz);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0) {
      this.talk = null;
      return;
    }
    const walker = this.pedestrians.walkers[best];
    walker.hold = 0.5;
    if (this.talk?.id === best * 1000 + walker.bx * 7 + walker.bz) return;
    const region = this.world.regionOfBlock(walker.bx, walker.bz);
    const rows = region ? this.data.peek(region.source.id) : null;
    let login: string | null = null;
    if (region && rows && rows.length && best % 3 !== 2) {
      const entry = rows[Math.floor(hash2(best * 13 + walker.bx, walker.bz * 7 + 1) * Math.min(rows.length, Math.max(1, region.built)))];
      const name = entry ? (entry.kind === "repo" ? entry.name.slice(0, entry.name.indexOf("/")) : entry.name) : "";
      if (LOGIN.test(name)) login = name;
    }
    const line = smallTalk(
      {
        place: region?.source.title ?? null,
        country: region?.source.kind === "users" ? region.source.id : null,
        weather: this.weather.label,
        night: this.weather.dark > 0.6,
        wet: this.weather.wet > 0.3,
        event: this.event.id === "none" ? null : this.event.title,
        level: this.save.level.title,
        headline: this.headline,
      },
      best * 5 + walker.bx + walker.bz * 3,
    );
    this.talk = { id: best * 1000 + walker.bx * 7 + walker.bz, line, login };
  }

  private pick(clientX: number, clientY: number) {
    if (!this.live()) return;
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const ray = this.raycaster.ray;
    let best: Building | null = null;
    let bestD = Infinity;
    this.around(3, (b) => {
      this.box.min.set(b.x - b.hw, 0, b.z - b.hd);
      this.box.max.set(b.x + b.hw, b.h, b.z + b.hd);
      if (!ray.intersectBox(this.box, this.hit)) return;
      const d = this.hit.distanceToSquared(ray.origin);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    });
    const found = best as Building | null;
    if (found && (found.entry || found.special === "news")) {
      this.dismissed = null;
      this.pinned = found;
      this.pinnedUntil = this.time.value + 9;
      this.emitHud();
    }
  }

  private say(title: string, sub: string, seconds: number) {
    this.toastCounter += 1;
    this.toast = { id: this.toastCounter, title, sub };
    this.toastUntil = this.time.value + seconds;
  }

  private districtOf(region: Region | null) {
    return region ? region.source.title : "";
  }

  private info(b: Building | null): BuildingInfo | null {
    if (!b || (!b.entry && b.special !== "news")) return null;
    return { id: b.id, entry: b.entry, special: b.special === "news" ? "news" : null, district: this.districtOf(this.world.regions[b.region] ?? null) };
  }

  private emitHud() {
    if (!this.opts.onHud || this.disposed) return;
    const target = this.target();
    const x = this.px;
    const z = this.pz;
    const region = this.world.regionAt(x, z);
    const card = this.card;
    const site = this.site;
    const slow = this.onFoot || Math.abs(this.speed) < 4;
    this.opts.onHud({
      phase: this.phase,
      paused: this.paused,
      showroom: this.showroom,
      onFoot: this.onFoot,
      nearCar: this.onFoot && Math.hypot(this.fx - this.x, this.fz - this.z) <= CAR_REACH,
      month: this.month,
      district: region ? region.source.title : "Open road",
      island: this.world.islandAt(x, z).name,
      timeLeft: this.phase === "mission" ? Math.max(0, this.timeLeft) : null,
      monthCollected: this.monthCollected,
      monthTotal: this.stacks.length,
      score: Math.round(this.score),
      multiplier: this.multiplier,
      combo: Math.max(0, this.comboTimer / COMBO_WINDOW),
      boost: this.boost,
      boosting: this.boostTimer > 0,
      speed: Math.round(Math.abs(this.onFoot ? this.fSpeed : this.speed) * 3.6),
      monthStates: this.hudMonthStates(),
      x,
      z,
      heading: this.pHeading,
      targetX: target?.x ?? x,
      targetZ: target?.z ?? z,
      targetDistance: target ? Math.round(Math.hypot(target.x - x, target.z - z)) : 0,
      toast: this.toast,
      nearby: this.info(card),
      talk: this.talk,
      loading: this.chunks.waitingOn,
      weather: this.weather.label,
      weatherMode: this.weatherMode,
      dayTime: this.dayTime,
      coins: this.save.get().coins,
      level: this.hudLevelInfo(),
      health: Math.max(0, this.health),
      charge: this.charge,
      bugs: this.combat.near(x, z, 40),
      heat: this.heat,
      buffs: this.hudBuffList(),
      stall: this.hudStallInfo(),
      ...this.flightHud(),
      job: this.job ? { title: this.job.title, sub: this.job.sub, reward: this.job.reward, distance: Math.round(Math.hypot(this.job.x - x, this.job.z - z)), timeLeft: Math.max(0, Math.ceil(this.job.timeLeft)) } : null,
      door: !card && !site && slow && this.air === "none" && !(this.onFoot && this.nearStall) ? this.doorName(this.nearby) : null,
      ring: site === "ring",
      fountain: this.onFoot && this.nearFountain ? { cost: WISH_COST, wait: Math.ceil(this.wishCooldown) } : null,
      boxing: this.boxingHud(),
    });
  }

  /*
   * The HUD is sent ten times a second. These parts of it are rebuilt only when they change, so a quiet
   * frame allocates nothing for them and React sees the same references.
   */
  private hudMonths: MonthState[] = [];
  private hudBuffs: HudState["buffs"] = [];
  private hudLevel: { xp: number; info: LevelInfo } | null = null;
  private hudStall: StallInfo | null = null;

  private hudMonthStates() {
    const now = this.monthStates;
    const sent = this.hudMonths;
    for (let i = 0; i < now.length; i += 1) {
      if (sent[i] !== now[i]) return (this.hudMonths = now.slice());
    }
    return sent;
  }

  private hudBuffList() {
    const sent = this.hudBuffs;
    let same = sent.length === this.buffs.size;
    let i = 0;
    if (same) {
      for (const [id, left] of this.buffs) {
        const was = sent[i];
        i += 1;
        if (was.id === id && was.left === Math.ceil(left)) continue;
        same = false;
        break;
      }
    }
    return same ? sent : (this.hudBuffs = Array.from(this.buffs, ([id, left]) => ({ id, left: Math.ceil(left) })));
  }

  private hudLevelInfo() {
    const xp = this.save.get().xp;
    if (!this.hudLevel || this.hudLevel.xp !== xp) this.hudLevel = { xp, info: this.save.level };
    return this.hudLevel.info;
  }

  private hudStallInfo() {
    const stall = this.nearStall;
    if (!stall) return (this.hudStall = null);
    if (this.hudStall?.id !== stall.id) this.hudStall = { id: stall.id, kind: stall.kind, name: stall.name };
    return this.hudStall;
  }

  /** The building whose card is showing: the clicked one, or the nearest when cards show by themselves. */
  private get card(): Building | null {
    return this.pinned ?? (getSettings().autoCards ? this.nearby : null);
  }

  /** What E does on foot while no card is open: the ring or the fountain beside the player. */
  private get site(): "ring" | "fountain" | null {
    if (!this.onFoot || this.air !== "none" || this.card) return null;
    if (this.nearRing) return "ring";
    return this.nearFountain && !this.nearby ? "fountain" : null;
  }

  private doorName(b: Building | null): string | null {
    if (!b || (!b.entry && b.special !== "news")) return null;
    if (!b.entry) return "GitHub Today";
    return b.entry.kind === "repo" ? b.entry.name.slice(b.entry.name.indexOf("/") + 1) : b.entry.name;
  }

  /** Rings and fountains are solid: keeps the car (or the walker) out of their circles. */
  private clearSites(onFoot: boolean) {
    for (const ring of this.rings.rings) this.shove(ring, onFoot);
    for (const fountain of this.fountains.fountains) this.shove(fountain, onFoot);
    // Planes standing on the ground: the one on each threshold, and the one the player climbed out of.
    const craft = this.craft;
    if (craft.out && craft.ghost <= 0) this.shovePlane(craft.x, craft.z, craft.heading, onFoot);
    for (const field of this.world.airfields) {
      if (!(craft.out && craft.field === field.index)) this.shovePlane(field.x, field.z, field.heading, onFoot);
    }
  }

  private readonly solid = { x: 0, z: 0, r: 0 };

  /** A parked plane is a row of solid circles along its fuselage and wings. */
  private shovePlane(x: number, z: number, heading: number, onFoot: boolean) {
    const px = onFoot ? this.fx : this.x;
    const pz = onFoot ? this.fz : this.z;
    if (Math.abs(px - x) > 9 || Math.abs(pz - z) > 9) return;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const solid = this.solid;
    for (const [side, along, r] of PLANE_SOLIDS) {
      solid.x = x + sin * along + cos * side;
      solid.z = z + cos * along - sin * side;
      solid.r = r;
      this.shove(solid, onFoot);
    }
  }

  private shove(site: { x: number; z: number; r: number }, onFoot: boolean) {
    const dx = (onFoot ? this.fx : this.x) - site.x;
    const dz = (onFoot ? this.fz : this.z) - site.z;
    const d = Math.hypot(dx, dz);
    const reach = site.r + (onFoot ? FOOT_RADIUS : this.spec.radius);
    if (d >= reach) return;
    const nx = d < 1e-4 ? 1 : dx / d;
    const nz = d < 1e-4 ? 0 : dz / d;
    if (onFoot) {
      this.fx = site.x + nx * reach;
      this.fz = site.z + nz * reach;
    } else {
      this.x = site.x + nx * reach;
      this.z = site.z + nz * reach;
      this.speed *= 0.8;
    }
  }

  /* ---------------- boxing ---------------- */

  /** Steps into the ring beside the player. The fight itself starts with `startBout`. */
  enterRing() {
    if (!this.live() || !this.onFoot || this.air !== "none") return;
    const ring = this.nearRing;
    if (!ring) return;
    if (this.phase !== "roam") {
      this.say("Not right now", this.phase === "mission" ? "Finish the month loop first. The ring will wait." : "The year is done.", 2.4);
      return;
    }
    const tier = Math.min(BOX_TIERS.length - 1, this.save.get().boxing.rank);
    this.inRing = { ring, bout: null, tier, settled: false, prize: 0 };
    this.setRival(tier);
    this.character.setArmed(false);
    this.pickups.arrow.visible = false;
    this.talk = null;
    this.pinned = null;
    this.toast = null;
    this.fSpeed = 0;
    this.shake = 0;
    this.resetBoxInput();
    this.opts.onEvent?.({ type: "door" });
    this.emitHud();
  }

  /** Pays the entry fee and rings the bell on a bout at rank `tier`. Returns why not, or null when the bout is on. */
  startBout(tier: number): string | null {
    const box = this.inRing;
    if (!box || !this.awake()) return "You are not in a ring.";
    if (box.bout && box.bout.phase !== "over") return "A bout is already on.";
    const index = Number.isFinite(tier) ? Math.max(0, Math.min(BOX_TIERS.length - 1, Math.floor(tier))) : 0;
    const spec = BOX_TIERS[index];
    const refuse = (reason: string) => {
      this.say("No bout yet", reason, 2.6);
      this.emitHud();
      return reason;
    };
    if (index > this.save.get().boxing.rank) return refuse(`Beat the ${BOX_TIERS[index - 1].name} first.`);
    if (!this.save.spend(spec.fee)) return refuse(`The entry fee is ${spec.fee} coins. Commits and street work pay.`);
    box.tier = index;
    box.bout = createBout(index);
    box.settled = false;
    box.prize = 0;
    this.setRival(index);
    this.toast = null;
    this.resetBoxInput();
    this.emitHud();
    return null;
  }

  /** Steps out of the ring. Walking out of a bout that is still on forfeits it. */
  leaveRing() {
    const box = this.inRing;
    if (!box || this.disposed) return;
    const bout = box.bout;
    if (bout && bout.phase !== "over") {
      this.save.recordBout(bout.tier, false);
      this.say("Bout forfeited", "The entry fee stays with the house.", 2.6);
    }
    this.inRing = null;
    if (this.rival) this.rival.group.visible = false;
    this.character.setArmed(this.onFoot);
    this.shake = 0;
    this.resetBoxInput();
    this.placeActors(0);
    this.placeCamera(1, true);
    if (this.paused && !this.showroom) this.renderer.render(this.scene, this.camera);
    this.emitHud();
  }

  /** A punch or a dodge from an on-screen button. The keyboard is read in `boxStep`. */
  boxAct(move: BoxMove | "left" | "right") {
    if (!this.inRing?.bout || !this.awake()) return;
    if (move === "left" || move === "right") this.boxTouch.dodge = move === "left" ? -1 : 1;
    else this.boxTouch.punch = move;
  }

  /** The on-screen guard button: true while it is held. */
  setBoxGuard(down: boolean) {
    this.boxTouch.block = down;
  }

  private resetBoxInput() {
    this.input.reset();
    this.boxTouch.punch = null;
    this.boxTouch.dodge = 0;
    this.boxTouch.block = false;
    this.boxHeld.jab = false;
    this.boxHeld.hook = false;
    this.boxHeld.dodge = 0;
  }

  /** The other boxer's model, rebuilt when the rank changes. */
  private setRival(tier: number) {
    if (this.rival && this.rivalTier === tier) {
      this.rival.group.visible = true;
      return;
    }
    if (this.rival) {
      this.scene.remove(this.rival.group);
      this.rival.dispose();
    }
    this.rival = createCharacter(rivalLook(tier));
    this.rival.setArmed(false);
    this.rivalTier = tier;
    this.scene.add(this.rival.group);
  }

  /** One frame in the ring: the street stands still, the camera frames the canvas, the bout is simulated. */
  private boxFrame(dt: number) {
    const box = this.inRing;
    if (!box) return;
    this.runTime += dt;
    const steps = Math.ceil(dt / 0.04);
    const stepDt = dt / steps;
    for (let i = 0; i < steps; i += 1) {
      this.time.value += stepDt;
      if (box.bout) this.boxStep(box, box.bout, stepDt);
    }
    const bout = box.bout;
    const time = this.time.value;
    const still = this.reducedMotion;
    const { x, z } = box.ring;
    poseBoxer(this.character, bout ? bout.player : this.ready, x, z, 1, time, still);
    if (this.rival) poseBoxer(this.rival, bout ? bout.rival : this.ready, x, z, -1, time, still);
    if (bout && bout.result === "win" && bout.player.act === "idle") this.character.animate("cheer", time * 6, still);

    let cx = x - (this.portrait ? 9.2 : 6.6);
    let cy = this.portrait ? 3.9 : 3;
    let cz = z - 0.9;
    if (this.shake > 0.01) {
      const t = time * 60;
      cx += Math.sin(t * 1.3) * this.shake * 0.4;
      cy += Math.cos(t * 1.7) * this.shake * 0.3;
      cz += Math.sin(t * 1.1 + 2) * this.shake * 0.4;
      this.shake *= Math.exp(-dt * 7);
    }
    this.camera.position.set(cx, cy, cz);
    this.look.set(x, 1.55, z);
    this.camera.lookAt(this.look);

    this.streamWorld(dt);
    this.rings.update(time, this.px, this.pz, bout && bout.phase !== "over" ? box.ring : null);
    this.weather.update(dt, time, this.camera.position);
    this.syncSky();
    this.ground.update(time, this.camera.position.x, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);

    if (this.toast && time > this.toastUntil) this.toast = null;
    this.hudClock += dt;
    if (this.hudClock > 0.05) {
      this.hudClock = 0;
      this.emitHud();
    }
  }

  /** Reads the keys (J or Space jab, K hook, L or S guard, A and D dodge), advances the rules and plays what happened. */
  private boxStep(box: NonNullable<GameEngine["inRing"]>, bout: Bout, dt: number) {
    const input = this.input;
    const held = this.boxHeld;
    const touch = this.boxTouch;
    const intent = this.boxIntent;
    const jab = input.fireHeld;
    const hook = input.hookHeld;
    const lean = input.steer;
    const dodge = lean < -0.5 ? -1 : lean > 0.5 ? 1 : 0;
    intent.punch = touch.punch ?? (hook && !held.hook ? "hook" : jab && !held.jab ? "jab" : null);
    intent.dodge = touch.dodge !== 0 ? touch.dodge : dodge !== held.dodge ? dodge : 0;
    intent.block = touch.block || input.guardHeld || input.throttle < 0;
    held.jab = jab;
    held.hook = hook;
    held.dodge = dodge;
    touch.punch = null;
    touch.dodge = 0;

    stepBout(bout, dt, intent, Math.random);
    for (const event of bout.events) {
      if (event.type === "bell") this.opts.onEvent?.({ type: "bell" });
      else if (event.type === "block") this.opts.onEvent?.({ type: "hit" });
      else if (event.type === "punch") {
        this.opts.onEvent?.({ type: "punch", heavy: event.heavy });
        if (event.onPlayer && !this.reducedMotion) this.shake = Math.max(this.shake, event.heavy ? 0.4 : 0.2);
      } else if (event.type === "ko" && event.onPlayer) this.opts.onEvent?.({ type: "hurt" });
    }
    bout.events.length = 0;
    if (bout.phase === "over" && !box.settled) this.settleBout(box, bout);
  }

  /** Books the finished bout: the record, the prize for a win, the fee back for a draw. */
  private settleBout(box: NonNullable<GameEngine["inRing"]>, bout: Bout) {
    box.settled = true;
    const spec = BOX_TIERS[bout.tier];
    const won = bout.result === "win";
    const first = this.save.recordBout(bout.tier, won);
    if (won) {
      // Beating a rank for the first time pays double.
      box.prize = spec.prize * (first ? 2 : 1);
      this.opts.onEvent?.({ type: "fanfare" });
      this.gain(box.prize, spec.xp);
      this.challenge("boxing");
    } else if (bout.result === "draw") {
      this.save.earn(spec.fee, 0);
    }
  }

  private boxingHud(): BoxingHud | null {
    const box = this.inRing;
    if (!box) return null;
    const bout = box.bout;
    const record = this.save.get().boxing;
    return {
      phase: bout ? bout.phase : "lobby",
      tier: box.tier,
      rank: record.rank,
      round: bout ? bout.round : 1,
      clock: bout ? Math.max(0, bout.clock) : 0,
      health: bout ? bout.player.health / bout.player.maxHealth : 1,
      stamina: bout ? bout.player.stamina / 100 : 1,
      rivalHealth: bout ? bout.rival.health / bout.rival.maxHealth : 1,
      rivalStamina: bout ? bout.rival.stamina / 100 : 1,
      tell: bout ? tellOf(bout) : null,
      open: bout !== null && bout.phase === "fight" && bout.rival.open > 0,
      note: bout && bout.note ? { id: bout.noteId, text: bout.note } : null,
      result: bout ? bout.result : null,
      knockout: bout !== null && bout.ko,
      prize: box.prize,
      bouts: record.bouts,
      wins: record.wins,
    };
  }

  /* ---------------- wishing fountain ---------------- */

  /** Throws a coin into the fountain beside the player. The blessing arrives when it hits the water. */
  tossCoin() {
    if (!this.live() || !this.onFoot || this.air !== "none" || this.phase === "done") return;
    const fountain = this.nearFountain;
    if (!fountain) return;
    if (this.wishCooldown > 0 || this.fountains.busy) {
      this.say("The water is still rippling", `Make another wish in ${Math.max(1, Math.ceil(this.wishCooldown))} seconds.`, 1.8);
      return;
    }
    if (!this.save.spend(WISH_COST)) {
      this.say("Not enough coins", `A wish costs ${WISH_COST} coins.`, 2);
      return;
    }
    this.wishCooldown = WISH_COOLDOWN;
    this.fHeading = Math.atan2(fountain.x - this.fx, fountain.z - this.fz);
    this.fountains.toss(fountain, this.fx + Math.sin(this.fHeading) * 0.4, 1.35, this.fz + Math.cos(this.fHeading) * 0.4);
    this.cheerTimer = 0.6;
    this.opts.onEvent?.({ type: "coin" });
    this.emitHud();
  }

  /** The coin has landed: a small random blessing. On average a wish pays back a little less than it costs. */
  private bless() {
    this.opts.onEvent?.({ type: "splash" });
    this.cheerTimer = 1;
    const roll = Math.random();
    if (roll < 0.06) {
      this.say("Jackpot!", "The fountain paid out 50 coins.", 3.2);
      this.gain(50, 0);
    } else if (roll < 0.26) {
      this.buffs.set("espresso", Math.max(this.buffs.get("espresso") ?? 0, 45));
      this.say("Blessing of speed", "Run and drive 20% faster for 45 seconds.", 2.8);
    } else if (roll < 0.44) {
      this.buffs.set("focus", Math.max(this.buffs.get("focus") ?? 0, 60));
      this.say("Blessing of focus", "Double XP for a minute.", 2.8);
    } else if (roll < 0.64) {
      this.say("A little wisdom", "The water taught you something. Bonus XP.", 2.8);
      this.gain(0, 25);
    } else if (roll < 0.82) {
      this.health = 1;
      this.boost = 1;
      this.say("Refreshed", "Full health and a full boost tank.", 2.8);
    } else {
      this.say("Lucky coin", "The fountain gave you 10 coins back.", 2.8);
      this.gain(10, 0);
    }
    this.challenge("wish");
  }

  /* ---------------- daily challenges ---------------- */

  /**
   * Counts progress on today's daily challenges. Call it when the thing happens, for example
   * `this.challenge("parachute")` on a landing. The reward is claimed from the challenges panel.
   */
  challenge(kind: ChallengeKind, amount = 1) {
    if (this.disposed) return;
    const done = this.save.progressChallenge(kind, this.today, amount);
    if (!done) return;
    this.opts.onEvent?.({ type: "combo", multiplier: 6 });
    this.say("Daily challenge done", `${done.title}. Claim ${done.coins} coins from the pause menu.`, 3.6);
  }
}
