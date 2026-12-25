// Copyright (c) Meta Platforms, Inc. and affiliates.
'use client';
/**
 * @file engines.tsx
 * @input Items, an engine name and where the list scrolls
 * @output The same rows windowed by each engine under comparison
 * @position Prototype fixture shared by the measurements and the demo page
 */
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type Ref,
} from 'react';
import {Virtualizer, WindowVirtualizer, type VirtualizerHandle} from 'virtua';
import {useVirtualizer, useWindowVirtualizer} from '@tanstack/react-virtual';
import {
  TableVirtuoso,
  Virtuoso,
  type TableVirtuosoHandle,
  type VirtuosoHandle,
} from 'react-virtuoso';
import {
  List,
  useDynamicRowHeight,
  useListRef,
  type RowComponentProps,
} from 'react-window';
import {
  useMeasuredListWindow,
  type ListWindowAnchor,
} from '@astryxdesign/core/internal/virtualization';
import {Table} from '../../../../core/src/Table/Table';
import {
  EngineTable,
  makeColumns,
} from '../../../../core/src/Table/__prototype__/engines';
import {useTableInfinityMeasuredRows} from '../../TableInfinity/useTableInfinityMeasuredRows';
import {useTableInfinityVirtualization} from '../../TableInfinity/useTableInfinityVirtualization';
import {
  ChatVirtualizer as ChatMain,
  type ChatVirtualizerHandle,
} from '../ChatVirtualizer';
import {ChatVirtualizer as ChatEngine} from '../ChatVirtualizerSharedEngine';
import {ChatVirtualizer as ChatModel} from '../ChatVirtualizerSharedModel';
import {createChatScrollGeometry} from '../chatScrollGeometry';
import {
  ItemView,
  renderCells,
  type Item,
  type Row,
  type Surface,
} from './corpus';

export interface ListHandle {
  jump: (index: number) => void;
}
export interface EngineProps {
  items: Item[];
  surface: Surface;
  isPage?: boolean;
}
type Engine = ComponentType<EngineProps & {ref?: Ref<ListHandle>}>;

const keyOf = (item: Item) => item.id;
const estimateOf = (surface: Surface) => (surface === 'chat' ? 120 : 56);
const AREA: CSSProperties = {height: '100%', overflowY: 'auto'};
const FILL: CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  width: '100%',
};
const cellStyle: CSSProperties = {
  height: 56,
  boxSizing: 'border-box',
  padding: '8px 12px',
  borderBottom: '1px solid rgba(128,128,128,.3)',
};
const TABLE: CSSProperties = {
  width: '100%',
  tableLayout: 'fixed',
  borderSpacing: 0,
};
const pageScroller = () => document.scrollingElement as HTMLElement;
/** True for the whole commit that adds items before the first one. */
const useIsPrepend = (items: Item[]) => {
  const first = useRef(items[0]?.id);
  useLayoutEffect(() => {
    first.current = items[0]?.id;
  });
  return first.current !== items[0]?.id;
};
const Cells = ({row}: {row: Row}) =>
  renderCells(row).map(({key, node}) => (
    <td key={key} style={cellStyle}>
      {node}
    </td>
  ));
const Columns = () => (
  <colgroup>
    <col style={{width: 140}} />
    <col />
    <col style={{width: 120}} />
    <col style={{width: 120}} />
  </colgroup>
);

const chatEngine = (Chat: typeof ChatMain): Engine =>
  forwardRef(function ChatList({items, surface, isPage}, ref) {
    const handle = useRef<ChatVirtualizerHandle>(null);
    useImperativeHandle(ref, () => ({
      jump: index => handle.current?.anchorToKey(items[index].id),
    }));
    const startAtTop = useCallback(
      (next: ChatVirtualizerHandle | null) => {
        handle.current = next;
        if (surface === 'table') {
          next?.anchorToKey('row-1000000');
        }
      },
      [surface],
    );
    return (
      <Chat
        data={items}
        getRowKey={keyOf}
        handleRef={startAtTop}
        estimatedItemSize={estimateOf(surface)}
        scrollElement={isPage === true ? pageScroller() : undefined}
        style={{height: '100%'}}
        renderItem={({item}) => <ItemView item={item} />}
      />
    );
  }) as Engine;

