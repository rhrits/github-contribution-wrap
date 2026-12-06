import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32 } from "@/engine/rng";
import { BLOCK, PITCH, ROAD, roadCentre } from "../layout";
import { color, type Shared } from "./common";

export function tinted(geometry: BufferGeometry, hex: string) {
  const c = new Color(hex);
  const count = geometry.getAttribute("position").count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) data.set([c.r, c.g, c.b], i * 3);
  geometry.setAttribute("color", new Float32BufferAttribute(data, 3));
  return geometry;
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: string) {
  return tinted(new BoxGeometry(w, h, d).translate(x, y, z), hex);
}

export function merge(parts: BufferGeometry[]) {
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged;
}

/** A small hatchback, nose toward +z. White paint takes the instance (or material) colour. */
export function carGeometry(detail: boolean) {
  const parts = [
    box(1.9, 0.62, 4.2, 0, 0.66, 0, "#ffffff"),
    box(1.62, 0.56, 2.1, 0, 1.24, -0.25, "#2a3046"),
    box(1.7, 0.1, 2.2, 0, 1.56, -0.25, "#ffffff"),
    box(1.5, 0.16, 0.08, 0, 0.74, 2.1, "#fff3c4"),
    box(1.5, 0.16, 0.08, 0, 0.74, -2.1, "#c7362f"),
  ];
  for (const [x, z] of [
    [-0.95, 1.3],
    [0.95, 1.3],
    [-0.95, -1.3],
    [0.95, -1.3],
  ]) {
    parts.push(detail ? tinted(new CylinderGeometry(0.4, 0.4, 0.3, 10).rotateZ(Math.PI / 2).translate(x, 0.4, z), "#15151c") : box(0.3, 0.8, 0.8, x, 0.4, z, "#15151c"));
  }
  return merge(parts);
}

function pedestrianGeometry() {
  return merge([
    box(0.5, 0.74, 0.3, 0, 1.08, 0, "#ffffff"),
    box(0.14, 0.62, 0.18, -0.33, 1.1, 0, "#ffffff"),
    box(0.14, 0.62, 0.18, 0.33, 1.1, 0, "#ffffff"),
    box(0.34, 0.34, 0.34, 0, 1.66, 0, "#e9c7a5"),
    box(0.36, 0.12, 0.36, 0, 1.86, 0, "#3a2a22"),
    box(0.19, 0.7, 0.22, -0.13, 0.35, 0, "#2a2a38"),
    box(0.19, 0.7, 0.22, 0.13, 0.35, 0, "#2a2a38"),
  ]);
}

const FOLIAGE: Record<string, string> = {
  snow: "#eaf1f6",
  petals: "#f4a3c6",
  sun: "#63b35c",
  rain: "#3d8d59",
  leaves: "#e2852b",
};

const PINE: Record<string, string> = {
  snow: "#cfe0e2",
  petals: "#4f9a62",
  sun: "#3f8a52",
  rain: "#2f6f4a",
  leaves: "#4c7f45",
};

export function foliageColor(season: string) {
  return new Color(FOLIAGE[season] ?? FOLIAGE.sun);
}

export function pineColor(season: string) {
  return new Color(PINE[season] ?? PINE.sun);
}

type TreeSource = { forEachTree(visit: (x: number, z: number, s: number, pine: boolean) => void): void };

