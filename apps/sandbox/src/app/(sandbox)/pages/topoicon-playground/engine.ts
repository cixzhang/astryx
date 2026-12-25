// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file engine.ts
 * @input A packed TopoIcon model, its precomputed shape data and the settings
 *   of the playground
 * @output Exports `openLibrary`, `buildIcon`, `centrelines` and the settings types
 * @position TopoIcon playground; joins the Lab TopoIcon build steps so that
 *   every axis can change at once
 *
 * The order is: roundness, fill, weight, colour, freeform morph, pixels. Every
 * step is Lab code, except the duotone area choice in colorAreas.ts and the
 * freeform morphs in freeform.ts. This file only prepares the input of each
 * step and nests the result.
 * It reads no file and no URL, so the generator in Node uses it too.
 */

import {parse as parseModel} from '../../../../../../../packages/lab/src/topoicon/format/decoder';
import type {
  ExactPath,
  Loop,
  Model,
  Point,
} from '../../../../../../../packages/lab/src/topoicon/format/types';
import {assign} from '../../../../../../../packages/lab/src/topoicon/generate/colorRoles';
import {fill} from '../../../../../../../packages/lab/src/topoicon/generate/fillMorph';
import {pointInLoop} from '../../../../../../../packages/lab/src/topoicon/generate/geometry';
import {
  deltaForWeight,
  parse as parsePath,
  pointAt,
  sizeBoost,
  weight,
} from '../../../../../../../packages/lab/src/topoicon/generate/modulate';
import {
  cellsToPath,
  coverage,
  pixelate,
} from '../../../../../../../packages/lab/src/topoicon/generate/pixel';
import {
  applyRoundness,
  prepareRoundness,
  resolveRoundnessParams,
  type PreparedRoundness,
  type RoundnessData,
  type RoundnessParams,
} from '../../../../../../../packages/lab/src/topoicon/generate/roundness';
import {flattenSegment} from '../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {
  boundsOf,
  colorAreas,
  type ColorAreas,
  type PolygonPart,
} from './colorAreas';
import {
  evaluatorsOf,
  innerContour,
  morphContour,
  prepareField,
  traceContour,
  type Evaluators,
  type Field,
  type Formulas,
  type Placement,
  type Trace,
} from './freeform';
import {skeletonOf, type Skeleton} from './skeleton';

export type IconStyle = 'outline' | 'filled' | 'duotone';
/** The drawings that a model stores with their own shapes. */
export type DrawnStyle = 'outline' | 'filled';

export interface Settings {
  style: IconStyle;
  /** Whether a filled icon is drawn, or made from the outline. `auto` takes the drawing unless the morph matches it. */
  fillFrom: 'auto' | 'morph' | 'drawn';
  /** Which areas take the second colour. `drawn` is the library's own choice. */
  duotone: 'body' | 'detail' | 'drawn';
  isPixel: boolean;
  /** Cells across the frame. */
  grid: number;
  /** Size on screen in px. */
  size: number;
  /** Thicken strokes below 24px. */
  isThickenedWhenSmall: boolean;
  /** 100 to 900; 500 is as drawn. */
  weight: number;
  /** Corners from -1 (rounder) to 1 (sharp); 0 is as drawn. */
  sharpness: number;
  /** Line ends from 0 (round) to 1 (square). */
  squareEnds: number;
  /** Keep the bounding box of the drawing when corners get sharp. */
  keepsBox: boolean;
  /** Formulas over the centrelines, or null for none. */
  freeform: Freeform | null;
}

export interface Freeform {
  formulas: Formulas;
  /** The value of `amount` in the formulas, 0 to 1. */
  amount: number;
}

export const AS_DRAWN: Settings = {
  style: 'outline',
  fillFrom: 'auto',
  duotone: 'body',
  isPixel: false,
  grid: 16,
  size: 24,
  isThickenedWhenSmall: false,
  weight: 500,
  sharpness: 0,
  squareEnds: 0,
  keepsBox: true,
  freeform: null,
};

/** The best way to make the filled icon from the outline. */
export interface FillMatch {
  /** The holes that close, one bit per contour. */
  mask: number;
  /** Overlap with the drawn filled icon, 0 to 1. Without a drawing there is none. */
  overlap?: number;
}

