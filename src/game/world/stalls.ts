import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  SRGBColorSpace,
  TorusGeometry,
} from "three";
import { hash2, mulberry32 } from "@/engine/rng";
import { BLOCK, PITCH, ROAD } from "../layout";
import type { StallKind } from "../types";
import { lotsOfBlock } from "../world-map";
import { color, type Shared } from "./common";
import { LOOK, createFigures, holdPose, merge, prop, propBox, propMaterial, type PropOptions } from "./life";

export type Stall = { id: string; kind: StallKind; name: string; x: number; z: number; facing: number; r: number };

const KINDS: StallKind[] = ["chai", "snacks", "gear", "jobs", "boutique"];
const NAMES: Record<StallKind, string[]> = {
  chai: ["Sharma Chai", "Merge Masala Chai", "Kernel Kadak Chai", "Cutting Chai & Commits", "Rebase Tea House", "Hotfix Chai Point"],
  snacks: ["Stack Overflow Snacks", "Samosa Stash", "Byte Bhel", "Fork & Fry", "Pakora Push"],
  gear: ["Lint & Gear", "Patch Works", "The Toolchain", "Dev Deps Depot"],
  jobs: ["PR Desk", "Pull Request Desk", "Merge Counter", "Review Desk"],
  boutique: ["Commit Couture", "Thread Safe Tailors", "The Dress Rehearsal", "Hem & Haw Boutique"],
};
const SIGNS = KINDS.flatMap((kind) => NAMES[kind]);
const SIGN_COLS = 2;
const SIGN_W = 256;
const SIGN_H = 48;

/** Blocks either side of the player that keep their stalls. */
const REACH = 2;
const MAX_STALLS = (REACH * 2 + 1) ** 2;
const PEOPLE = 4;
const PUFFS = 3;
/** Stall centre to the kerb edge of its block. */
const INSET = 1.6;
const RADIUS = 1.6;
/** Distance along a block edge: the two gaps between the kerb trees, clear of the corners. */
const SLOTS = [16.5, 27.5];
const ANIMATE_WITHIN = 55;

const WOOD = "#a8703f";
const DARK_WOOD = "#5b3b2b";
const TOP = "#dcb988";
const CREAM = "#f8f0de";
const STEEL = "#c3c7d0";
const IRON = "#27272e";

/** Counter, posts, striped awning, sign board and hanging lamp shared by every stall. Front faces +z. */
function frame(parts: BufferGeometry[], cart: boolean) {
  const tint: PropOptions = { tint: 1 };
  const base = cart ? 0.34 : 0.05;
  parts.push(propBox(2.4, 0.9 - base, 0.8, 0, (0.9 + base) / 2, 0.25, WOOD));
  parts.push(propBox(2.44, 0.5, 0.04, 0, 0.6, 0.665, "#ffffff", tint));
  parts.push(propBox(2.44, 0.06, 0.05, 0, 0.87, 0.67, CREAM));
  parts.push(propBox(2.44, 0.06, 0.05, 0, 0.33, 0.67, CREAM));
  parts.push(propBox(2.62, 0.07, 1.02, 0, 0.935, 0.25, TOP));
  if (cart) {
    for (const side of [-1, 1]) {
      parts.push(prop(new CylinderGeometry(0.36, 0.36, 0.07, 12).rotateZ(Math.PI / 2).translate(side * 1.27, 0.36, 0.25), IRON));
      parts.push(prop(new CylinderGeometry(0.27, 0.27, 0.08, 12).rotateZ(Math.PI / 2).translate(side * 1.27, 0.36, 0.25), "#c9a777"));
      parts.push(prop(new CylinderGeometry(0.07, 0.07, 0.11, 6).rotateZ(Math.PI / 2).translate(side * 1.27, 0.36, 0.25), IRON));
    }
    parts.push(propBox(0.08, 0.34, 0.08, 0, 0.17, -0.1, DARK_WOOD));
    parts.push(propBox(0.08, 0.34, 0.08, 0, 0.17, 0.6, DARK_WOOD));
  }
  for (const side of [-1, 1]) {
    parts.push(propBox(0.07, 2.42, 0.07, side * 1.24, 1.21, 0.7, DARK_WOOD));
    parts.push(propBox(0.07, 2.86, 0.07, side * 1.24, 1.43, -0.98, DARK_WOOD));
    // Side valance, following the slope of the awning.
    parts.push(propBox(0.03, 0.16, 2.2, side * 1.4, 2.56, -0.03, "#ffffff", tint, 0.22));
  }
  const slope = 0.22;
  const strips = 8;
  const width = 2.84 / strips;
  for (let k = 0; k < strips; k += 1) {
    const x = (k - (strips - 1) / 2) * width;
    const stripe = k % 2 === 0;
    parts.push(propBox(width, 0.05, 2.22, x, 2.66, -0.03, stripe ? "#ffffff" : CREAM, stripe ? tint : {}, slope));
    parts.push(propBox(width - 0.04, 0.17, 0.03, x, 2.32, 1.06, stripe ? CREAM : "#ffffff", stripe ? {} : tint));
  }
  // Name board above the front edge; the lettering is a separate quad.
  parts.push(propBox(2.4, 0.46, 0.05, 0, 2.65, 1.07, "#2b2533"));
  parts.push(propBox(0.05, 0.2, 0.05, -1.0, 2.5, 1.02, DARK_WOOD));
  parts.push(propBox(0.05, 0.2, 0.05, 1.0, 2.5, 1.02, DARK_WOOD));
  parts.push(propBox(0.02, 0.34, 0.02, -0.82, 2.32, 0.5, IRON));
  parts.push(prop(new ConeGeometry(0.17, 0.13, 8).translate(-0.82, 2.13, 0.5), "#ffffff", tint));
  parts.push(prop(new IcosahedronGeometry(0.085, 0).translate(-0.82, 2.04, 0.5), "#ffe9a3", { glow: 1 }));
}

