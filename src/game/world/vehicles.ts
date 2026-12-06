import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  PlaneGeometry,
  Quaternion,
  ShapeUtils,
  Vector2,
  Vector3,
} from "three";
import type { CarId } from "../loadout";
import { box, merge, tinted } from "./life";

type Wheel = { pivot: Group; mesh: Mesh; front: boolean; radius: number };

export type Vehicle = {
  id: CarId;
  group: Group;
  /** Rolls and pitches; the wheels stay flat on the road. */
  body: Group;
  wheels: Wheel[];
  /** Height of the roof, where the mascot rides. 0 for open vehicles. */
  roof: number;
  /** Where a rider sits on an open vehicle; null for closed cars. */
  seat: { y: number; z: number } | null;
  /** Half length, for the blob shadow and the camera. */
  length: number;
  setPaint(hex: string): void;
  setBraking(on: boolean): void;
  /** Headlights, tail lights and the pool of light on the road. */
  setLights(on: boolean): void;
  /** Spins and steers the wheels, leans the body. */
  animate(distance: number, steer: number, roll: number, pitch: number): void;
  dispose(): void;
};

const P = "#ffffff";
/** Paint that reads a shade darker than the body: sills, scoops, lower panels. */
const P2 = "#c4c4c4";
const GLASS = "#1d2740";
const TRIM = "#1b1b24";
const PLASTIC = "#2e303b";
const CHROME = "#c3c8d2";
const STEEL = "#7d828f";
const CREAM = "#f3ecdd";
const AMBER = "#ff9d2e";
const SPRING = "#ffd23f";

/** A point of a side profile: z (toward the nose), y (up) and an optional corner radius. */
export type Pt = readonly [z: number, y: number, r?: number];
type Half = number | ((y: number, z: number) => number);

/**
 * Rounds the corners of a profile with a short three-point arc. The two ends of an open profile are
 * kept sharp; a closed one is rounded all the way around.
 */
export function soften(points: readonly Pt[], radius: number, closed = false): Pt[] {
  const out: Pt[] = [];
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const b = points[i];
    const r = b[2] ?? radius;
    if (r <= 0 || (!closed && (i === 0 || i === n - 1))) {
      out.push([b[0], b[1]]);
      continue;
    }
    const a = points[(i + n - 1) % n];
    const c = points[(i + 1) % n];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const d = Math.min(r, la * 0.45, lc * 0.45);
    const pz = b[0] + ((a[0] - b[0]) / la) * d;
    const py = b[1] + ((a[1] - b[1]) / la) * d;
    const qz = b[0] + ((c[0] - b[0]) / lc) * d;
    const qy = b[1] + ((c[1] - b[1]) / lc) * d;
    out.push([pz, py], [pz * 0.25 + b[0] * 0.5 + qz * 0.25, py * 0.25 + b[1] * 0.5 + qy * 0.25], [qz, qy]);
  }
  return out;
}

/**
 * Extrudes a side profile across the car (along x). `half` is the half width, either fixed or a
 * function of height and position, so a body can tuck in toward the roof or the nose. Flat shaded.
 */
