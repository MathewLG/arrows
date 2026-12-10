import { exitTrack } from '../core/board';
import { DELTA, type Dir, type Point } from '../core/grid';
import { head, transpose, type Level } from '../core/level';
import { hint, isCleared, newSession, remaining, tap, undo, type Session } from '../game/session';
import { bounceTimeline, enterTimeline, exitTimeline, RIPPLE_MS, sample, type Timeline } from '../render/anim';
import { drawFrame, type ArrowView, type Theme } from '../render/draw';
import type { Sound } from './sound';
import {
  computeLayout,
  firstRemaining,
  hitTest,
  nearestRemaining,
  neighborInDirection,
  toCell,
  type BoardLayout,
} from '../render/geometry';

const DIR_WORD: Readonly<Record<Dir, string>> = { U: 'arriba', R: 'la derecha', D: 'abajo', L: 'la izquierda' };
const KEY_DIR: Readonly<Record<string, Dir>> = { ArrowUp: 'U', ArrowRight: 'R', ArrowDown: 'D', ArrowLeft: 'L' };

/** A tap is a press that ends close to where it started. Anything longer is a stray drag. */
const TAP_SLOP_PX = 12;
const HINT_MS = 1600;

interface Running {
  readonly timeline: Timeline;
  readonly joltDir?: Point;
}

export interface BoardElements {
  readonly canvas: HTMLCanvasElement;
  readonly announce: HTMLElement;
  readonly sound: Sound;
}

export interface BoardEvents {
  onChange(session: Session): void;
  onCleared(session: Session): void;
}

/**
 * Owns the canvas: draws the session, turns taps and keys into moves, and runs the
 * animations. The game rules live in game/session.ts; this only shows them.
 */
export class BoardView {
  private session: Session;
  /** The level as generated; the session may hold it transposed to suit the screen. */
  private base: Level;
  private transposed = false;
  private tracks: Point[][] = [];
  private running = new Map<number, Running>();
  private layout: BoardLayout = computeLayout(1, 1, 1, 1);
  private theme: Theme;
  private focus: number | null = null;
  private showFocus = false;
  private frameRequested = false;
  private clearedPending = false;
  private ripple: { origin: Point; start: number } | null = null;
  private lastExit: Point = { x: 0, y: 0 };
  private press: { id: number; x: number; y: number } | null = null;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(
    private readonly el: BoardElements,
    session: Session,
    private readonly events: BoardEvents,
  ) {
    const ctx = el.canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d is not available');
    this.ctx = ctx;
    this.session = session;
    this.base = session.level;
    this.theme = readTheme();
    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(el.canvas);
    // The canvas cannot inherit CSS colours, so it copies them. Copy again whenever they
    // may have changed or may not have been there yet: iOS Safari can run this script
    // before the stylesheet applies, and does not always report a scheme change made
    // while the page was in the background.
    const refresh = () => this.refreshTheme();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refresh);
    window.addEventListener('load', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    this.load(session);
  }

  get current(): Session {
    return this.session;
  }

  /** Shows a session, fresh or restored from a save. */
  load(session: Session): void {
    this.base = session.level;
    this.transposed = false;
    this.show(session);
    this.running.clear();
    this.ripple = null;
    this.focus = null;
    this.clearedPending = false;
    this.resize();
    this.events.onChange(this.session);
  }

  private show(session: Session): void {
    this.session = session;
    const level = session.level;
    this.tracks = level.arrows.map((a) => exitTrack(level, a));
  }

  setLevel(level: Level): void {
    this.load(newSession(level));
  }

  restart(): void {
    this.setLevel(this.base);
    this.say('Tablero reiniciado.');
  }

  undo(): void {
    const r = undo(this.session);
    if (!r) return;
    this.session = r.session;
    const now = performance.now();
    const distance = this.tracks[r.arrow]!.length - this.session.level.arrows[r.arrow]!.cells.length;
    this.running.set(r.arrow, {
      timeline: this.reducedMotion.matches ? { kind: 'appear', start: now, duration: 180 } : enterTimeline(now, distance),
    });
    this.clearedPending = false;
    this.ripple = null;
    this.focus = r.arrow;
    this.say(`Deshecho. ${countWords(remaining(this.session))}.`);
    this.events.onChange(this.session);
    this.requestFrame();
  }

  /** Highlights an arrow that can leave now and gives it keyboard focus. */
  hint(): void {
    const r = hint(this.session);
    if (!r) return;
    this.session = r.session;
    this.running.set(r.arrow, { timeline: { kind: 'flash', start: performance.now(), duration: HINT_MS } });
    this.focus = r.arrow;
    this.say(`Pista: ${describe(this.session.level, r.arrow)} Puede salir.`);
    this.events.onChange(this.session);
    this.requestFrame();
  }

