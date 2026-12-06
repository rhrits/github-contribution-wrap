import type { Ctx2D } from "@/engine/types";
import type { Palette } from "@/engine/palettes";
import { spring } from "@/engine/ease";
import { hash, hash2, hashString, noise1 } from "@/engine/rng";
import { alpha, deepInk, flamePath, mix, roundRectPath, sparklePath } from "./util";

export type MascotId = "pip" | "ember" | "sprout" | "mote";
export type MascotPose = "idle" | "happy" | "shocked" | "sleepy" | "cheer" | "proud" | "worried" | "cool";

export const MASCOT_IDS: MascotId[] = ["pip", "ember", "sprout", "mote"];
export const MASCOT_POSES: MascotPose[] = ["idle", "happy", "shocked", "sleepy", "cheer", "proud", "worried", "cool"];

type MascotOptions = {
  x: number;
  y: number;
  size: number;
  pose: MascotPose;
  t: number;
  seed: number;
  palette: Palette;
  tint?: string;
  enterAt?: number;
  /** Ember's ambient glow; turn off where the mascot needs a clean silhouette (stickers). */
  glow?: boolean;
};

type Look = {
  u: number;
  t: number;
  pose: MascotPose;
  blink: boolean;
  seed: number;
  palette: Palette;
  ink: string;
  lw: number;
  cream: string;
  mouth: string;
  tongue: string;
  cheek: string;
  tint?: string;
  glow: boolean;
};

const TAU = Math.PI * 2;

/** Width and height of the area a mascot can cover (all poses), with (x, y) at the bottom centre. */
export function mascotBounds(id: MascotId, size: number) {
  const box: Record<MascotId, [number, number]> = {
    pip: [1.5, 1.42],
    ember: [1.2, 1.62],
    sprout: [1.24, 1.56],
    mote: [1.64, 1.26],
  };
  const [w, h] = box[id];
  return { w: w * size, h: h * size };
}

function isBlinking(t: number, seed: number) {
  const period = 3.1 + hash(seed) * 1.9;
  const k = Math.floor(t / period);
  const start = hash2(k, seed) * (period - 0.4);
  const local = t - k * period - start;
  return local >= 0 && local < 0.13;
}

function motion(pose: MascotPose, t: number, u: number) {
  const b = Math.sin((t * TAU) / 2.4);
  switch (pose) {
    case "happy": {
      const hop = Math.abs(Math.sin(t * Math.PI * 1.5));
      const land = (1 - hop) ** 6;
      return {
        lift: hop * 0.07 * u,
        sx: 1 + land * 0.07,
        sy: 1 - land * 0.07,
        rot: 0,
        dx: 0,
      };
    }
    case "shocked":
      return {
        lift: 0.025 * u,
        sx: 0.92,
        sy: 1.09 + 0.01 * Math.sin(t * 31),
        rot: 0,
        dx: Math.sin(t * 45) * 0.004 * u,
      };
    case "sleepy": {
      const slow = Math.sin((t * TAU) / 3.6);
      return {
        lift: 0,
        sx: 1.04 - 0.02 * slow,
        sy: 0.93 + 0.025 * slow,
        rot: 0.07,
        dx: 0,
      };
    }
    case "cheer": {
      const jump = Math.abs(Math.sin(t * Math.PI * 1.8));
      const land = (1 - jump) ** 6;
      return {
        lift: jump * 0.13 * u,
        sx: 1 + land * 0.09 - jump * 0.03,
        sy: 1 - land * 0.09 + jump * 0.05,
        rot: Math.sin(t * Math.PI * 1.8) * 0.03,
        dx: 0,
      };
    }
    case "proud":
      return { lift: 0, sx: 0.99, sy: 1.035 + 0.012 * b, rot: -0.05, dx: 0 };
    case "worried":
      return {
        lift: 0,
        sx: 1.02,
        sy: 0.97 + 0.01 * b,
        rot: 0,
        dx: Math.sin(t * 38) * 0.006 * u,
      };
    case "cool": {
      const nod = Math.abs(Math.sin(t * Math.PI * 1.1));
      return {
        lift: nod * 0.015 * u,
        sx: 1,
        sy: 1 + nod * 0.01,
        rot: 0.05,
        dx: 0,
      };
    }
    default:
      return { lift: 0, sx: 1 - 0.018 * b, sy: 1 + 0.022 * b, rot: 0, dx: 0 };
  }
}

/** Draws a mascot standing on (x, y). `size` is the body height in canvas pixels. */
export function drawMascot(ctx: Ctx2D, id: MascotId, o: MascotOptions) {
  const u = o.size;
  let grow = 1;
  let wobble = 0;
  if (o.enterAt !== undefined) {
    const e = o.t - o.enterAt;
    if (e < 0) return;
    grow = spring(e, { k: 240, c: 15 });
    wobble = spring(e, { k: 340, c: 9 }) - 1;
  }
  if (grow <= 0.001) return;
  const m = motion(o.pose, o.t, u);
  const idSeed = hashString(id) ^ o.seed;
  const palette = o.palette;
  const look: Look = {
    u,
    t: o.t,
    pose: o.pose,
    blink: isBlinking(o.t, idSeed),
    seed: o.seed,
    palette,
    ink: deepInk(palette),
    lw: Math.max(1, u * 0.042),
    cream: "#FFFBF0",
    mouth: mix(deepInk(palette), "#7A1E3A", 0.55),
    tongue: mix(palette.accents[1], "#FF8A80", 0.5),
    cheek: alpha(palette.accents[1], 0.42),
    tint: o.tint,
    glow: o.glow !== false,
  };

  ctx.save();
  ctx.translate(o.x + m.dx, o.y - m.lift);
  ctx.rotate(m.rot);
  ctx.scale(m.sx * grow * (1 - wobble * 0.6), m.sy * grow * (1 + wobble));
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (id === "pip") drawPip(ctx, look);
  else if (id === "ember") drawEmber(ctx, look);
  else if (id === "sprout") drawSprout(ctx, look);
  else drawMote(ctx, look);
  ctx.restore();
}

