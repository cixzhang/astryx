// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file measures.ts
 * @input One icon of a library, and what its source file says about strokes
 * @output Exports `evaluateIcon`: the measures of one icon, its status and the
 *   reasons for it, and `THRESHOLDS`, the numbers that decide the status
 * @position TopoIcon playground, evaluation; runs in a worker and in Node
 *
 * The measures answer three questions. Did TopoIcon find how the icon is
 * built? Which changes break it? Is the cause the drawing or TopoIcon?
 */

import type {
  ExactPath,
  Loop,
  Point,
} from '../../../../../../../../packages/lab/src/topoicon/format/types';
import {pointInLoop} from '../../../../../../../../packages/lab/src/topoicon/generate/geometry';
import {
  distance,
  eulerHolds,
  outlineLoops,
  resolveGraphParams,
  strokeGraph,
  type OutlineLoop,
  type StrokeGraph,
} from '../../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {countParts} from '../../../../../../../../packages/lab/src/topoicon/generate/topology';
import {
  AS_DRAWN,
  buildIcon,
  drawingPaths,
  edgeShift,
  hasStyle,
  sharpestSetting,
  type IconLibrary,
  type Settings,
} from '../engine';
import {RASTER, rasterize} from '../precompute';
import {encodeModel, packDrawing} from '../upload/encodeModel';
import {clearlyOnlyIn, redraw, type NodeKind, type Redraw} from './redraw';

/** The numbers that decide a status. Lengths are units of the 24 unit frame. */
export const THRESHOLDS = {
  /** Redraw overlap under this is Broken. */
  overlapBroken: 0.9,
  /** Redraw overlap under this is Check. */
  overlapCheck: 0.95,
  /** One missing or extra area over this many square units is Check. */
  areaCheck: 1,
  /** Difference between the stroke width found and the one in the file. */
  widthCheck: 0.15,
  /** Farthest point of a true centreline from the centrelines found. */
  centrelineCheck: 0.75,
  /** A gained part or hole under this many square units is a speck. */
  speck: 0.4,
  /** Ink, in square units, that a very small corner step changes at once. */
  jumpCheck: 0.5,
} as const;

export type Status = 'good' | 'check' | 'broken' | 'solid';
/** What causes a problem. */
export type Layer = 'drawing' | 'topoicon';

export interface Reason {
  /** One kind per sort of problem, for filters and counts. */
  kind:
    | 'graph-fails'
    | 'solid-missing'
    | 'stroke-missing'
    | 'tip-missing'
    | 'ink-extra'
    | 'overlap'
    | 'unpaired'
    | 'width'
    | 'centreline'
    | 'change'
    | 'mixed-change'
    | 'speck'
    | 'sharp-limit'
    | 'jump';
  text: string;
  layer: Layer;
  isBroken: boolean;
}

/** The settings that a set is tried with. */
export const CHANGES = {
  light: {weight: 300},
  heavy: {weight: 700},
  round: {sharpness: -1},
  sharp: {sharpness: 1, squareEnds: 1},
  'light and round': {weight: 300, sharpness: -1},
  'light and sharp': {weight: 300, sharpness: 1, squareEnds: 1},
  'heavy and round': {weight: 700, sharpness: -1},
  'heavy and sharp': {weight: 700, sharpness: 1, squareEnds: 1},
  'small at 16px': {size: 16, isThickenedWhenSmall: true},
} as const satisfies Record<string, Partial<Settings>>;

export type ChangeName = keyof typeof CHANGES;

/** The changes that alter one thing. The others mix two. */
const SINGLE: ReadonlySet<ChangeName> = new Set([
  'light',
  'heavy',
  'round',
  'sharp',
  'small at 16px',
]);

export interface ChangeResult {
  change: ChangeName;
  /** Parts and holes more or fewer than drawn. Null when it cannot be built. */
  parts: number | null;
  holes: number | null;
  /** Only small specks were gained. The shape itself is right. */
  isSpeck: boolean;
  layer: Layer;
}

