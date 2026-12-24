// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file EvaluateView.tsx
 * @input The library on the page
 * @output Exports `EvaluateView`: how well TopoIcon reads and changes each icon
 *   of the library
 * @position TopoIcon playground; the other view of page.tsx, next to Playground
 */

import {memo, useCallback, useMemo, useState, type ReactNode} from 'react';
import * as stylex from '@stylexjs/stylex';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {HStack} from '@astryxdesign/core/HStack';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {spacingVars} from '@astryxdesign/core/theme/tokens.stylex';
import {Choice} from '../Controls';
import {AS_DRAWN, type IconLibrary, type Settings} from '../engine';
import {IconDrawing} from '../IconDrawing';
import {LIBRARY_IDS, LIBRARY_LABEL, type ShownLibraryId} from '../libraryInfo';
import {save} from '../upload/save';
import type {UploadedLibrary} from '../upload/uploadedLibrary';
import {ComparePanel} from './ComparePanel';
import {IconDetail} from './IconDetail';
import {
  CALIBRATION,
  CHANGE_RATINGS,
  RATING_LABEL,
  REASON_LABEL,
  STRUCTURES,
  THRESHOLD_TEXT,
  worstFirst,
  type ChangeRating,
  type Evaluation,
  type ReasonKind,
  type Structure,
} from './rating';
import {RatingText} from './RatingText';
import {reportCsv, reportJson, reportOf} from './report';
import {SummaryPanel} from './SummaryPanel';
import {summaryOf} from './summary';
import {useEvaluation, type EvaluationRun} from './useEvaluation';

const ICON_SIZE = 40;

const styles = stylex.create({
  page: {
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 1200,
    marginInline: 'auto',
    paddingInline: spacingVars['--spacing-4'],
  },
  name: {overflowWrap: 'anywhere'},
});

const IconCard = memo(
  function IconCard({
    library,
    evaluation,
    onOpen,
  }: {
    library: IconLibrary;
    evaluation: Evaluation;
    onOpen: (name: string) => void;
  }) {
    const {name, structure, changes} = evaluation;
    return (
      <ClickableCard
        label={`${name}. Structure: ${RATING_LABEL[structure]}. Changes: ${RATING_LABEL[changes]}`}
        padding={3}
        onClick={() => onOpen(name)}>
        <VStack gap={2}>
          <IconDrawing
            library={library}
            name={name}
            settings={AS_DRAWN}
            size={ICON_SIZE}
          />
          <Text type="supporting" weight="semibold" xstyle={styles.name}>
            {name}
          </Text>
          <VStack gap={0.5}>
            <RatingText rating={structure} />
            <RatingText rating={changes} />
          </VStack>
        </VStack>
      </ClickableCard>
    );
  },
  (a, b) =>
    a.library.model === b.library.model &&
    a.evaluation === b.evaluation &&
    a.onOpen === b.onOpen,
);

function Progress({run}: {run: EvaluationRun}) {
  const {status, done, total, failed, stop, resume} = run;
  return (
    <VStack gap={2}>
      {(status === 'running' || status === 'stopped') && (
        <HStack gap={3} align="end">
          <ProgressBar
            label="Evaluating icons"
            value={done}
            max={total || 1}
            hasValueLabel
            formatValueLabel={(value, max) => `${value} of ${max}`}
          />
          <Button
            label={status === 'running' ? 'Stop' : 'Continue'}
            size="sm"
            onClick={status === 'running' ? stop : resume}
          />
        </HStack>
      )}
      {status === 'failed' && (
        <Banner
          status="error"
          title="The evaluation did not finish"
          description="Check the connection and try again."
          endContent={<Button label="Try again" onClick={resume} />}
        />
      )}
      {failed.length > 0 && (
        <Banner
          status="warning"
          title={`${failed.length} ${failed.length === 1 ? 'icon' : 'icons'} not evaluated`}
          description={`They have no outline drawing, or took too long: ${failed.slice(0, 20).join(', ')}${failed.length > 20 ? ' and more' : ''}`}
        />
      )}
    </VStack>
  );
}

