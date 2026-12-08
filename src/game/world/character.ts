import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3 } from "three";
import type { Character } from "../loadout";
import { box, merge, tinted } from "./life";
import { blobShadow, loft, rod, soften, tube } from "./vehicles";

/**
 * "guard", "jab", "hook" and "block" are the boxing stances. For "jab" and "hook", `phase` is the swing
 * (-1 drawn back … 1 fully thrown, 0 at rest) instead of distance walked.
 */
export type Pose = "idle" | "walk" | "run" | "sit" | "drive" | "aim" | "hurt" | "cheer" | "guard" | "jab" | "hook" | "block";

export type CharacterModel = {
  group: Group;
  /** Poses the limbs. `phase` advances with distance walked. */
  animate(pose: Pose, phase: number, still: boolean): void;
  /** Shows or hides the zapper in the right hand. */
  setArmed(on: boolean): void;
  setShadow(visible: boolean): void;
  dispose(): void;
};

/** Height of the hip joint. A seated rider's hips rest 0.1 m above the seat the engine places them on. */
const HIP = 0.86;
const THIGH = 0.4;
const UPPER_ARM = 0.27;
/** Shoulder joints, in the chest's frame (which starts at the waist, 0.1 m above the hips). */
const SHOULDER_X = 0.27;
const SHOULDER_Y = 0.43;
/** The ground, seen from the knee joint. */
const FLOOR = 0.02 + THIGH - HIP;
/** The head is modelled 0.32 m tall and drawn a little smaller, so the figure is about six heads high. */
const HEAD_SCALE = 0.9;
const SOLE = "#ece5d6";
const INK = "#1c1a22";
const PAPER = "#f6f1e6";
const STEEL = "#c3c8d2";

const scratch = new Color();
const WHITE = new Color("#ffffff");
const UP = new Vector3(0, 1, 0);

function shade(hex: string, factor: number) {
  return `#${scratch.set(hex).multiplyScalar(factor).getHexString()}`;
}

/** Mixes a colour toward white. */
function lift(hex: string, amount: number) {
  return `#${scratch.set(hex).lerp(WHITE, amount).getHexString()}`;
}

/** Cream for print on dark cloth, soot on light cloth. */
function contrast(hex: string) {
  scratch.set(hex);
  return scratch.r * 0.3 + scratch.g * 0.59 + scratch.b * 0.11 > 0.4 ? "#262633" : PAPER;
}

/** One cross-section of a body part: height, half width, half depth and how far its centre sits forward. */
type Ring = readonly [y: number, rx: number, rz: number, zc?: number];

/** A smooth elliptical tube through `rings`, listed bottom to top and capped at both ends. */
function shell(rings: readonly Ring[], hex: string, sides = 10, x = 0, z = 0): BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  const loop = (ring: Ring) => {
    for (let k = 0; k < sides; k += 1) {
      const a = (k / sides) * Math.PI * 2;
      positions.push(x + Math.sin(a) * ring[1], ring[0], z + (ring[3] ?? 0) + Math.cos(a) * ring[2]);
    }
  };
  for (const ring of rings) loop(ring);
  for (let i = 0; i < rings.length - 1; i += 1) {
    for (let k = 0; k < sides; k += 1) {
      const a = i * sides + k;
      const b = i * sides + ((k + 1) % sides);
      index.push(a, b, b + sides, a, b + sides, a + sides);
    }
  }
  // The caps get their own vertices, so their flat normals do not round off the rim.
  const cap = (ring: Ring, up: boolean) => {
    const first = positions.length / 3;
    loop(ring);
    positions.push(x, ring[0], z + (ring[3] ?? 0));
    for (let k = 0; k < sides; k += 1) {
      const a = first + k;
      const b = first + ((k + 1) % sides);
      if (up) index.push(first + sides, a, b);
      else index.push(first + sides, b, a);
    }
  };
  cap(rings[0], false);
  cap(rings[rings.length - 1], true);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  // Same attribute set as the box and cylinder parts it is merged with.
  geometry.setAttribute("uv", new Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return tinted(geometry, hex);
}

/** A limb segment hanging from `top`, `length` long, narrowing to `end` times its radius. */
function limb(x: number, top: number, length: number, rx: number, rz: number, end: number, hex: string, sides = 8) {
  return shell(
    [
      [top - length, rx * end, rz * end],
      [top, rx, rz],
    ],
    hex,
    sides,
    x,
  );
}

function ball(rx: number, ry: number, rz: number, x: number, y: number, z: number, hex: string) {
  return tinted(new SphereGeometry(1, 7, 5).scale(rx, ry, rz).translate(x, y, z), hex);
}

type Point = readonly [x: number, y: number, z: number];

/** A flat strip of cloth `w` wide and `t` thick from `a` up to `b`. */
function slat(w: number, t: number, a: Point, b: Point, hex: string) {
  const dir = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const geometry = new BoxGeometry(w, dir.length(), t);
  geometry.applyQuaternion(new Quaternion().setFromUnitVectors(UP, dir.normalize()));
  return tinted(geometry.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex);
}

/** The chest and belly without a hem, in the chest's frame: waist, ribs, shoulders, collarbone, neck. */
const TRUNK: readonly Ring[] = [
  [0.06, 0.172, 0.118, 0],
  [0.3, 0.214, 0.134, 0.006],
  [0.42, 0.222, 0.122, 0],
  [0.485, 0.15, 0.095, -0.006],
  [0.515, 0.07, 0.065, -0.006],
];

type Trunk = ReturnType<typeof trunkOf>;

/**
 * The torso of a top that ends at `hem` and stands `grow` metres off the body, with helpers that lay
 * details on its curved surface (`side` 1 is the chest, -1 the back).
 */
