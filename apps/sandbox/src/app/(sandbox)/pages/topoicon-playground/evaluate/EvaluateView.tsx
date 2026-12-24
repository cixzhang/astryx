// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file EvaluateView.tsx
 * @input The library on the page
 * @output Exports `EvaluateView`: how well TopoIcon reads and changes each icon
 *   of the library
 * @position TopoIcon playground; the other view of page.tsx, next to Playground
 */

import {useCallback, useMemo, useState, type ReactNode} from 'react';
import * as stylex from '@stylexjs/stylex';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {HStack} from '@astryxdesign/core/HStack';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Switch} from '@astryxdesign/core/Switch';
import {Table} from '@astryxdesign/core/Table';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {ToggleButton} from '@astryxdesign/core/ToggleButton';
import {VisuallyHidden} from '@astryxdesign/core/VisuallyHidden';
import {VStack} from '@astryxdesign/core/VStack';
import {
  borderVars,
  colorVars,
  spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import {Choice} from '../Controls';
import type {IconLibrary, Settings} from '../engine';
import {LIBRARY_IDS, LIBRARY_LABEL, type ShownLibraryId} from '../libraryInfo';
import type {UploadProgress} from '../upload/convertFiles';
import {save} from '../upload/save';
import type {UploadedLibrary} from '../upload/uploadedLibrary';
import {summary} from '../upload/UploadPanel';
import {ComparePanel} from './ComparePanel';
import {IconCard} from './IconCard';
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
  type ReasonKind,
  type Structure,
} from './rating';
import {RatingIcon} from './RatingText';
import {RedrawLegend} from './RedrawDrawing';
import {reportCsv, reportJson, reportOf} from './report';
import {MeasureTables} from './SummaryPanel';
import {summaryOf} from './summary';
import {useEvaluation, type EvaluationRun} from './useEvaluation';

const NARROW = '@media (max-width: 700px)';

const styles = stylex.create({
  page: {
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 1200,
    marginInline: 'auto',
    paddingInline: spacingVars['--spacing-4'],
  },
  /** A phone has one line for the reasons, which scrolls. */
  reasons: {
    overflowX: 'auto',
    scrollbarWidth: 'none',
    flexWrap: {default: 'wrap', [NARROW]: 'nowrap'},
  },
  chip: {
    flexShrink: 0,
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border'],
  },
  fixed: {flexShrink: 0},
});

const count = (n: number): string => `${n} ${n === 1 ? 'icon' : 'icons'}`;

