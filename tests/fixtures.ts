import { arrowFrom, type Level } from '../src/core/level';

/** Hand-made levels. The ASCII picture next to each uses the same notation as toAscii(). */

/** a>.. */
export const single: Level = { width: 4, height: 1, arrows: [arrowFrom(0, 0, 'R')] };

/**
 * a>.b
 * ...v   arrow 0 must wait for arrow 1, which leaves downwards.
 */
export const chainOfTwo: Level = {
  width: 4,
  height: 2,
  arrows: [arrowFrom(0, 0, 'R'), arrowFrom(3, 0, 'D')],
};

/**
 * >v
 * ^<     four single cells chasing each other in a loop: unsolvable.
 */
export const pinwheel: Level = {
  width: 2,
  height: 2,
  arrows: [arrowFrom(0, 0, '', 'R'), arrowFrom(1, 0, '', 'D'), arrowFrom(1, 1, '', 'L'), arrowFrom(0, 1, '', 'U')],
};

/**
 * .....
 * aa...
 * .v...   L-shaped arrow (tail at (0,1), head at (1,2) pointing down)
 * .....   that leaves through the bottom edge after a turn.
 */
export const elbow: Level = { width: 5, height: 4, arrows: [arrowFrom(0, 1, 'RD')] };

/**
 * a<
 * aa     U-shaped arrow whose ray crosses its own tail cell. The tail moves out of
 *        (0,0) on the first step, exactly when the head would need it: it escapes.
 */
export const selfCrossFree: Level = { width: 2, height: 2, arrows: [arrowFrom(0, 0, 'DRU', 'L')] };

/**
 * aaa
 * .^a    hook whose head points up into its own body at (1,0). That cell still holds a
 *        later segment when the head arrives: blocked forever.
 */
export const selfCrossBlocked: Level = { width: 3, height: 2, arrows: [arrowFrom(0, 0, 'RRDL', 'U')] };

/**
 * a.......
 * a.......
 * aaa>...b   arrow 0 turns twice; its head crosses three free cells
 * .......b   and then hits arrow 1 at (7,2).
 * .......v
 */
export const blockedAfterTurns: Level = {
  width: 8,
  height: 5,
  arrows: [arrowFrom(0, 0, 'DDRRR'), arrowFrom(7, 2, 'DD')],
};

/**
 * 6x6 board with 10 arrows, mixing straight pieces, elbows and a sideways head.
 * Dependencies, read from the picture:
 *
 * aa>..^    0 waits for 1        5 waits for 8 and 1
 * cjj>.b    9 waits for 1        8 waits for 1
 * chggi^    7 waits for 2        6 waits for 4
 * v<.v..    2 waits for 3        4 waits for 5
 * d....^    1 and 3 start free
 * veee>f
 */
export const workshop: Level = {
  width: 6,
  height: 6,
  arrows: [
    arrowFrom(0, 0, 'RR'),
    arrowFrom(5, 1, 'U'),
    arrowFrom(0, 1, 'DD'),
    arrowFrom(0, 4, 'D'),
    arrowFrom(1, 5, 'RRR'),
    arrowFrom(5, 5, 'U'),
    arrowFrom(2, 2, 'RD'),
    arrowFrom(1, 2, 'D', 'L'),
    arrowFrom(4, 2, 'R', 'U'),
    arrowFrom(1, 1, 'RR'),
  ],
};

/** n single-cell arrows in a row, each blocked by the one to its right: depth n chain. */
export function corridor(n: number): Level {
  return {
    width: n,
    height: 1,
    arrows: Array.from({ length: n }, (_, i) => arrowFrom(i, 0, '', 'R')),
  };
}