function trunkOf(hem: number, grow: number) {
  const rings: Ring[] = [[hem, 0.186 + grow, 0.13 + grow, 0], ...TRUNK.map((ring, i): Ring => [ring[0], ring[1] + grow * (i < 3 ? 1 : i === 3 ? 0.6 : 0.3), ring[2] + grow * (i < 3 ? 1 : i === 3 ? 0.6 : 0.3), ring[3]])];
  const at = (y: number): [rx: number, rz: number, zc: number] => {
    let i = 0;
    while (i < rings.length - 2 && y > rings[i + 1][0]) i += 1;
    const a = rings[i];
    const b = rings[i + 1];
    const t = Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0])));
    return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, (a[3] ?? 0) + ((b[3] ?? 0) - (a[3] ?? 0)) * t];
  };
  const surface = (x: number, y: number, side = 1) => {
    const [rx, rz, zc] = at(y);
    return zc + side * rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
  };
  /** The ring heights strictly between two heights, so a detail can bend where the trunk does. */
  const between = (y0: number, y1: number) => rings.map((ring) => ring[0]).filter((y) => y > y0 + 0.01 && y < y1 - 0.01);
  return {
    at,
    surface,
    body: (hex: string) => shell(rings, hex, 12),
    /** A strip lying on the surface from (x0, y0) up to (x1, y1), its face `out` proud of the cloth. */
    strip(w: number, x0: number, y0: number, x1: number, y1: number, out: number, hex: string, side = 1, t = 0.012): BufferGeometry[] {
      const stops = [y0, ...between(y0, y1), y1];
      const point = (y: number): Point => {
        const x = x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
        return [x, y, surface(x, y, side) + side * (out - t / 2)];
      };
      return stops.slice(1).map((y, i) => slat(w, t, point(stops[i]), point(y), hex));
    },
    /** A hoop around the trunk between two heights. */
    band(y0: number, y1: number, out: number, hex: string): BufferGeometry {
      return shell(
        [y0, ...between(y0, y1), y1].map((y): Ring => {
          const [rx, rz, zc] = at(y);
          return [y, rx + out, rz + out, zc];
        }),
        hex,
        12,
      );
    },
    /** A small flat patch: a button, a pocket, a stroke of a number. */
    dot(w: number, h: number, x: number, y: number, out: number, hex: string, side = 1): BufferGeometry {
      return box(w, h, 0.02, x, y, surface(x, y, side) + side * (out - 0.01), hex);
    },
  };
}

const SEGMENTS = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcdfg"];

/** A number in seven-segment strokes, `h` tall, centred on (`cx`, `y`) of the chest or the back. */
function numeral(trunk: Trunk, text: string, y: number, h: number, hex: string, side: number, cx = 0): BufferGeometry[] {
  const w = h * 0.5;
  const s = h * 0.16;
  const gap = w * 0.45;
  const total = text.length * w + (text.length - 1) * gap;
  const parts: BufferGeometry[] = [];
  [...text].forEach((digit, i) => {
    // Left to right as read: +x is the reader's right on the chest and their left on the back.
    const mid = -total / 2 + w / 2 + i * (w + gap);
    const stroke = (sx: number, sy: number, sw: number, sh: number) => parts.push(trunk.dot(sw, sh, cx + side * (mid + sx), y + sy, 0.014, hex, side));
    for (const segment of SEGMENTS[Number(digit)] ?? "") {
      if (segment === "a") stroke(0, h / 2 - s / 2, w, s);
      else if (segment === "g") stroke(0, 0, w, s);
      else if (segment === "d") stroke(0, s / 2 - h / 2, w, s);
      else stroke((segment === "b" || segment === "c" ? 1 : -1) * (w / 2 - s / 2), (segment === "b" || segment === "f" ? 1 : -1) * (h / 4), s, h / 2);
    }
  });
  return parts;
}

type Sleeve = { cut: "short" | "long" | "puffy"; bulk: number; cuff: string };

type Top = {
  trunk: Trunk;
  torso: BufferGeometry[];
  sleeve: Sleeve;
  /** Details that move with each upper arm, and cloth that hangs from the hips. */
  arm: (side: number) => BufferGeometry[];
  pelvis: BufferGeometry[];
  /** A hood worn up. It hides the hair and takes the place of a hat. */
  hood: BufferGeometry[];
};

/** One leaf of a shirt collar, lying open on the collarbone. */
function wing(side: number, hex: string) {
  return tinted(
    new BoxGeometry(0.075, 0.016, 0.07)
      .rotateX(0.6)
      .rotateY(side * 0.5)
      .translate(side * 0.052, 0.503, 0.068),
    hex,
  );
}

