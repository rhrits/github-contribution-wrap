/**
 * CLIMATE — "Your Climate Type". The identity card: a full-bleed riso sunburst, a scalloped
 * crest holding the persona's mascot, the persona name slamming in at giant size (with a small
 * print-shop shake on impact), its one-liner, and the bureau's rubber stamp of certification.
 */
import { drawMascot, mascotBounds, type MascotPose } from "@/engine/art/mascots";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  cardLayout,
  clamp,
  curvedText,
  easeOutBack,
  drawText,
  element,
  fitBlock,
  footer,
  halftone,
  inset,
  mascotColor,
  mascotFor,
  mix,
  monoLabel,
  paperBackground,
  pick,
  riso,
  risoText,
  speckle,
  splitH,
  splitV,
  spring,
  stamp,
  withRise,
  weatherIcon,
  weatherKind,
  type TextStyle,
} from "../core";

const T = { header: 0.05, burst: 0.0, kicker: 0.2, crest: 0.3, mascot: 0.75, name: 1.0, line: 1.6, stamp: 2.0, footer: 0.4 };

const POSES: Record<string, MascotPose> = {
  "clear-skies": "sleepy",
  heatwave: "proud",
  "cold-front-returns": "cheer",
  monsoon: "worried",
  "flash-flood": "shocked",
  "weekend-front": "cool",
  "office-hours-jet-stream": "proud",
  "spring-thaw": "happy",
  "early-bloom": "cool",
  "rising-pressure": "cheer",
  "steady-drizzle": "happy",
  "trade-winds": "proud",
  "four-seasons": "happy",
};

type Lo = { header: Rect; footer: Rect; kicker: Rect; crest: Rect; name: Rect; align: "center" | "left" };

function layout(rc: RenderContext): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const kickH = 40 * s;
  if (rc.aspect === "wide") {
    const [left, right] = splitH(body, [0.44, 0.56], L.gap * 2);
    const side = Math.min(left.w, left.h);
    const crest = { x: left.x + (left.w - side) / 2, y: left.y + (left.h - side) / 2, w: side, h: side };
    const [kicker, name] = splitV(inset(right, { y: right.h * 0.08 }), [{ px: kickH }, 1], L.gap * 0.4);
    return { header: L.header, footer: L.footer, kicker, crest, name, align: "left" };
  }
  const nameShare = rc.aspect === "tall" ? (rc.h / rc.w > 1.5 ? 0.36 : 0.38) : 0.38;
  const [kicker, crestArea, name] = splitV(body, [{ px: kickH }, 1 - nameShare, nameShare], L.gap * 0.5);
  const side = Math.min(crestArea.w, crestArea.h);
  const crest = { x: crestArea.x + (crestArea.w - side) / 2, y: crestArea.y + (crestArea.h - side) / 2, w: side, h: side };
  return { header: L.header, footer: L.footer, kicker, crest, name, align: "center" };
}

