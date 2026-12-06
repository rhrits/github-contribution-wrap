import { CanvasTexture, Color, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshLambertMaterial, RepeatWrapping, SRGBColorSpace, type WebGLRenderer } from "three";
import { hash2 } from "@/engine/rng";
import { shortName } from "../city-data";
import { BLOCK, PITCH, ROAD } from "../layout";
import type { OssEntry } from "../types";
import { LANGUAGE_TINT, type WorldData } from "../world-data";
import { CHUNK_BLOCKS, CHUNK_SIZE, isPark, type Region, type WorldMap } from "../world-map";
import { MeshBuilder, color, mixHex, type Shared } from "./common";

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
  regions: Region[];
  meshes: Mesh[];
  signs: Mesh | null;
  labels: Label[];
  page: Page | null;
  buildings: Building[];
  blockKeys: number[];
  trees: number[];
};

const blockKey = (bx: number, bz: number) => bx * 65536 + bz;
const chunkKey = (cx: number, cz: number) => cx * 65536 + cz;

/** 4×4 window cells; `lit` picks which panes glow. The first cell's corner stays plain for roofs and doors. */
function windowTextures(dark: boolean, seed: number) {
  const make = (emissive: boolean) => {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = emissive ? "#000000" : "#ffffff";
      ctx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 16; i += 1) {
        const lit = hash2(i * 13 + 5, seed % 977) < (dark ? 0.3 : 0.16);
        const x = (i % 4) * 32 + 9;
        const y = Math.floor(i / 4) * 32 + 7;
        if (emissive) ctx.fillStyle = lit ? "#ffd58a" : "#000000";
        else if (dark) ctx.fillStyle = lit ? "#ffe9a8" : "#3a4160";
        else ctx.fillStyle = lit ? "#fff2c2" : i % 3 === 0 ? "#93a3c4" : "#7f8fb3";
        ctx.fillRect(x, y, 15, 19);
        if (!emissive) {
          ctx.fillStyle = dark ? "rgba(0,0,0,0.25)" : "rgba(255,255,255,0.35)";
          ctx.fillRect(x, y + 9, 15, 1.5);
          ctx.fillRect(x + 7, y, 1.5, 19);
        }
      }
    }
    const texture = new CanvasTexture(canvas);
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.colorSpace = SRGBColorSpace;
    return texture;
  };
  return { map: make(false), emissive: dark ? make(true) : null };
}

/**
 * Streams the city around the player. The world is cut into chunks of 3×3 blocks; a chunk's buildings are one
 * merged mesh, its name signs a second one that samples a pooled atlas page. Chunks are built one per frame
 * once their region's shard has arrived, and disposed when the player leaves.
 */
