import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  Points,
  PointsMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Scene,
  type Vector3,
} from "three";
import { mulberry32 } from "@/engine/rng";
import type { DayTime, WeatherMode } from "../types";
import { SEASON_LABEL, color, type Season, type Shared } from "./common";

type Kind = Season | "clear" | "storm" | "fog";
type Phase = "day" | "sunset" | "night";

type Spec = {
  top: string;
  horizon: string;
  sun: number;
  hemi: number;
  /** Share of the particle budget in use. */
  density: number;
  colors: string[];
  size: number;
  alpha: number;
  fall: number;
  sway: number;
  wind: number;
  streak: boolean;
  glow: boolean;
  /** Fog distance as a share of the engine's far distance, and where it starts as a share of that. */
  fog: number;
  near: number;
  /** How much of the sun, moon and stars shows through. */
  clear: number;
  cloud: number;
  cloudInk: string;
  /** Road wetness this weather builds up to, and how busy the ground splashes are. */
  wet: number;
  splash: number;
  /** How much this weather darkens the day (feeds `dark`). */
  gloom: number;
};

const SPECS: Record<Kind, Spec> = {
  snow: { top: "#8ea2c6", horizon: "#e3eaf2", sun: 1.5, hemi: 2.1, density: 0.62, colors: ["#ffffff", "#eef4fb"], size: 0.3, alpha: 0.95, fall: 2.6, sway: 0.9, wind: 0.6, streak: false, glow: false, fog: 0.85, near: 0.3, clear: 0.3, cloud: 0.5, cloudInk: "#f4f7fb", wet: 0.2, splash: 0, gloom: 0.1 },
  petals: { top: "#78b4ea", horizon: "#fbe0ea", sun: 2, hemi: 1.9, density: 0.28, colors: ["#ffc2dc", "#ff9cc4", "#fff0f5"], size: 0.34, alpha: 0.95, fall: 1.4, sway: 1.7, wind: 1.2, streak: false, glow: false, fog: 1, near: 0.3, clear: 1, cloud: 0.9, cloudInk: "#fff6f9", wet: 0, splash: 0, gloom: 0 },
  sun: { top: "#3f9be6", horizon: "#fdebc8", sun: 2.4, hemi: 1.9, density: 0.14, colors: ["#fff1a8", "#ffffff"], size: 0.2, alpha: 0.95, fall: -0.35, sway: 1, wind: 0.3, streak: false, glow: true, fog: 1.1, near: 0.3, clear: 1, cloud: 0.75, cloudInk: "#fffaf0", wet: 0, splash: 0, gloom: 0 },
  rain: { top: "#465064", horizon: "#939faf", sun: 1, hemi: 1.9, density: 0.62, colors: ["#d5e6ff", "#b9cfee"], size: 0.95, alpha: 0.6, fall: 30, sway: 0, wind: 2.5, streak: true, glow: false, fog: 0.7, near: 0.3, clear: 0, cloud: 0.6, cloudInk: "#7b8595", wet: 1, splash: 0.7, gloom: 0.25 },
  leaves: { top: "#7289b8", horizon: "#f7d2a4", sun: 2, hemi: 1.8, density: 0.28, colors: ["#e2852b", "#c7462f", "#f2c14e"], size: 0.4, alpha: 0.95, fall: 2, sway: 1.9, wind: 1.5, streak: false, glow: false, fog: 1, near: 0.3, clear: 0.9, cloud: 0.8, cloudInk: "#fff1dc", wet: 0, splash: 0, gloom: 0 },
  clear: { top: "#2f8fe8", horizon: "#cfe6f7", sun: 2.5, hemi: 1.9, density: 0.07, colors: ["#ffffff", "#fff6cf"], size: 0.16, alpha: 0.8, fall: -0.2, sway: 0.8, wind: 0.25, streak: false, glow: true, fog: 1.15, near: 0.34, clear: 1, cloud: 0.6, cloudInk: "#ffffff", wet: 0, splash: 0, gloom: 0 },
  storm: { top: "#232936", horizon: "#56606f", sun: 0.6, hemi: 1.6, density: 1, colors: ["#dbe8ff", "#b4c8e6", "#eef4ff"], size: 1.3, alpha: 0.7, fall: 40, sway: 0, wind: 14, streak: true, glow: false, fog: 0.5, near: 0.18, clear: 0, cloud: 0.75, cloudInk: "#3b4352", wet: 1, splash: 1, gloom: 0.5 },
  fog: { top: "#a9b2bc", horizon: "#c6cdd2", sun: 0.75, hemi: 2, density: 0.12, colors: ["#ffffff", "#e9eef2"], size: 0.2, alpha: 0.4, fall: 0.12, sway: 0.6, wind: 0.5, streak: false, glow: false, fog: 0.26, near: 0.04, clear: 0.22, cloud: 0, cloudInk: "#d5dade", wet: 0.15, splash: 0, gloom: 0.3 },
};