/** What is slow to compute per icon. generate-shapes.mjs writes it to data/. */
export interface LibraryShapes {
  strokes: Record<string, Partial<Record<DrawnStyle, RoundnessData>>>;
  fills: Record<string, FillMatch>;
}

/** The paths of one icon, in the 24 unit frame. */
export interface BuiltIcon {
  ink: string;
  /** Marks in the second colour. */
  accent: string;
  /** Areas shaded with the second colour. */
  wash: string;
  /** The drawing that the icon was built from. */
  base: DrawnStyle;
  /** The fill rule of the paths. */
  rule: ExactPath['rule'];
}

export interface Part {
  outer: string;
  holes: string[];
}

interface Shape {
  paths: ExactPath[];
  /** The number of holes of each part. */
  holeCounts: number[];
  prepared: PreparedRoundness | null;
  /** Size of the drawing's longest side. */
  extent: number;
}

export interface IconLibrary {
  strokeWidth: number;
  /** The icons that are not drawn with `strokeWidth`. */
  strokeWidths?: Readonly<Record<string, number>>;
  names: readonly string[];
  shapes: LibraryShapes;
  model: Model;
  params: RoundnessParams;
  drawings: Map<string, Shape>;
  areas: Map<string, ColorAreas | null>;
  skeletons: Map<string, Skeleton>;
  fields: Map<string, Field | null>;
  /** The latest drawings that were traced for a freeform morph, per icon. */
  traced: Map<string, TracedIcon[]>;
}

/** At this overlap the filled icon made from the outline replaces the drawing. */
const GOOD_FILL = 0.97;
/** `sharpness` -1 multiplies every corner radius by this much more. */
const EXTRA_ROUNDNESS = 0.75;
/** The size boost is tuned for 16px and up. */
const SMALLEST_BOOST = 16;
/** Coverage that makes a shaded cell. */
const WASH_COVERAGE = 0.3;

/** Reads a model. Icons are decoded when they are first drawn. */
export function openLibrary(
  bytes: Uint8Array,
  strokeWidth: number,
  shapes: LibraryShapes,
): IconLibrary {
  const model = parseModel(bytes);
  return {
    strokeWidth,
    names: Object.keys(model.icons).sort(),
    shapes,
    model,
    params: resolveRoundnessParams({solidStrokeWidth: strokeWidth}),
    drawings: new Map(),
    areas: new Map(),
    skeletons: new Map(),
    fields: new Map(),
    traced: new Map(),
  };
}

export function hasStyle(
  library: IconLibrary,
  name: string,
  style: IconStyle,
): boolean {
  return library.model.icons[name]?.variants[style] != null;
}

export function strokeWidthOf(library: IconLibrary, name: string): number {
  return library.strokeWidths?.[name] ?? library.strokeWidth;
}

// ----------------------------------------------------------------- geometry

function contoursOf(d: string): string[] {
  return d.match(/M[^M]*/g) ?? [];
}

/** The points of one contour. */
function polygon(contour: string, steps?: number): Loop {
  const points: Loop = [];
  for (const segment of parsePath(contour)) {
    if (segment.kind === 'M') {
      points.push(segment.end);
    } else if (segment.kind !== 'Z') {
      if (steps === undefined || segment.kind === 'L') {
        points.push(...flattenSegment(segment));
      } else {
        for (let i = 1; i <= steps; i++) {
          points.push(pointAt(segment, i / steps));
        }
      }
    }
  }
  return points;
}

const polygonsOf = (part: Part, steps?: number): PolygonPart => ({
  outer: polygon(part.outer, steps),
  holes: part.holes.map(hole => polygon(hole, steps)),
});

const pathOf = (part: Part): string => part.outer + part.holes.join('');

function boxArea(loop: Loop): number {
  const [left, top, right, bottom] = boundsOf(loop);
  return (right - left) * (bottom - top);
}

function longestSide(paths: readonly ExactPath[]): number {
  const points = paths.flatMap(p => contoursOf(p.d)).flatMap(c => polygon(c));
  const [left, top, right, bottom] = boundsOf(points);
  return Math.max(right - left, bottom - top);
}

