// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file report.ts
 * @input Evaluated icons
 * @output Exports `reportOf`, a report as plain data, its JSON and CSV text,
 *   and `readReport`, which checks a report file
 * @position TopoIcon playground, evaluation; the page saves and opens the files
 *
 * A report file can come from anywhere, so nothing in it is used unchecked.
 */

import {CHANGES} from './measures';
import {
  CHANGE_RATINGS,
  REASON_KINDS,
  STRUCTURES,
  THRESHOLDS,
  type Cause,
  type ChangeRating,
  type Evaluation,
  type ReasonKind,
  type Structure,
} from './rating';

const FORMAT = 'topoicon-evaluation';
const VERSION = 1;
export const MOST_REPORT_BYTES = 20_000_000;
const MOST_ICONS = 5000;
const MOST_REASONS = 40;
const MOST_TEXT = 300;

const NUMBERS = [
  'redrawMatch',
  'missingArea',
  'extraArea',
  'joinReach',
  'oneSidedStrokes',
  'widthFound',
  'widthGiven',
  'centrelineLargest',
  'centrelineMean',
  'strokeShare',
  'ends',
  'bends',
  'junctions',
  'dots',
  'solids',
  'sharpest',
  'jumpArea',
  'jumpAt',
  'filledMatch',
  'bytes',
] as const;

export interface ReportReason {
  kind: ReasonKind;
  text: string;
  cause: Cause;
}

export type ReportIcon = {
  name: string;
  structure: Structure;
  changes: ChangeRating;
  /** Whether the parts and holes agree with the strokes. */
  addsUp: boolean | null;
  reasons: ReportReason[];
} & Record<(typeof NUMBERS)[number], number | null>;

export interface Report {
  label: string;
  /** When it was made, as an ISO date. */
  made: string;
  /** The thresholds and the changes that were tried, as JSON text. */
  settings: string;
  icons: ReportIcon[];
}

const SETTINGS = JSON.stringify({thresholds: THRESHOLDS, changes: CHANGES});

export function reportIconOf(evaluation: Evaluation): ReportIcon {
  const {name, structure, changes, reasons, measures: m} = evaluation;
  const sum = (list: ReadonlyArray<{area: number}>): number =>
    Math.round(list.reduce((total, {area}) => total + area, 0) * 100) / 100;
  return {
    name,
    structure,
    changes,
    reasons: reasons.map(({kind, text, cause}) => ({kind, text, cause})),
    addsUp: m.isEulerRight,
    redrawMatch: m.overlap,
    missingArea: sum(m.missing),
    extraArea: sum(m.extra),
    joinReach: m.reach,
    oneSidedStrokes: m.unpaired,
    widthFound: m.widthFound,
    widthGiven: m.widthGiven,
    centrelineLargest: m.centreline?.largest ?? null,
    centrelineMean: m.centreline?.mean ?? null,
    strokeShare: m.strokeShare,
    ends: m.nodes.end,
    bends: m.nodes.bend,
    junctions: m.nodes.junction,
    dots: m.nodes.dot,
    solids: m.nodes.solid,
    sharpest: m.sharpest,
    jumpArea: m.jump?.area ?? null,
    jumpAt: m.jump?.sharpness ?? null,
    filledMatch: m.fillOverlap,
    bytes: m.bytes,
  };
}

export const reportOf = (
  label: string,
  icons: readonly Evaluation[],
): Report => ({
  label,
  made: new Date().toISOString(),
  settings: SETTINGS,
  icons: icons.map(reportIconOf),
});

export function reportJson({label, made, settings, icons}: Report): string {
  const file = {
    format: FORMAT,
    version: VERSION,
    label,
    made,
    settings: JSON.parse(settings),
    icons,
  };
  return JSON.stringify(file, null, 1);
}

/** One field. A spreadsheet must not run a name as a formula. */
function csvField(value: string | number | boolean | null): string {
  if (typeof value !== 'string') {
    return String(value ?? '');
  }
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function reportCsv({icons}: Report): string {
  const rows = icons.map(icon => [
    icon.name,
    icon.structure,
    icon.changes,
    icon.reasons.map(({text}) => text).join('; '),
    icon.addsUp,
    ...NUMBERS.map(key => icon[key]),
  ]);
  return [
    ['name', 'structure', 'changes', 'reasons', 'addsUp', ...NUMBERS],
    ...rows,
  ]
    .map(row => `${row.map(csvField).join(',')}\r\n`)
    .join('');
}

// -------------------------------------------------------------------- read

function check(isRight: boolean, problem: string): asserts isRight {
  if (!isRight) {
    throw new Error(problem);
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MOST_TEXT;

const isOneOf = <T extends string>(
  options: readonly T[],
  value: unknown,
): value is T => options.some(option => option === value);

const DAMAGED = 'An icon in this report is damaged';

function readReason(value: unknown): ReportReason {
  check(isRecord(value), DAMAGED);
  const {kind, text, cause} = value;
  check(
    isOneOf(REASON_KINDS, kind) &&
      isText(text) &&
      isOneOf(['drawing', 'topoicon'], cause),
    DAMAGED,
  );
  return {kind, text, cause};
}

function readIcon(value: unknown): ReportIcon {
  check(isRecord(value), DAMAGED);
  const {name, structure, changes, reasons, addsUp} = value;
  check(
    isText(name) &&
      isOneOf(STRUCTURES, structure) &&
      isOneOf(CHANGE_RATINGS, changes) &&
      (addsUp === null || typeof addsUp === 'boolean') &&
      Array.isArray(reasons) &&
      reasons.length <= MOST_REASONS,
    DAMAGED,
  );
  const numbers = NUMBERS.map(key => {
    const number = value[key];
    check(
      number === null || (typeof number === 'number' && isFinite(number)),
      DAMAGED,
    );
    return [key, number] as const;
  });
  return {
    name,
    structure,
    changes,
    addsUp,
    reasons: reasons.map(readReason),
    ...(Object.fromEntries(numbers) as Record<
      (typeof NUMBERS)[number],
      number | null
    >),
  };
}

/** Reads the JSON text of a report. The error says what is wrong with it. */
export function readReport(text: string): Report {
  check(text.length <= MOST_REPORT_BYTES, 'This report is too large');
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    file = null;
  }
  check(
    isRecord(file) && file.format === FORMAT,
    'This is not a TopoIcon report',
  );
  check(
    file.version === VERSION,
    'This report has a version that this page cannot read',
  );
  const {label, made, settings, icons} = file;
  check(
    isText(label) &&
      isText(made) &&
      !Number.isNaN(Date.parse(made)) &&
      isRecord(settings) &&
      Array.isArray(icons),
    'This report is damaged',
  );
  check(icons.length <= MOST_ICONS, 'This report has too many icons');
  return {
    label,
    made,
    settings: JSON.stringify(settings),
    icons: icons.map(readIcon),
  };
}
