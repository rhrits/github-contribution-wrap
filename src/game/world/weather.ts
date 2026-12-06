import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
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
  type Scene,
  type Vector3,
} from "three";
import { mulberry32 } from "@/engine/rng";
import { color, type Season, type Shared } from "./common";

type SeasonSpec = {
  top: string;
  horizon: string;
  sun: number;
  hemi: number;
  /** Share of the particle budget in use. */
  density: number;
  colors: string[];
  size: number;
  fall: number;
  sway: number;
  wind: number;
  streak: boolean;
  glow: boolean;
  fog: number;
};

const SPECS: Record<Season, SeasonSpec> = {
  snow: { top: "#8ea2c6", horizon: "#e3eaf2", sun: 1.5, hemi: 2.1, density: 1, colors: ["#ffffff", "#eef4fb"], size: 0.3, fall: 2.6, sway: 0.9, wind: 0.6, streak: false, glow: false, fog: 0.85 },
  petals: { top: "#78b4ea", horizon: "#fbe0ea", sun: 2, hemi: 1.9, density: 0.45, colors: ["#ffc2dc", "#ff9cc4", "#fff0f5"], size: 0.34, fall: 1.4, sway: 1.7, wind: 1.2, streak: false, glow: false, fog: 1 },
  sun: { top: "#3f9be6", horizon: "#fdebc8", sun: 2.4, hemi: 1.9, density: 0.22, colors: ["#fff1a8", "#ffffff"], size: 0.2, fall: -0.35, sway: 1, wind: 0.3, streak: false, glow: true, fog: 1.1 },
  rain: { top: "#465064", horizon: "#939faf", sun: 1, hemi: 1.9, density: 1, colors: ["#d5e6ff", "#b9cfee"], size: 0.95, fall: 30, sway: 0, wind: 2.5, streak: true, glow: false, fog: 0.7 },
  leaves: { top: "#7289b8", horizon: "#f7d2a4", sun: 2, hemi: 1.8, density: 0.45, colors: ["#e2852b", "#c7462f", "#f2c14e"], size: 0.4, fall: 2, sway: 1.9, wind: 1.5, streak: false, glow: false, fog: 1 },
};

const BOX = 56;
const HEIGHT = 26;

function spriteTexture(streak: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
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

/** Sky, light and one particle system that plays snow, petals, pollen, rain or leaves. */
export function createWeather(shared: Shared, scene: Scene, fogFar: number) {
  const { bin, tier, reducedMotion, palette, seed } = shared;
  const budget = Math.round((tier === "low" ? 320 : 800) * (reducedMotion ? 0.3 : 1));
  const rng = mulberry32(seed ^ 0x3c6e);
  const night = palette.dark;

  const fog = new Fog(0xffffff, fogFar * 0.3, fogFar);
  scene.fog = fog;
  const hemi = new HemisphereLight(0xffffff, 0x8a8f9c, 1.9);
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(0.5, 0.9, 0.35);
  scene.add(hemi, sun);

  const dome = new Mesh(new SphereGeometry(900, 20, 10), new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  const domePositions = dome.geometry.getAttribute("position");
  const domeColors = new Float32BufferAttribute(new Float32Array(domePositions.count * 3), 3);
  dome.geometry.setAttribute("color", domeColors);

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
  const material = new PointsMaterial({ size: 0.3, map: dot, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true, alphaTest: 0.02 });
  const points = new Points(geometry, material);
  points.frustumCulled = false;

  const group = new Group();
  group.add(dome, points);
  bin.addTree(group);

  let season: Season | null = null;
  let pending: Season | null = null;
  let spec = SPECS.sun;
  let fade = 0;
  const top = new Color();
  const horizon = new Color();
  const wantTop = new Color();
  const wantHorizon = new Color();
  const tint = new Color();
  let lightSun = 2;
  let lightHemi = 1.9;
  let fogScale = 1;
  let primed = false;

  const paintDome = () => {
    for (let i = 0; i < domePositions.count; i += 1) {
      const t = Math.max(0, Math.min(1, (domePositions.getY(i) / 900) * 1.7));
      tint.copy(horizon).lerp(top, t);
      domeColors.setXYZ(i, tint.r, tint.g, tint.b);
    }
    domeColors.needsUpdate = true;
  };

  const apply = (next: Season) => {
    season = next;
    spec = SPECS[next];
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
    wantTop.copy(color(spec.top));
    wantHorizon.copy(color(spec.horizon));
    if (night) {
      // Dark palettes play the same seasons at night.
      wantTop.multiplyScalar(0.16).lerp(color(palette.bg), 0.5);
      wantHorizon.multiplyScalar(0.3).lerp(color(palette.bgShade), 0.4);
    }
  };

  const setSeason = (next: Season) => {
    if (next === season || next === pending) return;
    if (season === null) apply(next);
    else pending = next;
  };

  const update = (dt: number, time: number, camera: Vector3) => {
    if (pending) {
      fade = Math.max(0, fade - dt * 2.2);
      if (fade === 0) {
        apply(pending);
        pending = null;
      }
    } else {
      fade = Math.min(1, fade + dt * 1.4);
    }
    material.opacity = fade * (spec.streak ? 0.6 : 0.95);

    const k = primed ? 1 - Math.exp(-dt * 1.6) : 1;
    primed = true;
    top.lerp(wantTop, k);
    horizon.lerp(wantHorizon, k);
    lightSun += ((night ? spec.sun * 0.55 : spec.sun) - lightSun) * k;
    lightHemi += ((night ? spec.hemi * 0.7 : spec.hemi) - lightHemi) * k;
    fogScale += (spec.fog - fogScale) * k;
    paintDome();
    fog.color.copy(horizon);
    fog.far = fogFar * fogScale;
    fog.near = fog.far * 0.3;
    sun.intensity = lightSun;
    hemi.intensity = lightHemi;
    hemi.color.copy(horizon).lerp(tint.set(0xffffff), 0.6);
    dome.position.copy(camera);

    const count = geometry.drawRange.count;
    const half = BOX / 2;
    for (let i = 0; i < count; i += 1) {
      const s = seeds[i];
      const ix = i * 3;
      let x = positions[ix] + (spec.wind + Math.sin(time * (0.8 + s) + s * 40) * spec.sway) * dt;
      let y = positions[ix + 1] - spec.fall * (0.7 + s * 0.6) * dt;
      let z = positions[ix + 2] + Math.cos(time * (0.6 + s) + s * 17) * spec.sway * 0.6 * dt;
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
  };

  return { group, fog, setSeason, update };
}
