import { CanvasTexture, Color, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, SRGBColorSpace, type WebGLRenderer } from "three";
import { hash2 } from "@/engine/rng";
import { shortName } from "../city-data";
import { BLOCK, PITCH, ROAD } from "../layout";
import type { OssEntry } from "../types";
import { LANGUAGE_TINT, type WorldData } from "../world-data";
import { CHUNK_BLOCKS, CHUNK_SIZE, isPark, type Region, type WorldMap } from "../world-map";
import { LANDMARK_NAME, createCityMaterial, createKit, landmarkOf, raise, raiseLandmark, styleOf, type LandmarkKind, type Plot, type Traits } from "./architecture";
import { hasRing } from "./boxing";
import { MeshBuilder, color, mixHex, type Shared } from "./common";
import { bench, bollards, busStop, litterBin, parkedCar, paveBlock } from "./streets";

export type Building = {
  id: string;
  entry: OssEntry | null;
  /** "news": a newsstand or billboard that opens the news board. "sign": a district sign, not enterable. */
  special: "news" | "sign" | null;
  region: number;
  /** Entry index within its region's shard, -1 for plain buildings. */
  index: number;
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
};

type LabelKind = OssEntry["kind"] | "district" | "news";
type Label = { text: string; kind: LabelKind };

const COLS = 5;
const ROWS = 17;
const CELL_W = 204;
const CELL_H = 40;
const PAGE_W = COLS * CELL_W;
const PAGE_H = ROWS * CELL_H;
const MAX_LABELS = COLS * ROWS;

const NEWS_COLS = 2;
const NEWS_ROWS = 4;
const NEWS_W = 512;
const NEWS_H = 128;

export const DEFAULT_HEADLINES = [
  "Stop at any newsstand for today's GitHub news",
  "Press Enter at a door to walk into a repository",
  "Press F to step out of the car and stroll",
  "Press M for the world map and fast travel",
  "Every building is a real repository or person",
  "Save places you like from any lobby",
  "The directory finds any address in the world",
  "Bridges join the islands. So does the map.",
];

type Page = { texture: CanvasTexture; material: MeshBasicMaterial; owner: Chunk | null };

type Chunk = {
  key: number;
  cx: number;
  cz: number;
  /** Centre, metres. */
  x: number;
  z: number;
  built: boolean;
  /** The build in progress: one block per step, so a chunk never costs a whole frame. */
  job: Generator<void, void, void> | null;
  regions: Region[];
  meshes: Mesh[];
  /** Street furniture, doors and rooftop extras: only drawn near the player. */
  detail: Mesh | null;
  signs: Mesh | null;
  labels: Label[];
  page: Page | null;
  buildings: Building[];
  blockKeys: number[];
  trees: number[];
};

const blockKey = (bx: number, bz: number) => bx * 65536 + bz;
const chunkKey = (cx: number, cz: number) => cx * 65536 + cz;

/**
 * Streams the city around the player. The world is cut into chunks of 3×3 blocks. A chunk is at most four
 * draw calls: its buildings (in the architecture of its island), the small things that only show nearby
 * (street furniture, doors, rooftops), its billboards, and its name signs on a pooled atlas page.
 * Chunks are built nearest first, a block at a time inside a per-frame time budget, once their region's
 * shard has arrived, and disposed when the player leaves.
 */
