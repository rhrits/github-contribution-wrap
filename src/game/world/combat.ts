import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  ConeGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  type BufferGeometry,
} from "three";
import { mulberry32 } from "@/engine/rng";
import { PITCH, ROAD, roadCentre } from "../layout";
import type { Shared } from "./common";
import { merge, prop, propBox, propMaterial, tinted, type PropOptions } from "./life";

export type Bug = { x: number; z: number; hp: number; kind: 0 | 1 | 2; alive: boolean };
export type CombatTick = {
  /** Bugs destroyed this frame, and the coins they are worth in total. */
  kills: number;
  bounty: number;
  /** Damage dealt to the player this frame, 0..1 of full health (before armour). */
  hurt: number;
  /** Indices of walkers hit by a bolt this frame. */
  walkersHit: number[];
  /** Bolts that struck something this frame. */
  hits: number;
};

/** Per kind: typo beetle, regression bug, heisenbug. */
const HP = [1, 3, 8];
const BOUNTY = [3, 6, 15];
const BITE = [0.08, 0.12, 0.2];
const SIZE = [0.8, 1.2, 1.9];
/** Collision radius in metres. */
const RADIUS = [0.42, 0.62, 1.0];
const CHASE_SPEED = [5.2, 4.3, 3.4];
const WANDER_SPEED = [1.6, 1.3, 1.0];
const SHELLS = [
  ["#e8432e", "#f08a4b", "#e0a437", "#d9756a"],
  ["#3f8f5a", "#2f6f8f", "#5a8f3f", "#3a9c94"],
  ["#7a4f8f", "#5b3fa8", "#8f3f7a"],
];
const SPARK = ["#ffd23f", "#9ccf6a", "#c79bff"];

const CHASE_RANGE = 22;
const FORGET_RANGE = 30;
const SPAWN_NEAR = 25;
const SPAWN_FAR = 45;
const DESPAWN = 78;
const BOLT_SPEED = 45;
const BOLT_RANGE = 30;
const BOLT_HEIGHT = 1.2;
const SQUASH_SPEED = 5;
const DYING = 0.75;

type Critter = Bug & {
  used: boolean;
  heading: number;
  /** Seconds until the next change of mind while wandering. */
  timer: number;
  /** Seconds until it may bite again. */
  cool: number;
  chasing: boolean;
  /** 1 just after a hit, fading to 0: the shell flashes white. */
  flash: number;
  /** Seconds since it was squashed; -1 while alive. */
  dying: number;
  age: number;
  /** 1 at the moment of a bite, fading to 0: a forward lunge. */
  lunge: number;
  shell: Color;
  phase: number;
};

type Bolt = { live: boolean; x: number; z: number; dx: number; dz: number; heading: number; gone: number; damage: number };