/** Splits path data into parts, when the holes of each part follow it. */
function partsInOrder(d: string, holeCounts: readonly number[]): Part[] {
  const contours = contoursOf(d);
  let at = 0;
  return holeCounts.map(count => {
    const outer = contours[at++];
    const holes = contours.slice(at, at + count);
    at += count;
    return {outer, holes};
  });
}

/** Splits path data into parts by nesting. A part inside a filled hole becomes a hole. */
export function partsByNesting(d: string): Part[] {
  const items = contoursOf(d).map(contour => {
    const loop = polygon(contour);
    return {contour, loop, area: boxArea(loop)};
  });
  const nested = items.map(item => ({
    contour: item.contour,
    around: items
      .filter(
        other =>
          other !== item &&
          other.area > item.area &&
          pointInLoop(item.loop[0], other.loop),
      )
      .sort((a, b) => a.area - b.area)
      .map(other => other.contour),
  }));
  return nested
    .filter(item => item.around.length % 2 === 0)
    .map(item => ({
      outer: item.contour,
      holes: nested
        .filter(
          other =>
            other.around.length % 2 === 1 && other.around[0] === item.contour,
        )
        .map(other => other.contour),
    }));
}

// ----------------------------------------------------------------- drawings

function shapeOf(library: IconLibrary, name: string, style: DrawnStyle): Shape {
  const key = `${name}/${style}`;
  const known = library.drawings.get(key);
  if (known) {
    return known;
  }
  const {model, params, shapes} = library;
  const variant = model.icons[name]?.variants[style];
  if (!variant || !('surfaces' in variant)) {
    throw new Error(`${name} has no ${style} drawing`);
  }
  const point = (p: Point): string => p.map(v => v / model.quant).join(' ');
  const d = variant.surfaces
    .flatMap(surface => [surface.outer, ...surface.holes])
    .map(ref => {
      const {start, segments} = model.loops[ref];
      const body = segments.map(
        ([, points]) => 'LQC'[points.length - 1] + points.map(point).join(' '),
      );
      return `M${point(start)}${body.join('')}Z`;
    })
    .join('');
  const paths: ExactPath[] = [{rule: 'evenodd', d}];
  const strokes = shapes.strokes[name]?.[style];
  const shape: Shape = {
    paths,
    holeCounts: variant.surfaces.map(surface => surface.holes.length),
    prepared: strokes ? prepareRoundness(paths, strokes, params) : null,
    extent: longestSide(paths),
  };
  library.drawings.set(key, shape);
  return shape;
}

/** The exact paths of a stored drawing. */
export function drawingPaths(
  library: IconLibrary,
  name: string,
  style: DrawnStyle,
): readonly ExactPath[] {
  return shapeOf(library, name, style).paths;
}

function baseOf(
  library: IconLibrary,
  name: string,
  {style, fillFrom}: Settings,
): DrawnStyle {
  if (style !== 'filled' || !hasStyle(library, name, 'filled')) {
    return 'outline';
  }
  const overlap = library.shapes.fills[name]?.overlap ?? 0;
  return fillFrom === 'drawn' || (fillFrom === 'auto' && overlap < GOOD_FILL)
    ? 'filled'
    : 'outline';
}

function rounded(
  library: IconLibrary,
  shape: Shape,
  {sharpness, squareEnds}: Settings,
  keepsBox: boolean,
): ExactPath[] {
  const {paths, prepared} = shape;
  return prepared
    ? applyRoundness(prepared, {
        ...library.params,
        cornerScale: 1 - sharpness * (sharpness < 0 ? EXTRA_ROUNDNESS : 1),
        endRound: 1 - squareEnds,
        keepBox: keepsBox ? 1 : 0,
      })
    : [...paths];
}

/** Closes the holes of `mask`. A closed hole leaves a lone move, which goes too. */
export function closeHoles(
  paths: readonly ExactPath[],
  mask: number,
): ExactPath[] {
  return fill(paths, {mask}).map(path => ({
    ...path,
    d: contoursOf(path.d)
      .filter(contour => /[A-Z]/.test(contour.slice(1)))
      .join(''),
  }));
}

