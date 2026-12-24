// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file raster.ts
 * @input Exact paths in the 24 unit frame
 * @output Exports `rasterize`: the ink of a drawing on a grid of cells
 * @position TopoIcon playground; read where two drawings are compared
 */

import type {ExactPath} from '../../../../../../../packages/lab/src/topoicon/format/types';
import {parse} from '../../../../../../../packages/lab/src/topoicon/generate/modulate';
import {flattenSegment} from '../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';

/** Cells across the frame. */
export const RASTER = 192;
/** The size of a cell, in units. */
export const CELL = 24 / RASTER;

/** The ink of a drawing, sampled at the middle of each cell. */
export function rasterize(paths: readonly ExactPath[]): Uint8Array {
  const cells = new Uint8Array(RASTER * RASTER);
  for (const path of paths) {
    addInk(cells, path);
  }
  return cells;
}

function addInk(cells: Uint8Array, {d, rule}: ExactPath): void {
  const edges = parse(d).flatMap(segment => {
    if (segment.kind === 'M') {
      return [];
    }
    const points =
      segment.kind === 'Z' ? [segment.end] : flattenSegment(segment);
    return points.map((end, i) => [i ? points[i - 1] : segment.p0, end]);
  });
  const rows: Array<Array<{x: number; way: number}>> = Array.from(
    {length: RASTER},
    () => [],
  );
  for (const [a, b] of edges) {
    const [top, bottom] = a[1] < b[1] ? [a[1], b[1]] : [b[1], a[1]];
    // One row more on each side: the test below decides.
    const first = Math.max(0, Math.floor(top / CELL - 0.5) - 1);
    const last = Math.min(RASTER - 1, Math.ceil(bottom / CELL - 0.5) + 1);
    for (let row = first; row <= last; row++) {
      const y = (row + 0.5) * CELL;
      if (a[1] > y !== b[1] > y) {
        rows[row].push({
          x: a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]),
          way: b[1] > a[1] ? 1 : -1,
        });
      }
    }
  }
  for (const [row, crossings] of rows.entries()) {
    crossings.sort((a, b) => a.x - b.x);
    let winding = 0;
    for (let i = 0; i + 1 < crossings.length; i++) {
      winding += rule === 'evenodd' ? 1 : crossings[i].way;
      if (rule === 'evenodd' ? winding % 2 === 0 : winding === 0) {
        continue;
      }
      const from = Math.max(0, Math.ceil(crossings[i].x / CELL - 0.5));
      const to = Math.min(RASTER, crossings[i + 1].x / CELL - 0.5);
      for (let column = from; column < to; column++) {
        cells[row * RASTER + column] = 1;
      }
    }
  }
}