/* ---------------------------------------------------------------- shared parts */

/** Capsule limb with an outline, through the given points. */
function limb(ctx: Ctx2D, pts: [number, number][], width: number, fill: string, look: Look) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const [px, py] of pts.slice(1)) ctx.lineTo(px, py);
  ctx.lineWidth = width + look.lw * 2;
  ctx.strokeStyle = look.ink;
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = fill;
  ctx.stroke();
}

/** Fill `path` with `base`, a lower-right shade crescent and an upper-left highlight, then outline it. */
function shadedBody(ctx: Ctx2D, path: () => void, base: string, shade: string, look: Look, shift: number, outline = true) {
  ctx.beginPath();
  path();
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.translate(-shift, -shift);
  ctx.beginPath();
  path();
  ctx.fillStyle = base;
  ctx.fill();
  ctx.restore();
  if (outline) {
    ctx.beginPath();
    path();
    ctx.lineWidth = look.lw;
    ctx.strokeStyle = look.ink;
    ctx.stroke();
  }
}

function eyeDot(ctx: Ctx2D, x: number, y: number, f: number, look: Look, lookX = 0, lookY = 0) {
  ctx.beginPath();
  ctx.ellipse(x + lookX * f * 0.05, y + lookY * f * 0.05, f * 0.135, f * 0.185, 0, 0, TAU);
  ctx.fillStyle = look.ink;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + lookX * f * 0.05 - f * 0.045, y + lookY * f * 0.05 - f * 0.07, f * 0.052, 0, TAU);
  ctx.fillStyle = look.cream;
  ctx.fill();
}

function strokeArc(ctx: Ctx2D, look: Look, f: number, draw: () => void, width = 0.09) {
  ctx.beginPath();
  draw();
  ctx.lineWidth = Math.max(1, f * width);
  ctx.strokeStyle = look.ink;
  ctx.stroke();
}

function openMouth(ctx: Ctx2D, x: number, y: number, w: number, h: number, look: Look, f: number) {
  ctx.beginPath();
  ctx.moveTo(x - w, y);
  ctx.bezierCurveTo(x - w, y + h * 1.25, x + w, y + h * 1.25, x + w, y);
  ctx.quadraticCurveTo(x, y + h * 0.12, x - w, y);
  ctx.closePath();
  ctx.fillStyle = look.mouth;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.ellipse(x + w * 0.15, y + h * 0.95, w * 0.55, h * 0.45, 0, 0, TAU);
  ctx.fillStyle = look.tongue;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(x - w, y);
  ctx.bezierCurveTo(x - w, y + h * 1.25, x + w, y + h * 1.25, x + w, y);
  ctx.quadraticCurveTo(x, y + h * 0.12, x - w, y);
  ctx.closePath();
  ctx.lineWidth = Math.max(1, f * 0.06);
  ctx.strokeStyle = look.ink;
  ctx.stroke();
}

function cheeks(ctx: Ctx2D, x: number, y: number, f: number, look: Look, strength = 1) {
  ctx.fillStyle = alpha(look.palette.accents[1], 0.42 * strength);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + side * f * 0.8, y + f * 0.2, f * 0.15, f * 0.085, 0, 0, TAU);
    ctx.fill();
  }
}

