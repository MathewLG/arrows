import type { Point } from '../core/grid';
import type { Level } from '../core/level';
import { headingAt, polylineAt, toPixel, type BoardLayout } from './geometry';
import { rippleScale, type Sample } from './anim';

export interface Theme {
  readonly ink: string;
  readonly accent: string;
  readonly dot: string;
}

export interface ArrowView {
  readonly index: number;
  readonly sample: Sample;
  /** Unit vector of the hit, for the shiver of an arrow that got bumped into. */
  readonly joltDir?: Point;
}

export interface Frame {
  readonly level: Level;
  readonly tracks: readonly (readonly Point[])[];
  /** Arrows still on the board plus the ones still flying out. */
  readonly arrows: readonly ArrowView[];
  /** Cells that should show the empty-cell mark. */
  readonly emptyCells: readonly Point[];
  readonly focus: number | null;
  /** Win ripple through the dots: origin cell and ms since it started. */
  readonly ripple?: { readonly origin: Point; readonly elapsed: number };
  readonly layout: BoardLayout;
  readonly theme: Theme;
}

/**
 * Stroke proportions, in cells. The body is a pen line with round ends; the tail ends in
 * a slightly heavier dot where the pen first touched the paper; the head is an open
 * chevron drawn with the same pen. The dot and the chevron make the direction readable
 * even on dense boards where strokes run side by side.
 */
const PEN = 0.17;
const TAIL_DOT = 0.15;
const CHEVRON = 0.3;
const FOCUS_HALO = 0.52;

export function drawFrame(ctx: CanvasRenderingContext2D, frame: Frame): void {
  const { layout, theme } = frame;
  const c = layout.cell;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.fillStyle = theme.dot;
  const reach = Math.hypot(frame.level.width, frame.level.height);
  for (const cell of frame.emptyCells) {
    const p = toPixel(layout, cell);
    const r = frame.ripple;
    const scale = r ? rippleScale(r.elapsed, Math.hypot(cell.x - r.origin.x, cell.y - r.origin.y), reach) : 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, c * 0.045) * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // Focus halo first, so every arrow's ink sits on top of it.
  for (const view of frame.arrows) {
    const highlighted = view.index === frame.focus || view.sample.highlight > 0;
    if (!highlighted) continue;
    const alpha = view.index === frame.focus ? 1 : view.sample.highlight;
    strokeArrow(ctx, frame, view, theme.accent, FOCUS_HALO, TAIL_DOT + (FOCUS_HALO - PEN) / 2, alpha * view.sample.alpha);
  }
  for (const view of frame.arrows) {
    strokeArrow(ctx, frame, view, theme.ink, PEN, TAIL_DOT, view.sample.alpha);
  }
  ctx.restore();
}

function strokeArrow(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  view: ArrowView,
  color: string,
  pen: number,
  dot: number,
  alpha: number,
): void {
  if (alpha <= 0) return;
  const { layout } = frame;
  const c = layout.cell;
  const arrow = frame.level.arrows[view.index]!;
  const track = frame.tracks[view.index]!;
  const n = arrow.cells.length;
  const jx = (view.joltDir?.x ?? 0) * view.sample.jolt;
  const jy = (view.joltDir?.y ?? 0) * view.sample.jolt;
  const pts = polylineAt(track, n, view.sample.offset).map((p) => toPixel(layout, { x: p.x + jx, y: p.y + jy }));
  const dir = headingAt(track, n, view.sample.offset, arrow.dir);

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = pen * c;

  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  ctx.stroke();

  const tail = pts[0]!;
  ctx.beginPath();
  ctx.arc(tail.x, tail.y, dot * c, 0, Math.PI * 2);
  ctx.fill();

  // Chevron: tip a little ahead of the head point, arms swept back at about 45 degrees.
  const h = pts[pts.length - 1]!;
  const tip = { x: h.x + dir.x * c * 0.16, y: h.y + dir.y * c * 0.16 };
  const back = CHEVRON * c;
  const side = CHEVRON * c * 0.85;
  ctx.beginPath();
  ctx.moveTo(tip.x - dir.x * back - dir.y * side, tip.y - dir.y * back + dir.x * side);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(tip.x - dir.x * back + dir.y * side, tip.y - dir.y * back - dir.x * side);
  ctx.stroke();
  ctx.globalAlpha = 1;
}
