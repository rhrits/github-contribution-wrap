/**
 * Canvas painter for the landing "plate": riso sun, a perspective floor of contribution tiles
 * drifting toward the horizon, the volcano of Commit Isle with an animated kiln and rising embers.
 * Pure Canvas 2D (no three.js) so it stays cheap on mid-range phones.
 */

export type IsleTokens = {
  paper: string;
  paperShade: string;
  ink: string;
  accents: [string, string, string, string];
  heat: [string, string, string, string, string];
  fire: [string, string, string, string, string];
};

type Ember = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; seed: number };
type Puff = { x: number; y: number; r: number; life: number; max: number };

const COLS = 12;
const ROWS = 26;
const ROW_STEP = 0.34;
const Z_NEAR = 1;
const MAX_EMBERS = 46;

function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Contribution "field": hotter near the centre lane that leads to the volcano, with weekly rhythm. */
function levelAt(col: number, row: number) {
  const noise = hash(col + 101, row + 7);
  const lane = Math.max(0, 1 - Math.abs(col) / 4.5);
  const week = Math.sin(row * 0.9) * 0.15;
  const value = noise * 0.75 + lane * 0.45 + week;
  if (value > 1.0) return 4;
  if (value > 0.82) return 3;
  if (value > 0.62) return 2;
  if (value > 0.42) return 1;
  return 0;
}