export interface Measures {
  overlap: number | null;
  missing: Redraw['missing'];
  extra: Redraw['extra'];
  /** Null when the graph fails. */
  unpaired: number | null;
  isEulerRight: boolean | null;
  /** Found without help, and as the source file gives it. */
  widthFound: number | null;
  widthGiven: number | null;
  strokeShare: number;
  nodes: Record<NodeKind, number>;
  /** Distance to the centrelines of the source file, where it has strokes. */
  centreline: {largest: number; mean: number} | null;
  broken: ChangeResult[];
  /** 1 when every corner can get fully sharp. */
  sharpest: number;
  jump: {area: number; sharpness: number} | null;
  /** How well the filled drawing follows from the outline. */
  fillOverlap: number | null;
  bytes: number;
}

export interface Evaluation {
  name: string;
  status: Status;
  reasons: Reason[];
  measures: Measures;
}

/** What the source of an icon says about its strokes. */
export interface Truth {
  strokeWidth: number | null;
  /** The middle lines of its strokes, in the 24 unit frame. */
  lines: Loop[] | null;
}

/** Corner settings from -1 to 1 where a jump is looked for. */
const JUMP_STEPS = 10;
const JUMP_HALVINGS = 5;

const CELL_AREA = (24 / RASTER) ** 2;

const NO_NODES: Record<NodeKind, number> = {
  end: 0,
  bend: 0,
  junction: 0,
  dot: 0,
  solid: 0,
};

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

const plural = (n: number, one: string): string =>
  `${n} ${one}${n === 1 ? '' : 's'}`;

// --------------------------------------------------------------- structure

/** Graph parameters as the converter uses them. */
const withWidth = (width: number) =>
  resolveGraphParams({
    strokeWidth: width,
    widthTolerance: Math.min(0.45, width * 0.3),
  });

function graphOf(
  loops: readonly OutlineLoop[],
  given: number | null,
): {graph: StrokeGraph | null; found: number | null} {
  const attempt = (
    params: ReturnType<typeof withWidth>,
  ): StrokeGraph | null => {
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
  return {graph: width === null ? free : attempt(withWidth(width)), found};
}

function toSegments(lines: readonly Loop[]): Array<[Point, Point]> {
  return lines.flatMap(line =>
    line.slice(1).map((p, i): [Point, Point] => [line[i], p]),
  );
}

function distanceTo(p: Point, segments: ReadonlyArray<[Point, Point]>): number {
  return segments.reduce((least, [a, b]) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t =
      ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1);
    const k = Math.min(1, Math.max(0, t));
    return Math.min(least, distance(p, [a[0] + k * dx, a[1] + k * dy]));
  }, Infinity);
}

function centrelineError(
  truth: readonly Loop[],
  {skeleton}: Redraw,
): Measures['centreline'] {
  // A stroke that is drawn as a dot has no centreline to compare.
  const lines = truth.filter(
    line =>
      !skeleton.solids.some(([outer]) =>
        line.every(p => pointInLoop(p, outer)),
      ),
  );
  const found = toSegments(skeleton.lines);
  const errors = lines.flat().map(p => distanceTo(p, found));
  if (!errors.length || !found.length) {
    return null;
  }
  return {
    largest: round3(Math.max(...errors)),
    mean: round3(errors.reduce((sum, v) => sum + v, 0) / errors.length),
  };
}

// ----------------------------------------------------------------- changes

/**
 * Connected areas of ink and of surrounded background on the cell grid, from
 * `least` square units.
 */
