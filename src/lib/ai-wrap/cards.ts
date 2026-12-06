/**
 * The AI-wrap cards. `drawAiCard` is a pure function of (card, answers, palette, size, t): the
 * on-screen preview and the PNG export run exactly this code.
 */
import { drawMascot } from "@/engine/art";
import { hash2 } from "@/engine/rng";
import type { Palette } from "@/engine/palettes";
import type { Ctx2D } from "@/engine/types";
import type { CanvasFonts } from "@/lib/fonts";
import {
  MARGIN,
  TAU,
  alpha,
  clamp,
  createKit,
  dashedLine,
  enter,
  footer,
  header,
  icon,
  label,
  mix,
  monogram,
  paper,
  paragraph,
  pill,
  pop,
  rise,
  risoParagraph,
  risoSun,
  rr,
  sheet,
  tape,
  text,
  widthOf,
  type IconKind,
  type Kit,
  type TextStyle,
} from "./kit";
import { deriveFacts, type AiFacts, type ToolView } from "./persona";
import { cleanText, type AiAnswers, type FrequencyId, type WhenId } from "./questions";

export type AiCardId = "cover" | "main" | "roster" | "uses" | "rhythm" | "style" | "persona" | "summary";

export type AiCardDef = { id: AiCardId; title: string; tag: string; duration: number };

export const AI_CARDS: AiCardDef[] = [
  { id: "cover", title: "Your year with AI", tag: "Cover", duration: 4.5 },
  { id: "main", title: "Prevailing model", tag: "Prevailing model", duration: 6 },
  { id: "roster", title: "The roster", tag: "Roster", duration: 6.5 },
  { id: "uses", title: "What it was for", tag: "Purpose", duration: 6.5 },
  { id: "rhythm", title: "Your rhythm", tag: "Rhythm", duration: 6.5 },
  { id: "style", title: "How you worked", tag: "Conditions", duration: 7 },
  { id: "persona", title: "Your forecast persona", tag: "Persona", duration: 7 },
  { id: "summary", title: "The summary", tag: "Summary", duration: 7 },
];

export type AiCardInput = {
  answers: AiAnswers;
  palette: Palette;
  fonts: CanvasFonts;
  /** Display name, if known. */
  name: string | null;
  login: string | null;
  /** The year printed on the cards (passed in so drawing never reads a clock). */
  year: number;
};

export type CardSize = { w: number; h: number };

export const AI_FORMATS = {
  story: { w: 1080, h: 1920, label: "Story 9:16" },
  portrait: { w: 1080, h: 1350, label: "Portrait 4:5" },
  square: { w: 1080, h: 1080, label: "Square 1:1" },
} as const;
export type AiFormatId = keyof typeof AI_FORMATS;

type Scene = { k: Kit; facts: AiFacts; input: AiCardInput; who: string; index: number };

function whoOf(input: AiCardInput) {
  const name = cleanText(input.name ?? "", 40);
  if (name) return name;
  const login = cleanText(input.login ?? "", 40);
  return login ? `@${login}` : "you";
}

function runningHead(s: Scene, y: number) {
  const def = AI_CARDS[s.index];
  return header(s.k, y, `The AI Almanac · Vol. ${s.input.year}`, `No. ${String(s.index + 1).padStart(2, "0")} · ${def.tag}`);
}

function risoLine(k: Kit, value: string, x: number, y: number, st: TextStyle, ghost: string) {
  const off = st.size * 0.035;
  k.ctx.save();
  k.ctx.globalAlpha *= 0.9;
  text(k, value, x + off, y + off, { ...st, color: ghost });
  k.ctx.restore();
  return text(k, value, x, y, st);
}

function handNote(k: Kit, value: string, x: number, y: number, o: { size?: number; rotate?: number; color?: string; align?: "left" | "center" | "right"; maxWidth?: number } = {}) {
  const { ctx } = k;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(o.rotate ?? -0.025);
  text(k, value, 0, 0, { family: "hand", size: o.size ?? 38, weight: 500, color: o.color ?? k.p.accentText, align: o.align ?? "left", maxWidth: o.maxWidth ?? k.W - MARGIN * 2 });
  ctx.restore();
}

const CONTENT_W = 1080 - MARGIN * 2;

/* ------------------------------------------------------------------------------------------------
 * 01 Cover
 * ---------------------------------------------------------------------------------------------- */

