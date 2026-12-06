/**
 * STATIONS — "Weather Stations". Languages are the prevailing winds (stacked bar + legend),
 * repos are specimens: the top three touched this year sit in glass jars with a fire inside, each
 * with a mono museum tag. The brightest station (most-starred repo) is called out.
 * Star numbers only with show.stars, languages only with show.languages, the repo count only
 * with show.repoCount (off by default).
 */
import { drawEmbers, drawFire } from "@/engine/art/fire";
import { drawMascot, mascotBounds } from "@/engine/art/mascots";
import type { LanguageShare, PublicRepo } from "@/lib/wrap/types";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  breath,
  cardLayout,
  clamp,
  compass,
  drawText,
  easeOutBack,
  element,
  fitBlock,
  footer,
  formatInt,
  glassPane,
  halftone,
  inset,
  languageBar,
  languageLegend,
  measureText,
  mix,
  monoLabel,
  paperBackground,
  paperSheet,
  pick,
  pill,
  riso,
  roundRectPath,
  splitH,
  splitV,
  topLanguages,
  withRise,
  type TextStyle,
} from "../core";

const T = { header: 0.05, kicker: 0.15, title: 0.25, sub: 0.7, jars: 0.5, jarStep: 0.18, fire: 0.9, tags: 1.2, wind: 1.0, stats: 1.5, mascot: 1.7, footer: 0.4 };

type Station = { repo: PublicRepo; brightest: boolean };

type Data = {
  langs: LanguageShare[];
  stations: Station[];
  brightest: PublicRepo | null;
  touched: boolean;
};

function dataOf(rc: RenderContext): Data {
  const { payload } = rc.data;
  const year = rc.year.year;
  const langs = rc.options.show.languages ? topLanguages(payload.languages, 4) : [];
  const byStars = [...payload.repos].sort((a, b) => b.stars - a.stars || b.updatedAt.localeCompare(a.updatedAt));
  const brightest = byStars[0] ?? null;
  // "Touched this year": created by the end of the year and updated during or after it.
  const touchedRepos = byStars.filter((r) => Number(r.updatedAt.slice(0, 4)) >= year && (!r.createdAt || Number(r.createdAt.slice(0, 4)) <= year));
  const touched = touchedRepos.length > 0;
  const pickd = (touched ? touchedRepos : byStars).slice(0, 3);
  return { langs, stations: pickd.map((repo) => ({ repo, brightest: repo === brightest && repo.stars > 0 })), brightest, touched };
}

function headline(rc: RenderContext, d: Data) {
  if (d.langs.length) return `Prevailing wind: ${d.langs[0].name}.`;
  if (d.brightest) return `Brightest station: ${d.brightest.name}.`;
  return "A quiet archipelago.";
}

function subline(rc: RenderContext, d: Data) {
  const stars = rc.options.show.stars;
  if (d.langs.length && d.brightest) {
    return stars && d.brightest.stars > 0 ? `Brightest station: ${d.brightest.name} (${formatInt(d.brightest.stars)} ${d.brightest.stars === 1 ? "star" : "stars"}).` : `Brightest station: ${d.brightest.name}.`;
  }
  if (d.brightest) return d.touched ? "Readings from the stations you tended this year." : "Readings from the stations on record.";
  if (d.langs.length) return "No public stations yet. The winds are already blowing.";
  return "No public stations yet. Fresh island, clear horizon.";
}

type Lo = { header: Rect; footer: Rect; title: Rect; jars: Rect; wind: Rect | null; stats: Rect; mascot: { x: number; y: number; size: number } | null };

