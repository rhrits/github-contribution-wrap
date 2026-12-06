import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  Points,
  ShaderMaterial,
  Vector3,
} from "three";
import { mulberry32 } from "@/engine/rng";
import { FADE_GLSL, color, type Shared } from "./common";

const AMBIENT_VERTEX = /* glsl */ `
${FADE_GLSL}
uniform float uTime;
uniform vec3 uCenter;
uniform float uPixelRatio;
attribute vec4 aSeed;
varying float vFade;
varying float vHeat;
void main() {
  vec3 box = vec3(70.0, 34.0, 90.0);
  vec3 vel = vec3(sin(aSeed.w * 6.28) * 0.6, 1.4 + aSeed.w * 1.6, cos(aSeed.w * 6.28) * 0.6);
  vec3 p = aSeed.xyz * box + vel * uTime;
  p = mod(p - uCenter + box * 0.5, box) - box * 0.5 + uCenter;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float twinkle = 0.6 + 0.4 * sin(uTime * 5.0 + aSeed.w * 40.0);
  gl_PointSize = min((1.6 + aSeed.w * 2.4) * twinkle * (60.0 / max(-mv.z, 1.0)), 7.0) * uPixelRatio;
  vFade = fadeOf(-mv.z) * smoothstep(4.0, 12.0, -mv.z);
  vHeat = aSeed.w;
  gl_Position = projectionMatrix * mv;
}`;

const POINT_FRAGMENT_COMMON = /* glsl */ `
float softDot() {
  vec2 c = gl_PointCoord - 0.5;
  return pow(clamp(1.0 - length(c) * 2.0, 0.0, 1.0), 1.6);
}`;

const AMBIENT_FRAGMENT = /* glsl */ `
uniform vec3 uHot;
uniform vec3 uCool;
varying float vFade;
varying float vHeat;
${POINT_FRAGMENT_COMMON}
void main() {
  vec3 col = mix(uCool, uHot, vHeat);
  gl_FragColor = vec4(col * softDot() * vFade * 0.9, 1.0);
  #include <colorspace_fragment>
}`;

const BURST_VERTEX = /* glsl */ `
uniform float uPixelRatio;
attribute float aSize;
attribute vec3 aColor;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(aSize * (90.0 / max(-mv.z, 1.0)), 18.0) * uPixelRatio;
  vColor = aColor;
  gl_Position = projectionMatrix * mv;
}`;

const BURST_FRAGMENT = /* glsl */ `
varying vec3 vColor;
${POINT_FRAGMENT_COMMON}
void main() {
  gl_FragColor = vec4(vColor * softDot(), 1.0);
  #include <colorspace_fragment>
}`;

export type ParticlesWorld = {
  group: Group;
  burst(at: Vector3, tint: Color, count: number, speed: number, size?: number): void;
  trail(at: Vector3, back: Vector3, tint: Color): void;
  update(dt: number, camera: Vector3): void;
  setPixelRatio(ratio: number): void;
};

