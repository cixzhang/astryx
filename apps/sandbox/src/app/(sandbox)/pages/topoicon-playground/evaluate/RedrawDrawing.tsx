// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file RedrawDrawing.tsx
 * @input An outline and the redraw of it
 * @output Exports `RedrawDrawing`, the redraw over the original with missing and
 *   extra ink marked, and `RedrawLegend`, what the marks mean
 * @position TopoIcon playground, evaluation; the cards and the details
 */

import {useId} from 'react';
import * as stylex from '@stylexjs/stylex';
import {HStack} from '@astryxdesign/core/HStack';
import {Text} from '@astryxdesign/core/Text';
import {dataVars} from '@astryxdesign/core/theme/dataTokens.stylex';
import {colorVars} from '@astryxdesign/core/theme/tokens.stylex';
import type {NodeKind} from '../skeleton';
import type {RedrawPicture} from './job';

const COLOR = {
  original: colorVars['--color-border-emphasized'],
  missing: dataVars['--color-data-categorical-red'],
  extra: dataVars['--color-data-categorical-blue'],
  line: colorVars['--color-text-primary'],
  node: dataVars['--color-data-categorical-orange'],
  oneSided: dataVars['--color-data-categorical-purple'],
};

const styles = stylex.create({
  mark: {display: 'block', flexShrink: 0},
});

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

function Ink({picture, color}: {picture: RedrawPicture; color: string}) {
  return (
    <>
      <path
        d={picture.lines}
        fill="none"
        stroke={color}
        strokeWidth={picture.strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d={picture.tips} fill={color} />
      {picture.solids.map((d, i) => (
        <path key={i} d={d} fillRule="evenodd" fill={color} />
      ))}
    </>
  );
}

export function RedrawDrawing({
  d,
  picture,
  hasStructure = false,
  label,
  size,
  xstyle,
}: {
  /** The original outline. */
  d: string;
  picture: RedrawPicture | null;
  /** Shows the centrelines, the nodes and strokes with one side too. */
  hasStructure?: boolean;
  /** Without one, the drawing is hidden from screen readers. */
  label?: string;
  size?: number;
  xstyle?: stylex.StyleXStyles;
}) {
  const clip = useId();
  return (
    <svg
      {...stylex.props(styles.mark, xstyle)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label ? 'img' : undefined}
      aria-hidden={label ? undefined : true}
      aria-label={label}>
      <clipPath id={clip}>
        <path d={d} clipRule="evenodd" />
      </clipPath>
      {picture && <Ink picture={picture} color={COLOR.extra} />}
      <path d={d} fillRule="evenodd" fill={COLOR.missing} />
      {picture && (
        <g clipPath={`url(#${clip})`}>
          <Ink picture={picture} color={COLOR.original} />
        </g>
      )}
      {picture && hasStructure && (
        <>
          <path
            d={picture.oneSided}
            fill="none"
            stroke={COLOR.oneSided}
            strokeWidth={0.3}
            strokeDasharray="0.6 0.3"
          />
          <path
            d={picture.lines}
            fill="none"
            stroke={COLOR.line}
            strokeWidth={0.14}
          />
          {picture.nodes.map(({at: [x, y], kind}, i) => (
            <NodeMark key={i} kind={kind} x={x} y={y} />
          ))}
        </>
      )}
    </svg>
  );
}

function LegendItem({kind, label}: {kind: string; label: string}) {
  const color = {
    original: COLOR.original,
    missing: COLOR.missing,
    extra: COLOR.extra,
  }[kind];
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
  ['original', 'Original'],
  ['missing', 'Missing'],
  ['extra', 'Extra'],
  ['line', 'Centreline'],
  ['oneSided', 'Has one side only'],
  ['end', 'End'],
  ['bend', 'Bend'],
  ['junction', 'Junction'],
  ['solid', 'Dot or solid part'],
] as const;

/** The first three are the ink. The others show with `hasStructure`. */
export function RedrawLegend({hasStructure = false}: {hasStructure?: boolean}) {
  return (
    <HStack gap={3} wrap="wrap">
      {LEGEND.slice(0, hasStructure ? undefined : 3).map(([kind, label]) => (
        <LegendItem key={kind} kind={kind} label={label} />
      ))}
    </HStack>
  );
}
