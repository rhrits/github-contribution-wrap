import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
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
  // Polyhedra come without an index; mixed with boxes, everything is merged unindexed.
  const mixed = parts.some((part) => !part.index) && parts.some((part) => part.index);
  const list = mixed ? parts.map((part) => (part.index ? part.toNonIndexed() : part)) : parts;
  const merged = mergeGeometries(list, false);
  for (const part of parts) part.dispose();
  if (mixed) for (const part of list) part.dispose();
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

export type PropOptions = {
  /** 1 = this part takes the instance colour; 0 keeps its own. */
  tint?: number;
  /** 0..1 of the part's colour added as light, so it reads as lit at night. */
  glow?: number;
  /** Only drawn on instances whose `iVariant` matches; -1 (default) = every instance. */
  variant?: number;
  /** Non-zero = a leg or feeler that wiggles; the value is its phase. */
  wiggle?: number;
};

/** Colours a part and tags it for `propMaterial`. */
export function prop(geometry: BufferGeometry, hex: string, options: PropOptions = {}) {
  tinted(geometry, hex);
  const count = geometry.getAttribute("position").count;
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) data.set([options.variant ?? -1, options.tint ?? 0, options.glow ?? 0, options.wiggle ?? 0], i * 4);
  geometry.setAttribute("aProp", new Float32BufferAttribute(data, 4));
  return geometry;
}

/** `prop` for a box, optionally turned (x, then y, then z) before it is moved into place. */
export function propBox(w: number, h: number, d: number, x: number, y: number, z: number, hex: string, options: PropOptions = {}, rx = 0, ry = 0, rz = 0) {
  const geometry = new BoxGeometry(w, h, d);
  if (rx) geometry.rotateX(rx);
  if (ry) geometry.rotateY(ry);
  if (rz) geometry.rotateZ(rz);
  return prop(geometry.translate(x, y, z), hex, options);
}

/**
 * Lambert material for instanced props built with `prop`: per-part instance tint, glow, optional
 * per-instance variants (needs an `iVariant` instanced attribute) and wiggling legs (needs `time`).
 * The mesh must have instance colours set before its first frame.
 */
export function propMaterial(options: { variants?: boolean; time?: { value: number } } = {}) {
  const material = new MeshLambertMaterial({ vertexColors: true });
  const variants = options.variants === true;
  const time = options.time;
  material.onBeforeCompile = (shader) => {
    if (time) shader.uniforms.uTime = time;
    const head = `attribute vec4 aProp;\nvarying float vGlow;\n${variants ? "attribute float iVariant;\n" : ""}${time ? "uniform float uTime;\n" : ""}`;
    const hide = variants ? "if (aProp.x > -0.5 && abs(aProp.x - iVariant) > 0.5) transformed = vec3(0.0);\n" : "";
    const wiggle = time
      ? `if (aProp.w != 0.0) {
          float wigglePhase = uTime * 21.0 + aProp.w * 2.1 + instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 1.3;
          float reach = clamp(abs(position.x) - 0.28, 0.0, 0.38);
          transformed.z += sin(wigglePhase) * reach * 0.32;
          transformed.y += max(0.0, cos(wigglePhase)) * reach * 0.16;
        }\n`
      : "";
    shader.vertexShader =
      head +
      shader.vertexShader
        .replace("#include <color_vertex>", "vColor = vec4(color * mix(vec3(1.0), instanceColor, aProp.y), 1.0);\nvGlow = aProp.z;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${hide}${wiggle}`);
    shader.fragmentShader = `varying float vGlow;\n${shader.fragmentShader}`.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;");
  };
  material.customProgramCacheKey = () => `prop:${variants ? 1 : 0}:${time ? 1 : 0}`;
  return material;
}

/** Bits of a figure's look: which optional parts it wears or carries. */
export const LOOK = { kurta: 1, longHair: 2, cap: 4, beanie: 8, bag: 16, backpack: 32, cup: 64, phone: 128, apron: 256, hood: 512, scarf: 1024, shades: 2048 } as const;
const HOLDING = LOOK.cup | LOOK.phone;

type FigurePart = {
  /** Shown when the figure has any of these bits; negative = shown when it has none of them; 0 = always. */
  mask?: number;
  /** 0 own colour, 1 coat, 2 trousers, 3 skin, 4 hair. */
  slot?: number;
  /** Height the part swings about, with how much it follows the walk cycle and the held-item pose. */
  pivot?: number;
  swing?: number;
  act?: number;
};

function figurePart(geometry: BufferGeometry, hex: string, part: FigurePart) {
  tinted(geometry, hex);
  const count = geometry.getAttribute("position").count;
  const info = new Float32Array(count * 2);
  const limb = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    info.set([part.mask ?? 0, part.slot ?? 0], i * 2);
    limb.set([part.pivot ?? 0, part.swing ?? 0, part.act ?? 0], i * 3);
  }
  geometry.setAttribute("aPart", new Float32BufferAttribute(info, 2));
  geometry.setAttribute("aLimb", new Float32BufferAttribute(limb, 3));
  return geometry;
}

