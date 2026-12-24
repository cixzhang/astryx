// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file rating.ts
 * @input The measures of one icon
 * @output Exports `rate`: two ratings with their reasons, `THRESHOLDS`, the
 *   numbers that decide them, and the words for both
 * @position TopoIcon playground, evaluation; the only place that judges
 *
 * Structure says whether TopoIcon found how the icon is drawn. Changes says
 * whether the icon keeps its shape at other settings.
 */

import {
  LEAST_JUMP,
  SPECK,
  type ChangeName,
  type ChangeResult,
  type Measures,
} from './measures';

/** Lengths are units of the 24 unit frame. */
export const THRESHOLDS = {
  overlapWrong: 0.9,
  overlapPartly: 0.95,
  /** One missing or extra area, in square units. */
  area: 1,
  /** How far a line may end from the node that it goes to. */
  reach: 6,
  width: 0.15,
  centreline: 0.75,
  speck: SPECK,
  jump: LEAST_JUMP,
} as const;

export const THRESHOLD_TEXT: ReadonlyArray<readonly [string, string]> = [
  ['Wrong', `The redraw matches less than ${THRESHOLDS.overlapWrong * 100}%`],
  [
    'Wrong',
    `A stroke is found where there is none, and a piece of ${THRESHOLDS.area} square unit or more is missing`,
  ],
  [
    'Wrong',
    `A stroke ends ${THRESHOLDS.reach} units or more from where it should meet others, and a piece is missing`,
  ],
  ['Partly', `The redraw matches less than ${THRESHOLDS.overlapPartly * 100}%`],
  ['Partly', `A missing or extra area of ${THRESHOLDS.area} square unit`],
  ['Partly', `A stroke width that is off by ${THRESHOLDS.width} units`],
  ['Partly', `A centreline that is off by ${THRESHOLDS.centreline} units`],
  ['Breaks', 'A part or a hole changes with weight or corners alone'],
  ['Limited', 'It changes only with both together, or only at 16px'],
  ['Limited', `A gained speck of less than ${THRESHOLDS.speck} square units`],
  ['Limited', 'Corners that cannot get fully sharp'],
  ['Limited', `A jump of ${THRESHOLDS.jump} square units in one small step`],
];

export const STRUCTURES = ['wrong', 'partly', 'right', 'solid'] as const;
export const CHANGE_RATINGS = ['breaks', 'limited', 'safe'] as const;
export type Structure = (typeof STRUCTURES)[number];
export type ChangeRating = (typeof CHANGE_RATINGS)[number];

export const RATING_LABEL: Readonly<Record<Structure | ChangeRating, string>> =
  {
    wrong: 'Wrong',
    partly: 'Partly',
    right: 'Right',
    solid: 'Solid',
    breaks: 'Breaks',
    limited: 'Limited',
    safe: 'Safe',
  };

/** One kind per sort of problem, for filters and counts. */
export const REASON_LABEL = {
  'graph-fails': 'Strokes cannot be read',
  'far-join': 'Joins strokes that do not meet',
  'solid-missing': 'Solid parts not found',
  'stroke-missing': 'Pieces of stroke not found',
  'tip-missing': 'Corner tips not found',
  'ink-extra': 'Strokes where there are none',
  overlap: 'Redraw is a little off',
  unpaired: 'Strokes with one side',
  width: 'Wrong stroke width',
  centreline: 'Centreline is off',
  change: 'Breaks at one setting',
  'mixed-change': 'Breaks at two settings together',
  small: 'Small sizes',
  speck: 'Small specks',
  'sharp-limit': 'Corners cannot get sharp',
  jump: 'Corners jump',
} as const;

export type ReasonKind = keyof typeof REASON_LABEL;
export const REASON_KINDS = Object.keys(REASON_LABEL) as ReasonKind[];

export type Cause = 'drawing' | 'topoicon';

export interface Reason {
  kind: ReasonKind;
  about: 'structure' | 'changes';
  text: string;
  cause: Cause;
  /** The setting that shows it. */
  change: ChangeName | null;
}

export const causeText = ({cause, about}: Reason): string =>
  cause === 'drawing'
    ? 'The drawing leaves no room'
    : about === 'structure'
      ? 'TopoIcon misreads it'
      : 'TopoIcon draws it wrong';

/** What a person found who checked ratings by eye. */
export const CALIBRATION =
  'In a check by eye of icons from five libraries, 5 of 44 icons marked Wrong or Partly were right, and 2 of 39 marked Right or Solid were not. All 21 marked Breaks did break, and 36 marked Safe showed no problem at one setting at a time.';

export interface Evaluation {
  name: string;
  structure: Structure;
  changes: ChangeRating;
  reasons: Reason[];
  measures: Measures;
}

/** The changes that alter weight or corners, not both. */
const SINGLE: ReadonlySet<ChangeName> = new Set([
  'light',
  'heavy',
  'round',
  'sharp',
]);

const amount = (n: number, one: string, many = `${one}s`): string =>
  n === 1 ? `a ${one}` : `${n} ${many}`;

// --------------------------------------------------------------- structure