export function createIslePainter(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { alpha: true });
  let width = 0;
  let height = 0;
  let dpr = 1;
  let tokens: IsleTokens | null = null;
  let travel = 0;
  let embers: Ember[] = [];
  let puffs: Puff[] = [];
  let spawn = 0;
  let puffClock = 0;
  let dots: CanvasPattern | null = null;
  let volcano: Path2D | null = null;
  let geometry = { hy: 0, cx: 0, base: 0, rim: 0, peak: 0, crater: 0 };

  function buildDots() {
    if (!ctx || !tokens) return;
    const tile = document.createElement("canvas");
    const size = Math.round(6 * dpr);
    tile.width = size;
    tile.height = size;
    const t = tile.getContext("2d");
    if (!t) return;
    t.fillStyle = tokens.ink;
    t.beginPath();
    t.arc(size / 2, size / 2, size * 0.2, 0, Math.PI * 2);
    t.fill();
    dots = ctx.createPattern(tile, "repeat");
    dots?.setTransform(new DOMMatrix([1 / dpr, 0, 0, 1 / dpr, 0, 0]));
  }

  function buildVolcano() {
    const hy = height * 0.5;
    const cx = width * 0.5;
    const base = Math.min(width * 0.36, height * 0.62);
    const peak = hy - Math.min(height * 0.3, width * 0.42);
    const rim = base * 0.17;
    const path = new Path2D();
    path.moveTo(cx - base, hy + 2);
    path.bezierCurveTo(cx - base * 0.55, hy - 6, cx - rim * 1.6, peak + (hy - peak) * 0.35, cx - rim, peak);
    path.quadraticCurveTo(cx - rim * 0.4, peak + 7, cx, peak + 5);
    path.quadraticCurveTo(cx + rim * 0.45, peak + 8, cx + rim, peak - 1);
    path.bezierCurveTo(cx + rim * 1.7, peak + (hy - peak) * 0.38, cx + base * 0.5, hy - 8, cx + base, hy + 2);
    path.closePath();
    volcano = path;
    geometry = { hy, cx, base, rim, peak, crater: peak + 3 };
  }

  function resize(w: number, h: number, ratio: number) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    dpr = ratio;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    buildVolcano();
    buildDots();
  }

  function setTokens(next: IsleTokens) {
    tokens = next;
    buildDots();
  }

  function project(x: number, z: number, hy: number, vx: number) {
    const k = Z_NEAR / z;
    return { x: vx + x * k, y: hy + (height - hy) * k * 1.04 };
  }

  function drawSky(px: number, py: number) {
    if (!ctx || !tokens) return;
    const { hy, cx } = geometry;
    const [, pink, blue, sun] = tokens.accents;
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    // Riso sun with a misregistered pink pass.
    const sr = Math.min(width, height) * 0.2;
    const sx = cx + width * 0.2 + px * 6;
    const sy = hy - height * 0.27 + py * 4;
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = pink;
    ctx.beginPath();
    ctx.arc(sx + 5, sy + 4, sr, 0, Math.PI * 2);
    ctx.fill();
    // Sun stripes (cut paper).
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = tokens.paper;
    for (let i = 0; i < 4; i += 1) {
      const y = sy + sr * (0.25 + i * 0.2);
      ctx.fillRect(sx - sr, y, sr * 2, 2 + i * 1.6);
    }
    // Distant ridge.
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = blue;
    ctx.beginPath();
    ctx.moveTo(0, hy + 1);
    for (let x = 0; x <= width; x += width / 12) {
      const y = hy - 10 - Math.abs(Math.sin(x * 0.013 + 1.4)) * height * 0.06 + px * 2;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, hy + 1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawFloor(px: number) {
    if (!ctx || !tokens) return;
    const { hy } = geometry;
    const vx = width / 2 + px * 14;
    const tileW = Math.min(width / 5.5, 120);
    const frac = travel % 1;
    const shift = Math.floor(travel);
    ctx.save();
    ctx.fillStyle = tokens.paperShade;
    ctx.fillRect(0, hy, width, height - hy);
    for (let i = ROWS - 1; i >= 0; i -= 1) {
      const z0 = Z_NEAR + (i + frac - 1) * ROW_STEP;
      const z1 = z0 + ROW_STEP * 0.82;
      if (z0 <= 0.55) continue;
      const fade = Math.max(0, 1 - (z0 - Z_NEAR) / ((ROWS - 2) * ROW_STEP));
      ctx.globalAlpha = Math.pow(fade, 0.7);
      const rowId = i - shift;
      for (let c = -COLS; c <= COLS; c += 1) {
        const level = levelAt(c, rowId);
        const x0 = (c - 0.42) * tileW;
        const x1 = (c + 0.42) * tileW;
        const a = project(x0, z0, hy, vx);
        const b = project(x1, z0, hy, vx);
        const cc = project(x1, z1, hy, vx);
        const d = project(x0, z1, hy, vx);
        if (b.x < -40 || a.x > width + 40) continue;
        ctx.fillStyle = tokens.heat[level];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(cc.x, cc.y);
        ctx.lineTo(d.x, d.y);
        ctx.closePath();
        ctx.fill();
        if (level >= 3 && z0 < 3) {
          // Embossed top edge on hot tiles, like a raised print.
          ctx.strokeStyle = tokens.fire[level === 4 ? 1 : 2];
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(cc.x, cc.y);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
    // Horizon haze so the floor melts into the island.
    const haze = ctx.createLinearGradient(0, hy - 2, 0, hy + (height - hy) * 0.35);
    haze.addColorStop(0, tokens.paper);
    haze.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, hy - 2, width, (height - hy) * 0.35);
  }

  function drawVolcano(t: number, px: number, py: number) {
    if (!ctx || !tokens || !volcano) return;
    const { cx, base, rim, peak, crater } = geometry;
    const [, pink, blue] = tokens.accents;
    const ox = px * 9;
    const oy = py * 3;
    ctx.save();
    ctx.translate(ox, oy);

    // Kiln glow behind the crater.
    const glowR = rim * 4.2;
    const glow = ctx.createRadialGradient(cx, crater, 2, cx, crater, glowR);
    glow.addColorStop(0, withAlpha(tokens.fire[1], 0.9));
    glow.addColorStop(0.35, withAlpha(tokens.fire[2], 0.45));
    glow.addColorStop(1, withAlpha(tokens.fire[2], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(cx - glowR, crater - glowR, glowR * 2, glowR * 2);

    // Two-pass riso print: blue body, pink pass slightly off-register.
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = pink;
    ctx.globalAlpha = 0.55;
    ctx.translate(4, 3);
    ctx.fill(volcano);
    ctx.translate(-4, -3);
    ctx.globalAlpha = 1;
    ctx.fillStyle = blue;
    ctx.fill(volcano);

    // Halftone shade on the right flank.
    if (dots) {
      ctx.save();
      ctx.clip(volcano);
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = dots;
      ctx.beginPath();
      ctx.moveTo(cx + rim * 0.1, peak);
      ctx.lineTo(cx + base, geometry.hy + 4);
      ctx.lineTo(cx + rim * 0.1, geometry.hy + 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Lava rivulets.
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    const flows = [
      { dx: -0.4, len: 0.42, w: 4 },
      { dx: 0.25, len: 0.62, w: 5 },
      { dx: 0.7, len: 0.3, w: 3 },
    ];
    for (const flow of flows) {
      const x0 = cx + rim * flow.dx;
      const y1 = peak + (geometry.hy - peak) * flow.len;
      const g = ctx.createLinearGradient(0, peak, 0, y1);
      g.addColorStop(0, tokens.fire[1]);
      g.addColorStop(0.5, tokens.fire[2]);
      g.addColorStop(1, withAlpha(tokens.fire[3], 0.1));
      ctx.strokeStyle = g;
      ctx.lineWidth = flow.w;
      ctx.beginPath();
      ctx.moveTo(x0, peak + 4);
      ctx.bezierCurveTo(x0 + flow.dx * 18, peak + (y1 - peak) * 0.4, x0 - flow.dx * 10, peak + (y1 - peak) * 0.7, x0 + flow.dx * 26, y1);
      ctx.stroke();
    }

    // Ink outline on the rim only, hand-pulled.
    ctx.strokeStyle = tokens.ink;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - rim * 1.05, peak + 1);
    ctx.quadraticCurveTo(cx, peak + 10, cx + rim * 1.05, peak);
    ctx.stroke();

    drawKiln(t, cx, crater, rim);
    ctx.restore();
  }

  function drawKiln(t: number, cx: number, cy: number, rim: number) {
    if (!ctx || !tokens) return;
    const tongues = 5;
    const layers: [string, number][] = [
      [tokens.fire[3], 1],
      [tokens.fire[2], 0.78],
      [tokens.fire[1], 0.56],
      [tokens.fire[0], 0.32],
    ];
    for (const [color, scale] of layers) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let k = 0; k < tongues; k += 1) {
        const u = (k / (tongues - 1)) * 2 - 1;
        const x = cx + u * rim * 0.7 * scale;
        const flick = Math.sin(t * (5.5 + k * 1.3) + k * 2.1) * 0.5 + Math.sin(t * 3.1 + k) * 0.5;
        const h = rim * (1.5 - Math.abs(u) * 0.7) * scale * (1 + flick * 0.22);
        const w = rim * 0.42 * scale;
        ctx.moveTo(x - w, cy + 4);
        ctx.quadraticCurveTo(x - w * 0.9, cy - h * 0.55, x + flick * w * 0.6, cy - h);
        ctx.quadraticCurveTo(x + w * 0.9, cy - h * 0.55, x + w, cy + 4);
        ctx.closePath();
      }
      ctx.fill();
    }
  }

  function updateParticles(dt: number) {
    const { cx, crater, rim } = geometry;
    spawn += dt * 16;
    while (spawn > 1 && embers.length < MAX_EMBERS) {
      spawn -= 1;
      const seed = Math.random();
      embers.push({
        x: cx + (Math.random() - 0.5) * rim * 1.2,
        y: crater - rim * 0.5,
        vx: (Math.random() - 0.5) * 22,
        vy: -(30 + Math.random() * 46),
        life: 0,
        max: 1.8 + Math.random() * 2.2,
        size: 1.2 + Math.random() * 2.4,
        seed,
      });
    }
    if (spawn > 1) spawn = 0;
    for (const e of embers) {
      e.life += dt;
      e.vx += Math.sin((e.life + e.seed * 9) * 3) * 14 * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vy *= 1 - dt * 0.12;
    }
    embers = embers.filter((e) => e.life < e.max && e.y > -10);

    puffClock += dt;
    if (puffClock > 0.9 && puffs.length < 6) {
      puffClock = 0;
      puffs.push({ x: cx + (Math.random() - 0.3) * rim, y: crater - rim * 1.2, r: rim * 0.5, life: 0, max: 5 });
    }
    for (const p of puffs) {
      p.life += dt;
      p.y -= dt * 14;
      p.x += dt * 9;
      p.r += dt * rim * 0.32;
    }
    puffs = puffs.filter((p) => p.life < p.max);
  }

  function drawParticles(px: number, py: number) {
    if (!ctx || !tokens) return;
    ctx.save();
    ctx.translate(px * 9, py * 3);
    for (const p of puffs) {
      const a = Math.sin((p.life / p.max) * Math.PI) * 0.42;
      ctx.globalAlpha = a;
      ctx.fillStyle = tokens.paperShade;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.arc(p.x + p.r * 0.8, p.y + p.r * 0.2, p.r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const e of embers) {
      const k = e.life / e.max;
      const color = tokens.fire[Math.min(4, Math.floor(k * 4.5))];
      const fade = 1 - k;
      ctx.globalAlpha = fade * 0.28;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.size * 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = fade;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Draw one frame. `px`/`py` are smoothed parallax offsets in -1..1. */
  function frame(t: number, dt: number, px: number, py: number, moving: boolean) {
    if (!ctx || !tokens) return;
    if (moving) {
      travel += dt * 0.42;
      updateParticles(Math.min(dt, 0.05));
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    drawSky(px, py);
    drawFloor(px);
    drawVolcano(t, px, py);
    drawParticles(px, py);
  }

  /** Pre-warm particles so a still (reduced-motion) frame still shows embers. */
  function warm(seconds: number) {
    for (let s = 0; s < seconds; s += 1 / 30) updateParticles(1 / 30);
  }

  return { resize, setTokens, frame, warm };
}

function withAlpha(color: string, alpha: number) {
  if (color.startsWith("#") && color.length === 7) {
    const n = parseInt(color.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }
  return color;
}

/** Read the palette from CSS custom properties of an element inside a `[data-palette]` scope. */
export function readIsleTokens(node: Element): IsleTokens {
  const style = getComputedStyle(node);
  const get = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    paper: get("--paper", "#f3ecdd"),
    paperShade: get("--paper-shade", "#e7dcc6"),
    ink: get("--ink", "#1f1a2e"),
    accents: [get("--a0", "#ff5b23"), get("--a1", "#ff48b0"), get("--a2", "#3255a4"), get("--a3", "#ffd23f")],
    heat: [
      get("--heat-0", "#e4daca"),
      get("--heat-1", "#ffc56b"),
      get("--heat-2", "#ff8a3d"),
      get("--heat-3", "#e8432e"),
      get("--heat-4", "#7a1e3a"),
    ],
    fire: [get("--fire-0", "#fff7d6"), get("--fire-1", "#ffd23f"), get("--fire-2", "#ff8a00"), get("--fire-3", "#ff3d00"), get("--fire-4", "#a1003a")],
  };
}
