import {
  AdditiveBlending,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshToonMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type BufferGeometry,
  type Color,
} from "three";
import { mulberry32 } from "@/engine/rng";
import { ROAD_HALF_WIDTH, frameAt } from "../track";
import { FADE_GLSL, color, mixHex, seasonOf, type Shared } from "./common";

type Placement = { pos: Vector3; rot: number; scale: Vector3; tint: Color };

const RIBBON_VERTEX = /* glsl */ `
${FADE_GLSL}
uniform float uTime;
varying vec2 vUv;
varying float vFade;
void main() {
  vec3 p = position;
  p.y += sin(p.x * 0.25 + uTime * 0.8 + float(gl_InstanceID)) * 1.6;
  p.z += cos(p.x * 0.18 + uTime * 0.6) * 1.2;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vUv = uv;
  vFade = 1.0 - smoothstep(uFadeFar * 1.2, uFadeFar * 2.2, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const RIBBON_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
varying vec2 vUv;
varying float vFade;
void main() {
  float edge = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  float streak = 0.6 + 0.4 * sin(vUv.x * 40.0 + uTime * 2.0);
  float ends = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));
  gl_FragColor = vec4(uColor * edge * streak * ends * vFade * 0.55, 1.0);
  #include <colorspace_fragment>
}`;

export type PropsWorld = { group: Group };

/**
 * Floating islets beside the road with season-specific dressing: frost shards (Jan-Feb),
 * blossom puffs (Mar-May), basalt pillars (Jun-Aug), kiln reeds (Sep-Nov), aurora (Dec).
 */
export function createProps(shared: Shared): PropsWorld {
  const { bin, plan, palette, tier } = shared;
  const rng = mulberry32(plan.seed ^ 0x9e3779b9);
  const group = new Group();
  const islets: Placement[] = [];
  const shards: Placement[] = [];
  const blossoms: Placement[] = [];
  const pillars: Placement[] = [];
  const reeds: Placement[] = [];
  const ribbons: Placement[] = [];

  const frame = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const count = tier === "low" ? 70 : 150;
  const end = plan.daysLength + 60;
  const lastDay = plan.days[plan.days.length - 1];
  const monthAt = (s: number) => {
    const index = Math.max(0, Math.min(plan.days.length - 1, Math.round((s - plan.days[0].s) / plan.spacing)));
    return plan.days[index]?.month ?? lastDay.month;
  };
  const shardTint = color("#D6E6F7");
  const blossomTint = mixHex("#F6A8C4", palette.accents[1], 0.3);
  const pillarTint = color("#4C3746");
  const reedTint = color(palette.fire[2]);

  for (let i = 0; i < count; i += 1) {
    const s = (i + rng()) * (end / count);
    frameAt(plan, s, frame);
    const side = rng() < 0.5 ? -1 : 1;
    const lat = side * (ROAD_HALF_WIDTH + 5 + rng() * 40);
    const size = 2.2 + rng() * 4;
    const rise = (rng() - 0.65) * 12;
    const base = new Vector3(frame.x + Math.cos(frame.heading) * lat, frame.y + rise, frame.z + Math.sin(frame.heading) * lat);
    const season = seasonOf(monthAt(s));
    islets.push({ pos: base.clone(), rot: rng() * 6.28, scale: new Vector3(size, size * 1.3, size), tint: mixHex("#5A4253", "#3A2C3F", rng()) });
    const features = 2 + Math.floor(rng() * 3);
    for (let k = 0; k < features; k += 1) {
      const angle = rng() * Math.PI * 2;
      const r = rng() * size * 0.6;
      const at = base.clone().add(new Vector3(Math.cos(angle) * r, 0, Math.sin(angle) * r));
      const rot = rng() * 6.28;
      if (season === 0 || season === 4) {
        const h = 1.6 + rng() * 3.2;
        shards.push({ pos: at.setY(at.y + h * 0.5), rot, scale: new Vector3(0.45 + rng() * 0.4, h, 0.45 + rng() * 0.4), tint: shardTint.clone().offsetHSL(0, 0, (rng() - 0.5) * 0.1) });
      } else if (season === 1) {
        const b = 0.9 + rng() * 1.4;
        blossoms.push({ pos: at.setY(at.y + b * 0.8), rot, scale: new Vector3(b, b * 0.85, b), tint: blossomTint.clone().offsetHSL((rng() - 0.5) * 0.04, 0, (rng() - 0.5) * 0.12) });
      } else if (season === 2) {
        const h = 2 + rng() * 6;
        pillars.push({ pos: at.setY(at.y + h * 0.5), rot, scale: new Vector3(0.7 + rng() * 0.6, h, 0.7 + rng() * 0.6), tint: pillarTint.clone().offsetHSL(0, 0, (rng() - 0.5) * 0.08) });
      } else {
        const h = 3.5 + rng() * 6;
        reeds.push({ pos: at.setY(at.y + h * 0.5), rot, scale: new Vector3(1, h, 1), tint: reedTint.clone().offsetHSL((rng() - 0.5) * 0.05, 0, 0) });
      }
    }
  }
  // December aurora ribbons hang high above the road.
  for (let i = 0; i < 7; i += 1) {
    const decStart = plan.days.find((day) => day.month === 11);
    if (!decStart) break;
    const s = decStart.s + (i / 7) * Math.max(60, plan.daysLength - decStart.s + 60);
    frameAt(plan, s, frame);
    const lat = (rng() - 0.5) * 60;
    ribbons.push({
      pos: new Vector3(frame.x + Math.cos(frame.heading) * lat, frame.y + 26 + rng() * 14, frame.z + Math.sin(frame.heading) * lat - 40),
      rot: rng() * 1.2 - 0.6,
      scale: new Vector3(1, 1, 1),
      tint: color("#9EF0D0"),
    });
  }

  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const build = (geometry: BufferGeometry, material: MeshToonMaterial | ShaderMaterial, placements: Placement[], withColor = true) => {
    if (!placements.length) return;
    const mesh = new InstancedMesh(bin.add(geometry), material, placements.length);
    placements.forEach((p, i) => {
      q.setFromAxisAngle(up, p.rot);
      mesh.setMatrixAt(i, m.compose(p.pos, q, p.scale));
      if (withColor) mesh.setColorAt(i, p.tint);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  };
  const toon = (emissive = 0) =>
    bin.add(new MeshToonMaterial({ color: 0xffffff, gradientMap: shared.ramp, emissive: emissive ? color(palette.fire[2]) : 0x000000, emissiveIntensity: emissive }));

  build(new ConeGeometry(1, 1.6, 7).rotateX(Math.PI).translate(0, -0.8, 0), toon(), islets);
  build(new OctahedronGeometry(1, 0).scale(1, 0.5, 1), toon(), shards);
  build(new IcosahedronGeometry(1, 0), toon(), blossoms);
  build(new CylinderGeometry(0.6, 0.7, 1, 6), toon(), pillars);
  build(new CylinderGeometry(0.1, 0.22, 1, 5), toon(0.9), reeds);
  if (ribbons.length) {
    const material = bin.add(
      new ShaderMaterial({
        vertexShader: RIBBON_VERTEX,
        fragmentShader: RIBBON_FRAGMENT,
        uniforms: { uTime: shared.time, uColor: { value: color("#8FF0C8") }, uFadeNear: shared.fadeNear, uFadeFar: shared.fadeFar },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
      }),
    );
    build(new PlaneGeometry(70, 9, 24, 1), material, ribbons, false);
  }
  return { group };
}
