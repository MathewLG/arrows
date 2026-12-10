import { buildOccupancy, exitRay, EMPTY } from './board';
import { dirBetween, samePoint } from './grid';
import { head, type Arrow, type Level } from './level';
import { dependencyGraph, solve, type DependencyGraph } from './solver';

export interface Difficulty {
  readonly arrows: number;
  readonly cells: number;
  /** Longest chain of "a waits for b waits for c...", counting arrows. 1 = everything free. */
  readonly depth: number;
  /** Average number of arrows that can leave, over every step of the solution. */
  readonly avgFree: number;
  /** Average share of the remaining arrows that are blocked, 0..1. */
  readonly scarcity: number;
  /** Arrows that at some point during the solution are blocked behind two or more empty cells. */
  readonly trapsFar: number;
  /** Arrows that at some point are blocked by the bent body of another arrow pointing elsewhere. */
  readonly trapsHidden: number;
  readonly score: number;
}

/**
 * Weights for the score, chosen so that over a mixed sample of generated levels each of
 * the four terms (size, depth, scarcity, traps) spreads the score by a similar amount,
 * a standard deviation of roughly 3 points. tests/difficulty.test.ts checks that balance.
 * A hidden trap weighs twice a far one.
 */
export const WEIGHTS = {
  // sqrt rather than log: IEEE 754 requires sqrt to be exact on every engine, log does
  // not, and a one-ulp difference could flip which candidate the daily challenge picks.
  size: 3.5, // times the square root of the number of arrows
  depth: 1.5, // per arrow in the longest waiting chain
  scarcity: 20, // scarcity runs 0..1
  trapFar: 1.5,
  trapHidden: 3,
} as const;

/**
 * Scores a level from its dependency graph. The level must be solvable.
 *
 * - depth: the forced sequence the player has to discover.
 * - scarcity: how hard the next free arrow is to find among the ones still there.
 * - traps: arrows that invite a wrong tap, see trapKind().
 * - size: more arrows to read, on a bigger board.
 */
export function analyzeDifficulty(level: Level, graph: DependencyGraph = dependencyGraph(level)): Difficulty {
  const result = solve(level, new Set(), graph);
  if (!result.solvable) throw new Error(`cannot score an unsolvable level (stuck: ${result.stuck.join(', ')})`);
  const n = level.arrows.length;

  const chain = new Int32Array(n);
  let depth = 0;
  for (const a of result.order) {
    let longest = 0;
    for (const b of graph.blockers[a]!) longest = Math.max(longest, chain[b]!);
    chain[a] = longest + 1;
    depth = Math.max(depth, chain[a]!);
  }

  // Replay the solver's order and count, before each move, how many arrows could leave.
  const pending = graph.blockers.map((b) => b.length);
  let free = pending.filter((p) => p === 0).length;
  let freeSum = 0;
  let blockedShare = 0;
  result.order.forEach((a, s) => {
    freeSum += free;
    blockedShare += 1 - free / (n - s);
    free--;
    for (const d of graph.dependents[a]!) if (--pending[d]! === 0) free++;
  });
  const avgFree = n > 0 ? freeSum / n : 0;
  const scarcity = n > 0 ? blockedShare / n : 0;

  // Traps are counted along the solution, not only on the full starting board: a dense
  // board has few gaps, and the misleading open paths appear as it empties. Each arrow
  // counts once, by the worst kind it shows before it leaves.
  const worst = new Array<TrapKind>(n).fill(null);
  const removed = new Set<number>();
  for (const next of result.order) {
    const occ = buildOccupancy(level, removed);
    for (let a = 0; a < n; a++) {
      if (removed.has(a) || worst[a] === 'hidden') continue;
      const kind = trapKindOn(level, occ, a);
      if (kind === 'hidden' || (kind === 'far' && worst[a] === null)) worst[a] = kind;
    }
    removed.add(next);
  }
  const trapsFar = worst.filter((k) => k === 'far').length;
  const trapsHidden = worst.filter((k) => k === 'hidden').length;

  const score =
    WEIGHTS.size * Math.sqrt(n) +
    WEIGHTS.depth * depth +
    WEIGHTS.scarcity * scarcity +
    WEIGHTS.trapFar * trapsFar +
    WEIGHTS.trapHidden * trapsHidden;

  return {
    arrows: n,
    cells: level.width * level.height,
    depth,
    avgFree,
    scarcity,
    trapsFar,
    trapsHidden,
    score: Math.round(score * 10) / 10,
  };
}

export type TrapKind = 'hidden' | 'far' | null;

/**
 * Does arrow `a` look free when it is not, with the arrows in `removed` already gone?
 *
 * - 'hidden': the first thing in its way is a body segment of another arrow, that arrow
 *   bends somewhere, its head is not on a's path, and there is at least one empty cell
 *   before it. People read heads; a bent body crossing the path is easy to miss.
 * - 'far': at least two empty cells before the obstacle, so the path looks open.
 *
 * An arrow that fits both counts as 'hidden'. Arrows that are free, or whose obstacle is
 * right against the head, are not traps.
 */
export function trapKind(level: Level, a: number, removed: ReadonlySet<number> = new Set()): TrapKind {
  return trapKindOn(level, buildOccupancy(level, removed), a);
}

function trapKindOn(level: Level, occ: Int32Array, a: number): TrapKind {
  const arrow = level.arrows[a];
  if (!arrow) throw new Error(`no arrow ${a}`);
  const ray = exitRay(level, arrow);
  const hit = ray.findIndex((p) => {
    const o = occ[p.y * level.width + p.x]!;
    return o !== EMPTY && o !== a;
  });
  if (hit === -1) return null;
  const emptyBefore = hit;
  const cell = ray[hit]!;
  const b = level.arrows[occ[cell.y * level.width + cell.x]!]!;
  const bHead = head(b);
  const bHeadOnPath = ray.some((p) => samePoint(p, bHead));
  if (emptyBefore >= 1 && !samePoint(cell, bHead) && !bHeadOnPath && hasBend(b)) return 'hidden';
  if (emptyBefore >= 2) return 'far';
  return null;
}

export function hasBend(arrow: Arrow): boolean {
  const c = arrow.cells;
  for (let i = 2; i < c.length; i++) {
    if (dirBetween(c[i - 2]!, c[i - 1]!) !== dirBetween(c[i - 1]!, c[i]!)) return true;
  }
  return false;
}
