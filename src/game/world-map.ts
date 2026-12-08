import { hash2 } from "@/engine/rng";
import { BLOCK, PITCH, ROAD } from "./layout";
import type { GroupSpec, RegionSource } from "./world-data";

/**
 * The world as pure data: islands on one global block grid, each split into square regions (one per
 * dataset shard), joined by bridges. Every entry of a shard has a fixed lot, so any building can be
 * found without building the rest. No three.js in here: the map overlay and the engine both read it.
 */

/** Blocks per streaming chunk, on each axis. */
export const CHUNK_BLOCKS = 3;
export const CHUNK_SIZE = CHUNK_BLOCKS * PITCH;
const MIN_SIDE = 3;
const MAX_SIDE = 34;
const WATER_GAP = 3;
const ORIGIN = 4;
const LAYOUT_SEED = 7331;
const LOT_MARGIN = 3.5;

export type Footprint = { x: number; z: number; hw: number; hd: number };

export type Region = {
  index: number;
  source: RegionSource;
  island: number;
  bx0: number;
  bz0: number;
  side: number;
  /** Lots in the region. */
  capacity: number;
  /** Entries that get a building: min(count, capacity). */
  built: number;
  /** Local block indices that hold lots, nearest the centre first. */
  order: Int32Array;
  /** First entry index of each block in `order`, plus a final total. */
  lotStart: Int32Array;
  /** Position in `order` per local block index, -1 for parks and the plaza. */
  posOf: Int32Array;
  plaza: { bx: number; bz: number };
  /** Small or unlisted regions fill their spare lots with plain buildings. */
  filler: boolean;
};

export type Island = {
  index: number;
  id: string;
  name: string;
  bx0: number;
  bz0: number;
  w: number;
  h: number;
  regions: number[];
  /** Region index per block, -1 for open ground. */
  grid: Int16Array;
};

export type Rect = { x0: number; z0: number; x1: number; z1: number };

export type Bridge = Rect & { alongX: boolean };

/** A strip of tarmac off an island's shore, with a runway and a parked plane. */
export type Airfield = {
  index: number;
  island: number;
  /** The walkable strip. It reaches a few metres into the island so cars can drive across the join. */
  rect: Rect;
  /** The strip's corner on the shore, the unit vector along the runway, and the one pointing out to sea. */
  ox: number;
  oz: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
  length: number;
  depth: number;
  /** Where the plane is parked: on the runway threshold, facing down the strip. */
  x: number;
  z: number;
  heading: number;
};

/** Distance of the runway's centre line from the shore, and its width. */
export const RUNWAY_OFFSET = 30;
export const RUNWAY_WIDTH = 16;
/** Metres of concrete beyond the strip that carry the hangar; not walkable. */
export const HANGAR_PAD = 15;
const AIR_LENGTH = 174;
const AIR_DEPTH = 46;
const AIR_OVERLAP = 4;

function gap(a: Rect, b: Rect) {
  return Math.hypot(Math.max(a.x0 - b.x1, 0, b.x0 - a.x1), Math.max(a.z0 - b.z1, 0, b.z0 - a.z1));
}

/**
 * One airfield per island, on the shore with the most open water in front of it. A strip never touches a
 * bridge, another island or another strip; an island with no free shore goes without.
 */
