// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file smallSizeGate.test.ts
 * @input The Lucide test model
 * @output Checks that below 24px an icon keeps the parts of the 24px drawing
 * @position Internal to Lab tests
 */

import {describe, expect, it} from 'vitest';

import {renderIcon} from './renderer';
import {lucideModel} from '../__tests__/harness';

const lucide = lucideModel();

/** One M per contour. */
function parts(svg: string): number {
  return (svg.match(/M/g) || []).length;
}

describe('small-size topology gate', () => {
  it('keeps the dot of alert-circle at 12px', () => {
    const icon = lucide.icons['alert-circle'];
    const at24 = renderIcon({icon, size: 24});
    const at12 = renderIcon({icon, size: 12});
    expect(parts(at12.svg), 'same contours as the 24px drawing').toBe(
      parts(at24.svg),
    );
    expect(
      at12.keptParts?.length,
      'the kept dot is reported',
    ).toBeGreaterThanOrEqual(1);
    expect(
      at12.warnings.some(w => /small-size: kept/.test(w)),
      'never silent',
    ).toBe(true);
  });

  it('loses no part of any test icon at 12, 16 or 20px', () => {
    for (const [name, icon] of Object.entries(lucide.icons)) {
      const full = parts(renderIcon({icon, size: 24}).svg);
      for (const size of [12, 16, 20]) {
        const r = renderIcon({icon, size});
        expect(parts(r.svg), `${name} at ${size}px`).toBe(full);
      }
    }
  });
});
