// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file freeform.ts
 * @input The skeleton of an icon, a contour of its outline and four formulas
 * @output Exports `prepareField`, `traceContour`, `morphContour`,
 *   `formulaError`, `NO_CHANGE`, `VARIABLES`, the limits and their types
 * @position TopoIcon playground; the last step before colour is drawn
 *
 * Every point of a contour belongs to the nearest point of the centrelines.
 * The formulas give the stroke width at that place, the width of a clear line
 * inside the stroke, and how far the place moves. Finding the nearest place is
 * slow and does not depend on the formulas, so a trace is made once and used
 * again for each amount.
 *
 * A morphed contour can fold over itself in a tight corner. The paths are made
 * for the non-zero rule, which fills such a fold: outer contours run one way,
 * and holes and clear lines the other way.
 */

import type {
  Loop,
  Point,
} from '../../../../../../../packages/lab/src/topoicon/format/types';
import {
  GRID,
  signedArea,
} from '../../../../../../../packages/lab/src/topoicon/generate/geometry';
import {
  along,
  distance,
  dot,
  sub,
  unit,
} from '../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {compile, type Formula, type Scope} from './formula';
import type {Skeleton, SkeletonNode} from './skeleton';

/** The distance to something that the icon does not have. */
export const FAR = 99;

/** What a formula can ask about a place on the centrelines. */
export const VARIABLES = {
  amount: 'the slider, 0 to 1',
  half: 'half the stroke width',
  t: 'place along the line, 0 to 1. A line runs from one end, bend or junction to the next',
  s: 'distance along the line',
  len: 'length of the line',
  span: 'straight distance between its two ends, 0 for a closed line',
  end: `distance to the nearest open line end, ${FAR} without one`,
  join: `distance to the nearest junction, ${FAR} without one`,
  branch: `distance to a junction where a straighter pair of lines runs through and this line meets it, ${FAR} elsewhere`,
  angle: 'direction, 0 flat to 90 upright',
  order:
    'the moment a pen that draws the icon gets here, from 0 to just below 1',
  line: 'the number of the line in the icon, from 1, or 0 for a dot',
  sideX: 'how far across a step of 1 to the side of the line goes, -1 to 1',
  sideY: 'how far down that step goes, -1 to 1',
  seed: 'a whole number from 0 to 999 for the icon, the same every time',
  x: `position across, 0 to ${GRID}`,
  y: `position down, 0 to ${GRID}`,
} as const;

const NAMES = Object.keys(VARIABLES);
/** The others never change at a place. */
const CHANGING: ReadonlyArray<keyof typeof VARIABLES> = ['amount', 'half'];

export interface Formulas {
  /** Stroke width: 1 is as drawn, 0 hides the line. */
  width: string;
  /** Width of the clear line, as a share of the stroke. */
  inner: string;
  moveX: string;
  moveY: string;
}

/** The value of each formula that leaves the icon as it is. */
export const NO_CHANGE: Readonly<Record<keyof Formulas, number>> = {
  width: 1,
  inner: 0,
  moveX: 0,
  moveY: 0,
};

// ---------------------------------------------------------------- formulas

const MAX_COMPILED = 500;
const compiled = new Map<string, Formula | string>();

/** The formula, or the message that says what is wrong with it. */
function read(text: string): Formula | string {
  let result = compiled.get(text);
  if (result === undefined) {
    try {
      result = compile(text, NAMES, CHANGING);
    } catch (error) {
      result = error instanceof Error ? error.message : String(error);
    }
    if (compiled.size >= MAX_COMPILED) {
      compiled.clear();
    }
    compiled.set(text, result);
  }
  return result;
}

/** What is wrong with a formula, or null. */
export function formulaError(text: string): string | null {
  const result = read(text);
  return typeof result === 'string' ? result : null;
}

/** The value of one formula. A wrong formula, NaN and infinity change nothing. */
function evaluator(formulas: Formulas, key: keyof Formulas): Formula {
  const formula = read(formulas[key]);
  if (typeof formula === 'string') {
    return () => NO_CHANGE[key];
  }
  return scope => {
    const value = formula(scope);
    return Number.isFinite(value) ? value : NO_CHANGE[key];
  };
}

const clampShare = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * A row of points without those that lie within `tolerance` of the line
 * between their neighbours (Douglas-Peucker).
 */
