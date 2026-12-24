// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file RatingText.tsx
 * @output Exports `RatingText`: a rating as a mark and a word
 * @position TopoIcon playground, evaluation; the grid, summary and details
 */

import {HStack} from '@astryxdesign/core/HStack';
import {Icon, type IconName} from '@astryxdesign/core/Icon';
import {Text} from '@astryxdesign/core/Text';
import {RATING_LABEL, type ChangeRating, type Structure} from './rating';

const LOOK: Readonly<
  Record<
    Structure | ChangeRating,
    {color: 'error' | 'warning' | 'success' | 'secondary'; icon: IconName}
  >
> = {
  wrong: {color: 'error', icon: 'close'},
  breaks: {color: 'error', icon: 'close'},
  partly: {color: 'warning', icon: 'warning'},
  limited: {color: 'warning', icon: 'warning'},
  right: {color: 'success', icon: 'check'},
  safe: {color: 'success', icon: 'check'},
  solid: {color: 'secondary', icon: 'info'},
};

export function RatingText({rating}: {rating: Structure | ChangeRating}) {
  const {color, icon} = LOOK[rating];
  return (
    <HStack as="span" gap={1} align="center">
      <Icon icon={icon} color={color} size="xsm" />
      <Text type="supporting">{RATING_LABEL[rating]}</Text>
    </HStack>
  );
}
