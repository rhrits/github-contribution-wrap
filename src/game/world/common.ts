import {
  Color,
  DataTexture,
  NearestFilter,
  RedFormat,
  type Material,
  type BufferGeometry,
  type Texture,
  type Object3D,
  type Mesh,
} from "three";
import type { Palette } from "@/engine/palettes";
import type { QualityTier, TrackPlan } from "../types";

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

/** Three-step toon ramp: the riso look comes from hard light bands, not smooth shading. */
export function toonRamp(bin: Bin) {
  const data = new Uint8Array([70, 150, 255]);
  const texture = new DataTexture(data, data.length, 1, RedFormat);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return bin.add(texture);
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

export type SkyColors = { top: Color; horizon: Color; glow: Color; cloud: Color; ground: Color };

type SeasonSpec = { top: string; horizon: string; glow: string; cloud: string };

/** Dusk storm-chasing skies per season; stormy months darken toward thunderheads. */
const SEASONS: SeasonSpec[] = [
  { top: "#28356A", horizon: "#C7B4DA", glow: "#FFE1C2", cloud: "#ECE4F2" }, // frost
  { top: "#4A2F6B", horizon: "#F2A2B6", glow: "#FFD6A0", cloud: "#F7E1E7" }, // bloom
  { top: "#3A285C", horizon: "#FF9858", glow: "#FFD27A", cloud: "#F8DDC6" }, // sun
  { top: "#2A1B3D", horizon: "#E25F3C", glow: "#FFB04A", cloud: "#DDB7AA" }, // ember
  { top: "#121B3C", horizon: "#4D7A94", glow: "#B6F2D8", cloud: "#BCC6DC" }, // aurora
];

export function seasonOf(month: number) {
  if (month <= 1) return 0;
  if (month <= 4) return 1;
  if (month <= 7) return 2;
  if (month <= 10) return 3;
  return 4;
}

export function monthSky(month: number, intensity: number, accent: string): SkyColors {
  const spec = SEASONS[seasonOf(month)];
  const storm = Math.min(1, intensity) * 0.45;
  const top = color(spec.top).lerp(color("#160F22"), storm);
  const horizon = color(spec.horizon).lerp(color(accent), 0.12).lerp(color("#6B5468"), storm * 0.6);
  const glow = color(spec.glow);
  const cloud = color(spec.cloud).lerp(color("#857891"), storm);
  const ground = cloud.clone().multiplyScalar(0.55);
  return { top, horizon, glow, cloud, ground };
}

export function lerpSky(a: SkyColors, b: SkyColors, t: number, out: SkyColors) {
  out.top.copy(a.top).lerp(b.top, t);
  out.horizon.copy(a.horizon).lerp(b.horizon, t);
  out.glow.copy(a.glow).lerp(b.glow, t);
  out.cloud.copy(a.cloud).lerp(b.cloud, t);
  out.ground.copy(a.ground).lerp(b.ground, t);
  return out;
}

export function emptySky(): SkyColors {
  return { top: new Color(), horizon: new Color(), glow: new Color(), cloud: new Color(), ground: new Color() };
}

/** Per-engine resources every world module receives. */
export type Shared = {
  bin: Bin;
  plan: TrackPlan;
  palette: Palette;
  tier: QualityTier;
  ramp: Texture;
  /** Seconds since the engine started (shader clock). */
  time: { value: number };
  /** Additive shaders fade by distance instead of fogging, which would brighten them. */
  fadeNear: { value: number };
  fadeFar: { value: number };
};

/** Distance fade for additive shaders: declare uniforms + call fadeOf(viewDepth). */
export const FADE_GLSL = /* glsl */ `
uniform float uFadeNear;
uniform float uFadeFar;
float fadeOf(float depth) { return 1.0 - smoothstep(uFadeNear, uFadeFar, depth); }
`;