/** A person about 1.8 m tall facing +z, feet on y = 0, with every optional part folded in. */
function figureGeometry() {
  const b = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, part: FigurePart = {}) => figurePart(new BoxGeometry(w, h, d).translate(x, y, z), hex, part);
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const leg = { pivot: 0.88, swing: side };
    parts.push(b(0.2, 0.74, 0.23, side * 0.13, 0.49, 0, "#ffffff", { ...leg, slot: 2 }));
    parts.push(b(0.21, 0.12, 0.34, side * 0.13, 0.06, 0.05, "#26232d", leg));
  }
  parts.push(b(0.52, 0.68, 0.3, 0, 1.19, 0, "#ffffff", { slot: 1 }));
  parts.push(b(0.46, 0.05, 0.31, 0, 0.87, 0, "#3a3340"));
  parts.push(b(0.57, 0.46, 0.35, 0, 0.7, 0, "#ffffff", { slot: 1, mask: LOOK.kurta }));
  parts.push(b(0.44, 0.74, 0.03, 0, 1.03, 0.17, "#f6f1e6", { mask: LOOK.apron }));
  parts.push(b(0.2, 0.04, 0.03, 0, 1.44, 0.17, "#f6f1e6", { mask: LOOK.apron }));
  // Left arm always swings; the right one is swapped for a bent arm when something is held.
  const shoulder = 1.47;
  parts.push(b(0.15, 0.56, 0.18, -0.335, 1.21, 0, "#ffffff", { slot: 1, pivot: shoulder, swing: 0.85 }));
  parts.push(b(0.13, 0.13, 0.15, -0.335, 0.87, 0, "#ffffff", { slot: 3, pivot: shoulder, swing: 0.85 }));
  parts.push(b(0.15, 0.56, 0.18, 0.335, 1.21, 0, "#ffffff", { slot: 1, pivot: shoulder, swing: -0.85, mask: -HOLDING }));
  parts.push(b(0.13, 0.13, 0.15, 0.335, 0.87, 0, "#ffffff", { slot: 3, pivot: shoulder, swing: -0.85, mask: -HOLDING }));
  const elbow = 1.17;
  const forearm = { pivot: elbow, act: 1 };
  parts.push(b(0.15, 0.34, 0.18, 0.335, 1.32, 0, "#ffffff", { slot: 1, mask: HOLDING }));
  parts.push(b(0.14, 0.26, 0.16, 0.335, 1.04, 0, "#ffffff", { ...forearm, slot: 1, mask: HOLDING }));
  parts.push(b(0.13, 0.12, 0.15, 0.335, 0.87, 0, "#ffffff", { ...forearm, slot: 3, mask: HOLDING }));
  parts.push(figurePart(new CylinderGeometry(0.065, 0.05, 0.16, 7).rotateX(Math.PI / 2).translate(0.335, 0.86, 0.12), "#f4efe2", { ...forearm, mask: LOOK.cup }));
  parts.push(figurePart(new CylinderGeometry(0.055, 0.055, 0.02, 7).rotateX(Math.PI / 2).translate(0.335, 0.86, 0.195), "#a8612d", { ...forearm, mask: LOOK.cup }));
  parts.push(b(0.1, 0.026, 0.2, 0.335, 0.87, 0.14, "#1c1c26", { ...forearm, mask: LOOK.phone }));
  parts.push(b(0.08, 0.006, 0.16, 0.335, 0.885, 0.15, "#9fd8ff", { ...forearm, mask: LOOK.phone }));
  // Head.
  parts.push(b(0.17, 0.08, 0.17, 0, 1.56, 0, "#ffffff", { slot: 3 }));
  parts.push(b(0.35, 0.34, 0.34, 0, 1.75, 0, "#ffffff", { slot: 3 }));
  parts.push(b(0.06, 0.07, 0.02, -0.085, 1.77, 0.175, "#1d1a24"));
  parts.push(b(0.06, 0.07, 0.02, 0.085, 1.77, 0.175, "#1d1a24"));
  parts.push(b(0.1, 0.025, 0.02, 0, 1.655, 0.175, "#8c4a3c"));
  parts.push(b(0.38, 0.13, 0.38, 0, 1.94, -0.005, "#ffffff", { slot: 4 }));
  parts.push(b(0.38, 0.24, 0.09, 0, 1.8, -0.15, "#ffffff", { slot: 4 }));
  parts.push(b(0.4, 0.5, 0.11, 0, 1.56, -0.17, "#ffffff", { slot: 4, mask: LOOK.longHair }));
  parts.push(b(0.4, 0.1, 0.4, 0, 2.03, 0, "#2f3b59", { mask: LOOK.cap }));
  parts.push(b(0.32, 0.04, 0.18, 0, 1.99, 0.27, "#2f3b59", { mask: LOOK.cap }));
  parts.push(b(0.41, 0.2, 0.41, 0, 2.0, 0, "#ffffff", { slot: 2, mask: LOOK.beanie }));
  parts.push(b(0.12, 0.1, 0.12, 0, 2.14, 0, "#f6f1e6", { mask: LOOK.beanie }));
  // Shoulder bag with its strap, and a backpack.
  parts.push(b(0.11, 0.27, 0.36, -0.37, 0.84, 0.02, "#8a5a36", { mask: LOOK.bag }));
  parts.push(b(0.12, 0.05, 0.37, -0.37, 0.95, 0.02, "#6d4426", { mask: LOOK.bag }));
  for (const z of [0.158, -0.158]) parts.push(figurePart(new BoxGeometry(0.06, 0.82, 0.02).rotateZ(-0.72).translate(-0.05, 1.22, z), "#6d4426", { mask: LOOK.bag }));
  parts.push(b(0.38, 0.46, 0.17, 0, 1.24, -0.235, "#3f8f8a", { mask: LOOK.backpack }));
  parts.push(b(0.26, 0.16, 0.05, 0, 1.13, -0.33, "#2c6b67", { mask: LOOK.backpack }));
  // Looks borrowed from the player's wardrobe: a hood down on the shoulders, a scarf, shades.
  parts.push(b(0.34, 0.2, 0.13, 0, 1.47, -0.2, "#ffffff", { slot: 1, mask: LOOK.hood }));
  parts.push(b(0.3, 0.09, 0.3, 0, 1.56, 0, "#d9756a", { mask: LOOK.scarf }));
  parts.push(b(0.1, 0.3, 0.03, 0.1, 1.38, 0.165, "#d9756a", { mask: LOOK.scarf }));
  parts.push(b(0.31, 0.065, 0.02, 0, 1.775, 0.18, "#15141b", { mask: LOOK.shades }));
  return merge(parts);
}

