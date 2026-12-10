import { describe, expect, test } from 'vitest';
import { buildOccupancy, exitTrack, isSelfBlocked, simulateSlide, stepsToExit } from '../src/core/board';
import type { Point } from '../src/core/grid';
import { arrowFrom, toAscii, type Level } from '../src/core/level';
import * as F from './fixtures';

const slide = (level: Level, i: number, removed = new Set<number>()) =>
  simulateSlide(level, buildOccupancy(level, removed), i);

/** Where every segment of arrow i sits after k whole steps, tail first. */
function segmentsAt(level: Level, i: number, k: number): Point[] {
  const arrow = level.arrows[i]!;
  const track = exitTrack(level, arrow);
  return arrow.cells.map((_, s) => track[s + k]!);
}

describe('exitTrack', () => {
  test('is body, then the ray to the edge, then one off-board cell per segment', () => {
    const track = exitTrack(F.elbow, F.elbow.arrows[0]!);
    expect(track).toEqual([
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 1, y: 3 },
      { x: 1, y: 4 },
      { x: 1, y: 5 },
      { x: 1, y: 6 },
    ]);
  });
});

describe('simulateSlide', () => {
  test('a free arrow leaves after body length + ray length steps', () => {
    expect(slide(F.single, 0)).toEqual({ kind: 'exit', steps: 4 });
    expect(stepsToExit(F.single, F.single.arrows[0]!)).toBe(4);
  });

  test('the body follows the bend: segments go round the corner, not through it', () => {
    expect(slide(F.elbow, 0)).toEqual({ kind: 'exit', steps: 4 });
    expect(segmentsAt(F.elbow, 0, 1)).toEqual([
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 1, y: 3 },
    ]);
    expect(segmentsAt(F.elbow, 0, 2)).toEqual([
      { x: 1, y: 2 },
      { x: 1, y: 3 },
      { x: 1, y: 4 },
    ]);
  });

  test('blocked after two turns: travels up to the obstacle and reports it', () => {
    expect(slide(F.blockedAfterTurns, 0)).toEqual({ kind: 'blocked', steps: 3, blocker: 1, at: { x: 7, y: 2 } });
    // With the obstacle gone it leaves through the right edge.
    expect(slide(F.blockedAfterTurns, 0, new Set([1]))).toEqual({ kind: 'exit', steps: 6 + 4 });
  });

  test('an arrow that touches its blocker cannot move at all', () => {
    expect(slide(F.pinwheel, 0)).toMatchObject({ kind: 'blocked', steps: 0, blocker: 1 });
  });

  test('crossing its own tail is fine when the tail has already moved on', () => {
    expect(slide(F.selfCrossFree, 0)).toEqual({ kind: 'exit', steps: 5 });
    expect(isSelfBlocked(F.selfCrossFree, 0)).toBe(false);
  });

  test('crossing its own body before it clears is a collision with itself', () => {
    expect(slide(F.selfCrossBlocked, 0)).toEqual({ kind: 'blocked', steps: 0, blocker: 0, at: { x: 1, y: 0 } });
    expect(isSelfBlocked(F.selfCrossBlocked, 0)).toBe(true);
  });

  test('a long body can hit itself after moving: the check covers the whole path', () => {
    // Spiral, 11 cells, tail at (0,1). The head at (1,2) points up. Step 1 into (1,1)
    // is fine. Step 2 needs (1,0), and the tail, which starts two cells before (1,0)
    // along the path, reaches it on that same step.
    //   aaaa
    //   a..a
    //   .^.a
    //   .aaa
    const level: Level = { width: 4, height: 4, arrows: [arrowFrom(0, 1, 'URRRDDDLLU')] };
    expect(toAscii(level)).toBe('aaaa\na..a\n.^.a\n.aaa');
    expect(slide(level, 0)).toEqual({ kind: 'blocked', steps: 1, blocker: 0, at: { x: 1, y: 0 } });
    // Two segments shorter, the tail clears (1,0) in time and the arrow escapes.
    const shorter: Level = { width: 4, height: 4, arrows: [arrowFrom(1, 0, 'RRDDDLLU')] };
    expect(slide(shorter, 0)).toMatchObject({ kind: 'exit' });
  });

  test('other arrows count, removed arrows do not', () => {
    expect(slide(F.chainOfTwo, 0)).toEqual({ kind: 'blocked', steps: 1, blocker: 1, at: { x: 3, y: 0 } });
    expect(slide(F.chainOfTwo, 0, new Set([1]))).toEqual({ kind: 'exit', steps: 4 });
  });
});