function simplify(points: Loop, tolerance: number): Loop {
  const last = points.length - 1;
  const isKept = new Uint8Array(points.length);
  isKept[0] = 1;
  isKept[last] = 1;
  const spans: Array<[number, number]> = [[0, last]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [first, end] = span;
    const [ax, ay] = points[first];
    const dx = points[end][0] - ax;
    const dy = points[end][1] - ay;
    const size = dx * dx + dy * dy;
    let farthest = -1;
    let most = tolerance * tolerance;
    for (let i = first + 1; i < end; i++) {
      const px = points[i][0] - ax;
      const py = points[i][1] - ay;
      const share = size ? clampShare((px * dx + py * dy) / size) : 0;
      const away = (px - dx * share) ** 2 + (py - dy * share) ** 2;
      if (away > most) {
        most = away;
        farthest = i;
      }
    }
    if (farthest > 0) {
      isKept[farthest] = 1;
      spans.push([first, farthest], [farthest, end]);
    }
  }
  return points.filter((_, i) => isKept[i]);
}

// ------------------------------------------------------------------- field

/** A line's direction at a node is taken over this length. */
const DIRECTION_LENGTH = 1.2;
/** The direction at a place is taken over this length to each side. */
const ANGLE_REACH = 0.9;
/** The centrelines may leave their samples by this much. */
const LINE_TOLERANCE = 0.01;
/** Within this distance of a bend the directions of its two lines mix. */
const BEND_REACH = 1;
/** Line lengths above this do not help a pair to be the through line. */
const LONG_PAIR = 40;
/** Pen order stays below 1, so `order < 1` is true for the whole icon. */
const LAST_ORDER = 0.9999;
/** Spreads the lengths of the icons over the seeds. */
const SEED_SCALE = 977;

interface Segment {
  from: Point;
  to: Point;
  /** Distance along the line at `from`. */
  start: number;
  length: number;
  line: number;
  /** Its place in the segments of the line. */
  index: number;
}

interface LineEnd {
  node: number;
  /** The direction of the line, away from the node. */
  direction: Point;
  /** Whether other lines run through the junction and this one meets them. */
  isBranch: boolean;
}

interface Line {
  length: number;
  span: number;
  segments: Segment[];
  ends: readonly [LineEnd, LineEnd] | null;
  /** Pen distance before the connected part that this line is in. */
  penStart: number;
  /** The number of that part. */
  part: number;
}

/** The centrelines of one icon, ready to be asked. */
export interface Field {
  lines: Line[];
  nodes: readonly SkeletonNode[];
  toEnd: number[];
  toJoin: number[];
  /** Pen distance of each node from the start of its connected part. */
  penAt: number[];
  penTotal: number;
  /** A number from 0 to 999 that differs between most icons. */
  seed: number;
  /** The connected part of each node. */
  partOf: number[];
}

/** For each node, the shortest way along the lines to a node with a seed of 0. */
function spread(lines: readonly Line[], seeds: readonly number[]): number[] {
  const result = [...seeds];
  let isDone = false;
  while (!isDone) {
    isDone = true;
    for (const {ends, length} of lines) {
      if (!ends) {
        continue;
      }
      for (const [a, b] of [ends, [ends[1], ends[0]]]) {
        const way = result[a.node] + length;
        if (way < result[b.node] - 1e-9) {
          result[b.node] = way;
          isDone = false;
        }
      }
    }
  }
  return result;
}

/** At a junction the straightest pair of lines runs through. The others branch off. */
function markBranches(lines: readonly Line[], node: number): void {
  const arms = lines.flatMap(({ends, length}) =>
    (ends ?? [])
      .filter(end => end.node === node)
      .map(end => ({end, length: length})),
  );
  let through: LineEnd[] = [];
  let best = Infinity;
  arms.forEach((a, i) => {
    for (const b of arms.slice(i + 1)) {
      // The cosine is rounded, so that length decides between equal pairs.
      const cosine =
        Math.round(dot(a.end.direction, b.end.direction) * 10) / 10;
      const score = cosine - Math.min(a.length + b.length, LONG_PAIR) / 1000;
      if (score < best) {
        best = score;
        through = [a.end, b.end];
      }
    }
  });
  for (const {end} of arms) {
    end.isBranch = !through.includes(end);
  }
}

interface ConnectedPart {
  lines: number[];
  nodes: number[];
}

