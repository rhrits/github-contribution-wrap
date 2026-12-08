import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  RingGeometry,
  SphereGeometry,
  type BufferGeometry,
} from "three";
import { HANGAR_PAD, RUNWAY_OFFSET, RUNWAY_WIDTH, type Airfield, type WorldMap } from "../world-map";
import { MeshBuilder, color, mixHex, type Shared } from "./common";
import { box, merge, tinted } from "./life";
import { blobShadow, loft, rod, soften, tube, type Pt } from "./vehicles";

const CREAM = "#f3ecdd";
const GLASS = "#1d2740";
const TRIM = "#1b1b24";
const STEEL = "#7d828f";
const TYRE = "#15151c";
const PORT = "#ff3b30";
const STARBOARD = "#35e06f";

/** Height of the propeller shaft, and how far ahead of the centre it sits. */
const SHAFT_Y = 1.14;
const SHAFT_Z = 2.74;
const DIHEDRAL = 0.07;
const WING_Y = 0.98;

/** A flat panel turned about z (so a wing can rise toward its tip) before it is moved into place. */
function slab(w: number, h: number, d: number, x: number, y: number, z: number, hex: string, rz = 0) {
  const geometry = new BoxGeometry(w, h, d);
  if (rz) geometry.rotateZ(rz);
  return tinted(geometry.translate(x, y, z), hex);
}

function wheel(radius: number, width: number, x: number, y: number, z: number) {
  return tinted(new CylinderGeometry(radius, radius, width, 12).rotateZ(Math.PI / 2).translate(x, y, z), TYRE);
}

/** A small low-wing propeller plane, nose toward +z, wheels on y = 0. +x is the port (left) wing. */
function planeBody(accent: string, second: string): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const hull: Pt[] = [
    [-3.6, 1.42],
    [-1.2, 1.62],
    [1.2, 1.66],
    [2.25, 1.55],
    [2.55, 1.3],
    [2.55, 0.95],
    [2.2, 0.74],
    [0.2, 0.66],
    [-1.6, 0.82],
    [-3.6, 1.22],
  ];
  // Full width through the cabin, slimmer at the cowl, tapering to the tail.
  const half = (_y: number, z: number) => (z > 1.9 ? 0.46 : z > -0.8 ? 0.56 : Math.max(0.1, 0.56 - ((-0.8 - z) / 2.8) * 0.46));
  parts.push(loft(soften(hull, 0.16, true), half, CREAM));
  parts.push(
    loft(
      soften(
        [
          [-1.05, 1.6],
          [-0.55, 2.12],
          [0.45, 2.14],
          [1.2, 1.62],
        ],
        0.14,
      ),
      0.4,
      GLASS,
    ),
  );
  for (const side of [-1, 1]) {
    const rz = side * DIHEDRAL;
    const lift = (x: number) => WING_Y + DIHEDRAL * x;
    parts.push(box(0.03, 0.16, 2.5, side * 0.57, 1.2, 0.55, accent));
    parts.push(slab(4.6, 0.13, 1.5, side * 2.75, lift(2.75), 0.35, CREAM, rz));
    parts.push(slab(0.5, 0.14, 1.52, side * 3.6, lift(3.6), 0.35, second, rz));
    parts.push(slab(0.72, 0.14, 1.52, side * 4.72, lift(4.72), 0.35, accent, rz));
    parts.push(box(1.4, 0.1, 0.8, side * 0.85, 1.42, -3.15, CREAM));
    parts.push(box(0.3, 0.11, 0.82, side * 1.5, 1.42, -3.15, accent));
    parts.push(tube([side * 0.45, 0.8, 0.45], [side * 1.15, 0.36, 0.5], 0.05, STEEL));
    parts.push(wheel(0.32, 0.2, side * 1.2, 0.32, 0.5));
    parts.push(box(0.26, 0.2, 0.86, side * 1.2, 0.52, 0.5, accent));
  }
  parts.push(
    loft(
      soften(
        [
          [-3.72, 1.38],
          [-3.86, 2.56],
          [-3.3, 2.62],
          [-2.45, 1.52],
        ],
        0.1,
      ),
      0.05,
      accent,
    ),
  );
  parts.push(tube([0, 0.8, 1.9], [0, 0.27, 2.02], 0.045, STEEL));
  parts.push(wheel(0.26, 0.16, 0, 0.26, 2.02));
  parts.push(rod(0.36, 0.14, "z", 0, SHAFT_Y, 2.6, TRIM, 12));
  parts.push(tinted(new ConeGeometry(0.2, 0.46, 10).rotateX(Math.PI / 2).translate(0, SHAFT_Y, SHAFT_Z + 0.2), accent));
  parts.push(rod(0.05, 0.5, "z", 0.3, 0.86, 1.7, TRIM, 6));
  return merge(parts);
}