function placeAirfields(islands: Island[], bridges: Bridge[]): Airfield[] {
  const out: Airfield[] = [];
  for (const island of islands) {
    const r = islandRect(island);
    let best: Airfield | null = null;
    let bestScore = -Infinity;
    // Shores in a fixed order: south, north, east, west.
    for (let side = 0; side < 4; side += 1) {
      const alongX = side < 2;
      const seaward = side === 0 || side === 2 ? 1 : -1;
      const edge = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
      const shore = side === 0 ? r.z1 : side === 1 ? r.z0 : side === 2 ? r.x1 : r.x0;
      const b0 = seaward > 0 ? shore : shore - AIR_DEPTH - HANGAR_PAD;
      const b1 = seaward > 0 ? shore + AIR_DEPTH + HANGAR_PAD : shore;
      // The strip may hang past a corner of a small island, as long as a block of it stays attached.
      for (let t = PITCH - AIR_LENGTH; t <= edge - PITCH; t += PITCH / 2) {
        const a0 = (alongX ? r.x0 : r.z0) + t;
        const built: Rect = alongX ? { x0: a0, x1: a0 + AIR_LENGTH, z0: b0, z1: b1 } : { x0: b0, x1: b1, z0: a0, z1: a0 + AIR_LENGTH };
        if (bridges.some((bridge) => gap(built, bridge) < 12) || out.some((field) => gap(built, field.rect) < 60)) continue;
        let clear = 500;
        for (const other of islands) if (other !== island) clear = Math.min(clear, gap(built, islandRect(other)));
        if (clear < 60) continue;
        const overhang = Math.max(0, -t) + Math.max(0, t + AIR_LENGTH - edge);
        const score = clear - overhang * 3 - Math.abs(t + AIR_LENGTH / 2 - edge / 2) * 0.02;
        if (score <= bestScore) continue;
        bestScore = score;
        const ox = alongX ? a0 : shore;
        const oz = alongX ? shore : a0;
        const ux = alongX ? 1 : 0;
        const uz = alongX ? 0 : 1;
        const vx = alongX ? 0 : seaward;
        const vz = alongX ? seaward : 0;
        const c0 = seaward > 0 ? shore - AIR_OVERLAP : shore - AIR_DEPTH;
        const c1 = seaward > 0 ? shore + AIR_DEPTH : shore + AIR_OVERLAP;
        best = {
          index: 0,
          island: island.index,
          rect: alongX ? { x0: a0, x1: a0 + AIR_LENGTH, z0: c0, z1: c1 } : { x0: c0, x1: c1, z0: a0, z1: a0 + AIR_LENGTH },
          ox,
          oz,
          ux,
          uz,
          vx,
          vz,
          length: AIR_LENGTH,
          depth: AIR_DEPTH,
          x: ox + ux * 16 + vx * RUNWAY_OFFSET,
          z: oz + uz * 16 + vz * RUNWAY_OFFSET,
          heading: Math.atan2(ux, uz),
        };
      }
    }
    if (best) {
      best.index = out.length;
      out.push(best);
    }
  }
  return out;
}

export function isPark(bx: number, bz: number) {
  const x = bx & 3;
  const z = bz & 3;
  return (x === 1 && z === 1) || (x === 3 && z === 3);
}

export function lotCount(bx: number, bz: number) {
  const roll = hash2(bx * 3 + LAYOUT_SEED, bz * 5 + 11);
  return roll < 0.65 ? 9 : roll < 0.87 ? 6 : 4;
}

/** Footprints of a block's lots, in slot order. */
export function lotsOfBlock(bx: number, bz: number): Footprint[] {
  const n = lotCount(bx, bz);
  const flip = hash2(bx + 91, bz + LAYOUT_SEED) < 0.5;
  const cols = n === 9 ? 3 : n === 4 ? 2 : flip ? 3 : 2;
  const rows = n / cols;
  const usable = BLOCK - LOT_MARGIN * 2;
  const cw = usable / cols;
  const cd = usable / rows;
  const x0 = bx * PITCH + ROAD + LOT_MARGIN;
  const z0 = bz * PITCH + ROAD + LOT_MARGIN;
  const out: Footprint[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const slot = r * cols + c;
      const shrink = 0.84 + hash2(bx * 7 + slot, bz * 13 + LAYOUT_SEED) * 0.16;
      out.push({ x: x0 + (c + 0.5) * cw, z: z0 + (r + 0.5) * cd, hw: (cw / 2 - 1.1) * shrink, hd: (cd / 2 - 1.1) * shrink });
    }
  }
  return out;
}

function sideFor(count: number) {
  return Math.max(MIN_SIDE, Math.min(MAX_SIDE, Math.ceil(Math.sqrt(Math.max(1, count) / 6))));
}

