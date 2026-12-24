// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file SummaryPanel.tsx
 * @input One summary, or two side by side
 * @output Exports `RatingTables`, the ratings and the common reasons, and
 *   `MeasureTables`, the causes and the share that passes each measure
 * @position TopoIcon playground, evaluation; the comparison has both, the
 *   details of the ratings have the second
 */

import type {ReactNode} from 'react';
import {Grid} from '@astryxdesign/core/Grid';
import {Table} from '@astryxdesign/core/Table';
import {Heading, Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {
  CHANGE_RATINGS,
  REASON_KINDS,
  REASON_LABEL,
  STRUCTURES,
  type ReasonKind,
} from './rating';
import {RatingText} from './RatingText';
import {FILLED_MATCH, percent, type Summary} from './summary';

const MOST_REASONS = 6;

export interface NamedSummary {
  label: string;
  summary: Summary;
}

interface Row extends Record<string, unknown> {
  id: string;
  name: ReactNode;
  values: string[];
}

function Counts({
  title,
  header,
  sets,
  rows,
}: {
  title: string;
  /** What the first column holds. */
  header: string;
  sets: readonly NamedSummary[];
  rows: Row[];
}) {
  return (
    <VStack gap={2}>
      <Heading level={3}>{title}</Heading>
      <Table<Row>
        data={rows}
        idKey="id"
        density="compact"
        columns={[
          {key: 'name', header, renderCell: ({name}) => name},
          ...sets.map(({label}, i) => ({
            key: `set ${i}`,
            header: label,
            align: 'end' as const,
            renderCell: ({values}: Row) => values[i],
          })),
        ]}
      />
    </VStack>
  );
}

const share = (count: number, total: number): string =>
  `${count} (${percent(count, total)})`;

interface SetsProps {
  sets: readonly NamedSummary[];
}

export function RatingTables({sets}: SetsProps) {
  const summaries = sets.map(({summary}) => summary);
  const countOf = (summary: Summary, kind: ReasonKind): number =>
    summary.reasons.find(reason => reason.kind === kind)?.count ?? 0;
  const common = REASON_KINDS.map(kind => ({
    kind,
    most: Math.max(
      ...summaries.map(s => countOf(s, kind) / Math.max(1, s.total)),
    ),
  }))
    .filter(({most}) => most > 0)
    .sort((a, b) => b.most - a.most)
    .slice(0, MOST_REASONS);
  return (
    <Grid columns={{minWidth: 280, repeat: 'fit'}} gap={5}>
      <Counts
        title="Structure"
        header="Rating"
        sets={sets}
        rows={STRUCTURES.map(id => ({
          id,
          name: <RatingText rating={id} />,
          values: summaries.map(s => share(s.structure[id], s.total)),
        }))}
      />
      <Counts
        title="Changes"
        header="Rating"
        sets={sets}
        rows={CHANGE_RATINGS.map(id => ({
          id,
          name: <RatingText rating={id} />,
          values: summaries.map(s => share(s.changes[id], s.total)),
        }))}
      />
      <Counts
        title="Most common reasons"
        header="Reason"
        sets={sets}
        rows={common.map(({kind}) => ({
          id: kind,
          name: REASON_LABEL[kind],
          values: summaries.map(s => share(countOf(s, kind), s.total)),
        }))}
      />
    </Grid>
  );
}

export function MeasureTables({sets}: SetsProps) {
  const summaries = sets.map(({summary}) => summary);
  const hasFilled = summaries.some(({shares}) => shares.at(-1)?.total);
  return (
    <VStack gap={5}>
      <Counts
        title="Where problems come from"
        header="Cause"
        sets={sets}
        rows={(['drawing', 'topoicon'] as const).map(cause => ({
          id: cause,
          name: cause === 'drawing' ? 'The drawing' : 'TopoIcon',
          values: summaries.map(({causes}) =>
            share(causes[cause], causes.drawing + causes.topoicon),
          ),
        }))}
      />
      <Counts
        title="Icons that pass each measure"
        header="Measure"
        sets={sets}
        rows={summaries[0].shares.map(({label}, i) => ({
          id: label,
          name: label,
          values: summaries.map(({shares}) => {
            const {passed, total} = shares[i];
            return total
              ? `${percent(passed, total)} of ${total}`
              : 'Not measured';
          }),
        }))}
      />
      {hasFilled && (
        <Text type="supporting" color="secondary">
          {`The filled drawings of a set can be another design, so a match under ${FILLED_MATCH * 100}% is not part of the rating.`}
        </Text>
      )}
    </VStack>
  );
}
