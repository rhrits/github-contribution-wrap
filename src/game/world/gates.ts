import {
  CanvasTexture,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  TorusGeometry,
} from "three";
import type { CanvasFonts } from "@/lib/fonts";
import { WEATHER_WORDS } from "@/lib/wrap/narrative";
import { ROAD_HALF_WIDTH, frameAt } from "../track";
import type { MonthGate } from "../types";
import { color, type Shared } from "./common";

const POOL = 3;
const ARCH_RADIUS = ROAD_HALF_WIDTH + 1.3;

function forecastWord(intensity: number, total: number, best: boolean) {
  if (best && total > 0) return "RAINY SEASON";
  if (total === 0) return "CLEAR SKIES";
  const level = Math.min(4, 1 + Math.floor(intensity * 3.999));
  return WEATHER_WORDS[level].toUpperCase();
}

function drawBanner(canvas: HTMLCanvasElement, gate: MonthGate, shared: Shared, fonts: CanvasFonts) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { palette, plan } = shared;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  // Bone paper chip with a torn bottom edge.
  ctx.fillStyle = "#F3ECDD";
  ctx.beginPath();
  ctx.moveTo(16, 18);
  ctx.lineTo(w - 16, 10);
  ctx.lineTo(w - 10, h - 34);
  for (let x = w - 10; x > 10; x -= 22) ctx.lineTo(x, h - 30 + ((x * 7919) % 17) - 8);
  ctx.closePath();
  ctx.fill();
  // Misregistered riso shadow line.
  ctx.strokeStyle = palette.accents[1];
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 4;
  ctx.strokeRect(26, 26, w - 52, h - 74);
  ctx.globalAlpha = 1;

  const best = plan.monthIntensity[gate.month] === 1;
  ctx.fillStyle = "#6B5A47";
  ctx.font = `500 26px ${fonts.mono}`;
  ctx.textBaseline = "alphabetic";
  const label = `MONTH ${String(gate.month + 1).padStart(2, "0")} · ${forecastWord(plan.monthIntensity[gate.month], gate.total, best)}`;
  ctx.fillText(label.split("").join(String.fromCharCode(8202)), 48, 70);

  const name = gate.label;
  const count = ` · ${gate.total.toLocaleString("en-US")}`;
  let size = 112;
  ctx.font = `400 ${size}px ${fonts.display}`;
  const measure = () => ctx.measureText(name).width + ctx.measureText(count).width;
  while (measure() > w - 100 && size > 48) {
    size -= 6;
    ctx.font = `400 ${size}px ${fonts.display}`;
  }
  const nameWidth = ctx.measureText(name).width;
  ctx.fillStyle = "#1F1A2E";
  ctx.fillText(name, 48, 178);
  // Ember ink that stays readable on the bone chip whatever the palette.
  ctx.fillStyle = "#B23A0B";
  ctx.fillText(count, 48 + nameWidth, 178);
}

type Slot = { group: Group; texture: CanvasTexture; canvas: HTMLCanvasElement; gate: number };

export type GatesWorld = {
  group: Group;
  update(playerS: number): void;
  /** Redraws banners, e.g. once web fonts have loaded. */
  refresh(): void;
};

/** Month gates: a kiln arch with a paper banner. Three pooled instances are recycled ahead of the glider. */
export function createGates(shared: Shared, fonts: CanvasFonts): GatesWorld {
  const { bin, plan, palette } = shared;
  const group = new Group();
  const archGeometry = bin.add(new TorusGeometry(ARCH_RADIUS, 0.32, 8, 40, Math.PI));
  const archMaterial = bin.add(
    new MeshToonMaterial({ color: color(palette.fire[2]), emissive: color(palette.fire[2]), emissiveIntensity: 0.7, gradientMap: shared.ramp }),
  );
  const postGeometry = bin.add(new CylinderGeometry(0.4, 0.55, 3, 8).translate(0, -1.5, 0));
  const postMaterial = bin.add(new MeshToonMaterial({ color: color("#3A2C3F"), gradientMap: shared.ramp }));
  const bannerGeometry = bin.add(new PlaneGeometry(12.8, 3.2));

  const slots: Slot[] = [];
  for (let i = 0; i < POOL; i += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 256;
    const texture = bin.add(new CanvasTexture(canvas));
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const g = new Group();
    g.add(new Mesh(archGeometry, archMaterial));
    const left = new Mesh(postGeometry, postMaterial);
    left.position.x = -ARCH_RADIUS;
    const right = new Mesh(postGeometry, postMaterial);
    right.position.x = ARCH_RADIUS;
    const banner = new Mesh(bannerGeometry, bin.add(new MeshBasicMaterial({ map: texture, transparent: true })));
    banner.position.y = ARCH_RADIUS + 2.1;
    g.add(left, right, banner);
    g.visible = false;
    group.add(g);
    slots.push({ group: g, texture, canvas, gate: -1 });
  }

  const frame = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  let lastS = 0;
  const api: GatesWorld = {
    group,
    refresh() {
      for (const slot of slots) {
        slot.gate = -1;
        slot.group.visible = false;
      }
      api.update(lastS);
    },
    update(playerS) {
      lastS = playerS;
      const wanted: number[] = [];
      for (let i = 0; i < plan.gates.length && wanted.length < POOL; i += 1) {
        const s = plan.gates[i].s;
        if (s > playerS - 25 && s < playerS + 320) wanted.push(i);
      }
      for (const slot of slots) if (slot.gate >= 0 && !wanted.includes(slot.gate)) {
        slot.gate = -1;
        slot.group.visible = false;
      }
      for (const index of wanted) {
        if (slots.some((slot) => slot.gate === index)) continue;
        const slot = slots.find((candidate) => candidate.gate < 0);
        if (!slot) break;
        const gate = plan.gates[index];
        slot.gate = index;
        drawBanner(slot.canvas, gate, shared, fonts);
        slot.texture.needsUpdate = true;
        frameAt(plan, gate.s, frame);
        slot.group.position.set(frame.x, frame.y, frame.z);
        slot.group.rotation.set(0, -frame.heading, 0);
        slot.group.visible = true;
      }
    },
  };
  return api;
}
