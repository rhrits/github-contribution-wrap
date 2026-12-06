import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
} from "three";
import { frameAt, lateralPoint } from "../track";
import { FADE_GLSL, color, type Shared } from "./common";

const HALO_VERTEX = /* glsl */ `
${FADE_GLSL}
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying float vFade;
void main() {
  vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float scale = length(instanceMatrix[0].xyz);
  float flicker = 0.86 + 0.14 * sin(uTime * 9.0 + float(gl_InstanceID) * 2.3);
  center.xy += position.xy * scale * flicker;
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
  vColor = instanceColor;
  #else
  vColor = vec3(1.0);
  #endif
  vFade = fadeOf(-center.z);
  gl_Position = projectionMatrix * center;
}`;

const HALO_FRAGMENT = /* glsl */ `
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vColor;
varying float vFade;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.2);
  gl_FragColor = vec4(vColor * a * vFade * uIntensity, 1.0);
  #include <colorspace_fragment>
}`;

/** Billboarded additive glow, instanced. Shared by item halos and the finale constellation. */
export function haloMaterial(shared: Shared, intensity = 1) {
  return shared.bin.add(
    new ShaderMaterial({
      vertexShader: HALO_VERTEX,
      fragmentShader: HALO_FRAGMENT,
      uniforms: { uTime: shared.time, uFadeNear: shared.fadeNear, uFadeFar: shared.fadeFar, uIntensity: { value: intensity } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
}

/** Adds a GPU spin + bob to an instanced material so collectibles animate with zero CPU cost. */
function spinning(material: MeshToonMaterial, time: { value: number }, speed: number, bob: number) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nmat2 spinOf(float a) { float c = cos(a); float s = sin(a); return mat2(c, -s, s, c); }")
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>\nfloat spinA = uTime * ${speed.toFixed(2)} + float(gl_InstanceID) * 1.618;\nobjectNormal.xz = spinOf(spinA) * objectNormal.xz;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\ntransformed.xz = spinOf(spinA) * transformed.xz;\ntransformed.y += sin(uTime * 2.4 + float(gl_InstanceID) * 0.9) * ${bob.toFixed(2)};`,
      );
  };
  material.customProgramCacheKey = () => `spin-${speed}-${bob}`;
  return material;
}

function shadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    gradient.addColorStop(0, "rgba(255,255,255,0.75)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export type ItemsWorld = {
  group: Group;
  /** World positions of every plan item, xyz. */
  positions: Float32Array;
  hide(index: number): void;
  /** Spins the busiest-day crown. */
  update(dt: number): void;
  stormPosition: Vector3 | null;
};

const ZERO = new Matrix4().makeScale(0, 0, 0);

export function createItems(shared: Shared): ItemsWorld {
  const { bin, plan, palette, time } = shared;
  const group = new Group();
  const items = plan.items;

  const emberGeometries: BufferGeometry[] = [
    new OctahedronGeometry(0.42, 0),
    new CylinderGeometry(0.36, 0.48, 0.98, 6),
    new IcosahedronGeometry(0.64, 0),
    new OctahedronGeometry(0.7, 0).scale(1, 1.7, 1),
  ].map((geometry) => bin.add(geometry));

  const counts = { ember: [0, 0, 0, 0], ring: 0, stone: 0 };
  for (const item of items) {
    if (item.kind === "ember") counts.ember[item.level - 1] += 1;
    else if (item.kind === "ring") counts.ring += 1;
    else counts.stone += 1;
  }
  const embers = emberGeometries.map((geometry, index) => {
    const heat = color(palette.heat[index + 1]);
    const material = spinning(
      bin.add(new MeshToonMaterial({ color: heat, emissive: heat, emissiveIntensity: 0.45 + index * 0.12, gradientMap: shared.ramp })),
      time,
      1.5 + index * 0.25,
      0.16,
    );
    const mesh = new InstancedMesh(geometry, material, Math.max(1, counts.ember[index]));
    mesh.count = counts.ember[index];
    return mesh;
  });
  const ringMaterial = bin.add(
    new MeshToonMaterial({ color: color(palette.accents[1]), emissive: color(palette.accents[1]), emissiveIntensity: 0.55, gradientMap: shared.ramp }),
  );
  const rings = new InstancedMesh(bin.add(new TorusGeometry(1.3, 0.13, 6, 22)), ringMaterial, Math.max(1, counts.ring));
  rings.count = counts.ring;
  const stoneMaterial = spinning(
    bin.add(new MeshToonMaterial({ color: color("#7A6C82"), emissive: color("#2A2038"), emissiveIntensity: 0.4, gradientMap: shared.ramp })),
    time,
    0.6,
    0.08,
  );
  const stones = new InstancedMesh(bin.add(new DodecahedronGeometry(0.72, 0)), stoneMaterial, Math.max(1, counts.stone));
  stones.count = counts.stone;

  const emberTotal = counts.ember.reduce((a, b) => a + b, 0);
  const halos = new InstancedMesh(bin.add(new PlaneGeometry(1, 1)), haloMaterial(shared, 0.9), Math.max(1, emberTotal + counts.ring));
  halos.count = emberTotal + counts.ring;
  halos.frustumCulled = false;

  const shadowMap = bin.add(shadowTexture());
  const shadowGeometry = bin.add(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const shadowMaterial = bin.add(
    new MeshBasicMaterial({ map: shadowMap, color: color("#120C1A"), transparent: true, depthWrite: false, opacity: 0.55 }),
  );
  const shadows = new InstancedMesh(shadowGeometry, shadowMaterial, Math.max(1, emberTotal + counts.stone));
  shadows.count = emberTotal + counts.stone;

  const positions = new Float32Array(items.length * 3);
  const meshOf: (InstancedMesh | null)[] = [];
  const slotOf = new Int32Array(items.length);
  const haloSlot = new Int32Array(items.length).fill(-1);
  const shadowSlot = new Int32Array(items.length).fill(-1);
  const next = { ember: [0, 0, 0, 0], ring: 0, stone: 0, halo: 0, shadow: 0 };
  const frame = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const point = { x: 0, y: 0, z: 0 };
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const pos = new Vector3();
  const scale = new Vector3();
  const fire = color(palette.fire[1]);
  let stormPosition: Vector3 | null = null;

  items.forEach((item, index) => {
    frameAt(plan, item.s, frame);
    const lift = item.kind === "ring" ? 1.45 : item.kind === "stone" ? 0.7 : 1.0 + item.level * 0.12 + (item.storm ? 0.6 : 0);
    lateralPoint(frame, item.lat, lift, point);
    positions[index * 3] = point.x;
    positions[index * 3 + 1] = point.y;
    positions[index * 3 + 2] = point.z;
    pos.set(point.x, point.y, point.z);
    q.setFromAxisAngle(up, -frame.heading);
    if (item.kind === "ember") {
      const level = item.level - 1;
      const mesh = embers[level];
      const slot = next.ember[level]++;
      scale.setScalar(item.storm ? 2 : 1);
      mesh.setMatrixAt(slot, m.compose(pos, q, scale));
      meshOf[index] = mesh;
      slotOf[index] = slot;
      const h = next.halo++;
      scale.setScalar((item.storm ? 6 : 1.3 + item.level * 0.55));
      halos.setMatrixAt(h, m.compose(pos, q, scale));
      halos.setColorAt(h, color(palette.heat[item.level]).lerp(fire, 0.35));
      haloSlot[index] = h;
      if (item.storm) stormPosition = pos.clone();
    } else if (item.kind === "ring") {
      const slot = next.ring++;
      scale.setScalar(1);
      rings.setMatrixAt(slot, m.compose(pos, q, scale));
      meshOf[index] = rings;
      slotOf[index] = slot;
      const h = next.halo++;
      scale.setScalar(2.4);
      halos.setMatrixAt(h, m.compose(pos, q, scale));
      halos.setColorAt(h, color(palette.accents[1]).multiplyScalar(0.3));
      haloSlot[index] = h;
    } else {
      const slot = next.stone++;
      scale.set(1, 0.8, 1);
      stones.setMatrixAt(slot, m.compose(pos, q, scale));
      meshOf[index] = stones;
      slotOf[index] = slot;
    }
    if (item.kind !== "ring") {
      const sh = next.shadow++;
      lateralPoint(frame, item.lat, 0.04, point);
      pos.set(point.x, point.y, point.z);
      scale.setScalar(item.storm ? 3.2 : item.kind === "stone" ? 1.9 : 1.1 + item.level * 0.18);
      shadows.setMatrixAt(sh, m.compose(pos, q, scale));
      shadowSlot[index] = sh;
    }
  });

  const all: InstancedMesh[] = [...embers, rings, stones, halos, shadows];
  for (const mesh of all) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (mesh.count > 0) group.add(mesh);
  }
  shadows.renderOrder = 1;
  halos.renderOrder = 5;

  let crown: Mesh | null = null;
  const storm = stormPosition as Vector3 | null;
  if (storm) {
    crown = new Mesh(
      bin.add(new TorusGeometry(1.6, 0.09, 6, 28)),
      bin.add(new MeshBasicMaterial({ color: color(palette.fire[1]) }) as Material),
    );
    crown.position.copy(storm);
    group.add(crown);
  }

  const dirty = new Set<InstancedMesh>();
  return {
    group,
    positions,
    stormPosition,
    hide(index) {
      const mesh = meshOf[index];
      if (mesh) {
        mesh.setMatrixAt(slotOf[index], ZERO);
        dirty.add(mesh);
      }
      if (haloSlot[index] >= 0) {
        halos.setMatrixAt(haloSlot[index], ZERO);
        dirty.add(halos);
      }
      if (shadowSlot[index] >= 0) {
        shadows.setMatrixAt(shadowSlot[index], ZERO);
        dirty.add(shadows);
      }
      if (crown && items[index].storm) crown.visible = false;
    },
    update(dt) {
      for (const mesh of dirty) mesh.instanceMatrix.needsUpdate = true;
      dirty.clear();
      if (crown) {
        crown.rotation.x += dt * 1.3;
        crown.rotation.y += dt * 0.9;
      }
    },
  };
}
