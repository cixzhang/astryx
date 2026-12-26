// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file renderPerf.test.ts
 * @input Random loops and the Lucide test model
 * @output Checks that the fast paths (crossing sweep, lazy decode, length
 *   tables) give the same output as the plain ones
 * @position Internal to Lab tests
 */

import crypto from 'node:crypto';

import {describe, expect, it} from 'vitest';

import {decodeModel, parse, pointOnPoly} from '../format/decoder';
import {firstCrossing, renderIcon} from './renderer';
import {fixtureBytes} from '../__tests__/harness';
import type {Loop, Point} from '../format/types';

const bytes = fixtureBytes('lucide-tests.bin');
const lazyModel = () => decodeModel(parse(bytes), {lazy: true});

function cross(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) > 0 !== o(a, b, d) > 0 && o(c, d, a) > 0 !== o(c, d, b) > 0;
}

/** The first crossing pair of a scan of every pair in order. Boxes must overlap, which excludes collinear float noise. */
function firstByScan(l: Loop): {i: number; j: number} | null {
  const n = l.length;
  if (n < 4) {
    return null;
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) {
        continue;
      }
      const a = l[i];
      const b = l[(i + 1) % n];
      const c = l[j];
      const d = l[(j + 1) % n];
      if (
        Math.max(a[0], b[0]) < Math.min(c[0], d[0]) ||
        Math.max(c[0], d[0]) < Math.min(a[0], b[0])
      ) {
        continue;
      }
      if (
        Math.max(a[1], b[1]) < Math.min(c[1], d[1]) ||
        Math.max(c[1], d[1]) < Math.min(a[1], b[1])
      ) {
        continue;
      }
      if (cross(a, b, c, d)) {
        return {i, j};
      }
    }
  }
  return null;
}

function lcg(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

describe('render fast paths', () => {
  it('lists every icon with lazy decode and decodes one only when it is read', () => {
    const eager = decodeModel(parse(bytes));
    const lazy = lazyModel();
    expect(Object.keys(lazy.icons)).toEqual(Object.keys(eager.icons));
    for (const name of ['bell', 'heart', 'house']) {
      expect(
        renderIcon({icon: lazy.icons[name], variant: 'outline', weight: 0.25})
          .svg,
      ).toBe(
        renderIcon({icon: eager.icons[name], variant: 'outline', weight: 0.25})
          .svg,
      );
    }
  });

  it('gives bit-identical points when it resamples with a precomputed length table', () => {
    const rnd = lcg(11);
    for (let t = 0; t < 500; t++) {
      const poly: Loop = [];
      const n = 3 + Math.floor(rnd() * 60);
      for (let i = 0; i < n; i++) {
        poly.push([rnd() * 24, rnd() * 24]);
      }
      const lens = poly.map((a, i) => {
        const b = poly[(i + 1) % n];
        return Math.hypot(b[0] - a[0], b[1] - a[1]);
      });
      const total = lens.reduce((x, y) => x + y, 0);
      for (let k = 0; k < 20; k++) {
        const s = (rnd() * 3 - 1) * total;
        const a = pointOnPoly(poly, s);
        const b = pointOnPoly(poly, s, lens, total);
        expect(
          Object.is(a[0], b[0]) && Object.is(a[1], b[1]),
          JSON.stringify({poly, s}),
        ).toBe(true);
      }
    }
  });

  it('keeps the decoded loops unchanged (every 5th test icon)', () => {
    // Golden hash of the decoder output for the Lucide test model. A decoder
    // speedup keeps it; a model rebuild or a deliberate geometry change updates it.
    const m = lazyModel();
    const names = Object.keys(m.icons).filter((_, i) => i % 5 === 0);
    const h = crypto.createHash('sha256');
    for (const n of names) {
      h.update(n + JSON.stringify(m.icons[n]));
    }
    expect(h.digest('hex')).toBe(
      '8bc2fdc9152d42a62af4a029843e30d2cd8215d8b75ae0311dc476b9ee6afde5',
    );
  });

  it('finds the same first crossing as a scan of every pair in order', () => {
    const rnd = lcg(5);
    for (let t = 0; t < 5000; t++) {
      const n = 4 + Math.floor(rnd() * 20);
      const loop: Loop = [];
      for (let i = 0; i < n; i++) {
        loop.push([rnd() * 24, rnd() * 24]);
      }
      expect(firstCrossing(loop), JSON.stringify(loop)).toEqual(
        firstByScan(loop),
      );
    }
  });

  it('does not see a crossing in collinear segments with separate extents, so the weight applies in full', () => {
    // Float noise in the orientation test once reported a crossing here, so
    // the offset "collapsed" and the renderer halved the weight.
    const a: Point = [8.969922147710342, 6.792932214707883];
    const b: Point = [9.239922147710343, 7.072932214707885];
    const c: Point = [9.509922147710343, 7.352932214707885];
    const d: Point = [9.779922147710343, 7.6329322147078855];
    expect(firstCrossing([a, b, [9, 12], c, d, [12, 2]])).toBeNull();
    const m = lazyModel();
    const out = renderIcon({
      icon: m.icons['bow-arrow'],
      variant: 'outline',
      weight: 0.5,
    });
    expect(out.delta).toBe(0.5);
    expect(
      out.warnings.some(w => /fell back/.test(w)),
      out.warnings.join('; '),
    ).toBe(false);
  });
});