function countAreas(
  cells: Uint8Array,
  least = 0,
): {parts: number; holes: number} {
  const size = RASTER + 2;
  const grid = new Uint8Array(size * size);
  for (let row = 0; row < RASTER; row++) {
    grid.set(
      cells.subarray(row * RASTER, (row + 1) * RASTER),
      (row + 1) * size + 1,
    );
  }
  const seen = new Uint8Array(grid.length);
  const counts = [0, 0];
  for (let start = 0; start < grid.length; start++) {
    if (seen[start]) {
      continue;
    }
    const value = grid[start];
    const steps = value
      ? [-size - 1, -size, -size + 1, -1, 1, size - 1, size, size + 1]
      : [-size, -1, 1, size];
    const open = [start];
    let area = 0;
    seen[start] = 1;
    while (open.length) {
      const at = open.pop() ?? 0;
      area++;
      for (const step of steps) {
        const next = at + step;
        if (
          next >= 0 &&
          next < grid.length &&
          !seen[next] &&
          grid[next] === value &&
          Math.abs((next % size) - (at % size)) <= 1
        ) {
          seen[next] = 1;
          open.push(next);
        }
      }
    }
    if (area * CELL_AREA >= least) {
      counts[value]++;
    }
  }
  return {parts: counts[1], holes: counts[0] - 1};
}

/** Moves every edge by `delta` units, without any help for the shape. */
function plainOffset(cells: Uint8Array, delta: number): Uint8Array {
  const radius = (Math.abs(delta) * RASTER) / 24;
  const reach = Math.ceil(radius);
  const grows = delta > 0 ? 1 : 0;
  const steps: Array<[number, number]> = [];
  for (let y = -reach; y <= reach; y++) {
    for (let x = -reach; x <= reach; x++) {
      if (Math.hypot(x, y) <= radius) {
        steps.push([x, y]);
      }
    }
  }
  const out = cells.slice();
  cells.forEach((v, i) => {
    if (v !== grows) {
      return;
    }
    const [column, row] = [i % RASTER, Math.floor(i / RASTER)];
    for (const [x, y] of steps) {
      const [c, r] = [column + x, row + y];
      if (c >= 0 && r >= 0 && c < RASTER && r < RASTER) {
        out[r * RASTER + c] = grows;
      }
    }
  });
  return out;
}

function tryChanges(
  library: IconLibrary,
  name: string,
  drawn: Uint8Array,
  strokeWidth: number,
): ChangeResult[] {
  const draw = (settings: Partial<Settings>): ExactPath[] => [
    {
      rule: 'evenodd',
      d: buildIcon(library, name, {...AS_DRAWN, ...settings}).ink,
    },
  ];
  const base = countParts(draw({}));
  const large = countAreas(drawn, THRESHOLDS.speck);
  const plain = countAreas(drawn);
  return (Object.keys(CHANGES) as ChangeName[]).flatMap(
    (change): ChangeResult[] => {
      const settings: Partial<Settings> = CHANGES[change];
      let paths: ExactPath[];
      try {
        paths = draw(settings);
      } catch {
        return [
          {change, parts: null, holes: null, isSpeck: false, layer: 'topoicon'},
        ];
      }
      const counts = countParts(paths);
      const parts = counts.parts - base.parts;
      const holes = counts.holes - base.holes;
      if (!parts && !holes) {
        return [];
      }
      // If moving the edges alone also breaks it, the drawing has no room.
      const delta = edgeShift({...AS_DRAWN, ...settings}, strokeWidth);
      const moved = delta ? countAreas(plainOffset(drawn, delta)) : plain;
      const layer =
        moved.parts !== plain.parts || moved.holes !== plain.holes
          ? 'drawing'
          : 'topoicon';
      const left = countAreas(rasterize(paths), THRESHOLDS.speck);
      const isSpeck =
        parts >= 0 &&
        holes >= 0 &&
        left.parts === large.parts &&
        left.holes === large.holes;
      return [{change, parts, holes, isSpeck, layer}];
    },
  );
}

/**
 * The most ink that a very small corner step changes. It halves the step that
 * changes the most: a smooth change gets smaller with it, a jump does not.
 */