function drawCover(s: Scene) {
  const { k, who, input } = s;
  const { p, ctx } = k;
  runningHead(s, 236);

  risoSun(k, 600, 830, 310, p.accents[0], clamp(enter(k, 0.1, 1.1)));
  drawMascot(ctx, "mote", { x: 600, y: 960, size: 250, pose: "happy", t: k.t, seed: k.seed, palette: p, enterAt: 0.9 });

  rise(k, 0.25, () => {
    label(k, "A self-reported forecast for", MARGIN, 340, { color: p.accentText, size: 26 });
    text(k, who, MARGIN, 456, { family: "display", size: 118, maxWidth: CONTENT_W, minScale: 0.45 });
  });

  pop(
    k,
    1.25,
    212,
    700,
    () => {
      sheet(k, -118, -62, 236, 124, { fill: p.accents[3], radius: 30, stroke: k.deep, shadow: 8 });
      text(k, String(input.year), 0, 6, { family: "sticker", size: 84, color: p.onAccent, align: "center", baseline: "middle" });
    },
    -0.14,
  );

  rise(k, 0.5, () => risoLine(k, "Your year", MARGIN, 1300, { family: "display", size: 196, maxWidth: CONTENT_W }, p.accents[1]));
  rise(k, 0.64, () => risoLine(k, "with AI", MARGIN, 1480, { family: "display", size: 196, maxWidth: CONTENT_W }, p.accents[1]));
  rise(k, 0.9, () => {
    paragraph(k, "A few honest answers in, one forecast out. Here is the weather report on you and your machines.", MARGIN, 1580, {
      size: 42,
      color: p.inkSoft,
      maxWidth: 860,
      maxLines: 2,
    });
  });
  rise(k, 1.3, () => handNote(k, "built from your answers. nothing was tracked.", MARGIN, 1732, { size: 38 }));
  footer(k, k.H - 96);
}

/* ------------------------------------------------------------------------------------------------
 * 02 Prevailing model
 * ---------------------------------------------------------------------------------------------- */