/** The torso of each top, with everything that makes its cut: collars, plackets, hoods, lapels, numbers. */
function dressTop(look: Character): Top {
  const hex = look.top;
  const dark = shade(hex, 0.74);
  const onDark = contrast(hex) === PAPER;
  const trim = onDark ? lift(hex, 0.3) : shade(hex, 0.86);
  const accent = look.accent;
  const none = (): BufferGeometry[] => [];
  const top = (hem: number, grow: number, cut: Sleeve["cut"], bulk: number, cuff: string): Top => {
    const trunk = trunkOf(hem, grow);
    return { trunk, torso: [trunk.body(hex)], sleeve: { cut, bulk, cuff }, arm: none, pelvis: [], hood: [] };
  };
  const collar = (radius: number, height: number, colour: string) => rod(radius, height, "y", 0, 0.505 + height / 2, -0.006, colour, 10);

  switch (look.topStyle) {
    case "stripe": {
      const t = top(-0.07, 0, "short", 0, dark);
      const hoop = contrast(hex);
      t.torso.push(collar(0.082, 0.02, dark), t.trunk.band(0.08, 0.125, 0.004, hoop), t.trunk.band(0.19, 0.235, 0.004, hoop), t.trunk.band(0.3, 0.345, 0.004, hoop));
      return t;
    }
    case "shirt": {
      const t = top(-0.1, 0.004, "long", 0.004, trim);
      t.torso.push(collar(0.08, 0.04, trim), wing(-1, trim), wing(1, trim), ...t.trunk.strip(0.036, 0, -0.1, 0, 0.47, 0.007, trim), t.trunk.dot(0.07, 0.07, 0.105, 0.3, 0.008, trim));
      for (const y of [0, 0.12, 0.24, 0.36]) t.torso.push(t.trunk.dot(0.016, 0.016, 0, y, 0.015, INK));
      return t;
    }
    case "kurta": {
      const t = top(-0.1, 0.008, "long", 0.008, trim);
      t.torso.push(collar(0.078, 0.045, trim), ...t.trunk.strip(0.045, 0, 0.22, 0, 0.485, 0.007, trim));
      for (const y of [0.27, 0.34, 0.41]) t.torso.push(t.trunk.dot(0.018, 0.018, 0, y, 0.015, "#d9b25f"));
      // The skirt of the kurta hangs from the hips to mid-thigh, wide enough for a walking stride, slit at the sides.
      t.pelvis = [
        shell(
          [
            [-0.26, 0.2, 0.152],
            [0.02, 0.19, 0.134],
          ],
          hex,
          12,
        ),
        shell(
          [
            [-0.262, 0.202, 0.154],
            [-0.228, 0.2015, 0.1525],
          ],
          accent,
          12,
        ),
        box(0.014, 0.13, 0.03, -0.197, -0.2, 0, shade(hex, 0.5)),
        box(0.014, 0.13, 0.03, 0.197, -0.2, 0, shade(hex, 0.5)),
      ];
      return t;
    }
    case "jersey": {
      const t = top(-0.11, 0.004, "short", 0.004, accent);
      const ink = contrast(hex);
      t.torso.push(
        collar(0.084, 0.02, accent),
        ...t.trunk.strip(0.022, 0.008, 0.415, 0.05, 0.49, 0.008, accent),
        ...t.trunk.strip(0.022, -0.008, 0.415, -0.05, 0.49, 0.008, accent),
        t.trunk.band(0.16, 0.21, 0.004, accent),
        ...numeral(t.trunk, "42", 0.31, 0.16, ink, -1),
        ...numeral(t.trunk, "42", 0.34, 0.07, ink, 1, 0.1),
      );
      return t;
    }
    case "hoodie": {
      const t = top(-0.11, 0.012, "long", 0.01, dark);
      const back = t.trunk.surface(0, 0.44, -1);
      t.torso.push(
        collar(0.098, 0.05, hex),
        // The hood, down on the shoulders.
        ball(0.125, 0.085, 0.075, 0, 0.445, back - 0.03, hex),
        t.trunk.band(-0.11, -0.06, 0.005, dark),
        ...t.trunk.strip(0.2, 0, -0.04, 0, 0.11, 0.016, dark, 1, 0.04),
      );
      for (const side of [-1, 1]) t.torso.push(...t.trunk.strip(0.012, side * 0.035, 0.3, side * 0.03, 0.47, 0.009, PAPER), t.trunk.dot(0.016, 0.03, side * 0.035, 0.29, 0.016, STEEL));
      return t;
    }
    case "bomber": {
      const rib = shade(hex, 0.55);
      const t = top(-0.06, 0.014, "long", 0.012, rib);
      t.torso.push(collar(0.09, 0.05, rib), t.trunk.band(-0.06, -0.005, 0.006, rib), ...t.trunk.strip(0.018, 0, -0.06, 0, 0.5, 0.008, STEEL), t.trunk.dot(0.024, 0.032, 0, 0.43, 0.018, STEEL));
      for (const side of [-1, 1]) t.torso.push(...t.trunk.strip(0.02, side * 0.09, 0.03, side * 0.13, 0.13, 0.008, rib));
      t.arm = (side) => (side > 0 ? [box(0.014, 0.06, 0.055, side * 0.08, -0.1, 0, accent)] : []);
      return t;
    }
    case "puffer": {
      const t = top(-0.09, 0.03, "puffy", 0.02, dark);
      // Quilted rolls: the body swells between seams 0.12 m apart.
      const base = trunkOf(-0.09, 0);
      const rolls: Ring[] = [];
      const put = (y: number, grow: number) => {
        const [rx, rz, zc] = base.at(y);
        rolls.push([y, rx + grow, rz + grow, zc]);
      };
      for (const seam of [-0.09, 0.03, 0.15, 0.27]) {
        put(seam, 0.012);
        put(seam + 0.06, 0.036);
      }
      put(0.39, 0.012);
      put(0.45, 0.026);
      put(0.5, 0.012);
      rolls.push([0.515, 0.07, 0.065, -0.006]);
      for (const part of t.torso) part.dispose();
      t.torso = [shell(rolls, hex, 12), collar(0.1, 0.055, hex), ...t.trunk.strip(0.02, 0, -0.09, 0, 0.5, 0.012, STEEL, 1, 0.04)];
      return t;
    }
    case "blazer": {
      const t = top(-0.15, 0.01, "long", 0.008, PAPER);
      const lapel = onDark ? lift(hex, 0.16) : shade(hex, 0.86);
      t.torso.push(
        collar(0.08, 0.04, PAPER),
        wing(-1, PAPER),
        wing(1, PAPER),
        // Shirt front, tie and knot, then the lapels over them.
        ...t.trunk.strip(0.15, 0, 0.3, 0, 0.5, 0.004, PAPER, 1, 0.03),
        ...t.trunk.strip(0.08, 0, 0.19, 0, 0.3, 0.004, PAPER, 1, 0.02),
        ...t.trunk.strip(0.042, 0, 0.2, 0, 0.47, 0.012, accent),
        t.trunk.dot(0.052, 0.04, 0, 0.475, 0.02, shade(accent, 0.8)),
        t.trunk.dot(0.022, 0.022, 0, 0.11, 0.016, INK),
        t.trunk.dot(0.022, 0.022, 0, 0.02, 0.016, INK),
        t.trunk.dot(0.05, 0.02, 0.12, 0.33, 0.012, PAPER),
      );
      for (const side of [-1, 1]) t.torso.push(...t.trunk.strip(0.07, side * 0.04, 0.19, side * 0.11, 0.49, 0.014, lapel));
      return t;
    }
    case "onesie": {
      const t = top(-0.04, 0.02, "long", 0.012, dark);
      t.torso.push(ball(0.115, 0.15, 0.03, 0, 0.2, t.trunk.surface(0, 0.2), "#fff6d6"));
      t.pelvis = [ball(0.05, 0.045, 0.06, 0, -0.02, -0.15, hex)];
      // The hood is up: it wraps the back and top of the head and leaves the face open under a beak.
      t.hood = [
        loft(
          soften(
            [
              [-0.2, -0.02],
              [-0.2, 0.34],
              [-0.1, 0.39],
              [0.12, 0.39],
              [0.19, 0.34],
              [0.19, 0.27],
              [0.04, 0.25],
              [0.02, -0.02],
            ],
            0.03,
            true,
          ),
          0.185,
          hex,
        ),
        box(0.13, 0.03, 0.1, 0, 0.285, 0.225, "#ff8a1e"),
        box(0.03, 0.03, 0.012, -0.08, 0.33, 0.193, INK),
        box(0.03, 0.03, 0.012, 0.08, 0.33, 0.193, INK),
      ];
      return t;
    }
    default: {
      const t = top(-0.07, 0, "short", 0, dark);
      t.torso.push(collar(0.082, 0.02, dark));
      return t;
    }
  }
}

