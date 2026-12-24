// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file IconDetail.tsx
 * @input One evaluated icon and its library
 * @output Exports `IconDetail`: a dialog with the redraw over the drawing, the
 *   reasons, a picture of each change that goes wrong, and the numbers
 * @position TopoIcon playground, evaluation; opens from EvaluateView.tsx
 */

import {useId, useMemo} from 'react';
import * as stylex from '@stylexjs/stylex';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Grid} from '@astryxdesign/core/Grid';
import {HStack} from '@astryxdesign/core/HStack';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Heading, Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {dataVars} from '@astryxdesign/core/theme/dataTokens.stylex';
import {
  colorVars,
  radiusVars,
  spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import type {Loop} from '../../../../../../../../packages/lab/src/topoicon/format/types';
import {outlineLoops} from '../../../../../../../../packages/lab/src/topoicon/generate/strokeGraph';
import {
  AS_DRAWN,
  drawingPaths,
  type IconLibrary,
  type Settings,
} from '../engine';
import {IconDrawing} from '../IconDrawing';
import {graphOf, linesPath, type NodeKind} from '../skeleton';
import {CHANGES} from './measures';
import {causeText, type Evaluation, type Reason} from './rating';
import {RatingText} from './RatingText';
import {redraw} from './redraw';

const CHANGE_SIZE = 72;

const COLOR = {
  missing: dataVars['--color-data-categorical-red'],
  extra: dataVars['--color-data-categorical-blue'],
  line: colorVars['--color-text-primary'],
  node: dataVars['--color-data-categorical-orange'],
  oneSided: dataVars['--color-data-categorical-purple'],
};

const styles = stylex.create({
  scroll: {overflowY: 'auto', padding: spacingVars['--spacing-4']},
  picture: {
    display: 'block',
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 420,
    aspectRatio: '1',
    padding: spacingVars['--spacing-3'],
    borderRadius: radiusVars['--radius-container'],
    backgroundColor: colorVars['--color-background-muted'],
  },
  mark: {display: 'block', flexShrink: 0},
});

const loopPath = (loops: readonly Loop[]): string =>
  loops.map(loop => `M${loop.join('L')}Z`).join('');

/** Each kind of node has its own shape. */
function NodeMark({kind, x, y}: {kind: NodeKind; x: number; y: number}) {
  const r = 0.4;
  const look = {fill: COLOR.node, stroke: COLOR.line, strokeWidth: 0.1};
  switch (kind) {
    case 'end':
      return <circle cx={x} cy={y} r={r} {...look} />;
    case 'bend':
      return (
        <rect x={x - r} y={y - r} width={2 * r} height={2 * r} {...look} />
      );
    case 'junction':
      return <path d={`M${x} ${y - 0.6}l.6 .6l-.6 .6l-.6 -.6Z`} {...look} />;
    default:
      return (
        <circle
          cx={x}
          cy={y}
          r={r}
          fill="none"
          stroke={COLOR.node}
          strokeWidth={0.25}
        />
      );
  }
}

function Picture({
  library,
  name,
  strokeWidth,
}: {
  library: IconLibrary;
  name: string;
  strokeWidth: number | null;
}) {
  const clip = useId();
  const {d, picture, width} = useMemo(() => {
    const paths = drawingPaths(library, name, 'outline');
    const loops = outlineLoops(paths);
    const {graph} = graphOf(loops, strokeWidth);
    return {
      d: paths.map(path => path.d).join(''),
      picture: graph && redraw(paths, loops, graph),
      width: graph?.width ?? 0,
    };
  }, [library, name, strokeWidth]);
  const redrawn = (color: string) =>
    picture && (
      <>
        <path
          d={linesPath(picture.skeleton.lines)}
          fill="none"
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d={loopPath(picture.skeleton.tips)} fill={color} />
        {picture.skeleton.solids.map((solid, i) => (
          <path key={i} d={loopPath(solid)} fillRule="evenodd" fill={color} />
        ))}
      </>
    );
  return (
    <svg
      {...stylex.props(styles.picture)}
      viewBox="0 0 24 24"
      role="img"
      aria-label={`What TopoIcon finds in ${name}`}>
      <clipPath id={clip}>
        <path d={d} clipRule="evenodd" />
      </clipPath>
      {redrawn(COLOR.extra)}
      <path d={d} fillRule="evenodd" fill={COLOR.missing} />
      <g clipPath={`url(#${clip})`}>
        {redrawn(colorVars['--color-border-emphasized'])}
      </g>
      {picture && (
        <>
          <path
            d={linesPath(picture.skeleton.unpaired)}
            fill="none"
            stroke={COLOR.oneSided}
            strokeWidth={0.3}
            strokeDasharray="0.6 0.3"
          />
          <path
            d={linesPath(picture.skeleton.lines)}
            fill="none"
            stroke={COLOR.line}
            strokeWidth={0.14}
          />
          {picture.skeleton.nodes.map(({at: [x, y], kind}, i) => (
            <NodeMark key={i} kind={kind} x={x} y={y} />
          ))}
        </>
      )}
    </svg>
  );
}

function LegendItem({kind, label}: {kind: string; label: string}) {
  const color = {missing: COLOR.missing, extra: COLOR.extra}[kind];
  return (
    <HStack as="span" gap={1} align="center">
      <svg
        {...stylex.props(styles.mark)}
        width={14}
        height={14}
        viewBox="-.7 -.7 1.4 1.4"
        aria-hidden="true">
        {color ? (
          <rect x={-0.6} y={-0.6} width={1.2} height={1.2} fill={color} />
        ) : kind === 'line' || kind === 'oneSided' ? (
          <path
            d="M-.7 0H.7"
            stroke={kind === 'line' ? COLOR.line : COLOR.oneSided}
            strokeWidth={0.2}
            strokeDasharray={kind === 'line' ? undefined : '0.35 0.17'}
          />
        ) : (
          <NodeMark kind={kind as NodeKind} x={0} y={0} />
        )}
      </svg>
      <Text type="supporting">{label}</Text>
    </HStack>
  );
}

const LEGEND = [
  ['missing', 'Not found'],
  ['extra', 'Found, but not drawn'],
  ['line', 'Centreline'],
  ['oneSided', 'Has one side only'],
  ['end', 'End'],
  ['bend', 'Bend'],
  ['junction', 'Junction'],
  ['solid', 'Dot or solid part'],
] as const;

/** The settings that show a problem, where a setting does. */
function settingsFor(
  {kind, change}: Reason,
  {measures: {jump}}: Evaluation,
): Settings | null {
  const change_ = change
    ? CHANGES[change]
    : kind === 'jump' && jump
      ? {sharpness: jump.sharpness}
      : kind === 'sharp-limit'
        ? CHANGES.sharp
        : null;
  return change_ && {...AS_DRAWN, ...change_};
}

const units = (value: number | null | undefined): string =>
  value === null || value === undefined ? 'Not known' : value.toFixed(2);

const share = (value: number | null): string =>
  value === null ? 'Not known' : `${(value * 100).toFixed(1)}%`;

function Numbers({evaluation}: {evaluation: Evaluation}) {
  const {measures: m} = evaluation;
  const sum = (list: ReadonlyArray<{area: number}>): string =>
    list.reduce((total, {area}) => total + area, 0).toFixed(1);
  const items: ReadonlyArray<readonly [string, string]> = [
    ['Redraw matches', share(m.overlap)],
    ['Ink not found', `${sum(m.missing)} square units`],
    ['Ink that is not drawn', `${sum(m.extra)} square units`],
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

export function IconDetail({
  library,
  evaluation,
  onClose,
  onStep,
  onOpenInMorph,
}: {
  library: IconLibrary;
  evaluation: Evaluation;
  onClose: () => void;
  /** Goes to the icon before or after this one in the list. */
  onStep: (step: 1 | -1) => void;
  onOpenInMorph: (name: string, settings: Settings) => void;
}) {
  const {name, structure, changes, reasons, measures} = evaluation;
  const aboutStructure = reasons.filter(({about}) => about === 'structure');
  const aboutChanges = reasons.filter(({about}) => about === 'changes');
  return (
    <Dialog
      isOpen
      onOpenChange={isOpen => !isOpen && onClose()}
      width="min(960px, 96vw)"
      maxHeight="92dvh"
      padding={0}>
      <VStack xstyle={styles.scroll} gap={5}>
        <DialogHeader title={name} onOpenChange={onClose} />
        <HStack gap={2} wrap="wrap">
          <Button label="Previous" size="sm" onClick={() => onStep(-1)} />
          <Button label="Next" size="sm" onClick={() => onStep(1)} />
          <Button
            label="Open in Morph"
            size="sm"
            onClick={() => onOpenInMorph(name, AS_DRAWN)}
          />
        </HStack>
        <Grid columns={{minWidth: 280, repeat: 'fit'}} gap={5}>
          <VStack gap={3}>
            <Picture
              library={library}
              name={name}
              strokeWidth={measures.widthGiven}
            />
            <HStack gap={3} wrap="wrap">
              {LEGEND.map(([kind, label]) => (
                <LegendItem key={kind} kind={kind} label={label} />
              ))}
            </HStack>
          </VStack>
          <VStack gap={5}>
            <VStack gap={2}>
              <Heading level={3}>Structure</Heading>
              <RatingText rating={structure} />
              {aboutStructure.map(reason => (
                <Text key={reason.text}>
                  {`${sentence(reason.text)} ${causeText(reason)}.`}
                </Text>
              ))}
            </VStack>
            <VStack gap={2}>
              <Heading level={3}>Changes</Heading>
              <RatingText rating={changes} />
              {aboutChanges.map(reason => {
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
                      <Text type="supporting" color="secondary">
                        {`${causeText(reason)}.`}
                      </Text>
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
              })}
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

const sentence = (text: string): string =>
  `${text[0].toUpperCase()}${text.slice(1)}.`;
