// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file truth.ts
 * @input The painted shapes of one SVG file
 * @output Exports `truthOf`: its stroke width and the middle lines of its strokes
 * @position TopoIcon playground, evaluation; what the graph should find
 */

import type {
  Loop,
  Point,
} from '../../../../../../../../packages/lab/src/topoicon/format/types';
import {
  parse,
  pointAt,
  type ArcSegment,
} from '../../../../../../../../packages/lab/src/topoicon/generate/modulate';
import {
  along,
  distance,
  sub,
} from '../../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {strokeWidthIn} from '../upload/outline';
import type {SvgDrawing} from '../upload/readSvg';
import type {Truth} from './measures';

/** Space between two points of a line, in units. */
const STEP = 0.25;

/** Lab's `pointAt` takes circular arcs only, so make the ellipse a circle. */
function ellipseAt(s: ArcSegment): (t: number) => Point {
  const {rx, ry, rot} = s.arc;
  if (!rx || !ry) {
    return t => along(s.p0, sub(s.end, s.p0), t);
  }
  const [cos, sin] = [
    Math.cos((rot * Math.PI) / 180),
    Math.sin((rot * Math.PI) / 180),
  ];
  const toCircle = ([x, y]: Point): Point => [
    cos * x + sin * y,
    ((cos * y - sin * x) * rx) / ry,
  ];
  const circle: ArcSegment = {
    ...s,
    p0: toCircle(s.p0),
    end: toCircle(s.end),
    arc: {...s.arc, ry: rx, rot: 0},
  };
  return t => {
    const [x, v] = pointAt(circle, t);
    const y = (v * ry) / rx;
    return [cos * x - sin * y, sin * x + cos * y];
  };
}

export function truthOf(drawing: SvgDrawing): Truth {
  const lines = drawing.shapes.flatMap(({d, matrix, stroke}): Loop[] => {
    if (!stroke) {
      return [];
    }
    const [a, b, c, dd, e, f] = matrix;
    const place = ([x, y]: Point): Point => [
      a * x + c * y + e,
      b * x + dd * y + f,
    ];
    const found: Loop[] = [];
    for (const s of parse(d)) {
      if (s.kind === 'M') {
        found.push([place(s.end)]);
        continue;
      }
      const line = found[found.length - 1];
      const drawn =
        s.kind === 'A' ? ellipseAt(s) : (t: number) => pointAt(s, t);
      const at = (t: number): Point =>
        place(
          s.kind === 'Z'
            ? [
                s.p0[0] + (s.end[0] - s.p0[0]) * t,
                s.p0[1] + (s.end[1] - s.p0[1]) * t,
              ]
            : drawn(t),
        );
      const span = [0.25, 0.5, 0.75, 1].reduce(
        (sum, t) => sum + distance(at(t - 0.25), at(t)),
        0,
      );
      const steps = Math.max(1, Math.ceil(span / STEP));
      for (let i = 1; i <= steps; i++) {
        line.push(at(i / steps));
      }
    }
    return found;
  });
  return {
    strokeWidth: strokeWidthIn(drawing),
    lines: lines.length ? lines : null,
  };
}