/** A cartoon beetle about 1 m long at scale 1, nose toward +z, feet on y = 0. */
function bugGeometry(kind: 0 | 1 | 2) {
  const parts: BufferGeometry[] = [];
  const shell: PropOptions = { tint: 1 };
  const dark = "#231f2b";
  const long = kind === 1 ? 1.25 : 1;
  parts.push(prop(new IcosahedronGeometry(0.5, 1).scale(0.8, 0.56, long).translate(0, 0.44, -0.05), "#ffffff", shell));
  parts.push(propBox(0.03, 0.04, 0.8 * long, 0, 0.725, -0.1, dark));
  parts.push(prop(new IcosahedronGeometry(0.26, 1).scale(1, 0.85, 0.9).translate(0, 0.4, 0.5 * long), dark));
  // Big worried eyes.
  for (const side of [-1, 1]) {
    const glow = kind === 2 ? 1 : 0;
    parts.push(prop(new IcosahedronGeometry(0.115, 1).translate(side * 0.14, 0.52, 0.66 * long), kind === 2 ? "#aef6ff" : "#fdfbf4", { glow }));
    parts.push(prop(new IcosahedronGeometry(0.055, 0).translate(side * 0.15, 0.53, 0.75 * long), dark));
    parts.push(propBox(0.03, 0.03, 0.34, side * 0.2, 0.74, 0.74 * long, dark, { wiggle: 5 + side }, -0.6, side * 0.5));
    parts.push(prop(new IcosahedronGeometry(0.045, 0).translate(side * 0.3, 0.85, 0.86 * long), kind === 2 ? "#ff8ad8" : dark, { glow, wiggle: 5 + side }));
  }
  for (let k = 0; k < 3; k += 1) {
    for (const side of [-1, 1]) {
      const z = (0.3 - k * 0.3) * long - 0.05;
      const wiggle = 1 + k + (side > 0 ? 1.5 : 0);
      // Thigh out to a knee at |x| = 0.66, shin down to the ground; past the knee the wiggle moves it as one piece.
      parts.push(propBox(0.4, 0.07, 0.07, side * 0.48, 0.36, z, dark, { wiggle }, 0, 0, side * 0.42));
      parts.push(propBox(0.07, 0.46, 0.07, side * 0.73, 0.21, z, dark, { wiggle }, 0, 0, side * 0.22));
    }
  }
  if (kind === 0) {
    for (const [x, z] of [
      [-0.2, 0.12],
      [0.2, 0.05],
      [-0.16, -0.26],
      [0.18, -0.3],
    ]) {
      parts.push(prop(new IcosahedronGeometry(0.075, 0).scale(1, 0.4, 1).translate(x, 0.68 - Math.abs(z) * 0.18, z), dark));
    }
  } else if (kind === 1) {
    for (let k = 0; k < 3; k += 1) {
      // Bands: thin slices of the shell, a touch proud of it.
      const at = 0.2 - k * 0.3;
      const girth = Math.sqrt(1 - (at / (0.5 * long)) ** 2) * 1.04;
      parts.push(prop(new IcosahedronGeometry(0.5, 1).scale(0.8 * girth, 0.56 * girth, 0.09).translate(0, 0.44, at - 0.05), dark));
    }
    for (const side of [-1, 1]) parts.push(prop(new ConeGeometry(0.06, 0.26, 5).rotateX(Math.PI / 2).rotateY(side * -0.35).translate(side * 0.12, 0.3, 0.86 * long), "#f6f1e6"));
  } else {
    const spots = ["#7ff3ff", "#ff8ad8", "#b8ff8a", "#7ff3ff", "#ff8ad8"];
    spots.forEach((hex, k) => {
      const a = k * 1.3 + 0.4;
      parts.push(prop(new IcosahedronGeometry(0.085, 0).scale(1, 0.5, 1).translate(Math.sin(a) * 0.22, 0.67 - (k % 2) * 0.05, Math.cos(a) * 0.26 - 0.08), hex, { glow: 1 }));
    });
    for (let k = 0; k < 3; k += 1) parts.push(prop(new ConeGeometry(0.07, 0.24, 5).translate(0, 0.8 - k * 0.03, 0.2 - k * 0.27), "#f6f1e6"));
  }
  return merge(parts);
}