function layout(rc: RenderContext, d: Data): Lo {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const body = L.body;
  const hasWind = d.langs.length > 0;
  const statsH = pick(rc, { tall: 56, square: 46, wide: 52 }) * s;
  let title: Rect;
  let jars: Rect;
  let wind: Rect | null = null;
  let stats: Rect;
  let mascot: Lo["mascot"] = null;
  const mSize = pick(rc, { tall: 130, square: 100, wide: 120 }) * s;
  if (rc.aspect === "tall") {
    const titleH = Math.min(body.h * 0.26, 330 * s);
    const windH = hasWind ? clamp(body.h * 0.2, 180 * s, 260 * s) : 0;
    const parts = hasWind ? [{ px: titleH }, 1, { px: windH }, { px: statsH }] : [{ px: titleH }, 1, { px: statsH }];
    const rows = splitV(body, parts, L.gap);
    title = rows[0];
    jars = rows[1];
    if (hasWind) wind = rows[2];
    stats = rows[rows.length - 1];
  } else if (rc.aspect === "square") {
    const titleH = body.h * 0.25;
    const windH = hasWind ? body.h * 0.2 : 0;
    const parts = hasWind ? [{ px: titleH }, 1, { px: windH }, { px: statsH }] : [{ px: titleH }, 1, { px: statsH }];
    const rows = splitV(body, parts, L.gap * 0.8);
    title = rows[0];
    jars = rows[1];
    if (hasWind) wind = rows[2];
    stats = rows[rows.length - 1];
  } else {
    const [left, right] = splitH(body, [0.44, 0.56], L.gap * 2);
    const windH = hasWind ? left.h * 0.42 : 0;
    const parts = hasWind ? [1, { px: windH }, { px: statsH }] : [1, { px: statsH }];
    const rows = splitV(left, parts, L.gap);
    title = rows[0];
    if (hasWind) wind = rows[1];
    stats = rows[rows.length - 1];
    jars = right;
  }
  if (rc.options.show.mascot) {
    const b = mascotBounds("sprout", mSize);
    // Stands on the shelf line, right of the jars (the tags hang below that line).
    if (d.stations.length) mascot = { x: jars.x + jars.w - b.w * 0.4, y: jars.y + jars.h - jarTagH(rc, jars) - 14 * s, size: mSize };
  }
  return { header: L.header, footer: L.footer, title, jars, wind, stats, mascot };
}

function drawTitle(rc: RenderContext, r: Rect, d: Data) {
  const { s, palette } = rc;
  const ks = pick(rc, { tall: 22, square: 20, wide: 20 });
  withRise(rc, T.kicker, 0, () => monoLabel(rc, "Weather stations · winds & specimens", r.x, r.y + ks * s, { size: ks, color: palette.accentText, weight: 600, maxWidth: r.w }));
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 104, square: 82, wide: 100 }), minSize: 34, lineHeight: 1.0, color: palette.ink };
  const subSt: TextStyle = { family: "body", size: pick(rc, { tall: 34, square: 28, wide: 34 }), minSize: 15, weight: 500, lineHeight: 1.2, color: palette.inkSoft };
  const top = r.y + ks * s * 2;
  const subReserve = subSt.size * s * 2.8;
  const block = fitBlock(rc, headline(rc, d), st, r.w, r.y + r.h - top - subReserve, 3);
  block.lines.forEach((line, i) => withRise(rc, T.title, i * 4, () => drawText(rc, line, r.x, top + block.size * s * 0.86 + i * block.lineHeight, { ...st, size: block.size })));
  const subTop = top + block.height + subSt.size * s * 1.15;
  const sb = fitBlock(rc, subline(rc, d), subSt, r.w, r.y + r.h - subTop + subSt.size * s, 2);
  sb.lines.forEach((line, i) => withRise(rc, T.sub, i, () => drawText(rc, line, r.x, subTop + i * sb.lineHeight, { ...subSt, size: sb.size })));
}

const jarTagH = (rc: RenderContext, r: Rect) => Math.min(r.h * 0.3, 150 * rc.s);

