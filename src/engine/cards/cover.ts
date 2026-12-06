/**
 * COVER — "Tonight's Forecast". The reference card: copy its shape.
 *
 * Conventions shown here:
 * - `layout(rc)` computes every rect for the current aspect up front (tall / square / wide) from
 *   cardLayout(); render() then only draws. Keep geometry and drawing apart.
 * - Each movable thing is one element(rc, ID, label, rect, draw) call whose id is listed in
 *   `elements`. Static backdrop (paper, sun, ticks) is not movable.
 * - Timing is a small table of start times (T) so the choreography reads at a glance and settles
 *   before MOTION.settle.
 * - Sizes are design px; every helper multiplies by rc.s.
 */
import { drawEmbers, drawFire } from "@/engine/art/fire";
import { drawMascot, mascotBounds, type MascotPose } from "@/engine/art/mascots";
import { climateWord } from "@/lib/wrap/narrative";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  avatarBadge,
  breath,
  cardLayout,
  cascadeText,
  clamp,
  coordTicks,
  displayName,
  drawText,
  easeOutExpo,
  element,
  fit,
  fitBlock,
  footer,
  glassPane,
  halftone,
  handleText,
  inset,
  islandCoords,
  mascotFor,
  mix,
  measureText,
  monoLabel,
  paperBackground,
  pick,
  riso,
  risoFill,
  roundRectPath,
  shortName,
  showAvatar,
  span,
  speechBubble,
  splitH,
  splitV,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, kicker: 0.15, title: 0.25, lantern: 0.3, ignite: 0.55, forecast: 0.9, conditions: 1.15, avatar: 1.0, mascot: 1.35, bubble: 1.85, footer: 0.4 };

const BUBBLE: Record<string, { line: string; pose: MascotPose }> = {
  calm: { line: "Lovely weather for it.", pose: "sleepy" },
  relentless: { line: "Bring an umbrella. Two.", pose: "shocked" },
  volatile: { line: "Hold on to your hat!", pose: "worried" },
  humid: { line: "Sticky out there.", pose: "cool" },
  changeable: { line: "Pack layers.", pose: "happy" },
};

type CoverLayout = {
  header: Rect;
  footer: Rect;
  title: Rect;
  lanternArea: Rect;
  lantern: Rect;
  avatar: Rect | null;
  forecast: Rect;
  /** Width the forecast copy may use (leaves room for a mascot standing in the row on tall). */
  copyW: number;
  mascot: { x: number; y: number; size: number; dir: "left" | "right"; room: number } | null;
};