/** Radius of the sleeve (or bare arm) at the wrist. */
function wristOf(sleeve: Sleeve) {
  return sleeve.cut === "puffy" ? 0.052 : sleeve.cut === "long" ? (0.058 + sleeve.bulk) * 0.8 + 0.004 : 0.042;
}

/** Shoulder to elbow, in the shoulder's frame. */
function upperArm(sleeve: Sleeve, hex: string, skin: string): BufferGeometry[] {
  const b = sleeve.bulk;
  if (sleeve.cut === "puffy") return [ball(0.084, 0.086, 0.088, 0, -0.03, 0, hex), ball(0.078, 0.085, 0.082, 0, -0.17, 0, hex)];
  const cap = ball(0.072 + b, 0.072 + b, 0.078 + b, 0, 0, 0, hex);
  if (sleeve.cut === "long") return [cap, limb(0, 0.03, 0.31, 0.066 + b, 0.07 + b, 0.86, hex)];
  return [cap, limb(0, 0.03, 0.19, 0.07 + b, 0.074 + b, 0.96, hex), limb(0, -0.135, 0.03, 0.07 + b, 0.074 + b, 1, sleeve.cuff), limb(0, -0.1, 0.19, 0.058, 0.061, 0.9, skin)];
}

/** Elbow to fingertips, in the elbow's frame. The hand ends 0.355 m below the elbow. */
function forearm(sleeve: Sleeve, hex: string, skin: string, side: number): BufferGeometry[] {
  const b = sleeve.bulk;
  const hand = [ball(0.038, 0.056, 0.047, 0, -0.3, 0.004, skin), box(0.022, 0.05, 0.028, -side * 0.022, -0.285, 0.04, skin)];
  if (sleeve.cut === "puffy") return [ball(0.07, 0.078, 0.073, 0, -0.05, 0, hex), ball(0.064, 0.072, 0.067, 0, -0.16, 0, hex), limb(0, -0.21, 0.04, 0.052, 0.054, 1, sleeve.cuff), ...hand];
  if (sleeve.cut === "long") {
    const wrist = wristOf(sleeve);
    return [ball(0.058 + b, 0.058 + b, 0.061 + b, 0, 0, 0, hex), limb(0, 0.01, 0.235, 0.058 + b, 0.061 + b, 0.8, hex), limb(0, -0.215, 0.035, wrist, wrist + 0.002, 1, sleeve.cuff), ...hand];
  }
  return [ball(0.053, 0.053, 0.056, 0, 0, 0, skin), limb(0, 0.01, 0.265, 0.053, 0.056, 0.74, skin), ...hand];
}

type Bottom = { pelvis: BufferGeometry[]; thigh: (side: number) => BufferGeometry[]; shin: (side: number) => BufferGeometry[] };

/** Hips, thighs (in the hip joint's frame) and shins (in the knee's frame) of each bottom. */
function dressBottom(look: Character): Bottom {
  const hex = look.bottom;
  const dark = shade(hex, 0.72);
  const skin = look.skin;
  const hips = () =>
    shell(
      [
        [-0.1, 0.165, 0.11],
        [-0.02, 0.178, 0.12],
        [0.1, 0.172, 0.116],
      ],
      hex,
    );
  const waist = (colour: string) =>
    shell(
      [
        [0.055, 0.176, 0.12],
        [0.1, 0.176, 0.12],
      ],
      colour,
    );
  const knee = (r: number, colour: string) => ball(r, r, r + 0.004, 0, 0, 0, colour);
  const bareThigh = () => limb(0, 0, 0.42, 0.08, 0.086, 0.84, skin);
  const bareShin = () => [knee(0.068, skin), limb(0, 0.02, 0.39, 0.066, 0.07, 0.7, skin)];

  switch (look.bottomStyle) {
    case "shorts":
      return {
        pelvis: [hips(), waist("#2b2622")],
        thigh: () => [bareThigh(), limb(0, 0.02, 0.3, 0.098, 0.104, 1.03, hex), limb(0, -0.25, 0.035, 0.103, 0.109, 1, dark)],
        shin: () => [...bareShin(), limb(0, FLOOR + 0.17, 0.1, 0.052, 0.055, 0.94, PAPER)],
      };
    case "chinos":
      return {
        pelvis: [hips(), waist("#2b2622")],
        thigh: () => [limb(0, 0.02, 0.44, 0.088, 0.094, 0.8, hex)],
        // Cropped: the hem stops short of a bare ankle.
        shin: () => [knee(0.071, hex), limb(0, 0.02, 0.33, 0.07, 0.074, 0.78, hex), limb(0, -0.29, 0.085, 0.046, 0.048, 0.95, skin)],
      };
    case "track":
      return {
        pelvis: [hips(), waist(dark)],
        thigh: (side) => [limb(0, 0.02, 0.44, 0.097, 0.103, 0.82, hex), tube([side * 0.096, 0, 0], [side * 0.08, -0.42, 0], 0.018, PAPER, 5)],
        shin: (side) => [knee(0.08, hex), limb(0, 0.02, 0.36, 0.078, 0.082, 0.74, hex), tube([side * 0.077, 0, 0], [side * 0.059, -0.33, 0], 0.016, PAPER, 5), limb(0, -0.33, 0.04, 0.056, 0.059, 1, dark)],
      };
    case "skirt":
      return {
        pelvis: [hips()],
        // Half the skirt flares from each thigh, so it opens as the legs move and folds when seated.
        thigh: () => [
          bareThigh(),
          shell(
            [
              [-0.33, 0.14, 0.155],
              [-0.12, 0.118, 0.13],
              [0.02, 0.1, 0.108],
            ],
            hex,
          ),
          shell(
            [
              [-0.335, 0.142, 0.157],
              [-0.305, 0.14, 0.154],
            ],
            dark,
          ),
        ],
        shin: bareShin,
      };
    default:
      return {
        pelvis: [hips(), waist("#2b2622"), box(0.085, 0.085, 0.014, -0.08, -0.005, -0.109, dark), box(0.085, 0.085, 0.014, 0.08, -0.005, -0.109, dark)],
        thigh: () => [limb(0, 0.02, 0.44, 0.093, 0.1, 0.8, hex)],
        // Turned-up hems.
        shin: () => [knee(0.076, hex), limb(0, 0.02, 0.37, 0.074, 0.08, 0.76, hex), limb(0, -0.3, 0.055, 0.062, 0.067, 1, lift(hex, 0.22))],
      };
  }
}