function rateStructure(measures: Measures): {
  structure: Structure;
  reasons: Reason[];
} {
  const T = THRESHOLDS;
  const {overlap, unpaired, widthFound, widthGiven} = measures;
  const reasons: Reason[] = [];
  const add = (kind: ReasonKind, text: string): void => {
    reasons.push({
      kind,
      text,
      about: 'structure',
      cause: 'topoicon',
      change: null,
    });
  };
  if (overlap === null || unpaired === null) {
    add('graph-fails', 'its strokes cannot be read');
    return {structure: 'wrong', reasons};
  }
  const missing = measures.missing.filter(({area}) => area >= T.area);
  const extra = measures.extra.filter(({area}) => area >= T.area).length;
  const count = (kind: string): number =>
    missing.filter(area => area.kind === kind).length;
  const [solids, strokes, tips] = ['solid', 'stroke', 'tip'].map(count);
  const isFarJoin = measures.reach >= T.reach && missing.length > 0;
  if (isFarJoin) {
    add('far-join', 'joins strokes that do not meet');
  }
  if (solids) {
    add('solid-missing', `${amount(solids, 'solid part')} not found`);
  }
  if (strokes) {
    add(
      'stroke-missing',
      `${amount(strokes, 'piece of stroke', 'pieces of stroke')} not found`,
    );
  }
  if (extra) {
    add('ink-extra', `finds ${amount(extra, 'stroke')} where there is none`);
  }
  if (tips) {
    add(
      'tip-missing',
      `${amount(tips, 'corner tip or short end', 'corner tips or short ends')} not found`,
    );
  }
  if (!reasons.length && overlap < T.overlapPartly) {
    add('overlap', `the redraw matches only ${Math.round(overlap * 100)}%`);
  }
  if (unpaired) {
    add('unpaired', `${amount(unpaired, 'stroke')} with only one side`);
  }
  if (
    widthFound !== null &&
    widthGiven !== null &&
    Math.abs(widthFound - widthGiven) > T.width
  ) {
    add(
      'width',
      `the stroke looks ${widthFound.toFixed(2)} wide, not ${widthGiven.toFixed(2)}`,
    );
  }
  const largest = measures.centreline?.largest ?? 0;
  if (largest > T.centreline) {
    add('centreline', `the centreline is off by ${largest.toFixed(1)} units`);
  }
  const isWrong =
    isFarJoin || overlap < T.overlapWrong || (extra > 0 && missing.length > 0);
  return {
    structure: isWrong
      ? 'wrong'
      : reasons.length
        ? 'partly'
        : measures.strokeShare
          ? 'right'
          : 'solid',
    reasons,
  };
}

// ----------------------------------------------------------------- changes

function describeChange({change, parts, holes, isSpeck}: ChangeResult): string {
  const isSmall = change === 'small at 16px';
  const when = isSmall ? 'at 16px' : `when ${change}`;
  if (parts === null || holes === null) {
    return `cannot be drawn ${when}`;
  }
  if (isSpeck) {
    return `leaves ${amount(parts + holes, 'small speck')} ${when}`;
  }
  if (isSmall && (parts < 0 || holes > 0)) {
    return 'gaps close at 16px';
  }
  const say = (n: number, one: string): string =>
    (n && `${n < 0 ? 'loses' : 'gains'} ${amount(Math.abs(n), one)}`) || '';
  return `${[say(parts, 'part'), say(holes, 'hole')].filter(Boolean).join(' and ')} ${when}`;
}

function kindOf({change, isSpeck}: ChangeResult): ReasonKind {
  return isSpeck
    ? 'speck'
    : change === 'small at 16px'
      ? 'small'
      : SINGLE.has(change)
        ? 'change'
        : 'mixed-change';
}

function rateChanges({broken, sharpest, jump}: Measures): {
  changes: ChangeRating;
  reasons: Reason[];
} {
  const reasons = broken.map((result): Reason => ({
    kind: kindOf(result),
    about: 'changes',
    text: describeChange(result),
    cause: result.isDrawing ? 'drawing' : 'topoicon',
    change: result.change,
  }));
  const add = (kind: ReasonKind, text: string): void => {
    reasons.push({
      kind,
      about: 'changes',
      text,
      cause: 'topoicon',
      change: null,
    });
  };
  if (sharpest < 1) {
    add('sharp-limit', `corners stop at ${Math.round(sharpest * 100)}% sharp`);
  }
  if (jump && jump.area >= THRESHOLDS.jump) {
    const at = Math.round(Math.abs(jump.sharpness) * 100);
    add(
      'jump',
      at
        ? `corners jump at ${at}% ${jump.sharpness < 0 ? 'rounder' : 'sharper'}`
        : 'corners jump as soon as they change',
    );
  }
  const order = (reason: Reason): number => REASON_KINDS.indexOf(reason.kind);
  reasons.sort((a, b) => order(a) - order(b));
  return {
    changes: reasons.some(({kind}) => kind === 'change')
      ? 'breaks'
      : reasons.length
        ? 'limited'
        : 'safe',
    reasons,
  };
}

export function rate(name: string, measures: Measures): Evaluation {
  const {structure, reasons} = rateStructure(measures);
  const later = rateChanges(measures);
  return {
    name,
    structure,
    changes: later.changes,
    reasons: [...reasons, ...later.reasons],
    measures,
  };
}

/** The worst icons first: by structure, then by changes, then by redraw. */
export const worstFirst = (a: Evaluation, b: Evaluation): number =>
  STRUCTURES.indexOf(a.structure) - STRUCTURES.indexOf(b.structure) ||
  CHANGE_RATINGS.indexOf(a.changes) - CHANGE_RATINGS.indexOf(b.changes) ||
  (a.measures.overlap ?? 0) - (b.measures.overlap ?? 0) ||
  a.name.localeCompare(b.name, 'en', {numeric: true});
