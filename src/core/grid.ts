export type Dir = 'U' | 'R' | 'D' | 'L';

export const DIRS: readonly Dir[] = ['U', 'R', 'D', 'L'];

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** y grows downwards, matching canvas coordinates. */
export const DELTA: Readonly<Record<Dir, Point>> = {
  U: { x: 0, y: -1 },
  R: { x: 1, y: 0 },
  D: { x: 0, y: 1 },
  L: { x: -1, y: 0 },
};

export const OPPOSITE: Readonly<Record<Dir, Dir>> = { U: 'D', R: 'L', D: 'U', L: 'R' };

export function step(p: Point, d: Dir, n = 1): Point {
  const v = DELTA[d];
  return { x: p.x + v.x * n, y: p.y + v.y * n };
}

/** Direction of a unit move from a to b, or null if the cells are not orthogonal neighbours. */
export function dirBetween(a: Point, b: Point): Dir | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === -1) return 'U';
  if (dx === 1 && dy === 0) return 'R';
  if (dx === 0 && dy === 1) return 'D';
  if (dx === -1 && dy === 0) return 'L';
  return null;
}

export function isDir(s: string): s is Dir {
  return s === 'U' || s === 'R' || s === 'D' || s === 'L';
}

export function inBounds(p: Point, width: number, height: number): boolean {
  return p.x >= 0 && p.y >= 0 && p.x < width && p.y < height;
}

export function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}
