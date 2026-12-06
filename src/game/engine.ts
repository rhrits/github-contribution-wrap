import { AdditiveBlending, Box3, BoxGeometry, Color, CylinderGeometry, DoubleSide, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { hash2, hashString } from "@/engine/rng";
import { formatDay } from "@/lib/wrap/stats";
import { streetEvent, type BuffId, type Item, type SaveStore, type StreetEvent } from "./economy";
import { InputController, type InputAction } from "./input";
import { LOOPS, PITCH, ROAD, routeAt, type Route } from "./layout";
import { carSpec, type CarSpec, type Loadout } from "./loadout";
import { AdaptiveResolution, maxPixelRatio } from "./quality";
import { DAY_TIMES, WEATHER_MODES, type BuildingInfo, type DayTime, type EngineOptions, type GamePhase, type Grade, type HudState, type MonthState, type QualityTier, type RunResult, type Talk, type WeatherMode } from "./types";
import type { WorldData } from "./world-data";
import type { Region, WorldMap } from "./world-map";
import { createCharacter, type CharacterModel, type Pose } from "./world/character";
import { createChunks, type Building, type Chunks } from "./world/chunks";
import { createCombat } from "./world/combat";
import { Bin, SEASON_OF_MONTH, color, type Shared } from "./world/common";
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

const TAUNTS = [
  "Your code has more bugs than this street!",
  "I've seen cleaner diffs in a merge conflict!",
  "Did you test that, or just pray?",
  "Nice commit message. 'fix'. Very descriptive.",
  "You push to main on a Friday, don't you?",
  "My linter cries when it reads your code!",
  "Is that tech debt, or your whole architecture?",
  "Even the bugs filed a complaint about you!",
];

const COMEBACKS = [
  "Says the one with 40 open TODOs.",
  "Bold words from someone who force-pushes.",
  "At least my tests pass. Sometimes.",
  "I'm telling the maintainers.",
  "Rude. I reviewed your PR last week!",
  "Come back when your build is green.",
  "That's going in the retro.",
  "You kiss your keyboard with that mouth?",
];

type Job = { title: string; sub: string; x: number; z: number; reward: number; timeLeft: number };

const SMALL_TALK = [
  "Lovely day for a refactor.",
  "I only came out for coffee. Three pull requests later…",
  "Mind the merge conflicts on the corner.",
  "They say the tallest tower has the most stars.",
  "My build is green. I'm not touching anything.",
  "Have you tried turning the cache off and on again?",
  "I read the README. All of it. Twice.",
  "Somebody left a TODO on this pavement in 2019.",
  "Tabs or spaces? Don't answer that out loud here.",
  "Nice ride. Does it come with tests?",
  "The newsstand has today's trending repos.",
  "It works on my street.",
];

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
    this.resolution = new AdaptiveResolution(ratio, tier === "low" ? 0.6 : 0.75);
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
    this.weather.onThunder = () => {
      if (!this.live()) return;
      this.opts.onEvent?.({ type: "thunder" });
      if (!this.reducedMotion) this.shake = Math.max(this.shake, 0.25);
    };
    this.beacon = new Mesh(
      new CylinderGeometry(2.4, 2.4, 70, 18, 1, true).translate(0, 35, 0),
      new MeshBasicMaterial({ color: color(palette.accents[0]), transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false }),
    );
    this.beacon.visible = false;
    this.bin.addTree(this.beacon);

    this.spec = carSpec(opts.loadout.car);
    this.vehicle = createVehicle(opts.loadout.car, opts.loadout.paint, palette.dark);
    this.character = createCharacter(opts.loadout.character);
    this.character.setArmed(false);
    this.mascot = new Mesh(new BoxGeometry(0.62, 0.62, 0.62), new MeshBasicMaterial({ color: color(palette.heat[3]) }));
    this.bin.addTree(this.mascot);
    this.vehicle.group.add(this.mascot);

    this.scene.add(this.weather.group, this.ground.group, this.chunks.group, this.trees.group, this.pedestrians.mesh, this.traffic.mesh, this.pickups.group, this.stalls.group, this.combat.group, this.beacon, this.vehicle.group, this.character.group);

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

  setLoadout(loadout: Loadout) {
    if (this.disposed) return;
    this.vehicle.group.remove(this.mascot);
    this.scene.remove(this.vehicle.group, this.character.group);
    this.vehicle.dispose();
    this.character.dispose();
    this.spec = carSpec(loadout.car);
    this.vehicle = createVehicle(loadout.car, loadout.paint, this.opts.palette.dark);
    this.character = createCharacter(loadout.character);
    this.character.setArmed(this.onFoot);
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
    this.dismissed = this.pinned ?? this.nearby;
    this.pinned = null;
    this.nearby = null;
    this.emitHud();
  }

  /** Walk into the building in front of the player, or follow up on a chat. */
  interact() {
    if (!this.live()) return;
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
    const lot = entryIndex === null ? null : this.world.lotSpawn(region, entryIndex);
    const at = lot ?? this.world.regionSpawn(region);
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
    const line = TAUNTS[(this.tauntCounter * 3 + (this.seed % 7)) % TAUNTS.length];
    let heard = false;
    for (const walker of this.pedestrians.walkers) {
      if (!walker.placed || walker.down > 0 || Math.hypot(walker.x - this.px, walker.z - this.pz) > 10) continue;
      walker.hold = 1.8;
      heard = true;
    }
    this.cheerTimer = 0.9;
    this.say(`“${line}”`, heard ? `Passer-by: “${COMEBACKS[(this.tauntCounter * 5 + 1) % COMEBACKS.length]}”` : "Nobody was close enough to hear that.", 3.2);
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
    if (!this.disposed) this.chunks.setHeadlines(lines);
  }

  /** Streaming counters, for debugging and tests. */
  get stats() {
    const info = this.renderer.info;
    return { ...this.chunks.stats, calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, shards: this.data.loadedCount };
  }

  /** Ends the run now and reports it through onFinish (the "Finish run" button). */
  finish() {
    if (this.disposed || this.finished) return;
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
    this.bin.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  /* ---------------- loop ---------------- */

  private live() {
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
    return this.onFoot ? this.fx : this.x;
  }

  private get pz() {
    return this.onFoot ? this.fz : this.z;
  }

  private get pHeading() {
    return this.onFoot ? this.fHeading : this.heading;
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

    if (this.showroom) {
      this.time.value += dt;
      this.streamWorld(dt);
      if (!this.reducedMotion) this.orbit += dt * 0.35;
      this.placeActors(0);
      let r = Math.min(8, this.vehicle.length * 2 + 3.2) + (this.portrait ? 2 : 0);
      const ox = Math.sin(this.heading + this.orbit);
      const oz = Math.cos(this.heading + this.orbit);
      for (let tries = 0; tries < 3 && this.insideBuilding(this.x + ox * r, this.z + oz * r, 2.6); tries += 1) r *= 0.7;
      this.camera.position.set(this.x + ox * r, this.portrait ? 3.4 : 2.6, this.z + oz * r);
      // On a phone the garage sheet covers the lower half, so the car is framed in the upper half.
      this.look.set(this.x, this.portrait ? -2.4 : 1, this.z);
      this.camera.lookAt(this.look);
      this.stalls.update(dt, this.time.value, this.x, this.z);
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

    const steps = Math.ceil(dt / 0.04);
    const stepDt = dt / steps;
    if (!this.finished) this.runTime += dt;
    let travelled = 0;
    for (let i = 0; i < steps; i += 1) {
      this.time.value += stepDt;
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
    this.fight(dt);
    this.tickJob(dt, time);
    this.tickStatus(dt);
    this.updateArrow(time);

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
    }
    if (this.toast && time > this.toastUntil) this.toast = null;
    this.hudClock += dt;
    if (this.hudClock > 0.1) {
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
  }

  private isBlocked = (x: number, z: number) => this.insideBuilding(x, z, 1) || this.world.constrain(x, z, 0.3, this.landSpot);

  /** Coins and XP, with the street event and the focus buff applied to XP. */
  private gain(coins: number, xp: number, stat?: "bugs" | "jobs" | "knockouts") {
    const up = this.save.earn(coins, xp * this.event.xpBoost * (this.buffs.has("focus") ? 2 : 1), stat);
    if (coins > 0) this.opts.onEvent?.({ type: "coin" });
    if (up) {
      this.cheerTimer = 1.4;
      this.opts.onEvent?.({ type: "levelup" });
      this.say(`Level ${up.level}: ${up.title}`, "New gear and cars may have unlocked. Check the stalls and the garage.", 4);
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
    const lost = this.save.fine(Math.round(this.save.get().coins * 0.1));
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
    if (Math.hypot(job.x - this.px, job.z - this.pz) < JOB_RADIUS) {
      this.job = null;
      this.beacon.visible = false;
      this.score += job.reward * 10;
      this.cheerTimer = 1.4;
      this.opts.onEvent?.({ type: "job", done: true });
      this.gain(job.reward, 40, "jobs");
      this.say("Pull request merged!", `${job.title} · +${job.reward} coins`, 3.4);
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
    const steer = this.onFoot || this.showroom ? 0 : this.input.steer;
    this.steerSmooth += (steer - this.steerSmooth) * 0.25;
    const lean = Math.min(1, Math.abs(this.speed) / 20);
    const roll = still ? 0 : this.steerSmooth * lean * (v.seat ? -0.3 : 0.07);
    v.animate(travelled, this.steerSmooth, roll, still ? 0 : Math.max(-0.05, Math.min(0.05, this.pitch)));
    v.setBraking(!this.onFoot && !this.showroom && this.input.throttle < 0);
    this.mascot.visible = v.roof > 0;
    this.mascot.position.set(0, v.roof + 0.42 + (still ? 0 : Math.sin(time * 4) * 0.06), -0.25);
    this.mascot.rotation.y = still ? 0 : time * 2;

    const c = this.character;
    let pose: Pose = "idle";
    if (this.showroom) {
      c.group.visible = true;
      const side = this.spec.radius + 1.3;
      c.group.position.set(this.x - Math.cos(this.heading) * side, 0, this.z + Math.sin(this.heading) * side);
      c.group.rotation.set(0, this.heading + this.orbit, 0);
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
      c.group.position.set(this.x + Math.sin(this.heading) * v.seat.z, v.seat.y - 0.76, this.z + Math.cos(this.heading) * v.seat.z);
      c.group.rotation.set(0, this.heading, roll);
      c.setShadow(false);
      pose = "sit";
    } else {
      c.group.visible = false;
    }
    c.animate(pose, this.stride, still);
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
      this.speed += (this.speed < 0 ? 34 : boosting ? spec.accel * 2 : spec.accel) * dt;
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

  /* ---------------- camera, picking, HUD ---------------- */

  private placeCamera(dt: number, snap: boolean) {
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
    arrow.visible = Math.hypot(dx, dz) > 8;
    arrow.position.set(this.px, (this.onFoot ? 2.5 : this.vehicle.roof + 2.6) + (this.reducedMotion ? 0 : Math.sin(time * 5) * 0.15), this.pz);
    arrow.scale.setScalar(this.onFoot ? 0.5 : 1);
    arrow.rotation.y = Math.atan2(dx, dz);
  }

  /** The gate while roaming, the nearest remaining stack during a mission. */
  private target(): { x: number; z: number } | null {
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
    this.talk = { id: best * 1000 + walker.bx * 7 + walker.bz, line: SMALL_TALK[(best * 5 + walker.bx + walker.bz * 3) % SMALL_TALK.length], login };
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
      monthStates: this.monthStates.slice(),
      x,
      z,
      heading: this.pHeading,
      targetX: target?.x ?? x,
      targetZ: target?.z ?? z,
      targetDistance: target ? Math.round(Math.hypot(target.x - x, target.z - z)) : 0,
      toast: this.toast,
      nearby: this.info(this.pinned ?? this.nearby),
      talk: this.talk,
      loading: this.chunks.waitingOn,
      weather: this.weather.label,
      weatherMode: this.weatherMode,
      dayTime: this.dayTime,
      coins: this.save.get().coins,
      level: this.save.level,
      health: Math.max(0, this.health),
      charge: this.charge,
      bugs: this.combat.near(x, z, 40),
      heat: this.heat,
      buffs: Array.from(this.buffs, ([id, left]) => ({ id, left: Math.ceil(left) })),
      stall: this.nearStall ? { id: this.nearStall.id, kind: this.nearStall.kind, name: this.nearStall.name } : null,
      job: this.job ? { title: this.job.title, sub: this.job.sub, reward: this.job.reward, distance: Math.round(Math.hypot(this.job.x - x, this.job.z - z)), timeLeft: Math.max(0, Math.ceil(this.job.timeLeft)) } : null,
    });
  }
}
