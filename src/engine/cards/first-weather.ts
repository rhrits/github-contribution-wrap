/**
 * FIRST WEATHER — origins. A page torn from the island's first weather log: ruled paper, a red
 * margin, the year records began printed huge, a log of the first entries in handwriting, the
 * owner's polaroid taped to the corner and the weather service's rubber stamp slapped on last
 * (the reveal). Copy: "Records began in {joinYear}. First drop: {firstDate}."
 */
import { drawMascot, mascotBounds, type MascotPose } from "@/engine/art/mascots";
import type { CardDef, Rect, RenderContext } from "../types";
import {
  alpha,
  almanacHeader,
  appear,
  avatarBadge,
  cardLayout,
  cascadeText,
  clamp,
  drawText,
  element,
  fitBlock,
  fitText,
  footer,
  formatInt,
  grid,
  handleText,
  inset,
  measureText,
  mix,
  monoLabel,
  paperBackground,
  paperSheet,
  pick,
  riso,
  showAvatar,
  speechBubble,
  splitH,
  splitV,
  stamp,
  weatherIcon,
  withRise,
  type TextStyle,
} from "../core";
import { CLIMATE_ISSUE, longDate } from "./lifetime";

const T = { header: 0.05, page: 0.1, kicker: 0.3, year: 0.45, copy: 1.0, log: 1.2, avatar: 0.8, stamp: 2.0, mascot: 1.5, bubble: 2.2, footer: 0.4 };

type Origins = {
  joinYear: number;
  joinDate: string | null;
  firstDate: string | null;
  waitDays: number | null;
  /** First day that reached storm level (GitHub level 3+). */
  firstStorm: string | null;
  ageYears: number | null;
};

function originsOf(rc: RenderContext): Origins {
  const a = rc.data.allTime;
  const created = rc.data.payload.user.createdAt;
  const oldest = Math.min(...rc.data.years.map((y) => y.year), rc.year.year);
  const joinYear = created ? new Date(created).getUTCFullYear() : (a.firstYear ?? oldest);
  const joinDate = created ? created.slice(0, 10) : null;
  const firstDate = a.firstContribution;
  const waitDays = joinDate && firstDate ? Math.max(0, Math.round((Date.parse(`${firstDate}T00:00:00Z`) - Date.parse(`${joinDate}T00:00:00Z`)) / 86_400_000)) : null;
  let firstStorm: string | null = null;
  for (const y of [...rc.data.years].sort((p, q) => p.year - q.year)) {
    const day = y.days.find((d) => d.level >= 3);
    if (day) {
      firstStorm = day.date;
      break;
    }
  }
  return { joinYear, joinDate, firstDate, waitDays, firstStorm, ageYears: a.accountAgeYears };
}

function ageText(years: number | null) {
  if (years === null) return "—";
  if (years < 1) {
    const months = Math.max(1, Math.round(years * 12));
    return `${months} month${months === 1 ? "" : "s"}`;
  }
  const whole = Math.floor(years);
  const months = Math.floor((years - whole) * 12);
  return months ? `${whole} yr${whole === 1 ? "" : "s"}, ${months} mo` : `${whole} year${whole === 1 ? "" : "s"}`;
}

type Layout = {
  header: Rect;
  footer: Rect;
  page: Rect;
  title: Rect;
  copy: Rect;
  log: Rect;
  avatar: Rect | null;
  stamp: { x: number; y: number; r: number };
  mascot: { x: number; y: number; size: number; bubble: boolean } | null;
};