// ------------------------------------------------------------------- colour

function areasOf(library: IconLibrary, name: string): ColorAreas | null {
  let areas = library.areas.get(name);
  if (areas === undefined) {
    const {paths, holeCounts} = shapeOf(library, name, 'outline');
    areas = colorAreas(
      partsInOrder(paths[0].d, holeCounts).map(part => polygonsOf(part)),
      strokeWidthOf(library, name),
    );
    library.areas.set(name, areas);
  }
  return areas;
}

/** One flag per hole: whether the second colour shades it. */
function shadedHoles(
  library: IconLibrary,
  name: string,
  duotone: Settings['duotone'],
): readonly boolean[] {
  if (duotone !== 'drawn') {
    return areasOf(library, name)?.[duotone] ?? [];
  }
  const variant = library.model.icons[name].variants.duotone;
  return variant && 'holes' in variant
    ? Array.from(variant.holes ?? [], Boolean)
    : [];
}

/**
 * The shaded areas. A part drawn on an area is cut out of it, so an area
 * inside that part keeps its own colour.
 */
function washOf(parts: readonly Part[], isShaded: readonly boolean[]): Part[] {
  const drawn = parts.map(part => ({part, loop: polygon(part.outer)}));
  let index = 0;
  return drawn.flatMap(({part}) =>
    part.holes
      .filter(() => isShaded[index++])
      .map(hole => {
        const area = polygon(hole);
        const onArea = drawn.filter(
          other => other.part !== part && pointInLoop(other.loop[0], area),
        );
        return {
          outer: hole,
          holes: onArea
            .filter(
              item =>
                !onArea.some(
                  other =>
                    other !== item && pointInLoop(item.loop[0], other.loop),
                ),
            )
            .map(item => item.part.outer),
        };
      }),
  );
}

/** Splits the parts of an icon without a shaded area into ink and small marks. */
function splitMarks(
  parts: readonly Part[],
  strokeWidth: number,
): {ink: Part[]; accent: Part[]} {
  const {roles} = assign(
    {surfaces: parts.map(part => polygonsOf(part))},
    {stroke: strokeWidth},
  );
  return {
    ink: parts.filter((_, i) => roles[i] !== 'secondary'),
    accent: parts.filter((_, i) => roles[i] === 'secondary'),
  };
}

// -------------------------------------------------------------------- build

/** An icon in parts, before the freeform morph and the pixels. */
interface Layout {
  parts: readonly Part[];
  ink: readonly Part[];
  accent: readonly Part[];
  wash: readonly Part[];
  base: DrawnStyle;
}

/** What the weight and the small size add to each side of a stroke. */
function strokeDelta(
  strokeWidth: number,
  {weight: value, isThickenedWhenSmall, size}: Settings,
): number {
  const delta = (deltaForWeight(value) * strokeWidth) / 2;
  if (!isThickenedWhenSmall || size >= 24) {
    return delta;
  }
  const boosted = Math.max(SMALLEST_BOOST, size);
  return delta + (sizeBoost(boosted) * 24) / boosted;
}

const withDelta = (paths: ExactPath[], delta: number): ExactPath[] =>
  Math.abs(delta) > 1e-4 ? weight(paths, delta) : paths;

function layOut(
  library: IconLibrary,
  name: string,
  settings: Settings,
  delta: number,
): Layout {
  const {shapes} = library;
  const strokeWidth = strokeWidthOf(library, name);
  const {style} = settings;
  const base = baseOf(library, name, settings);
  const shape = shapeOf(library, name, base);
  const isMorphed = style === 'filled' && base === 'outline';

  let paths = rounded(library, shape, settings, settings.keepsBox);
  const mask = isMorphed ? shapes.fills[name]?.mask : undefined;
  if (mask) {
    paths = closeHoles(paths, mask);
  }
  const {d} = withDelta(paths, delta)[0];
  const parts = isMorphed
    ? partsByNesting(d)
    : partsInOrder(d, shape.holeCounts);
  const wash =
    style === 'duotone'
      ? washOf(parts, shadedHoles(library, name, settings.duotone))
      : [];
  const {ink, accent} =
    style === 'duotone' && wash.length === 0
      ? splitMarks(parts, strokeWidth)
      : {ink: parts, accent: []};
  return {parts, ink, accent, wash, base};
}

