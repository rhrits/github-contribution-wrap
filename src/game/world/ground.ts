import { CanvasTexture, Group, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshLambertMaterial, NearestFilter, PlaneGeometry, SRGBColorSpace } from "three";
import { monthOf } from "@/lib/wrap/stats";
import type { YearStats } from "@/lib/wrap/types";
import { BLOCK_TILES, BLOCKS_X, BLOCKS_Z, CITY_D, CITY_W, DISTRICT_BLOCKS, PITCH_TILES, ROAD_TILES, TILE, TILES_X, TILES_Z, monthAt } from "../layout";
import { cssOf, mixHex, type Shared } from "./common";

/**
 * The whole street grid is one textured plane. Every road is the contribution graph laid flat:
 * seven tiles across (Sunday to Saturday, the weekend rows are the footpaths), one week per tile
 * along the street, starting at the district's own month.
 */
export function createGround(shared: Shared, year: YearStats, maxAnisotropy: number) {
  const { palette, bin, tier } = shared;
  const px = tier === "low" ? 4 : 5;
  const canvas = document.createElement("canvas");
  canvas.width = TILES_X * px;
  canvas.height = TILES_Z * px;
  const ctx = canvas.getContext("2d");

  const asphalt = palette.dark ? "#1b1d24" : "#4a4e5a";
  const paper = palette.dark ? "#3a3644" : "#f3ecdd";
  const road = [-1, 0, 1, 2, 3, 4].map((level) => cssOf(level < 0 ? mixHex(asphalt, palette.heat[0], 0.12) : mixHex(palette.heat[level], asphalt, level === 0 ? 0.78 : 0.58)));
  const path = [-1, 0, 1, 2, 3, 4].map((level) => cssOf(level < 0 ? mixHex(paper, palette.heat[0], 0.3) : mixHex(palette.heat[level], paper, level === 0 ? 0.45 : 0.12)));

  const weeks = year.weeks.length ? year.weeks : [[null, null, null, null, null, null, null]];
  const monthWeek = Array.from({ length: 12 }, (_, month) => {
    const found = weeks.findIndex((week) => week.some((day) => day !== null && monthOf(day.date) === month));
    return found >= 0 ? found : Math.floor((month * weeks.length) / 12);
  });

  if (ctx) {
    ctx.fillStyle = cssOf(mixHex(asphalt, "#000000", 0.25));
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let tz = 0; tz < TILES_Z; tz += 1) {
      const rowZ = tz % PITCH_TILES;
      const horizontal = rowZ < ROAD_TILES;
      for (let tx = 0; tx < TILES_X; tx += 1) {
        const rowX = tx % PITCH_TILES;
        if (!horizontal && rowX >= ROAD_TILES) {
          // Skip across the block interior in one step.
          tx += BLOCK_TILES - 1;
          continue;
        }
        const row = horizontal ? rowZ : rowX;
        const along = horizontal ? tx : tz;
        const month = monthAt((tx + 0.5) * TILE, (tz + 0.5) * TILE);
        const day = weeks[(monthWeek[month] + along) % weeks.length][row] ?? null;
        const index = day ? Math.max(0, Math.min(4, day.level)) + 1 : 0;
        const footpath = row === 0 || row === ROAD_TILES - 1;
        ctx.fillStyle = footpath ? path[index] : road[index];
        ctx.fillRect(tx * px, tz * px, px - 1, px - 1);
      }
    }
    const plaza = cssOf(mixHex(palette.bgShade, palette.dark ? "#2b2735" : "#cfc6b4", 0.5));
    const seam = cssOf(mixHex(palette.bgShade, palette.dark ? "#000000" : "#8d8474", 0.4));
    const grass = cssOf(mixHex(palette.dark ? "#2f5d3a" : "#8fc47a", palette.bg, 0.25));
    for (let bz = 0; bz < BLOCKS_Z; bz += 1) {
      for (let bx = 0; bx < BLOCKS_X; bx += 1) {
        const x = (bx * PITCH_TILES + ROAD_TILES) * px;
        const z = (bz * PITCH_TILES + ROAD_TILES) * px;
        const size = BLOCK_TILES * px;
        const park = bx % DISTRICT_BLOCKS === 1 && bz % DISTRICT_BLOCKS === 1;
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
  texture.magFilter = NearestFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = Math.min(tier === "low" ? 2 : 4, maxAnisotropy);

  const group = new Group();
  const material = new MeshLambertMaterial({ map: texture });
  const ground = new Mesh(new PlaneGeometry(CITY_W, CITY_D), material);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(CITY_W / 2, 0, CITY_D / 2);
  const sea = new Mesh(new PlaneGeometry(6000, 6000), new MeshBasicMaterial({ color: mixHex(palette.accents[2], palette.dark ? "#0d1020" : "#bcd7e6", 0.55) }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(CITY_W / 2, -0.5, CITY_D / 2);
  group.add(ground, sea);
  return { group, groundMaterial: material, seaMaterial: sea.material };
}