/** One specimen jar with a fire sealed inside and a tag below. */
function drawJar(rc: RenderContext, r: Rect, st: Station, i: number, heat: number) {
  const { ctx, s, palette, t } = rc;
  const start = T.jars + i * T.jarStep;
  const k = easeOutBack(clamp((t - start) / 0.6));
  if (k <= 0) return;
  const tagH = jarTagH(rc, r);
  const jarArea = { x: r.x, y: r.y, w: r.w, h: r.h - tagH - 14 * s };
  const jw = Math.min(jarArea.w * 0.9, jarArea.h * 0.68);
  const jh = Math.min(jarArea.h, jw * 1.5);
  const cx = r.x + r.w / 2;
  const jarTop = jarArea.y + jarArea.h - jh;
  ctx.save();
  ctx.translate(cx, jarArea.y + jarArea.h);
  ctx.scale(k, k);
  ctx.translate(-cx, -(jarArea.y + jarArea.h));
  const lidH = jh * 0.1;
  const neck = { x: cx - jw * 0.36, y: jarTop + lidH, w: jw * 0.72, h: jh * 0.08 };
  const bodyR = { x: cx - jw / 2, y: neck.y + neck.h * 0.6, w: jw, h: jh - lidH - neck.h * 0.6 };
  const shape = roundRectPath(bodyR, jw * 0.2);
  // Interior: dark kiln, fire, embers.
  const ignite = clamp((t - T.fire - i * 0.12) / 1.0);
  ctx.save();
  ctx.clip(shape);
  const g = ctx.createLinearGradient(0, bodyR.y, 0, bodyR.y + bodyR.h);
  g.addColorStop(0, palette.dark ? "#120E18" : mix(palette.ink, "#120C18", 0.5));
  g.addColorStop(1, mix(palette.fire[3], "#1A1020", 0.55 - 0.25 * ignite * heat));
  ctx.fillStyle = g;
  ctx.fillRect(bodyR.x, bodyR.y, bodyR.w, bodyR.h);
  halftone(rc, bodyR, (u, v) => 1 - v * 0.3, { color: alpha(palette.accents[0], 0.16), cell: 7 });
  if (ignite > 0) {
    drawFire(ctx, { x: cx, y: bodyR.y + bodyR.h * 0.96, width: bodyR.w * 0.62, intensity: ignite * (0.25 + 0.7 * heat), t, seed: rc.seed + i * 17, palette, quality: rc.quality });
    drawEmbers(ctx, bodyR, { t, seed: rc.seed + i * 31, density: ignite * (0.4 + heat), palette, quality: rc.quality });
  }
  ctx.restore();
  glassPane(rc, bodyR, { radius: (jw * 0.2) / s, strength: 0.35 });
  // Glass highlights.
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fillRect(bodyR.x + bodyR.w * 0.12, bodyR.y + bodyR.h * 0.08, bodyR.w * 0.07, bodyR.h * 0.7);
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.fillRect(bodyR.x + bodyR.w * 0.24, bodyR.y + bodyR.h * 0.08, bodyR.w * 0.03, bodyR.h * 0.5);
  ctx.restore();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, jw * 0.022);
  ctx.stroke(shape);
  // Neck and lid.
  ctx.fillStyle = palette.dark ? mix(palette.ink, palette.bg, 0.55) : alpha("#FFFFFF", 0.55);
  ctx.fill(roundRectPath(neck, 4 * s));
  ctx.stroke(roundRectPath(neck, 4 * s));
  const lid = { x: cx - jw * 0.42, y: jarTop, w: jw * 0.84, h: lidH };
  riso(rc, [st.brightest ? palette.accents[3] : palette.accents[0], alpha(palette.accents[1], 0.3)], (ink) => {
    ctx.fillStyle = ink;
    ctx.fill(roundRectPath(lid, lidH * 0.3));
  });
  ctx.stroke(roundRectPath(lid, lidH * 0.3));
  ctx.strokeStyle = alpha(palette.ink, 0.5);
  ctx.lineWidth = Math.max(1, 1.5 * s);
  for (let x = lid.x + lid.w * 0.08; x < lid.x + lid.w; x += lid.w * 0.08) {
    ctx.beginPath();
    ctx.moveTo(x, lid.y + lidH * 0.2);
    ctx.lineTo(x, lid.y + lidH * 0.8);
    ctx.stroke();
  }
  ctx.restore();

  // Museum tag under the jar.
  const tp = clamp((t - T.tags - i * 0.1) / 0.5);
  if (tp <= 0) return;
  const tw = Math.min(r.w * 0.98, Math.max(jw * 1.2, 200 * s));
  const tag = { x: cx - tw / 2, y: r.y + r.h - tagH, w: tw, h: tagH };
  ctx.save();
  ctx.globalAlpha *= tp;
  ctx.translate(0, (1 - tp) * 16 * s);
  const rot = (i - 1) * 0.025;
  paperSheet(rc, tag, { rotation: rot, color: palette.dark ? palette.bgShade : "#FFFCF4", seed: rc.seed + i });
  ctx.translate(cx, tag.y + tagH / 2);
  ctx.rotate(rot);
  ctx.translate(-cx, -(tag.y + tagH / 2));
  const pad = Math.min(16 * s, tw * 0.07);
  const ts = Math.min(20, (tagH * 0.16) / s, (tw * 0.075) / s);
  const lx = tag.x + pad;
  const inner = tw - pad * 2;
  monoLabel(rc, `Specimen ${["I", "II", "III"][i]}${st.brightest ? " · brightest" : ""}`, lx, tag.y + pad + ts * s * 0.7, { size: ts * 0.72, color: st.brightest ? palette.accentText : palette.inkSoft, weight: 700, maxWidth: inner });
  drawText(rc, st.repo.name, lx, tag.y + pad + ts * s * 2.3, { family: "mono", size: ts * 1.05, weight: 700, color: palette.ink, maxWidth: inner, minSize: 8 });
  let y = tag.y + pad + ts * s * 3.9;
  if (st.repo.language) {
    const lang = rc.data.payload.languages.find((l) => l.name === st.repo.language);
    ctx.fillStyle = lang?.color ?? palette.accents[2];
    ctx.beginPath();
    ctx.arc(lx + ts * s * 0.35, y - ts * s * 0.32, ts * s * 0.3, 0, Math.PI * 2);
    ctx.fill();
    drawText(rc, st.repo.language, lx + ts * s * 0.95, y, { family: "mono", size: ts * 0.8, weight: 500, color: palette.inkSoft, maxWidth: inner - ts * s });
    y += ts * s * 1.4;
  }
  if (rc.options.show.stars && y < tag.y + tagH - 4 * s) {
    drawText(rc, `★ ${formatInt(st.repo.stars)}`, lx, y, { family: "mono", size: ts * 0.8, weight: 700, color: palette.accentText, maxWidth: inner });
  }
  ctx.restore();
}