function layout(rc: RenderContext): Layout {
  const { s } = rc;
  const L = cardLayout(rc, { aside: 0 });
  const page = inset(L.body, { x: pick(rc, { tall: 0, square: 0, wide: 0 }) * s, top: 6 * s });
  const pad = pick(rc, { tall: 56, square: 44, wide: 48 }) * s;
  const inner = inset(page, { left: pad * 1.45, right: pad, top: pad * 0.9, bottom: pad * 0.8 });
  const gap = L.gap;
  let title: Rect;
  let copy: Rect;
  let log: Rect;
  if (rc.aspect === "tall") {
    let top: Rect;
    let bottom: Rect;
    [top, copy, log, bottom] = splitV(inner, [0.36, 0.12, 0.24, 0.28], gap);
    const [titleBox, side] = splitH(top, [0.66, 0.34], gap);
    title = titleBox;
    const stampR = Math.min(bottom.h * 0.42, 130 * s);
    const avatar = showAvatar(rc) ? avatarRect(side, s, 0.06) : null;
    // Mascot + a one-line bubble must fit the bottom band under the log.
    const msize = clamp((bottom.h - 110 * s) / 1.56, 80 * s, 140 * s);
    const mascot = rc.options.show.mascot ? { x: bottom.x + bottom.w - mascotBounds("sprout", msize).w * 0.55, y: bottom.y + bottom.h, size: msize, bubble: true } : null;
    return { header: L.header, footer: L.footer, page, title, copy, log, avatar, stamp: { x: bottom.x + stampR * 1.25, y: bottom.y + bottom.h * 0.55, r: stampR }, mascot };
  }
  const [main, side] = splitH(inner, rc.aspect === "wide" ? [0.64, 0.36] : [0.62, 0.38], gap * 1.4);
  [title, copy, log] = splitV(main, rc.aspect === "wide" ? [0.5, 0.17, 0.33] : [0.42, 0.2, 0.38], gap * 0.8);
  const msize = pick(rc, { tall: 130, square: 100, wide: 112 }) * s;
  const mb = mascotBounds("sprout", msize);
  let stampAt: Layout["stamp"];
  let photo: Rect;
  let bubble = true;
  if (rc.aspect === "wide") {
    // The stamp lands beside the year it certifies; Sprout's corner keeps the bubble.
    const yr = yearMetrics(rc, title, String(originsOf(rc).joinYear));
    const r = Math.min(title.h * 0.36, 120 * s);
    stampAt = { x: Math.min(title.x + yr.width + r * 1.5, title.x + title.w - r), y: yr.base - yr.px * 0.36, r };
    photo = splitV(side, [0.62, 0.38], gap * 0.6)[0];
  } else {
    // Square: photo above; stamp and Sprout share the strip under it (no room for a bubble).
    let rest: Rect;
    [photo, rest] = splitV(side, [0.6, 0.4], gap * 0.6);
    const r = Math.min(rest.h * 0.44, rest.w * 0.27, 110 * s);
    stampAt = { x: rest.x + r * 1.1, y: rest.y + rest.h * 0.52, r };
    bubble = false;
  }
  const avatar = showAvatar(rc) ? avatarRect(photo, s, 0.08) : null;
  if (!avatar && rc.aspect !== "wide") stampAt = { x: side.x + side.w * 0.5, y: side.y + side.h * 0.32, r: Math.min(side.w * 0.36, side.h * 0.26, 150 * s) };
  const mascot = rc.options.show.mascot ? { x: side.x + side.w - mb.w * 0.4, y: side.y + side.h + pad * 0.5, size: msize, bubble } : null;
  return { header: L.header, footer: L.footer, page, title, copy, log, avatar, stamp: stampAt, mascot };
}

/** A polaroid-sized square inside `r` (caption strip below), nudged in from the corner. */
function avatarRect(r: Rect, s: number, tilt: number) {
  const w = Math.min(r.w * 0.9, (r.h - 8 * s) / 1.13, 300 * s);
  void tilt;
  return { x: r.x + (r.w - w) / 2, y: r.y + Math.max(0, (r.h - w * 1.13) * 0.4), w, h: w * 1.13 };
}