/** A shoe in the knee's frame: toe toward +z, sole on the ground. */
function shoe(style: Character["shoes"], hex: string): BufferGeometry[] {
  const f = FLOOR;
  const taper = (_y: number, z: number) => 0.05 - Math.max(0, z - 0.09) * 0.12;
  switch (style) {
    case "boots":
      return [
        box(0.116, 0.045, 0.29, 0, f + 0.0225, 0.04, INK),
        loft(
          soften(
            [
              [-0.097, f + 0.04],
              [-0.097, f + 0.24],
              [0.045, f + 0.24],
              [0.058, f + 0.12],
              [0.16, f + 0.095],
              [0.183, f + 0.04],
            ],
            0.025,
            true,
          ),
          0.056,
          hex,
        ),
        box(0.118, 0.026, 0.148, 0, f + 0.235, -0.026, shade(hex, 0.7)),
        box(0.05, 0.012, 0.016, 0, f + 0.2, 0.05, PAPER),
        box(0.05, 0.012, 0.016, 0, f + 0.165, 0.053, PAPER),
        box(0.05, 0.012, 0.016, 0, f + 0.13, 0.056, PAPER),
      ];
    case "loafers":
      return [
        box(0.104, 0.02, 0.272, 0, f + 0.01, 0.04, INK),
        box(0.104, 0.034, 0.09, 0, f + 0.017, -0.051, INK),
        loft(
          soften(
            [
              [-0.09, f + 0.02],
              [-0.092, f + 0.095],
              [-0.02, f + 0.09],
              [0.07, f + 0.075],
              [0.165, f + 0.045],
              [0.177, f + 0.02],
            ],
            0.02,
            true,
          ),
          taper,
          hex,
        ),
        box(0.102, 0.014, 0.03, 0, f + 0.082, 0.055, lift(hex, 0.25)),
      ];
    default:
      return [
        box(0.108, 0.035, 0.277, 0, f + 0.0175, 0.04, SOLE),
        loft(
          soften(
            [
              [-0.09, f + 0.035],
              [-0.093, f + 0.14],
              [-0.01, f + 0.15],
              [0.06, f + 0.105],
              [0.16, f + 0.07],
              [0.177, f + 0.035],
            ],
            0.02,
            true,
          ),
          taper,
          hex,
        ),
        // Toe cap, laces and a side stripe.
        box(0.094, 0.032, 0.05, 0, f + 0.05, 0.155, SOLE),
        box(0.046, 0.014, 0.075, 0, f + 0.098, 0.075, PAPER),
        box(0.104, 0.018, 0.09, 0, f + 0.075, 0, lift(hex, 0.35)),
      ];
  }
}

/** Glasses or shades, on a face whose eyes sit at x ±0.075, y 0.175, z 0.17. */
function eyewear(kind: Character["eyewear"]): BufferGeometry[] {
  if (kind === "none") return [];
  const z = 0.19;
  const frame = kind === "shades" ? "#15141b" : INK;
  const parts = [box(0.012, 0.012, 0.2, -0.168, 0.185, 0.095, frame), box(0.012, 0.012, 0.2, 0.168, 0.185, 0.095, frame)];
  for (const cx of [-0.075, 0.075]) {
    if (kind === "shades") {
      parts.push(box(0.094, 0.062, 0.014, cx, 0.175, z, frame), box(0.022, 0.012, 0.004, cx - 0.022, 0.19, z + 0.008, "#5b6078"));
    } else {
      parts.push(box(0.086, 0.012, 0.012, cx, 0.211, z, frame), box(0.086, 0.012, 0.012, cx, 0.139, z, frame), box(0.012, 0.084, 0.012, cx - 0.043, 0.175, z, frame), box(0.012, 0.084, 0.012, cx + 0.043, 0.175, z, frame));
    }
  }
  parts.push(kind === "shades" ? box(0.26, 0.014, 0.016, 0, 0.207, z, frame) : box(0.07, 0.012, 0.012, 0, 0.19, z, frame));
  // The arms reach back to the ears.
  parts.push(box(0.03, 0.012, 0.012, -0.156, 0.185, z, frame), box(0.03, 0.012, 0.012, 0.156, 0.185, z, frame));
  return parts;
}

/** A backpack on the back of a top, with straps over both shoulders. */
function backpack(trunk: Trunk, hex: string): BufferGeometry[] {
  const dark = shade(hex, 0.7);
  const back = trunk.surface(0, 0.2, -1);
  const parts = [
    box(0.29, 0.33, 0.13, 0, 0.2, back - 0.05, hex),
    rod(0.065, 0.29, "x", 0, 0.365, back - 0.05, hex, 8),
    box(0.2, 0.14, 0.03, 0, 0.13, back - 0.125, dark),
    box(0.22, 0.012, 0.012, 0, 0.3, back - 0.116, PAPER),
    box(0.06, 0.03, 0.03, 0, 0.43, back - 0.04, dark),
  ];
  for (const side of [-1, 1]) {
    const x = side * 0.13;
    parts.push(...trunk.strip(0.04, x, 0.1, x, 0.445, 0.01, dark), tube([x, 0.44, trunk.surface(x, 0.44) + 0.002], [x, 0.505, -0.01], 0.02, dark, 5), tube([x, 0.505, -0.01], [x, 0.4, back + 0.01], 0.02, dark, 5));
  }
  return parts;
}

/** A scarf wound once round the neck, one tail down the chest. */
function scarf(trunk: Trunk, hex: string): BufferGeometry[] {
  return [rod(0.106, 0.06, "y", 0, 0.532, -0.006, hex, 10), ...trunk.strip(0.075, 0.06, 0.22, 0.05, 0.5, 0.02, hex, 1, 0.022), trunk.dot(0.075, 0.025, 0.06, 0.212, 0.024, shade(hex, 0.72))];
}