export class WorldMap {
  readonly islands: Island[] = [];
  readonly regions: Region[] = [];
  readonly bridges: Bridge[] = [];
  /** At most one per island; `Airfield.index` is the position in this list. */
  readonly airfields: Airfield[];
  /** Everything that can be driven or walked on, in metres. */
  readonly land: Rect[] = [];
  /** Bounding box of the world in metres. */
  readonly bounds: Rect;
  private readonly byId = new Map<string, Region>();

  constructor(sources: RegionSource[], groups: GroupSpec[]) {
    type Draft = { group: GroupSpec; w: number; h: number; items: { source: RegionSource; side: number; lx: number; lz: number }[] };
    const drafts: Draft[] = [];
    for (const group of groups) {
      const members = sources.filter((source) => source.group === group.id).map((source) => ({ source, side: sideFor(source.count), lx: 0, lz: 0 }));
      if (!members.length) continue;
      // Shelf packing, biggest first; equal sides keep the dataset's order.
      const sorted = members.slice().sort((a, b) => b.side - a.side);
      const area = sorted.reduce((sum, item) => sum + item.side * item.side, 0);
      const target = Math.max(sorted[0].side, Math.ceil(Math.sqrt(area) * 1.12));
      let x = 0;
      let z = 0;
      let shelf = 0;
      let w = 0;
      for (const item of sorted) {
        if (x > 0 && x + item.side > target) {
          x = 0;
          z += shelf;
          shelf = 0;
        }
        item.lx = x;
        item.lz = z;
        x += item.side;
        shelf = Math.max(shelf, item.side);
        w = Math.max(w, x);
      }
      drafts.push({ group, w, h: z + shelf, items: sorted });
    }

    const rowIds = [...new Set(drafts.map((draft) => draft.group.row))].sort((a, b) => a - b);
    const rows = rowIds.map((id) => drafts.filter((draft) => draft.group.row === id));
    const rowWidth = (row: Draft[]) => row.reduce((sum, draft) => sum + draft.w, 0) + WATER_GAP * (row.length - 1);
    const widest = Math.max(1, ...rows.map(rowWidth));
    const placed: Island[][] = [];
    let z = ORIGIN;
    for (const row of rows) {
      const tall = Math.max(...row.map((draft) => draft.h));
      let x = ORIGIN + Math.floor((widest - rowWidth(row)) / 2);
      const line: Island[] = [];
      for (const draft of row) {
        const island: Island = {
          index: this.islands.length,
          id: draft.group.id,
          name: draft.group.name,
          bx0: x,
          bz0: z + Math.floor((tall - draft.h) / 2),
          w: draft.w,
          h: draft.h,
          regions: [],
          grid: new Int16Array(draft.w * draft.h).fill(-1),
        };
        this.islands.push(island);
        line.push(island);
        for (const item of draft.items) this.addRegion(island, item.source, island.bx0 + item.lx, island.bz0 + item.lz, item.side);
        x += draft.w + WATER_GAP;
      }
      placed.push(line);
      z += tall + WATER_GAP;
    }
    // Regions keep the dataset's order (most-starred first) for lists and the start point.
    this.regions.sort((a, b) => sources.indexOf(a.source) - sources.indexOf(b.source));
    this.regions.forEach((region, index) => {
      region.index = index;
      this.byId.set(region.source.id, region);
    });
    for (const island of this.islands) {
      island.regions = [];
      island.grid.fill(-1);
    }
    for (const region of this.regions) {
      const island = this.islands[region.island];
      island.regions.push(region.index);
      for (let dz = 0; dz < region.side; dz += 1) {
        for (let dx = 0; dx < region.side; dx += 1) island.grid[(region.bz0 - island.bz0 + dz) * island.w + (region.bx0 - island.bx0 + dx)] = region.index;
      }
    }

    // Bridges: along each row, and from every island up to whatever overlaps it in the row above.
    const span = (a0: number, a1: number, b0: number, b1: number) => ({ lo: Math.max(a0, b0), hi: Math.min(a1, b1) });
    const lines = (lo: number, hi: number) => (hi - lo >= 14 ? [lo + Math.round((hi - lo) * 0.28), lo + Math.round((hi - lo) * 0.72)] : [lo + Math.round((hi - lo) / 2)]);
    const overlapInto = 4;
    for (let r = 0; r < placed.length; r += 1) {
      const line = placed[r];
      for (let i = 0; i + 1 < line.length; i += 1) {
        const a = line[i];
        const b = line[i + 1];
        const s = span(a.bz0, a.bz0 + a.h, b.bz0, b.bz0 + b.h);
        if (s.hi < s.lo) continue;
        for (const j of lines(s.lo, s.hi)) this.bridges.push({ alongX: true, x0: (a.bx0 + a.w) * PITCH + ROAD - overlapInto, x1: b.bx0 * PITCH + overlapInto, z0: j * PITCH, z1: j * PITCH + ROAD });
      }
      if (r === 0) continue;
      for (const b of line) {
        let linked = false;
        for (let up = r - 1; up >= 0 && !linked; up -= 1) {
          for (const a of placed[up]) {
            const s = span(a.bx0, a.bx0 + a.w, b.bx0, b.bx0 + b.w);
            if (s.hi < s.lo) continue;
            // A bridge may not cross an island of a row in between.
            const blocked = placed.slice(up + 1, r).some((mid) => mid.some((m) => m.bx0 <= s.hi && m.bx0 + m.w >= s.lo));
            if (blocked) continue;
            for (const i of lines(s.lo, s.hi)) this.bridges.push({ alongX: false, x0: i * PITCH, x1: i * PITCH + ROAD, z0: (a.bz0 + a.h) * PITCH + ROAD - overlapInto, z1: b.bz0 * PITCH + overlapInto });
            linked = true;
          }
        }
      }
    }

    for (const island of this.islands) this.land.push(islandRect(island));
    for (const bridge of this.bridges) this.land.push(bridge);
    this.airfields = placeAirfields(this.islands, this.bridges);
    for (const field of this.airfields) this.land.push(field.rect);
    const pad = 400;
    this.bounds = {
      x0: Math.min(...this.land.map((r) => r.x0)) - pad,
      z0: Math.min(...this.land.map((r) => r.z0)) - pad,
      x1: Math.max(...this.land.map((r) => r.x1)) + pad,
      z1: Math.max(...this.land.map((r) => r.z1)) + pad,
    };
  }

