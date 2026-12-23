// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file useTableStickyColumns.tsx
 * @input React, StyleX, theme tokens, Table types
 * @output Exports useTableStickyColumns hook and UseTableStickyColumnsConfig type; declares its pinned runs to Table
 * @position Sticky-columns plugin; consumed by Table via plugins prop
 *
 * SYNC: When modified, update these files to stay in sync:
 * - /packages/core/src/Table/Table.doc.mjs (sticky-columns documentation)
 * - /packages/core/src/Table/index.ts (exports)
 */

import {useCallback, useMemo, useRef, type CSSProperties} from 'react';
import * as stylex from '@stylexjs/stylex';
import {registerCountIndependentPlugin} from '../../tableRowContextUsage';
import {scrollEdgeFadeOff} from '../../../hooks/scrollEdgeFade';

import {colorVars, durationVars, easeVars} from '../../../theme/tokens.stylex';
import type {
  TableColumn,
  TablePlugin,
  HeaderCellRenderProps,
  BodyCellRenderProps,
  ScrollWrapperRenderProps,
  TableRenderContext,
} from '../../types';
import {resolveColumnFloorWidths} from '../../columnUtils';
import {
  getLogicalPositionExtraVar,
  getLogicalPositionRenderer,
} from '../../tableColumnAdmission';
import {
  registerPinnedColumnRuns,
  type PinnedColumnRuns,
} from '../../tablePinnedColumnRuns';

// =============================================================================
// Config
// =============================================================================

/**
 * Config for {@link useTableStickyColumns}. Provide at least one of
 * `startKeys` / `endKeys` to pin columns.
 *
 * @remarks Every field is optional by design, so `useTableStickyColumns({})`
 * compiles and is an intentional no-op that pins nothing — the hook returns a
 * plugin that passes every cell through untouched. This lets callers compute
 * the config conditionally (e.g. `endKeys: enabled ? ['notes'] : undefined`)
 * without branching on whether to install the plugin at all.
 */
export interface UseTableStickyColumnsConfig {
  /**
   * Column keys pinned to the START (inline-start / left in LTR) edge — the
   * contiguous run from the first column through the last listed key.
   */
  startKeys?: string[];
  /**
   * Column keys pinned to the END (inline-end / right in LTR) edge — the
   * contiguous run from the first listed key through the last column.
   */
  endKeys?: string[];
}

// =============================================================================
// Width helpers
// =============================================================================

// Pinned offsets only matter while the table overflows, and an overflowing
// table renders at its minimum width. Offsets therefore accumulate the widths
// Table layout gives each column at that width (resolveColumnFloorWidths), so a
// pinned block stays contiguous for pixel, proportional, and width-less mixes.

/**
 * A pinned offset as a CSS length: the floors before the column plus the extra
 * width a windowed table gives each row-number column among them.
 */
function toOffset(pixels: number, extras: number[]): string {
  if (extras.length === 0) {
    return `${pixels}px`;
  }
  const parts = extras.map(
    index => `var(${getLogicalPositionExtraVar(index)}, 0px)`,
  );
  return `calc(${pixels}px + ${parts.join(' + ')})`;
}

/**
 * Columns pinned to the START edge → cumulative inline offset. The pinned
 * block is the contiguous run from column 0 through the last key in `startKeys`
 * (inclusive of any synthetic columns before it). `null` if none / no context.
 */
function computeStartOffsets(
  columns: ReadonlyArray<TableColumn<Record<string, unknown>>> | undefined,
  startKeys: string[],
): Map<string, string> | null {
  if (!columns || columns.length === 0 || startKeys.length === 0) {
    return null;
  }
  let lastStickyIndex = -1;
  for (let i = 0; i < columns.length; i++) {
    if (startKeys.includes(columns[i].key)) {
      lastStickyIndex = i;
    }
  }
  if (lastStickyIndex === -1) {
    return null;
  }
  const widths = resolveColumnFloorWidths(columns);
  const offsets = new Map<string, string>();
  const extras: number[] = [];
  let cumulative = 0;
  for (let i = 0; i <= lastStickyIndex; i++) {
    offsets.set(columns[i].key, toOffset(cumulative, extras));
    cumulative += widths.get(columns[i].key) ?? 0;
    if (getLogicalPositionRenderer(columns[i]) != null) {
      extras.push(i);
    }
  }
  return offsets;
}

