import { DEFAULT_PARAMS, type GenParams } from '../core/generator';
import { generateAtRank, type Picked } from '../core/pick';
import { deriveSeed, hashString } from '../core/rng';

interface Band {
  readonly width: number;
  readonly height: number;
  /** How many levels this board size lasts. The last band repeats forever. */
  readonly levels: number;
  readonly maxLength: number;
}

/**
 * Board sizes grow slowly; inside each size the difficulty climbs from the easy end of the
 * candidates to the hard end, so the metric, not only the size, sets the curve. The largest
 * board stops at 9x12, where cells on a 360px phone are still about 37px wide.
 */
const BANDS: readonly Band[] = [
  { width: 4, height: 5, levels: 4, maxLength: 4 },
  { width: 5, height: 6, levels: 6, maxLength: 5 },
  { width: 5, height: 7, levels: 8, maxLength: 5 },
  { width: 6, height: 8, levels: 10, maxLength: 6 },
  { width: 7, height: 9, levels: 12, maxLength: 6 },
  { width: 8, height: 10, levels: 15, maxLength: 7 },
  { width: 9, height: 12, levels: Infinity, maxLength: 7 },
];

/** Every few levels comes an easier one, so the curve breathes instead of only climbing. */
const BREATHER_EVERY = 5;

export interface LevelSpec {
  readonly number: number;
  readonly params: GenParams;
  /** Where in the ranked candidates to pick, 0 = easiest, 1 = hardest. */
  readonly quantile: number;
}

export function levelSpec(number: number): LevelSpec {
  if (!Number.isInteger(number) || number < 1) throw new Error(`invalid level number ${number}`);
  let first = 1;
  let band = BANDS[BANDS.length - 1]!;
  let position = 0;
  for (const b of BANDS) {
    if (number < first + b.levels) {
      band = b;
      position = number - first;
      break;
    }
    first += b.levels;
  }
  // Progress through the band, 0..1. The open-ended last band ramps over 30 levels, then holds.
  const span = Number.isFinite(band.levels) ? Math.max(1, band.levels - 1) : 30;
  const p = Math.min(1, position / span);
  // A new board size is already a step back in difficulty, so no breather right after one.
  const breather = position >= 2 && number % BREATHER_EVERY === 0;
  return {
    number,
    params: {
      ...DEFAULT_PARAMS,
      width: band.width,
      height: band.height,
      maxLength: band.maxLength,
      depthBias: 0.1 + 0.4 * p,
    },
    quantile: breather ? 0.1 : 0.2 + 0.7 * p,
  };
}

const LEVEL_ROOT = hashString('flechas:levels:v1');

/** More candidates make the rank finer and the curve smoother; 12 costs ~20ms at 9x12. */
export const CANDIDATES = 12;

export function buildLevel(number: number): Picked {
  const spec = levelSpec(number);
  return generateAtRank(deriveSeed(LEVEL_ROOT, number), spec.params, spec.quantile, CANDIDATES);
}
