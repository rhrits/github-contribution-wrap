import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  TorusGeometry,
  Vector3,
  type PerspectiveCamera,
} from "three";
import { easeOutExpo } from "@/engine/ease";
import { ROAD_HALF_WIDTH, frameAt } from "../track";
import type { DayState } from "../types";
import { color, type Shared } from "./common";
import { haloMaterial } from "./items";

export const RING_OFFSET = 62;

export type FinaleWorld = {
  group: Group;
  ringS: number;
  /** Lays the constellation out facing `camera` and starts the burst from `origin`. */
  start(camera: PerspectiveCamera, target: Vector3, origin: Vector3, states: Uint8Array): void;
  /** Seconds since start; returns true once every star has landed. */
  update(t: number): boolean;
};

/** The kiln ring at the finish and the year's heatmap constellation that bursts from it. */
export function createFinale(shared: Shared): FinaleWorld {
  const { bin, plan, palette } = shared;
  const group = new Group();
  const ringS = plan.daysLength + RING_OFFSET;
  const frame = frameAt(plan, ringS, { x: 0, y: 0, z: 0, heading: 0, pitch: 0 });
  const ring = new Mesh(
    bin.add(new TorusGeometry(ROAD_HALF_WIDTH + 2.4, 0.75, 10, 56)),
    bin.add(new MeshToonMaterial({ color: color(palette.fire[2]), emissive: color(palette.fire[1]), emissiveIntensity: 1.1, gradientMap: shared.ramp })),
  );
  ring.position.set(frame.x, frame.y + 2.2, frame.z);
  ring.rotation.set(0, -frame.heading, 0);
  group.add(ring);

  const count = plan.days.length;
  const stars = new InstancedMesh(bin.add(new PlaneGeometry(1, 1)), haloMaterial(shared, 0.85), count);
  const cores = new InstancedMesh(bin.add(new OctahedronGeometry(0.5, 0)), bin.add(new MeshBasicMaterial({ color: 0xffffff })), count);
  stars.frustumCulled = false;
  cores.frustumCulled = false;
  stars.visible = false;
  cores.visible = false;
  group.add(stars, cores);

  const targets = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const delays = new Float32Array(count);
  const flies = new Uint8Array(count);
  const from = new Vector3();
  const zero = new Matrix4().makeScale(0, 0, 0);
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const lit = new Color();
  let duration = 0;

  return {
    group,
    ringS,
    start(camera, target, origin, states) {
      from.copy(origin);
      const forward = target.clone().sub(camera.position).normalize();
      const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
      const up = new Vector3().crossVectors(right, forward).normalize();
      const distance = camera.position.distanceTo(target);
      const halfH = Math.tan((camera.fov * Math.PI) / 360) * distance;
      const halfW = halfH * camera.aspect;
      const transpose = camera.aspect < 1;
      const cols = transpose ? 7 : plan.weeks;
      const rows = transpose ? plan.weeks : 7;
      const cell = Math.min((halfW * 1.7) / cols, (halfH * 1.25) / rows);
      const fire = color(palette.fire[1]);
      for (let i = 0; i < count; i += 1) {
        const day = plan.days[i];
        const col = transpose ? day.weekday : day.week;
        const row = transpose ? day.week : day.weekday;
        const x = (col - (cols - 1) / 2) * cell;
        const y = ((rows - 1) / 2 - row) * cell + halfH * (transpose ? 0.05 : 0.18);
        p.copy(target).addScaledVector(right, x).addScaledVector(up, y);
        targets[i * 3] = p.x;
        targets[i * 3 + 1] = p.y;
        targets[i * 3 + 2] = p.z;
        const state = states[i] as DayState;
        const level = day.level;
        if (state === 3) {
          lit.copy(color(palette.heat[Math.max(1, level)])).lerp(fire, 0.25);
          sizes[i] = cell * (0.95 + level * 0.2);
          flies[i] = 1;
        } else if (level > 0) {
          lit.copy(color(palette.heat[Math.max(1, level)])).multiplyScalar(0.3);
          sizes[i] = cell * 0.9;
          flies[i] = 0;
        } else {
          lit.copy(color(palette.inkSoft)).multiplyScalar(0.16);
          sizes[i] = cell * 0.55;
          flies[i] = 0;
        }
        stars.setColorAt(i, lit);
        cores.setColorAt(i, lit.clone().lerp(new Color(1, 1, 1), state === 3 ? 0.35 : 0));
        delays[i] = 0.2 + (day.week / Math.max(1, plan.weeks)) * 1.8 + (flies[i] ? 0 : 0.4);
        stars.setMatrixAt(i, zero);
        cores.setMatrixAt(i, zero);
      }
      duration = 0.2 + 1.8 + 0.4 + 1.1;
      if (stars.instanceColor) stars.instanceColor.needsUpdate = true;
      if (cores.instanceColor) cores.instanceColor.needsUpdate = true;
      stars.visible = true;
      cores.visible = true;
    },
    update(t) {
      if (!stars.visible) return false;
      for (let i = 0; i < count; i += 1) {
        const k = Math.max(0, Math.min(1, (t - delays[i]) / 1.1));
        if (k <= 0) {
          stars.setMatrixAt(i, zero);
          cores.setMatrixAt(i, zero);
          continue;
        }
        const e = easeOutExpo(k);
        const tx = targets[i * 3];
        const ty = targets[i * 3 + 1];
        const tz = targets[i * 3 + 2];
        if (flies[i]) {
          p.set(from.x + (tx - from.x) * e, from.y + (ty - from.y) * e + Math.sin(k * Math.PI) * 6, from.z + (tz - from.z) * e);
        } else {
          p.set(tx, ty, tz);
        }
        const pulse = flies[i] ? 1 + Math.sin(t * 3 + i * 0.37) * 0.12 * k : 1;
        s.setScalar(sizes[i] * e * pulse);
        stars.setMatrixAt(i, m.compose(p, q, s));
        s.multiplyScalar(0.5);
        cores.setMatrixAt(i, m.compose(p, q, s));
      }
      stars.instanceMatrix.needsUpdate = true;
      cores.instanceMatrix.needsUpdate = true;
      ring.rotation.z += 0.004;
      return t > duration;
    },
  };
}