/**
 * Mirror of {@link computeStartOffsets} for the END edge — contiguous run from
 * the first key in `endKeys` through the last column, offsets accumulating from
 * the end (last column = 0). `null` if none.
 */
function computeEndOffsets(
  columns: ReadonlyArray<TableColumn<Record<string, unknown>>> | undefined,
  endKeys: string[],
): Map<string, string> | null {
  if (!columns || columns.length === 0 || endKeys.length === 0) {
    return null;
  }
  let firstStickyIndex = -1;
  for (let i = 0; i < columns.length; i++) {
    if (endKeys.includes(columns[i].key)) {
      firstStickyIndex = i;
      break;
    }
  }
  if (firstStickyIndex === -1) {
    return null;
  }
  const widths = resolveColumnFloorWidths(columns);
  const offsets = new Map<string, string>();
  const extras: number[] = [];
  let cumulative = 0;
  for (let i = columns.length - 1; i >= firstStickyIndex; i--) {
    offsets.set(columns[i].key, toOffset(cumulative, extras));
    cumulative += widths.get(columns[i].key) ?? 0;
    if (getLogicalPositionRenderer(columns[i]) != null) {
      extras.push(i);
    }
  }
  return offsets;
}

/**
 * The pinned runs as column counts. A column in both runs pins to the start,
 * as resolveStickySide does.
 */
function countPinnedRuns(
  columns: ReadonlyArray<TableColumn<Record<string, unknown>>>,
  startKeys: string[],
  endKeys: string[],
): PinnedColumnRuns {
  let startCount = 0;
  columns.forEach((column, index) => {
    if (startKeys.includes(column.key)) {
      startCount = index + 1;
    }
  });
  const firstEnd = columns.findIndex(column => endKeys.includes(column.key));
  return {
    startCount,
    endCount:
      firstEnd === -1 ? 0 : columns.length - Math.max(firstEnd, startCount),
  };
}

type StickySide = {edge: 'start' | 'end'; offset: string};

/**
 * Resolves how one column is pinned from the precomputed offsets. A key on
 * both edges resolves to start. Returns `null` for a column that is not
 * pinned.
 */
function resolveStickySide(
  offsets: PinnedOffsets,
  columnKey: string,
): StickySide | null {
  if (offsets.start?.has(columnKey)) {
    return {edge: 'start', offset: offsets.start.get(columnKey) ?? '0px'};
  }
  if (offsets.end?.has(columnKey)) {
    return {edge: 'end', offset: offsets.end.get(columnKey) ?? '0px'};
  }
  return null;
}

interface PinnedOffsets {
  start: Map<string, string> | null;
  end: Map<string, string> | null;
}

/**
 * Returns a reader of the pinned offsets for a column list. The offsets
 * depend only on the columns and the pinned keys. Each cell of a render reads
 * one result.
 */
function createPinnedOffsetsReader(
  startKeys: string[],
  endKeys: string[],
): (
  columns: ReadonlyArray<TableColumn<Record<string, unknown>>> | undefined,
) => PinnedOffsets {
  let lastColumns:
    ReadonlyArray<TableColumn<Record<string, unknown>>> | undefined;
  let last: PinnedOffsets | undefined;
  return columns => {
    if (last === undefined || columns !== lastColumns) {
      lastColumns = columns;
      last = {
        start: computeStartOffsets(columns, startKeys),
        end: computeEndOffsets(columns, endKeys),
      };
    }
    return last;
  };
}

// =============================================================================
// Styles
// =============================================================================

// Scroll-state CSS variables set on the scroll container by the layout ref;
// the cell ::after shadows read them so each edge's shadow only shows when
// content is hidden behind it. (A variable, not stylex.when.ancestor, because
// StyleX ancestor selectors are pseudo-class only — not scroll state.)
const SHADOW_VAR_START = '--table-sticky-shadow-start';
const SHADOW_VAR_END = '--table-sticky-shadow-end';

/** Marks a pinned cell. */
const PINNED_PROPS: Record<string, string> = {'data-astryx-table-pinned': ''};
const ROW_OVERLAY = 'var(--table-row-overlay, transparent)';

