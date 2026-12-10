import { DIRS, OPPOSITE, dirBetween, inBounds, isDir, step, type Dir, type Point } from './grid';

/**
 * An arrow is a path of cells ordered tail -> head, plus the direction the head points.
 * When it moves, the head travels straight in `dir` and every other segment follows
 * the path in front of it, like a snake.
 */
export interface Arrow {
  readonly cells: readonly Point[];
  readonly dir: Dir;
}

export interface Level {
  readonly width: number;
  readonly height: number;
  readonly arrows: readonly Arrow[];
}

export function head(arrow: Arrow): Point {
  const h = arrow.cells[arrow.cells.length - 1];
  if (!h) throw new Error('arrow has no cells');
  return h;
}

/**
 * Builds an arrow from its tail cell and a string of moves, e.g. `arrowFrom(0, 0, 'RRD')`
 * gives cells (0,0) (1,0) (2,0) (2,1) pointing down. The head direction defaults to the
 * last move; a single-cell arrow needs it explicitly.
 */
export function arrowFrom(x: number, y: number, moves: string, dir?: Dir): Arrow {
  const cells: Point[] = [{ x, y }];
  let cur: Point = { x, y };
  for (const m of moves) {
    if (!isDir(m)) throw new Error(`invalid move "${m}" in "${moves}"`);
    cur = step(cur, m);
    cells.push(cur);
  }
  const last = moves[moves.length - 1];
  const d = dir ?? (last !== undefined && isDir(last) ? last : undefined);
  if (!d) throw new Error('single-cell arrow needs an explicit direction');
  return { cells, dir: d };
}

/** Returns every rule the level breaks; an empty list means the level is well formed. */
export function validateLevel(level: Level): string[] {
  const errors: string[] = [];
  const { width, height } = level;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    errors.push(`invalid board size ${width}x${height}`);
    return errors;
  }
  const owner = new Map<number, number>();
  level.arrows.forEach((arrow, i) => {
    if (arrow.cells.length === 0) {
      errors.push(`arrow ${i}: no cells`);
      return;
    }
    if (!DIRS.includes(arrow.dir)) errors.push(`arrow ${i}: invalid direction "${arrow.dir}"`);
    arrow.cells.forEach((c, j) => {
      if (!inBounds(c, width, height)) {
        errors.push(`arrow ${i}: cell (${c.x},${c.y}) is outside the board`);
        return;
      }
      const key = c.y * width + c.x;
      const prevOwner = owner.get(key);
      if (prevOwner === i) errors.push(`arrow ${i}: path visits (${c.x},${c.y}) twice`);
      else if (prevOwner !== undefined) errors.push(`arrows ${prevOwner} and ${i} overlap at (${c.x},${c.y})`);
      else owner.set(key, i);
      const prev = arrow.cells[j - 1];
      if (prev && dirBetween(prev, c) === null) {
        errors.push(`arrow ${i}: (${prev.x},${prev.y}) and (${c.x},${c.y}) are not adjacent`);
      }
    });
    const n = arrow.cells.length;
    const a = arrow.cells[n - 2];
    const b = arrow.cells[n - 1];
    if (a && b && dirBetween(a, b) === OPPOSITE[arrow.dir]) {
      errors.push(`arrow ${i}: head points back into its own body`);
    }
  });
  return errors;
}

export function assertValidLevel(level: Level): void {
  const errors = validateLevel(level);
  if (errors.length > 0) throw new Error(`invalid level:\n  ${errors.join('\n  ')}`);
}

const HEAD_GLYPH: Readonly<Record<Dir, string>> = { U: '^', R: '>', D: 'v', L: '<' };
const BODY_GLYPHS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/**
 * Plain-text picture of a level for test failures and debugging.
 * Heads are drawn as ^ > v <, body cells with one letter per arrow.
 */
export function toAscii(level: Level, removed: ReadonlySet<number> = new Set()): string {
  const rows: string[][] = Array.from({ length: level.height }, () => Array<string>(level.width).fill('.'));
  level.arrows.forEach((arrow, i) => {
    if (removed.has(i)) return;
    const glyph = BODY_GLYPHS[i % BODY_GLYPHS.length] ?? '#';
    arrow.cells.forEach((c, j) => {
      const row = rows[c.y];
      if (row) row[c.x] = j === arrow.cells.length - 1 ? HEAD_GLYPH[arrow.dir] : glyph;
    });
  });
  return rows.map((r) => r.join('')).join('\n');
}

const TRANSPOSED_DIR: Readonly<Record<Dir, Dir>> = { U: 'L', L: 'U', D: 'R', R: 'D' };

/**
 * The same puzzle mirrored across the main diagonal (x and y swapped). Every rule is
 * symmetric under this, so blockers, solutions and difficulty are identical and arrow
 * indices keep their meaning. Used to lay a tall board on its side in landscape.
 */
export function transpose(level: Level): Level {
  return {
    width: level.height,
    height: level.width,
    arrows: level.arrows.map((a) => ({ cells: a.cells.map((c) => ({ x: c.y, y: c.x })), dir: TRANSPOSED_DIR[a.dir] })),
  };
}
