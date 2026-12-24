// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file summary.ts
 * @input The icons of a report
 * @output Exports `summaryOf`: counts per rating, the share that passes each
 *   measure, the most common reasons and their causes; and `ratingChanges`,
 *   the icons that two reports rate differently
 * @position TopoIcon playground, evaluation; read by EvaluateView.tsx and
 *   ComparePanel.tsx
 */

import {
  CHANGE_RATINGS,
  REASON_KINDS,
  STRUCTURES,
  THRESHOLDS,
  type Cause,
  type ChangeRating,
  type ReasonKind,
  type Structure,
} from './rating';
import type {ReportIcon} from './report';

/** A filled drawing that follows from the outline, by eye. */
export const FILLED_MATCH = 0.9;

export interface Share {
  label: string;
  passed: number;
  /** The icons that the measure applies to. */
  total: number;
}

export interface Summary {
  total: number;
  structure: Record<Structure, number>;
  changes: Record<ChangeRating, number>;
  shares: Share[];
  /** Icons per reason, the most common first. */
  reasons: Array<{kind: ReasonKind; count: number}>;
  /** Problems per cause. A reason counts once for each icon. */
  causes: Record<Cause, number>;
}

const without =
  (...kinds: ReasonKind[]) =>
  ({reasons}: ReportIcon): boolean =>
    !reasons.some(({kind}) => kinds.includes(kind));

const isKnown = (value: unknown): boolean => value !== null;

/** What each measure says of an icon, and the icons that have the measure. */
const MEASURES: ReadonlyArray<{
  label: string;
  isPassed: (icon: ReportIcon) => boolean;
  applies?: (icon: ReportIcon) => boolean;
}> = [
  {
    label: `Redraw matches ${THRESHOLDS.overlapPartly * 100}% or more`,
    isPassed: icon => (icon.redrawMatch ?? 0) >= THRESHOLDS.overlapPartly,
  },
  {label: 'Strokes add up', isPassed: icon => icon.addsUp === true},
  {
    label: 'Every stroke has two sides',
    isPassed: icon => icon.oneSidedStrokes === 0,
  },
  {
    label: 'Stroke width is right',
    isPassed: without('width'),
    applies: icon => isKnown(icon.widthGiven) && isKnown(icon.widthFound),
  },
  {
    label: 'Centreline is right',
    isPassed: without('centreline'),
    applies: icon => isKnown(icon.centrelineLargest),
  },
  {
    label: 'Same parts and holes at each weight and corner',
    isPassed: without('change'),
  },
  {
    label: 'Same parts and holes with both together',
    isPassed: without('change', 'mixed-change'),
  },
  {label: 'Gaps stay open at 16px', isPassed: without('small')},
  {label: 'Corners get fully sharp', isPassed: without('sharp-limit')},
  {label: 'Corners change without a jump', isPassed: without('jump')},
  {
    label: `Filled drawing matches the morph ${FILLED_MATCH * 100}% or more`,
    isPassed: icon => (icon.filledMatch ?? 0) >= FILLED_MATCH,
    applies: icon => isKnown(icon.filledMatch),
  },
];

const countOf = <T extends string>(
  options: readonly T[],
  values: readonly T[],
): Record<T, number> =>
  Object.fromEntries(
    options.map(option => [
      option,
      values.filter(value => value === option).length,
    ]),
  ) as Record<T, number>;

export function summaryOf(icons: readonly ReportIcon[]): Summary {
  // One icon can have a reason at many settings.
  const problems = icons.flatMap(({reasons}) =>
    reasons.filter(
      ({kind}, i) => reasons.findIndex(other => other.kind === kind) === i,
    ),
  );
  return {
    total: icons.length,
    structure: countOf(
      STRUCTURES,
      icons.map(icon => icon.structure),
    ),
    changes: countOf(
      CHANGE_RATINGS,
      icons.map(icon => icon.changes),
    ),
    shares: MEASURES.map(({label, isPassed, applies = () => true}) => {
      const measured = icons.filter(applies);
      return {
        label,
        passed: measured.filter(isPassed).length,
        total: measured.length,
      };
    }),
    reasons: REASON_KINDS.map(kind => ({
      kind,
      count: problems.filter(problem => problem.kind === kind).length,
    }))
      .filter(({count}) => count)
      .sort((a, b) => b.count - a.count),
    causes: countOf(
      ['drawing', 'topoicon'],
      problems.map(({cause}) => cause),
    ),
  };
}

export const percent = (part: number, total: number): string =>
  total ? `${Math.round((part / total) * 100)}%` : 'None';

export interface RatingChange {
  name: string;
  before: ReportIcon;
  after: ReportIcon;
}

/** The icons in both reports, and those with another rating. */
export function ratingChanges(
  before: readonly ReportIcon[],
  after: readonly ReportIcon[],
): {shared: number; changed: RatingChange[]} {
  const earlier = new Map(before.map(icon => [icon.name, icon]));
  const shared = after.flatMap(icon => {
    const old = earlier.get(icon.name);
    return old ? [{name: icon.name, before: old, after: icon}] : [];
  });
  return {
    shared: shared.length,
    changed: shared.filter(
      ({before: a, after: b}) =>
        a.structure !== b.structure || a.changes !== b.changes,
    ),
  };
}
