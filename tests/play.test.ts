import { describe, expect, test } from 'vitest';
import { exitTrack } from '../src/core/board';
import { isCleared, newSession, remaining, tap } from '../src/game/session';
import { bounceTimeline, CONTACT, exitTimeline, sample } from '../src/render/anim';
import {
  computeLayout,
  firstRemaining,
  hitTest,
  nearestRemaining,
  neighborInDirection,
  polylineAt,
  toCell,
  toPixel,
} from '../src/render/geometry';
import { solve } from '../src/core/solver';
import * as F from './fixtures';

describe('session', () => {
  test('a free arrow leaves; a blocked one bounces and counts a bump', () => {
    let s = newSession(F.chainOfTwo);
    const blocked = tap(s, 0);
    expect(blocked).toMatchObject({ kind: 'blocked', slide: { blocker: 1, steps: 1 } });
    if (blocked.kind !== 'blocked') return;
    expect(blocked.session.bumps).toBe(1);
    expect(blocked.session.removed.size).toBe(0);

    const out = tap(blocked.session, 1);
    expect(out.kind).toBe('exit');
    if (out.kind !== 'exit') return;
    s = out.session;
    expect(remaining(s)).toBe(1);
    expect(tap(s, 1)).toEqual({ kind: 'ignored' });
    const last = tap(s, 0);
    expect(last.kind === 'exit' && isCleared(last.session)).toBe(true);
  });

  test('sessions are immutable', () => {
    const s = newSession(F.single);
    tap(s, 0);
    expect(s.removed.size).toBe(0);
    expect(s.moves).toEqual([]);
  });

  test("playing the solver's order clears the board with no bumps", () => {
    let s = newSession(F.workshop);
    for (const a of solve(F.workshop).order) {
      const r = tap(s, a);
      expect(r.kind).toBe('exit');
      if (r.kind === 'exit') s = r.session;
    }
    expect(isCleared(s)).toBe(true);
    expect(s.bumps).toBe(0);
  });
});

describe('layout', () => {
  test('fits and centres the board, and pixel <-> cell round-trips', () => {
    const L = computeLayout(400, 800, 5, 10, 0.5);
    expect(L.cell).toBe(400 / 6);
    expect(L.ox).toBeCloseTo((400 - 5 * L.cell) / 2);
    const px = toPixel(L, { x: 2, y: 3 });
    const back = toCell(L, px.x, px.y);
    expect(back.x).toBeCloseTo(2);
    expect(back.y).toBeCloseTo(3);
  });
});

describe('polylineAt', () => {
  const track = exitTrack(F.elbow, F.elbow.arrows[0]!); // (0,1) (1,1) (1,2) then down

  test('at rest it is the arrow itself', () => {
    expect(polylineAt(track, 3, 0)).toEqual([
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 2 },
    ]);
  });

  test('half a step in, the corner is still part of the line', () => {
    expect(polylineAt(track, 3, 0.5)).toEqual([
      { x: 0.5, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 1, y: 2.5 },
    ]);
  });

  test('offsets past the end of the track hold the final position', () => {
    expect(polylineAt(track, 3, 99)).toEqual(polylineAt(track, 3, track.length - 3));
  });

  test('once past the corner the body is straight', () => {
    expect(polylineAt(track, 3, 1.25)).toEqual([
      { x: 1, y: 1.25 },
      { x: 1, y: 2 },
      { x: 1, y: 3 },
      { x: 1, y: 3.25 },
    ]);
  });
});

describe('hitTest', () => {
  test('a tap inside a cell picks its owner', () => {
    expect(hitTest(F.workshop, new Set(), { x: 2.3, y: 2.1 })).toBe(6);
  });

  test('a tap in an empty cell next to a thin arrow still finds it', () => {
    // (2,3) is empty; arrow 6 has a cell at (3,3) and (2,2).
    expect(hitTest(F.workshop, new Set(), { x: 2.2, y: 2.7 })).toBe(6);
  });

  test('ignores removed arrows and taps far from everything', () => {
    expect(hitTest(F.single, new Set([0]), { x: 0, y: 0 })).toBe(null);
    expect(hitTest(F.single, new Set(), { x: 3.4, y: 0 })).toBe(null);
  });
});

describe('keyboard navigation', () => {
  test('moves to the nearest head in the pressed direction, row before column', () => {
    // Heads: 0 at (2,0), 9 at (4,1), 1 at (5,0).
    expect(neighborInDirection(F.workshop, new Set(), 0, 'R')).toBe(1);
    expect(neighborInDirection(F.workshop, new Set(), 1, 'L')).toBe(0);
    expect(neighborInDirection(F.workshop, new Set(), 0, 'U')).toBe(null);
  });

  test('starts at the first head in reading order, skipping removed arrows', () => {
    expect(firstRemaining(F.workshop, new Set())).toBe(0); // head at (2,0)
    expect(firstRemaining(F.workshop, new Set([0]))).toBe(1); // head at (5,0)
  });

  test('nearestRemaining skips removed arrows', () => {
    expect(nearestRemaining(F.workshop, new Set([0]), { x: 2, y: 0 })).not.toBe(0);
  });
});

describe('animation timelines', () => {
  test('exit goes from 0 to the full distance and fades at the end', () => {
    const tl = exitTimeline(0, 6);
    if (tl.kind !== 'exit') throw new Error();
    expect(sample(tl, 0)).toMatchObject({ offset: 0, alpha: 1, done: false });
    const mid = sample(tl, tl.duration / 2);
    expect(mid.offset).toBeCloseTo(3);
    expect(mid.alpha).toBe(1);
    expect(sample(tl, tl.duration)).toMatchObject({ offset: 6, alpha: 0, done: true });
  });

  test('longer trips last longer, within a cap', () => {
    const d = (n: number) => {
      const tl = exitTimeline(0, n);
      return tl.kind === 'exit' ? tl.duration : 0;
    };
    expect(d(8)).toBeGreaterThan(d(2));
    expect(d(500)).toBe(700);
  });

  test('bounce touches the obstacle and comes all the way back', () => {
    const tl = bounceTimeline(0, 2);
    if (tl.kind !== 'bounce') throw new Error();
    expect(sample(tl, tl.forward).offset).toBeCloseTo(2 + CONTACT);
    expect(sample(tl, tl.forward + tl.back)).toMatchObject({ offset: 0, done: true });
    // It never overshoots past the contact point.
    for (let t = 0; t <= tl.forward + tl.back; t += 5) expect(sample(tl, t).offset).toBeLessThanOrEqual(2 + CONTACT + 1e-9);
  });

  test('reduced-motion timelines never move the arrow', () => {
    for (const tl of [
      { kind: 'fade', start: 0, duration: 180 },
      { kind: 'flash', start: 0, duration: 520 },
    ] as const) {
      for (let t = 0; t <= 600; t += 20) expect(sample(tl, t).offset).toBe(0);
    }
  });
});
