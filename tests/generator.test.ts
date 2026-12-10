import { describe, expect, test } from 'vitest';
import { isSelfBlocked } from '../src/core/board';
import { dirBetween } from '../src/core/grid';
import { DEFAULT_PARAMS, generateLevel, type GenParams } from '../src/core/generator';
import { toAscii, validateLevel, type Level } from '../src/core/level';
import { analyzeDifficulty } from '../src/core/difficulty';
import { generateNear } from '../src/core/pick';
import { deriveSeed, hashString, mulberry32 } from '../src/core/rng';
import { solve, verifyOrder } from '../src/core/solver';

const SIZES: readonly (readonly [number, number])[] = [
  [3, 3],
  [4, 5],
  [5, 5],
  [6, 7],
  [7, 9],
  [8, 10],
  [9, 12],
  [12, 4],
];

/** A spread of parameter sets, so the properties are not tested on the defaults only. */
function paramsFor(seed: number): GenParams {
  const [width, height] = SIZES[seed % SIZES.length]!;
  const minLength = 1 + (seed % 3);
  return {
    width,
    height,
    minLength,
    maxLength: minLength + (seed % 5),
    turnChance: (seed % 4) / 4,
    fill: seed % 7 === 0 ? 0.7 : 1,
    depthBias: (seed % 5) / 4,
  };
}

const coverage = (level: Level) =>
  level.arrows.reduce((n, a) => n + a.cells.length, 0) / (level.width * level.height);

describe('generator properties over many seeds', () => {
  const SEEDS = 800;

  test(`every level is well formed and solvable, by solver and by construction (${SEEDS} seeds)`, () => {
    for (let seed = 0; seed < SEEDS; seed++) {
      const params = paramsFor(seed);
      const { level, intendedOrder } = generateLevel(seed, params);
      const ctx = `seed ${seed}\n${toAscii(level)}`;
      expect(validateLevel(level), ctx).toEqual([]);
      expect(level.arrows.length, ctx).toBeGreaterThan(0);

      const r = solve(level);
      expect(r.solvable, ctx).toBe(true);
      // Two independent checks: the solver's own order, and the reverse of the build order,
      // both replayed with the step simulation.
      expect(verifyOrder(level, r.order), ctx).toEqual({ ok: true });
      expect(verifyOrder(level, intendedOrder), ctx).toEqual({ ok: true });

      level.arrows.forEach((arrow, i) => {
        expect(isSelfBlocked(level, i), ctx).toBe(false);
        // Lengths stay in range (tail top-up may add up to two cells).
        expect(arrow.cells.length, ctx).toBeGreaterThanOrEqual(params.minLength);
        expect(arrow.cells.length, ctx).toBeLessThanOrEqual(params.maxLength + 2);
        // The neck is straight behind the head, so the arrowhead reads clearly.
        const n = arrow.cells.length;
        if (n >= 2) expect(dirBetween(arrow.cells[n - 2]!, arrow.cells[n - 1]!), ctx).toBe(arrow.dir);
      });
    }
  });

  test('is deterministic: same seed and params, same level', () => {
    for (let seed = 0; seed < 200; seed++) {
      const params = paramsFor(seed);
      expect(generateLevel(seed, params)).toEqual(generateLevel(seed, params));
    }
  });

  test('different seeds give different levels', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 200; seed++) seen.add(toAscii(generateLevel(seed, DEFAULT_PARAMS).level));
    expect(seen.size).toBeGreaterThanOrEqual(198);
  });

  test('a full board is mostly covered; a partial fill stops early', () => {
    let full = 0;
    let partial = 0;
    for (let seed = 0; seed < 100; seed++) {
      full += coverage(generateLevel(seed, DEFAULT_PARAMS).level);
      partial += coverage(generateLevel(seed, { ...DEFAULT_PARAMS, fill: 0.6 }).level);
    }
    expect(full / 100).toBeGreaterThan(0.9);
    expect(partial / 100).toBeLessThan(0.75);
  });

  test('depthBias makes puzzles deeper on average', () => {
    const avgDepth = (depthBias: number) => {
      let sum = 0;
      for (let seed = 0; seed < 200; seed++) {
        sum += analyzeDifficulty(generateLevel(seed, { ...DEFAULT_PARAMS, depthBias }).level).depth;
      }
      return sum / 200;
    };
    expect(avgDepth(1)).toBeGreaterThan(avgDepth(0) + 0.8);
  });

  test('regression pin: seed 7 on the default board', () => {
    // If this changes, every saved level number and past daily challenge changes with it.
    // Update the pin only on purpose.
    expect(toAscii(generateLevel(7, DEFAULT_PARAMS).level)).toMatchSnapshot();
  });
});

describe('generateNear', () => {
  test('keeps the candidate closest to the target, deterministically', () => {
    for (const target of [15, 30, 45]) {
      const picked = generateNear(42, DEFAULT_PARAMS, target, 8);
      expect(generateNear(42, DEFAULT_PARAMS, target, 8)).toEqual(picked);
      for (let i = 0; i < 8; i++) {
        const other = analyzeDifficulty(generateLevel(deriveSeed(42, i), DEFAULT_PARAMS).level);
        expect(Math.abs(picked.difficulty.score - target)).toBeLessThanOrEqual(Math.abs(other.score - target));
      }
    }
  });

  test('a higher target gives a harder level on the same board', () => {
    let easy = 0;
    let hard = 0;
    for (let seed = 0; seed < 30; seed++) {
      easy += generateNear(seed, DEFAULT_PARAMS, 20).difficulty.score;
      hard += generateNear(seed, DEFAULT_PARAMS, 45).difficulty.score;
    }
    expect(hard / 30).toBeGreaterThan(easy / 30 + 8);
  });
});

describe('rng', () => {
  test('mulberry32 is reproducible and stays in range', () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    for (let i = 0; i < 1000; i++) {
      const x = a.next();
      expect(b.next()).toBe(x);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    expect(mulberry32(1).int(1_000_000)).toMatchInlineSnapshot(`627073`);
  });

  test('int() covers every value', () => {
    const rng = mulberry32(9);
    const counts = new Array<number>(6).fill(0);
    for (let i = 0; i < 6000; i++) counts[rng.int(6)]!++;
    for (const c of counts) expect(c).toBeGreaterThan(850);
  });

  test('hashString is 32-bit FNV-1a', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
    expect(hashString('foobar')).toBe(0xbf9cf968);
  });

  test('derived seeds differ from each other and from the parent', () => {
    const seeds = new Set([5, ...Array.from({ length: 100 }, (_, i) => deriveSeed(5, i))]);
    expect(seeds.size).toBe(101);
  });
});
