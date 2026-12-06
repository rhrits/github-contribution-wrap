import type { Ctx2D, Rect } from "@/engine/types";
import type { Palette } from "@/engine/palettes";
import { clamp } from "@/engine/ease";
import { hash, hash2, noise1 } from "@/engine/rng";
import { alpha, flamePath, luminance, mix } from "./util";

/** Colour along the palette's fire ramp; p = 0 is white-hot, p = 1 is transparent smoke. */
export function fireColor(palette: Palette, p: number, a = 1) {
  const ramp = palette.fire;
  const x = clamp(p) * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(x));
  return alpha(mix(ramp[i], ramp[i + 1], x - i), a);
}

type FireOptions = { x: number; y: number; width: number; intensity: number; t: number; seed: number; palette: Palette; quality?: number };

/**
 * Kiln fire: soft glow core, layered flame tongues, stateless streak particles and (above 0.8)
 * rising sparks. Every particle is closed-form in `t`, so any frame can be drawn on its own.
 */
export function drawFire(ctx: Ctx2D, o: FireOptions) {
  const { x, y, width: w, t, seed, palette } = o;
  const intensity = clamp(o.intensity);
  const quality = clamp(o.quality ?? 1, 0.1, 1);
  const h = w * (0.8 + 2.2 * intensity);
  const additive = palette.dark;

  ctx.save();

  // Glow pool on the ground and behind the flame.
  const flicker = 0.92 + 0.08 * Math.sin(t * 13 + seed) * Math.sin(t * 7.3 + seed * 0.7);
  ctx.globalCompositeOperation = additive ? "lighter" : "source-over";
  const glowR = Math.max(w * 0.9, h * 0.62) * flicker;
  const glow = ctx.createRadialGradient(x, y - h * 0.28, 0, x, y - h * 0.28, glowR);
  glow.addColorStop(0, fireColor(palette, 0.35, additive ? 0.4 : 0.22));
  glow.addColorStop(0.5, fireColor(palette, 0.55, additive ? 0.12 : 0.07));
  glow.addColorStop(1, fireColor(palette, 0.7, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(x - glowR, y - h * 0.28 - glowR, glowR * 2, glowR * 2);

  // Flame body: one dominant tongue with flanking licks, in three nested heat layers.
  ctx.globalCompositeOperation = "source-over";
  const tongues: [number, number, number][] = [
    [-0.27, 0.6, 0.52],
    [0.27, 0.66, 0.52],
    [0, 1, 0.8],
  ];
  if (intensity > 0.55) tongues.unshift([-0.42, 0.36, 0.34], [0.42, 0.4, 0.34]);
  const layers: [number, number, number][] = [
    [0.62, 1, 0.93],
    [0.38, 0.7, 1],
    [0.14, 0.42, 1],
  ];
  layers.forEach(([rampPos, scale, a], li) => {
    ctx.beginPath();
    tongues.forEach(([u, hf, wf], k) => {
      const n = noise1(t * (2.4 + hash2(k, seed) * 1.6) + k * 7.1, seed + k);
      const th = h * scale * hf * (0.8 + 0.3 * n);
      const tw = w * wf * (0.55 + 0.45 * scale);
      const tx = x + u * w * (0.4 + 0.6 * scale);
      const sway = Math.sin(t * (3.1 + k * 0.7) + seed + k * 2) * 0.5 + (noise1(t * 1.4, seed + 99) - 0.5) * 0.8;
      flamePath(ctx, tx, y - li * w * 0.02, tw, th, sway, 0.4 + n * 0.6);
    });
    ctx.globalAlpha = a;
    ctx.fillStyle = fireColor(palette, rampPos);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // Coal bed: grounds the flame.
  const bed = ctx.createRadialGradient(x, y, 0, x, y, w * 0.6);
  bed.addColorStop(0, fireColor(palette, 0.1, 0.9));
  bed.addColorStop(1, fireColor(palette, 0.45, 0));
  ctx.fillStyle = bed;
  ctx.beginPath();
  ctx.ellipse(x, y - w * 0.02, w * 0.6, w * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Streak particles: licks that break off the top and rise.
  ctx.globalCompositeOperation = additive ? "lighter" : "source-over";
  ctx.lineCap = "round";
  const count = Math.round((14 + 70 * intensity) * quality);
  const life = 0.7 + 0.5 * intensity;
  for (let i = 0; i < count; i += 1) {
    const r = hash2(seed, i * 3 + 1);
    const r2 = hash2(seed, i * 3 + 2);
    const r3 = hash2(seed, i * 3 + 3);
    const lifeI = life * (0.7 + r3 * 0.6);
    const age = ((((t + r * lifeI) % lifeI) + lifeI) % lifeI) / lifeI;
    const spread = (r2 - 0.5) * w * 0.7 * (1 - age * 0.6);
    const wobble = Math.sin(age * 6 + r * 20 + t * 3) * w * 0.07 * age;
    const px = x + spread + wobble;
    const py = y - h * (0.3 + age * (0.75 + r3 * 0.4));
    const len = ((6 + 30 * intensity) * (1 - age) + 4) * (w / 120);
    const tail = Math.min(py + len, y - h * 0.2);
    if (tail <= py) continue;
    ctx.globalAlpha = (1 - age) ** 1.4 * Math.min(1, age * 8) * (additive ? 0.85 : 0.9);
    ctx.strokeStyle = fireColor(palette, 0.15 + age * 0.6 + r * 0.1);
    ctx.lineWidth = Math.max(1, (1 - age * 0.7) * w * 0.028 * (0.6 + r3 * 0.8));
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - Math.sin(t * 3 + r * 20) * w * 0.02, tail);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Sparks: only for a real heatwave.
  if (intensity > 0.8) {
    const sparks = Math.round(((intensity - 0.8) / 0.2) * 26 * quality) + 4;
    for (let i = 0; i < sparks; i += 1) {
      const r = hash2(seed + 17, i);
      const r2 = hash2(seed + 31, i);
      const lifeI = 1.6 + r2 * 1.2;
      const age = (((t + r * lifeI) % lifeI) + lifeI) % lifeI / lifeI;
      const px = x + (r2 - 0.5) * w * 1.2 + Math.sin(t * 2 + i) * w * 0.15 * age;
      const py = y - h * 0.3 - age * h * 1.1;
      ctx.globalAlpha = (1 - age) * (age < 0.1 ? age * 10 : 1);
      ctx.fillStyle = fireColor(palette, 0.05 + age * 0.4);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1, w * 0.018 * (1 - age * 0.5)), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

type EmberOptions = { t: number; seed: number; density: number; palette: Palette; quality?: number };

/** Slow rising ember field, clipped to `rect`. Meant to sit behind glass panes. */
export function drawEmbers(ctx: Ctx2D, rect: Rect, o: EmberOptions) {
  const { t, seed, palette } = o;
  const quality = clamp(o.quality ?? 1, 0.1, 1);
  const area = (rect.w * rect.h) / (1080 * 1080);
  const unit = Math.sqrt(rect.w * rect.h) / 1080;
  const count = Math.round(Math.max(0, o.density) * 90 * area * quality);
  if (count <= 0) return;
  const additive = palette.dark;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  ctx.globalCompositeOperation = additive ? "lighter" : "source-over";
  for (let i = 0; i < count; i += 1) {
    const r = hash2(seed, i);
    const r2 = hash2(seed + 7, i);
    const r3 = hash2(seed + 13, i);
    const life = 6 + r3 * 6;
    const age = (((t + r * life) % life) + life) % life / life;
    const drift = Math.sin(t * (0.4 + r2) + i) * 30 * unit + (noise1(t * 0.3 + i, seed) - 0.5) * 60 * unit;
    const px = rect.x + r2 * rect.w + drift;
    const py = rect.y + rect.h * 1.05 - age * rect.h * 1.15;
    const size = (2 + r3 * 4) * unit * (1 - age * 0.5);
    const twinkle = 0.65 + 0.35 * Math.sin(t * (5 + r * 6) + i);
    const fade = Math.min(1, age * 6) * (1 - age) * twinkle;
    const heat = 0.15 + age * 0.55 + r * 0.15;
    ctx.globalAlpha = fade * (additive ? 0.35 : 0.22);
    ctx.fillStyle = fireColor(palette, heat + 0.1);
    ctx.beginPath();
    ctx.arc(px, py, size * 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = fade;
    ctx.fillStyle = fireColor(palette, heat);
    ctx.beginPath();
    ctx.arc(px, py, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

type RisoFlameOptions = { x: number; y: number; size: number; t: number; seed: number; palette: Palette };

/**
 * Flat three-ink printed flame for paper contexts: nested flame shapes in heat[2..4], ordered so
 * the palest ink is the core, each plate slightly misregistered like a riso print.
 */
export function drawRisoFlame(ctx: Ctx2D, o: RisoFlameOptions) {
  const { x, y, size, t, seed, palette } = o;
  const inks = [palette.heat[2], palette.heat[3], palette.heat[4]].sort((a, b) => luminance(a) - luminance(b));
  const w = size * 0.74;
  const sway = Math.sin(t * 2.4 + seed) * 0.5 + (noise1(t * 0.9, seed) - 0.5) * 0.6;
  const plates: [number, number][] = [
    [1, 1],
    [0.7, 0.76],
    [0.42, 0.5],
  ];
  ctx.save();
  plates.forEach(([scaleW, scaleH], i) => {
    const dx = (hash(seed * 3 + i) - 0.5) * size * 0.04;
    const dy = (hash(seed * 5 + i) - 0.5) * size * 0.03;
    const breathe = 1 + Math.sin(t * 3.2 + i * 1.7 + seed) * 0.03 * (i + 1);
    ctx.beginPath();
    flamePath(ctx, x + dx, y + dy, w * scaleW, size * scaleH * breathe, sway * (1 + i * 0.4), 1 - i * 0.25);
    ctx.fillStyle = inks[i];
    ctx.fill();
  });
  ctx.restore();
}
