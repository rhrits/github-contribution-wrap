import type { Color } from "three";
import { BLOCK, PITCH, ROAD } from "../layout";
import { prism, type Kit, type Plot } from "./architecture";
import type { MeshBuilder } from "./common";

/** Height of painted markings above the paving texture. */
const PAINT_Y = 0.035;
/** Distance of the kerb line from either edge of a road: the footpath tile. */
const KERB = 2;

/** The underside of a box: lamp heads and shelter roofs are seen from below. */
function under(d: MeshBuilder, x: number, z: number, hw: number, hd: number, y: number, tint: Color) {
  d.slab([x - hw, y, z - hd, x + hw, y, z - hd, x + hw, y, z + hd, x - hw, y, z + hd], tint);
}

/** A street lamp whose arm reaches (ax, az) over the road. The head glows after dark. */
function lamp(kit: Kit, d: MeshBuilder, x: number, z: number, ax: number, az: number) {
  d.box(x, z, 0.07, 0.07, 0, 5.6, kit.steel, kit.steel);
  d.box(x + ax * 0.75, z + az * 0.75, Math.abs(ax) * 0.75 + 0.05, Math.abs(az) * 0.75 + 0.05, 5.5, 5.62, kit.steel, kit.steel);
  const hx = x + ax * 1.35;
  const hz = z + az * 1.35;
  const hw = ax ? 0.3 : 0.17;
  const hd = ax ? 0.17 : 0.3;
  d.glow = 1;
  d.box(hx, hz, hw, hd, 5.32, 5.5, kit.lamp, kit.lamp);
  under(d, hx, hz, hw, hd, 5.32, kit.lamp);
  d.glow = 0;
}

/** A signal on a pole: green toward the east-west street, red toward the north-south one. */
function signal(kit: Kit, d: MeshBuilder, x: number, z: number) {
  d.box(x, z, 0.07, 0.07, 0, 4.4, kit.steel, kit.steel);
  d.box(x, z, 0.2, 0.2, 4.4, 5.6, kit.dim, kit.dim);
  const faces: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [nx, nz] of faces) {
    const go = nx !== 0;
    const lights: [number, Color, boolean][] = [
      [5.35, kit.red, !go],
      [5, kit.amber, false],
      [4.65, kit.go, go],
    ];
    for (const [y, tint, on] of lights) {
      d.glow = on ? 1.95 : 0;
      d.wall(x + nx * 0.21, y, z + nz * 0.21, nx, nz, 0.24, 0.24, null, on ? tint : kit.dim);
    }
  }
  d.glow = 0;
}

export type PaveOptions = {
  rich: boolean;
  /** The crossroads at the block's north-west corner has signals and zebra crossings. */
  signal: boolean;
  /** The blocks to the west and to the north are land, so those arms of the crossroads exist. */
  west: boolean;
  north: boolean;
};

/**
 * Dresses the two streets a block owns (the one along its west side and the one along its north side)
 * and the crossroads where they meet: centre dashes, kerbs, lamps, and now and then signals and
 * crossings. Markings stay thin so the contribution tiles underneath keep showing.
 */
export function paveBlock(kit: Kit, d: MeshBuilder, bx: number, bz: number, o: PaveOptions) {
  const X0 = bx * PITCH;
  const Z0 = bz * PITCH;
  const x0 = X0 + ROAD;
  const z0 = Z0 + ROAD;
  const mid = ROAD / 2;

  const dashes = o.rich ? 7 : 4;
  const step = o.rich ? 5.5 : 10;
  const half = o.rich ? 1.2 : 1.5;
  for (let i = 0; i < dashes; i += 1) {
    const t = 5.8 + i * step;
    d.flat(X0 + mid, z0 + t, 0.1, half, PAINT_Y, kit.paint);
    d.flat(x0 + t, Z0 + mid, half, 0.1, PAINT_Y, kit.paint);
  }

  if (o.rich) {
    for (const edge of [KERB, ROAD - KERB]) {
      d.box(X0 + edge, z0 + BLOCK / 2, 0.15, BLOCK / 2, 0, 0.13, kit.concrete, kit.concrete);
      d.box(x0 + BLOCK / 2, Z0 + edge, BLOCK / 2, 0.15, 0, 0.13, kit.concrete, kit.concrete);
    }
  }

  lamp(kit, d, X0 + 1.5, z0 + 11, 1, 0);
  lamp(kit, d, x0 + 11, Z0 + ROAD - 1.5, 0, -1);
  if (o.rich) {
    lamp(kit, d, X0 + ROAD - 1.5, z0 + 33, -1, 0);
    lamp(kit, d, x0 + 33, Z0 + 1.5, 0, 1);
  }

  if (!o.signal) return;
  for (let k = -2; k <= 2; k += 1) {
    d.flat(X0 + mid + k * 2, z0 + 2, 0.5, 1.3, PAINT_Y, kit.paint);
    d.flat(x0 + 2, Z0 + mid + k * 2, 1.3, 0.5, PAINT_Y, kit.paint);
    if (o.north) d.flat(X0 + mid + k * 2, Z0 - 2, 0.5, 1.3, PAINT_Y, kit.paint);
    if (o.west) d.flat(X0 - 2, Z0 + mid + k * 2, 1.3, 0.5, PAINT_Y, kit.paint);
  }
  signal(kit, d, X0 + 1, Z0 + 1);
  if (o.rich) signal(kit, d, X0 + ROAD - 1, Z0 + ROAD - 1);
}