/** Wing-tip, tail and belly lamps. They are lit by raising the material's colour at night. */
function planeLamps(): BufferGeometry {
  const tip = WING_Y + DIHEDRAL * 5.08;
  return merge([box(0.12, 0.12, 0.3, 5.1, tip, 0.35, PORT), box(0.12, 0.12, 0.3, -5.1, tip, 0.35, STARBOARD), box(0.12, 0.12, 0.12, 0, 2.62, -3.6, "#ffffff"), box(0.16, 0.1, 0.16, 0, 0.64, 0, PORT)]);
}

/** A round canopy of alternating panels with its lines; the origin is at the jumper's feet. */
function chuteGeometry(accent: string): BufferGeometry {
  const gores = 10;
  const radius = 3.4;
  const spread = 1.15;
  const squash = 0.8;
  const rimY = 5.2;
  const rim = radius * Math.sin(spread);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < gores; i += 1) {
    const from = (i / gores) * Math.PI * 2;
    const panel = new SphereGeometry(radius, 1, 3, from, (Math.PI * 2) / gores, 0, spread);
    panel.scale(1, squash, 1).translate(0, rimY - radius * Math.cos(spread) * squash, 0);
    parts.push(tinted(panel, i % 2 ? accent : CREAM));
    const side = Math.cos(from) > 0 ? -0.24 : 0.24;
    parts.push(tube([-rim * Math.cos(from), rimY, rim * Math.sin(from)], [side, 1.5, 0], 0.016, TRIM, 4));
  }
  return merge(parts);
}

/** A striped wind cone hanging from the top of its pole; the pole is at the origin and the cone points along +z. */
function sockGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const bands = 4;
  for (let i = 0; i < bands; i += 1) {
    const r0 = 0.5 - i * 0.09;
    const r1 = 0.5 - (i + 1) * 0.09;
    parts.push(tinted(new CylinderGeometry(r1, r0, 0.7, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.45 + i * 0.7), i % 2 ? CREAM : "#ff7a2e"));
  }
  return merge(parts);
}

function easeOutBack(t: number) {
  const k = 1.4;
  const u = t - 1;
  return 1 + (k + 1) * u * u * u + k * u * u;
}

/**
 * Everything that flies: the plane the player takes up, the planes parked on every airfield, the parachute,
 * the landing ring, and the airfields themselves (tarmac, runway paint, hangar, wind sock, edge lights).
 */
