import { EMPTY, buildOccupancy, exitRay, isSelfBlocked, simulateSlide } from './board';
import type { Level } from './level';

/**
 * Who blocks whom. Arrow a is blocked by every other arrow that owns a cell on a's exit
 * ray; the rest of a's path never matters, because the head is always the first segment
 * to enter a new cell. Removing arrows only frees cells, so an arrow that becomes free
 * stays free: there are no dead ends, and the level is solvable exactly when this graph
 * has no cycle and no arrow blocks itself.
 */
export interface DependencyGraph {
  /** blockers[a]: distinct arrows on a's exit ray, nearest first. */
  readonly blockers: readonly (readonly number[])[];
  /** dependents[b]: arrows whose ray b sits on (the reverse edges). */
  readonly dependents: readonly (readonly number[])[];
  /** selfBlocked[a]: the ray runs into a's own tail before it clears. */
  readonly selfBlocked: readonly boolean[];
}

export function dependencyGraph(level: Level): DependencyGraph {
  const occ = buildOccupancy(level);
  const blockers: number[][] = [];
  const dependents: number[][] = level.arrows.map(() => []);
  const selfBlocked: boolean[] = [];
  level.arrows.forEach((arrow, a) => {
    const list: number[] = [];
    for (const p of exitRay(level, arrow)) {
      const o = occ[p.y * level.width + p.x]!;
      if (o !== EMPTY && o !== a && !list.includes(o)) list.push(o);
    }
    blockers.push(list);
    for (const b of list) dependents[b]!.push(a);
    selfBlocked.push(isSelfBlocked(level, a));
  });
  return { blockers, dependents, selfBlocked };
}

export interface SolveResult {
  readonly solvable: boolean;
  /** A valid removal order for every arrow that can leave (all of them when solvable). */
  readonly order: readonly number[];
  /** Arrows that can never leave: part of a cycle, self-blocked, or behind one of those. */
  readonly stuck: readonly number[];
}

/**
 * Kahn's topological sort over the dependency graph. Among the arrows free at the same
 * time it always takes the lowest index, so the order is deterministic.
 * `removed` lets it solve from a mid-game position.
 */
export function solve(level: Level, removed: ReadonlySet<number> = new Set(), graph = dependencyGraph(level)): SolveResult {
  const n = level.arrows.length;
  const pending = new Int32Array(n);
  const ready: number[] = [];
  for (let a = 0; a < n; a++) {
    if (removed.has(a)) continue;
    pending[a] = graph.blockers[a]!.filter((b) => !removed.has(b)).length;
    if (pending[a] === 0 && !graph.selfBlocked[a]) ready.push(a);
  }
  const order: number[] = [];
  while (ready.length > 0) {
    ready.sort((x, y) => x - y);
    const a = ready.shift()!;
    order.push(a);
    for (const d of graph.dependents[a]!) {
      if (removed.has(d)) continue;
      pending[d]!--;
      if (pending[d] === 0 && !graph.selfBlocked[d]) ready.push(d);
    }
  }
  const done = new Set(order);
  const stuck: number[] = [];
  for (let a = 0; a < n; a++) if (!removed.has(a) && !done.has(a)) stuck.push(a);
  return { solvable: stuck.length === 0, order, stuck };
}

/** Arrows that can leave right now. Any of them is a safe hint, since no move ever hurts. */
export function freeArrows(level: Level, removed: ReadonlySet<number> = new Set()): number[] {
  const occ = buildOccupancy(level, removed);
  const free: number[] = [];
  level.arrows.forEach((_, i) => {
    if (!removed.has(i) && simulateSlide(level, occ, i).kind === 'exit') free.push(i);
  });
  return free;
}

export type OrderCheck = { readonly ok: true } | { readonly ok: false; readonly failedAt: number; readonly reason: string };

/**
 * Replays an order with the step-by-step slide simulation, independent of the graph.
 * Used to cross-check the solver and to validate hand-made solutions.
 */
export function verifyOrder(level: Level, order: readonly number[]): OrderCheck {
  const removed = new Set<number>();
  for (let s = 0; s < order.length; s++) {
    const a = order[s]!;
    if (a < 0 || a >= level.arrows.length) return { ok: false, failedAt: s, reason: `no arrow ${a}` };
    if (removed.has(a)) return { ok: false, failedAt: s, reason: `arrow ${a} already removed` };
    const r = simulateSlide(level, buildOccupancy(level, removed), a);
    if (r.kind === 'blocked') return { ok: false, failedAt: s, reason: `arrow ${a} hits arrow ${r.blocker}` };
    removed.add(a);
  }
  if (removed.size !== level.arrows.length) {
    return { ok: false, failedAt: order.length, reason: `${level.arrows.length - removed.size} arrows left on the board` };
  }
  return { ok: true };
}