/** A car left in a bay cut into the pavement. Returns its footprint: it is solid. */
export function parkedCar(kit: Kit, d: MeshBuilder, x: number, z: number, alongX: boolean, paint: Color, nose: number): Plot {
  const along = (l: number, w: number, y0: number, y1: number, ox: number, oz: number, side: Color, top: Color) => {
    if (alongX) d.box(x + ox, z + oz, l, w, y0, y1, side, top);
    else d.box(x + oz, z + ox, w, l, y0, y1, side, top);
  };
  if (alongX) d.flat(x, z, 2.7, 1.25, PAINT_Y, kit.dim);
  else d.flat(x, z, 1.25, 2.7, PAINT_Y, kit.dim);
  along(2.1, 0.92, 0.32, 0.95, 0, 0, paint, paint);
  along(1.15, 0.8, 0.95, 1.5, -0.25 * nose, 0, kit.ink, paint);
  for (const ox of [-1.3, 1.3]) for (const oz of [-0.86, 0.86]) along(0.36, 0.12, 0, 0.72, ox, oz, kit.dim, kit.dim);
  along(0.04, 0.7, 0.62, 0.8, 2.1 * nose, 0, kit.lamp, kit.lamp);
  along(0.04, 0.7, 0.62, 0.8, -2.1 * nose, 0, kit.red, kit.red);
  return alongX ? { x, z, hw: 2.1, hd: 0.92, h: 1.5 } : { x, z, hw: 0.92, hd: 2.1, h: 1.5 };
}

/** A bus shelter open toward `nz` (the street), with a lit stop sign. Returns its footprint: it is solid. */
export function busStop(kit: Kit, d: MeshBuilder, x: number, z: number, nz: number, accent: Color): Plot {
  d.box(x, z, 2, 0.8, 2.5, 2.62, accent, accent);
  under(d, x, z, 2, 0.8, 2.5, kit.white);
  d.box(x, z - nz * 0.7, 2, 0.04, 0.3, 2.5, kit.glass, kit.glass);
  for (const sx of [-1.9, 1.9]) d.box(x + sx, z + nz * 0.6, 0.05, 0.05, 0, 2.5, kit.steel, kit.steel);
  d.box(x, z - nz * 0.35, 1.4, 0.22, 0.42, 0.52, kit.wood, kit.wood);
  d.box(x + 2.4, z + nz * 0.6, 0.05, 0.05, 0, 2.4, kit.steel, kit.steel);
  d.glow = 1.3;
  d.box(x + 2.4, z + nz * 0.6, 0.3, 0.05, 2.4, 3, accent, accent);
  d.glow = 0;
  return { x, z, hw: 2, hd: 0.8, h: 2.6 };
}

/** A bench along x, its back toward -`nz`. */
export function bench(kit: Kit, d: MeshBuilder, x: number, z: number, nz: number) {
  d.box(x, z, 0.9, 0.22, 0.4, 0.5, kit.wood, kit.wood);
  d.box(x, z - nz * 0.2, 0.9, 0.04, 0.5, 0.95, kit.wood, kit.wood);
  for (const sx of [-0.75, 0.75]) d.box(x + sx, z, 0.05, 0.2, 0, 0.4, kit.steel, kit.steel);
}

export function litterBin(kit: Kit, d: MeshBuilder, x: number, z: number) {
  prism(d, x, z, 0.28, 0.3, 0, 0.9, 6, kit.green, kit.dim);
}

/** Bollards round the corners of a plaza block centred on (mx, mz); on the high tier their caps light up. */
export function bollards(kit: Kit, d: MeshBuilder, mx: number, mz: number, rich: boolean) {
  const edge = BLOCK / 2 - 0.6;
  const post = (x: number, z: number) => {
    d.box(x, z, 0.13, 0.13, 0, 0.9, kit.concrete, kit.concrete);
    if (!rich) return;
    d.glow = 0.8;
    d.box(x, z, 0.14, 0.14, 0.9, 0.98, kit.lamp, kit.lamp);
    d.glow = 0;
  };
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      post(mx + sx * edge, mz + sz * edge);
      for (let i = 1; i <= (rich ? 2 : 1); i += 1) {
        post(mx + sx * (edge - i * 2.2), mz + sz * edge);
        post(mx + sx * edge, mz + sz * (edge - i * 2.2));
      }
    }
  }
}