export function createAircraft(shared: Shared, world: WorldMap) {
  const { palette, bin, reducedMotion, tier } = shared;
  const accent = palette.accents[0];
  const second = palette.accents[1] ?? palette.accents[0];
  const group = new Group();

  const bodyGeometry = planeBody(accent, second);
  const lampGeometry = planeLamps();
  const bladeGeometry = merge([box(0.15, 1.95, 0.05, 0, 0, 0, TRIM), box(0.2, 0.2, 0.12, 0, 0, 0, STEEL)]);
  const bodyMaterial = new MeshPhongMaterial({ vertexColors: true, specular: "#30303a", shininess: 40 });
  const trimMaterial = new MeshLambertMaterial({ vertexColors: true });
  const lampMaterial = new MeshBasicMaterial({ vertexColors: true });
  const discMaterial = new MeshBasicMaterial({ color: "#d9dde6", transparent: true, opacity: 0, depthWrite: false, side: DoubleSide, forceSinglePass: true });

  const makePlane = () => {
    const plane = new Group();
    plane.rotation.order = "YXZ";
    const blades = new Mesh(bladeGeometry, trimMaterial);
    blades.position.set(0, SHAFT_Y, SHAFT_Z);
    plane.add(new Mesh(bodyGeometry, bodyMaterial), new Mesh(lampGeometry, lampMaterial), blades);
    return { plane, blades };
  };

  // Airfields: one merged mesh of ground and buildings, one of lamps.
  const ground = new MeshBuilder();
  const lamps = new MeshBuilder();
  const concrete = color(palette.dark ? "#2e313c" : "#bdb9ae");
  const concreteSide = color(palette.dark ? "#22242d" : "#8f8b80");
  const asphalt = color(palette.dark ? "#15171d" : "#3d414c");
  const paint = color(palette.dark ? "#cfc9ba" : "#f6f0e2");
  const yellow = color("#ffd23f");
  const wall = mixHex(palette.dark ? "#4a4d5c" : "#e6dfd0", palette.bg, 0.15);
  const roof = color(accent);
  const door = color(palette.dark ? "#1c1e27" : "#4a4e5a");
  const lampWhite = color("#fff3c4");
  const lampGreen = color(STARBOARD);
  const lampRed = color(PORT);
  const sockGeometryShared = sockGeometry();
  const socks: Mesh[] = [];
  const parked: Group[] = [];

  for (const field of world.airfields) {
    const at = (u: number, v: number) => ({ x: field.ox + field.ux * u + field.vx * v, z: field.oz + field.uz * u + field.vz * v });
    const flat = (builder: MeshBuilder, u0: number, u1: number, v0: number, v1: number, y: number, tint: Color) => {
      const a = at(u0, v0);
      const b = at(u1, v1);
      builder.flat((a.x + b.x) / 2, (a.z + b.z) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.z - a.z) / 2, y, tint);
    };
    const block = (builder: MeshBuilder, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, side: Color, top: Color) => {
      const a = at(u0, v0);
      const b = at(u1, v1);
      builder.box((a.x + b.x) / 2, (a.z + b.z) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.z - a.z) / 2, y0, y1, side, top);
    };
    const length = field.length;
    const depth = field.depth;
    const mid = length / 2;
    const r0 = RUNWAY_OFFSET - RUNWAY_WIDTH / 2;
    const r1 = RUNWAY_OFFSET + RUNWAY_WIDTH / 2;

    block(ground, 0, length, 0, depth, -0.9, 0, concreteSide, concrete);
    block(ground, mid - 14, mid + 14, depth, depth + HANGAR_PAD, -0.9, 0, concreteSide, concrete);
    flat(ground, 3, length - 3, r0, r1, 0.03, asphalt);
    flat(ground, 3, length - 3, r0 + 0.5, r0 + 0.8, 0.05, paint);
    flat(ground, 3, length - 3, r1 - 0.8, r1 - 0.5, 0.05, paint);
    for (let u = 26; u < length - 26; u += 12) flat(ground, u, u + 6, RUNWAY_OFFSET - 0.25, RUNWAY_OFFSET + 0.25, 0.05, paint);
    for (let k = 0; k < 6; k += 1) {
      const v = r0 + 1.6 + k * ((RUNWAY_WIDTH - 3.2 - 1.2) / 5);
      flat(ground, 5, 11, v, v + 1.2, 0.05, paint);
      flat(ground, length - 11, length - 5, v, v + 1.2, 0.05, paint);
    }
    // A taxi line from the shore to the threshold, and a painted box where cars can wait.
    flat(ground, 15.8, 16.2, 0, r0, 0.05, yellow);
    flat(ground, 30, 42, 4, 4.3, 0.05, yellow);
    flat(ground, 30, 42, 11.7, 12, 0.05, yellow);
    flat(ground, 30, 30.3, 4, 12, 0.05, yellow);
    flat(ground, 41.7, 42, 4, 12, 0.05, yellow);

    // Hangar on its own pad beyond the strip, doors facing the runway.
    const h0 = depth + 1.5;
    const h1 = depth + HANGAR_PAD - 1.5;
    block(ground, mid - 11, mid + 11, h0, h1, 0, 5.4, wall, wall);
    const centre = at(mid, (h0 + h1) / 2);
    const alongX = field.ux !== 0;
    ground.gable(centre.x, centre.z, alongX ? 11.6 : (h1 - h0) / 2 + 0.6, alongX ? (h1 - h0) / 2 + 0.6 : 11.6, 5.4, 2.6, alongX, roof, wall);
    const face = at(mid, h0 - 0.06);
    ground.wall(face.x, 2.3, face.z, -field.vx, -field.vz, 15, 4.6, null, door);
    const band = at(mid, h0 - 0.08);
    ground.wall(band.x, 5, band.z, -field.vx, -field.vz, 22, 0.5, null, roof);

    for (let u = 3; u <= length - 3; u += 14) {
      const end = u < 10 || u > length - 10;
      for (const v of [r0 - 0.6, r1 + 0.6]) {
        const tint = end ? (u < 10 ? lampGreen : lampRed) : lampWhite;
        block(lamps, u - 0.18, u + 0.18, v - 0.18, v + 0.18, 0, 0.34, tint, tint);
      }
    }

    const pole = at(length - 9, 7);
    block(ground, length - 9.08, length - 8.92, 6.92, 7.08, 0, 6.3, concreteSide, concreteSide);
    const sock = new Mesh(sockGeometryShared, trimMaterial);
    sock.position.set(pole.x, 6, pole.z);
    sock.rotation.y = field.heading + 0.6;
    socks.push(sock);
    group.add(sock);

    const { plane } = makePlane();
    plane.position.set(field.x, 0, field.z);
    plane.rotation.y = field.heading;
    parked.push(plane);
    group.add(plane);
  }

  const lampFieldMaterial = new MeshBasicMaterial({ vertexColors: true });
  if (!ground.empty) {
    const groundMesh = new Mesh(ground.build(true), new MeshLambertMaterial({ vertexColors: true }));
    const lampMesh = new Mesh(lamps.build(true), lampFieldMaterial);
    groundMesh.frustumCulled = false;
    lampMesh.frustumCulled = false;
    group.add(groundMesh, lampMesh);
  }

  // The plane the player flies.
  const flown = makePlane();
  const craft = flown.plane;
  const disc = new Mesh(new CircleGeometry(1, tier === "low" ? 14 : 22), discMaterial);
  disc.position.set(0, SHAFT_Y, SHAFT_Z + 0.02);
  craft.add(disc);
  craft.visible = false;

  const chute = new Group();
  chute.rotation.order = "YXZ";
  chute.add(new Mesh(chuteGeometry(accent), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, flatShading: true })));
  chute.visible = false;

  const ringMaterial = new MeshBasicMaterial({ color: color(accent), transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true });
  const beamMaterial = new MeshBasicMaterial({ color: color(accent), transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false });
  const ring = new Group();
  const hoop = new Mesh(new RingGeometry(6.3, 7.5, 40).rotateX(-Math.PI / 2), ringMaterial);
  hoop.position.y = 0.14;
  const dot = new Mesh(new CircleGeometry(1.2, 20).rotateX(-Math.PI / 2), ringMaterial);
  dot.position.y = 0.14;
  const beam = new Mesh(new CylinderGeometry(7.4, 7.4, 90, 28, 1, true).translate(0, 45, 0), beamMaterial);
  ring.add(hoop, dot, beam);
  ring.visible = false;

  group.add(craft, chute, ring);
  bin.add(bodyGeometry);
  bin.add(lampGeometry);
  bin.add(bladeGeometry);
  bin.add(sockGeometryShared);
  bin.add(lampFieldMaterial);
  bin.addTree(group);

  // Soft shadows on the ground under the plane and under the canopy.
  const craftShadow = blobShadow(9, 7.5);
  const chuteShadow = blobShadow(5, 5);
  bin.add({ dispose: craftShadow.dispose });
  bin.add({ dispose: chuteShadow.dispose });
  const craftShadowMaterial = craftShadow.mesh.material as MeshBasicMaterial;
  const chuteShadowMaterial = chuteShadow.mesh.material as MeshBasicMaterial;
  craftShadow.mesh.visible = false;
  chuteShadow.mesh.visible = false;
  craftShadow.mesh.rotation.order = "YXZ";
  group.add(craftShadow.mesh, chuteShadow.mesh);

  let spin = 0;
  let lit = false;
  let rev = 0;

  return {
    group,
    /** Shows the player's plane at a pose. `pitch` lifts the nose, `bank` drops the starboard wing. */
    placeCraft(x: number, y: number, z: number, heading: number, pitch: number, bank: number) {
      craft.visible = true;
      craft.position.set(x, y, z);
      craft.rotation.set(-pitch, heading, bank);
      // The shadow shrinks and fades as the plane climbs away from it.
      const shrink = 1 / (1 + y / 45);
      craftShadow.mesh.visible = y < 210;
      craftShadow.mesh.position.set(x, 0.06, z);
      craftShadow.mesh.rotation.y = heading;
      craftShadow.mesh.scale.setScalar(0.35 + 0.65 * shrink);
      craftShadowMaterial.opacity = 0.25 + 0.75 * shrink;
    },
    hideCraft() {
      craft.visible = false;
      craftShadow.mesh.visible = false;
    },
    /** Shows or hides the plane parked on airfield `index`. */
    park(index: number, shown: boolean) {
      const plane = parked[index];
      if (plane) plane.visible = shown;
    },
    /** The canopy over a jumper whose feet are at (x, y, z). `open` runs 0 to 1 as it fills with air. */
    placeChute(x: number, y: number, z: number, heading: number, bank: number, open: number) {
      const t = Math.max(0, Math.min(1, open));
      const wide = reducedMotion ? t : Math.max(0.05, easeOutBack(t));
      chute.visible = t > 0;
      chute.position.set(x, y, z);
      chute.rotation.set(0, heading, bank);
      chute.scale.set(wide, 0.55 + 0.45 * t, wide);
      const shrink = 1 / (1 + y / 30);
      chuteShadow.mesh.visible = t > 0;
      chuteShadow.mesh.position.set(x, 0.07, z);
      chuteShadow.mesh.scale.setScalar(0.3 + 0.7 * shrink);
      chuteShadowMaterial.opacity = 0.2 + 0.8 * shrink;
    },
    hideChute() {
      chute.visible = false;
      chuteShadow.mesh.visible = false;
    },
    placeRing(x: number, z: number) {
      ring.visible = true;
      ring.position.set(x, 0, z);
    },
    hideRing() {
      ring.visible = false;
    },
    /** Navigation lights on the planes and lamps along the runways, for dusk and night. */
    setLights(on: boolean) {
      lit = on;
      lampFieldMaterial.color.setScalar(on ? 1 : 0.3);
    },
    /** `power` is 0 (engine off) to 1 (full throttle) for the player's plane. */
    update(dt: number, time: number, power: number) {
      rev += (Math.max(0, Math.min(1, power)) - rev) * Math.min(1, dt * 2.5);
      spin += dt * rev * 46;
      flown.blades.rotation.z = spin;
      // Past a certain speed the blades blur into a disc.
      flown.blades.visible = rev < 0.75;
      discMaterial.opacity = rev < 0.3 ? 0 : Math.min(0.26, (rev - 0.3) * 0.5);
      disc.visible = discMaterial.opacity > 0;
      // At night the lamps hold a steady glow with a short flash every beat.
      const flash = time % 1.2 < 0.12;
      lampMaterial.color.setScalar(lit ? (flash || reducedMotion ? 1 : 0.62) : 0.28);
      if (ring.visible && !reducedMotion) {
        const pulse = 1 + Math.sin(time * 3.2) * 0.05;
        hoop.scale.set(pulse, 1, pulse);
        dot.scale.set(2 - pulse, 1, 2 - pulse);
      }
      if (!reducedMotion) {
        for (let i = 0; i < socks.length; i += 1) {
          const sock = socks[i];
          sock.rotation.y = world.airfields[i].heading + 0.6 + Math.sin(time * 0.7 + i) * 0.22;
          sock.rotation.x = 0.12 + Math.sin(time * 2.3 + i * 2) * 0.05;
        }
      }
    },
  };
}

export type Aircraft = ReturnType<typeof createAircraft>;
export type { Airfield };
