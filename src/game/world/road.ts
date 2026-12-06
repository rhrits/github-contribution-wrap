import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
  Color,
} from "three";
import { LANES, LANE_WIDTH, ROAD_HALF_WIDTH, SAMPLE_STEP, frameAt } from "../track";
import { color, type Shared } from "./common";

const TILE_METRES = 8;
const TOP_U = 0.86;
const SIDE_U = 0.95;

function drawRoadTexture(emissive: boolean, edge: string, seam: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = emissive ? "#000000" : "#2E2536";
  ctx.fillRect(0, 0, w * TOP_U, h);
  ctx.fillStyle = emissive ? "#000000" : "#1C1624";
  ctx.fillRect(w * TOP_U, 0, w * (1 - TOP_U), h);
  if (!emissive) {
    // Basalt speckle, deterministic.
    let seed = 7;
    for (let i = 0; i < 420; i += 1) {
      seed = (seed * 16807) % 2147483647;
      const x = (seed % 1000) / 1000;
      seed = (seed * 16807) % 2147483647;
      const y = (seed % 1000) / 1000;
      ctx.fillStyle = i % 3 === 0 ? "rgba(255,230,200,0.05)" : "rgba(10,6,16,0.18)";
      ctx.fillRect(x * w * TOP_U, y * h, 2, 2);
    }
  }
  // Lane dividers: short dashes between the seven weekday lanes.
  ctx.fillStyle = emissive ? "rgba(255,210,160,0.22)" : seam;
  for (let lane = 1; lane < LANES; lane += 1) {
    const lat = (lane - LANES / 2) * LANE_WIDTH;
    const x = ((lat + ROAD_HALF_WIDTH) / (2 * ROAD_HALF_WIDTH)) * w * TOP_U;
    ctx.fillRect(x - 1.5, h * 0.1, 3, h * 0.36);
  }
  // Glowing edge stripes.
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w * TOP_U - 6, 0, 6, h);
  return canvas;
}

export type RoadWorld = { group: Group };

/** The floating basalt ribbon, chunked so frustum culling skips the parts behind the camera. */
export function createRoad(shared: Shared): RoadWorld {
  const { bin, plan, palette } = shared;
  const group = new Group();

  const map = bin.add(new CanvasTexture(drawRoadTexture(false, palette.fire[2], "#5A4A60")));
  const emissiveMap = bin.add(new CanvasTexture(drawRoadTexture(true, palette.fire[2], "#000")));
  for (const texture of [map, emissiveMap]) {
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = RepeatWrapping;
    texture.anisotropy = 4;
  }
  map.colorSpace = SRGBColorSpace;
  emissiveMap.colorSpace = SRGBColorSpace;
  const material = bin.add(
    new MeshToonMaterial({ map, emissiveMap, emissive: new Color(1, 1, 1), emissiveIntensity: 0.75, gradientMap: shared.ramp }),
  );

  const CHUNK = 100;
  const frame = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const lastSample = Math.floor((plan.length + 6) / SAMPLE_STEP);
  const firstSample = -20;
  for (let start = firstSample; start < lastSample; start += CHUNK) {
    const end = Math.min(lastSample, start + CHUNK);
    const rows = end - start + 1;
    const positions = new Float32Array(rows * 6 * 3);
    const uvs = new Float32Array(rows * 6 * 2);
    const indices: number[] = [];
    for (let r = 0; r < rows; r += 1) {
      const s = (start + r) * SAMPLE_STEP;
      frameAt(plan, s, frame);
      const rx = Math.cos(frame.heading);
      const rz = Math.sin(frame.heading);
      const half = ROAD_HALF_WIDTH;
      const under = half - 1.1;
      const v = s / TILE_METRES;
      const verts: [number, number, number, number][] = [
        [-under, -1.5, SIDE_U, v],
        [-half, 0, SIDE_U, v],
        [-half, 0, 0, v],
        [half, 0, TOP_U, v],
        [half, 0, SIDE_U, v],
        [under, -1.5, SIDE_U, v],
      ];
      verts.forEach(([lat, lift, u, vv], k) => {
        const o = (r * 6 + k) * 3;
        positions[o] = frame.x + rx * lat;
        positions[o + 1] = frame.y + lift;
        positions[o + 2] = frame.z + rz * lat;
        uvs[(r * 6 + k) * 2] = u;
        uvs[(r * 6 + k) * 2 + 1] = vv;
      });
      if (r > 0) {
        const a = (r - 1) * 6;
        const b = r * 6;
        // left side, top, right side (wound so faces point outward/up)
        indices.push(a, a + 1, b, a + 1, b + 1, b);
        indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
        indices.push(a + 4, a + 5, b + 4, a + 5, b + 5, b + 4);
      }
    }
    const geometry = bin.add(new BufferGeometry());
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    group.add(new Mesh(geometry, material));
  }

  // Week seams: a bar across the road at each week start, lit by that week's heat.
  const weekTotals = Array.from({ length: plan.weeks }, () => 0);
  const weekStart = Array.from({ length: plan.weeks }, () => Infinity);
  for (const day of plan.days) {
    weekTotals[day.week] += day.count;
    weekStart[day.week] = Math.min(weekStart[day.week], day.s);
  }
  const maxWeek = Math.max(1, ...weekTotals);
  const seamGeometry = bin.add(new BoxGeometry(ROAD_HALF_WIDTH * 2 - 0.4, 0.05, 0.32));
  const seamMaterial = bin.add(new MeshBasicMaterial({ color: 0xffffff }));
  const seams = new InstancedMesh(seamGeometry, seamMaterial, plan.weeks);
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const one = new Vector3(1, 1, 1);
  const pos = new Vector3();
  for (let week = 0; week < plan.weeks; week += 1) {
    const s = weekStart[week] - plan.spacing * 0.5;
    frameAt(plan, s, frame);
    pos.set(frame.x, frame.y + 0.03, frame.z);
    q.setFromAxisAngle(up, -frame.heading);
    seams.setMatrixAt(week, m.compose(pos, q, one));
    const share = weekTotals[week] / maxWeek;
    const level = weekTotals[week] === 0 ? 0 : Math.min(4, 1 + Math.floor(share * 3.999));
    seams.setColorAt(week, color(level === 0 ? "#4A3C52" : palette.heat[level]));
  }
  seams.instanceMatrix.needsUpdate = true;
  if (seams.instanceColor) seams.instanceColor.needsUpdate = true;
  seams.computeBoundingSphere();
  group.add(seams);

  return { group };
}
