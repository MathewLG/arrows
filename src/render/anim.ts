/**
 * Animation timelines, as pure functions of time so they can be tested without a browser.
 * Every timeline answers: how far along its track is the arrow, and how opaque.
 */

export const easeInOutSine = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
export const easeInQuad = (t: number) => t * t;
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export type Timeline =
  /** Slides `distance` cells along the track and fades as the tail clears the board. */
  | { readonly kind: 'exit'; readonly start: number; readonly duration: number; readonly distance: number }
  /** Undo: the exit played backwards, the arrow flies back in and settles. */
  | { readonly kind: 'enter'; readonly start: number; readonly duration: number; readonly distance: number }
  /** Slides up to the obstacle, touches it, and eases back home. */
  | {
      readonly kind: 'bounce';
      readonly start: number;
      readonly forward: number;
      readonly back: number;
      readonly reach: number;
    }
  /** Reduced motion: no travel, only a fade. */
  | { readonly kind: 'fade'; readonly start: number; readonly duration: number }
  /** Stays put, highlighted for a moment: reduced-motion bumps and hints. */
  | { readonly kind: 'flash'; readonly start: number; readonly duration: number }
  /** Reduced-motion undo: fades back in place. */
  | { readonly kind: 'appear'; readonly start: number; readonly duration: number }
  /** The arrow that got hit gives a small shiver along the hit direction. */
  | { readonly kind: 'shiver'; readonly start: number; readonly duration: number };

export interface Sample {
  /** Cells travelled along the track. */
  readonly offset: number;
  readonly alpha: number;
  /** 0..1 strength of the accent highlight (reduced-motion feedback). */
  readonly highlight: number;
  /** Sideways jolt, in cells, applied along the direction of the hit. */
  readonly jolt: number;
  readonly done: boolean;
}

/** How far a bounced arrow pokes past its last free cell: enough to visibly touch. */
export const CONTACT = 0.32;

export function exitTimeline(start: number, distance: number): Timeline {
  // Long trips take longer, but sub-linearly, so a far exit never drags.
  return { kind: 'exit', start, duration: Math.min(700, 220 + 150 * Math.sqrt(distance)), distance };
}

export function enterTimeline(start: number, distance: number): Timeline {
  const exit = exitTimeline(start, distance);
  return { kind: 'enter', start, duration: exit.kind === 'exit' ? exit.duration : 400, distance };
}

export function bounceTimeline(start: number, steps: number): Timeline {
  return {
    kind: 'bounce',
    start,
    forward: 110 + 45 * steps,
    back: 240 + 30 * steps,
    reach: steps + CONTACT,
  };
}

export function sample(tl: Timeline, now: number): Sample {
  const still = { offset: 0, alpha: 1, highlight: 0, jolt: 0 };
  switch (tl.kind) {
    case 'exit': {
      const t = clamp01((now - tl.start) / tl.duration);
      return { ...still, offset: tl.distance * easeInOutSine(t), alpha: 1 - clamp01((t - 0.72) / 0.28), done: t >= 1 };
    }
    case 'enter': {
      const t = clamp01((now - tl.start) / tl.duration);
      return { ...still, offset: tl.distance * (1 - easeInOutSine(t)), alpha: clamp01(t / 0.28), done: t >= 1 };
    }
    case 'appear': {
      const t = clamp01((now - tl.start) / tl.duration);
      return { ...still, alpha: t, done: t >= 1 };
    }
    case 'bounce': {
      const e = now - tl.start;
      if (e < tl.forward) return { ...still, offset: tl.reach * easeInQuad(clamp01(e / tl.forward)), done: false };
      const t = clamp01((e - tl.forward) / tl.back);
      return { ...still, offset: tl.reach * (1 - easeOutCubic(t)), done: t >= 1 };
    }
    case 'fade': {
      const t = clamp01((now - tl.start) / tl.duration);
      return { ...still, alpha: 1 - t, done: t >= 1 };
    }
    case 'flash': {
      const t = clamp01((now - tl.start) / tl.duration);
      return { ...still, highlight: t < 0.5 ? 1 : 1 - (t - 0.5) * 2, done: t >= 1 };
    }
    case 'shiver': {
      const t = clamp01((now - tl.start) / tl.duration);
      return { ...still, jolt: 0.07 * Math.sin(t * Math.PI * 3) * (1 - t), done: t >= 1 };
    }
  }
}

/**
 * Win ripple: a single wave that runs through the empty-cell dots from where the last
 * arrow left. Returns how much to enlarge a dot `distance` cells from the origin.
 * Plays once and stops; never loops.
 */
export const RIPPLE_MS = 900;

export function rippleScale(elapsed: number, distance: number, reach: number): number {
  const front = (elapsed / RIPPLE_MS) * (reach + 2);
  const d = Math.abs(distance - front);
  if (d > 1.2 || elapsed >= RIPPLE_MS) return 1;
  return 1 + 1.4 * (1 - d / 1.2);
}