function connectedParts(
  lines: readonly Line[],
  nodeCount: number,
): ConnectedPart[] {
  const label = Array.from({length: nodeCount}, (_, i) => i);
  for (const {ends} of lines) {
    if (ends) {
      const [a, b] = ends.map(end => label[end.node]);
      label.forEach((value, i) => {
        if (value === b) {
          label[i] = a;
        }
      });
    }
  }
  const open = [...new Set(label)].map(value => ({
    lines: lines.flatMap(({ends}, i) =>
      ends && label[ends[0].node] === value ? [i] : [],
    ),
    nodes: label.flatMap((other, i) => (other === value ? [i] : [])),
  }));
  const closed = lines.flatMap(({ends}, i) =>
    ends ? [] : [{lines: [i], nodes: []}],
  );
  return [...open, ...closed];
}

/**
 * Pen order: one connected part after the other, the longest first. Each part
 * grows from one node in all directions, from an open line end if it has one.
 */
function setPenOrder(field: Field): void {
  const {lines, nodes, penAt, partOf} = field;
  const lengthOf = (part: ConnectedPart): number =>
    part.lines.reduce((sum, i) => sum + lines[i].length, 0);
  const parts = connectedParts(lines, nodes.length).sort(
    (a, b) => lengthOf(b) - lengthOf(a),
  );
  const isInside = (i: number): number => (nodes[i].degree === 1 ? 0 : 1);
  const corner = (i: number): number => nodes[i].meet[0] + nodes[i].meet[1];
  let total = 0;
  parts.forEach((part, number) => {
    const [first] = [...part.nodes].sort(
      (a, b) => isInside(a) - isInside(b) || corner(a) - corner(b),
    );
    let span = 1;
    if (first === undefined) {
      span = lengthOf(part);
    } else {
      const way = spread(
        lines,
        nodes.map((_, i) => (i === first ? 0 : Infinity)),
      );
      for (const i of part.nodes) {
        penAt[i] = way[i];
      }
      for (const i of part.lines) {
        const {ends, length} = lines[i];
        if (ends) {
          // Drawn from both ends, a line is ready when the pens meet.
          const sum = way[ends[0].node] + way[ends[1].node];
          span = Math.max(span, (sum + length) / 2);
        }
      }
    }
    for (const i of part.lines) {
      lines[i].part = number;
      lines[i].penStart = total;
    }
    for (const i of part.nodes) {
      partOf[i] = number;
      if (nodes[i].degree === 0) {
        penAt[i] = total;
      }
    }
    total += span;
  });
  field.penTotal = total || 1;
  field.seed = Math.round(field.penTotal * SEED_SCALE) % 1000;
}

export function prepareField(skeleton: Skeleton): Field {
  const {nodes} = skeleton;
  const lines = skeleton.lines.map(({points, ends}, index): Line => {
    const path = simplify(
      ends
        ? [nodes[ends[0]].meet, ...points, nodes[ends[1]].meet]
        : [...points, points[0]],
      LINE_TOLERANCE,
    );
    const segments: Segment[] = [];
    let length = 0;
    path.slice(1).forEach((to, i) => {
      const size = distance(path[i], to);
      if (size > 1e-6) {
        segments.push({
          from: path[i],
          to,
          start: length,
          length: size,
          line: index,
          index: segments.length,
        });
        length += size;
      }
    });
    const endAt = (node: number, way: Loop): LineEnd => {
      const inner =
        way.find(p => distance(p, way[0]) > DIRECTION_LENGTH) ??
        way[way.length - 1];
      return {node, direction: unit(sub(inner, way[0])), isBranch: false};
    };
    return {
      length,
      span: ends ? distance(path[0], path[path.length - 1]) : 0,
      segments,
      ends: ends && [endAt(ends[0], path), endAt(ends[1], [...path].reverse())],
      penStart: 0,
      part: 0,
    };
  });
  nodes.forEach(({degree}, node) => {
    if (degree > 2) {
      markBranches(lines, node);
    }
  });
  const seeds = (test: (degree: number) => boolean): number[] =>
    nodes.map(({degree}) => (test(degree) ? 0 : FAR));
  const field: Field = {
    lines,
    nodes,
    toEnd: spread(
      lines,
      seeds(degree => degree === 1),
    ),
    toJoin: spread(
      lines,
      seeds(degree => degree > 2),
    ),
    penAt: nodes.map(() => 0),
    penTotal: 1,
    seed: 0,
    partOf: nodes.map(() => 0),
  };
  setPenOrder(field);
  return field;
}

// ------------------------------------------------------------------- places

/** A place on the centrelines with the values that a formula can use. */
interface Place {
  at: Point;
  scope: Scope;
  /** The connected part of the icon. */
  part: number;
  line: number;
  /** The segment of the line, or -1. */
  segment: number;
}