function largestJump(library: IconLibrary, name: string): Measures['jump'] {
  const cellsAt = (sharpness: number): Uint8Array =>
    rasterize([
      {
        rule: 'evenodd',
        d: buildIcon(library, name, {...AS_DRAWN, sharpness}).ink,
      },
    ]);
  const areaOf = (a: Uint8Array, b: Uint8Array): number =>
    [clearlyOnlyIn(a, b), clearlyOnlyIn(b, a)]
      .map(cells => cells.reduce((sum, v) => sum + v, 0))
      .reduce((sum, v) => sum + v, 0) * CELL_AREA;
  const levels = Array.from({length: JUMP_STEPS + 1}, (_, i) => {
    const at = (2 * i) / JUMP_STEPS - 1;
    return {at, cells: cellsAt(at)};
  });
  let [from, to] = levels;
  let area = -1;
  levels.slice(1).forEach((level, i) => {
    const changed = areaOf(levels[i].cells, level.cells);
    if (changed > area) {
      [from, to, area] = [levels[i], level, changed];
    }
  });
  for (let i = 0; i < JUMP_HALVINGS && area >= THRESHOLDS.jumpCheck; i++) {
    const at = (from.at + to.at) / 2;
    const middle = {at, cells: cellsAt(at)};
    const [before, after] = [
      areaOf(from.cells, middle.cells),
      areaOf(middle.cells, to.cells),
    ];
    [from, to, area] =
      before > after ? [from, middle, before] : [middle, to, after];
  }
  return area > 0 ? {area: round3(area), sharpness: round3(to.at)} : null;
}

// ------------------------------------------------------------------ status

function describeChange({change, parts, holes, isSpeck}: ChangeResult): string {
  if (parts === null || holes === null) {
    return `cannot be drawn when ${change}`;
  }
  if (isSpeck) {
    return `leaves ${plural(parts + holes, 'small speck')} when ${change}`;
  }
  const say = (n: number, one: string): string =>
    (n && `${n < 0 ? 'loses' : 'gains'} ${plural(Math.abs(n), one)}`) || '';
  return `${[say(parts, 'part'), say(holes, 'hole')].filter(Boolean).join(' and ')} when ${change}`;
}

/** The reasons for a status, the most important first. */
export function reasonsFor(measures: Measures): Reason[] {
  const T = THRESHOLDS;
  const {overlap, missing, extra, unpaired, widthFound, widthGiven} = measures;
  const reasons: Reason[] = [];
  const add = (
    kind: Reason['kind'],
    text: string,
    isBroken = false,
    layer: Layer = 'topoicon',
  ): void => {
    reasons.push({kind, text, layer, isBroken});
  };
  if (overlap === null || unpaired === null) {
    add('graph-fails', 'its strokes cannot be read', true);
  } else {
    const isBroken = overlap < T.overlapBroken;
    const large = missing.filter(({area}) => area >= T.areaCheck);
    const names = {
      solid: ['solid-missing', 'solid part'],
      stroke: ['stroke-missing', 'piece of stroke'],
      tip: ['tip-missing', 'bit of ink at a corner or end'],
    } as const;
    for (const type of ['solid', 'stroke', 'tip'] as const) {
      const n = large.filter(({kind}) => kind === type).length;
      const [kind, text] = names[type];
      if (n) {
        const many = {
          solid: 'solid parts',
          stroke: 'pieces of stroke',
          tip: 'bits of ink at corners or ends',
        }[type];
        add(kind, `${n} ${n === 1 ? text : many} not found`, isBroken);
      }
    }
    const more = extra.filter(({area}) => area >= T.areaCheck).length;
    if (more) {
      add(
        'ink-extra',
        `${plural(more, 'stroke')} found where there is none`,
        isBroken,
      );
    }
    if (!reasons.length && overlap < T.overlapCheck) {
      add(
        'overlap',
        `redraw matches only ${Math.round(overlap * 100)}%`,
        isBroken,
      );
    }
    if (measures.strokeShare && (unpaired || !measures.isEulerRight)) {
      add(
        'unpaired',
        unpaired
          ? `${plural(unpaired, 'stroke side')} without a partner`
          : 'its strokes do not add up',
      );
    }
    if (
      widthFound !== null &&
      widthGiven !== null &&
      Math.abs(widthFound - widthGiven) > T.widthCheck
    ) {
      add(
        'width',
        `stroke found is ${widthFound.toFixed(2)}, not ${widthGiven.toFixed(2)}`,
      );
    }
    const largest = measures.centreline?.largest ?? 0;
    if (largest > T.centrelineCheck) {
      add('centreline', `centreline is off by ${largest.toFixed(1)} units`);
    }
  }
  for (const result of measures.broken) {
    const isSingle = SINGLE.has(result.change);
    add(
      result.isSpeck ? 'speck' : isSingle ? 'change' : 'mixed-change',
      describeChange(result),
      isSingle && !result.isSpeck,
      result.layer,
    );
  }
  if (measures.sharpest < 1) {
    add(
      'sharp-limit',
      `corners stop at ${Math.round(measures.sharpest * 100)}% sharp`,
    );
  }
  const {jump} = measures;
  if (jump && jump.area >= T.jumpCheck) {
    add('jump', `jumps when corners reach ${jump.sharpness.toFixed(1)}`);
  }
  return reasons.sort((a, b) => Number(b.isBroken) - Number(a.isBroken));
}

