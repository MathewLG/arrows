import { buildOccupancy, simulateSlide, type SlideResult } from '../core/board';
import type { Level } from '../core/level';
import { solve } from '../core/solver';

/** One play-through of a level. Immutable: every tap returns a new session. */
export interface Session {
  readonly level: Level;
  readonly removed: ReadonlySet<number>;
  /** Arrows that left, in order. */
  readonly moves: readonly number[];
  /** Taps that bounced off something. Shown only if the player turns the counter on. */
  readonly bumps: number;
  readonly hints: number;
}

export function newSession(level: Level): Session {
  return { level, removed: new Set(), moves: [], bumps: 0, hints: 0 };
}

export type TapResult =
  | { readonly kind: 'exit'; readonly arrow: number; readonly slide: Extract<SlideResult, { kind: 'exit' }>; readonly session: Session }
  | { readonly kind: 'blocked'; readonly arrow: number; readonly slide: Extract<SlideResult, { kind: 'blocked' }>; readonly session: Session }
  | { readonly kind: 'ignored' };

export function tap(session: Session, arrow: number): TapResult {
  if (arrow < 0 || arrow >= session.level.arrows.length || session.removed.has(arrow)) return { kind: 'ignored' };
  const slide = simulateSlide(session.level, buildOccupancy(session.level, session.removed), arrow);
  if (slide.kind === 'blocked') {
    return { kind: 'blocked', arrow, slide, session: { ...session, bumps: session.bumps + 1 } };
  }
  const removed = new Set(session.removed);
  removed.add(arrow);
  return { kind: 'exit', arrow, slide, session: { ...session, removed, moves: [...session.moves, arrow] } };
}

export function remaining(session: Session): number {
  return session.level.arrows.length - session.removed.size;
}

export function isCleared(session: Session): boolean {
  return remaining(session) === 0;
}

/** Puts the last arrow that left back on the board. Bumps and hints are not refunded. */
export function undo(session: Session): { session: Session; arrow: number } | null {
  const arrow = session.moves[session.moves.length - 1];
  if (arrow === undefined) return null;
  const removed = new Set(session.removed);
  removed.delete(arrow);
  return { arrow, session: { ...session, removed, moves: session.moves.slice(0, -1) } };
}

/**
 * An arrow that can leave right now. Since no move ever makes the board worse, any free
 * arrow is a correct hint; this takes the first one in the solver's order.
 */
export function hint(session: Session): { session: Session; arrow: number } | null {
  const arrow = solve(session.level, session.removed).order[0];
  if (arrow === undefined) return null;
  return { arrow, session: { ...session, hints: session.hints + 1 } };
}

/**
 * Rebuilds a session from saved moves. Stops at the first move that is not a legal exit,
 * so a corrupted save can only lose progress, never produce an impossible board.
 */
export function replay(level: Level, moves: readonly number[]): Session {
  let session = newSession(level);
  for (const m of moves) {
    const r = tap(session, m);
    if (r.kind !== 'exit') break;
    session = r.session;
  }
  return session;
}
