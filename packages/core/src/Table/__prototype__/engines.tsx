// Copyright (c) Meta Platforms, Inc. and affiliates.
'use client';
/**
 * @file engines.tsx
 * @input A corpus, an engine name and Table options
 * @output The same rows drawn by each windowing engine under comparison
 * @position Prototype fixture shared by the measurements and the demo page
 */
import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {Virtualizer} from 'virtua';
import {
  ChatVirtualizer,
  type ChatVirtualizerHandle,
} from '../../../../lab/src/Chat/ChatVirtualizer';
import {Badge} from '../../Badge';
import {Button} from '../../Button';
import {Table} from '../Table';
import {pixel, proportional} from '../columnUtils';
import {ROWS_CAPABILITY, ROWS_WINDOWING} from '../tableColumnWindowing';
import {useTableRowExpansion} from '../plugins/rowExpansion/useTableRowExpansion';
import {useTableGroupedRows} from '../plugins/groupedRows/useTableGroupedRows';
import {useTableStickyColumns} from '../plugins/stickyColumns/useTableStickyColumns';
import {
  useTableRowsVirtualization,
  type TableVirtualizationCapability,
} from '../plugins/virtualization/useTableRowsVirtualization';
import {PROTOTYPE_WINDOWING} from '../plugins/virtualization/useTableMeasuredWindow';
import type {TableColumn, TablePlugin} from '../types';

export type Engine =
  'baseline' | 'custom' | 'clip' | 'measured' | 'chat' | 'virtua' | 'off';
export type Corpus = 'uniform' | 'custom' | 'tall' | 'mixed' | 'wrap' | 'huge';
export type Row = {
  id: string;
  name: string;
  note: string;
  status: string;
  value: number;
};
export const ROW_HEIGHT = 56;
export const VIEWPORT = 560;

const WORDS =
  'invoice shipped late because the carrier missed the evening collection and the customer asked for a partial refund before confirming the new address with support'.split(
    ' ',
  );

export function makeRows(corpus: Corpus, count: number, from = 0): Row[] {
  return Array.from({length: count}, (_, n) => {
    const i = n + from;
    const seed = (Math.imul(i + 1, 2654435761) >>> 0) / 2 ** 32;
    const words =
      corpus === 'mixed' || corpus === 'wrap'
        ? 3 + Math.floor(seed * seed * 60)
        : corpus === 'tall' && i % 1000000 === 1900
          ? 140
          : corpus === 'huge'
            ? 260
            : 3;
    return {
      id: `row-${i}`,
      name: `Order ${i}`,
      note: Array.from(
        {length: words},
        (_, w) => WORDS[(i * 7 + w) % WORDS.length],
      ).join(' '),
      status: ['Paid', 'Open', 'Late'][i % 3],
      value: i * 13,
    };
  });
}

export function makeColumns(
  corpus: Corpus,
  noteWidth?: number,
  isCompact = false,
): TableColumn<Row>[] {
  const side = isCompact ? 100 : 120;
  const note = noteWidth == null ? proportional(1) : pixel(noteWidth);
  const base: TableColumn<Row>[] = [
    {key: 'name', header: 'Order', width: pixel(isCompact ? 112 : 140)},
    {key: 'note', header: 'Note', width: note},
    {key: 'status', header: 'Status', width: pixel(side)},
    {key: 'value', header: 'Value', width: pixel(side)},
  ];
  if (corpus === 'uniform' || corpus === 'wrap') {
    return base;
  }
  return base.map(column =>
    column.key === 'note'
      ? {
          ...column,
          renderCell: row => (
            <span style={{display: 'block', whiteSpace: 'normal'}}>
              {row.note}
            </span>
          ),
        }
      : column.key === 'status'
        ? {...column, renderCell: row => <Badge label={row.status} />}
        : column.key === 'value'
          ? {
              ...column,
              renderCell: row => (
                <Button label={`Open ${row.id}`} size="sm" variant="secondary">
                  Open
                </Button>
              ),
            }
          : column,
  );
}

export interface EngineTableProps {
  engine: Engine;
  corpus: Corpus;
  rows: Row[];
  noteWidth?: number;
  isSticky?: boolean;
  isExpandable?: boolean;
  isGrouped?: boolean;
  isCompact?: boolean;
  tallAt?: number;
  virtuaOptions?: {bufferSize?: number; itemSize?: number};
}

const cellStyle: CSSProperties = {
  padding: '8px 12px',
  boxSizing: 'border-box',
  borderBottom: '1px solid rgba(128,128,128,.3)',
  display: 'flex',
  alignItems: 'center',
  minHeight: ROW_HEIGHT,
};

