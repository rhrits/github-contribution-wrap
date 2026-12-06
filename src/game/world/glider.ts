import {
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { color, type Shared } from "./common";
import { haloMaterial } from "./items";

function merged(shared: Shared, parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)));
  for (const part of parts) part.dispose();
  return shared.bin.add(geometry ?? new BoxGeometry(0.1, 0.1, 0.1));
}

function blobTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    gradient.addColorStop(0, "rgba(255,255,255,0.8)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export type GliderWorld = {
  /** Positioned and yawed by the engine. */
  root: Group;
  /** Banks and pitches inside the root. */
  body: Group;
  shadow: Mesh;
  /** Local thruster exhaust points (in body space). */
  exhausts: Vector3[];
  setThrust(level: number): void;
  mote: Group;
  moteBody: Group;
};

/** The Kiln Glider: a glazed-ceramic hover sled with two kiln thrusters, plus Mote the cloud. */
export function createGlider(shared: Shared): GliderWorld {
  const { bin, palette } = shared;
  const root = new Group();
  const body = new Group();
  body.scale.setScalar(1.25);
  root.add(body);
  const toon = (hex: string, emissive?: string, intensity = 0) =>
    bin.add(new MeshToonMaterial({ color: color(hex), gradientMap: shared.ramp, emissive: emissive ? color(emissive) : 0x000000, emissiveIntensity: intensity }));

  const hull = new CapsuleGeometry(0.42, 1.3, 4, 12).rotateX(Math.PI / 2).scale(1.25, 0.72, 1);
  const deck = new BoxGeometry(1.05, 0.12, 1.2).translate(0, 0.22, 0.25);
  body.add(new Mesh(merged(shared, [hull, deck]), toon(palette.dark ? "#F3ECDD" : "#F6EFE2")));

  const nose = new ConeGeometry(0.3, 0.75, 12).rotateX(-Math.PI / 2).translate(0, -0.02, -1.25);
  const fin = new BoxGeometry(0.07, 0.55, 0.6).translate(0, 0.5, 0.7);
  const wings = new BoxGeometry(2.1, 0.07, 0.55).translate(0, -0.12, 0.35);
  const stripe = new BoxGeometry(0.9, 0.02, 0.18).translate(0, 0.29, -0.15);
  body.add(new Mesh(merged(shared, [nose, fin, wings, stripe]), toon(palette.accents[0], palette.accents[0], 0.15)));

  const leftThruster = new CylinderGeometry(0.2, 0.25, 0.95, 12).rotateX(Math.PI / 2).translate(-0.82, -0.08, 0.32);
  const rightThruster = new CylinderGeometry(0.2, 0.25, 0.95, 12).rotateX(Math.PI / 2).translate(0.82, -0.08, 0.32);
  body.add(new Mesh(merged(shared, [leftThruster, rightThruster]), toon("#2B2236")));

  const canopy = new SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.9, 1.4).translate(0, 0.24, -0.3);
  body.add(new Mesh(bin.add(canopy), toon(palette.accents[2], palette.accents[2], 0.25)));

  const coreMaterial = bin.add(new MeshBasicMaterial({ color: color(palette.fire[1]) }));
  const cores = merged(shared, [
    new CylinderGeometry(0.15, 0.15, 0.05, 12).rotateX(Math.PI / 2).translate(-0.82, -0.08, 0.81),
    new CylinderGeometry(0.15, 0.15, 0.05, 12).rotateX(Math.PI / 2).translate(0.82, -0.08, 0.81),
  ]);
  body.add(new Mesh(cores, coreMaterial));

  const exhausts = [new Vector3(-0.82, -0.08, 0.9), new Vector3(0.82, -0.08, 0.9)];
  const glow = new InstancedMesh(bin.add(new PlaneGeometry(1, 1)), haloMaterial(shared, 1.1), 2);
  glow.setColorAt(0, color(palette.fire[2]));
  glow.setColorAt(1, color(palette.fire[2]));
  glow.frustumCulled = false;
  body.add(glow);
  const m = new Matrix4();
  const setThrust = (level: number) => {
    const size = 1 + level * 1.2;
    exhausts.forEach((e, i) => glow.setMatrixAt(i, m.makeScale(size, size, size).setPosition(e.x, e.y, e.z + 0.15)));
    glow.instanceMatrix.needsUpdate = true;
  };
  setThrust(0.3);
  if (glow.instanceColor) glow.instanceColor.needsUpdate = true;

  const shadow = new Mesh(
    bin.add(new PlaneGeometry(2.6, 3.4).rotateX(-Math.PI / 2)),
    bin.add(new MeshBasicMaterial({ map: bin.add(blobTexture()), color: color("#0E0915"), transparent: true, depthWrite: false, opacity: 0.6 })),
  );
  shadow.renderOrder = 1;

  // Mote: a sleepy cloud puff with closed-eye arcs and blush.
  const mote = new Group();
  const moteBody = new Group();
  mote.add(moteBody);
  const puffParts = [
    new IcosahedronGeometry(0.55, 1),
    new IcosahedronGeometry(0.42, 1).translate(-0.5, -0.1, 0.05),
    new IcosahedronGeometry(0.4, 1).translate(0.5, -0.08, 0.02),
    new IcosahedronGeometry(0.34, 1).translate(0.2, 0.36, -0.05),
    new IcosahedronGeometry(0.3, 1).translate(-0.25, 0.32, 0.0),
  ];
  moteBody.add(new Mesh(merged(shared, puffParts), toon("#F7F1F6", "#FFE9F1", 0.25)));
  const face = merged(shared, [
    new BoxGeometry(0.16, 0.035, 0.04).translate(-0.17, 0.04, 0.53),
    new BoxGeometry(0.16, 0.035, 0.04).translate(0.17, 0.04, 0.53),
    new BoxGeometry(0.08, 0.03, 0.04).translate(0, -0.12, 0.54),
  ]);
  moteBody.add(new Mesh(face, toon("#3A2C44")));
  const blush = merged(shared, [
    new SphereGeometry(0.07, 8, 6).scale(1.4, 0.7, 0.4).translate(-0.3, -0.06, 0.5),
    new SphereGeometry(0.07, 8, 6).scale(1.4, 0.7, 0.4).translate(0.3, -0.06, 0.5),
  ]);
  moteBody.add(new Mesh(blush, bin.add(new MeshBasicMaterial({ color: color(palette.accents[1]) }))));

  return { root, body, shadow, exhausts, setThrust, mote, moteBody };
}