function layout(rc: RenderContext): CoverLayout {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  let title: Rect;
  let lanternArea: Rect;
  let forecast: Rect;
  if (rc.aspect === "tall") {
    // Size the title box to the name actually drawn (one or two lines) so the lantern gets the rest.
    const titleH = titleHeight(rc, body.w, Math.min(body.h * 0.25, 360 * s));
    const forecastH = clamp(body.h * 0.2, 180 * s, 250 * s);
    [title, lanternArea, forecast] = splitV(body, [{ px: titleH }, 1, { px: forecastH }], L.gap);
  } else if (rc.aspect === "square") {
    let row: Rect;
    [title, row] = splitV(body, [{ px: titleHeight(rc, body.w, Math.min(body.h * 0.3, 260 * s)) }, 1], L.gap);
    [lanternArea, forecast] = splitH(row, [0.5, 0.5], L.gap * 1.5);
    forecast = inset(forecast, { top: row.h * 0.04 });
  } else {
    let left: Rect;
    [left, lanternArea] = splitH(body, [0.58, 0.42], L.gap * 2);
    [title, forecast] = splitV(left, [0.52, 0.48], L.gap * 0.6);
  }
  const lantern = fit(lanternArea, 0.66, 0.5, 0.5);
  const avSize = clamp(lantern.w * 0.42, 110 * s, 260 * s);
  const contentRight = L.content.x + L.content.w;
  const avatar = showAvatar(rc)
    ? { x: Math.min(lantern.x + lantern.w - avSize * 0.45, contentRight - avSize, lanternArea.x + lanternArea.w - avSize), y: lantern.y + lantern.h * 0.1, w: avSize, h: avSize * 1.12 }
    : null;
  let mascot: CoverLayout["mascot"] = null;
  if (rc.options.show.mascot) {
    const size = pick(rc, { tall: 150, square: 130, wide: 140 }) * s;
    // Tall: the mascot stands at the right end of the forecast row; its bubble floats up over the
    // lantern's plinth corner, clear of the year.
    if (rc.aspect === "tall") mascot = { x: contentRight - size * 0.62, y: forecast.y + forecast.h, size, dir: "left", room: 340 * s };
    else if (rc.aspect === "square") mascot = { x: forecast.x + forecast.w - size * 0.6, y: forecast.y + forecast.h, size, dir: "left", room: forecast.w * 0.8 };
    else mascot = { x: lantern.x - size * 0.2, y: lanternArea.y + lanternArea.h, size, dir: "left", room: 300 * s };
  }
  // Wide: the mascot's bubble floats left over the end of the copy column, so keep the copy clear of it.
  const copyW = !mascot
    ? forecast.w
    : rc.aspect === "tall"
      ? forecast.w - mascot.size * 1.35 - L.gap
      : rc.aspect === "wide"
        ? forecast.w - Math.max(0, mascot.room - (lantern.x - (forecast.x + forecast.w)) + mascot.size * 0.2)
        : forecast.w;
  return { header: L.header, footer: L.footer, title, lanternArea, lantern, avatar, forecast, copyW, mascot };
}

/** The giant riso sun the lantern hangs in front of (static backdrop). */
function backdrop(rc: RenderContext, lo: CoverLayout) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, 0, 1.4);
  const cx = lo.lantern.x + lo.lantern.w / 2;
  const cy = lo.lantern.y + lo.lantern.h * 0.5;
  // The sun stays inside its slot (+ a little bleed) so it never runs under the title or copy.
  const r = Math.min(lo.lantern.h * 0.56, lo.lanternArea.h * 0.52, lo.lanternArea.w * 0.62, cx - 10 * s, rc.w - cx - 10 * s) * (0.9 + 0.1 * k);
  const disc = new Path2D();
  disc.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.save();
  ctx.globalAlpha *= k * (palette.dark ? 0.85 : 1);
  riso(rc, [mix(palette.accents[3], palette.bg, palette.dark ? 0.35 : 0.15), alpha(palette.accents[1], 0.28)], (ink) => {
    ctx.fillStyle = ink;
    ctx.fill(disc);
  });
  halftone(rc, { x: cx - r, y: cy - r, w: r * 2, h: r * 2 }, (u, v) => 1 - clamp((v - 0.35) * 1.3) * 0.75, {
    clip: disc,
    color: alpha(palette.accents[0], palette.dark ? 0.75 : 0.6),
    cell: 9,
  });
  // Horizon stripes knocked out of the lower sun.
  ctx.save();
  ctx.clip(disc);
  ctx.fillStyle = palette.bg;
  for (let i = 0; i < 5; i += 1) {
    const y = cy + r * (0.3 + i * 0.15);
    ctx.fillRect(cx - r, y, r * 2, (3 + i * 3) * s);
  }
  ctx.restore();
  ctx.restore();
  const edge = inset({ x: 0, y: 0, w: rc.w, h: rc.h }, 22 * s);
  ctx.save();
  ctx.globalAlpha *= 0.7 * k;
  coordTicks(rc, edge, { labels: [islandCoords(rc), `Vol. ${rc.year.year}`] });
  ctx.restore();
}

