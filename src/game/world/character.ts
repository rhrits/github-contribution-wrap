import { BoxGeometry, Group, Mesh, MeshLambertMaterial, type BufferGeometry } from "three";
import type { Character } from "../loadout";
import { box, merge } from "./life";
import { blobShadow } from "./vehicles";

export type Pose = "idle" | "walk" | "run" | "sit";

export type CharacterModel = {
  group: Group;
  /** Poses the limbs. `phase` advances with distance walked. */
  animate(pose: Pose, phase: number, still: boolean): void;
  setShadow(visible: boolean): void;
  dispose(): void;
};

function hair(style: Character["hairStyle"], hex: string): BufferGeometry[] {
  switch (style) {
    case "long":
      return [box(0.4, 0.14, 0.4, 0, 0.36, 0, hex), box(0.4, 0.5, 0.12, 0, 0.1, -0.17, hex), box(0.08, 0.36, 0.3, -0.19, 0.14, -0.04, hex), box(0.08, 0.36, 0.3, 0.19, 0.14, -0.04, hex)];
    case "bun":
      return [box(0.4, 0.12, 0.4, 0, 0.35, 0, hex), box(0.4, 0.22, 0.1, 0, 0.2, -0.17, hex), box(0.2, 0.2, 0.2, 0, 0.5, -0.1, hex)];
    case "mohawk":
      return [box(0.1, 0.22, 0.42, 0, 0.4, -0.02, hex)];
    case "bald":
      return [];
    default:
      return [box(0.4, 0.13, 0.4, 0, 0.35, 0, hex), box(0.4, 0.18, 0.1, 0, 0.22, -0.17, hex)];
  }
}

function hat(kind: Character["hat"], hex: string): BufferGeometry[] {
  switch (kind) {
    case "cap":
      return [box(0.42, 0.14, 0.42, 0, 0.44, 0, hex), box(0.36, 0.05, 0.22, 0, 0.39, 0.3, hex)];
    case "beanie":
      return [box(0.43, 0.2, 0.43, 0, 0.42, 0, hex), box(0.14, 0.12, 0.14, 0, 0.58, 0, "#f3ecdd")];
    case "tophat":
      return [box(0.6, 0.05, 0.6, 0, 0.42, 0, hex), box(0.36, 0.38, 0.36, 0, 0.62, 0, hex)];
    case "headphones":
      return [box(0.46, 0.06, 0.1, 0, 0.44, 0, hex), box(0.08, 0.22, 0.2, -0.22, 0.18, 0, hex), box(0.08, 0.22, 0.2, 0.22, 0.18, 0, hex)];
    default:
      return [];
  }
}

/** A blocky third-person figure, about 1.8 m tall, facing +z. Limbs pivot at the hip and shoulder. */
export function createCharacter(look: Character): CharacterModel {
  const group = new Group();
  const material = new MeshLambertMaterial({ vertexColors: true });
  const geometries: BufferGeometry[] = [];
  const part = (parts: BufferGeometry[], x: number, y: number, z: number) => {
    const geometry = parts.length ? merge(parts) : new BoxGeometry(0.001, 0.001, 0.001);
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const shoe = "#22222b";
  const torso = part([box(0.52, 0.62, 0.3, 0, 0, 0, look.top), box(0.52, 0.12, 0.3, 0, -0.37, 0, look.bottom)], 0, 1.17, 0);
  const head = part([box(0.36, 0.36, 0.36, 0, 0.18, 0, look.skin), box(0.06, 0.06, 0.02, -0.08, 0.2, 0.185, shoe), box(0.06, 0.06, 0.02, 0.08, 0.2, 0.185, shoe), ...hair(look.hairStyle, look.hairColor), ...hat(look.hat, look.hatColor)], 0, 1.5, 0);
  const leg = () => [box(0.21, 0.62, 0.24, 0, -0.31, 0, look.bottom), box(0.22, 0.14, 0.32, 0, -0.69, 0.04, shoe)];
  const arm = () => [box(0.15, 0.42, 0.18, 0, -0.21, 0, look.top), box(0.14, 0.2, 0.16, 0, -0.52, 0, look.skin)];
  const legL = part(leg(), -0.14, 0.76, 0);
  const legR = part(leg(), 0.14, 0.76, 0);
  const armL = part(arm(), -0.34, 1.46, 0);
  const armR = part(arm(), 0.34, 1.46, 0);
  const shadow = blobShadow(1.5, 1.5);
  group.add(shadow.mesh);

  return {
    group,
    animate(pose, phase, still) {
      if (pose === "sit") {
        legL.rotation.x = -1.35;
        legR.rotation.x = -1.35;
        armL.rotation.x = -1.1;
        armR.rotation.x = -1.1;
        torso.rotation.x = 0.08;
        head.position.y = 1.5;
        torso.position.y = 1.17;
        return;
      }
      const amount = still || pose === "idle" ? 0 : pose === "run" ? 0.95 : 0.55;
      const swing = Math.sin(phase) * amount;
      legL.rotation.x = swing;
      legR.rotation.x = -swing;
      armL.rotation.x = -swing * 0.9;
      armR.rotation.x = swing * 0.9;
      torso.rotation.x = pose === "run" && !still ? 0.14 : 0;
      const bob = still ? 0 : Math.abs(Math.cos(phase)) * amount * 0.06;
      torso.position.y = 1.17 + bob;
      head.position.y = 1.5 + bob;
    },
    setShadow(visible) {
      shadow.mesh.visible = visible;
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
      shadow.dispose();
    },
  };
}
