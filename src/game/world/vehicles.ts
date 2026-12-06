import { CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, type BufferGeometry } from "three";
import type { CarId } from "../loadout";
import { box, merge, tinted } from "./life";

type Wheel = { pivot: Group; mesh: Mesh; front: boolean; radius: number };

export type Vehicle = {
  id: CarId;
  group: Group;
  /** Rolls and pitches; the wheels stay flat on the road. */
  body: Group;
  wheels: Wheel[];
  /** Height of the roof, where the mascot rides. */
  roof: number;
  /** Where a rider sits on an open vehicle; null for closed cars. */
  seat: { y: number; z: number } | null;
  /** Half length, for the blob shadow and the camera. */
  length: number;
  setPaint(hex: string): void;
  setBraking(on: boolean): void;
  /** Spins and steers the wheels, leans the body. */
  animate(distance: number, steer: number, roll: number, pitch: number): void;
  dispose(): void;
};

const GLASS = "#27304a";
const TRIM = "#1b1b24";
const CHROME = "#b9bec9";

type Plan = {
  paint: BufferGeometry[];
  trim: BufferGeometry[];
  head: BufferGeometry[];
  tail: BufferGeometry[];
  wheels: { x: number; z: number; front: boolean }[];
  wheelRadius: number;
  wheelWidth: number;
  roof: number;
  seat: Vehicle["seat"];
  length: number;
  width: number;
};

const P = "#ffffff";