/** A fixed pool of instanced trees (leafy and pine) that is refilled from the loaded chunks. */
export function createTrees(shared: Shared, time: { value: number }, capacity: number) {
  const { bin, reducedMotion } = shared;
  const trunkMaterial = new MeshLambertMaterial({ color: "#6a4a3a" });
  const sway = (material: MeshLambertMaterial) => {
    if (reducedMotion) return material;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float swayPhase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
          float swayAmount = max(0.0, position.y - 1.6) * 0.07;
          transformed.x += sin(uTime * 1.3 + swayPhase) * swayAmount;
          transformed.z += cos(uTime * 1.1 + swayPhase) * swayAmount * 0.8;
        #endif`,
      );
    };
    return material;
  };
  const foliageMaterial = sway(new MeshLambertMaterial({ color: "#63b35c", flatShading: true }));
  const pineMaterial = sway(new MeshLambertMaterial({ color: "#3f8a52", flatShading: true }));
  const leafy = merge([
    new IcosahedronGeometry(1.5, 0).translate(0, 3.4, 0),
    new IcosahedronGeometry(1.05, 0).translate(0.95, 2.7, 0.35),
    new IcosahedronGeometry(1.1, 0).translate(-0.75, 2.9, -0.6),
  ]);
  const pine = merge([new ConeGeometry(1.35, 2.3, 6).translate(0, 2.5, 0), new ConeGeometry(1.05, 2, 6).translate(0, 3.7, 0), new ConeGeometry(0.7, 1.7, 6).translate(0, 4.8, 0)]);
  const trunks = new InstancedMesh(new CylinderGeometry(0.16, 0.26, 2.4, 5).translate(0, 1.2, 0), trunkMaterial, capacity);
  const leaves = new InstancedMesh(leafy, foliageMaterial, capacity);
  const pines = new InstancedMesh(pine, pineMaterial, Math.ceil(capacity / 2));
  for (const mesh of [trunks, leaves, pines]) {
    mesh.frustumCulled = false;
    mesh.count = 0;
  }
  const dummy = new Object3D();
  const shade = new Color();

  const refill = (source: TreeSource) => {
    let total = 0;
    let leafCount = 0;
    let pineCount = 0;
    const pineCapacity = Math.ceil(capacity / 2);
    source.forEachTree((x, z, s, isPine) => {
      if (total >= capacity || (isPine && pineCount >= pineCapacity)) return;
      const turn = (x * 12.9898 + z * 78.233) % (Math.PI * 2);
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, turn, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(total, dummy.matrix);
      total += 1;
      const v = 0.8 + (Math.abs(Math.sin(x * 3.1 + z * 1.7)) % 1) * 0.3;
      shade.setRGB(v, v * 0.98, v * 0.95);
      if (isPine) {
        pines.setMatrixAt(pineCount, dummy.matrix);
        pines.setColorAt(pineCount, shade);
        pineCount += 1;
      } else {
        leaves.setMatrixAt(leafCount, dummy.matrix);
        leaves.setColorAt(leafCount, shade);
        leafCount += 1;
      }
    });
    trunks.count = total;
    leaves.count = leafCount;
    pines.count = pineCount;
    for (const mesh of [trunks, leaves, pines]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };

  const group = new Group();
  group.add(trunks, leaves, pines);
  bin.addTree(group);
  bin.add(trunks);
  bin.add(leaves);
  bin.add(pines);
  return { group, foliageMaterial, pineMaterial, refill };
}

export type Walker = { bx: number; bz: number; t: number; speed: number; phase: number; hop: number; x: number; z: number; facing: number; hold: number; placed: boolean };

const WALK_SIDE = BLOCK + 2;
const WALK_LOOP = WALK_SIDE * 4;

/**
 * People strolling round the blocks on the footpath tiles. They hop clear of a moving car and stop to
 * face the player when `hold` is set (someone is talking to them).
 */
