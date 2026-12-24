// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';
import type React from 'react';
import {use, type ReactNode} from 'react';
import * as stylex from '@stylexjs/stylex';
import type {BaseProps} from '../BaseProps';
import {mergeProps} from '../utils/mergeProps';
import {themeProps} from '../utils/themeProps';
import {borderVars, colorVars} from '../theme/tokens.stylex';
import {TableContext} from './TableContext';
import {tableHeaderMarker} from './table.stylex';

const styles = stylex.create({
  // The divider below the header, also with the Table's dividers off. A
  // `thead` draws no border under separate borders: its last row takes this
  // one and that row's cells draw it.
  divider: {
    borderBottomWidth: borderVars['--border-width'],
    borderBottomStyle: 'solid',
    borderBottomColor: colorVars['--color-border'],
  },
});

export interface TableHeaderProps extends BaseProps<HTMLTableSectionElement> {
  ref?: React.Ref<HTMLTableSectionElement>;
  children: ReactNode;
}

export function TableHeader({
  ref,
  children,
  xstyle,
  className,
  style,
  ...rest
}: TableHeaderProps) {
  const isInTable = use(TableContext) != null;
  return (
    <thead
      ref={ref}
      {...mergeProps(
        themeProps('table-header'),
        stylex.props(
          isInTable && tableHeaderMarker,
          isInTable && styles.divider,
          xstyle,
        ),
        className,
        style,
      )}
      {...rest}>
      {children}
    </thead>
  );
}
TableHeader.displayName = 'TableHeader';