function pointAlong({segments}: Line, at: number): Point {
  const segment =
    segments.find(({start, length}) => start + length >= at) ??
    segments[segments.length - 1];
  const {from, to, start, length} = segment;
  const share = clampShare((at - start) / length);
  return along(from, sub(to, from), share);
}

/** The direction of a line at a place, taken over a short way to both sides. */
function directionAt(line: Line, at: number): Point {
  const {length, ends} = line;
  const point = (way: number): Point =>
    pointAlong(
      line,
      ends ? Math.min(length, Math.max(0, way)) : (way + length) % length,
    );
  return unit(sub(point(at + ANGLE_REACH), point(at - ANGLE_REACH)));
}

/** The direction as an angle from 0 (flat) to 90 (upright). It turns gradually at a bend. */
function angleAt(
  field: Field,
  {ends, length}: Line,
  at: number,
  [x, y]: Point,
): number {
  // Doubled angles, so that opposite directions add up instead of cancelling.
  let cosine = x * x - y * y;
  let sine = 2 * x * y;
  const near = ends
    ? [[ends[0], at] as const, [ends[1], length - at] as const]
    : [];
  for (const [end, way] of near) {
    if (way < BEND_REACH && field.nodes[end.node].degree === 2) {
      const share = (1 - way / BEND_REACH) / 2;
      for (const other of field.lines.flatMap(l => l.ends ?? [])) {
        if (other.node === end.node) {
          const [dx, dy] = other.direction;
          cosine += (dx * dx - dy * dy) * share;
          sine += 2 * dx * dy * share;
        }
      }
    }
  }
  return Math.abs((Math.atan2(sine, cosine) * 90) / Math.PI);
}

function placeOnLine(
  field: Field,
  {line: index, index: segment, start}: Segment,
  offset: number,
): Place {
  const line = field.lines[index];
  const at = start + offset;
  const {ends, length} = line;
  const rest = length - at;
  const point = pointAlong(line, at);
  const direction = directionAt(line, at);
  /** The shorter way to something, over either end of the line. */
  const shortest = (ways: readonly number[]): number =>
    ends ? Math.min(at + ways[ends[0].node], rest + ways[ends[1].node]) : FAR;
  const pen = line.penStart + (ends ? shortest(field.penAt) : at);
  return {
    at: point,
    part: line.part,
    line: index,
    segment,
    scope: {
      amount: 0,
      half: 0,
      t: length ? at / length : 0,
      s: at,
      len: length,
      span: line.span,
      end: Math.min(FAR, shortest(field.toEnd)),
      join: Math.min(FAR, shortest(field.toJoin)),
      branch: Math.min(
        ends?.[0].isBranch ? at : FAR,
        ends?.[1].isBranch ? rest : FAR,
      ),
      angle: angleAt(field, line, at, direction),
      order: Math.min(LAST_ORDER, pen / field.penTotal),
      line: index + 1,
      sideX: -direction[1],
      sideY: direction[0],
      seed: field.seed,
      x: point[0],
      y: point[1],
    },
  };
}

function placeOnDot(field: Field, node: number): Place {
  const {meet} = field.nodes[node];
  return {
    at: meet,
    part: field.partOf[node],
    line: -1,
    segment: -1,
    scope: {
      amount: 0,
      half: 0,
      t: 0,
      s: 0,
      len: 0,
      span: 0,
      end: FAR,
      join: FAR,
      branch: FAR,
      angle: 0,
      order: Math.min(LAST_ORDER, field.penAt[node] / field.penTotal),
      line: 0,
      sideX: 0,
      sideY: 0,
      seed: field.seed,
      x: meet[0],
      y: meet[1],
    },
  };
}

/** The nearest place on the centrelines, or on those of one connected part. */
function nearestPlace(
  field: Field,
  [px, py]: Point,
  onlyPart?: number,
): Place | null {
  let best = Infinity;
  let found: Segment | null = null;
  let share = 0;
  for (const {segments, part} of field.lines) {
    if (onlyPart !== undefined && part !== onlyPart) {
      continue;
    }
    for (const segment of segments) {
      const {from, to, length} = segment;
      const dx = to[0] - from[0];
      const dy = to[1] - from[1];
      const projected =
        ((px - from[0]) * dx + (py - from[1]) * dy) / (length * length);
      const u = clampShare(projected);
      const away = (px - from[0] - dx * u) ** 2 + (py - from[1] - dy * u) ** 2;
      if (away < best) {
        best = away;
        found = segment;
        share = u;
      }
    }
  }
  let nearestDot = -1;
  field.nodes.forEach(({meet, degree}, i) => {
    const away = (px - meet[0]) ** 2 + (py - meet[1]) ** 2;
    const isAllowed = onlyPart === undefined || field.partOf[i] === onlyPart;
    if (degree === 0 && isAllowed && away < best) {
      best = away;
      nearestDot = i;
    }
  });
  if (nearestDot >= 0) {
    return placeOnDot(field, nearestDot);
  }
  return found && placeOnLine(field, found, found.length * share);
}

