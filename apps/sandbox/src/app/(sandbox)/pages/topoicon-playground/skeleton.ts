// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file skeleton.ts
 * @input The exact paths of an outline drawing
 * @output Exports `graphOf`, Lab's stroke graph of a drawing, `skeletonOf`, its
 *   lines and nodes, and `centrelines`, the same for the large icon
 * @position TopoIcon playground; read by IconDrawing.tsx and by evaluate/
 */

import type {
  ExactPath,
  Loop,
  Model,
  Point,
} from '../../../../../../../packages/lab/src/topoicon/format/types';
import {pointInLoop} from '../../../../../../../packages/lab/src/topoicon/generate/geometry';
import {pointAt} from '../../../../../../../packages/lab/src/topoicon/generate/modulate';
import {
  along,
  cross,
  distance,
  dot,
  flattenSegment,
  GRAPH_PARAMS,
  outlineLoops,
  resolveGraphParams,
  strokeGraph,
  sub,
  unit,
  type EdgeSide,
  type GraphParams,
  type OutlineLoop,
  type Sector,
  type StrokeGraph,
} from '../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {drawingPaths, type IconLibrary} from './engine';
import {CELL, RASTER, rasterize} from './raster';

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
  /** The longest way from the end of a line to the node that it goes to. */
  reach: number;
  /** Outline runs that look like the side of a stroke but have no other side. */
  unpaired: Loop[];
}

/** Samples between the two points that give the direction of a line's end. */
const DIRECTION_SPAN = 4;
/** A stroke narrower than this share of its width is the curve of a cap. */
const CAP = 0.95;
/** How far along a side a cap can reach, in stroke widths. */
const CAP_REACH = 1;
const SAMPLE_STEP = GRAPH_PARAMS.sampleStep.default;
const JOIN_STEPS = 8;
/** Pull of a meeting point to the middle of its lines, against 1 per line. */
const MIDDLE_PULL = 0.02;
/** Share of a tip that must be ink of the drawing. */
const TIP_IN_INK = 0.93;

// ------------------------------------------------------------------- graph

/**
 * The stroke graph of a drawing, and the stroke width that Lab finds without
 * help. The graph is null when Lab cannot make one.
 */
export function graphOf(
  loops: readonly OutlineLoop[],
  given: number | null,
): {graph: StrokeGraph | null; found: number | null} {
  const attempt = (params: GraphParams): StrokeGraph | null => {
    try {
      return strokeGraph(loops, params);
    } catch {
      return null;
    }
  };
  const free = attempt(resolveGraphParams());
  const found =
    free?.width ??
    attempt(resolveGraphParams({maxStrokeWidth: 4, minStrokeShare: 0.4}))
      ?.width ??
    null;
  const width = given ?? found;
  if (width === null) {
    return {graph: free, found};
  }
  const params = resolveGraphParams({
    strokeWidth: width,
    widthTolerance: Math.min(0.45, width * 0.3),
  });
  return {graph: attempt(params), found};
}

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

export const middleOf = (points: readonly Point[]): Point => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
];

export const isInk = (cells: Uint8Array, [x, y]: Point): boolean => {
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

/** The way from a line into a node. It leaves in the direction of the line. */
function joinOf(drawn: Uint8Array, {point, direction}: Stop, at: Point): Loop {
  const way = sub(at, point);
  const bend = along(point, direction, Math.max(0, dot(way, direction)));
  const curve = Array.from({length: JOIN_STEPS + 1}, (_, i): Point => {
    const t = i / JOIN_STEPS;
    const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
    return [
      a * point[0] + b * bend[0] + c * at[0],
      a * point[1] + b * bend[1] + c * at[1],
    ];
  });
  return curve.every(p => isInk(drawn, p)) ? curve : [point, at];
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
      first: startsAtCap.has(side) ? withRoom(side, first, 1) : 0,
      last: endsAtCap.has(side)
        ? withRoom(side, last, -1)
        : side.samples.length - 1,
    };
  };
  /** Moves an end back until a round cap fits before the end of the ink. */
  const withRoom = (side: EdgeSide, from: number, step: 1 | -1): number => {
    const half = side.samples.length / 2;
    let i = from;
    for (let left = Math.min(half, width / SAMPLE_STEP) - 1; left > 0; left--) {
      const point = middle(side, i);
      const inner = side.samples[i + step * DIRECTION_SPAN]
        ? middle(side, i + step * DIRECTION_SPAN)
        : middle(side, i + step);
      const direction = unit(sub(point, inner));
      if (roomAhead(drawn, {point, direction}) >= width / 2 - CELL) {
        break;
      }
      i += step;
    }
    return i;
  };
  const lines: Loop[] = [];
  let reach = 0;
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
    stops.forEach(stop => {
      reach = Math.max(reach, distance(stop.point, at));
      lines.push(joinOf(drawn, stop, at));
    });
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
  const unpaired = graph.sides
    .filter(side => side.mate?.mate !== side || side.mate === side)
    .map(side => side.samples.map(({at}) => pointOnLoop(loops[side.loop], at)));
  return {lines, nodes, tips, solids, reach, unpaired};
}

// ------------------------------------------------------------- centrelines

export interface Centrelines {
  d: string;
  nodes: SkeletonNode[];
}

const drawnLines = new WeakMap<Model, Map<string, Centrelines>>();

/** The stroke width that a library gives an icon, where it knows it. */
export const givenWidth = (
  {strokeWidth, strokeWidths}: IconLibrary,
  name: string,
): number | null => (strokeWidths ? (strokeWidths[name] ?? null) : strokeWidth);

/** The middle lines of one outline, computed once. */
export function centrelines(library: IconLibrary, name: string): Centrelines {
  const known = drawnLines.get(library.model) ?? new Map<string, Centrelines>();
  drawnLines.set(library.model, known);
  let found = known.get(name);
  if (!found) {
    const paths: readonly ExactPath[] = drawingPaths(library, name, 'outline');
    const loops = outlineLoops(paths);
    const {graph} = graphOf(loops, givenWidth(library, name));
    const skeleton = graph && skeletonOf(loops, graph, rasterize(paths));
    found = {d: linesPath(skeleton?.lines ?? []), nodes: skeleton?.nodes ?? []};
    known.set(name, found);
  }
  return found;
}

/** Path data of open lines. */
export const linesPath = (lines: readonly Loop[]): string =>
  lines
    .map(
      line => `M${line.map(p => p.map(v => v.toFixed(2)).join(' ')).join('L')}`,
    )
    .join('');

/** Path data of closed loops. */
export const loopsPath = (loops: readonly Loop[]): string =>
  loops.map(loop => `${linesPath([loop])}Z`).join('');