export function statusOf(
  reasons: readonly Reason[],
  {strokeShare}: Measures,
): Status {
  if (reasons.some(({isBroken}) => isBroken)) {
    return 'broken';
  }
  if (reasons.length) {
    return 'check';
  }
  return strokeShare ? 'good' : 'solid';
}

/** Measures one icon. It gives the redraw too, for a picture of it. */
export function evaluateIcon(
  library: IconLibrary,
  name: string,
  truth: Truth,
): {evaluation: Evaluation; picture: Redraw | null} {
  const paths: readonly ExactPath[] = drawingPaths(library, name, 'outline');
  const loops = outlineLoops(paths);
  const given = truth.strokeWidth;
  const {graph, found} = graphOf(loops, given);
  const picture = graph && redraw(paths, loops, graph);
  const nodes = {...NO_NODES};
  picture?.skeleton.nodes.forEach(({kind}) => nodes[kind]++);
  const length = loops.reduce((sum, loop) => sum + loop.length, 0);
  const strokeLength =
    graph?.sides.reduce(
      (sum, {loop, share}) => sum + share * loops[loop].length,
      0,
    ) ?? 0;
  const drawing = packDrawing(paths[0].d);
  const measures: Measures = {
    overlap: picture && round3(picture.overlap),
    missing: picture?.missing ?? [],
    extra: picture?.extra ?? [],
    unpaired: graph && graph.unpaired,
    isEulerRight: graph && eulerHolds(graph),
    widthFound: found === null ? null : round3(found),
    widthGiven: given,
    strokeShare: round3(strokeLength / (length || 1)),
    nodes,
    centreline: picture && truth.lines && centrelineError(truth.lines, picture),
    broken: tryChanges(
      library,
      name,
      picture?.cells.drawn ?? rasterize(paths),
      given ?? found ?? library.strokeWidth,
    ),
    sharpest: sharpestSetting(library, name, 'outline'),
    jump: largestJump(library, name),
    fillOverlap: hasStyle(library, name, 'filled')
      ? (library.shapes.fills[name]?.overlap ?? null)
      : null,
    bytes: drawing
      ? encodeModel([
          {
            name,
            variants: {outline: {drawing, strokeWidth: given ?? found}},
          },
        ]).length
      : 0,
  };
  const reasons = reasonsFor(measures);
  return {
    evaluation: {name, status: statusOf(reasons, measures), reasons, measures},
    picture,
  };
}
