// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file redraw.ts
 * @input The exact paths of an outline drawing and its stroke graph
 * @output Exports `redraw`, which draws the graph again and finds the ink that
 *   is missing or extra
 * @position TopoIcon playground, evaluation; runs in a worker and in Node
 *
 * The redraw uses only what the graph found: lines, one width, nodes and
 * solids. The drawing decides one thing, which the graph does not say: whether
 * a cap or a corner is round or pointed.
 */

import type {
  ExactPath,
  Loop,
  Point,
} from '../../../../../../../../packages/lab/src/topoicon/format/types';
import {
  along,
  distance,
  dot,
  sub,
  type OutlineLoop,
  type StrokeGraph,
} from '../../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {CELL, RASTER, rasterize} from '../raster';
import {
  isInk,
  middleOf,
  skeletonOf,
  type Skeleton,
  type SkeletonNode,
} from '../skeleton';

/** An area where the drawing and the redraw differ. */
export interface Difference {
  /** `tip` is next to a node, `solid` is wider than a stroke. */
  kind: 'tip' | 'stroke' | 'solid';
  at: Point;
  /** In square units. */
  area: number;
}

export interface Redraw {
  /** The stroke width that it is drawn with. */
  width: number;
  skeleton: Skeleton;
  /** Shared ink over all ink, 0 to 1. */
  overlap: number;
  missing: Difference[];
  extra: Difference[];
  /** One byte per cell of a 192 grid. */
  cells: {drawn: Uint8Array; redrawn: Uint8Array};
}

/** A smaller difference is an edge that is sampled a little differently. */
const LEAST_AREA = 0.12;

// ------------------------------------------------------------------ redraw

/** Marks the cells within `radius` of the lines. */
function addLines(
  cells: Uint8Array,
  lines: readonly Loop[],
  radius: number,
): void {
  const clamp = (v: number): number => Math.min(RASTER, Math.max(0, v));
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const ab = sub(b, a);
      const size = dot(ab, ab) || 1;
      const range = (axis: 0 | 1): [number, number] => [
        clamp(Math.floor((Math.min(a[axis], b[axis]) - radius) / CELL)),
        clamp(Math.ceil((Math.max(a[axis], b[axis]) + radius) / CELL)),
      ];
      const [[left, right], [top, bottom]] = [range(0), range(1)];
      for (let row = top; row < bottom; row++) {
        for (let column = left; column < right; column++) {
          const p: Point = [(column + 0.5) * CELL, (row + 0.5) * CELL];
          const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / size));
          if (distance(p, along(a, ab, t)) <= radius) {
            cells[row * RASTER + column] = 1;
          }
        }
      }
    }
  }
}

const NEAR = [-RASTER, 0, RASTER].flatMap(row => [row - 1, row, row + 1]);

/** The cells of `a` that are more than one cell away from `b`. */
export function clearlyOnlyIn(a: Uint8Array, b: Uint8Array): Uint8Array {
  return a.map((v, i) => (v && !NEAR.some(step => b[i + step]) ? 1 : 0));
}

/** The areas of `a` that `b` clearly does not have. */
function differences(
  a: Uint8Array,
  b: Uint8Array,
  nodes: readonly SkeletonNode[],
  width: number,
): Difference[] {
  const open = clearlyOnlyIn(a, b);
  const found: Difference[] = [];
  for (let start = 0; start < open.length; start++) {
    if (!open[start]) {
      continue;
    }
    const area = [start];
    open[start] = 0;
    for (let i = 0; i < area.length; i++) {
      for (const step of NEAR) {
        if (open[area[i] + step]) {
          open[area[i] + step] = 0;
          area.push(area[i] + step);
        }
      }
    }
    const size = area.length * CELL * CELL;
    if (size < LEAST_AREA) {
      continue;
    }
    const points = area.map((i): Point => [
      ((i % RASTER) + 0.5) * CELL,
      (Math.floor(i / RASTER) + 0.5) * CELL,
    ]);
    const isWide =
      size > 1.5 * width * width &&
      points.some(p =>
        Array.from({length: 8}, (_, i) => (i * Math.PI) / 4).every(angle =>
          isInk(a, along(p, [Math.cos(angle), Math.sin(angle)], 0.8 * width)),
        ),
      );
    const isAtNode = nodes.some(
      ({at, kind}) =>
        kind !== 'dot' &&
        kind !== 'solid' &&
        points.some(p => distance(p, at) < width * 1.5),
    );
    found.push({
      kind: isWide
        ? 'solid'
        : isAtNode && size < 2 * width * width
          ? 'tip'
          : 'stroke',
      at: middleOf(points),
      area: size,
    });
  }
  return found.sort((x, y) => y.area - x.area);
}

/** Draws the graph again and compares it with the drawing. */
export function redraw(
  paths: readonly ExactPath[],
  loops: readonly OutlineLoop[],
  graph: StrokeGraph,
): Redraw {
  const width = graph.width ?? 0;
  const drawn = rasterize(paths);
  const skeleton = skeletonOf(loops, graph, drawn);
  const redrawn = rasterize([
    ...skeleton.tips.map((tip): ExactPath => ({
      rule: 'nonzero',
      d: `M${tip.join('L')}Z`,
    })),
    ...skeleton.solids.map((solid): ExactPath => ({
      rule: 'evenodd',
      d: solid.map(loop => `M${loop.join('L')}Z`).join(''),
    })),
  ]);
  addLines(redrawn, skeleton.lines, width / 2);
  let [both, either] = [0, 0];
  drawn.forEach((v, i) => {
    both += v & redrawn[i];
    either += v | redrawn[i];
  });
  return {
    width,
    skeleton,
    overlap: either ? both / either : 0,
    missing: differences(drawn, redrawn, skeleton.nodes, width),
    extra: differences(redrawn, drawn, skeleton.nodes, width),
    cells: {drawn, redrawn},
  };
}