// -------------------------------------------------------------------- trace

/** Where the stored centrelines lie under a drawing that was scaled to keep its box. */
export interface Placement {
  scale: number;
  x: number;
  y: number;
}

interface TracedPoint {
  point: Point;
  /** The place, in the frame of the drawing. */
  centre: Point;
  place: Place;
}

/** One contour with the place of each of its points. */
export interface Trace {
  points: TracedPoint[];
  /** Where the nodes are in the frame of the drawing. */
  nodes: Point[];
  /** The nodes at both ends of each line, or null for a closed line. */
  ends: Array<readonly [number, number] | null>;
  /** The points between the segments of each line, in the frame of the drawing. */
  corners: Point[][];
  tolerance: number;
  /** Whether the contour runs the way of an outer contour. */
  isOuterWay: boolean;
}

/** The connected part that most places are on. */
function commonPart(places: ReadonlyArray<Place | null>): number | undefined {
  const votes = new Map<number, number>();
  for (const place of places) {
    if (place) {
      votes.set(place.part, (votes.get(place.part) ?? 0) + 1);
    }
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * Follows a contour in steps of at most `step` units. A contour borders one
 * connected part, so a sharp tip that is nearer to another part stays on its own.
 */
export function traceContour(
  field: Field,
  polygon: Loop,
  step: number,
  {scale, x, y}: Placement,
): Trace {
  const moved = (p: Point): Point => [p[0] * scale + x, p[1] * scale + y];
  const stored = (p: Point): Point => [(p[0] - x) / scale, (p[1] - y) / scale];
  const outline = polygon.flatMap((from, i) => {
    const to = polygon[(i + 1) % polygon.length];
    const count = Math.max(1, Math.ceil(distance(from, to) / step));
    return Array.from({length: count}, (_, j) =>
      along(from, sub(to, from), j / count),
    );
  });
  const places = outline.map(point => nearestPlace(field, stored(point)));
  const part = commonPart(places);
  const points = outline.flatMap((point, i): TracedPoint[] => {
    const found = places[i];
    const place =
      found && found.part !== part
        ? nearestPlace(field, stored(point), part)
        : found;
    return place ? [{point, centre: moved(place.at), place}] : [];
  });
  return {
    points,
    nodes: field.nodes.map(({meet}) => moved(meet)),
    ends: field.lines.map(
      ({ends}) => ends && ([ends[0].node, ends[1].node] as const),
    ),
    corners: field.lines.map(({segments}) => segments.map(({to}) => moved(to))),
    tolerance: step * TOLERANCE,
    isOuterWay: signedArea(polygon) > 0,
  };
}

// -------------------------------------------------------------------- morph

export interface Evaluators {
  width: Formula;
  inner: Formula;
  moveX: Formula;
  moveY: Formula;
  /** Whether the formula of the clear line can give more than 0. */
  hasInner: boolean;
}

export function evaluatorsOf(formulas: Formulas): Evaluators {
  return {
    width: evaluator(formulas, 'width'),
    inner: evaluator(formulas, 'inner'),
    moveX: evaluator(formulas, 'moveX'),
    moveY: evaluator(formulas, 'moveY'),
    hasInner:
      formulaError(formulas.inner) === null && formulas.inner.trim() !== '0',
  };
}

export const MAX_WIDTH = 6;
/** The clear line leaves at least this share of the stroke. */
export const MAX_INNER = 0.95;
/** A stroke this thin is hidden. */
const HIDDEN = 0.01;

/** A path may leave the morphed outline by this share of the tracing step. */
const TOLERANCE = 1 / 15;

const round2 = (v: number): number => Math.round(v * 100) / 100;

const toPath = (points: Loop): string =>
  points.length
    ? `M${points.map(([x, y]) => `${round2(x)} ${round2(y)}`).join('L')}Z`
    : '';

/**
 * The corners of a line between two of its segments. Both sides of a hidden
 * line go over the same corners, so no sliver is left between them.
 */
function cornersBetween(
  corners: readonly Point[],
  from: number,
  to: number,
  isClosed: boolean,
): Point[] {
  if (from > to) {
    return cornersBetween(corners, to, from, isClosed).reverse();
  }
  // On a closed line the shorter way can pass the first point.
  return isClosed && to - from > corners.length / 2
    ? [...corners.slice(to), ...corners.slice(0, from)].reverse()
    : corners.slice(from, to);
}

/** The way along hidden centrelines from one place to the next, or null when they do not touch. */
function hiddenWay(
  {nodes, ends, corners}: Trace,
  from: Place,
  to: Place,
): Point[] | null {
  if (from.line < 0 || to.line < 0) {
    return null;
  }
  if (from.line === to.line) {
    return cornersBetween(
      corners[from.line],
      from.segment,
      to.segment,
      ends[from.line] === null,
    );
  }
  let best: Point[] | null = null;
  let shortest = Infinity;
  ends[from.line]?.forEach((node, a) => {
    ends[to.line]?.forEach((other, b) => {
      const at = nodes[node];
      const way = distance(from.at, at) + distance(at, to.at);
      if (node === other && way < shortest) {
        const lastOf = (line: number): number => corners[line].length - 1;
        shortest = way;
        best = [
          ...cornersBetween(
            corners[from.line],
            from.segment,
            a ? lastOf(from.line) : 0,
            false,
          ),
          at,
          ...cornersBetween(
            corners[to.line],
            b ? lastOf(to.line) : 0,
            to.segment,
            false,
          ),
        ];
      }
    });
  });
  return best;
}

/**
 * Path data of a morphed contour, and whether the formulas change it.
 * It runs the way of an outer contour or, for a hole, the other way.
 */
export function morphContour(
  trace: Trace,
  {width, moveX, moveY}: Evaluators,
  amount: number,
  half: number,
  isHole: boolean,
): {d: string; isChanged: boolean} {
  const {points, tolerance, isOuterWay} = trace;
  const path: Loop = [];
  // The visible points since the last hidden one. Only these are simplified.
  let visible: Loop = [];
  let hidden: {place: Place; point: Point} | null = null;
  let isChanged = false;
  const endVisible = (): void => {
    if (visible.length) {
      path.push(...simplify(visible, tolerance));
      visible = [];
    }
  };
  for (const {point, centre, place} of points) {
    const {scope} = place;
    scope.amount = amount;
    scope.half = half;
    const w = Math.min(MAX_WIDTH, Math.max(0, width(scope)));
    const dx = moveX(scope);
    const dy = moveY(scope);
    const moved = ([x, y]: Point): Point => [x + dx, y + dy];
    isChanged ||= w !== 1 || dx !== 0 || dy !== 0;
    if (w >= HIDDEN) {
      if (hidden) {
        path.push(hidden.point);
        hidden = null;
      }
      visible.push([
        centre[0] + (point[0] - centre[0]) * w + dx,
        centre[1] + (point[1] - centre[1]) * w + dy,
      ]);
      continue;
    }
    endVisible();
    const way = hidden && hiddenWay(trace, hidden.place, place);
    if (way) {
      path.push(...way.map(moved));
    }
    if (!way || hidden?.place.line !== place.line) {
      if (hidden && !way) {
        path.push(hidden.point);
      }
      path.push(moved(centre));
    }
    hidden = {place, point: moved(centre)};
  }
  endVisible();
  if (hidden) {
    path.push(hidden.point);
  }
  if (isOuterWay === isHole) {
    path.reverse();
  }
  return {d: toPath(path), isChanged};
}

/**
 * Path data of the clear line inside the stroke, on the side of this contour.
 * It runs against the contour, so that it cuts the line out.
 */
export function innerContour(
  {points, tolerance, isOuterWay}: Trace,
  {width, inner, moveX, moveY}: Evaluators,
  amount: number,
  half: number,
  isHole: boolean,
): string {
  const path = points.map(({point, centre, place: {scope}}): Point => {
    scope.amount = amount;
    scope.half = half;
    const w =
      Math.min(MAX_WIDTH, Math.max(0, width(scope))) *
      Math.min(MAX_INNER, Math.max(0, inner(scope)));
    return [
      centre[0] + (point[0] - centre[0]) * w + moveX(scope),
      centre[1] + (point[1] - centre[1]) * w + moveY(scope),
    ];
  });
  if (isOuterWay !== isHole) {
    path.reverse();
  }
  return toPath(simplify(path, tolerance));
}