/**
 * Builds one icon. A freeform morph follows the outline in steps of at most
 * `step` units.
 */
export function buildIcon(
  library: IconLibrary,
  name: string,
  settings: Settings,
  step = GRID_STEP,
): BuiltIcon {
  const strokeWidth = strokeWidthOf(library, name);
  const {isPixel, grid, freeform} = settings;
  const delta = strokeDelta(strokeWidth, settings);
  const field = freeform && fieldOf(library, name);
  const morphed =
    freeform && field
      ? applyFreeform(library, name, settings, {field, freeform, delta, step})
      : null;
  const layout = morphed ?? layOut(library, name, settings, delta);
  const {base} = layout;
  if (isPixel) {
    const stroke = strokeWidth + 2 * delta;
    return {...drawCells(layout, grid, stroke), base, rule: 'evenodd'};
  }
  const clear = morphed?.clear ?? NO_CLEAR_LINES;
  const join = (list: readonly Part[]): string => list.map(pathOf).join('');
  return {
    ink: join(layout.ink) + clear.ink,
    accent: join(layout.accent) + clear.accent,
    wash: join(layout.wash),
    base,
    rule: morphed ? 'nonzero' : 'evenodd',
  };
}

// ---------------------------------------------------------------- freeform

/** Step along the outline for small icons, in units of the frame. */
const GRID_STEP = 0.3;
/** Drawings to keep per icon: the grid, the large icon and a sample. */
const MAX_TRACED = 3;

/** Path data that cuts the clear line out of the strokes. */
interface ClearLines {
  ink: string;
  accent: string;
}

const NO_CLEAR_LINES: ClearLines = {ink: '', accent: ''};

interface TracedPart {
  outer: Trace;
  holes: Trace[];
}

/** A drawing whose contours know their place on the centrelines. */
interface TracedIcon {
  key: string;
  layout: Layout;
  traces: Map<string, Trace>;
  /** The parts of the outline that a filled icon goes with, when needed. */
  outline: TracedPart[] | null;
}

/** The skeleton of an outline, from the stroke graph in Lab. */
function outlineSkeleton(library: IconLibrary, name: string): Skeleton {
  let skeleton = library.skeletons.get(name);
  if (!skeleton) {
    const paths = drawingPaths(library, name, 'outline');
    try {
      skeleton = skeletonOf(paths, {
        ...library.params,
        strokeWidth: library.strokeWidths?.[name] ?? 0,
      });
    } catch {
      // The graph does not fit a few uploaded solids.
      skeleton = {lines: [], nodes: [], isClean: false};
    }
    library.skeletons.set(name, skeleton);
  }
  return skeleton;
}

function fieldOf(library: IconLibrary, name: string): Field | null {
  let field = library.fields.get(name);
  if (field === undefined) {
    const skeleton = outlineSkeleton(library, name);
    field = skeleton.isClean ? prepareField(skeleton) : null;
    library.fields.set(name, field);
  }
  return field;
}

/** Whether a freeform morph can change the icon. It needs a clean stroke graph. */
export function hasField(library: IconLibrary, name: string): boolean {
  return fieldOf(library, name) !== null;
}

/** Where the centrelines go when the box of a sharp icon is kept. */
function placementOf(
  library: IconLibrary,
  name: string,
  shape: Shape,
  settings: Settings,
): Placement {
  if (!settings.keepsBox) {
    return {scale: 1, x: 0, y: 0};
  }
  const boxOf = (paths: readonly ExactPath[]) =>
    boundsOf(paths.flatMap(p => contoursOf(p.d)).flatMap(c => polygon(c)));
  const box = boxOf(shape.paths);
  const grown = boxOf(rounded(library, shape, settings, false));
  const strokeWidth = strokeWidthOf(library, name);
  // Lab keeps the stroke width, so only the box less one stroke scales.
  const scale = Math.min(
    1,
    ...[0, 1].flatMap(i => {
      const target = box[i + 2] - box[i] - strokeWidth;
      const size = grown[i + 2] - grown[i] - strokeWidth;
      return target > 0 && size > target ? [target / size] : [];
    }),
  );
  const shift = (i: number): number =>
    (box[i] + box[i + 2]) / 2 - (scale * (grown[i] + grown[i + 2])) / 2;
  return scale === 1
    ? {scale: 1, x: 0, y: 0}
    : {scale, x: shift(0), y: shift(1)};
}

