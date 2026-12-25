// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file ChatVirtualizerSharedEngine.tsx
 * @input ChatVirtualizer's props and the shared measured windowing engine
 * @output ChatVirtualizer with the same public API, drawn by the shared engine
 * @position Prototype: what a chat adapter over the shared engine costs
 */
import * as React from 'react';
import * as stylex from '@stylexjs/stylex';
import {useScrollableArea} from '@astryxdesign/core/hooks';
import {useTranslator} from '@astryxdesign/core/i18n';
import {
  useMeasuredListWindow,
  type ListWindowAnchor,
} from '@astryxdesign/core/internal/virtualization';
import {createChatScrollGeometry} from './chatScrollGeometry';
import type {ChatVirtualizerProps} from './ChatVirtualizer';

export type {
  ChatVirtualizerHandle,
  ChatVirtualizerProps,
} from './ChatVirtualizer';

const styles = stylex.create({
  content: {display: 'flow-root', flexShrink: 0, alignSelf: 'stretch'},
  scroller: {position: 'relative'},
});

function readRowHeights(content: HTMLElement): [number, number][] {
  const heights: [number, number][] = [];
  for (const row of content.children) {
    const index = (row as HTMLElement).dataset.index;
    if (index !== undefined) {
      heights.push([Number(index), row.getBoundingClientRect().height]);
    }
  }
  return heights;
}

const FOLLOW: ListWindowAnchor = {type: 'end', distance: 0};

/** The rows after the last row the previous list held, if it held one. */
function tailStart(
  keys: readonly string[],
  previous: ReadonlySet<string>,
): number {
  for (let i = keys.length - 1; i >= 0; i--) {
    if (previous.has(keys[i])) {
      return i + 1;
    }
  }
  return previous.size === 0 && keys.length === 1 ? 0 : keys.length;
}