  private addRegion(island: Island, source: RegionSource, bx0: number, bz0: number, side: number) {
    const centre = (side - 1) / 2;
    const plaza = { bx: bx0 + Math.floor(side / 2), bz: bz0 + Math.floor(side / 2) };
    const cells: { local: number; d: number }[] = [];
    for (let lz = 0; lz < side; lz += 1) {
      for (let lx = 0; lx < side; lx += 1) {
        const bx = bx0 + lx;
        const bz = bz0 + lz;
        if (isPark(bx, bz) || (bx === plaza.bx && bz === plaza.bz)) continue;
        cells.push({ local: lz * side + lx, d: (lx - centre) ** 2 + (lz - centre) ** 2 + hash2(bx, bz + LAYOUT_SEED) * 0.9 });
      }
    }
    cells.sort((a, b) => a.d - b.d);
    const order = new Int32Array(cells.length);
    const lotStart = new Int32Array(cells.length + 1);
    const posOf = new Int32Array(side * side).fill(-1);
    let total = 0;
    cells.forEach((cell, pos) => {
      order[pos] = cell.local;
      posOf[cell.local] = pos;
      lotStart[pos] = total;
      total += lotCount(bx0 + (cell.local % side), bz0 + Math.floor(cell.local / side));
    });
    lotStart[cells.length] = total;
    this.regions.push({ index: this.regions.length, source, island: island.index, bx0, bz0, side, capacity: total, built: Math.min(source.count, total), order, lotStart, posOf, plaza, filler: source.count === 0 || side <= 5 });
  }

  region(id: string) {
    return this.byId.get(id) ?? null;
  }

  islandOfBlock(bx: number, bz: number): Island | null {
    for (const island of this.islands) {
      if (bx >= island.bx0 && bx < island.bx0 + island.w && bz >= island.bz0 && bz < island.bz0 + island.h) return island;
    }
    return null;
  }

