// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file svgFile.ts
 * @input One icon and the settings of the page
 * @output Exports `svgFile`: the icon as a plain SVG file, or null when the
 *   settings leave nothing of it
 * @position TopoIcon playground, download; also the text that Copy SVG gives
 *
 * The file has one colour, `currentColor`. The second colour of the page is
 * the same colour, see-through.
 */

import {buildIcon, type IconLibrary, type Settings} from '../engine';

const WASH_OPACITY = 0.3;
const ACCENT_OPACITY = 0.5;

export function svgFile(
  library: IconLibrary,
  name: string,
  settings: Settings,
): string | null {
  const {ink, accent, wash} = buildIcon(library, name, settings);
  if (!ink && !accent && !wash) {
    return null;
  }
  const {size, isPixel} = settings;
  const path = (d: string, extra = ''): string =>
    d && `<path${extra} d="${d}"/>`;
  // As on the page, a thin stroke closes the hairline between area and border.
  const seam = isPixel ? '' : ' stroke="currentColor" stroke-width=".3"';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd"${isPixel ? ' shape-rendering="crispEdges"' : ''}>`,
    path(wash, ` opacity="${WASH_OPACITY}"${seam}`),
    path(ink),
    path(accent, ` opacity="${ACCENT_OPACITY}"`),
    '</svg>',
  ].join('');
}
