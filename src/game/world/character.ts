import { BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, type BufferGeometry } from "three";
import type { Character } from "../loadout";
import { box, merge } from "./life";
import { blobShadow, loft, rod, soften } from "./vehicles";

export type Pose = "idle" | "walk" | "run" | "sit" | "aim" | "hurt" | "cheer";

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
const SHOE = "#22222b";
const SOLE = "#ece5d6";

const scratch = new Color();

function shade(hex: string, factor: number) {
  return `#${scratch.set(hex).multiplyScalar(factor).getHexString()}`;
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

function headParts(look: Character): BufferGeometry[] {
  const skin = look.skin;
  const covered = look.hat === "cap" || look.hat === "beanie" || look.hat === "tophat";
  const brow = look.hairStyle === "bald" ? shade(skin, 0.55) : look.hairColor;
  return [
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
    box(0.12, 0.07, 0.12, 0, -0.03, -0.01, shade(skin, 0.9)),
    box(0.03, 0.09, 0.06, -0.165, 0.15, -0.01, shade(skin, 0.92)),
    box(0.03, 0.09, 0.06, 0.165, 0.15, -0.01, shade(skin, 0.92)),
    box(0.07, 0.075, 0.02, -0.075, 0.175, 0.166, "#fbf7ee"),
    box(0.07, 0.075, 0.02, 0.075, 0.175, 0.166, "#fbf7ee"),
    box(0.038, 0.05, 0.02, -0.07, 0.17, 0.173, "#1c1a22"),
    box(0.038, 0.05, 0.02, 0.07, 0.17, 0.173, "#1c1a22"),
    box(0.085, 0.02, 0.025, -0.075, 0.235, 0.168, brow),
    box(0.085, 0.02, 0.025, 0.075, 0.235, 0.168, brow),
    box(0.04, 0.055, 0.04, 0, 0.125, 0.175, shade(skin, 0.88)),
    box(0.1, 0.018, 0.02, 0, 0.062, 0.166, "#8a3f38"),
    ...hair(look.hairStyle, look.hairColor, covered),
    ...hat(look.hat, look.hatColor),
  ];
}

/**
 * A stylised third-person figure, about 1.8 m tall, facing +z, feet on y = 0. Hips, knees, shoulders
 * and elbows are jointed.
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

  const top = look.top;
  const cuff = shade(top, 0.78);
  const bottom = look.bottom;

  const root = joint(group, 0, HIP, 0);
  part(root, [box(0.42, 0.2, 0.25, 0, 0, 0, bottom), box(0.435, 0.045, 0.262, 0, 0.1, 0, "#2b2622"), box(0.07, 0.05, 0.02, 0, 0.1, 0.13, "#d9b25f")]);

  const upper = joint(root, 0, 0.1, 0);
  part(upper, [
    loft(
      soften(
        [
          [-0.12, -0.02],
          [-0.145, 0.34],
          [-0.11, 0.5],
          [0.1, 0.5],
          [0.15, 0.34],
          [0.125, -0.02],
        ],
        0.04,
        true,
      ),
      (y) => 0.205 + 0.065 * Math.max(0, Math.min(1, y / 0.36)) - Math.max(0, y - 0.42) * 0.4,
      top,
    ),
    box(0.2, 0.035, 0.2, 0, 0.505, 0, cuff),
    box(0.44, 0.04, 0.265, 0, 0.0, 0, cuff),
  ]);
  const head = joint(upper, 0, 0.56, 0);
  part(head, headParts(look));

  const leg = (side: number) => {
    const hip = joint(root, side * 0.11, -0.02, 0);
    part(hip, [box(0.2, 0.44, 0.22, 0, -0.2, 0, bottom)]);
    const knee = joint(hip, 0, -THIGH, 0);
    part(knee, [
      box(0.17, 0.36, 0.19, 0, -0.16, 0, bottom),
      box(0.18, 0.03, 0.2, 0, -0.32, 0, shade(bottom, 0.75)),
      box(0.19, 0.09, 0.3, 0, -0.375, 0.045, SHOE),
      box(0.2, 0.04, 0.33, 0, -0.44, 0.05, SOLE),
    ]);
    return { hip, knee };
  };
  const arm = (side: number) => {
    const shoulder = joint(upper, side * 0.325, 0.43, 0);
    part(shoulder, [box(0.135, 0.3, 0.155, 0, -0.11, 0, top), box(0.14, 0.035, 0.16, 0, -0.25, 0, cuff)]);
    const elbow = joint(shoulder, 0, -UPPER_ARM, 0);
    part(elbow, [box(0.105, 0.28, 0.12, 0, -0.12, 0, look.skin), box(0.115, 0.12, 0.09, 0, -0.3, 0.005, look.skin), box(0.04, 0.06, 0.05, -side * 0.06, -0.28, 0.04, look.skin)]);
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
        el = er = pose === "run" ? -1.25 : -0.3;
        lean = pose === "run" ? 0.17 : 0.04;
        hipY += Math.abs(c) * amount * 0.05 - 0.02;
      }

      if (pose === "sit") {
        hl = hr = -1.25;
        kl = kr = 1.35;
        splay = 0.3;
        lean = 0.3;
        nod = -0.22;
        sl = sr = -1.15;
        el = er = -0.15;
        ol = or = 0.1;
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
      } else if (armed) {
        // Carry the zapper at the ready instead of swinging it.
        sr = -0.28 + sr * 0.3;
        er = -0.85;
      }

      root.position.y = hipY;
      upper.rotation.x = lean;
      head.rotation.x = nod;
      legL.hip.rotation.set(hl, 0, -splay);
      legR.hip.rotation.set(hr, 0, splay);
      legL.knee.rotation.x = kl;
      legR.knee.rotation.x = kr;
      armL.shoulder.rotation.set(sl, 0, -ol);
      armR.shoulder.rotation.set(sr, 0, or);
      armL.elbow.rotation.x = el;
      armR.elbow.rotation.x = er;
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
