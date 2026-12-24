// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file redraw.ts
 * @input The exact paths of an outline drawing and its stroke graph
 * @output Exports `skeletonOf`, the centrelines of the graph, and `redraw`,
 *   which draws them again and finds the ink that is missing or extra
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
import {pointInLoop} from '../../../../../../../../packages/lab/src/topoicon/generate/geometry';
import {pointAt} from '../../../../../../../../packages/lab/src/topoicon/generate/modulate';
import {
  along,
  cross,
  distance,
  dot,
  flattenSegment,
  GRAPH_PARAMS,
  sub,
  unit,
  type EdgeSide,
  type OutlineLoop,
  type Sector,
  type StrokeGraph,
} from '../../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {RASTER, rasterize} from '../precompute';

export type NodeKind = 'end' | 'bend' | 'junction' | 'dot' | 'solid';

export interface SkeletonNode {
  at: Point;
  kind: NodeKind;
}

export interface Skeleton {
  /** The middle of each stroke, with its way into the nodes. */
  lines: Loop[];
  nodes: SkeletonNode[];
  /** Points of caps and corners, for those that are not round. */
  tips: Loop[];
  /** The contours of dots and solids: each outer contour and its holes. */
  solids: Loop[][];
}

/** An area where the drawing and the redraw differ. */
export interface Difference {
  /** `tip` is next to a node, `solid` is wider than a stroke. */
  kind: 'tip' | 'stroke' | 'solid';
  at: Point;
  /** In square units. */
  area: number;
}

export interface Redraw {
  skeleton: Skeleton;
  /** Shared ink over all ink, 0 to 1. */
  overlap: number;
  missing: Difference[];
  extra: Difference[];
  /** One byte per cell of a 192 grid. */
  cells: {drawn: Uint8Array; redrawn: Uint8Array};
}

const CELL = 24 / RASTER;
/** Samples between the two points that give the direction of a line's end. */
const DIRECTION_SPAN = 4;
/** A stroke narrower than this share of its width is the curve of a cap. */
const CAP = 0.95;
/** How far along a side a cap can reach, in stroke widths. */
const CAP_REACH = 1;
const SAMPLE_STEP = GRAPH_PARAMS.sampleStep.default;
/** Pull of a meeting point to the middle of its lines, against 1 per line. */
const MIDDLE_PULL = 0.02;
/** Share of a tip that must be ink of the drawing. */
const TIP_IN_INK = 0.93;
/** A smaller difference is an edge that is sampled a little differently. */
const LEAST_AREA = 0.12;

// ---------------------------------------------------------------- skeleton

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

const middleOf = (points: readonly Point[]): Point => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
];

const isInk = (cells: Uint8Array, [x, y]: Point): boolean => {
  const [column, row] = [Math.floor(x / CELL), Math.floor(y / CELL)];
  return (
    column >= 0 &&
    row >= 0 &&
    column < RASTER &&
    row < RASTER &&
    cells[row * RASTER + column] === 1
  );
};

/** Whether the straight way between two points stays in the ink. */
function isWayInInk(cells: Uint8Array, a: Point, b: Point): boolean {
  const steps = Math.ceil(distance(a, b) / CELL);
  for (let i = 1; i < steps; i++) {
    if (!isInk(cells, along(a, sub(b, a), i / steps))) {
      return false;
    }
  }
  return true;
}

interface Stop {
  point: Point;
  /** Out of the line, into the node. */
  direction: Point;
}

/** The point nearest to all lines when they go straight on. */
function meetingPoint(stops: readonly Stop[]): Point {
  const middle = middleOf(stops.map(({point}) => point));
  let [xx, xy, yy] = [MIDDLE_PULL, 0, MIDDLE_PULL];
  let [x, y] = [MIDDLE_PULL * middle[0], MIDDLE_PULL * middle[1]];
  for (const {point, direction} of stops) {
    const normal: Point = [-direction[1], direction[0]];
    const offset = dot(normal, point);
    xx += normal[0] * normal[0];
    xy += normal[0] * normal[1];
    yy += normal[1] * normal[1];
    x += normal[0] * offset;
    y += normal[1] * offset;
  }
  const size = xx * yy - xy * xy;
  return [(x * yy - xy * y) / size, (xx * y - xy * x) / size];
}