function chaiGeometry() {
  const parts: BufferGeometry[] = [];
  frame(parts, true);
  const y = 0.97;
  // Stove and the big kettle.
  parts.push(propBox(0.52, 0.14, 0.5, -0.75, y + 0.07, 0.22, "#33333c"));
  parts.push(propBox(0.34, 0.03, 0.34, -0.75, y + 0.155, 0.22, "#ff8a3d", { glow: 1 }));
  parts.push(prop(new CylinderGeometry(0.19, 0.25, 0.34, 10).translate(-0.75, y + 0.34, 0.22), STEEL));
  parts.push(prop(new ConeGeometry(0.2, 0.1, 10).translate(-0.75, y + 0.56, 0.22), "#9ea3ad"));
  parts.push(propBox(0.05, 0.05, 0.05, -0.75, y + 0.63, 0.22, IRON));
  parts.push(propBox(0.07, 0.07, 0.3, -0.75, y + 0.42, 0.5, STEEL, {}, -0.7));
  parts.push(propBox(0.025, 0.2, 0.025, -0.93, y + 0.6, 0.22, IRON));
  parts.push(propBox(0.025, 0.2, 0.025, -0.57, y + 0.6, 0.22, IRON));
  parts.push(propBox(0.39, 0.025, 0.04, -0.75, y + 0.71, 0.22, IRON));
  // A pan of chai on the boil.
  parts.push(prop(new CylinderGeometry(0.18, 0.15, 0.13, 10).translate(-0.18, y + 0.065, 0.12), "#4a4a55"));
  parts.push(prop(new CylinderGeometry(0.16, 0.16, 0.02, 10).translate(-0.18, y + 0.125, 0.12), "#b9763f"));
  parts.push(propBox(0.26, 0.03, 0.04, 0.1, y + 0.1, 0.12, DARK_WOOD));
  // Tray of glasses.
  parts.push(propBox(0.66, 0.025, 0.36, 0.62, y + 0.012, 0.47, "#8f959f"));
  for (let k = 0; k < 8; k += 1) {
    const gx = 0.38 + (k % 4) * 0.16;
    const gz = 0.39 + Math.floor(k / 4) * 0.16;
    parts.push(prop(new CylinderGeometry(0.048, 0.038, 0.11, 7).translate(gx, y + 0.08, gz), k % 3 === 2 ? "#e9e4d6" : "#b9763f"));
  }
  // Biscuit jar and a stack of clay cups.
  parts.push(prop(new CylinderGeometry(0.13, 0.13, 0.26, 9).translate(1.0, y + 0.13, 0.02), "#ecd9a0"));
  parts.push(prop(new CylinderGeometry(0.14, 0.14, 0.05, 9).translate(1.0, y + 0.285, 0.02), "#c7362f"));
  for (let k = 0; k < 4; k += 1) parts.push(prop(new CylinderGeometry(0.07, 0.05, 0.08, 7).translate(0.42, y + 0.04 + k * 0.045, 0.0), k % 2 ? "#b5673c" : "#c47a48"));
  return merge(parts);
}

