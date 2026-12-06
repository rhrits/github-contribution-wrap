/** One paving tile is one contribution square, 2 m across. */
export const TILE = 2;
/** A road is seven tiles wide: one per weekday. The outer two are the footpaths. */
export const ROAD_TILES = 7;
export const BLOCK_TILES = 22;
export const ROAD = ROAD_TILES * TILE;
export const BLOCK = BLOCK_TILES * TILE;
export const PITCH = ROAD + BLOCK;
export const PITCH_TILES = ROAD_TILES + BLOCK_TILES;
/** The ground texture repeats every this many blocks; parks follow the same period. */
export const GROUND_PERIOD = 4;

export type Point = { x: number; z: number };

/** Centre of road `i` on either axis. */
export function roadCentre(i: number) {
  return i * PITCH + ROAD / 2;
}

export type Route = {
  /** Closed polyline along road centre lines; the first point is the month gate. */
  points: Point[];
  cumulative: number[];
  length: number;
};

/** Loop sizes in blocks: [width, depth]. */
export const LOOPS: [number, number][] = [
  [1, 1],
  [2, 1],
  [1, 2],
  [2, 1],
  [1, 2],
];

/** A month's cube route: a loop of streets whose north-west corner is intersection (i0, j0). */
export function routeAt(i0: number, j0: number, w: number, d: number): Route {
  const corner = (i: number, j: number): Point => ({ x: roadCentre(i), z: roadCentre(j) });
  const corners = [corner(i0, j0), corner(i0 + w, j0), corner(i0 + w, j0 + d), corner(i0, j0 + d)];
  const start = { x: (corners[0].x + corners[1].x) / 2, z: corners[0].z };
  const points = [start, corners[1], corners[2], corners[3], corners[0], start];
  const cumulative = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulative.push(cumulative[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  return { points, cumulative, length: cumulative[cumulative.length - 1] };
}

/** Position `s` metres along the route, shifted `lateral` metres to the right of travel. */
export function sampleRoute(route: Route, s: number, lateral: number): Point & { dx: number; dz: number } {
  const wrapped = ((s % route.length) + route.length) % route.length;
  let i = 1;
  while (i < route.cumulative.length - 1 && route.cumulative[i] < wrapped) i += 1;
  const a = route.points[i - 1];
  const b = route.points[i];
  const span = route.cumulative[i] - route.cumulative[i - 1] || 1;
  const t = (wrapped - route.cumulative[i - 1]) / span;
  const dx = (b.x - a.x) / span;
  const dz = (b.z - a.z) / span;
  return { x: a.x + (b.x - a.x) * t - dz * lateral, z: a.z + (b.z - a.z) * t + dx * lateral, dx, dz };
}
