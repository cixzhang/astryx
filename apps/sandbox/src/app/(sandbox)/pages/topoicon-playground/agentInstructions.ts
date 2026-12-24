// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file agentInstructions.ts
 * @input The tables of the formula language, the variables and the file limits
 * @output Exports `agentInstructions`: plain text for a coding agent, and the
 *   patterns that it shows
 * @position TopoIcon playground; copied by a button in MorphControls.tsx
 *
 * The lists come from the tables that the code uses, so they cannot drift.
 */

import {GRID} from '../../../../../../../packages/lab/src/topoicon/generate/geometry';
import {FUNCTION_HELP, OPERATOR_NAMES} from './formula';
import {
  FAR,
  MAX_INNER,
  MAX_WIDTH,
  NO_CHANGE,
  VARIABLES,
  type Formulas,
} from './freeform';
import {FORMAT_VERSION, LIMITS, writeMorphFile} from './morphFiles';
import {HAND_DRAWN} from './morphs';

const SOURCE = 'apps/sandbox/src/app/(sandbox)/pages/topoicon-playground/';
const ON_GITHUB = `https://github.com/meta/astryx/blob/main/${SOURCE.replace('(', '%28').replace(')', '%29')}`;
const FILES: ReadonlyArray<readonly [string, string]> = [
  ['formula.ts', 'the formula parser and its functions'],
  ['freeform.ts', 'the variables and how the four results are used'],
  ['morphs.ts', 'the ready-made morph, which is the example above'],
  ['morphFiles.ts', 'the check of a morph file'],
];

/** What each formula gives. The value that changes nothing is added below. */
const RESULTS: Readonly<Record<keyof Formulas, string>> = {
  width: `stroke width as a factor: 0 hides the line, 2 is twice as wide. Kept from 0 to ${MAX_WIDTH}.`,
  inner: `width of a clear line inside the stroke, as a share of the stroke. Kept from 0 to ${MAX_INNER}. Pixel icons leave it out.`,
  moveX: 'move across, in grid units. Right is positive.',
  moveY: 'move down, in grid units. Down is positive.',
};

export const PATTERNS: ReadonlyArray<readonly [string, string]> = [
  ['mix(1, 0.5, amount)', 'fade from as drawn to half as wide'],
  ['order < amount ? 1 : 0', 'draw the icon on as the amount grows'],
  ['end < 3 ? 1 + amount : 1', 'widen the last 3 units of open lines'],
  ['branch < half + 2 * amount ? 0 : 1', 'leave a gap where lines branch off'],
  ['(12 - y) * 0.4 * amount', 'as moveX: lean the icon around its middle'],
  [
    'amount * noise(y * 0.1 + seed)',
    'as moveX: a slow wave that differs between icons',
  ],
  [
    'amount * sideX * sin(180 * t)',
    'as moveX, with sideY as moveY: bow each line to one side while its ends stay',
  ],
  [
    'random(line * 7 + seed) - 0.5',
    'as a factor: another value for every line, half of them negative',
  ],
];

const list = (rows: ReadonlyArray<readonly [string, string]>): string =>
  rows.map(([name, meaning]) => `- ${name}: ${meaning}`).join('\n');

export function agentInstructions(pageUrl: string): string {
  const results = Object.entries(RESULTS).map(
    ([key, meaning]) =>
      [
        key,
        `${meaning} ${NO_CHANGE[key as keyof Formulas]} changes nothing.`,
      ] as const,
  );
  return `# Write a freeform morph for the TopoIcon playground

A freeform morph changes line icons with four formulas. Every point of an icon's outline belongs to the nearest point of the centrelines of its strokes. For that place the formulas give the stroke width, the width of a clear line inside the stroke, and how far the place moves. The same formulas run on every icon, so write them for icons in general, not for one icon.

Your result is one JSON file.

## File format

${writeMorphFile(HAND_DRAWN)}
- version: always ${FORMAT_VERSION}.
- name: 1 to ${LIMITS.name} characters on one line.
- about: one line that says what the morph does, at most ${LIMITS.about} characters. It can be empty.
- amount: a number from 0 to 1. The slider starts there. People can move it or play it from 0 to 1 and back.
- formulas: all four are needed, each as text.

For more than one morph, use {"version": ${FORMAT_VERSION}, "morphs": [ ... ]}, where each morph has the fields above without version. Other fields are errors.

## What each formula gives

${list(results)}

## Variables

The frame is ${GRID} by ${GRID} units, with x to the right and y down. Lengths are in these units and angles in degrees.

${list(Object.entries(VARIABLES))}

## Functions

${list(FUNCTION_HELP.map(({call, meaning}) => [call, meaning]))}

## Operators

${OPERATOR_NAMES.join('  ')}, a minus sign in front of a value, parentheses, and a condition: test ? yes : no.
True is 1 and false is 0. Numbers look like 2, 0.5 or .5.
There is nothing else: no powers, no ==, no !, no %, no variables of your own, no text and no JavaScript.

## Patterns that work

${list(PATTERNS)}

## Limits and advice

- A formula has at most ${LIMITS.formula} characters, a file at most ${LIMITS.fileSize / 1000} KB, and the page holds at most ${LIMITS.morphs} uploaded morphs.
- Use amount, so that the slider and Play do something. Let 0 give the icon as drawn, unless the morph draws the icon on.
- A width that jumps can leave small spikes. smooth() and mix() avoid that.
- end, join and branch are ${FAR} where the icon has no such place, so test that they are small, not large.
- An icon whose strokes could not be told apart stays as drawn.

## Try it

Open ${pageUrl}, go to "Freeform morphs", and choose the file under "Upload morphs". The page also takes a file that is dropped there. The morph gets its own button and is shown at once. A file with the same name in it replaces the earlier morph, so change the file and load it again. The page names the file and the field of each error. Uploaded morphs last until the page reloads.

## Source

These files are in the repository meta/astryx, under ${SOURCE}

${list(FILES.map(([file, meaning]) => [file, `${meaning}. ${ON_GITHUB}${file}`]))}
`;
}