const kickerSize = (rc: RenderContext) => pick(rc, { tall: 22, square: 20, wide: 20 });
const titleStyle = (rc: RenderContext): TextStyle => ({ family: "display", size: pick(rc, { tall: 220, square: 170, wide: 190 }), minSize: 44, lineHeight: 0.98, color: rc.palette.ink });

/** Kicker + name block height for a width, never more than maxH. */
function titleHeight(rc: RenderContext, w: number, maxH: number) {
  const kick = kickerSize(rc) * rc.s * 1.9;
  const block = fitBlock(rc, displayName(rc), titleStyle(rc), w, maxH - kick, 2);
  return kick + block.height + block.size * rc.s * 0.22;
}

function drawTitle(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const ks = kickerSize(rc);
  withRise(rc, T.kicker, 0, () => monoLabel(rc, "Tonight’s forecast for", r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600 }));
  const top = r.y + ks * s * 1.9;
  const st = titleStyle(rc);
  const block = fitBlock(rc, displayName(rc), st, r.w, r.y + r.h - top, 2);
  block.lines.forEach((line, i) => {
    cascadeText(rc, line, r.x - block.size * s * 0.03, top + block.size * s * 0.8 + i * block.lineHeight, { ...st, size: block.size }, T.title + i * 0.18);
  });
}