function snacksGeometry() {
  const parts: BufferGeometry[] = [];
  frame(parts, true);
  const y = 0.97;
  // Griddle on its stove, with patties frying.
  parts.push(propBox(0.6, 0.12, 0.56, -0.7, y + 0.06, 0.25, "#33333c"));
  parts.push(propBox(0.4, 0.03, 0.4, -0.7, y + 0.13, 0.25, "#ff8a3d", { glow: 1 }));
  parts.push(prop(new CylinderGeometry(0.38, 0.34, 0.05, 12).translate(-0.7, y + 0.17, 0.25), IRON));
  for (let k = 0; k < 6; k += 1) {
    const a = k * 1.05 + 0.3;
    parts.push(prop(new CylinderGeometry(0.075, 0.075, 0.04, 7).translate(-0.7 + Math.sin(a) * 0.2, y + 0.215, 0.25 + Math.cos(a) * 0.2), k % 2 ? "#e0a437" : "#c98529"));
  }
  parts.push(propBox(0.3, 0.02, 0.05, -0.36, y + 0.22, 0.42, STEEL, {}, 0, 0.5));
  // A heap of samosas.
  parts.push(prop(new CylinderGeometry(0.27, 0.22, 0.04, 12).translate(0.12, y + 0.02, 0.38), CREAM));
  for (let k = 0; k < 7; k += 1) {
    const a = k * 0.9;
    const ring = k < 5 ? 0.13 : 0.04;
    parts.push(prop(new ConeGeometry(0.085, 0.13, 4).rotateY(a).translate(0.12 + Math.sin(a) * ring, y + (k < 5 ? 0.1 : 0.19), 0.38 + Math.cos(a) * ring), k % 2 ? "#dba044" : "#c98a32"));
  }
  // Glass-fronted shelf of sweets.
  for (const sx of [0.58, 1.14]) {
    for (const sz of [-0.02, 0.44]) parts.push(propBox(0.04, 0.5, 0.04, sx, y + 0.25, sz, DARK_WOOD));
  }
  parts.push(propBox(0.62, 0.04, 0.52, 0.86, y + 0.5, 0.21, DARK_WOOD));
  parts.push(propBox(0.56, 0.02, 0.46, 0.86, y + 0.26, 0.21, "#bfe3ea"));
  const sweets = ["#ffd23f", "#f08a4b", "#9ccf6a", "#f4a3c6", "#ffe9a3", "#e8432e"];
  for (let k = 0; k < 6; k += 1) {
    const upper = k >= 3;
    parts.push(propBox(0.13, 0.09, 0.3, 0.7 + (k % 3) * 0.16, y + (upper ? 0.315 : 0.045), 0.21, sweets[k]));
  }
  // Sauce bottles, and packets strung from the awning.
  parts.push(prop(new CylinderGeometry(0.045, 0.045, 0.17, 7).translate(-0.18, y + 0.085, 0.02), "#c7362f"));
  parts.push(prop(new CylinderGeometry(0.045, 0.045, 0.17, 7).translate(-0.05, y + 0.085, 0.02), "#4f9a3a"));
  parts.push(prop(new ConeGeometry(0.04, 0.07, 7).translate(-0.18, y + 0.2, 0.02), "#f6f1e6"));
  parts.push(prop(new ConeGeometry(0.04, 0.07, 7).translate(-0.05, y + 0.2, 0.02), "#f6f1e6"));
  parts.push(propBox(1.0, 0.015, 0.015, 0.6, 2.2, 0.72, IRON));
  const packets = ["#e8432e", "#3f8f5a", "#ffd23f", "#3255a4", "#ff8a3d"];
  for (let k = 0; k < 5; k += 1) parts.push(propBox(0.15, 0.2, 0.03, 0.2 + k * 0.2, 2.09, 0.72, packets[k], {}, 0, 0, (k - 2) * 0.05));
  return merge(parts);
}

function gearGeometry() {
  const parts: BufferGeometry[] = [];
  frame(parts, false);
  const y = 0.97;
  const wall = -0.9;
  // Pegboard with tools hung on it.
  parts.push(propBox(2.4, 1.46, 0.06, 0, 1.8, -0.95, "#cfae7e"));
  parts.push(propBox(2.3, 0.05, 0.24, 0, 1.5, -0.82, DARK_WOOD));
  parts.push(propBox(0.06, 0.42, 0.03, -0.95, 2.12, wall, STEEL, {}, 0, 0, 0.45));
  parts.push(propBox(0.16, 0.12, 0.03, -1.05, 2.33, wall, STEEL, {}, 0, 0, 0.45));
  parts.push(propBox(0.05, 0.44, 0.04, -0.52, 2.08, wall, "#8a5a36"));
  parts.push(propBox(0.22, 0.1, 0.08, -0.52, 2.32, wall + 0.01, IRON));
  parts.push(prop(new CylinderGeometry(0.17, 0.17, 0.05, 8).rotateX(Math.PI / 2).translate(0, 2.14, wall), "#8f959f"));
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2;
    parts.push(propBox(0.08, 0.1, 0.05, Math.sin(a) * 0.2, 2.14 + Math.cos(a) * 0.2, wall, "#8f959f", {}, 0, 0, -a));
  }
  parts.push(propBox(0.09, 0.09, 0.06, 0, 2.14, wall + 0.01, IRON));
  parts.push(propBox(0.075, 0.17, 0.06, 0.45, 2.3, wall, "#c7362f"));
  parts.push(propBox(0.028, 0.3, 0.028, 0.45, 2.07, wall, STEEL));
  parts.push(prop(new TorusGeometry(0.14, 0.035, 5, 12).translate(0.9, 2.16, wall), "#f08a4b"));
  parts.push(propBox(0.03, 0.08, 0.05, 0.9, 2.33, wall, IRON));
  // On the shelf: a hard hat, a battery pack, a spray can.
  parts.push(prop(new IcosahedronGeometry(0.17, 1).scale(1, 0.75, 1.1).translate(-0.75, 1.6, -0.8), "#ffd23f"));
  parts.push(propBox(0.38, 0.03, 0.44, -0.75, 1.545, -0.78, "#e9bd2c"));
  parts.push(propBox(0.3, 0.2, 0.16, 0.15, 1.625, -0.82, "#3f8f5a"));
  parts.push(propBox(0.05, 0.05, 0.02, 0.24, 1.67, -0.735, "#b8ff8a", { glow: 1 }));
  parts.push(prop(new CylinderGeometry(0.055, 0.055, 0.22, 8).translate(0.75, 1.635, -0.82), "#3255a4"));
  parts.push(prop(new CylinderGeometry(0.03, 0.03, 0.05, 8).translate(0.75, 1.77, -0.82), CREAM));
  // On the counter: a toolbox, a tablet showing a build, and a zapper on its stand.
  parts.push(propBox(0.58, 0.24, 0.3, -0.72, y + 0.12, 0.3, "#c7362f"));
  parts.push(propBox(0.6, 0.05, 0.32, -0.72, y + 0.25, 0.3, "#a02a25"));
  parts.push(propBox(0.24, 0.03, 0.04, -0.72, y + 0.32, 0.3, IRON));
  parts.push(propBox(0.07, 0.07, 0.02, -0.72, y + 0.17, 0.46, "#ffd23f"));
  parts.push(propBox(0.44, 0.3, 0.035, 0.12, y + 0.16, 0.26, "#1c1c26", {}, -0.35));
  parts.push(propBox(0.38, 0.24, 0.01, 0.12, y + 0.165, 0.283, "#7fe3c4", { glow: 0.9 }, -0.35));
  parts.push(propBox(0.1, 0.16, 0.1, 0.12, y + 0.08, 0.16, IRON));
  parts.push(propBox(0.26, 0.05, 0.2, 0.86, y + 0.025, 0.3, DARK_WOOD));
  parts.push(prop(new CylinderGeometry(0.035, 0.045, 0.3, 7).rotateZ(0.5).translate(0.86, y + 0.19, 0.3), "#2f3b59"));
  parts.push(prop(new TorusGeometry(0.09, 0.022, 5, 12).rotateY(Math.PI / 2).rotateZ(0.5).translate(0.74, y + 0.4, 0.3), "#8fe9ff", { glow: 1 }));
  return merge(parts);
}

