// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file IconCard.tsx
 * @input One evaluated icon and its library
 * @output Exports `IconCard`: the icon with its main problem, and its ratings
 * @position TopoIcon playground, evaluation; the grid of EvaluateView.tsx
 */

import {memo} from 'react';
import * as stylex from '@stylexjs/stylex';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {HStack} from '@astryxdesign/core/HStack';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {AS_DRAWN, drawingPaths, type IconLibrary} from '../engine';
import {IconDrawing} from '../IconDrawing';
import type {EvaluatedIcon} from './job';
import {sentence, settingsFor} from './problem';
import {RATING_LABEL} from './rating';
import {RatingText} from './RatingText';
import {RedrawDrawing} from './RedrawDrawing';

const SIZE = 64;

const styles = stylex.create({
  name: {overflowWrap: 'anywhere'},
});

/** The redraw for a wrong structure, else the first change that fails. */
function Problem({library, icon}: {library: IconLibrary; icon: EvaluatedIcon}) {
  const {name, structure, reasons, picture} = icon;
  if (structure === 'wrong' || structure === 'partly') {
    const paths = drawingPaths(library, name, 'outline');
    return (
      <RedrawDrawing
        d={paths.map(path => path.d).join('')}
        picture={picture}
        size={SIZE}
      />
    );
  }
  return (
    <IconDrawing
      library={library}
      name={name}
      settings={(reasons[0] && settingsFor(reasons[0], icon)) ?? AS_DRAWN}
      size={SIZE}
    />
  );
}

export const IconCard = memo(
  function IconCard({
    library,
    icon,
    hasProblem,
    onOpen,
  }: {
    library: IconLibrary;
    icon: EvaluatedIcon;
    /** Shows what is wrong with the icon, not the icon as it is drawn. */
    hasProblem: boolean;
    onOpen: (name: string) => void;
  }) {
    const {name, structure, changes, reasons} = icon;
    const reason = reasons[0] ? sentence(reasons[0].text) : '';
    const label = [
      name,
      `Structure: ${RATING_LABEL[structure]}`,
      `Changes: ${RATING_LABEL[changes]}`,
      reason,
    ];
    return (
      <ClickableCard
        label={label.filter(Boolean).join('. ')}
        padding={3}
        onClick={() => onOpen(name)}>
        <VStack gap={2}>
          {hasProblem ? (
            <Problem library={library} icon={icon} />
          ) : (
            <IconDrawing
              library={library}
              name={name}
              settings={AS_DRAWN}
              size={SIZE}
            />
          )}
          <VStack gap={0.5}>
            <Text weight="semibold" xstyle={styles.name}>
              {name}
            </Text>
            {reason && (
              <Text type="supporting" maxLines={2}>
                {reason}
              </Text>
            )}
          </VStack>
          <HStack gap={2} wrap="wrap">
            <RatingText rating={structure} isSmall />
            <RatingText rating={changes} isSmall />
          </HStack>
        </VStack>
      </ClickableCard>
    );
  },
  (a, b) =>
    a.library.model === b.library.model &&
    a.icon === b.icon &&
    a.hasProblem === b.hasProblem &&
    a.onOpen === b.onOpen,
);