  private refreshTheme(): void {
    const next = readTheme();
    if (next.ink === this.theme.ink && next.accent === this.theme.accent && next.dot === this.theme.dot) return;
    this.theme = next;
    this.requestFrame();
  }

  private resize(): void {
    this.refreshTheme();
    const { canvas } = this.el;
    const rect = canvas.getBoundingClientRect();
    // Above 2x the extra pixels cost fill rate on phones without a visible gain for strokes.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Lay a tall board on its side when the screen is wide (and back), so cells stay big.
    // Only the picture turns: the session keeps its moves and arrow indices.
    const wide = rect.width > rect.height * 1.15;
    const wantTransposed = wide ? this.base.height > this.base.width : this.base.width > this.base.height;
    if (wantTransposed !== this.transposed) {
      this.transposed = wantTransposed;
      this.running.clear();
      this.show({ ...this.session, level: wantTransposed ? transpose(this.base) : this.base });
    }
    const { width, height } = this.session.level;
    this.layout = computeLayout(rect.width, rect.height, width, height);
    this.requestFrame();
  }

  private bindInput(): void {
    const { canvas } = this.el;
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) return;
      this.press = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointerup', (e) => {
      const p = this.press;
      this.press = null;
      if (!p || p.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_SLOP_PX) return;
      const rect = canvas.getBoundingClientRect();
      const cell = toCell(this.layout, e.clientX - rect.left, e.clientY - rect.top);
      const hit = hitTest(this.session.level, this.session.removed, cell);
      this.showFocus = false;
      if (hit !== null) this.activate(hit);
      else this.requestFrame();
    });
    canvas.addEventListener('pointercancel', () => (this.press = null));

    canvas.addEventListener('focus', () => {
      if (this.focus === null) this.focus = firstRemaining(this.session.level, this.session.removed);
      // The halo around the focused arrow is the focus indicator, so it must show as soon
      // as focus arrives from the keyboard, not only after the first arrow key.
      this.showFocus = canvas.matches(':focus-visible');
      this.requestFrame();
    });
    canvas.addEventListener('blur', () => {
      this.showFocus = false;
      this.requestFrame();
    });
    canvas.addEventListener('keydown', (e) => {
      const dir = KEY_DIR[e.key];
      if (dir) {
        e.preventDefault();
        this.moveFocus(dir);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (this.focus !== null) {
          this.showFocus = true;
          this.activate(this.focus);
        }
      }
    });
  }

  private moveFocus(dir: Dir): void {
    const { level, removed } = this.session;
    this.showFocus = true;
    if (this.focus !== null && removed.has(this.focus)) this.focus = null;
    const next =
      this.focus === null ? firstRemaining(level, removed) : neighborInDirection(level, removed, this.focus, dir) ?? this.focus;
    this.focus = next;
    if (next !== null) this.say(describe(level, next));
    this.requestFrame();
  }

  private activate(index: number): void {
    // Let a bounce finish before the same arrow can go again; a re-tap mid-bounce would
    // make it jump. Highlights (hint, flash, shiver) give way to the tap.
    const run = this.running.get(index);
    if (run && (run.timeline.kind === 'bounce' || run.timeline.kind === 'enter')) return;
    const result = tap(this.session, index);
    if (result.kind === 'ignored') return;
    const now = performance.now();
    const reduced = this.reducedMotion.matches;
    this.session = result.session;

    if (result.kind === 'exit') {
      this.running.set(index, {
        timeline: reduced ? { kind: 'fade', start: now, duration: 180 } : exitTimeline(now, result.slide.steps),
      });
      this.el.sound.exit(result.slide.steps);
      const leaving = head(this.session.level.arrows[index]!);
      this.lastExit = leaving;
      if (this.focus === index) this.focus = nearestRemaining(this.session.level, this.session.removed, leaving);
      const left = remaining(this.session);
      this.say(left === 0 ? 'Salió. Tablero vacío.' : `Salió. ${countWords(left)}.`);
      if (isCleared(this.session)) this.clearedPending = true;
    } else {
      const { blocker, steps } = result.slide;
      const self = blocker === index;
      if (reduced) {
        this.el.sound.bump();
        this.running.set(index, { timeline: { kind: 'flash', start: now, duration: 520 } });
        if (!self) this.running.set(blocker, { timeline: { kind: 'flash', start: now, duration: 520 } });
      } else {
        const tl = bounceTimeline(now, steps);
        this.running.set(index, { timeline: tl });
        // The knock plays at the moment of contact, not at the tap.
        if (tl.kind === 'bounce') window.setTimeout(() => this.el.sound.bump(), tl.forward);
        const blockerBusy = this.running.get(blocker)?.timeline.kind === 'bounce';
        if (!self && tl.kind === 'bounce' && !blockerBusy) {
          // The blocker shivers at the moment of contact, along the direction it was hit.
          this.running.set(blocker, {
            timeline: { kind: 'shiver', start: now + tl.forward, duration: 320 },
            joltDir: DELTA[this.session.level.arrows[index]!.dir],
          });
        }
      }
      this.say(self ? 'Bloqueada por su propia cola.' : 'Bloqueada. Hay otra flecha en el camino.');
    }
    this.events.onChange(this.session);
    this.requestFrame();
  }

  private say(text: string): void {
    // Clearing first makes screen readers repeat identical messages ("Bloqueada" twice).
    this.el.announce.textContent = '';
    window.setTimeout(() => (this.el.announce.textContent = text), 30);
  }

  private requestFrame(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame((t) => this.frame(t));
  }

  private frame(now: number): void {
    this.frameRequested = false;
    const { level, removed } = this.session;
    const views: ArrowView[] = [];
    const occupied = new Set<number>();

    for (let i = 0; i < level.arrows.length; i++) {
      const run = this.running.get(i);
      let s = run ? sample(run.timeline, now) : null;
      // A shiver scheduled for the moment of contact has not started yet.
      if (run && now < run.timeline.start) s = null;
      if (s?.done) {
        this.running.delete(i);
        if (removed.has(i)) continue;
        s = null;
      }
      if (removed.has(i) && !run) continue;
      if (!removed.has(i)) for (const c of level.arrows[i]!.cells) occupied.add(c.y * level.width + c.x);
      const view: ArrowView = { index: i, sample: s ?? { offset: 0, alpha: 1, highlight: 0, jolt: 0, done: false } };
      views.push(run?.joltDir ? { ...view, joltDir: run.joltDir } : view);
    }

    const emptyCells: Point[] = [];
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) if (!occupied.has(y * level.width + x)) emptyCells.push({ x, y });
    }

    if (this.clearedPending && this.running.size === 0) {
      this.clearedPending = false;
      if (!this.reducedMotion.matches) this.ripple = { origin: this.lastExit, start: now };
      this.el.sound.win();
      this.events.onCleared(this.session);
    }
    const rippleElapsed = this.ripple ? now - this.ripple.start : 0;
    if (this.ripple && rippleElapsed >= RIPPLE_MS) this.ripple = null;

    const { canvas } = this.el;
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.ctx.restore();
    drawFrame(this.ctx, {
      level,
      tracks: this.tracks,
      arrows: views,
      emptyCells,
      focus: this.showFocus ? this.focus : null,
      layout: this.layout,
      theme: this.theme,
      ...(this.ripple ? { ripple: { origin: this.ripple.origin, elapsed: rippleElapsed } } : {}),
    });

    if (this.running.size > 0 || this.ripple) this.requestFrame();
  }
}