const MODE_LABEL: Record<Exclude<WeatherMode, "auto">, [day: string, night: string]> = {
  clear: ["Clear", "Clear night"],
  rain: ["Rain", "Rainy night"],
  storm: ["Storm", "Stormy night"],
  snow: ["Snow", "Snowy night"],
  fog: ["Fog", "Foggy night"],
};

const BOX = 56;
const HEIGHT = 26;
const SKY = 900;
/** Sun plus sky light of a clear day; nights and storms never drop below 35% of it. */
const DAYLIGHT = 4.3;

const SUN_DAY = [0.5, 0.9, 0.35];
const SUN_SUNSET = [0.8, 0.34, 0.36];
const SUN_NIGHT = [-0.45, 0.75, -0.45];
const DISC_DAY = [0.6, 0.6, 0.42];
const DISC_SUNSET = [0.9, 0.11, 0.4];
const DISC_NIGHT = [0.9, -0.3, 0.4];
const MOON = [-0.52, 0.5, -0.6];

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function spriteTexture(streak: boolean) {
  const canvas = canvasOf(32, 32);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    if (streak) {
      const gradient = ctx.createLinearGradient(0, 0, 0, 32);
      gradient.addColorStop(0, "rgba(255,255,255,0)");
      gradient.addColorStop(1, "rgba(255,255,255,0.9)");
      ctx.fillStyle = gradient;
      ctx.fillRect(15, 0, 2, 32);
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(16, 16, 13, 9, 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return new CanvasTexture(canvas);
}

/** A flat ripple ring with a small crown of droplets, seen from a chase camera. */
function splashTexture() {
  const canvas = canvasOf(32, 32);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(16, 21, 12, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineCap = "round";
    ctx.lineWidth = 1.4;
    for (const [x, dx, h] of [[16, 0, 11], [11, -3, 7], [21, 3, 7]]) {
      ctx.beginPath();
      ctx.moveTo(x, 20);
      ctx.lineTo(x + dx, 20 - h);
      ctx.stroke();
    }
  }
  return new CanvasTexture(canvas);
}

function sunTexture() {
  const canvas = canvasOf(128, 128);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(0.15, "rgba(255,255,255,1)");
    glow.addColorStop(0.19, "rgba(255,255,255,0.42)");
    glow.addColorStop(0.45, "rgba(255,255,255,0.13)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new CanvasTexture(canvas);
}

function moonTexture() {
  const canvas = canvasOf(128, 128);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const halo = ctx.createRadialGradient(64, 64, 26, 64, 64, 64);
    halo.addColorStop(0, "rgba(190,205,255,0.32)");
    halo.addColorStop(1, "rgba(190,205,255,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 128, 128);
    ctx.save();
    ctx.beginPath();
    ctx.arc(64, 64, 30, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#f4f1e4";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "rgba(150,156,180,0.5)";
    for (const [x, y, r] of [[52, 54, 7], [72, 48, 4.5], [70, 74, 8], [50, 76, 3.5], [82, 62, 3]]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // The unlit limb.
    const shade = ctx.createRadialGradient(46, 50, 22, 46, 50, 60);
    shade.addColorStop(0, "rgba(40,48,90,0)");
    shade.addColorStop(1, "rgba(40,48,90,0.75)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 128, 128);
    ctx.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function cloudTexture(rng: () => number) {
  const canvas = canvasOf(256, 128);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    for (let i = 0; i < 16; i += 1) {
      const x = 46 + rng() * 164;
      const lift = 1 - Math.abs(x - 128) / 110;
      const r = 20 + rng() * 16 + lift * 14;
      const y = 92 - r * 0.55 - rng() * lift * 26;
      const puff = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
      puff.addColorStop(0, "rgba(255,255,255,0.75)");
      puff.addColorStop(0.55, "rgba(255,255,255,0.4)");
      puff.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = puff;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // A flat, soft underside.
    ctx.globalCompositeOperation = "destination-out";
    const base = ctx.createLinearGradient(0, 84, 0, 110);
    base.addColorStop(0, "rgba(0,0,0,0)");
    base.addColorStop(1, "rgba(0,0,0,1)");
    ctx.fillStyle = base;
    ctx.fillRect(0, 84, 256, 44);
  }
  return new CanvasTexture(canvas);
}

function boltTexture() {
  const canvas = canvasOf(64, 256);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const stroke = (width: number, style: string) => {
      const walk = mulberry32(7);
      ctx.lineWidth = width;
      ctx.strokeStyle = style;
      ctx.beginPath();
      let x = 30;
      ctx.moveTo(x, 0);
      for (let y = 22; y <= 256; y += 22) {
        x = Math.max(10, Math.min(54, x + (walk() - 0.5) * 26));
        ctx.lineTo(x, y);
        if (y === 110) {
          ctx.lineTo(x + 14, y + 30);
          ctx.moveTo(x, y);
        }
      }
      ctx.stroke();
    };
    stroke(9, "rgba(170,190,255,0.25)");
    stroke(4, "rgba(210,222,255,0.6)");
    stroke(1.6, "rgba(255,255,255,1)");
  }
  return new CanvasTexture(canvas);
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/**
 * Sky, light, fog and one particle system that plays snow, petals, pollen, rain, storm rain, mist or leaves,
 * with a sun, a moon, stars, drifting clouds, rain splashes and lightning. Every change cross-fades.
 */
export function createWeather(shared: Shared, scene: Scene, fogFar: number) {
  const { bin, tier, reducedMotion, palette, seed } = shared;
  const low = tier === "low";
  const calm = reducedMotion ? 0.3 : 1;
  const budget = Math.round((low ? 560 : 1300) * calm);
  const rng = mulberry32(seed ^ 0x3c6e);

  const fog = new Fog(0xffffff, fogFar * 0.3, fogFar);
  scene.fog = fog;
  const hemi = new HemisphereLight(0xffffff, 0x8a8f9c, 1.9);
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(SUN_DAY[0], SUN_DAY[1], SUN_DAY[2]);
  scene.add(hemi, sun);

  // Sky dome.
  const dome = new Mesh(new SphereGeometry(SKY, 20, 12), new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  const domePositions = dome.geometry.getAttribute("position");
  const domeColors = new Float32BufferAttribute(new Float32Array(domePositions.count * 3), 3);
  dome.geometry.setAttribute("color", domeColors);
  const domeT = new Float32Array(domePositions.count);
  for (let i = 0; i < domePositions.count; i += 1) domeT[i] = clamp01((domePositions.getY(i) / SKY) * 1.7);

  // Which way the camera faces, read at draw time: rain leans with the wind as seen on screen, and
  // lightning strikes where the player is looking.
  let rightX = 1;
  let forwardX = 0;
  let forwardZ = -1;
  dome.onBeforeRender = (_renderer, _scene, camera) => {
    const e = camera.matrixWorld.elements;
    rightX = e[0];
    forwardX = -e[8];
    forwardZ = -e[10];
  };

  // Stars.
  const starCount = low ? 220 : 460;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const y = 0.05 + rng() * 0.95;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    starPositions[i * 3] = Math.cos(a) * r * 860;
    starPositions[i * 3 + 1] = y * 860;
    starPositions[i * 3 + 2] = Math.sin(a) * r * 860;
    const glint = 0.35 + rng() ** 3 * 0.65;
    const warm = rng();
    starColors[i * 3] = glint * (warm > 0.8 ? 1 : 0.86);
    starColors[i * 3 + 1] = glint * 0.9;
    starColors[i * 3 + 2] = glint * (warm < 0.2 ? 0.8 : 1);
  }
  const starGeometry = new BufferGeometry();
  starGeometry.setAttribute("position", new BufferAttribute(starPositions, 3));
  starGeometry.setAttribute("color", new BufferAttribute(starColors, 3));
  const starMaterial = new PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const stars = new Points(starGeometry, starMaterial);
  stars.frustumCulled = false;
  stars.renderOrder = -0.9;
  stars.visible = false;

  // Sun, moon and the lightning bolt.
  const sunMaterial = new SpriteMaterial({ map: sunTexture(), blending: AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const sunDisc = new Sprite(sunMaterial);
  sunDisc.renderOrder = -0.8;
  const moonMaterial = new SpriteMaterial({ map: moonTexture(), transparent: true, opacity: 0, depthWrite: false, fog: false });
  const moon = new Sprite(moonMaterial);
  moon.renderOrder = -0.8;
  moon.scale.set(150, 150, 1);
  moon.visible = false;
  const boltMaterial = new SpriteMaterial({ map: boltTexture(), blending: AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const bolt = new Sprite(boltMaterial);
  bolt.center.set(0.5, 0);
  bolt.renderOrder = -0.6;
  bolt.visible = false;

  // Clouds: one mesh of quads on the dome that turns slowly.
  const cloudCount = low ? 6 : 11;
  const cloudPositions = new Float32Array(cloudCount * 12);
  const cloudUvs = new Float32Array(cloudCount * 8);
  const cloudIndex: number[] = [];
  for (let i = 0; i < cloudCount; i += 1) {
    const a = ((i + rng() * 0.7) / cloudCount) * Math.PI * 2;
    const elevation = 0.13 + rng() * 0.42;
    const radius = 780;
    const width = 210 + rng() * 190;
    const height = width * (0.4 + rng() * 0.12);
    const cx = Math.cos(a) * Math.cos(elevation) * radius;
    const cy = Math.sin(elevation) * radius;
    const cz = Math.sin(a) * Math.cos(elevation) * radius;
    const tx = -Math.sin(a) * width * 0.5;
    const tz = Math.cos(a) * width * 0.5;
    const flip = rng() > 0.5;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let c = 0; c < 4; c += 1) {
      const [u, v] = corners[c];
      cloudPositions[i * 12 + c * 3] = cx + tx * u;
      cloudPositions[i * 12 + c * 3 + 1] = cy + v * height * 0.5;
      cloudPositions[i * 12 + c * 3 + 2] = cz + tz * u;
      cloudUvs[i * 8 + c * 2] = (u > 0) !== flip ? 1 : 0;
      cloudUvs[i * 8 + c * 2 + 1] = v > 0 ? 1 : 0;
    }
    cloudIndex.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  const cloudGeometry = new BufferGeometry();
  cloudGeometry.setAttribute("position", new BufferAttribute(cloudPositions, 3));
  cloudGeometry.setAttribute("uv", new BufferAttribute(cloudUvs, 2));
  cloudGeometry.setIndex(cloudIndex);
  // `forceSinglePass`: three.js otherwise draws a see-through two-sided mesh twice and looks its shader up again each time.
  const cloudMaterial = new MeshBasicMaterial({ map: cloudTexture(rng), transparent: true, opacity: 0, depthWrite: false, fog: false, side: DoubleSide, forceSinglePass: true });
  const clouds = new Mesh(cloudGeometry, cloudMaterial);
  clouds.frustumCulled = false;
  clouds.renderOrder = -0.7;
  clouds.rotation.y = rng() * 6;

  // Precipitation.
  const positions = new Float32Array(budget * 3);
  const colors = new Float32Array(budget * 3);
  const seeds = new Float32Array(budget);
  for (let i = 0; i < budget; i += 1) {
    positions[i * 3] = (rng() - 0.5) * BOX;
    positions[i * 3 + 1] = rng() * HEIGHT;
    positions[i * 3 + 2] = (rng() - 0.5) * BOX;
    seeds[i] = rng();
  }
  const geometry = new BufferGeometry();
  const positionAttribute = new BufferAttribute(positions, 3);
  const colorAttribute = new BufferAttribute(colors, 3);
  geometry.setAttribute("position", positionAttribute);
  geometry.setAttribute("color", colorAttribute);
  const dot = bin.add(spriteTexture(false));
  const streak = bin.add(spriteTexture(true));
  streak.center.set(0.5, 0.5);
  const material = new PointsMaterial({ size: 0.3, map: dot, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true, alphaTest: 0.02 });
  const points = new Points(geometry, material);
  points.frustumCulled = false;

  // Splashes where the rain lands.
  const splashCount = Math.max(8, Math.round((low ? 44 : 96) * calm));
  const splashPositions = new Float32Array(splashCount * 3);
  const splashColors = new Float32Array(splashCount * 4);
  const splashPhase = new Float32Array(splashCount);
  const splashRate = new Float32Array(splashCount);
  for (let i = 0; i < splashCount; i += 1) {
    splashPhase[i] = rng();
    splashRate[i] = 1.5 + rng() * 1.3;
    splashPositions[i * 3] = (rng() - 0.5) * 40;
    splashPositions[i * 3 + 1] = 0.22;
    splashPositions[i * 3 + 2] = (rng() - 0.5) * 40;
    splashColors[i * 4] = 0.86;
    splashColors[i * 4 + 1] = 0.92;
    splashColors[i * 4 + 2] = 1;
  }
  const splashGeometry = new BufferGeometry();
  const splashPositionAttribute = new BufferAttribute(splashPositions, 3);
  const splashColorAttribute = new BufferAttribute(splashColors, 4);
  splashGeometry.setAttribute("position", splashPositionAttribute);
  splashGeometry.setAttribute("color", splashColorAttribute);
  const splashMaterial = new PointsMaterial({ size: 1.05, map: splashTexture(), vertexColors: true, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
  const splashes = new Points(splashGeometry, splashMaterial);
  splashes.frustumCulled = false;
  splashes.visible = false;

  const sky = new Group();
  sky.add(dome, stars, sunDisc, moon, clouds, bolt);
  const group = new Group();
  group.add(sky, points, splashes);
  bin.addTree(group);

  let season: Season = "sun";
  let mode: WeatherMode = "auto";
  let dayTime: DayTime = "auto";
  let shown: Kind | null = null;
  let spec = SPECS.sun;
  let fade = 0;
  let primed = false;

  // Where the sky is heading (want*) and where it is now.
  const wantTop = new Color();
  const wantMid = new Color();
  const wantHorizon = new Color();
  const wantSunInk = new Color();
  const wantCloudInk = new Color();
  const wantDiscInk = new Color();
  const top = new Color();
  const mid = new Color();
  const horizon = new Color();
  const tint = new Color();
  const paintTop = new Color();
  const paintMid = new Color();
  const paintHorizon = new Color();
  const flashInk = new Color("#cfd9ff");
  const white = new Color(1, 1, 1);
  const sunsetTop = new Color("#2c2f66");
  const sunsetMid = new Color("#e8748a");
  const sunsetHorizon = new Color("#ffa24f");
  const sunsetCloud = new Color("#ff9a78");
  const nightTop = color(palette.dark ? palette.bg : "#060a1a");
  const nightHorizon = color(palette.dark ? palette.bgShade : "#1a2444");
  const dayLight = new Color("#ffffff");
  const sunsetLight = new Color("#ffb27a");
  const nightLight = new Color("#a9bcff");
  const dayDisc = new Color("#fff3d2");
  const sunsetDisc = new Color("#ff9c4a");

  let wantSun = 2;
  let wantHemi = 1.9;
  let wantFog = 1;
  let wantNear = 0.3;
  let wantStars = 0;
  let wantSunDisc = 1;
  let wantMoon = 0;
  let wantCloud = 0;
  let wantDark = 0;
  let wantWet = 0;
  let wantSplash = 0;
  let wantDiscSize = 330;
  let wantHemiMix = 0.6;
  let wantLight = SUN_DAY;
  let wantDisc = DISC_DAY;

  let lightSun = 2;
  let lightHemi = 1.9;
  let fogScale = 1;
  let fogNear = 0.3;
  /** Draw-distance scale from the engine, and the eased value the fog uses. */
  let wantRange = 1;
  let range = 1;
  const painted = [new Color(-1, 0, 0), new Color(), new Color()];
  let starA = 0;
  let sunA = 0;
  let moonA = 0;
  let cloudA = 0;
  let dark = 0;
  let wet = 0;
  let splashA = 0;
  let discSize = 330;
  let hemiMix = 0.6;
  const lightDir = [SUN_DAY[0], SUN_DAY[1], SUN_DAY[2]];
  const discDir = [DISC_DAY[0], DISC_DAY[1], DISC_DAY[2]];

  let flashAge = 9;
  let nextStrike = 3 + rng() * 4;
  let boltX = 0;
  let boltZ = -1;

  const kindNow = (): Kind => (mode === "auto" ? season : mode);
  const phaseNow = (): Phase => (dayTime === "auto" ? (palette.dark ? "night" : "day") : dayTime);

  const applyParticles = (kind: Kind) => {
    shown = kind;
    spec = SPECS[kind];
    const inks = spec.colors.map((hex) => color(hex));
    for (let i = 0; i < budget; i += 1) {
      const ink = inks[Math.floor(seeds[i] * inks.length) % inks.length];
      colors[i * 3] = ink.r;
      colors[i * 3 + 1] = ink.g;
      colors[i * 3 + 2] = ink.b;
    }
    colorAttribute.needsUpdate = true;
    geometry.setDrawRange(0, Math.max(1, Math.round(budget * spec.density)));
    material.map = spec.streak ? streak : dot;
    material.size = spec.size;
    material.blending = spec.glow ? AdditiveBlending : NormalBlending;
    material.needsUpdate = true;
  };

  /** Works out the sky, light and fog the current season, mode and time of day should settle on. */
  const retarget = () => {
    const kind = kindNow();
    const phase = phaseNow();
    const want = SPECS[kind];
    if (shown === null) applyParticles(kind);

    wantTop.copy(color(want.top));
    wantHorizon.copy(color(want.horizon));
    wantCloudInk.copy(color(want.cloudInk));
    let sunScale = 1;
    let hemiScale = 1;
    if (phase === "sunset") {
      const c = want.clear;
      wantMid.copy(wantHorizon).multiplyScalar(0.8).lerp(sunsetMid, 0.25 + 0.55 * c);
      wantTop.multiplyScalar(0.55).lerp(sunsetTop, 0.35 + 0.4 * c);
      wantHorizon.multiplyScalar(0.85).lerp(sunsetHorizon, 0.25 + 0.6 * c);
      wantCloudInk.multiplyScalar(0.9).lerp(sunsetCloud, 0.2 + 0.5 * c);
      wantSunInk.copy(sunsetLight);
      sunScale = 0.8;
      hemiScale = 0.85;
    } else if (phase === "night") {
      wantTop.multiplyScalar(0.16).lerp(nightTop, 0.5);
      wantHorizon.multiplyScalar(0.3).lerp(nightHorizon, 0.4);
      wantMid.copy(wantHorizon).lerp(wantTop, 0.5);
      wantCloudInk.copy(wantHorizon).lerp(white, 0.1 + 0.08 * want.clear);
      wantSunInk.copy(nightLight);
      sunScale = palette.dark ? 0.55 : 0.3;
      hemiScale = palette.dark ? 0.7 : 0.46;
    } else {
      wantMid.copy(wantHorizon).lerp(wantTop, 0.42);
      wantSunInk.copy(dayLight);
    }
    wantSun = want.sun * sunScale;
    wantHemi = want.hemi * hemiScale;
    // The road has to stay readable in the darkest combination.
    const floor = DAYLIGHT * 0.36;
    if (wantSun + wantHemi < floor) wantHemi = floor - wantSun;

    wantFog = want.fog;
    wantNear = want.near;
    wantStars = phase === "night" ? want.clear * want.clear : 0;
    wantMoon = phase === "night" ? want.clear : 0;
    wantSunDisc = phase === "night" ? 0 : want.clear;
    wantCloud = want.cloud * (phase === "night" ? 0.7 : 1);
    wantDark = 1 - (1 - (phase === "night" ? 1 : phase === "sunset" ? 0.5 : 0)) * (1 - want.gloom);
    wantWet = want.wet;
    wantSplash = want.splash;
    wantDiscSize = phase === "sunset" ? 520 : 330;
    wantDiscInk.copy(phase === "sunset" ? sunsetDisc : dayDisc);
    wantHemiMix = phase === "night" ? 0.32 : phase === "sunset" ? 0.5 : 0.6;
    wantLight = phase === "night" ? SUN_NIGHT : phase === "sunset" ? SUN_SUNSET : SUN_DAY;
    wantDisc = phase === "night" ? DISC_NIGHT : phase === "sunset" ? DISC_SUNSET : DISC_DAY;
  };

  const setSeason = (next: Season) => {
    if (next === season && shown !== null) return;
    season = next;
    retarget();
  };

  const setMode = (next: WeatherMode) => {
    if (next === mode && shown !== null) return;
    mode = next;
    retarget();
  };

  const setDayTime = (next: DayTime) => {
    if (next === dayTime && shown !== null) return;
    dayTime = next;
    retarget();
  };

  const paintDome = () => {
    // The sky only changes while the weather or the time of day is turning.
    if (painted[0].equals(paintTop) && painted[1].equals(paintMid) && painted[2].equals(paintHorizon)) return;
    painted[0].copy(paintTop);
    painted[1].copy(paintMid);
    painted[2].copy(paintHorizon);
    for (let i = 0; i < domeT.length; i += 1) {
      const t = domeT[i];
      if (t < 0.34) tint.copy(paintHorizon).lerp(paintMid, t / 0.34);
      else tint.copy(paintMid).lerp(paintTop, (t - 0.34) / 0.66);
      domeColors.setXYZ(i, tint.r, tint.g, tint.b);
    }
    domeColors.needsUpdate = true;
  };

  const place = (sprite: Sprite, dir: number[], camera: Vector3, distance: number) => {
    const length = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    sprite.position.set(camera.x + (dir[0] / length) * distance, camera.y + (dir[1] / length) * distance, camera.z + (dir[2] / length) * distance);
  };

  const api = {
    group,
    fog,
    setSeason,
    setMode,
    setDayTime,
    /** Pulls the fog in (below 1) when the engine shortens the draw distance. */
    setRange(scale: number) {
      wantRange = Math.max(0.5, Math.min(1, scale));
    },
    /** Road wetness, 0..1: rises in rain and storms, dries slowly. */
    get wet() {
      return wet;
    },
    /** 1 at night, about 0.5 in a storm or at sunset. */
    get dark() {
      return dark;
    },
    /** What is showing, e.g. "Monsoon", "Storm", "Clear night". */
    get label() {
      const phase = dayTime === "auto" ? "day" : dayTime;
      if (mode === "auto") {
        const name = SEASON_LABEL[season];
        return phase === "night" ? `${name} night` : phase === "sunset" ? `${name} at sunset` : name;
      }
      const [day, night] = MODE_LABEL[mode];
      if (phase === "night") return night;
      if (phase === "sunset") return mode === "clear" ? "Sunset" : `${day} at sunset`;
      return day;
    },
    /** Called at each lightning strike. */
    onThunder: null as (() => void) | null,
    update,
  };

  function update(dt: number, time: number, camera: Vector3) {
    if (shown === null) retarget();
    const kind = kindNow();
    if (kind !== shown) {
      fade = Math.max(0, fade - dt * 2.4);
      if (fade === 0) applyParticles(kind);
    } else {
      fade = Math.min(1, fade + dt * 1.4);
    }
    material.opacity = fade * spec.alpha;

    const k = primed ? 1 - Math.exp(-dt * 1.6) : 1;
    primed = true;
    top.lerp(wantTop, k);
    mid.lerp(wantMid, k);
    horizon.lerp(wantHorizon, k);
    sun.color.lerp(wantSunInk, k);
    cloudMaterial.color.lerp(wantCloudInk, k);
    sunMaterial.color.lerp(wantDiscInk, k);
    lightSun += (wantSun - lightSun) * k;
    lightHemi += (wantHemi - lightHemi) * k;
    fogScale += (wantFog - fogScale) * k;
    fogNear += (wantNear - fogNear) * k;
    starA += (wantStars - starA) * k;
    sunA += (wantSunDisc - sunA) * k;
    moonA += (wantMoon - moonA) * k;
    cloudA += (wantCloud - cloudA) * k;
    dark += (wantDark - dark) * k;
    splashA += (wantSplash - splashA) * k;
    discSize += (wantDiscSize - discSize) * k;
    hemiMix += (wantHemiMix - hemiMix) * k;
    for (let i = 0; i < 3; i += 1) {
      lightDir[i] += (wantLight[i] - lightDir[i]) * k;
      discDir[i] += (wantDisc[i] - discDir[i]) * k;
    }
    // Roads soak quickly and dry slowly.
    wet = clamp01(wet + Math.max(-0.035 * dt, Math.min(0.14 * dt, wantWet - wet)));

    // Lightning: only once the storm itself is on screen.
    let flash = 0;
    if (shown === "storm" && kind === "storm" && fade > 0.6) {
      nextStrike -= dt;
      if (nextStrike <= 0) {
        nextStrike = 4.5 + rng() * 8;
        if (!reducedMotion) {
          flashAge = 0;
          const swing = (rng() - 0.5) * 1.1;
          const cos = Math.cos(swing);
          const sin = Math.sin(swing);
          const length = Math.hypot(forwardX, forwardZ) || 1;
          boltX = (forwardX * cos - forwardZ * sin) / length;
          boltZ = (forwardX * sin + forwardZ * cos) / length;
          bolt.scale.set(rng() > 0.5 ? 150 : -150, 430 + rng() * 120, 1);
        }
        api.onThunder?.();
      }
    }
    if (flashAge < 1) {
      flashAge += dt;
      flash = Math.max(Math.exp(-flashAge * 13), flashAge > 0.15 ? 0.8 * Math.exp(-(flashAge - 0.15) * 9) : 0);
      if (flash < 0.02) flash = 0;
    }

    paintTop.copy(top).lerp(flashInk, flash * 0.5);
    paintMid.copy(mid).lerp(flashInk, flash * 0.55);
    paintHorizon.copy(horizon).lerp(flashInk, flash * 0.6);
    paintDome();
    fog.color.copy(paintHorizon);
    range += (wantRange - range) * Math.min(1, dt * 0.8);
    fog.far = fogFar * fogScale * range;
    fog.near = fog.far * fogNear;
    sun.intensity = lightSun + flash * 1.2;
    sun.position.set(lightDir[0], lightDir[1], lightDir[2]);
    hemi.intensity = lightHemi + flash * 2.4;
    hemi.color.copy(horizon).lerp(white, hemiMix);

    dome.position.copy(camera);
    stars.position.copy(camera);
    clouds.position.copy(camera);
    if (!reducedMotion) {
      stars.rotation.y = time * 0.0015;
      clouds.rotation.y += dt * (0.004 + spec.wind * 0.0012);
    }
    starMaterial.opacity = starA;
    stars.visible = starA > 0.01;
    // The sun fades out as it meets the horizon so it never hangs below the sea.
    const discLength = Math.hypot(discDir[0], discDir[1], discDir[2]) || 1;
    sunMaterial.opacity = sunA * clamp01((discDir[1] / discLength + 0.04) * 9);
    sunDisc.visible = sunMaterial.opacity > 0.01;
    sunDisc.scale.set(discSize, discSize, 1);
    place(sunDisc, discDir, camera, 840);
    moonMaterial.opacity = moonA;
    moon.visible = moonA > 0.01;
    place(moon, MOON, camera, 840);
    cloudMaterial.opacity = cloudA;
    clouds.visible = cloudA > 0.01;
    bolt.visible = flash > 0.12;
    if (bolt.visible) {
      boltMaterial.opacity = Math.min(1, flash * 1.3);
      bolt.position.set(camera.x + boltX * 700, camera.y - 20, camera.z + boltZ * 700);
    }

    // Precipitation.
    const count = geometry.drawRange.count;
    const half = BOX / 2;
    const { wind, sway, fall } = spec;
    for (let i = 0; i < count; i += 1) {
      const s = seeds[i];
      const ix = i * 3;
      let x = positions[ix] + (wind + Math.sin(time * (0.8 + s) + s * 40) * sway) * dt;
      let y = positions[ix + 1] - fall * (0.7 + s * 0.6) * dt;
      let z = positions[ix + 2] + Math.cos(time * (0.6 + s) + s * 17) * sway * 0.6 * dt;
      if (y < 0) y += HEIGHT;
      else if (y > HEIGHT) y -= HEIGHT;
      // Keep the cloud of particles wrapped around the camera.
      if (x - camera.x > half) x -= BOX;
      else if (x - camera.x < -half) x += BOX;
      if (z - camera.z > half) z -= BOX;
      else if (z - camera.z < -half) z += BOX;
      if (Math.abs(x - camera.x) > BOX) x = camera.x + (s - 0.5) * BOX;
      if (Math.abs(z - camera.z) > BOX) z = camera.z + (((s * 7.3) % 1) - 0.5) * BOX;
      positions[ix] = x;
      positions[ix + 1] = y;
      positions[ix + 2] = z;
    }
    positionAttribute.needsUpdate = true;
    if (spec.streak) streak.rotation = Math.atan2(wind * rightX, fall);

    // Splashes: each one plays once where a drop lands, then moves on.
    const splashing = splashA * (shown === kind ? fade : 0);
    splashes.visible = splashing > 0.02;
    if (splashes.visible) {
      splashMaterial.opacity = Math.min(1, splashing * 0.9);
      const length = Math.hypot(forwardX, forwardZ) || 1;
      const aheadX = camera.x + (forwardX / length) * 12;
      const aheadZ = camera.z + (forwardZ / length) * 12;
      for (let i = 0; i < splashCount; i += 1) {
        let p = splashPhase[i] + dt * splashRate[i];
        if (p >= 1) {
          p -= Math.floor(p);
          splashPositions[i * 3] = aheadX + (rng() - 0.5) * 34;
          splashPositions[i * 3 + 2] = aheadZ + (rng() - 0.5) * 34;
        }
        splashPhase[i] = p;
        splashColors[i * 4 + 3] = (1 - p) * (1 - p);
      }
      splashPositionAttribute.needsUpdate = true;
      splashColorAttribute.needsUpdate = true;
    }
  }

  return api;
}
