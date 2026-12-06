import type { Ctx2D } from "@/engine/types";
import { flamePath, roundRectPath, sparklePath, starPath } from "./util";

export type GlyphName =
  | "cloud" | "leaf" | "bolt" | "deckchair" | "coffee" | "fire" | "thermometer" | "sun" | "confetti" | "snowflake"
  | "frog" | "rainbow" | "star" | "fork" | "scroll" | "raindrop" | "seedling" | "hourglass" | "drops" | "lotus"
  | "bug" | "duck" | "sparkle";

/** Vinyl-print colours for pictograms. Fixed so a sticker looks like the same object on every palette. */
export const GLYPH_INKS = {
  yellow: "#FFD23F",
  orange: "#FF8A3D",
  red: "#E8432E",
  pink: "#FF6FB5",
  blue: "#5B7FD6",
  sky: "#9EC5FF",
  green: "#8DB257",
  brown: "#8A5A3C",
  cream: "#FFF8EA",
  oxblood: "#7A1E3A",
};

const TAU = Math.PI * 2;
const C = GLYPH_INKS;

/**
 * Draws a pictogram that fits inside the circle (cx, cy, r). `ink` is the outline colour.
 * Shapes are filled first and outlined with round joins so they read at 40 px and at 400 px.
 */
export function drawGlyph(ctx: Ctx2D, name: GlyphName, cx: number, cy: number, r: number, ink: string) {
  const lw = Math.max(1, r * 0.11);
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = lw;
  ctx.strokeStyle = ink;
  const fillStroke = (color: string) => {
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
  };
  const line = (pts: [number, number][], width = lw, color = ink) => {
    ctx.beginPath();
    ctx.moveTo(cx + pts[0][0] * r, cy + pts[0][1] * r);
    for (const [px, py] of pts.slice(1)) ctx.lineTo(cx + px * r, cy + py * r);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.lineWidth = lw;
    ctx.strokeStyle = ink;
  };
  const circles = (list: [number, number, number][], color: string) => {
    ctx.beginPath();
    for (const [x, y, rr] of list) {
      ctx.moveTo(cx + (x + rr) * r + lw / 2, cy + y * r);
      ctx.arc(cx + x * r, cy + y * r, rr * r + lw / 2, 0, TAU);
    }
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.beginPath();
    for (const [x, y, rr] of list) {
      ctx.moveTo(cx + (x + rr) * r - lw / 2, cy + y * r);
      ctx.arc(cx + x * r, cy + y * r, Math.max(0, rr * r - lw / 2), 0, TAU);
    }
    ctx.fillStyle = color;
    ctx.fill();
  };
  const drop = (x: number, y: number, s: number, color: string) => {
    ctx.beginPath();
    ctx.moveTo(cx + x * r, cy + (y - s * 1.5) * r);
    ctx.bezierCurveTo(cx + (x + s * 1.05) * r, cy + (y - s * 0.2) * r, cx + (x + s) * r, cy + (y + s) * r, cx + x * r, cy + (y + s) * r);
    ctx.bezierCurveTo(cx + (x - s) * r, cy + (y + s) * r, cx + (x - s * 1.05) * r, cy + (y - s * 0.2) * r, cx + x * r, cy + (y - s * 1.5) * r);
    ctx.closePath();
    fillStroke(color);
    ctx.beginPath();
    ctx.ellipse(cx + (x - s * 0.38) * r, cy + (y + s * 0.15) * r, s * 0.16 * r, s * 0.3 * r, 0.3, 0, TAU);
    ctx.fillStyle = "rgba(255,252,244,0.75)";
    ctx.fill();
  };

  switch (name) {
    case "cloud":
      circles([[-0.42, 0.18, 0.34], [0.42, 0.2, 0.32], [-0.06, -0.12, 0.46], [0.08, 0.26, 0.36]], C.cream);
      ctx.beginPath();
      ctx.arc(cx - 0.18 * r, cy + 0.08 * r, 0.06 * r, 0, TAU);
      ctx.arc(cx + 0.18 * r, cy + 0.08 * r, 0.06 * r, 0, TAU);
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy + 0.2 * r, 0.1 * r, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.lineWidth = lw * 0.7;
      ctx.stroke();
      break;
    case "leaf": {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(-0.85 * r, 0);
      ctx.quadraticCurveTo(-0.1 * r, -0.75 * r, 0.85 * r, 0);
      ctx.quadraticCurveTo(-0.1 * r, 0.75 * r, -0.85 * r, 0);
      ctx.closePath();
      fillStroke(C.green);
      ctx.beginPath();
      ctx.moveTo(-0.95 * r, 0);
      ctx.lineTo(0.6 * r, 0);
      for (const k of [-0.4, 0, 0.35]) {
        ctx.moveTo(k * r, 0);
        ctx.lineTo((k + 0.22) * r, -0.22 * r);
        ctx.moveTo(k * r, 0);
        ctx.lineTo((k + 0.22) * r, 0.22 * r);
      }
      ctx.lineWidth = lw * 0.7;
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "bolt":
      ctx.beginPath();
      ctx.moveTo(cx + 0.18 * r, cy - 0.9 * r);
      ctx.lineTo(cx - 0.5 * r, cy + 0.12 * r);
      ctx.lineTo(cx - 0.02 * r, cy + 0.12 * r);
      ctx.lineTo(cx - 0.2 * r, cy + 0.9 * r);
      ctx.lineTo(cx + 0.52 * r, cy - 0.16 * r);
      ctx.lineTo(cx + 0.04 * r, cy - 0.16 * r);
      ctx.closePath();
      fillStroke(C.yellow);
      break;
    case "deckchair": {
      line([[-0.55, 0.8], [0.35, -0.7]], lw * 1.2, C.brown);
      line([[0.55, 0.8], [-0.2, -0.1]], lw * 1.2, C.brown);
      ctx.beginPath();
      ctx.moveTo(cx + 0.2 * r, cy - 0.55 * r);
      ctx.quadraticCurveTo(cx + 0.05 * r, cy + 0.1 * r, cx - 0.45 * r, cy + 0.45 * r);
      ctx.lineTo(cx - 0.62 * r, cy + 0.28 * r);
      ctx.quadraticCurveTo(cx - 0.18 * r, cy - 0.05 * r, cx + 0.02 * r, cy - 0.66 * r);
      ctx.closePath();
      ctx.save();
      ctx.fillStyle = C.cream;
      ctx.fill();
      ctx.clip();
      for (let i = -3; i < 4; i += 2) {
        ctx.beginPath();
        ctx.moveTo(cx + (i * 0.18 - 0.5) * r, cy - r);
        ctx.lineTo(cx + (i * 0.18 + 0.5) * r, cy + r);
        ctx.lineTo(cx + (i * 0.18 + 0.68) * r, cy + r);
        ctx.lineTo(cx + (i * 0.18 - 0.32) * r, cy - r);
        ctx.fillStyle = C.red;
        ctx.fill();
      }
      ctx.restore();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 0.55 * r, cy - 0.62 * r, 0.2 * r, 0, TAU);
      fillStroke(C.yellow);
      break;
    }
    case "coffee":
      for (const sx of [-0.18, 0.12]) {
        ctx.beginPath();
        ctx.moveTo(cx + sx * r, cy - 0.45 * r);
        ctx.bezierCurveTo(cx + (sx - 0.14) * r, cy - 0.6 * r, cx + (sx + 0.14) * r, cy - 0.72 * r, cx + sx * r, cy - 0.9 * r);
        ctx.lineWidth = lw * 0.8;
        ctx.stroke();
      }
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(cx + 0.5 * r, cy + 0.05 * r, 0.22 * r, -Math.PI / 2, Math.PI / 2);
      ctx.lineWidth = lw * 2.2;
      ctx.stroke();
      ctx.lineWidth = lw;
      ctx.beginPath();
      roundRectPath(ctx, cx - 0.55 * r, cy - 0.3 * r, 1.0 * r, 0.95 * r, 0.22 * r);
      fillStroke(C.cream);
      ctx.beginPath();
      roundRectPath(ctx, cx - 0.55 * r, cy - 0.05 * r, 1.0 * r, 0.3 * r, 0);
      ctx.fillStyle = C.red;
      ctx.fill();
      ctx.beginPath();
      roundRectPath(ctx, cx - 0.55 * r, cy - 0.3 * r, 1.0 * r, 0.95 * r, 0.22 * r);
      ctx.stroke();
      break;
    case "fire":
      ctx.beginPath();
      flamePath(ctx, cx, cy + 0.85 * r, 1.4 * r, 1.75 * r, 0.3, 1);
      fillStroke(C.orange);
      ctx.beginPath();
      flamePath(ctx, cx, cy + 0.8 * r, 0.8 * r, 1.0 * r, 0.5, 0.6);
      ctx.fillStyle = C.yellow;
      ctx.fill();
      break;
    case "thermometer":
      ctx.beginPath();
      roundRectPath(ctx, cx - 0.2 * r, cy - 0.9 * r, 0.4 * r, 1.3 * r, 0.2 * r);
      ctx.moveTo(cx + 0.36 * r, cy + 0.55 * r);
      ctx.arc(cx, cy + 0.55 * r, 0.36 * r, 0, TAU);
      fillStroke(C.cream);
      ctx.beginPath();
      ctx.arc(cx, cy + 0.55 * r, 0.24 * r, 0, TAU);
      ctx.rect(cx - 0.08 * r, cy - 0.55 * r, 0.16 * r, 1.0 * r);
      ctx.fillStyle = C.red;
      ctx.fill();
      for (let i = 0; i < 4; i += 1) line([[0.28, -0.7 + i * 0.25], [0.46, -0.7 + i * 0.25]], lw * 0.7);
      break;
    case "sun":
      ctx.beginPath();
      starPath(ctx, cx, cy, 0.95 * r, 0.6 * r, 10, -Math.PI / 2);
      fillStroke(C.orange);
      ctx.beginPath();
      ctx.arc(cx, cy, 0.52 * r, 0, TAU);
      fillStroke(C.yellow);
      ctx.beginPath();
      ctx.arc(cx - 0.18 * r, cy - 0.05 * r, 0.06 * r, 0, TAU);
      ctx.arc(cx + 0.18 * r, cy - 0.05 * r, 0.06 * r, 0, TAU);
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy + 0.08 * r, 0.16 * r, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.lineWidth = lw * 0.8;
      ctx.stroke();
      break;
    case "confetti": {
      ctx.beginPath();
      ctx.moveTo(cx - 0.8 * r, cy + 0.85 * r);
      ctx.lineTo(cx - 0.42 * r, cy - 0.15 * r);
      ctx.lineTo(cx + 0.2 * r, cy + 0.47 * r);
      ctx.closePath();
      fillStroke(C.pink);
      line([[-0.62, 0.38], [-0.3, 0.7]], lw * 0.8);
      const bits: [number, number, string, number][] = [
        [0.1, -0.55, C.yellow, 0.4],
        [0.55, -0.2, C.blue, -0.6],
        [0.42, -0.75, C.red, 0.9],
        [0.75, 0.25, C.green, 0.2],
        [-0.15, -0.85, C.blue, -0.3],
      ];
      for (const [bx, by, color, rot] of bits) {
        ctx.save();
        ctx.translate(cx + bx * r, cy + by * r);
        ctx.rotate(rot);
        ctx.beginPath();
        roundRectPath(ctx, -0.1 * r, -0.05 * r, 0.2 * r, 0.1 * r, 0.03 * r);
        ctx.lineWidth = lw * 0.6;
        fillStroke(color);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.moveTo(cx - 0.05 * r, cy - 0.2 * r);
      ctx.quadraticCurveTo(cx + 0.15 * r, cy - 0.35 * r, cx + 0.2 * r, cy - 0.1 * r);
      ctx.quadraticCurveTo(cx + 0.25 * r, cy + 0.1 * r, cx + 0.45 * r, cy - 0.02 * r);
      ctx.lineWidth = lw * 0.9;
      ctx.stroke();
      break;
    }
    case "snowflake":
      for (const [width, color] of [[lw * 2.4, ink], [lw * 1.1, C.cream]] as const) {
        ctx.beginPath();
        for (let i = 0; i < 6; i += 1) {
          const a = (i * TAU) / 6 - Math.PI / 2;
          const ex = Math.cos(a);
          const ey = Math.sin(a);
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + ex * 0.85 * r, cy + ey * 0.85 * r);
          for (const side of [-1, 1]) {
            const b = a + side * 0.75;
            ctx.moveTo(cx + ex * 0.52 * r, cy + ey * 0.52 * r);
            ctx.lineTo(cx + ex * 0.52 * r + Math.cos(b) * 0.26 * r, cy + ey * 0.52 * r + Math.sin(b) * 0.26 * r);
          }
        }
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
      ctx.strokeStyle = ink;
      break;
    case "frog":
      circles([[-0.4, -0.38, 0.26], [0.4, -0.38, 0.26], [0, 0.12, 0.72]], C.green);
      ctx.beginPath();
      ctx.arc(cx - 0.4 * r, cy - 0.38 * r, 0.15 * r, 0, TAU);
      ctx.arc(cx + 0.4 * r, cy - 0.38 * r, 0.15 * r, 0, TAU);
      ctx.fillStyle = C.cream;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx - 0.38 * r, cy - 0.36 * r, 0.07 * r, 0, TAU);
      ctx.arc(cx + 0.42 * r, cy - 0.36 * r, 0.07 * r, 0, TAU);
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - 0.42 * r, cy + 0.12 * r);
      ctx.quadraticCurveTo(cx, cy + 0.52 * r, cx + 0.42 * r, cy + 0.12 * r);
      ctx.lineWidth = lw * 0.9;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx - 0.48 * r, cy + 0.3 * r, 0.1 * r, 0.06 * r, 0, 0, TAU);
      ctx.ellipse(cx + 0.48 * r, cy + 0.3 * r, 0.1 * r, 0.06 * r, 0, 0, TAU);
      ctx.fillStyle = "rgba(255,111,181,0.6)";
      ctx.fill();
      break;
    case "rainbow": {
      const bands = [C.red, C.orange, C.yellow, C.blue];
      bands.forEach((color, i) => {
        const rr = (0.88 - i * 0.17) * r;
        ctx.beginPath();
        ctx.arc(cx, cy + 0.35 * r, rr, Math.PI, TAU);
        ctx.lineWidth = 0.17 * r + lw;
        ctx.strokeStyle = ink;
        ctx.stroke();
      });
      bands.forEach((color, i) => {
        const rr = (0.88 - i * 0.17) * r;
        ctx.beginPath();
        ctx.arc(cx, cy + 0.35 * r, rr, Math.PI, TAU);
        ctx.lineWidth = 0.17 * r - lw * 0.35;
        ctx.strokeStyle = color;
        ctx.stroke();
      });
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      circles([[-0.78, 0.42, 0.2], [-0.55, 0.45, 0.16], [0.78, 0.42, 0.2], [0.55, 0.45, 0.16]], C.cream);
      break;
    }
    case "star":
      ctx.beginPath();
      starPath(ctx, cx, cy + 0.06 * r, 0.95 * r, 0.42 * r, 5);
      fillStroke(C.yellow);
      ctx.beginPath();
      sparklePath(ctx, cx + 0.72 * r, cy - 0.7 * r, 0.2 * r);
      fillStroke(C.cream);
      break;
    case "fork": {
      ctx.beginPath();
      ctx.moveTo(cx - 0.4 * r, cy + 0.7 * r);
      ctx.lineTo(cx - 0.4 * r, cy - 0.65 * r);
      ctx.moveTo(cx - 0.4 * r, cy + 0.35 * r);
      ctx.bezierCurveTo(cx - 0.4 * r, cy, cx + 0.42 * r, cy + 0.1 * r, cx + 0.42 * r, cy - 0.3 * r);
      ctx.lineWidth = lw * 1.6;
      ctx.stroke();
      ctx.lineWidth = lw;
      for (const [x, y, color] of [[-0.4, -0.65, C.orange], [-0.4, 0.7, C.cream], [0.42, -0.42, C.pink]] as const) {
        ctx.beginPath();
        ctx.arc(cx + x * r, cy + y * r, 0.22 * r, 0, TAU);
        fillStroke(color);
      }
      break;
    }
    case "scroll":
      ctx.beginPath();
      roundRectPath(ctx, cx - 0.5 * r, cy - 0.75 * r, 1.0 * r, 1.5 * r, 0.05 * r);
      fillStroke(C.cream);
      for (const y of [-0.75, 0.75]) {
        ctx.beginPath();
        roundRectPath(ctx, cx - 0.68 * r, cy + (y - 0.13) * r, 1.36 * r, 0.26 * r, 0.13 * r);
        fillStroke(C.yellow);
      }
      for (let i = 0; i < 4; i += 1) line([[-0.3, -0.38 + i * 0.25], [i === 3 ? 0.05 : 0.3, -0.38 + i * 0.25]], lw * 0.8);
      break;
    case "raindrop":
      drop(0, 0.15, 0.62, C.sky);
      break;
    case "seedling":
      ctx.beginPath();
      ctx.moveTo(cx - 0.8 * r, cy + 0.75 * r);
      ctx.quadraticCurveTo(cx, cy + 0.2 * r, cx + 0.8 * r, cy + 0.75 * r);
      ctx.closePath();
      fillStroke(C.brown);
      line([[0, 0.45], [0, -0.2]], lw * 1.4);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 0.2 * r);
        ctx.quadraticCurveTo(cx + s * 0.25 * r, cy - 0.75 * r, cx + s * 0.75 * r, cy - 0.55 * r);
        ctx.quadraticCurveTo(cx + s * 0.55 * r, cy - 0.1 * r, cx, cy - 0.2 * r);
        fillStroke(C.green);
      }
      break;
    case "hourglass":
      ctx.beginPath();
      ctx.moveTo(cx - 0.48 * r, cy - 0.72 * r);
      ctx.lineTo(cx + 0.48 * r, cy - 0.72 * r);
      ctx.quadraticCurveTo(cx + 0.45 * r, cy - 0.15 * r, cx + 0.08 * r, cy);
      ctx.quadraticCurveTo(cx + 0.45 * r, cy + 0.15 * r, cx + 0.48 * r, cy + 0.72 * r);
      ctx.lineTo(cx - 0.48 * r, cy + 0.72 * r);
      ctx.quadraticCurveTo(cx - 0.45 * r, cy + 0.15 * r, cx - 0.08 * r, cy);
      ctx.quadraticCurveTo(cx - 0.45 * r, cy - 0.15 * r, cx - 0.48 * r, cy - 0.72 * r);
      ctx.closePath();
      fillStroke(C.cream);
      ctx.beginPath();
      ctx.moveTo(cx - 0.25 * r, cy - 0.35 * r);
      ctx.lineTo(cx + 0.25 * r, cy - 0.35 * r);
      ctx.lineTo(cx, cy - 0.05 * r);
      ctx.closePath();
      ctx.moveTo(cx - 0.38 * r, cy + 0.66 * r);
      ctx.quadraticCurveTo(cx, cy + 0.25 * r, cx + 0.38 * r, cy + 0.66 * r);
      ctx.closePath();
      ctx.fillStyle = C.orange;
      ctx.fill();
      for (const y of [-0.8, 0.8]) {
        ctx.beginPath();
        roundRectPath(ctx, cx - 0.66 * r, cy + (y - 0.09) * r, 1.32 * r, 0.18 * r, 0.06 * r);
        fillStroke(C.brown);
      }
      break;
    case "drops":
      drop(-0.42, -0.1, 0.36, C.sky);
      drop(0.38, -0.3, 0.3, C.blue);
      drop(0.12, 0.42, 0.28, C.sky);
      break;
    case "lotus": {
      const petal = (angle: number, len: number, width: number, color: string) => {
        ctx.save();
        ctx.translate(cx, cy + 0.42 * r);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(width * r, -len * r * 0.5, 0, -len * r);
        ctx.quadraticCurveTo(-width * r, -len * r * 0.5, 0, 0);
        fillStroke(color);
        ctx.restore();
      };
      petal(-1.15, 0.85, 0.3, C.pink);
      petal(1.15, 0.85, 0.3, C.pink);
      petal(-0.55, 1.0, 0.34, "#FFB3D1");
      petal(0.55, 1.0, 0.34, "#FFB3D1");
      petal(0, 1.2, 0.38, C.pink);
      line([[-0.85, 0.62], [0.85, 0.62]], lw * 1.2, C.blue);
      break;
    }
    case "bug": {
      line([[-0.55, -0.15], [-0.85, -0.3]], lw);
      line([[0.55, -0.15], [0.85, -0.3]], lw);
      line([[-0.6, 0.2], [-0.9, 0.25]], lw);
      line([[0.6, 0.2], [0.9, 0.25]], lw);
      line([[-0.5, 0.55], [-0.75, 0.8]], lw);
      line([[0.5, 0.55], [0.75, 0.8]], lw);
      line([[-0.12, -0.7], [-0.3, -0.95]], lw);
      line([[0.12, -0.7], [0.3, -0.95]], lw);
      ctx.beginPath();
      ctx.arc(cx, cy - 0.5 * r, 0.3 * r, 0, TAU);
      fillStroke(ink);
      ctx.beginPath();
      ctx.ellipse(cx, cy + 0.15 * r, 0.62 * r, 0.7 * r, 0, 0, TAU);
      fillStroke(C.red);
      line([[0, -0.55], [0, 0.85]], lw);
      ctx.beginPath();
      for (const [x, y, rr] of [[-0.3, -0.05, 0.12], [0.32, 0.05, 0.14], [-0.25, 0.45, 0.1], [0.28, 0.48, 0.09]]) {
        ctx.moveTo(cx + (x + rr) * r, cy + y * r);
        ctx.arc(cx + x * r, cy + y * r, rr * r, 0, TAU);
      }
      ctx.fillStyle = ink;
      ctx.fill();
      break;
    }
    case "duck":
      ctx.beginPath();
      ctx.moveTo(cx + 0.38 * r, cy - 0.38 * r);
      ctx.quadraticCurveTo(cx + 0.95 * r, cy - 0.32 * r, cx + 0.82 * r, cy - 0.16 * r);
      ctx.quadraticCurveTo(cx + 0.6 * r, cy - 0.12 * r, cx + 0.36 * r, cy - 0.18 * r);
      ctx.closePath();
      fillStroke(C.orange);
      ctx.beginPath();
      ctx.moveTo(cx - 0.85 * r, cy + 0.05 * r);
      ctx.quadraticCurveTo(cx - 0.9 * r, cy + 0.75 * r, cx - 0.1 * r, cy + 0.75 * r);
      ctx.lineTo(cx + 0.35 * r, cy + 0.75 * r);
      ctx.quadraticCurveTo(cx + 0.85 * r, cy + 0.7 * r, cx + 0.6 * r, cy + 0.15 * r);
      ctx.quadraticCurveTo(cx + 0.5 * r, cy - 0.05 * r, cx + 0.2 * r, cy);
      ctx.lineTo(cx - 0.55 * r, cy - 0.05 * r);
      ctx.quadraticCurveTo(cx - 0.75 * r, cy - 0.25 * r, cx - 0.85 * r, cy + 0.05 * r);
      ctx.closePath();
      fillStroke(C.yellow);
      ctx.beginPath();
      ctx.arc(cx + 0.12 * r, cy - 0.3 * r, 0.36 * r, 0, TAU);
      fillStroke(C.yellow);
      ctx.beginPath();
      ctx.arc(cx + 0.2 * r, cy - 0.38 * r, 0.065 * r, 0, TAU);
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - 0.42 * r, cy + 0.3 * r);
      ctx.quadraticCurveTo(cx - 0.05 * r, cy + 0.5 * r, cx + 0.2 * r, cy + 0.25 * r);
      ctx.lineWidth = lw * 0.8;
      ctx.stroke();
      break;
    case "sparkle":
      ctx.beginPath();
      sparklePath(ctx, cx - 0.1 * r, cy + 0.08 * r, 0.8 * r);
      fillStroke(C.yellow);
      ctx.beginPath();
      sparklePath(ctx, cx + 0.62 * r, cy - 0.62 * r, 0.3 * r);
      fillStroke(C.cream);
      break;
  }
  ctx.restore();
}
