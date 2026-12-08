import { Color, CylinderGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, TorusGeometry, type BufferGeometry } from "three";
import { BLOCK, PITCH, ROAD } from "../layout";
import type { WorldMap } from "../world-map";
import type { Shared } from "./common";
import { merge, prop, propMaterial } from "./life";

/** The wishing fountain at the centre of a region's plaza. `r` is the circle cars and walkers are kept out of. */
export type Fountain = { id: string; x: number; z: number; r: number };

const RADIUS = 2.9;
/** Blocks either side of the player that keep their fountain. */
const REACH = 2;
/** Plazas are at least three blocks apart, so a 5 × 5 window of blocks holds at most four. */
const MAX_FOUNTAINS = 4;
const DROPS = 8;
const TOSS_SECONDS = 0.75;
const SPLASH_SECONDS = 0.6;
const WATER_Y = 0.46;

const STONE = "#cfc8ba";
const STONE_DARK = "#a39c8f";
const WATER = "#5ec4e8";

/** A wide stone basin, a pedestal with an upper bowl, and still water in both. Centred on the origin. */
function fountainGeometry() {
  const parts: BufferGeometry[] = [];
  parts.push(prop(new CylinderGeometry(2.75, 2.9, 0.22, 20).translate(0, 0.11, 0), STONE_DARK));
  parts.push(prop(new CylinderGeometry(2.6, 2.7, 0.4, 20, 1, true).translate(0, 0.42, 0), STONE));
  parts.push(prop(new TorusGeometry(2.6, 0.11, 6, 20).rotateX(Math.PI / 2).translate(0, 0.62, 0), STONE));
  parts.push(prop(new CylinderGeometry(2.52, 2.52, 0.04, 20).translate(0, WATER_Y, 0), WATER, { glow: 0.35 }));
  parts.push(prop(new CylinderGeometry(0.34, 0.5, 1.5, 10).translate(0, 0.95, 0), STONE));
  parts.push(prop(new CylinderGeometry(1.05, 0.4, 0.3, 14).translate(0, 1.82, 0), STONE_DARK));
  parts.push(prop(new CylinderGeometry(0.96, 0.96, 0.03, 14).translate(0, 1.96, 0), WATER, { glow: 0.35 }));
  parts.push(prop(new CylinderGeometry(0.13, 0.2, 0.55, 8).translate(0, 2.22, 0), STONE));
  parts.push(prop(new IcosahedronGeometry(0.17, 1).translate(0, 2.58, 0), "#e9bd2c"));
  // The jet: a thin bright column above the finial.
  parts.push(prop(new CylinderGeometry(0.035, 0.06, 0.5, 6).translate(0, 2.95, 0), "#d8f4ff", { glow: 0.8 }));
  return merge(parts);
}

