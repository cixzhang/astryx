// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file problem.ts
 * @input One evaluated icon
 * @output Exports `settingsFor`, the settings that show a problem, and
 *   `sentence`, a reason as a sentence
 * @position TopoIcon playground, evaluation; the cards and the details
 */

import {AS_DRAWN, type Settings} from '../engine';
import {CHANGES} from './measures';
import type {Evaluation, Reason} from './rating';

/** Null for a problem that shows in the drawing itself. */
export function settingsFor(
  {kind, change}: Reason,
  {measures: {jump}}: Evaluation,
): Settings | null {
  const part = change
    ? CHANGES[change]
    : kind === 'jump' && jump
      ? {sharpness: jump.sharpness}
      : kind === 'sharp-limit'
        ? CHANGES.sharp
        : null;
  return part && {...AS_DRAWN, ...part};
}

export const sentence = (text: string): string =>
  `${text[0].toUpperCase()}${text.slice(1)}`;