/** How far a line can go on before it leaves the ink. */
function roomAhead(cells: Uint8Array, {point, direction}: Stop): number {
  let room = 0;
  while (isInk(cells, along(point, direction, room + CELL / 2))) {
    room += CELL / 2;
  }
  return room;
}

/** The first and last samples that are not on the curve of a cap. */
function fullSamples(
  {samples}: EdgeSide,
  width: number,
  partnerLength: number,
): {first: number; last: number} {
  // Two sides of a stroke run in opposite directions, but not around a cap.
  const isCap = (i: number, before: number, after: number): boolean => {
    const step = samples[before].partner.at - samples[after].partner.at;
    const back = (step + 1.5 * partnerLength) % partnerLength;
    return samples[i].partner.width < width * CAP || back <= partnerLength / 2;
  };
  const end = samples.length - 1;
  const most = Math.min(end / 2 - 1, (CAP_REACH * width) / SAMPLE_STEP);
  let [first, last] = [0, end];
  for (let i = 0; i < most; i++) {
    if (isCap(i, i, i + 1)) {
      first = i + 1;
    }
    if (isCap(end - i, end - i - 1, end - i)) {
      last = end - i - 1;
    }
  }
  return {first, last};
}

/** The last point on the way to the meeting point where a round join fits. */
function withinInk(
  drawn: Uint8Array,
  middle: Point,
  meeting: Point,
  stops: readonly Stop[],
  width: number,
): Point {
  const length = distance(middle, meeting);
  const direction = unit(sub(meeting, middle));
  const turn = Math.atan2(direction[1], direction[0]);
  const edge = Array.from({length: 7}, (_, i): Point => {
    const angle = turn + ((i - 3) * Math.PI) / 6;
    const radius = width / 2 - CELL;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
  const fits = (at: Point): boolean =>
    edge.every(p => isInk(drawn, along(at, p, 1))) &&
    stops.every(({point}) => isWayInInk(drawn, point, at));
  // Curved lines meet farther on than their directions say.
  const most = stops.length === 2 && length > CELL ? length + width : length;
  for (let k = most; k > 0; k -= CELL / 2) {
    const at = along(middle, direction, k);
    if (fits(at)) {
      return at;
    }
  }
  return middle;
}

/** The corner that two outline runs make when they go straight on. */
function cornerTip(
  loop: OutlineLoop,
  {from, to}: Sector,
  meet: Point,
): Loop | null {
  const a = from.samples;
  const b = to.samples;
  const [p, q] = [a[a.length - 1], b[0]].map(s => pointOnLoop(loop, s.at));
  const [pIn, qIn] = [
    a[Math.max(0, a.length - 1 - DIRECTION_SPAN)],
    b[Math.min(b.length - 1, DIRECTION_SPAN)],
  ].map(s => pointOnLoop(loop, s.at));
  const [u, v] = [unit(sub(p, pIn)), unit(sub(q, qIn))];
  const size = cross(u, v);
  if (Math.abs(size) < 0.05) {
    return null;
  }
  const ahead = cross(sub(q, p), v) / size;
  const back = cross(sub(q, p), u) / size;
  return ahead > 0 && back > 0 ? [meet, p, along(p, u, ahead), q] : null;
}

export function skeletonOf(
  loops: readonly OutlineLoop[],
  graph: StrokeGraph,
  drawn: Uint8Array,
): Skeleton {
  const width = graph.width ?? 0;
  const middle = (side: EdgeSide, index: number): Point => {
    const {at, partner} = side.samples[index];
    return middleOf([
      pointOnLoop(loops[side.loop], at),
      pointOnLoop(loops[partner.loop], partner.at),
    ]);
  };
  const startsAtCap = new Set<EdgeSide>();
  const endsAtCap = new Set<EdgeSide>();
  for (const {degree, sectors} of graph.nodes) {
    if (degree === 1) {
      endsAtCap.add(sectors[0].from);
      startsAtCap.add(sectors[0].to);
    }
  }
  const full = (side: EdgeSide): {first: number; last: number} => {
    const {length} = loops[side.samples[0].partner.loop];
    const {first, last} = fullSamples(side, width, length);
    return {
      first: startsAtCap.has(side) ? first : 0,
      last: endsAtCap.has(side) ? last : side.samples.length - 1,
    };
  };
  const lines: Loop[] = [];
  const nodes: SkeletonNode[] = [];
  const tips: Loop[] = [];
  const addTip = (tip: Loop | null): void => {
    if (tip) {
      const cells = rasterize([{rule: 'nonzero', d: `M${tip.join('L')}Z`}]);
      let [count, inInk] = [0, 0];
      cells.forEach((v, i) => {
        count += v;
        inInk += v & drawn[i];
      });
      if (count && inInk / count >= TIP_IN_INK) {
        tips.push(tip);
      }
    }
  };

  const seen = new Set<EdgeSide>();
  for (const side of graph.sides) {
    if (side.mate && seen.has(side.mate)) {
      continue;
    }
    seen.add(side);
    const {first, last} = full(side);
    const points = side.samples
      .map((_, i) => middle(side, i))
      .slice(first, last + 1);
    lines.push(side.ring ? [...points, points[0]] : points);
  }

  for (const {degree, sectors} of graph.nodes) {
    const stops = sectors.map(({from}): Stop => {
      const {last} = full(from);
      const point = middle(from, last);
      const inner = middle(from, Math.max(0, last - DIRECTION_SPAN));
      return {point, direction: unit(sub(point, inner))};
    });
    if (degree === 1) {
      const [stop] = stops;
      const {point, direction} = stop;
      const room = roomAhead(drawn, stop);
      const end = along(point, direction, Math.max(0, room - width / 2));
      const across: Point = [
        (-direction[1] * width) / 2,
        (direction[0] * width) / 2,
      ];
      const edge = along(point, direction, room);
      lines.push([point, end]);
      nodes.push({at: end, kind: 'end'});
      addTip([
        along(point, across, 1),
        along(edge, across, 1),
        along(edge, across, -1),
        along(point, across, -1),
      ]);
      continue;
    }
    const meeting = meetingPoint(stops);
    const at = withinInk(
      drawn,
      middleOf(stops.map(({point}) => point)),
      meeting,
      stops,
      width,
    );
    stops.forEach(({point}) => lines.push([point, at]));
    nodes.push({at, kind: degree === 2 ? 'bend' : 'junction'});
    sectors.forEach(sector => {
      if (sector.from.loop === sector.to.loop) {
        addTip(cornerTip(loops[sector.from.loop], sector, at));
      }
    });
  }

  const polygons = loops.map(({segs}) => segs.flatMap(flattenSegment));
  const withSides = new Set(graph.sides.map(({loop}) => loop));
  const solids = graph.solids.map(index => {
    const outer = polygons[index];
    const xs = outer.map(p => p[0]);
    const ys = outer.map(p => p[1]);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    const size = Math.max(right - left, bottom - top);
    nodes.push({
      at: [(left + right) / 2, (top + bottom) / 2],
      kind: width && size < width * 1.3 ? 'dot' : 'solid',
    });
    return [
      outer,
      ...polygons.filter(
        (polygon, i) =>
          loops[i].hole && !withSides.has(i) && pointInLoop(polygon[0], outer),
      ),
    ];
  });
  return {lines, nodes, tips, solids};
}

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
    skeleton,
    overlap: either ? both / either : 0,
    missing: differences(drawn, redrawn, skeleton.nodes, width),
    extra: differences(redrawn, drawn, skeleton.nodes, width),
    cells: {drawn, redrawn},
  };
}
