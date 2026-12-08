import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  ShapeUtils,
  TorusGeometry,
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
  /** Where a rider sits on an open vehicle; null for closed cars. `x` is the offset from the centre line (0 when absent). */
  seat: { y: number; z: number; x?: number } | null;
  /** Two-wheelers lean into a corner; cars roll gently out of it. */
  leans: boolean;
  /** Half length, for the blob shadow and the camera. */
  length: number;
  setPaint(hex: string): void;
  /** Brake lights, and the air brake on cars that have one. */
  setBraking(on: boolean): void;
  /** Flames from the tailpipes while the boost burns. */
  setBoosting(on: boolean): void;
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

/** A profile point and how far its edge is rounded off toward the flanks. */
type Rim = readonly [z: number, y: number, bevel: number];

const at = (value: Half, y: number, z: number) => (typeof value === "number" ? value : value(y, z));

/** Cosine and sine of the three steps of a quarter-round fillet. */
const ARC = [0, 1, 2].map((step) => [Math.cos((step * Math.PI) / 4), Math.sin((step * Math.PI) / 4)] as const);

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/** A smooth line through every point (Catmull-Rom), for bodywork that flows. */
function spline(points: readonly Pt[], steps = 3): Pt[] {
  const out: Pt[] = [];
  const last = points.length - 1;
  const mix = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < last; i += 1) {
    const a = points[Math.max(0, i - 1)];
    const b = points[i];
    const c = points[i + 1];
    const d = points[Math.min(last, i + 2)];
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      out.push([mix(a[0], b[0], c[0], d[0], t), mix(a[1], b[1], c[1], d[1], t)]);
    }
  }
  out.push([points[last][0], points[last][1]]);
  return out;
}

/** Gives every point of a profile the same kind of rounded edge. */
function rimmed(points: readonly Pt[], bevel: Half): Rim[] {
  return points.map((p) => [p[0], p[1], Math.max(0, at(bevel, p[1], p[0]))]);
}

/**
 * Closes a top line (rear sill, over the roof, to the front sill) along the floor, cutting a round
 * wheel arch out of it at each wheel. The top line carries a rounded shoulder; the floor and the
 * arches stay crisp.
 */
function body(top: readonly Pt[], arches: Arch[], bevel: Half, radius = 0.1): Rim[] {
  const line = soften(top, radius);
  const floor = top[0][1];
  const out: Rim[] = line.map((p, i) => [p[0], p[1], i === 0 || i === line.length - 1 ? 0 : Math.max(0, at(bevel, p[1], p[0]))]);
  for (const arch of [...arches].sort((a, b) => b.z - a.z)) {
    const start = Math.asin(Math.max(-1, Math.min(1, (floor - arch.y) / arch.r)));
    for (let i = 0; i <= 10; i += 1) {
      const t = start + ((Math.PI - 2 * start) * i) / 10;
      out.push([arch.z + Math.cos(t) * arch.r, arch.y + Math.sin(t) * arch.r, 0]);
    }
  }
  return out;
}

/**
 * `loft` with bodywork manners: the edge between the skin and each flank is rounded off by the
 * point's bevel, the skin is smooth shaded wherever the profile bends gently, and the flanks are
 * smooth too, so a body that tucks in or tapers does not show its triangles. `x` moves the centre
 * line (mirrored by `side`), so a wing can sweep in toward the nose.
 */
function shell(rim: readonly Rim[], half: Half, hex: string, x: Half = 0, side = 1): BufferGeometry {
  let area = 0;
  for (let i = 0; i < rim.length; i += 1) {
    const a = rim[i];
    const b = rim[(i + 1) % rim.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const pts = area < 0 ? [...rim].reverse() : rim;
  const n = pts.length;
  // Outward normal of each edge i → i + 1, in the side plane.
  const ez: number[] = [];
  const ey: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    ez.push((b[1] - a[1]) / length);
    ey.push(-(b[0] - a[0]) / length);
  }
  const vz: number[] = [];
  const vy: number[] = [];
  const smooth: boolean[] = [];
  const w: number[] = [];
  const cx: number[] = [];
  const bevel: number[] = [];
  const reach: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const p = (i + n - 1) % n;
    let sz = ez[p] + ez[i];
    let sy = ey[p] + ey[i];
    const length = Math.hypot(sz, sy);
    if (length < 1e-6) {
      sz = ez[i];
      sy = ey[i];
    } else {
      sz /= length;
      sy /= length;
    }
    vz.push(sz);
    vy.push(sy);
    smooth.push(ez[p] * ez[i] + ey[p] * ey[i] > 0.8);
    w.push(at(half, pts[i][1], pts[i][0]));
    cx.push(side * at(x, pts[i][1], pts[i][0]));
    bevel.push(Math.min(pts[i][2], w[i] * 0.95));
    // A corner is mitred so the rounded edge keeps its width around it.
    reach.push(bevel[i] / Math.max(0.5, sz * ez[i] + sy * ey[i]));
  }
  const positions: number[] = [];
  const normals: number[] = [];
  // Six columns across the car: a fillet down each flank, and the flat of the skin between them.
  const put = (i: number, column: number, edge: number) => {
    const s = column < 3 ? -1 : 1;
    const arc = ARC[column < 3 ? 2 - column : column - 3];
    const drop = reach[i] * (1 - arc[0]);
    positions.push(cx[i] + s * (w[i] - bevel[i] + bevel[i] * arc[1]), pts[i][1] - vy[i] * drop, pts[i][0] - vz[i] * drop);
    const nz = smooth[i] ? vz[i] : ez[edge];
    const ny = smooth[i] ? vy[i] : ey[edge];
    normals.push(s * arc[1], ny * arc[0], nz * arc[0]);
  };
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    for (let column = 0; column < 5; column += 1) {
      if (column !== 2 && bevel[i] === 0 && bevel[j] === 0) continue;
      put(i, column, i);
      put(i, column + 1, i);
      put(j, column + 1, i);
      put(i, column, i);
      put(j, column + 1, i);
      put(j, column, i);
    }
  }
  // The flanks: the profile pulled in by the bevel, shaded with normals averaged at each point.
  const qz = pts.map((p, i) => p[0] - vz[i] * reach[i]);
  const qy = pts.map((p, i) => p[1] - vy[i] * reach[i]);
  const faces = ShapeUtils.triangulateShape(
    pts.map((_, i) => new Vector2(qz[i], qy[i])),
    [],
  );
  for (const s of [-1, 1]) {
    const sum = new Float32Array(n * 3);
    const order: number[] = [];
    for (const face of faces) {
      const a = face[0];
      let b = face[1];
      let c = face[2];
      const cross = (qz[b] - qz[a]) * (qy[c] - qy[a]) - (qy[b] - qy[a]) * (qz[c] - qz[a]);
      if (cross < 0 !== s > 0) [b, c] = [c, b];
      const ux = cx[b] + s * w[b] - cx[a] - s * w[a];
      const uy = qy[b] - qy[a];
      const uz = qz[b] - qz[a];
      const tx = cx[c] + s * w[c] - cx[a] - s * w[a];
      const ty = qy[c] - qy[a];
      const tz = qz[c] - qz[a];
      const nx = uy * tz - uz * ty;
      const ny = uz * tx - ux * tz;
      const nz = ux * ty - uy * tx;
      for (const i of [a, b, c]) {
        sum[i * 3] += nx;
        sum[i * 3 + 1] += ny;
        sum[i * 3 + 2] += nz;
      }
      order.push(a, b, c);
    }
    for (const i of order) {
      positions.push(cx[i] + s * w[i], qy[i], qz[i]);
      const length = Math.hypot(sum[i * 3], sum[i * 3 + 1], sum[i * 3 + 2]) || 1;
      normals.push(sum[i * 3] / length, sum[i * 3 + 1] / length, sum[i * 3 + 2] / length);
    }
  }
  const geometry = new BufferGeometry();
  const count = positions.length / 3;
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setIndex(Array.from({ length: count }, (_, i) => i));
  return tinted(geometry, hex);
}

