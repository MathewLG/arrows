import { DEFAULT_PARAMS, type GenParams } from '../core/generator';
import { generateAtRank, type Picked } from '../core/pick';
import { hashString } from '../core/rng';

/** The player's local calendar day as YYYY-MM-DD: the daily board changes at their midnight. */
export function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isDateKey(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** The day before `key`. Built from calendar fields, so daylight-saving days do not skew it. */
export function previousDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return dateKey(new Date(y, m - 1, d - 1));
}

/** A mid-to-hard board: the same for everyone, so it should feel like a proper puzzle. */
const DAILY_PARAMS: GenParams = { ...DEFAULT_PARAMS, width: 7, height: 9, depthBias: 0.4 };

export function buildDaily(key: string): Picked {
  return generateAtRank(hashString(`flechas:daily:v1:${key}`), DAILY_PARAMS, 0.7, 12);
}

export interface Streak {
  /** Last day a daily was completed, or null if never. */
  readonly last: string | null;
  readonly current: number;
  readonly best: number;
}

export const NO_STREAK: Streak = { last: null, current: 0, best: 0 };

/** Records a completed daily. Replaying the same day again changes nothing. */
export function recordDailyWin(streak: Streak, key: string): Streak {
  if (streak.last === key) return streak;
  const current = streak.last === previousDay(key) ? streak.current + 1 : 1;
  return { last: key, current, best: Math.max(streak.best, current) };
}

/** The streak as it stands today: it survives until the end of the day after the last win. */
export function liveStreak(streak: Streak, today: string): number {
  return streak.last === today || streak.last === previousDay(today) ? streak.current : 0;
}