/** Same values as style.css, used whenever a custom property cannot be read as a colour. */
const FALLBACK: Readonly<Record<'light' | 'dark', Theme>> = {
  light: { ink: '#2e2a25', accent: '#3468a0', dot: '#cfc5b3' },
  dark: { ink: '#e7e1d5', accent: '#5b8fcb', dot: '#4b5357' },
};

let probe: CanvasRenderingContext2D | null = null;

/** True if a canvas accepts the string as a colour; an invalid one would leave it black. */
function isColour(value: string): boolean {
  probe ??= document.createElement('canvas').getContext('2d');
  if (!probe || !value) return false;
  probe.fillStyle = '#010203';
  probe.fillStyle = value;
  return probe.fillStyle !== '#010203' || value.toLowerCase() === '#010203';
}

function readTheme(): Theme {
  const css = getComputedStyle(document.documentElement);
  const fallback = FALLBACK[window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'];
  const get = (name: '--ink' | '--accent' | '--dot', key: keyof Theme) => {
    const value = css.getPropertyValue(name).trim();
    return isColour(value) ? value : fallback[key];
  };
  return { ink: get('--ink', 'ink'), accent: get('--accent', 'accent'), dot: get('--dot', 'dot') };
}

function countWords(n: number): string {
  return n === 1 ? 'Queda 1 flecha' : `Quedan ${n} flechas`;
}

function describe(level: Level, index: number): string {
  const arrow = level.arrows[index]!;
  const h = head(arrow);
  const size = arrow.cells.length === 1 ? '1 casilla' : `${arrow.cells.length} casillas`;
  return `Flecha de ${size} que apunta hacia ${DIR_WORD[arrow.dir]}, fila ${h.y + 1}, columna ${h.x + 1}.`;
}