function jobsGeometry() {
  const parts: BufferGeometry[] = [];
  frame(parts, false);
  const y = 0.97;
  // Cork board with pinned slips: open pull requests waiting for a courier.
  parts.push(propBox(2.34, 1.44, 0.07, 0, 1.8, -0.96, "#6d4426"));
  parts.push(propBox(2.16, 1.26, 0.04, 0, 1.8, -0.93, "#c79a62"));
  const paper = ["#fbf7ec", "#ffe58a", "#fbf7ec", "#f7b9cf", "#fbf7ec", "#bfe3ea", "#ffe58a", "#fbf7ec", "#c9ecc0"];
  const pins = ["#c7362f", "#3255a4", "#3f8f5a"];
  for (let k = 0; k < 9; k += 1) {
    const px = -0.78 + (k % 3) * 0.78 + (hash2(k, 5) - 0.5) * 0.24;
    const py = 2.18 - Math.floor(k / 3) * 0.38 + (hash2(k, 9) - 0.5) * 0.06;
    const turn = (hash2(k, 13) - 0.5) * 0.3;
    parts.push(propBox(0.4, 0.3, 0.012, px, py, -0.9, paper[k], {}, 0, 0, turn));
    parts.push(propBox(0.26, 0.025, 0.006, px - 0.03, py + 0.05, -0.89, "#6b6577", {}, 0, 0, turn));
    parts.push(propBox(0.18, 0.025, 0.006, px - 0.07, py - 0.02, -0.89, "#9a94a6", {}, 0, 0, turn));
    parts.push(propBox(0.05, 0.05, 0.03, px, py + 0.12, -0.885, pins[k % 3]));
    if (k % 4 === 1) parts.push(propBox(0.13, 0.07, 0.006, px + 0.1, py - 0.09, -0.888, "#3f8f5a", {}, 0, 0, turn - 0.25));
  }
  // The branch-and-merge mark on the front of the desk.
  const mark = 0.69;
  parts.push(propBox(0.05, 0.36, 0.02, -0.12, 0.6, mark, CREAM));
  parts.push(propBox(0.05, 0.37, 0.02, 0.02, 0.56, mark, CREAM, {}, 0, 0, -0.84));
  for (const [mx, my] of [
    [-0.12, 0.8],
    [-0.12, 0.4],
    [0.16, 0.7],
  ]) {
    parts.push(prop(new CylinderGeometry(0.07, 0.07, 0.03, 10).rotateX(Math.PI / 2).translate(mx, my, mark), CREAM));
  }
  // On the desk: parcels, an in-tray, a rubber stamp and a bell.
  parts.push(propBox(0.5, 0.3, 0.4, -0.78, y + 0.15, 0.22, "#c69c6d"));
  parts.push(propBox(0.51, 0.31, 0.07, -0.78, y + 0.15, 0.22, "#e9dcc0"));
  parts.push(propBox(0.34, 0.22, 0.3, -0.72, y + 0.41, 0.2, "#b98a56", {}, 0, 0.3));
  parts.push(propBox(0.35, 0.23, 0.06, -0.72, y + 0.41, 0.2, "#e9dcc0", {}, 0, 0.3));
  parts.push(propBox(0.42, 0.05, 0.32, 0.05, y + 0.025, 0.34, "#4a4a55"));
  parts.push(propBox(0.36, 0.05, 0.27, 0.05, y + 0.07, 0.34, "#fbf7ec", {}, 0, 0.08));
  parts.push(propBox(0.36, 0.012, 0.27, 0.05, y + 0.1, 0.34, "#ffe58a", {}, 0, -0.12));
  parts.push(prop(new CylinderGeometry(0.06, 0.07, 0.06, 8).translate(0.55, y + 0.03, 0.42), "#3a3340"));
  parts.push(prop(new CylinderGeometry(0.03, 0.03, 0.12, 8).translate(0.55, y + 0.12, 0.42), "#8a5a36"));
  parts.push(prop(new IcosahedronGeometry(0.045, 0).translate(0.55, y + 0.2, 0.42), "#8a5a36"));
  parts.push(prop(new CylinderGeometry(0.1, 0.11, 0.02, 10).translate(0.95, y + 0.01, 0.4), IRON));
  parts.push(prop(new IcosahedronGeometry(0.09, 1).scale(1, 0.75, 1).translate(0.95, y + 0.05, 0.4), "#e9bd2c"));
  parts.push(propBox(0.03, 0.03, 0.03, 0.95, y + 0.13, 0.4, IRON));
  // More parcels stacked beside the desk, inside the stall's footprint.
  parts.push(propBox(0.5, 0.42, 0.5, 0.75, 0.21, -0.55, "#c69c6d"));
  parts.push(propBox(0.51, 0.43, 0.08, 0.75, 0.21, -0.55, "#e9dcc0"));
  parts.push(propBox(0.4, 0.3, 0.4, 0.78, 0.57, -0.56, "#b98a56", {}, 0, 0.4));
  return merge(parts);
}

