// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file morphs.ts
 * @input Nothing
 * @output Exports `MORPHS`, ready-made formulas for freeform.ts by label, and
 *   `AS_IS`, formulas that change nothing
 * @position TopoIcon playground; the choices of MorphControls.tsx
 */

import type {Formulas} from './freeform';

export interface Morph {
  formulas: Formulas;
  /** The amount that the morph starts with, 0 to 1. */
  amount: number;
  about: string;
}

/** Formulas that change nothing. */
export const AS_IS: Formulas = {width: '1', inner: '0', moveX: '0', moveY: '0'};

export const MORPHS: Readonly<Record<string, Morph>> = {
  Stencil: {
    formulas: {
      ...AS_IS,
      width: 'branch < half + min(3 * amount, len / 4) ? 0 : 1',
    },
    amount: 0.4,
    about: 'Side lines stop short of the line they meet.',
  },
  'Draw on': {
    formulas: {...AS_IS, width: 'order < amount ? 1 : 0'},
    amount: 0.6,
    about: 'The icon draws itself along its centrelines. Press Play.',
  },
  Contrast: {
    formulas: {...AS_IS, width: 'mix(1, 0.3 + sin(angle), amount)'},
    amount: 0.8,
    about: 'Upright strokes get thick and flat ones thin, as in a serif font.',
  },
  Taper: {
    formulas: {...AS_IS, width: 'mix(1, clamp(end / 7, 0.2, 1), amount)'},
    amount: 1,
    about:
      'Lines get thinner towards their open ends. Icons without one stay the same.',
  },
  Flare: {
    formulas: {...AS_IS, width: '1 + 1.2 * amount * (1 - smooth(0, 3, end))'},
    amount: 0.6,
    about:
      'Lines get wider at their open ends. Icons without one stay the same.',
  },
  Dashes: {
    formulas: {
      ...AS_IS,
      width: 'cos(360 * max(1, round(len / 4)) * t) > 1.6 * amount - 1 ? 1 : 0',
    },
    amount: 0.4,
    about: 'Every line starts and ends with half a dash.',
  },
  Inline: {
    formulas: {...AS_IS, width: '1 + 0.4 * amount', inner: '0.5 * amount'},
    amount: 0.7,
    about:
      'A clear line runs inside every stroke. It needs a large size, and pixel icons leave it out.',
  },
  Slant: {
    formulas: {...AS_IS, moveX: '(12 - y) * 0.4 * amount'},
    amount: 0.6,
    about: 'Leans the centrelines. The strokes are not slanted themselves.',
  },
  Condensed: {
    formulas: {...AS_IS, moveX: '(12 - x) * 0.5 * amount'},
    amount: 0.6,
    about: 'Moves the centrelines closer together. The strokes stay as wide.',
  },
  'Hand drawn': {
    formulas: {
      width: '1 + 0.35 * amount * noise(x * 0.2 + y * 0.3)',
      inner: '0',
      moveX: 'amount * noise(y * 0.25 + 5)',
      moveY: 'amount * noise(x * 0.25 + 40)',
    },
    amount: 0.7,
    about: 'Lines wobble, and so does their width.',
  },
};
