// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file freeform.test.ts
 * @input The formula language, the ready-made morphs and the icon models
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
import {AS_IS, MORPHS} from './morphs';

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

const preset = (name: string, amount = MORPHS[name].amount): Freeform => ({
  formulas: MORPHS[name].formulas,
  amount,
});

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
    for (const {formulas} of Object.values(MORPHS)) {
      expect(Object.values(formulas).map(formulaError)).toEqual([
        null,
        null,
        null,
        null,
      ]);
    }
  });

  it.each(libraries)('build every icon of $id', ({library}) => {
    const styles: ReadonlyArray<Partial<Settings>> = [
      {},
      {style: 'filled'},
      {style: 'duotone', sharpness: 1, squareEnds: 1, weight: 700},
    ];
    for (const name of library.names) {
      for (const label of Object.keys(MORPHS)) {
        for (const change of styles) {
          const icon = build(name, preset(label), change, library);
          expect(icon.ink, `${name} ${label}`).toMatch(/^M/);
          expect(
            icon.ink + icon.accent + icon.wash,
            `${name} ${label}`,
          ).not.toMatch(/NaN|undefined|Infinity/);
        }
      }
    }
  });

  it('build pixel icons', () => {
    for (const label of Object.keys(MORPHS)) {
      const {ink} = build('calendar', preset(label), {isPixel: true});
      expect(ink, label).toMatch(/^M/);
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
      expect(build(name, preset('Slant'), {}, library)).toEqual(
        build(name, null, {}, library),
      );
    }
  });

  it('Slant keeps every part and hole', () => {
    for (const {library} of libraries) {
      for (const name of library.names) {
        expect(count(build(name, preset('Slant'), {}, library)), name).toEqual(
          count(build(name, null, {}, library)),
        );
      }
    }
  });

  it('Condensed makes icons narrower and leaves their height', () => {
    const size = (icon: BuiltIcon) => {
      const [left, top, right, bottom] = boundsOf(pointsOf(icon.ink));
      return [right - left, bottom - top];
    };
    for (const name of ['house', 'heart', 'calendar', 'mail']) {
      const [width, height] = size(build(name, null));
      const [narrow, same] = size(build(name, preset('Condensed')));
      expect(narrow, name).toBeLessThan(width * 0.8);
      expect(same, name).toBeCloseTo(height, 0);
    }
  });

  it('Draw on shows the whole icon at the end and none of it at the start', () => {
    for (const {library} of libraries) {
      for (const name of library.names.filter(n => hasField(library, n))) {
        expect(build(name, preset('Draw on', 1), {}, library), name).toEqual(
          build(name, null, {}, library),
        );
        const start = build(name, preset('Draw on', 0), {}, library);
        if (name !== 'academic-cap') {
          // Its contour jumps from the tassel to the side of the cap, so a patch stays.
          expect(Math.abs(inkOf(start)), name).toBeLessThan(0.1);
        }
      }
    }
  });

  it('Stencil opens gaps at junctions only', () => {
    // The flap of the letter comes loose. A heart and a chain have no junction.
    expect(count(build('mail', null)).parts).toBe(1);
    expect(count(build('mail', preset('Stencil'))).parts).toBe(2);
    for (const name of ['heart', 'link']) {
      expect(build(name, preset('Stencil')), name).toEqual(build(name, null));
    }
  });

  it('Taper and Flare leave icons without open line ends alone', () => {
    for (const label of ['Taper', 'Flare']) {
      expect(build('heart', preset(label)), label).toEqual(
        build('heart', null),
      );
      expect(build('link', preset(label)), label).not.toEqual(
        build('link', null),
      );
    }
  });

  it('Inline cuts a clear line out of the stroke, and pixel icons skip it', () => {
    const {holes} = count(build('heart', null));
    const inline = build('heart', preset('Inline'));
    expect(count(inline)).toEqual({parts: 2, holes: holes + 1});
    const {width} = MORPHS.Inline.formulas;
    const plain: Freeform = {...preset('Inline'), formulas: {...AS_IS, width}};
    expect(build('heart', preset('Inline'), {isPixel: true})).toEqual(
      build('heart', plain, {isPixel: true}),
    );
  });
});