function drawLantern(rc: RenderContext, box: Rect) {
  const { ctx, s, palette, t } = rc;
  const W = box.w;
  const H = box.h;
  const cx = box.x + W / 2;
  const iron = palette.dark ? mix(palette.ink, palette.bg, 0.66) : palette.ink;
  const ringR = W * 0.1;
  const ringY = box.y + ringR + 2 * s;
  const capTop = box.y + ringR * 2.1;
  const capBottom = box.y + H * 0.21;
  const chamber = { x: cx - W * 0.42, y: capBottom, w: W * 0.84, h: H * 0.63 };
  const bandY = chamber.y + chamber.h;
  const sway = rc.still ? 0 : breath(rc, 0.2, 4.2) * 0.006;
  ctx.save();
  ctx.translate(cx, ringY);
  ctx.rotate(sway);
  ctx.translate(-cx, -ringY);

  // Interior, fire, embers — then glass over them.
  const ignite = easeOutExpo(span(t, T.ignite, 1.3));
  const interior = roundRectPath(chamber, 18 * s);
  ctx.save();
  ctx.clip(interior);
  const g = ctx.createRadialGradient(cx, chamber.y + chamber.h * 0.85, 0, cx, chamber.y + chamber.h * 0.6, chamber.h * 0.8);
  g.addColorStop(0, mix(palette.fire[3], "#1A1020", 0.35 + 0.5 * (1 - ignite)));
  g.addColorStop(1, palette.dark ? "#0F0B16" : mix(palette.ink, "#120C18", 0.4));
  ctx.fillStyle = g;
  ctx.fillRect(chamber.x, chamber.y, chamber.w, chamber.h);
  halftone(rc, chamber, (u, v) => 1 - (1 - v) * 0.35, { color: alpha(palette.accents[0], 0.18), cell: 8 });
  const activity = clamp(rc.year.total / 2500);
  if (ignite > 0) {
    drawFire(ctx, { x: cx, y: chamber.y + chamber.h * 0.97, width: chamber.w * 0.8, intensity: ignite * (0.32 + 0.68 * activity), t, seed: rc.seed, palette, quality: rc.quality });
    drawEmbers(ctx, chamber, { t, seed: rc.seed, density: ignite * (0.25 + 0.75 * activity), palette, quality: rc.quality });
  }
  ctx.restore();
  glassPane(rc, chamber, { radius: 18 });
  ctx.save();
  ctx.clip(interior);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.beginPath();
  ctx.moveTo(chamber.x + chamber.w * 0.08, chamber.y);
  ctx.lineTo(chamber.x + chamber.w * 0.22, chamber.y);
  ctx.lineTo(chamber.x + chamber.w * 0.02, chamber.y + chamber.h);
  ctx.lineTo(chamber.x - chamber.w * 0.12, chamber.y + chamber.h);
  ctx.fill();
  ctx.restore();

  // The year, etched on the glass.
  const yearColor = palette.dark ? palette.bg : palette.ink;
  const year = String(rc.year.year);
  monoLabel(rc, "Vol.", cx, chamber.y + chamber.h * 0.3, { size: Math.max(12, (W * 0.05) / s), align: "center", color: alpha(yearColor, 0.8), weight: 600 });
  cascadeText(rc, year, cx, chamber.y + chamber.h * 0.56, { family: "display", size: (W * 0.3) / s, color: yearColor, align: "center", maxWidth: chamber.w * 0.86 }, T.lantern + 0.25);

  // Iron frame, printed in two inks.
  riso(rc, [iron, alpha(palette.accents[0], 0.55)], (ink, i) => {
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = W * (i ? 0.012 : 0.03);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.arc(cx, ringY, ringR, Math.PI * 0.85, Math.PI * 2.15);
    ctx.stroke();
    ctx.stroke(interior);
    if (i === 0) {
      ctx.beginPath();
      ctx.moveTo(cx - W * 0.16, capTop + W * 0.04);
      ctx.lineTo(cx + W * 0.16, capTop + W * 0.04);
      ctx.lineTo(cx + W * 0.5, capBottom + 2 * s);
      ctx.lineTo(cx - W * 0.5, capBottom + 2 * s);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, capTop + W * 0.02, W * 0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - W * 0.5, bandY - 2 * s, W, H * 0.06);
      ctx.beginPath();
      ctx.moveTo(cx - W * 0.44, bandY + H * 0.06);
      ctx.lineTo(cx + W * 0.44, bandY + H * 0.06);
      ctx.lineTo(cx + W * 0.36, box.y + H);
      ctx.lineTo(cx - W * 0.36, box.y + H);
      ctx.closePath();
      ctx.fill();
    }
  });
  const rivet = W * 0.018;
  ctx.fillStyle = palette.accents[3];
  for (const [x, y] of [
    [chamber.x + rivet * 2.5, chamber.y + rivet * 2.5],
    [chamber.x + chamber.w - rivet * 2.5, chamber.y + rivet * 2.5],
    [chamber.x + rivet * 2.5, chamber.y + chamber.h - rivet * 2.5],
    [chamber.x + chamber.w - rivet * 2.5, chamber.y + chamber.h - rivet * 2.5],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, rivet, 0, Math.PI * 2);
    ctx.fill();
  }
  monoLabel(rc, "Commit Isle", cx, bandY + H * 0.03, { size: Math.max(10, (H * 0.026) / s), align: "center", baseline: "middle", color: palette.dark ? palette.bg : palette.bg, weight: 700, tracking: 0.2 });
  ctx.restore();
}

