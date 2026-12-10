import { DIRS, OPPOSITE, inBounds, step, type Dir, type Point } from './grid';
import type { Arrow, Level } from './level';
import { mulberry32, type Rng } from './rng';

export interface GenParams {
  readonly width: number;
  readonly height: number;
  /** Cells per arrow, head included. */
  readonly minLength: number;
  readonly maxLength: number;
  /** Chance that the body turns at each cell while it grows (0 = straight bars). */
  readonly turnChance: number;
  /** Stop adding arrows once this fraction of the board is covered. */
  readonly fill: number;
  /**
   * 0..1. How strongly new arrows go for the cells that lengthen the longest chain of
   * waiting arrows. 0 places arrows anywhere legal; 1 makes a cell on top of a chain of
   * height h about 9^h times more likely, which builds deep, sequential puzzles.
   */
  readonly depthBias: number;
}

export const DEFAULT_PARAMS: GenParams = {
  width: 7,
  height: 9,
  minLength: 2,
  maxLength: 6,
  turnChance: 0.35,
  fill: 1,
  depthBias: 0.25,
};

export interface Generated {
  readonly level: Level;
  /** The reverse of the construction order: a solution known by construction. */
  readonly intendedOrder: readonly number[];
  readonly seed: number;
}

const NONE = -1;

/**
 * Builds a level backwards. Picture the finished board being played in reverse: each
 * arrow flies back in from outside the board, travelling along its exit ray, and parks.
 * A placement is legal only if that ray is empty right now. When the level is played
 * forwards the arrows leave in the opposite order, and each one finds its ray exactly as
 * empty as it was when it came in, because everything placed after it is already gone.
 *
 * So the invariant is: an arrow's ray may only ever be covered by arrows placed later.
 * Those later arrows are what make it "blocked" at the start, and they are guaranteed to
 * leave first. No cycles can form, and a solution exists for every seed.
 */