function plan(id: CarId): Plan {
  const four = (x: number, zf: number, zr: number) => [
    { x: -x, z: zf, front: true },
    { x, z: zf, front: true },
    { x: -x, z: zr, front: false },
    { x, z: zr, front: false },
  ];
  switch (id) {
    case "pickup":
      return {
        paint: [box(2.05, 0.62, 5.1, 0, 0.92, 0, P), box(1.95, 0.72, 1.7, 0, 1.56, 0.55, P), box(0.14, 0.42, 2.05, -0.95, 1.42, -1.45, P), box(0.14, 0.42, 2.05, 0.95, 1.42, -1.45, P), box(2.05, 0.42, 0.14, 0, 1.42, -2.48, P), box(2.05, 0.36, 1.2, 0, 1.38, 1.95, P)],
        trim: [box(1.8, 0.5, 0.06, 0, 1.6, 1.42, GLASS), box(1.8, 0.42, 0.06, 0, 1.62, -0.32, GLASS), box(1.97, 0.42, 1.2, 0, 1.62, 0.55, GLASS), box(2.15, 0.2, 0.2, 0, 0.62, 2.6, CHROME), box(2.15, 0.2, 0.2, 0, 0.62, -2.6, CHROME), box(1.3, 0.3, 0.08, 0, 1.0, 2.57, TRIM), box(1.76, 0.06, 1.9, 0, 1.24, -1.45, TRIM)],
        head: [box(0.42, 0.24, 0.08, -0.74, 1.08, 2.57, P), box(0.42, 0.24, 0.08, 0.74, 1.08, 2.57, P)],
        tail: [box(0.3, 0.3, 0.08, -0.82, 1.06, -2.57, P), box(0.3, 0.3, 0.08, 0.82, 1.06, -2.57, P)],
        wheels: four(1.02, 1.65, -1.6),
        wheelRadius: 0.52,
        wheelWidth: 0.36,
        roof: 1.96,
        seat: null,
        length: 2.6,
        width: 2.1,
      };
    case "sports":
      return {
        paint: [box(2.02, 0.4, 4.5, 0, 0.56, 0, P), box(1.9, 0.14, 1.5, 0, 0.8, 1.35, P), box(1.5, 0.08, 1.2, 0, 1.2, -0.45, P), box(1.96, 0.2, 1.1, 0, 0.84, -1.6, P), box(1.96, 0.07, 0.42, 0, 1.24, -2.1, P), box(0.1, 0.3, 0.1, -0.8, 1.06, -2.08, P), box(0.1, 0.3, 0.1, 0.8, 1.06, -2.08, P)],
        trim: [box(1.56, 0.36, 1.9, 0, 0.98, -0.4, GLASS), box(2.08, 0.1, 4.3, 0, 0.36, 0, TRIM), box(1.2, 0.1, 0.08, 0, 0.5, 2.26, TRIM), box(0.5, 0.05, 2.6, 0, 0.9, 0.9, TRIM)],
        head: [box(0.5, 0.12, 0.08, -0.68, 0.7, 2.26, P), box(0.5, 0.12, 0.08, 0.68, 0.7, 2.26, P)],
        tail: [box(1.8, 0.1, 0.08, 0, 0.78, -2.26, P)],
        wheels: four(0.98, 1.4, -1.4),
        wheelRadius: 0.38,
        wheelWidth: 0.34,
        roof: 1.3,
        seat: null,
        length: 2.3,
        width: 2.05,
      };
    case "van":
      return {
        paint: [box(2.06, 1.62, 4.7, 0, 1.3, -0.1, P), box(2.06, 0.7, 0.7, 0, 0.84, 2.3, P), box(1.7, 0.1, 3.4, 0, 2.16, -0.4, P)],
        trim: [box(1.84, 0.62, 0.08, 0, 1.72, 2.26, GLASS), box(2.1, 0.56, 1.3, 0, 1.72, 1.35, GLASS), box(2.1, 0.5, 1.5, 0, 1.72, -1.1, GLASS), box(2.14, 0.2, 0.2, 0, 0.56, 2.62, CHROME), box(2.14, 0.2, 0.2, 0, 0.56, -2.44, CHROME), box(2.1, 0.08, 4.4, 0, 1.05, -0.1, TRIM)],
        head: [box(0.36, 0.26, 0.08, -0.76, 0.94, 2.66, P), box(0.36, 0.26, 0.08, 0.76, 0.94, 2.66, P)],
        tail: [box(0.2, 0.7, 0.08, -0.9, 1.4, -2.46, P), box(0.2, 0.7, 0.08, 0.9, 1.4, -2.46, P)],
        wheels: four(1.0, 1.55, -1.5),
        wheelRadius: 0.44,
        wheelWidth: 0.32,
        roof: 2.3,
        seat: null,
        length: 2.6,
        width: 2.1,
      };
    case "scooter":
      return {
        paint: [box(0.5, 0.62, 0.12, 0, 0.78, 0.6, P), box(0.46, 0.42, 0.86, 0, 0.62, -0.42, P), box(0.3, 0.1, 0.5, 0, 0.36, 0.86, P)],
        trim: [box(0.36, 0.1, 1.0, 0, 0.36, 0.12, TRIM), box(0.1, 0.72, 0.1, 0, 0.92, 0.64, CHROME), box(0.72, 0.07, 0.07, 0, 1.3, 0.62, TRIM), box(0.4, 0.12, 0.74, 0, 0.9, -0.38, TRIM), box(0.5, 0.06, 0.3, 0, 0.72, -0.98, CHROME)],
        head: [box(0.2, 0.2, 0.08, 0, 1.12, 0.7, P)],
        tail: [box(0.22, 0.1, 0.06, 0, 0.74, -0.86, P)],
        wheels: [
          { x: 0, z: 0.86, front: true },
          { x: 0, z: -0.74, front: false },
        ],
        wheelRadius: 0.3,
        wheelWidth: 0.16,
        roof: 0,
        seat: { y: 0.96, z: -0.36 },
        length: 1.2,
        width: 0.8,
      };
    default:
      return {
        paint: [box(1.92, 0.6, 4.2, 0, 0.72, 0, P), box(1.7, 0.1, 2.25, 0, 1.6, -0.3, P), box(1.66, 0.5, 0.12, 0, 1.32, -1.42, P)],
        trim: [box(1.64, 0.56, 2.2, 0, 1.28, -0.28, GLASS), box(2.0, 0.16, 0.2, 0, 0.5, 2.06, TRIM), box(2.0, 0.16, 0.2, 0, 0.5, -2.06, TRIM), box(1.1, 0.16, 0.06, 0, 0.72, 2.11, TRIM), box(1.94, 0.06, 4.0, 0, 0.44, 0, TRIM)],
        head: [box(0.4, 0.18, 0.08, -0.7, 0.84, 2.1, P), box(0.4, 0.18, 0.08, 0.7, 0.84, 2.1, P)],
        tail: [box(0.4, 0.16, 0.08, -0.7, 0.86, -2.1, P), box(0.4, 0.16, 0.08, 0.7, 0.86, -2.1, P)],
        wheels: four(0.95, 1.32, -1.32),
        wheelRadius: 0.4,
        wheelWidth: 0.3,
        roof: 1.66,
        seat: null,
        length: 2.15,
        width: 1.95,
      };
  }
}

let blob: CanvasTexture | null = null;
let blobUsers = 0;