export function createChunks(shared: Shared, world: WorldMap, data: WorldData, renderer: WebGLRenderer, radius: number) {
  const { palette, fonts, tier, seed } = shared;
  const group = new Group();
  const chunks = new Map<number, Chunk>();
  const byBlock = new Map<number, Building[]>();
  const paperWall = palette.dark ? "#4b4658" : "#f3ecdd";
  const white = new Color(1, 1, 1);
  const ink = color("#1f1a2e");
  const grass = mixHex(palette.dark ? "#2f5d3a" : "#8fc47a", palette.bg, 0.25);
  const slab = color(palette.dark ? "#f3ecdd" : "#1f1a2e");
  const doorTint: Record<OssEntry["kind"], Color> = { repo: color(palette.accents[0]), user: color(palette.accents[1]), org: color(palette.accents[3]) };

  const windows = windowTextures(palette.dark, seed);
  const wallMaterial = new MeshLambertMaterial({ map: windows.map, vertexColors: true });
  if (windows.emissive) {
    wallMaterial.emissiveMap = windows.emissive;
    wallMaterial.emissive = new Color("#ffcf8a");
    wallMaterial.emissiveIntensity = 0.6;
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
      let size = 24;
      const display = label.kind === "district" || label.kind === "news";
      const family = display ? fonts.sticker : fonts.mono;
      const fits = () => {
        ctx.font = `${display ? "400" : "700"} ${size}px ${family}, ui-monospace, monospace`;
        return ctx.measureText(content).width <= CELL_W - 16;
      };
      while (!fits() && size > 14) size -= 1;
      while (!fits() && content.length > 4) content = `${content.slice(0, -2)}…`;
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

  const build = (chunk: Chunk) => {
    const walls = new MeshBuilder();
    const signs = new MeshBuilder();
    const boards = new MeshBuilder();
    const labels: Label[] = [];

    const addSigns = (b: Building, label: Label, maxWidth: number, centreY: number) => {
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
        const y = Math.max(h / 2 + 3.4, Math.min(centreY, b.h - h / 2 - 0.3));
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
        walls.wall(b.x + nx * (b.hw + 0.06), 1.6, b.z + nz * (b.hd + 0.06), nx, nz, 2.6, 3.2, null, tint);
        walls.wall(b.x + nx * (b.hw + 0.1), 1.4, b.z + nz * (b.hd + 0.1), nx, nz, 1.8, 2.8, null, ink);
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

    for (let dz = 0; dz < CHUNK_BLOCKS; dz += 1) {
      for (let dx = 0; dx < CHUNK_BLOCKS; dx += 1) {
        const bx = chunk.cx * CHUNK_BLOCKS + dx;
        const bz = chunk.cz * CHUNK_BLOCKS + dz;
        if (!world.islandOfBlock(bx, bz)) continue;
        const region = world.regionOfBlock(bx, bz);
        const x0 = bx * PITCH + ROAD;
        const z0 = bz * PITCH + ROAD;
        const mx = x0 + BLOCK / 2;
        const mz = z0 + BLOCK / 2;
        const rnd = (n: number) => hash2(bx * 31 + n, bz * 17 + 3);
        const park = isPark(bx, bz);
        const scatter = (count: number, pines: number) => {
          let placed = 0;
          for (let n = 0; placed < count && n < count * 4; n += 1) {
            const tx = (rnd(n * 2 + 40) - 0.5) * (BLOCK - 6);
            const tz = (rnd(n * 2 + 41) - 0.5) * (BLOCK - 6);
            // Keep the cross paths and whatever stands in the middle clear.
            if (Math.abs(tx) < 3.5 || Math.abs(tz) < 3.5 || (tz < -5 && tz > -13 && Math.abs(tx) < 11)) continue;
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
          const wall = mixHex(tintHex, paperWall, 0.42 + noise * 0.34).multiplyScalar(0.9 + noise2 * 0.18);
          const top = wall.clone().multiplyScalar(0.7);
          const win = noise2;
          const variant = h < 13 ? 0 : Math.floor(noise * 4.99) % 4;
          if (house && h < 13) {
            const eave = h * 0.68;
            walls.box(b.x, b.z, b.hw, b.hd, 0, eave, wall, top, win);
            walls.gable(b.x, b.z, b.hw + 0.5, b.hd + 0.5, eave, h - eave, noise2 < 0.5, mixHex(tintHex, "#3a2a2a", 0.55), wall);
            if (noise > 0.5) walls.box(b.x + b.hw * 0.45, b.z - b.hd * 0.3, 0.5, 0.5, eave, h + 0.6, top, top);
          } else if (entry?.kind === "org" || variant === 2) {
            const podium = Math.max(7.6, Math.min(10, h * 0.32));
            walls.box(b.x, b.z, b.hw, b.hd, 0, podium, wall, top, win);
            const ox = (noise2 < 0.5 ? -1 : 1) * b.hw * 0.2;
            walls.box(b.x + ox, b.z, b.hw * 0.74, b.hd * 0.8, podium, h, wall.clone().multiplyScalar(0.94), top, win + 0.3);
            if (entry?.kind === "org") {
              const band = color(palette.accents[3]);
              walls.box(b.x + ox, b.z, b.hw * 0.74 + 0.3, b.hd * 0.8 + 0.3, h - 1.4, h - 0.2, band, band);
            }
          } else if (variant === 1) {
            const base = Math.max(7.6, h * 0.55);
            walls.box(b.x, b.z, b.hw, b.hd, 0, base, wall, top, win);
            walls.box(b.x, b.z, b.hw * 0.78, b.hd * 0.78, base, h * 0.84, wall.clone().multiplyScalar(0.95), top, win + 0.25);
            walls.box(b.x, b.z, b.hw * 0.52, b.hd * 0.52, h * 0.84, h, wall.clone().multiplyScalar(0.9), top, win + 0.5);
          } else if (variant === 3) {
            walls.box(b.x, b.z, b.hw, b.hd, 0, h, wall, top, win);
            walls.box(b.x - b.hw * 0.3, b.z + b.hd * 0.2, 0.16, 0.16, h, h + 5 + noise2 * 4, slab, slab);
            walls.box(b.x + b.hw * 0.35, b.z - b.hd * 0.3, 1, 0.8, h, h + 1.1, top, top.clone().multiplyScalar(0.8));
          } else {
            walls.box(b.x, b.z, b.hw, b.hd, 0, h, wall, top, win);
            if (h > 22) walls.box(b.x, b.z, b.hw * 0.62, b.hd * 0.62, h, h + 2.5 + noise * 3.5, wall.clone().multiplyScalar(0.9), top);
            else if (noise2 > 0.4) {
              // A water tank on legs and an air-conditioning unit.
              walls.box(b.x + b.hw * 0.4, b.z + b.hd * 0.35, 0.9, 0.9, h + 0.7, h + 2.2, top, top.clone().multiplyScalar(0.8));
              walls.box(b.x - b.hw * 0.35, b.z - b.hd * 0.3, 1.1, 0.7, h, h + 0.9, top, top.clone().multiplyScalar(0.8));
            }
          }
          if (entry) {
            addDoors(b, doorTint[entry.kind]);
            addSigns(b, { text: shortName(entry), kind: entry.kind }, 13, 6.2);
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
      }
    }

    if (!walls.empty) {
      const mesh = new Mesh(walls.build(true), wallMaterial);
      chunk.meshes.push(mesh);
      group.add(mesh);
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
    chunk.meshes = [];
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

  let scanClock = 0;
  let treeVersion = 0;
  let waitingOn: string | null = null;
  const keep = new Set<string>();

  const scan = (x: number, z: number) => {
    const c0x = Math.floor((x - radius) / CHUNK_SIZE);
    const c1x = Math.floor((x + radius) / CHUNK_SIZE);
    const c0z = Math.floor((z - radius) / CHUNK_SIZE);
    const c1z = Math.floor((z + radius) / CHUNK_SIZE);
    for (let cz = c0z; cz <= c1z; cz += 1) {
      for (let cx = c0x; cx <= c1x; cx += 1) {
        if (cx < 0 || cz < 0) continue;
        const key = chunkKey(cx, cz);
        if (chunks.has(key)) continue;
        const centre = { x: (cx + 0.5) * CHUNK_SIZE + ROAD / 2, z: (cz + 0.5) * CHUNK_SIZE + ROAD / 2 };
        if (distanceTo(centre, x, z) > radius || !hasLand(cx, cz)) continue;
        const regions: Region[] = [];
        for (let dz = 0; dz < CHUNK_BLOCKS; dz += 1) {
          for (let dx = 0; dx < CHUNK_BLOCKS; dx += 1) {
            const region = world.regionOfBlock(cx * CHUNK_BLOCKS + dx, cz * CHUNK_BLOCKS + dz);
            if (region && !regions.includes(region)) regions.push(region);
          }
        }
        for (const region of regions) void data.ensure(region.source.id);
        chunks.set(key, { key, cx, cz, x: centre.x, z: centre.z, built: false, regions, meshes: [], signs: null, labels: [], page: null, buildings: [], blockKeys: [], trees: [] });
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

  /** Call every frame with the player's position. Does at most one chunk build and one sign page per call. */
  const update = (dt: number, x: number, z: number, force = false) => {
    scanClock -= dt;
    if (scanClock <= 0 || force) {
      scanClock = 0.3;
      scan(x, z);
    }

    let next: Chunk | null = null;
    let nextD = Infinity;
    waitingOn = null;
    for (const chunk of chunks.values()) {
      if (chunk.built) continue;
      const d = distanceTo(chunk, x, z);
      const stalled = chunk.regions.find((region) => data.status(region.source.id) === "loading");
      if (stalled) {
        if (d < 120) waitingOn = stalled.source.title;
        continue;
      }
      if (d < nextD) {
        nextD = d;
        next = chunk;
      }
    }
    if (next) {
      build(next);
      if (next.trees.length) treeVersion += 1;
    }

    // Sign pages go to the nearest chunks; the furthest holder gives its page up when a nearer chunk needs one.
    let want: Chunk | null = null;
    let wantD = Infinity;
    let far: Chunk | null = null;
    let farD = -1;
    for (const chunk of chunks.values()) {
      if (!chunk.built || !chunk.signs) continue;
      const d = distanceTo(chunk, x, z);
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
      let page = pages.find((p) => p.owner === null) ?? null;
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
  };

  const dispose = () => {
    for (const chunk of chunks.values()) release(chunk);
    chunks.clear();
    byBlock.clear();
    wallMaterial.dispose();
    windows.map.dispose();
    windows.emissive?.dispose();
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
    setHeadlines(lines: string[]) {
      headlines = lines.length ? lines : DEFAULT_HEADLINES;
      drawNews();
    },
  };
}

export type Chunks = ReturnType<typeof createChunks>;