/** Ambient rising embers (GPU-only) plus a pooled ring buffer for pickup bursts and the glider trail. */
export function createParticles(shared: Shared): ParticlesWorld {
  const { bin, tier, palette, plan } = shared;
  const group = new Group();
  const pixelRatio = { value: 1 };

  let ambientMaterial: ShaderMaterial | null = null;
  if (tier === "high") {
    const count = 320;
    const rng = mulberry32(plan.seed ^ 0xabc);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i += 1) seeds[i] = rng();
    const geometry = bin.add(new BufferGeometry());
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("aSeed", new BufferAttribute(seeds, 4));
    ambientMaterial = bin.add(
      new ShaderMaterial({
        vertexShader: AMBIENT_VERTEX,
        fragmentShader: AMBIENT_FRAGMENT,
        uniforms: {
          uTime: shared.time,
          uCenter: { value: new Vector3() },
          uPixelRatio: pixelRatio,
          uHot: { value: color(palette.fire[1]) },
          uCool: { value: color(palette.fire[3]) },
          uFadeNear: shared.fadeNear,
          uFadeFar: shared.fadeFar,
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    const points = new Points(geometry, ambientMaterial);
    points.frustumCulled = false;
    group.add(points);
  }

  const pool = tier === "low" ? 192 : 384;
  const position = new Float32Array(pool * 3);
  const tint = new Float32Array(pool * 3);
  const size = new Float32Array(pool);
  const velocity = new Float32Array(pool * 3);
  const life = new Float32Array(pool);
  const maxLife = new Float32Array(pool);
  const baseSize = new Float32Array(pool);
  const base = new Float32Array(pool * 3);
  const geometry = bin.add(new BufferGeometry());
  const posAttr = new BufferAttribute(position, 3).setUsage(DynamicDrawUsage);
  const colAttr = new BufferAttribute(tint, 3).setUsage(DynamicDrawUsage);
  const sizeAttr = new BufferAttribute(size, 1).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position", posAttr);
  geometry.setAttribute("aColor", colAttr);
  geometry.setAttribute("aSize", sizeAttr);
  const burstMaterial = bin.add(
    new ShaderMaterial({
      vertexShader: BURST_VERTEX,
      fragmentShader: BURST_FRAGMENT,
      uniforms: { uPixelRatio: pixelRatio },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  const burstPoints = new Points(geometry, burstMaterial);
  burstPoints.frustumCulled = false;
  group.add(burstPoints);

  let cursor = 0;
  let seed = 1;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const emit = (x: number, y: number, z: number, vx: number, vy: number, vz: number, c: Color, s: number, l: number) => {
    const i = cursor;
    cursor = (cursor + 1) % pool;
    position[i * 3] = x;
    position[i * 3 + 1] = y;
    position[i * 3 + 2] = z;
    velocity[i * 3] = vx;
    velocity[i * 3 + 1] = vy;
    velocity[i * 3 + 2] = vz;
    base[i * 3] = c.r;
    base[i * 3 + 1] = c.g;
    base[i * 3 + 2] = c.b;
    baseSize[i] = s;
    life[i] = l;
    maxLife[i] = l;
  };

  return {
    group,
    burst(at, c, count, speed, s = 2.6) {
      for (let k = 0; k < count; k += 1) {
        const a = rand() * Math.PI * 2;
        const e = rand() * 2 - 1;
        const r = Math.sqrt(1 - e * e);
        const v = speed * (0.5 + rand() * 0.7);
        emit(at.x, at.y, at.z, Math.cos(a) * r * v, Math.abs(e) * v + 1.5, Math.sin(a) * r * v, c, s * (0.6 + rand() * 0.8), 0.5 + rand() * 0.5);
      }
    },
    trail(at, back, c) {
      emit(
        at.x + (rand() - 0.5) * 0.15,
        at.y + (rand() - 0.5) * 0.15,
        at.z + (rand() - 0.5) * 0.15,
        back.x * 5 + (rand() - 0.5),
        back.y * 5 + rand() * 0.8,
        back.z * 5 + (rand() - 0.5),
        c,
        0.8 + rand() * 0.6,
        0.3 + rand() * 0.2,
      );
    },
    update(dt, camera) {
      if (ambientMaterial) (ambientMaterial.uniforms.uCenter.value as Vector3).copy(camera);
      for (let i = 0; i < pool; i += 1) {
        if (life[i] <= 0) {
          if (size[i] !== 0) size[i] = 0;
          continue;
        }
        life[i] -= dt;
        const k = Math.max(0, life[i] / maxLife[i]);
        velocity[i * 3 + 1] -= dt * 2.5;
        const drag = Math.exp(-dt * 2.2);
        velocity[i * 3] *= drag;
        velocity[i * 3 + 2] *= drag;
        position[i * 3] += velocity[i * 3] * dt;
        position[i * 3 + 1] += velocity[i * 3 + 1] * dt;
        position[i * 3 + 2] += velocity[i * 3 + 2] * dt;
        tint[i * 3] = base[i * 3] * k;
        tint[i * 3 + 1] = base[i * 3 + 1] * k;
        tint[i * 3 + 2] = base[i * 3 + 2] * k;
        size[i] = baseSize[i] * (0.4 + 0.6 * k);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
    },
    setPixelRatio(ratio) {
      pixelRatio.value = ratio;
    },
  };
}