export function createPedestrians(shared: Shared, isLand: (bx: number, bz: number) => boolean) {
  const { bin, tier, seed, palette, reducedMotion } = shared;
  const count = tier === "low" ? 30 : 64;
  const rng = mulberry32(seed ^ 0x9e37);
  const mesh = new InstancedMesh(pedestrianGeometry(), new MeshLambertMaterial({ vertexColors: true }), count);
  mesh.frustumCulled = false;
  const coats = [...palette.accents, "#f3ecdd", "#5a6b8c", "#3f8f5a", "#c7362f"].map((hex) => color(hex));
  const walkers: Walker[] = [];
  for (let i = 0; i < count; i += 1) {
    walkers.push({ bx: 0, bz: 0, t: rng() * WALK_LOOP, speed: (1.1 + rng() * 0.9) * (rng() < 0.5 ? -1 : 1), phase: rng() * 6, hop: 0, x: 0, z: 0, facing: 0, hold: 0, placed: false });
    mesh.setColorAt(i, coats[i % coats.length]);
  }
  const dummy = new Object3D();

  const update = (dt: number, time: number, px: number, pz: number, carX: number, carZ: number, carSpeed: number) => {
    const pbx = Math.floor((px - ROAD / 2) / PITCH);
    const pbz = Math.floor((pz - ROAD / 2) / PITCH);
    for (let i = 0; i < count; i += 1) {
      const w = walkers[i];
      if (!w.placed || Math.abs(w.bx - pbx) > 2 || Math.abs(w.bz - pbz) > 2) {
        const bx = pbx + Math.floor(rng() * 5) - 2;
        const bz = pbz + Math.floor(rng() * 5) - 2;
        if (isLand(bx, bz)) {
          w.bx = bx;
          w.bz = bz;
          w.placed = true;
        } else if (!w.placed) {
          dummy.position.set(0, -50, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
      }
      if (w.hold > 0) w.hold -= dt;
      else w.t = (w.t + w.speed * dt + WALK_LOOP) % WALK_LOOP;
      const side = Math.floor(w.t / WALK_SIDE);
      const along = w.t - side * WALK_SIDE;
      const x0 = w.bx * PITCH + ROAD - 1;
      const z0 = w.bz * PITCH + ROAD - 1;
      let x = x0;
      let z = z0;
      let facing = 0;
      if (side === 0) {
        x = x0 + along;
        facing = Math.PI / 2;
      } else if (side === 1) {
        x = x0 + WALK_SIDE;
        z = z0 + along;
        facing = 0;
      } else if (side === 2) {
        x = x0 + WALK_SIDE - along;
        z = z0 + WALK_SIDE;
        facing = -Math.PI / 2;
      } else {
        z = z0 + WALK_SIDE - along;
        facing = Math.PI;
      }
      if (w.speed < 0) facing += Math.PI;
      const talking = w.hold > 0;
      if (talking) facing = Math.atan2(px - x, pz - z);
      if (w.hop <= 0 && Math.abs(carSpeed) > 3 && Math.hypot(x - carX, z - carZ) < 3.6) w.hop = 1;
      if (w.hop > 0) w.hop = Math.max(0, w.hop - dt * 1.8);
      w.x = x;
      w.z = z;
      w.facing = facing;
      const still = reducedMotion || talking;
      const stride = still ? 0 : Math.abs(Math.sin(time * 7 + w.phase)) * 0.09;
      dummy.position.set(x, stride + Math.sin(Math.PI * w.hop) * 1.3, z);
      dummy.rotation.set(0, facing + w.hop * Math.PI * 2, still ? 0 : Math.sin(time * 7 + w.phase) * 0.07);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  bin.add(mesh.geometry);
  bin.add(mesh.material as MeshLambertMaterial);
  bin.add(mesh);
  return { mesh, walkers, update };
}

export type TrafficCar = { x: number; z: number; heading: number; stun: number; i: number; j: number; dir: number; p: number; speed: number };

/** Intersections traffic may use: the island the player is on. */
export type TrafficBounds = { i0: number; i1: number; j0: number; j1: number };

const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
/** Left-hand traffic: cars keep this far left of the centre line. */
const LANE = 2.6;

export function createTraffic(shared: Shared, bounds: () => TrafficBounds) {
  const { bin, tier, seed, palette } = shared;
  const count = tier === "low" ? 9 : 16;
  const rng = mulberry32(seed ^ 0x7f4a);
  const mesh = new InstancedMesh(carGeometry(false), new MeshLambertMaterial({ vertexColors: true }), count);
  mesh.frustumCulled = false;
  const paints = [palette.accents[1], palette.accents[2], palette.accents[3], "#f3ecdd", "#7f8aa3", "#3f8f5a", "#d9d2c3"].map((hex) => color(hex));
  const cars: TrafficCar[] = [];
  for (let n = 0; n < count; n += 1) {
    cars.push({ x: 0, z: 0, heading: 0, stun: 0, i: -99, j: -99, dir: 0, p: 0, speed: 8 + rng() * 5 });
    mesh.setColorAt(n, paints[n % paints.length]);
  }
  const dummy = new Object3D();
  let area = bounds();

  const valid = (i: number, j: number) => i >= area.i0 && i <= area.i1 && j >= area.j0 && j <= area.j1;
  const clampI = (i: number) => Math.max(area.i0, Math.min(area.i1, i));
  const clampJ = (j: number) => Math.max(area.j0, Math.min(area.j1, j));
  const turn = (car: TrafficCar) => {
    const options = [car.dir, car.dir, (car.dir + 1) % 4, (car.dir + 3) % 4].filter((dir) => valid(car.i + DIRS[dir][0], car.j + DIRS[dir][1]));
    car.dir = options.length ? options[Math.floor(rng() * options.length)] : (car.dir + 2) % 4;
  };
  const target = (car: TrafficCar) => {
    const [dx, dz] = DIRS[car.dir];
    return { x: roadCentre(car.i) + dx * car.p + dz * LANE, z: roadCentre(car.j) + dz * car.p - dx * LANE };
  };

  const update = (dt: number, carX: number, carZ: number) => {
    area = bounds();
    const pi = Math.round((carX - ROAD / 2) / PITCH);
    const pj = Math.round((carZ - ROAD / 2) / PITCH);
    for (let n = 0; n < count; n += 1) {
      const car = cars[n];
      if (Math.abs(car.i - pi) > 5 || Math.abs(car.j - pj) > 5 || !valid(car.i, car.j)) {
        // Re-enter a few intersections away from the player, never right on top of them.
        const ring = 3 + Math.floor(rng() * 2);
        const side = Math.floor(rng() * 4);
        const slide = Math.floor(rng() * (ring * 2 + 1)) - ring;
        car.i = clampI(pi + (side === 0 ? ring : side === 2 ? -ring : slide));
        car.j = clampJ(pj + (side === 1 ? ring : side === 3 ? -ring : slide));
        if (Math.abs(car.i - pi) < 2 && Math.abs(car.j - pj) < 2) {
          car.i = clampI(pi >= (area.i0 + area.i1) / 2 ? pi - 3 : pi + 3);
        }
        car.dir = Math.floor(rng() * 4);
        turn(car);
        car.p = rng() * PITCH;
        const at = target(car);
        car.x = at.x;
        car.z = at.z;
        car.heading = Math.atan2(DIRS[car.dir][0], DIRS[car.dir][1]);
        car.stun = 0;
      }
      const [dx, dz] = DIRS[car.dir];
      if (car.stun > 0) {
        car.stun -= dt;
      } else {
        // Brake for the player when they are just ahead in this lane.
        const ahead = (carX - car.x) * dx + (carZ - car.z) * dz;
        const aside = Math.abs((carX - car.x) * dz - (carZ - car.z) * dx);
        const blocked = ahead > 0 && ahead < 9 && aside < 2.6;
        if (!blocked) car.p += car.speed * dt;
        if (car.p >= PITCH) {
          car.p -= PITCH;
          car.i += dx;
          car.j += dz;
          turn(car);
        }
      }
      const at = target(car);
      const k = 1 - Math.exp(-dt * 5);
      car.x += (at.x - car.x) * k;
      car.z += (at.z - car.z) * k;
      const want = Math.atan2(DIRS[car.dir][0], DIRS[car.dir][1]);
      let delta = want - car.heading;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      car.heading += delta * k;
      dummy.position.set(car.x, 0, car.z);
      dummy.rotation.set(0, car.heading, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  bin.add(mesh.geometry);
  bin.add(mesh.material as MeshLambertMaterial);
  bin.add(mesh);
  return { mesh, cars, update };
}
