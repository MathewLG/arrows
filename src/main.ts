import type { Level } from './core/level';
import { buildDaily, dateKey, liveStreak, recordDailyWin } from './game/daily';
import { buildLevel } from './game/progression';
import { isCleared, newSession, remaining, replay, type Session } from './game/session';
import { browserStorage, loadSave, writeSave, type Save } from './game/storage';
import { BoardView } from './ui/board-view';
import { Sound } from './ui/sound';

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
}

const ui = {
  where: $('where'),
  count: $('count'),
  lead: $('lead'),
  mode: $<HTMLButtonElement>('mode'),
  status: $('status'),
  tools: $('tools'),
  undo: $<HTMLButtonElement>('undo'),
  restart: $<HTMLButtonElement>('restart'),
  hint: $<HTMLButtonElement>('hint'),
  done: $('done'),
  doneTitle: $('done-title'),
  doneSummary: $('done-summary'),
  next: $<HTMLButtonElement>('next'),
  settings: $<HTMLDialogElement>('settings'),
  optBumps: $<HTMLInputElement>('opt-bumps'),
  optSound: $<HTMLInputElement>('opt-sound'),
  saveError: $('save-error'),
  canvas: $<HTMLCanvasElement>('board'),
};

const store = browserStorage();
let save: Save = loadSave(store);

/** What is on the board right now. */
type Current = { readonly mode: 'levels'; readonly number: number } | { readonly mode: 'daily'; readonly key: string };
let current: Current =
  save.mode === 'daily' ? { mode: 'daily', key: dateKey(new Date()) } : { mode: 'levels', number: save.level };
/**
 * False until the first real board is on screen. The view starts on an empty placeholder,
 * and its change event must not overwrite the saved moves before they are replayed.
 */
let live = false;

/** The next level, built while the win card is showing so "next" is instant on slow phones. */
let prepared: { number: number; level: Level } | null = null;

const shortDate = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

function persist(next: Save): void {
  save = next;
  // Shown in Ajustes, so the player learns why progress would not survive a reload.
  ui.saveError.hidden = writeSave(store, save);
}

function boardKey(c: Current): string {
  return c.mode === 'levels' ? String(c.number) : c.key;
}

function levelFor(c: Current): Level {
  if (c.mode === 'levels') {
    if (prepared?.number === c.number) return prepared.level;
    return buildLevel(c.number).level;
  }
  return buildDaily(c.key).level;
}

function open(c: Current): void {
  current = c;
  ui.done.hidden = true;
  ui.tools.hidden = false;
  ui.mode.dataset['mode'] = c.mode;
  ui.mode.setAttribute('aria-label', c.mode === 'levels' ? 'Reto diario' : 'Volver a los niveles');
  let level: Level;
  try {
    level = levelFor(c);
  } catch (err) {
    // Generation is deterministic and tested over hundreds of seeds; if it ever throws,
    // say so instead of leaving a blank board.
    ui.status.textContent = 'No se pudo crear este tablero. Prueba con Reiniciar o recarga la página.';
    ui.status.hidden = false;
    console.error(err);
    return;
  }
  ui.status.hidden = true;
  const saved = save.boards[c.mode];
  const moves = saved && saved.key === boardKey(c) ? saved.moves : [];
  persist({ ...save, mode: c.mode });
  live = true;
  // A save that already clears the board (the tab closed during the win) starts over
  // rather than showing an empty board with nothing to do.
  const restored = replay(level, moves);
  view.load(isCleared(restored) ? newSession(level) : restored);
}

function describeBoard(session: Session): void {
  ui.where.textContent =
    current.mode === 'levels' ? `Nivel ${current.number}` : `Reto del ${shortDate.format(fromKey(current.key))}`;
  const parts = [plural(remaining(session), 'flecha', 'flechas')];
  if (save.settings.showBumps) parts.push(plural(session.bumps, 'choque', 'choques'));
  ui.count.textContent = parts.join(' · ');
}

