// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file useTableMeasuredWindow.ts
 * @input Parent-admitted keys, geometry source and DOM refs
 * @output Table's row window at measured row heights
 * @position Prototype adapter over `virtualization/useMeasuredListWindow`
 */
import {useMemo} from 'react';
import {useMeasuredListWindow} from '../../../virtualization/useMeasuredListWindow';
import {
  getTableVirtualizationConfig,
  type TableRowsWindowing,
} from '../../tableColumnWindowing';
import type {TableWindowResult, UseTableWindowOptions} from './useTableWindow';
import {useTableWindow} from './useTableWindow';

const NO_WIDTHS: ReadonlyMap<number, number> = new Map();

/** A row's height runs to the next row's start, so it holds detail rows. */
function readRowHeights(body: HTMLElement): [number, number][] {
  const heights: [number, number][] = [];
  let index = -1;
  let top = 0;
  const close = (bottom: number) => {
    if (index >= 0) {
      heights.push([index, bottom - top]);
    }
  };
  for (const row of Array.from((body as HTMLTableSectionElement).rows)) {
    const logicalIndex = row.getAttribute('data-table-logical-index');
    if (logicalIndex == null && row.getAttribute('aria-hidden') !== 'true') {
      continue;
    }
    const start = row.getBoundingClientRect().top;
    close(start);
    index = logicalIndex == null ? -1 : Number(logicalIndex);
    top = start;
  }
  if (index >= 0) {
    close(body.getBoundingClientRect().bottom);
  }
  return heights;
}

export function useTableMeasuredWindow<T>({
  capability,
  keys,
  isAdmitted,
  viewport,
  body,
  geometry,
}: UseTableWindowOptions<T>): TableWindowResult {
  const config = getTableVirtualizationConfig(capability);
  const {segments, isWindowed, onItemFocus, onItemBlur} = useMeasuredListWindow(
    {
      keys,
      rowHeight: config?.rowHeight ?? 1,
      viewportHeight: config?.initialViewportHeight ?? 1,
      canWindow: isAdmitted && config != null && keys.length > 0,
      geometry,
      viewport,
      body,
      readRowHeights,
    },
  );
  return useMemo(
    () => ({
      segments,
      logicalPositionWidths: NO_WIDTHS,
      isWindowed,
      isFixedHeight: false,
      onRowFocus: onItemFocus,
      onRowBlur: onItemBlur,
    }),
    [segments, isWindowed, onItemFocus, onItemBlur],
  );
}

export const PROTOTYPE_WINDOWING: Record<
  'custom' | 'clip' | 'measured',
  TableRowsWindowing
> = {
  custom: {useWindow: useTableWindow, rowMode: 'custom'},
  clip: {useWindow: useTableWindow, rowMode: 'clip'},
  measured: {useWindow: useTableMeasuredWindow, rowMode: 'measured'},
};
