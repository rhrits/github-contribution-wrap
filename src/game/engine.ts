import { Box3, BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { hashString } from "@/engine/rng";
import { formatDay } from "@/lib/wrap/stats";
import { InputController } from "./input";
import { BLOCKS_X, BLOCKS_Z, CITY_D, CITY_W, PITCH, ROAD, buildLots, monthAt, routeFor, type Route } from "./layout";
import { AdaptiveResolution, maxPixelRatio } from "./quality";
import type { BuildingInfo, EngineOptions, GamePhase, Grade, HudState, MonthState, RunResult } from "./types";
import { createBuildings, type Building } from "./world/buildings";
import { Bin, SEASON_LABEL, SEASON_OF_MONTH, color, type Shared } from "./world/common";
import { createGround } from "./world/ground";
import { carGeometry, createPedestrians, createTraffic, createTrees, foliageColor } from "./world/life";
import { createPickups, type Barrier, type Stack } from "./world/pickups";
import { createWeather } from "./world/weather";

const CAR_RADIUS = 1.5;
const MAX_SPEED = 25;
const BOOST_SPEED = 37;
const REVERSE_SPEED = 9;
const COMBO_WINDOW = 3.4;
const MAX_MULTIPLIER = 8;
const BOOST_COST = 1 / 3;
const GATE_RADIUS = 7.5;
const NEAR_BUILDING = 11;

function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Git GTA: a small open city whose streets are paved with the player's contribution graph.
 * Owns the three.js scene, the car, the month missions and scoring. The React layer only
 * mounts it, feeds touch input and renders the HUD from `onHud`.
 */
export class GameEngine {
  readonly input: InputController;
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

  private readonly buildings: Building[];
  private readonly byBlock: Building[][];
  private readonly city: ReturnType<typeof createBuildings>;
  private readonly trees: ReturnType<typeof createTrees>;
  private readonly pedestrians: ReturnType<typeof createPedestrians>;
  private readonly traffic: ReturnType<typeof createTraffic>;
  private readonly pickups: ReturnType<typeof createPickups>;
  private readonly weather: ReturnType<typeof createWeather>;
  private readonly car = new Group();
  private readonly carBody: Mesh;
  private readonly mascot: Mesh;
  private readonly foliageWant = new Color();

  private running = false;
  private paused = false;
  private disposed = false;
  private lastTime: number | null = null;
  private hudClock = 0;
  private nearClock = 0;

  private x = 0;
  private z = 0;
  private heading = Math.PI / 2;
  private camHeading = Math.PI / 2;
  private speed = 0;
  private boost = 0.34;
  private boostTimer = 0;
  private boostWasHeld = false;
  private bumpCooldown = 0;
  private shake = 0;
  private portrait = false;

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

  private readonly look = new Vector3();
  private readonly ndc = new Vector2();
  private readonly raycaster = new Raycaster();
  private readonly box = new Box3();
  private readonly hit = new Vector3();

  constructor(opts: EngineOptions) {
    this.opts = opts;
    const { container, palette, plan } = opts;
    const tier = opts.tier ?? "high";
    this.reducedMotion = opts.reducedMotion ?? false;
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
    const { lots, parks } = buildLots(this.seed % 1000);
    this.weather = createWeather(shared, this.scene, tier === "low" ? 190 : 270);
    const ground = createGround(shared, opts.year, this.renderer.capabilities.getMaxAnisotropy());
    this.city = createBuildings(shared, lots, parks, opts.districts);
    this.buildings = this.city.buildings;
    this.byBlock = this.city.byBlock;
    this.trees = createTrees(shared, parks, this.time);
    this.pedestrians = createPedestrians(shared);
    this.traffic = createTraffic(shared);
    this.pickups = createPickups(shared);

    this.carBody = new Mesh(carGeometry(true), new MeshLambertMaterial({ vertexColors: true, color: color(palette.accents[0]) }));
    this.mascot = new Mesh(new BoxGeometry(0.62, 0.62, 0.62), new MeshBasicMaterial({ color: color(palette.heat[3]) }));
    this.mascot.position.set(0, 2.05, -0.25);
    const shadow = new Mesh(new PlaneGeometry(2.7, 5), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    this.car.add(this.carBody, this.mascot, shadow);
    this.bin.addTree(this.car);

    this.scene.add(this.weather.group, ground.group, this.city.group, this.trees.group, this.pedestrians.mesh, this.traffic.mesh, this.pickups.group, this.car);
    this.bin.addTree(ground.group);

    this.monthStates = Array.from({ length: 12 }, (_, month): MonthState => (plan.order.includes(month) ? 0 : 4));
    this.month = plan.order[0];
    this.route = routeFor(this.month, this.seed);
    this.enterMonth();
    this.x = Math.max(8, this.pickups.gateAt.x - 46);
    this.z = this.pickups.gateAt.z;
    this.foliageWant.copy(foliageColor(SEASON_OF_MONTH[this.month]));
    this.trees.foliageMaterial.color.copy(this.foliageWant);

    this.input = new InputController(
      container,
      () => this.togglePause(),
      (clientX, clientY) => this.pick(clientX, clientY),
    );
    this.resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.resize());
    this.resizeObserver?.observe(container);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.resize();
    if (document.fonts) {
      document.fonts.ready
        .then(() => {
          if (this.disposed) return;
          this.city.refreshSigns();
          this.pickups.refresh();
        })
        .catch(() => undefined);
    }
    this.say(`Drive to the ${plan.months[this.month].label} gate`, "Follow the arrow. The clock starts when you pass under it.", 5);
    this.placeCamera(1, true);
  }

  /* ---------------- public API ---------------- */

  start() {
    if (this.disposed || this.running) return;
    this.running = true;
    this.lastTime = null;
    this.renderer.setAnimationLoop(this.onFrame);
  }

  togglePause() {
    this.setPaused(!this.paused);
  }

  setPaused(paused: boolean) {
    if (this.disposed || this.finished || this.paused === paused) return;
    this.paused = paused;
    this.input.reset();
    this.lastTime = null;
    if (paused) this.renderer.setAnimationLoop(null);
    else if (this.running) this.renderer.setAnimationLoop(this.onFrame);
    this.emitHud();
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
    this.bin.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  /* ---------------- loop ---------------- */

  private onVisibility = () => {
    if (document.hidden) this.setPaused(true);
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

  private onFrame = (timeMs: number) => {
    if (this.disposed) return;
    const last = this.lastTime;
    this.lastTime = timeMs;
    const frameMs = last === null ? 16.7 : timeMs - last;
    // Slow frames are simulated in several short steps so a struggling device still plays in real time.
    const dt = Math.min(0.25, Math.max(0.001, frameMs / 1000));
    const steps = Math.ceil(dt / 0.04);
    const stepDt = dt / steps;
    const ratio = last === null ? null : this.resolution.sample(frameMs);
    if (ratio !== null) this.renderer.setPixelRatio(ratio);

    if (!this.finished) this.runTime += dt;
    for (let i = 0; i < steps; i += 1) {
      this.time.value += stepDt;
      this.drive(stepDt);
      this.collide(this.time.value);
      this.play(stepDt, this.time.value);
    }
    const time = this.time.value;

    this.pedestrians.update(dt, time, this.x, this.z, this.speed);
    this.traffic.update(dt, this.x, this.z);
    this.pickups.update(time, this.phase === "mission");
    this.updateArrow(time);

    this.trees.foliageMaterial.color.lerp(this.foliageWant, 1 - Math.exp(-dt * 1.2));
    this.car.position.set(this.x, 0, this.z);
    this.car.rotation.y = this.heading;
    this.carBody.rotation.z = this.reducedMotion ? 0 : this.input.steer * Math.min(1, Math.abs(this.speed) / 20) * 0.06;
    this.mascot.rotation.y = this.reducedMotion ? 0 : time * 2;
    this.mascot.position.y = 2.05 + (this.reducedMotion ? 0 : Math.sin(time * 4) * 0.06);

    this.placeCamera(dt, false);
    this.weather.update(dt, time, this.camera.position);
    this.renderer.render(this.scene, this.camera);

    this.nearClock += dt;
    if (this.nearClock > 0.2) {
      this.nearClock = 0;
      this.findNearby(time);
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

  /* ---------------- driving ---------------- */

  private drive(dt: number) {
    const input = this.input;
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
    const top = boosting ? BOOST_SPEED : MAX_SPEED;
    if (throttle > 0) {
      this.speed += (this.speed < 0 ? 34 : boosting ? 30 : 15) * dt;
    } else if (throttle < 0) {
      this.speed -= (this.speed > 0.5 ? 36 : 10) * dt;
    } else {
      const drag = (this.phase === "done" ? 14 : 5) * dt;
      this.speed = Math.abs(this.speed) <= drag ? 0 : this.speed - Math.sign(this.speed) * drag;
    }
    if (this.speed > top) this.speed = Math.max(top, this.speed - 20 * dt);
    if (this.speed < -REVERSE_SPEED) this.speed = -REVERSE_SPEED;

    const grip = Math.min(1, Math.abs(this.speed) / 7) * (1 - 0.42 * Math.min(1, Math.abs(this.speed) / BOOST_SPEED));
    const steer = this.phase === "done" ? 0 : input.steer;
    this.heading = wrapAngle(this.heading - steer * 2.35 * grip * Math.sign(this.speed) * dt);
    this.x += Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
  }

  private crash(strength: number) {
    this.chain = 0;
    this.multiplier = 1;
    this.comboTimer = 0;
    this.shake = this.reducedMotion ? 0 : strength;
    this.opts.onEvent?.({ type: "crash" });
  }

  private collide(time: number) {
    // Buildings: the car is a circle against the footprints of the block it is on.
    const bx = Math.floor(this.x / PITCH);
    const bz = Math.floor(this.z / PITCH);
    if (bx >= 0 && bx < BLOCKS_X && bz >= 0 && bz < BLOCKS_Z && this.x - bx * PITCH > ROAD - CAR_RADIUS && this.z - bz * PITCH > ROAD - CAR_RADIUS) {
      for (const b of this.byBlock[bz * BLOCKS_X + bx]) {
        const cx = Math.max(b.x - b.hw, Math.min(b.x + b.hw, this.x));
        const cz = Math.max(b.z - b.hd, Math.min(b.z + b.hd, this.z));
        let dx = this.x - cx;
        let dz = this.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= CAR_RADIUS * CAR_RADIUS) continue;
        let depth: number;
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2);
          dx /= d;
          dz /= d;
          depth = CAR_RADIUS - d;
        } else {
          // Centre is inside the footprint: leave through the nearest wall.
          const toX = b.hw - Math.abs(this.x - b.x);
          const toZ = b.hd - Math.abs(this.z - b.z);
          if (toX < toZ) {
            dx = this.x >= b.x ? 1 : -1;
            dz = 0;
            depth = toX + CAR_RADIUS;
          } else {
            dx = 0;
            dz = this.z >= b.z ? 1 : -1;
            depth = toZ + CAR_RADIUS;
          }
        }
        this.x += dx * depth;
        this.z += dz * depth;
        const impact = -(Math.sin(this.heading) * dx + Math.cos(this.heading) * dz) * Math.sign(this.speed);
        if (impact > 0.55 && Math.abs(this.speed) > 13) {
          this.speed *= -0.22;
          this.crash(0.5);
        } else if (impact > 0) {
          this.speed *= 1 - Math.min(1, impact) * 0.5;
        }
      }
    }

    const margin = 1.8;
    const cx = Math.max(margin, Math.min(CITY_W - margin, this.x));
    const cz = Math.max(margin, Math.min(CITY_D - margin, this.z));
    if (cx !== this.x || cz !== this.z) {
      this.x = cx;
      this.z = cz;
      this.speed *= 0.9;
    }

    for (const barrier of this.barriers) {
      if (barrier.hitAt >= 0 || Math.hypot(barrier.x - this.x, barrier.z - this.z) > 2.3) continue;
      barrier.hitAt = time;
      this.speed *= 0.45;
      this.crash(0.4);
      if (this.phase === "mission") this.say("Merge conflict!", "Combo reset. Steer round the red barriers.", 2);
    }

    for (const other of this.traffic.cars) {
      const dx = this.x - other.x;
      const dz = this.z - other.z;
      const d = Math.hypot(dx, dz);
      if (d >= 2.9 || d < 1e-4) continue;
      const push = 2.9 - d;
      this.x += (dx / d) * push;
      this.z += (dz / d) * push;
      if (this.bumpCooldown > 0) continue;
      this.bumpCooldown = 0.9;
      other.stun = 1.3;
      const closing = -(Math.sin(this.heading) * dx + Math.cos(this.heading) * dz) / d;
      this.speed *= closing * Math.sign(this.speed) > 0.3 ? -0.25 : 0.6;
      this.crash(0.6);
    }
  }

  /* ---------------- missions ---------------- */

  private enterMonth() {
    const month = this.opts.plan.months[this.month];
    this.route = routeFor(this.month, this.seed);
    const laid = this.pickups.setMonth(month, this.route, this.opts.plan.year);
    this.stacks = laid.stacks;
    this.barriers = laid.barriers;
    this.monthCollected = 0;
    this.timeLeft = 0;
    this.phase = "roam";
    this.monthStates[this.month] = 1;
    const season = SEASON_OF_MONTH[this.month];
    this.weather.setSeason(season);
    this.foliageWant.copy(foliageColor(season));
  }

  private play(dt: number, time: number) {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.chain = 0;
        this.multiplier = 1;
      }
    }
    if (this.phase === "roam") {
      const gate = this.pickups.gateAt;
      if (Math.hypot(gate.x - this.x, gate.z - this.z) < GATE_RADIUS) this.startMission();
      return;
    }
    if (this.phase !== "mission") return;

    for (const stack of this.stacks) {
      if (stack.collectedAt >= 0) continue;
      const reach = stack.day.storm ? 3.3 : 2.6;
      if (Math.abs(stack.x - this.x) > reach || Math.abs(stack.z - this.z) > reach) continue;
      if (Math.hypot(stack.x - this.x, stack.z - this.z) > reach) continue;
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
    this.boost = Math.min(1, this.boost + (day.storm ? 0.5 : 0.07));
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
      this.opts.onEvent?.({ type: "month", perfect });
      this.say(
        perfect ? `${month.label} cleared!` : `${month.label}: time`,
        perfect ? `Every cube collected. +${bonus.toLocaleString("en-US")} bonus` : `${this.monthCollected} of ${this.stacks.length} days collected. On to the next gate.`,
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
    const follow = snap ? 1 : 1 - Math.exp(-dt * 3.6);
    this.camHeading = wrapAngle(this.camHeading + wrapAngle(this.heading - this.camHeading) * follow);
    const boostKick = !this.reducedMotion && this.boostTimer > 0 ? 1 : 0;
    let distance = (this.portrait ? 12 : 9.5) + boostKick * 1.2;
    const height = this.portrait ? 6 : 4.8;
    const sx = Math.sin(this.camHeading);
    const sz = Math.cos(this.camHeading);
    // Pull the camera in rather than letting a building swallow it.
    for (let tries = 0; tries < 4 && this.insideBuilding(this.x - sx * distance, this.z - sz * distance, height); tries += 1) distance *= 0.62;
    let cx = this.x - sx * distance;
    let cy = height;
    let cz = this.z - sz * distance;
    if (this.shake > 0.01) {
      const t = this.time.value * 60;
      cx += Math.sin(t * 1.3) * this.shake * 0.5;
      cy += Math.cos(t * 1.7) * this.shake * 0.35;
      cz += Math.sin(t * 1.1 + 2) * this.shake * 0.5;
      this.shake *= Math.exp(-dt * 6);
    }
    this.camera.position.set(cx, cy, cz);
    this.look.set(this.x + Math.sin(this.heading) * 4, 1.7, this.z + Math.cos(this.heading) * 4);
    this.camera.lookAt(this.look);
  }

  private insideBuilding(x: number, z: number, y: number) {
    const bx = Math.floor(x / PITCH);
    const bz = Math.floor(z / PITCH);
    if (bx < 0 || bx >= BLOCKS_X || bz < 0 || bz >= BLOCKS_Z) return false;
    for (const b of this.byBlock[bz * BLOCKS_X + bx]) {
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
    const dx = target.x - this.x;
    const dz = target.z - this.z;
    arrow.visible = Math.hypot(dx, dz) > 8;
    arrow.position.set(this.x, 4.3 + (this.reducedMotion ? 0 : Math.sin(time * 5) * 0.15), this.z);
    arrow.rotation.y = Math.atan2(dx, dz);
  }

  /** The gate while roaming, the nearest remaining stack during a mission. */
  private target(): { x: number; z: number } | null {
    if (this.phase === "roam") return this.pickups.gateAt;
    if (this.phase !== "mission") return null;
    let best: Stack | null = null;
    let bestD = Infinity;
    for (const stack of this.stacks) {
      if (stack.collectedAt >= 0) continue;
      const d = (stack.x - this.x) ** 2 + (stack.z - this.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = stack;
      }
    }
    return best;
  }

  private findNearby(time: number) {
    if (this.pinned && (time > this.pinnedUntil || Math.hypot(this.pinned.x - this.x, this.pinned.z - this.z) > 90)) this.pinned = null;
    let best: Building | null = null;
    let bestD = NEAR_BUILDING;
    for (const b of this.buildings) {
      if (!b.entry) continue;
      const dx = Math.max(0, Math.abs(b.x - this.x) - b.hw);
      const dz = Math.max(0, Math.abs(b.z - this.z) - b.hd);
      if (dx > bestD || dz > bestD) continue;
      // Favour what the car is facing so the card does not flicker between both sides of a street.
      const ahead = (b.x - this.x) * Math.sin(this.heading) + (b.z - this.z) * Math.cos(this.heading);
      const d = Math.hypot(dx, dz) - (ahead > 0 ? 2 : 0) - (b === this.nearby ? 2.5 : 0);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best !== this.dismissed) this.dismissed = null;
    // At speed the card would only flash past; it appears once the car slows near a building.
    this.nearby = this.dismissed || Math.abs(this.speed) > 13 ? null : best;
  }

  private pick(clientX: number, clientY: number) {
    if (this.paused || this.finished) return;
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const ray = this.raycaster.ray;
    let best: Building | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      this.box.min.set(b.x - b.hw, 0, b.z - b.hd);
      this.box.max.set(b.x + b.hw, b.h, b.z + b.hd);
      if (!ray.intersectBox(this.box, this.hit)) continue;
      const d = this.hit.distanceToSquared(ray.origin);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best?.entry) {
      this.dismissed = null;
      this.pinned = best;
      this.pinnedUntil = this.time.value + 9;
      this.emitHud();
    }
  }

  private say(title: string, sub: string, seconds: number) {
    this.toastCounter += 1;
    this.toast = { id: this.toastCounter, title, sub };
    this.toastUntil = this.time.value + seconds;
  }

  private info(b: Building | null): BuildingInfo | null {
    if (!b?.entry) return null;
    return { id: b.id, entry: b.entry, district: this.opts.districts[b.month]?.title ?? "" };
  }

  private emitHud() {
    if (!this.opts.onHud || this.disposed) return;
    const target = this.target();
    this.opts.onHud({
      phase: this.phase,
      paused: this.paused,
      month: this.month,
      district: this.opts.districts[monthAt(this.x, this.z)]?.title ?? "",
      timeLeft: this.phase === "mission" ? Math.max(0, this.timeLeft) : null,
      monthCollected: this.monthCollected,
      monthTotal: this.stacks.length,
      score: Math.round(this.score),
      multiplier: this.multiplier,
      combo: Math.max(0, this.comboTimer / COMBO_WINDOW),
      boost: this.boost,
      boosting: this.boostTimer > 0,
      speed: Math.round(Math.abs(this.speed) * 3.6),
      monthStates: this.monthStates.slice(),
      x: this.x / CITY_W,
      z: this.z / CITY_D,
      heading: this.heading,
      targetX: (target?.x ?? this.x) / CITY_W,
      targetZ: (target?.z ?? this.z) / CITY_D,
      targetDistance: target ? Math.round(Math.hypot(target.x - this.x, target.z - this.z)) : 0,
      toast: this.toast,
      nearby: this.info(this.pinned ?? this.nearby),
      weather: SEASON_LABEL[SEASON_OF_MONTH[this.month]],
    });
  }
}
