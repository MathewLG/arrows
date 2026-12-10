import { describe, expect, test } from 'vitest';
import { generateAtRank } from '../src/core/pick';
import { DEFAULT_PARAMS, generateLevel } from '../src/core/generator';
import { analyzeDifficulty } from '../src/core/difficulty';
import { deriveSeed } from '../src/core/rng';
import { solve, verifyOrder } from '../src/core/solver';
import { buildDaily, dateKey, isDateKey, liveStreak, NO_STREAK, previousDay, recordDailyWin } from '../src/game/daily';
import { buildLevel, levelSpec } from '../src/game/progression';
import { hint, isCleared, newSession, remaining, replay, tap, undo } from '../src/game/session';
import { DEFAULT_SAVE, loadSave, SAVE_KEY, writeSave, type Save } from '../src/game/storage';
import * as F from './fixtures';

describe('generateAtRank', () => {
  test('picks the candidate at the requested rank of difficulty', () => {
    const scores = Array.from({ length: 8 }, (_, i) => analyzeDifficulty(generateLevel(deriveSeed(3, i), DEFAULT_PARAMS).level).score);
    const sorted = [...scores].sort((a, b) => a - b);
    expect(generateAtRank(3, DEFAULT_PARAMS, 0, 8).difficulty.score).toBe(sorted[0]);
    expect(generateAtRank(3, DEFAULT_PARAMS, 1, 8).difficulty.score).toBe(sorted[7]);
    expect(generateAtRank(3, DEFAULT_PARAMS, 0.5, 8).difficulty.score).toBe(sorted[4]);
  });
});

describe('progression', () => {
  test('level numbers must be whole and positive', () => {
    expect(() => levelSpec(0)).toThrow();
    expect(() => levelSpec(1.5)).toThrow();
  });

  test('boards never shrink, and stop growing at 9x12', () => {
    let area = 0;
    for (let n = 1; n <= 200; n++) {
      const { width, height } = levelSpec(n).params;
      expect(width * height).toBeGreaterThanOrEqual(area);
      area = width * height;
    }
    expect(levelSpec(500).params).toMatchObject({ width: 9, height: 12 });
  });

  test('the curve follows the metric: average score rises every 10 levels', () => {
    const means: number[] = [];
    for (let g = 0; g < 7; g++) {
      let sum = 0;
      for (let n = g * 10 + 1; n <= g * 10 + 10; n++) sum += buildLevel(n).difficulty.score;
      means.push(sum / 10);
    }
    for (let g = 1; g < means.length; g++) expect(means[g], `levels ${g * 10 + 1}-${g * 10 + 10}`).toBeGreaterThan(means[g - 1]!);
  });

  test('breathers are easier than the levels around them', () => {
    const spec = levelSpec(25);
    expect(spec.quantile).toBe(0.1);
    expect(levelSpec(24).quantile).toBeGreaterThan(spec.quantile);
  });

  test('levels are deterministic and solvable', () => {
    for (const n of [1, 7, 33, 80]) {
      const a = buildLevel(n);
      expect(buildLevel(n).level).toEqual(a.level);
      expect(verifyOrder(a.level, solve(a.level).order)).toEqual({ ok: true });
    }
  });
});

