// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file morphs.ts
 * @input Nothing
 * @output Exports `HAND_DRAWN`, the ready-made morph, and `AS_IS`, formulas
 *   that change nothing
 * @position TopoIcon playground; a choice of MorphControls.tsx and the example
 *   in agentInstructions.ts
 */

import type {Formulas} from './freeform';

export interface Morph {
  name: string;
  about: string;
  /** The amount that the morph starts with, 0 to 1. */
  amount: number;
  formulas: Formulas;
}

/** Formulas that change nothing. */
export const AS_IS: Formulas = {width: '1', inner: '0', moveX: '0', moveY: '0'};

/**
 * Each move has three parts: a slow wave over the whole icon, a bow of each
 * line to one side, and a pull away from the frame. The bow is 0 at both ends
 * of a line, so lines still meet, and closed lines have none, so circles stay
 * round. Heavy strokes, and strokes thickened for a small size, move less and
 * get thinner, so that they do not run into each other.
 */
export const HAND_DRAWN: Morph = {
  name: 'Hand drawn',
  about:
    'Lines bow and drift as if drawn with a pen, and open ends of long lines get thin.',
  amount: 0.6,
  formulas: {
    width:
      '1 + amount * (0.25 * min(line, 1) * noise(x * 0.21 + y * 0.17 + seed + 90) - 0.4 * smooth(0.9, 1.6, half) - 0.35 * (1 - smooth(0, 3, end)) * smooth(3, 7, len))',
    inner: '0',
    moveX:
      'amount * (1 - 0.7 * smooth(0.8, 1.5, half)) * (0.75 * noise(y * 0.1 + x * 0.05 + seed) + 0.9 * sideX * (1 - cos(360 * t)) * min(1, span / 14) * (random(line * 7 + seed) - 0.5) - 0.8 * (smooth(1, 8, x) + smooth(16, 23, x) - 1))',
    moveY:
      'amount * (1 - 0.7 * smooth(0.8, 1.5, half)) * (0.75 * noise(x * 0.1 + y * 0.05 + seed + 50) + 0.9 * sideY * (1 - cos(360 * t)) * min(1, span / 14) * (random(line * 7 + seed) - 0.5) - 0.8 * (smooth(1, 8, y) + smooth(16, 23, y) - 1))',
  },
};
