import { describe, expect, test } from 'vitest';
import { buildOccupancy, simulateSlide } from '../src/core/board';
import { DIRS, OPPOSITE, inBounds, step, type Dir, type Point } from '../src/core/grid';
import { validateLevel, type Arrow, type Level } from '../src/core/level';
import { mulberry32, type Rng } from '../src/core/rng';
import { solve, verifyOrder } from '../src/core/solver';

/**
 * Random boards with no solvability guarantee (most have cycles). The graph solver
 * is compared with a brute-force player that only uses the step simulation:
 * keep removing any arrow that slides out until none does.
 */
function randomBoard(rng: Rng, width: number, height: number, attempts: number): Level {
  const used = new Set<number>();
  const arrows: Arrow[] = [];
  const key = (p: Point) => p.y * width + p.x;
  for (let t = 0; t < attempts; t++) {
    const start = { x: rng.int(width), y: rng.int(height) };
    if (used.has(key(start))) continue;
    const cells: Point[] = [start];
    const taken = new Set([key(start)]);
    const length = 1 + rng.int(6);
    let last: Dir | null = null;
    while (cells.length < length) {
      const options = DIRS.filter((d) => {
        const p = step(cells[cells.length - 1]!, d);
        return inBounds(p, width, height) && !used.has(key(p)) && !taken.has(key(p));
      });
      if (options.length === 0) break;
      last = rng.pick(options);
      const p = step(cells[cells.length - 1]!, last);
      cells.push(p);
      taken.add(key(p));
    }
    const dir = rng.pick(DIRS.filter((d) => last === null || d !== OPPOSITE[last]));
    for (const k of taken) used.add(k);
    arrows.push({ cells, dir });
  }
  return { width, height, arrows };
}

function bruteForce(level: Level): { order: number[]; left: number[] } {
  const removed = new Set<number>();
  const order: number[] = [];
  let progress = true;
  while (progress) {
    progress = false;
    for (let i = 0; i < level.arrows.length; i++) {
      if (removed.has(i)) continue;
      if (simulateSlide(level, buildOccupancy(level, removed), i).kind === 'exit') {
        removed.add(i);
        order.push(i);
        progress = true;
      }
    }
  }
  const left = level.arrows.map((_, i) => i).filter((i) => !removed.has(i));
  return { order, left };
}

describe('solver vs brute-force simulation on random boards', () => {
  test('agree on solvability and on which arrows are stuck (600 boards)', () => {
    const rng = mulberry32(20261210);
    let solvable = 0;
    for (let n = 0; n < 600; n++) {
      const w = 3 + rng.int(6);
      const h = 3 + rng.int(6);
      const level = randomBoard(rng, w, h, 4 + rng.int(w * h));
      expect(validateLevel(level)).toEqual([]);
      const fast = solve(level);
      const slow = bruteForce(level);
      expect(fast.stuck, `board ${n}`).toEqual(slow.left);
      if (fast.solvable) {
        solvable++;
        expect(verifyOrder(level, fast.order)).toEqual({ ok: true });
      }
    }
    // The sample must exercise both outcomes to mean anything.
    expect(solvable).toBeGreaterThan(30);
    expect(solvable).toBeLessThan(570);
  });
});
