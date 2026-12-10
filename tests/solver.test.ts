import { describe, expect, test } from 'vitest';
import type { Level } from '../src/core/level';
import { dependencyGraph, freeArrows, solve, verifyOrder } from '../src/core/solver';
import * as F from './fixtures';

describe('dependencyGraph', () => {
  test('workshop: blockers listed nearest first, matching the comment in fixtures', () => {
    const g = dependencyGraph(F.workshop);
    expect(g.blockers).toEqual([[1], [], [3], [], [5], [8, 1], [4], [2], [1], [1]]);
    expect(g.dependents[1]).toEqual([0, 5, 8, 9]);
    expect(g.selfBlocked.every((s) => !s)).toBe(true);
  });

  test('only the ray counts: an arrow beside the path is not a blocker', () => {
    // b sits next to a's body, not in front of its head.
    const level: Level = {
      width: 3,
      height: 2,
      arrows: [
        { cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }], dir: 'R' },
        { cells: [{ x: 0, y: 1 }], dir: 'L' },
      ],
    };
    expect(dependencyGraph(level).blockers).toEqual([[], []]);
  });
});

describe('solve', () => {
  test('hand-made solvable levels return an order the simulation accepts', () => {
    for (const level of [F.single, F.chainOfTwo, F.elbow, F.selfCrossFree, F.blockedAfterTurns, F.workshop]) {
      const r = solve(level);
      expect(r.solvable).toBe(true);
      expect(r.stuck).toEqual([]);
      expect(verifyOrder(level, r.order)).toEqual({ ok: true });
    }
  });

  test('order is deterministic: lowest free index first', () => {
    expect(solve(F.chainOfTwo).order).toEqual([1, 0]);
    expect(solve(F.workshop).order).toEqual([1, 0, 3, 2, 7, 8, 5, 4, 6, 9]);
  });

  test('a cycle is unsolvable and every arrow in it is stuck', () => {
    expect(solve(F.pinwheel)).toEqual({ solvable: false, order: [], stuck: [0, 1, 2, 3] });
  });

  test('a self-blocked arrow is stuck, and so is anything waiting behind it', () => {
    expect(solve(F.selfCrossBlocked)).toEqual({ solvable: false, order: [], stuck: [0] });
    const behind: Level = {
      width: 4,
      height: 3,
      arrows: [...F.selfCrossBlocked.arrows, { cells: [{ x: 3, y: 0 }], dir: 'L' }],
    };
    // Arrow 1 points left into arrow 0, which can never leave.
    expect(solve(behind)).toMatchObject({ solvable: false, stuck: [0, 1] });
  });

  test('partially solvable: free arrows are still listed in order', () => {
    const level: Level = {
      width: 4,
      height: 2,
      arrows: [...F.pinwheel.arrows, { cells: [{ x: 3, y: 0 }], dir: 'R' }],
    };
    expect(solve(level)).toEqual({ solvable: false, order: [4], stuck: [0, 1, 2, 3] });
  });

  test('a long chain comes out from the far end', () => {
    const r = solve(F.corridor(40));
    expect(r.order).toEqual(Array.from({ length: 40 }, (_, i) => 39 - i));
  });

  test('solves from a mid-game position', () => {
    const removed = new Set([1, 0]);
    const r = solve(F.workshop, removed);
    expect(r.solvable).toBe(true);
    expect(r.order).not.toContain(0);
    expect(verifyOrder(F.workshop, [1, 0, ...r.order])).toEqual({ ok: true });
  });

  test('does not depend on the order arrows are listed in', () => {
    const reversed: Level = { ...F.workshop, arrows: [...F.workshop.arrows].reverse() };
    const r = solve(reversed);
    expect(r.solvable).toBe(true);
    expect(verifyOrder(reversed, r.order)).toEqual({ ok: true });
  });
});

describe('freeArrows', () => {
  test('lists what can leave now, and grows as arrows leave', () => {
    expect(freeArrows(F.workshop)).toEqual([1, 3]);
    expect(freeArrows(F.workshop, new Set([1]))).toEqual([0, 3, 8, 9]);
    expect(freeArrows(F.pinwheel)).toEqual([]);
  });
});

describe('verifyOrder', () => {
  test('rejects a move into an obstacle, repeats, unknown arrows and leftovers', () => {
    expect(verifyOrder(F.chainOfTwo, [0, 1])).toEqual({ ok: false, failedAt: 0, reason: 'arrow 0 hits arrow 1' });
    expect(verifyOrder(F.chainOfTwo, [1, 1])).toMatchObject({ ok: false, failedAt: 1 });
    expect(verifyOrder(F.chainOfTwo, [7])).toMatchObject({ ok: false, failedAt: 0 });
    expect(verifyOrder(F.chainOfTwo, [1])).toMatchObject({ ok: false, failedAt: 1 });
  });
});