/** The ruled log page (static backdrop). */
function drawPage(rc: RenderContext, page: Rect) {
  const { ctx, s, palette } = rc;
  const k = appear(rc, T.page, 0.8);
  if (k <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.5);
  ctx.translate(0, (1 - k) * 30 * s);
  const color = palette.dark ? mix(palette.bgShade, palette.ink, 0.04) : "#FBF5E6";
  const path = paperSheet(rc, page, { torn: { top: true }, color, seed: rc.seed + 3 });
  ctx.save();
  ctx.clip(path);
  const rule = pick(rc, { tall: 52, square: 44, wide: 40 }) * s;
  ctx.fillStyle = alpha(palette.accents[2], palette.dark ? 0.28 : 0.22);
  for (let y = page.y + rule * 1.6; y < page.y + page.h - rule * 0.4; y += rule) ctx.fillRect(page.x, y, page.w, Math.max(1, 1.4 * s));
  const marginX = page.x + pick(rc, { tall: 56, square: 44, wide: 48 }) * s * 1.05;
  riso(rc, [alpha(palette.accents[1], 0.75)], (ink) => {
    ctx.fillStyle = ink;
    ctx.fillRect(marginX, page.y, Math.max(1.5, 2.4 * s), page.h);
  });
  // Binder punch holes down the margin.
  ctx.fillStyle = palette.bg;
  for (const f of [0.18, 0.5, 0.82]) {
    ctx.beginPath();
    ctx.arc(page.x + (marginX - page.x) * 0.45, page.y + page.h * f, 11 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

const titleKicker = (rc: RenderContext) => pick(rc, { tall: 24, square: 20, wide: 22 });

/** Size and baseline of the big year inside the title box. */
function yearMetrics(rc: RenderContext, r: Rect, year: string) {
  const { s } = rc;
  const top = r.y + titleKicker(rc) * s * 3.6;
  const st: TextStyle = { family: "display", size: pick(rc, { tall: 300, square: 230, wide: 250 }), color: rc.palette.ink };
  const size = Math.min(st.size, fitText(rc, year, st, r.w * 0.98), ((r.y + r.h - top) / s) * 0.98);
  return { st, size, px: size * s, base: top + size * s * 0.8, width: measureText(rc, year, { ...st, size }) };
}

function drawTitle(rc: RenderContext, r: Rect, o: Origins) {
  const { s, palette } = rc;
  const ks = titleKicker(rc);
  withRise(rc, T.kicker, 0, () => monoLabel(rc, "Weather log · Sheet 001", r.x, r.y + ks * s, { size: ks * 0.8, weight: 600, color: palette.inkSoft, maxWidth: r.w }));
  withRise(rc, T.kicker, 1, () => drawText(rc, "where it all began", r.x, r.y + ks * s * 3, { family: "hand", size: ks * 1.6, weight: 600, color: palette.accentText, maxWidth: r.w }));
  const year = String(o.joinYear);
  const { st, size, base } = yearMetrics(rc, r, year);
  // A pale offset plate under the key plate: the year reads as a two-ink riso print.
  cascadeText(rc, year, r.x + 6 * s, base + 5 * s, { ...st, size, color: alpha(palette.accents[0], palette.dark ? 0.75 : 0.85) }, T.year + 0.12);
  cascadeText(rc, year, r.x, base, { ...st, size }, T.year);
}

function drawCopy(rc: RenderContext, r: Rect, o: Origins) {
  const { s, palette } = rc;
  const first = o.firstDate ? longDate(o.firstDate) : "still on the horizon";
  const copy = `Records began in ${o.joinYear}. First drop: ${first}.`;
  const st: TextStyle = { family: "body", size: pick(rc, { tall: 44, square: 34, wide: 44 }), minSize: 16, weight: 500, lineHeight: 1.16, color: palette.ink };
  const block = fitBlock(rc, copy, st, r.w, r.h, 2);
  const top = r.y + Math.max(0, (r.h - block.height) / 2);
  block.lines.forEach((line, i) => withRise(rc, T.copy, i, () => drawText(rc, line, r.x, top + block.size * s * 0.82 + i * block.lineHeight, { ...st, size: block.size })));
}

function drawLog(rc: RenderContext, r: Rect, o: Origins) {
  const { ctx, s, palette } = rc;
  const entries: { label: string; value: string; icon?: "storm" | "sun" }[] = [
    { label: "Station opened", value: o.joinDate ? longDate(o.joinDate) : String(o.joinYear) },
    { label: "Wait for rain", value: o.waitDays === null ? (o.firstDate ? "—" : "Still waiting") : o.waitDays === 0 ? "Same day!" : `${formatInt(o.waitDays)} day${o.waitDays === 1 ? "" : "s"}` },
    { label: "First storm", value: o.firstStorm ? longDate(o.firstStorm) : "Clear so far", icon: o.firstStorm ? "storm" : "sun" },
    { label: "On record", value: ageText(o.ageYears) },
  ];
  const cells = grid(r, 2, 2, 0);
  cells.forEach((cell, i) => {
    const e = entries[i];
    withRise(rc, T.log, i, () => {
      const c = inset(cell, { right: 18 * s });
      const ls = clamp(Math.min(c.h * 0.17, c.w * 0.06) / s, 11, 18);
      monoLabel(rc, e.label, c.x, c.y + c.h * 0.3, { size: ls, weight: 600, color: palette.inkSoft, maxWidth: c.w });
      const vs = clamp((c.h * 0.36) / s, 18, pick(rc, { tall: 46, square: 36, wide: 36 }));
      const iconW = e.icon ? vs * s * 1.15 : 0;
      const vy = c.y + c.h * 0.3 + ls * s * 0.9 + vs * s * 0.95;
      if (e.icon) weatherIcon(ctx, e.icon, c.x + iconW * 0.45, vy - vs * s * 0.32, vs * s * 1.05, palette);
      drawText(rc, e.value, c.x + iconW, vy, { family: "hand", size: vs, weight: 600, color: palette.ink, maxWidth: c.w - iconW, minSize: 12 });
      // Underline on the ruled page, drawn like a pen stroke.
      const p = appear(rc, T.log + 0.2 + i * 0.08, 0.6);
      ctx.fillStyle = alpha(palette.ink, 0.5);
      ctx.fillRect(c.x, vy + vs * s * 0.28, (c.w - 6 * s) * p, Math.max(1, 1.5 * s));
    });
  });
}

const BUBBLE: { line: (o: Origins, rc: RenderContext) => string; pose: MascotPose }[] = [
  { line: (o) => `Planted in ${o.joinYear}!`, pose: "proud" },
  { line: () => "Fresh soil. Good start.", pose: "happy" },
  { line: () => "Good things grow slowly.", pose: "sleepy" },
];

function bubbleFor(rc: RenderContext, o: Origins) {
  if (!rc.data.allTime.total) return BUBBLE[2];
  return (o.ageYears ?? 0) >= 3 ? BUBBLE[0] : BUBBLE[1];
}

export const firstWeather: CardDef = {
  id: "first-weather",
  title: "First Weather",
  idea: "Where it started: the year your weather records began and the first drop of rain.",
  scope: "alltime",
  duration: 5,
  elements: [
    { id: "header", label: "Masthead" },
    { id: "title", label: "Year records began" },
    { id: "copy", label: "First drop" },
    { id: "log", label: "Weather log" },
    { id: "avatar", label: "Photo" },
    { id: "stamp", label: "Stamp" },
    { id: "mascot", label: "Mascot" },
    { id: "footer", label: "Watermark" },
  ],
  render(rc) {
    const lo = layout(rc);
    const o = originsOf(rc);
    const { s, palette } = rc;
    paperBackground(rc);
    element(rc, "header", "Masthead", lo.header, (r) => almanacHeader(rc, r, { issue: CLIMATE_ISSUE, right: "No. 01 · Origins", start: T.header }));
    drawPage(rc, lo.page);
    element(rc, "title", "Year records began", lo.title, (r) => drawTitle(rc, r, o));
    element(rc, "copy", "First drop", lo.copy, (r) => drawCopy(rc, r, o));
    element(rc, "log", "Weather log", lo.log, (r) => drawLog(rc, r, o));
    if (lo.avatar) {
      const caption = handleText(rc);
      element(rc, "avatar", "Photo", lo.avatar, (r) => withRise(rc, T.avatar, 0, () => avatarBadge(rc, r, { style: "polaroid", caption })), { rotation: 0.06 });
    }
    const st = lo.stamp;
    element(rc, "stamp", "Stamp", { x: st.x - st.r, y: st.y - st.r, w: st.r * 2, h: st.r * 2 }, () =>
      stamp(rc, st.x, st.y, st.r, { ring: "Commit Isle weather service", center: String(o.joinYear), sub: "Est.", rotation: -0.16, start: T.stamp, color: palette.accentText }),
    );
    if (lo.mascot) {
      const m = lo.mascot;
      const b = mascotBounds("sprout", m.size);
      const bub = bubbleFor(rc, o);
      element(rc, "mascot", "Mascot", { x: m.x - b.w / 2, y: m.y - b.h, w: b.w, h: b.h }, () => {
        drawMascot(rc.ctx, "sprout", { x: m.x, y: m.y, size: m.size, pose: bub.pose, t: rc.t, seed: rc.seed, palette, enterAt: T.mascot });
        if (m.bubble) speechBubble(rc, bub.line(o, rc), m.x - b.w * 0.22, m.y - b.h * 0.88, { dir: "left", size: pick(rc, { tall: 24, square: 21, wide: 22 }), maxWidth: 330 * s, start: T.bubble });
      });
    }
    element(rc, "footer", "Watermark", lo.footer, (r) => footer(rc, r, { note: `Plate I · Est. ${o.joinYear}`, start: T.footer }));
  },
};
