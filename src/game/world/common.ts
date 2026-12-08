import { BufferGeometry, Color, Float32BufferAttribute, type Material, type Mesh, type Object3D, type Texture } from "three";
import type { Palette } from "@/engine/palettes";
import type { CanvasFonts } from "@/lib/fonts";
import type { QualityTier } from "../types";

/** Collects GPU resources so dispose() can free all of them exactly once. */
export class Bin {
  private items = new Set<{ dispose(): void }>();

  add<T extends { dispose(): void }>(item: T): T {
    this.items.add(item);
    return item;
  }

  /** Registers every geometry, material and texture under `root`. */
  addTree(root: Object3D) {
    root.traverse((node) => {
      const mesh = node as Mesh;
      if (mesh.geometry) this.add(mesh.geometry as BufferGeometry);
      const material = mesh.material as Material | Material[] | undefined;
      if (!material) return;
      for (const m of Array.isArray(material) ? material : [material]) {
        this.add(m);
        const maps = m as Material & { map?: Texture | null; emissiveMap?: Texture | null };
        if (maps.map) this.add(maps.map);
        if (maps.emissiveMap) this.add(maps.emissiveMap);
      }
    });
  }

  dispose() {
    for (const item of this.items) item.dispose();
    this.items.clear();
  }
}

/** Parses "#rrggbb" or "rgba(...)" palette strings (alpha ignored). */
export function color(value: string) {
  const rgba = value.match(/rgba?\(([^)]+)\)/);
  if (rgba) {
    const [r, g, b] = rgba[1].split(",").map((part) => Number(part.trim()));
    return new Color().setRGB(r / 255, g / 255, b / 255, "srgb");
  }
  return new Color(value);
}

export function mixHex(a: string, b: string, t: number) {
  return color(a).lerp(color(b), t);
}

export function cssOf(value: Color) {
  return `#${value.getHexString()}`;
}

/** Per-engine resources every world module receives. */
export type Shared = {
  bin: Bin;
  palette: Palette;
  fonts: CanvasFonts;
  tier: QualityTier;
  reducedMotion: boolean;
  seed: number;
};

export type Season = "snow" | "petals" | "sun" | "rain" | "leaves";

export const SEASON_OF_MONTH: Season[] = ["snow", "snow", "petals", "petals", "petals", "sun", "rain", "rain", "leaves", "leaves", "leaves", "snow"];

export const SEASON_LABEL: Record<Season, string> = {
  snow: "Snow",
  petals: "Blossom",
  sun: "Sunshine",
  rain: "Monsoon",
  leaves: "Falling leaves",
};

/** Height of one storey, and the width of one window bay. */
export const FLOOR = 3.4;
/** The window textures are this many panes across and up. */
export const WINDOW_CELLS = 8;
/** UV of a spot in the window texture that is plain wall (and unlit at night). */
const BLANK_U = 0.012;
const BLANK_V = 0.012;

/** Accumulates quads into one indexed geometry: positions, normals, UVs and vertex colours. */
export class MeshBuilder {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  colors: number[] = [];
  indices: number[] = [];
  /** Two floats per vertex for the city material: glow, then -1 plain / 0 windows / 1 glass. */
  fx: number[] = [];
  /**
   * Glow of every quad added from now on: 0 none, up to 1 lit by night only (street lamps), 1 to 2 always
   * lit (neon, signals), -1 cobbled paving.
   */
  glow = 0;
  /** Windowed walls added from now on use the curtain-wall glass texture. */
  glass = false;

  get empty() {
    return this.indices.length === 0;
  }