/** The counts of one rating. Each count is a filter. */
function RatingFilter<T extends Structure | ChangeRating>({
  label,
  ratings,
  counts,
  value,
  onChange,
}: {
  label: string;
  ratings: readonly T[];
  counts: Record<T, number>;
  value: T | null;
  onChange: (value: T | null) => void;
}) {
  return (
    <HStack gap={1} align="center" wrap="wrap" role="group" aria-label={label}>
      <Text type="label">{label}</Text>
      {ratings.map(rating => (
        <ToggleButton
          key={rating}
          label={`${RATING_LABEL[rating]} ${counts[rating]}`}
          icon={<RatingIcon rating={rating} />}
          size="sm"
          isDisabled={!counts[rating] && value !== rating}
          isPressed={value === rating}
          onPressedChange={isPressed => onChange(isPressed ? rating : null)}
          xstyle={styles.chip}
        />
      ))}
    </HStack>
  );
}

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
            xstyle={styles.fixed}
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
          title={`${count(failed.length)} not evaluated`}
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
  upload,
  uploadPanel,
  onLibraryChange,
  onOpenInMorph,
}: {
  libraryId: ShownLibraryId;
  library: IconLibrary;
  uploaded: UploadedLibrary | null;
  upload: UploadProgress | null;
  uploadPanel: ReactNode;
  onLibraryChange: (id: ShownLibraryId) => void;
  onOpenInMorph: (name: string, settings: Settings) => void;
}) {
  const isUploaded = libraryId === 'uploaded';
  // The uploaded library still grows then, so its evaluation waits.
  const isConverting = upload?.status === 'converting';
  const run = useEvaluation(
    isUploaded && isConverting ? null : library,
    isUploaded ? (uploaded?.sources ?? null) : null,
  );
  const [structure, setStructure] = useState<Structure | null>(null);
  const [changes, setChanges] = useState<ChangeRating | null>(null);
  const [reason, setReason] = useState<ReasonKind | null>(null);
  const [search, setSearch] = useState('');
  const [hasProblems, setHasProblems] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  // The panel closes when its icons are ready, so that they are in view.
  const [lastStatus, setLastStatus] = useState(upload?.status);
  if (lastStatus !== upload?.status) {
    setLastStatus(upload?.status);
    if (upload?.status === 'done' && upload.library) {
      setIsAdding(false);
    }
  }
  const [opened, setOpened] = useState<string | null>(null);

  const isRunning = run.status === 'running';
  // While icons arrive, each new one goes to the end, so no card moves.
  const icons = useMemo(
    () => (isRunning ? run.icons : [...run.icons].sort(worstFirst)),
    [run.icons, isRunning],
  );
  const report = useMemo(
    () => reportOf(LIBRARY_LABEL[libraryId], icons),
    [libraryId, icons],
  );
  const counts = useMemo(() => summaryOf(report.icons), [report]);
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
  const fileName = `topoicon-evaluation-${libraryId}`;

  const uploadTitle = !upload
    ? 'Add your own icons'
    : isConverting
      ? `Your own icons: ${upload.done} of ${upload.total} converted`
      : `Your own icons: ${summary(upload)}`;

  return (
    <VStack xstyle={styles.page} gap={3} paddingBlock={4}>
      <VStack gap={1}>
        <Heading level={1}>Evaluate an icon set</Heading>
        <Text type="supporting" color="secondary">
          Structure: does TopoIcon find how the icon is drawn? Changes: does the
          icon keep its shape at other weights and corners? The ratings are
          estimates, made in this browser.
        </Text>
      </VStack>
      <Grid columns={{minWidth: 280, repeat: 'fit'}} gap={3} align="start">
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
        <Collapsible
          trigger={<Text type="label">{uploadTitle}</Text>}
          isOpen={isAdding}
          onOpenChange={setIsAdding}>
          {uploadPanel}
        </Collapsible>
      </Grid>
      <Progress run={run} />
      {icons.length > 0 && (
        <>
          <VStack gap={1}>
            <HStack gap={5} wrap="wrap">
              <RatingFilter
                label="Structure"
                ratings={STRUCTURES}
                counts={counts.structure}
                value={structure}
                onChange={setStructure}
              />
              <RatingFilter
                label="Changes"
                ratings={CHANGE_RATINGS}
                counts={counts.changes}
                value={changes}
                onChange={setChanges}
              />
            </HStack>
            {!isRunning && counts.reasons.length > 0 && (
              <HStack
                gap={1}
                align="center"
                xstyle={styles.reasons}
                role="group"
                aria-label="Reasons">
                <Text type="label" xstyle={styles.fixed}>
                  Reasons
                </Text>
                {counts.reasons.map(({kind, count}) => (
                  <ToggleButton
                    key={kind}
                    label={`${REASON_LABEL[kind]} ${count}`}
                    size="sm"
                    isPressed={reason === kind}
                    onPressedChange={isPressed =>
                      setReason(isPressed ? kind : null)
                    }
                    xstyle={styles.chip}
                  />
                ))}
              </HStack>
            )}
          </VStack>
          {run.status === 'done' && (
            <VStack gap={2}>
              <Collapsible
                trigger={<Text type="label">Details of the ratings</Text>}
                defaultIsOpen={false}>
                <VStack gap={5}>
                  <Text type="supporting" color="secondary">
                    {CALIBRATION}
                  </Text>
                  <MeasureTables
                    sets={[{label: report.label, summary: counts}]}
                  />
                  <Table
                    data={THRESHOLD_TEXT.map(([rating, rule]) => ({
                      rating,
                      rule,
                    }))}
                    idKey="rule"
                    density="compact"
                    columns={[
                      {key: 'rating', header: 'Rating'},
                      {key: 'rule', header: 'An icon gets it when'},
                    ]}
                  />
                </VStack>
              </Collapsible>
              <Collapsible
                trigger={<Text type="label">Save or compare</Text>}
                defaultIsOpen={false}>
                <VStack gap={4}>
                  <HStack gap={2} wrap="wrap">
                    <Button
                      label="Download report"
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
                      onClick={() =>
                        save(
                          `${fileName}.csv`,
                          reportCsv(report),
                          'text/csv;charset=utf-8',
                        )
                      }
                    />
                  </HStack>
                  <ComparePanel
                    key={libraryId}
                    report={report}
                    libraryId={libraryId}
                    uploaded={isConverting ? null : uploaded}
                  />
                </VStack>
              </Collapsible>
            </VStack>
          )}
          <HStack gap={4} align="center" wrap="wrap">
            <Heading level={2}>
              {`${shown.length} of ${count(icons.length)}`}
            </Heading>
            <TextInput
              label="Find an icon"
              isLabelHidden
              placeholder="Find an icon"
              value={search}
              onChange={setSearch}
              width={220}
            />
            <Switch
              label="Show problems"
              value={hasProblems}
              onChange={setHasProblems}
            />
            {hasProblems && <RedrawLegend />}
          </HStack>
          <VisuallyHidden>
            <Text role="status">
              {isRunning ? '' : `${count(shown.length)} shown`}
            </Text>
          </VisuallyHidden>
          {shown.length ? (
            <Grid columns={{minWidth: 150}} gap={2}>
              {shown.map(icon => (
                <IconCard
                  key={icon.name}
                  library={library}
                  icon={icon}
                  hasProblem={hasProblems}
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
