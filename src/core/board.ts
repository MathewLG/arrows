import { inBounds, step, type Point } from './grid';
import { head, type Arrow, type Level } from './level';

export const EMPTY = -1;

/** Cell index -> arrow index (or EMPTY), skipping arrows already removed. */
export function buildOccupancy(level: Level, removed: ReadonlySet<number> = new Set()): Int32Array {
  const occ = new Int32Array(level.width * level.height).fill(EMPTY);
  level.arrows.forEach((arrow, i) => {
    if (removed.has(i)) return;
    for (const c of arrow.cells) occ[c.y * level.width + c.x] = i;
  });
  return occ;
}

/** On-board cells in front of the head, nearest first, up to the edge. */
export function exitRay(level: Level, arrow: Arrow): Point[] {
  const ray: Point[] = [];
  let p = step(head(arrow), arrow.dir);
  while (inBounds(p, level.width, level.height)) {
    ray.push(p);
    p = step(p, arrow.dir);
  }
  return ray;
}

/**
 * The full path an arrow travels: its own cells, the ray to the edge, and enough
 * off-board cells for the tail to leave. After k steps, segment i sits at track[i + k].
 */
export function exitTrack(level: Level, arrow: Arrow): Point[] {
  const ray = exitRay(level, arrow);
  const beyond: Point[] = [];
  let p = ray.length > 0 ? step(ray[ray.length - 1]!, arrow.dir) : step(head(arrow), arrow.dir);
  for (let i = 0; i < arrow.cells.length; i++) {
    beyond.push(p);
    p = step(p, arrow.dir);
  }
  return [...arrow.cells, ...ray, ...beyond];
}

/** Steps needed for the whole arrow to leave the board when nothing is in the way. */
export function stepsToExit(level: Level, arrow: Arrow): number {
  return arrow.cells.length + exitRay(level, arrow).length;
}

export type SlideResult =
  | { readonly kind: 'exit'; readonly steps: number }
  | {
      readonly kind: 'blocked';
      /** Whole cells travelled before the collision; 0 means it could not move at all. */
      readonly steps: number;
      /** Index of the arrow it hit; equals the moving arrow's own index when it hits itself. */
      readonly blocker: number;
      /** Cell where the collision happens. */
      readonly at: Point;
    };

/**
 * Moves arrow `index` one cell at a time and checks every segment against the board.
 * A segment collides when its next cell holds another arrow, or when two segments of the
 * same arrow would share a cell (the exit ray can cross the arrow's own body, and that is
 * only a collision if the tail has not cleared that cell yet).
 */
export function simulateSlide(level: Level, occ: Int32Array, index: number): SlideResult {
  const arrow = level.arrows[index];
  if (!arrow) throw new Error(`no arrow ${index}`);
  const track = exitTrack(level, arrow);
  const n = arrow.cells.length;
  const total = track.length - n;
  const seen = new Set<number>();
  for (let k = 1; k <= total; k++) {
    seen.clear();
    // Head first so that a collision is reported at the front of the arrow.
    for (let i = n - 1; i >= 0; i--) {
      const p = track[i + k]!;
      if (!inBounds(p, level.width, level.height)) continue;
      const key = p.y * level.width + p.x;
      const o = occ[key]!;
      if (o !== EMPTY && o !== index) return { kind: 'blocked', steps: k - 1, blocker: o, at: p };
      if (seen.has(key)) return { kind: 'blocked', steps: k - 1, blocker: index, at: p };
      seen.add(key);
    }
  }
  return { kind: 'exit', steps: total };
}

/** True when the arrow can never leave because its exit ray runs into its own tail. */
export function isSelfBlocked(level: Level, index: number): boolean {
  const arrow = level.arrows[index];
  if (!arrow) throw new Error(`no arrow ${index}`);
  const occ = new Int32Array(level.width * level.height).fill(EMPTY);
  for (const c of arrow.cells) occ[c.y * level.width + c.x] = index;
  return simulateSlide(level, occ, index).kind === 'blocked';
}