  /** Four corners (x, y, z each), anticlockwise seen from the side the normal points to. */
  quad(p: number[], nx: number, ny: number, nz: number, uv: [number, number, number, number] | null, tint: Color) {
    const base = this.positions.length / 3;
    const kind = uv ? (this.glass ? 1 : 0) : -1;
    for (let i = 0; i < 12; i += 1) this.positions.push(p[i]);
    for (let i = 0; i < 4; i += 1) {
      this.normals.push(nx, ny, nz);
      this.colors.push(tint.r, tint.g, tint.b);
      this.fx.push(this.glow, kind);
    }
    if (uv) this.uvs.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    else this.uvs.push(BLANK_U, BLANK_V, BLANK_U, BLANK_V, BLANK_U, BLANK_V, BLANK_U, BLANK_V);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** A quad (or a triangle, with the last corner repeated) at any angle; the normal follows the winding. */
  slab(p: number[], tint: Color) {
    const ux = p[3] - p[0];
    const uy = p[4] - p[1];
    const uz = p[5] - p[2];
    const vx = p[6] - p[0];
    const vy = p[7] - p[1];
    const vz = p[8] - p[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    this.quad(p, nx / length, ny / length, nz / length, null, tint);
  }

  /** A wall-like quad centred at (cx, cy, cz) facing the horizontal normal (nx, nz). */
  wall(cx: number, cy: number, cz: number, nx: number, nz: number, width: number, height: number, uv: [number, number, number, number] | null, tint: Color) {
    const rx = nz;
    const rz = -nx;
    const hw = width / 2;
    const hh = height / 2;
    this.quad([cx - rx * hw, cy - hh, cz - rz * hw, cx + rx * hw, cy - hh, cz + rz * hw, cx + rx * hw, cy + hh, cz + rz * hw, cx - rx * hw, cy + hh, cz - rz * hw], nx, 0, nz, uv, tint);
  }

  /** A flat quad facing up. */
  flat(x: number, z: number, hw: number, hd: number, y: number, tint: Color, uv: [number, number, number, number] | null = null) {
    const base = this.positions.length / 3;
    this.positions.push(x - hw, y, z + hd, x + hw, y, z + hd, x + hw, y, z - hd, x - hw, y, z - hd);
    for (let i = 0; i < 4; i += 1) {
      this.normals.push(0, 1, 0);
      this.colors.push(tint.r, tint.g, tint.b);
      this.fx.push(this.glow, uv ? 0 : -1);
    }
    if (uv) this.uvs.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    else this.uvs.push(BLANK_U, BLANK_V, BLANK_U, BLANK_V, BLANK_U, BLANK_V, BLANK_U, BLANK_V);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Four walls and a roof. `windows` ≥ 0 gives the walls a window grid, shifted by that seed; -1 leaves them plain. */
  box(x: number, z: number, hw: number, hd: number, y0: number, y1: number, side: Color, top: Color, windows = -1) {
    const h = y1 - y0;
    const cy = (y0 + y1) / 2;
    const uv = (width: number, face: number): [number, number, number, number] | null => {
      if (windows < 0) return null;
      const bays = Math.max(1, Math.round(width / FLOOR));
      const floors = Math.max(1, Math.round(h / FLOOR));
      const u0 = ((Math.floor(windows * WINDOW_CELLS) + face * 3) % WINDOW_CELLS) / WINDOW_CELLS;
      const v0 = (Math.floor(windows * WINDOW_CELLS * WINDOW_CELLS) % WINDOW_CELLS) / WINDOW_CELLS;
      return [u0, v0, u0 + bays / WINDOW_CELLS, v0 + floors / WINDOW_CELLS];
    };
    this.wall(x, cy, z + hd, 0, 1, hw * 2, h, uv(hw * 2, 0), side);
    this.wall(x, cy, z - hd, 0, -1, hw * 2, h, uv(hw * 2, 1), side);
    this.wall(x + hw, cy, z, 1, 0, hd * 2, h, uv(hd * 2, 2), side);
    this.wall(x - hw, cy, z, -1, 0, hd * 2, h, uv(hd * 2, 3), side);
    this.flat(x, z, hw, hd, y1, top);
  }

  /** A pitched roof over the footprint, ridge along x or z. */
  gable(x: number, z: number, hw: number, hd: number, y0: number, rise: number, alongX: boolean, roof: Color, wall: Color) {
    const y1 = y0 + rise;
    if (alongX) {
      const len = Math.hypot(hd, rise);
      this.quad([x - hw, y0, z + hd, x + hw, y0, z + hd, x + hw, y1, z, x - hw, y1, z], 0, hd / len, rise / len, null, roof);
      this.quad([x + hw, y0, z - hd, x - hw, y0, z - hd, x - hw, y1, z, x + hw, y1, z], 0, hd / len, -rise / len, null, roof);
      this.quad([x + hw, y0, z + hd, x + hw, y0, z - hd, x + hw, y1, z, x + hw, y1, z], 1, 0, 0, null, wall);
      this.quad([x - hw, y0, z - hd, x - hw, y0, z + hd, x - hw, y1, z, x - hw, y1, z], -1, 0, 0, null, wall);
    } else {
      const len = Math.hypot(hw, rise);
      this.quad([x + hw, y0, z + hd, x + hw, y0, z - hd, x, y1, z - hd, x, y1, z + hd], rise / len, hw / len, 0, null, roof);
      this.quad([x - hw, y0, z - hd, x - hw, y0, z + hd, x, y1, z + hd, x, y1, z - hd], -rise / len, hw / len, 0, null, roof);
      this.quad([x - hw, y0, z + hd, x + hw, y0, z + hd, x, y1, z + hd, x, y1, z + hd], 0, 0, 1, null, wall);
      this.quad([x + hw, y0, z - hd, x - hw, y0, z - hd, x, y1, z - hd, x, y1, z - hd], 0, 0, -1, null, wall);
    }
  }

  /** `withFx` adds the `aFx` attribute the city material reads. */
  build(withColors: boolean, withFx = false) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
    if (withColors) geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    if (withFx) geometry.setAttribute("aFx", new Float32BufferAttribute(this.fx, 2));
    geometry.setIndex(this.indices);
    return geometry;
  }
}
