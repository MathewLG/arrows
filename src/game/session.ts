import { buildOccupancy, simulateSlide, type SlideResult } from '../core/board';
import type { Level } from '../core/level';

/** One play-through of a level. Immutable: every tap returns a new session. */
export interface Session {
  readonly level: Level;
  readonly removed: ReadonlySet<number>;
  /** Arrows that left, in order. */
  readonly moves: readonly number[];
  /** Taps that bounced off something. Shown only if the player turns the counter on. */
  readonly bumps: number;
}

export function newSession(level: Level): Session {
  return { level, removed: new Set(), moves: [], bumps: 0 };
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
