// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file useMeasuredListWindow.ts
 * @input Item keys, a minimum row height, a shared geometry source and a
 *   reader of the mounted rows' heights
 * @output Row and gap segments at measured heights, one focus island, and an
 *   anchor row that keeps its place when rows above it change height
 * @position Prototype of the block-axis hook of the private windowing module
 */
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import {useIsomorphicLayoutEffect} from '../hooks/useIsomorphicLayoutEffect';
import {observeResizeAfterLayout} from '../utils/sharedResizeObserver';
import {
  createListWindowSegments,
  isPositiveFinite,
  type ListWindowSegment,
} from './listWindow';
import {createRowOffsets, type RowOffsets} from './rowOffsets';
import {useListFocusIsland, type ListWindowKey} from './useListFocusIsland';
import type {
  ListWindowGeometry,
  ListWindowGeometrySource,
} from './useListWindow';

const OVERSCAN = 4;
const EMPTY: ListWindowGeometry = Object.freeze({
  viewportHeight: 0,
  scrollTop: 0,
  startOffset: 0,
  isMeasured: false,
});
const getEmpty = () => EMPTY;
const subscribeToNothing = () => () => {};

export interface UseMeasuredListWindowOptions {
  keys: ReadonlyArray<ListWindowKey>;
  rowHeight: number;
  viewportHeight: number;
  canWindow: boolean;
  geometry: ListWindowGeometrySource & {refreshContent?: () => void};
  viewport: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  readRowHeights: (body: HTMLElement) => [index: number, height: number][];
}

interface Tracking {
  keys: ReadonlyArray<ListWindowKey>;
  model: RowOffsets;
  /** Increments when measured heights change the model in place. */
  version: number;
  snapshot: ListWindowGeometry;
  /** A scroll position still to land, and the scrollTop it replaces. */
  pending: {from: number; to: number} | undefined;
}

function findAnchor(
  keys: ReadonlyArray<ListWindowKey>,
  indices: ReadonlyMap<ListWindowKey, number>,
  from: number,
): {oldIndex: number; index: number} | undefined {
  for (let i = from; i < keys.length; i++) {
    const index = indices.get(keys[i]);
    if (index !== undefined) {
      return {oldIndex: i, index};
    }
  }
  for (let i = from - 1; i >= 0; i--) {
    const index = indices.get(keys[i]);
    if (index !== undefined) {
      return {oldIndex: i, index};
    }
  }
  return undefined;
}