function sunglasses(ctx: Ctx2D, x: number, y: number, f: number, look: Look) {
  const lens = (cx: number) => {
    ctx.moveTo(cx - f * 0.32, y - f * 0.15);
    ctx.lineTo(cx + f * 0.32, y - f * 0.15);
    ctx.bezierCurveTo(cx + f * 0.33, y + f * 0.12, cx + f * 0.2, y + f * 0.26, cx, y + f * 0.26);
    ctx.bezierCurveTo(cx - f * 0.2, y + f * 0.26, cx - f * 0.33, y + f * 0.12, cx - f * 0.32, y - f * 0.15);
    ctx.closePath();
  };
  ctx.beginPath();
  ctx.moveTo(x - f * 1.0, y - f * 0.12);
  ctx.lineTo(x + f * 1.0, y - f * 0.12);
  ctx.lineWidth = Math.max(1, f * 0.07);
  ctx.strokeStyle = look.ink;
  ctx.stroke();
  ctx.beginPath();
  lens(x - f * 0.5);
  lens(x + f * 0.5);
  ctx.fillStyle = look.ink;
  ctx.fill();
  ctx.lineWidth = Math.max(1, f * 0.05);
  ctx.stroke();
  // Glint sweeps across every few seconds.
  const sweep = (look.t * 0.6) % 1;
  ctx.save();
  ctx.beginPath();
  lens(x - f * 0.5);
  lens(x + f * 0.5);
  ctx.clip();
  ctx.strokeStyle = alpha(look.cream, 0.75);
  ctx.lineWidth = f * 0.07;
  for (const cx of [x - f * 0.5, x + f * 0.5]) {
    const gx = cx - f * 0.5 + sweep * f * 1.6;
    ctx.beginPath();
    ctx.moveTo(gx - f * 0.1, y + f * 0.22);
    ctx.lineTo(gx + f * 0.14, y - f * 0.16);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(x - f * 0.38, y - f * 0.02);
  ctx.lineTo(x - f * 0.28, y - f * 0.08);
  ctx.strokeStyle = alpha(look.cream, 0.6);
  ctx.lineWidth = f * 0.04;
  ctx.stroke();
}

/** Expressive face centred between the eyes at (x, y); f is the eye spacing. */
function face(ctx: Ctx2D, x: number, y: number, f: number, look: Look) {
  const { pose, t, blink } = look;
  const ex = f * 0.5;
  const my = y + f * 0.42;
  const lookX = noise1(t * 0.5, look.seed + 3) * 2 - 1;
  switch (pose) {
    case "happy":
      for (const s of [-1, 1])
        strokeArc(
          ctx,
          look,
          f,
          () => {
            ctx.moveTo(x + s * ex - f * 0.15, y + f * 0.05);
            ctx.quadraticCurveTo(x + s * ex, y - f * 0.17, x + s * ex + f * 0.15, y + f * 0.05);
          },
          0.09,
        );
      openMouth(ctx, x, my - f * 0.05, f * 0.24, f * 0.26, look, f);
      cheeks(ctx, x, y, f, look);
      break;
    case "shocked":
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(x + s * ex, y, f * 0.22, 0, TAU);
        ctx.fillStyle = look.cream;
        ctx.fill();
        ctx.lineWidth = Math.max(1, f * 0.06);
        ctx.strokeStyle = look.ink;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + s * ex + Math.sin(t * 40) * f * 0.01, y + f * 0.02, f * 0.075, 0, TAU);
        ctx.fillStyle = look.ink;
        ctx.fill();
        strokeArc(
          ctx,
          look,
          f,
          () => {
            ctx.moveTo(x + s * ex - f * 0.17, y - f * 0.38);
            ctx.quadraticCurveTo(x + s * ex, y - f * 0.5, x + s * ex + f * 0.17, y - f * 0.4);
          },
          0.085,
        );
      }
      ctx.beginPath();
      ctx.ellipse(x, my + f * 0.08, f * 0.11, f * 0.16, 0, 0, TAU);
      ctx.fillStyle = look.mouth;
      ctx.fill();
      ctx.lineWidth = Math.max(1, f * 0.06);
      ctx.strokeStyle = look.ink;
      ctx.stroke();
      break;
    case "sleepy":
      for (const s of [-1, 1])
        strokeArc(
          ctx,
          look,
          f,
          () => {
            ctx.moveTo(x + s * ex - f * 0.15, y + f * 0.02);
            ctx.quadraticCurveTo(x + s * ex, y + f * 0.14, x + s * ex + f * 0.15, y + f * 0.02);
          },
          0.09,
        );
      ctx.beginPath();
      ctx.ellipse(x + f * 0.05, my, f * 0.07, f * 0.06 + Math.sin((t * TAU) / 3.6) * f * 0.02, 0, 0, TAU);
      ctx.fillStyle = look.mouth;
      ctx.fill();
      cheeks(ctx, x, y + f * 0.05, f, look, 0.6);
      break;
    case "cheer":
      for (const s of [-1, 1])
        strokeArc(
          ctx,
          look,
          f,
          () => {
            ctx.moveTo(x + s * ex - s * f * 0.14, y - f * 0.13);
            ctx.lineTo(x + s * ex + s * f * 0.12, y);
            ctx.lineTo(x + s * ex - s * f * 0.14, y + f * 0.13);
          },
          0.09,
        );
      openMouth(ctx, x, my - f * 0.08, f * 0.32, f * 0.36, look, f);
      cheeks(ctx, x, y, f, look);
      break;
    case "proud":
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + s * ex - f * 0.2, y - f * 0.01, f * 0.4, f * 0.3);
        ctx.clip();
        eyeDot(ctx, x + s * ex, y, f, look);
        ctx.restore();
        strokeArc(
          ctx,
          look,
          f,
          () => {
            ctx.moveTo(x + s * ex - f * 0.16, y - f * 0.01);
            ctx.lineTo(x + s * ex + f * 0.16, y - f * 0.01);
          },
          0.09,
        );
      }
      strokeArc(
        ctx,
        look,
        f,
        () => {
          ctx.moveTo(x - f * 0.2, my);
          ctx.quadraticCurveTo(x + f * 0.02, my + f * 0.16, x + f * 0.26, my - f * 0.08);
        },
        0.09,
      );
      cheeks(ctx, x, y, f, look, 1.3);
      break;
    case "worried":
      for (const s of [-1, 1]) {
        if (blink)
          strokeArc(ctx, look, f, () => {
            ctx.moveTo(x + s * ex - f * 0.13, y);
            ctx.lineTo(x + s * ex + f * 0.13, y);
          });
        else eyeDot(ctx, x + s * ex, y + f * 0.02, f * 0.92, look, s * 0.2 - 0.6, 0.5);
        strokeArc(
          ctx,
          look,
          f,
          () => {
            ctx.moveTo(x + s * ex + s * f * 0.18, y - f * 0.26);
            ctx.lineTo(x + s * ex - s * f * 0.12, y - f * 0.38);
          },
          0.09,
        );
      }
      strokeArc(
        ctx,
        look,
        f,
        () => {
          const w = f * 0.24;
          ctx.moveTo(x - w, my + f * 0.04);
          for (let i = 1; i <= 4; i += 1) {
            ctx.quadraticCurveTo(x - w + (i - 0.5) * (w / 2), my + (i % 2 ? -f * 0.06 : f * 0.1), x - w + i * (w / 2), my + f * 0.02);
          }
        },
        0.085,
      );
      break;
    case "cool":
      sunglasses(ctx, x, y, f, look);
      strokeArc(
        ctx,
        look,
        f,
        () => {
          ctx.moveTo(x - f * 0.12, my + f * 0.02);
          ctx.quadraticCurveTo(x + f * 0.12, my + f * 0.12, x + f * 0.3, my - f * 0.06);
        },
        0.09,
      );
      break;
    default:
      for (const s of [-1, 1]) {
        if (blink)
          strokeArc(ctx, look, f, () => {
            ctx.moveTo(x + s * ex - f * 0.13, y + f * 0.02);
            ctx.lineTo(x + s * ex + f * 0.13, y + f * 0.02);
          });
        else eyeDot(ctx, x + s * ex, y, f, look, lookX);
      }
      strokeArc(
        ctx,
        look,
        f,
        () => {
          ctx.moveTo(x - f * 0.16, my - f * 0.02);
          ctx.quadraticCurveTo(x, my + f * 0.13, x + f * 0.16, my - f * 0.02);
        },
        0.09,
      );
      cheeks(ctx, x, y, f, look, 0.6);
  }
}

