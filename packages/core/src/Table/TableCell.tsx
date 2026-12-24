// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file TableCell.tsx
 * @input React, StyleX, TableContext, theme tokens, useTableCellStyles
 * @output Exports TableCell component, TableCellProps
 * @position Sub-component; used inside Table children mode
 *
 * SYNC: When modified, update:
 * - /packages/core/src/Table/Table.doc.mjs
 * - /packages/core/src/Table/index.ts
 * - /packages/cli/assets/templates/blocks/components/Table/ (showcase blocks)
 */

import type {ReactNode} from 'react';
import type {BaseProps} from '../BaseProps';
import * as stylex from '@stylexjs/stylex';
import {
  borderVars,
  colorVars,
  spacingVars,
  typeScaleVars,
} from '../theme/tokens.stylex';
import type {StyleXStyles} from '../theme/types';
import type {TableContextActions} from './types';
import {
  hasTableContextActions,
  wrapInTableContextMenu,
} from './tableContextMenu';
import {
  overflowStyles,
  wrapStyles,
  containerEdgeStyles,
  tableRowMarker,
} from './table.stylex';
import {
  useTableContext,
  buildDividerStyles,
  mergeXStyle,
} from './useTableCellStyles';
import {mergeProps} from '../utils/mergeProps';
import {themeProps} from '../utils/themeProps';

/** Props for TableCell — thin `<td>` wrapper */
export interface TableCellProps extends BaseProps<HTMLTableCellElement> {
  /** Ref forwarded to the root element */
  ref?: React.Ref<HTMLTableCellElement>;
  /** Specifies which cells this cell relates to (used on `<td>` acting as a row header). */
  scope?: 'col' | 'row' | 'colgroup' | 'rowgroup';
  /** Space-separated list of header cell IDs this cell is described by. */
  headers?: string;
  /** Number of columns this cell spans. Standard HTML `<td>` attribute. */
  colSpan?: number;
  /** Number of rows this cell spans. Standard HTML `<td>` attribute. */
  rowSpan?: number;
  children?: ReactNode;
  /**
   * StyleX styles for layout customization (margins, positioning, sizing).
   * Must be a `stylex.create()` value — not an inline style object.
   */
  xstyle?: StyleXStyles | StyleXStyles[];
  /**
   * Right-click actions rendered as a context menu around the cell content.
   * The cell owns the wrapper so it controls how the menu interacts with its
   * padding / content. Empty or undefined renders no menu.
   */
  contextMenuActions?: TableContextActions;
}

const densityStyles = stylex.create({
  compact: {
    paddingBlock: spacingVars['--spacing-1'],
    paddingInline: spacingVars['--spacing-2'],
    fontSize: typeScaleVars['--text-body-size'],
    lineHeight: typeScaleVars['--text-body-leading'],
    boxSizing: 'border-box',
  },
  balanced: {
    paddingBlock: spacingVars['--spacing-2'],
    paddingInline: spacingVars['--spacing-3'],
    fontSize: typeScaleVars['--text-body-size'],
    lineHeight: typeScaleVars['--text-body-leading'],
    boxSizing: 'border-box',
  },
  spacious: {
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-4'],
    fontSize: typeScaleVars['--text-body-size'],
    lineHeight: typeScaleVars['--text-body-leading'],
    boxSizing: 'border-box',
  },
});

// When a cell owns a context menu, its padding moves from the `<td>` onto the
// right-click trigger wrapper so the *entire* cell (padding included) opens the
// menu. Without this, right-clicking the padding ring near a cell edge falls
// through to the browser's native menu. These styles set the `<td>`'s own
// padding to 0, so the browser's default cell padding does not add to the
// trigger's. The container edge styles that follow keep the edge inset.
const densityTextStyles = stylex.create({
  compact: {
    paddingBlock: 0,
    paddingInline: 0,
    fontSize: typeScaleVars['--text-body-size'],
    lineHeight: typeScaleVars['--text-body-leading'],
    boxSizing: 'border-box',
  },
  balanced: {
    paddingBlock: 0,
    paddingInline: 0,
    fontSize: typeScaleVars['--text-body-size'],
    lineHeight: typeScaleVars['--text-body-leading'],
    boxSizing: 'border-box',
  },
  spacious: {
    paddingBlock: 0,
    paddingInline: 0,
    fontSize: typeScaleVars['--text-body-size'],
    lineHeight: typeScaleVars['--text-body-leading'],
    boxSizing: 'border-box',
  },
});

const densityPaddingStyles = stylex.create({
  compact: {
    paddingBlock: spacingVars['--spacing-1'],
    paddingInline: spacingVars['--spacing-2'],
  },
  balanced: {
    paddingBlock: spacingVars['--spacing-2'],
    paddingInline: spacingVars['--spacing-3'],
  },
  spacious: {
    paddingBlock: spacingVars['--spacing-3'],
    paddingInline: spacingVars['--spacing-4'],
  },
});

// The trigger wrapper spans the cell's inline size so a right-click across the
// cell opens the menu. It carries the density padding relocated off the `<td>`.
// Its height:100% does not resolve against a row that is taller than the
// cell's content, so there it keeps its content height.
const triggerFillStyles = stylex.create({
  fill: {
    display: 'block',
    boxSizing: 'border-box',
    blockSize: '100%',
    inlineSize: '100%',
  },
});