const readRowHeights = (body: HTMLElement): [number, number][] =>
  Array.from(
    body.querySelectorAll<HTMLElement>(':scope > [data-index]'),
    row => [Number(row.dataset.index), row.getBoundingClientRect().height],
  );

/** The Table prototype's engine and defaults, over the plain rows. */
const Measured: Engine = forwardRef(function MeasuredList(
  {items, surface, isPage},
  ref,
) {
  const area = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const viewport = useMemo(
    () => (isPage === true ? {current: pageScroller()} : area),
    [isPage],
  );
  const geometry = useMemo(
    () =>
      createChatScrollGeometry(
        () => viewport.current,
        () => body.current,
      ),
    [viewport],
  );
  const [anchor, setAnchor] = useState<ListWindowAnchor>();
  useImperativeHandle(ref, () => ({
    jump: index => setAnchor({type: 'item', key: items[index].id, offset: 0}),
  }));
  const {segments, onItemFocus, onItemBlur} = useMeasuredListWindow({
    keys: useMemo(() => items.map(keyOf), [items]),
    rowHeight: estimateOf(surface),
    viewportHeight: 560,
    canWindow: true,
    geometry,
    viewport,
    body,
    readRowHeights,
    anchor,
    endThreshold: anchor && -1,
  });
  const list = (
    <div ref={body}>
      {segments[0]?.type !== 'gap' && <div key="start" />}
      {segments.flatMap(segment =>
        segment.type === 'gap'
          ? [
              <div
                key={`gap-${segment.start}`}
                style={{height: segment.height}}
              />,
            ]
          : items.slice(segment.start, segment.end).map((item, i) => (
              <div
                key={item.id}
                data-index={segment.start + i}
                onFocus={event => onItemFocus(item.id, event.currentTarget)}
                onBlur={onItemBlur}>
                <ItemView item={item} />
              </div>
            )),
      )}
    </div>
  );
  return isPage === true ? (
    list
  ) : (
    <div ref={area} tabIndex={0} style={AREA}>
      {list}
    </div>
  );
}) as Engine;

/** Wired as in virtua's own chat story: `shift`, and `scrollToIndex` to follow. */
const virtuaEngine = (bufferSize?: number): Engine =>
  forwardRef(function VirtuaList({items, surface, isPage}, ref) {
    const area = useRef<HTMLDivElement>(null);
    const list = useRef<VirtualizerHandle>(null);
    const isPrepend = useIsPrepend(items);
    const isStuck = useRef(surface === 'chat');
    useImperativeHandle(ref, () => ({
      jump: index => {
        isStuck.current = false;
        list.current?.scrollToIndex(index, {align: 'start'});
      },
    }));
    const stick = () => {
      if (isStuck.current) {
        list.current?.scrollToIndex(items.length - 1, {align: 'end'});
      }
    };
    useEffect(stick, [items]);
    const row = (item: Item) => <ItemView key={item.id} item={item} />;
    if (isPage === true) {
      return (
        <WindowVirtualizer
          data={items}
          shift={isPrepend}
          bufferSize={bufferSize}>
          {row}
        </WindowVirtualizer>
      );
    }
    return (
      <div ref={area} tabIndex={0} style={{...AREA, overflowAnchor: 'none'}}>
        <Virtualizer
          ref={list}
          data={items}
          scrollRef={area}
          shift={isPrepend}
          bufferSize={bufferSize}
          onResize={stick}
          onScroll={offset => {
            if (list.current && surface === 'chat') {
              isStuck.current =
                offset - list.current.scrollSize + list.current.viewportSize >=
                -1.5;
            }
          }}>
          {row}
        </Virtualizer>
      </div>
    );
  }) as Engine;

const Virtua = virtuaEngine();
/** A buffer larger than one large wheel step plus a tall row. */
const VirtuaWide = virtuaEngine(800);