/** Full-bleed sunburst of alternating riso rays, centred on the crest, turning slowly. */
function sunburst(rc: RenderContext, cx: number, cy: number) {
  const { ctx, w, h, palette, t } = rc;
  const k = appear(rc, T.burst, 1.4);
  if (k <= 0) return;
  const R = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) * 1.05;
  const n = 28;
  const spin = rc.still ? 0 : t * 0.025;
  const rays = new Path2D();
  for (let i = 0; i < n; i += 2) {
    const a0 = spin + (i / n) * Math.PI * 2;
    const a1 = spin + ((i + 1) / n) * Math.PI * 2;
    rays.moveTo(cx, cy);
    rays.lineTo(cx + Math.cos(a0) * R * k, cy + Math.sin(a0) * R * k);
    rays.lineTo(cx + Math.cos(a1) * R * k, cy + Math.sin(a1) * R * k);
    rays.closePath();
  }
  ctx.save();
  riso(rc, [alpha(palette.accents[3], palette.dark ? 0.12 : 0.32), alpha(palette.accents[0], palette.dark ? 0.08 : 0.12)], (ink) => {
    ctx.fillStyle = ink;
    ctx.fill(rays);
  });
  // Fade the rays toward the edges so the type stays calm.
  const fade = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R);
  fade.addColorStop(0, alpha(palette.bg, 0));
  fade.addColorStop(1, alpha(palette.bg, 0.85));
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function scallopPath(cx: number, cy: number, r: number, bumps: number) {
  const p = new Path2D();
  for (let i = 0; i <= bumps * 8; i += 1) {
    const a = (i / (bumps * 8)) * Math.PI * 2;
    const rr = r * (1 - 0.035 * (1 - Math.abs(Math.cos(a * bumps * 0.5))));
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  p.closePath();
  return p;
}

function drawCrest(rc: RenderContext, r: Rect) {
  const { ctx, s, palette, t } = rc;
  const local = t - T.crest;
  if (local <= 0) return;
  const k = spring(local, { k: 200, c: 16 });
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const R = r.w * 0.46;
  ctx.save();
  ctx.globalAlpha *= clamp(local / 0.12);
  ctx.translate(cx, cy);
  ctx.rotate((1 - k) * -0.5);
  ctx.scale(k, k);
  ctx.translate(-cx, -cy);
  const color = mascotColor(rc);
  // Shadow + scalloped outer seal.
  const outer = scallopPath(cx, cy, R, 18);
  ctx.save();
  ctx.translate(6 * s, 8 * s);
  ctx.fillStyle = alpha(palette.ink, palette.dark ? 0.6 : 0.85);
  ctx.fill(outer);
  ctx.restore();
  // Paper base first so the multiplied inks do not pick up the drop shadow.
  ctx.fillStyle = palette.dark ? palette.bg : "#FFFCF4";
  ctx.fill(outer);
  riso(rc, [color, alpha(palette.accents[1], 0.3)], (ink) => {
    ctx.fillStyle = ink;
    ctx.fill(outer);
  });
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(2, R * 0.018);
  ctx.stroke(outer);
  // Ring band with the bureau's lettering.
  const ringR = R * 0.84;
  ctx.fillStyle = palette.dark ? palette.bgShade : palette.ink;
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
  ctx.fill();
  const ringText = palette.dark ? palette.ink : palette.bg;
  const ts = (R * 0.072) / s;
  curvedText(rc, `Climate type · Commit Isle · Vol. ${rc.year.year}`, cx, cy, ringR * 0.885, { family: "mono", size: ts, weight: 700, uppercase: true, tracking: 0.16, color: ringText }, 0);
  curvedText(rc, "★ Certified forecast ★", cx, cy, ringR * 0.885, { family: "mono", size: ts * 0.9, weight: 600, uppercase: true, tracking: 0.16, color: alpha(ringText, 0.8) }, Math.PI);
  // Inner disc: halftone sky with the mascot.
  const innerR = ringR * 0.76;
  const disc = new Path2D();
  disc.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.fillStyle = mix(palette.bg, color, palette.dark ? 0.25 : 0.18);
  ctx.fill(disc);
  halftone(rc, { x: cx - innerR, y: cy - innerR, w: innerR * 2, h: innerR * 2 }, (u, v) => 0.35 + 0.65 * Math.hypot(u - 0.5, v - 0.35) * 1.3, { clip: disc, color: alpha(color, 0.55), cell: Math.max(6, (innerR / s) * 0.05) });
  // Horizon stripes in the lower disc, like the cover sun.
  ctx.save();
  ctx.clip(disc);
  ctx.fillStyle = alpha(palette.ink, 0.12);
  for (let i = 0; i < 4; i += 1) ctx.fillRect(cx - innerR, cy + innerR * (0.5 + i * 0.13), innerR * 2, innerR * (0.02 + i * 0.02));
  ctx.restore();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, R * 0.012);
  ctx.stroke(disc);
  speckle(rc, outer, { x: cx - R, y: cy - R, w: R * 2, h: R * 2 }, { density: 0.025 });
  ctx.restore();

  if (!rc.options.show.mascot) {
    // No mascot: the disc carries the year's weather as a big pictogram instead.
    const p = appear(rc, T.mascot, 0.6, easeOutBack);
    if (p > 0) weatherIcon(ctx, weatherKind(rc.year.total > 0 ? rc.year.power.rank / rc.year.power.of : 0), cx, cy, innerR * 1.3 * p, palette);
  } else {
    const id = mascotFor(rc);
    const b = mascotBounds(id, 1);
    // Biggest size whose pose box fits the inner disc.
    const size = Math.min((innerR * 1.5) / b.w, (innerR * 1.5) / b.h);
    drawMascot(ctx, id, { x: cx, y: cy + innerR * 0.72, size, pose: POSES[rc.year.persona.id] ?? "happy", t, seed: rc.seed, palette, enterAt: T.mascot });
  }
}

