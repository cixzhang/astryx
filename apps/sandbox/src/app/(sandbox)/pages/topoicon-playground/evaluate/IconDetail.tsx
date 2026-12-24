// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file IconDetail.tsx
 * @input One evaluated icon and its library
 * @output Exports `IconDetail`: a dialog with the redraw over the drawing, the
 *   reasons, a picture of each change that goes wrong, and the numbers
 * @position TopoIcon playground, evaluation; opens from EvaluateView.tsx
 */

import type {KeyboardEvent, ReactNode} from 'react';
import * as stylex from '@stylexjs/stylex';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Grid} from '@astryxdesign/core/Grid';
import {HStack} from '@astryxdesign/core/HStack';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Heading, Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {
  colorVars,
  radiusVars,
  spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import {
  AS_DRAWN,
  drawingPaths,
  type IconLibrary,
  type Settings,
} from '../engine';
import {IconDrawing} from '../IconDrawing';
import type {EvaluatedIcon} from './job';
import {sentence, settingsFor} from './problem';
import {causeText, type Reason} from './rating';
import {RatingText} from './RatingText';
import {RedrawDrawing, RedrawLegend} from './RedrawDrawing';

const CHANGE_SIZE = 72;

const styles = stylex.create({
  scroll: {overflowY: 'auto', padding: spacingVars['--spacing-4']},
  picture: {
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 420,
    aspectRatio: '1',
    padding: spacingVars['--spacing-3'],
    borderRadius: radiusVars['--radius-container'],
    backgroundColor: colorVars['--color-background-muted'],
  },
});

const units = (value: number | null | undefined): string =>
  value === null || value === undefined ? 'Not known' : value.toFixed(2);

const share = (value: number | null): string =>
  value === null ? 'Not known' : `${(value * 100).toFixed(1)}%`;

function Numbers({evaluation}: {evaluation: EvaluatedIcon}) {
  const {measures: m} = evaluation;
  const sum = (list: ReadonlyArray<{area: number}>): string =>
    list.reduce((total, {area}) => total + area, 0).toFixed(1);
  const items: ReadonlyArray<readonly [string, string]> = [
    ['Redraw matches', share(m.overlap)],
    ['Missing ink', `${sum(m.missing)} square units`],
    ['Extra ink', `${sum(m.extra)} square units`],
    ['Stroke width found', units(m.widthFound)],
    ['Stroke width in the file', units(m.widthGiven)],
    ['Largest centreline error', units(m.centreline?.largest)],
    ['Mean centreline error', units(m.centreline?.mean)],
    ['Strokes with one side', String(m.unpaired ?? 'Not known')],
    [
      'Strokes add up',
      m.isEulerRight === null ? 'Not known' : m.isEulerRight ? 'Yes' : 'No',
    ],
    ['Outline in strokes', share(m.strokeShare)],
    ['Sharpest corners', share(m.sharpest)],
    [
      'Largest corner jump',
      m.jump ? `${m.jump.area.toFixed(1)} square units` : 'None',
    ],
    ['Filled drawing matches the morph', share(m.fillOverlap)],
    ['Size in the file', `${m.bytes} bytes`],
  ];
  return (
    <MetadataList>
      {items.map(([label, value]) => (
        <MetadataListItem key={label} label={label}>
          {value}
        </MetadataListItem>
      ))}
    </MetadataList>
  );
}

/** Says each cause once, above the reasons that it has. */
function Causes({
  reasons,
  children,
}: {
  reasons: readonly Reason[];
  children: (reason: Reason) => ReactNode;
}) {
  return [...new Set(reasons.map(causeText))].map(cause => (
    <VStack key={cause} gap={2}>
      <Text type="supporting" color="secondary">
        {`${cause}:`}
      </Text>
      {reasons.filter(reason => causeText(reason) === cause).map(children)}
    </VStack>
  ));
}

export function IconDetail({
  library,
  evaluation,
  onClose,
  onStep,
  onOpenInMorph,
}: {
  library: IconLibrary;
  evaluation: EvaluatedIcon;
  onClose: () => void;
  /** Goes to the icon before or after this one in the list. */
  onStep: (step: 1 | -1) => void;
  onOpenInMorph: (name: string, settings: Settings) => void;
}) {
  const {name, structure, changes, reasons} = evaluation;
  const aboutStructure = reasons.filter(({about}) => about === 'structure');
  const aboutChanges = reasons.filter(({about}) => about === 'changes');
  const stepWithKeys = (event: KeyboardEvent) => {
    const step = {ArrowLeft: -1, ArrowRight: 1}[event.key] as
      1 | -1 | undefined;
    if (step && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      onStep(step);
    }
  };
  return (
    <Dialog
      isOpen
      onOpenChange={isOpen => !isOpen && onClose()}
      width="min(960px, 96vw)"
      maxHeight="92dvh"
      padding={0}>
      <VStack xstyle={styles.scroll} gap={5} onKeyDown={stepWithKeys}>
        <DialogHeader title={name} onOpenChange={onClose} />
        <HStack gap={2} wrap="wrap">
          <Button
            label="Previous"
            size="sm"
            tooltip="Left arrow key"
            onClick={() => onStep(-1)}
          />
          <Button
            label="Next"
            size="sm"
            tooltip="Right arrow key"
            onClick={() => onStep(1)}
          />
          <Button
            label="Open in Morph"
            size="sm"
            onClick={() => onOpenInMorph(name, AS_DRAWN)}
          />
        </HStack>
        <Grid columns={{minWidth: 280, repeat: 'fit'}} gap={5}>
          <VStack gap={3}>
            <RedrawDrawing
              d={drawingPaths(library, name, 'outline')
                .map(path => path.d)
                .join('')}
              picture={evaluation.picture}
              hasStructure
              label={`What TopoIcon finds in ${name}`}
              xstyle={styles.picture}
            />
            <RedrawLegend hasStructure />
          </VStack>
          <VStack gap={5}>
            <VStack gap={2}>
              <Heading level={3}>Structure</Heading>
              <RatingText rating={structure} />
              <Causes reasons={aboutStructure}>
                {reason => (
                  <Text key={reason.text}>{sentence(reason.text)}</Text>
                )}
              </Causes>
            </VStack>
            <VStack gap={2}>
              <Heading level={3}>Changes</Heading>
              <RatingText rating={changes} />
              <Causes reasons={aboutChanges}>
                {reason => {
                  const settings = settingsFor(reason, evaluation);
                  return (
                    <HStack key={reason.text} gap={3} align="center">
                      {settings && (
                        <IconDrawing
                          library={library}
                          name={name}
                          settings={settings}
                          size={CHANGE_SIZE}
                        />
                      )}
                      <VStack gap={1} align="start">
                        <Text>{sentence(reason.text)}</Text>
                        {settings && (
                          <Button
                            label={`Open in Morph: ${reason.text}`}
                            size="sm"
                            onClick={() => onOpenInMorph(name, settings)}>
                            Open in Morph
                          </Button>
                        )}
                      </VStack>
                    </HStack>
                  );
                }}
              </Causes>
            </VStack>
          </VStack>
        </Grid>
        <VStack gap={2}>
          <Heading level={3}>Numbers</Heading>
          <Text type="supporting" color="secondary">
            Lengths are units of the 24 unit frame.
          </Text>
          <Numbers evaluation={evaluation} />
        </VStack>
      </VStack>
    </Dialog>
  );
}