const tanstackOptions = (items: Item[], surface: Surface) => ({
  count: items.length,
  estimateSize: () => estimateOf(surface),
  getItemKey: (index: number) => items[index].id,
  overscan: 6,
  directDomUpdates: true,
  ...(surface === 'chat'
    ? {
        anchorTo: 'end' as const,
        followOnAppend: true,
        scrollEndThreshold: 80,
      }
    : null),
});

function TanstackRows({
  virtualizer,
  items,
}: {
  virtualizer:
    | ReturnType<typeof useVirtualizer<HTMLDivElement, HTMLDivElement>>
    | ReturnType<typeof useWindowVirtualizer<HTMLDivElement>>;
  items: Item[];
}) {
  return (
    <div
      ref={virtualizer.containerRef}
      style={{position: 'relative', width: '100%'}}>
      {virtualizer.getVirtualItems().map(({key, index}) => (
        <div
          key={String(key)}
          ref={virtualizer.measureElement}
          data-index={index}
          style={FILL}>
          <ItemView item={items[index]} />
        </div>
      ))}
    </div>
  );
}

function TanstackPage({items, surface}: EngineProps) {
  return (
    <TanstackRows
      items={items}
      virtualizer={useWindowVirtualizer<HTMLDivElement>(
        tanstackOptions(items, surface),
      )}
    />
  );
}

/** Wired as in TanStack Virtual's chat guide and chat example. */
const TanstackArea: Engine = forwardRef(function TanstackList(
  {items, surface},
  ref,
) {
  const area = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    ...tanstackOptions(items, surface),
    getScrollElement: () => area.current,
  });
  useLayoutEffect(() => {
    if (surface === 'chat') {
      virtualizer.scrollToEnd();
    }
  }, [virtualizer, surface]);
  useImperativeHandle(ref, () => ({
    jump: index => virtualizer.scrollToIndex(index, {align: 'start'}),
  }));
  return (
    <div ref={area} tabIndex={0} style={AREA}>
      <TanstackRows items={items} virtualizer={virtualizer} />
    </div>
  );
}) as Engine;
const Tanstack: Engine = forwardRef((props, ref) =>
  props.isPage === true ? (
    <TanstackPage {...props} />
  ) : (
    <TanstackArea {...props} ref={ref} />
  ),
) as Engine;

/** Real table elements with spacer rows. */
const TanstackTable: Engine = forwardRef(function TanstackTableList(
  {items, surface},
  ref,
) {
  const area = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
    ...tanstackOptions(items, surface),
    directDomUpdates: false,
    getScrollElement: () => area.current,
  });
  useImperativeHandle(ref, () => ({
    jump: index => virtualizer.scrollToIndex(index, {align: 'start'}),
  }));
  const rows = virtualizer.getVirtualItems();
  const before = rows[0]?.start ?? 0;
  const after = virtualizer.getTotalSize() - (rows.at(-1)?.end ?? 0);
  return (
    <div ref={area} tabIndex={0} style={AREA}>
      <table style={TABLE}>
        <Columns />
        <tbody>
          <tr aria-hidden style={{height: before}} />
          {rows.map(({key, index}) => (
            <tr
              key={String(key)}
              ref={virtualizer.measureElement}
              data-index={index}
              data-row={items[index].id}>
              <Cells row={items[index] as Row} />
            </tr>
          ))}
          <tr aria-hidden style={{height: after}} />
        </tbody>
      </table>
    </div>
  );
}) as Engine;