/** A soft dark ellipse: the cheap shadow under the car and the player. */
export function blobShadow(width: number, length: number) {
  if (!blob) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const gradient = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
      gradient.addColorStop(0, "rgba(0,0,0,0.5)");
      gradient.addColorStop(0.6, "rgba(0,0,0,0.3)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 64, 64);
    }
    blob = new CanvasTexture(canvas);
  }
  blobUsers += 1;
  const mesh = new Mesh(new PlaneGeometry(width, length), new MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.05;
  mesh.renderOrder = 1;
  const dispose = () => {
    mesh.geometry.dispose();
    (mesh.material as MeshBasicMaterial).dispose();
    blobUsers -= 1;
    if (blobUsers <= 0 && blob) {
      blob.dispose();
      blob = null;
      blobUsers = 0;
    }
  };
  return { mesh, dispose };
}

/** Builds one of the five player vehicles, nose toward +z. `night` turns the headlights up. */
export function createVehicle(id: CarId, paint: string, night: boolean): Vehicle {
  const p = plan(id);
  const group = new Group();
  const body = new Group();
  const paintMaterial = new MeshLambertMaterial({ color: paint, vertexColors: true });
  const trimMaterial = new MeshLambertMaterial({ vertexColors: true });
  const headMaterial = new MeshBasicMaterial({ color: night ? "#fff6cf" : "#fff0b8" });
  const tailMaterial = new MeshBasicMaterial({ color: "#7a1418" });
  const tyreMaterial = new MeshLambertMaterial({ vertexColors: true });
  const paintMesh = new Mesh(merge(p.paint), paintMaterial);
  const trimMesh = new Mesh(merge(p.trim), trimMaterial);
  const headMesh = new Mesh(merge(p.head), headMaterial);
  const tailMesh = new Mesh(merge(p.tail), tailMaterial);
  body.add(paintMesh, trimMesh, headMesh, tailMesh);

  // Tyre with a lighter hub so the spin is visible.
  const tyre = merge([
    tinted(new CylinderGeometry(p.wheelRadius, p.wheelRadius, p.wheelWidth, 12).rotateZ(Math.PI / 2), "#15151c"),
    tinted(new CylinderGeometry(p.wheelRadius * 0.55, p.wheelRadius * 0.55, p.wheelWidth + 0.04, 6).rotateZ(Math.PI / 2), "#c9ccd4"),
    box(p.wheelWidth + 0.06, p.wheelRadius * 1.5, 0.09, 0, 0, 0, "#3a3c46"),
  ]);
  const wheels: Wheel[] = p.wheels.map((spec) => {
    const pivot = new Group();
    pivot.position.set(spec.x, p.wheelRadius, spec.z);
    const mesh = new Mesh(tyre, tyreMaterial);
    pivot.add(mesh);
    group.add(pivot);
    return { pivot, mesh, front: spec.front, radius: p.wheelRadius };
  });

  const shadow = blobShadow(p.width + 1.3, p.length * 2 + 1.6);
  group.add(body, shadow.mesh);

  // A pool of light on the road ahead, only worth drawing at night.
  let beam: Mesh | null = null;
  if (night) {
    beam = new Mesh(new PlaneGeometry(p.width + 2.4, 9), new MeshBasicMaterial({ color: "#ffe9a8", transparent: true, opacity: 0.16, depthWrite: false }));
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(0, 0.06, p.length + 4.6);
    group.add(beam);
  }

  let spin = 0;
  return {
    id,
    group,
    body,
    wheels,
    roof: p.roof,
    seat: p.seat,
    length: p.length,
    setPaint(hex) {
      paintMaterial.color.set(hex);
    },
    setBraking(on) {
      tailMaterial.color.set(on ? "#ff3b30" : "#7a1418");
    },
    animate(distance, steer, roll, pitch) {
      spin += distance / p.wheelRadius;
      for (const wheel of wheels) {
        wheel.mesh.rotation.x = spin;
        if (wheel.front) wheel.pivot.rotation.y = -steer * 0.5;
      }
      body.rotation.z = roll;
      body.rotation.x = pitch;
    },
    dispose() {
      for (const mesh of [paintMesh, trimMesh, headMesh, tailMesh]) mesh.geometry.dispose();
      tyre.dispose();
      for (const material of [paintMaterial, trimMaterial, headMaterial, tailMaterial, tyreMaterial]) material.dispose();
      shadow.dispose();
      if (beam) {
        beam.geometry.dispose();
        (beam.material as MeshBasicMaterial).dispose();
      }
    },
  };
}
