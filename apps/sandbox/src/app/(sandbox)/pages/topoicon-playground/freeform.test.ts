// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file freeform.test.ts
 * @input The formula language, the ready-made morph and the icon models
 * @output Fails when a formula is read wrongly, when a morph breaks an icon,
 *   or when a morph does not do what its text says
 * @position TopoIcon playground; runs in the repository's node Vitest project
 */

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import type {Loop} from '../../../../../../../packages/lab/src/topoicon/format/types';
import {signedArea} from '../../../../../../../packages/lab/src/topoicon/generate/geometry';
import {parse as parsePath} from '../../../../../../../packages/lab/src/topoicon/generate/modulate';
import {countParts} from '../../../../../../../packages/lab/src/topoicon/generate/topology';
import {
  AS_DRAWN,
  buildIcon,
  hasField,
  openLibrary,
  type BuiltIcon,
  type Freeform,
  type Settings,
} from './engine';
import {boundsOf} from './colorAreas';
import {compile} from './formula';
import {formulaError} from './freeform';
import {LIBRARY_IDS, MODEL_FILES, STROKE_WIDTH} from './libraryInfo';
import {AS_IS, HAND_DRAWN} from './morphs';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file: string) => fs.readFileSync(path.join(here, file));

const libraries = LIBRARY_IDS.map(id => ({
  id,
  library: openLibrary(
    new Uint8Array(read(MODEL_FILES[id])),
    STROKE_WIDTH[id],
    JSON.parse(read(`data/${id}.shapes.json`).toString()),
  ),
}));
const [{library: lucide}] = libraries;

/** Formulas that use the parts of the language that Hand drawn does not. */
const SLANT = {...AS_IS, moveX: '(12 - y) * 0.4 * amount'};
const DRAW_ON = {...AS_IS, width: 'order < amount ? 1 : 0'};
const STENCIL = {
  ...AS_IS,
  width: 'branch < half + min(3 * amount, len / 4) ? 0 : 1',
};
const TAPER = {...AS_IS, width: 'mix(1, clamp(end / 7, 0.2, 1), amount)'};
const INLINE = {...AS_IS, width: '1 + 0.4 * amount', inner: '0.5 * amount'};

const ALL = [HAND_DRAWN.formulas, SLANT, DRAW_ON, STENCIL, TAPER, INLINE];

const build = (
  name: string,
  freeform: Freeform | null,
  change: Partial<Settings> = {},
  library = lucide,
): BuiltIcon => buildIcon(library, name, {...AS_DRAWN, ...change, freeform});

const count = ({ink, rule}: BuiltIcon) => countParts([{rule, d: ink}]);

const pointsOf = (contour: string): Loop =>
  parsePath(contour).flatMap(s => (s.kind === 'Z' ? [] : [s.end]));

/** The ink of a morphed icon: outer contours count up and holes down. */
const inkOf = ({ink}: BuiltIcon): number =>
  (ink.match(/M[^M]*/g) ?? []).reduce(
    (sum, contour) => sum + signedArea(pointsOf(contour)),
    0,
  );

