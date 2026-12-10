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
