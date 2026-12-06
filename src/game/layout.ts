import { hash2 } from "@/engine/rng";

/** One paving tile is one contribution square, 2 m across. */
export const TILE = 2;
/** A road is seven tiles wide: one per weekday. The outer two are the footpaths. */
export const ROAD_TILES = 7;
export const BLOCK_TILES = 22;
export const ROAD = ROAD_TILES * TILE;
export const BLOCK = BLOCK_TILES * TILE;
export const PITCH = ROAD + BLOCK;
export const PITCH_TILES = ROAD_TILES + BLOCK_TILES;
export const DISTRICT_BLOCKS = 3;
export const DISTRICT_COLS = 4;
export const DISTRICT_ROWS = 3;
export const BLOCKS_X = DISTRICT_COLS * DISTRICT_BLOCKS;
export const BLOCKS_Z = DISTRICT_ROWS * DISTRICT_BLOCKS;
export const CITY_W = BLOCKS_X * PITCH + ROAD;
export const CITY_D = BLOCKS_Z * PITCH + ROAD;
export const TILES_X = CITY_W / TILE;
export const TILES_Z = CITY_D / TILE;
/** Half width of the carriageway (five tiles). */
export const LANE_HALF = 5;

export type Point = { x: number; z: number };

/** Centre of road `i` on either axis. */
export function roadCentre(i: number) {
  return i * PITCH + ROAD / 2;
}

/** Months snake through the 4×3 district grid so consecutive months are neighbours. */
export function districtCell(month: number) {
  const row = Math.floor(month / DISTRICT_COLS);
  const step = month % DISTRICT_COLS;
  return { col: row % 2 === 0 ? step : DISTRICT_COLS - 1 - step, row };
}

export function monthOfCell(col: number, row: number) {
  return row * DISTRICT_COLS + (row % 2 === 0 ? col : DISTRICT_COLS - 1 - col);
}

export function monthAt(x: number, z: number) {
  const span = DISTRICT_BLOCKS * PITCH;
  const col = Math.max(0, Math.min(DISTRICT_COLS - 1, Math.floor((x - ROAD / 2) / span)));
  const row = Math.max(0, Math.min(DISTRICT_ROWS - 1, Math.floor((z - ROAD / 2) / span)));
  return monthOfCell(col, row);
}

export type Lot = {
  id: number;
  month: number;
  /** Index into the district's entries. */
  slot: number;
  blockX: number;
  blockZ: number;
  /** Centre and half extents of the footprint. */
  x: number;
  z: number;
  hw: number;
  hd: number;
  big: boolean;
};

export type Park = { month: number; x: number; z: number };

const MARGIN = 4;
const GAP = 4;

/** Three building lots on every block; the middle block of each district stays a park. */
export function buildLots(seed: number): { lots: Lot[]; parks: Park[] } {
  const lots: Lot[] = [];
  const parks: Park[] = [];
  const usable = BLOCK - MARGIN * 2;
  const small = (usable - GAP) / 2;
  for (let bz = 0; bz < BLOCKS_Z; bz += 1) {
    for (let bx = 0; bx < BLOCKS_X; bx += 1) {
      const month = monthOfCell(Math.floor(bx / DISTRICT_BLOCKS), Math.floor(bz / DISTRICT_BLOCKS));
      const lx = bx % DISTRICT_BLOCKS;
      const lz = bz % DISTRICT_BLOCKS;
      const x0 = bx * PITCH + ROAD;
      const z0 = bz * PITCH + ROAD;
      if (lx === 1 && lz === 1) {
        parks.push({ month, x: x0 + BLOCK / 2, z: z0 + BLOCK / 2 });
        continue;
      }
      let block = lz * DISTRICT_BLOCKS + lx;
      if (block > 4) block -= 1;
      const alongX = hash2(bx + seed, bz) < 0.5;
      const bigFirst = hash2(bx, bz + seed) < 0.5;
      const nearBand = MARGIN + small / 2;
      const farBand = MARGIN + small + GAP + small / 2;
      const bigBand = bigFirst ? nearBand : farBand;
      const smallBand = bigFirst ? farBand : nearBand;
      const mid = BLOCK / 2;
      const footprints = alongX
        ? [
            { x: mid, z: bigBand, hw: usable / 2, hd: small / 2 },
            { x: nearBand, z: smallBand, hw: small / 2, hd: small / 2 },
            { x: farBand, z: smallBand, hw: small / 2, hd: small / 2 },
          ]
        : [
            { x: bigBand, z: mid, hw: small / 2, hd: usable / 2 },
            { x: smallBand, z: nearBand, hw: small / 2, hd: small / 2 },
            { x: smallBand, z: farBand, hw: small / 2, hd: small / 2 },
          ];
      footprints.forEach((f, slot) => {
        const shrink = slot === 0 ? 1 : 0.82 + hash2(bx * 7 + slot, bz * 13 + seed) * 0.18;
        lots.push({
          id: lots.length,
          month,
          slot: block * 3 + slot,
          blockX: bx,
          blockZ: bz,
          x: x0 + f.x,
          z: z0 + f.z,
          hw: f.hw * shrink,
          hd: f.hd * shrink,
          big: slot === 0,
        });
      });
    }
  }
  return { lots, parks };
}

export type Route = {
  /** Closed polyline along road centre lines; the first point is the month gate. */
  points: Point[];
  cumulative: number[];
  length: number;
};

/** Loops in district-local intersection coordinates: [x0, z0, x1, z1]. */
const LOOPS: [number, number, number, number][] = [
  [1, 1, 2, 2],
  [0, 1, 2, 2],
  [1, 0, 2, 2],
  [1, 1, 3, 2],
  [1, 1, 2, 3],
];

/** The month's cube route: a loop of streets inside its district. */
export function routeFor(month: number, seed: number): Route {
  const { col, row } = districtCell(month);
  const loop = month === 0 ? LOOPS[0] : LOOPS[Math.floor(hash2(month * 31 + 7, seed) * LOOPS.length) % LOOPS.length];
  const ox = col * DISTRICT_BLOCKS;
  const oz = row * DISTRICT_BLOCKS;
  const corner = (i: number, j: number): Point => ({ x: roadCentre(ox + i), z: roadCentre(oz + j) });
  const corners = [corner(loop[0], loop[1]), corner(loop[2], loop[1]), corner(loop[2], loop[3]), corner(loop[0], loop[3])];
  const start = { x: (corners[0].x + corners[1].x) / 2, z: corners[0].z };
  const points = [start, corners[1], corners[2], corners[3], corners[0], start];
  const cumulative = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulative.push(cumulative[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  return { points, cumulative, length: cumulative[cumulative.length - 1] };
}

/** Position `s` metres along the route, shifted `lateral` metres to the right of travel. */
export function sampleRoute(route: Route, s: number, lateral: number): Point & { dx: number; dz: number } {
  const wrapped = ((s % route.length) + route.length) % route.length;
  let i = 1;
  while (i < route.cumulative.length - 1 && route.cumulative[i] < wrapped) i += 1;
  const a = route.points[i - 1];
  const b = route.points[i];
  const span = route.cumulative[i] - route.cumulative[i - 1] || 1;
  const t = (wrapped - route.cumulative[i - 1]) / span;
  const dx = (b.x - a.x) / span;
  const dz = (b.z - a.z) / span;
  return { x: a.x + (b.x - a.x) * t - dz * lateral, z: a.z + (b.z - a.z) * t + dx * lateral, dx, dz };
}