describe('formula', () => {
  const run = (text: string, x = 0) => compile(text, ['x'])({x});

  it.each([
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['10 - 4 - 3', 3],
    ['12 / 4 / 3', 1],
    ['-2 * -3', 6],
    ['2 - -3', 5],
    ['1 + 1 < 3', 1],
    ['0 && 1 || 1', 1],
    ['1 || 0 && 0', 1],
    ['0 ? 1 : 0 ? 2 : 3', 3],
    ['.5 + 0.25', 0.75],
    ['mix(10, 20, 0.5)', 15],
    ['clamp(7, 0, 2)', 2],
    ['mod(-1, 4)', 3],
    ['sin(90)', 1],
    ['smooth(0, 2, 1)', 0.5],
  ])('%s is %d', (text, value) => {
    expect(run(text)).toBeCloseTo(value, 9);
  });

  it('works out again only what depends on a name that changes', () => {
    for (const text of ['a * sin(x * 30) + a', 'x > 0 ? a : -x', 'x + 1']) {
      const formula = compile(text, ['a', 'x'], ['a']);
      const plain = compile(text, ['a', 'x']);
      for (const scope of [
        {a: 1, x: 1},
        {a: 1, x: -2},
      ]) {
        for (scope.a = 1; scope.a < 4; scope.a++) {
          expect(formula(scope), text).toBe(plain({...scope}));
        }
      }
    }
  });

  it('reads the names it is given', () => {
    expect(run('x * 2 + 1', 4)).toBe(9);
  });

  it.each([
    ['', 'ends too early'],
    ['1 +', 'ends too early'],
    ['(1', 'Expected “)” at the end'],
    ['1 2', 'Unexpected “2”'],
    ['1 ? 2', 'Expected “:” at the end'],
    ['max(1)', 'max takes 2 values'],
    ['abs(1, 2)', 'abs takes 1 value'],
    ['mix', 'Expected “(” at the end'],
    ['y', 'Unknown name “y”'],
    ['constructor', 'Unknown name “constructor”'],
    ['x.constructor', 'Unexpected “.”'],
    ['x constructor 1', 'Unexpected “constructor”'],
    ['__proto__', 'Unexpected “_”'],
    ['x = 1', 'Unexpected “=”'],
    ['('.repeat(5000), 'Use at most 300 characters'],
  ])('refuses %s', (text, message) => {
    expect(() => run(text)).toThrow(message);
  });
});