export function EvaluateView({
  libraryId,
  library,
  uploaded,
  isConverting,
  uploadPanel,
  onLibraryChange,
  onOpenInMorph,
}: {
  libraryId: ShownLibraryId;
  library: IconLibrary;
  uploaded: UploadedLibrary | null;
  /** The uploaded library still grows, so its evaluation waits. */
  isConverting: boolean;
  uploadPanel: ReactNode;
  onLibraryChange: (id: ShownLibraryId) => void;
  onOpenInMorph: (name: string, settings: Settings) => void;
}) {
  const isUploaded = libraryId === 'uploaded';
  const run = useEvaluation(
    isUploaded && isConverting ? null : library,
    isUploaded ? (uploaded?.sources ?? null) : null,
  );
  const [structure, setStructure] = useState<string | null>(null);
  const [changes, setChanges] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [opened, setOpened] = useState<string | null>(null);

  const icons = useMemo(() => [...run.icons].sort(worstFirst), [run.icons]);
  const report = useMemo(
    () => reportOf(LIBRARY_LABEL[libraryId], icons),
    [libraryId, icons],
  );
  const summary = useMemo(() => summaryOf(report.icons), [report]);
  const words = search.trim().toLowerCase();
  const shown = icons.filter(
    icon =>
      (!structure || icon.structure === structure) &&
      (!changes || icon.changes === changes) &&
      (!reason || icon.reasons.some(({kind}) => kind === reason)) &&
      icon.name.toLowerCase().includes(words),
  );
  const index = shown.findIndex(({name}) => name === opened);
  const open = useCallback((name: string) => setOpened(name), []);
  const clear = () => {
    setStructure(null);
    setChanges(null);
    setReason(null);
    setSearch('');
  };
  const options = <T extends Structure | ChangeRating>(
    ids: readonly T[],
    counts: Record<T, number>,
  ) =>
    ids.map(id => ({value: id, label: `${RATING_LABEL[id]} (${counts[id]})`}));
  const fileName = `topoicon-evaluation-${libraryId}`;

  return (
    <VStack xstyle={styles.page} gap={6} paddingBlock={6}>
      <VStack gap={2}>
        <Heading level={1}>Evaluate an icon set</Heading>
        <Text color="secondary">
          Structure says whether TopoIcon finds how an icon is drawn. Changes
          says whether the icon keeps its shape at other weights and corners.
          Everything runs in this browser.
        </Text>
      </VStack>
      <Grid columns={{minWidth: 280, repeat: 'fit'}} gap={5} align="start">
        <Choice
          label="Library"
          value={libraryId}
          layout={uploaded ? 'hug' : 'fill'}
          options={[
            ...LIBRARY_IDS.map(id => [id, LIBRARY_LABEL[id]] as const),
            ...(uploaded ? [['uploaded', 'Yours'] as const] : []),
          ]}
          onChange={onLibraryChange}
        />
        {uploadPanel}
      </Grid>
      <Progress run={run} />
      {icons.length > 0 && (
        <>
          <VStack gap={4}>
            <Heading level={2}>
              {`Summary of ${icons.length} ${icons.length === 1 ? 'icon' : 'icons'}`}
            </Heading>
            <Text type="supporting" color="secondary">
              {`The ratings are estimates. ${CALIBRATION}`}
            </Text>
            <SummaryPanel sets={[{label: report.label, summary}]} />
            <HStack gap={2} wrap="wrap">
              <Button
                label="Download report"
                isDisabled={run.status !== 'done'}
                onClick={() =>
                  save(
                    `${fileName}.json`,
                    reportJson(report),
                    'application/json',
                  )
                }
              />
              <Button
                label="Download table (CSV)"
                isDisabled={run.status !== 'done'}
                onClick={() =>
                  save(
                    `${fileName}.csv`,
                    reportCsv(report),
                    'text/csv;charset=utf-8',
                  )
                }
              />
            </HStack>
            <Collapsible
              trigger="How the ratings are made"
              defaultIsOpen={false}>
              <Table
                data={THRESHOLD_TEXT.map(([rating, rule]) => ({rating, rule}))}
                idKey="rule"
                density="compact"
                columns={[
                  {key: 'rating', header: 'Rating'},
                  {key: 'rule', header: 'An icon gets it when'},
                ]}
              />
            </Collapsible>
          </VStack>
          <VStack gap={4}>
            <Heading level={2}>Icons, worst first</Heading>
            <Grid columns={{minWidth: 200, repeat: 'fit'}} gap={3}>
              <Selector
                label="Structure"
                placeholder="All"
                hasClear
                value={structure}
                onChange={setStructure}
                options={options(STRUCTURES, summary.structure)}
              />
              <Selector
                label="Changes"
                placeholder="All"
                hasClear
                value={changes}
                onChange={setChanges}
                options={options(CHANGE_RATINGS, summary.changes)}
              />
              <Selector
                label="Reason"
                placeholder="All"
                hasClear
                value={reason}
                onChange={setReason}
                options={summary.reasons.map(
                  ({kind, count}: {kind: ReasonKind; count: number}) => ({
                    value: kind,
                    label: `${REASON_LABEL[kind]} (${count})`,
                  }),
                )}
              />
              <TextInput
                label="Name"
                placeholder="Find an icon"
                value={search}
                onChange={setSearch}
                width="100%"
              />
            </Grid>
            <Text type="supporting" color="secondary" role="status">
              {`${shown.length} of ${icons.length} icons`}
            </Text>
            {shown.length ? (
              <Grid columns={{minWidth: 132}} gap={2}>
                {shown.map(evaluation => (
                  <IconCard
                    key={evaluation.name}
                    library={library}
                    evaluation={evaluation}
                    onOpen={open}
                  />
                ))}
              </Grid>
            ) : (
              <EmptyState
                title="No icons match"
                actions={<Button label="Clear filters" onClick={clear} />}
              />
            )}
          </VStack>
          {run.status === 'done' && (
            <ComparePanel
              key={libraryId}
              report={report}
              libraryId={libraryId}
              uploaded={isConverting ? null : uploaded}
            />
          )}
        </>
      )}
      {index >= 0 && (
        <IconDetail
          library={library}
          evaluation={shown[index]}
          onClose={() => setOpened(null)}
          onStep={step =>
            setOpened(shown[(index + step + shown.length) % shown.length].name)
          }
          onOpenInMorph={(name, settings) => {
            setOpened(null);
            onOpenInMorph(name, settings);
          }}
        />
      )}
    </VStack>
  );
}