/** A clothes rail along the back, a standing mirror, folded stock and a dressed bust on the counter. */
function boutiqueGeometry() {
  const parts: BufferGeometry[] = [];
  frame(parts, false);
  const y = 0.97;
  const rail = -0.85;
  // The rail, with shirts, a jacket and a long kurta on hangers.
  for (const x of [-1.1, 0.3]) {
    parts.push(propBox(0.05, 1.96, 0.05, x, 0.98, rail, STEEL));
    parts.push(propBox(0.3, 0.04, 0.3, x, 0.02, rail, IRON));
  }
  parts.push(propBox(1.46, 0.04, 0.04, -0.4, 1.94, rail, STEEL));
  const hung: [hex: string, drop: number, tinted: boolean][] = [
    ["#ffffff", 0.52, true],
    ["#f6f1e6", 0.5, false],
    ["#3255a4", 0.56, false],
    ["#ffd23f", 0.86, false],
    ["#2b2533", 0.6, false],
    ["#e8432e", 0.5, false],
  ];
  hung.forEach(([hex, drop, tinted], k) => {
    const x = -0.98 + k * 0.232;
    const options: PropOptions = tinted ? { tint: 1 } : {};
    parts.push(propBox(0.02, 0.09, 0.02, x, 1.9, rail, IRON));
    parts.push(propBox(0.2, 0.05, 0.08, x, 1.83, rail, hex, options));
    parts.push(propBox(0.17, drop, 0.07, x, 1.8 - drop / 2, rail, hex, options));
    // Sleeves hanging at the sides.
    parts.push(propBox(0.035, drop * 0.55, 0.06, x - 0.1, 1.79 - drop * 0.275, rail, hex, options));
    parts.push(propBox(0.035, drop * 0.55, 0.06, x + 0.1, 1.79 - drop * 0.275, rail, hex, options));
  });
  // The mirror leans back on its stand beside the rail.
  parts.push(propBox(0.56, 1.66, 0.06, 0.86, 0.93, -0.84, DARK_WOOD, {}, -0.1));
  parts.push(propBox(0.46, 1.54, 0.02, 0.86, 0.93, -0.805, "#cfeef2", { glow: 0.4 }, -0.1));
  parts.push(propBox(0.5, 0.04, 0.02, 0.9, 1.28, -0.79, "#ffffff", { glow: 0.6 }, -0.1, 0, 0.5));
  parts.push(propBox(0.56, 0.06, 0.4, 0.86, 0.03, -0.9, DARK_WOOD));
  // On the counter: folded tees in stacks, a pair of sneakers, and a bust in a scarf.
  const folded = ["#f6f1e6", "#e8432e", "#3255a4", "#ffd23f", "#3f8f5a", "#2b2533", "#f4a3c6", "#f6f1e6", "#ff8a3d"];
  for (let k = 0; k < 9; k += 1) {
    const stack = k % 3;
    parts.push(propBox(0.32, 0.05, 0.26, -0.86 + stack * 0.36, y + 0.025 + Math.floor(k / 3) * 0.052, 0.36, folded[k], {}, 0, (hash2(k, 21) - 0.5) * 0.16));
  }
  for (const side of [-1, 1]) {
    parts.push(propBox(0.1, 0.03, 0.26, 0.36 + side * 0.07, y + 0.015, 0.44, CREAM, {}, 0, 0.3));
    parts.push(propBox(0.095, 0.07, 0.19, 0.35 + side * 0.07, y + 0.065, 0.42, "#e8432e", {}, 0, 0.3));
  }
  parts.push(prop(new CylinderGeometry(0.12, 0.14, 0.03, 10).translate(0.88, y + 0.015, 0.3), DARK_WOOD));
  parts.push(prop(new CylinderGeometry(0.02, 0.02, 0.2, 6).translate(0.88, y + 0.13, 0.3), STEEL));
  parts.push(prop(new CylinderGeometry(0.17, 0.12, 0.4, 10).scale(1, 1, 0.62).translate(0.88, y + 0.43, 0.3), "#ffffff", { tint: 1 }));
  parts.push(prop(new CylinderGeometry(0.05, 0.06, 0.07, 8).translate(0.88, y + 0.665, 0.3), "#e9dcc0"));
  parts.push(prop(new CylinderGeometry(0.085, 0.085, 0.06, 8).translate(0.88, y + 0.64, 0.3), "#ffd23f"));
  parts.push(propBox(0.07, 0.24, 0.03, 0.93, y + 0.5, 0.41, "#ffd23f"));
  // A hat stand with a cap, and a price tag swinging from the awning.
  parts.push(prop(new CylinderGeometry(0.02, 0.02, 0.3, 6).translate(-0.02, y + 0.15, 0.08), DARK_WOOD));
  parts.push(prop(new IcosahedronGeometry(0.11, 1).scale(1, 0.7, 1).translate(-0.02, y + 0.33, 0.08), "#3255a4"));
  parts.push(propBox(0.2, 0.02, 0.12, -0.02, y + 0.3, 0.2, "#3255a4"));
  parts.push(propBox(0.015, 0.2, 0.015, 0.7, 2.22, 0.72, IRON));
  parts.push(propBox(0.26, 0.2, 0.02, 0.7, 2.03, 0.72, CREAM, {}, 0, 0, 0.12));
  parts.push(propBox(0.16, 0.03, 0.006, 0.7, 2.05, 0.732, "#c7362f", {}, 0, 0, 0.12));
  return merge(parts);
}