function sweatDrop(ctx: Ctx2D, x: number, y: number, r: number, look: Look) {
  const slide = ((look.t * 0.8) % 1) * r * 1.2;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 1.6 + slide);
  ctx.bezierCurveTo(x + r * 1.1, y - r * 0.2 + slide, x + r, y + r + slide, x, y + r + slide);
  ctx.bezierCurveTo(x - r, y + r + slide, x - r * 1.1, y - r * 0.2 + slide, x, y - r * 1.6 + slide);
  ctx.fillStyle = mix(look.palette.accents[2], look.cream, 0.45);
  ctx.fill();
  ctx.lineWidth = look.lw * 0.7;
  ctx.strokeStyle = look.ink;
  ctx.stroke();
}

function zzz(ctx: Ctx2D, x: number, y: number, u: number, look: Look) {
  const color = look.palette.dark ? look.palette.ink : look.ink;
  for (let i = 0; i < 3; i += 1) {
    const p = (look.t * 0.45 + i / 3) % 1;
    const s = u * (0.07 + 0.07 * p);
    const zx = x + p * u * 0.28 + Math.sin(p * 5) * u * 0.03;
    const zy = y - p * u * 0.42;
    ctx.globalAlpha = Math.sin(p * Math.PI);
    ctx.beginPath();
    ctx.moveTo(zx - s / 2, zy - s / 2);
    ctx.lineTo(zx + s / 2, zy - s / 2);
    ctx.lineTo(zx - s / 2, zy + s / 2);
    ctx.lineTo(zx + s / 2, zy + s / 2);
    ctx.lineWidth = Math.max(1, s * 0.22);
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function sparkles(ctx: Ctx2D, points: [number, number, number][], look: Look, color: string) {
  points.forEach(([px, py, r], i) => {
    const tw = 0.55 + 0.45 * Math.sin(look.t * 5 + i * 2.1);
    ctx.beginPath();
    sparklePath(ctx, px, py, r * tw);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = look.lw * 0.5;
    ctx.strokeStyle = look.ink;
    ctx.stroke();
  });
}

function shockLines(ctx: Ctx2D, x: number, y: number, r: number, look: Look) {
  const pulse = 1 + 0.08 * Math.sin(look.t * 18);
  ctx.lineWidth = look.lw * 0.8;
  ctx.strokeStyle = look.palette.dark ? look.palette.ink : look.ink;
  for (const a of [-2.4, -1.95, -1.2, -0.75]) {
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * pulse, y + Math.sin(a) * r * pulse);
    ctx.lineTo(x + Math.cos(a) * r * 1.22 * pulse, y + Math.sin(a) * r * 1.22 * pulse);
    ctx.stroke();
  }
}

/* ---------------------------------------------------------------- Pip: the commit cube */

function drawPip(ctx: Ctx2D, look: Look) {
  const { u, pose, t, palette } = look;
  const body = look.tint ?? palette.heat[3];
  const shade = mix(body, look.ink, 0.25);
  const limbColor = mix(body, look.ink, 0.12);
  const top = -1.0 * u;
  const bottom = -0.18 * u;
  const hw = 0.44 * u;

  // Legs.
  const legW = u * 0.13;
  for (const s of [-1, 1]) {
    const step = pose === "happy" || pose === "cheer" ? Math.sin(t * 9 + s) * 0.02 * u : 0;
    limb(
      ctx,
      [
        [s * 0.17 * u, bottom],
        [s * 0.18 * u, -0.05 * u - step],
      ],
      legW,
      limbColor,
      look,
    );
  }

  // Arms: [elbow?, hand] relative to the shoulder; drawn behind or in front of the body.
  const shoulderY = -0.52 * u;
  const wave = Math.sin(t * 9);
  const arm = (s: number): { pts: [number, number][]; front: boolean } => {
    const sx = s * hw * 0.96;
    const at = (a: number, len = 0.3): [number, number] => [sx + s * Math.sin(a) * len * u, shoulderY + Math.cos(a) * len * u];
    switch (pose) {
      case "happy":
        return {
          pts: [[sx, shoulderY], s > 0 ? at(2.5 + wave * 0.3, 0.32) : at(0.45)],
          front: false,
        };
      case "shocked":
        return {
          pts: [[sx, shoulderY], at(1.9 + Math.sin(t * 30) * 0.05, 0.32)],
          front: false,
        };
      case "sleepy":
        return {
          pts: [[sx, shoulderY + 0.04 * u], at(0.12, 0.3)],
          front: false,
        };
      case "cheer":
        return {
          pts: [[sx, shoulderY], at(2.75 + Math.sin(t * Math.PI * 3.6) * 0.15, 0.34)],
          front: false,
        };
      case "proud":
        return {
          pts: [
            [sx, shoulderY],
            [sx + s * 0.2 * u, -0.36 * u],
            [sx - s * 0.02 * u, -0.26 * u],
          ],
          front: false,
        };
      case "worried":
        return {
          pts: [
            [sx, shoulderY],
            [sx + s * 0.06 * u, -0.3 * u],
            [s * 0.12 * u, -0.36 * u + Math.sin(t * 20 + s) * 0.01 * u],
          ],
          front: true,
        };
      case "cool":
        return s > 0
          ? {
              pts: [
                [sx, shoulderY],
                [sx + 0.2 * u, -0.36 * u],
                [sx - 0.02 * u, -0.26 * u],
              ],
              front: false,
            }
          : { pts: [[sx, shoulderY], at(2.2, 0.32)], front: false };
      default:
        return {
          pts: [[sx, shoulderY], at(0.35 + Math.sin((t * TAU) / 2.4 + s) * 0.05)],
          front: false,
        };
    }
  };
  const arms = [arm(-1), arm(1)];
  for (const a of arms) if (!a.front) limb(ctx, a.pts, u * 0.12, limbColor, look);

  // Antenna: a commit node on a stalk.
  const nodeY = top - 0.2 * u + (pose === "shocked" ? -0.04 * u : 0);
  const sway = Math.sin(t * 3) * 0.03 * u + (pose === "sleepy" ? 0.08 * u : 0);
  ctx.beginPath();
  ctx.moveTo(0, top);
  ctx.quadraticCurveTo(0, nodeY + 0.08 * u, sway, nodeY);
  ctx.lineWidth = look.lw * 1.1;
  ctx.strokeStyle = look.ink;
  ctx.stroke();
  const nodeColor = pose === "cheer" || pose === "proud" ? palette.accents[3] : mix(palette.accents[3], palette.accents[0], 0.35);
  if (pose === "cheer" || pose === "proud") {
    const glow = 0.5 + 0.5 * Math.sin(t * 8);
    ctx.beginPath();
    ctx.arc(sway, nodeY, u * (0.11 + 0.03 * glow), 0, TAU);
    ctx.fillStyle = alpha(palette.accents[3], 0.35);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(sway, nodeY, u * 0.07, 0, TAU);
  ctx.fillStyle = nodeColor;
  ctx.fill();
  ctx.lineWidth = look.lw * 0.9;
  ctx.stroke();

  // Body: rounded cube with a lighter lid band to suggest the top face.
  const path = () => roundRectPath(ctx, -hw, top, hw * 2, bottom - top, 0.22 * u);
  shadedBody(ctx, path, body, shade, look, u * 0.07, false);
  ctx.save();
  ctx.beginPath();
  path();
  ctx.clip();
  ctx.beginPath();
  roundRectPath(ctx, -hw, top - 0.2 * u, hw * 2, 0.33 * u, 0.2 * u);
  ctx.fillStyle = mix(body, look.cream, 0.32);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-hw * 0.55, top + 0.24 * u, 0.07 * u, 0.04 * u, -0.5, 0, TAU);
  ctx.fillStyle = alpha(look.cream, 0.7);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  path();
  ctx.lineWidth = look.lw;
  ctx.strokeStyle = look.ink;
  ctx.stroke();

  face(ctx, 0, -0.58 * u, 0.4 * u, look);
  for (const a of arms) if (a.front) limb(ctx, a.pts, u * 0.12, limbColor, look);

  if (pose === "sleepy") zzz(ctx, hw * 0.9, top, u, look);
  if (pose === "worried") sweatDrop(ctx, hw * 0.78, -0.86 * u, u * 0.06, look);
  if (pose === "shocked") shockLines(ctx, 0, -0.6 * u, 0.62 * u, look);
  if (pose === "cheer")
    sparkles(
      ctx,
      [
        [-0.62 * u, -1.05 * u, 0.08 * u],
        [0.66 * u, -1.12 * u, 0.1 * u],
        [0.6 * u, -0.25 * u, 0.06 * u],
      ],
      look,
      palette.accents[3],
    );
  if (pose === "proud")
    sparkles(
      ctx,
      [
        [0.32 * u, -1.15 * u, 0.08 * u],
        [-0.6 * u, -0.85 * u, 0.06 * u],
      ],
      look,
      palette.accents[3],
    );
}

/* ---------------------------------------------------------------- Ember: the streak flame */

function drawEmber(ctx: Ctx2D, look: Look) {
  const { u, pose, t, palette } = look;
  const fire = palette.fire;
  let outer = mix(fire[2], fire[3], 0.25);
  let inner = fire[1];
  let core = fire[0];
  let height = 1.12;
  let width = 0.86;
  if (pose === "worried") {
    outer = mix(outer, palette.inkSoft, 0.35);
    inner = mix(inner, palette.inkSoft, 0.3);
    height = 0.86;
  } else if (pose === "sleepy") {
    outer = mix(fire[3], fire[4], 0.35);
    inner = mix(fire[2], fire[3], 0.3);
    core = fire[1];
    height = 0.74;
    width = 0.92;
  } else if (pose === "cheer") height = 1.34;
  else if (pose === "shocked") {
    height = 1.28;
    width = 0.8;
  } else if (pose === "proud") height = 1.18;

  const flickerSpeed = pose === "sleepy" ? 1.6 : pose === "shocked" ? 9 : 4;
  const sway = Math.sin(t * flickerSpeed) * 0.5 + (noise1(t * 1.3, look.seed + 5) - 0.5) * 0.8;
  const lick = 0.6 + 0.4 * Math.sin(t * flickerSpeed * 1.3 + 1);
  const baseY = -0.09 * u;
  const fh = height * u * (1 + 0.03 * Math.sin(t * 7));

  // Glow pool.
  if (look.glow) {
    const glow = ctx.createRadialGradient(0, -0.4 * u, 0, 0, -0.4 * u, u * 0.95);
    glow.addColorStop(0, alpha(fire[1], pose === "sleepy" ? 0.18 : 0.34));
    glow.addColorStop(1, alpha(fire[2], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-1.4 * u, -1.6 * u, 2.8 * u, 2.3 * u);
  }

  // Log it sits on.
  const wood = mix(look.ink, "#8A4B2A", 0.55);
  ctx.beginPath();
  roundRectPath(ctx, -0.4 * u, -0.13 * u, 0.8 * u, 0.13 * u, 0.065 * u);
  ctx.fillStyle = wood;
  ctx.fill();
  ctx.lineWidth = look.lw;
  ctx.strokeStyle = look.ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0.335 * u, -0.065 * u, 0.045 * u, 0.055 * u, 0, 0, TAU);
  ctx.fillStyle = mix(wood, look.cream, 0.4);
  ctx.fill();
  ctx.lineWidth = look.lw * 0.6;
  ctx.stroke();

  // Arms: little flame licks.
  const armAngle: Record<MascotPose, number> = {
    idle: 0.6,
    happy: 1.2,
    shocked: 1.7,
    sleepy: 0.3,
    cheer: 2.6,
    proud: 0.9,
    worried: 0.4,
    cool: 1.0,
  };
  for (const s of [-1, 1]) {
    const a = armAngle[pose] + Math.sin(t * 6 + s) * 0.12 + (pose === "cool" && s > 0 ? 1.4 : 0);
    const sx = s * 0.3 * u;
    const sy = -0.42 * u * height;
    limb(
      ctx,
      [
        [sx, sy],
        [sx + s * Math.sin(a) * 0.26 * u, sy + Math.cos(a) * 0.26 * u],
      ],
      u * 0.11,
      outer,
      look,
    );
  }

  const bodyPath = () => flamePath(ctx, 0, baseY, width * u, fh, sway, lick);
  ctx.beginPath();
  bodyPath();
  ctx.lineWidth = look.lw * 2;
  ctx.strokeStyle = look.ink;
  ctx.stroke();
  ctx.fillStyle = outer;
  ctx.fill();
  ctx.beginPath();
  flamePath(ctx, 0, baseY - 0.02 * u, width * u * 0.62, fh * 0.7, sway * 1.3, lick * 0.6);
  ctx.fillStyle = inner;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -0.3 * u, 0.16 * u, 0.12 * u, 0, 0, TAU);
  ctx.fillStyle = alpha(core, 0.7);
  ctx.fill();

  const faceY = -0.42 * u * Math.min(1.1, height);
  face(ctx, 0, faceY, 0.33 * u, look);

  if (look.glow && (pose === "cheer" || pose === "proud")) {
    for (let i = 0; i < 6; i += 1) {
      const p = (t * 0.9 + i / 6) % 1;
      const px = (hash(i + look.seed) - 0.5) * u + Math.sin(t * 3 + i) * 0.06 * u;
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      ctx.arc(px, -fh * (0.7 + p * 0.6), u * 0.025 * (1 - p * 0.5), 0, TAU);
      ctx.fillStyle = fire[1];
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (pose === "proud") sparkles(ctx, [[0.48 * u, -1.1 * u, 0.08 * u]], look, palette.accents[3]);
  if (pose === "sleepy") {
    // Smoke curl from the tip.
    ctx.beginPath();
    const sx = sway * u * 0.15;
    const top = baseY - fh;
    ctx.moveTo(sx, top);
    ctx.bezierCurveTo(sx + 0.15 * u, top - 0.1 * u, sx - 0.12 * u, top - 0.2 * u, sx + 0.06 * u, top - 0.32 * u);
    ctx.lineWidth = look.lw * 1.2;
    ctx.strokeStyle = alpha(palette.inkSoft, 0.55);
    ctx.stroke();
    zzz(ctx, 0.38 * u, top - 0.05 * u, u, look);
  }
  if (pose === "worried") sweatDrop(ctx, 0.36 * u, -0.72 * u, u * 0.055, look);
  if (pose === "shocked") shockLines(ctx, 0, -0.55 * u, 0.62 * u, look);
}

/* ---------------------------------------------------------------- Sprout: the potted branch */

function leafPath(ctx: Ctx2D, x: number, y: number, len: number, angle: number) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;
  const w = len * 0.36;
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + dx * len * 0.5 + nx * w, y + dy * len * 0.5 + ny * w, x + dx * len, y + dy * len);
  ctx.quadraticCurveTo(x + dx * len * 0.5 - nx * w, y + dy * len * 0.5 - ny * w, x, y);
  ctx.closePath();
}

