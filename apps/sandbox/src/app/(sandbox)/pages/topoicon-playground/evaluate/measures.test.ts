// Copyright (c) Meta Platforms, Inc. and affiliates.

import {describe, expect, it} from 'vitest';
import {RASTER} from '../raster';
import {shapeIcon} from '../upload/shapeIcon';
import {addIcon, emptyLibrary, finishLibrary} from '../upload/uploadedLibrary';
import {measureIcon, type Truth} from './measures';
import {rate} from './rating';
import {truthOf} from './truth';

const NO_TRUTH: Truth = {strokeWidth: null, lines: null};

function evaluate(outline: string, truth = NO_TRUTH) {
  const library = emptyLibrary();
  const {icon} = shapeIcon({
    name: 'icon',
    drawings: {outline},
    strokeWidth: truth.strokeWidth,
  });
  if (!icon) {
    throw new Error('The test drawing was refused.');
  }
  addIcon(library, icon);
  const {measures, picture} = measureIcon(
    finishLibrary(library),
    'icon',
    truth,
  );
  return {evaluation: rate('icon', measures), picture};
}

const box = (left: number, top: number, right: number, bottom: number) =>
  `M${left} ${top}L${right} ${top}L${right} ${bottom}L${left} ${bottom}Z`;
const hole = (left: number, top: number, right: number, bottom: number) =>
  `M${left} ${top}L${left} ${bottom}L${right} ${bottom}L${right} ${top}Z`;

const FRAME = box(3, 3, 21, 21) + hole(5, 5, 19, 19);
const FRAME_TRUTH: Truth = {
  strokeWidth: 2,
  lines: [
    [
      [4, 4],
      [20, 4],
      [20, 20],
      [4, 20],
      [4, 4],
    ],
  ],
};

describe('measureIcon', () => {
  it('finds a plain frame good, with its true centreline', () => {
    const {evaluation} = evaluate(FRAME, FRAME_TRUTH);
    const {measures} = evaluation;
    expect(evaluation.reasons).toEqual([]);
    expect(evaluation).toMatchObject({structure: 'right', changes: 'safe'});
    expect(measures.overlap).toBeGreaterThan(0.98);
    expect(measures.widthFound).toBeCloseTo(2, 1);
    expect(measures.nodes.bend).toBe(4);
    // One cell of the grid is the finest that the redraw can tell.
    expect(measures.centreline?.largest).toBeLessThan(24 / RASTER);
    expect(measures.bytes).toBeGreaterThan(0);
  });

  it('calls a filled shape solid, not broken', () => {
    const {evaluation} = evaluate(box(4, 4, 20, 20));
    expect(evaluation.structure).toBe('solid');
    expect(evaluation.measures.nodes.solid).toBe(1);
  });

  it('reports a solid part that the strokes do not explain', () => {
    const tab = 'M3 3L21 3L21 21L3 21ZM5 5L5 19L19 19L19 13L11 13L11 5Z';
    const {evaluation, picture} = evaluate(tab, {
      strokeWidth: 2,
      lines: null,
    });
    expect(evaluation.structure).toBe('wrong');
    expect(evaluation.reasons.map(({kind}) => kind)).toContain('solid-missing');
    expect(picture?.missing[0].area).toBeGreaterThan(20);
  });

  it('blames the drawing for a gap with no room', () => {
    const {evaluation} = evaluate(box(3, 4, 21, 6) + box(3, 6.4, 21, 8.4), {
      strokeWidth: 2,
      lines: null,
    });
    const heavy = evaluation.measures.broken.find(
      ({change}) => change === 'heavy',
    );
    expect(heavy).toMatchObject({parts: -1, isDrawing: true});
    expect(evaluation).toMatchObject({structure: 'right', changes: 'breaks'});
  });
});

describe('rate', () => {
  const {measures} = evaluate(FRAME, FRAME_TRUTH).evaluation;
  const changed = {parts: 0, holes: 2, isSpeck: false, isDrawing: false};

  it('limits an icon for specks, small sizes and mixed settings only', () => {
    const changes = (change: 'heavy' | 'small at 16px' | 'heavy and sharp') =>
      rate('icon', {...measures, broken: [{...changed, change}]});
    expect(changes('heavy').changes).toBe('breaks');
    expect(changes('small at 16px')).toMatchObject({
      changes: 'limited',
      reasons: [{kind: 'small', text: 'gaps close at 16px'}],
    });
    expect(changes('heavy and sharp').changes).toBe('limited');
    expect(
      rate('icon', {
        ...measures,
        broken: [{...changed, change: 'heavy', isSpeck: true}],
      }),
    ).toMatchObject({
      structure: 'right',
      changes: 'limited',
      reasons: [{text: 'leaves 2 small specks when heavy'}],
    });
  });

  it('calls a stroke in the wrong place wrong at any overlap', () => {
    const area = {at: [12, 12] as [number, number], area: 2};
    const missing = [{...area, kind: 'stroke' as const}];
    const extra = [{...area, kind: 'stroke' as const}];
    expect(rate('icon', {...measures, missing}).structure).toBe('partly');
    expect(rate('icon', {...measures, extra}).structure).toBe('partly');
    expect(rate('icon', {...measures, missing, extra}).structure).toBe('wrong');
  });

  it('says when the strokes cannot be read', () => {
    const {structure, reasons} = rate('icon', {
      ...measures,
      overlap: null,
      unpaired: null,
    });
    expect(structure).toBe('wrong');
    expect(reasons[0].kind).toBe('graph-fails');
  });
});

describe('truthOf', () => {
  it('follows an ellipse and the matrix of a shape', () => {
    const {strokeWidth, lines} = truthOf({
      shapes: [
        {
          d: 'M2 12A10 5 0 0 1 22 12',
          matrix: [1, 0, 0, 1, 0, 1],
          fill: null,
          stroke: {width: 2, cap: 'round', join: 'round', miterLimit: 4},
        },
      ],
    } as unknown as Parameters<typeof truthOf>[0]);
    const points = lines?.[0] ?? [];
    expect(strokeWidth).toBe(2);
    expect(Math.min(...points.map(p => p[1]))).toBeCloseTo(8, 1);
    for (const [x, y] of points) {
      expect(((x - 12) / 10) ** 2 + ((y - 13) / 5) ** 2).toBeCloseTo(1, 5);
    }
  });
});