/** `firstItemIndex` for older messages, `followOutput` and `autoscrollToBottom` to follow. */
const VirtuosoEngine: Engine = forwardRef(function VirtuosoList(
  {items, surface, isPage},
  ref,
) {
  const list = useRef<VirtuosoHandle>(null);
  const isAtBottom = useRef(surface === 'chat');
  useImperativeHandle(ref, () => ({
    jump: index =>
      list.current?.scrollToIndex({
        index: index,
        align: 'start',
      }),
  }));
  return (
    <Virtuoso
      ref={list}
      style={isPage === true ? undefined : {height: '100%'}}
      useWindowScroll={isPage}
      data={items}
      firstItemIndex={Number(items[0].id.slice(4))}
      computeItemKey={(_, item) => item.id}
      increaseViewportBy={200}
      defaultItemHeight={estimateOf(surface)}
      itemContent={(_, item) => <ItemView item={item} />}
      {...(surface === 'chat' && isPage !== true
        ? {
            initialTopMostItemIndex: {
              index: items.length - 1,
              align: 'end' as const,
            },
            atBottomThreshold: 24,
            followOutput: true,
            atBottomStateChange: (atBottom: boolean) => {
              isAtBottom.current = atBottom;
            },
            totalListHeightChanged: () => {
              if (isAtBottom.current) {
                list.current?.autoscrollToBottom();
              }
            },
          }
        : null)}
    />
  );
}) as Engine;

const VirtuosoTable: Engine = forwardRef(function VirtuosoTableList(
  {items, surface},
  ref,
) {
  const list = useRef<TableVirtuosoHandle>(null);
  useImperativeHandle(ref, () => ({
    jump: index => list.current?.scrollToIndex({index, align: 'start'}),
  }));
  return (
    <TableVirtuoso
      ref={list}
      style={{height: '100%'}}
      data={items as Row[]}
      computeItemKey={(_, item) => item.id}
      increaseViewportBy={200}
      defaultItemHeight={estimateOf(surface)}
      components={VIRTUOSO_TABLE}
      itemContent={(_, row) => <Cells row={row} />}
    />
  );
}) as Engine;
const VIRTUOSO_TABLE = {
  Table: (props: {style?: CSSProperties; children?: React.ReactNode}) => (
    <table {...props} style={{...props.style, ...TABLE}}>
      <Columns />
      {props.children}
    </table>
  ),
  TableRow: ({
    item,
    context: _,
    ...props
  }: {
    item: Row;
    context?: unknown;
    children?: React.ReactNode;
  }) => <tr {...props} data-row={item.id} />,
};

const WindowRow = ({
  index,
  style,
  ariaAttributes,
  items,
}: RowComponentProps<{items: Item[]}>) => (
  <div style={style} {...ariaAttributes}>
    <ItemView item={items[index]} />
  </div>
);
/** Measured heights by `useDynamicRowHeight`; following is the app's own code. */
const ReactWindow: Engine = forwardRef(function WindowList(
  {items, surface, isPage},
  ref,
) {
  const list = useListRef(null);
  const isAtEnd = useRef(surface === 'chat');
  const rowHeight = useDynamicRowHeight({
    defaultRowHeight: estimateOf(surface),
  });
  useImperativeHandle(ref, () => ({
    jump: index => {
      isAtEnd.current = false;
      list.current?.scrollToRow({index, align: 'start', behavior: 'instant'});
    },
  }));
  useLayoutEffect(() => {
    if (isAtEnd.current && isPage !== true) {
      list.current?.scrollToRow({
        index: items.length - 1,
        align: 'end',
        behavior: 'instant',
      });
    }
  }, [items, rowHeight, isPage, list]);
  return (
    <List
      listRef={list}
      style={isPage === true ? undefined : {height: '100%'}}
      scrollElement={isPage === true ? 'window' : undefined}
      rowCount={items.length}
      rowHeight={rowHeight}
      rowKey={index => items[index].id}
      rowComponent={WindowRow}
      rowProps={{items}}
      onScroll={event => {
        const area = event.currentTarget;
        if (surface === 'chat') {
          isAtEnd.current =
            area.scrollHeight - area.clientHeight - area.scrollTop <= 24;
        }
      }}
    />
  );
}) as Engine;

