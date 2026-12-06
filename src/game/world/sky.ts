import {
  BackSide,
  Color,
  ConeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshToonMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { mulberry32 } from "@/engine/rng";
import { frameAt, type TrackFrame } from "../track";
import { color, type Shared, type SkyColors } from "./common";

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = clip.xyww;
}`;

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uGlow;
uniform vec3 uSunDir;
uniform float uFlash;
uniform float uAurora;
uniform float uTime;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 0.6, h));
  col = mix(col, uGround, smoothstep(0.0, -0.3, h));
  float sun = max(dot(dir, normalize(uSunDir)), 0.0);
  col += uGlow * (pow(sun, 28.0) * 0.9 + pow(sun, 5.0) * 0.22);
  float az = atan(dir.x, dir.z);
  float band = sin(az * 3.0 + uTime * 0.15 + sin(az * 7.0 + uTime * 0.3) * 0.6);
  float curtain = smoothstep(0.12, 0.3, h) * (1.0 - smoothstep(0.35, 0.7, h)) * smoothstep(0.2, 1.0, band);
  col += uAurora * curtain * vec3(0.25, 0.85, 0.6);
  col = mix(col, vec3(1.0, 0.96, 0.9), uFlash * (0.35 + 0.35 * max(h, 0.0)));
  // Riso grain: a whisper of noise to break gradient banding on 8-bit panels.
  col += (hash(gl_FragCoord.xy) - 0.5) * 0.012;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const SEA_VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const SEA_FRAGMENT = /* glsl */ `
uniform vec3 uCloud;
uniform vec3 uHorizon;
uniform vec3 uCamera;
uniform float uTime;
uniform float uFar;
varying vec3 vWorld;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 p = vWorld.xz * 0.012 + vec2(uTime * 0.01, uTime * 0.004);
  float n = noise(p) * 0.65 + noise(p * 2.7 + 3.1) * 0.35;
  float bands = floor(n * 4.0) / 3.0;
  vec3 col = mix(uCloud * 0.62, uCloud, bands);
  float dist = length(vWorld.xz - uCamera.xz);
  col = mix(col, uHorizon, smoothstep(uFar * 0.35, uFar, dist));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export type SkyWorld = {
  group: Group;
  isle: Group;
  isleAnchor: Vector3;
  setColors(colors: SkyColors, flash: number, aurora: number): void;
  follow(camera: Vector3): void;
  setSeaFar(far: number): void;
};

