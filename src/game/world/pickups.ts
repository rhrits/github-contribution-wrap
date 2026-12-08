import {
  BoxGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { mulberry32 } from "@/engine/rng";
import { weekdayOf } from "@/lib/wrap/stats";
import { sampleRoute, type Route } from "../layout";
import type { MonthPlan, PlanDay } from "../types";
import { color, type Shared } from "./common";

export type Stack = { day: PlanDay; x: number; z: number; first: number; cubes: number; collectedAt: number; settled: boolean };
export type Barrier = { x: number; z: number; alongX: boolean; hitAt: number };

const MAX_CUBES = 31 * 4;
const MAX_BARRIERS = 4;
const MAX_BEACONS = 6;
const EDGE_CLEAR = 10;

function cubeTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = "#23232c";
    ctx.fillRect(2, 2, 28, 28);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(4, 4, 24, 24);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** The month's contribution cubes, its gate, the barriers on the route and the objective arrow. */
export function createPickups(shared: Shared) {
  const { bin, palette, fonts, reducedMotion, seed } = shared;
  const group = new Group();
  const dummy = new Object3D();
  const heat = palette.heat.map((hex) => color(hex));

  const cubes = new InstancedMesh(new BoxGeometry(1.45, 1.45, 1.45), new MeshBasicMaterial({ map: cubeTexture() }), MAX_CUBES);
  cubes.frustumCulled = false;
  cubes.count = 0;

  const barrierMesh = new InstancedMesh(new BoxGeometry(3, 1.1, 0.5).translate(0, 0.55, 0), new MeshLambertMaterial({ color: "#e5484d", emissive: "#3a0a0c" }), MAX_BARRIERS);
  barrierMesh.frustumCulled = false;
  barrierMesh.count = 0;

  const beaconMaterial = new MeshBasicMaterial({ color: color(palette.accents[3]), transparent: true, opacity: 0.3, depthWrite: false, fog: false });
  const beacons = new InstancedMesh(new CylinderGeometry(0.9, 0.9, 60, 8, 1, true).translate(0, 30, 0), beaconMaterial, MAX_BEACONS);
  beacons.frustumCulled = false;
  beacons.count = 0;

  // Gate: spans a west-east street, so the beam runs along z.
  const gate = new Group();
  const gateMaterial = new MeshLambertMaterial({ color: color(palette.accents[0]) });
  const pillarGeometry = new BoxGeometry(0.9, 7.4, 0.9);
  const left = new Mesh(pillarGeometry, gateMaterial);
  const right = new Mesh(pillarGeometry, gateMaterial);
  left.position.set(0, 3.7, -6.1);
  right.position.set(0, 3.7, 6.1);
  const beam = new Mesh(new BoxGeometry(0.7, 2, 13.1), gateMaterial);
  beam.position.set(0, 7.6, 0);
  const signCanvas = document.createElement("canvas");
  signCanvas.width = 512;
  signCanvas.height = 80;
  const signTexture = new CanvasTexture(signCanvas);
  signTexture.colorSpace = SRGBColorSpace;
  const signMaterial = new MeshBasicMaterial({ map: signTexture });
  const signGeometry = new PlaneGeometry(11.6, 1.8);
  const signA = new Mesh(signGeometry, signMaterial);
  signA.position.set(-0.37, 7.6, 0);
  signA.rotation.y = -Math.PI / 2;
  const signB = new Mesh(signGeometry, signMaterial);
  signB.position.set(0.37, 7.6, 0);
  signB.rotation.y = Math.PI / 2;
  const beamLight = new Mesh(
    new CylinderGeometry(1.4, 1.4, 90, 10, 1, true).translate(0, 45, 0),
    new MeshBasicMaterial({ color: color(palette.accents[0]), transparent: true, opacity: 0.22, depthWrite: false, fog: false, side: DoubleSide, forceSinglePass: true }),
  );
  gate.add(left, right, beam, signA, signB, beamLight);

  const arrow = new Mesh(new ConeGeometry(0.42, 1.5, 4).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: color(palette.accents[3]), fog: false }));
  arrow.visible = false;

  group.add(cubes, barrierMesh, beacons, gate, arrow);
  bin.addTree(group);
  bin.add(cubes);
  bin.add(barrierMesh);
  bin.add(beacons);

  let stacks: Stack[] = [];
  let barriers: Barrier[] = [];
  const gateAt = { x: 0, z: 0 };
  let signText = "";

  const drawSign = () => {
    const ctx = signCanvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#1f1a2e";
    ctx.fillRect(0, 0, 512, 80);
    ctx.fillStyle = "#f3ecdd";
    ctx.fillRect(4, 4, 504, 72);
    ctx.fillStyle = "#1f1a2e";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = 44;
    do {
      ctx.font = `400 ${size}px ${fonts.sticker}, system-ui, sans-serif`;
      size -= 2;
    } while (ctx.measureText(signText).width > 480 && size > 18);
    ctx.fillText(signText, 256, 43);
    signTexture.needsUpdate = true;
  };

  const setMonth = (month: MonthPlan, route: Route, year: number) => {
    const start = sampleRoute(route, 0, 0);
    gateAt.x = start.x;
    gateAt.z = start.z;
    gate.position.set(start.x, 0, start.z);
    gate.visible = true;
    signText = month.total > 0 ? `${month.label} · ${month.total.toLocaleString("en-US")} cubes` : `${month.label} · clear skies`;
    drawSign();

    const step = (route.length - EDGE_CLEAR * 2) / 31;
    const firstWeekday = weekdayOf(`${year}-${String(month.index + 1).padStart(2, "0")}-01`);
    stacks = [];
    let cursor = 0;
    let beaconCount = 0;
    for (const day of month.days) {
      const dom = Number(day.date.slice(8, 10)) || 1;
      const week = Math.floor((dom - 1 + firstWeekday) / 7);
      const lane = (week % 2 === 0 ? day.weekday - 3 : 3 - day.weekday) * 1.15;
      const at = sampleRoute(route, EDGE_CLEAR + (dom - 0.5) * step, lane);
      const count = day.storm ? 4 : day.level;
      stacks.push({ day, x: at.x, z: at.z, first: cursor, cubes: count, collectedAt: -1, settled: false });
      for (let k = 0; k < count; k += 1) cubes.setColorAt(cursor + k, heat[day.storm ? 4 : day.level]);
      cursor += count;
      if (day.storm && beaconCount < MAX_BEACONS) {
        dummy.position.set(at.x, 0, at.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        beacons.setMatrixAt(beaconCount, dummy.matrix);
        beaconCount += 1;
      }
    }
    cubes.count = cursor;
    if (cubes.instanceColor) cubes.instanceColor.needsUpdate = true;
    beacons.count = beaconCount;
    beacons.instanceMatrix.needsUpdate = true;

    const rng = mulberry32(seed ^ (month.index * 7919 + 13));
    barriers = [];
    const wanted = month.days.length >= 6 ? (route.length > 300 ? 4 : 3) : 0;
    for (let k = 0; k < wanted; k += 1) {
      const slot = Math.round(((k + 0.5 + (rng() - 0.5) * 0.5) / wanted) * 31);
      const at = sampleRoute(route, EDGE_CLEAR + slot * step, (Math.floor(rng() * 3) - 1) * 3.1);
      barriers.push({ x: at.x, z: at.z, alongX: Math.abs(at.dx) > 0.5, hitAt: -1 });
    }
    barrierMesh.count = barriers.length;
    return { stacks, barriers };
  };

  const update = (time: number, live: boolean) => {
    const spin = reducedMotion ? 0 : time * 1.4;
    for (const stack of stacks) {
      if (stack.settled) continue;
      const gone = stack.collectedAt >= 0 ? Math.min(1, (time - stack.collectedAt) / 0.28) : 0;
      const base = (live ? 1 : 0.5) * (stack.day.storm ? 1.3 : 1) * (1 - gone);
      const phase = stack.x * 0.31 + stack.z * 0.17;
      for (let k = 0; k < stack.cubes; k += 1) {
        const bob = reducedMotion || !live ? 0 : Math.sin(time * 2.4 + phase + k * 0.6) * 0.12;
        dummy.position.set(stack.x, 1.15 + k * 1.7 * (stack.day.storm ? 1.3 : 1) * (live ? 1 : 0.5) + bob + gone * (3 + k), stack.z);
        dummy.rotation.set(0, live ? spin + phase + k * 0.5 : 0, 0);
        dummy.scale.setScalar(Math.max(0.0001, base));
        dummy.updateMatrix();
        cubes.setMatrixAt(stack.first + k, dummy.matrix);
      }
      if (gone >= 1) stack.settled = true;
    }
    cubes.instanceMatrix.needsUpdate = true;

    let beaconIndex = 0;
    for (const stack of stacks) {
      if (!stack.day.storm || beaconIndex >= beacons.count) continue;
      dummy.position.set(stack.x, 0, stack.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(stack.collectedAt >= 0 ? 0.0001 : 1);
      dummy.updateMatrix();
      beacons.setMatrixAt(beaconIndex, dummy.matrix);
      beaconIndex += 1;
    }
    beacons.instanceMatrix.needsUpdate = true;
    beaconMaterial.opacity = reducedMotion ? 0.3 : 0.24 + Math.sin(time * 5) * 0.08;

    barriers.forEach((barrier, i) => {
      const gone = barrier.hitAt >= 0 ? Math.min(1, (time - barrier.hitAt) / 0.4) : 0;
      dummy.position.set(barrier.x, gone * 4, barrier.z);
      dummy.rotation.set(gone * 5, barrier.alongX ? Math.PI / 2 : 0, 0);
      dummy.scale.setScalar(Math.max(0.0001, 1 - gone));
      dummy.updateMatrix();
      barrierMesh.setMatrixAt(i, dummy.matrix);
    });
    barrierMesh.instanceMatrix.needsUpdate = true;

    beamLight.visible = !live;
  };

  return {
    group,
    arrow,
    gateAt,
    setMonth,
    update,
    refresh: drawSign,
    hideAll() {
      cubes.count = 0;
      beacons.count = 0;
      barrierMesh.count = 0;
      gate.visible = false;
      arrow.visible = false;
    },
  };
}