function drawSprout(ctx: Ctx2D, look: Look) {
  const { u, pose, t, palette } = look;
  const pot = mix(palette.accents[2], "#FFF8EA", palette.dark ? 0.1 : 0.32);
  const potShade = mix(pot, look.ink, 0.3);
  const leaf = mix("#8DB257", palette.accents[3], 0.18);
  const leafShade = mix(leaf, look.ink, 0.3);
  const stem = mix(leaf, look.ink, 0.35);

  // Branch layout per pose: fork height, tip offsets (x, y) and leaf angle (radians from +x).
  const breath = Math.sin((t * TAU) / 2.4);
  let forkY = -0.94 * u;
  let tipX = 0.22 * u;
  let tipY = -0.2 * u;
  let leafUp = -0.55;
  let leafLen = 0.32 * u;
  switch (pose) {
    case "happy":
      leafUp = -0.95 + Math.sin(t * 7) * 0.15;
      break;
    case "shocked":
      tipX = 0.26 * u;
      tipY = -0.12 * u;
      leafUp = 0 + Math.sin(t * 40) * 0.05;
      forkY = -1.0 * u;
      break;
    case "sleepy":
      tipX = 0.2 * u;
      tipY = -0.02 * u;
      leafUp = 1.15;
      forkY = -0.86 * u;
      break;
    case "cheer":
      tipX = 0.14 * u;
      tipY = -0.26 * u;
      leafUp = -1.35 + Math.sin(t * 9) * 0.18;
      leafLen = 0.34 * u;
      break;
    case "proud":
      leafUp = -0.7;
      break;
    case "worried":
      tipY = -0.1 * u;
      leafUp = 0.85 + Math.sin(t * 24) * 0.06;
      leafLen = 0.28 * u;
      break;
    case "cool":
      leafUp = -0.3;
      break;
    default:
      leafUp = -0.55 + breath * 0.08;
  }
  const tipFor = (s: number): [number, number] => [s * tipX, forkY + tipY];

  // Stem and branches (git-graph style: straight trunk, curved branches).
  ctx.beginPath();
  ctx.moveTo(0, -0.58 * u);
  ctx.lineTo(0, forkY);
  for (const s of [-1, 1]) {
    const [bx, by] = tipFor(s);
    ctx.moveTo(0, forkY);
    ctx.quadraticCurveTo(s * tipX * 0.1, forkY + tipY * 0.8, bx, by);
  }
  const bloom = pose === "proud" || pose === "cheer";
  if (bloom) {
    ctx.moveTo(0, forkY);
    ctx.lineTo(0, forkY - 0.3 * u);
  }
  ctx.lineWidth = u * 0.065 + look.lw * 2;
  ctx.strokeStyle = look.ink;
  ctx.stroke();
  ctx.lineWidth = u * 0.065;
  ctx.strokeStyle = stem;
  ctx.stroke();

  // Leaves.
  for (const s of [-1, 1]) {
    const [bx, by] = tipFor(s);
    const angle = s > 0 ? leafUp : Math.PI - leafUp;
    const path = () => leafPath(ctx, bx, by, leafLen, angle);
    shadedBody(ctx, path, leaf, leafShade, look, u * 0.03);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(angle) * leafLen * 0.7, by + Math.sin(angle) * leafLen * 0.7);
    ctx.lineWidth = look.lw * 0.6;
    ctx.strokeStyle = alpha(look.ink, 0.6);
    ctx.stroke();
  }
  // Commit node at the fork.
  ctx.beginPath();
  ctx.arc(0, forkY, u * 0.065, 0, TAU);
  ctx.fillStyle = palette.accents[3];
  ctx.fill();
  ctx.lineWidth = look.lw * 0.9;
  ctx.strokeStyle = look.ink;
  ctx.stroke();

  if (bloom) {
    const by = forkY - 0.36 * u;
    const spin = t * (pose === "cheer" ? 1.4 : 0.4);
    const open = pose === "cheer" ? 1 + Math.sin(t * 6) * 0.06 : 1;
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const a = spin + (i * TAU) / 5;
      ctx.moveTo(Math.cos(a) * 0.1 * u * open + 0.075 * u, by + Math.sin(a) * 0.1 * u * open);
      ctx.arc(Math.cos(a) * 0.1 * u * open, by + Math.sin(a) * 0.1 * u * open, 0.075 * u, 0, TAU);
    }
    ctx.lineWidth = look.lw * 2;
    ctx.strokeStyle = look.ink;
    ctx.stroke();
    ctx.fillStyle = palette.accents[1];
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, by, 0.06 * u, 0, TAU);
    ctx.fillStyle = palette.accents[3];
    ctx.fill();
    ctx.lineWidth = look.lw * 0.8;
    ctx.stroke();
  }

  // Pot.
  const potPath = () => {
    ctx.moveTo(-0.36 * u, -0.5 * u);
    ctx.lineTo(0.36 * u, -0.5 * u);
    ctx.lineTo(0.27 * u, -0.04 * u);
    ctx.quadraticCurveTo(0.26 * u, 0, 0.22 * u, 0);
    ctx.lineTo(-0.22 * u, 0);
    ctx.quadraticCurveTo(-0.26 * u, 0, -0.27 * u, -0.04 * u);
    ctx.closePath();
  };
  shadedBody(ctx, potPath, pot, potShade, look, u * 0.06);
  ctx.beginPath();
  ctx.ellipse(0, -0.6 * u, 0.33 * u, 0.05 * u, 0, 0, TAU);
  ctx.fillStyle = mix(look.ink, "#5A3A26", 0.6);
  ctx.fill();
  const lip = () => roundRectPath(ctx, -0.44 * u, -0.62 * u, 0.88 * u, 0.15 * u, 0.06 * u);
  shadedBody(ctx, lip, mix(pot, look.cream, 0.22), potShade, look, u * 0.03);

  face(ctx, 0, -0.3 * u, 0.31 * u, look);

  if (pose === "sleepy") zzz(ctx, 0.36 * u, -0.95 * u, u, look);
  if (pose === "worried") sweatDrop(ctx, 0.32 * u, -0.42 * u, u * 0.05, look);
  if (pose === "shocked") shockLines(ctx, 0, -0.8 * u, 0.56 * u, look);
  if (pose === "proud")
    sparkles(
      ctx,
      [
        [0.42 * u, -1.34 * u, 0.07 * u],
        [-0.46 * u, -1.1 * u, 0.055 * u],
      ],
      look,
      palette.accents[3],
    );
  if (pose === "cheer")
    sparkles(
      ctx,
      [
        [0.48 * u, -1.3 * u, 0.08 * u],
        [-0.5 * u, -1.36 * u, 0.07 * u],
        [0.55 * u, -0.7 * u, 0.05 * u],
      ],
      look,
      palette.accents[3],
    );
}