export function loft(profile: readonly Pt[], half: Half, hex: string, x = 0): BufferGeometry {
  let area = 0;
  for (let i = 0; i < profile.length; i += 1) {
    const a = profile[i];
    const b = profile[(i + 1) % profile.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const pts = area < 0 ? [...profile].reverse() : profile;
  const w = pts.map((p) => (typeof half === "number" ? half : half(p[1], p[0])));
  const out: number[] = [];
  const put = (i: number, side: number) => out.push(x + side * w[i], pts[i][1], pts[i][0]);
  const faces = ShapeUtils.triangulateShape(
    pts.map((p) => new Vector2(p[0], p[1])),
    [],
  );
  for (const face of faces) {
    const a = face[0];
    let b = face[1];
    let c = face[2];
    const cross = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
    if (cross < 0) [b, c] = [c, b];
    put(a, -1);
    put(b, -1);
    put(c, -1);
    put(a, 1);
    put(c, 1);
    put(b, 1);
  }
  for (let i = 0; i < pts.length; i += 1) {
    const j = (i + 1) % pts.length;
    put(i, -1);
    put(i, 1);
    put(j, 1);
    put(i, -1);
    put(j, 1);
    put(j, -1);
  }
  const geometry = new BufferGeometry();
  const count = out.length / 3;
  geometry.setAttribute("position", new Float32BufferAttribute(out, 3));
  geometry.computeVertexNormals();
  // Same attribute set and indexing as the box and cylinder parts it is merged with.
  geometry.setAttribute("uv", new Float32BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setIndex(Array.from({ length: count }, (_, i) => i));
  return tinted(geometry, hex);
}

/** A round bar along one axis. */
export function rod(radius: number, length: number, axis: "x" | "y" | "z", x: number, y: number, z: number, hex: string, sides = 8) {
  const geometry = new CylinderGeometry(radius, radius, length, sides);
  if (axis === "x") geometry.rotateZ(Math.PI / 2);
  if (axis === "z") geometry.rotateX(Math.PI / 2);
  return tinted(geometry.translate(x, y, z), hex);
}

const UP = new Vector3(0, 1, 0);

/** A round bar between two points (x, y, z). */
export function tube(a: readonly [number, number, number], b: readonly [number, number, number], radius: number, hex: string, sides = 6) {
  const dir = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const length = dir.length();
  const geometry = new CylinderGeometry(radius, radius, length, sides);
  geometry.applyQuaternion(new Quaternion().setFromUnitVectors(UP, dir.normalize()));
  return tinted(geometry.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex);
}

/** A thin panel lying on the sloped line a → b of a profile, standing `out` proud of it. */
function pane(a: Pt, b: Pt, half: Half, hex: string, x = 0, out = 0.014): BufferGeometry {
  const dz = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dz, dy);
  const nz = dy / length;
  const ny = -dz / length;
  const inset = 0.05;
  return loft(
    [
      [a[0] + nz * out, a[1] + ny * out],
      [b[0] + nz * out, b[1] + ny * out],
      [b[0] - nz * inset, b[1] - ny * inset],
      [a[0] - nz * inset, a[1] - ny * inset],
    ],
    half,
    hex,
    x,
  );
}

/** A slice of a ring in the side plane, from angle `from` to `to` (0 points at the nose, π/2 up). */
function ring(z: number, y: number, inner: number, outer: number, from: number, to: number, steps = 8): Pt[] {
  const points: Pt[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = from + ((to - from) * i) / steps;
    points.push([z + Math.cos(t) * outer, y + Math.sin(t) * outer]);
  }
  for (let i = steps; i >= 0; i -= 1) {
    const t = from + ((to - from) * i) / steps;
    points.push([z + Math.cos(t) * inner, y + Math.sin(t) * inner]);
  }
  return points;
}

type Arch = { z: number; y: number; r: number };

/**
 * Closes a softened top line (rear sill, over the roof, to the front sill) along the floor, cutting a
 * round wheel arch out of it at each wheel.
 */
function hull(top: readonly Pt[], arches: Arch[], radius = 0.1): Pt[] {
  const out = soften(top, radius);
  const floor = top[0][1];
  for (const arch of [...arches].sort((a, b) => b.z - a.z)) {
    const start = Math.asin(Math.max(-1, Math.min(1, (floor - arch.y) / arch.r)));
    for (let i = 0; i <= 8; i += 1) {
      const t = start + ((Math.PI - 2 * start) * i) / 8;
      out.push([arch.z + Math.cos(t) * arch.r, arch.y + Math.sin(t) * arch.r]);
    }
  }
  return out;
}

type Kit = { paint: BufferGeometry[]; trim: BufferGeometry[]; head: BufferGeometry[]; tail: BufferGeometry[] };

const both = (list: BufferGeometry[], make: (side: number) => BufferGeometry) => {
  list.push(make(-1), make(1));
};

type Cabin = {
  /** Sill and roof heights. */
  y0: number;
  y1: number;
  /** Rear and front edges at the sill (0) and at the roof (1). */
  zr0: number;
  zr1: number;
  zf1: number;
  zf0: number;
  /** Width at the sill and at the roof. */
  w0: number;
  w1: number;
  /** Where the door pillars stand. */
  pillars?: number[];
  /** Racing stripes over the roof: half width and offset from the centre line. */
  stripes?: { half: number; x: number; hex: string };
};

/** The greenhouse: painted roof and pillars around glass that sits a hair proud of them. */
function cabin(k: Kit, c: Cabin) {
  const span = c.y1 - c.y0;
  const half = (y: number) => (c.w0 + (c.w1 - c.w0) * Math.max(0, Math.min(1, (y - c.y0) / span))) / 2;
  const zf = (y: number) => c.zf0 + ((c.zf1 - c.zf0) * (y - c.y0)) / span;
  const zr = (y: number) => c.zr0 + ((c.zr1 - c.zr0) * (y - c.y0)) / span;
  const shell = soften(
    [
      [c.zr0, c.y0],
      [c.zr1, c.y1],
      [c.zf1, c.y1],
      [c.zf0, c.y0],
    ],
    0.07,
  );
  k.paint.push(loft(shell, half, P));
  const ya = c.y0 + 0.08;
  const yb = c.y1 - 0.09;
  const lean = (run: number) => Math.min(0.32, 0.1 * Math.hypot(1, run / span));
  const mf = lean(c.zf0 - c.zf1);
  const mr = lean(c.zr1 - c.zr0);
  k.trim.push(
    loft(
      [
        [zr(ya) + mr, ya],
        [zr(yb) + mr, yb],
        [zf(yb) - mf, yb],
        [zf(ya) - mf, ya],
      ],
      (y) => half(y) + 0.012,
      GLASS,
    ),
    pane([zf(ya), ya], [zf(yb), yb], (y) => half(y) - 0.07, GLASS),
    pane([zr(yb), yb], [zr(ya), ya], (y) => half(y) - 0.07, GLASS),
  );
  for (const z of c.pillars ?? []) {
    k.paint.push(
      loft(
        [
          [z - 0.045, ya - 0.02],
          [z - 0.045, yb + 0.02],
          [z + 0.045, yb + 0.02],
          [z + 0.045, ya - 0.02],
        ],
        (y) => half(y) + 0.022,
        P,
      ),
    );
  }
  if (c.stripes) {
    const s = c.stripes;
    both(k.trim, (side) => loft(shell, s.half, s.hex, side * s.x).translate(0, 0.01, 0));
  }
}

/** Door mirrors on short stalks. */
function mirrors(k: Kit, x: number, y: number, z: number) {
  both(k.trim, (s) => box(0.12, 0.035, 0.05, s * (x + 0.04), y - 0.03, z, TRIM));
  both(k.paint, (s) => box(0.15, 0.11, 0.09, s * (x + 0.15), y, z, P));
  both(k.trim, (s) => box(0.12, 0.08, 0.02, s * (x + 0.15), y, z - 0.045, STEEL));
}

type WheelStyle = "road" | "sport" | "offroad" | "bike";

type Plan = Kit & {
  wheels: { x: number; z: number; front: boolean }[];
  wheel: WheelStyle;
  wheelRadius: number;
  wheelWidth: number;
  roof: number;
  seat: Vehicle["seat"];
  length: number;
  width: number;
  /** Two-wheelers: the fork and handlebar, which turn about a vertical axis at `z`. */
  steer?: { paint: BufferGeometry[]; trim: BufferGeometry[]; z: number };
};

const four = (x: number, zf: number, zr: number) => [
  { x: -x, z: zf, front: true },
  { x, z: zf, front: true },
  { x: -x, z: zr, front: false },
  { x, z: zr, front: false },
];

const kit = (): Kit => ({ paint: [], trim: [], head: [], tail: [] });

function hatch(): Plan {
  const k = kit();
  const r = 0.4;
  const arches = [
    { z: 1.34, y: r, r: 0.5 },
    { z: -1.3, y: r, r: 0.5 },
  ];
  k.paint.push(
    loft(
      hull(
        [
          [-2.08, 0.3],
          [-2.16, 0.66],
          [-2.1, 1.05],
          [0.95, 1.05],
          [1.9, 0.93],
          [2.15, 0.72],
          [2.12, 0.3],
        ],
        arches,
      ),
      0.95,
      P,
    ),
    // A short spoiler over the tailgate.
    box(1.4, 0.04, 0.26, 0, 1.6, -1.72, P),
  );
  cabin(k, { y0: 1.02, y1: 1.6, zr0: -2.06, zr1: -1.66, zf1: -0.08, zf0: 0.98, w0: 1.8, w1: 1.5, pillars: [-0.2, -1.12] });
  mirrors(k, 0.9, 1.12, 0.72);
  k.trim.push(
    box(1.56, 0.62, 3.9, 0, 0.62, 0, TRIM),
    box(1.96, 0.2, 0.16, 0, 0.44, 2.08, PLASTIC),
    box(1.96, 0.2, 0.16, 0, 0.44, -2.08, PLASTIC),
    box(0.9, 0.13, 0.1, 0, 0.71, 2.11, TRIM),
    box(0.94, 0.03, 0.1, 0, 0.71, 2.12, CHROME),
    box(0.46, 0.12, 0.04, 0, 0.6, -2.16, CREAM),
    box(0.5, 0.02, 0.34, 0, 1.1, -1.84, TRIM),
    rod(0.05, 0.2, "z", -0.55, 0.3, -2.08, CHROME),
    rod(0.012, 0.42, "y", 0.45, 1.78, -1.3, TRIM, 5),
  );
  both(k.trim, (s) => box(0.05, 0.1, 1.72, s * 0.94, 0.36, 0.02, PLASTIC));
  both(k.trim, (s) => box(0.014, 0.6, 0.02, s * 0.95, 0.7, 0.82, TRIM));
  both(k.trim, (s) => box(0.014, 0.6, 0.02, s * 0.95, 0.7, -0.2, TRIM));
  both(k.trim, (s) => box(0.03, 0.03, 0.14, s * 0.95, 0.9, 0.5, CHROME));
  both(k.trim, (s) => box(0.03, 0.03, 0.14, s * 0.95, 0.9, -0.5, CHROME));
  both(k.trim, (s) => box(0.06, 0.08, 0.12, s * 0.93, 0.82, 1.98, AMBER));
  both(k.head, (s) => box(0.38, 0.17, 0.2, s * 0.64, 0.85, 1.97, P));
  both(k.tail, (s) => box(0.3, 0.2, 0.14, s * 0.74, 0.88, -2.08, P));
  return { ...k, wheels: four(0.82, 1.34, -1.3), wheel: "road", wheelRadius: r, wheelWidth: 0.28, roof: 1.62, seat: null, length: 2.15, width: 1.95 };
}

function pickup(): Plan {
  const k = kit();
  const r = 0.5;
  const arches = [
    { z: 1.68, y: r, r: 0.62 },
    { z: -1.58, y: r, r: 0.62 },
  ];
  k.paint.push(
    loft(
      hull(
        [
          [-2.56, 0.5],
          [-2.6, 1.14, 0.04],
          [-0.44, 1.14, 0],
          [-0.44, 1.42, 0],
          [1.5, 1.42],
          [2.44, 1.34],
          [2.62, 1.16],
          [2.6, 0.5],
        ],
        arches,
        0.08,
      ),
      1.02,
      P,
    ),
    box(2.04, 0.36, 0.1, 0, 1.3, -2.55, P),
  );
  both(k.paint, (s) => box(0.1, 0.36, 2.12, s * 0.97, 1.3, -1.5, P));
  cabin(k, { y0: 1.4, y1: 2.0, zr0: -0.44, zr1: -0.36, zf1: 0.74, zf0: 1.48, w0: 1.96, w1: 1.68, pillars: [0.28] });
  mirrors(k, 0.98, 1.56, 1.24);
  k.trim.push(
    box(1.62, 0.7, 4.9, 0, 0.9, 0, TRIM),
    box(1.84, 0.02, 2.02, 0, 1.155, -1.5, PLASTIC),
    box(2.14, 0.22, 0.24, 0, 0.68, 2.6, CHROME),
    box(2.14, 0.2, 0.22, 0, 0.66, -2.6, CHROME),
    box(1.16, 0.36, 0.1, 0, 1.1, 2.6, TRIM),
    box(1.2, 0.04, 0.1, 0, 1.02, 2.62, CHROME),
    box(1.2, 0.04, 0.1, 0, 1.18, 2.62, CHROME),
    box(0.44, 0.13, 0.04, 0, 0.68, -2.72, CREAM),
    box(1.5, 0.03, 0.02, 0, 1.3, -2.61, TRIM),
    rod(0.06, 0.3, "z", 0.6, 0.48, -2.5, CHROME),
  );
  both(k.trim, (s) => box(0.14, 0.03, 2.16, s * 0.97, 1.495, -1.5, PLASTIC));
  both(k.trim, (s) => loft(ring(1.68, r, 0.62, 0.7, 0.05, Math.PI - 0.05), 0.05, PLASTIC, s * 1.01));
  both(k.trim, (s) => loft(ring(-1.58, r, 0.62, 0.7, 0.05, Math.PI - 0.05), 0.05, PLASTIC, s * 1.01));
  both(k.trim, (s) => box(0.2, 0.05, 1.7, s * 1.04, 0.5, 0.05, CHROME));
  both(k.trim, (s) => box(0.014, 0.76, 0.02, s * 1.02, 1.0, 1.42, TRIM));
  both(k.trim, (s) => box(0.014, 0.76, 0.02, s * 1.02, 1.0, 0.28, TRIM));
  both(k.trim, (s) => box(0.03, 0.035, 0.16, s * 1.02, 1.28, 0.52, CHROME));
  both(k.trim, (s) => box(0.3, 0.3, 0.03, s * 0.86, 0.44, -2.24, PLASTIC));
  both(k.trim, (s) => box(0.07, 0.1, 0.14, s * 0.99, 1.26, 2.5, AMBER));
  both(k.head, (s) => box(0.34, 0.26, 0.14, s * 0.78, 1.1, 2.58, P));
  both(k.tail, (s) => box(0.14, 0.36, 0.12, s * 0.94, 1.22, -2.57, P));
  return { ...k, wheels: four(0.86, 1.68, -1.58), wheel: "road", wheelRadius: r, wheelWidth: 0.34, roof: 2.02, seat: null, length: 2.6, width: 2.1 };
}

function sports(): Plan {
  const k = kit();
  const r = 0.36;
  const arches = [
    { z: 1.42, y: r, r: 0.44 },
    { z: -1.38, y: r, r: 0.45 },
  ];
  const top: Pt[] = [
    [-2.22, 0.2],
    [-2.3, 0.5],
    [-2.26, 0.9],
    [-1.3, 0.92],
    [0.85, 0.88],
    [1.72, 0.85],
    [2.2, 0.62],
    [2.34, 0.44],
    [2.3, 0.2],
  ];
  k.paint.push(
    loft(hull(top, arches), (y, z) => 0.99 - Math.max(0, z - 1.5) * 0.12, P),
    box(1.94, 0.05, 0.36, 0, 1.25, -2.08, P),
  );
  both(k.paint, (s) => box(0.07, 0.3, 0.18, s * 0.66, 1.07, -2.06, P));
  cabin(k, { y0: 0.88, y1: 1.24, zr0: -1.5, zr1: -0.72, zf1: -0.06, zf0: 0.82, w0: 1.76, w1: 1.3 });
  mirrors(k, 0.86, 0.98, 0.62);
  k.trim.push(
    box(1.62, 0.5, 4.3, 0, 0.5, 0, TRIM),
    box(2.0, 0.04, 0.32, 0, 0.2, 2.2, TRIM),
    box(0.9, 0.12, 0.1, 0, 0.36, 2.28, TRIM),
    box(1.5, 0.18, 0.12, 0, 0.32, -2.24, PLASTIC),
    box(0.44, 0.11, 0.04, 0, 0.58, -2.31, CREAM),
    box(0.36, 0.02, 0.5, -0.4, 0.875, 1.3, TRIM),
    box(0.36, 0.02, 0.5, 0.4, 0.875, 1.3, TRIM),
    rod(0.06, 0.18, "z", -0.34, 0.3, -2.28, CHROME),
    rod(0.06, 0.18, "z", 0.34, 0.3, -2.28, CHROME),
  );
  both(k.trim, (s) => box(0.04, 0.2, 0.44, s * 0.975, 1.26, -2.08, TRIM));
  both(k.trim, (s) => box(0.05, 0.08, 1.9, s * 0.985, 0.25, 0.02, PLASTIC));
  both(k.trim, (s) => box(0.03, 0.16, 0.42, s * 0.98, 0.56, -0.72, TRIM));
  both(k.trim, (s) => box(0.014, 0.5, 0.02, s * 0.99, 0.58, 0.72, TRIM));
  both(k.trim, (s) => box(0.014, 0.5, 0.02, s * 0.99, 0.58, -0.42, TRIM));
  both(k.trim, (s) => box(0.36, 0.1, 0.1, s * 0.66, 0.36, 2.26, PLASTIC));
  both(k.head, (s) => pane([2.3, 0.5], [2.14, 0.66], 0.2, P, s * 0.62, 0.02));
  k.tail.push(box(1.7, 0.08, 0.12, 0, 0.76, -2.25, P));
  return { ...k, wheels: four(0.83, 1.42, -1.38), wheel: "sport", wheelRadius: r, wheelWidth: 0.32, roof: 1.26, seat: null, length: 2.3, width: 2.05 };
}

function van(): Plan {
  const k = kit();
  const r = 0.42;
  const arches = [
    { z: 1.62, y: r, r: 0.52 },
    { z: -1.5, y: r, r: 0.52 },
  ];
  const side = (y: number) => (y < 1.3 ? 1.03 : 1.03 - (y - 1.3) * 0.1);
  k.paint.push(
    loft(
      hull(
        [
          [-2.48, 0.4],
          [-2.54, 1.2, 0.05],
          [-2.5, 2.2, 0.14],
          [1.5, 2.24, 0.16],
          [2.2, 1.36, 0.14],
          [2.58, 1.2],
          [2.63, 0.4],
        ],
        arches,
      ),
      side,
      P,
    ),
  );
  const glass = (y: number) => side(y) + 0.012;
  k.trim.push(
    box(1.7, 0.8, 4.8, 0, 0.84, 0, TRIM),
    pane([2.13, 1.46], [1.6, 2.12], (y) => side(y) - 0.1, GLASS),
    pane([-2.506, 2.04], [-2.53, 1.46], (y) => side(y) - 0.14, GLASS),
    loft(
      [
        [1.04, 1.44],
        [1.04, 2.02],
        [1.5, 2.02],
        [1.96, 1.44],
      ],
      glass,
      GLASS,
    ),
    loft(
      [
        [-0.72, 1.44],
        [-0.72, 2.02],
        [0.84, 2.02],
        [0.84, 1.44],
      ],
      glass,
      GLASS,
    ),
    loft(
      [
        [-2.22, 1.44],
        [-2.22, 2.02],
        [-0.92, 2.02],
        [-0.92, 1.44],
      ],
      glass,
      GLASS,
    ),
    // The waist band that makes it a delivery van.
    loft(
      [
        [-2.5, 1.02],
        [-2.5, 1.16],
        [2.5, 1.16],
        [2.5, 1.02],
      ],
      1.038,
      CREAM,
    ),
    box(2.12, 0.22, 0.2, 0, 0.52, 2.58, PLASTIC),
    box(2.12, 0.22, 0.2, 0, 0.52, -2.46, PLASTIC),
    box(1.1, 0.16, 0.1, 0, 0.84, 2.6, TRIM),
    box(1.14, 0.03, 0.1, 0, 0.84, 2.61, CHROME),
    box(0.46, 0.12, 0.04, 0, 0.82, -2.55, CREAM),
    box(0.014, 1.5, 0.02, 0, 1.3, -2.545, TRIM),
    rod(0.05, 0.2, "z", -0.6, 0.38, -2.46, CHROME),
  );
  mirrors(k, 1.0, 1.52, 1.86);
  both(k.trim, (s) => box(0.014, 1.0, 0.02, s * 1.03, 0.92, 0.94, TRIM));
  both(k.trim, (s) => box(0.014, 1.0, 0.02, s * 1.03, 0.92, -0.82, TRIM));
  both(k.trim, (s) => box(0.02, 0.03, 1.7, s * 1.03, 1.3, 0.05, PLASTIC));
  both(k.trim, (s) => box(0.03, 0.035, 0.16, s * 1.03, 1.25, 1.14, CHROME));
  both(k.trim, (s) => box(0.03, 0.035, 0.16, s * 1.03, 1.25, 0.74, CHROME));
  both(k.trim, (s) => box(0.07, 0.09, 0.12, s * 0.98, 1.14, 2.52, AMBER));
  // Roof rack.
  both(k.trim, (s) => rod(0.03, 3.1, "z", s * 0.72, 2.37, -0.5, CHROME, 6));
  for (const z of [-1.9, -0.95, 0, 0.9]) {
    k.trim.push(rod(0.025, 1.5, "x", 0, 2.37, z, CHROME, 6));
    both(k.trim, (s) => box(0.05, 0.16, 0.05, s * 0.72, 2.29, z, PLASTIC));
  }
  both(k.head, (s) => box(0.3, 0.2, 0.14, s * 0.78, 0.98, 2.56, P));
  both(k.tail, (s) => box(0.14, 0.52, 0.12, s * 0.93, 1.32, -2.5, P));
  return { ...k, wheels: four(0.89, 1.62, -1.5), wheel: "road", wheelRadius: r, wheelWidth: 0.3, roof: 2.4, seat: null, length: 2.6, width: 2.1 };
}

function muscle(): Plan {
  const k = kit();
  const r = 0.41;
  const arches = [
    { z: 1.52, y: r, r: 0.5 },
    { z: -1.4, y: r, r: 0.52 },
  ];
  const top: Pt[] = [
    [-2.38, 0.28],
    [-2.46, 0.6],
    [-2.42, 1.0],
    [-1.5, 1.02],
    [0.6, 1.02],
    [2.28, 0.98],
    [2.47, 0.82, 0.05],
    [2.42, 0.28],
  ];
  const line = soften(top, 0.1);
  k.paint.push(
    loft(hull(top, arches), 1.0, P),
    // Bonnet scoop and a ducktail lip.
    loft(
      soften(
        [
          [0.62, 1.0],
          [0.74, 1.13],
          [1.5, 1.13],
          [1.72, 1.0],
        ],
        0.04,
      ),
      0.3,
      P2,
    ),
    loft(
      [
        [-2.43, 1.0],
        [-2.47, 1.12],
        [-2.0, 1.01],
      ],
      0.97,
      P,
    ),
  );
  both(k.trim, (s) => loft(line, 0.11, CREAM, s * 0.2).translate(0, 0.01, 0).scale(1, 1, 1.004));
  cabin(k, { y0: 0.99, y1: 1.42, zr0: -1.8, zr1: -0.78, zf1: -0.1, zf0: 0.56, w0: 1.84, w1: 1.42, pillars: [-0.5], stripes: { half: 0.11, x: 0.2, hex: CREAM } });
  mirrors(k, 0.92, 1.1, 0.36);
  k.trim.push(
    box(1.56, 0.6, 4.6, 0, 0.6, 0, TRIM),
    box(0.5, 0.09, 0.03, 0, 1.07, 1.7, TRIM),
    box(1.56, 0.26, 0.1, 0, 0.78, 2.43, TRIM),
    box(1.5, 0.025, 0.1, 0, 0.78, 2.44, STEEL),
    box(2.06, 0.13, 0.18, 0, 0.5, 2.44, CHROME),
    box(2.06, 0.13, 0.18, 0, 0.5, -2.42, CHROME),
    box(0.44, 0.12, 0.04, 0, 0.66, -2.47, CREAM),
    rod(0.065, 0.2, "z", -0.6, 0.32, -2.42, CHROME),
    rod(0.065, 0.2, "z", 0.6, 0.32, -2.42, CHROME),
  );
  both(k.trim, (s) => box(0.05, 0.09, 2.0, s * 0.995, 0.33, 0.04, PLASTIC));
  both(k.trim, (s) => box(0.014, 0.6, 0.02, s * 1.0, 0.68, 0.5, TRIM));
  both(k.trim, (s) => box(0.014, 0.6, 0.02, s * 1.0, 0.68, -0.6, TRIM));
  both(k.trim, (s) => box(0.03, 0.03, 0.16, s * 1.0, 0.88, -0.3, CHROME));
  both(k.trim, (s) => box(0.03, 0.2, 0.3, s * 1.0, 0.72, -0.86, TRIM));
  both(k.head, (s) => box(0.2, 0.19, 0.12, s * 0.84, 0.78, 2.435, P));
  both(k.head, (s) => box(0.2, 0.19, 0.12, s * 0.6, 0.78, 2.435, P));
  both(k.tail, (s) => box(0.56, 0.14, 0.12, s * 0.6, 0.84, -2.4, P));
  return { ...k, wheels: four(0.83, 1.52, -1.4), wheel: "sport", wheelRadius: r, wheelWidth: 0.36, roof: 1.44, seat: null, length: 2.45, width: 2.05 };
}

function supercar(): Plan {
  const k = kit();
  const r = 0.37;
  const arches = [
    { z: 1.45, y: r, r: 0.45 },
    { z: -1.4, y: r, r: 0.46 },
  ];
  k.paint.push(
    // Low centre section between the wheels, and a tall pod over each pair of wheels.
    loft(
      soften(
        [
          [-2.28, 0.17],
          [-2.36, 0.5],
          [-2.3, 0.9],
          [-1.0, 0.9],
          [0.9, 0.72],
          [2.26, 0.42],
          [2.38, 0.32],
          [2.34, 0.17],
        ],
        0.08,
      ),
      0.7,
      P,
    ),
    box(2.0, 0.05, 0.42, 0, 1.26, -2.12, P),
  );
  const pod = hull(
    [
      [-2.26, 0.17],
      [-2.36, 0.5],
      [-2.3, 0.94],
      [-0.9, 0.96],
      [-0.1, 0.8, 0.3],
      [0.8, 0.8, 0.2],
      [1.4, 0.88, 0.2],
      [1.8, 0.82, 0.2],
      [2.26, 0.48],
      [2.36, 0.36],
      [2.32, 0.17],
    ],
    arches,
    0.1,
  );
  both(k.paint, (s) => loft(pod, 0.17, P, s * 0.85));
  cabin(k, { y0: 0.7, y1: 1.1, zr0: -1.95, zr1: -0.62, zf1: 0.12, zf0: 1.08, w0: 1.6, w1: 1.16 });
  mirrors(k, 0.84, 0.92, 0.7);
  k.trim.push(
    box(2.02, 0.035, 0.36, 0, 0.17, 2.24, TRIM),
    box(1.1, 0.1, 0.1, 0, 0.3, 2.31, TRIM),
    box(1.6, 0.22, 0.12, 0, 0.32, -2.26, PLASTIC),
    box(0.4, 0.1, 0.04, 0, 0.6, -2.345, CREAM),
    box(0.9, 0.02, 0.44, 0, 0.905, -1.92, TRIM),
  );
  for (const x of [-0.3, -0.12, 0.12, 0.3]) k.trim.push(rod(0.045, 0.16, "z", x, 0.34, -2.3, CHROME, 6));
  both(k.trim, (s) => box(0.05, 0.36, 0.26, s * 0.62, 1.06, -2.12, TRIM));
  both(k.trim, (s) => box(0.04, 0.24, 0.5, s * 0.985, 1.22, -2.12, TRIM));
  both(k.trim, (s) => box(0.03, 0.24, 0.5, s * 1.01, 0.58, -0.56, TRIM));
  both(k.trim, (s) => box(0.05, 0.07, 1.6, s * 1.0, 0.2, 0.05, PLASTIC));
  both(k.head, (s) => pane([2.25, 0.5], [1.96, 0.71], 0.1, P, s * 0.85, 0.016));
  k.tail.push(box(1.84, 0.06, 0.12, 0, 0.8, -2.28, P));
  return { ...k, wheels: four(0.85, 1.45, -1.4), wheel: "sport", wheelRadius: r, wheelWidth: 0.36, roof: 1.12, seat: null, length: 2.36, width: 2.1 };
}

function monster(): Plan {
  const k = kit();
  const r = 0.85;
  const zf = 1.75;
  const zr = -1.75;
  k.paint.push(
    loft(
      soften(
        [
          [-2.46, 1.22],
          [-2.52, 1.8, 0.04],
          [-0.5, 1.8, 0],
          [-0.5, 2.04, 0],
          [1.4, 2.04],
          [2.36, 1.96],
          [2.54, 1.78],
          [2.5, 1.22],
        ],
        0.09,
      ),
      0.95,
      P,
    ),
    box(1.9, 0.34, 0.1, 0, 1.95, -2.47, P),
  );
  both(k.paint, (s) => box(0.1, 0.34, 2.0, s * 0.9, 1.95, -1.5, P));
  cabin(k, { y0: 2.02, y1: 2.58, zr0: -0.5, zr1: -0.42, zf1: 0.68, zf0: 1.4, w0: 1.84, w1: 1.58, pillars: [0.24] });
  mirrors(k, 0.92, 2.18, 1.16);
  k.trim.push(
    box(1.7, 0.02, 1.9, 0, 1.815, -1.5, PLASTIC),
    // Ladder frame, axles and differentials.
    box(1.3, 0.16, 4.5, 0, 1.14, 0, TRIM),
    rod(0.09, 2.3, "x", 0, r, zf, STEEL),
    rod(0.09, 2.3, "x", 0, r, zr, STEEL),
    box(0.44, 0.4, 0.44, 0, r, zf, PLASTIC),
    box(0.44, 0.4, 0.44, 0, r, zr, PLASTIC),
    rod(0.05, 3.5, "z", 0, r, 0, STEEL, 6),
    // Bumpers, bull bar, grille.
    box(2.0, 0.22, 0.24, 0, 1.34, 2.56, CHROME),
    box(2.0, 0.2, 0.22, 0, 1.34, -2.54, CHROME),
    rod(0.04, 1.3, "x", 0, 1.98, 2.72, CHROME, 6),
    rod(0.04, 1.3, "x", 0, 1.62, 2.72, CHROME, 6),
    box(1.1, 0.34, 0.1, 0, 1.74, 2.52, TRIM),
    box(1.14, 0.04, 0.1, 0, 1.66, 2.54, CHROME),
    box(1.14, 0.04, 0.1, 0, 1.82, 2.54, CHROME),
    box(0.44, 0.13, 0.04, 0, 1.34, -2.66, CREAM),
    box(1.36, 0.08, 0.1, 0, 2.63, 0.5, TRIM),
  );
  both(k.trim, (s) => rod(0.04, 0.72, "y", s * 0.5, 1.72, 2.72, CHROME, 6));
  both(k.trim, (s) => box(0.08, 0.06, 0.24, s * 0.5, 1.4, 2.66, CHROME));
  both(k.trim, (s) => box(0.12, 0.03, 2.04, s * 0.9, 2.135, -1.5, PLASTIC));
  // Tall exhaust stacks behind the cab.
  both(k.trim, (s) => rod(0.07, 1.0, "y", s * 0.8, 2.36, -0.66, CHROME));
  for (const z of [zf, zr]) {
    const inward = z > 0 ? -1 : 1;
    both(k.trim, (s) => loft(ring(z, r, 0.93, 1.0, 0.5, Math.PI - 0.5, 7), 0.3, PLASTIC, s * 1.22));
    both(k.trim, (s) => tube([s * 0.82, r + 0.06, z + inward * 0.18], [s * 0.6, 1.5, z + inward * 0.32], 0.075, SPRING, 7));
    both(k.trim, (s) => tube([s * 0.9, r, z], [s * 0.5, 1.12, z + inward * 1.1], 0.045, STEEL));
  }
  both(k.trim, (s) => box(0.014, 0.74, 0.02, s * 0.95, 1.62, 1.36, TRIM));
  both(k.trim, (s) => box(0.014, 0.74, 0.02, s * 0.95, 1.62, 0.24, TRIM));
  both(k.trim, (s) => box(0.03, 0.035, 0.16, s * 0.95, 1.9, 0.48, CHROME));
  both(k.trim, (s) => box(0.07, 0.1, 0.14, s * 0.92, 1.88, 2.42, AMBER));
  both(k.head, (s) => box(0.32, 0.24, 0.14, s * 0.72, 1.74, 2.5, P));
  for (const x of [-0.5, -0.17, 0.17, 0.5]) k.head.push(box(0.24, 0.16, 0.08, x, 2.72, 0.54, P));
  both(k.tail, (s) => box(0.14, 0.34, 0.12, s * 0.88, 1.88, -2.49, P));
  return { ...k, wheels: four(1.32, zf, zr), wheel: "offroad", wheelRadius: r, wheelWidth: 0.62, roof: 2.6, seat: null, length: 2.7, width: 3.2 };
}

function scooter(): Plan {
  const k = kit();
  const r = 0.3;
  const zf = 0.86;
  const zr = -0.74;
  k.paint.push(
    // Leg shield, footboard and the rear cowl over the engine.
    loft(
      soften(
        [
          [0.48, 0.34],
          [0.46, 0.98],
          [0.56, 1.1],
          [0.66, 1.0],
          [0.64, 0.34],
        ],
        0.05,
      ),
      (y) => 0.17 + 0.09 * Math.sin((Math.PI * (y - 0.34)) / 0.76),
      P,
    ),
    box(0.54, 0.08, 0.96, 0, 0.38, 0.08, P),
    loft(
      soften(
        [
          [-1.0, 0.5],
          [-1.05, 0.74],
          [-0.88, 0.88],
          [-0.04, 0.88],
          [0.06, 0.62],
          [-0.02, 0.36],
          [-0.5, 0.36],
        ],
        0.07,
        true,
      ),
      (y) => 0.21 - Math.max(0, y - 0.7) * 0.2,
      P,
    ),
  );
  k.trim.push(
    loft(
      soften(
        [
          [-0.94, 0.86],
          [-0.96, 0.95],
          [-0.1, 0.97],
          [-0.02, 0.86],
        ],
        0.04,
        true,
      ),
      0.18,
      "#3a2c2a",
    ),
    box(0.46, 0.014, 0.62, 0, 0.427, 0.1, PLASTIC),
    box(0.26, 0.24, 0.5, 0, 0.3, -0.56, PLASTIC),
    rod(0.055, 0.56, "z", 0.2, 0.3, -0.72, CHROME),
    // Luggage rack.
    box(0.34, 0.025, 0.3, 0, 0.92, -1.12, CHROME),
    box(0.03, 0.1, 0.03, -0.14, 0.87, -1.02, CHROME),
    box(0.03, 0.1, 0.03, 0.14, 0.87, -1.02, CHROME),
    box(0.06, 0.05, 0.04, 0, 0.8, 0.672, AMBER),
  );
  k.head.push(box(0.17, 0.13, 0.08, 0, 0.92, 0.648, P));
  k.tail.push(box(0.2, 0.07, 0.06, 0, 0.74, -1.03, P));
  const steer = {
    paint: [loft(ring(zf, r, 0.32, 0.36, 0.35, Math.PI - 0.5, 6), 0.1, P), box(0.3, 0.1, 0.16, 0, 1.18, 0.39, P)],
    trim: [
      tube([0, 0.6, 0.8], [0, 1.2, 0.38], 0.035, CHROME),
      tube([-0.1, r, zf], [-0.1, 0.62, 0.8], 0.03, CHROME),
      tube([0.1, r, zf], [0.1, 0.62, 0.8], 0.03, CHROME),
      rod(0.024, 0.66, "x", 0, 1.25, 0.35, CHROME, 6),
      rod(0.034, 0.14, "x", -0.33, 1.25, 0.35, TRIM, 6),
      rod(0.034, 0.14, "x", 0.33, 1.25, 0.35, TRIM, 6),
      tube([-0.24, 1.25, 0.35], [-0.32, 1.44, 0.37], 0.012, CHROME, 5),
      tube([0.24, 1.25, 0.35], [0.32, 1.44, 0.37], 0.012, CHROME, 5),
      box(0.13, 0.09, 0.03, -0.32, 1.46, 0.37, STEEL),
      box(0.13, 0.09, 0.03, 0.32, 1.46, 0.37, STEEL),
    ],
    z: 0.66,
  };
  return {
    ...k,
    wheels: [
      { x: 0, z: zf, front: true },
      { x: 0, z: zr, front: false },
    ],
    wheel: "bike",
    wheelRadius: r,
    wheelWidth: 0.15,
    roof: 0,
    seat: { y: 0.96, z: -0.3 },
    length: 1.2,
    width: 0.8,
    steer,
  };
}

function bike(): Plan {
  const k = kit();
  const r = 0.36;
  const zf = 0.98;
  const zr = -0.84;
  k.paint.push(
    // Tank, tail cowl and a small nose fairing.
    loft(
      soften(
        [
          [-0.2, 0.84],
          [-0.22, 0.98],
          [0.08, 1.12],
          [0.48, 1.08],
          [0.58, 0.92],
          [0.48, 0.8],
        ],
        0.06,
        true,
      ),
      (y, z) => 0.1 + 0.08 * Math.max(0, Math.min(1, (z + 0.15) / 0.4)) - Math.max(0, y - 1.0) * 0.4,
      P,
    ),
    loft(
      soften(
        [
          [-1.08, 0.98],
          [-1.1, 1.06],
          [-0.8, 1.07],
          [-0.72, 0.9],
          [-0.86, 0.86],
        ],
        0.03,
        true,
      ),
      (y, z) => 0.13 - Math.max(0, -0.86 - z) * 0.2,
      P,
    ),
    loft(
      soften(
        [
          [0.6, 0.94],
          [0.6, 1.14],
          [0.76, 1.14],
          [0.86, 1.02],
          [0.76, 0.9],
        ],
        0.04,
        true,
      ),
      0.14,
      P,
    ),
  );
  k.trim.push(
    loft(
      soften(
        [
          [-0.8, 0.9],
          [-0.82, 0.99],
          [-0.24, 0.98],
          [-0.16, 0.86],
        ],
        0.04,
        true,
      ),
      0.15,
      "#2a2630",
    ),
    pane([0.78, 1.14], [0.64, 1.3], 0.11, GLASS),
    // Engine, exposed frame, swingarm, exhaust.
    box(0.3, 0.3, 0.44, 0, 0.5, 0.08, PLASTIC),
    box(0.34, 0.03, 0.34, 0, 0.6, 0.08, STEEL),
    box(0.34, 0.03, 0.34, 0, 0.67, 0.08, STEEL),
    box(0.26, 0.12, 0.3, 0, 0.74, 0.1, CHROME),
    rod(0.11, 0.36, "x", 0, 0.42, -0.14, STEEL),
    rod(0.03, 0.66, "x", 0, 0.47, -0.1, STEEL, 6),
    tube([0.16, 0.42, 0.26], [0.19, 0.4, -0.5], 0.045, CHROME),
    tube([0.19, 0.4, -0.5], [0.2, 0.54, -1.0], 0.075, CHROME, 8),
    tube([0, 0.78, -0.3], [0, 0.48, -0.52], 0.05, SPRING, 7),
    loft(ring(zr, r, 0.39, 0.42, 1.2, 2.5, 5), 0.1, TRIM),
  );
  both(k.trim, (s) => tube([s * 0.1, 1.02, 0.58], [s * 0.13, 0.86, -0.3], 0.03, TRIM));
  both(k.trim, (s) => tube([s * 0.1, 1.02, 0.58], [s * 0.13, 0.4, 0.3], 0.03, TRIM));
  both(k.trim, (s) => tube([s * 0.13, 0.86, -0.3], [s * 0.1, 0.96, -0.96], 0.025, TRIM));
  both(k.trim, (s) => tube([s * 0.13, 0.46, -0.12], [s * 0.12, r, zr], 0.035, STEEL));
  both(k.trim, (s) => box(0.04, 0.05, 0.05, s * 0.12, 1.0, -1.06, AMBER));
  k.head.push(box(0.17, 0.12, 0.06, 0, 1.02, 0.84, P));
  k.tail.push(box(0.16, 0.05, 0.05, 0, 1.03, -1.09, P));
  const steer = {
    paint: [loft(ring(zf, r, 0.385, 0.42, 0.6, 2.2, 5), 0.09, P)],
    trim: [
      tube([-0.12, r, zf], [-0.12, 1.1, 0.62], 0.032, CHROME),
      tube([0.12, r, zf], [0.12, 1.1, 0.62], 0.032, CHROME),
      box(0.32, 0.05, 0.12, 0, 1.08, 0.63, PLASTIC),
      box(0.32, 0.05, 0.12, 0, 0.86, 0.73, PLASTIC),
      rod(0.022, 0.7, "x", 0, 1.23, 0.38, TRIM, 6),
      tube([-0.12, 1.09, 0.62], [-0.12, 1.23, 0.38], 0.022, TRIM, 5),
      tube([0.12, 1.09, 0.62], [0.12, 1.23, 0.38], 0.022, TRIM, 5),
      rod(0.034, 0.14, "x", -0.35, 1.23, 0.38, PLASTIC, 6),
      rod(0.034, 0.14, "x", 0.35, 1.23, 0.38, PLASTIC, 6),
      tube([-0.26, 1.23, 0.38], [-0.34, 1.4, 0.4], 0.012, TRIM, 5),
      tube([0.26, 1.23, 0.38], [0.34, 1.4, 0.4], 0.012, TRIM, 5),
      box(0.12, 0.08, 0.03, -0.34, 1.42, 0.4, STEEL),
      box(0.12, 0.08, 0.03, 0.34, 1.42, 0.4, STEEL),
    ],
    z: 0.72,
  };
  return {
    ...k,
    wheels: [
      { x: 0, z: zf, front: true },
      { x: 0, z: zr, front: false },
    ],
    wheel: "bike",
    wheelRadius: r,
    wheelWidth: 0.17,
    roof: 0,
    seat: { y: 0.98, z: -0.4 },
    length: 1.3,
    width: 0.8,
    steer,
  };
}

function plan(id: CarId): Plan {
  switch (id) {
    case "pickup":
      return pickup();
    case "sports":
      return sports();
    case "van":
      return van();
    case "scooter":
      return scooter();
    case "bike":
      return bike();
    case "muscle":
      return muscle();
    case "monster":
      return monster();
    case "super":
      return supercar();
    default:
      return hatch();
  }
}

/** One wheel, axle along x: a tyre with rounded shoulders around a spoked rim, so the spin shows. */
function wheelGeometry(style: WheelStyle, r: number, w: number): BufferGeometry {
  const rim = r * (style === "offroad" ? 0.5 : style === "sport" ? 0.72 : style === "bike" ? 0.76 : 0.64);
  const flat = style === "bike" ? 0.14 : 0.3;
  const tyre = new LatheGeometry(
    [new Vector2(rim, w / 2), new Vector2(r * 0.92, w / 2), new Vector2(r, w * flat), new Vector2(r, -w * flat), new Vector2(r * 0.92, -w / 2), new Vector2(rim, -w / 2)],
    14,
  );
  const parts = [tinted(tyre.rotateZ(Math.PI / 2), "#15151c")];
  const spoke = (count: number, width: number, thick: number, hex: string) => {
    for (let i = 0; i < count; i += 1) parts.push(box(width, rim * 1.96, thick, 0, 0, 0, hex).rotateX((i * Math.PI) / count));
  };
  if (style === "bike") {
    parts.push(tinted(new CylinderGeometry(rim, rim, w * 0.5, 12, 1, true).rotateZ(Math.PI / 2), "#2a2c35"));
    spoke(3, w * 0.34, rim * 0.16, "#c9ccd4");
    parts.push(rod(rim * 0.3, w + 0.05, "x", 0, 0, 0, "#8d919d", 8), rod(rim * 0.5, 0.016, "x", w / 2 + 0.012, 0, 0, STEEL, 10));
  } else {
    parts.push(tinted(new CylinderGeometry(rim, rim, w * 0.78, 12).rotateZ(Math.PI / 2), "#2a2c35"));
    if (style === "sport") spoke(5, w * 0.86, rim * 0.14, "#d5d8df");
    else if (style === "offroad") spoke(2, w * 0.86, rim * 0.5, "#c9ccd4");
    else spoke(3, w * 0.86, rim * 0.26, "#c9ccd4");
    parts.push(rod(rim * 0.3, w * 0.94, "x", 0, 0, 0, "#8d919d", 8));
  }
  if (style === "offroad") {
    for (let i = 0; i < 10; i += 1) parts.push(box(w * 0.98, r * 0.1, r * 0.22, 0, r * 0.99, 0, "#0e0e13").rotateX((i * Math.PI) / 5));
  }
  return merge(parts);
}

/** A soft trapezoid of light on the road ahead: additive, fading to nothing at its far edge and sides. */
function beamGeometry(near: number, far: number, length: number) {
  const rows = [
    { z: 0, half: near, glow: 0.55 },
    { z: length * 0.3, half: near + (far - near) * 0.45, glow: 1 },
    { z: length, half: far, glow: 0 },
  ];
  const columns = [-1, -0.5, 0.5, 1];
  const positions: number[] = [];
  const colors: number[] = [];
  for (const row of rows) {
    for (const column of columns) {
      positions.push(column * row.half, 0, row.z);
      const glow = Math.abs(column) === 1 ? 0 : row.glow;
      colors.push(glow, glow, glow);
    }
  }
  const index: number[] = [];
  for (let row = 0; row < rows.length - 1; row += 1) {
    for (let column = 0; column < columns.length - 1; column += 1) {
      const a = row * columns.length + column;
      const b = a + columns.length;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  return geometry;
}

let blob: CanvasTexture | null = null;
let blobUsers = 0;

/** A soft dark ellipse: the cheap shadow under the car and the player. */
export function blobShadow(width: number, length: number) {
  if (!blob) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const gradient = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
      gradient.addColorStop(0, "rgba(0,0,0,0.5)");
      gradient.addColorStop(0.6, "rgba(0,0,0,0.3)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 64, 64);
    }
    blob = new CanvasTexture(canvas);
  }
  blobUsers += 1;
  const mesh = new Mesh(new PlaneGeometry(width, length), new MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.05;
  mesh.renderOrder = 1;
  const dispose = () => {
    mesh.geometry.dispose();
    (mesh.material as MeshBasicMaterial).dispose();
    blobUsers -= 1;
    if (blobUsers <= 0 && blob) {
      blob.dispose();
      blob = null;
      blobUsers = 0;
    }
  };
  return { mesh, dispose };
}

const HEAD_OFF = "#e9e3cf";
const HEAD_ON = "#fff6cf";
const TAIL_OFF = "#7a1418";
const TAIL_ON = "#c8262b";
const TAIL_BRAKE = "#ff3b30";

/** Builds one of the player vehicles, nose toward +z, wheels on y = 0. `night` starts with the lights on. */
export function createVehicle(id: CarId, paint: string, night: boolean): Vehicle {
  const p = plan(id);
  const group = new Group();
  const body = new Group();
  const paintMaterial = new MeshPhongMaterial({ color: paint, vertexColors: true, specular: "#30303a", shininess: 46 });
  const trimMaterial = new MeshLambertMaterial({ vertexColors: true });
  const headMaterial = new MeshBasicMaterial({ color: HEAD_OFF });
  const tailMaterial = new MeshBasicMaterial({ color: TAIL_OFF });
  const meshes = [new Mesh(merge(p.paint), paintMaterial), new Mesh(merge(p.trim), trimMaterial), new Mesh(merge(p.head), headMaterial), new Mesh(merge(p.tail), tailMaterial)];
  body.add(...meshes);

  let fork: Group | null = null;
  if (p.steer) {
    fork = new Group();
    fork.position.z = p.steer.z;
    const forkMeshes = [new Mesh(merge(p.steer.paint).translate(0, 0, -p.steer.z), paintMaterial), new Mesh(merge(p.steer.trim).translate(0, 0, -p.steer.z), trimMaterial)];
    fork.add(...forkMeshes);
    meshes.push(...forkMeshes);
    body.add(fork);
  }

  const tyre = wheelGeometry(p.wheel, p.wheelRadius, p.wheelWidth);
  const wheelSpecs = p.wheels;
  const wheels: Wheel[] = wheelSpecs.map((spec) => {
    const pivot = new Group();
    pivot.position.set(spec.x, p.wheelRadius, spec.z);
    // Lean first, then steer, so a two-wheeler's front wheel turns inside the leaning fork.
    pivot.rotation.order = "ZYX";
    const mesh = new Mesh(tyre, trimMaterial);
    pivot.add(mesh);
    group.add(pivot);
    return { pivot, mesh, front: spec.front, radius: p.wheelRadius };
  });

  const shadow = blobShadow(p.width + 1.3, p.length * 2 + 1.6);
  group.add(body, shadow.mesh);

  const beamMaterial = new MeshBasicMaterial({ color: "#ffe2a0", vertexColors: true, transparent: true, opacity: 0.4, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const beam = new Mesh(beamGeometry(p.width * 0.42, p.width * 0.5 + 1.9, 11), beamMaterial);
  beam.position.set(0, 0.07, p.length - 0.1);
  beam.renderOrder = 2;
  group.add(beam);

  let spin = 0;
  let lights = false;
  let braking = false;
  const paintTail = () => tailMaterial.color.set(braking ? TAIL_BRAKE : lights ? TAIL_ON : TAIL_OFF);
  const setLights = (on: boolean) => {
    lights = on;
    headMaterial.color.set(on ? HEAD_ON : HEAD_OFF);
    beam.visible = on;
    paintTail();
  };
  setLights(night);

  return {
    id,
    group,
    body,
    wheels,
    roof: p.roof,
    seat: p.seat,
    length: p.length,
    setPaint(hex) {
      paintMaterial.color.set(hex);
    },
    setBraking(on) {
      braking = on;
      paintTail();
    },
    setLights,
    animate(distance, steer, roll, pitch) {
      spin += distance / p.wheelRadius;
      const turn = -steer * 0.5;
      body.rotation.z = roll;
      body.rotation.x = pitch;
      if (fork) fork.rotation.y = turn;
      const sin = Math.sin(roll);
      const cos = Math.cos(roll);
      for (let i = 0; i < wheels.length; i += 1) {
        const wheel = wheels[i];
        wheel.mesh.rotation.x = spin;
        if (wheel.front) wheel.pivot.rotation.y = turn;
        if (!p.steer) continue;
        // Two-wheelers lean as one piece, and the front wheel swings with the fork.
        const reach = wheel.front ? wheelSpecs[i].z - p.steer.z : 0;
        const x = wheel.front ? Math.sin(turn) * reach : 0;
        const z = wheel.front ? p.steer.z + Math.cos(turn) * reach : wheelSpecs[i].z;
        wheel.pivot.position.set(x * cos - p.wheelRadius * sin, x * sin + p.wheelRadius * cos, z);
        wheel.pivot.rotation.z = roll;
      }
    },
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      tyre.dispose();
      for (const material of [paintMaterial, trimMaterial, headMaterial, tailMaterial, beamMaterial]) material.dispose();
      shadow.dispose();
      beam.geometry.dispose();
    },
  };
}