const stickyStyles = stylex.create({
  cell: {
    position: 'sticky',
    // Opaque base (overridable; defaults to the card token, the common
    // container) so scrolled content doesn't show through the pinned column.
    backgroundColor: `var(--table-sticky-background, ${colorVars['--color-background-card']})`,
    // Replay the row's overlay on a ::before layer (above the base, below text)
    // so the pinned column mirrors the row's striping/hover exactly via
    // --table-row-overlay. Transitions background-COLOR (not background-image)
    // so hover stays smooth at rest, not just when GPU-promoted while scrolled.
    '::before': {
      content: '""',
      position: 'absolute',
      inset: 0,
      zIndex: -1,
      pointerEvents: 'none',
      backgroundColor: ROW_OVERLAY,
      transitionProperty: 'background-color',
      transitionDuration: {
        default: durationVars['--duration-fast'],
        '@media (prefers-reduced-motion: reduce)': '0s',
      },
      transitionTimingFunction: easeVars['--ease-standard'],
    },
    // The ::before ends at the padding box. This strip puts the overlay under
    // the divider too, so a translucent divider looks as it does on the row.
    backgroundImage: `linear-gradient(${ROW_OVERLAY}, ${ROW_OVERLAY})`,
    backgroundOrigin: 'border-box',
    backgroundPosition: 'bottom',
    backgroundRepeat: 'no-repeat',
    backgroundSize: '100% var(--_table-row-divider-width, 0px)',
    // Sticky cells need visible overflow so the shadow ::after can bleed out.
    overflow: 'visible',
  },
  headerCell: {
    // Header cells stack above body cells; both stack above non-sticky cells.
    zIndex: 3,
  },
  bodyCell: {
    zIndex: 1,
  },
});

// Soft drop shadow over the scrolling region (a standard sticky-column shadow treatment).
// A ::after gradient strip just past the pinned edge (visible thanks to the
// cell's overflow: visible). Opacity is gated by the scroll-state variable above.
const SHADOW_WIDTH = '6px';
const SHADOW_TINT = colorVars['--color-shadow'];
const shadowStyles = stylex.create({
  // start-pinned: shadow falls toward inline-end (over scrolled content).
  // insetInlineEnd anchors the strip to the column's inline-end edge; the strip
  // must then be nudged one full width OUTWARD (past that edge) into the
  // scrolled region. Outward is +X under LTR (inline-end = right) but −X under
  // RTL (inline-end = left), and the fade must run from the pinned edge toward
  // content in each direction — hence both transform and gradient flip on dir.
  start: {
    '::after': {
      content: '""',
      position: 'absolute',
      top: 0,
      bottom: 0,
      insetInlineEnd: 0,
      width: SHADOW_WIDTH,
      transform: {
        default: 'translateX(100%)',
        ':is([dir="rtl"] *)': 'translateX(-100%)',
      },
      pointerEvents: 'none',
      transitionProperty: 'opacity',
      // Under reduced motion the shadow keeps its short cross-fade, on every
      // pointer: it appears and disappears.
      transitionDuration: '150ms',
      transitionTimingFunction: 'ease',
      opacity: `var(${SHADOW_VAR_START}, 0)`,
      backgroundImage: {
        default: `linear-gradient(to right, ${SHADOW_TINT}, transparent)`,
        ':is([dir="rtl"] *)': `linear-gradient(to left, ${SHADOW_TINT}, transparent)`,
      },
    },
  },
  // end-pinned: shadow falls toward inline-start (over scrolled content).
  // insetInlineStart anchors the strip to the column's inline-start edge; the
  // strip is nudged one full width OUTWARD into content — −X under LTR
  // (inline-start = left) but +X under RTL (inline-start = right) — with the
  // gradient fading from the pinned edge toward content in each direction.
  end: {
    '::after': {
      content: '""',
      position: 'absolute',
      top: 0,
      bottom: 0,
      insetInlineStart: 0,
      width: SHADOW_WIDTH,
      transform: {
        default: 'translateX(-100%)',
        ':is([dir="rtl"] *)': 'translateX(100%)',
      },
      pointerEvents: 'none',
      transitionProperty: 'opacity',
      // Under reduced motion the shadow keeps its short cross-fade, on every
      // pointer: it appears and disappears.
      transitionDuration: '150ms',
      transitionTimingFunction: 'ease',
      opacity: `var(${SHADOW_VAR_END}, 0)`,
      backgroundImage: {
        default: `linear-gradient(to left, ${SHADOW_TINT}, transparent)`,
        ':is([dir="rtl"] *)': `linear-gradient(to right, ${SHADOW_TINT}, transparent)`,
      },
    },
  },
});