export function useMeasuredListWindow({
  keys,
  rowHeight,
  viewportHeight,
  canWindow,
  geometry,
  viewport,
  body,
  readRowHeights,
}: UseMeasuredListWindowOptions) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const stop = geometry.subscribe(onChange);
      // A row that grows without a commit, such as a loaded image, reports
      // here before paint.
      const stopBody =
        body.current == null
          ? null
          : observeResizeAfterLayout(body.current, () =>
              geometry.refreshContent?.(),
            );
      return () => {
        stop();
        stopBody?.();
      };
    },
    [geometry, body],
  );
  const snapshot = useSyncExternalStore(
    canWindow ? subscribe : subscribeToNothing,
    canWindow ? geometry.getSnapshot : getEmpty,
    canWindow ? geometry.getServerSnapshot : getEmpty,
  );
  const indices = useMemo(() => {
    const next = new Map<ListWindowKey, number>();
    if (canWindow) {
      keys.forEach((key, index) => next.set(key, index));
    }
    return next;
  }, [keys, canWindow]);
  const {focusIndex, onItemFocus, onItemBlur} = useListFocusIsland({
    keyIndices: indices,
    isActive: canWindow,
    viewport,
    focusContainer: body,
  });

  const [stored, setTracking] = useState<Tracking>(() => ({
    keys,
    model: createRowOffsets(keys.length, rowHeight),
    version: 0,
    snapshot,
    pending: undefined,
  }));
  let tracking = stored;
  if (canWindow && tracking.keys !== keys) {
    const previous = tracking;
    const model = createRowOffsets(keys.length, previous.model.estimate);
    previous.keys.forEach((key, oldIndex) => {
      const size = previous.model.size(oldIndex);
      const index = size === undefined ? undefined : indices.get(key);
      if (size !== undefined && index !== undefined) {
        model.set(index, size);
      }
    });
    const from = snapshot.scrollTop;
    const top = (previous.pending?.to ?? from) - snapshot.startOffset;
    let to = from;
    if (snapshot.isMeasured && top >= 0 && previous.keys.length > 0) {
      const first = previous.model.indexAt(top);
      const anchor = findAnchor(previous.keys, indices, first);
      const within =
        anchor?.oldIndex === first ? top - previous.model.offset(first) : 0;
      to =
        snapshot.startOffset +
        (anchor === undefined ? 0 : model.offset(anchor.index) + within);
    }
    tracking = {
      keys,
      model,
      version: previous.version + 1,
      snapshot,
      pending: {from, to},
    };
    setTracking(tracking);
  } else if (
    tracking.snapshot !== snapshot &&
    tracking.pending !== undefined &&
    tracking.pending.from !== snapshot.scrollTop
  ) {
    tracking = {...tracking, snapshot, pending: undefined};
    setTracking(tracking);
  }
  const {model, version, pending} = tracking;
  const count = keys.length;
  const isMeasured =
    snapshot.isMeasured && isPositiveFinite(snapshot.viewportHeight);
  const scrollTop = pending?.to ?? snapshot.scrollTop;
  let start = 0;
  let end = count;
  if (canWindow && isMeasured) {
    const top = Math.max(0, scrollTop - snapshot.startOffset);
    const bottom = top + snapshot.viewportHeight;
    start = Math.max(0, model.indexAt(top) - OVERSCAN);
    end = Math.min(count, model.indexAt(bottom) + 1 + OVERSCAN);
  } else if (canWindow) {
    end = Math.min(count, Math.ceil(viewportHeight / rowHeight) + OVERSCAN);
  }
  const segments = useMemo<ListWindowSegment[]>(
    () =>
      createListWindowSegments(
        count,
        index => model.offset(index),
        start,
        end,
        focusIndex,
      ),
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- version tracks in-place model changes
    [count, model, version, start, end, focusIndex],
  );

  // Syncs the scroll position and the size model with the committed rows,
  // before paint, so a wrong estimate never shows as a jump.
  useIsomorphicLayoutEffect(() => {
    const area = viewport.current;
    const section = body.current;
    if (!canWindow || !isMeasured || area == null || section == null) {
      return;
    }
    if (pending !== undefined && Math.abs(area.scrollTop - pending.to) > 0.5) {
      area.scrollTop = pending.to;
    }
    const top = scrollTop - snapshot.startOffset;
    const first = model.indexAt(Math.max(0, top));
    const rows = readRowHeights(section);
    const changed = rows.filter(
      ([index, height]) =>
        height > 0 && Math.abs((model.size(index) ?? -1) - height) > 0.05,
    );
    if (changed.length === 0) {
      return;
    }
    // The first visible row that was already on screen keeps its place.
    let anchor = first;
    const bottom = top + snapshot.viewportHeight;
    for (const [index] of rows) {
      if (
        index >= first &&
        model.size(index) !== undefined &&
        model.offset(index) < bottom
      ) {
        anchor = index;
        break;
      }
    }
    const isKnown = model.size(anchor) !== undefined;
    const isAtEnd =
      !isKnown &&
      top > 0 &&
      scrollTop + snapshot.viewportHeight >=
        snapshot.startOffset + model.offset(count) - 1;
    const before = model.offset(anchor);
    const known = changed.filter(([index]) => model.size(index) !== undefined);
    // Most known rows changed together, as after a text-size or column width
    // change, so heights kept for unmounted rows are stale too.
    const isStale = known.length > 2 && known.length * 2 > rows.length;
    const next = isStale ? createRowOffsets(count, model.estimate) : model;
    for (const [index, height] of isStale ? rows : changed) {
      next.set(index, height);
    }
    const mean = Math.max(rowHeight, next.mean() ?? rowHeight);
    if (Math.abs(mean - next.estimate) > next.estimate * 0.1) {
      next.estimate = mean;
    }
    const to = isAtEnd
      ? snapshot.startOffset + next.offset(count) - snapshot.viewportHeight
      : scrollTop + next.offset(anchor) - before;
    setTracking({
      keys,
      model: next,
      version: version + 1,
      snapshot,
      pending:
        Math.abs(to - scrollTop) > 0.5
          ? {from: snapshot.scrollTop, to}
          : pending,
    });
  });

  return {segments, isWindowed: canWindow, onItemFocus, onItemBlur};
}
