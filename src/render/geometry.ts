import { DELTA, type Dir, type Point } from '../core/grid';
import { head, type Level } from '../core/level';

/** Where the board sits on the canvas, in CSS pixels. */
export interface BoardLayout {
  readonly cell: number;
  readonly ox: number;
  readonly oy: number;
  readonly cols: number;
  readonly rows: number;
}

/**
 * Fits the board into the available area, leaving `margin` cells of room on every side
 * so arrows that leave the board stay visible while they fly out.
 */
export function computeLayout(width: number, height: number, cols: number, rows: number, margin = 0.6): BoardLayout {
  const cell = Math.max(1, Math.min(width / (cols + 2 * margin), height / (rows + 2 * margin)));
  return {
    cell,
    ox: (width - cell * cols) / 2,
    oy: (height - cell * rows) / 2,
    cols,
    rows,
  };
}

/** Cell coordinates (fractional allowed) to canvas pixels, at the cell centre. */
export function toPixel(layout: BoardLayout, p: Point): Point {
  return { x: layout.ox + (p.x + 0.5) * layout.cell, y: layout.oy + (p.y + 0.5) * layout.cell };
}

export function toCell(layout: BoardLayout, px: number, py: number): Point {
  return { x: (px - layout.ox) / layout.cell - 0.5, y: (py - layout.oy) / layout.cell - 0.5 };
}

/** Position at fractional index s along a track of cell centres. */
export function pointAlong(track: readonly Point[], s: number): Point {
  const last = track.length - 1;
  const clamped = Math.min(Math.max(s, 0), last);
  const i = Math.min(Math.floor(clamped), last - 1);
  const a = track[Math.max(i, 0)]!;
  const b = track[Math.max(i + 1, 0)] ?? a;
  const f = clamped - i;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

/**
 * The arrow's shape after sliding `offset` cells along its track (fractional, so it can
 * be drawn between cells): tail point, every track corner it currently spans, head point.
 */
export function polylineAt(track: readonly Point[], length: number, offset: number): Point[] {
  // Past the end of the track the arrow simply stays at its last position.
  const start = Math.min(Math.max(offset, 0), track.length - length);
  const end = start + length - 1;
  const pts: Point[] = [pointAlong(track, start)];
  for (let i = Math.floor(start) + 1; i <= Math.ceil(end) - 1; i++) pts.push(track[i]!);
  if (end > start) pts.push(pointAlong(track, end));
  return pts;
}

/** Direction the head is travelling in at this offset, as a unit vector. */
export function headingAt(track: readonly Point[], length: number, offset: number, fallback: Dir): Point {
  const end = offset + length - 1;
  const i = Math.min(Math.floor(end), track.length - 2);
  const a = track[i];
  const b = track[i + 1];
  if (!a || !b) return DELTA[fallback];
  return { x: b.x - a.x, y: b.y - a.y };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Which arrow a tap at cell coordinates `p` means. A tap inside an occupied cell picks its
 * owner. A tap in a gap picks the nearest arrow within `reach` cells, so thin strokes still
 * get a fat target.
 */
export function hitTest(level: Level, removed: ReadonlySet<number>, p: Point, reach = 0.75): number | null {
  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  let best: number | null = null;
  let bestDist = reach;
  for (let i = 0; i < level.arrows.length; i++) {
    if (removed.has(i)) continue;
    const cells = level.arrows[i]!.cells;
    if (cells.some((c) => c.x === cx && c.y === cy)) return i;
    for (let s = 0; s < cells.length; s++) {
      const d = distToSegment(p, cells[s]!, cells[Math.min(s + 1, cells.length - 1)]!);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
  }
  return best;
}

/**
 * Keyboard navigation: from arrow `from`, the closest arrow whose head lies ahead in the
 * pressed direction. Sideways distance counts double, so Right stays on the row before it
 * jumps to another one.
 */
export function neighborInDirection(level: Level, removed: ReadonlySet<number>, from: number, dir: Dir): number | null {
  const origin = head(level.arrows[from]!);
  const v = DELTA[dir];
  let best: number | null = null;
  let bestScore = Infinity;
  level.arrows.forEach((arrow, i) => {
    if (i === from || removed.has(i)) return;
    const h = head(arrow);
    const dx = h.x - origin.x;
    const dy = h.y - origin.y;
    const along = dx * v.x + dy * v.y;
    if (along <= 0) return;
    const side = Math.abs(dx * v.y - dy * v.x);
    const score = along + 2 * side;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/** First remaining arrow in reading order of heads, for when focus has nowhere to go. */
export function firstRemaining(level: Level, removed: ReadonlySet<number>): number | null {
  let best: number | null = null;
  level.arrows.forEach((arrow, i) => {
    if (removed.has(i)) return;
    if (best === null) {
      best = i;
      return;
    }
    const h = head(arrow);
    const b = head(level.arrows[best]!);
    if (h.y < b.y || (h.y === b.y && h.x < b.x)) best = i;
  });
  return best;
}

/** Nearest remaining arrow to a cell, used to move focus after the focused arrow leaves. */
export function nearestRemaining(level: Level, removed: ReadonlySet<number>, to: Point): number | null {
  let best: number | null = null;
  let bestDist = Infinity;
  level.arrows.forEach((arrow, i) => {
    if (removed.has(i)) return;
    const h = head(arrow);
    const d = Math.hypot(h.x - to.x, h.y - to.y);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}
