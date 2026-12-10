import { describe, expect, test } from 'vitest';
import { arrowFrom, head, toAscii, transpose, validateLevel, type Level } from '../src/core/level';
import { dependencyGraph, solve } from '../src/core/solver';
import { analyzeDifficulty } from '../src/core/difficulty';
import { DEFAULT_PARAMS, generateLevel } from '../src/core/generator';
import * as F from './fixtures';

describe('arrowFrom', () => {
  test('follows the moves from the tail and points along the last move', () => {
    const a = arrowFrom(0, 0, 'RRD');
    expect(a.cells).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
    ]);
    expect(a.dir).toBe('D');
    expect(head(a)).toEqual({ x: 2, y: 1 });
  });

  test('accepts an explicit head direction that turns at the head', () => {
    expect(arrowFrom(1, 2, 'D', 'L').dir).toBe('L');
  });

  test('a single cell needs a direction', () => {
    expect(() => arrowFrom(0, 0, '')).toThrow();
    expect(arrowFrom(0, 0, '', 'U').cells).toHaveLength(1);
  });

  test('rejects unknown moves', () => {
    expect(() => arrowFrom(0, 0, 'RX')).toThrow(/invalid move/);
  });
});

describe('validateLevel', () => {
  test('all fixtures are well formed', () => {
    for (const [name, level] of Object.entries(F)) {
      if (typeof level === 'function') continue;
      expect(validateLevel(level), name).toEqual([]);
    }
  });

  test('reports overlap, out of bounds, gaps, loops and reversed heads', () => {
    const bad: Level = {
      width: 3,
      height: 3,
      arrows: [
        arrowFrom(0, 0, 'R'),
        arrowFrom(1, 0, 'D'), // overlaps arrow 0
        arrowFrom(2, 2, 'R'), // leaves the board
        { cells: [{ x: 0, y: 2 }, { x: 2, y: 1 }], dir: 'R' }, // not adjacent
        arrowFrom(0, 1, 'RL', 'L'), // visits (0,1) twice
        arrowFrom(1, 2, '', 'U'),
        { cells: [{ x: 2, y: 0 }, { x: 2, y: 1 }], dir: 'U' }, // head points back
      ],
    };
    const errors = validateLevel(bad).join('\n');
    expect(errors).toMatch(/arrows 0 and 1 overlap at \(1,0\)/);
    expect(errors).toMatch(/arrow 2: cell \(3,2\) is outside/);
    expect(errors).toMatch(/arrow 3: \(0,2\) and \(2,1\) are not adjacent/);
    expect(errors).toMatch(/arrow 4: path visits \(0,1\) twice/);
    expect(errors).toMatch(/arrow 6: head points back/);
    expect(errors).not.toMatch(/arrow 5/);
  });

  test('rejects an empty or invalid board size', () => {
    expect(validateLevel({ width: 0, height: 3, arrows: [] })).toHaveLength(1);
  });
});

describe('toAscii', () => {
  test('the pictures in the fixture comments match the data', () => {
    expect(toAscii(F.workshop)).toBe(['aa>..^', 'cjj>.b', 'chggi^', 'v<.v..', 'd....^', 'veee>f'].join('\n'));
    expect(toAscii(F.selfCrossBlocked)).toBe('aaa\n.^a');
    expect(toAscii(F.blockedAfterTurns)).toBe(['a.......', 'a.......', 'aaa>...b', '.......b', '.......v'].join('\n'));
  });

  test('hides removed arrows', () => {
    expect(toAscii(F.chainOfTwo, new Set([1]))).toBe('a>..\n....');
  });
});

describe('transpose', () => {
  test('swaps axes and directions, and is its own inverse', () => {
    const t = transpose(F.elbow);
    expect(t.width).toBe(F.elbow.height);
    expect(t.arrows[0]).toEqual({ cells: [{ x: 1, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 1 }], dir: 'R' });
    expect(transpose(t)).toEqual(F.elbow);
  });

  test('keeps the puzzle: same blockers, same solution, same difficulty', () => {
    for (const level of [F.workshop, F.blockedAfterTurns, F.selfCrossFree, generateLevel(11, DEFAULT_PARAMS).level]) {
      const t = transpose(level);
      expect(validateLevel(t)).toEqual([]);
      expect(dependencyGraph(t)).toEqual(dependencyGraph(level));
      expect(solve(t)).toEqual(solve(level));
      expect(analyzeDifficulty(t)).toEqual(analyzeDifficulty(level));
    }
    expect(solve(transpose(F.selfCrossBlocked)).solvable).toBe(false);
  });
});