const contextMenuCellStyles = stylex.create({
  cell: {
    blockSize: '100%',
  },
});

// A border on a `tr` draws nothing under separate borders, so the cells take
// their row's and draw it: top and bottom on every cell, the sides on the
// first and last. The row sets the row divider too (TableRow).
const rowBorderStyles = stylex.create({
  cell: {
    borderTopWidth: 'inherit',
    borderTopStyle: 'inherit',
    borderTopColor: 'inherit',
    // An open row expansion sets --_table-open-row-divider-width to 0 on its
    // row: its panel carries the divider below the row
    // (plugins/rowExpansion), so the row and its panel read as one unit.
    borderBottomWidth: 'var(--_table-open-row-divider-width, inherit)',
    borderBottomStyle: 'inherit',
    borderBottomColor: 'inherit',
    borderInlineStartWidth: {default: null, ':first-child': 'inherit'},
    borderInlineStartStyle: {default: null, ':first-child': 'inherit'},
    borderInlineStartColor: {default: null, ':first-child': 'inherit'},
    borderInlineEndWidth: {default: null, ':last-child': 'inherit'},
    borderInlineEndStyle: {default: null, ':last-child': 'inherit'},
    borderInlineEndColor: {default: null, ':last-child': 'inherit'},
  },
});

const dividerRowStyles = stylex.create({
  cell: {
    // The width of this cell's divider, for the row overlay a pinned cell
    // paints under it (plugins/stickyColumns). Private plumbing, not a theme API.
    '--_table-row-divider-width': {
      default: `var(--_table-open-row-divider-width, ${borderVars['--border-width']})`,
      [stylex.when.ancestor(':last-child', tableRowMarker)]: '0px',
    },
    // A plain `<tr>` has no divider to hand down, so its cells draw their own.
    borderBottomWidth: {
      default: borderVars['--border-width'],
      [stylex.when.ancestor(':is(tr)', tableRowMarker)]:
        'var(--_table-open-row-divider-width, inherit)',
    },
    borderBottomStyle: {
      default: 'solid',
      [stylex.when.ancestor(':is(tr)', tableRowMarker)]: 'inherit',
    },
    borderBottomColor: {
      default: colorVars['--color-border'],
      [stylex.when.ancestor(':is(tr)', tableRowMarker)]: 'inherit',
    },
  },
});

const dividerColumnStyles = stylex.create({
  cell: {
    borderInlineEndWidth: {
      default: borderVars['--border-width'],
      ':last-child': 'inherit',
    },
    borderInlineEndStyle: {default: 'solid', ':last-child': 'inherit'},
    borderInlineEndColor: {
      default: colorVars['--color-border'],
      ':last-child': 'inherit',
    },
  },
});

const verticalAlignStyles = stylex.create({
  middle: {
    verticalAlign: 'middle',
  },
  top: {
    verticalAlign: 'top',
  },
  bottom: {
    verticalAlign: 'bottom',
  },
});

/**
 * TableCell — a `<td>` wrapper for children/streaming mode.
 *
 * When used inside `<Table>`, inherits styling from the table context
 * (density padding, divider borders). When used standalone, renders a plain `<td>`.
 *
 * @example
 * ```
 * <TableRow>
 *   <TableCell>Alice</TableCell>
 *   <TableCell>30</TableCell>
 * </TableRow>
 * ```
 */
export function TableCell({
  children,
  xstyle,
  ref,
  className: incomingClassName,
  style: incomingStyle,
  contextMenuActions,
  ...props
}: TableCellProps) {
  const ctx = useTableContext();

  const hasContextMenu = hasTableContextActions(contextMenuActions);

  // When the cell owns a context menu, its density padding is relocated onto
  // the right-click trigger wrapper (see `content` below) so the entire cell —
  // padding included — opens the menu. Otherwise padding lives on the `<td>`.
  const cellStyles: StyleXStyles[] = ctx
    ? [
        hasContextMenu
          ? densityTextStyles[ctx.density]
          : densityStyles[ctx.density],
        ctx.textOverflow === 'truncate' ? overflowStyles.cell : wrapStyles.cell,
        containerEdgeStyles[ctx.density],
        verticalAlignStyles[ctx.verticalAlign],
        rowBorderStyles.cell,
        ...buildDividerStyles(
          ctx,
          dividerRowStyles.cell,
          dividerColumnStyles.cell,
        ),
        ...(hasContextMenu ? [contextMenuCellStyles.cell] : []),
      ]
    : [];

  // The cell owns the context-menu wrapper so it controls how the menu
  // interacts with its padding / content. No-op when no actions. When actions
  // exist we make the trigger fill the cell and carry the density padding so a
  // right-click anywhere in the cell (including the padding ring) opens it.
  const triggerXstyle =
    hasContextMenu && ctx
      ? [triggerFillStyles.fill, densityPaddingStyles[ctx.density]]
      : hasContextMenu
        ? triggerFillStyles.fill
        : undefined;
  const content = wrapInTableContextMenu(
    children,
    contextMenuActions,
    triggerXstyle,
  );

  return (
    <td
      ref={ref}
      {...props}
      {...mergeProps(
        themeProps('table-cell', {density: ctx?.density}),
        stylex.props(...mergeXStyle(cellStyles, xstyle)),
        incomingClassName,
        incomingStyle,
      )}>
      {content}
    </td>
  );
}

TableCell.displayName = 'TableCell';