/** Sky dome, the cloud sea below the road, drifting cloud puffs and Commit Isle at the finish. */
export function createSky(shared: Shared): SkyWorld {
  const { bin, plan, tier, palette } = shared;
  const group = new Group();

  const skyMaterial = bin.add(
    new ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new Color() },
        uHorizon: { value: new Color() },
        uGround: { value: new Color() },
        uGlow: { value: new Color() },
        uSunDir: { value: new Vector3(0.35, 0.12, -1) },
        uFlash: { value: 0 },
        uAurora: { value: 0 },
        uTime: shared.time,
      },
    }),
  );
  const sky = new Mesh(bin.add(new SphereGeometry(500, 32, 16)), skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  group.add(sky);

  const seaMaterial = bin.add(
    new ShaderMaterial({
      vertexShader: SEA_VERTEX,
      fragmentShader: SEA_FRAGMENT,
      uniforms: {
        uCloud: { value: new Color() },
        uHorizon: { value: new Color() },
        uCamera: { value: new Vector3() },
        uTime: shared.time,
        uFar: { value: 600 },
      },
    }),
  );
  const seaGeometry = bin.add(new PlaneGeometry(1600, 1600, 1, 1));
  seaGeometry.rotateX(-Math.PI / 2);
  const sea = new Mesh(seaGeometry, seaMaterial);
  sea.position.y = -22;
  sea.frustumCulled = false;
  group.add(sea);

  // Puffs drifting between the road and the sea.
  const rng = mulberry32(plan.seed ^ 0x51f15e);
  const puffCount = tier === "low" ? 110 : 230;
  const puffGeometry = bin.add(new IcosahedronGeometry(1, 1));
  const puffMaterial = bin.add(new MeshToonMaterial({ color: 0xffffff, gradientMap: shared.ramp }));
  const puffs = new InstancedMesh(puffGeometry, puffMaterial, puffCount);
  const frame: TrackFrame = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const m = new Matrix4();
  const q = new Quaternion();
  const scale = new Vector3();
  const pos = new Vector3();
  for (let i = 0; i < puffCount; i += 1) {
    const s = rng() * (plan.length + 120) - 60;
    frameAt(plan, s, frame);
    const side = rng() < 0.5 ? -1 : 1;
    const lat = side * (16 + rng() * 70);
    pos.set(frame.x + Math.cos(frame.heading) * lat, frame.y - 10 - rng() * 8, frame.z + Math.sin(frame.heading) * lat);
    const size = 5 + rng() * 10;
    scale.set(size, size * (0.3 + rng() * 0.15), size * (0.7 + rng() * 0.5));
    q.setFromAxisAngle(new Vector3(0, 1, 0), rng() * Math.PI);
    puffs.setMatrixAt(i, m.compose(pos, q, scale));
  }
  puffs.instanceMatrix.needsUpdate = true;
  puffs.computeBoundingSphere();
  group.add(puffs);

  // Commit Isle: a basalt cone with a glowing kiln crater beyond the last day.
  const end = frameAt(plan, plan.length, { x: 0, y: 0, z: 0, heading: 0, pitch: 0 });
  const forward = new Vector3(Math.sin(end.heading), 0, -Math.cos(end.heading));
  const isleAnchor = new Vector3(end.x, end.y - 12, end.z).addScaledVector(forward, 230);
  const isle = new Group();
  const coneGeometry = bin.add(new ConeGeometry(95, 96, 11, 3));
  const cone = new Mesh(coneGeometry, bin.add(new MeshToonMaterial({ color: color("#3B2B3A"), gradientMap: shared.ramp })));
  cone.position.y = 0;
  const crater = new Mesh(
    bin.add(new TorusGeometry(13, 3.4, 6, 20)),
    bin.add(new MeshToonMaterial({ color: color(palette.fire[2]), emissive: color(palette.fire[1]), emissiveIntensity: 1.4, gradientMap: shared.ramp })),
  );
  crater.rotation.x = Math.PI / 2;
  crater.position.y = 44;
  const lowerGeometry = bin.add(new ConeGeometry(70, 46, 9, 1));
  lowerGeometry.rotateX(Math.PI);
  const underside = new Mesh(lowerGeometry, cone.material);
  underside.position.y = -70;
  isle.add(cone, crater, underside);
  isle.position.copy(isleAnchor);
  group.add(isle);

  return {
    group,
    isle,
    isleAnchor,
    setColors(colors, flash, aurora) {
      const u = skyMaterial.uniforms;
      (u.uTop.value as Color).copy(colors.top);
      (u.uHorizon.value as Color).copy(colors.horizon);
      (u.uGround.value as Color).copy(colors.ground);
      (u.uGlow.value as Color).copy(colors.glow);
      u.uFlash.value = flash;
      u.uAurora.value = aurora;
      (seaMaterial.uniforms.uCloud.value as Color).copy(colors.cloud);
      (seaMaterial.uniforms.uHorizon.value as Color).copy(colors.horizon);
      puffMaterial.color.copy(colors.cloud);
    },
    follow(camera) {
      sky.position.copy(camera);
      sea.position.x = camera.x;
      sea.position.z = camera.z;
      (seaMaterial.uniforms.uCamera.value as Vector3).copy(camera);
    },
    setSeaFar(far) {
      seaMaterial.uniforms.uFar.value = far;
    },
  };
}