type Kit = { paint: BufferGeometry[]; trim: BufferGeometry[]; glass: BufferGeometry[]; head: BufferGeometry[]; tail: BufferGeometry[] };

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
  k.glass.push(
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

type WheelStyle = "road" | "offroad" | "bike" | "alloy";

/** An alloy wheel: spokes (in pairs when `twin`), their colour, and the colour of the brake caliper behind them. */
type Rims = { spokes: number; twin?: boolean; hex: string; caliper: string };

/** A tailpipe mouth, where the boost flame starts: x, y, z and the pipe's radius. */
type Pipe = readonly [x: number, y: number, z: number, radius: number];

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
  /** Required by the "alloy" wheel style. */
  rims?: Rims;
  pipes: Pipe[];
  /** The cabin is modelled, so the glass is see-through. */
  clear?: boolean;
  /** A rear wing that tips up as an air brake, hinged at (y, z). */
  wing?: { paint: BufferGeometry[]; trim: BufferGeometry[]; y: number; z: number };
};

const four = (x: number, zf: number, zr: number) => [
  { x: -x, z: zf, front: true },
  { x, z: zf, front: true },
  { x: -x, z: zr, front: false },
  { x, z: zr, front: false },
];

const kit = (): Kit => ({ paint: [], trim: [], glass: [], head: [], tail: [] });