function onChange(session: Session): void {
  describeBoard(session);
  // The one rule of the game, shown on the first two levels until the first arrow leaves.
  ui.lead.hidden = !(current.mode === 'levels' && current.number <= 2 && session.moves.length === 0);
  ui.undo.disabled = session.moves.length === 0;
  ui.hint.disabled = remaining(session) === 0;
  const board = { key: boardKey(current), moves: session.moves };
  persist({ ...save, boards: { ...save.boards, [current.mode]: board } });
}

function onCleared(session: Session): void {
  const n = session.level.arrows.length;
  const extras: string[] = [];
  if (save.settings.showBumps) extras.push(plural(session.bumps, 'choque', 'choques'));
  if (session.hints > 0) extras.push(plural(session.hints, 'pista', 'pistas'));
  const detail = extras.length ? ` ${extras.join(', ')}.` : '';

  if (current.mode === 'levels') {
    const finished = current.number;
    persist({ ...save, level: Math.max(save.level, finished + 1), boards: { ...save.boards, levels: null } });
    ui.doneTitle.textContent = `Nivel ${finished} completo`;
    ui.doneSummary.textContent = `${plural(n, 'flecha', 'flechas')} fuera.${detail}`;
    ui.next.textContent = 'Siguiente nivel';
    // Build the next board after the card has painted.
    window.setTimeout(() => {
      const number = finished + 1;
      if (prepared?.number !== number) prepared = { number, level: buildLevel(number).level };
    }, 50);
  } else {
    const before = save.streak;
    const streak = recordDailyWin(before, current.key);
    persist({ ...save, streak, boards: { ...save.boards, daily: null } });
    ui.doneTitle.textContent = 'Reto de hoy completo';
    const again = before.last === current.key;
    const days = liveStreak(streak, current.key);
    ui.doneSummary.textContent = again
      ? `Ya lo habías resuelto hoy. Racha: ${plural(days, 'día', 'días')}.${detail}`
      : `Racha: ${plural(days, 'día seguido', 'días seguidos')}${streak.best > days ? `, la mejor fue de ${streak.best}` : ''}.${detail}`;
    ui.next.textContent = 'Volver a los niveles';
  }
  ui.done.hidden = false;
  ui.tools.hidden = true;
  ui.next.focus();
}

const PLACEHOLDER: Level = { width: 1, height: 1, arrows: [] };

const sound = new Sound();
sound.enabled = save.settings.sound;

const view = new BoardView({ canvas: ui.canvas, announce: $('announce'), sound }, replay(PLACEHOLDER, []), {
  onChange: (s) => live && onChange(s),
  onCleared,
});

ui.undo.addEventListener('click', () => view.undo());
ui.restart.addEventListener('click', () => view.restart());
ui.hint.addEventListener('click', () => view.hint());

ui.next.addEventListener('click', () => {
  open(current.mode === 'levels' ? { mode: 'levels', number: current.number + 1 } : { mode: 'levels', number: save.level });
  ui.canvas.focus();
});

ui.mode.addEventListener('click', () => {
  open(current.mode === 'levels' ? { mode: 'daily', key: dateKey(new Date()) } : { mode: 'levels', number: save.level });
});

$('open-settings').addEventListener('click', () => {
  ui.optBumps.checked = save.settings.showBumps;
  ui.optSound.checked = save.settings.sound;
  ui.settings.showModal();
});

ui.optSound.addEventListener('change', () => {
  sound.enabled = ui.optSound.checked;
  persist({ ...save, settings: { ...save.settings, sound: sound.enabled } });
});

ui.optBumps.addEventListener('change', () => {
  persist({ ...save, settings: { ...save.settings, showBumps: ui.optBumps.checked } });
  describeBoard(view.current);
});

open(current);

// Offline support. Only in production builds: in development the worker would cache
// stale modules and hide changes.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err: unknown) => {
      // The game still works online; it just will not be available offline.
      console.warn('service worker registration failed', err);
    });
  });
}