function drawForecast(rc: RenderContext, r: Rect, copyW: number) {
  const { s, palette } = rc;
  const climate = climateWord(rc.year);
  const copy = `Good evening. This is the ${rc.year.year} forecast for ${shortName(rc)}.`;
  const bodyStyle: TextStyle = { family: "body", size: pick(rc, { tall: 38, square: 32, wide: 42 }), minSize: 18, weight: 500, lineHeight: 1.22, color: palette.ink };
  const condSize = pick(rc, { tall: 72, square: 60, wide: 84 });
  const condBlock = condSize * s * 1.35;
  const text = fitBlock(rc, copy, bodyStyle, copyW, Math.max(bodyStyle.size * s, r.h - condBlock - 20 * s), 3);
  const top = r.y + text.size * s;
  text.lines.forEach((line, i) => withRise(rc, T.forecast, i, () => drawText(rc, line, r.x, top + i * text.lineHeight, { ...bodyStyle, size: text.size })));
  const cy = Math.min(top + (text.lines.length - 1) * text.lineHeight + text.size * s * 0.6 + condBlock * 0.92, r.y + r.h - condSize * s * 0.2);
  withRise(rc, T.conditions, 0, () => {
    const label = monoLabel(rc, "Conditions:", r.x, cy - condSize * s * 0.18, { size: Math.max(14, condSize * 0.26), color: palette.inkSoft, weight: 600 });
    const wx = r.x + label.width + 18 * s;
    const word = `${climate}.`;
    const ws = Math.min(condSize, fitBlock(rc, word, { family: "display", size: condSize }, r.x + r.w - wx, condSize * s, 1).size);
    const sw = appear(rc, T.conditions + 0.2, 0.6);
    const mw = measureText(rc, word, { family: "display", size: ws });
    // Highlighter swash behind the word on paper; on night stock an underline stroke (light text on a
    // light swash would not read).
    const swash = palette.dark
      ? { x: wx - 6 * s, y: cy + ws * s * 0.06, w: (mw + 12 * s) * sw, h: ws * s * 0.14 }
      : { x: wx - 10 * s, y: cy - ws * s * 0.42, w: (mw + 20 * s) * sw, h: ws * s * 0.5 };
    if (sw > 0) risoFill(rc, swash, [alpha(palette.accents[3], 0.85), alpha(palette.accents[0], 0.35)], { radius: 6 * s, speckle: 0.04 });
    drawText(rc, word, wx, cy, { family: "display", size: ws, color: palette.ink });
  });
}

function drawMascotWithBubble(rc: RenderContext, m: NonNullable<CoverLayout["mascot"]>, maxBottom?: number) {
  const id = mascotFor(rc);
  const b = BUBBLE[climateWord(rc.year)] ?? BUBBLE.changeable;
  drawMascot(rc.ctx, id, { x: m.x, y: m.y, size: m.size, pose: b.pose, t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot });
  const box = mascotBounds(id, m.size);
  speechBubble(rc, b.line, m.x + (m.dir === "left" ? -box.w * 0.18 : box.w * 0.18), m.y - box.h * 0.92, {
    dir: m.dir,
    size: pick(rc, { tall: 26, square: 24, wide: 24 }),
    maxWidth: Math.min(300 * rc.s, m.room - 44 * rc.s),
    start: T.bubble,
    maxBottom,
  });
}

export const cover: CardDef = {
  id: "cover",
  title: "Tonight's Forecast",
  idea: "The almanac cover: your name, the year in a lantern of fire, and the one-word climate.",
  scope: "year",
  duration: 5.5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Name" },
    { id: "lantern", label: "Lantern" },
    { id: "avatar", label: "Photo" },
    { id: "forecast", label: "Forecast" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    paperBackground(rc);
    backdrop(rc, lo);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 01 · Tonight", start: T.header }));
    element(rc, "title", "Name", lo.title, (r) => drawTitle(rc, r));
    element(rc, "lantern", "Lantern", lo.lantern, (r) => withRise(rc, T.lantern, 0, () => drawLantern(rc, r)));
    if (lo.avatar) {
      const a = lo.avatar;
      element(rc, "avatar", "Photo", a, (r) => withRise(rc, T.avatar, 0, () => avatarBadge(rc, r, { style: "polaroid", caption: handleText(rc) })), { rotation: 0.07 });
    }
    element(rc, "forecast", "Forecast", lo.forecast, (r) => drawForecast(rc, r, lo.copyW));
    if (lo.mascot) {
      const m = lo.mascot;
      const box = mascotBounds(mascotFor(rc), m.size);
      element(rc, "mascot", "Mascot", { x: m.x - box.w / 2, y: m.y - box.h, w: box.w, h: box.h }, () => drawMascotWithBubble(rc, m, rc.aspect === "tall" ? lo.forecast.y - 4 * rc.s : undefined));
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate I · ${rc.year.persona.name}`, start: T.footer }));
  },
};
