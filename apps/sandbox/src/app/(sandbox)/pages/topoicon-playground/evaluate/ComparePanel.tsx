// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file ComparePanel.tsx
 * @input The report on the page
 * @output Exports `ComparePanel`: the same summary for a second library or an
 *   earlier report, and the icons that have another rating in it
 * @position TopoIcon playground, evaluation; above the icons, closed at first
 */

import {useEffect, useRef, useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/HStack';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Heading, Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {loadLibrary} from '../libraries';
import {LIBRARY_IDS, LIBRARY_LABEL, type ShownLibraryId} from '../libraryInfo';
import type {IconLibrary} from '../engine';
import type {UploadedLibrary} from '../upload/uploadedLibrary';
import {RATING_LABEL} from './rating';
import {
  MOST_REPORT_BYTES,
  readReport,
  reportOf,
  type Report,
  type ReportIcon,
} from './report';
import {MeasureTables, RatingTables} from './SummaryPanel';
import {ratingChanges, summaryOf} from './summary';
import {useEvaluation} from './useEvaluation';

const MOST_ROWS = 50;

const ratings = ({structure, changes}: ReportIcon): string =>
  `${RATING_LABEL[structure]}, ${RATING_LABEL[changes]}`;

function ChangedIcons({before, after}: {before: Report; after: Report}) {
  const {shared, changed} = ratingChanges(before.icons, after.icons);
  if (!shared) {
    return null;
  }
  return (
    <VStack gap={2}>
      <Heading level={3}>Icons with another rating</Heading>
      <Text type="supporting" color="secondary">
        {`${changed.length} of the ${shared} icons with the same name`}
      </Text>
      {changed.length > 0 && (
        <Table
          data={changed.slice(0, MOST_ROWS).map(({name, ...both}) => ({
            name,
            before: ratings(both.before),
            after: ratings(both.after),
          }))}
          idKey="name"
          density="compact"
          columns={[
            {key: 'name', header: 'Icon'},
            {key: 'before', header: before.label},
            {key: 'after', header: after.label},
          ]}
        />
      )}
      {changed.length > MOST_ROWS && (
        <Text type="supporting" color="secondary">
          {`and ${changed.length - MOST_ROWS} more`}
        </Text>
      )}
    </VStack>
  );
}

export function ComparePanel({
  report,
  libraryId,
  uploaded,
}: {
  report: Report;
  libraryId: ShownLibraryId;
  uploaded: UploadedLibrary | null;
}) {
  const [otherId, setOtherId] = useState<ShownLibraryId | null>(null);
  const [library, setLibrary] = useState<{
    id: ShownLibraryId;
    library: IconLibrary;
  } | null>(null);
  const [opened, setOpened] = useState<Report | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!otherId || otherId === 'uploaded') {
      return;
    }
    let isCurrent = true;
    loadLibrary(otherId).then(
      next => isCurrent && setLibrary(next),
      () => isCurrent && setProblem('The icons did not load. Try again.'),
    );
    return () => {
      isCurrent = false;
    };
  }, [otherId]);

  const other =
    otherId === 'uploaded'
      ? uploaded
      : library?.id === otherId
        ? (library?.library ?? null)
        : null;
  const run = useEvaluation(
    other,
    otherId === 'uploaded' ? (uploaded?.sources ?? null) : null,
  );
  const second =
    opened ??
    (otherId && run.status === 'done'
      ? reportOf(LIBRARY_LABEL[otherId], run.icons)
      : null);

  const open = async (file: File) => {
    try {
      if (file.size > MOST_REPORT_BYTES) {
        throw new Error('This report is too large');
      }
      setOpened(readReport(await file.text()));
      setOtherId(null);
      setProblem(null);
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : 'The report did not open',
      );
    }
  };
  const day = (made: string): string => made.slice(0, 10);
  const label =
    second && opened ? `${second.label}, ${day(second.made)}` : null;
  const shown = second && {...second, label: label ?? second.label};

  const sets = shown
    ? [shown, report].map(({label: name, icons}) => ({
        label: name,
        summary: summaryOf(icons),
      }))
    : [];

  return (
    <VStack gap={4}>
      <HStack gap={3} align="end" wrap="wrap">
        <Selector
          label="Compare with"
          placeholder="Choose a library"
          hasClear
          value={otherId}
          options={[
            ...LIBRARY_IDS.filter(id => id !== libraryId),
            ...(uploaded && libraryId !== 'uploaded'
              ? (['uploaded'] as const)
              : []),
          ].map(id => ({value: id, label: LIBRARY_LABEL[id]}))}
          onChange={next => {
            setOtherId(next as ShownLibraryId | null);
            setOpened(null);
            setProblem(null);
          }}
        />
        <Button
          label="Open an earlier report"
          onClick={() => input.current?.click()}
        />
      </HStack>
      <input
        ref={input}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="Report file"
        onChange={({currentTarget}) => {
          const file = currentTarget.files?.[0];
          // The same choice again must be a change too.
          currentTarget.value = '';
          if (file) {
            void open(file);
          }
        }}
      />
      {problem && <Banner status="error" title={problem} />}
      {otherId && !second && run.status !== 'failed' && (
        <ProgressBar
          label={`Evaluating ${LIBRARY_LABEL[otherId]}`}
          value={run.done}
          max={run.total || 1}
          isIndeterminate={!run.total}
          hasValueLabel
          formatValueLabel={(value, max) => `${value} of ${max}`}
        />
      )}
      {otherId && run.status === 'failed' && (
        <Banner
          status="error"
          title="The evaluation did not finish"
          endContent={<Button label="Try again" onClick={run.resume} />}
        />
      )}
      {shown && (
        <>
          {shown.settings !== report.settings && (
            <Banner
              status="warning"
              title="This report was made with other thresholds"
              description="Some differences can come from the thresholds."
            />
          )}
          <RatingTables sets={sets} />
          <MeasureTables sets={sets} />
          <ChangedIcons before={shown} after={report} />
        </>
      )}
    </VStack>
  );
}