/** A wristwatch in the elbow's frame; its face is on the outside of the arm. */
function watch(side: number, wrist: number, hex: string): BufferGeometry[] {
  return [limb(0, -0.2, 0.03, wrist + 0.005, wrist + 0.007, 1, INK), box(0.012, 0.04, 0.042, side * (wrist + 0.008), -0.215, 0, hex)];
}

/** Hair around a head that spans x ±0.16, y 0..0.32, z ±0.165. A hat replaces the hair on top. */
function hair(style: Character["hairStyle"], hex: string, covered: boolean): BufferGeometry[] {
  const dark = shade(hex, 0.8);
  const top = covered ? [] : [box(0.35, 0.08, 0.36, 0, 0.33, -0.005, hex), box(0.3, 0.06, 0.06, 0, 0.3, 0.16, hex), box(0.14, 0.05, 0.08, 0.06, 0.375, 0.1, hex)];
  // Under a hat the hair starts below the brim, so none of it pokes through the crown.
  const crown = covered ? 0.262 : 0.33;
  const sides = (drop: number) => [box(0.04, drop, 0.22, -0.165, crown - drop / 2, -0.06, hex), box(0.04, drop, 0.22, 0.165, crown - drop / 2, -0.06, hex)];
  const back = (drop: number) => box(0.35, drop, 0.07, 0, crown - drop / 2, -0.16, hex);
  switch (style) {
    case "long":
      return [...top, back(0.48), box(0.36, 0.3, 0.03, 0, -0.02, -0.2, hex), box(0.3, 0.12, 0.05, 0, -0.14, -0.2, dark), ...sides(0.34)];
    case "bun":
      return [...top, back(0.18), ...sides(0.1), ...(covered ? [] : [rod(0.1, 0.15, "x", 0, 0.43, -0.11, hex), box(0.2, 0.03, 0.06, 0, 0.375, -0.11, dark)])];
    case "mohawk":
      return covered
        ? []
        : [box(0.09, 0.1, 0.1, 0, 0.36, 0.13, hex), box(0.09, 0.17, 0.1, 0, 0.395, 0.04, hex), box(0.09, 0.2, 0.1, 0, 0.41, -0.05, hex), box(0.09, 0.15, 0.1, 0, 0.385, -0.13, hex), box(0.09, 0.2, 0.05, 0, 0.26, -0.17, dark)];
    case "bald":
      return [];
    default:
      return [...top, back(0.18), ...sides(0.1)];
  }
}

function hat(kind: Character["hat"], hex: string): BufferGeometry[] {
  const dark = shade(hex, 0.72);
  switch (kind) {
    case "cap":
      return [
        loft(
          soften(
            [
              [-0.19, 0.27],
              [-0.18, 0.4],
              [0.1, 0.43],
              [0.19, 0.33],
              [0.19, 0.27],
            ],
            0.04,
            true,
          ),
          0.18,
          hex,
        ),
        box(0.3, 0.025, 0.2, 0, 0.285, 0.27, dark),
        box(0.05, 0.02, 0.05, 0, 0.425, -0.02, dark),
      ];
    case "beanie":
      return [
        loft(
          soften(
            [
              [-0.19, 0.24],
              [-0.18, 0.42],
              [-0.08, 0.48],
              [0.08, 0.48],
              [0.18, 0.42],
              [0.19, 0.24],
            ],
            0.03,
            true,
          ),
          (y) => 0.185 - Math.max(0, y - 0.4) * 0.5,
          hex,
        ),
        box(0.39, 0.08, 0.4, 0, 0.27, 0, dark),
        box(0.11, 0.1, 0.11, 0, 0.52, 0, "#f3ecdd"),
      ];
    case "tophat":
      return [rod(0.29, 0.03, "y", 0, 0.325, 0, hex, 14), rod(0.175, 0.36, "y", 0, 0.5, 0, hex, 12), rod(0.18, 0.06, "y", 0, 0.37, 0, "#b8432f", 12)];
    case "headphones":
      return [
        box(0.4, 0.03, 0.07, 0, 0.39, 0, hex),
        box(0.03, 0.22, 0.05, -0.195, 0.29, 0, hex),
        box(0.03, 0.22, 0.05, 0.195, 0.29, 0, hex),
        box(0.07, 0.15, 0.14, -0.2, 0.16, 0, hex),
        box(0.07, 0.15, 0.14, 0.2, 0.16, 0, hex),
        box(0.03, 0.11, 0.1, -0.24, 0.16, 0, dark),
        box(0.03, 0.11, 0.1, 0.24, 0.16, 0, dark),
      ];
    default:
      return [];
  }
}

/** The head in its own frame: chin at y 0, crown at 0.32, face toward +z. */
function headParts(look: Character, hood: BufferGeometry[]): BufferGeometry[] {
  const skin = look.skin;
  const hooded = hood.length > 0;
  const covered = look.hat === "cap" || look.hat === "beanie" || look.hat === "tophat";
  const brow = look.hairStyle === "bald" ? shade(skin, 0.55) : look.hairColor;
  const parts = [
    loft(
      soften(
        [
          [-0.16, 0],
          [-0.165, 0.32],
          [0.16, 0.32],
          [0.165, 0],
        ],
        0.05,
        true,
      ),
      (y) => (y < 0.1 ? 0.135 + y * 0.25 : 0.16),
      skin,
    ),
    box(0.03, 0.09, 0.06, -0.165, 0.15, -0.01, shade(skin, 0.92)),
    box(0.03, 0.09, 0.06, 0.165, 0.15, -0.01, shade(skin, 0.92)),
    // A small nose and a smile with turned-up corners.
    box(0.04, 0.055, 0.04, 0, 0.125, 0.175, shade(skin, 0.88)),
    box(0.08, 0.016, 0.02, 0, 0.06, 0.166, "#8a3f38"),
    box(0.02, 0.016, 0.02, -0.05, 0.07, 0.166, "#8a3f38"),
    box(0.02, 0.016, 0.02, 0.05, 0.07, 0.166, "#8a3f38"),
  ];
  for (const side of [-1, 1]) {
    // Eye, pupil and a glint, under a brow that lifts a little toward the nose.
    parts.push(
      box(0.066, 0.07, 0.02, side * 0.075, 0.175, 0.166, "#fbf7ee"),
      box(0.038, 0.05, 0.02, side * 0.07, 0.17, 0.173, INK),
      box(0.014, 0.016, 0.02, side * 0.07 + 0.008, 0.184, 0.176, "#ffffff"),
      tinted(new BoxGeometry(0.085, 0.022, 0.025).rotateZ(-side * 0.07).translate(side * 0.075, 0.236, 0.168), brow),
    );
  }
  if (hooded) parts.push(...hood);
  else parts.push(...hair(look.hairStyle, look.hairColor, covered), ...hat(look.hat, look.hatColor));
  parts.push(...eyewear(look.eyewear));
  return parts;
}