function drawName(rc: RenderContext, r: Rect, align: "center" | "left") {
  const { ctx, s, palette, t } = rc;
  const p = rc.year.persona;
  const x = align === "center" ? r.x + r.w / 2 : r.x;
  const lineSt: TextStyle = { family: "body", size: pick(rc, { tall: 38, square: 32, wide: 40 }), minSize: 16, weight: 500, lineHeight: 1.2, color: palette.ink, align };
  const lineReserve = lineSt.size * s * 3;
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 170, square: 130, wide: 170 }), minSize: 40, lineHeight: 0.94, color: palette.ink, align };
  const block = fitBlock(rc, p.name, st, r.w, r.h - lineReserve, 3);
  const local = t - T.name;
  if (local > 0) {
    // Slam: drop from 2.2× with a spring, ink lands with a misregistered second plate.
    const k = spring(local, { k: 320, c: 15 });
    const scale = 1 + 1.2 * (1 - k);
    const cy = r.y + block.height / 2;
    ctx.save();
    ctx.globalAlpha *= clamp(local / 0.1);
    ctx.translate(x, cy);
    ctx.scale(scale, scale);
    ctx.translate(-x, -cy);
    block.lines.forEach((line, i) => {
      const y = r.y + block.size * s * 0.8 + i * block.lineHeight;
      risoText(rc, line, x, y, { ...st, size: block.size }, [palette.ink, alpha(palette.accents[0], palette.dark ? 0.85 : 0.7)], { offset: 3.2 });
    });
    ctx.restore();
  }
  const top = r.y + block.height + lineSt.size * s * 1.5;
  const lineW = align === "left" ? r.w - stampRadius(rc) * 2.6 : Math.min(r.w, 820 * s);
  const lb = fitBlock(rc, `“${p.line}”`, lineSt, lineW, r.y + r.h - top + lineSt.size * s, 2);
  lb.lines.forEach((line, i) => withRise(rc, T.line, i, () => drawText(rc, line, x, top + i * lb.lineHeight, { ...lineSt, size: lb.size })));
}

function stampRadius(rc: RenderContext) {
  const lo = layout(rc);
  return clamp(lo.crest.w * 0.46 * 0.4, 70 * rc.s, 160 * rc.s);
}

/** Small decaying shake after the name lands (print-press thud). */
function thud(rc: RenderContext) {
  if (rc.still) return { x: 0, y: 0 };
  const local = rc.t - (T.name + 0.12);
  if (local <= 0 || local > 0.4) return { x: 0, y: 0 };
  const d = (1 - local / 0.4) ** 2 * 7 * rc.s;
  return { x: Math.sin(local * 90) * d, y: Math.cos(local * 70) * d };
}

export const climate: CardDef = {
  id: "climate",
  title: "Your Climate Type",
  idea: "The persona reveal: your climate type stamped and certified by the Commit Isle Weather Bureau.",
  scope: "year",
  duration: 5.5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "kicker", label: "Kicker" },
    { id: "crest", label: "Crest" },
    { id: "name", label: "Climate type" },
    { id: "stamp", label: "Stamp" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    const { ctx, palette } = rc;
    paperBackground(rc);
    sunburst(rc, lo.crest.x + lo.crest.w / 2, lo.crest.y + lo.crest.h / 2);
    const sh = thud(rc);
    ctx.save();
    ctx.translate(sh.x, sh.y);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 11 · Climate", start: T.header }));
    element(rc, "kicker", "Kicker", lo.kicker, (r) =>
      withRise(rc, T.kicker, 0, () => {
        const size = pick(rc, { tall: 24, square: 20, wide: 22 });
        const x = lo.align === "center" ? r.x + r.w / 2 : r.x;
        monoLabel(rc, "The bureau has ruled · your climate type is", x, r.y + r.h * 0.6, { size, align: lo.align, color: palette.accentText, weight: 700, maxWidth: r.w });
      }),
    );
    element(rc, "crest", "Crest", lo.crest, (r) => drawCrest(rc, r));
    element(rc, "name", "Climate type", lo.name, (r) => drawName(rc, r, lo.align));
    const R = lo.crest.w * 0.46;
    const sr = stampRadius(rc);
    let scx: number;
    let scy: number;
    if (lo.align === "left") {
      // Wide: the stamp sits in the type column, under the one-liner.
      scx = lo.name.x + lo.name.w - sr * 1.3;
      scy = lo.name.y + lo.name.h - sr * 0.95;
    } else {
      scx = Math.min(lo.crest.x + lo.crest.w / 2 + R * 1.02, rc.safe.x + rc.safe.w - sr * 1.05);
      scy = lo.crest.y + lo.crest.h / 2 + R * 0.72;
    }
    element(rc, "stamp", "Stamp", { x: scx - sr, y: scy - sr, w: sr * 2, h: sr * 2 }, () =>
      stamp(rc, scx, scy, sr, { ring: "Commit Isle Weather Bureau", center: "Certified", sub: `Vol. ${rc.year.year}`, start: T.stamp, rotation: -0.16, color: palette.dark ? palette.accents[0] : palette.accentText }),
    );
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate XI · ${rc.year.persona.name}`, start: T.footer }));
    ctx.restore();
  },
};