function drawMain(s: Scene) {
  const { k, facts } = s;
  const { p, ctx } = k;
  runningHead(s, 236);
  rise(k, 0.15, () => {
    label(k, "Prevailing model", MARGIN, 340, { color: p.accentText, size: 26 });
    text(k, "The wind blew mostly from", MARGIN, 438, { family: "display", size: 74, maxWidth: CONTENT_W });
  });

  const cx = 540;
  const cy = 850;
  const R = 300;
  const ring = enter(k, 0.3, 1);
  if (ring > 0.001) {
    ctx.save();
    ctx.globalAlpha *= ring;
    ctx.strokeStyle = alpha(p.ink, 0.3);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.stroke();
    // Compass ticks drift very slowly, like a card in a breeze.
    const drift = k.t * 0.04;
    for (let i = 0; i < 48; i += 1) {
      const a = (i / 48) * TAU + drift;
      const long = i % 4 === 0;
      ctx.strokeStyle = alpha(p.ink, long ? 0.6 : 0.3);
      ctx.lineWidth = long ? 4 : 2.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (R - (long ? 30 : 16)), cy + Math.sin(a) * (R - (long ? 30 : 16)));
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
    }
    ["N", "E", "S", "W"].forEach((letter, i) => {
      const a = -Math.PI / 2 + (i * TAU) / 4;
      text(k, letter, cx + Math.cos(a) * (R + 44), cy + Math.sin(a) * (R + 44) + 2, { family: "mono", size: 26, weight: 700, color: p.inkSoft, align: "center", baseline: "middle" });
    });
    // Wind vane: settles on north-east with a gentle wobble.
    const vane = -Math.PI / 4 + Math.sin(k.t * 0.9) * 0.08 + (1 - ring) * 2.4;
    ctx.translate(cx, cy);
    ctx.rotate(vane);
    ctx.fillStyle = p.accents[1];
    ctx.strokeStyle = k.deep;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(R + 8, 0);
    ctx.lineTo(R - 62, -30);
    ctx.lineTo(R - 46, 0);
    ctx.lineTo(R - 62, 30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  pop(k, 0.55, cx, cy, () => monogram(k, 0, 0, 196, facts.main.mono, p.accents[0], { ring: true }));

  rise(k, 0.95, () => {
    risoLine(k, facts.main.name, cx, 1350, { family: "display", size: 150, align: "center", maxWidth: CONTENT_W, minScale: 0.4 }, p.accents[1]);
  });
  rise(k, 1.15, () => {
    pill(k, facts.main.kindLabel, cx, 1432, { align: "center", size: 24, color: p.ink, fill: alpha(p.accents[3], p.dark ? 0.22 : 0.55) });
  });
  rise(k, 1.35, () => {
    paragraph(k, facts.mainLine, cx, 1548, { size: 44, color: p.ink, align: "center", maxWidth: 860, maxLines: 3, lineHeight: 1.3 });
  });
  footer(k, k.H - 96);
}

/* ------------------------------------------------------------------------------------------------
 * 03 Roster
 * ---------------------------------------------------------------------------------------------- */

type PillBox = { tool: ToolView; x: number; y: number; w: number };

function layoutRoster(k: Kit, tools: ToolView[], h: number, maxWidth: number): { boxes: PillBox[]; height: number } {
  const gap = Math.max(12, h * 0.2);
  const boxes: PillBox[] = [];
  let x = 0;
  let y = 0;
  for (const tool of tools) {
    const nameWidth = Math.min(widthOf(k, tool.name, { size: h * 0.4, weight: 600 }), maxWidth - h * 2.1);
    const w = h * 1.02 + nameWidth + h * 0.9;
    if (x > 0 && x + w > maxWidth) {
      x = 0;
      y += h + gap;
    }
    boxes.push({ tool, x, y, w });
    x += w + gap;
  }
  return { boxes, height: y + h };
}

function drawRoster(s: Scene) {
  const { k, facts } = s;
  const { p, ctx } = k;
  runningHead(s, 236);
  const count = facts.tools.length;
  rise(k, 0.15, () => {
    label(k, "Tools of the year", MARGIN, 340, { color: p.accentText, size: 26 });
    risoLine(k, "The roster", MARGIN, 474, { family: "display", size: 132, maxWidth: CONTENT_W }, p.accents[1]);
    text(k, `${count} ${count === 1 ? "assistant" : "assistants"} on call this year`, MARGIN, 552, { size: 42, color: p.inkSoft });
  });

  const top = 640;
  const room = 880;
  let h = 150;
  let layout = layoutRoster(k, facts.tools, h, CONTENT_W);
  for (const candidate of [130, 112, 96, 84, 72, 62, 54, 46]) {
    if (layout.height <= room) break;
    h = candidate;
    layout = layoutRoster(k, facts.tools, h, CONTENT_W);
  }

  layout.boxes.forEach((box, i) => {
    const { tool } = box;
    const cx = MARGIN + box.x + box.w / 2;
    const cy = top + box.y + h / 2;
    pop(k, 0.45 + i * 0.07, cx, cy, () => {
      const left = -box.w / 2;
      sheet(k, left, -h / 2, box.w, h, { radius: h / 2, fill: tool.isMain ? p.accents[0] : k.lift, shadow: Math.max(4, h * 0.08), lineWidth: Math.max(2.5, h * 0.035), stroke: tool.isMain ? k.deep : undefined });
      monogram(k, left + h / 2, 0, h * 0.37, tool.mono, tool.isMain ? p.accents[3] : p.accents[1 + (i % 3)]);
      const color = tool.isMain ? p.onAccent : p.ink;
      text(k, tool.name, left + h * 1.0, h * 0.03, { size: h * 0.4, weight: 600, color, baseline: "middle", maxWidth: box.w - h * 1.9 });
      text(k, String(tool.rank).padStart(2, "0"), box.w / 2 - h * 0.3, h * 0.03, { family: "mono", size: h * 0.21, weight: 600, color: alpha(color, 0.62), align: "right", baseline: "middle" });
    });
  });

  const after = top + layout.height;
  const lineStart = 0.7 + Math.min(1.2, count * 0.07);
  rise(k, lineStart, () => {
    const block = paragraph(k, facts.rosterLine, MARGIN, after + 110, { size: 44, maxWidth: 860, maxLines: 2 });
    handNote(k, count > 1 ? "your pick first, then in the order you named them." : "sometimes one is plenty.", MARGIN, after + 124 + block.height, { size: 34 });
  });
  if (after < 1270) {
    drawMascot(ctx, "sprout", { x: 860, y: 1740, size: 200, pose: "happy", t: k.t, seed: k.seed, palette: p, enterAt: lineStart + 0.3 });
  }
  footer(k, k.H - 96);
}

/* ------------------------------------------------------------------------------------------------
 * 04 Use cases
 * ---------------------------------------------------------------------------------------------- */

function drawUses(s: Scene) {
  const { k, facts } = s;
  const { p, ctx } = k;
  runningHead(s, 236);
  rise(k, 0.15, () => {
    label(k, "Precipitation by purpose", MARGIN, 340, { color: p.accentText, size: 26 });
    risoLine(k, "What it was for", MARGIN, 474, { family: "display", size: 124, maxWidth: CONTENT_W }, p.accents[1]);
  });

  const top = 590;
  const n = Math.max(1, facts.uses.length);
  const rowH = Math.min(172, 900 / n);
  facts.uses.forEach((use, i) => {
    const y = top + i * rowH;
    const start = 0.45 + i * 0.09;
    const nameSize = Math.min(46, rowH * 0.36);
    rise(k, start, () => {
      text(k, use.label, MARGIN, y + nameSize, { size: nameSize, weight: 600, color: p.ink, maxWidth: CONTENT_W - 260 });
      label(k, use.tier, k.W - MARGIN, y + nameSize - 2, { size: Math.min(21, rowH * 0.2), align: "right", color: i === 0 ? p.accentText : p.inkSoft });
    }, 20);
    const barY = y + nameSize + rowH * 0.13;
    const barH = Math.max(14, Math.min(40, rowH * 0.27));
    const grow = enter(k, start + 0.1, 1);
    ctx.fillStyle = alpha(p.ink, 0.09);
    rr(ctx, MARGIN, barY, CONTENT_W, barH, barH / 2);
    ctx.fill();
    const w = Math.max(barH, CONTENT_W * use.weight * grow);
    if (grow > 0.001) {
      ctx.fillStyle = i === 0 ? p.accents[0] : p.accents[1 + ((i - 1) % 3)];
      rr(ctx, MARGIN, barY, w, barH, barH / 2);
      ctx.fill();
      ctx.strokeStyle = k.deep;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  });

  const after = top + n * rowH;
  const lineStart = 0.8 + n * 0.09;
  rise(k, lineStart, () => {
    const block = paragraph(k, facts.useLine, MARGIN, after + 96, { size: 44, maxWidth: after < 1250 ? 620 : 880, maxLines: 4 });
    handNote(k, "ranked by you, not metered.", MARGIN, after + 110 + block.height, { size: 34 });
  });
  if (after < 1250) {
    drawMascot(ctx, "ember", { x: 880, y: 1740, size: 190, pose: "happy", t: k.t, seed: k.seed, palette: p, enterAt: lineStart + 0.3, glow: false });
  }
  footer(k, k.H - 96);
}

/* ------------------------------------------------------------------------------------------------
 * 05 Rhythm
 * ---------------------------------------------------------------------------------------------- */

const DAY_PARTS: { id: Exclude<WhenId, "all">; label: string; icon: IconKind }[] = [
  { id: "morning", label: "Morning", icon: "sun" },
  { id: "afternoon", label: "Afternoon", icon: "cloud" },
  { id: "evening", label: "Evening", icon: "dusk" },
  { id: "night", label: "Late night", icon: "moon" },
];
const FREQ_LEVEL: Record<FrequencyId, number> = { rarely: 2, weekly: 2, daily: 3, many: 4, always: 4 };
const FREQ_DAYS: Record<FrequencyId, number> = { rarely: 2, weekly: 3, daily: 5, many: 6, always: 7 };
const FREQ_FALLOFF: Record<FrequencyId, number> = { rarely: 2, weekly: 2, daily: 1.5, many: 1, always: 0.5 };

/** Illustrative week grid (4 day-parts × 7 days) built only from the two rhythm answers. */
export function rhythmGrid(frequency: FrequencyId, when: WhenId, seed: number): number[][] {
  const order = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => hash2(seed, a + 11) - hash2(seed, b + 11));
  const active = new Set(order.slice(0, FREQ_DAYS[frequency]));
  const peak = DAY_PARTS.findIndex((part) => part.id === when);
  return DAY_PARTS.map((_, row) =>
    [0, 1, 2, 3, 4, 5, 6].map((day) => {
      if (!active.has(day)) return 0;
      const dist = peak < 0 ? 0 : Math.abs(row - peak);
      const jitter = hash2(seed + row * 7 + day, 97);
      if (dist === 0) return Math.max(1, FREQ_LEVEL[frequency] - (peak < 0 && jitter < 0.3 ? 1 : 0));
      const level = Math.round(FREQ_LEVEL[frequency] - dist * FREQ_FALLOFF[frequency] - (jitter < 0.35 ? 1 : 0));
      return Math.max(0, Math.min(4, level));
    }),
  );
}

function drawRhythm(s: Scene) {
  const { k, facts } = s;
  const { p, ctx } = k;
  runningHead(s, 236);
  rise(k, 0.15, () => {
    label(k, "Rhythm · a typical week", MARGIN, 340, { color: p.accentText, size: 26 });
    risoLine(k, facts.rhythmHead, MARGIN, 470, { family: "display", size: 120, maxWidth: CONTENT_W }, p.accents[1]);
    text(k, facts.rhythmSub, MARGIN, 548, { size: 42, color: p.inkSoft, maxWidth: CONTENT_W });
  });

  const panelY = 630;
  const panelH = 610;
  rise(k, 0.35, () => sheet(k, MARGIN, panelY, CONTENT_W, panelH, { radius: 30 }));
  if (enter(k, 0.35) > 0.5) tape(k, k.W / 2, panelY + 2, 190, -0.03, p.accents[3]);

  const grid = rhythmGrid(facts.frequency, facts.when, facts.seed);
  const cell = 78;
  const gapX = 10;
  const gapY = 24;
  const gridW = 7 * cell + 6 * gapX;
  const gx = k.W - MARGIN - 34 - gridW;
  const gy = panelY + 108;
  const settled = enter(k, 0.5);
  if (settled > 0.001) {
    ctx.save();
    ctx.globalAlpha *= settled;
    ["M", "T", "W", "T", "F", "S", "S"].forEach((day, d) => {
      text(k, day, gx + d * (cell + gapX) + cell / 2, gy - 30, { family: "mono", size: 22, weight: 600, color: p.inkSoft, align: "center" });
    });
    DAY_PARTS.forEach((part, row) => {
      const cy = gy + row * (cell + gapY) + cell / 2;
      const peak = facts.when === part.id || facts.when === "all";
      icon(k, part.icon, MARGIN + 62, cy, 46, peak ? p.accentText : p.inkSoft);
      text(k, part.label, MARGIN + 100, cy + 2, { size: 30, weight: peak ? 700 : 500, color: peak ? p.ink : p.inkSoft, baseline: "middle", maxWidth: gx - MARGIN - 116 });
    });
    ctx.restore();
  }
  grid.forEach((levels, row) => {
    levels.forEach((level, d) => {
      const x = gx + d * (cell + gapX);
      const y = gy + row * (cell + gapY);
      pop(k, 0.6 + d * 0.05 + row * 0.09, x + cell / 2, y + cell / 2, () => {
        ctx.fillStyle = p.heat[level];
        rr(ctx, -cell / 2, -cell / 2, cell, cell, 16);
        ctx.fill();
        ctx.strokeStyle = alpha(p.ink, level === 0 ? 0.14 : 0.3);
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    });
  });
  rise(k, 1.3, () => {
    const ly = panelY + panelH - 52;
    handNote(k, "sketched from your answers, not from logs.", MARGIN + 36, ly + 10, { size: 30, rotate: -0.012, color: p.inkSoft, maxWidth: 520 });
    const sw = 30;
    const lx = k.W - MARGIN - 34 - 5 * (sw + 6) + 6;
    label(k, "quiet", lx - 14, ly + 8, { size: 17, align: "right" });
    p.heat.forEach((color, i) => {
      ctx.fillStyle = color;
      rr(ctx, lx + i * (sw + 6), ly - 16, sw, sw, 7);
      ctx.fill();
      ctx.strokeStyle = alpha(p.ink, 0.25);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  });

  const statY = 1296;
  const statW = (CONTENT_W - 28) / 2;
  const stats = [
    { label: "Peak hours", value: facts.whenLabel, fill: mix(k.lift, p.accents[3], p.dark ? 0.2 : 0.45) },
    { label: "Check-ins", value: facts.frequencyLabel, fill: mix(k.lift, p.accents[0], p.dark ? 0.22 : 0.28) },
  ];
  stats.forEach((stat, i) => {
    const x = MARGIN + i * (statW + 28);
    rise(k, 1.2 + i * 0.12, () => {
      sheet(k, x, statY, statW, 164, { radius: 24, fill: stat.fill });
      label(k, stat.label, x + 30, statY + 54, { size: 21, color: p.inkSoft });
      text(k, stat.value, x + 30, statY + 122, { family: "display", size: 52, maxWidth: statW - 60, minScale: 0.5 });
    });
  });

  rise(k, 1.5, () => {
    paragraph(k, facts.rhythmLine, MARGIN, 1570, { size: 42, maxWidth: 890, maxLines: 3, lineHeight: 1.3 });
  });
  footer(k, k.H - 96);
}

/* ------------------------------------------------------------------------------------------------
 * 06 Working conditions
 * ---------------------------------------------------------------------------------------------- */

function drawStyle(s: Scene) {
  const { k, facts } = s;
  const { p, ctx } = k;
  runningHead(s, 236);
  rise(k, 0.15, () => {
    label(k, "Working conditions", MARGIN, 340, { color: p.accentText, size: 26 });
    risoLine(k, "How you worked", MARGIN, 470, { family: "display", size: 120, maxWidth: CONTENT_W }, p.accents[1]);
  });

  let rowsTop = 600;
  if (facts.codes && facts.aiShare !== null) {
    const share = facts.aiShare;
    const count = enter(k, 0.4, 1.3);
    const numeral: TextStyle = { family: "display", size: 236, color: p.accentText };
    const finalWidth = widthOf(k, `${share}%`, numeral);
    rise(k, 0.35, () => {
      text(k, `${Math.round(share * count)}%`, MARGIN - 6, 762, numeral);
      const tx = MARGIN + finalWidth + 34;
      label(k, "AI-assisted code", tx, 650, { size: 24, color: p.ink, maxWidth: k.W - MARGIN - tx });
      label(k, "this year", tx, 692, { size: 24, color: p.inkSoft });
      label(k, "(your own estimate)", tx, 734, { size: 19, color: p.inkSoft, maxWidth: k.W - MARGIN - tx });
    });
    const barY = 806;
    const barH = 44;
    rise(k, 0.5, () => {
      ctx.fillStyle = alpha(p.ink, 0.09);
      rr(ctx, MARGIN, barY, CONTENT_W, barH, barH / 2);
      ctx.fill();
      const w = Math.max(barH, (CONTENT_W * share * count) / 100);
      if (share > 0) {
        ctx.fillStyle = p.accents[0];
        rr(ctx, MARGIN, barY, w, barH, barH / 2);
        ctx.fill();
      }
      ctx.strokeStyle = k.deep;
      ctx.lineWidth = 3;
      rr(ctx, MARGIN, barY, CONTENT_W, barH, barH / 2);
      ctx.stroke();
      for (let i = 1; i < 10; i += 1) {
        const x = MARGIN + (CONTENT_W * i) / 10;
        ctx.fillStyle = alpha(k.deep, i === 5 ? 0.5 : 0.25);
        ctx.fillRect(x - 1.5, barY + (i === 5 ? 6 : 12), 3, barH - (i === 5 ? 12 : 24));
      }
    });
    rise(k, 0.75, () => text(k, facts.shareLine, MARGIN, 916, { size: 40, color: p.ink, maxWidth: CONTENT_W, minScale: 0.6 }));
    rowsTop = 980;
  } else if (!facts.codes) {
    rise(k, 0.35, () => {
      text(k, "Not a line of code.", MARGIN, 650, { family: "display", size: 88, color: p.accentText, maxWidth: CONTENT_W });
      paragraph(k, "Your AI year happened in words, plans and questions. Equally valid weather.", MARGIN, 728, { size: 40, maxWidth: 860, maxLines: 2 });
    });
    rowsTop = 850;
  }

  const rows = facts.styleRows;
  const bottom = 1750;
  if (rows.length === 0) {
    rise(k, 0.9, () => handNote(k, "the rest you kept to yourself. fair enough.", MARGIN, rowsTop + 110, { size: 44 }));
    drawMascot(ctx, "mote", { x: 540, y: 1560, size: 260, pose: "sleepy", t: k.t, seed: k.seed, palette: p, enterAt: 1.1 });
  } else {
    const rowH = Math.min(214, (bottom - rowsTop) / rows.length);
    rows.forEach((row, i) => {
      const y = rowsTop + i * rowH;
      rise(k, 0.85 + i * 0.14, () => {
        dashedLine(k, MARGIN, y, k.W - MARGIN, y);
        label(k, row.label, MARGIN, y + rowH * 0.27, { size: 22, color: p.accentText });
        text(k, row.value, MARGIN, y + rowH * 0.62, { family: "display", size: Math.min(66, rowH * 0.34), maxWidth: CONTENT_W, minScale: 0.5 });
        text(k, row.quip, MARGIN, y + rowH * 0.86, { size: Math.min(34, rowH * 0.185), color: p.inkSoft, maxWidth: CONTENT_W, minScale: 0.6 });
      });
    });
  }
  footer(k, k.H - 96);
}

/* ------------------------------------------------------------------------------------------------
 * 07 Persona
 * ---------------------------------------------------------------------------------------------- */

function traitRow(k: Kit, traits: string[], cx: number, y: number, fill: string) {
  const gap = 16;
  let size = 24;
  const measure = (sz: number) => traits.reduce((sum, trait) => sum + widthOf(k, trait.toUpperCase(), { family: "mono", size: sz, weight: 600, track: 0.07 }) + sz * 1.8, 0) + gap * (traits.length - 1);
  for (const candidate of [24, 21, 18, 16, 14]) {
    size = candidate;
    if (measure(candidate) <= CONTENT_W) break;
  }
  let x = cx - measure(size) / 2;
  for (const trait of traits) x += pill(k, trait, x, y, { size, fill, color: k.p.ink }) + gap;
}

function drawPersona(s: Scene) {
  const { k, facts } = s;
  const { p, ctx } = k;
  const persona = facts.persona;
  runningHead(s, 236);
  rise(k, 0.15, () => {
    label(k, "Forecast persona", MARGIN, 340, { color: p.accentText, size: 26 });
    handNote(k, "the skies have spoken. you are…", MARGIN, 412, { size: 44, color: p.inkSoft, rotate: -0.015 });
  });

  risoSun(k, 540, 800, 290, p.accents[0], clamp(enter(k, 0.25, 1.1)));
  drawMascot(ctx, persona.mascot, { x: 540, y: 990, size: 300, pose: persona.pose, t: k.t, seed: k.seed, palette: p, enterAt: 0.7, glow: false });

  if (facts.word) {
    pop(
      k,
      1.9,
      846,
      560,
      () => {
        sheet(k, -150, -66, 300, 132, { fill: p.accents[3], radius: 28, stroke: k.deep, shadow: 8 });
        label(k, "In a word", 0, -22, { size: 18, color: p.onAccent, align: "center" });
        text(k, facts.word, 0, 30, { family: "sticker", size: 46, color: p.onAccent, align: "center", maxWidth: 264, minScale: 0.35 });
      },
      0.13,
    );
  }

  const rest = persona.name.replace(/^The\s+/, "");
  let nameBottom = 1300;
  rise(k, 1.05, () => {
    text(k, "The", 540, 1186, { family: "display", size: 62, color: p.inkSoft, align: "center" });
    const block = risoParagraph(k, rest, 540, 1300, { family: "display", size: 118, align: "center", maxWidth: CONTENT_W, maxLines: 2, lineHeight: 1.04, minScale: 0.6 }, p.accents[1]);
    nameBottom = 1300 + (block.lines - 1) * block.size * 1.04;
  });
  rise(k, 1.3, () => {
    paragraph(k, persona.line, 540, nameBottom + 92, { size: 42, align: "center", maxWidth: 880, maxLines: 3, lineHeight: 1.3 });
  });
  rise(k, 1.6, () => traitRow(k, persona.traits, 540, 1736, alpha(p.accents[3], p.dark ? 0.2 : 0.5)));
  footer(k, k.H - 96);
}

/* ------------------------------------------------------------------------------------------------
 * 08 Summary (9:16, 4:5 and 1:1)
 * ---------------------------------------------------------------------------------------------- */

function drawSummary(s: Scene) {
  const { k, facts, who, input } = s;
  const { p, ctx } = k;
  const tall = k.H > 1700;
  const mid = !tall && k.H > 1200;
  const headY = tall ? 236 : 104;
  runningHead(s, headY);

  const labelY = headY + (tall ? 104 : 80);
  const nameSize = tall ? 100 : mid ? 84 : 72;
  const nameY = labelY + nameSize * 1.05 + 6;
  rise(k, 0.15, () => {
    label(k, `A year with AI · ${input.year}`, MARGIN, labelY, { color: p.accentText, size: tall ? 26 : 22 });
    risoLine(k, who, MARGIN, nameY, { family: "display", size: nameSize, maxWidth: CONTENT_W, minScale: 0.45 }, p.accents[1]);
  });

  const bandY = nameY + (tall ? 56 : 40);
  const bandH = tall ? 252 : mid ? 196 : 164;
  rise(k, 0.4, () => {
    sheet(k, MARGIN, bandY, CONTENT_W, bandH, { fill: p.accents[0], radius: 30, stroke: k.deep });
    const tx = MARGIN + bandH * 0.98;
    const tw = CONTENT_W - bandH * 0.98 - 36;
    label(k, "Forecast persona", tx, bandY + bandH * 0.27, { size: tall ? 22 : 19, color: p.onAccent, maxWidth: tw });
    text(k, facts.persona.name, tx, bandY + bandH * 0.58, { family: "display", size: bandH * 0.3, color: p.onAccent, maxWidth: tw, minScale: 0.45 });
    text(k, `Forecast: ${facts.forecast.toLowerCase()}.`, tx, bandY + bandH * 0.82, { size: bandH * 0.15, weight: 500, color: p.onAccent, maxWidth: tw, minScale: 0.6 });
  });
  drawMascot(ctx, facts.persona.mascot, {
    x: MARGIN + bandH * 0.5,
    y: bandY + bandH * 0.86,
    size: bandH * 0.52,
    pose: facts.persona.pose,
    t: k.t,
    seed: k.seed,
    palette: p,
    enterAt: 0.7,
    glow: false,
  });

  const footY = k.H - (tall ? 96 : 66);
  const rowsTop = bandY + bandH + (tall ? 50 : 34);
  const rowsBottom = footY - (tall ? 76 : 50);
  const rows = facts.summary;
  const avail = rowsBottom - rowsTop;
  const cols = avail / rows.length >= 84 ? 1 : 2;
  const perCol = Math.ceil(rows.length / cols);
  const rowH = Math.min(cols === 1 ? 150 : 132, avail / perCol);
  const colGap = 44;
  const colW = (CONTENT_W - (cols - 1) * colGap) / cols;
  rows.forEach((row, i) => {
    const col = Math.floor(i / perCol);
    const x = MARGIN + col * (colW + colGap);
    const y = rowsTop + (i % perCol) * rowH;
    rise(
      k,
      0.6 + i * 0.07,
      () => {
        label(k, row.label, x, y + rowH * 0.32, { size: Math.min(22, rowH * 0.24), color: p.accentText, maxWidth: colW });
        text(k, row.value, x, y + rowH * 0.77, { family: "display", size: Math.min(52, rowH * 0.42), maxWidth: colW, minScale: 0.5 });
        dashedLine(k, x, y + rowH, x + colW, y + rowH);
      },
      24,
    );
  });
  footer(k, footY);
}

/* ------------------------------------------------------------------------------------------------
 * Entry point
 * ---------------------------------------------------------------------------------------------- */

const DRAW: Record<AiCardId, (s: Scene) => void> = {
  cover: drawCover,
  main: drawMain,
  roster: drawRoster,
  uses: drawUses,
  rhythm: drawRhythm,
  style: drawStyle,
  persona: drawPersona,
  summary: drawSummary,
};

/**
 * Draws one card to fill `size` (device pixels). `t` is seconds since the card appeared; pass
 * `SETTLED` for a finished still. Same answers + palette + size + t always give the same pixels.
 */
export function drawAiCard(ctx: Ctx2D, id: AiCardId, input: AiCardInput, size: CardSize, t: number): void {
  const facts = deriveFacts(input.answers);
  const k = createKit(ctx, input.palette, input.fonts, size.w, size.h, Math.max(0, t), facts.seed);
  const index = Math.max(0, AI_CARDS.findIndex((card) => card.id === id));
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.shadowColor = "rgba(0,0,0,0)";
  ctx.setLineDash([]);
  ctx.scale(k.scale, k.scale);
  paper(k);
  DRAW[id]({ k, facts, input, who: whoOf(input), index });
  ctx.restore();
}
