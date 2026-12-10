import { isDateKey, NO_STREAK, type Streak } from './daily';

/** What the player has on this device. Everything else can be regenerated from seeds. */
export interface Save {
  readonly version: 1;
  /** Next level to play in the main sequence, 1-based. */
  readonly level: number;
  /** Which mode was open last, so the game reopens where the player left it. */
  readonly mode: Mode;
  /** Moves made on the open board of each mode, so a reload resumes it. */
  readonly boards: { readonly levels: SavedBoard | null; readonly daily: SavedBoard | null };
  readonly streak: Streak;
  readonly settings: Settings;
}

export type Mode = 'levels' | 'daily';

export interface SavedBoard {
  /** Level number as text, or the daily's date key. A board for another key is stale. */
  readonly key: string;
  readonly moves: readonly number[];
}

export interface Settings {
  /** Count bounces and show them. Off by default: bumping is not a failure. */
  readonly showBumps: boolean;
  /** Off by default: a quiet game should not make noise until asked to. */
  readonly sound: boolean;
}

export const DEFAULT_SAVE: Save = {
  version: 1,
  level: 1,
  mode: 'levels',
  boards: { levels: null, daily: null },
  streak: NO_STREAK,
  settings: { showBumps: false, sound: false },
};

export const SAVE_KEY = 'flechas:save';

type Reader = Pick<Storage, 'getItem'>;
type Writer = Pick<Storage, 'setItem'>;

/**
 * Reads the save, keeping every field that is valid and falling back to defaults for the
 * rest. Storage can be missing (private mode), full, or hold anything: never throw.
 */
export function loadSave(store: Reader | null): Save {
  let raw: unknown;
  try {
    const text = store?.getItem(SAVE_KEY);
    raw = text ? JSON.parse(text) : null;
  } catch {
    return DEFAULT_SAVE;
  }
  if (!isRecord(raw) || raw.version !== 1) return DEFAULT_SAVE;
  return {
    version: 1,
    level: Number.isInteger(raw.level) && (raw.level as number) >= 1 ? (raw.level as number) : 1,
    mode: raw.mode === 'daily' ? 'daily' : 'levels',
    boards: {
      levels: isRecord(raw.boards) ? readBoard(raw.boards.levels) : null,
      daily: isRecord(raw.boards) ? readBoard(raw.boards.daily) : null,
    },
    streak: readStreak(raw.streak),
    settings: {
      showBumps: readFlag(raw.settings, 'showBumps'),
      sound: readFlag(raw.settings, 'sound'),
    },
  };
}

/** Returns false when the browser refused the write (quota, private mode, disabled). */
export function writeSave(store: Writer | null, save: Save): boolean {
  if (!store) return false;
  try {
    store.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

/** localStorage itself can throw on access (some privacy settings), so even this is guarded. */
export function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readFlag(settings: unknown, name: string): boolean {
  return isRecord(settings) && typeof settings[name] === 'boolean' ? (settings[name] as boolean) : false;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readBoard(v: unknown): SavedBoard | null {
  if (!isRecord(v) || typeof v.key !== 'string') return null;
  if (!Array.isArray(v.moves) || !v.moves.every((m) => Number.isInteger(m) && m >= 0)) return null;
  return { key: v.key, moves: v.moves as number[] };
}

function readStreak(v: unknown): Streak {
  if (!isRecord(v)) return NO_STREAK;
  const last = isDateKey(v.last) ? v.last : null;
  const current = Number.isInteger(v.current) && (v.current as number) >= 0 ? (v.current as number) : 0;
  const best = Number.isInteger(v.best) && (v.best as number) >= 0 ? (v.best as number) : 0;
  return last === null ? NO_STREAK : { last, current, best: Math.max(best, current) };
}