export function createFountains(shared: Shared, world: WorldMap): {
  group: Group;
  /** Call every frame; (px, pz) is the player. Returns true on the frame a tossed coin hits the water. */
  update(dt: number, time: number, px: number, pz: number): boolean;
  /** Fountains currently in the world (within about 2 blocks of the player). Stable array between rebuilds. */
  readonly fountains: Fountain[];
  /** The closest fountain whose centre is within `reach` metres of (x, z), or null. */
  nearest(x: number, z: number, reach: number): Fountain | null;
  /** Throws a coin from (x, y, z) into `fountain`. One coin is in the air at a time. */
  toss(fountain: Fountain, x: number, y: number, z: number): void;
  /** True while a tossed coin is still in the air. */
  readonly busy: boolean;
} {
  const { bin, tier, reducedMotion } = shared;
  const group = new Group();
  const material = propMaterial();
  const mesh = new InstancedMesh(fountainGeometry(), material, MAX_FOUNTAINS);
  mesh.frustumCulled = false;
  mesh.count = 0;
  // No part is tinted, but the prop material expects the instance colour attribute.
  mesh.setColorAt(0, new Color("#ffffff"));
  group.add(mesh);
  bin.add(mesh.geometry);
  bin.add(material);
  bin.add(mesh);

  const perFountain = tier === "low" ? 4 : DROPS;
  const drops = new InstancedMesh(new IcosahedronGeometry(0.07, 0), new MeshBasicMaterial({ color: "#d8f4ff", transparent: true, opacity: 0.85, depthWrite: false }), MAX_FOUNTAINS * DROPS);
  drops.frustumCulled = false;
  drops.count = 0;
  drops.instanceMatrix.setUsage(DynamicDrawUsage);
  group.add(drops);
  bin.add(drops.geometry);
  bin.add(drops.material as MeshBasicMaterial);
  bin.add(drops);

  const coin = new Mesh(new CylinderGeometry(0.11, 0.11, 0.03, 10), new MeshBasicMaterial({ color: "#ffc93f" }));
  coin.visible = false;
  const splash = new Mesh(new TorusGeometry(0.3, 0.035, 5, 16).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: "#eafaff", transparent: true, opacity: 0.9, depthWrite: false }));
  splash.visible = false;
  group.add(coin, splash);
  bin.addTree(coin);
  bin.addTree(splash);

  const fountains: Fountain[] = [];
  const dummy = new Object3D();
  let homeX = Number.NaN;
  let homeZ = Number.NaN;
  /** The coin in the air: where it left the hand, where it lands, and seconds flown. -1 when idle. */
  const flight = { t: -1, x0: 0, y0: 0, z0: 0, x1: 0, z1: 0 };
  let splashT = -1;

  const rebuild = (cx: number, cz: number) => {
    fountains.length = 0;
    for (let dz = -REACH; dz <= REACH; dz += 1) {
      for (let dx = -REACH; dx <= REACH; dx += 1) {
        const bx = cx + dx;
        const bz = cz + dz;
        const region = world.regionOfBlock(bx, bz);
        if (!region || region.plaza.bx !== bx || region.plaza.bz !== bz || fountains.length >= MAX_FOUNTAINS) continue;
        const fountain: Fountain = { id: `fountain:${region.index}`, x: bx * PITCH + ROAD + BLOCK / 2, z: bz * PITCH + ROAD + BLOCK / 2, r: RADIUS };
        dummy.position.set(fountain.x, 0, fountain.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(fountains.length, dummy.matrix);
        fountains.push(fountain);
      }
    }
    mesh.count = fountains.length;
    mesh.instanceMatrix.needsUpdate = true;
    drops.count = fountains.length * perFountain;
  };

  /** Droplets falling from the upper bowl into the basin, each on its own arc. */
  const spray = (time: number) => {
    for (let f = 0; f < fountains.length; f += 1) {
      const fountain = fountains[f];
      for (let k = 0; k < perFountain; k += 1) {
        const raw = (reducedMotion ? 0.35 : time * 0.9) + k / perFountain;
        const t = raw - Math.floor(raw);
        const angle = (k / perFountain) * Math.PI * 2 + f;
        const reach = 0.95 + t * 0.75;
        dummy.position.set(fountain.x + Math.sin(angle) * reach, 1.96 + t * 0.9 - t * t * 2.4, fountain.z + Math.cos(angle) * reach);
        dummy.rotation.set(0, 0, 0);
        const size = 0.6 + Math.sin(t * Math.PI) * 0.7;
        dummy.scale.set(size, size * 1.5, size);
        dummy.updateMatrix();
        drops.setMatrixAt(f * perFountain + k, dummy.matrix);
      }
    }
    drops.instanceMatrix.needsUpdate = true;
  };

  const update = (dt: number, time: number, px: number, pz: number) => {
    const cx = Math.floor((px - ROAD / 2) / PITCH);
    const cz = Math.floor((pz - ROAD / 2) / PITCH);
    const moved = cx !== homeX || cz !== homeZ;
    if (moved) {
      homeX = cx;
      homeZ = cz;
      rebuild(cx, cz);
    }
    if (fountains.length && (moved || !reducedMotion)) spray(time);

    let landed = false;
    if (flight.t >= 0) {
      flight.t += dt;
      const k = Math.min(1, flight.t / TOSS_SECONDS);
      coin.position.set(flight.x0 + (flight.x1 - flight.x0) * k, flight.y0 + (WATER_Y - flight.y0) * k + Math.sin(k * Math.PI) * 1.5, flight.z0 + (flight.z1 - flight.z0) * k);
      coin.rotation.set(reducedMotion ? 0 : k * 16, 0, reducedMotion ? 0 : k * 5);
      if (k >= 1) {
        flight.t = -1;
        coin.visible = false;
        landed = true;
        splashT = 0;
        splash.position.set(flight.x1, WATER_Y + 0.05, flight.z1);
        splash.visible = true;
      }
    }
    if (splashT >= 0) {
      splashT += dt;
      const k = Math.min(1, splashT / SPLASH_SECONDS);
      const size = reducedMotion ? 2 : 1 + k * 3;
      splash.scale.set(size, 1, size);
      (splash.material as MeshBasicMaterial).opacity = 0.9 * (1 - k);
      if (k >= 1) {
        splashT = -1;
        splash.visible = false;
      }
    }
    return landed;
  };

  const nearest = (x: number, z: number, reach: number) => {
    let best: Fountain | null = null;
    let bestD = reach;
    for (let i = 0; i < fountains.length; i += 1) {
      const d = Math.hypot(fountains[i].x - x, fountains[i].z - z);
      if (d <= bestD) {
        bestD = d;
        best = fountains[i];
      }
    }
    return best;
  };

  const toss = (fountain: Fountain, x: number, y: number, z: number) => {
    // Lands part of the way in from the rim, on the thrower's side of the pedestal.
    const dx = x - fountain.x;
    const dz = z - fountain.z;
    const d = Math.hypot(dx, dz) || 1;
    flight.t = 0;
    flight.x0 = x;
    flight.y0 = y;
    flight.z0 = z;
    flight.x1 = fountain.x + (dx / d) * 1.5;
    flight.z1 = fountain.z + (dz / d) * 1.5;
    coin.position.set(x, y, z);
    coin.visible = true;
  };

  return {
    group,
    update,
    fountains,
    nearest,
    toss,
    get busy() {
      return flight.t >= 0;
    },
  };
}
