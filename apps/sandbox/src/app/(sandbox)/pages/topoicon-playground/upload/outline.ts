// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file outline.ts
 * @input The painted shapes of one file and the pathkit-wasm module
 * @output Exports `outlineOf`: one even-odd outline of all the ink, in the 24
 *   unit frame, and `strokeWidthIn`
 * @position TopoIcon playground upload; runs in the worker
 *
 * Skia turns each stroke into an outline and joins it with the fills. Its
 * curve and join tolerances are absolute, so it works on an enlarged drawing.
 */

import type {PathKit, SkPath} from 'pathkit-wasm';
import {
  parse,
  pointAt,
  type Segment,
} from '../../../../../../../../packages/lab/src/topoicon/generate/modulate';
import type {
  ExactPath,
  Point,
} from '../../../../../../../../packages/lab/src/topoicon/format/types';
import {rasterize} from '../precompute';
import {mergeCurves} from './mergeCurves';
import {LIMITS, type Matrix, type Shape, type SvgDrawing} from './readSvg';

/** Enlargements to try. Another one can help where joining the shapes fails. */
const SCALES = [64, 47, 101, 55, 80, 32];
/**
 * The result is compared with the shapes on a grid of `CELLS`². In 13,000 real
 * icons a right result differs in 26 cells at most, a wrong one in 84 or more.
 */
const CELLS = 768;
const MOST_DIFFERENT = 32;
const FLAT = 0.002;
/** Lines for one curve. A curve across the whole frame needs about 100. */
const MOST_LINES = 200;
/** Ink this far outside the frame is not cut off. */
const OVERHANG = 0.02;

const round3 = (v: number): number => Math.round(v * 1000) / 1000 || 0;

/** What Skia may return for one drawing. A usual icon has under 300 segments. */
const MOST_OUTPUT = {characters: 4_000_000, segments: 50_000};
/** The memory that the wasm module may take. A usual icon needs 16 MB. */
const MOST_MEMORY = 256 * 1024 * 1024;

/**
 * Caps the memory of every wasm module in this thread. pathkit-wasm asks for
 * more through this method only, and reports a failure when it gets none.
 */
export function limitMemory(most = MOST_MEMORY): void {
  const {prototype} = WebAssembly.Memory;
  const {grow} = prototype;
  prototype.grow = function (this: WebAssembly.Memory, pages: number) {
    if (this.buffer.byteLength + pages * 65_536 > most) {
      throw new RangeError('The drawing needs too much memory');
    }
    return grow.call(this, pages);
  };
}

const growthOf = ([a, b, c, d]: Matrix): number =>
  Math.sqrt(Math.abs(a * d - b * c));

/** The stroke width that most shapes have, in frame units. */
export function strokeWidthIn({shapes}: SvgDrawing): number | null {
  const counts = new Map<number, number>();
  for (const {stroke, matrix} of shapes) {
    if (stroke) {
      const width = round3(stroke.width * growthOf(matrix));
      counts.set(width, (counts.get(width) ?? 0) + 1);
    }
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  return most?.[0] || null;
}

const pointsOf = (s: Segment): Point[] =>
  s.kind === 'C'
    ? [s.c1, s.c2, s.end]
    : s.kind === 'Q'
      ? [s.c1, s.end]
      : s.kind === 'Z'
        ? []
        : [s.end];

const write = (s: Segment): string =>
  s.kind + pointsOf(s).flat().map(round3).join(' ');

/** The segments of `path`, divided by `scale`. Throws for output that is not a drawing. */
function segmentsOf(path: SkPath, scale: number): Segment[] {
  const k = 1 / scale;
  const text = path.toSVGString();
  // Skia returns lines and curves only, so a scale fits every number.
  if (
    text.length > MOST_OUTPUT.characters ||
    !/^[-+.\deMLQCZ, ]*$/.test(text)
  ) {
    throw new RangeError('Skia returned something else than an outline');
  }
  const segments = parse(text);
  const isInReach = (p: Point): boolean =>
    p.every(v => Math.abs(v) * k <= 2 * LIMITS.reach);
  if (
    segments.length > MOST_OUTPUT.segments ||
    !segments.every(s => pointsOf(s).every(isInReach))
  ) {
    throw new RangeError('Skia returned an outline that is out of range');
  }
  return segments.map(s => {
    const small = ([x, y]: Point): Point => [x * k, y * k];
    const ends = {p0: small(s.p0), end: small(s.end)};
    return s.kind === 'C'
      ? {...s, ...ends, c1: small(s.c1), c2: small(s.c2)}
      : s.kind === 'Q'
        ? {...s, ...ends, c1: small(s.c1)}
        : {...s, ...ends};
  });
}

function strokeOutline(
  kit: PathKit,
  {d, matrix, stroke}: Shape,
  scale: number,
): SkPath | null {
  const path = kit.FromSVGString(d);
  if (!path || !stroke) {
    return path;
  }
  // A stroke bends with the matrix of its shape, so it is made before it.
  const enlarged = scale * growthOf(matrix);
  if (!enlarged) {
    path.delete();
    return null;
  }
  path.transform(enlarged, 0, 0, 0, enlarged, 0, 0, 0, 1);
  const isMade = path.stroke({
    width: stroke.width * enlarged,
    cap: kit.StrokeCap[stroke.cap.toUpperCase() as 'BUTT'],
    join: kit.StrokeJoin[stroke.join.toUpperCase() as 'MITER'],
    miter_limit: stroke.miterLimit,
  });
  if (!isMade) {
    path.delete();
    return null;
  }
  path.setFillType(kit.FillType.WINDING);
  place(path, matrix, scale, enlarged);
  return path;
}

function place(
  path: SkPath,
  [a, b, c, d, e, f]: Matrix,
  scale: number,
  drawnAt: number,
): void {
  const k = scale / drawnAt;
  path.transform(a * k, c * k, e * scale, b * k, d * k, f * scale, 0, 0, 1);
}

function fillOutline(
  kit: PathKit,
  {d, matrix, fill}: Shape,
  scale: number,
): SkPath | null {
  const path = kit.FromSVGString(d);
  if (path) {
    path.setFillType(
      fill === 'evenodd' ? kit.FillType.EVENODD : kit.FillType.WINDING,
    );
    place(path, matrix, scale, 1);
  }
  return path;
}

/** Lines within `FLAT` of a curve. The lines for the page are not so near. */
function flattenFinely(s: Segment): Point[] {
  const points = [s.p0, ...pointsOf(s)];
  const bend = points
    .slice(2)
    .map((p, i) =>
      Math.hypot(
        points[i][0] - 2 * points[i + 1][0] + p[0],
        points[i][1] - 2 * points[i + 1][1] + p[1],
      ),
    );
  const degree = points.length - 1;
  const count = Math.min(
    MOST_LINES,
    Math.ceil(
      Math.sqrt((degree * (degree - 1) * Math.max(0, ...bend)) / (8 * FLAT)),
    ),
  );
  return count < 2
    ? [s.end]
    : Array.from({length: count}, (_, i) => pointAt(s, (i + 1) / count));
}

const sample = (paths: readonly ExactPath[]): Uint8Array =>
  rasterize(paths, CELLS, flattenFinely);

const NEAR = [-CELLS, 0, CELLS].flatMap(row => [row - 1, row, row + 1]);

const isNear = (ink: number, cells: Uint8Array, i: number): boolean =>
  NEAR.some(step => cells[i + step] === ink);

/**
 * Whether two samplings agree, except along edges: there the other sampling
 * has the same value next to it.
 */
function hasSameInk(a: Uint8Array, b: Uint8Array): boolean {
  let different = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i] && !(isNear(a[i], b, i) && isNear(b[i], a, i))) {
      different++;
    }
  }
  return different <= MOST_DIFFERENT;
}

