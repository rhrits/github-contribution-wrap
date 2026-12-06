import { Color, type BufferGeometry, type Material, type Mesh, type Object3D, type Texture } from "three";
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
        const map = (m as Material & { map?: Texture | null }).map;
        if (map) this.add(map);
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
