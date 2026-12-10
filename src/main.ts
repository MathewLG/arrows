import { DEFAULT_PARAMS } from './core/generator';
import { generateNear } from './core/pick';
import { remaining, type Session } from './game/session';
import { BoardView } from './ui/board-view';

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el;
}

/** ?seed=123 pins the board, which makes bugs reproducible. Otherwise a random one. */
function initialSeed(): number {
  const fromUrl = Number(new URLSearchParams(location.search).get('seed'));
  if (Number.isInteger(fromUrl) && fromUrl > 0) return fromUrl;
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

// Progression arrives in phase 4. Until then every board is a mid-size one at a middle target.
const PARAMS = { ...DEFAULT_PARAMS, width: 6, height: 8 };
const TARGET = 28;

const count = $('count');
const tools = $('tools');
const done = $('done');
const summary = $('done-summary');
const canvas = $('board') as HTMLCanvasElement;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

let seed = initialSeed();

const view = new BoardView({ canvas, announce: $('announce') }, generateNear(seed, PARAMS, TARGET).level, {
  onChange(session: Session) {
    count.textContent = plural(remaining(session), 'flecha', 'flechas');
  },
  onCleared(session: Session) {
    const n = session.level.arrows.length;
    summary.textContent =
      session.bumps === 0
        ? `${plural(n, 'flecha', 'flechas')}, sin un solo choque.`
        : `${plural(n, 'flecha', 'flechas')}, ${plural(session.bumps, 'choque', 'choques')}.`;
    done.hidden = false;
    tools.hidden = true;
    $('next').focus();
  },
});

$('restart').addEventListener('click', () => view.restart());

$('next').addEventListener('click', () => {
  done.hidden = true;
  tools.hidden = false;
  seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
  view.setLevel(generateNear(seed, PARAMS, TARGET).level);
  canvas.focus();
});