function join(
  kit: PathKit,
  {shapes, frame}: SvgDrawing,
  scale: number,
): string | null {
  const made: SkPath[] = [];
  const keep = (path: SkPath | null): SkPath | null => {
    if (path) {
      made.push(path);
    }
    return path;
  };
  try {
    const ink = kit.NewPath();
    made.push(ink);
    const painted: ExactPath[] = [];
    for (const shape of shapes) {
      const outlines = [
        ...(shape.fill ? [keep(fillOutline(kit, shape, scale))] : []),
        ...(shape.stroke ? [keep(strokeOutline(kit, shape, scale))] : []),
      ];
      for (const [i, outline] of outlines.entries()) {
        if (!outline) {
          return null;
        }
        const isStroke = !shape.fill || i === 1;
        painted.push({
          // A fill closes each contour, also where the file does not.
          d: segmentsOf(outline, scale)
            .map(write)
            .join('')
            .replace(/(?!^)M|$/g, 'Z$&'),
          rule: isStroke ? 'nonzero' : (shape.fill ?? 'nonzero'),
        });
        if (!ink.op(outline, kit.PathOp.UNION)) {
          return null;
        }
      }
    }
    if (!ink.simplify()) {
      return null;
    }
    const [x, y, width, height] = frame;
    const box = ink.computeTightBounds();
    const isOutside =
      box.fLeft < (x - OVERHANG) * scale ||
      box.fTop < (y - OVERHANG) * scale ||
      box.fRight > (x + width + OVERHANG) * scale ||
      box.fBottom > (y + height + OVERHANG) * scale;
    const window: ExactPath = {
      rule: 'evenodd',
      d: `M${x} ${y}L${x + width} ${y}L${x + width} ${y + height}L${x} ${y + height}Z`,
    };
    if (isOutside) {
      const cut = kit.NewPath();
      made.push(cut);
      cut.rect(x * scale, y * scale, width * scale, height * scale);
      if (!ink.op(cut, kit.PathOp.INTERSECT)) {
        return null;
      }
    }
    const d = mergeCurves(segmentsOf(ink, scale))
      .map(contour => {
        const [x0, y0] = contour[0].p0.map(round3);
        return `M${x0} ${y0}${contour.map(write).join('')}Z`;
      })
      .join('');
    // Joining can fail without an error, so the ink is compared.
    const expected = sample(painted);
    if (isOutside) {
      const inWindow = sample([window]);
      expected.forEach((v, i) => (expected[i] = v & inWindow[i]));
    }
    const drawn = sample([{d, rule: 'evenodd'}]);
    return hasSameInk(expected, drawn) ? d : null;
  } finally {
    made.forEach(path => path.delete());
  }
}

/** The ink of a drawing as one even-odd path, or null when Skia cannot join it. */
export function outlineOf(kit: PathKit, drawing: SvgDrawing): string | null {
  for (const scale of SCALES) {
    const d = join(kit, drawing, scale);
    if (d) {
      return d;
    }
  }
  return null;
}
