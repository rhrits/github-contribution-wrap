import { CanvasTexture, Color, Group, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, MeshPhongMaterial, NearestFilter, PlaneGeometry, RepeatWrapping, SRGBColorSpace } from "three";
import type { YearStats } from "@/lib/wrap/types";
import { BLOCK_TILES, GROUND_PERIOD, PITCH, PITCH_TILES, ROAD_TILES } from "../layout";
import { islandRect, type WorldMap } from "../world-map";
import { MeshBuilder, color, cssOf, mixHex, type Shared } from "./common";

const TILES = GROUND_PERIOD * PITCH_TILES;
const SPAN = GROUND_PERIOD * PITCH;

/**
 * Every street in the world samples one repeating texture: the contribution graph laid flat, seven tiles
 * across (Sunday to Saturday, the weekend rows are the footpaths) and one week per tile along the street.
 * All islands and bridges are a single mesh; the sea is a plane that follows the camera.
 */
export function createGround(shared: Shared, year: YearStats, world: WorldMap, maxAnisotropy: number) {
  const { palette, bin, tier, reducedMotion } = shared;
  const px = tier === "low" ? 4 : 5;
  const canvas = document.createElement("canvas");
  canvas.width = TILES * px;
  canvas.height = TILES * px;
  const ctx = canvas.getContext("2d");

  const asphalt = palette.dark ? "#1b1d24" : "#4a4e5a";
  const paper = palette.dark ? "#3a3644" : "#f3ecdd";
  const road = [-1, 0, 1, 2, 3, 4].map((level) => cssOf(level < 0 ? mixHex(asphalt, palette.heat[0], 0.12) : mixHex(palette.heat[level], asphalt, level === 0 ? 0.78 : 0.58)));
  const path = [-1, 0, 1, 2, 3, 4].map((level) => cssOf(level < 0 ? mixHex(paper, palette.heat[0], 0.3) : mixHex(palette.heat[level], paper, level === 0 ? 0.45 : 0.12)));
  const weeks = year.weeks.length ? year.weeks : [[null, null, null, null, null, null, null]];

  if (ctx) {
    ctx.fillStyle = cssOf(mixHex(asphalt, "#000000", 0.25));
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let tz = 0; tz < TILES; tz += 1) {
      const rowZ = tz % PITCH_TILES;
      const horizontal = rowZ < ROAD_TILES;
      for (let tx = 0; tx < TILES; tx += 1) {
        const rowX = tx % PITCH_TILES;
        if (!horizontal && rowX >= ROAD_TILES) {
          tx += BLOCK_TILES - 1;
          continue;
        }
        const row = horizontal ? rowZ : rowX;
        const along = horizontal ? tx : tz;
        // Each of the eight streets in the tile starts at a different point of the year.
        const street = horizontal ? Math.floor(tz / PITCH_TILES) : GROUND_PERIOD + Math.floor(tx / PITCH_TILES);
        const day = weeks[(street * 13 + along) % weeks.length][row] ?? null;
        const index = day ? Math.max(0, Math.min(4, day.level)) + 1 : 0;
        const footpath = row === 0 || row === ROAD_TILES - 1;
        ctx.fillStyle = footpath ? path[index] : road[index];
        ctx.fillRect(tx * px, tz * px, px - 1, px - 1);
      }
    }
    const plaza = cssOf(mixHex(palette.bgShade, palette.dark ? "#2b2735" : "#cfc6b4", 0.5));
    const seam = cssOf(mixHex(palette.bgShade, palette.dark ? "#000000" : "#8d8474", 0.4));
    const grass = cssOf(mixHex(palette.dark ? "#2f5d3a" : "#8fc47a", palette.bg, 0.25));
    for (let bz = 0; bz < GROUND_PERIOD; bz += 1) {
      for (let bx = 0; bx < GROUND_PERIOD; bx += 1) {
        const x = (bx * PITCH_TILES + ROAD_TILES) * px;
        const z = (bz * PITCH_TILES + ROAD_TILES) * px;
        const size = BLOCK_TILES * px;
        const park = (bx === 1 && bz === 1) || (bx === 3 && bz === 3);
        ctx.fillStyle = seam;
        ctx.fillRect(x - 1, z - 1, size + 1, size + 1);
        ctx.fillStyle = park ? grass : plaza;
        ctx.fillRect(x, z, size - 1, size - 1);
        if (park) {
          ctx.fillStyle = plaza;
          ctx.fillRect(x + size / 2 - px, z, px * 2, size - 1);
          ctx.fillRect(x, z + size / 2 - px, size - 1, px * 2);
        }
      }
    }
  }

  const texture = bin.add(new CanvasTexture(canvas));
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = NearestFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = Math.min(tier === "low" ? 2 : 4, maxAnisotropy);

  // Streets: one quad per island and per bridge, with world-aligned UVs so the paving lines up everywhere.
  const streets = new MeshBuilder();
  const decor = new MeshBuilder();
  const white = new Color(1, 1, 1);
  const sand = mixHex(palette.dark ? "#5d5647" : "#ecd9a8", palette.bg, 0.2);
  const rail = color(palette.dark ? "#8b8798" : "#f3ecdd");
  const railTop = color(palette.accents[0]);
  const quad = (x0: number, z0: number, x1: number, z1: number) => {
    streets.flat((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, 0, white, [x0 / SPAN, 1 - z1 / SPAN, x1 / SPAN, 1 - z0 / SPAN]);
  };
  for (const island of world.islands) {
    const r = islandRect(island);
    quad(r.x0, r.z0, r.x1, r.z1);
    decor.flat((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2 + 9, (r.z1 - r.z0) / 2 + 9, -0.14, sand);
  }
  for (const b of world.bridges) {
    quad(b.x0, b.z0, b.x1, b.z1);
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    if (b.alongX) {
      const half = (b.x1 - b.x0) / 2 - 4;
      for (const z of [b.z0 + 0.25, b.z1 - 0.25]) {
        decor.box(cx, z, half, 0.25, 0, 1.1, rail, railTop);
        for (let x = b.x0 + 12; x < b.x1 - 8; x += 29) decor.box(x, z, 0.3, 0.3, 1.1, 5.2, rail, railTop);
      }
      decor.box(cx, cz, half, (b.z1 - b.z0) / 2, -0.9, -0.02, rail, rail);
    } else {
      const half = (b.z1 - b.z0) / 2 - 4;
      for (const x of [b.x0 + 0.25, b.x1 - 0.25]) {
        decor.box(x, cz, 0.25, half, 0, 1.1, rail, railTop);
        for (let z = b.z0 + 12; z < b.z1 - 8; z += 29) decor.box(x, z, 0.3, 0.3, 1.1, 5.2, rail, railTop);
      }
      decor.box(cx, cz, (b.x1 - b.x0) / 2, half, -0.9, -0.02, rail, rail);
    }
  }

  const group = new Group();
  // Phong keeps a grazing-angle sheen even with black specular, so the highlight is scaled by a uniform:
  // dry streets shade exactly like Lambert, and rain turns the gloss up.
  const gloss = { value: 0 };
  // The low tier skips the highlight altogether: the streets fill half the screen, and wet ones just darken.
  const streetMaterial = tier === "low" ? new MeshLambertMaterial({ map: texture }) : new MeshPhongMaterial({ map: texture, specular: 0x10131a, shininess: 70 });
  if (streetMaterial instanceof MeshPhongMaterial) {
    streetMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.wetGloss = gloss;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "uniform float wetGloss;\n#include <common>")
        .replace("reflectedLight.directSpecular +", "reflectedLight.directSpecular * wetGloss +");
    };
  }
  const streetMesh = new Mesh(streets.build(false), streetMaterial);
  const decorMesh = new Mesh(decor.build(true), new MeshLambertMaterial({ vertexColors: true }));
  streetMesh.frustumCulled = false;
  decorMesh.frustumCulled = false;

  // Sea: a wave-lined texture drifting slowly under fog.
  const waves = document.createElement("canvas");
  waves.width = 128;
  waves.height = 128;
  const wctx = waves.getContext("2d");
  const seaBase = mixHex(palette.accents[2], palette.dark ? "#0d1020" : "#bcd7e6", 0.55);
  if (wctx) {
    wctx.fillStyle = cssOf(seaBase);
    wctx.fillRect(0, 0, 128, 128);
    wctx.strokeStyle = cssOf(seaBase.clone().lerp(new Color(1, 1, 1), palette.dark ? 0.12 : 0.35));
    wctx.lineWidth = 2;
    wctx.lineCap = "round";
    for (let i = 0; i < 9; i += 1) {
      const x = (i * 53) % 128;
      const y = (i * 37 + 11) % 128;
      wctx.beginPath();
      wctx.moveTo(x, y);
      wctx.quadraticCurveTo(x + 9, y - 5, x + 18, y);
      wctx.stroke();
    }
  }
  const waveTexture = bin.add(new CanvasTexture(waves));
  waveTexture.colorSpace = SRGBColorSpace;
  waveTexture.wrapS = RepeatWrapping;
  waveTexture.wrapT = RepeatWrapping;
  const SEA = 5000;
  const SEA_TILE = 46;
  waveTexture.repeat.set(SEA / SEA_TILE, SEA / SEA_TILE);
  // Lit, so the sea darkens with the sky at night and in storms; the tint keeps its daytime brightness.
  const sea = new Mesh(new PlaneGeometry(SEA, SEA), new MeshLambertMaterial({ map: waveTexture, color: 0xcfcfcf }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.7;
  sea.frustumCulled = false;

  group.add(streetMesh, decorMesh, sea);
  bin.addTree(group);

  const update = (time: number, x: number, z: number) => {
    // Snap to the wave tile so the pattern stays put while the plane follows the camera.
    sea.position.x = Math.round(x / SEA_TILE) * SEA_TILE;
    sea.position.z = Math.round(z / SEA_TILE) * SEA_TILE;
    if (!reducedMotion) waveTexture.offset.set(time * 0.012, Math.sin(time * 0.35) * 0.02);
  };

  let wetness = 0;
  /** Darker, glossier streets as rain soaks in. `amount` is 0 (dry) to 1 (soaked); cheap to call every frame. */
  const setWet = (amount: number) => {
    const next = Math.max(0, Math.min(1, amount));
    if (Math.abs(next - wetness) < 0.004 && (next > 0 || wetness === 0)) return;
    wetness = next;
    streetMaterial.color.setRGB(1 - 0.36 * next, 1 - 0.33 * next, 1 - 0.26 * next);
    gloss.value = next;
  };

  return { group, update, setWet };
}