/* ---------------------------------------------------------------- Mote: the sleepy cloud puff */

function drawMote(ctx: Ctx2D, look: Look) {
  const { u, pose, t, palette } = look;
  let cloud = mix("#F7F2FA", palette.accents[2], 0.12);
  if (pose === "worried") cloud = mix(cloud, palette.inkSoft, 0.35);
  const shade = mix(cloud, palette.accents[2], 0.35);
  const bob = Math.sin(t * 1.7) * 0.035 * u;
  const puff = pose === "shocked" ? 1.12 : pose === "sleepy" ? 0.96 : 1;
  const breathe = 1 + Math.sin((t * TAU) / (pose === "sleepy" ? 3.6 : 2.4)) * 0.02;
  const cy = -0.08 * u + bob;
  const circles: [number, number, number][] = [
    [-0.34, -0.3, 0.23],
    [0.35, -0.29, 0.22],
    [-0.12, -0.56, 0.29],
    [0.19, -0.52, 0.26],
    [0.01, -0.29, 0.3],
  ].map(([cx, cyy, r]) => [cx * u * puff, cy + cyy * u * puff, r * u * puff * breathe]);

  // Proud: rainbow arc behind.
  if (pose === "proud") {
    const bands = [palette.accents[0], palette.accents[3], palette.accents[2]];
    bands.forEach((color, i) => {
      ctx.beginPath();
      ctx.arc(0, cy - 0.2 * u, (0.78 - i * 0.1) * u, Math.PI, TAU);
      ctx.lineWidth = 0.1 * u;
      ctx.strokeStyle = color;
      ctx.stroke();
    });
  }

  // Dangling legs and feet.
  for (const s of [-1, 1]) {
    const swing = Math.sin(t * 2.2 + s) * 0.03 * u;
    limb(
      ctx,
      [
        [s * 0.13 * u, cy - 0.1 * u],
        [s * 0.14 * u + swing, -0.015 * u],
      ],
      u * 0.075,
      shade,
      look,
    );
  }

  // Arms: nubs at the sides.
  const nubs: Record<MascotPose, [number, number]> = {
    idle: [0.6, -0.26],
    happy: [0.62, -0.42 + Math.sin(t * 8) * 0.04],
    shocked: [0.72, -0.5],
    sleepy: [0.58, -0.2],
    cheer: [0.56, -0.74 + Math.sin(t * 11) * 0.04],
    proud: [0.62, -0.36],
    worried: [0.34, -0.14],
    cool: [0.62, -0.3],
  };
  const [nx, ny] = nubs[pose];
  const nubsFront = pose === "worried";
  const drawNubs = () => {
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * nx * u * puff, cy + ny * u * puff, 0.075 * u, 0, TAU);
      ctx.fillStyle = cloud;
      ctx.fill();
      ctx.lineWidth = look.lw;
      ctx.strokeStyle = look.ink;
      ctx.stroke();
    }
  };
  if (!nubsFront) drawNubs();

  // Union of circles: outline by fattening, then fill, shade and highlight.
  ctx.beginPath();
  for (const [x, y, r] of circles) {
    ctx.moveTo(x + r + look.lw, y);
    ctx.arc(x, y, r + look.lw, 0, TAU);
  }
  ctx.fillStyle = look.ink;
  ctx.fill();
  const union = () => {
    for (const [x, y, r] of circles) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
    }
  };
  shadedBody(ctx, union, cloud, shade, look, u * 0.06, false);
  ctx.beginPath();
  ctx.ellipse(-0.18 * u, cy - 0.72 * u * puff, 0.09 * u, 0.045 * u, -0.4, 0, TAU);
  ctx.fillStyle = alpha("#FFFDF8", 0.85);
  ctx.fill();

  if (pose === "sleepy") {
    // Nightcap.
    const tip = Math.sin(t * 1.4) * 0.04 * u;
    ctx.beginPath();
    ctx.moveTo(-0.32 * u, cy - 0.68 * u);
    ctx.quadraticCurveTo(0.05 * u, cy - 1.12 * u, 0.42 * u + tip, cy - 0.86 * u);
    ctx.quadraticCurveTo(0.16 * u, cy - 0.86 * u, 0.2 * u, cy - 0.66 * u);
    ctx.closePath();
    ctx.fillStyle = palette.accents[2];
    ctx.fill();
    ctx.lineWidth = look.lw;
    ctx.strokeStyle = look.ink;
    ctx.stroke();
    ctx.beginPath();
    roundRectPath(ctx, -0.36 * u, cy - 0.72 * u, 0.6 * u, 0.1 * u, 0.05 * u);
    ctx.fillStyle = look.cream;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0.44 * u + tip, cy - 0.84 * u, 0.06 * u, 0, TAU);
    ctx.fillStyle = palette.accents[3];
    ctx.fill();
    ctx.stroke();
    // Little moon.
    const mx = -0.62 * u;
    const my = cy - 0.9 * u;
    const mr = 0.11 * u;
    ctx.beginPath();
    ctx.moveTo(mx + mr * 0.2, my - mr);
    ctx.arc(mx, my, mr, -Math.PI / 2 + 0.2, Math.PI / 2 - 0.2, true);
    ctx.quadraticCurveTo(mx - mr * 0.25, my, mx + mr * 0.2, my - mr);
    ctx.closePath();
    ctx.fillStyle = palette.accents[3];
    ctx.fill();
    ctx.lineWidth = look.lw * 0.7;
    ctx.strokeStyle = look.ink;
    ctx.stroke();
    zzz(ctx, 0.5 * u, cy - 0.66 * u, u, look);
  }

  face(ctx, 0.02 * u, cy - 0.38 * u, 0.31 * u, look);
  if (nubsFront) drawNubs();

  if (pose === "worried") {
    // Its own little drizzle.
    for (let i = 0; i < 4; i += 1) {
      const p = (t * 1.3 + i / 4) % 1;
      const dx = (-0.27 + i * 0.18) * u;
      const dy = cy + p * 0.32 * u - 0.04 * u;
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      ctx.moveTo(dx, dy);
      ctx.lineTo(dx - 0.02 * u, dy + 0.07 * u);
      ctx.lineWidth = look.lw;
      ctx.strokeStyle = palette.accents[2];
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    sweatDrop(ctx, 0.42 * u, cy - 0.6 * u, u * 0.05, look);
  }
  if (pose === "shocked") {
    shockLines(ctx, 0, cy - 0.45 * u, 0.7 * u, look);
    // A tiny zap.
    const z = 0.08 * u;
    ctx.beginPath();
    ctx.moveTo(0.72 * u, cy - 0.85 * u);
    ctx.lineTo(0.62 * u, cy - 0.68 * u);
    ctx.lineTo(0.7 * u, cy - 0.68 * u);
    ctx.lineTo(0.6 * u, cy - 0.5 * u - z * 0.2);
    ctx.lineTo(0.78 * u, cy - 0.74 * u);
    ctx.lineTo(0.7 * u, cy - 0.74 * u);
    ctx.closePath();
    ctx.fillStyle = palette.accents[3];
    ctx.fill();
    ctx.lineWidth = look.lw * 0.7;
    ctx.strokeStyle = look.ink;
    ctx.stroke();
  }
  if (pose === "cheer")
    sparkles(
      ctx,
      [
        [-0.7 * u, cy - 0.95 * u, 0.08 * u],
        [0.72 * u, cy - 1.0 * u, 0.09 * u],
        [0.0, cy - 1.08 * u, 0.06 * u],
      ],
      look,
      palette.accents[3],
    );
  if (pose === "happy") sparkles(ctx, [[0.62 * u, cy - 0.82 * u, 0.06 * u]], look, palette.accents[3]);
}