function hatch(): Plan {
  const k = kit();
  const r = 0.4;
  const arches = [
    { z: 1.34, y: r, r: 0.5 },
    { z: -1.3, y: r, r: 0.5 },
  ];
  k.paint.push(
    shell(
      body(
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
        0.05,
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
  return { ...k, wheels: four(0.82, 1.34, -1.3), wheel: "road", wheelRadius: r, wheelWidth: 0.28, roof: 1.62, seat: null, length: 2.15, width: 1.95, pipes: [[-0.55, 0.3, -2.18, 0.05]] };
}

function pickup(): Plan {
  const k = kit();
  const r = 0.5;
  const arches = [
    { z: 1.68, y: r, r: 0.62 },
    { z: -1.58, y: r, r: 0.62 },
  ];
  k.paint.push(
    shell(
      body(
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
        (y, z) => (z > 1.5 ? 0.05 : 0),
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
  return { ...k, wheels: four(0.86, 1.68, -1.58), wheel: "road", wheelRadius: r, wheelWidth: 0.34, roof: 2.02, seat: null, length: 2.6, width: 2.1, pipes: [[0.6, 0.48, -2.65, 0.06]] };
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
    shell(body(top, arches, 0.04), (y, z) => 0.99 - Math.max(0, z - 1.5) * 0.12, P),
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
  return { ...k, wheels: four(0.83, 1.42, -1.38), wheel: "alloy", rims: { spokes: 5, hex: "#d5d8df", caliper: "#d8201c" }, wheelRadius: r, wheelWidth: 0.32, roof: 1.26, seat: null, length: 2.3, width: 2.05, pipes: [[-0.34, 0.3, -2.37, 0.06], [0.34, 0.3, -2.37, 0.06]] };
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
    shell(
      body(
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
        0.07,
      ),
      side,
      P,
    ),
  );
  const glass = (y: number) => side(y) + 0.012;
  k.trim.push(box(1.7, 0.8, 4.8, 0, 0.84, 0, TRIM));
  k.glass.push(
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
  );
  k.trim.push(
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
  return { ...k, wheels: four(0.89, 1.62, -1.5), wheel: "road", wheelRadius: r, wheelWidth: 0.3, roof: 2.4, seat: null, length: 2.6, width: 2.1, pipes: [[-0.6, 0.38, -2.56, 0.05]] };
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
    shell(body(top, arches, 0.06), 1.0, P),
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
  return { ...k, wheels: four(0.83, 1.52, -1.4), wheel: "alloy", rims: { spokes: 5, hex: "#c9ccd4", caliper: "#262633" }, wheelRadius: r, wheelWidth: 0.36, roof: 1.44, seat: null, length: 2.45, width: 2.05, pipes: [[-0.6, 0.32, -2.52, 0.065], [0.6, 0.32, -2.52, 0.065]] };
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
  const pod = body(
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
    0.04,
    0.1,
  );
  both(k.paint, (s) => shell(pod, 0.17, P, 0.85, s));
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
  return { ...k, wheels: four(0.85, 1.45, -1.4), wheel: "alloy", rims: { spokes: 7, hex: "#d5d8df", caliper: "#ffd23f" }, wheelRadius: r, wheelWidth: 0.36, roof: 1.12, seat: null, length: 2.36, width: 2.1, pipes: [[-0.3, 0.34, -2.38, 0.045], [-0.12, 0.34, -2.38, 0.045], [0.12, 0.34, -2.38, 0.045], [0.3, 0.34, -2.38, 0.045]] };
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
  return { ...k, wheels: four(1.32, zf, zr), wheel: "offroad", wheelRadius: r, wheelWidth: 0.62, roof: 2.6, seat: null, length: 2.7, width: 3.2, pipes: [] };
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
    pipes: [[0.2, 0.3, -1.0, 0.05]],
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
  k.glass.push(pane([0.78, 1.14], [0.64, 1.3], 0.11, GLASS));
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
    pipes: [[0.2, 0.55, -1.04, 0.07]],
  };
}

const CARBON = "#22232b";
const WELL = "#101016";
const TAN = "#9a6a44";

/**
 * A glass canopy with rounded shoulders under a painted roof skin, for cars whose cabin is modelled.
 * `sail` paints the rear quarters as buttresses, reaching that far forward of the rear of the roof.
 */
function canopy(k: Kit, c: Cabin, bevel: number, sail = 0) {
  const span = c.y1 - c.y0;
  const half = (y: number) => (c.w0 + (c.w1 - c.w0) * clamp01((y - c.y0) / span)) / 2;
  const outline = soften(
    [
      [c.zr0, c.y0],
      [c.zr1, c.y1],
      [(c.zr1 + c.zf1) / 2, c.y1 + 0.025],
      [c.zf1, c.y1],
      [c.zf0, c.y0],
    ],
    0.1,
  );
  const round = (y: number) => Math.min(bevel, (y - c.y0) * 0.8);
  k.glass.push(shell(rimmed(outline, round), half, GLASS));
  const top = outline.filter((p) => p[1] > c.y1 - 0.03);
  const skin: Rim[] = [...top.map((p): Rim => [p[0], p[1] + 0.012, Math.min(bevel, 0.05)]), ...[...top].reverse().map((p): Rim => [p[0], p[1] - 0.05, 0])];
  k.paint.push(shell(skin, (y) => half(y) + 0.01, P));
  // Windscreen pillars, lying on the rounded corner of the glass.
  both(k.paint, (s) => tube([s * (half(c.y0) - 0.035), c.y0 + 0.02, c.zf0 - 0.05], [s * (half(c.y1) - bevel * 0.45), c.y1 - 0.025, c.zf1 + 0.03], 0.032, P));
  if (sail > 0) {
    const quarter = rimmed(
      [
        [c.zr0 - 0.03, c.y0],
        [c.zr1 - 0.06, c.y1 + 0.012],
        [c.zr1 + sail, c.y1 + 0.012],
        [c.zr1 + sail * 0.5, c.y0],
      ],
      0.04,
    );
    both(k.paint, (s) => shell(quarter, 0.12, P, (y) => half(y) - 0.106, s));
  }
}

/** What shows through the glass: a dark floor, two seats, the dashboard and the wheel, driver on the left. */
function cockpit(k: Kit, o: { y: number; seat: number; dash: number; width: number; x: number; tall: number; leather: string }) {
  const { y, x } = o;
  k.trim.push(
    box(o.width, 0.02, o.dash - o.seat + 0.7, 0, y + 0.01, (o.dash + o.seat) / 2 - 0.1, WELL),
    box(o.width, o.tall * 0.3, 0.26, 0, y + o.tall * 0.15, o.dash, PLASTIC),
    box(0.26, 0.05, 0.14, x, y + o.tall * 0.3 + 0.025, o.dash - 0.05, TRIM),
    box(0.14, o.tall * 0.22, o.dash - o.seat, 0, y + o.tall * 0.11, (o.dash + o.seat) / 2, PLASTIC),
    tinted(new TorusGeometry(0.14, 0.018, 5, 12).rotateX(-0.42).translate(x, y + o.tall * 0.36, o.dash - 0.2), TRIM),
    tube([x, y + o.tall * 0.36, o.dash - 0.2], [x, y + o.tall * 0.2, o.dash], 0.02, TRIM, 5),
  );
  both(k.trim, (s) => box(0.4, 0.07, 0.4, s * x, y + 0.045, o.seat + 0.06, o.leather));
  both(k.trim, (s) => box(0.4, o.tall * 0.62, 0.1, s * x, y + o.tall * 0.31, o.seat - 0.17, o.leather));
  both(k.trim, (s) => box(0.2, o.tall * 0.24, 0.08, s * x, y + o.tall * 0.74, o.seat - 0.18, o.leather));
}

/** A lamp unit lying on the slope a → b of a wing: a dark housing with a slimmer lens in it. */
function lamp(k: Kit, a: Pt, b: Pt, half: number, x: number) {
  both(k.trim, (s) => pane(a, b, half, TRIM, s * x, 0.022));
  const dz = (b[0] - a[0]) * 0.12;
  const dy = (b[1] - a[1]) * 0.12;
  both(k.head, (s) => pane([a[0] + dz, a[1] + dy], [b[0] - dz, b[1] - dy], half * 0.6, P, s * x, 0.032));
}

/** A dark panel behind each wheel, so the arch of a separate wing does not show the body behind it. */
function liners(k: Kit, x: number, arches: Arch[], floor: number) {
  for (const arch of arches) both(k.trim, (s) => box(0.03, arch.y + arch.r - floor, arch.r * 2, s * x, (arch.y + arch.r + floor) / 2, arch.z, WELL));
}

/** Chrome tips with a dark throat, one per pipe. */
function tailpipes(k: Kit, pipes: Pipe[], sides = 10) {
  for (const pipe of pipes) {
    k.trim.push(rod(pipe[3], 0.14, "z", pipe[0], pipe[1], pipe[2] + 0.06, CHROME, sides), rod(pipe[3] * 0.76, 0.012, "z", pipe[0], pipe[1], pipe[2] - 0.006, "#0c0c10", sides));
  }
}

/** A carbon valance under the tail with a row of vertical fins. */
function diffuser(k: Kit, z: number, y: number, width: number, fins: number) {
  k.trim.push(box(width, 0.2, 0.16, 0, y, z, CARBON));
  for (let i = 0; i < fins; i += 1) k.trim.push(box(0.024, 0.2, 0.3, (i / (fins - 1) - 0.5) * (width - 0.24), y - 0.012, z - 0.03, PLASTIC));
}

/** A mid-engined berlinetta: low nose, a fender peak over each wheel, round tail lamps. */
function berlinetta(): Plan {
  const k = kit();
  const r = 0.36;
  const zf = 1.4;
  const zr = -1.34;
  const arches = [
    { z: zf, y: r, r: 0.41 },
    { z: zr, y: r, r: 0.42 },
  ];
  k.paint.push(
    // The centre section, with a well for the cabin.
    shell(
      rimmed(
        soften(
          [
            [-2.2, 0.16],
            [-2.3, 0.5],
            [-2.26, 0.86],
            [-1.3, 0.9],
            [-0.72, 0.9, 0],
            [-0.72, 0.7, 0],
            [1.06, 0.7, 0],
            [1.06, 0.78, 0],
            [1.7, 0.66],
            [2.2, 0.46],
            [2.34, 0.34],
            [2.3, 0.16],
          ],
          0.08,
        ),
        0.03,
      ),
      (y, z) => 0.63 - Math.max(0, z - 1.9) * 0.3,
      P,
    ),
  );
  const fender = body(
    spline([
      [-2.18, 0.16],
      [-2.28, 0.5],
      [-2.2, 0.9],
      [-1.34, 0.98],
      [-0.45, 0.85],
      [0.5, 0.81],
      [1.4, 0.93],
      [2.0, 0.68],
      [2.28, 0.42],
      [2.32, 0.32],
      [2.26, 0.16],
    ]),
    arches,
    (y) => Math.min(0.1, (y - 0.45) * 0.35),
    0,
  );
  const sweep = (y: number, z: number) => 0.815 - Math.max(0, z - 1.5) ** 2 * 0.19 - Math.max(0, -1.6 - z) ** 2 * 0.12;
  both(k.paint, (s) => shell(fender, 0.215, P, sweep, s));
  liners(k, 0.645, arches, 0.16);
  canopy(k, { y0: 0.72, y1: 1.17, zr0: -1.6, zr1: -0.5, zf1: 0.15, zf0: 1.12, w0: 1.86, w1: 1.14 }, 0.11, 0.24);
  cockpit(k, { y: 0.7, seat: -0.1, dash: 0.78, width: 1.2, x: 0.33, tall: 0.44, leather: TAN });
  mirrors(k, 0.77, 0.93, 0.62);
  const pipes: Pipe[] = [
    [-0.15, 0.36, -2.36, 0.06],
    [0.15, 0.36, -2.36, 0.06],
  ];
  tailpipes(k, pipes);
  diffuser(k, -2.24, 0.27, 1.24, 5);
  k.trim.push(
    // Bulkhead and the engine under the rear glass.
    box(1.2, 0.36, 0.06, 0, 0.88, -0.69, WELL),
    box(0.8, 0.05, 0.34, 0, 0.915, -0.92, PLASTIC),
    rod(0.05, 0.3, "z", -0.16, 0.95, -0.92, "#b3261e"),
    rod(0.05, 0.3, "z", 0.16, 0.95, -0.92, "#b3261e"),
    // Splitter, the mouth in the nose, the mesh between the tail lamps and the plate.
    box(1.5, 0.03, 0.34, 0, 0.165, 2.2, CARBON),
    box(0.86, 0.11, 0.06, 0, 0.27, 2.305, TRIM),
    box(0.6, 0.15, 0.04, 0, 0.7, -2.275, TRIM),
    box(0.4, 0.1, 0.03, 0, 0.53, -2.305, CREAM),
  );
  both(k.trim, (s) => box(0.3, 0.1, 0.06, s * 0.72, 0.26, 2.285, TRIM));
  // The scoop that feeds the engine: tall ahead of the rear wheel, fading into the door.
  both(k.trim, (s) =>
    loft(
      [
        [-0.84, 0.42],
        [-0.84, 0.74],
        [-0.6, 0.7],
        [0.0, 0.56],
        [-0.5, 0.44],
      ],
      0.012,
      TRIM,
      s * 1.03,
    ),
  );
  both(k.trim, (s) => box(0.05, 0.07, 1.75, s * 1.02, 0.2, 0.03, PLASTIC));
  both(k.trim, (s) => box(0.014, 0.46, 0.02, s * 1.032, 0.5, 0.78, TRIM));
  both(k.trim, (s) => box(0.014, 0.2, 0.02, s * 1.032, 0.36, -0.2, TRIM));
  both(k.trim, (s) => rod(0.1, 0.05, "z", s * 0.42, 0.7, -2.27, CHROME, 12));
  both(k.trim, (s) => rod(0.1, 0.05, "z", s * 0.78, 0.72, -2.265, CHROME, 12));
  lamp(k, [2.26, 0.44], [1.9, 0.755], 0.1, 0.74);
  both(k.tail, (s) => rod(0.082, 0.07, "z", s * 0.42, 0.7, -2.275, P, 12));
  both(k.tail, (s) => rod(0.082, 0.07, "z", s * 0.78, 0.72, -2.275, P, 12));
  return { ...k, wheels: four(0.85, zf, zr), wheel: "alloy", rims: { spokes: 5, twin: true, hex: "#d5d8df", caliper: "#ffd23f" }, wheelRadius: r, wheelWidth: 0.36, roof: 1.2, seat: null, length: 2.36, width: 2.06, pipes, clear: true };
}

/** A V12 wedge: one straight line from the nose to the roof, flat planes and hexagons everywhere. */
function wedge(): Plan {
  const k = kit();
  const r = 0.37;
  const zf = 1.48;
  const zr = -1.42;
  const arches = [
    { z: zf, y: r, r: 0.42 },
    { z: zr, y: r, r: 0.43 },
  ];
  k.paint.push(
    shell(
      rimmed(
        soften(
          [
            [-2.26, 0.16],
            [-2.38, 0.46],
            [-2.34, 0.9],
            [-1.2, 0.94],
            [-0.74, 0.94, 0],
            [-0.74, 0.66, 0],
            [1.24, 0.66, 0],
            [1.24, 0.69, 0],
            [2.1, 0.44],
            [2.4, 0.32],
            [2.36, 0.16],
          ],
          0.04,
        ),
        0.02,
      ),
      (y, z) => 0.63 - Math.max(0, z - 1.8) * 0.28,
      P,
    ),
    // A ducktail across the whole tail.
    loft(
      [
        [-2.3, 0.97],
        [-2.44, 1.07],
        [-2.4, 1.09],
        [-1.95, 0.985],
      ],
      1.0,
      P,
    ),
  );
  const fender = body(
    [
      [-2.24, 0.16],
      [-2.36, 0.48],
      [-2.3, 0.98],
      [-1.05, 1.0],
      [-0.55, 0.84],
      [0.7, 0.8],
      [1.15, 0.92],
      [1.75, 0.9],
      [2.15, 0.52],
      [2.4, 0.33],
      [2.36, 0.16],
    ],
    arches,
    (y) => Math.min(0.05, (y - 0.5) * 0.3),
    0.05,
  );
  const sweep = (y: number, z: number) => 0.825 - Math.max(0, z - 1.75) * 0.2 - Math.max(0, -1.8 - z) * 0.08;
  both(k.paint, (s) => shell(fender, 0.215, P, sweep, s));
  liners(k, 0.645, arches, 0.16);
  canopy(k, { y0: 0.68, y1: 1.1, zr0: -1.5, zr1: -0.5, zf1: 0.1, zf0: 1.3, w0: 1.9, w1: 1.14 }, 0.04, 0.2);
  cockpit(k, { y: 0.66, seat: -0.1, dash: 0.92, width: 1.2, x: 0.33, tall: 0.42, leather: "#3a3d48" });
  mirrors(k, 0.75, 0.92, 0.66);
  const pipes: Pipe[] = [
    [-0.14, 0.5, -2.43, 0.075],
    [0.14, 0.5, -2.43, 0.075],
  ];
  tailpipes(k, pipes, 6);
  diffuser(k, -2.3, 0.27, 1.5, 6);
  k.trim.push(
    box(1.2, 0.36, 0.06, 0, 0.86, -0.71, WELL),
    // The engine cover: a dark panel under body-colour louvres.
    pane([-0.9, 0.94], [-1.9, 0.916], 0.46, TRIM, 0, 0.012),
    box(1.7, 0.03, 0.3, 0, 0.165, 2.3, CARBON),
    box(1.9, 0.2, 0.03, 0, 0.72, -2.345, TRIM),
    box(0.4, 0.1, 0.03, 0, 0.3, -2.492, CREAM),
  );
  for (let i = 0; i < 5; i += 1) k.paint.push(box(0.84, 0.025, 0.1, 0, 0.962 - i * 0.004, -1.0 - i * 0.2, P2));
  both(k.trim, (s) => box(0.42, 0.1, 0.06, s * 0.6, 0.24, 2.36, TRIM));
  // Hexagonal intakes ahead of the rear wheels.
  both(k.trim, (s) =>
    loft(
      [
        [-0.92, 0.58],
        [-0.8, 0.76],
        [-0.5, 0.76],
        [-0.34, 0.58],
        [-0.5, 0.42],
        [-0.8, 0.42],
      ],
      0.012,
      TRIM,
      s * 1.04,
    ),
  );
  both(k.trim, (s) => box(0.06, 0.08, 1.8, s * 1.03, 0.2, 0.03, CARBON));
  // The door cut leans forward, the way a door that swings upward is hung.
  both(k.trim, (s) => box(0.014, 0.5, 0.02, 0, 0, 0, TRIM).rotateX(-0.45).translate(s * 1.042, 0.5, 0.74));
  lamp(k, [2.12, 0.55], [1.9, 0.76], 0.15, 0.775);
  both(k.head, (s) => box(0.3, 0.02, 0.03, s * 0.66, 0.315, 2.385, P));
  for (let i = 0; i < 3; i += 1) both(k.tail, (s) => box(0.17, 0.035, 0.05, 0, 0, 0, P).rotateZ(s * 0.5).translate(s * (0.42 + i * 0.2), 0.72, -2.365));
  return { ...k, wheels: four(0.86, zf, zr), wheel: "alloy", rims: { spokes: 6, hex: "#3a3d48", caliper: "#ff5b23" }, wheelRadius: r, wheelWidth: 0.36, roof: 1.13, seat: null, length: 2.44, width: 2.08, pipes, clear: true };
}

/** A front-engined grand tourer: a long bonnet, the cabin set well back, a fastback tail. */
function tourer(): Plan {
  const k = kit();
  const r = 0.38;
  const zf = 1.56;
  const zr = -1.36;
  const arches = [
    { z: zf, y: r, r: 0.43 },
    { z: zr, y: r, r: 0.44 },
  ];
  const half = (y: number, z: number) => 0.98 - Math.max(0, z - 1.5) ** 2 * 0.2 - Math.max(0, -1.5 - z) ** 2 * 0.16 - Math.max(0, y - 0.62) * 0.1;
  k.paint.push(
    shell(
      body(
        spline([
          [-2.28, 0.22],
          [-2.42, 0.56],
          [-2.38, 0.86],
          [-1.9, 0.93],
          [-1.36, 0.96],
          [-0.4, 0.88],
          [0.5, 0.88],
          [1.56, 0.94],
          [2.1, 0.8],
          [2.42, 0.58],
          [2.4, 0.22],
        ]),
        arches,
        (y) => Math.min(0.08, (y - 0.5) * 0.35),
        0,
      ),
      half,
      P,
    ),
    // The power dome down the bonnet.
    shell(
      rimmed(
        spline([
          [0.5, 0.87],
          [0.75, 0.955],
          [1.5, 0.985],
          [2.0, 0.84],
        ]),
        0.035,
      ),
      (y, z) => 0.34 - Math.max(0, z - 1.2) * 0.12,
      P,
    ),
  );
  canopy(k, { y0: 0.86, y1: 1.31, zr0: -2.02, zr1: -0.95, zf1: -0.25, zf0: 0.56, w0: 1.74, w1: 1.2 }, 0.1, 0.12);
  cockpit(k, { y: 0.96, seat: -0.7, dash: 0.2, width: 1.36, x: 0.36, tall: 0.33, leather: TAN });
  mirrors(k, 0.8, 1.02, 0.36);
  const pipes: Pipe[] = [
    [-0.56, 0.3, -2.45, 0.05],
    [-0.42, 0.3, -2.45, 0.05],
    [0.42, 0.3, -2.45, 0.05],
    [0.56, 0.3, -2.45, 0.05],
  ];
  tailpipes(k, pipes);
  diffuser(k, -2.33, 0.3, 1.5, 4);
  k.trim.push(
    box(1.52, 0.6, 3.9, 0, 0.52, 0, WELL),
    // The shelf under the rear glass.
    box(1.3, 0.02, 0.66, 0, 0.975, -1.38, WELL),
    // The grille with its bright bars, and the chin under it.
    box(1.0, 0.2, 0.06, 0, 0.44, 2.42, TRIM),
    box(1.04, 0.018, 0.07, 0, 0.48, 2.425, CHROME),
    box(1.04, 0.018, 0.07, 0, 0.4, 2.425, CHROME),
    box(1.5, 0.04, 0.2, 0, 0.23, 2.36, CARBON),
    box(0.44, 0.11, 0.03, 0, 0.52, -2.435, CREAM),
  );
  both(k.trim, (s) => box(0.2, 0.012, 0.36, s * 0.56, 0.918, 1.1, TRIM));
  // A vent behind each front wheel, with a bright strake through it.
  both(k.trim, (s) =>
    loft(
      [
        [1.05, 0.44],
        [1.0, 0.66],
        [0.8, 0.66],
        [0.72, 0.44],
      ],
      0.012,
      TRIM,
      s * 0.98,
    ),
  );
  both(k.trim, (s) => box(0.03, 0.02, 0.3, s * 0.985, 0.55, 0.89, CHROME));
  both(k.trim, (s) => box(0.05, 0.08, 1.9, s * 0.975, 0.26, 0.1, PLASTIC));
  both(k.trim, (s) => box(0.014, 0.44, 0.02, s * 0.985, 0.52, 0.55, TRIM));
  both(k.trim, (s) => box(0.014, 0.44, 0.02, s * 0.985, 0.52, -0.75, TRIM));
  both(k.trim, (s) => box(0.03, 0.03, 0.16, s * 0.972, 0.74, -0.48, CHROME));
  both(k.head, (s) => pane([2.37, 0.62], [2.17, 0.76], 0.15, P, s * 0.6, 0.035));
  both(k.tail, (s) => box(0.4, 0.045, 0.06, s * 0.5, 0.76, -2.415, P));
  both(k.tail, (s) => box(0.4, 0.045, 0.06, s * 0.5, 0.67, -2.425, P));
  return { ...k, wheels: four(0.8, zf, zr), wheel: "alloy", rims: { spokes: 10, hex: "#d5d8df", caliper: "#b3261e" }, wheelRadius: r, wheelWidth: 0.36, roof: 1.35, seat: null, length: 2.46, width: 2.0, pipes, clear: true };
}

/** A track hypercar: a narrow teardrop cabin between tall wheel pods, a fin, and a wing that works as an air brake. */
function hypercar(): Plan {
  const k = kit();
  const r = 0.37;
  const zf = 1.5;
  const zr = -1.42;
  const arches = [
    { z: zf, y: r, r: 0.42 },
    { z: zr, y: r, r: 0.43 },
  ];
  k.paint.push(
    shell(
      rimmed(
        soften(
          [
            [-2.2, 0.16],
            [-2.36, 0.4],
            [-2.3, 0.74],
            [-1.2, 0.8],
            [-0.68, 0.84, 0],
            [-0.68, 0.6, 0],
            [1.0, 0.6, 0],
            [1.0, 0.66, 0],
            [1.8, 0.5],
            [2.3, 0.34],
            [2.42, 0.27],
            [2.38, 0.16],
          ],
          0.06,
        ),
        0.03,
      ),
      (y, z) => 0.64 - Math.max(0, z - 1.9) * 0.3,
      P,
    ),
    // Roof scoop and the fin that runs from it to the tail.
    shell(
      rimmed(
        soften(
          [
            [-1.3, 0.86],
            [-0.5, 1.2],
            [0.0, 1.2],
            [0.06, 1.08],
          ],
          0.04,
        ),
        0.04,
      ),
      0.14,
      P,
    ),
    loft(
      [
        [-0.6, 1.17],
        [-2.2, 1.06],
        [-2.3, 1.06],
        [-2.3, 0.76],
        [-1.2, 0.82],
      ],
      0.014,
      P,
    ),
  );
  const fender = body(
    spline([
      [-2.2, 0.16],
      [-2.36, 0.44],
      [-2.32, 0.9],
      [-1.42, 0.97],
      [-0.6, 0.72],
      [0.5, 0.64],
      [1.0, 0.76],
      [1.5, 0.93],
      [1.95, 0.8],
      [2.3, 0.45],
      [2.42, 0.3],
      [2.36, 0.16],
    ]),
    arches,
    (y) => Math.min(0.09, (y - 0.45) * 0.35),
    0,
  );
  const sweep = (y: number, z: number) => 0.835 - Math.max(0, z - 1.6) ** 2 * 0.16;
  both(k.paint, (s) => shell(fender, 0.225, P, sweep, s));
  liners(k, 0.655, arches, 0.16);
  canopy(k, { y0: 0.6, y1: 1.06, zr0: -1.5, zr1: -0.4, zf1: 0.15, zf0: 1.02, w0: 1.22, w1: 0.8 }, 0.12, 0.2);
  cockpit(k, { y: 0.6, seat: -0.1, dash: 0.72, width: 1.0, x: 0.26, tall: 0.44, leather: "#2a2630" });
  mirrors(k, 0.5, 0.88, 0.48);
  const pipes: Pipe[] = [
    [0, 0.6, -2.4, 0.055],
    [-0.1, 0.47, -2.4, 0.055],
    [0.1, 0.47, -2.4, 0.055],
  ];
  tailpipes(k, pipes, 8);
  diffuser(k, -2.3, 0.26, 1.9, 8);
  k.trim.push(
    box(1.0, 0.4, 0.06, 0, 0.8, -0.65, WELL),
    box(0.2, 0.09, 0.03, 0, 1.14, 0.052, TRIM),
    // Splitter, the mouth in the nose, the plate around the pipes and the floor that carries the diffuser.
    box(2.0, 0.03, 0.5, 0, 0.16, 2.32, CARBON),
    box(0.8, 0.1, 0.06, 0, 0.24, 2.4, TRIM),
    box(0.44, 0.32, 0.04, 0, 0.53, -2.325, TRIM),
    box(1.9, 0.03, 0.3, 0, 0.165, -2.4, CARBON),
  );
  // Wing pylons.
  both(k.trim, (s) =>
    loft(
      [
        [-2.02, 0.76],
        [-2.1, 1.33],
        [-2.26, 1.33],
        [-2.3, 0.74],
      ],
      0.02,
      CARBON,
      s * 0.36,
    ),
  );
  // Dive planes, louvres over the front wheels, the side boards and an intake ahead of each rear wheel.
  both(k.trim, (s) => box(0.3, 0.02, 0.22, 0, 0, 0, CARBON).rotateX(0.35).translate(s * 0.98, 0.42, 2.1));
  for (const [z, y] of [
    [1.38, 0.917],
    [1.5, 0.938],
    [1.62, 0.925],
  ]) {
    both(k.trim, (s) => box(0.22, 0.014, 0.05, s * 0.835, y, z, TRIM));
  }
  both(k.trim, (s) => box(0.2, 0.03, 1.9, s * 1.0, 0.165, 0, CARBON));
  both(k.trim, (s) =>
    loft(
      [
        [-0.96, 0.46],
        [-0.96, 0.78],
        [-0.72, 0.62],
        [-0.55, 0.46],
      ],
      0.012,
      TRIM,
      s * 1.06,
    ),
  );
  both(k.trim, (s) => rod(0.15, 0.012, "x", s * 1.062, 0.4, 0.1, CREAM, 14));
  lamp(k, [2.26, 0.5], [1.98, 0.77], 0.085, 0.79);
  k.tail.push(box(1.2, 0.035, 0.05, 0, 0.7, -2.31, P));
  both(k.tail, (s) => box(0.04, 0.3, 0.05, s * 0.84, 0.68, -2.36, P));
  const wing = {
    paint: [
      loft(
        [
          [-2.42, 1.36],
          [-2.3, 1.385],
          [-2.1, 1.37],
          [-1.96, 1.33],
          [-2.1, 1.335],
          [-2.3, 1.345],
        ],
        1.02,
        P,
      ),
    ],
    trim: [box(0.03, 0.26, 0.6, -1.03, 1.32, -2.19, CARBON), box(0.03, 0.26, 0.6, 1.03, 1.32, -2.19, CARBON)],
    y: 1.34,
    z: -2.18,
  };
  return { ...k, wheels: four(0.88, zf, zr), wheel: "alloy", rims: { spokes: 7, hex: "#33353f", caliper: "#9ad82a" }, wheelRadius: r, wheelWidth: 0.36, roof: 1.22, seat: null, length: 2.57, width: 2.12, pipes, clear: true, wing };
}

/** An open two-seater: cut-down doors, a low screen, a fairing behind each seat. The driver shows. */
function spider(): Plan {
  const k = kit();
  const r = 0.35;
  const zf = 1.38;
  const zr = -1.3;
  const arches = [
    { z: zf, y: r, r: 0.4 },
    { z: zr, y: r, r: 0.4 },
  ];
  const half = (y: number, z: number) => 0.95 - Math.max(0, z - 1.3) ** 2 * 0.2 - Math.max(0, -1.3 - z) ** 2 * 0.22;
  k.paint.push(
    shell(
      body(
        spline([
          [-2.12, 0.2],
          [-2.26, 0.5],
          [-2.22, 0.8],
          [-1.85, 0.88],
          [-1.3, 0.93],
          [-0.82, 0.9],
          [-0.66, 0.74],
          [0.3, 0.74],
          [0.5, 0.84],
          [1.38, 0.92],
          [1.9, 0.76],
          [2.24, 0.5],
          [2.2, 0.2],
        ]),
        arches,
        (y) => Math.min(0.1, (y - 0.42) * 0.35),
        0,
      ),
      half,
      P,
    ),
  );
  // A fairing behind each seat.
  const hump = rimmed(
    spline([
      [-0.56, 0.78],
      [-0.6, 1.04],
      [-0.8, 1.08],
      [-1.3, 0.98],
      [-1.95, 0.84],
    ]),
    0.08,
  );
  both(k.paint, (s) => shell(hump, 0.2, P, 0.34, s));
  mirrors(k, 0.8, 0.85, 0.4);
  const pipes: Pipe[] = [
    [-0.42, 0.3, -2.25, 0.05],
    [0.42, 0.3, -2.25, 0.05],
  ];
  tailpipes(k, pipes);
  k.trim.push(
    // The chassis, which is also the cockpit floor, and a tray under the driver's feet.
    box(1.44, 0.56, 3.6, 0, 0.48, 0, WELL),
    box(1.3, 0.17, 1.5, 0, 0.115, 0, WELL),
    box(1.4, 0.1, 0.14, 0, 0.8, 0.32, PLASTIC),
    tinted(new TorusGeometry(0.14, 0.018, 5, 12).rotateX(-0.42).translate(0.34, 0.88, 0.14), TRIM),
    tube([0.34, 0.88, 0.14], [0.34, 0.8, 0.3], 0.02, TRIM, 5),
    box(0.14, 0.1, 0.9, 0, 0.8, -0.16, PLASTIC),
    // The mouth, its bright bar, the chin, the rear valance and the plate.
    box(0.7, 0.12, 0.06, 0, 0.38, 2.225, TRIM),
    box(0.74, 0.018, 0.07, 0, 0.38, 2.23, CHROME),
    box(1.2, 0.03, 0.16, 0, 0.215, 2.16, PLASTIC),
    box(1.3, 0.1, 0.1, 0, 0.26, -2.14, PLASTIC),
    box(0.4, 0.1, 0.03, 0, 0.44, -2.262, CREAM),
    // The frame of the screen.
    tube([-0.67, 1.13, 0.19], [0.67, 1.13, 0.19], 0.018, CHROME, 5),
  );
  both(k.trim, (s) => tube([s * 0.75, 0.82, 0.51], [s * 0.67, 1.13, 0.19], 0.018, CHROME, 5));
  both(k.trim, (s) => box(0.44, 0.3, 0.1, s * 0.34, 0.9, -0.5, TAN));
  both(k.trim, (s) => box(0.42, 0.06, 0.4, s * 0.34, 0.785, -0.26, TAN));
  both(k.trim, (s) => box(0.05, 0.07, 1.7, s * 0.945, 0.24, 0.04, PLASTIC));
  both(k.trim, (s) => box(0.014, 0.42, 0.02, s * 0.955, 0.46, 0.44, TRIM));
  both(k.trim, (s) => box(0.014, 0.42, 0.02, s * 0.955, 0.46, -0.6, TRIM));
  both(k.trim, (s) => box(0.03, 0.03, 0.14, s * 0.955, 0.6, -0.4, CHROME));
  k.glass.push(pane([0.5, 0.84], [0.2, 1.12], (y) => 0.74 - (y - 0.84) * 0.3, GLASS));
  both(k.head, (s) => pane([2.16, 0.56], [1.98, 0.7], 0.1, P, s * 0.6, 0.03));
  both(k.trim, (s) => rod(0.086, 0.06, "z", s * 0.5, 0.66, -2.245, CHROME, 10));
  both(k.trim, (s) => rod(0.064, 0.06, "z", s * 0.32, 0.66, -2.25, CHROME, 10));
  both(k.tail, (s) => rod(0.07, 0.08, "z", s * 0.5, 0.66, -2.25, P, 10));
  both(k.tail, (s) => rod(0.05, 0.08, "z", s * 0.32, 0.66, -2.255, P, 10));
  return { ...k, wheels: four(0.78, zf, zr), wheel: "alloy", rims: { spokes: 5, hex: "#d5d8df", caliper: "#b3261e" }, wheelRadius: r, wheelWidth: 0.34, roof: 0, seat: { x: 0.34, y: 0.24, z: -0.28 }, length: 2.28, width: 1.9, pipes, clear: true };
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
    case "berlinetta":
      return berlinetta();
    case "wedge":
      return wedge();
    case "tourer":
      return tourer();
    case "hypercar":
      return hypercar();
    case "spider":
      return spider();
    default:
      return hatch();
  }
}

/** One wheel, axle along x: a tyre with rounded shoulders around a spoked rim, so the spin shows. */
function wheelGeometry(style: WheelStyle, r: number, w: number, rims?: Rims): BufferGeometry {
  if (style === "alloy" && rims) return alloyGeometry(r, w, rims);
  const rim = r * (style === "offroad" ? 0.5 : style === "bike" ? 0.76 : 0.64);
  const flat = style === "bike" ? 0.14 : 0.3;
  // From the inner bead to the outer one, so the lathe faces outward.
  const tyre = new LatheGeometry(
    [new Vector2(rim, -w / 2), new Vector2(r * 0.92, -w / 2), new Vector2(r, -w * flat), new Vector2(r, w * flat), new Vector2(r * 0.92, w / 2), new Vector2(rim, w / 2)],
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
    if (style === "offroad") spoke(2, w * 0.86, rim * 0.5, "#c9ccd4");
    else spoke(3, w * 0.86, rim * 0.26, "#c9ccd4");
    parts.push(rod(rim * 0.3, w * 0.94, "x", 0, 0, 0, "#8d919d", 8));
  }
  if (style === "offroad") {
    for (let i = 0; i < 10; i += 1) parts.push(box(w * 0.98, r * 0.1, r * 0.22, 0, r * 0.99, 0, "#0e0e13").rotateX((i * Math.PI) / 5));
  }
  return merge(parts);
}

/**
 * A low-profile tyre on an open alloy, outer face toward +x: a bright lip, thin spokes and a dark
 * barrel you can see into. The wheels on the other side of the car are the same mesh, mirrored.
 */
function alloyGeometry(r: number, w: number, rims: Rims): BufferGeometry {
  const rim = r * 0.76;
  const face = w / 2 - 0.022;
  // Bead, sidewall, shoulder, tread, and back down the other side; the last span is the barrel, facing inward.
  const tyre = new LatheGeometry(
    [
      new Vector2(rim, -w / 2),
      new Vector2(r * 0.9, -w / 2),
      new Vector2(r * 0.975, -w * 0.43),
      new Vector2(r, -w * 0.3),
      new Vector2(r, w * 0.3),
      new Vector2(r * 0.975, w * 0.43),
      new Vector2(r * 0.9, w / 2),
      new Vector2(rim, w / 2),
      new Vector2(rim, -w / 2),
    ],
    16,
  );
  // The lathe turns about y; laid over, its +y face becomes the car's -x, so it is built back to front.
  const lip = new LatheGeometry([new Vector2(rim * 0.9, -face), new Vector2(rim * 1.02, -w / 2 - 0.004)], 16);
  const parts = [tinted(tyre.rotateZ(Math.PI / 2), "#15151c"), tinted(lip.rotateZ(Math.PI / 2), rims.hex), rod(rim, w * 0.5, "x", -w * 0.12, 0, 0, "#1c1d24", 10)];
  const reach = rim * 0.94;
  for (let i = 0; i < rims.spokes; i += 1) {
    const angle = (i * Math.PI * 2) / rims.spokes;
    if (rims.twin) {
      // Two thin bars that part toward the rim.
      for (const lean of [-0.19, 0.19]) parts.push(box(0.03, reach, rim * 0.085, face, reach / 2, 0, rims.hex).rotateX(lean + angle));
    } else {
      parts.push(box(0.03, reach, rim * (rims.spokes > 6 ? 0.1 : 0.17), face, reach / 2, 0, rims.hex).rotateX(angle));
    }
  }
  parts.push(rod(rim * 0.24, 0.05, "x", face - 0.004, 0, 0, rims.hex, 8), rod(rim * 0.09, 0.02, "x", face + 0.022, 0, 0, TRIM, 6));
  return merge(parts);
}

/** The parts of an alloy wheel that do not spin: the brake disc and a coloured caliper behind the spokes. */
function brakeGeometry(r: number, w: number, rims: Rims): BufferGeometry {
  const rim = r * 0.76;
  const x = w * 0.13 + 0.03;
  return merge([rod(rim * 0.84, 0.024, "x", x, 0, 0, "#8d919d", 14), box(0.05, rim * 0.34, rim * 0.72, x + 0.01, rim * 0.62, 0, rims.caliper).rotateX(-0.9)]);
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

let sky: CanvasTexture | null = null;
let skyUsers = 0;

/**
 * What the paint and the glass reflect: a small painted sky over a dark road, with a bright horizon
 * and a hot spot for the sun. One texture is shared by every vehicle.
 */
function skyMap() {
  if (!sky) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const gradient = ctx.createLinearGradient(0, 0, 0, 64);
      gradient.addColorStop(0, "#2c5796");
      gradient.addColorStop(0.36, "#7fa6d2");
      gradient.addColorStop(0.49, "#f6f1e4");
      gradient.addColorStop(0.51, "#4a4d57");
      gradient.addColorStop(0.7, "#30323a");
      gradient.addColorStop(1, "#1d1e24");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 64);
      // A skyline, so the horizon breaks up as it slides along the body.
      ctx.fillStyle = "#6f7786";
      for (let i = 0; i < 16; i += 1) ctx.fillRect(i * 8 + (i % 3), 27 - ((i * 7) % 5), 5, 5 + ((i * 7) % 5));
      const sun = ctx.createRadialGradient(88, 14, 0, 88, 14, 12);
      sun.addColorStop(0, "rgba(255,255,255,1)");
      sun.addColorStop(0.3, "rgba(255,250,235,0.85)");
      sun.addColorStop(1, "rgba(255,250,235,0)");
      ctx.fillStyle = sun;
      ctx.fillRect(70, 0, 40, 32);
    }
    sky = new CanvasTexture(canvas);
    sky.mapping = EquirectangularReflectionMapping;
    sky.colorSpace = SRGBColorSpace;
  }
  skyUsers += 1;
  return sky;
}

function releaseSky() {
  skyUsers -= 1;
  if (skyUsers <= 0 && sky) {
    sky.dispose();
    sky = null;
    skyUsers = 0;
  }
}

/** A blue-white core inside an orange plume at every tailpipe, pointing back from z = 0. Additive, so black is clear. */
function flameGeometry(pipes: Pipe[], z0: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const plume = (pipe: Pipe, radius: number, length: number, hex: string) => {
    const cone = new ConeGeometry(radius, length, 7, 1, true).rotateX(-Math.PI / 2).translate(pipe[0], pipe[1], pipe[2] - z0 - length / 2);
    tinted(cone, hex);
    // Fade to nothing at the tip.
    const position = cone.getAttribute("position");
    const color = cone.getAttribute("color");
    for (let i = 0; i < position.count; i += 1) {
      if (position.getZ(i) < pipe[2] - z0 - length * 0.5) color.setXYZ(i, 0, 0, 0);
    }
    parts.push(cone);
  };
  for (const pipe of pipes) {
    plume(pipe, pipe[3] * 1.4, pipe[3] * 12, "#ff6a1f");
    plume(pipe, pipe[3] * 0.8, pipe[3] * 6, "#9fc8ff");
  }
  return merge(parts);
}

const HEAD_OFF = "#e9e3cf";
const HEAD_ON = "#fff6cf";
const TAIL_OFF = "#7a1418";
const TAIL_ON = "#c8262b";
const TAIL_BRAKE = "#ff3b30";
/** How far the air brake stands up, in radians. */
const AIR_BRAKE = 0.85;

/**
 * Builds one of the player vehicles, nose toward +z, wheels on y = 0. `night` starts with the lights
 * on; `low` drops the clear coat for slow GPUs.
 */
export function createVehicle(id: CarId, paint: string, night: boolean, low = false): Vehicle {
  const p = plan(id);
  const group = new Group();
  const body = new Group();
  const reflection = skyMap();
  const paintMaterial = new MeshPhysicalMaterial({ color: paint, vertexColors: true, metalness: 0.45, roughness: 0.38, clearcoat: low ? 0 : 0.6, clearcoatRoughness: 0.08, envMap: reflection });
  const trimMaterial = new MeshLambertMaterial({ vertexColors: true });
  const glassMaterial = new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.06, envMap: reflection, transparent: !!p.clear, opacity: p.clear ? 0.56 : 1, depthWrite: !p.clear });
  const headMaterial = new MeshBasicMaterial({ color: HEAD_OFF });
  const tailMaterial = new MeshBasicMaterial({ color: TAIL_OFF });
  const meshes: Mesh[] = [new Mesh(merge(p.paint), paintMaterial), new Mesh(merge(p.trim), trimMaterial), new Mesh(merge(p.head), headMaterial), new Mesh(merge(p.tail), tailMaterial)];
  if (p.glass.length) {
    const glass = new Mesh(merge(p.glass), glassMaterial);
    glass.renderOrder = 1;
    meshes.push(glass);
  }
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

  let wing: Group | null = null;
  if (p.wing) {
    wing = new Group();
    wing.position.set(0, p.wing.y, p.wing.z);
    const wingMeshes = [new Mesh(merge(p.wing.paint).translate(0, -p.wing.y, -p.wing.z), paintMaterial), new Mesh(merge(p.wing.trim).translate(0, -p.wing.y, -p.wing.z), trimMaterial)];
    wing.add(...wingMeshes);
    meshes.push(...wingMeshes);
    body.add(wing);
  }

  const tyre = wheelGeometry(p.wheel, p.wheelRadius, p.wheelWidth, p.rims);
  const brake = p.wheel === "alloy" && p.rims ? brakeGeometry(p.wheelRadius, p.wheelWidth, p.rims) : null;
  const wheelSpecs = p.wheels;
  const wheels: Wheel[] = wheelSpecs.map((spec) => {
    const pivot = new Group();
    pivot.position.set(spec.x, p.wheelRadius, spec.z);
    // Lean first, then steer, so a two-wheeler's front wheel turns inside the leaning fork.
    pivot.rotation.order = "ZYX";
    const mesh = new Mesh(tyre, trimMaterial);
    pivot.add(mesh);
    if (brake) {
      // One-faced wheels: the far side of the car gets the mirror image.
      const still = new Mesh(brake, trimMaterial);
      if (spec.x < 0) mesh.scale.x = still.scale.x = -1;
      pivot.add(still);
    }
    group.add(pivot);
    return { pivot, mesh, front: spec.front, radius: p.wheelRadius };
  });

  const shadow = blobShadow(p.width + 1.3, p.length * 2 + 1.6);
  group.add(body, shadow.mesh);

  const beamMaterial = new MeshBasicMaterial({ color: "#ffe2a0", vertexColors: true, transparent: true, opacity: 0.4, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true });
  const beam = new Mesh(beamGeometry(p.width * 0.42, p.width * 0.5 + 1.9, 11), beamMaterial);
  beam.position.set(0, 0.07, p.length - 0.1);
  beam.renderOrder = 2;
  group.add(beam);

  const flameMaterial = new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true });
  let flame: Mesh | null = null;
  if (p.pipes.length) {
    flame = new Mesh(flameGeometry(p.pipes, p.pipes[0][2]), flameMaterial);
    flame.position.z = p.pipes[0][2];
    flame.renderOrder = 2;
    flame.visible = false;
    body.add(flame);
  }

  let spin = 0;
  let lights = false;
  let braking = false;
  let boosting = false;
  let burn = 0;
  let flicker = 0;
  const paintTail = () => tailMaterial.color.set(braking ? TAIL_BRAKE : lights ? TAIL_ON : TAIL_OFF);
  const setLights = (on: boolean) => {
    lights = on;
    headMaterial.color.set(on ? HEAD_ON : HEAD_OFF);
    beam.visible = on;
    // After dark there is far less sky to reflect.
    paintMaterial.envMapIntensity = on ? 0.25 : 0.75;
    glassMaterial.envMapIntensity = on ? 0.35 : 1;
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
    leans: !!p.steer,
    length: p.length,
    setPaint(hex) {
      paintMaterial.color.set(hex);
    },
    setBraking(on) {
      if (braking === on) return;
      braking = on;
      paintTail();
    },
    setBoosting(on) {
      boosting = on;
    },
    setLights,
    animate(distance, steer, roll, pitch) {
      spin += distance / p.wheelRadius;
      const turn = -steer * 0.5;
      body.rotation.z = roll;
      body.rotation.x = pitch;
      if (fork) fork.rotation.y = turn;
      if (wing) wing.rotation.x += ((braking ? AIR_BRAKE : 0) - wing.rotation.x) * 0.2;
      if (flame) {
        burn += ((boosting ? 1 : 0) - burn) * 0.25;
        flame.visible = burn > 0.03;
        if (flame.visible) {
          flicker += 1;
          const lick = 0.82 + 0.18 * Math.sin(flicker * 1.9) * Math.sin(flicker * 0.71);
          flame.scale.set(0.9 + 0.1 * lick, 0.9 + 0.1 * lick, burn * lick);
        }
      }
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
      brake?.dispose();
      flame?.geometry.dispose();
      for (const material of [paintMaterial, trimMaterial, glassMaterial, headMaterial, tailMaterial, beamMaterial, flameMaterial]) material.dispose();
      releaseSky();
      shadow.dispose();
      beam.geometry.dispose();
    },
  };
}