/** Empty archipelago: one terrarium jar with Sprout in it. */
function drawEmptyJar(rc: RenderContext, r: Rect) {
  const { ctx, s, palette } = rc;
  const k = easeOutBack(appear(rc, T.jars, 0.7, (p) => p));
  if (k <= 0) return;
  const jw = Math.min(r.w * 0.5, r.h * 0.6);
  const jh = Math.min(r.h * 0.92, jw * 1.4);
  const cx = r.x + r.w / 2;
  const base = r.y + r.h * 0.96;
  const bodyR = { x: cx - jw / 2, y: base - jh * 0.9, w: jw, h: jh * 0.9 };
  ctx.save();
  ctx.translate(cx, base);
  ctx.scale(k, k);
  ctx.translate(-cx, -base);
  const shape = roundRectPath(bodyR, jw * 0.2);
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = mix(palette.bg, palette.accents[2], palette.dark ? 0.2 : 0.12);
  ctx.fillRect(bodyR.x, bodyR.y, bodyR.w, bodyR.h);
  halftone(rc, bodyR, (u, v) => 0.4 + v * 0.6, { color: alpha(palette.accents[2], 0.25), cell: 8 });
  // Soil.
  ctx.fillStyle = mix(palette.inkSoft, palette.bg, 0.3);
  ctx.fillRect(bodyR.x, bodyR.y + bodyR.h * 0.82, bodyR.w, bodyR.h * 0.2);
  ctx.restore();
  glassPane(rc, bodyR, { radius: (jw * 0.2) / s, strength: 0.25, shadow: false });
  if (rc.options.show.mascot) drawMascot(ctx, "sprout", { x: cx, y: bodyR.y + bodyR.h * 0.86, size: Math.min(jw * 0.5, bodyR.h * 0.42), pose: "happy", t: rc.t, seed: rc.seed, palette, enterAt: T.mascot });
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(bodyR.x + bodyR.w * 0.1, bodyR.y + bodyR.h * 0.06, bodyR.w * 0.06, bodyR.h * 0.6);
  ctx.restore();
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.5, jw * 0.02);
  ctx.stroke(shape);
  const lid = { x: cx - jw * 0.42, y: bodyR.y - jh * 0.1, w: jw * 0.84, h: jh * 0.1 };
  ctx.fillStyle = palette.accents[3];
  ctx.fill(roundRectPath(lid, 6 * s));
  ctx.stroke(roundRectPath(lid, 6 * s));
  ctx.restore();
  const tp = appear(rc, T.tags, 0.5);
  if (tp > 0) {
    ctx.save();
    ctx.globalAlpha *= tp;
    pill(rc, cx, base - jh * 0.05, "Station No. 1 · coming soon", { size: Math.max(12, Math.min(18, (jw * 0.05) / s)), align: "center", fill: palette.dark ? palette.bgShade : "#FFFCF4", color: palette.ink });
    ctx.restore();
  }
}

function drawJars(rc: RenderContext, r: Rect, d: Data, m: Lo["mascot"]) {
  if (!d.stations.length) return drawEmptyJar(rc, r);
  const n = d.stations.length;
  const reserve = m ? mascotBounds("sprout", m.size).w * 0.8 : 0;
  const area = inset(r, { right: reserve });
  const cellW = Math.min(area.w / 3, area.h * 0.62);
  const total = cellW * n;
  const x0 = area.x + (area.w - total) / 2;
  const maxStars = Math.max(1, ...d.stations.map((st) => st.repo.stars));
  d.stations.forEach((st, i) => {
    const cell = inset({ x: x0 + i * cellW, y: area.y, w: cellW, h: area.h }, { x: cellW * 0.05 });
    drawJar(rc, cell, st, i, clamp(0.25 + 0.75 * (st.repo.stars / maxStars)));
  });
}