interface FreeformInput {
  field: Field;
  freeform: Freeform;
  delta: number;
  step: number;
}

/** Lays an icon out and traces it, or finds that work from the last time. */
function tracedIcon(
  library: IconLibrary,
  name: string,
  settings: Settings,
  {field, delta, step}: FreeformInput,
): TracedIcon {
  const {style, duotone, sharpness, squareEnds, keepsBox} = settings;
  const base = baseOf(library, name, settings);
  const key = [
    base,
    style,
    duotone,
    sharpness,
    squareEnds,
    keepsBox,
    delta,
    step,
  ].join();
  const recent = library.traced.get(name) ?? [];
  let traced = recent.find(entry => entry.key === key);
  if (!traced) {
    const layout = layOut(library, name, settings, delta);
    const shape = shapeOf(library, name, base);
    const placement = placementOf(library, name, shape, settings);
    const contours = [layout.parts, layout.wash]
      .flat()
      .flatMap(part => [part.outer, ...part.holes]);
    const traces = new Map(
      [...new Set(contours)].map(contour => [
        contour,
        traceContour(field, polygon(contour), step, placement),
      ]),
    );
    traced = {key, layout, traces, outline: null};
  }
  library.traced.set(
    name,
    [traced, ...recent.filter(entry => entry !== traced)].slice(0, MAX_TRACED),
  );
  return traced;
}

/** The outline that a filled icon goes with, for the clear line in its strokes. */
function outlineTraces(
  library: IconLibrary,
  name: string,
  settings: Settings,
  {field, delta, step}: FreeformInput,
): TracedPart[] {
  const shape = shapeOf(library, name, 'outline');
  const placement = placementOf(library, name, shape, settings);
  const paths = rounded(library, shape, settings, settings.keepsBox);
  const trace = (contour: string): Trace =>
    traceContour(field, polygon(contour), step, placement);
  return partsInOrder(withDelta(paths, delta)[0].d, shape.holeCounts).map(
    ({outer, holes}) => ({outer: trace(outer), holes: holes.map(trace)}),
  );
}

/** The morphed icon, or null when the formulas leave it as it is. */
function applyFreeform(
  library: IconLibrary,
  name: string,
  settings: Settings,
  input: FreeformInput,
): (Layout & {clear: ClearLines}) | null {
  const {formulas, amount} = input.freeform;
  const evaluators: Evaluators = evaluatorsOf(formulas);
  const half = strokeWidthOf(library, name) / 2 + input.delta;
  const traced = tracedIcon(library, name, settings, input);
  const {layout, traces} = traced;
  const traceOf = (contour: string): Trace => {
    const trace = traces.get(contour);
    if (!trace) {
      throw new Error(`${name} has a contour without a trace`);
    }
    return trace;
  };
  let isChanged = false;
  // The parts come back in the ink or the accent, so keep each result.
  const morphed = new Map<Part, Part>();
  const bend = (contour: string, isHole: boolean): string => {
    const trace = traceOf(contour);
    const result = morphContour(trace, evaluators, amount, half, isHole);
    isChanged ||= result.isChanged;
    return result.d;
  };
  const bendAll = (parts: readonly Part[]): Part[] =>
    parts.map(part => {
      const known = morphed.get(part);
      if (known) {
        return known;
      }
      const result = {
        outer: bend(part.outer, false),
        holes: part.holes.map(hole => bend(hole, true)),
      };
      morphed.set(part, result);
      return result;
    });

  let clear = NO_CLEAR_LINES;
  if (evaluators.hasInner && !settings.isPixel) {
    const line = (trace: Trace, isHole: boolean): string =>
      innerContour(trace, evaluators, amount, half, isHole);
    const linesIn = (parts: readonly TracedPart[]): string =>
      parts
        .map(({outer, holes}) =>
          [line(outer, false), ...holes.map(hole => line(hole, true))].join(''),
        )
        .join('');
    const tracedParts = (parts: readonly Part[]): TracedPart[] =>
      parts.map(({outer, holes}) => ({
        outer: traceOf(outer),
        holes: holes.map(traceOf),
      }));
    if (settings.style === 'filled') {
      // A closed hole leaves one side of its stroke, so take both from the outline.
      traced.outline ??= outlineTraces(library, name, settings, input);
      clear = {ink: linesIn(traced.outline), accent: ''};
    } else {
      clear = {
        ink: linesIn(tracedParts(layout.ink)),
        accent: linesIn(tracedParts(layout.accent)),
      };
    }
    isChanged = true;
  }
  const result = {
    parts: bendAll(layout.parts),
    ink: bendAll(layout.ink),
    accent: bendAll(layout.accent),
    wash: bendAll(layout.wash),
    base: layout.base,
    clear,
  };
  return isChanged ? result : null;
}

