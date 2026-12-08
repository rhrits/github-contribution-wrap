import { CylinderGeometry, Group, InstancedMesh, Object3D, type BufferGeometry } from "three";
import { hash2, mulberry32 } from "@/engine/rng";
import { DODGE, punchPhase, type Fighter } from "../boxing";
import { BLOCK, PITCH, ROAD } from "../layout";
import { DEFAULT_LOADOUT, HAIR_COLORS, OUTFIT_COLORS, SKINS, type Character } from "../loadout";
import { isPark, type WorldMap } from "../world-map";
import type { CharacterModel, Pose } from "./character";
import { color, type Shared } from "./common";
import { LOOK, createFigures, holdPose, merge, prop, propBox, propMaterial, type PropOptions } from "./life";

/** An outdoor boxing ring in the middle of a park. `r` is the circle cars and walkers are kept out of. */
export type Ring = { id: string; x: number; z: number; r: number };

/** Height of the canvas the boxers stand on. */
export const RING_FLOOR = 0.54;
/** Metres between the two boxers' feet. */
export const FIGHT_GAP = 1.16;
const RING_RADIUS = 3.7;
/** Blocks either side of the player that keep their ring. */
const REACH = 2;
/** A 5 × 5 window of blocks never holds more than five parks. */
const MAX_RINGS = 6;
const CROWD = 7;
/** Share of park blocks that get a ring. */
const RING_SHARE = 0.7;

const CANVAS = "#efe6d2";
const POST = "#d9dbe2";
const RED = "#c7362f";
const BLUE = "#3255a4";
const IRON = "#27272e";

/** Local spots around the ring for the crowd. The -x side is kept clear: the bout camera stands there. */
const SPOTS: [number, number][] = [
  [4.5, 0.3],
  [-1.5, 4.6],
  [1.1, -4.6],
  [4.4, -1.7],
  [1.9, 4.5],
  [-1.3, -4.5],
  [4.3, 1.9],
];

/** True when park block (bx, bz) of the world holds a ring: always the same answer for the same block. */
export function hasRing(world: WorldMap, bx: number, bz: number): boolean {
  if (!isPark(bx, bz)) return false;
  const region = world.regionOfBlock(bx, bz);
  if (!region || (region.plaza.bx === bx && region.plaza.bz === bz)) return false;
  return hash2(bx * 71 + 5, bz * 29 + 13) < RING_SHARE;
}

/** Raised canvas, corner posts with pads, three ropes a side, steps and a bell table. Centred on the origin. */
function ringGeometry() {
  const tint: PropOptions = { tint: 1 };
  const parts: BufferGeometry[] = [];
  parts.push(propBox(6.3, 0.5, 6.3, 0, 0.25, 0, "#ffffff", tint));
  parts.push(propBox(6.34, 0.08, 6.34, 0, 0.47, 0, IRON));
  parts.push(propBox(6.0, 0.05, 6.0, 0, 0.515, 0, CANVAS));
  parts.push(propBox(1.5, 0.012, 1.5, 0, 0.546, 0, "#ffffff", tint, 0, Math.PI / 4));
  const corner = 2.82;
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    parts.push(propBox(0.16, 1.5, 0.16, sx * corner, 1.25, sz * corner, POST));
    parts.push(propBox(0.3, 1.0, 0.3, sx * (corner - 0.06), 1.4, sz * (corner - 0.06), sx === sz ? (sx < 0 ? RED : BLUE) : CANVAS));
    parts.push(prop(new CylinderGeometry(0.1, 0.1, 0.06, 8).translate(sx * corner, 2.03, sz * corner), IRON));
  }
  const ropes = [0.98, 1.32, 1.66];
  ropes.forEach((y, n) => {
    const hex = n === 1 ? RED : "#f6f1e6";
    for (const side of [-1, 1]) {
      parts.push(propBox(corner * 2, 0.05, 0.05, 0, y, side * corner, hex));
      parts.push(propBox(0.05, 0.05, corner * 2, side * corner, y, 0, hex));
    }
  });
  // Steps up on the +z side.
  parts.push(propBox(1.3, 0.2, 0.55, 0, 0.1, 3.45, IRON));
  parts.push(propBox(1.3, 0.2, 0.3, 0, 0.3, 3.32, IRON));
  // The timekeeper's table and bell.
  parts.push(propBox(0.7, 0.72, 0.5, 3.75, 0.36, -2.6, "#8a5a36"));
  parts.push(propBox(0.78, 0.05, 0.58, 3.75, 0.745, -2.6, "#5b3b2b"));
  parts.push(prop(new CylinderGeometry(0.06, 0.17, 0.16, 10).translate(3.75, 0.86, -2.6), "#e9bd2c"));
  parts.push(propBox(0.05, 0.05, 0.05, 3.75, 0.96, -2.6, IRON));
  // A stool and a water bucket in the red corner.
  parts.push(prop(new CylinderGeometry(0.2, 0.17, 0.42, 8).translate(-2.3, 0.75, -2.3), RED));
  parts.push(prop(new CylinderGeometry(0.16, 0.13, 0.26, 8).translate(-3.5, 0.13, -2.9), "#9ea3ad"));
  return merge(parts);
}

