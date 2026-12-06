import type { Palette } from "@/engine/palettes";
import type { Ctx2D } from "@/engine/types";
import type { CanvasFonts } from "@/lib/fonts";
import { MONTH_SHORT, compactNumber, formatDay, weeksFromDays } from "@/lib/wrap/stats";
import type { ContributionDay } from "@/lib/wrap/types";
import { monthColumns, monthTotals, summarize } from "./merge";

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

export type CardSource = {
  name: string;
  handle: string;
  color: string;
  days: ContributionDay[];
  total: number;
};

export type CardInput = {
  login: string;
  year: number;
  palette: Palette;
  fonts: CanvasFonts;
  merged: ContributionDay[];
  /** GitHub first, then each loaded platform. */
  sources: CardSource[];
};

const MARGIN = 72;

function roundedRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function label(ctx: Ctx2D, fonts: CanvasFonts, text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left") {
  ctx.font = `500 ${size}px ${fonts.mono}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(text.toUpperCase(), x, y);
}

/** Shrinks the font until `text` fits `maxWidth`, then draws it. */
function fitText(ctx: Ctx2D, text: string, x: number, y: number, maxWidth: number, size: number, font: (size: number) => string) {
  let current = size;
  ctx.font = font(current);
  while (current > 14 && ctx.measureText(text).width > maxWidth) {
    current -= 2;
    ctx.font = font(current);
  }
  ctx.fillText(text, x, y);
}

/** Draws the merged "everything" card at 1080×1350. Pure and deterministic for a given input. */
export function drawPlatformsCard(ctx: Ctx2D, input: CardInput) {
  const { palette, fonts, merged, sources, year, login } = input;
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const inner = W - MARGIN * 2;
  const stats = summarize(merged);

  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  // Printed frame.
  ctx.strokeStyle = palette.ink;
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 2;
  roundedRect(ctx, 30, 30, W - 60, H - 60, 26);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Header.
  label(ctx, fonts, `Other skies / ${year}`, MARGIN, 112, 22, palette.accentText);
  label(ctx, fonts, `${sources.length} ${sources.length === 1 ? "source" : "sources"}`, W - MARGIN, 112, 22, palette.inkSoft, "right");
  ctx.fillStyle = palette.ink;
  ctx.textAlign = "left";
  fitText(ctx, `@${login}`, MARGIN, 196, inner, 68, (size) => `400 ${size}px ${fonts.display}`);

  // Headline number.
  ctx.fillStyle = palette.ink;
  const totalText = stats.total.toLocaleString("en-US");
  fitText(ctx, totalText, MARGIN - 4, 356, inner, 168, (size) => `400 ${size}px ${fonts.display}`);
  ctx.font = `400 30px ${fonts.body}`;
  ctx.fillStyle = palette.inkSoft;
  ctx.fillText("contributions and submissions, everywhere, on one sky.", MARGIN, 432);

  // Merged heatmap.
  const weeks = weeksFromDays(merged);
  const columns = Math.max(53, weeks.length);
  const pitch = inner / columns;
  const cell = pitch - 4;
  const mapTop = 516;
  const months = monthColumns(weeks);
  weeks.forEach((week, column) => {
    const month = months[column];
    if (month !== null) label(ctx, fonts, MONTH_SHORT[month], MARGIN + column * pitch, mapTop - 16, 17, palette.inkSoft);
    week.forEach((day, row) => {
      if (!day) return;
      ctx.fillStyle = palette.heat[Math.max(0, Math.min(4, day.level))];
      roundedRect(ctx, MARGIN + column * pitch, mapTop + row * pitch, cell, cell, 3.5);
      ctx.fill();
    });
  });
  const mapBottom = mapTop + pitch * 7;

  // Legend.
  label(ctx, fonts, "Less", MARGIN, mapBottom + 34, 17, palette.inkSoft);
  palette.heat.forEach((color, index) => {
    ctx.fillStyle = color;
    roundedRect(ctx, MARGIN + 66 + index * 24, mapBottom + 19, 18, 18, 4);
    ctx.fill();
  });
  label(ctx, fonts, "More", MARGIN + 66 + 5 * 24 + 6, mapBottom + 34, 17, palette.inkSoft);

  // Stat row.
  const statTop = mapBottom + 86;
  const cells: [string, string][] = [
    ["Active days", String(stats.activeDays)],
    ["Longest streak", `${stats.longestStreak}d`],
    ["Best day", stats.best ? compactNumber(stats.best.count) : "0"],
    ["On", stats.best ? formatDay(stats.best.date) : "n/a"],
  ];
  const statWidth = inner / cells.length;
  cells.forEach(([name, value], index) => {
    const x = MARGIN + index * statWidth;
    label(ctx, fonts, name, x, statTop, 17, palette.inkSoft);
    ctx.fillStyle = palette.ink;
    ctx.textAlign = "left";
    fitText(ctx, value, x, statTop + 62, statWidth - 16, 54, (size) => `400 ${size}px ${fonts.display}`);
  });

  // Breakdown bar.
  const barTop = statTop + 108;
  const barHeight = 26;
  const sum = sources.reduce((acc, source) => acc + source.total, 0);
  ctx.fillStyle = palette.bgShade;
  roundedRect(ctx, MARGIN, barTop, inner, barHeight, barHeight / 2);
  ctx.fill();
  if (sum > 0) {
    ctx.save();
    roundedRect(ctx, MARGIN, barTop, inner, barHeight, barHeight / 2);
    ctx.clip();
    let x = MARGIN;
    for (const source of sources) {
      if (source.total <= 0) continue;
      const width = (source.total / sum) * inner;
      ctx.fillStyle = source.color;
      ctx.fillRect(x, barTop, Math.max(0, width - 3), barHeight);
      x += width;
    }
    ctx.restore();
  }

  // Per-source rows: swatch, name, handle, a 12-month spark, total.
  const listTop = barTop + barHeight + 44;
  const footerTop = H - 96;
  const rowHeight = Math.min(84, (footerTop - listTop) / Math.max(1, sources.length));
  const sparkWidth = 264;
  const sparkX = W - MARGIN - 150 - sparkWidth;
  sources.forEach((source, index) => {
    const mid = listTop + index * rowHeight + rowHeight / 2;
    if (index > 0) {
      ctx.strokeStyle = palette.ink;
      ctx.globalAlpha = 0.12;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(MARGIN, mid - rowHeight / 2);
      ctx.lineTo(W - MARGIN, mid - rowHeight / 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = source.color;
    roundedRect(ctx, MARGIN, mid - 11, 22, 22, 6);
    ctx.fill();

    ctx.fillStyle = palette.ink;
    ctx.textAlign = "left";
    ctx.font = `600 28px ${fonts.body}`;
    ctx.fillText(source.name, MARGIN + 38, mid + 10);
    const nameWidth = ctx.measureText(source.name).width;
    ctx.fillStyle = palette.inkSoft;
    const handleX = MARGIN + 38 + nameWidth + 14;
    fitText(ctx, `@${source.handle}`, handleX, mid + 9, Math.max(40, sparkX - handleX - 20), 20, (size) => `500 ${size}px ${fonts.mono}`);

    const months = monthTotals(source.days);
    const peak = Math.max(1, ...months);
    const slot = sparkWidth / 12;
    const sparkHeight = Math.min(38, rowHeight - 24);
    months.forEach((value, month) => {
      const height = value > 0 ? Math.max(4, (value / peak) * sparkHeight) : 3;
      ctx.fillStyle = value > 0 ? source.color : palette.bgShade;
      roundedRect(ctx, sparkX + month * slot, mid + sparkHeight / 2 - height, slot - 6, height, 2.5);
      ctx.fill();
    });

    ctx.fillStyle = palette.ink;
    ctx.textAlign = "right";
    ctx.font = `400 34px ${fonts.display}`;
    ctx.fillText(compactNumber(source.total), W - MARGIN, mid + 12);
  });

  // Footer.
  ctx.strokeStyle = palette.ink;
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGIN, footerTop);
  ctx.lineTo(W - MARGIN, footerTop);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = palette.ink;
  ctx.textAlign = "left";
  ctx.font = `400 28px ${fonts.display}`;
  ctx.fillText("WRAP.", MARGIN, footerTop + 44);
  const brandWidth = ctx.measureText("WRAP.").width;
  label(ctx, fonts, "— The Commit Almanac", MARGIN + brandWidth + 14, footerTop + 42, 17, palette.inkSoft);
  label(ctx, fonts, "Days in UTC", W - MARGIN, footerTop + 42, 17, palette.inkSoft, "right");
  ctx.restore();
}
