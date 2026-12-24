// Copyright (c) Meta Platforms, Inc. and affiliates.

import {describe, expect, it} from 'vitest';
import {RASTER} from '../precompute';
import {shapeIcon} from '../upload/shapeIcon';
import {addIcon, emptyLibrary, finishLibrary} from '../upload/uploadedLibrary';
import {evaluateIcon, reasonsFor, statusOf, type Truth} from './measures';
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
  return evaluateIcon(finishLibrary(library), 'icon', truth);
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

describe('evaluateIcon', () => {
  it('finds a plain frame good, with its true centreline', () => {
    const {evaluation} = evaluate(FRAME, FRAME_TRUTH);
    const {measures} = evaluation;
    expect(evaluation.reasons).toEqual([]);
    expect(evaluation.status).toBe('good');
    expect(measures.overlap).toBeGreaterThan(0.98);
    expect(measures.widthFound).toBeCloseTo(2, 1);
    expect(measures.nodes.bend).toBe(4);
    // One cell of the grid is the finest that the redraw can tell.
    expect(measures.centreline?.largest).toBeLessThan(24 / RASTER);
    expect(measures.bytes).toBeGreaterThan(0);
  });

  it('calls a filled shape solid, not broken', () => {
    const {evaluation} = evaluate(box(4, 4, 20, 20));
    expect(evaluation.status).toBe('solid');
    expect(evaluation.measures.nodes.solid).toBe(1);
  });

  it('reports a solid part that the strokes do not explain', () => {
    const tab = 'M3 3L21 3L21 21L3 21ZM5 5L5 19L19 19L19 13L11 13L11 5Z';
    const {evaluation, picture} = evaluate(tab, {
      strokeWidth: 2,
      lines: null,
    });
    expect(evaluation.status).toBe('broken');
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
    expect(heavy).toMatchObject({parts: -1, layer: 'drawing'});
    expect(evaluation.status).toBe('broken');
  });
});

describe('reasonsFor', () => {
  const {measures} = evaluate(FRAME, FRAME_TRUTH).evaluation;

  it('takes a small speck as something to check', () => {
    const reasons = reasonsFor({
      ...measures,
      broken: [
        {
          change: 'heavy',
          parts: 0,
          holes: 2,
          isSpeck: true,
          layer: 'topoicon',
        },
      ],
    });
    expect(reasons[0].text).toBe('leaves 2 small specks when heavy');
    expect(statusOf(reasons, measures)).toBe('check');
  });

  it('says when the strokes cannot be read', () => {
    const reasons = reasonsFor({...measures, overlap: null, unpaired: null});
    expect(reasons[0].kind).toBe('graph-fails');
    expect(statusOf(reasons, measures)).toBe('broken');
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
