// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file textWeightContext.ts
 * @input Uses createLayerScopedContext and the theme's weight token names
 * @output TextWeightContext, useInheritedTextWeight and TextWeightToken: the
 *   name of the token that sets the weight of the surrounding text
 * @position Internal; Text, Heading and Button provide it, and
 *   internal/text-weight re-exports the hook for Lab
 *
 * A layer boundary resets it to null, because a layer resets its text weight.
 */

import {use} from 'react';
import {createLayerScopedContext} from '../Layer/layerScopedContext';
import type {fontWeightVars, typeScaleVars} from '../theme/tokens.stylex';

export type TextWeightToken = Extract<
  keyof typeof fontWeightVars | keyof typeof typeScaleVars,
  `--${string}-weight` | `--font-weight-${string}`
>;

export const TextWeightContext =
  createLayerScopedContext<TextWeightToken | null>(
    'TextWeightContext',
    1,
    null,
  );

/**
 * The token that sets the weight of the nearest Text, Heading or Button, or
 * null when none surrounds the caller in its layer.
 */
export function useInheritedTextWeight(): TextWeightToken | null {
  return use(TextWeightContext);
}
