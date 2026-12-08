import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshLambertMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType } from "three";
import { hash2 } from "@/engine/rng";
import type { Palette } from "@/engine/palettes";
import { FLOOR, WINDOW_CELLS, color, type MeshBuilder, type Shared } from "./common";

/* ---------------- the city material ---------------- */

const CELL = 32;

/**
 * One window texture: colour in RGB (multiplied by the wall's vertex colour), and in alpha how brightly
 * each pane is lit after dark. Built as raw bytes because a canvas would premultiply the colour away.
 */
function paneTexture(glass: boolean, dark: boolean, seed: number, anisotropy: number) {
  const size = WINDOW_CELLS * CELL;
  const data = new Uint8Array(size * size * 4);
  const k = dark ? 0.52 : 1;
  const fill = (x0: number, y0: number, w: number, h: number, r: number, g: number, b: number, a: number) => {
    for (let y = y0; y < y0 + h; y += 1) {
      for (let x = x0; x < x0 + w; x += 1) {
        const i = (y * size + x) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = a;
      }
    }
  };
  fill(0, 0, size, size, 255, 255, 255, 0);
  for (let i = 0; i < WINDOW_CELLS * WINDOW_CELLS; i += 1) {
    const x = (i % WINDOW_CELLS) * CELL;
    const y = Math.floor(i / WINDOW_CELLS) * CELL;
    const roll = hash2(i * 13 + 5, (seed % 977) + (glass ? 31 : 0));
    const lit = roll < 0.2 ? 255 : roll < 0.36 ? 120 : 0;
    if (glass) {
      // Mullions round a tall pane, a spandrel panel at the floor line (row 0 is the bottom of the storey).
      fill(x, y, CELL, CELL, 62 * k, 70 * k, 88 * k, 0);
      fill(x + 1, y + 1, CELL - 2, 7, 92 * k, 106 * k, 130 * k, 0);
      fill(x + 1, y + 9, CELL - 2, CELL - 10, 122 * k, 152 * k, 192 * k, lit);
      fill(x + 1, y + CELL - 7, CELL - 2, 6, 164 * k, 190 * k, 220 * k, lit);
    } else {
      const tone = i % 3 === 0 ? 1.14 : 1;
      fill(x + 7, y + 5, 18, 2, 208, 208, 208, 0);
      fill(x + 8, y + 7, 16, 19, 127 * k * tone, 143 * k * tone, 179 * k * tone, lit);
      fill(x + 15, y + 7, 2, 19, 172 * k, 184 * k, 210 * k, lit >> 1);
      fill(x + 8, y + 16, 16, 1, 172 * k, 184 * k, 210 * k, lit >> 1);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The one material every chunk's buildings, roofs and street furniture share. It reads the builder's
 * `aFx` attribute: windows light up with `night`, lamps and neon glow, and paving can be cobbled.
 * The low tier compiles without the second window texture and without cobbles.
 */
export function createCityMaterial(shared: Shared, maxAnisotropy: number) {
  const { palette, seed, tier } = shared;
  const rich = tier !== "low";
  const anisotropy = Math.min(rich ? 4 : 1, maxAnisotropy);
  const map = paneTexture(false, palette.dark, seed, anisotropy);
  const glassMap = rich ? paneTexture(true, palette.dark, seed, anisotropy) : null;
  const night = { value: 0 };
  const material = new MeshLambertMaterial({ map, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = night;
    if (glassMap) shader.uniforms.glassMap = { value: glassMap };
    shader.vertexShader = `attribute vec2 aFx;\nvarying vec2 vFx;\nvarying vec2 vGround;\n${shader.vertexShader}`.replace("#include <begin_vertex>", "#include <begin_vertex>\nvFx = aFx;\nvGround = position.xz;");
    const sample = glassMap ? "mix(texture2D(map, vMapUv), texture2D(glassMap, vMapUv), step(0.5, vFx.y))" : "texture2D(map, vMapUv)";
    const cobbles = rich
      ? `if (vFx.x < -0.5) {
          vec2 cobble = vGround * 1.7;
          cobble.x += floor(cobble.y) * 0.5;
          vec2 inStone = abs(fract(cobble) - 0.5);
          float joint = smoothstep(0.36, 0.5, max(inStone.x, inStone.y));
          float speckle = fract(sin(dot(mod(floor(cobble), 64.0), vec2(12.9898, 78.233))) * 43758.5453) * 0.18 - 0.09;
          float nearness = clamp(1.0 - length(vViewPosition) / 75.0, 0.0, 1.0);
          pane.rgb *= mix(0.9, 1.0 - 0.3 * joint + speckle, nearness);
        }`
      : "";
    shader.fragmentShader = `uniform float uNight;\n${glassMap ? "uniform sampler2D glassMap;\n" : ""}varying vec2 vFx;\nvarying vec2 vGround;\n${shader.fragmentShader}`
      .replace(
        "#include <map_fragment>",
        `vec4 pane = mix(vec4(1.0, 1.0, 1.0, 0.0), ${sample}, step(-0.5, vFx.y));
        ${cobbles}
        diffuseColor.rgb *= pane.rgb;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `float glowOn = vFx.x > 1.0 ? (vFx.x - 1.0) * (0.55 + 0.45 * uNight) : max(vFx.x, 0.0) * uNight;
        totalEmissiveRadiance += vec3(1.0, 0.8, 0.5) * mix(vec3(1.0), vColor.rgb, 0.3) * (pane.a * uNight * 0.95) + vColor.rgb * (glowOn * 1.5);`,
      );
  };
  material.customProgramCacheKey = () => `city:${rich ? 1 : 0}`;
  const dispose = () => {
    material.dispose();
    map.dispose();
    glassMap?.dispose();
  };
  return { material, night, dispose };
}

/* ---------------- shapes ---------------- */

const WALL = new Color();
const TOP = new Color();
const ROOF = new Color();
const AUX = new Color();

const frac = (v: number) => v - Math.floor(v);
const pick = (list: Color[], roll: number) => list[Math.min(list.length - 1, Math.floor(frac(roll) * list.length))];

/** `slab`, wound whichever way makes it face (ox, oy, oz). */
function facing(m: MeshBuilder, p: number[], ox: number, oy: number, oz: number, tint: Color) {
  const nx = (p[4] - p[1]) * (p[8] - p[2]) - (p[5] - p[2]) * (p[7] - p[1]);
  const ny = (p[5] - p[2]) * (p[6] - p[0]) - (p[3] - p[0]) * (p[8] - p[2]);
  const nz = (p[3] - p[0]) * (p[7] - p[1]) - (p[4] - p[1]) * (p[6] - p[0]);
  if (nx * ox + ny * oy + nz * oz >= 0) m.slab(p, tint);
  else m.slab([p[3], p[4], p[5], p[0], p[1], p[2], p[9], p[10], p[11], p[6], p[7], p[8]], tint);
}

/**
 * Four sloping faces from one rectangle up to a smaller one: a mansard, a flared eave, or (with the top
 * shrunk to a line or a point) a hip roof or a spire. `top` adds the flat lid.
 */
export function frustum(m: MeshBuilder, x: number, z: number, hw0: number, hd0: number, hw1: number, hd1: number, y0: number, y1: number, side: Color, top: Color | null = null) {
  m.slab([x - hw0, y0, z + hd0, x + hw0, y0, z + hd0, x + hw1, y1, z + hd1, x - hw1, y1, z + hd1], side);
  m.slab([x + hw0, y0, z - hd0, x - hw0, y0, z - hd0, x - hw1, y1, z - hd1, x + hw1, y1, z - hd1], side);
  m.slab([x + hw0, y0, z + hd0, x + hw0, y0, z - hd0, x + hw1, y1, z - hd1, x + hw1, y1, z + hd1], side);
  m.slab([x - hw0, y0, z - hd0, x - hw0, y0, z + hd0, x - hw1, y1, z + hd1, x - hw1, y1, z - hd1], side);
  if (top) m.flat(x, z, hw1, hd1, y1, top);
}

/** A hip roof: the ridge runs along the longer side, and a square plan gives a pyramid. */
function hip(m: MeshBuilder, x: number, z: number, hw: number, hd: number, y0: number, y1: number, roof: Color) {
  frustum(m, x, z, hw, hd, Math.max(0, hw - hd), Math.max(0, hd - hw), y0, y1, roof);
}

/** A round tower or tank with `sides` flat faces, tapering from r0 to r1. */
export function prism(m: MeshBuilder, x: number, z: number, r0: number, r1: number, y0: number, y1: number, sides: number, side: Color, top: Color | null = null) {
  for (let i = 0; i < sides; i += 1) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    m.slab([x + c1 * r0, y0, z + s1 * r0, x + c0 * r0, y0, z + s0 * r0, x + c0 * r1, y1, z + s0 * r1, x + c1 * r1, y1, z + s1 * r1], side);
    if (top) m.slab([x, y1, z, x + c1 * r1, y1, z + s1 * r1, x + c0 * r1, y1, z + s0 * r1, x + c0 * r1, y1, z + s0 * r1], top);
  }
}

/** A square bar between two points, `t` thick: cables, blades, braces. */
export function beam(m: MeshBuilder, ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, tint: Color) {
  let dx = bx - ax;
  let dy = by - ay;
  let dz = bz - az;
  const length = Math.hypot(dx, dy, dz) || 1;
  dx /= length;
  dy /= length;
  dz /= length;
  // One side vector across the bar, level with the ground unless the bar is upright.
  let sx = dz;
  let sz = -dx;
  const flat = Math.hypot(sx, sz);
  if (flat < 1e-4) {
    sx = 1;
    sz = 0;
  } else {
    sx /= flat;
    sz /= flat;
  }
  const qx = -dy * sz;
  const qy = dx * sz - dz * sx;
  const qz = dy * sx;
  const h = t / 2;
  const sides: [number, number, number, number, number, number][] = [
    [sx, 0, sz, qx, qy, qz],
    [-sx, 0, -sz, qx, qy, qz],
    [qx, qy, qz, sx, 0, sz],
    [-qx, -qy, -qz, sx, 0, sz],
  ];
  for (const [nx, ny, nz, ux, uy, uz] of sides) {
    const px = nx * h;
    const py = ny * h;
    const pz = nz * h;
    facing(m, [ax + px - ux * h, ay + py - uy * h, az + pz - uz * h, ax + px + ux * h, ay + py + uy * h, az + pz + uz * h, bx + px + ux * h, by + py + uy * h, bz + pz + uz * h, bx + px - ux * h, by + py - uy * h, bz + pz - uz * h], nx, ny, nz, tint);
  }
}

/* ---------------- regional looks ---------------- */

export type Style = "na" | "eu" | "as" | "sa" | "af" | "oc" | "tech";

/** The architecture of an island: one per continent, and the tech campus for everything else. */
export function styleOf(islandId: string): Style {
  switch (islandId) {
    case "NA":
      return "na";
    case "EU":
      return "eu";
    case "AS":
      return "as";
    case "SA":
      return "sa";
    case "AF":
      return "af";
    case "OC":
      return "oc";
    default:
      return "tech";
  }
}

type LookSpec = { walls: string[]; roofs: string[]; trim: string; keep: number };

/** Wall and roof materials per region. `keep` is how much of the data colour (language or country) survives. */
const LOOKS: Record<Style, LookSpec> = {
  na: { walls: ["#b9c6d6", "#a8604a", "#d8d2c4", "#8fa3b8", "#c2b29a"], roofs: ["#4a4f5c", "#5d4a42", "#3f4650"], trim: "#e9e4d8", keep: 0.42 },
  eu: { walls: ["#ead9b8", "#e3c9a0", "#d9b89c", "#c9d1c8", "#f0e6d2", "#d7a58a"], roofs: ["#a8553a", "#8a4631", "#4e5564", "#6b6f7a"], trim: "#f4eee0", keep: 0.3 },
  as: { walls: ["#e6e1d6", "#cfd6dc", "#d9c7b0", "#b8c4c0", "#e2d2c8"], roofs: ["#3f4a52", "#2f5d55", "#7a3b32", "#4a4458"], trim: "#f1ead8", keep: 0.4 },
  sa: { walls: ["#f2c14e", "#e8795a", "#58b7a6", "#f3e3c3", "#e99ab0", "#7fb1e0"], roofs: ["#b5583c", "#9a4a34", "#8f8f8f"], trim: "#fbf7ee", keep: 0.28 },
  af: { walls: ["#d9a066", "#c98a4f", "#f1e7d3", "#e3c08f", "#b9714a", "#e8d2a8"], roofs: ["#3f7fa8", "#a8453a", "#4f8a5e", "#9aa3a8"], trim: "#f6efe0", keep: 0.3 },
  oc: { walls: ["#f4f1ea", "#dfeaf0", "#f0dcc0", "#cfe3d8", "#f6e6d6"], roofs: ["#aab4ba", "#c9cfd2", "#6f8f9a", "#b5654a"], trim: "#ffffff", keep: 0.34 },
  tech: { walls: ["#dfe5ea", "#c6d2dc", "#eeeae0", "#d3dde2"], roofs: ["#4a4f5c", "#3d4450"], trim: "#f3ecdd", keep: 0.5 },
};

export type Look = { walls: Color[]; roofs: Color[]; trim: Color; keep: number };

/** Every colour the city builders use, parsed once and toned down for the night palettes. */
export type Kit = ReturnType<typeof createKit>;

export function createKit(palette: Palette) {
  const tone = (hex: string, toward = "#1c1a26", amount = 0.5) => (palette.dark ? color(hex).lerp(color(toward), amount) : color(hex));
  const looks = {} as Record<Style, Look>;
  for (const style of Object.keys(LOOKS) as Style[]) {
    const spec = LOOKS[style];
    looks[style] = { walls: spec.walls.map((hex) => tone(hex, "#2c2838", 0.55)), roofs: spec.roofs.map((hex) => tone(hex, "#15131c", 0.4)), trim: tone(spec.trim, "#3a3644", 0.6), keep: spec.keep };
  }
  return {
    looks,
    ink: color("#1f1a2e"),
    glass: tone("#c9d8e6", "#3a4660", 0.6),
    shop: tone("#d8c9a0", "#6a5f4a", 0.5),
    steel: tone("#8d939c"),
    rust: tone("#a8483a"),
    concrete: tone("#b9b4a8"),
    stone: tone("#cbbfa8"),
    wood: tone("#8a5a3c"),
    green: tone("#5fa85a", "#1f3a26", 0.5),
    solar: color("#24385e"),
    plastic: [color("#2f6fb0"), color("#26262e"), color("#c9cfd2")],
    paint: tone("#efe9da", "#6d6878", 0.6),
    lamp: color("#ffe2a0"),
    red: color("#e2412f"),
    amber: color("#f5b12e"),
    go: color("#3fc46a"),
    dim: color("#2a2a32"),
    white: tone("#f6f3ea", "#5a566a", 0.55),
    neon: [palette.accents[0], palette.accents[1], palette.accents[2], palette.accents[3], "#39d0c8", "#ff4f6e"].map((hex) => color(hex)),
    awnings: [palette.accents[0], palette.accents[1], palette.accents[3], "#3f8f5a", "#c7362f", "#2f6f8f"].map((hex) => tone(hex)),
    cars: ["#f3ecdd", "#7f8aa3", "#c7362f", "#2f6f8f", "#3a3a44", "#e0a437"].map((hex) => tone(hex)),
  };
}

export type Plot = { x: number; z: number; hw: number; hd: number; h: number };

export type Traits = {
  style: Style;
  /** The colour the data gives the building: its language, or its region. */
  tint: Color;
  noise: number;
  noise2: number;
  house: boolean;
  org: boolean;
  /** False on the low tier: fewer rooftop and facade extras. */
  rich: boolean;
};

/* ---------------- forms: the masses of a building ---------------- */

function gabled(m: MeshBuilder, b: Plot, eave: number, win: number) {
  m.box(b.x, b.z, b.hw, b.hd, 0, eave, WALL, ROOF, win);
  m.gable(b.x, b.z, b.hw + 0.3, b.hd + 0.3, eave, b.h - eave, b.hw >= b.hd, ROOF, WALL);
  return eave;
}

function hipped(m: MeshBuilder, b: Plot, eave: number, win: number, y0 = 0) {
  m.box(b.x, b.z, b.hw, b.hd, y0, eave, WALL, ROOF, win);
  hip(m, b.x, b.z, b.hw + 0.35, b.hd + 0.35, eave, b.h, ROOF);
  return eave;
}

function mansarded(m: MeshBuilder, b: Plot, rise: number, inset: number, win: number) {
  const eave = b.h - rise;
  m.box(b.x, b.z, b.hw, b.hd, 0, eave, WALL, TOP, win);
  frustum(m, b.x, b.z, b.hw, b.hd, Math.max(0.4, b.hw - inset), Math.max(0.4, b.hd - inset), eave, b.h, ROOF, AUX.copy(ROOF).multiplyScalar(0.8));
  return eave;
}

function slab(m: MeshBuilder, b: Plot, win: number) {
  m.box(b.x, b.z, b.hw, b.hd, 0, b.h, WALL, TOP, win);
  return b.h;
}

/** Three stacked tiers, each narrower than the one below. */
function setback(m: MeshBuilder, b: Plot, win: number) {
  const base = Math.max(7.6, b.h * 0.55);
  m.box(b.x, b.z, b.hw, b.hd, 0, base, WALL, TOP, win);
  m.box(b.x, b.z, b.hw * 0.78, b.hd * 0.78, base, b.h * 0.84, AUX.copy(WALL).multiplyScalar(0.95), TOP, win + 0.25);
  m.box(b.x, b.z, b.hw * 0.52, b.hd * 0.52, b.h * 0.84, b.h, AUX.copy(WALL).multiplyScalar(0.9), TOP, win + 0.5);
  return base;
}

/** A wide podium with a tower standing off-centre on it. Returns the podium height and writes the tower's offset. */
function podium(m: MeshBuilder, b: Plot, win: number, side: number, glassTower: boolean) {
  const base = Math.max(7.6, Math.min(10, b.h * 0.32));
  m.box(b.x, b.z, b.hw, b.hd, 0, base, WALL, TOP, win);
  m.glass = glassTower;
  m.box(b.x + side * b.hw * 0.2, b.z, b.hw * 0.74, b.hd * 0.8, base, b.h, AUX.copy(WALL).multiplyScalar(0.94), TOP, win + 0.3);
  m.glass = false;
  return base;
}

/** Two storeys, each under its own flared roof. */
function tiered(m: MeshBuilder, b: Plot, win: number) {
  const e1 = b.h * 0.44;
  const e2 = b.h * 0.76;
  m.box(b.x, b.z, b.hw, b.hd, 0, e1, WALL, ROOF, win);
  frustum(m, b.x, b.z, b.hw + 0.45, b.hd + 0.45, b.hw * 0.7, b.hd * 0.7, e1, e1 + 0.9, ROOF);
  m.box(b.x, b.z, b.hw * 0.68, b.hd * 0.68, e1 + 0.9, e2, WALL, ROOF, win + 0.4);
  hip(m, b.x, b.z, b.hw * 0.68 + 0.5, b.hd * 0.68 + 0.5, e2, b.h, ROOF);
  return e1;
}

/** A hall with a pitched roof and a square tower under a spire at one end. */
function chapel(m: MeshBuilder, d: MeshBuilder, b: Plot, kit: Kit, trim: Color) {
  const alongX = b.hw >= b.hd;
  const tw = Math.min(b.hw, b.hd) * 0.5;
  const tx = alongX ? b.x - b.hw + tw : b.x;
  const tz = alongX ? b.z : b.z - b.hd + tw;
  const eave = Math.min(b.h * 0.4, 8);
  m.box(b.x, b.z, b.hw, b.hd, 0, eave, WALL, ROOF, -1);
  m.gable(b.x, b.z, b.hw, b.hd, eave, Math.min(b.h * 0.2, 4), alongX, ROOF, WALL);
  const belfry = b.h * 0.74;
  m.box(tx, tz, tw, tw, eave, belfry, WALL, TOP, -1);
  frustum(m, tx, tz, tw + 0.15, tw + 0.15, 0, 0, belfry, b.h, ROOF);
  // A clock on each face of the tower, softly lit after dark.
  const size = tw * 1.15;
  d.glow = 0.5;
  for (const [nx, nz] of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ]) {
    d.wall(tx + nx * (tw + 0.05), belfry - size * 0.8, tz + nz * (tw + 0.05), nx, nz, size, size, null, trim);
  }
  d.glow = 0;
  for (const [nx, nz] of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ]) {
    d.wall(tx + nx * (tw + 0.08), belfry - size * 0.66, tz + nz * (tw + 0.08), nx, nz, 0.12, size * 0.4, null, kit.ink);
    d.wall(tx + nx * (tw + 0.08) + nz * size * 0.13, belfry - size * 0.8, tz + nz * (tw + 0.08) - nx * size * 0.13, nx, nz, size * 0.3, 0.12, null, kit.ink);
  }
  return eave;
}

/* ---------------- dressings: what goes on a facade or a roof ---------------- */

const FACES: [number, number][] = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
];

function cornice(d: MeshBuilder, b: Plot, y: number, tint: Color) {
  d.box(b.x, b.z, b.hw + 0.14, b.hd + 0.14, y - 0.4, y, tint, tint);
}

/** A glazed ground floor that glows after dark, under a canvas awning when `awning` is given. */
function shopfront(d: MeshBuilder, b: Plot, glass: Color, awning: Color | null) {
  for (const [nx, nz] of FACES) {
    const width = (nx ? b.hd : b.hw) * 2;
    if (width < 6) continue;
    const cx = b.x + nx * b.hw;
    const cz = b.z + nz * b.hd;
    d.glow = 0.5;
    d.wall(cx + nx * 0.04, 1.75, cz + nz * 0.04, nx, nz, width * 0.84, 2.5, null, glass);
    d.glow = 0;
    if (!awning) continue;
    const half = width * 0.44;
    const rx = nz;
    const rz = -nx;
    const p = [cx - rx * half + nx * 0.95, 2.85, cz - rz * half + nz * 0.95, cx + rx * half + nx * 0.95, 2.85, cz + rz * half + nz * 0.95, cx + rx * half, 3.35, cz + rz * half, cx - rx * half, 3.35, cz - rz * half];
    facing(d, p, nx * 0.3, 1, nz * 0.3, awning);
    facing(d, p, 0, -1, 0, AUX.copy(awning).multiplyScalar(0.6));
  }
}

/** A dark colonnade along the two longer sides. */
function arcade(d: MeshBuilder, b: Plot, kit: Kit, trim: Color) {
  const alongX = b.hw >= b.hd;
  for (const side of [-1, 1]) {
    const nx = alongX ? 0 : side;
    const nz = alongX ? side : 0;
    const width = (alongX ? b.hw : b.hd) * 2;
    const cx = b.x + nx * b.hw;
    const cz = b.z + nz * b.hd;
    d.wall(cx + nx * 0.03, 1.6, cz + nz * 0.03, nx, nz, width * 0.96, 3.2, null, kit.ink);
    const bays = Math.max(2, Math.round(width / 3.2));
    for (let i = 0; i <= bays; i += 1) {
      const t = (i / bays - 0.5) * (width - 0.7);
      d.wall(cx + nx * 0.05 + nz * t, 1.6, cz + nz * 0.05 - nx * t, nx, nz, 0.6, 3.2, null, trim);
    }
    d.wall(cx + nx * 0.05, 3.4, cz + nz * 0.05, nx, nz, width, 0.5, null, trim);
  }
}

/** A blade sign up one corner, lit day and night. */
function neon(d: MeshBuilder, b: Plot, tint: Color, roll: number) {
  const sx = roll < 0.5 ? 1 : -1;
  const top = Math.min(b.h - 0.6, 9.5 + roll * 5);
  if (top < 5.4) return;
  d.glow = 1.75;
  d.box(b.x + sx * (b.hw + 0.3), b.z + (roll * 4 < 2 ? 1 : -1) * (b.hd - 0.3), 0.26, 0.3, 4.2, top, tint, tint);
  d.glow = 0;
}

/** Balconies up one side, starting above the name signs. */
function balconies(d: MeshBuilder, b: Plot, tint: Color, roll: number, max: number) {
  const nz = roll < 0.5 ? 1 : -1;
  for (let k = 0; k < max; k += 1) {
    const y = 10.4 + k * FLOOR;
    if (y + 1.4 > b.h) break;
    d.box(b.x, b.z + nz * (b.hd + 0.35), b.hw * 0.78, 0.35, y, y + 0.95, tint, tint);
  }
}

/** Thin bands round the building every other floor: sun shades, or a painted pattern when two colours are given. */
function bands(d: MeshBuilder, b: Plot, tint: Color, other: Color | null, max: number) {
  for (let k = 0; k < max; k += 1) {
    const y = 9.6 + k * FLOOR * 2;
    if (y + 1 > b.h) break;
    const c = other && k % 2 ? other : tint;
    d.box(b.x, b.z, b.hw + 0.12, b.hd + 0.12, y, y + 0.36, c, c);
  }
}

/** A lean-to roof on posts along one side. */
function veranda(d: MeshBuilder, b: Plot, roof: Color, post: Color, roll: number) {
  const nz = roll < 0.5 ? 1 : -1;
  const z0 = b.z + nz * b.hd;
  const z1 = z0 + nz * 1.2;
  const p = [b.x - b.hw, 2.7, z1, b.x + b.hw, 2.7, z1, b.x + b.hw, 3.3, z0, b.x - b.hw, 3.3, z0];
  facing(d, p, 0, 1, 0, roof);
  facing(d, p, 0, -1, 0, AUX.copy(roof).multiplyScalar(0.6));
  for (const sx of [-1, 1]) d.box(b.x + sx * (b.hw - 0.2), z1 - nz * 0.1, 0.07, 0.07, 0, 2.7, post, post);
}

function mast(d: MeshBuilder, x: number, z: number, y: number, height: number, kit: Kit) {
  d.box(x, z, 0.08, 0.08, y, y + height, kit.steel, kit.steel);
  d.glow = 1.9;
  d.box(x, z, 0.16, 0.16, y + height, y + height + 0.3, kit.red, kit.red);
  d.glow = 0;
}

/** A timber tank on a stand, under a shallow cone. */
function waterTower(d: MeshBuilder, x: number, z: number, y: number, kit: Kit) {
  d.box(x, z, 0.75, 0.75, y, y + 1, kit.dim, kit.dim);
  prism(d, x, z, 1.1, 1.1, y + 1, y + 2.9, 8, kit.wood);
  prism(d, x, z, 1.25, 0, y + 2.9, y + 3.6, 8, AUX.copy(kit.wood).multiplyScalar(0.7));
}

function plasticTank(d: MeshBuilder, x: number, z: number, y: number, tint: Color) {
  prism(d, x, z, 0.7, 0.62, y, y + 1.3, 6, tint, AUX.copy(tint).multiplyScalar(0.8));
}

function units(d: MeshBuilder, b: Plot, y: number) {
  AUX.copy(TOP).multiplyScalar(0.8);
  d.box(b.x - b.hw * 0.35, b.z - b.hd * 0.3, 1.1, 0.7, y, y + 0.9, TOP, AUX);
  d.box(b.x + b.hw * 0.3, b.z + b.hd * 0.35, 0.7, 0.9, y, y + 1.2, TOP, AUX);
}

/** Planting on a flat roof: a lawn and a few shrubs. */
function garden(d: MeshBuilder, b: Plot, y: number, kit: Kit, roll: number) {
  d.flat(b.x, b.z, b.hw * 0.82, b.hd * 0.82, y + 0.06, kit.green);
  AUX.copy(kit.green).multiplyScalar(0.78);
  for (let i = 0; i < 3; i += 1) {
    const s = 0.5 + frac(roll * (7 + i * 3)) * 0.5;
    d.box(b.x + (frac(roll * (11 + i * 5)) - 0.5) * b.hw * 1.3, b.z + (frac(roll * (17 + i * 7)) - 0.5) * b.hd * 1.3, s, s, y, y + s * 1.8, AUX, kit.green);
  }
}

function solar(d: MeshBuilder, b: Plot, y: number, kit: Kit) {
  for (const sx of [-0.45, 0.45]) d.box(b.x + sx * b.hw, b.z, b.hw * 0.36, b.hd * 0.7, y + 0.35, y + 0.5, kit.dim, kit.solar);
}

/** A lit band under the roof line. */
function crown(m: MeshBuilder, x: number, z: number, hw: number, hd: number, y: number, tint: Color) {
  m.glow = 1.5;
  m.box(x, z, hw + 0.1, hd + 0.1, y - 0.55, y - 0.15, tint, tint);
  m.glow = 0;
}

/**
 * Builds one building in its island's style: the masses go into `shell` (drawn at any distance), the
 * small things into `detail` (drawn nearby only). Everything stays on the plot, bar eaves and awnings
 * above head height. Returns how high the plain wall on the plot's edge goes, for placing its name sign.
 */
export function raise(kit: Kit, shell: MeshBuilder, detail: MeshBuilder, b: Plot, t: Traits): number {
  const look = kit.looks[t.style];
  const { noise, noise2, rich } = t;
  WALL.copy(t.tint)
    .lerp(pick(look.walls, noise2 * 7.31), 1 - look.keep * (0.55 + noise * 0.45))
    .multiplyScalar(0.92 + noise2 * 0.14);
  TOP.copy(WALL).multiplyScalar(0.7);
  ROOF.copy(pick(look.roofs, noise * 5.77));
  const h = b.h;
  const span = Math.min(b.hw, b.hd);
  const low = h < 13;
  const tall = h >= 26;
  const roll = frac(noise * 13.7 + noise2 * 3.1);
  const win = noise2;
  const side = noise2 < 0.5 ? -1 : 1;
  const accent = pick(kit.neon, roll * 3.3);
  /** Glass towers read as tinted glass: brighter, and closer to the data colour. */
  const glaze = () => WALL.copy(t.tint).lerp(kit.glass, 0.55).multiplyScalar(0.96 + noise2 * 0.1);
  const tower = (glass: boolean) => {
    if (glass) glaze();
    let facade: number;
    if (t.org || roll < 0.34) {
      facade = podium(shell, b, win, side, glass);
      if (t.org) crown(shell, b.x + side * b.hw * 0.2, b.z, b.hw * 0.74, b.hd * 0.8, h, kit.neon[3]);
    } else {
      shell.glass = glass;
      if (roll < 0.7) facade = setback(shell, b, win);
      else {
        facade = slab(shell, b, win);
        shell.box(b.x, b.z, b.hw * 0.6, b.hd * 0.6, h, h + 2.4 + noise * 2.6, AUX.copy(WALL).multiplyScalar(0.85), TOP);
      }
      shell.glass = false;
    }
    return facade;
  };

  switch (t.style) {
    case "eu": {
      if (low) {
        if (!t.org && roll > 0.93 && span > 4.2) return chapel(shell, detail, b, kit, look.trim);
        const facade = roll < 0.5 ? gabled(shell, b, h * 0.62, win) : mansarded(shell, b, Math.min(2.6, h * 0.3), 0.9, win);
        if (rich && noise > 0.45) detail.box(b.x + b.hw * 0.4, b.z - b.hd * 0.3, 0.45, 0.45, facade, h + 0.5, TOP, TOP);
        if (!t.house || noise2 > 0.55) shopfront(detail, b, kit.shop, pick(kit.awnings, roll * 5.1));
        return facade;
      }
      if (!tall) {
        const facade = mansarded(shell, b, 2.9, 1.2, win);
        cornice(detail, b, facade, look.trim);
        if (span > 5 && noise2 > 0.5) arcade(detail, b, kit, look.trim);
        else shopfront(detail, b, kit.shop, rich ? pick(kit.awnings, roll * 5.1) : null);
        return facade;
      }
      if (t.org || roll < 0.4) return tower(roll < 0.2);
      const facade = mansarded(shell, b, 3.6, 1.5, win);
      cornice(detail, b, facade, look.trim);
      if (rich) bands(detail, b, look.trim, null, 3);
      return facade;
    }
    case "na": {
      if (low) {
        if (t.house) {
          const facade = gabled(shell, b, h * 0.6, win);
          if (rich) detail.box(b.x - b.hw * 0.4, b.z + b.hd * 0.3, 0.4, 0.4, facade, h + 0.4, TOP, TOP);
          return facade;
        }
        slab(shell, b, win);
        cornice(detail, b, h, look.trim);
        shopfront(detail, b, kit.shop, rich && noise > 0.5 ? pick(kit.awnings, roll * 5.1) : null);
        if (rich) units(detail, b, h);
        return h;
      }
      if (!tall) {
        const facade = t.org ? tower(false) : slab(shell, b, win);
        cornice(detail, b, facade, look.trim);
        if (rich && !t.org && span > 3.6 && noise2 > 0.35) waterTower(detail, b.x + b.hw * 0.3, b.z - b.hd * 0.25, h, kit);
        else if (rich && !t.org) units(detail, b, h);
        return facade;
      }
      const facade = tower(true);
      if (rich && roll > 0.5) mast(detail, b.x, b.z, h, 5 + noise * 5, kit);
      return facade;
    }
    case "as": {
      if (low) {
        if (noise2 < 0.42 && span > 3.4) return tiered(shell, b, win);
        slab(shell, b, win);
        shopfront(detail, b, kit.shop, null);
        if (rich) neon(detail, b, accent, roll);
        if (rich && noise > 0.5) units(detail, b, h);
        return h;
      }
      if (!tall) {
        const facade = t.org ? tower(false) : slab(shell, b, win);
        shopfront(detail, b, kit.shop, null);
        neon(detail, b, accent, roll);
        if (rich) units(detail, b, h);
        return facade;
      }
      const facade = tower(true);
      if (!t.org && roll >= 0.34 && roll < 0.7) crown(shell, b.x, b.z, b.hw * 0.52, b.hd * 0.52, h, accent);
      if (rich) neon(detail, b, accent, roll);
      return facade;
    }
    case "sa": {
      if (low) {
        if (roll < 0.4) {
          const facade = hipped(shell, b, h * 0.66, win);
          if (rich) veranda(detail, b, ROOF, look.trim, noise);
          return facade;
        }
        slab(shell, b, win);
        cornice(detail, b, h, look.trim);
        if (rich && noise > 0.4) plasticTank(detail, b.x + b.hw * 0.4, b.z + b.hd * 0.35, h, kit.plastic[0]);
        if (!t.house) shopfront(detail, b, kit.shop, pick(kit.awnings, roll * 5.1));
        return h;
      }
      const facade = tall || t.org ? tower(roll > 0.6) : slab(shell, b, win);
      bands(detail, b, look.trim, null, rich ? 4 : 2);
      if (rich) balconies(detail, b, look.trim, noise, 3);
      if (rich && !tall && !t.org) garden(detail, b, h, kit, roll);
      return facade;
    }
    case "af": {
      if (low) {
        if (roll < 0.45) {
          // A low metal roof in a bright colour, and a shaded veranda.
          const eave = h * 0.78;
          shell.box(b.x, b.z, b.hw, b.hd, 0, eave, WALL, ROOF, win);
          shell.gable(b.x, b.z, b.hw + 0.3, b.hd + 0.3, eave, h - eave, b.hw >= b.hd, ROOF, WALL);
          if (rich) veranda(detail, b, ROOF, look.trim, noise);
          return eave;
        }
        slab(shell, b, win);
        cornice(detail, b, h, look.trim);
        if (rich && noise > 0.45) plasticTank(detail, b.x - b.hw * 0.4, b.z + b.hd * 0.3, h, kit.plastic[1]);
        if (!t.house) shopfront(detail, b, kit.shop, pick(kit.awnings, roll * 5.1));
        return h;
      }
      const facade = tall || t.org ? tower(roll > 0.5) : slab(shell, b, win);
      bands(detail, b, accent, pick(kit.awnings, roll * 7.9), rich ? 4 : 2);
      if (rich && !tall && !t.org) plasticTank(detail, b.x + b.hw * 0.35, b.z - b.hd * 0.3, h, kit.plastic[2]);
      if (rich && tall && roll > 0.55) mast(detail, b.x, b.z, h, 4 + noise * 4, kit);
      return facade;
    }
    case "oc": {
      if (low) {
        if (t.house || roll < 0.5) {
          // A weatherboard house raised on a recessed undercroft.
          shell.box(b.x, b.z, b.hw * 0.86, b.hd * 0.86, 0, 0.9, kit.dim, kit.dim);
          const facade = hipped(shell, b, h * 0.64, win, 0.9);
          if (rich) veranda(detail, b, ROOF, look.trim, noise);
          return facade;
        }
        slab(shell, b, win);
        cornice(detail, b, h, look.trim);
        shopfront(detail, b, kit.shop, pick(kit.awnings, roll * 5.1));
        return h;
      }
      const facade = tall || t.org ? tower(true) : slab(shell, b, win);
      if (rich) balconies(detail, b, look.trim, noise, 4);
      if (rich && !tall && !t.org) garden(detail, b, h, kit, roll);
      return facade;
    }
    default: {
      if (low) {
        // A glazed pavilion under a thin floating roof.
        glaze();
        shell.glass = true;
        shell.box(b.x, b.z, b.hw, b.hd, 0, h - 0.45, WALL, TOP, win);
        shell.glass = false;
        shell.box(b.x, b.z, b.hw + 0.14, b.hd + 0.14, h - 0.45, h, look.trim, look.trim);
        if (rich && noise > 0.4) garden(detail, b, h, kit, roll);
        return h - 0.45;
      }
      const facade = tower(true);
      if (!tall && !t.org && roll >= 0.7) {
        if (rich && noise2 > 0.5) solar(detail, b, h + 2.4 + noise * 2.6, kit);
      } else if (rich && !tall && roll >= 0.34) garden(detail, { x: b.x, z: b.z, hw: b.hw * 0.52, hd: b.hd * 0.52, h }, h, kit, roll);
      if (rich && (tall || noise > 0.6)) mast(detail, b.x + side * b.hw * 0.15, b.z, roll >= 0.7 ? h + 2.4 + noise * 2.6 : h, 4 + noise2 * 5, kit);
      if (tall && !t.org && roll >= 0.34 && roll < 0.7) crown(shell, b.x, b.z, b.hw * 0.52, b.hd * 0.52, h, accent);
      return facade;
    }
  }
}

/* ---------------- landmarks ---------------- */

export type LandmarkKind = "clock" | "gateway" | "pagoda" | "stadium" | "lighthouse" | "shells" | "turbines";

export const LANDMARK_NAME: Record<LandmarkKind, string> = {
  clock: "Clocktower Square",
  gateway: "Gateway Bridge",
  pagoda: "Lantern Tower",
  stadium: "The Bowl",
  lighthouse: "Beacon Point",
  shells: "Shell Hall",
  turbines: "Windmill Row",
};

export function landmarkOf(islandId: string): LandmarkKind {
  switch (islandId) {
    case "NA":
      return "gateway";
    case "EU":
      return "clock";
    case "AS":
      return "pagoda";
    case "SA":
      return "stadium";
    case "AF":
    case "ZZ":
      return "lighthouse";
    case "OC":
      return "shells";
    default:
      return "turbines";
  }
}

/**
 * Builds a landmark centred on a park block at (mx, mz) and returns the solid parts as plots, for
 * collision. All of it goes into `m`, the chunk's far-visible mesh. Fits inside an 18 m half-square.
 */
export function raiseLandmark(kit: Kit, m: MeshBuilder, kind: LandmarkKind, mx: number, mz: number, style: Style): Plot[] {
  const look = kit.looks[style];
  const trim = look.trim;
  switch (kind) {
    case "clock": {
      m.glow = -1;
      m.flat(mx, mz, 17.5, 17.5, 0.04, kit.stone);
      m.glow = 0;
      m.box(mx, mz, 5, 5, 0, 0.5, kit.concrete, kit.concrete);
      m.box(mx, mz, 4.2, 4.2, 0.5, 1, kit.concrete, kit.concrete);
      WALL.copy(look.walls[0]);
      m.box(mx, mz, 3, 3, 1, 24, WALL, WALL, 0.3);
      m.box(mx, mz, 3.3, 3.3, 24, 27.5, trim, trim);
      frustum(m, mx, mz, 3.5, 3.5, 0, 0, 27.5, 36, look.roofs[2] ?? look.roofs[0]);
      for (const [nx, nz] of FACES) {
        m.glow = 0.6;
        m.wall(mx + nx * 3.05, 20.6, mz + nz * 3.05, nx, nz, 4, 4, null, kit.white);
        m.glow = 0;
        m.wall(mx + nx * 3.09, 21.3, mz + nz * 3.09, nx, nz, 0.22, 1.7, null, kit.ink);
        m.wall(mx + nx * 3.09 + nz * 0.55, 20.6, mz + nz * 3.09 - nx * 0.55, nx, nz, 1.3, 0.22, null, kit.ink);
      }
      return [{ x: mx, z: mz, hw: 5, hd: 5, h: 36 }];
    }
    case "gateway": {
      const steel = kit.rust;
      const plots: Plot[] = [];
      const top = 26;
      for (const sx of [-1, 1]) {
        const px = mx + sx * 13;
        for (const sz of [-1, 1]) m.box(px, mz + sz * 2.3, 0.9, 0.9, 0, top, steel, steel);
        for (const y of [9.5, 17.5, 24.6]) m.box(px, mz, 0.7, 1.5, y, y + 1.1, steel, steel);
        plots.push({ x: px, z: mz, hw: 1.1, hd: 3.3, h: top });
        m.box(mx + sx * 19.5, mz, 1.6, 3.2, 0, 1.6, kit.concrete, kit.concrete);
        plots.push({ x: mx + sx * 19.5, z: mz, hw: 1.6, hd: 3.2, h: 1.6 });
      }
      // The deck clears the park path: walk or drive under it.
      m.box(mx, mz, 13, 3.2, 5.2, 6, steel, kit.dim);
      for (const sz of [-1, 1]) {
        const z = mz + sz * 2.3;
        const sag = (u: number) => 7.2 + (top - 7.2) * u * u;
        for (let i = 0; i < 8; i += 1) {
          const u0 = (i - 4) / 4;
          const u1 = (i - 3) / 4;
          beam(m, mx + u0 * 13, sag(u0), z, mx + u1 * 13, sag(u1), z, 0.28, steel);
          if (i > 0) beam(m, mx + u0 * 13, 6, z, mx + u0 * 13, sag(u0), z, 0.1, kit.steel);
        }
        for (const sx of [-1, 1]) beam(m, mx + sx * 13, top, z, mx + sx * 19.5, 1.6, z, 0.28, steel);
      }
      return plots;
    }
    case "pagoda": {
      m.box(mx, mz, 6.5, 6.5, 0, 0.8, kit.concrete, kit.stone);
      const roof = look.roofs[1] ?? look.roofs[0];
      let y = 0.8;
      let s = 4.2;
      for (let k = 0; k < 5; k += 1) {
        m.box(mx, mz, s, s, y, y + 3.4, k % 2 ? trim : kit.white, roof, 0.2 + k * 0.13);
        const next = k === 4 ? 0 : s - 0.5;
        frustum(m, mx, mz, s + 1.5, s + 1.5, next, next, y + 3.4, y + (k === 4 ? 6.2 : 4.4), roof);
        y += 4.4;
        s -= 0.5;
      }
      m.box(mx, mz, 0.1, 0.1, y + 1.6, y + 4.4, kit.amber, kit.amber);
      return [{ x: mx, z: mz, hw: 6.5, hd: 6.5, h: y + 4.4 }];
    }
    case "stadium": {
      const rx = 18;
      const rz = 14.5;
      const n = 20;
      const seats = [kit.neon[0], kit.white, kit.neon[2], kit.white];
      for (let i = 0; i < n; i += 1) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        const c0 = Math.cos(a0);
        const s0 = Math.sin(a0);
        const c1 = Math.cos(a1);
        const s1 = Math.sin(a1);
        const am = (a0 + a1) / 2;
        const ox = Math.cos(am);
        const oz = Math.sin(am);
        const rim = 10 + (i % 5 === 0 ? 1.2 : 0);
        facing(m, [mx + c0 * rx, 0, mz + s0 * rz, mx + c1 * rx, 0, mz + s1 * rz, mx + c1 * rx, rim, mz + s1 * rz, mx + c0 * rx, rim, mz + s0 * rz], ox, 0, oz, i % 2 ? kit.concrete : trim);
        facing(m, [mx + c0 * rx, rim, mz + s0 * rz, mx + c1 * rx, rim, mz + s1 * rz, mx + c1 * (rx - 7), 1.2, mz + s1 * (rz - 7), mx + c0 * (rx - 7), 1.2, mz + s0 * (rz - 7)], -ox, 1, -oz, seats[i % seats.length]);
      }
      m.flat(mx, mz, 9.4, 6, 0.06, kit.green);
      m.flat(mx, mz, 0.12, 6, 0.08, kit.paint);
      m.flat(mx, mz, 1.6, 1.6, 0.07, AUX.copy(kit.green).multiplyScalar(1.12));
      for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const px = mx + sx * 13.2;
        const pz = mz + sz * 10.6;
        m.box(px, pz, 0.18, 0.18, 8, 17, kit.steel, kit.steel);
        m.glow = 1;
        m.box(px, pz, 1.1, 0.25, 17, 18.3, kit.lamp, kit.lamp);
        m.glow = 0;
      }
      return [{ x: mx, z: mz, hw: rx, hd: rz, h: 11 }];
    }
    case "lighthouse": {
      prism(m, mx, mz, 6, 5, 0, 1.2, 8, kit.concrete, kit.stone);
      const bandsUp = 5;
      for (let k = 0; k < bandsUp; k += 1) {
        const r0 = 3 - (k / bandsUp) * 1.1;
        const r1 = 3 - ((k + 1) / bandsUp) * 1.1;
        prism(m, mx, mz, r0, r1, 1.2 + k * 4.4, 1.2 + (k + 1) * 4.4, 8, k % 2 ? kit.red : kit.white);
      }
      prism(m, mx, mz, 2.8, 2.8, 23.2, 23.7, 8, kit.dim, kit.dim);
      m.glow = 1.9;
      prism(m, mx, mz, 1.5, 1.5, 23.7, 26.2, 8, kit.lamp);
      m.glow = 0;
      prism(m, mx, mz, 2, 0, 26.2, 28.6, 8, kit.red);
      return [{ x: mx, z: mz, hw: 4.6, hd: 4.6, h: 28.6 }];
    }
    case "shells": {
      m.box(mx, mz, 16, 11, 0, 0.8, kit.concrete, kit.stone);
      // Each shell is two sails meeting on a rising ridge, closed by a glass wall behind.
      const shell = (cx: number, cz: number, w: number, length: number, peak: number, dir: number) => {
        const y = 0.8;
        const back = cz - (dir * length) / 2;
        const front = cz + (dir * length) / 2;
        const ax = cx;
        const ay = y + peak;
        const az = cz + dir * length * 0.2;
        m.glow = 0.22;
        facing(m, [cx - w, y, back, cx, y, front, ax, ay, az, ax, ay, az], -1, 0.5, 0, kit.white);
        facing(m, [cx, y, front, cx + w, y, back, ax, ay, az, ax, ay, az], 1, 0.5, 0, kit.white);
        m.glow = 0;
        facing(m, [cx + w, y, back, cx - w, y, back, ax, ay, az, ax, ay, az], 0, 0.2, -dir, kit.glass);
      };
      for (const [cx, scale] of [
        [mx - 6.5, 1],
        [mx + 5.5, 0.8],
      ]) {
        shell(cx, mz - 3.5 * scale, 5.4 * scale, 10 * scale, 13 * scale, 1);
        shell(cx, mz + 1.5 * scale, 4.2 * scale, 7.5 * scale, 9.6 * scale, 1);
        shell(cx, mz + 5.2 * scale, 3 * scale, 5.4 * scale, 6.4 * scale, 1);
      }
      shell(mx + 5.5, mz - 7, 3.4, 5.5, 6.5, -1);
      return [{ x: mx, z: mz, hw: 16, hd: 11, h: 13.8 }];
    }
    default: {
      const plots: Plot[] = [];
      for (let i = 0; i < 3; i += 1) {
        const px = mx + (i - 1) * 13;
        const pz = mz + (i === 1 ? -6 : 6);
        const hub = 21;
        prism(m, px, pz, 0.75, 0.4, 0, hub, 6, kit.white);
        m.box(px, pz + 0.5, 0.5, 1.2, hub - 0.4, hub + 0.5, kit.white, kit.white);
        for (let k = 0; k < 3; k += 1) {
          const a = i * 0.7 + (k * Math.PI * 2) / 3;
          beam(m, px, hub, pz + 1.8, px + Math.cos(a) * 8.5, hub + Math.sin(a) * 8.5, pz + 1.8, 0.42, kit.white);
        }
        m.glow = 1.9;
        m.box(px, pz, 0.16, 0.16, hub + 0.5, hub + 0.8, kit.red, kit.red);
        m.glow = 0;
        plots.push({ x: px, z: pz, hw: 0.9, hd: 0.9, h: hub });
      }
      return plots;
    }
  }
}