export function createChunks(shared: Shared, world: WorldMap, data: WorldData, renderer: WebGLRenderer, reach: number) {
  const { palette, fonts, tier } = shared;
  const rich = tier !== "low";
  const group = new Group();
  const chunks = new Map<number, Chunk>();
  const byBlock = new Map<number, Building[]>();
  const white = new Color(1, 1, 1);
  const ink = color("#1f1a2e");
  const grass = mixHex(palette.dark ? "#2f5d3a" : "#8fc47a", palette.bg, 0.25);
  const slab = color(palette.dark ? "#f3ecdd" : "#1f1a2e");
  const doorTint: Record<OssEntry["kind"], Color> = { repo: color(palette.accents[0]), user: color(palette.accents[1]), org: color(palette.accents[3]) };

  const city = createCityMaterial(shared, renderer.capabilities.getMaxAnisotropy());
  const wallMaterial = city.material;
  const kit = createKit(palette);
  const tints = new Map<string, Color>();
  const tintOf = (hex: string) => {
    let tint = tints.get(hex);
    if (!tint) {
      tint = color(hex);
      tints.set(hex, tint);
    }
    return tint;
  };
  const traits: Traits = { style: "tech", tint: white, noise: 0, noise2: 0, house: false, org: false, rich };

  // One landmark per island, on the park nearest its middle that has no boxing ring.
  const landmarks = new Map<number, LandmarkKind>();
  for (const island of world.islands) {
    let best = -1;
    let bestD = Infinity;
    for (let lz = 0; lz < island.h; lz += 1) {
      for (let lx = 0; lx < island.w; lx += 1) {
        const bx = island.bx0 + lx;
        const bz = island.bz0 + lz;
        const region = island.grid[lz * island.w + lx] >= 0 ? world.regions[island.grid[lz * island.w + lx]] : null;
        if (!region || !isPark(bx, bz) || (region.plaza.bx === bx && region.plaza.bz === bz) || hasRing(world, bx, bz)) continue;
        const d = (lx - (island.w - 1) / 2) ** 2 + (lz - (island.h - 1) / 2) ** 2;
        if (d < bestD) {
          bestD = d;
          best = blockKey(bx, bz);
        }
      }
    }
    if (best >= 0) landmarks.set(best, landmarkOf(island.id));
  }

  // Sign atlas pages: one scratch canvas, uploaded into whichever pooled texture is being (re)drawn.
  const scale = tier === "low" ? 0.75 : 1;
  const scratch = document.createElement("canvas");
  scratch.width = Math.round(PAGE_W * scale);
  scratch.height = Math.round(PAGE_H * scale);
  const pages: Page[] = [];
  const pageCount = tier === "low" ? 9 : 14;
  for (let i = 0; i < pageCount; i += 1) {
    const texture = new CanvasTexture(scratch);
    texture.colorSpace = SRGBColorSpace;
    texture.generateMipmaps = tier !== "low";
    texture.minFilter = tier === "low" ? LinearFilter : LinearMipmapLinearFilter;
    texture.anisotropy = tier === "low" ? 1 : 4;
    pages.push({ texture, material: new MeshBasicMaterial({ map: texture }), owner: null });
  }

  const cellUv = (index: number): [number, number, number, number] => {
    const col = index % COLS;
    const row = Math.floor(index / COLS);
    return [(col * CELL_W + 1) / PAGE_W, 1 - ((row + 1) * CELL_H - 1) / PAGE_H, ((col + 1) * CELL_W - 1) / PAGE_W, 1 - (row * CELL_H + 1) / PAGE_H];
  };

  const drawPage = (page: Page, labels: Label[]) => {
    const ctx = scratch.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = "#1f1a2e";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    const fills: Record<LabelKind, [string, string]> = {
      repo: ["#f3ecdd", "#1f1a2e"],
      org: [palette.accents[3], "#1f1a2e"],
      user: [palette.accents[1], "#1f1a2e"],
      district: [palette.accents[0], palette.onAccent],
      news: ["#1f1a2e", "#ffd23f"],
    };
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    labels.forEach((label, index) => {
      const x = (index % COLS) * CELL_W;
      const y = Math.floor(index / COLS) * CELL_H;
      const [fill, text] = fills[label.kind];
      ctx.fillStyle = fill;
      ctx.fillRect(x + 3, y + 3, CELL_W - 6, CELL_H - 6);
      ctx.fillStyle = text;
      let content = label.text;
      const display = label.kind === "district" || label.kind === "news";
      const family = display ? fonts.sticker : fonts.mono;
      const font = (size: number) => `${display ? "400" : "700"} ${size}px ${family}, ui-monospace, monospace`;
      // Measured once at full size: the type shrinks to fit, and past the smallest size the text is cut.
      const room = CELL_W - 16;
      ctx.font = font(24);
      const width = ctx.measureText(content).width;
      if (width > room) {
        const size = Math.max(14, Math.floor((24 * room) / width));
        ctx.font = font(size);
        const shrunk = (width * size) / 24;
        if (shrunk > room) content = `${content.slice(0, Math.max(4, Math.floor((content.length * room) / shrunk) - 1))}…`;
      }
      ctx.fillText(content, x + CELL_W / 2, y + CELL_H / 2 + 1);
    });
    page.texture.needsUpdate = true;
    // Upload now: the scratch canvas is about to be reused for the next page.
    renderer.initTexture(page.texture);
  };

  // Billboards: eight headline cells in one small texture shared by every billboard in the world.
  const newsCanvas = document.createElement("canvas");
  newsCanvas.width = NEWS_COLS * NEWS_W;
  newsCanvas.height = NEWS_ROWS * NEWS_H;
  const newsTexture = new CanvasTexture(newsCanvas);
  newsTexture.colorSpace = SRGBColorSpace;
  newsTexture.anisotropy = tier === "low" ? 1 : 4;
  const newsMaterial = new MeshBasicMaterial({ map: newsTexture });
  let headlines = DEFAULT_HEADLINES;

  const drawNews = () => {
    const ctx = newsCanvas.getContext("2d");
    if (!ctx) return;
    for (let i = 0; i < NEWS_COLS * NEWS_ROWS; i += 1) {
      const x = (i % NEWS_COLS) * NEWS_W;
      const y = Math.floor(i / NEWS_COLS) * NEWS_H;
      ctx.fillStyle = "#1f1a2e";
      ctx.fillRect(x, y, NEWS_W, NEWS_H);
      ctx.fillStyle = i % 2 === 0 ? palette.accents[0] : palette.accents[3];
      ctx.fillRect(x + 6, y + 6, NEWS_W - 12, 30);
      ctx.fillStyle = "#1f1a2e";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.font = `400 21px ${fonts.sticker}, system-ui, sans-serif`;
      ctx.fillText("GITHUB TODAY", x + 16, y + 22);
      ctx.fillStyle = "#fff7e6";
      ctx.font = `700 25px ${fonts.mono}, ui-monospace, monospace`;
      const words = (headlines[i % headlines.length] ?? "").split(/\s+/);
      const lines: string[] = [];
      let line = "";
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > NEWS_W - 32 && line) {
          lines.push(line);
          line = word;
        } else {
          line = next;
        }
      }
      if (line) lines.push(line);
      lines.slice(0, 2).forEach((text, row) => {
        let shown = text;
        while (ctx.measureText(shown).width > NEWS_W - 32 && shown.length > 4) shown = `${shown.slice(0, -2)}…`;
        ctx.fillText(shown, x + 16, y + 64 + row * 34);
      });
    }
    newsTexture.needsUpdate = true;
  };
  drawNews();

  const newsUv = (cell: number): [number, number, number, number] => {
    const col = cell % NEWS_COLS;
    const row = Math.floor(cell / NEWS_COLS) % NEWS_ROWS;
    return [col / NEWS_COLS, 1 - (row + 1) / NEWS_ROWS, (col + 1) / NEWS_COLS, 1 - row / NEWS_ROWS];
  };

  /* ---------------- building one chunk ---------------- */

  const treeEvery = tier === "low" ? 2 : 3;

  /** Builds a chunk in steps: each `next()` does one block, and the last one turns the result into meshes. */
  const build = function* (chunk: Chunk): Generator<void, void, void> {
    const walls = new MeshBuilder();
    const detail = new MeshBuilder();
    const signs = new MeshBuilder();
    const boards = new MeshBuilder();
    const labels: Label[] = [];

    const addSigns = (b: Building, label: Label, maxWidth: number, centreY: number, top = b.h) => {
      if (labels.length >= MAX_LABELS) return;
      const uv = cellUv(labels.length);
      labels.push(label);
      const faces: [number, number, number][] = [
        [0, 1, b.hw * 2],
        [0, -1, b.hw * 2],
        [1, 0, b.hd * 2],
        [-1, 0, b.hd * 2],
      ];
      for (const [nx, nz, width] of faces) {
        const w = Math.min(width * 0.94, maxWidth);
        if (w < 5) continue;
        const h = (w * CELL_H) / CELL_W;
        const y = Math.max(h / 2 + 3.4, Math.min(centreY, top - h / 2 - 0.3));
        signs.wall(b.x + nx * (b.hw + 0.16), y, b.z + nz * (b.hd + 0.16), nx, nz, w, h, uv, white);
      }
    };

    const addDoors = (b: Building, tint: Color) => {
      const faces: [number, number, number][] = [
        [0, 1, b.hw * 2],
        [0, -1, b.hw * 2],
        [1, 0, b.hd * 2],
        [-1, 0, b.hd * 2],
      ];
      for (const [nx, nz, width] of faces) {
        if (width < 5) continue;
        detail.wall(b.x + nx * (b.hw + 0.06), 1.6, b.z + nz * (b.hd + 0.06), nx, nz, 2.6, 3.2, null, tint);
        detail.wall(b.x + nx * (b.hw + 0.1), 1.4, b.z + nz * (b.hd + 0.1), nx, nz, 1.8, 2.8, null, ink);
      }
    };

    const register = (b: Building, bx: number, bz: number) => {
      chunk.buildings.push(b);
      const key = blockKey(bx, bz);
      const list = byBlock.get(key);
      if (list) list.push(b);
      else {
        byBlock.set(key, [b]);
        chunk.blockKeys.push(key);
      }
    };

    const tree = (x: number, z: number, s: number, pine: boolean) => chunk.trees.push(x, z, s, pine ? 1 : 0);
    /** Something solid that is not a building: a parked car, a shelter, part of a landmark. */
    const solid = (plot: Plot, id: string, region: number, bx: number, bz: number) => register({ id, entry: null, special: null, region, index: -1, ...plot }, bx, bz);

    for (let dz = 0; dz < CHUNK_BLOCKS; dz += 1) {
      for (let dx = 0; dx < CHUNK_BLOCKS; dx += 1) {
        if (dx || dz) yield;
        const bx = chunk.cx * CHUNK_BLOCKS + dx;
        const bz = chunk.cz * CHUNK_BLOCKS + dz;
        const island = world.islandOfBlock(bx, bz);
        if (!island) continue;
        const style = styleOf(island.id);
        paveBlock(kit, detail, bx, bz, {
          rich,
          signal: hash2(bx * 7 + 3, bz * 11 + 5) < (rich ? 0.3 : 0.16),
          west: world.islandOfBlock(bx - 1, bz) === island,
          north: world.islandOfBlock(bx, bz - 1) === island,
        });
        const region = world.regionOfBlock(bx, bz);
        const x0 = bx * PITCH + ROAD;
        const z0 = bz * PITCH + ROAD;
        const mx = x0 + BLOCK / 2;
        const mz = z0 + BLOCK / 2;
        const rnd = (n: number) => hash2(bx * 31 + n, bz * 17 + 3);
        const park = isPark(bx, bz);
        // The positions are mirrored in stalls.ts (`underTree`): keep the two in step.
        const scatter = (count: number, pines: number, clear: Plot[] | null = null) => {
          let placed = 0;
          for (let n = 0; placed < count && n < count * 4; n += 1) {
            const tx = (rnd(n * 2 + 40) - 0.5) * (BLOCK - 6);
            const tz = (rnd(n * 2 + 41) - 0.5) * (BLOCK - 6);
            // Keep the cross paths and whatever stands in the middle clear.
            if (Math.abs(tx) < 3.5 || Math.abs(tz) < 3.5 || (tz < -5 && tz > -13 && Math.abs(tx) < 11)) continue;
            if (clear && clear.some((plot) => Math.abs(mx + tx - plot.x) < plot.hw + 2 && Math.abs(mz + tz - plot.z) < plot.hd + 2)) continue;
            tree(mx + tx, mz + tz, 1 + rnd(n + 80) * 0.7, rnd(n + 120) < pines);
            placed += 1;
          }
        };

        if (!region) {
          walls.flat(mx, mz, BLOCK / 2 - 0.5, BLOCK / 2 - 0.5, 0.03, grass);
          scatter(tier === "low" ? 5 : 9, 0.6);
          continue;
        }

        if (bx === region.plaza.bx && bz === region.plaza.bz) {
          if (style === "eu") {
            walls.glow = -1;
            walls.flat(mx, mz, BLOCK / 2 - 0.5, BLOCK / 2 - 0.5, 0.03, kit.stone);
            walls.glow = 0;
          }
          bollards(kit, detail, mx, mz, rich);
          const sign: Building = { id: `s${region.index}`, entry: null, special: "sign", region: region.index, index: -1, x: mx, z: mz - 9, hw: 9, hd: 0.6, h: 8.5 };
          register(sign, bx, bz);
          walls.box(sign.x, sign.z, sign.hw, sign.hd, 0, sign.h, slab, slab);
          addSigns(sign, { text: region.source.title.toUpperCase(), kind: "district" }, 17, 6.4);
          const stand: Building = { id: `n${region.index}`, entry: null, special: "news", region: region.index, index: -1, x: mx + 11, z: mz + 9, hw: 3.4, hd: 2.6, h: 3.8 };
          register(stand, bx, bz);
          const kiosk = color(palette.accents[3]);
          walls.box(stand.x, stand.z, stand.hw, stand.hd, 0, stand.h, kiosk, kiosk.clone().multiplyScalar(0.8));
          walls.box(stand.x, stand.z, stand.hw + 0.8, stand.hd + 0.8, stand.h, stand.h + 0.35, color(palette.accents[0]), color(palette.accents[0]));
          addDoors(stand, ink);
          addSigns(stand, { text: "GITHUB TODAY", kind: "news" }, 6.4, 3);
          scatter(tier === "low" ? 3 : 6, 0.2);
          continue;
        }

        const landmark = park ? landmarks.get(blockKey(bx, bz)) : undefined;
        if (landmark) {
          const plots = raiseLandmark(kit, walls, landmark, mx, mz, style);
          plots.forEach((plot, n) => solid(plot, `l${bx}_${bz}_${n}`, region.index, bx, bz));
          // A name board on two posts by the north kerb.
          const plaque: Building = { id: `m${bx}_${bz}`, entry: null, special: "sign", region: region.index, index: -1, x: mx, z: mz - BLOCK / 2 + 2.4, hw: 3.2, hd: 0.3, h: 5 };
          register(plaque, bx, bz);
          for (const sx of [-2.8, 2.8]) walls.box(mx + sx, plaque.z, 0.2, 0.2, 0, 3.3, slab, slab);
          walls.box(mx, plaque.z, plaque.hw, plaque.hd, 3.3, plaque.h, slab, slab);
          addSigns(plaque, { text: LANDMARK_NAME[landmark].toUpperCase(), kind: "district" }, 6.2, 4.1);
          scatter(tier === "low" ? 5 : 9, 0.35, plots);
          continue;
        }

        if (park) {
          const board: Building = { id: `b${bx}_${bz}`, entry: null, special: "news", region: region.index, index: -1, x: mx, z: mz - 9, hw: 6.2, hd: 0.3, h: 8.6 };
          register(board, bx, bz);
          const post = color(palette.dark ? "#8b8798" : "#3a3644");
          walls.box(mx - 5.4, board.z, 0.25, 0.25, 0, 5.2, post, post);
          walls.box(mx + 5.4, board.z, 0.25, 0.25, 0, 5.2, post, post);
          walls.box(mx, board.z, 6.2, 0.22, 5.2, 8.6, ink, ink);
          const uv = newsUv(Math.floor(rnd(7) * 8));
          boards.wall(mx, 6.9, board.z + 0.26, 0, 1, 12, 3, uv, white);
          boards.wall(mx, 6.9, board.z - 0.26, 0, -1, 12, 3, newsUv(Math.floor(rnd(9) * 8)), white);
          scatter(tier === "low" ? 7 : 12, 0.35);
          continue;
        }

        const block = world.blockLots(region, bx, bz);
        if (!block) continue;
        const rows = data.peek(region.source.id);
        const plain = region.filler || !rows;
        const hi = rows && rows.length ? Math.log(Math.max(2, rows[0].count)) : 1;
        const lo = rows && region.built > 0 ? Math.log(Math.max(1, rows[Math.min(rows.length, region.built) - 1].count)) : 0;
        let made = 0;
        block.lots.forEach((lot, slot) => {
          const index = block.start + slot;
          const entry = rows && index < region.built ? (rows[index] ?? null) : null;
          if (!entry && !plain) return;
          made += 1;
          const noise = hash2(index * 17 + 3, region.index * 131 + 7);
          const noise2 = hash2(index * 29 + 11, region.index * 37 + 5);
          const rank = entry ? Math.max(0, Math.min(1, (Math.log(Math.max(1, entry.count)) - lo) / Math.max(0.001, hi - lo))) : noise * 0.3;
          const house = entry ? entry.kind === "user" : noise2 < 0.5;
          const footprint = Math.min(lot.hw, lot.hd);
          let h = house ? 6.5 + 26 * Math.pow(rank, 1.4) + noise * 3 : 9 + 44 * Math.pow(rank, 1.3) + noise * 4;
          if (footprint > 7) h *= 1.12;
          const b: Building = { id: `${region.index}:${index}`, entry, special: null, region: region.index, index: entry ? index : -1, x: lot.x, z: lot.z, hw: lot.hw, hd: lot.hd, h };
          register(b, bx, bz);

          const tintHex = entry && entry.kind === "repo" ? (LANGUAGE_TINT[entry.lang] ?? region.source.tint) : region.source.tint;
          traits.style = style;
          traits.tint = tintOf(tintHex);
          traits.noise = noise;
          traits.noise2 = noise2;
          traits.house = house;
          traits.org = entry?.kind === "org";
          const facade = raise(kit, walls, detail, b, traits);
          if (entry) {
            addDoors(b, doorTint[entry.kind]);
            addSigns(b, { text: shortName(entry), kind: entry.kind }, 13, 6.2, facade);
          }
        });

        if (!made) {
          walls.flat(mx, mz, BLOCK / 2 - 0.5, BLOCK / 2 - 0.5, 0.03, grass);
          scatter(tier === "low" ? 4 : 8, 0.5);
          continue;
        }
        // Street trees along the kerb.
        for (let k = 0; k < treeEvery; k += 1) {
          const t = ((k + 0.5) / treeEvery) * BLOCK + (rnd(k) - 0.5) * 3;
          tree(x0 + t, z0 + 1.3, 0.75 + rnd(k + 10) * 0.4, false);
          tree(x0 + t, z0 + BLOCK - 1.3, 0.75 + rnd(k + 14) * 0.4, false);
          tree(x0 + 1.3, z0 + t, 0.75 + rnd(k + 18) * 0.4, false);
          tree(x0 + BLOCK - 1.3, z0 + t, 0.75 + rnd(k + 22) * 0.4, false);
        }
        // Pavement furniture sits in the gaps the kerb trees and the stalls (stalls.ts `SLOTS`) leave free.
        if (rnd(60) < 0.45) {
          const paint = kit.cars[Math.floor(rnd(61) * kit.cars.length) % kit.cars.length];
          solid(parkedCar(kit, detail, x0 + (rich ? 11.7 : 22), z0 + 1.5, true, paint, rnd(65) < 0.5 ? 1 : -1), `c${bx}_${bz}`, region.index, bx, bz);
        }
        if (rich) {
          if (rnd(62) < 0.22) solid(busStop(kit, detail, x0 + 32.4, z0 + BLOCK - 1.9, 1, kit.awnings[Math.floor(rnd(66) * kit.awnings.length) % kit.awnings.length]), `t${bx}_${bz}`, region.index, bx, bz);
          else if (rnd(63) < 0.5) {
            bench(kit, detail, x0 + 32.2, z0 + BLOCK - 2.2, 1);
            litterBin(kit, detail, x0 + 34.2, z0 + BLOCK - 2.2);
          }
          if (rnd(64) < 0.5) litterBin(kit, detail, x0 + 2.2, z0 + 11.7);
        }
      }
    }

    yield;
    if (!walls.empty) {
      const mesh = new Mesh(walls.build(true, true), wallMaterial);
      chunk.meshes.push(mesh);
      group.add(mesh);
    }
    if (!detail.empty) {
      chunk.detail = new Mesh(detail.build(true, true), wallMaterial);
      chunk.detail.visible = false;
      chunk.meshes.push(chunk.detail);
      group.add(chunk.detail);
    }
    if (!boards.empty) {
      const mesh = new Mesh(boards.build(false), newsMaterial);
      chunk.meshes.push(mesh);
      group.add(mesh);
    }
    if (!signs.empty) {
      chunk.signs = new Mesh(signs.build(false), pages[0].material);
      chunk.signs.visible = false;
      chunk.meshes.push(chunk.signs);
      group.add(chunk.signs);
    }
    chunk.labels = labels;
    chunk.built = true;
  };

  const release = (chunk: Chunk) => {
    for (const mesh of chunk.meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    for (const key of chunk.blockKeys) byBlock.delete(key);
    if (chunk.page) chunk.page.owner = null;
    chunk.page = null;
    chunk.job = null;
    chunk.meshes = [];
    chunk.detail = null;
    chunk.signs = null;
    chunk.buildings = [];
    chunk.blockKeys = [];
  };

  /* ---------------- streaming ---------------- */

  const hasLand = (cx: number, cz: number) => {
    for (let dz = 0; dz < CHUNK_BLOCKS; dz += 1) {
      for (let dx = 0; dx < CHUNK_BLOCKS; dx += 1) {
        if (world.islandOfBlock(cx * CHUNK_BLOCKS + dx, cz * CHUNK_BLOCKS + dz)) return true;
      }
    }
    return false;
  };

  const distanceTo = (chunk: { x: number; z: number }, x: number, z: number) => {
    const half = CHUNK_SIZE / 2;
    return Math.hypot(Math.max(0, Math.abs(x - chunk.x) - half), Math.max(0, Math.abs(z - chunk.z) - half));
  };

  /** Per-frame time for building, in milliseconds, and how far out details and readable signs go. */
  const buildBudget = rich ? 5 : 3.5;
  const detailRange = rich ? 150 : 100;
  const signRange = rich ? 230 : 170;
  /** Share of `radius` in use: the engine shrinks it when the frame rate sags. */
  let range = 1;
  let scanClock = 0;
  let treeVersion = 0;
  let waitingOn: string | null = null;
  const keep = new Set<string>();

  const centre = { x: 0, z: 0 };
  const scan = (x: number, z: number) => {
    const radius = reach * range;
    const c0x = Math.floor((x - radius) / CHUNK_SIZE);
    const c1x = Math.floor((x + radius) / CHUNK_SIZE);
    const c0z = Math.floor((z - radius) / CHUNK_SIZE);
    const c1z = Math.floor((z + radius) / CHUNK_SIZE);
    for (let cz = c0z; cz <= c1z; cz += 1) {
      for (let cx = c0x; cx <= c1x; cx += 1) {
        if (cx < 0 || cz < 0) continue;
        const key = chunkKey(cx, cz);
        if (chunks.has(key)) continue;
        centre.x = (cx + 0.5) * CHUNK_SIZE + ROAD / 2;
        centre.z = (cz + 0.5) * CHUNK_SIZE + ROAD / 2;
        if (distanceTo(centre, x, z) > radius || !hasLand(cx, cz)) continue;
        const regions: Region[] = [];
        for (let dz = 0; dz < CHUNK_BLOCKS; dz += 1) {
          for (let dx = 0; dx < CHUNK_BLOCKS; dx += 1) {
            const region = world.regionOfBlock(cx * CHUNK_BLOCKS + dx, cz * CHUNK_BLOCKS + dz);
            if (region && !regions.includes(region)) regions.push(region);
          }
        }
        for (const region of regions) void data.ensure(region.source.id);
        chunks.set(key, { key, cx, cz, x: centre.x, z: centre.z, built: false, job: null, regions, meshes: [], detail: null, signs: null, labels: [], page: null, buildings: [], blockKeys: [], trees: [] });
      }
    }
    let dropped = false;
    keep.clear();
    for (const chunk of chunks.values()) {
      if (distanceTo(chunk, x, z) > radius + 70) {
        release(chunk);
        chunks.delete(chunk.key);
        dropped = dropped || chunk.trees.length > 0;
        continue;
      }
      for (const region of chunk.regions) keep.add(region.source.id);
    }
    if (dropped) treeVersion += 1;
    data.evict(keep);
  };

  const stalledOn = (chunk: Chunk) => {
    for (const region of chunk.regions) if (data.status(region.source.id) === "loading") return region;
    return null;
  };

  /**
   * Call every frame with the player's position. Draws at most one sign page, then spends what is left of
   * the frame's build budget on the nearest unbuilt chunks. `force` (the start, a fast travel) also sees
   * the nearest chunk through to the end.
   */
  const update = (dt: number, x: number, z: number, force = false) => {
    const deadline = performance.now() + (force ? 30 : buildBudget);
    scanClock -= dt;
    if (scanClock <= 0 || force) {
      scanClock = 0.3;
      scan(x, z);
    }

    // Sign pages go to the nearest chunks; the furthest holder gives its page up when a nearer chunk needs one.
    let want: Chunk | null = null;
    let wantD = signRange;
    let far: Chunk | null = null;
    let farD = -1;
    for (const chunk of chunks.values()) {
      if (!chunk.built) continue;
      const d = distanceTo(chunk, x, z);
      if (chunk.detail) chunk.detail.visible = d < detailRange;
      if (!chunk.signs) continue;
      if (chunk.page) {
        if (d > farD) {
          farD = d;
          far = chunk;
        }
      } else if (d < wantD) {
        wantD = d;
        want = chunk;
      }
    }
    if (want && want.signs) {
      let page: Page | null = null;
      for (const candidate of pages) {
        if (candidate.owner === null) {
          page = candidate;
          break;
        }
      }
      if (!page && far && far.page && farD > wantD + 30) {
        page = far.page;
        far.page = null;
        if (far.signs) far.signs.visible = false;
      }
      if (page) {
        page.owner = want;
        want.page = page;
        want.signs.material = page.material;
        want.signs.visible = true;
        drawPage(page, want.labels);
      }
    }

    let finished = false;
    do {
      let next: Chunk | null = null;
      let nextD = Infinity;
      waitingOn = null;
      for (const chunk of chunks.values()) {
        if (chunk.built) continue;
        const d = distanceTo(chunk, x, z);
        const stalled = stalledOn(chunk);
        if (stalled) {
          if (d < 120) waitingOn = stalled.source.title;
          continue;
        }
        if (d < nextD) {
          nextD = d;
          next = chunk;
        }
      }
      if (!next) break;
      if (!next.job) next.job = build(next);
      if (next.job.next().done) {
        next.job = null;
        finished = true;
        if (next.trees.length) treeVersion += 1;
      }
    } while (performance.now() < deadline || (force && !finished));
  };

  const dispose = () => {
    for (const chunk of chunks.values()) release(chunk);
    chunks.clear();
    byBlock.clear();
    city.dispose();
    newsMaterial.dispose();
    newsTexture.dispose();
    for (const page of pages) {
      page.material.dispose();
      page.texture.dispose();
    }
  };
  shared.bin.add({ dispose });

  return {
    group,
    update,
    /** Buildings standing on a block, if its chunk is built. */
    blockBuildings: (bx: number, bz: number): Building[] | undefined => byBlock.get(blockKey(bx, bz)),
    /** Changes whenever the set of trees to draw changed. */
    get treeVersion() {
      return treeVersion;
    },
    /** Title of a nearby region whose shard is still downloading. */
    get waitingOn() {
      return waitingOn;
    },
    get stats() {
      let buildings = 0;
      let built = 0;
      for (const chunk of chunks.values()) {
        buildings += chunk.buildings.length;
        if (chunk.built) built += 1;
      }
      return { chunks: chunks.size, built, buildings, pages: pages.filter((p) => p.owner).length };
    },
    forEachTree(visit: (x: number, z: number, s: number, pine: boolean) => void) {
      for (const chunk of chunks.values()) {
        for (let i = 0; i < chunk.trees.length; i += 4) visit(chunk.trees[i], chunk.trees[i + 1], chunk.trees[i + 2], chunk.trees[i + 3] === 1);
      }
    },
    /** True when the chunk under a point is built (or there is nothing to build there). */
    readyAt(x: number, z: number) {
      const chunk = chunks.get(chunkKey(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)));
      return chunk ? chunk.built : false;
    },
    /** Fonts arrived late: redraw every page in use. */
    refreshSigns() {
      for (const page of pages) if (page.owner) drawPage(page, page.owner.labels);
      drawNews();
    },
    /** How dark the sky is, 0 to 1: windows, lamps and shopfronts light up with it. */
    setNight(dark: number) {
      city.night.value = Math.max(0, Math.min(1, dark));
    },
    /** Scales the streaming radius (1 = full); chunks beyond it are dropped at the next scan. */
    setRange(scale: number) {
      range = Math.max(0.5, Math.min(1, scale));
    },
    /** The landmark standing on a park block, if any. */
    landmarkAt: (bx: number, bz: number): LandmarkKind | undefined => landmarks.get(blockKey(bx, bz)),
    setHeadlines(lines: string[]) {
      headlines = lines.length ? lines : DEFAULT_HEADLINES;
      drawNews();
    },
  };
}

export type Chunks = ReturnType<typeof createChunks>;