function LooseRow({
  row,
  columns,
  noteWidth,
}: {
  row: Row;
  columns: TableColumn<Row>[];
  noteWidth?: number;
}) {
  return (
    <div
      role="row"
      data-row={row.id}
      style={{
        display: 'grid',
        gridTemplateColumns: `140px ${noteWidth == null ? '1fr' : `${noteWidth}px`} 120px 120px`,
      }}>
      {columns.map(column => (
        <div role="cell" key={column.key} style={cellStyle}>
          {
            (column.renderCell?.(row) ??
              String(row[column.key as keyof Row])) as ReactNode
          }
        </div>
      ))}
    </div>
  );
}

function VirtuaList({
  rows,
  columns,
  noteWidth,
  options,
}: {
  rows: Row[];
  columns: TableColumn<Row>[];
  noteWidth?: number;
  options?: EngineTableProps['virtuaOptions'];
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState(rows[0]?.id);
  const isPrepend = first !== rows[0]?.id;
  if (isPrepend) {
    setFirst(rows[0]?.id);
  }
  return (
    <div
      ref={scrollRef}
      data-scroller=""
      tabIndex={0}
      style={{height: '100%', overflowY: 'auto', overflowAnchor: 'none'}}>
      <Virtualizer
        data={rows}
        scrollRef={scrollRef}
        shift={isPrepend}
        {...options}>
        {(row: Row) => (
          <LooseRow
            key={row.id}
            row={row}
            columns={columns}
            noteWidth={noteWidth}
          />
        )}
      </Virtualizer>
    </div>
  );
}

const getRowKey = (row: Row) => row.id;
const NO_ROWS: Row[] = [];
const toggleKey = (key: string) => (previous: Set<string>) => {
  const next = new Set(previous);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
};
const startAtTop = (handle: ChatVirtualizerHandle | null) =>
  handle?.anchorToKey('row-1000000');

function AstryxTable({
  engine,
  corpus,
  rows,
  noteWidth,
  isSticky,
  isExpandable,
  isGrouped,
  isCompact,
}: EngineTableProps) {
  const released = useTableRowsVirtualization({
    rowHeight: ROW_HEIGHT,
    initialViewportHeight: VIEWPORT,
  });
  const virtualization = useMemo(
    () =>
      engine === 'off'
        ? undefined
        : engine === 'baseline'
          ? released
          : (Object.freeze({
              [ROWS_CAPABILITY]: Object.freeze({
                rowHeight: ROW_HEIGHT,
                initialViewportHeight: VIEWPORT,
              }),
              [ROWS_WINDOWING]:
                PROTOTYPE_WINDOWING[engine as keyof typeof PROTOTYPE_WINDOWING],
            }) as unknown as TableVirtualizationCapability),
    [engine, released],
  );
  const columns = useMemo(
    () => makeColumns(corpus, noteWidth, isCompact),
    [corpus, noteWidth, isCompact],
  );
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    new Set(),
  );
  const grouped = useTableGroupedRows<Row>({
    data: isGrouped ? rows : NO_ROWS,
    groupBy: row => row.status,
    collapsedGroups,
    onToggleGroup: key => setCollapsedGroups(toggleKey(key)),
    getRowKey,
  });
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const sticky = useTableStickyColumns<Row>({startKeys: ['name']});
  const expansion = useTableRowExpansion<Row>({
    expandedKeys,
    onToggle: key => setExpandedKeys(toggleKey(key)),
    getRowKey,
    renderExpanded: row => <div style={{height: 180}}>Detail of {row.id}</div>,
  });
  const plugins = useMemo(() => {
    const next: Record<string, TablePlugin<Row>> = {};
    if (isSticky) {
      next.sticky = sticky;
    }
    if (isExpandable) {
      next.expansion = expansion;
    }
    if (isGrouped) {
      next.grouped = grouped.plugin;
    }
    return next;
  }, [isSticky, isExpandable, isGrouped, sticky, expansion, grouped.plugin]);
  return (
    <Table
      aria-label="Orders"
      data={isGrouped ? grouped.data : rows}
      columns={columns}
      idKey={isGrouped ? grouped.idKey : 'id'}
      virtualization={virtualization}
      plugins={plugins}
      textOverflow={corpus === 'wrap' ? 'wrap' : undefined}
      dividers="rows"
    />
  );
}

export function EngineTable(props: EngineTableProps) {
  const {engine, corpus, rows, noteWidth} = props;
  const columns = useMemo(
    () => makeColumns(corpus, noteWidth),
    [corpus, noteWidth],
  );
  if (engine === 'virtua') {
    return (
      <VirtuaList
        rows={rows}
        columns={columns}
        noteWidth={noteWidth}
        options={props.virtuaOptions}
      />
    );
  }
  if (engine === 'chat') {
    return (
      <ChatVirtualizer
        data={rows}
        getRowKey={getRowKey}
        handleRef={startAtTop}
        estimatedItemSize={ROW_HEIGHT}
        style={{height: '100%'}}
        renderItem={({item: row}) => (
          <LooseRow row={row} columns={columns} noteWidth={noteWidth} />
        )}
      />
    );
  }
  return <AstryxTable key={engine} {...props} />;
}
