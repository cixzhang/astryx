// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file skeleton.ts
 * @input The exact paths of an outline drawing and Lab's graph parameters
 * @output Exports `skeletonOf`: the centrelines and the nodes of the drawing
 * @position TopoIcon playground; read by the centreline overlay in engine.ts
 *   and by freeform.ts
 */

import type {
  ExactPath,
  Loop,
  Point,
} from '../../../../../../../packages/lab/src/topoicon/format/types';
import {pointAt} from '../../../../../../../packages/lab/src/topoicon/generate/modulate';
import {
  cross,
  distance,
  eulerHolds,
  flattenSegment,
  outlineLoops,
  strokeGraph,
  sub,
  unit,
  type EdgeSide,
  type GraphParams,
  type OutlineLoop,
} from '../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {boundsOf} from './colorAreas';

export interface SkeletonLine {
  /** The middle of the stroke. It stops short of the nodes. */
  points: Loop;
  /** The nodes at both ends. A closed line has none. */
  ends: readonly [number, number] | null;
}

export interface SkeletonNode {
  /** The middle of the places where the lines stop. */
  at: Point;
  /** The point where the lines meet when they go straight on. */
  meet: Point;
  /** The strokes that meet: 0 is a dot, 1 a line end, 2 a bend. */
  degree: number;
}

export interface Skeleton {
  lines: SkeletonLine[];
  nodes: SkeletonNode[];
  /** Whether every stroke has two sides and the counts of the graph add up. */
  isClean: boolean;
}

/** Take every third sample of a side. */
const SAMPLE_STRIDE = 3;
/** Samples between the two points that give the direction of a line's end. */
const DIRECTION_SPAN = 4;
/** A meeting point farther than this from the middle is not used. */
const MAX_MEET_SHIFT = 1.5;
/** Pull of the meeting point to the middle, against 1 per line. */
const MIDDLE_PULL = 0.05;

const round2 = (v: number): number => Math.round(v * 100) / 100;

function pointOnLoop(loop: OutlineLoop, at: number): Point {
  const wrapped = ((at % loop.length) + loop.length) % loop.length;
  let index = loop.starts.length - 1;
  while (index > 0 && loop.starts[index] > wrapped) {
    index--;
  }
  const start = loop.starts[index];
  const end = loop.starts[index + 1] ?? loop.length;
  return pointAt(loop.segs[index], (wrapped - start) / (end - start || 1));
}

function meanOf(points: readonly Point[]): Point {
  const sum = points.reduce(([x, y], p) => [x + p[0], y + p[1]], [0, 0]);
  return [round2(sum[0] / points.length), round2(sum[1] / points.length)];
}

/** The point closest to all lines, each given as a point and a direction. */
function meetingPoint(
  middle: Point,
  lines: ReadonlyArray<{point: Point; direction: Point}>,
): Point {
  // Least squares on the distances to the lines, solved with Cramer's rule.
  let xx = MIDDLE_PULL;
  let xy = 0;
  let yy = MIDDLE_PULL;
  let x = MIDDLE_PULL * middle[0];
  let y = MIDDLE_PULL * middle[1];
  for (const {point, direction} of lines) {
    const normal: Point = [-direction[1], direction[0]];
    const offset = cross(direction, point);
    xx += normal[0] * normal[0];
    xy += normal[0] * normal[1];
    yy += normal[1] * normal[1];
    x += normal[0] * offset;
    y += normal[1] * offset;
  }
  const size = xx * yy - xy * xy;
  const meet: Point = [
    round2((x * yy - xy * y) / size),
    round2((xx * y - xy * x) / size),
  ];
  return distance(meet, middle) > MAX_MEET_SHIFT ? middle : meet;
}

export function skeletonOf(
  paths: readonly ExactPath[],
  params: GraphParams,
): Skeleton {
  const loops = outlineLoops(paths);
  const graph = strokeGraph(loops, params);
  const middle = (side: EdgeSide, index: number): Point => {
    const {at, partner} = side.samples[index];
    return meanOf([
      pointOnLoop(loops[side.loop], at),
      pointOnLoop(loops[partner.loop], partner.at),
    ]);
  };

  const startNode = new Map<EdgeSide, number>();
  const endNode = new Map<EdgeSide, number>();
  const nodes = graph.nodes.map(({degree, sectors}, index): SkeletonNode => {
    const stops = sectors.flatMap(({from, to}) => {
      endNode.set(from, index);
      startNode.set(to, index);
      const last = from.samples.length - 1;
      return [
        {
          point: middle(from, last),
          inner: middle(from, Math.max(0, last - DIRECTION_SPAN)),
        },
        {
          point: middle(to, 0),
          inner: middle(to, Math.min(to.samples.length - 1, DIRECTION_SPAN)),
        },
      ];
    });
    const at = meanOf(stops.map(({point}) => point));
    const lines = stops.map(({point, inner}) => ({
      point,
      direction: unit(sub(point, inner)),
    }));
    return {at, meet: degree > 1 ? meetingPoint(at, lines) : at, degree};
  });

  const seen = new Set<EdgeSide>();
  const lines = graph.sides.flatMap((side): SkeletonLine[] => {
    if (side.mate && seen.has(side.mate)) {
      return [];
    }
    seen.add(side);
    const last = side.samples.length - 1;
    const points = side.samples.flatMap((_, i) =>
      i % SAMPLE_STRIDE === 0 || i === last ? [middle(side, i)] : [],
    );
    const start = startNode.get(side);
    const end = endNode.get(side);
    const isOpen = !side.ring && start !== undefined && end !== undefined;
    return [{points, ends: isOpen ? [start, end] : null}];
  });

  const dots = graph.solids.map((index): SkeletonNode => {
    const {segs} = loops[index];
    const [left, top, right, bottom] = boundsOf(segs.flatMap(flattenSegment));
    const at = meanOf([
      [left, top],
      [right, bottom],
    ]);
    return {at, meet: at, degree: 0};
  });
  return {lines, nodes: [...nodes, ...dots], isClean: eulerHolds(graph)};
}
