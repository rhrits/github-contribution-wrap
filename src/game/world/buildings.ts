import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";
import { hash2 } from "@/engine/rng";
import { MONTH_SHORT } from "@/lib/wrap/stats";
import { shortName } from "../city-data";
import { BLOCKS_X, BLOCKS_Z, PITCH, type Lot, type Park } from "../layout";
import type { DistrictSpec, OssEntry } from "../types";
import { color, mixHex, type Shared } from "./common";

export type Building = {
  id: number;
  month: number;
  entry: OssEntry | null;
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
};

const ATLAS = 2048;
const CELL_W = 256;
const CELL_H = 51;
const ATLAS_COLS = ATLAS / CELL_W;
const ATLAS_ROWS = Math.floor(ATLAS / CELL_H);
const FLOOR = 3.4;

type Label = { text: string; kind: OssEntry["kind"] | "district" };

class MeshBuilder {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  /** A wall-like quad centred at (cx, cy, cz) facing the horizontal normal (nx, nz). */
  wall(cx: number, cy: number, cz: number, nx: number, nz: number, width: number, height: number, uv: [number, number, number, number], tint: Color) {
    const rx = nz;
    const rz = -nx;
    const hw = width / 2;
    const hh = height / 2;
    const base = this.positions.length / 3;
    this.positions.push(
      cx - rx * hw, cy - hh, cz - rz * hw,
      cx + rx * hw, cy - hh, cz + rz * hw,
      cx + rx * hw, cy + hh, cz + rz * hw,
      cx - rx * hw, cy + hh, cz - rz * hw,
    );
    for (let i = 0; i < 4; i += 1) {
      this.normals.push(nx, 0, nz);
      this.colors.push(tint.r, tint.g, tint.b);
    }
    this.uvs.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  roof(x: number, z: number, hw: number, hd: number, y: number, tint: Color) {
    const base = this.positions.length / 3;
    this.positions.push(x - hw, y, z + hd, x + hw, y, z + hd, x + hw, y, z - hd, x - hw, y, z - hd);
    for (let i = 0; i < 4; i += 1) {
      this.normals.push(0, 1, 0);
      this.colors.push(tint.r, tint.g, tint.b);
      // A blank corner of the window texture.
      this.uvs.push(0.02, 0.02);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  box(x: number, z: number, hw: number, hd: number, y0: number, y1: number, side: Color, top: Color) {
    const h = y1 - y0;
    const cy = (y0 + y1) / 2;
    const floors = Math.max(1, Math.round(h / FLOOR)) / 2;
    const bays = (width: number) => Math.max(1, Math.round(width / FLOOR)) / 2;
    this.wall(x, cy, z + hd, 0, 1, hw * 2, h, [0, 0, bays(hw * 2), floors], side);
    this.wall(x, cy, z - hd, 0, -1, hw * 2, h, [0, 0, bays(hw * 2), floors], side);
    this.wall(x + hw, cy, z, 1, 0, hd * 2, h, [0, 0, bays(hd * 2), floors], side);
    this.wall(x - hw, cy, z, -1, 0, hd * 2, h, [0, 0, bays(hd * 2), floors], side);
    this.roof(x, z, hw, hd, y1, top);
  }

  build(withColors: boolean) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
    if (withColors) geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    return geometry;
  }
}

/** 2×2 windows per tile; multiplied with the wall colour, so the frame stays white. */
function windowTexture(dark: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 64, 64);
    const panes = dark ? ["#ffe9a8", "#3a4160", "#3a4160", "#ffd98a"] : ["#7f8fb3", "#93a3c4", "#fff2c2", "#7f8fb3"];
    panes.forEach((pane, i) => {
      ctx.fillStyle = pane;
      ctx.fillRect(9 + (i % 2) * 32, 8 + Math.floor(i / 2) * 32, 14, 18);
    });
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * Every building in the city is one merged mesh, and every name sign is a quad in a second
 * merged mesh that samples one shared atlas: two draw calls for the whole skyline.
 */
export function createBuildings(shared: Shared, lots: Lot[], parks: Park[], districts: DistrictSpec[]) {
  const { palette, bin, fonts, tier, seed } = shared;
  const paperWall = palette.dark ? "#4b4658" : "#f3ecdd";
  const buildings: Building[] = [];
  const byBlock: Building[][] = Array.from({ length: BLOCKS_X * BLOCKS_Z }, () => []);
  const walls = new MeshBuilder();
  const signs = new MeshBuilder();
  const labels: Label[] = [];
  const white = new Color(1, 1, 1);

  const cellUv = (index: number): [number, number, number, number] => {
    const col = index % ATLAS_COLS;
    const row = Math.floor(index / ATLAS_COLS);
    return [(col * CELL_W + 1) / ATLAS, 1 - ((row + 1) * CELL_H - 1) / ATLAS, ((col + 1) * CELL_W - 1) / ATLAS, 1 - (row * CELL_H + 1) / ATLAS];
  };

  const addSigns = (b: Building, label: Label, maxWidth: number, centreY: number) => {
    if (labels.length >= ATLAS_COLS * ATLAS_ROWS) return;
    const uv = cellUv(labels.length);
    labels.push(label);
    const faces: [number, number, number][] = [
      [0, 1, b.hw * 2],
      [0, -1, b.hw * 2],
      [1, 0, b.hd * 2],
      [-1, 0, b.hd * 2],
    ];
    for (const [nx, nz, width] of faces) {
      const w = Math.min(width * 0.92, maxWidth);
      if (w < 6) continue;
      const h = (w * CELL_H) / CELL_W;
      const y = Math.min(centreY, b.h - h / 2 - 0.4);
      signs.wall(b.x + nx * (b.hw + 0.14), y, b.z + nz * (b.hd + 0.14), nx, nz, w, h, uv, white);
    }
  };

  const ranges = districts.map((district) => {
    const counts = district.entries.filter((entry): entry is OssEntry => entry !== null).map((entry) => Math.log(Math.max(1, entry.count)));
    return counts.length ? { min: Math.min(...counts), max: Math.max(...counts) } : { min: 0, max: 1 };
  });

  for (const lot of lots) {
    const district = districts[lot.month];
    const entry = district?.entries[lot.slot] ?? null;
    const range = ranges[lot.month] ?? { min: 0, max: 1 };
    const noise = hash2(lot.id * 17 + 3, seed);
    const rank = entry ? (Math.log(Math.max(1, entry.count)) - range.min) / Math.max(0.001, range.max - range.min) : noise * 0.35;
    const h = (lot.big ? 13 : 9) + (lot.big ? 40 : 30) * Math.pow(Math.max(0, Math.min(1, rank)), 1.25) + noise * 3;
    const building: Building = { id: buildings.length, month: lot.month, entry, x: lot.x, z: lot.z, hw: lot.hw, hd: lot.hd, h };
    buildings.push(building);
    byBlock[lot.blockZ * BLOCKS_X + lot.blockX].push(building);

    const wall = mixHex(district?.tint ?? "#888888", paperWall, 0.5 + noise * 0.3).multiplyScalar(0.92 + hash2(lot.id, seed + 9) * 0.16);
    const top = wall.clone().multiplyScalar(0.72);
    walls.box(lot.x, lot.z, lot.hw, lot.hd, 0, h, wall, top);
    // A stepped crown on the towers breaks up the box silhouettes.
    if (h > 26) walls.box(lot.x, lot.z, lot.hw * 0.62, lot.hd * 0.62, h, h + 3 + noise * 4, wall.clone().multiplyScalar(0.9), top);
    if (entry) addSigns(building, { text: shortName(entry), kind: entry.kind }, 15, 7.2);
  }

  for (const park of parks) {
    const district = districts[park.month];
    const building: Building = { id: buildings.length, month: park.month, entry: null, x: park.x, z: park.z - 9, hw: 9, hd: 0.6, h: 8.5 };
    buildings.push(building);
    const blockX = Math.floor(park.x / PITCH);
    const blockZ = Math.floor(park.z / PITCH);
    byBlock[blockZ * BLOCKS_X + blockX].push(building);
    const slab = color(palette.dark ? "#f3ecdd" : "#1f1a2e");
    walls.box(building.x, building.z, building.hw, building.hd, 0, building.h, slab, slab);
    addSigns(building, { text: `${MONTH_SHORT[park.month]} · ${district?.title ?? ""}`.toUpperCase(), kind: "district" }, 17, 6.4);
  }

  const group = new Group();
  const wallMaterial = new MeshLambertMaterial({ map: windowTexture(palette.dark), vertexColors: true });
  group.add(new Mesh(walls.build(true), wallMaterial));

  const atlasCanvas = document.createElement("canvas");
  atlasCanvas.width = ATLAS;
  atlasCanvas.height = ATLAS;
  const atlas = new CanvasTexture(atlasCanvas);
  atlas.colorSpace = SRGBColorSpace;
  atlas.generateMipmaps = tier !== "low";
  atlas.minFilter = tier === "low" ? LinearFilter : LinearMipmapLinearFilter;
  atlas.anisotropy = tier === "low" ? 1 : 4;

  const drawAtlas = () => {
    const ctx = atlasCanvas.getContext("2d");
    if (!ctx) return;
    const ink = "#1f1a2e";
    const fills: Record<Label["kind"], [string, string]> = {
      repo: ["#f3ecdd", ink],
      org: [palette.accents[3], ink],
      user: [palette.accents[1], ink],
      district: [palette.accents[0], palette.onAccent],
    };
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    labels.forEach((label, index) => {
      const x = (index % ATLAS_COLS) * CELL_W;
      const y = Math.floor(index / ATLAS_COLS) * CELL_H;
      const [fill, text] = fills[label.kind];
      ctx.fillStyle = ink;
      ctx.fillRect(x, y, CELL_W, CELL_H);
      ctx.fillStyle = fill;
      ctx.fillRect(x + 3, y + 3, CELL_W - 6, CELL_H - 6);
      ctx.fillStyle = text;
      let content = label.text;
      let size = 30;
      const family = label.kind === "district" ? fonts.sticker : fonts.mono;
      const weight = label.kind === "district" ? "400" : "700";
      const fits = () => {
        ctx.font = `${weight} ${size}px ${family}, ui-monospace, monospace`;
        return ctx.measureText(content).width <= CELL_W - 20;
      };
      while (!fits() && size > 17) size -= 1;
      while (!fits() && content.length > 4) content = `${content.slice(0, -2)}…`;
      ctx.fillText(content, x + CELL_W / 2, y + CELL_H / 2 + 1);
    });
    atlas.needsUpdate = true;
  };
  drawAtlas();

  const signMaterial = new MeshBasicMaterial({ map: atlas });
  group.add(new Mesh(signs.build(false), signMaterial));
  bin.addTree(group);

  return { group, buildings, byBlock, refreshSigns: drawAtlas };
}
