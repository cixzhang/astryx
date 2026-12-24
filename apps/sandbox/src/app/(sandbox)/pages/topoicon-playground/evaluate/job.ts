// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file job.ts
 * @input One icon of a library
 * @output Exports `jobOf`, the icon as plain data for a worker, and `runJob`,
 *   its evaluation
 * @position TopoIcon playground, evaluation; both sides of evaluate.worker.ts
 */

import type {RoundnessData} from '../../../../../../../../packages/lab/src/topoicon/generate/roundness';
import type {FillMatch, IconLibrary} from '../engine';
import {givenWidth} from '../skeleton';
import type {PackedDrawing} from '../upload/encodeModel';
import type {SvgDrawing} from '../upload/readSvg';
import {addDrawing, emptyLibrary} from '../upload/uploadedLibrary';
import {measureIcon} from './measures';
import {rate, type Evaluation} from './rating';
import {truthOf} from './truth';

export interface EvaluationJob {
  name: string;
  drawing: PackedDrawing;
  /** What the numbers of the drawing are divided by. */
  quant: number;
  strokes: RoundnessData | null;
  fill: FillMatch | null;
  /** The stroke width of the library, and of this icon where it is known. */
  strokeWidth: number;
  ownWidth: number | null;
  /** The SVG file, which knows the true strokes. */
  source: SvgDrawing | null;
}

/** Null when the icon has no outline drawing. */
export function jobOf(
  library: IconLibrary,
  name: string,
  source: SvgDrawing | null = null,
): EvaluationJob | null {
  const {model, shapes, strokeWidth} = library;
  const outline = model.icons[name]?.variants.outline;
  if (!outline || !('surfaces' in outline)) {
    return null;
  }
  return {
    name,
    quant: model.quant,
    drawing: {
      surfaces: outline.surfaces.map(({outer, holes, depth}) => ({
        outer: model.loops[outer],
        holes: holes.map(hole => model.loops[hole]),
        depth: depth ?? 0,
      })),
    },
    strokes: shapes.strokes[name]?.outline ?? null,
    fill: shapes.fills[name] ?? null,
    strokeWidth,
    ownWidth: givenWidth(library, name),
    source,
  };
}

export function runJob(job: EvaluationJob): Evaluation {
  const {name, drawing, strokes, fill, strokeWidth, ownWidth, source} = job;
  const library = emptyLibrary(strokeWidth);
  library.model.quant = job.quant;
  addDrawing(library, name, 'outline', drawing);
  library.names.push(name);
  library.shapes.strokes[name] = strokes ? {outline: strokes} : {};
  if (fill) {
    library.shapes.fills[name] = fill;
  }
  if (ownWidth !== null) {
    library.strokeWidths[name] = ownWidth;
  }
  const truth = source ? truthOf(source) : {strokeWidth: ownWidth, lines: null};
  return rate(name, measureIcon(library, name, truth).measures);
}
