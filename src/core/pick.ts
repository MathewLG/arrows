import { analyzeDifficulty, type Difficulty } from './difficulty';
import { generateLevel, type GenParams, type Generated } from './generator';
import { deriveSeed } from './rng';

export interface Picked extends Generated {
  readonly difficulty: Difficulty;
}

/**
 * Generates `tries` candidates from child seeds of `seed` and keeps the one whose score is
 * closest to `target` (ties go to the earlier candidate). Same inputs, same level: this is
 * how the level sequence and the daily challenge follow the difficulty curve.
 */
export function generateNear(seed: number, params: GenParams, target: number, tries = 8): Picked {
  let best: Picked | null = null;
  for (let i = 0; i < tries; i++) {
    const g = generateLevel(deriveSeed(seed, i), params);
    const difficulty = analyzeDifficulty(g.level);
    if (!best || Math.abs(difficulty.score - target) < Math.abs(best.difficulty.score - target)) {
      best = { ...g, difficulty };
    }
  }
  if (!best) throw new Error('tries must be at least 1');
  return best;
}

/**
 * Generates `tries` candidates and returns the one at `quantile` of their difficulty
 * ranking (0 = easiest, 1 = hardest). Unlike a fixed target score this needs no table of
 * typical scores per board size, so the curve stays right if the generator changes.
 */
export function generateAtRank(seed: number, params: GenParams, quantile: number, tries = 8): Picked {
  if (tries < 1) throw new Error('tries must be at least 1');
  const candidates: Picked[] = [];
  for (let i = 0; i < tries; i++) {
    const g = generateLevel(deriveSeed(seed, i), params);
    candidates.push({ ...g, difficulty: analyzeDifficulty(g.level) });
  }
  // Stable sort: equal scores keep generation order, so the pick is deterministic.
  const ranked = candidates.map((c, i) => ({ c, i })).sort((a, b) => a.c.difficulty.score - b.c.difficulty.score || a.i - b.i);
  const q = Math.min(1, Math.max(0, quantile));
  return ranked[Math.round(q * (tries - 1))]!.c;
}