function drawCells(
  icon: Record<'parts' | 'ink' | 'accent' | 'wash', readonly Part[]>,
  grid: number,
  stroke: number,
): Omit<BuiltIcon, 'base' | 'rule'> {
  const steps = 3;
  const surfaces = icon.parts.map(part => polygonsOf(part, steps));
  const {cells} = pixelate({surfaces}, {grid, stroke});
  const covered = (parts: readonly Part[]): Float32Array =>
    coverage(
      parts.map(part => polygonsOf(part, steps)),
      grid,
    );
  const draw = (test: (isInk: boolean, cell: number) => boolean): string =>
    cellsToPath(
      Array.from(cells, (cell, i) => (test(cell > 0, i) ? 1 : 0)),
      grid,
    );
  if (icon.wash.length > 0) {
    const wash = covered(icon.wash);
    return {
      ink: cellsToPath(cells, grid),
      accent: '',
      wash: draw((isInk, i) => !isInk && wash[i] > WASH_COVERAGE),
    };
  }
  if (icon.accent.length > 0) {
    const accent = covered(icon.accent);
    const ink = covered(icon.ink);
    return {
      ink: draw((isInk, i) => isInk && accent[i] <= ink[i]),
      accent: draw((isInk, i) => isInk && accent[i] > ink[i]),
      wash: '',
    };
  }
  return {ink: cellsToPath(cells, grid), accent: '', wash: ''};
}

// ------------------------------------------------------------- descriptions

/** The sharpest setting, 0 to 1, that keeps every part and hole of a drawing. */
export function sharpestSetting(
  library: IconLibrary,
  name: string,
  base: DrawnStyle,
): number {
  return 1 - (library.shapes.strokes[name]?.[base]?.sharpLimit ?? 0);
}

/** How much an icon shrinks to keep its original size: 1 is not at all. */
export function boxScale(
  library: IconLibrary,
  name: string,
  settings: Settings,
): number {
  if (!settings.keepsBox) {
    return 1;
  }
  const shape = shapeOf(library, name, baseOf(library, name, settings));
  const grown = longestSide(rounded(library, shape, settings, false));
  return Math.min(1, shape.extent / grown);
}

/** The centrelines of an outline and the points where strokes end or meet. */
export interface Centrelines {
  d: string;
  /** `degree` counts the strokes that meet: 0 is a dot, 1 a line end, 2 a bend. */
  nodes: Array<{at: Point; degree: number}>;
}

/** The middle lines and the nodes of one outline. */
export function centrelines(library: IconLibrary, name: string): Centrelines {
  const {lines, nodes} = outlineSkeleton(library, name);
  return {
    d: lines
      .map(
        ({points, ends}) =>
          `M${points.map(p => p.join(' ')).join('L')}${ends ? '' : 'Z'}`,
      )
      .join(''),
    nodes: nodes.map(({at, degree}) => ({at, degree})),
  };
}