export function generateLevel(seed: number, params: GenParams = DEFAULT_PARAMS): Generated {
  const rng = mulberry32(seed);
  const { width, height } = params;
  const size = width * height;
  const key = (p: Point) => p.y * width + p.x;

  /** Arrow index on each cell, in construction order. */
  const owner = new Int32Array(size).fill(NONE);
  /** Highest construction index among arrows whose exit ray covers the cell. */
  const rayOwner = new Int32Array(size).fill(NONE);
  /**
   * Longest chain an arrow placed on this cell would sit on top of. An arrow's height is
   * 1 + the tallest height among the arrows it blocks; heights of earlier arrows never
   * change, because new arrows only ever block, they are never blocked.
   */
  const rayHeight = new Int32Array(size);
  const heights: number[] = [];
  const placed: { cells: Point[]; dir: Dir }[] = [];
  let covered = 0;

  const rayOf = (head: Point, dir: Dir): Point[] => {
    const ray: Point[] = [];
    for (let p = step(head, dir); inBounds(p, width, height); p = step(p, dir)) ray.push(p);
    return ray;
  };
  const isFree = (p: Point) => inBounds(p, width, height) && owner[key(p)] === NONE;
  // Powers by repeated multiplication: Math.pow / ** may round differently across JS
  // engines, and the daily challenge must come out identical on every phone.
  const pullBase = 1 + 8 * params.depthBias;
  const pullPow: number[] = [1];
  const pull = (p: Point) => {
    const h = rayHeight[key(p)]!;
    while (pullPow.length <= h) pullPow.push(pullPow[pullPow.length - 1]! * pullBase);
    return pullPow[h]!;
  };

  const commit = (cells: Point[], dir: Dir) => {
    const index = placed.length;
    placed.push({ cells, dir });
    let height = 1;
    for (const c of cells) {
      owner[key(c)] = index;
      height = Math.max(height, rayHeight[key(c)]! + 1);
    }
    heights.push(height);
    for (const p of rayOf(cells[cells.length - 1]!, dir)) {
      rayOwner[key(p)] = index;
      rayHeight[key(p)] = Math.max(rayHeight[key(p)]!, height);
    }
    covered += cells.length;
  };

  /**
   * Grows a body backwards from the head: the neck sits straight behind the head so the
   * arrowhead always reads clearly, then the body wanders with occasional turns. Cells on
   * the arrow's own ray are off limits, otherwise it would crash into its own tail.
   */
  const growBody = (head: Point, dir: Dir, ownRay: ReadonlySet<number>): Point[] => {
    const target = params.minLength + rng.int(params.maxLength - params.minLength + 1);
    const body: Point[] = [head];
    const used = new Set([key(head)]);
    let heading: Dir = OPPOSITE[dir];
    while (body.length < target) {
      const end = body[body.length - 1]!;
      const options = (body.length === 1 ? [heading] : DIRS).filter((d) => {
        const p = step(end, d);
        return isFree(p) && !used.has(key(p)) && !ownRay.has(key(p));
      });
      if (options.length === 0) break;
      const weights = options.map((d) => {
        const w = d === heading ? 1 - params.turnChance : params.turnChance;
        return w * pull(step(end, d)) + 1e-6;
      });
      const d = weightedPick(rng, options, weights);
      heading = d;
      const p = step(end, d);
      body.push(p);
      used.add(key(p));
    }
    return body.reverse();
  };

  const maxFailures = size * 2;
  let failures = 0;
  while (covered < params.fill * size && failures < maxFailures) {
    const heads: { head: Point; dir: Dir; weight: number }[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const head = { x, y };
        if (!isFree(head)) continue;
        for (const dir of DIRS) {
          if (!rayOf(head, dir).every(isFree)) continue;
          const neck = step(head, OPPOSITE[dir]);
          if (params.minLength > 1 && !isFree(neck)) continue;
          const weight = Math.max(pull(head), isFree(neck) ? pull(neck) : 0);
          heads.push({ head, dir, weight });
        }
      }
    }
    if (heads.length === 0) break;
    const choice = weightedPick(rng, heads, heads.map((h) => h.weight));
    const ownRay = new Set(rayOf(choice.head, choice.dir).map(key));
    const cells = growBody(choice.head, choice.dir, ownRay);
    if (cells.length < params.minLength) {
      failures++;
      continue;
    }
    commit(cells, choice.dir);
  }

  // Only top up gaps when a full board was asked for; a lower fill leaves them open.
  if (params.fill >= 1) extendTails(placed, owner, rayOwner, width, height, params.maxLength + 2);

  // Present arrows in reading order of their heads, so indices say nothing about the
  // solution and keyboard navigation follows the board.
  const byHead = placed
    .map((a, built) => ({ a, built, h: a.cells[a.cells.length - 1]! }))
    .sort((p, q) => p.h.y - q.h.y || p.h.x - q.h.x);
  const newIndex = new Int32Array(placed.length);
  byHead.forEach((e, i) => (newIndex[e.built] = i));
  const arrows: Arrow[] = byHead.map((e) => ({ cells: e.a.cells, dir: e.a.dir }));
  const intendedOrder = placed.map((_, built) => newIndex[placed.length - 1 - built]!);
  return { level: { width, height, arrows }, intendedOrder, seed };
}

/**
 * Fills leftover gaps by growing tails into empty neighbours. A tail of arrow k may take
 * cell c only if every ray through c belongs to an arrow built before k, which keeps the
 * invariant (rays are only covered by later arrows). Its own ray fails that test by
 * definition, so an arrow can never grow into its own path.
 */
function extendTails(
  placed: { cells: Point[]; dir: Dir }[],
  owner: Int32Array,
  rayOwner: Int32Array,
  width: number,
  height: number,
  cap: number,
): void {
  let changed = true;
  while (changed) {
    changed = false;
    placed.forEach((arrow, k) => {
      if (arrow.cells.length >= cap) return;
      const tail = arrow.cells[0]!;
      // A single cell is all head: it may only grow a straight neck behind itself.
      const options = arrow.cells.length === 1 ? [OPPOSITE[arrow.dir]] : DIRS;
      for (const d of options) {
        const c = step(tail, d);
        if (!inBounds(c, width, height)) continue;
        const i = c.y * width + c.x;
        if (owner[i] !== NONE || rayOwner[i]! >= k) continue;
        arrow.cells.unshift(c);
        owner[i] = k;
        changed = true;
        return;
      }
    });
  }
}

function weightedPick<T>(rng: Rng, items: readonly T[], weights: readonly number[]): T {
  let total = 0;
  for (const w of weights) total += w;
  let r = rng.next() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]!;
    if (r < 0) return items[i]!;
  }
  return items[items.length - 1]!;
}
