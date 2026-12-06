import {
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { MONTH_LABEL, formatDay } from "@/lib/wrap/stats";
import { InputController } from "./input";
import { AdaptiveResolution, maxPixelRatio } from "./quality";
import { ROAD_HALF_WIDTH, RUNWAY, frameAt, lateralPoint, type TrackFrame } from "./track";
import type { EngineOptions, GameEvent, GamePhase, HudState, RunResult, TrackItem } from "./types";
import { Bin, color, emptySky, lerpSky, monthSky, toonRamp, type Shared, type SkyColors } from "./world/common";
import { createFinale, type FinaleWorld } from "./world/finale";
import { createGates, type GatesWorld } from "./world/gates";
import { createGlider, type GliderWorld } from "./world/glider";
import { createItems, type ItemsWorld } from "./world/items";
import { createParticles, type ParticlesWorld } from "./world/particles";
import { createProps } from "./world/props";
import { createRoad } from "./world/road";
import { createSky, type SkyWorld } from "./world/sky";

const INTRO_SECONDS = 2.7;
const AUTOPILOT_AFTER = 3;
const BASE_POINTS = [0, 10, 20, 40, 80];
const STORM_POINTS = 200;
const RING_POINTS = 15;
const MAX_MULTIPLIER = 8;
const EMBER_RADIUS = 1.35;
const RING_RADIUS = 1.9;
const STONE_RADIUS = 1.05;
const LAT_LIMIT = ROAD_HALF_WIDTH - 0.8;
const HUD_INTERVAL = 0.1;

const MOTE_LINES = {
  startQuiet: ["Quiet skies this year. Let's float.", "Calm forecast! Ride the updrafts with me."],
  start: ["Catch your embers! I'll cheer.", "Storm season ahead. Hold on!"],
  clear: ["Clear skies. Rest days count too.", "Breeze break! Fly the rings.", "Nap weather. Ride the updrafts.", "Sunny patch. Deep breaths."],
  streak: ["Heatwave! Whole streak lit.", "That streak is glowing!"],
  storm: ["You caught the big storm!"],
  maxCombo: ["×8! I'm fanning the flames."],
  hit: ["Bonk! Pumice is soft, keep going.", "Just a little pumice. Onward!"],
  calmMonth: ["A calm month. Enjoy the view.", "Nothing but blue sky here."],
  autopilot: ["I've got the wheel for a bit.", "Mote is steering! Grab it back anytime."],
} as const;

type MoteTopic = keyof typeof MOTE_LINES;

/**
 * Owns the renderer, scene, game rules and the frame loop. Framework-free so the React view only
 * mounts it and listens. Every resource is registered in a Bin; dispose() is idempotent.
 */
export class GameEngine {
  private readonly opts: EngineOptions;
  private readonly bin = new Bin();
  private readonly renderer: WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 1, 0.3, 1200);
  private readonly fog: Fog;
  private readonly hemi: HemisphereLight;
  private readonly sun: DirectionalLight;
  private readonly shared: Shared;
  private readonly input: InputController;
  private readonly resolution: AdaptiveResolution;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly sky: SkyWorld;
  private readonly items: ItemsWorld;
  private readonly glider: GliderWorld;
  private readonly particles: ParticlesWorld;
  private readonly gates: GatesWorld;
  private readonly finale: FinaleWorld;
  private readonly monthSkies: SkyColors[];
  private readonly skyNow = emptySky();
  private readonly frame: TrackFrame = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  private readonly point = { x: 0, y: 0, z: 0 };
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly camPos = new Vector3();
  private readonly camLook = new Vector3();
  private readonly finaleTarget = new Vector3();
  private readonly dayStates: Uint8Array;
  private readonly stormColor: Color;
  private readonly fogNear: number;
  private readonly fogFar: number;

  private phase: GamePhase = "intro";
  private paused = false;
  private running = false;
  private disposed = false;
  private finished = false;
  private lastTime: number | null = null;
  private clock = 0;
  private introT = 0;
  private finaleT = 0;
  private runTime = 0;
  private hudClock = 0;
  private s = 0;
  private speed = 0;
  private lat = 0;
  private latVel = 0;
  private idle = 0;
  private autopilot = false;
  private nextItem = 0;
  private nextDay = 0;
  private nextGate = 0;
  private multiplier = 1;
  private bestMultiplier = 1;
  private chain = 0;
  private score = 0;
  private flare = 0;
  private boostTimer = 0;
  private hitTimer = 0;
  private slowMo = 0;
  private flash = 0;
  private shake = 0;
  private fovKick = 0;
  private collectedCount = 0;
  private collectedDays = 0;
  private ringsCaught = 0;
  private autoCaught = 0;
  private ringsTotal = 0;
  private caughtBusiest = false;
  private daysVersion = 0;
  private gateToast: HudState["gateToast"] = null;
  private mote: HudState["mote"] = null;
  private moteUntil = 0;
  private moteCooldown = 0;
  private moteHop = 0;
  private moteCounter = 0;
  private inClear = -1;
  private camInit = false;
  private baseFov = 60;
  private readonly monthFirst: number[];
  private readonly monthLength: number[];
  private readonly look = new Vector3();
  private readonly swoop = new Vector3();
  private readonly stopPos = new Vector3();
  private readonly exhaustAt = new Vector3();
  private readonly white = new Color(1, 1, 1);
  private readonly trailColor: Color;

  constructor(opts: EngineOptions) {
    this.opts = opts;
    const { container, plan, palette } = opts;
    const tier = opts.tier ?? "high";
    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none";
    container.appendChild(this.canvas);
    const ratio = maxPixelRatio(tier);
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: tier === "high" && ratio < 1.5,
      powerPreference: "high-performance",
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(ratio);
    this.resolution = new AdaptiveResolution(ratio, tier === "low" ? 0.6 : 0.75);
    this.canvas.addEventListener("webglcontextlost", this.onContextLost);

    this.fogNear = tier === "low" ? 45 : 60;
    this.fogFar = tier === "low" ? 160 : 235;
    this.fog = new Fog(0x000000, this.fogNear, this.fogFar);
    this.scene.fog = this.fog;
    this.hemi = new HemisphereLight(0xffffff, 0x444444, 1.7);
    this.sun = new DirectionalLight(0xffffff, 1.9);
    this.sun.position.set(0.35, 0.8, -0.6);
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.shared = {
      bin: this.bin,
      plan,
      palette,
      tier,
      ramp: toonRamp(this.bin),
      time: { value: 0 },
      fadeNear: { value: this.fogNear * 0.9 },
      fadeFar: { value: this.fogFar },
    };
    this.monthSkies = Array.from({ length: 12 }, (_, month) => monthSky(month, plan.monthIntensity[month], palette.accents[0]));
    this.stormColor = color(palette.fire[1]);
    this.trailColor = color(palette.fire[2]);
    this.monthFirst = Array.from({ length: 12 }, () => -1);
    this.monthLength = Array.from({ length: 12 }, () => 0);
    plan.days.forEach((day, index) => {
      if (this.monthFirst[day.month] < 0) this.monthFirst[day.month] = index;
      this.monthLength[day.month] += 1;
    });
    this.dayStates = new Uint8Array(plan.days.length);
    this.ringsTotal = plan.items.filter((item) => item.kind === "ring").length;

    this.sky = createSky(this.shared);
    this.items = createItems(this.shared);
    this.glider = createGlider(this.shared);
    this.particles = createParticles(this.shared);
    this.gates = createGates(this.shared, opts.fonts);
    this.finale = createFinale(this.shared);
    this.scene.add(
      this.sky.group,
      createRoad(this.shared).group,
      createProps(this.shared).group,
      this.items.group,
      this.glider.root,
      this.glider.shadow,
      this.glider.mote,
      this.particles.group,
      this.gates.group,
      this.finale.group,
    );
    this.bin.addTree(this.scene);
    this.particles.setPixelRatio(ratio);

    this.input = new InputController(container, () => this.lat, () => this.togglePause());
    this.resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.resize());
    this.resizeObserver?.observe(container);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.resize();
    if (typeof document !== "undefined" && document.fonts) {
      document.fonts.ready.then(() => !this.disposed && this.gates.refresh()).catch(() => undefined);
    }
    this.place(0);
    this.say(plan.quiet ? "startQuiet" : "start", true);
  }

  /* ---------------- public API ---------------- */

  start() {
    if (this.disposed || this.running) return;
    this.running = true;
    this.lastTime = null;
    const source = this.opts.frameSource;
    if (source) source.start(this.onFrame);
    else this.renderer.setAnimationLoop(this.onFrame);
  }

  pause() {
    if (this.paused || this.disposed || this.phase === "done") return;
    this.paused = true;
    this.stopLoop();
    this.renderer.render(this.scene, this.camera);
    this.emitHud();
  }

  resume() {
    if (!this.paused || this.disposed) return;
    this.paused = false;
    this.start();
    this.emitHud();
  }

  togglePause() {
    if (this.paused) this.resume();
    else this.pause();
  }

  isPaused() {
    return this.paused;
  }

  requestFlare() {
    this.input.requestFlare();
  }

  getDayStates(): Uint8Array {
    return this.dayStates;
  }

  /** Ends the run now and returns the partial result. */
  skip(): RunResult {
    const result = this.result(true);
    this.phase = "done";
    this.finished = true;
    this.stopLoop();
    return result;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLoop();
    this.input.dispose();
    this.resizeObserver?.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.bin.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  /* ---------------- loop ---------------- */

  private stopLoop() {
    if (!this.running) return;
    this.running = false;
    if (this.opts.frameSource) this.opts.frameSource.stop();
    else this.renderer.setAnimationLoop(null);
  }

  private onFrame = (time: number) => {
    if (this.disposed || !this.running) return;
    const raw = this.lastTime === null ? 1000 / 60 : time - this.lastTime;
    this.lastTime = time;
    const ratio = this.resolution.sample(raw);
    if (ratio !== null) {
      this.renderer.setPixelRatio(ratio);
      this.particles.setPixelRatio(ratio);
    }
    const dt = Math.min(Math.max(raw / 1000, 0), 1 / 20);
    this.step(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private onVisibility = () => {
    if (document.visibilityState === "hidden" && (this.phase === "run" || this.phase === "intro")) this.pause();
  };

  private onContextLost = (event: Event) => {
    event.preventDefault();
    this.stopLoop();
    this.opts.onContextLost?.();
  };

  private resize() {
    const width = Math.max(1, this.opts.container.clientWidth);
    const height = Math.max(1, this.opts.container.clientHeight);
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.camera.aspect = aspect;
    // Keep ~74° of horizontal view so all seven lanes fit, within sane vertical limits.
    const vertical = (2 * Math.atan(Math.tan((74 * Math.PI) / 360) / aspect) * 180) / Math.PI;
    this.baseFov = Math.min(80, Math.max(52, vertical));
    this.camera.fov = this.baseFov + this.fovKick;
    this.camera.updateProjectionMatrix();
    if (this.paused) this.renderer.render(this.scene, this.camera);
  }

  /* ---------------- simulation ---------------- */

  private step(dt: number) {
    if (this.paused) return;
    this.clock += dt;
    this.shared.time.value = this.clock;

    if (this.phase === "intro") {
      this.introT += dt;
      if (this.introT >= INTRO_SECONDS) {
        this.phase = "run";
        this.emitHud();
      }
    } else if (this.phase === "run") {
      this.runTime += dt;
      this.simulate(dt);
      if (this.s >= this.finale.ringS) this.beginFinale();
    } else {
      // Finale, and "done" too: the constellation keeps breathing behind the summary.
      this.finaleT += dt;
      const stopAt = this.finale.ringS + 26;
      this.speed = Math.max(0, this.speed - dt * 14);
      this.s = Math.min(stopAt, this.s + this.speed * dt);
      this.latVel *= Math.exp(-dt * 3);
      this.lat *= Math.exp(-dt * 1.5);
      const landed = this.finale.update(this.finaleT - 1.2);
      if (landed && this.finaleT > 6.8) this.finish();
    }

    this.boostTimer = Math.max(0, this.boostTimer - dt);
    this.hitTimer = Math.max(0, this.hitTimer - dt);
    this.slowMo = Math.max(0, this.slowMo - dt);
    this.flash = Math.max(0, this.flash - dt * 2.8);
    this.shake = Math.max(0, this.shake - dt * 3);
    this.fovKick += ((this.boostTimer > 0 && !this.opts.reducedMotion ? 7 : 0) - this.fovKick) * (1 - Math.exp(-dt * 4));
    this.moteCooldown = Math.max(0, this.moteCooldown - dt);
    this.moteHop = Math.max(0, this.moteHop - dt);
    if (this.mote && this.clock > this.moteUntil) {
      this.mote = null;
      this.emitHud();
    }

    this.place(dt);
    this.gates.update(this.s);
    this.items.update(dt);
    this.camera.getWorldPosition(this.tmp);
    this.particles.update(dt, this.tmp);

    this.hudClock += dt;
    if (this.hudClock >= HUD_INTERVAL) {
      this.hudClock = 0;
      this.emitHud();
    }
  }

  private simulate(dt: number) {
    const plan = this.opts.plan;
    const input = this.input;
    if (input.touched) {
      input.touched = false;
      this.idle = 0;
      if (this.autopilot) {
        this.autopilot = false;
        this.emitHud();
      }
    } else {
      this.idle += dt;
      if (!this.autopilot && this.idle > AUTOPILOT_AFTER) {
        this.autopilot = true;
        this.say("autopilot");
      }
    }

    const before = this.lat;
    if (this.autopilot) {
      this.lat += (this.autoTarget() - this.lat) * (1 - Math.exp(-dt * 4.5));
    } else if (input.dragTarget !== null) {
      const target = Math.max(-LAT_LIMIT, Math.min(LAT_LIMIT, input.dragTarget));
      this.lat += (target - this.lat) * (1 - Math.exp(-dt * 14));
    } else {
      const want = input.axis * 10;
      this.latVel += (want - this.latVel) * (1 - Math.exp(-dt * (input.axis ? 9 : 12)));
      this.lat += this.latVel * dt;
    }
    this.lat = Math.max(-LAT_LIMIT, Math.min(LAT_LIMIT, this.lat));
    if (this.autopilot || input.dragTarget !== null) this.latVel = dt > 0 ? (this.lat - before) / dt : 0;

    if (input.consumeFlare() && this.flare >= 1) {
      this.flare = 0;
      this.boost(3);
    }

    const progress = Math.max(0, Math.min(1, (this.s - RUNWAY) / Math.max(1, plan.daysLength - RUNWAY)));
    const day = this.dayIndex();
    const month = plan.days[day]?.month ?? 0;
    const calm = this.inClear >= 0 ? 1.08 : 1;
    let target = (20 + 12 * progress) * (0.95 + 0.1 * plan.monthIntensity[month]) * calm;
    if (this.boostTimer > 0) target *= 1.45;
    if (this.hitTimer > 0) target *= 0.7;
    this.speed += (target - this.speed) * (1 - Math.exp(-dt * 2.2));
    const timeScale = this.slowMo > 0 && !this.opts.reducedMotion ? 0.55 : 1;
    this.s += this.speed * dt * timeScale;

    this.resolveItems();
    this.resolveDays();
    this.resolveGates();
    this.resolveClearSkies();
  }

  private autoTarget() {
    const items = this.opts.plan.items;
    let target = this.lat * 0.9;
    for (let i = this.nextItem; i < items.length; i += 1) {
      const item = items[i];
      if (item.s > this.s + 38) break;
      if (item.kind === "stone") {
        if (item.s < this.s + 12 && Math.abs(item.lat - target) < 1.5) target = item.lat + (item.lat > 0 ? -1.9 : 1.9);
        continue;
      }
      target = item.lat;
      break;
    }
    return Math.max(-LAT_LIMIT, Math.min(LAT_LIMIT, target));
  }

  private resolveItems() {
    const { plan } = this.opts;
    const items = plan.items;
    const magnet = this.boostTimer > 0 ? 1.6 : 1;
    while (this.nextItem < items.length && items[this.nextItem].s <= this.s) {
      const index = this.nextItem;
      const item = items[index];
      this.nextItem += 1;
      const distance = Math.abs(this.lat - item.lat);
      if (item.kind === "ember") {
        if (distance <= EMBER_RADIUS * magnet) this.collect(index, item);
        else {
          this.dayStates[item.day] = 2;
          this.daysVersion += 1;
          this.chain = 0;
          if (this.multiplier > 1) this.multiplier -= 1;
          this.emit({ type: "miss" });
        }
      } else if (item.kind === "ring") {
        if (distance <= RING_RADIUS * magnet) {
          this.items.hide(index);
          this.ringsCaught += 1;
          this.score += RING_POINTS * this.multiplier;
          this.flare = Math.min(1, this.flare + 0.12);
          this.burstAt(index, color(this.opts.palette.accents[1]), 14, 6);
          this.emit({ type: "ring" });
        }
      } else if (distance <= STONE_RADIUS && this.boostTimer <= 0) {
        this.items.hide(index);
        this.hitTimer = 0.8;
        this.multiplier = 1;
        this.chain = 0;
        if (!this.opts.reducedMotion) this.shake = 1;
        this.burstAt(index, color("#B9AEC2"), 16, 5);
        this.emit({ type: "hit" });
        this.say("hit");
      } else if (distance <= STONE_RADIUS) {
        // Boosting smashes straight through pumice.
        this.items.hide(index);
        this.burstAt(index, color("#B9AEC2"), 16, 7);
      }
    }
  }

  private collect(index: number, item: TrackItem) {
    const plan = this.opts.plan;
    const day = plan.days[item.day];
    this.items.hide(index);
    this.dayStates[item.day] = 3;
    this.daysVersion += 1;
    this.collectedCount += day.count;
    this.collectedDays += 1;
    if (this.autopilot) this.autoCaught += 1;
    this.score += (item.storm ? STORM_POINTS : BASE_POINTS[item.level]) * this.multiplier;
    this.chain += 1;
    // Mote can steer, but multipliers only grow under the player's own hands.
    if (!this.autopilot && this.chain % 5 === 0 && this.multiplier < MAX_MULTIPLIER) {
      this.multiplier += 1;
      this.bestMultiplier = Math.max(this.bestMultiplier, this.multiplier);
      this.emit({ type: "combo", multiplier: this.multiplier });
      if (this.multiplier === MAX_MULTIPLIER) this.say("maxCombo");
    }
    this.flare = Math.min(1, this.flare + 0.05 + item.level * 0.025);
    const tint = color(this.opts.palette.heat[item.level]).lerp(this.stormColor, 0.3);
    this.burstAt(index, tint, 6 + item.level * 4, 4 + item.level);
    this.emit({ type: "pickup", level: item.level, storm: item.storm });
    if (item.level === 4) this.flash = Math.max(this.flash, this.opts.reducedMotion ? 0.15 : 0.45);
    if (item.storm) {
      this.caughtBusiest = true;
      this.flash = this.opts.reducedMotion ? 0.25 : 1;
      this.boost(2.5);
      this.say("storm", true);
    }
    for (const run of plan.streaks) {
      if (run.to !== item.day) continue;
      let lit = true;
      for (let d = run.from; d <= run.to; d += 1) if (this.dayStates[d] !== 3) lit = false;
      if (lit) {
        const length = run.to - run.from + 1;
        this.score += length * 25;
        this.emit({ type: "streak", length });
        this.say("streak");
      }
    }
  }

  private resolveDays() {
    const days = this.opts.plan.days;
    while (this.nextDay < days.length && days[this.nextDay].s <= this.s) {
      if (days[this.nextDay].count === 0) {
        this.dayStates[this.nextDay] = 1;
        this.daysVersion += 1;
      }
      this.nextDay += 1;
    }
  }

  private resolveGates() {
    const gates = this.opts.plan.gates;
    while (this.nextGate < gates.length && gates[this.nextGate].s <= this.s) {
      const gate = gates[this.nextGate];
      this.nextGate += 1;
      if (gate.s > 12) this.slowMo = 0.6;
      this.gateToast = { id: this.nextGate, month: gate.month, label: `${MONTH_LABEL[gate.month]} · ${gate.total.toLocaleString("en-US")}` };
      this.emit({ type: "gate", month: gate.month });
      if (gate.total === 0) this.say("calmMonth");
      this.emitHud();
    }
  }

  private resolveClearSkies() {
    const skies = this.opts.plan.clearSkies;
    let current = -1;
    for (let i = 0; i < skies.length; i += 1) {
      if (this.s >= skies[i].from && this.s <= skies[i].to) {
        current = i;
        break;
      }
      if (skies[i].from > this.s) break;
    }
    if (current !== this.inClear) {
      if (current >= 0) this.say("clear");
      this.inClear = current;
      this.emitHud();
    }
  }

  private boost(seconds: number) {
    this.boostTimer = Math.max(this.boostTimer, seconds);
    this.emit({ type: "boost" });
  }

  private beginFinale() {
    this.phase = "finale";
    this.finaleT = 0;
    this.emit({ type: "finale" });
    // Camera settles above and behind the stopping point; the constellation hangs over the isle.
    const plan = this.opts.plan;
    const stop = frameAt(plan, this.finale.ringS + 26, { x: 0, y: 0, z: 0, heading: 0, pitch: 0 });
    this.finaleTarget.copy(this.sky.isleAnchor).add(this.tmp.set(0, 118, 0));
    const forward = this.tmp2.set(Math.sin(stop.heading), 0, -Math.cos(stop.heading));
    this.stopPos.set(stop.x, stop.y + 5, stop.z).addScaledVector(forward, -11);
    const camera = this.camera.clone();
    camera.fov = this.baseFov;
    camera.updateProjectionMatrix();
    camera.position.copy(this.stopPos);
    camera.lookAt(this.finaleTarget);
    camera.updateMatrixWorld();
    this.glider.root.getWorldPosition(this.tmp);
    this.finale.start(camera, this.finaleTarget, this.tmp.clone(), this.dayStates);
    this.emitHud();
  }

  private finish() {
    if (this.finished) return;
    this.finished = true;
    this.phase = "done";
    this.emit({ type: "fanfare" });
    this.emitHud();
    this.opts.onFinish?.(this.result(false));
  }

  /* ---------------- presentation ---------------- */

  private dayIndex() {
    const plan = this.opts.plan;
    return Math.max(0, Math.min(plan.days.length - 1, Math.round((this.s - RUNWAY) / plan.spacing)));
  }

  private place(dt: number) {
    const plan = this.opts.plan;
    const frame = frameAt(plan, this.s, this.frame);
    const glider = this.glider;
    const hover = 0.85 + Math.sin(this.clock * 3.1) * 0.08;
    lateralPoint(frame, this.lat, hover, this.point);
    glider.root.position.set(this.point.x, this.point.y, this.point.z);
    glider.root.rotation.set(0, -frame.heading, 0);
    const bank = Math.max(-0.5, Math.min(0.5, -this.latVel * 0.05));
    glider.body.rotation.set(frame.pitch + (this.hitTimer > 0 ? Math.sin(this.clock * 40) * 0.08 : 0), 0, bank, "YXZ");
    glider.setThrust(this.boostTimer > 0 ? 1 : this.phase === "intro" ? 0.2 + (this.introT / INTRO_SECONDS) * 0.4 : 0.45);
    lateralPoint(frame, this.lat, 0.04, this.point);
    glider.shadow.position.set(this.point.x, this.point.y, this.point.z);
    glider.shadow.rotation.set(0, -frame.heading, 0);

    const forward = this.tmp.set(Math.sin(frame.heading), 0, -Math.cos(frame.heading));
    const rightX = Math.cos(frame.heading);
    const rightZ = Math.sin(frame.heading);

    // Mote floats ahead-left of the glider and hops when it speaks.
    const hop = this.moteHop > 0 ? Math.abs(Math.sin(this.moteHop * 9)) * 0.6 : 0;
    glider.mote.position.set(
      glider.root.position.x + forward.x * 2.5 - rightX * 2.6,
      glider.root.position.y + 2.2 + Math.sin(this.clock * 1.7) * 0.18 + hop,
      glider.root.position.z + forward.z * 2.5 - rightZ * 2.6,
    );
    glider.mote.rotation.set(0, -frame.heading + Math.sin(this.clock * 0.8) * 0.2, Math.sin(this.clock * 1.3) * 0.08);
    glider.moteBody.scale.setScalar(this.phase === "finale" || this.phase === "done" ? Math.max(0, 1 - this.finaleT) : 1);

    // Exhaust trail.
    if (this.phase !== "done" && dt > 0) {
      glider.body.updateMatrixWorld();
      const back = this.tmp2.set(-forward.x, 0.15, -forward.z);
      const trailTint = this.boostTimer > 0 ? this.stormColor : this.trailColor;
      const perFrame = this.shared.tier === "low" ? 1 : 2;
      for (const exhaust of glider.exhausts) {
        for (let k = 0; k < perFrame; k += 1) {
          const at = this.exhaustAt.copy(exhaust).applyMatrix4(glider.body.matrixWorld);
          this.particles.trail(at, back, trailTint);
        }
      }
    }

    // Chase camera.
    const portrait = this.camera.aspect < 1;
    const back = portrait ? 8.6 : 8.5;
    const up = portrait ? 5 : 3.9;
    const follow = 0.55;
    const desired = this.tmp2.set(
      frame.x + rightX * this.lat * follow - forward.x * back,
      frame.y + up,
      frame.z + rightZ * this.lat * follow - forward.z * back,
    );
    const look = this.look.set(
      frame.x + rightX * this.lat * 0.7 + forward.x * 12,
      frame.y + 0.9,
      frame.z + rightZ * this.lat * 0.7 + forward.z * 12,
    );
    if (this.phase === "intro") {
      // Swoop from a high front-quarter view down to the chase position.
      const k = Math.min(1, this.introT / INTRO_SECONDS);
      const e = 1 - (1 - k) ** 3;
      const swoop = this.swoop.set(frame.x - forward.x * 3 + rightX * 5, frame.y + 13, frame.z - forward.z * 3 + rightZ * 5);
      desired.lerpVectors(swoop, desired, e);
      look.lerpVectors(glider.root.position, look, e);
    } else if (this.phase === "finale" || this.phase === "done") {
      const k = Math.min(1, this.finaleT / 2.2);
      const e = k * k * (3 - 2 * k);
      desired.lerp(this.stopPos, e);
      look.lerp(this.finaleTarget, e);
    }
    if (!this.camInit || dt === 0) {
      this.camPos.copy(desired);
      this.camLook.copy(look);
      this.camInit = true;
    } else {
      const k = 1 - Math.exp(-dt * (this.phase === "run" ? 6 : 3.5));
      this.camPos.lerp(desired, k);
      this.camLook.lerp(look, 1 - Math.exp(-dt * 8));
    }
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) {
      this.camera.position.x += Math.sin(this.clock * 53) * this.shake * 0.25;
      this.camera.position.y += Math.sin(this.clock * 61) * this.shake * 0.2;
    }
    this.camera.lookAt(this.camLook);
    const fov = this.baseFov + this.fovKick;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // Sky, fog and light follow the month, blending into the next in the month's last quarter.
    const day = this.dayIndex();
    const d = plan.days[day];
    const month = d?.month ?? 0;
    const within = this.monthLength[month] > 1 ? (day - this.monthFirst[month]) / (this.monthLength[month] - 1) : 0;
    const blend = Math.max(0, (within - 0.75) / 0.25);
    const nextMonth = Math.min(11, month + 1);
    lerpSky(this.monthSkies[month], this.monthSkies[nextMonth], blend * blend * (3 - 2 * blend), this.skyNow);
    const aurora = month === 11 ? 1 : month === 10 ? blend : 0;
    this.sky.setColors(this.skyNow, this.flash, aurora);
    this.camera.getWorldPosition(this.tmp);
    this.sky.follow(this.tmp);
    this.fog.color.copy(this.skyNow.horizon);
    this.renderer.setClearColor(this.skyNow.horizon);
    this.hemi.color.copy(this.skyNow.horizon).lerp(this.white, 0.45);
    this.hemi.groundColor.copy(this.skyNow.ground);
    this.sun.color.copy(this.skyNow.glow);
    const open = this.phase === "finale" || this.phase === "done" ? Math.min(1, this.finaleT / 2) : 0;
    this.fog.near = this.fogNear + open * 200;
    this.fog.far = this.fogFar + open * 700;
    this.shared.fadeFar.value = this.fog.far;
    this.shared.fadeNear.value = this.fog.near * 0.9;
    this.sky.setSeaFar(600 + open * 300);
  }

  private burstAt(index: number, tint: Color, count: number, speed: number) {
    const p = this.items.positions;
    this.tmp2.set(p[index * 3], p[index * 3 + 1], p[index * 3 + 2]);
    this.particles.burst(this.tmp2, tint, count, speed);
  }

  private say(topic: MoteTopic, force = false) {
    if (!force && this.moteCooldown > 0) return;
    const lines = MOTE_LINES[topic];
    const text = lines[this.moteCounter % lines.length];
    this.moteCounter += 1;
    this.mote = { id: this.moteCounter, text };
    this.moteUntil = this.clock + 2.8;
    this.moteCooldown = 4;
    this.moteHop = 0.7;
    this.emitHud();
  }

  private emit(event: GameEvent) {
    this.opts.onEvent?.(event);
  }

  private emitHud() {
    if (!this.opts.onHud || this.disposed) return;
    const plan = this.opts.plan;
    const day = plan.days[this.dayIndex()];
    this.opts.onHud({
      phase: this.phase,
      paused: this.paused,
      month: day?.month ?? 0,
      dateLabel: day ? formatDay(day.date) : "",
      score: this.score,
      multiplier: this.multiplier,
      flare: this.flare,
      flareReady: this.flare >= 1,
      boosting: this.boostTimer > 0,
      autopilot: this.autopilot,
      progress: Math.max(0, Math.min(1, (this.s - RUNWAY) / Math.max(1, plan.daysLength - RUNWAY))),
      daysVersion: this.daysVersion,
      gateToast: this.gateToast,
      mote: this.mote,
      countdown: this.phase === "intro" ? Math.max(0, 3 - Math.floor((this.introT / INTRO_SECONDS) * 3)) : 0,
      clearSky: this.inClear >= 0,
    });
  }

  private result(skipped: boolean): RunResult {
    const plan = this.opts.plan;
    const available = plan.total;
    // Embers Mote caught on autopilot count for the year, but only half toward the grade.
    const ratio = plan.activeDays >= 5
      ? (this.collectedDays - this.autoCaught * 0.5) / plan.activeDays
      : (this.collectedDays + this.ringsCaught) / Math.max(1, plan.activeDays + this.ringsTotal);
    const grade = ratio >= 0.9 ? "S" : ratio >= 0.7 ? "A" : ratio >= 0.45 ? "B" : "C";
    let streakLit = 0;
    if (plan.longestStreak) for (let d = plan.longestStreak.from; d <= plan.longestStreak.to; d += 1) if (this.dayStates[d] === 3) streakLit += 1;
    const monthCaught = Array.from({ length: 12 }, () => 0);
    const monthActive = Array.from({ length: 12 }, () => 0);
    plan.days.forEach((day, index) => {
      if (day.count === 0) return;
      monthActive[day.month] += 1;
      if (this.dayStates[index] === 3) monthCaught[day.month] += 1;
    });
    let bestMonth: RunResult["bestMonth"] = null;
    for (let month = 0; month < 12; month += 1) {
      if (!monthActive[month]) continue;
      const percent = Math.round((monthCaught[month] / monthActive[month]) * 100);
      if (!bestMonth || percent > bestMonth.percent || (percent === bestMonth.percent && monthActive[month] > monthActive[bestMonth.index])) {
        bestMonth = { index: month, percent };
      }
    }
    return {
      score: this.score,
      collected: this.collectedCount,
      available,
      percent: available > 0 ? Math.round((this.collectedCount / available) * 100) : 0,
      grade,
      bestMultiplier: this.bestMultiplier,
      streakLit,
      caughtBusiestDay: this.caughtBusiest,
      bestMonth,
      durationSec: Math.round(this.runTime * 10) / 10,
      skipped,
    };
  }
}