/** Prevailing winds: compass + stacked bar + legend. */
function drawWind(rc: RenderContext, r: Rect, d: Data) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.wind, 1.0);
  if (k <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.6);
  const cr = Math.min(r.h * 0.36, 70 * s);
  const ts = pick(rc, { tall: 18, square: 15, wide: 16 });
  monoLabel(rc, "Prevailing winds · languages", r.x, r.y + ts * s, { size: ts, weight: 700, color: palette.ink, maxWidth: r.w - cr * 2.4 });
  const spin = rc.still ? 0 : breath(rc, 0, 6) * 0.08;
  compass(rc, r.x + r.w - cr, r.y + cr + 2 * s, cr, { rotation: 0.35 + spin, accent: palette.accents[0] });
  const barH = Math.min(r.h * 0.22, 40 * s);
  const bar = { x: r.x, y: r.y + ts * s * 2.1, w: r.w - cr * 2.6, h: barH };
  languageBar(rc, d.langs, bar, { appear: appear(rc, T.wind + 0.1, 1.2) });
  // Wind streaks blowing off the bar's end.
  ctx.strokeStyle = alpha(palette.ink, 0.35);
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.lineCap = "round";
  for (let i = 0; i < 3; i += 1) {
    const y = bar.y + barH * (0.2 + i * 0.3);
    const x = bar.x + bar.w + 10 * s + i * 6 * s;
    const len = (24 + i * 8) * s * k;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.6, y - 6 * s, x + len, y);
    ctx.stroke();
  }
  const legend = { x: r.x, y: bar.y + barH + 10 * s, w: r.w - cr * 2.4, h: r.y + r.h - (bar.y + barH + 10 * s) };
  languageLegend(rc, d.langs, legend, { appear: appear(rc, T.wind + 0.3, 1.0), cols: legend.w > 640 * s ? 3 : 2, size: Math.min(24, pick(rc, { tall: 24, square: 20, wide: 22 })) });
  ctx.restore();
}

function drawStats(rc: RenderContext, r: Rect) {
  const { s, palette } = rc;
  const { payload } = rc.data;
  const items: string[] = [];
  if (rc.options.show.stars && payload.totalStars > 0) items.push(`★ ${formatInt(payload.totalStars)} ${payload.totalStars === 1 ? "star" : "stars"} across the isle`);
  if (rc.options.show.repoCount) items.push(`${formatInt(payload.user.publicRepos)} ${payload.user.publicRepos === 1 ? "station" : "stations"} on the map`);
  if (!items.length) return;
  const size = pick(rc, { tall: 18, square: 15, wide: 16 });
  let x = r.x;
  items.forEach((text, i) => {
    withRise(rc, T.stats, i, () => {
      const w = measureText(rc, text, { family: "mono", size, weight: 600, tracking: 0.06, uppercase: true }) + size * 1.6 * s;
      if (x + w > r.x + r.w + 1) return;
      const p = pill(rc, x, r.y + r.h / 2, text, { size, fill: i === 0 ? palette.accents[3] : palette.dark ? palette.bgShade : "#FFFCF4", color: i === 0 ? palette.onAccent : palette.ink });
      x += p.w + 14 * s;
    });
  });
}

export const stations: CardDef = {
  id: "stations",
  title: "Weather Stations",
  idea: "Languages as prevailing winds and your top repos as glass specimen jars, brightest station first.",
  scope: "year",
  duration: 5.5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Headline" },
    { id: "jars", label: "Specimen jars" },
    { id: "wind", label: "Prevailing winds" },
    { id: "stats", label: "Stars" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const d = dataOf(rc);
    const lo = layout(rc, d);
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { right: "No. 10 · Stations", start: T.header }));
    element(rc, "title", "Headline", lo.title, (r) => drawTitle(rc, r, d));
    element(rc, "jars", "Specimen jars", lo.jars, (r) => drawJars(rc, r, d, lo.mascot));
    if (lo.wind) element(rc, "wind", "Prevailing winds", lo.wind, (r) => drawWind(rc, r, d));
    element(rc, "stats", "Stars", lo.stats, (r) => drawStats(rc, r));
    if (lo.mascot) {
      const m = lo.mascot;
      const b = mascotBounds("sprout", m.size);
      element(rc, "mascot", "Mascot", { x: m.x - b.w / 2, y: m.y - b.h, w: b.w, h: b.h }, () =>
        drawMascot(rc.ctx, "sprout", { x: m.x, y: m.y, size: m.size, pose: "proud", t: rc.t, seed: rc.seed, palette: rc.palette, enterAt: T.mascot }),
      );
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: "Plate X · Stations & winds", start: T.footer }));
  },
};