function figureMaterial() {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec2 aPart;
attribute vec3 aLimb;
attribute float iLook;
attribute vec2 iPose;
attribute vec3 iCoat;
attribute vec3 iLegs;
attribute vec3 iSkin;
attribute vec3 iHair;
${shader.vertexShader}`
      .replace(
        "#include <color_vertex>",
        `vec3 partTint = aPart.y < 0.5 ? vec3(1.0) : aPart.y < 1.5 ? iCoat : aPart.y < 2.5 ? iLegs : aPart.y < 3.5 ? iSkin : iHair;
        vColor = vec4(color * partTint, 1.0);`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        float limbAngle = -(aLimb.y * iPose.x + aLimb.z * iPose.y);
        float limbC = cos(limbAngle);
        float limbS = sin(limbAngle);
        objectNormal.yz = vec2(objectNormal.y * limbC - objectNormal.z * limbS, objectNormal.y * limbS + objectNormal.z * limbC);`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec2 limb = vec2(transformed.y - aLimb.x, transformed.z);
        transformed.y = aLimb.x + limb.x * limbC - limb.y * limbS;
        transformed.z = limb.x * limbS + limb.y * limbC;
        int partMask = int(abs(aPart.x) + 0.5);
        if (partMask != 0 && (((int(iLook + 0.5) & partMask) != 0) != (aPart.x > 0.0))) transformed = vec3(0.0);`,
      );
  };
  material.customProgramCacheKey = () => "figure";
  return material;
}

const SKIN = ["#f1d2b6", "#e3b78f", "#c99268", "#a97449", "#7c4f33"];
const HAIR = ["#1d1a22", "#2c211c", "#4a3023", "#7a4a2a", "#b98a4a", "#8c8c94", "#141418"];
const TROUSERS = ["#2a2f45", "#39507a", "#4a4a55", "#6b5a47", "#1f1f29", "#7d7461", "#31503f"];
const COATS = ["#f3ecdd", "#5a6b8c", "#3f8f5a", "#c7362f", "#e0a437", "#7a4f8f", "#2f6f8f", "#d9756a", "#40434f"];

export type FigureLook = { bits: number; wide: number; tall: number };

/**
 * A pool of instanced people sharing one draw call: outfit colours, optional parts (`LOOK` bits),
 * swinging limbs and a bent arm for whatever they hold. Used for passers-by and the stall crowds.
 */
export function createFigures(shared: Shared, capacity: number) {
  const { bin, palette } = shared;
  const geometry = figureGeometry();
  const attribute = (name: string, size: number, dynamic: boolean) => {
    const attr = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
    if (dynamic) attr.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attr);
    return attr;
  };
  const look = attribute("iLook", 1, false);
  const pose = attribute("iPose", 2, true);
  const coat = attribute("iCoat", 3, false);
  const legs = attribute("iLegs", 3, false);
  const skin = attribute("iSkin", 3, false);
  const hair = attribute("iHair", 3, false);
  const mesh = new InstancedMesh(geometry, figureMaterial(), capacity);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const dummy = new Object3D();
  dummy.rotation.order = "YXZ";
  const coats = [...palette.accents, ...COATS].map((hex) => color(hex));
  const tones = (list: string[]) => list.map((hex) => color(hex));
  const skins = tones(SKIN);
  const hairs = tones(HAIR);
  const trousers = tones(TROUSERS);
  const pick = (list: Color[], roll: number) => list[Math.min(list.length - 1, Math.floor(roll * list.length))];
  const write = (attr: InstancedBufferAttribute, i: number, c: Color) => attr.setXYZ(i, c.r, c.g, c.b);

  /** Dresses figure `i` from a random stream. `forced` bits are always worn; `banned` bits never. */
  const dress = (i: number, rng: () => number, forced = 0, banned = 0): FigureLook => {
    let bits = 0;
    if (rng() < 0.3) bits |= LOOK.kurta;
    if (rng() < 0.34) bits |= LOOK.longHair;
    const hat = rng();
    if (hat < 0.16) bits |= LOOK.cap;
    else if (hat < 0.28) bits |= LOOK.beanie;
    else if (hat < 0.37) bits |= LOOK.shades;
    const carry = rng();
    if (carry < 0.2) bits |= LOOK.bag;
    else if (carry < 0.36) bits |= LOOK.backpack;
    else if (carry < 0.46) bits |= LOOK.scarf;
    else if (carry < 0.6) bits |= LOOK.hood;
    const hand = rng();
    if (hand < 0.18) bits |= LOOK.cup;
    else if (hand < 0.36) bits |= LOOK.phone;
    bits = (bits | forced) & ~banned;
    look.setX(i, bits);
    write(coat, i, pick(coats, rng()));
    write(legs, i, pick(trousers, rng()));
    write(skin, i, pick(skins, rng()));
    write(hair, i, pick(hairs, rng()));
    for (const attr of [look, coat, legs, skin, hair]) attr.needsUpdate = true;
    return { bits, wide: 0.88 + rng() * 0.22, tall: 0.84 + rng() * 0.14 };
  };

  /** `pitch` tips the figure backwards about its feet; `swing` drives the walk cycle; `act` bends the holding arm (radians). */
  const place = (i: number, x: number, y: number, z: number, facing: number, pitch: number, roll: number, wide: number, tall: number, swing: number, act: number) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(pitch, facing, roll);
    dummy.scale.set(wide, tall, wide);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    pose.setXY(i, swing, act);
  };

  const hide = (i: number) => {
    dummy.position.set(0, -50, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  };

  const commit = () => {
    mesh.instanceMatrix.needsUpdate = true;
    pose.needsUpdate = true;
  };

  for (let i = 0; i < capacity; i += 1) hide(i);
  bin.add(geometry);
  bin.add(mesh.material as MeshLambertMaterial);
  bin.add(mesh);
  return { mesh, dress, place, hide, commit };
}

/** How far the holding arm is bent: phones are read, cups are sipped now and then. */
export function holdPose(bits: number, time: number, phase: number, still: boolean) {
  if (bits & LOOK.phone) return 2.05;
  if (!(bits & LOOK.cup)) return 0;
  if (still) return 1.35;
  const sip = Math.max(0, Math.sin(time * 0.7 + phase) - 0.72) / 0.28;
  return 1.35 + sip * sip * (3 - 2 * sip) * 1.2;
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
  // Every tree is drawn every frame, so the low tier gets a lighter crown and trunk.
  const low = shared.tier === "low";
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
  const leafy = merge(
    low
      ? [new IcosahedronGeometry(1.55, 0).translate(0, 3.4, 0), new IcosahedronGeometry(1.2, 0).translate(0.5, 2.7, -0.3)]
      : [new IcosahedronGeometry(1.5, 0).translate(0, 3.4, 0), new IcosahedronGeometry(1.05, 0).translate(0.95, 2.7, 0.35), new IcosahedronGeometry(1.1, 0).translate(-0.75, 2.9, -0.6)],
  );
  const cone = (r: number, h: number, y: number) => new ConeGeometry(r, h, low ? 5 : 6).translate(0, y, 0);
  const pine = merge(low ? [cone(1.35, 2.6, 2.6), cone(0.95, 2.6, 4.3)] : [cone(1.35, 2.3, 2.5), cone(1.05, 2, 3.7), cone(0.7, 1.7, 4.8)]);
  const trunks = new InstancedMesh(new CylinderGeometry(0.16, 0.26, 2.4, low ? 4 : 5, 1, true).translate(0, 1.2, 0), trunkMaterial, capacity);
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

export type Walker = {
  bx: number;
  bz: number;
  t: number;
  speed: number;
  phase: number;
  hop: number;
  x: number;
  z: number;
  facing: number;
  hold: number;
  placed: boolean;
  /** Seconds left lying knocked over; 0 = up. */
  down: number;
};

const WALK_SIDE = BLOCK + 2;
const WALK_LOOP = WALK_SIDE * 4;
const KNOCK_TIME = 4.2;

/**
 * People strolling round the blocks on the footpath tiles. They hop clear of a moving car, stop to
 * face the player when `hold` is set (someone is talking to them) and lie dazed for a few seconds
 * after `knock`.
 */
export function createPedestrians(shared: Shared, isLand: (bx: number, bz: number) => boolean) {
  const { tier, seed, reducedMotion } = shared;
  const count = tier === "low" ? 30 : 64;
  const rng = mulberry32(seed ^ 0x9e37);
  const figures = createFigures(shared, count);
  const mesh = figures.mesh;
  const walkers: Walker[] = [];
  const looks: FigureLook[] = [];
  for (let i = 0; i < count; i += 1) {
    looks.push(figures.dress(i, rng, 0, LOOK.apron));
    // Someone reading a phone or carrying tea ambles; the rest keep a brisk pace.
    const slow = (looks[i].bits & (LOOK.cup | LOOK.phone)) !== 0;
    walkers.push({ bx: 0, bz: 0, t: rng() * WALK_LOOP, speed: (slow ? 0.9 + rng() * 0.5 : 1.2 + rng() * 0.9) * (rng() < 0.5 ? -1 : 1), phase: rng() * 6, hop: 0, x: 0, z: 0, facing: 0, hold: 0, placed: false, down: 0 });
  }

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
          w.down = 0;
        } else if (!w.placed) {
          figures.hide(i);
          continue;
        }
      }
      const wasDown = w.down > 0;
      if (wasDown) w.down = Math.max(0, w.down - dt);
      if (w.hold > 0) w.hold -= dt;
      else if (!wasDown) w.t = (w.t + w.speed * dt + WALK_LOOP) % WALK_LOOP;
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
      const talking = !wasDown && w.hold > 0;
      if (talking) facing = Math.atan2(px - x, pz - z);
      if (!wasDown && w.hop <= 0 && Math.abs(carSpeed) > 3 && Math.hypot(x - carX, z - carZ) < 3.6) w.hop = 1;
      if (w.hop > 0) w.hop = Math.max(0, w.hop - dt * 1.8);
      w.x = x;
      w.z = z;
      w.facing = facing;
      const look = looks[i];
      if (wasDown) {
        // Topple backwards, lie there with feet twitching, then sit up again.
        const fall = Math.min(1, (KNOCK_TIME - w.down) / 0.28);
        const rise = Math.min(1, w.down / 0.7);
        const flat = Math.min(fall * fall, rise * rise * (3 - 2 * rise));
        const bounce = fall < 1 ? 0 : Math.max(0, Math.sin((KNOCK_TIME - w.down - 0.28) * 9)) * Math.exp(-(KNOCK_TIME - w.down - 0.28) * 5) * 0.35;
        const twitch = reducedMotion ? 0 : Math.sin(time * 11 + w.phase) * 0.22 * flat;
        figures.place(i, x, flat * 0.17 + bounce, z, facing, -flat * (Math.PI / 2), Math.sin(w.phase * 7) * 0.2 * flat, look.wide, look.tall, twitch, holdPose(look.bits, time, w.phase, true) * (1 - flat));
        continue;
      }
      const still = reducedMotion || talking;
      const pace = 3.2 + Math.abs(w.speed) * 2.6;
      const cycle = Math.sin(time * pace + w.phase);
      const stride = still ? 0 : Math.abs(Math.cos(time * pace + w.phase)) * 0.05;
      figures.place(
        i,
        x,
        stride + Math.sin(Math.PI * w.hop) * 1.3,
        z,
        facing + w.hop * Math.PI * 2,
        0,
        still ? 0 : cycle * 0.035,
        look.wide,
        look.tall,
        still ? 0 : cycle * 0.46,
        holdPose(look.bits, time, w.phase, still),
      );
    }
    figures.commit();
  };

  /** Topples walker `index`; they get up and walk on after about four seconds. */
  const knock = (index: number) => {
    const w = walkers[index];
    if (!w || !w.placed || w.down > 0) return;
    w.down = KNOCK_TIME;
    w.hold = 0;
    w.hop = 0;
  };

  return { mesh, walkers, update, knock };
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

const HATCH = 0;
const TAXI = 1;
const VAN = 2;
const AUTO = 3;
const BUS = 4;
const BIKE = 5;
const KINDS = 6;

/** One geometry per kind of traffic, indexed by kind. Noses toward +z. */
function trafficGeometries() {
  const parts: BufferGeometry[] = [];
  const glass = "#27304a";
  const tyre = "#15151c";
  const wheel = (variant: number, x: number, z: number, r: number) => parts.push(prop(new CylinderGeometry(r, r, 0.28, 8).rotateZ(Math.PI / 2).translate(x, r, z), tyre, { variant }));
  const lamps = (variant: number, w: number, y: number, z: number) => {
    for (const side of [-1, 1]) {
      parts.push(propBox(0.36, 0.17, 0.08, side * (w / 2 - 0.28), y, z, "#fff3c4", { variant, glow: 0.8 }));
      parts.push(propBox(0.36, 0.15, 0.08, side * (w / 2 - 0.28), y, -z, "#d8382f", { variant, glow: 0.5 }));
    }
  };

  let v = HATCH;
  let paint: PropOptions = { variant: v, tint: 1 };
  let fixed: PropOptions = { variant: v };
  parts.push(propBox(1.9, 0.56, 4.2, 0, 0.66, 0, "#ffffff", paint));
  parts.push(propBox(1.78, 0.14, 3.9, 0, 0.98, -0.05, "#ffffff", paint));
  parts.push(propBox(1.62, 0.5, 2.25, 0, 1.28, -0.35, glass, fixed));
  parts.push(propBox(1.66, 0.09, 2.1, 0, 1.56, -0.4, "#ffffff", paint));
  parts.push(propBox(1.94, 0.16, 0.14, 0, 0.44, 2.08, "#2b2b33", fixed));
  parts.push(propBox(1.94, 0.16, 0.14, 0, 0.44, -2.08, "#2b2b33", fixed));
  lamps(v, 1.9, 0.76, 2.11);
  for (const [x, z] of [
    [-0.86, 1.3],
    [0.86, 1.3],
    [-0.86, -1.3],
    [0.86, -1.3],
  ]) {
    wheel(v, x, z, 0.4);
  }

  v = TAXI;
  paint = { variant: v, tint: 1 };
  fixed = { variant: v };
  parts.push(propBox(1.9, 0.54, 4.5, 0, 0.64, 0, "#ffffff", paint));
  parts.push(propBox(1.6, 0.48, 2.1, 0, 1.15, -0.2, glass, fixed));
  parts.push(propBox(1.66, 0.09, 1.95, 0, 1.43, -0.2, "#ffffff", paint));
  for (let k = 0; k < 10; k += 1) {
    for (const side of [-1, 1]) parts.push(propBox(0.03, 0.14, 0.28, side * 0.955, 0.74, -1.26 + k * 0.28, k % 2 ? "#f6f1e6" : "#1c1c24", fixed));
  }
  parts.push(propBox(0.62, 0.2, 0.26, 0, 1.58, -0.2, "#ffe9a3", { variant: v, glow: 0.9 }));
  parts.push(propBox(1.94, 0.16, 0.14, 0, 0.42, 2.22, "#2b2b33", fixed));
  parts.push(propBox(1.94, 0.16, 0.14, 0, 0.42, -2.22, "#2b2b33", fixed));
  lamps(v, 1.9, 0.74, 2.26);
  for (const [x, z] of [
    [-0.86, 1.4],
    [0.86, 1.4],
    [-0.86, -1.4],
    [0.86, -1.4],
  ]) {
    wheel(v, x, z, 0.4);
  }

  v = VAN;
  paint = { variant: v, tint: 1 };
  fixed = { variant: v };
  parts.push(propBox(2.0, 1.55, 4.3, 0, 1.2, -0.35, "#ffffff", paint));
  parts.push(propBox(2.0, 0.8, 0.9, 0, 0.82, 2.2, "#ffffff", paint));
  parts.push(propBox(1.8, 0.62, 0.5, 0, 1.52, 1.86, glass, fixed, -0.35));
  parts.push(propBox(2.03, 0.5, 2.9, 0, 1.52, -0.75, glass, fixed));
  parts.push(propBox(2.04, 0.12, 4.3, 0, 1.0, -0.35, "#f6f1e6", fixed));
  parts.push(propBox(1.5, 0.08, 2.6, 0, 2.02, -0.6, "#3a3a44", fixed));
  parts.push(propBox(2.04, 0.18, 0.14, 0, 0.44, 2.63, "#2b2b33", fixed));
  parts.push(propBox(2.04, 0.18, 0.14, 0, 0.44, -2.5, "#2b2b33", fixed));
  for (const side of [-1, 1]) {
    parts.push(propBox(0.36, 0.17, 0.08, side * 0.72, 0.8, 2.66, "#fff3c4", { variant: v, glow: 0.8 }));
    parts.push(propBox(0.26, 0.3, 0.08, side * 0.82, 0.9, -2.51, "#d8382f", { variant: v, glow: 0.5 }));
  }
  for (const [x, z] of [
    [-0.9, 1.75],
    [0.9, 1.75],
    [-0.9, -1.55],
    [0.9, -1.55],
  ]) {
    wheel(v, x, z, 0.44);
  }

  // Three-wheeler: one wheel under the nose, an open cabin, a canvas hood.
  v = AUTO;
  paint = { variant: v, tint: 1 };
  fixed = { variant: v };
  parts.push(propBox(1.36, 0.52, 2.1, 0, 0.6, -0.3, "#ffffff", paint));
  parts.push(propBox(0.84, 0.5, 0.74, 0, 0.6, 1.02, "#ffffff", paint));
  parts.push(propBox(0.6, 0.34, 0.3, 0, 0.5, 1.5, "#ffffff", paint));
  parts.push(propBox(1.36, 0.95, 0.1, 0, 1.3, -1.3, "#ffffff", paint));
  parts.push(propBox(1.42, 0.14, 2.5, 0, 1.82, -0.15, "#f5c12e", fixed));
  parts.push(propBox(1.3, 0.1, 0.5, 0, 1.74, 1.2, "#f5c12e", fixed, 0.5));
  parts.push(propBox(1.1, 0.66, 0.05, 0, 1.36, 1.1, "#3d5878", fixed, -0.12));
  for (const side of [-1, 1]) {
    parts.push(propBox(0.07, 0.95, 0.07, side * 0.62, 1.3, 1.06, "#22222b", fixed, -0.12));
    parts.push(propBox(0.07, 0.95, 0.07, side * 0.64, 1.3, -0.25, "#22222b", fixed));
    parts.push(propBox(0.22, 0.13, 0.07, side * 0.5, 0.74, -1.37, "#d8382f", { variant: v, glow: 0.5 }));
  }
  parts.push(propBox(1.2, 0.14, 0.6, 0, 0.92, -0.85, "#5b3b2b", fixed));
  parts.push(propBox(1.2, 0.5, 0.12, 0, 1.2, -1.18, "#5b3b2b", fixed));
  parts.push(propBox(0.42, 0.5, 0.26, 0, 1.2, 0.35, "#e6dfd0", fixed));
  parts.push(propBox(0.26, 0.26, 0.26, 0, 1.6, 0.36, "#c99268", fixed));
  parts.push(propBox(0.28, 0.08, 0.28, 0, 1.75, 0.35, "#1d1a22", fixed));
  parts.push(propBox(0.5, 0.05, 0.05, 0, 1.1, 0.78, "#22222b", fixed));
  parts.push(propBox(0.22, 0.18, 0.08, 0, 0.82, 1.4, "#fff3c4", { variant: v, glow: 0.8 }));
  wheel(v, 0, 1.45, 0.3);
  wheel(v, -0.62, -0.85, 0.32);
  wheel(v, 0.62, -0.85, 0.32);

  // City bus: a long box with a band of windows and a lit route board.
  v = BUS;
  paint = { variant: v, tint: 1 };
  fixed = { variant: v };
  parts.push(propBox(2.3, 2.15, 7.2, 0, 1.52, 0, "#ffffff", paint));
  parts.push(propBox(2.34, 0.82, 6.3, 0, 1.95, -0.15, glass, fixed));
  parts.push(propBox(2.1, 0.95, 0.06, 0, 1.85, 3.61, glass, fixed));
  parts.push(propBox(2.34, 0.14, 7.2, 0, 0.95, 0, "#f6f1e6", fixed));
  parts.push(propBox(1.9, 0.1, 6.4, 0, 2.64, 0, "#e9e4d8", fixed));
  parts.push(propBox(1.3, 0.26, 0.06, 0, 2.42, 3.62, "#ffb347", { variant: v, glow: 0.9 }));
  parts.push(propBox(2.34, 0.2, 0.14, 0, 0.5, 3.6, "#2b2b33", fixed));
  parts.push(propBox(2.34, 0.2, 0.14, 0, 0.5, -3.6, "#2b2b33", fixed));
  lamps(v, 2.3, 0.82, 3.63);
  for (const [x, z] of [
    [-1.02, 2.3],
    [1.02, 2.3],
    [-1.02, -2.2],
    [1.02, -2.2],
  ]) {
    wheel(v, x, z, 0.5);
  }

  // Scooter with its rider; the helmet takes the instance colour too.
  v = BIKE;
  paint = { variant: v, tint: 1 };
  fixed = { variant: v };
  parts.push(propBox(0.34, 0.34, 1.25, 0, 0.56, -0.05, "#ffffff", paint));
  parts.push(propBox(0.4, 0.5, 0.12, 0, 0.74, 0.52, "#ffffff", paint));
  parts.push(propBox(0.3, 0.1, 0.62, 0, 0.8, -0.3, "#22222b", fixed));
  parts.push(propBox(0.07, 0.6, 0.07, 0, 0.98, 0.62, "#3a3a44", fixed, -0.3));
  parts.push(propBox(0.62, 0.05, 0.05, 0, 1.26, 0.54, "#22222b", fixed));
  parts.push(propBox(0.42, 0.56, 0.26, 0, 1.22, -0.2, "#3a4a6a", fixed, 0.18));
  parts.push(propBox(0.26, 0.26, 0.26, 0, 1.66, -0.1, "#c99268", fixed));
  parts.push(propBox(0.3, 0.17, 0.3, 0, 1.8, -0.1, "#ffffff", paint));
  for (const side of [-1, 1]) {
    parts.push(propBox(0.11, 0.11, 0.62, side * 0.25, 1.3, 0.2, "#3a4a6a", fixed, 0.25));
    parts.push(propBox(0.14, 0.5, 0.2, side * 0.2, 0.62, -0.05, "#2a2f45", fixed));
  }
  parts.push(propBox(0.16, 0.14, 0.06, 0, 1.0, 0.72, "#fff3c4", { variant: v, glow: 0.8 }));
  parts.push(propBox(0.14, 0.1, 0.06, 0, 0.72, -0.7, "#d8382f", { variant: v, glow: 0.5 }));
  wheel(v, 0, 0.7, 0.32);
  wheel(v, 0, -0.68, 0.32);

  const byKind: BufferGeometry[][] = Array.from({ length: KINDS }, () => []);
  for (const part of parts) byKind[part.getAttribute("aProp").getX(0)].push(part);
  return byKind.map((list) => merge(list));
}

/**
 * Street traffic: hatchbacks, taxis, vans, three-wheelers, buses and scooters. Each kind is its own
 * instanced mesh, so an instance only pays for its own vertices. `cars` is what the engine collides with.
 */
export function createTraffic(shared: Shared, bounds: () => TrafficBounds) {
  const { bin, tier, seed, palette } = shared;
  const count = tier === "low" ? 9 : 16;
  const rng = mulberry32(seed ^ 0x7f4a);
  // A fixed pattern so every street shows the whole mix, however few cars the tier allows.
  const kinds = [HATCH, TAXI, AUTO, HATCH, BUS, BIKE, VAN, HATCH, BIKE, TAXI, AUTO, VAN, HATCH, BIKE, HATCH, TAXI];
  const material = propMaterial();
  const mesh = new Group();
  const geometries = trafficGeometries();
  const fleet = geometries.map((geometry, kind) => {
    const size = Math.max(1, kinds.filter((k, n) => n < count && k === kind).length);
    const part = new InstancedMesh(geometry, material, size);
    part.frustumCulled = false;
    part.count = 0;
    part.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.add(part);
    return part;
  });
  const paints = [palette.accents[1], palette.accents[2], palette.accents[3], "#f3ecdd", "#7f8aa3", "#3f8f5a", "#d9d2c3"].map((hex) => color(hex));
  const vans = ["#f3ecdd", "#c9d6e4", palette.accents[2], "#e9d9b0"].map((hex) => color(hex));
  const autos = ["#2f8f5a", "#23242c", "#2f6f8f"].map((hex) => color(hex));
  const buses = [palette.accents[0], "#2f6f8f", "#c7362f"].map((hex) => color(hex));
  const taxi = color("#f5c12e");
  const cars: TrafficCar[] = [];
  /** Which mesh, and which instance of it, draws car `n`. */
  const part: InstancedMesh[] = [];
  const slot: number[] = [];
  for (let n = 0; n < count; n += 1) {
    const kind = kinds[n % kinds.length];
    const pace = kind === BUS ? 6 + rng() * 2 : kind === AUTO ? 6.5 + rng() * 2.5 : kind === VAN ? 7 + rng() * 3 : kind === BIKE ? 8 + rng() * 4 : 8 + rng() * 5;
    cars.push({ x: 0, z: 0, heading: 0, stun: 0, i: -99, j: -99, dir: 0, p: 0, speed: pace });
    const own = fleet[kind];
    part.push(own);
    slot.push(own.count);
    own.setColorAt(own.count, kind === TAXI ? taxi : kind === VAN ? vans[n % vans.length] : kind === AUTO ? autos[n % autos.length] : kind === BUS ? buses[n % buses.length] : paints[n % paints.length]);
    own.count += 1;
  }
  const dummy = new Object3D();
  let area = bounds();

  const valid = (i: number, j: number) => i >= area.i0 && i <= area.i1 && j >= area.j0 && j <= area.j1;
  const clampI = (i: number) => Math.max(area.i0, Math.min(area.i1, i));
  const clampJ = (j: number) => Math.max(area.j0, Math.min(area.j1, j));
  const turn = (car: TrafficCar) => {
    const ahead = valid(car.i + DIRS[car.dir][0], car.j + DIRS[car.dir][1]);
    const left = (car.dir + 1) % 4;
    const right = (car.dir + 3) % 4;
    const canLeft = valid(car.i + DIRS[left][0], car.j + DIRS[left][1]);
    const canRight = valid(car.i + DIRS[right][0], car.j + DIRS[right][1]);
    const options = (ahead ? 2 : 0) + (canLeft ? 1 : 0) + (canRight ? 1 : 0);
    if (!options) {
      car.dir = (car.dir + 2) % 4;
      return;
    }
    let roll = Math.floor(rng() * options);
    if (ahead) {
      if (roll < 2) return;
      roll -= 2;
    }
    car.dir = canLeft && roll === 0 ? left : right;
  };
  const targetX = (car: TrafficCar) => roadCentre(car.i) + DIRS[car.dir][0] * car.p + DIRS[car.dir][1] * LANE;
  const targetZ = (car: TrafficCar) => roadCentre(car.j) + DIRS[car.dir][1] * car.p - DIRS[car.dir][0] * LANE;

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
        car.x = targetX(car);
        car.z = targetZ(car);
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
      const k = 1 - Math.exp(-dt * 5);
      car.x += (targetX(car) - car.x) * k;
      car.z += (targetZ(car) - car.z) * k;
      const want = Math.atan2(DIRS[car.dir][0], DIRS[car.dir][1]);
      let delta = want - car.heading;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      car.heading += delta * k;
      dummy.position.set(car.x, 0, car.z);
      dummy.rotation.set(0, car.heading, 0);
      dummy.updateMatrix();
      part[n].setMatrixAt(slot[n], dummy.matrix);
    }
    for (const own of fleet) own.instanceMatrix.needsUpdate = true;
  };

  bin.add(material);
  for (const own of fleet) {
    bin.add(own.geometry);
    bin.add(own);
  }
  return { mesh, cars, update };
}