const GEOMETRY: Record<StallKind, () => BufferGeometry> = { chai: chaiGeometry, snacks: snacksGeometry, gear: gearGeometry, jobs: jobsGeometry, boutique: boutiqueGeometry };
/** Where the steam rises from, in stall-local metres; null for stalls that cook nothing. */
const STEAM: Record<StallKind, [number, number, number] | null> = { chai: [-0.75, 1.72, 0.3], snacks: [-0.7, 1.24, 0.25], gear: null, jobs: null, boutique: null };

type Person = { x: number; z: number; facing: number; wide: number; tall: number; bits: number; phase: number; vendor: boolean };
type Site = { stall: Stall; people: Person[]; first: number; puff: number };

export function createStalls(shared: Shared, isLand: (bx: number, bz: number) => boolean): {
  group: Group;
  /** Call every frame; (px, pz) is the player. Rebuilds the visible set when the player changes block. */
  update(dt: number, time: number, px: number, pz: number): void;
  /** Stalls currently in the world (within about 2 blocks of the player). Stable array between rebuilds. */
  readonly stalls: Stall[];
  /** The closest stall within `reach` metres of (x, z), or null. */
  nearest(x: number, z: number, reach: number): Stall | null;
} {
  const { bin, palette, fonts, tier, seed, reducedMotion } = shared;
  const group = new Group();
  const material = propMaterial();
  const awnings = [...palette.accents, "#c7362f", "#2f6f8f", "#3f8f5a", "#e0a437", "#7a4f8f"].map((hex) => color(hex));

  const meshes = {} as Record<StallKind, InstancedMesh>;
  for (const kind of KINDS) {
    const mesh = new InstancedMesh(GEOMETRY[kind](), material, MAX_STALLS);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.setColorAt(0, awnings[0]);
    meshes[kind] = mesh;
    group.add(mesh);
    bin.add(mesh.geometry);
    bin.add(mesh);
  }
  bin.add(material);

  // Every stall name, painted once into a small atlas.
  const canvas = document.createElement("canvas");
  canvas.width = SIGN_COLS * SIGN_W;
  canvas.height = Math.max(512, Math.ceil(SIGNS.length / SIGN_COLS) * SIGN_H);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#2b2533";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    SIGNS.forEach((name, index) => {
      const cx = (index % SIGN_COLS) * SIGN_W;
      const cy = Math.floor(index / SIGN_COLS) * SIGN_H;
      ctx.fillStyle = "#fbf3df";
      ctx.fillRect(cx + 3, cy + 3, SIGN_W - 6, SIGN_H - 6);
      ctx.fillStyle = "#1f1a2e";
      let size = 30;
      ctx.font = `400 ${size}px ${fonts.sticker}`;
      const wide = ctx.measureText(name).width;
      if (wide > SIGN_W - 26) {
        size = Math.floor((size * (SIGN_W - 26)) / wide);
        ctx.font = `400 ${size}px ${fonts.sticker}`;
      }
      ctx.fillText(name, cx + SIGN_W / 2, cy + SIGN_H / 2 + 1);
    });
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = tier === "low" ? 1 : 4;
  const signGeometry = new BufferGeometry();
  const signPositions = new BufferAttribute(new Float32Array(MAX_STALLS * 12), 3);
  const signUvs = new BufferAttribute(new Float32Array(MAX_STALLS * 8), 2);
  const signIndex: number[] = [];
  for (let i = 0; i < MAX_STALLS; i += 1) signIndex.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  signGeometry.setAttribute("position", signPositions);
  signGeometry.setAttribute("uv", signUvs);
  signGeometry.setIndex(signIndex);
  signGeometry.setDrawRange(0, 0);
  const signs = new Mesh(signGeometry, new MeshBasicMaterial({ map: texture }));
  signs.frustumCulled = false;
  group.add(signs);
  bin.add(texture);
  bin.add(signGeometry);
  bin.add(signs.material);

  const figures = createFigures(shared, MAX_STALLS * PEOPLE);
  group.add(figures.mesh);

  const puffCount = tier === "low" ? 2 : PUFFS;
  const puffs = new InstancedMesh(new IcosahedronGeometry(0.11, 0), new MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.42, depthWrite: false }), MAX_STALLS * PUFFS);
  puffs.frustumCulled = false;
  puffs.count = 0;
  puffs.instanceMatrix.setUsage(DynamicDrawUsage);
  group.add(puffs);
  bin.add(puffs.geometry);
  bin.add(puffs.material as MeshBasicMaterial);
  bin.add(puffs);

  const stalls: Stall[] = [];
  const sites: Site[] = [];
  const dummy = new Object3D();
  let homeX = Number.NaN;
  let homeZ = Number.NaN;

  const roll = (bx: number, bz: number, n: number) => hash2(bx * 53 + n * 7919 + seed, bz * 97 + n * 31 + 17);

  /** True when a tree scattered over an open block, a park or a plaza (see chunks.ts) stands too close. */
  const underTree = (bx: number, bz: number, x: number, z: number) => {
    const mx = bx * PITCH + ROAD + BLOCK / 2;
    const mz = bz * PITCH + ROAD + BLOCK / 2;
    for (let n = 0; n < 48; n += 1) {
      const tx = (hash2(bx * 31 + n * 2 + 40, bz * 17 + 3) - 0.5) * (BLOCK - 6);
      const tz = (hash2(bx * 31 + n * 2 + 41, bz * 17 + 3) - 0.5) * (BLOCK - 6);
      if (Math.abs(tx) < 3.5 || Math.abs(tz) < 3.5 || (tz < -5 && tz > -13 && Math.abs(tx) < 11)) continue;
      if (Math.hypot(mx + tx - x, mz + tz - z) < 4.4) return true;
    }
    return false;
  };

  /** The stall of block (bx, bz), or null: always the same answer for the same block. */
  const stallOf = (bx: number, bz: number): Stall | null => {
    if (!isLand(bx, bz) || roll(bx, bz, 0) < 0.14) return null;
    const lots = lotsOfBlock(bx, bz);
    const x0 = bx * PITCH + ROAD;
    const z0 = bz * PITCH + ROAD;
    const start = Math.floor(roll(bx, bz, 1) * 8);
    for (let k = 0; k < 8; k += 1) {
      const choice = (start + k) % 8;
      const side = choice >> 1;
      const along = SLOTS[choice & 1] + (roll(bx, bz, 2 + choice) - 0.5);
      // Sides: 0 north (street at -z), 1 east, 2 south, 3 west.
      const x = side === 0 || side === 2 ? x0 + along : side === 1 ? x0 + BLOCK - INSET : x0 + INSET;
      const z = side === 1 || side === 3 ? z0 + along : side === 2 ? z0 + BLOCK - INSET : z0 + INSET;
      const clear = RADIUS + 0.4;
      if (lots.some((lot) => Math.abs(x - lot.x) < lot.hw + clear && Math.abs(z - lot.z) < lot.hd + clear)) continue;
      if (underTree(bx, bz, x, z)) continue;
      const pick = roll(bx, bz, 11);
      // A boutique for every four chai stalls or so.
      const kind: StallKind = pick < 0.37 ? "chai" : pick < 0.62 ? "snacks" : pick < 0.78 ? "gear" : pick < 0.91 ? "jobs" : "boutique";
      const names = NAMES[kind];
      return {
        id: `stall:${bx}:${bz}`,
        kind,
        name: names[Math.floor(roll(bx, bz, 12) * names.length)],
        x,
        z,
        facing: side === 0 ? Math.PI : side === 1 ? Math.PI / 2 : side === 2 ? 0 : -Math.PI / 2,
        r: RADIUS,
      };
    }
    return null;
  };

  const pose = (person: Person, index: number, time: number) => {
    const still = reducedMotion;
    const t = still ? 0 : time;
    if (person.vendor) {
      // Pouring, stirring, checking the order: the working arm never quite rests.
      const busy = still ? 1.5 : 1.5 + Math.sin(t * 2.7 + person.phase) * 0.32 + Math.sin(t * 0.9 + person.phase * 2) * 0.12;
      figures.place(index, person.x, 0, person.z, person.facing + Math.sin(t * 0.6 + person.phase) * 0.22, 0, Math.sin(t * 1.3 + person.phase) * 0.025, person.wide, person.tall, 0, busy);
      return;
    }
    const shift = Math.sin(t * 0.8 + person.phase);
    figures.place(index, person.x, 0, person.z, person.facing + Math.sin(t * 0.37 + person.phase * 3) * 0.16, 0, shift * 0.045, person.wide, person.tall, shift * 0.06, holdPose(person.bits, time, person.phase, still));
  };

  const rebuild = (cx: number, cz: number, time: number) => {
    stalls.length = 0;
    sites.length = 0;
    const counts: Record<StallKind, number> = { chai: 0, snacks: 0, gear: 0, jobs: 0, boutique: 0 };
    let person = 0;
    let puff = 0;
    for (let dz = -REACH; dz <= REACH; dz += 1) {
      for (let dx = -REACH; dx <= REACH; dx += 1) {
        const bx = cx + dx;
        const bz = cz + dz;
        const stall = stallOf(bx, bz);
        if (!stall) continue;
        const index = stalls.length;
        stalls.push(stall);
        const sin = Math.sin(stall.facing);
        const cos = Math.cos(stall.facing);
        const worldX = (lx: number, lz: number) => stall.x + lx * cos + lz * sin;
        const worldZ = (lx: number, lz: number) => stall.z - lx * sin + lz * cos;

        const mesh = meshes[stall.kind];
        dummy.position.set(stall.x, 0, stall.z);
        dummy.rotation.set(0, stall.facing, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(counts[stall.kind], dummy.matrix);
        mesh.setColorAt(counts[stall.kind], awnings[Math.floor(roll(bx, bz, 13) * awnings.length)]);
        counts[stall.kind] += 1;

        const cell = SIGNS.indexOf(stall.name);
        const u0 = (cell % SIGN_COLS) / SIGN_COLS;
        const v1 = 1 - (Math.floor(cell / SIGN_COLS) * SIGN_H) / canvas.height;
        const v0 = v1 - SIGN_H / canvas.height;
        const corners = [
          [-1.15, 2.45],
          [1.15, 2.45],
          [1.15, 2.85],
          [-1.15, 2.85],
        ];
        corners.forEach(([lx, ly], n) => {
          signPositions.setXYZ(index * 4 + n, worldX(lx, 1.1), ly, worldZ(lx, 1.1));
          signUvs.setXY(index * 4 + n, n === 0 || n === 3 ? u0 : u0 + 1 / SIGN_COLS, n < 2 ? v0 : v1);
        });

        // One vendor behind the counter, one to three customers in front of it.
        const rng = mulberry32((Math.floor(roll(bx, bz, 20) * 4294967296) ^ seed) >>> 0);
        const food = stall.kind === "chai" || stall.kind === "snacks";
        const people: Person[] = [];
        const first = person;
        const vendor = figures.dress(person, rng, LOOK.apron | (food ? LOOK.cup : LOOK.phone), LOOK.bag | LOOK.backpack | (food ? LOOK.phone : LOOK.cup));
        people.push({ x: worldX(0.15, -0.5), z: worldZ(0.15, -0.5), facing: stall.facing, wide: vendor.wide, tall: vendor.tall, bits: vendor.bits, phase: rng() * 6, vendor: true });
        person += 1;
        const customers = Math.min(tier === "low" ? 2 : 3, 1 + Math.floor(rng() * 3));
        const spots = [-0.8, 0.05, 0.85];
        const offset = Math.floor(rng() * 3);
        for (let c = 0; c < customers; c += 1) {
          const lx = spots[(c + offset) % 3] + (rng() - 0.5) * 0.2;
          const lz = 1.32 + rng() * 0.2;
          const look = figures.dress(person, rng, food && rng() < 0.75 ? LOOK.cup : 0, LOOK.apron | (food ? LOOK.phone : LOOK.cup));
          people.push({ x: worldX(lx, lz), z: worldZ(lx, lz), facing: stall.facing + Math.PI + (rng() - 0.5) * 0.5 - lx * 0.25, wide: look.wide, tall: look.tall, bits: look.bits, phase: rng() * 6, vendor: false });
          person += 1;
        }
        people.forEach((p, n) => pose(p, first + n, time));
        sites.push({ stall, people, first, puff: STEAM[stall.kind] ? puff : -1 });
        if (STEAM[stall.kind]) puff += puffCount;
      }
    }
    for (let i = person; i < MAX_STALLS * PEOPLE; i += 1) figures.hide(i);
    figures.commit();
    for (const kind of KINDS) {
      const mesh = meshes[kind];
      mesh.count = counts[kind];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    signPositions.needsUpdate = true;
    signUvs.needsUpdate = true;
    signGeometry.setDrawRange(0, stalls.length * 6);
    puffs.count = puff;
  };

  const steam = (site: Site, time: number) => {
    const source = STEAM[site.stall.kind];
    if (!source || site.puff < 0) return;
    const sin = Math.sin(site.stall.facing);
    const cos = Math.cos(site.stall.facing);
    const x = site.stall.x + source[0] * cos + source[2] * sin;
    const z = site.stall.z - source[0] * sin + source[2] * cos;
    for (let k = 0; k < puffCount; k += 1) {
      const raw = (reducedMotion ? 0 : time * 0.42) + k / puffCount + site.first * 0.37;
      const t = raw - Math.floor(raw);
      const size = Math.sin(Math.PI * t) * (0.55 + t * 1.3);
      dummy.position.set(x + Math.sin(t * 5 + k * 2.1) * 0.09, source[1] + t * 0.95, z + Math.cos(t * 4 + k) * 0.07);
      dummy.rotation.set(t * 2, k, 0);
      dummy.scale.set(size, size, size);
      dummy.updateMatrix();
      puffs.setMatrixAt(site.puff + k, dummy.matrix);
    }
  };

  const update = (_dt: number, time: number, px: number, pz: number) => {
    const cx = Math.floor((px - ROAD / 2) / PITCH);
    const cz = Math.floor((pz - ROAD / 2) / PITCH);
    const moved = cx !== homeX || cz !== homeZ;
    if (moved) {
      homeX = cx;
      homeZ = cz;
      rebuild(cx, cz, time);
    }
    if (reducedMotion && !moved) return;
    for (let s = 0; s < sites.length; s += 1) {
      const site = sites[s];
      const near = Math.abs(site.stall.x - px) < ANIMATE_WITHIN && Math.abs(site.stall.z - pz) < ANIMATE_WITHIN;
      if (!near && !moved) continue;
      if (!moved) for (let n = 0; n < site.people.length; n += 1) pose(site.people[n], site.first + n, time);
      steam(site, time);
    }
    figures.commit();
    puffs.instanceMatrix.needsUpdate = true;
  };

  const nearest = (x: number, z: number, reach: number) => {
    let best: Stall | null = null;
    let bestD = reach;
    for (let i = 0; i < stalls.length; i += 1) {
      const d = Math.hypot(stalls[i].x - x, stalls[i].z - z);
      if (d <= bestD) {
        bestD = d;
        best = stalls[i];
      }
    }
    return best;
  };

  return { group, update, stalls, nearest };
}