  regionOfBlock(bx: number, bz: number): Region | null {
    const island = this.islandOfBlock(bx, bz);
    if (!island) return null;
    const index = island.grid[(bz - island.bz0) * island.w + (bx - island.bx0)];
    return index >= 0 ? this.regions[index] : null;
  }

  /** The region under a point, treating each block's west and north roads as part of it. */
  regionAt(x: number, z: number): Region | null {
    return this.regionOfBlock(Math.floor(x / PITCH), Math.floor(z / PITCH));
  }

  /** The island under a point, or the nearest one. */
  islandAt(x: number, z: number): Island {
    let best = this.islands[0];
    let bestD = Infinity;
    for (const island of this.islands) {
      const r = islandRect(island);
      const dx = Math.max(r.x0 - x, 0, x - r.x1);
      const dz = Math.max(r.z0 - z, 0, z - r.z1);
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = island;
      }
    }
    return best;
  }

  /** First entry index and footprints of a lot block; null for parks, the plaza and open ground. */
  blockLots(region: Region, bx: number, bz: number): { start: number; lots: Footprint[] } | null {
    const lx = bx - region.bx0;
    const lz = bz - region.bz0;
    if (lx < 0 || lz < 0 || lx >= region.side || lz >= region.side) return null;
    const pos = region.posOf[lz * region.side + lx];
    if (pos < 0) return null;
    return { start: region.lotStart[pos], lots: lotsOfBlock(bx, bz) };
  }

  /** Where entry `index` of a region stands; null when the region is too small to give it a lot. */
  lotOf(region: Region, index: number): (Footprint & { bx: number; bz: number }) | null {
    if (index < 0 || index >= region.capacity) return null;
    let lo = 0;
    let hi = region.order.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (region.lotStart[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    const local = region.order[lo];
    const bx = region.bx0 + (local % region.side);
    const bz = region.bz0 + Math.floor(local / region.side);
    const lot = lotsOfBlock(bx, bz)[index - region.lotStart[lo]];
    return lot ? { ...lot, bx, bz } : null;
  }

  /** A parking spot on the street beside the region's plaza. */
  regionSpawn(region: Region) {
    return { x: region.plaza.bx * PITCH + ROAD / 2, z: region.plaza.bz * PITCH + ROAD + BLOCK / 2, heading: 0 };
  }

  /** A parking spot on the street beside an entry's building. */
  lotSpawn(region: Region, index: number) {
    const lot = this.lotOf(region, index);
    if (!lot) return null;
    const west = lot.x - (lot.bx * PITCH + ROAD) < BLOCK / 2;
    return { x: (west ? lot.bx : lot.bx + 1) * PITCH + ROAD / 2 + 2.6, z: lot.z - 6, heading: 0, lot };
  }

  /** Moves (x, z) to the nearest point that is on land, `margin` metres in from the water. */
  constrain(x: number, z: number, margin: number, out: { x: number; z: number }) {
    let bestD = Infinity;
    let bx = x;
    let bz = z;
    for (const r of this.land) {
      const cx = Math.max(r.x0 + margin, Math.min(r.x1 - margin, x));
      const cz = Math.max(r.z0 + margin, Math.min(r.z1 - margin, z));
      const d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < bestD) {
        bestD = d;
        bx = cx;
        bz = cz;
        if (d === 0) break;
      }
    }
    out.x = bx;
    out.z = bz;
    return bestD > 0;
  }
}

export function islandRect(island: Island): Rect {
  return { x0: island.bx0 * PITCH, z0: island.bz0 * PITCH, x1: (island.bx0 + island.w) * PITCH + ROAD, z1: (island.bz0 + island.h) * PITCH + ROAD };
}

export function regionRect(region: Region): Rect {
  return { x0: region.bx0 * PITCH, z0: region.bz0 * PITCH, x1: (region.bx0 + region.side) * PITCH + ROAD, z1: (region.bz0 + region.side) * PITCH + ROAD };
}
