import type { Ctx2D, Rect } from "@/engine/types";
import type { Palette } from "@/engine/palettes";
import type { ContributionDay } from "@/lib/wrap/types";
import { clamp, spring } from "@/engine/ease";
import { drawFire } from "./fire";
import { alpha, mix, transformScale } from "./util";

type FloorOptions = { t: number; palette: Palette; horizon?: number; speed?: number; color?: string };

/**
 * Perspective ground grid scrolling towards the viewer. `horizon` is a fraction of rect height.
 * Screen y of a depth z is horizonY + D / z (z = 1 at the bottom edge), so lines bunch up at the horizon.
 */
export function drawPerspectiveFloor(ctx: Ctx2D, rect: Rect, o: FloorOptions) {
  const { t, palette } = o;
  const horizonY = rect.y + rect.h * clamp(o.horizon ?? 0.38, 0.05, 0.9);
  const bottom = rect.y + rect.h;
  const depth = bottom - horizonY;
  const cx = rect.x + rect.w / 2;
  const speed = o.speed ?? 1;
  const line = o.color ?? (palette.dark ? palette.accents[0] : palette.ink);
  const unit = Math.min(rect.w, rect.h) / 1080;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();

  const ground = ctx.createLinearGradient(0, horizonY, 0, bottom);
  ground.addColorStop(0, mix(palette.bgShade, palette.heat[2], palette.dark ? 0.25 : 0.12));
  ground.addColorStop(1, palette.bg);
  ctx.fillStyle = ground;
  ctx.fillRect(rect.x, horizonY, rect.w, depth);

  // Horizon glow, as if the island's kiln sits just past the edge.
  const glow = ctx.createLinearGradient(0, horizonY - rect.h * 0.18, 0, horizonY + depth * 0.25);
  glow.addColorStop(0, alpha(palette.fire[2], 0));
  glow.addColorStop(0.42, alpha(palette.fire[2], palette.dark ? 0.32 : 0.2));
  glow.addColorStop(0.5, alpha(palette.fire[1], palette.dark ? 0.45 : 0.28));
  glow.addColorStop(1, alpha(palette.fire[2], 0));
  ctx.fillStyle = glow;
  ctx.fillRect(rect.x, horizonY - rect.h * 0.18, rect.w, rect.h * 0.18 + depth * 0.25);

  const lw = Math.max(1, 2 * unit * transformScale(ctx)) / transformScale(ctx);
  // Depth lines.
  const spacing = 0.55;
  const offset = (((t * speed) % 1) + 1) % 1;
  for (let k = 0; k < 60; k += 1) {
    const z = 1 + (k - offset) * spacing;
    if (z <= 0.2) continue;
    const y = horizonY + depth / z;
    if (y > bottom + 2) continue;
    const near = clamp((y - horizonY) / depth);
    if (near < 0.01) break;
    ctx.strokeStyle = alpha(line, (palette.dark ? 0.5 : 0.3) * Math.sqrt(near));
    ctx.lineWidth = lw * (0.5 + near);
    ctx.beginPath();
    ctx.moveTo(rect.x, y);
    ctx.lineTo(rect.x + rect.w, y);
    ctx.stroke();
  }
  // Rays converging on the vanishing point.
  const rays = 22;
  const spread = rect.w * 1.6;
  for (let i = 0; i <= rays; i += 1) {
    const u = i / rays - 0.5;
    const gradient = ctx.createLinearGradient(0, horizonY, 0, bottom);
    gradient.addColorStop(0, alpha(line, 0));
    gradient.addColorStop(1, alpha(line, palette.dark ? 0.5 : 0.3));
    ctx.strokeStyle = gradient;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(cx, horizonY);
    ctx.lineTo(cx + u * spread * 2, bottom + depth * 0.001);
    ctx.stroke();
  }
  ctx.restore();
}

type IsoOptions = { t: number; palette: Palette; seed: number; appear?: number; fireOnPeak?: boolean; quality?: number };

/**
 * Extruded isometric contribution calendar fitted inside `rect`: columns are weeks (to the lower
 * right), rows are weekdays (to the lower left). Cells rise in a diagonal wave from `appear`.
 */