describe('freeform morphs', () => {
  it('have formulas without errors', () => {
    for (const formulas of ALL) {
      for (const text of Object.values(formulas)) {
        expect(formulaError(text), text).toBeNull();
      }
    }
  });

  it.each(libraries)('build every icon of $id', ({library}) => {
    const styles: ReadonlyArray<Partial<Settings>> = [
      {},
      {style: 'filled'},
      {style: 'duotone', sharpness: 1, squareEnds: 1, weight: 700},
    ];
    for (const name of library.names) {
      for (const formulas of ALL) {
        for (const change of styles) {
          const icon = build(name, {formulas, amount: 0.6}, change, library);
          expect(icon.ink, name).toMatch(/^M/);
          expect(icon.ink + icon.accent + icon.wash, name).not.toMatch(
            /NaN|undefined|Infinity/,
          );
        }
      }
    }
  });

  it('build pixel icons', () => {
    for (const formulas of ALL) {
      const freeform = {formulas, amount: 0.6};
      expect(build('calendar', freeform, {isPixel: true}).ink).toMatch(/^M/);
    }
  });

  it('give exactly the plain icon when the formulas change nothing', () => {
    const same: Freeform = {formulas: AS_IS, amount: 1};
    const styles = ['outline', 'filled', 'duotone'] as const;
    for (const {library} of libraries) {
      library.names.forEach((name, i) => {
        const change = {style: styles[i % styles.length], sharpness: 0.5};
        expect(build(name, same, change, library), name).toEqual(
          build(name, null, change, library),
        );
      });
    }
  });

  it('change nothing where a formula is wrong or gives no number', () => {
    for (const width of ['(', '1 / 0 - 1 / 0 + sqrt(', 'mod(1, 0)']) {
      const formulas = {...AS_IS, width};
      expect(build('house', {formulas, amount: 1}), width).toEqual(
        build('house', null),
      );
    }
  });

  it('leave an icon without a clean stroke graph as drawn', () => {
    const unclear = libraries.flatMap(({library}) =>
      library.names
        .filter(name => !hasField(library, name))
        .map(name => ({name, library})),
    );
    expect(unclear.map(({name}) => name)).toEqual([
      'square-3-stack-3d',
      'gear',
    ]);
    for (const {name, library} of unclear) {
      expect(build(name, HAND_DRAWN, {}, library)).toEqual(
        build(name, null, {}, library),
      );
    }
  });

  it.each(libraries)(
    'Hand drawn keeps every part and hole of $id, inside the frame',
    ({library}) => {
      for (const name of library.names) {
        for (const weight of [300, 500, 700]) {
          const icon = build(name, HAND_DRAWN, {weight}, library);
          expect(count(icon), `${name} ${weight}`).toEqual(
            count(build(name, null, {weight}, library)),
          );
          const [left, top, right, bottom] = boundsOf(pointsOf(icon.ink));
          expect(Math.min(left, top), name).toBeGreaterThan(-0.1);
          expect(Math.max(right, bottom), name).toBeLessThan(24.1);
        }
      }
    },
  );

  it('gives most icons a seed of their own, the same every time', () => {
    const seedOf = (name: string): number => {
      // The first point moves by the seed.
      const formulas = {...AS_IS, moveX: 'seed'};
      const [[x]] = pointsOf(build(name, {formulas, amount: 1}).ink);
      const [[plain]] = pointsOf(build(name, null).ink);
      return Math.round(x - plain);
    };
    const seeds = lucide.names.map(seedOf);
    expect(new Set(seeds).size).toBeGreaterThan(seeds.length * 0.9);
    expect(lucide.names.map(seedOf)).toEqual(seeds);
  });

  it('lets a slant keep every part and hole', () => {
    const slant = {formulas: SLANT, amount: 0.6};
    for (const {library} of libraries) {
      for (const name of library.names) {
        expect(count(build(name, slant, {}, library)), name).toEqual(
          count(build(name, null, {}, library)),
        );
      }
    }
  });

  it('knows the pen order: all of the icon at the end, none at the start', () => {
    for (const {library} of libraries) {
      for (const name of library.names.filter(n => hasField(library, n))) {
        const at = (amount: number) =>
          build(name, {formulas: DRAW_ON, amount}, {}, library);
        expect(at(1), name).toEqual(build(name, null, {}, library));
        if (name !== 'academic-cap') {
          // Its contour jumps from the tassel to the side of the cap, so a patch stays.
          expect(Math.abs(inkOf(at(0))), name).toBeLessThan(0.1);
        }
      }
    }
  });

  it('knows where lines branch off', () => {
    const stencil = {formulas: STENCIL, amount: 0.4};
    // The flap of the letter comes loose. A heart and a chain have no junction.
    expect(count(build('mail', null)).parts).toBe(1);
    expect(count(build('mail', stencil)).parts).toBe(2);
    for (const name of ['heart', 'link']) {
      expect(build(name, stencil), name).toEqual(build(name, null));
    }
  });

  it('knows the open ends of lines', () => {
    const taper = {formulas: TAPER, amount: 1};
    expect(build('heart', taper)).toEqual(build('heart', null));
    expect(build('link', taper)).not.toEqual(build('link', null));
  });

  it('cuts a clear line out of the stroke, and pixel icons skip it', () => {
    const inline = {formulas: INLINE, amount: 0.7};
    const {holes} = count(build('heart', null));
    expect(count(build('heart', inline))).toEqual({parts: 2, holes: holes + 1});
    const plain = {formulas: {...INLINE, inner: '0'}, amount: 0.7};
    expect(build('heart', inline, {isPixel: true})).toEqual(
      build('heart', plain, {isPixel: true}),
    );
  });

  it('bows a line to its side and leaves its ends', () => {
    const formulas = {
      ...AS_IS,
      moveX: 'sideX * sin(180 * t) * 2',
      moveY: 'sideY * sin(180 * t) * 2',
    };
    const box = (freeform: Freeform | null) =>
      boundsOf(pointsOf(build('minus', freeform).ink));
    const [left, top, right, bottom] = box(null);
    const bowed = box({formulas, amount: 1});
    expect(bowed[0]).toBeCloseTo(left, 0);
    expect(bowed[2]).toBeCloseTo(right, 0);
    expect(bowed[3] - bowed[1]).toBeCloseTo(bottom - top + 2, 0);
  });
});