/** Every row mounted: the browser skips layout and paint of far rows. */
const Native: Engine = forwardRef(function NativeList(
  {items, surface, isPage},
  ref,
) {
  const area = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(surface === 'chat' && isPage !== true);
  useImperativeHandle(ref, () => ({
    jump: index => {
      isAtEnd.current = false;
      body.current?.children[index].scrollIntoView();
    },
  }));
  useLayoutEffect(() => {
    const scroller = area.current;
    if (scroller == null || body.current == null) {
      return;
    }
    const toEnd = () => {
      if (isAtEnd.current) {
        scroller.scrollTop = scroller.scrollHeight;
      }
    };
    toEnd();
    const observer = new ResizeObserver(toEnd);
    observer.observe(body.current);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);
  const rows = (
    <div ref={body}>
      {items.map(item => (
        <div
          key={item.id}
          style={{
            contentVisibility: 'auto',
            containIntrinsicSize: `auto ${estimateOf(surface)}px`,
          }}>
          <ItemView item={item} />
        </div>
      ))}
    </div>
  );
  return isPage === true ? (
    rows
  ) : (
    <div
      ref={area}
      tabIndex={0}
      style={AREA}
      onScroll={({currentTarget: el}) => {
        if (surface === 'chat') {
          isAtEnd.current =
            el.scrollHeight - el.clientHeight - el.scrollTop <= 24;
        }
      }}>
      {rows}
    </div>
  );
}) as Engine;

const astryxTable = (engine: 'baseline' | 'measured'): Engine =>
  forwardRef(function AstryxTable({items}, ref) {
    const box = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => ({
      // Table has no scroll-to-row API: the app can only aim by estimate.
      jump: index => {
        let area = box.current?.querySelector('table')?.parentElement;
        while (
          area != null &&
          !/auto|scroll/.test(getComputedStyle(area).overflowY)
        ) {
          area = area.parentElement;
        }
        if (area != null) {
          area.scrollTop = (index / items.length) * area.scrollHeight;
        }
      },
    }));
    return (
      <div ref={box} style={{height: '100%'}}>
        <EngineTable engine={engine} corpus="mixed" rows={items as Row[]} />
      </div>
    );
  }) as Engine;

// Its docs ask for cells that fit the row the measured column sets, so the
// measured cell is at least as tall as the button beside it.
const infinityColumns = makeColumns('mixed').map(column =>
  column.key === 'note'
    ? {
        ...column,
        renderCell: (row: Row) => (
          <div style={{minHeight: 56, whiteSpace: 'normal'}}>{row.note}</div>
        ),
      }
    : column,
);
const WIDTHS = [140, 480, 120, 120];
const Infinity_: Engine = forwardRef(function InfinityList({items}, ref) {
  const {tableProps, scrollToCell} = useTableInfinityVirtualization<Row>({
    rowCount: items.length,
    columnCount: 4,
    rowHeight: 56,
    columnWidth: index => WIDTHS[index],
    measuredRows: useTableInfinityMeasuredRows({columnIndex: 1}),
    viewportWidth: 860,
    viewportHeight: 503,
    headerHeight: 57,
    viewportLabel: 'Orders',
    rowScrollbarLabel: 'Rows',
    columnScrollbarLabel: 'Columns',
    dataGeneration: items[0]?.id,
    getRow: index => items[index] as Row,
    getColumn: index => infinityColumns[index],
  });
  useImperativeHandle(ref, () => ({jump: index => scrollToCell(index, 0)}));
  return <Table {...tableProps} idKey="id" aria-label="Orders" />;
}) as Engine;

export const ENGINES: Record<Surface, Record<string, Engine>> = {
  table: {
    'table-main': astryxTable('baseline'),
    'table-measured': astryxTable('measured'),
    infinity: Infinity_,
    measured: Measured,
    virtua: Virtua,
    'virtua-800': VirtuaWide,
    tanstack: Tanstack,
    'tanstack-table': TanstackTable,
    virtuoso: VirtuosoEngine,
    'virtuoso-table': VirtuosoTable,
    window: ReactWindow,
    native: Native,
  },
  chat: {
    'chat-main': chatEngine(ChatMain),
    'chat-model': chatEngine(ChatModel),
    'chat-engine': chatEngine(ChatEngine as typeof ChatMain),
    virtua: Virtua,
    'virtua-800': VirtuaWide,
    tanstack: Tanstack,
    virtuoso: VirtuosoEngine,
    window: ReactWindow,
    native: Native,
  },
};
