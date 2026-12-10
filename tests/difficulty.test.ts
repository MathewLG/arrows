import { describe, expect, test } from 'vitest';
import { analyzeDifficulty, hasBend, trapKind, WEIGHTS } from '../src/core/difficulty';
import { DEFAULT_PARAMS, generateLevel } from '../src/core/generator';
import { arrowFrom, toAscii, type Level } from '../src/core/level';
import * as F from './fixtures';

describe('analyzeDifficulty', () => {
  test('a lone free arrow: depth 1, nothing scarce, no traps', () => {
    expect(analyzeDifficulty(F.single)).toMatchObject({ arrows: 1, depth: 1, avgFree: 1, scarcity: 0, trapsFar: 0, trapsHidden: 0 });
  });

  test('a corridor is one long forced chain', () => {
    const d = analyzeDifficulty(F.corridor(5));
    expect(d.depth).toBe(5);
    expect(d.avgFree).toBe(1);
    // Before each move 1 of the remaining 5, 4, 3, 2, 1 arrows is free.
    expect(d.scarcity).toBeCloseTo((4 / 5 + 3 / 4 + 2 / 3 + 1 / 2 + 0) / 5);
  });

  test('longer chains score higher', () => {
    expect(analyzeDifficulty(F.corridor(10)).score).toBeGreaterThan(analyzeDifficulty(F.corridor(3)).score);
  });

  test('workshop: depth follows the longest waiting chain (6 -> 4 -> 5 -> 8 -> 1)', () => {
    expect(analyzeDifficulty(F.workshop).depth).toBe(5);
  });

  test('refuses an unsolvable level', () => {
    expect(() => analyzeDifficulty(F.pinwheel)).toThrow(/unsolvable/);
  });
});

describe('traps', () => {
  test('far: the path looks open for a while, then something is in the way', () => {
    const level: Level = { width: 7, height: 3, arrows: [arrowFrom(0, 0, 'R'), arrowFrom(6, 0, 'DD')] };
    expect(toAscii(level)).toBe('a>....b\n......b\n......v');
    expect(trapKind(level, 0)).toBe('far');
    expect(trapKind(level, 1)).toBe(null);
  });

  test('hidden: the obstacle is the bent body of an arrow whose head points elsewhere', () => {
    const level: Level = { width: 6, height: 3, arrows: [arrowFrom(0, 0, 'R'), arrowFrom(4, 0, 'DDR')] };
    expect(toAscii(level)).toBe('a>..b.\n....b.\n....b>');
    expect(trapKind(level, 0)).toBe('hidden');
  });

  test('not a trap: obstacle right against the head, or a straight bar close by', () => {
    expect(trapKind(F.chainOfTwo, 0)).toBe(null); // one empty cell, straight blocker
    expect(trapKind(F.pinwheel, 0)).toBe(null); // touching
  });

  test('traps that only appear once the board opens up are counted', () => {
    // a>bc   at the start b is right against a's head. Once b leaves downwards,
    // ....   a sees three empty cells and then c: a far trap.
    //  (c is a straight vertical bar at x=5)
    const level: Level = {
      width: 6,
      height: 2,
      arrows: [arrowFrom(0, 0, 'R'), arrowFrom(2, 0, '', 'D'), arrowFrom(5, 0, 'D')],
    };
    expect(trapKind(level, 0)).toBe(null);
    expect(trapKind(level, 0, new Set([1]))).toBe('far');
    expect(analyzeDifficulty(level)).toMatchObject({ trapsFar: 1, trapsHidden: 0 });
  });

  test('hasBend', () => {
    expect(hasBend(arrowFrom(0, 0, 'RRR'))).toBe(false);
    expect(hasBend(arrowFrom(0, 0, 'RD'))).toBe(true);
  });
});

describe('weight calibration', () => {
  test('each term spreads the score by a similar amount over generated levels', () => {
    const sizes = [
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 9],
      [8, 10],
      [9, 12],
    ] as const;
    const terms: Record<'size' | 'depth' | 'scarcity' | 'traps', number[]> = { size: [], depth: [], scarcity: [], traps: [] };
    for (let seed = 0; seed < 300; seed++) {
      const [width, height] = sizes[seed % sizes.length]!;
      const d = analyzeDifficulty(generateLevel(seed, { ...DEFAULT_PARAMS, width, height, depthBias: (seed % 5) / 4 }).level);
      terms.size.push(WEIGHTS.size * Math.sqrt(d.arrows));
      terms.depth.push(WEIGHTS.depth * d.depth);
      terms.scarcity.push(WEIGHTS.scarcity * d.scarcity);
      terms.traps.push(WEIGHTS.trapFar * d.trapsFar + WEIGHTS.trapHidden * d.trapsHidden);
    }
    for (const [name, values] of Object.entries(terms)) {
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
      expect(sd, name).toBeGreaterThan(2);
      expect(sd, name).toBeLessThan(4.5);
    }
  });
});