/**
 * A stylised third-person figure, about 1.8 m tall, facing +z, feet on y = 0. Hips, knees, shoulders
 * and elbows are jointed. Every garment in `look` is real geometry, merged into one mesh per body part.
 */
export function createCharacter(look: Character): CharacterModel {
  const group = new Group();
  const material = new MeshLambertMaterial({ vertexColors: true });
  const glow = new MeshBasicMaterial({ color: "#9dffc8" });
  const geometries: BufferGeometry[] = [];
  const part = (parent: Group, parts: BufferGeometry[], mat: MeshLambertMaterial | MeshBasicMaterial = material) => {
    const geometry = parts.length ? merge(parts) : new BoxGeometry(0.001, 0.001, 0.001);
    geometries.push(geometry);
    const mesh = new Mesh(geometry, mat);
    parent.add(mesh);
    return mesh;
  };
  const joint = (parent: Group, x: number, y: number, z: number) => {
    const g = new Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };

  const top = dressTop(look);
  const bottom = dressBottom(look);

  const root = joint(group, 0, HIP, 0);
  part(root, [...bottom.pelvis, ...top.pelvis]);

  const upper = joint(root, 0, 0.1, 0);
  part(upper, [
    ...top.torso,
    limb(0, 0.6, 0.12, 0.055, 0.058, 1, look.skin),
    ...(look.accessory === "backpack" ? backpack(top.trunk, look.accent) : look.accessory === "scarf" ? scarf(top.trunk, look.accent) : []),
  ]);
  const head = joint(upper, 0, 0.56, 0);
  head.scale.setScalar(HEAD_SCALE);
  part(head, headParts(look, top.hood));

  const leg = (side: number) => {
    const hip = joint(root, side * 0.1, -0.02, 0);
    part(hip, bottom.thigh(side));
    const knee = joint(hip, 0, -THIGH, 0);
    part(knee, [...bottom.shin(side), ...shoe(look.shoes, look.shoeColor)]);
    return { hip, knee };
  };
  const arm = (side: number) => {
    const shoulder = joint(upper, side * SHOULDER_X, SHOULDER_Y, 0);
    part(shoulder, [...upperArm(top.sleeve, look.top, look.skin), ...top.arm(side)]);
    const elbow = joint(shoulder, 0, -UPPER_ARM, 0);
    part(elbow, [...forearm(top.sleeve, look.top, look.skin, side), ...(side > 0 && look.accessory === "watch" ? watch(side, wristOf(top.sleeve), look.accent) : [])]);
    return { shoulder, elbow };
  };
  const legL = leg(-1);
  const legR = leg(1);
  const armL = arm(-1);
  const armR = arm(1);

  // The zapper: a chunky toy gadget held in the right hand, pointing where the forearm points.
  const zapper = joint(armR.elbow, 0, -0.3, 0);
  part(zapper, [
    box(0.05, 0.06, 0.1, 0, 0, 0.03, "#2e303b"),
    box(0.085, 0.24, 0.09, 0, -0.07, 0.09, "#ffd23f"),
    box(0.095, 0.05, 0.1, 0, 0.065, 0.09, "#2aa7a1"),
    box(0.024, 0.13, 0.05, 0, -0.03, 0.155, "#2aa7a1"),
    box(0.1, 0.022, 0.105, 0, -0.1, 0.09, "#ff5b23"),
    box(0.1, 0.022, 0.105, 0, -0.15, 0.09, "#ff5b23"),
    box(0.06, 0.05, 0.065, 0, -0.21, 0.09, "#c3c8d2"),
    box(0.014, 0.1, 0.014, -0.034, -0.27, 0.09, "#c3c8d2"),
    box(0.014, 0.1, 0.014, 0.034, -0.27, 0.09, "#c3c8d2"),
  ]);
  part(zapper, [rod(0.03, 0.05, "y", 0, -0.275, 0.09, "#ffffff", 6), box(0.03, 0.03, 0.02, 0, -0.07, 0.137, "#ffffff")], glow);
  zapper.visible = false;

  const shadow = blobShadow(1.5, 1.5);
  group.add(shadow.mesh);

  let armed = false;
  // The pose the limbs are in now; each frame eases it toward the pose asked for.
  const held = new Float32Array(18);
  let fresh = true;
  let last = 0;
  let blend = 1;
  const ease = (i: number, to: number) => (held[i] += (to - held[i]) * blend);

  return {
    group,
    animate(pose, phase, still) {
      let hipY = HIP;
      let lean = 0;
      let nod = 0;
      // Hip and knee angles: a negative hip swings the leg forward, a positive knee folds it back.
      let hl = 0;
      let hr = 0;
      let kl = 0;
      let kr = 0;
      let splay = 0;
      // Shoulder swing, shoulder spread (positive lifts the arm away from the body) and elbow bend.
      let sl = 0.04;
      let sr = 0.04;
      let ol = 0.07;
      let or = 0.07;
      let el = -0.14;
      let er = -0.14;
      // Turn of the chest about the spine: the boxing stances use it, and the stride a little.
      let twist = 0;
      // Counter-turn of the hips and lift of the chest (a breath).
      let sway = 0;
      let rise = 0;
      const now = performance.now() / 1000;

      const moving = !still && (pose === "walk" || pose === "run" || pose === "aim");
      if (moving) {
        const amount = pose === "run" ? 0.95 : pose === "aim" ? 0.42 : 0.55;
        const fold = pose === "run" ? 1.35 : 0.75;
        const s = Math.sin(phase);
        const c = Math.cos(phase);
        hl = s * amount - (pose === "run" ? 0.12 : 0);
        hr = -s * amount - (pose === "run" ? 0.12 : 0);
        kl = Math.max(0, -c) * fold + 0.06;
        kr = Math.max(0, c) * fold + 0.06;
        sl = -s * amount * 0.85;
        sr = s * amount * 0.85;
        // The elbow closes as its arm swings forward.
        el = (pose === "run" ? -1.2 : -0.24) - Math.max(0, s) * 0.3;
        er = (pose === "run" ? -1.2 : -0.24) - Math.max(0, -s) * 0.3;
        lean = pose === "run" ? 0.2 : 0.04;
        hipY += Math.abs(c) * amount * 0.05 - 0.02;
        if (pose !== "aim") {
          // Shoulders turn with the leading arm, hips against them.
          sway = -s * amount * 0.08;
          twist = s * amount * 0.22;
        }
      } else if (pose === "idle" && !still) {
        const breath = Math.sin(now * 1.8);
        rise = breath * 0.005;
        lean = breath * 0.012;
        nod = -breath * 0.014;
        ol += breath * 0.016;
        or += breath * 0.016;
        twist = Math.sin(now * 0.45) * 0.035;
      }

      if (pose === "sit") {
        // Thighs along the saddle, shins straight down to the footboard, hands out to the grips.
        hl = hr = -1.18;
        kl = kr = 1.3;
        splay = 0.26;
        lean = 0.34;
        nod = -0.26;
        sl = sr = -1.22;
        el = er = -0.18;
        ol = or = 0.12;
      } else if (pose === "drive") {
        // A low car seat: legs out ahead under the dash so the feet stay above the floor, hands on the wheel.
        hl = hr = -1.5;
        kl = kr = 0.35;
        splay = 0.1;
        lean = -0.1;
        nod = 0.06;
        sl = sr = -1.15;
        el = er = -0.35;
        ol = or = -0.08;
      } else if (pose === "aim") {
        if (!moving) {
          hl = -0.14;
          hr = 0.16;
          kr = 0.12;
        }
        lean = 0.05;
        sr = -1.5;
        er = -0.04;
        or = -0.12;
        sl = -0.95;
        el = -0.95;
        ol = -0.42;
      } else if (pose === "hurt") {
        hipY -= 0.07;
        lean = -0.3;
        nod = -0.35;
        hl = -0.5;
        kl = 0.75;
        hr = 0.12;
        kr = 0.45;
        sl = -0.5;
        sr = -0.3;
        ol = 1.0;
        or = 0.85;
        el = -0.7;
        er = -0.5;
      } else if (pose === "cheer") {
        const beat = still ? 0 : Math.sin(phase * 2);
        hipY += still ? 0 : Math.abs(Math.sin(phase)) * 0.1;
        lean = -0.06;
        nod = -0.18;
        sl = -2.85;
        sr = -2.85;
        ol = 0.35 + beat * 0.14;
        or = 0.35 - beat * 0.14;
        el = er = -0.3;
        hl = -0.08;
        hr = 0.06;
        kl = kr = 0.1;
      } else if (pose === "guard" || pose === "jab" || pose === "hook" || pose === "block") {
        // Fists up by the chin, one foot forward. The left arm jabs, the right arm hooks.
        const back = pose === "jab" || pose === "hook" ? Math.max(0, -phase) : 0;
        const out = pose === "jab" || pose === "hook" ? Math.max(0, phase) : 0;
        hipY -= 0.04;
        hl = -0.3;
        kl = 0.3;
        hr = 0.26;
        kr = 0.22;
        lean = 0.1;
        nod = 0.08;
        sl = sr = -0.95;
        el = er = -1.95;
        ol = or = -0.08;
        if (pose === "block") {
          sl = sr = -1.3;
          el = er = -2.15;
          ol = or = -0.3;
          lean = 0.16;
          nod = 0.22;
        } else if (pose === "jab") {
          sl = -0.95 + back * 0.35 - out * 0.6;
          el = -1.95 - back * 0.15 + out * 1.9;
          lean = 0.1 - back * 0.08 + out * 0.14;
          twist = out * 0.32 - back * 0.18;
        } else if (pose === "hook") {
          sr = -0.95 + back * 0.25 - out * 0.55;
          or = -0.08 + back * 1.05 + out * 0.3;
          er = -1.95 + back * 0.55 + out * 0.8;
          lean = 0.1 - back * 0.1 + out * 0.16;
          twist = back * 0.55 - out * 0.7;
        }
      } else if (armed) {
        // Carry the zapper at the ready instead of swinging it.
        sr = -0.28 + sr * 0.3;
        er = -0.85;
      }

      // Poses blend into each other over a few frames. Punches, and everything under reduced motion, are set at once.
      blend = fresh || still || pose === "jab" || pose === "hook" ? 1 : 1 - Math.exp(-Math.min(0.1, Math.max(0, now - last)) * 24);
      fresh = false;
      last = now;
      root.position.y = ease(0, hipY);
      root.rotation.y = ease(1, sway);
      upper.position.y = 0.1 + ease(2, rise);
      upper.rotation.x = ease(3, lean);
      const turn = ease(4, twist);
      upper.rotation.y = turn;
      // The head keeps facing where the feet are going.
      head.rotation.set(ease(5, nod), -(turn + root.rotation.y) * 0.8, 0);
      const spread = ease(6, splay);
      legL.hip.rotation.set(ease(7, hl), 0, -spread);
      legR.hip.rotation.set(ease(8, hr), 0, spread);
      legL.knee.rotation.x = ease(9, kl);
      legR.knee.rotation.x = ease(10, kr);
      armL.shoulder.rotation.set(ease(11, sl), 0, -ease(12, ol));
      armR.shoulder.rotation.set(ease(13, sr), 0, ease(14, or));
      armL.elbow.rotation.x = ease(15, el);
      armR.elbow.rotation.x = ease(16, er);
    },
    setArmed(on) {
      armed = on;
      zapper.visible = on;
    },
    setShadow(visible) {
      shadow.mesh.visible = visible;
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
      glow.dispose();
      shadow.dispose();
    },
  };
}