describe('daily challenge', () => {
  test('date keys use the local calendar day', () => {
    expect(dateKey(new Date(2026, 11, 10, 23, 59))).toBe('2026-12-10');
    expect(dateKey(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
  });

  test('previous day crosses months, years and leap days', () => {
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    expect(previousDay('2028-03-01')).toBe('2028-02-29');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
  });

  test('previous day is right across daylight-saving changes', () => {
    // Europe and the US change clocks in late March / early November.
    expect(previousDay('2026-03-30')).toBe('2026-03-29');
    expect(previousDay('2026-11-02')).toBe('2026-11-01');
  });

  test('isDateKey rejects malformed and impossible dates', () => {
    expect(isDateKey('2026-12-10')).toBe(true);
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('2026-1-5')).toBe(false);
    expect(isDateKey(20261210)).toBe(false);
  });

  test('same date, same board; different date, different board', () => {
    const a = buildDaily('2026-12-10').level;
    expect(buildDaily('2026-12-10').level).toEqual(a);
    expect(buildDaily('2026-12-11').level).not.toEqual(a);
    expect(solve(a).solvable).toBe(true);
  });

  test('regression pin: the daily board for 2026-12-10', () => {
    // Everyone gets this board on that day. If it changes, past days change with it.
    const { level, difficulty } = buildDaily('2026-12-10');
    expect({ arrows: level.arrows.length, score: difficulty.score }).toMatchSnapshot();
  });

  test('streaks: consecutive days count up, a gap resets, replays do not double count', () => {
    let s = recordDailyWin(NO_STREAK, '2026-12-08');
    s = recordDailyWin(s, '2026-12-09');
    s = recordDailyWin(s, '2026-12-09');
    expect(s).toEqual({ last: '2026-12-09', current: 2, best: 2 });
    s = recordDailyWin(s, '2026-12-12');
    expect(s).toEqual({ last: '2026-12-12', current: 1, best: 2 });
  });

  test('a streak stays alive until the day after the last win ends', () => {
    const s = { last: '2026-12-09', current: 4, best: 4 };
    expect(liveStreak(s, '2026-12-09')).toBe(4);
    expect(liveStreak(s, '2026-12-10')).toBe(4);
    expect(liveStreak(s, '2026-12-11')).toBe(0);
  });
});

describe('session: undo, hint, replay', () => {
  test('undo puts the last arrow back; bumps are kept', () => {
    let s = newSession(F.chainOfTwo);
    const bump = tap(s, 0);
    if (bump.kind !== 'blocked') throw new Error();
    const out = tap(bump.session, 1);
    if (out.kind !== 'exit') throw new Error();
    const back = undo(out.session);
    expect(back?.arrow).toBe(1);
    s = back!.session;
    expect(remaining(s)).toBe(2);
    expect(s.moves).toEqual([]);
    expect(s.bumps).toBe(1);
    expect(undo(s)).toBe(null);
  });

  test('a hint is always an arrow that leaves, and is counted', () => {
    let s = newSession(F.workshop);
    while (!isCleared(s)) {
      const h = hint(s)!;
      expect(h.session.hints).toBe(s.hints + 1);
      const r = tap(h.session, h.arrow);
      expect(r.kind).toBe('exit');
      if (r.kind === 'exit') s = r.session;
    }
    expect(hint(s)).toBe(null);
  });

  test('replay restores saved moves and stops at the first illegal one', () => {
    expect(replay(F.workshop, [1, 0, 3]).moves).toEqual([1, 0, 3]);
    // 0 is blocked until 1 leaves: everything from there on is dropped.
    expect(replay(F.workshop, [0, 1, 3]).moves).toEqual([]);
    expect(replay(F.workshop, [1, 99, 0]).moves).toEqual([1]);
  });
});

describe('storage', () => {
  function memory(initial?: string) {
    const data = new Map<string, string>();
    if (initial !== undefined) data.set(SAVE_KEY, initial);
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  }

  test('round-trips a save', () => {
    const store = memory();
    const save: Save = {
      ...DEFAULT_SAVE,
      level: 12,
      mode: 'daily',
      boards: { levels: { key: '12', moves: [3, 1] }, daily: null },
      streak: { last: '2026-12-09', current: 3, best: 5 },
      settings: { showBumps: true, sound: true },
    };
    expect(writeSave(store, save)).toBe(true);
    expect(loadSave(store)).toEqual(save);
  });

  test('missing, broken or foreign data falls back to defaults without throwing', () => {
    expect(loadSave(null)).toEqual(DEFAULT_SAVE);
    expect(loadSave(memory())).toEqual(DEFAULT_SAVE);
    expect(loadSave(memory('{not json'))).toEqual(DEFAULT_SAVE);
    expect(loadSave(memory('[1,2]'))).toEqual(DEFAULT_SAVE);
    expect(loadSave(memory('{"version":2,"level":9}'))).toEqual(DEFAULT_SAVE);
  });

  test('keeps the valid fields of a partly corrupted save', () => {
    const raw = JSON.stringify({
      version: 1,
      level: 7,
      mode: 'nope',
      boards: { levels: { key: '7', moves: [1, -2] }, daily: { key: '2026-12-10', moves: [0] } },
      streak: { last: '2026-13-40', current: 3, best: 1 },
      settings: { showBumps: 'yes' },
    });
    expect(loadSave(memory(raw))).toEqual({
      ...DEFAULT_SAVE,
      level: 7,
      boards: { levels: null, daily: { key: '2026-12-10', moves: [0] } },
    });
  });

  test('a storage that throws on read or write is survived', () => {
    const angry = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(loadSave(angry)).toEqual(DEFAULT_SAVE);
    expect(writeSave(angry, DEFAULT_SAVE)).toBe(false);
    expect(writeSave(null, DEFAULT_SAVE)).toBe(false);
  });
});