type Fan = { x: number; z: number; facing: number; wide: number; tall: number; bits: number; phase: number };
type Site = { ring: Ring; fans: Fan[]; first: number };

export function createRings(shared: Shared, world: WorldMap): {
  group: Group;
  /** Call every frame; (px, pz) is the player. `lively` is the ring with a bout on: its crowd cheers. */
  update(time: number, px: number, pz: number, lively: Ring | null): void;
  /** Rings currently in the world (within about 2 blocks of the player). Stable array between rebuilds. */
  readonly rings: Ring[];
  /** The closest ring whose centre is within `reach` metres of (x, z), or null. */
  nearest(x: number, z: number, reach: number): Ring | null;
} {
  const { bin, palette, tier, reducedMotion } = shared;
  const group = new Group();
  const material = propMaterial();
  const skirts = [...palette.accents, BLUE, RED, "#2f6f8f", "#7a4f8f"].map((hex) => color(hex));
  const mesh = new InstancedMesh(ringGeometry(), material, MAX_RINGS);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.setColorAt(0, skirts[0]);
  group.add(mesh);
  bin.add(mesh.geometry);
  bin.add(material);
  bin.add(mesh);

  const crowd = tier === "low" ? 4 : CROWD;
  const figures = createFigures(shared, MAX_RINGS * CROWD);
  group.add(figures.mesh);

  const rings: Ring[] = [];
  const sites: Site[] = [];
  const dummy = new Object3D();
  let homeX = Number.NaN;
  let homeZ = Number.NaN;
  let wasLively: Ring | null = null;

  const pose = (fan: Fan, index: number, time: number, cheering: boolean) => {
    const t = reducedMotion ? 0 : time;
    if (cheering) {
      const hop = reducedMotion ? 0 : Math.max(0, Math.sin(t * 6.5 + fan.phase)) * 0.14;
      figures.place(index, fan.x, hop, fan.z, fan.facing, 0, Math.sin(t * 3 + fan.phase) * 0.05, fan.wide, fan.tall, 0, 2.5 + Math.sin(t * 7 + fan.phase * 2) * 0.4);
      return;
    }
    const shift = Math.sin(t * 0.8 + fan.phase);
    figures.place(index, fan.x, 0, fan.z, fan.facing + Math.sin(t * 0.4 + fan.phase * 3) * 0.14, 0, shift * 0.04, fan.wide, fan.tall, shift * 0.05, holdPose(fan.bits, time, fan.phase, reducedMotion));
  };

  const rebuild = (cx: number, cz: number, time: number, lively: Ring | null) => {
    rings.length = 0;
    sites.length = 0;
    let person = 0;
    for (let dz = -REACH; dz <= REACH; dz += 1) {
      for (let dx = -REACH; dx <= REACH; dx += 1) {
        const bx = cx + dx;
        const bz = cz + dz;
        if (rings.length >= MAX_RINGS || !hasRing(world, bx, bz)) continue;
        const ring: Ring = { id: `ring:${bx}:${bz}`, x: bx * PITCH + ROAD + BLOCK / 2, z: bz * PITCH + ROAD + BLOCK / 2, r: RING_RADIUS };
        dummy.position.set(ring.x, 0, ring.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(rings.length, dummy.matrix);
        mesh.setColorAt(rings.length, skirts[Math.floor(hash2(bx * 13 + 1, bz * 7 + 3) * skirts.length)]);
        rings.push(ring);

        const rng = mulberry32((Math.floor(hash2(bx * 19 + 2, bz * 23 + 5) * 4294967296) ^ 0x51ed) >>> 0);
        const fans: Fan[] = [];
        const first = person;
        for (let n = 0; n < crowd; n += 1) {
          const [sx, sz] = SPOTS[n];
          const x = ring.x + sx + (rng() - 0.5) * 0.5;
          const z = ring.z + sz + (rng() - 0.5) * 0.5;
          const look = figures.dress(person, rng, 0, LOOK.apron);
          fans.push({ x, z, facing: Math.atan2(ring.x - x, ring.z - z), wide: look.wide, tall: look.tall, bits: look.bits, phase: rng() * 6 });
          person += 1;
        }
        const cheering = lively !== null && lively.id === ring.id;
        fans.forEach((fan, n) => pose(fan, first + n, time, cheering));
        sites.push({ ring, fans, first });
      }
    }
    for (let i = person; i < MAX_RINGS * CROWD; i += 1) figures.hide(i);
    figures.commit();
    mesh.count = rings.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  const update = (time: number, px: number, pz: number, lively: Ring | null) => {
    const cx = Math.floor((px - ROAD / 2) / PITCH);
    const cz = Math.floor((pz - ROAD / 2) / PITCH);
    const moved = cx !== homeX || cz !== homeZ;
    if (moved) {
      homeX = cx;
      homeZ = cz;
      rebuild(cx, cz, time, lively);
    }
    const changed = lively !== wasLively;
    wasLively = lively;
    if (moved || !sites.length || (reducedMotion && !changed)) return;
    for (let s = 0; s < sites.length; s += 1) {
      const site = sites[s];
      if (Math.abs(site.ring.x - px) > 50 || Math.abs(site.ring.z - pz) > 50) continue;
      const cheering = lively !== null && lively.id === site.ring.id;
      for (let n = 0; n < site.fans.length; n += 1) pose(site.fans[n], site.first + n, time, cheering);
    }
    figures.commit();
  };

  const nearest = (x: number, z: number, reach: number) => {
    let best: Ring | null = null;
    let bestD = reach;
    for (let i = 0; i < rings.length; i += 1) {
      const d = Math.hypot(rings[i].x - x, rings[i].z - z);
      if (d <= bestD) {
        bestD = d;
        best = rings[i];
      }
    }
    return best;
  };

  return { group, update, rings, nearest };
}

/** What the boxer of each rank looks like. Built on the default look so new wardrobe fields keep working. */
export function rivalLook(tier: number): Character {
  const base = DEFAULT_LOADOUT.character;
  const looks: Partial<Character>[] = [
    { skin: SKINS[0], hairStyle: "short", hairColor: HAIR_COLORS[2], top: OUTFIT_COLORS[8], bottom: OUTFIT_COLORS[3], hat: "cap", hatColor: OUTFIT_COLORS[2] },
    { skin: SKINS[3], hairStyle: "bun", hairColor: HAIR_COLORS[0], top: OUTFIT_COLORS[2], bottom: OUTFIT_COLORS[7], hat: "none" },
    { skin: SKINS[2], hairStyle: "short", hairColor: HAIR_COLORS[0], top: OUTFIT_COLORS[1], bottom: OUTFIT_COLORS[8], hat: "headphones", hatColor: OUTFIT_COLORS[7] },
    { skin: SKINS[4], hairStyle: "mohawk", hairColor: HAIR_COLORS[4], top: OUTFIT_COLORS[4], bottom: OUTFIT_COLORS[7], hat: "none" },
    { skin: SKINS[1], hairStyle: "bald", hairColor: HAIR_COLORS[0], top: OUTFIT_COLORS[7], bottom: "#b8432f", hat: "none" },
  ];
  return { ...base, ...looks[Math.max(0, Math.min(looks.length - 1, Math.floor(tier)))] };
}

/**
 * Stands a character model in a ring as boxer `f`. `dir` is 1 for the boxer facing +z (the player, on the
 * -z side of the centre) and -1 for the one facing them.
 */
export function poseBoxer(model: CharacterModel, f: Fighter, ringX: number, ringZ: number, dir: 1 | -1, time: number, still: boolean) {
  let pose: Pose = "guard";
  let phase = 0;
  let forward = 0;
  let sideways = 0;
  let roll = 0;
  let tip = 0;
  let y = RING_FLOOR;
  if (f.act === "jab" || f.act === "hook") {
    pose = f.act;
    phase = punchPhase(f);
    forward = phase > 0 ? phase * 0.26 : phase * 0.07;
  } else if (f.act === "block") {
    pose = "block";
    forward = -0.05;
  } else if (f.act === "dodge") {
    const k = Math.sin(Math.min(1, f.t / DODGE.total) * Math.PI);
    sideways = f.side * 0.55 * k;
    roll = -dir * f.side * 0.32 * k;
  } else if (f.act === "hit") {
    const k = 1 - Math.min(1, f.t / Math.max(0.01, f.hold));
    pose = "hurt";
    forward = -0.18 * k;
  } else if (f.act === "down") {
    const k = Math.min(1, f.t / 0.55);
    const eased = k * k * (3 - 2 * k);
    pose = "hurt";
    tip = eased * (Math.PI / 2 - 0.06);
    forward = -0.35 * eased;
    y += 0.14 * eased;
  } else if (!still) {
    // Light on the feet while waiting.
    y += Math.abs(Math.sin(time * 5.5 + dir)) * 0.025;
    sideways = Math.sin(time * 1.7 + dir * 2) * 0.05;
  }
  const g = model.group;
  g.visible = true;
  g.position.set(ringX + sideways, y, ringZ - dir * (FIGHT_GAP / 2) + dir * forward);
  g.rotation.set(-dir * tip, dir > 0 ? 0 : Math.PI, roll);
  model.setShadow(false);
  model.animate(pose, phase, still);
}