export function drawIsoHeatmap(ctx: Ctx2D, rect: Rect, weeks: (ContributionDay | null)[][], o: IsoOptions) {
  const { t, palette, seed } = o;
  const appear = o.appear ?? 0;
  const cols = Math.max(1, weeks.length);
  const rows = 7;
  // Dimetric axes (screen units per cell): weeks run gently down-right, weekdays down-left,
  // so a year-long strip fills a wide card instead of a steep 45° diagonal.
  const ax = 1;
  const ay = 0.3;
  const bx = -0.62;
  const by = 0.36;
  const pad = 0.6;
  const zMaxF = 4.2;
  const slabF = 0.3;
  const wu = (cols + 2 * pad) * ax + (rows + 2 * pad) * -bx;
  const hu = (cols + 2 * pad) * ay + (rows + 2 * pad) * by + zMaxF + slabF + 0.6;
  const k = Math.min(rect.w / wu, rect.h / hu);
  const tw = k * 0.9;
  const th = k * by;
  const zMax = k * zMaxF;
  const slab = k * slabF;
  const left = rect.x + (rect.w - wu * k) / 2;
  const top = rect.y + (rect.h - hu * k) / 2 + k * 0.6;
  const ox = left + pad * ax * k - (rows + pad) * bx * k;
  const oy = top + zMax + pad * (ay + by) * k;

  let max = 0;
  let peakC = -1;
  let peakR = -1;
  for (let c = 0; c < weeks.length; c += 1) {
    for (let r = 0; r < weeks[c].length; r += 1) {
      const day = weeks[c][r];
      if (day && day.count > max) {
        max = day.count;
        peakC = c;
        peakR = r;
      }
    }
  }
  const P = (c: number, r: number, z: number): [number, number] => [ox + (c * ax + r * bx) * k, oy + (c * ay + r * by) * k - z];
  const shadeTo = palette.dark ? "#0B0910" : palette.ink;

  ctx.save();
  // Plinth under the calendar with a soft ground shadow.
  const plinth: [number, number][] = [P(-pad, -pad, 0), P(cols + pad, -pad, 0), P(cols + pad, rows + pad, 0), P(-pad, rows + pad, 0)];
  const ts = transformScale(ctx);
  ctx.save();
  ctx.shadowColor = palette.dark ? "rgba(0,0,0,0.55)" : alpha(palette.ink, 0.25);
  ctx.shadowBlur = tw * 2.2 * ts;
  ctx.shadowOffsetY = tw * 1.2 * ts;
  ctx.beginPath();
  ctx.moveTo(plinth[0][0], plinth[0][1] + slab);
  for (const [px, py] of plinth.slice(1)) ctx.lineTo(px, py + slab);
  ctx.closePath();
  ctx.fillStyle = mix(palette.bgShade, shadeTo, 0.25);
  ctx.fill();
  ctx.restore();
  // Plinth sides then top.
  const [, b, c2, d] = plinth;
  ctx.beginPath();
  ctx.moveTo(d[0], d[1]);
  ctx.lineTo(c2[0], c2[1]);
  ctx.lineTo(c2[0], c2[1] + slab);
  ctx.lineTo(d[0], d[1] + slab);
  ctx.closePath();
  ctx.fillStyle = mix(palette.bgShade, shadeTo, 0.22);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(c2[0], c2[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.lineTo(b[0], b[1] + slab);
  ctx.lineTo(c2[0], c2[1] + slab);
  ctx.closePath();
  ctx.fillStyle = mix(palette.bgShade, shadeTo, 0.34);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(plinth[0][0], plinth[0][1]);
  for (const [px, py] of plinth.slice(1)) ctx.lineTo(px, py);
  ctx.closePath();
  ctx.fillStyle = mix(palette.bgShade, palette.bg, 0.3);
  ctx.fill();

  // Cells, back to front.
  const order: { c: number; r: number }[] = [];
  for (let c = 0; c < cols; c += 1) for (let r = 0; r < rows; r += 1) order.push({ c, r });
  order.sort((a, b2) => a.c * ay + a.r * by - (b2.c * ay + b2.r * by) || a.c - b2.c);
  const gap = 0.1;
  const edge = palette.dark ? "rgba(255,240,220,0.18)" : "rgba(255,252,244,0.55)";
  let peakTop: [number, number] | null = null;
  let peakRise = 0;
  for (const { c, r } of order) {
    const day = weeks[c]?.[r];
    if (!day) continue;
    const rise = clamp(spring(t - appear - (c + r) * 0.014 - (hash01(seed, c, r) * 0.05), { k: 150, c: 13 }), 0, 1.2);
    const level = Math.max(0, Math.min(4, day.level | 0));
    const hNorm = max > 0 && day.count > 0 ? Math.sqrt(day.count / max) : 0;
    const z = (tw * 0.18 + hNorm * zMax) * rise;
    const color = palette.heat[level];
    const x0 = c + gap;
    const x1 = c + 1 - gap;
    const y0 = r + gap;
    const y1 = r + 1 - gap;
    const top = [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];
    const base = [P(x1, y0, 0), P(x1, y1, 0), P(x0, y1, 0)];
    // Left-front face (along the r = y1 edge).
    ctx.beginPath();
    ctx.moveTo(top[3][0], top[3][1]);
    ctx.lineTo(top[2][0], top[2][1]);
    ctx.lineTo(base[1][0], base[1][1]);
    ctx.lineTo(base[2][0], base[2][1]);
    ctx.closePath();
    ctx.fillStyle = mix(color, shadeTo, palette.dark ? 0.3 : 0.2);
    ctx.fill();
    // Right-front face (along the c = x1 edge).
    ctx.beginPath();
    ctx.moveTo(top[1][0], top[1][1]);
    ctx.lineTo(top[2][0], top[2][1]);
    ctx.lineTo(base[1][0], base[1][1]);
    ctx.lineTo(base[0][0], base[0][1]);
    ctx.closePath();
    ctx.fillStyle = mix(color, shadeTo, palette.dark ? 0.48 : 0.36);
    ctx.fill();
    // Top.
    ctx.beginPath();
    ctx.moveTo(top[0][0], top[0][1]);
    for (const [px, py] of top.slice(1)) ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (level > 0) {
      ctx.beginPath();
      ctx.moveTo(top[3][0], top[3][1]);
      ctx.lineTo(top[0][0], top[0][1]);
      ctx.lineTo(top[1][0], top[1][1]);
      ctx.strokeStyle = edge;
      ctx.lineWidth = Math.max(0.75, tw * 0.07);
      ctx.stroke();
    }
    if (c === peakC && r === peakR) {
      peakTop = P(c + 0.5, r + 0.5, z);
      peakRise = rise;
    }
  }

  if (o.fireOnPeak && peakTop && peakRise > 0.2) {
    const [fx, fy] = peakTop;
    drawFire(ctx, {
      x: fx,
      y: fy + th * 0.15,
      width: tw * 2.2 * clamp(peakRise),
      intensity: 0.75,
      t,
      seed: seed + 404,
      palette,
      quality: o.quality,
    });
  }
  ctx.restore();
}

function hash01(seed: number, c: number, r: number) {
  let n = Math.imul(seed ^ (c * 374761393) ^ (r * 668265263), 1274126177);
  n ^= n >>> 13;
  return ((n >>> 0) % 1000) / 1000;
}