// Stable empty default so an unset start/end doesn't allocate a fresh array
// (and bust the memo) on every render.
const EMPTY: string[] = [];

/** Sets an edge's shadow variable on the scroll container when it changes. */
function writeShadow(el: HTMLElement, name: string, isShown: boolean): void {
  const value = isShown ? '1' : '0';
  if (el.style.getPropertyValue(name) !== value) {
    el.style.setProperty(name, value);
  }
}

// =============================================================================
// Hook
// =============================================================================

export function useTableStickyColumns<T extends Record<string, unknown>>(
  config: UseTableStickyColumnsConfig,
): TablePlugin<T> {
  const {startKeys, endKeys} = config;
  const start = startKeys ?? EMPTY;
  const end = endKeys ?? EMPTY;

  // The pinned keys by value. Table reuses rows and cells whose inputs keep
  // their identity, so the plugin object changes when, and only when, the
  // pinned keys do: every body cell then reads the new pinning.
  const pinnedKeys = JSON.stringify([start, end]);
  const pinned = useMemo(() => {
    const [pinnedStart, pinnedEnd] = JSON.parse(pinnedKeys) as [
      string[],
      string[],
    ];
    return {start: pinnedStart, end: pinnedEnd};
  }, [pinnedKeys]);

  // Scroll-aware shadows: toggle CSS variables on the scroll container so each
  // edge's shadow only paints when there is hidden, horizontally-scrolled
  // content behind that edge. Implemented with a callback ref + scroll/resize
  // listeners (synchronizing with the DOM) rather than React state, so
  // scrolling never triggers re-renders.
  const detachRef = useRef<(() => void) | null>(null);
  // The scroll container's merged ref, kept while the inner ref is the same.
  const mergedScrollWrapperRef = useRef<{
    inner: ScrollWrapperRenderProps['htmlProps']['ref'] | null;
    merged: (node: HTMLDivElement | null) => void;
  } | null>(null);
  const attachScrollShadow = useCallback((el: HTMLDivElement | null) => {
    detachRef.current?.();
    detachRef.current = null;
    if (!el) {
      return;
    }
    // Writes both edges: only pinned cells read them, so a change of the
    // pinned keys needs no write.
    const update = () => {
      const maxScroll = el.scrollWidth - el.clientWidth;
      // RTL-safe scroll position. Spec-compliant browsers report a NEGATIVE
      // scrollLeft under RTL (0 at the inline-start edge, decreasing toward the
      // inline-end edge), so a raw `scrollLeft > 1` start test would never fire
      // and the end test would be wrong-signed. Math.abs collapses both
      // conventions to a distance-from-inline-start, matching the repo's own
      // useScrollOverflow (overflowStart/overflowEnd use Math.abs, tolerance 1).
      // No-op under LTR where scrollLeft is already >= 0.
      const pos = Math.abs(el.scrollLeft);
      const hasOverflow = maxScroll > 1;
      writeShadow(el, SHADOW_VAR_START, hasOverflow && pos > 1);
      writeShadow(el, SHADOW_VAR_END, hasOverflow && pos < maxScroll - 1);
    };
    el.addEventListener('scroll', update, {passive: true});
    if (typeof ResizeObserver === 'undefined') {
      update();
      detachRef.current = () => el.removeEventListener('scroll', update);
      return;
    }
    // The table too: columns added or widened change what scrolls without
    // resizing the wrapper. A commit can mount a new table in the same wrapper
    // (column windowing turned on or off). The old table's removal notifies
    // the observer, which then follows the new one.
    let table: HTMLTableElement | null = null;
    const resizeObserver = new ResizeObserver(() => {
      observeTable();
      update();
    });
    const observeTable = () => {
      const current = el.querySelector('table');
      if (current === table) {
        return;
      }
      if (table != null) {
        resizeObserver.unobserve(table);
      }
      table = current;
      if (table != null) {
        resizeObserver.observe(table);
      }
    };
    resizeObserver.observe(el);
    observeTable();
    detachRef.current = () => {
      el.removeEventListener('scroll', update);
      resizeObserver.disconnect();
    };
  }, []);

  const readOffsets = useMemo(
    () => createPinnedOffsetsReader(pinned.start, pinned.end),
    [pinned],
  );
  const plugin = useMemo(
    (): TablePlugin<T> => ({
      rowModel: 'flat',
      transformHeaderCell(
        props: HeaderCellRenderProps,
        column: TableColumn<T>,
      ): HeaderCellRenderProps {
        const side = resolveStickySide(readOffsets(props.columns), column.key);
        if (!side) {
          return props;
        }
        // position/inline-offset are runtime values → set via inline style so
        // they are authoritative regardless of plugin composition order (the
        // resize plugin also writes inline style on header cells).
        //
        // `position` belongs inline for the same reason, and used not to be:
        // it was left to `stickyStyles.cell`, which put it in the same xstyle
        // array the resize plugin appends `position: relative` to for its
        // handle's containing block. Whichever plugin was appended later won,
        // so a pinned column silently stopped pinning depending on the order
        // the caller happened to write `plugins={{ ... }}`. Inline wins over
        // both, which makes the composition order-independent instead of
        // buying a lucky order from the plugin sequence.
        const offsetStyle: CSSProperties =
          side.edge === 'start'
            ? {position: 'sticky', insetInlineStart: side.offset}
            : {position: 'sticky', insetInlineEnd: side.offset};
        return {
          ...props,
          htmlProps: {
            ...props.htmlProps,
            ...PINNED_PROPS,
            style: {...props.htmlProps.style, ...offsetStyle},
          },
          xstyle: [
            ...props.xstyle,
            stickyStyles.cell,
            stickyStyles.headerCell,
            side.edge === 'start' ? shadowStyles.start : shadowStyles.end,
          ],
        };
      },

      transformBodyCell(
        props: BodyCellRenderProps,
        column: TableColumn<T>,
      ): BodyCellRenderProps {
        const side = resolveStickySide(readOffsets(props.columns), column.key);
        if (!side) {
          return props;
        }
        const offsetStyle: CSSProperties =
          side.edge === 'start'
            ? {insetInlineStart: side.offset}
            : {insetInlineEnd: side.offset};
        return {
          ...props,
          htmlProps: {
            ...props.htmlProps,
            ...PINNED_PROPS,
            style: {...props.htmlProps.style, ...offsetStyle},
          },
          xstyle: [
            ...props.xstyle,
            stickyStyles.cell,
            stickyStyles.bodyCell,
            side.edge === 'start' ? shadowStyles.start : shadowStyles.end,
          ],
        };
      },

      transformScrollWrapper(
        props: ScrollWrapperRenderProps,
        context?: TableRenderContext,
      ): ScrollWrapperRenderProps {
        // Children mode pins no cell, so the wrapper keeps its fade and gets
        // no shadow. With no pinned edges there is nothing to gate either.
        if (
          context?.mode === 'children' ||
          (pinned.start.length === 0 && pinned.end.length === 0)
        ) {
          return props;
        }
        // Compose with any ref a prior plugin (e.g. virtualization) set on the
        // scroll container. One merged ref per inner ref, so React does not
        // re-attach it on every render while the plugins composed with this
        // one keep theirs stable too (column resize does): the scroll
        // listener and the resize observer attach once.
        const existingRef = props.htmlProps.ref ?? null;
        const cached = mergedScrollWrapperRef.current;
        const mergedRef =
          cached != null && cached.inner === existingRef
            ? cached.merged
            : (node: HTMLDivElement | null) => {
                attachScrollShadow(node);
                if (typeof existingRef === 'function') {
                  existingRef(node);
                } else if (existingRef != null) {
                  // RefObject — assign through its writable `.current`.
                  existingRef.current = node;
                }
              };
        mergedScrollWrapperRef.current = {
          inner: existingRef,
          merged: mergedRef,
        };
        return {
          ...props,
          htmlProps: {...props.htmlProps, ref: mergedRef},
          // A pinned edge marks its hidden columns with its own shadow, and
          // the pinned column sits at that edge, so the edge does not fade.
          xstyle: [
            ...props.xstyle,
            ...(pinned.start.length > 0 ? [scrollEdgeFadeOff.start] : []),
            ...(pinned.end.length > 0 ? [scrollEdgeFadeOff.end] : []),
          ],
        };
      },
    }),
    // `attachScrollShadow` is stable, and `readOffsets` changes only with
    // `pinned`. So the plugin object changes only when the pinned keys change.
    [attachScrollShadow, readOffsets, pinned],
  );
  registerPinnedColumnRuns(plugin, columns =>
    countPinnedRuns(columns, pinned.start, pinned.end),
  );
  return registerCountIndependentPlugin(plugin);
}