export function ChatVirtualizer<T>({
  data,
  getRowKey,
  renderItem,
  estimatedItemSize = 120,
  handleRef,
  scrollElement,
  endThreshold = 24,
  overscanTop = 1600,
  overscanBottom = 600,
  label,
  style,
  className,
}: ChatVirtualizerProps<T>): React.ReactNode {
  const t = useTranslator();
  const isAttached = scrollElement !== undefined;
  const {getViewportProps, getContentProps} = useScrollableArea({
    axis: 'block',
    stickyContainment: 'always',
    keyboardAccess: {
      owner: 'viewport',
      label: label ?? t('@astryx.chatVirtualizer.label'),
    },
  });
  const ownScroller = React.useRef<HTMLElement>(null);
  const content = React.useRef<HTMLDivElement>(null);
  const viewport = React.useMemo(
    () => (isAttached ? {current: scrollElement} : ownScroller),
    [isAttached, scrollElement],
  );
  const geometry = React.useMemo(
    () =>
      createChatScrollGeometry(
        () => viewport.current,
        () => content.current,
      ),
    [viewport],
  );
  const [anchor, setAnchor] = React.useState(FOLLOW);
  React.useImperativeHandle(
    handleRef,
    () => ({
      scrollToDistanceFromBottomPx: (distance = 0) =>
        setAnchor({type: 'end', distance}),
      anchorToKey: (key, offset = 0) =>
        setAnchor({type: 'item', key: String(key), offset}),
    }),
    [],
  );
  // Rows are keyed by data identity, as the public contract says.
  const keys = React.useMemo(
    () => data.map((item, index) => String(getRowKey(item, index))),
    [data],
  );
  const [news, setNews] = React.useState(() => ({
    keys,
    known: new Set(keys) as ReadonlySet<string>,
    from: keys.length,
    tail: keys.length,
  }));
  let arrived = news;
  if (news.keys !== keys) {
    const tail = tailStart(keys, news.known);
    arrived = {
      keys,
      known: new Set(keys),
      tail,
      from: Math.min(
        tail,
        news.from < news.keys.length
          ? keys.lastIndexOf(news.keys[news.from]) >>> 0
          : keys.length,
      ),
    };
    setNews(arrived);
  }
  const estimate =
    typeof estimatedItemSize === 'number'
      ? estimatedItemSize
      : data.length > 0
        ? estimatedItemSize(data[0], 0)
        : 120;
  const {segments, totalHeight, onItemFocus, onItemBlur} =
    useMeasuredListWindow({
      keys,
      rowHeight: estimate,
      minimumEstimate: 1,
      viewportHeight: 1,
      canWindow: scrollElement !== null,
      geometry,
      viewport,
      body: content,
      readRowHeights,
      overscan: React.useMemo(
        () => ({before: overscanTop, after: overscanBottom}),
        [overscanTop, overscanBottom],
      ),
      anchor,
      endThreshold,
      keepRange: React.useMemo(
        () =>
          arrived.from < keys.length
            ? {start: arrived.from, end: keys.length}
            : undefined,
        [arrived.from, keys.length],
      ),
    });

  // News that the window reached is history from then on.
  const lastSegment = segments.at(-1);
  if (
    arrived.from < keys.length &&
    segments.filter(segment => segment.type === 'rows').length === 1 &&
    lastSegment?.type === 'rows'
  ) {
    setNews({...arrived, from: keys.length});
  }

  const mounted = new Set<string>();
  const row = (index: number) => {
    const key = keys[index];
    mounted.add(key);
    return (
      <div
        key={key}
        data-pkey={key}
        data-index={index}
        onFocus={event => onItemFocus(key, event.currentTarget)}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            onItemBlur();
          }
        }}>
        {renderItem({item: data[index], index})}
      </div>
    );
  };
  const gap = (name: string, height: number) => (
    <div key={`gap:${name}`} aria-hidden style={{height}} />
  );
  const shown = scrollElement === null ? [] : segments;
  const children = shown.flatMap((segment, position) =>
    segment.type === 'rows'
      ? Array.from({length: segment.end - segment.start}, (_, i) =>
          row(segment.start + i),
        )
      : position === 0 || position === shown.length - 1
        ? []
        : [gap(String(position), segment.height)],
  );
  const lead = shown[0];
  const trail = shown.at(-1);

  // Marks mounted history as busy, so the log does not read it as new.
  const previouslyMounted = React.useRef<ReadonlySet<string>>(new Set());
  const announced = React.useRef(new Set<string>());
  const firstNews = arrived.tail;
  React.useLayoutEffect(() => {
    const block = content.current;
    const before = previouslyMounted.current;
    previouslyMounted.current = mounted;
    const news = announced.current;
    const unread = new Set(keys.slice(firstNews));
    const isHistory = [...mounted].some(
      key => !before.has(key) && (!unread.has(key) || news.has(key)),
    );
    for (const key of mounted) {
      if (unread.has(key)) {
        news.add(key);
      }
    }
    if (block == null || !isHistory) {
      return;
    }
    block.setAttribute('aria-busy', 'true');
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => block.removeAttribute('aria-busy'));
    });
  });

  const contentProps = {
    ref: content,
    xstyle: styles.content,
  };
  const {xstyle, ...domProps} = isAttached
    ? contentProps
    : getContentProps<HTMLDivElement>(contentProps);
  const block = (
    <div
      {...domProps}
      {...stylex.props(xstyle)}
      style={{minHeight: totalHeight}}>
      {gap('start', lead?.type === 'gap' ? lead.height : 0)}
      {children}
      {gap('end', trail?.type === 'gap' && shown.length > 1 ? trail.height : 0)}
    </div>
  );
  return isAttached ? (
    block
  ) : (
    <div
      {...getViewportProps<HTMLDivElement>({
        ref: ownScroller,
        className,
        style,
        xstyle: styles.scroller,
      })}>
      {block}
    </div>
  );
}