export function createCombat(shared: Shared): {
  group: Group;
  readonly bugs: Bug[];
  /** How many bugs to keep alive around the player (0 clears the streets). */
  setTarget(count: number): void;
  /** Fires a bolt from (x, z) at height about 1.2 m along `heading` (0 faces +z, like the engine). */
  fire(x: number, z: number, heading: number, damage: number): void;
  /** A burst of sparks, for hits the engine decides on. */
  burst(x: number, z: number, hex: string): void;
  update(
    dt: number,
    time: number,
    player: { x: number; z: number; radius: number; onFoot: boolean; speed: number },
    walkers: readonly { x: number; z: number; placed: boolean; down: number }[],
    /** True when (x, z) is inside a building or off the island: bugs and bolts stop there. */
    blocked: (x: number, z: number) => boolean,
  ): CombatTick;
  /** Number of live bugs within `radius` of (x, z). */
  near(x: number, z: number, radius: number): number;
} {
  const { bin, tier, seed, reducedMotion } = shared;
  const low = tier === "low";
  const capacity = low ? 12 : 24;
  const boltCount = low ? 8 : 14;
  const sparkCount = low ? 56 : 128;
  const perBurst = reducedMotion ? 4 : low ? 7 : 12;
  const rng = mulberry32(seed ^ 0x51b6);
  const group = new Group();
  const clock = { value: 0 };

  const bugMaterial = propMaterial({ time: reducedMotion ? undefined : clock });
  const white = new Color("#ffffff");
  const meshes = ([0, 1, 2] as const).map((kind) => {
    const mesh = new InstancedMesh(bugGeometry(kind), bugMaterial, capacity);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, white);
    mesh.instanceColor?.setUsage(DynamicDrawUsage);
    group.add(mesh);
    bin.add(mesh.geometry);
    bin.add(mesh);
    return mesh;
  });
  bin.add(bugMaterial);
  const shells = SHELLS.map((list) => list.map((hex) => new Color(hex)));

  const pool: Critter[] = [];
  for (let i = 0; i < capacity; i += 1) {
    pool.push({ x: 0, z: 0, hp: 0, kind: 0, alive: false, used: false, heading: 0, timer: 0, cool: 0, chasing: false, flash: 0, dying: -1, age: 0, lunge: 0, shell: new Color(), phase: 0 });
  }

  // Bolts: a hot core inside a wider, dimmer sheath, both additive.
  const boltGeometry = merge([tinted(new BoxGeometry(0.07, 0.07, 1.9), "#ffffff"), tinted(new BoxGeometry(0.22, 0.22, 2.3), "#2f8fb0"), tinted(new OctahedronGeometry(0.2).translate(0, 0, 1.0), "#bdf6ff")]);
  const glowMaterial = new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false });
  const boltMesh = new InstancedMesh(boltGeometry, glowMaterial, boltCount);
  boltMesh.frustumCulled = false;
  boltMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  // Sparks share this material and are tinted per instance. Without colours of its own (all white) here, the
  // two meshes would want different shader programs and the renderer would switch between them every frame.
  boltMesh.setColorAt(0, white);
  const bolts: Bolt[] = [];
  for (let i = 0; i < boltCount; i += 1) bolts.push({ live: false, x: 0, z: 0, dx: 0, dz: 1, heading: 0, gone: 0, damage: 0 });
  let nextBolt = 0;

  const sparkMesh = new InstancedMesh(tinted(new OctahedronGeometry(0.1), "#ffffff"), glowMaterial, sparkCount);
  sparkMesh.frustumCulled = false;
  sparkMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  // Per spark: x, y, z, vx, vy, vz, life left, life at birth.
  const sparks = new Float32Array(sparkCount * 8);
  let nextSpark = 0;
  let liveSparks = 0;
  group.add(boltMesh, sparkMesh);
  bin.add(boltGeometry);
  bin.add(sparkMesh.geometry);
  bin.add(glowMaterial);
  bin.add(boltMesh);
  bin.add(sparkMesh);

  const dummy = new Object3D();
  const tone = new Color();
  const hidden = new Object3D();
  hidden.position.set(0, -50, 0);
  hidden.scale.set(0, 0, 0);
  hidden.updateMatrix();
  for (let i = 0; i < boltCount; i += 1) boltMesh.setMatrixAt(i, hidden.matrix);
  for (let i = 0; i < sparkCount; i += 1) {
    sparkMesh.setMatrixAt(i, hidden.matrix);
    sparkMesh.setColorAt(i, white);
  }

  const tick: CombatTick = { kills: 0, bounty: 0, hurt: 0, walkersHit: [], hits: 0 };
  let target = 0;
  let spawnIn = 0;
  let biteIn = 0;

  const sparksAt = (x: number, y: number, z: number, c: Color, amount: number, force: number) => {
    for (let n = 0; n < amount; n += 1) {
      const i = nextSpark;
      nextSpark = (nextSpark + 1) % sparkCount;
      const o = i * 8;
      if (sparks[o + 6] <= 0) liveSparks += 1;
      const a = rng() * Math.PI * 2;
      const out = (0.35 + rng() * 0.65) * force;
      const life = 0.3 + rng() * 0.35;
      sparks[o] = x;
      sparks[o + 1] = y;
      sparks[o + 2] = z;
      sparks[o + 3] = Math.sin(a) * out;
      sparks[o + 4] = 1.5 + rng() * force * 0.9;
      sparks[o + 5] = Math.cos(a) * out;
      sparks[o + 6] = life;
      sparks[o + 7] = life;
      sparkMesh.setColorAt(i, c);
    }
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  };

  const burst = (x: number, z: number, hex: string) => sparksAt(x, 0.9, z, tone.set(hex), perBurst, 5);

  /** Squashes a bug. `paid` is false when it is only being cleared away. */
  const squash = (bug: Critter, paid: boolean) => {
    bug.alive = false;
    bug.hp = 0;
    bug.dying = 0;
    if (paid) {
      tick.kills += 1;
      tick.bounty += BOUNTY[bug.kind];
    }
    sparksAt(bug.x, 0.5, bug.z, tone.set(SPARK[bug.kind]), perBurst + (paid ? bug.kind * 3 : -2), 4 + bug.kind);
  };

  const spawn = (px: number, pz: number, blocked: (x: number, z: number) => boolean) => {
    let slot: Critter | null = null;
    for (let i = 0; i < capacity; i += 1) {
      if (!pool[i].used) {
        slot = pool[i];
        break;
      }
    }
    if (!slot) return;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const a = rng() * Math.PI * 2;
      const d = SPAWN_NEAR + rng() * (SPAWN_FAR - SPAWN_NEAR);
      let x = px + Math.sin(a) * d;
      let z = pz + Math.cos(a) * d;
      // Snap one axis onto the nearest street so nothing hatches inside a block.
      const lane = (rng() - 0.5) * (ROAD - 4);
      if (rng() < 0.5) x = roadCentre(Math.round((x - ROAD / 2) / PITCH)) + lane;
      else z = roadCentre(Math.round((z - ROAD / 2) / PITCH)) + lane;
      const away = Math.hypot(x - px, z - pz);
      if (away < SPAWN_NEAR || away > SPAWN_FAR + 6 || blocked(x, z)) continue;
      const pick = rng();
      const kind = pick < 0.55 ? 0 : pick < 0.87 ? 1 : 2;
      slot.used = true;
      slot.alive = true;
      slot.kind = kind;
      slot.hp = HP[kind];
      slot.x = x;
      slot.z = z;
      slot.heading = rng() * Math.PI * 2;
      slot.timer = rng() * 2;
      slot.cool = 0.6;
      slot.chasing = false;
      slot.flash = 0;
      slot.dying = -1;
      slot.age = 0;
      slot.lunge = 0;
      slot.phase = rng() * 6;
      slot.shell.copy(shells[kind][Math.floor(rng() * shells[kind].length)]);
      return;
    }
  };

  const fire = (x: number, z: number, heading: number, damage: number) => {
    const bolt = bolts[nextBolt];
    nextBolt = (nextBolt + 1) % boltCount;
    bolt.live = true;
    bolt.dx = Math.sin(heading);
    bolt.dz = Math.cos(heading);
    bolt.x = x + bolt.dx * 0.5;
    bolt.z = z + bolt.dz * 0.5;
    bolt.heading = heading;
    bolt.gone = 0;
    bolt.damage = damage;
  };

  const update = (
    dt: number,
    time: number,
    player: { x: number; z: number; radius: number; onFoot: boolean; speed: number },
    walkers: readonly { x: number; z: number; placed: boolean; down: number }[],
    blocked: (x: number, z: number) => boolean,
  ) => {
    tick.kills = 0;
    tick.bounty = 0;
    tick.hurt = 0;
    tick.hits = 0;
    tick.walkersHit.length = 0;
    clock.value = time;
    const px = player.x;
    const pz = player.z;
    const fast = !player.onFoot && Math.abs(player.speed) > SQUASH_SPEED;

    let alive = 0;
    for (let i = 0; i < capacity; i += 1) if (pool[i].alive) alive += 1;
    // Fewer wanted than there are: the ones furthest down the pool pop without paying out.
    for (let i = capacity - 1; i >= 0 && alive > target; i -= 1) {
      if (!pool[i].alive) continue;
      squash(pool[i], false);
      alive -= 1;
    }
    spawnIn -= dt;
    biteIn -= dt;
    if (alive < target && spawnIn <= 0) {
      spawn(px, pz, blocked);
      spawnIn = 0.3 + rng() * 0.4;
    }

    for (let i = 0; i < capacity; i += 1) {
      const bug = pool[i];
      if (!bug.used) continue;
      if (bug.dying >= 0) {
        bug.dying += dt;
        if (bug.dying > DYING) bug.used = false;
        continue;
      }
      bug.age += dt;
      bug.cool = Math.max(0, bug.cool - dt);
      bug.flash = Math.max(0, bug.flash - dt * 6);
      bug.lunge = Math.max(0, bug.lunge - dt * 3.5);
      const dx = px - bug.x;
      const dz = pz - bug.z;
      const d = Math.hypot(dx, dz);
      if (d > DESPAWN) {
        bug.used = false;
        bug.alive = false;
        continue;
      }
      const r = RADIUS[bug.kind];
      const touch = player.radius + r;
      if (fast && d < touch + 0.2) {
        squash(bug, true);
        continue;
      }
      bug.chasing = d < (bug.chasing ? FORGET_RANGE : CHASE_RANGE);
      let pace = WANDER_SPEED[bug.kind];
      if (bug.chasing) {
        let turn = Math.atan2(dx, dz) - bug.heading;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        bug.heading += turn * Math.min(1, dt * 6);
        // Fresh from a bite it backs off; touching the player it holds its ground.
        pace = bug.lunge > 0.4 ? -1.6 : d < touch + 0.1 ? 0 : CHASE_SPEED[bug.kind];
      } else {
        bug.timer -= dt;
        if (bug.timer <= 0) {
          // Aimless, but drifting the player's way more often than not so the streets nearby stay lively.
          bug.heading = rng() < 0.6 ? Math.atan2(dx, dz) + (rng() - 0.5) * 2 : bug.heading + (rng() - 0.5) * 2.6;
          bug.timer = 1.4 + rng() * 2.6;
        }
      }
      const step = pace * dt;
      const sx = Math.sin(bug.heading) * step;
      const sz = Math.cos(bug.heading) * step;
      if (!blocked(bug.x + sx, bug.z + sz)) {
        bug.x += sx;
        bug.z += sz;
      } else if (!blocked(bug.x + sx, bug.z)) {
        bug.x += sx;
      } else if (!blocked(bug.x, bug.z + sz)) {
        bug.z += sz;
      } else if (!bug.chasing) {
        bug.heading += Math.PI * (0.6 + rng() * 0.8);
        bug.timer = 1 + rng() * 2;
      }
      // Keep bugs from stacking up on each other.
      for (let j = i + 1; j < capacity; j += 1) {
        const other = pool[j];
        if (!other.alive) continue;
        const ox = other.x - bug.x;
        const oz = other.z - bug.z;
        const gap = r + RADIUS[other.kind];
        const od = ox * ox + oz * oz;
        if (od >= gap * gap || od < 1e-6) continue;
        const push = ((gap - Math.sqrt(od)) / Math.sqrt(od)) * 0.5;
        if (!blocked(bug.x - ox * push, bug.z - oz * push)) {
          bug.x -= ox * push;
          bug.z -= oz * push;
        }
        if (!blocked(other.x + ox * push, other.z + oz * push)) {
          other.x += ox * push;
          other.z += oz * push;
        }
      }
      const reach = Math.hypot(px - bug.x, pz - bug.z);
      // A swarm takes turns: one bite at a time, so being surrounded hurts without being instant.
      if (player.onFoot && reach < touch + 0.3 && bug.cool <= 0 && biteIn <= 0) {
        tick.hurt += BITE[bug.kind];
        bug.cool = 1.1 + rng() * 0.5;
        bug.lunge = 1;
        biteIn = 0.45;
      }
      if (reach < touch && reach > 1e-3) {
        // Never inside the player: a slow or parked car shoulders them aside too.
        const nx = bug.x + ((bug.x - px) / reach) * (touch - reach);
        const nz = bug.z + ((bug.z - pz) / reach) * (touch - reach);
        if (!blocked(nx, nz)) {
          bug.x = nx;
          bug.z = nz;
        }
      }
    }

    // Bolts fly in short steps so nothing thin is skipped at low frame rates.
    for (let b = 0; b < boltCount; b += 1) {
      const bolt = bolts[b];
      if (!bolt.live) continue;
      let left = BOLT_SPEED * dt;
      while (bolt.live && left > 0) {
        const step = Math.min(0.5, left);
        left -= step;
        bolt.x += bolt.dx * step;
        bolt.z += bolt.dz * step;
        bolt.gone += step;
        if (bolt.gone > BOLT_RANGE) {
          bolt.live = false;
          break;
        }
        if (blocked(bolt.x, bolt.z)) {
          bolt.live = false;
          sparksAt(bolt.x - bolt.dx * 0.4, BOLT_HEIGHT, bolt.z - bolt.dz * 0.4, tone.set("#bdf6ff"), 4, 3);
          break;
        }
        for (let i = 0; i < capacity; i += 1) {
          const bug = pool[i];
          if (!bug.alive) continue;
          const reach = RADIUS[bug.kind] + 0.25;
          const ox = bug.x - bolt.x;
          const oz = bug.z - bolt.z;
          if (ox * ox + oz * oz > reach * reach) continue;
          bolt.live = false;
          tick.hits += 1;
          bug.hp -= bolt.damage;
          bug.flash = 1;
          bug.chasing = true;
          if (bug.hp <= 0) {
            squash(bug, true);
          } else {
            sparksAt(bolt.x, 0.7, bolt.z, tone.set("#bdf6ff"), 5, 3.5);
            // Knocked back; a heisenbug also blinks sideways, never where it was observed.
            const shove = bug.kind === 2 ? 0.25 : 0.7;
            const side = bug.kind === 2 ? (rng() < 0.5 ? -1.7 : 1.7) : 0;
            const nx = bug.x + bolt.dx * shove + bolt.dz * side;
            const nz = bug.z + bolt.dz * shove - bolt.dx * side;
            if (!blocked(nx, nz)) {
              bug.x = nx;
              bug.z = nz;
            }
          }
          break;
        }
        if (!bolt.live) break;
        for (let w = 0; w < walkers.length; w += 1) {
          const walker = walkers[w];
          if (!walker.placed || walker.down > 0) continue;
          const ox = walker.x - bolt.x;
          const oz = walker.z - bolt.z;
          if (ox * ox + oz * oz > 0.36 || tick.walkersHit.includes(w)) continue;
          bolt.live = false;
          tick.hits += 1;
          tick.walkersHit.push(w);
          sparksAt(bolt.x, BOLT_HEIGHT, bolt.z, tone.set("#ffe9a3"), 5, 3.5);
          break;
        }
      }
      if (bolt.live) {
        dummy.position.set(bolt.x, BOLT_HEIGHT, bolt.z);
        dummy.rotation.set(0, bolt.heading, 0);
        const fade = Math.min(1, (BOLT_RANGE - bolt.gone) / 4);
        dummy.scale.set(fade, fade, Math.min(1, bolt.gone / 1.6));
        dummy.updateMatrix();
        boltMesh.setMatrixAt(b, dummy.matrix);
      } else {
        boltMesh.setMatrixAt(b, hidden.matrix);
      }
    }
    boltMesh.instanceMatrix.needsUpdate = true;

    if (liveSparks > 0) {
      for (let i = 0; i < sparkCount; i += 1) {
        const o = i * 8;
        if (sparks[o + 6] <= 0) continue;
        sparks[o + 6] -= dt;
        if (sparks[o + 6] <= 0) {
          liveSparks -= 1;
          sparkMesh.setMatrixAt(i, hidden.matrix);
          continue;
        }
        sparks[o + 4] -= 12 * dt;
        sparks[o] += sparks[o + 3] * dt;
        sparks[o + 1] = Math.max(0.05, sparks[o + 1] + sparks[o + 4] * dt);
        sparks[o + 2] += sparks[o + 5] * dt;
        const size = 0.35 + (sparks[o + 6] / sparks[o + 7]) * 1.1;
        dummy.position.set(sparks[o], sparks[o + 1], sparks[o + 2]);
        dummy.rotation.set(sparks[o + 6] * 9, i, 0);
        dummy.scale.set(size, size, size);
        dummy.updateMatrix();
        sparkMesh.setMatrixAt(i, dummy.matrix);
      }
      sparkMesh.instanceMatrix.needsUpdate = true;
    }

    let n0 = 0;
    let n1 = 0;
    let n2 = 0;
    for (let i = 0; i < capacity; i += 1) {
      const bug = pool[i];
      if (!bug.used) continue;
      const size = SIZE[bug.kind];
      let wide = size;
      let tall = size;
      let lift = 0;
      if (bug.dying >= 0) {
        // Flattened with a wobble, then gone.
        const flat = Math.min(1, bug.dying / 0.14);
        const gone = Math.max(0, (bug.dying - 0.5) / (DYING - 0.5));
        wide = size * (1 + flat * 0.55 + Math.sin(bug.dying * 30) * 0.06 * (1 - gone)) * (1 - gone);
        tall = size * Math.max(0.07, 1 - flat * 0.93);
      } else {
        const born = Math.min(1, bug.age / 0.35);
        const pop = born * (1 + (1 - born) * 1.4);
        const pulse = bug.kind === 2 && !reducedMotion ? 1 + Math.sin(time * 5 + bug.phase) * 0.04 : 1;
        wide = size * pop * pulse;
        tall = size * pop * (1 + bug.flash * 0.18);
        lift = reducedMotion ? 0 : Math.abs(Math.sin(time * 9 + bug.phase)) * 0.05 * size + bug.lunge * 0.25;
      }
      const forward = bug.lunge * bug.lunge * 0.35;
      dummy.position.set(bug.x + Math.sin(bug.heading) * forward, lift, bug.z + Math.cos(bug.heading) * forward);
      dummy.rotation.set(-bug.lunge * 0.35, bug.heading, 0, "YXZ");
      dummy.scale.set(wide, tall, wide);
      dummy.updateMatrix();
      const mesh = meshes[bug.kind];
      const slot = bug.kind === 0 ? n0 : bug.kind === 1 ? n1 : n2;
      mesh.setMatrixAt(slot, dummy.matrix);
      mesh.setColorAt(slot, tone.copy(bug.shell).lerp(white, bug.flash).multiplyScalar(1 + bug.flash * 1.5));
      if (bug.kind === 0) n0 += 1;
      else if (bug.kind === 1) n1 += 1;
      else n2 += 1;
    }
    meshes[0].count = n0;
    meshes[1].count = n1;
    meshes[2].count = n2;
    for (let k = 0; k < 3; k += 1) {
      meshes[k].instanceMatrix.needsUpdate = true;
      const colours = meshes[k].instanceColor;
      if (colours) colours.needsUpdate = true;
    }
    return tick;
  };

  const near = (x: number, z: number, radius: number) => {
    let total = 0;
    for (let i = 0; i < capacity; i += 1) {
      const bug = pool[i];
      if (bug.alive && (bug.x - x) ** 2 + (bug.z - z) ** 2 <= radius * radius) total += 1;
    }
    return total;
  };

  return {
    group,
    bugs: pool,
    setTarget(count: number) {
      target = Math.max(0, Math.min(capacity, Math.round(count)));
    },
    fire,
    burst,
    update,
    near,
  };
}
