// Copyright (c) Meta Platforms, Inc. and affiliates.
/**
 * @file corpus.tsx
 * @input A row number
 * @output The same table rows and chat messages for every engine under test
 * @position Prototype fixture data
 */
import {useEffect, useState, type CSSProperties} from 'react';
import {
  makeColumns,
  makeRows,
  type Row,
} from '../../../../core/src/Table/__prototype__/engines';

export const BASE = 1000000;
const WORDS =
  'the carrier missed the evening collection so the parcel stayed at the depot and we asked for a partial refund while support confirmed the new address with the customer again'.split(
    ' ',
  );
const words = (count: number, from: number) =>
  Array.from(
    {length: count},
    (_, w) => WORDS[(from * 7 + w) % WORDS.length],
  ).join(' ');

export interface Message {
  id: string;
  index: number;
  text: string;
  code?: string;
  hasImage?: boolean;
}
export type Item = Row | Message;

export function makeMessages(count: number, from = BASE): Message[] {
  return Array.from({length: count}, (_, n) => {
    const index = n + from;
    const seed = (Math.imul(index + 1, 2654435761) >>> 0) / 2 ** 32;
    return {
      id: `row-${index}`,
      index,
      text: words(4 + Math.floor(seed * seed * 220), index),
      code:
        index % 7 === 3
          ? Array.from({length: 4 + (index % 11)}, (_, l) => `line ${l};`).join(
              '\n',
            )
          : undefined,
      hasImage: index % 13 === 5,
    };
  });
}
export {makeRows, type Row};
export const makeItems = (surface: Surface, count: number, from = BASE) =>
  surface === 'chat'
    ? makeMessages(count, from)
    : makeRows('mixed', count, from);
export type Surface = 'table' | 'chat';

const columns = makeColumns('mixed');
const cell: CSSProperties = {
  padding: '8px 12px',
  boxSizing: 'border-box',
  borderBottom: '1px solid rgba(128,128,128,.3)',
  minHeight: 56,
  display: 'flex',
  alignItems: 'center',
};
export const renderCells = (row: Row) =>
  columns.map(column => ({
    key: column.key,
    node: column.renderCell?.(row) ?? String(row[column.key as keyof Row]),
  }));

/** Late images: `window.lateImages` holds them back until `images` fires. */
function LateImage() {
  const [isLoaded, setLoaded] = useState(() => window.imagesLoaded === true);
  useEffect(() => {
    const load = () => setLoaded(true);
    window.addEventListener('images', load);
    return () => window.removeEventListener('images', load);
  }, []);
  return (
    <div
      style={{
        height: isLoaded ? 180 : 0,
        width: 260,
        borderRadius: 8,
        background: 'linear-gradient(135deg, #7aa, #358)',
      }}
    />
  );
}
declare global {
  interface Window {
    imagesLoaded?: boolean;
  }
}

export function ItemView({item}: {item: Item}) {
  if ('text' in item) {
    const isUser = item.index % 2 === 0;
    return (
      <div
        data-row={item.id}
        style={{padding: '6px 16px', display: 'flow-root'}}>
        <div
          style={{
            marginInlineStart: isUser ? 120 : 0,
            marginInlineEnd: isUser ? 0 : 60,
            padding: '8px 12px',
            borderRadius: 12,
            background: isUser
              ? 'rgba(80,130,255,.18)'
              : 'rgba(128,128,128,.12)',
          }}>
          <button type="button" style={{font: 'inherit', fontWeight: 600}}>
            {isUser ? 'You' : 'Assistant'} #{item.index - BASE}
          </button>
          <p style={{margin: '4px 0'}}>{item.text}</p>
          {item.code != null && (
            <pre style={{margin: 0, padding: 8, background: 'rgba(0,0,0,.08)'}}>
              {item.code}
            </pre>
          )}
          {item.hasImage === true && <LateImage />}
        </div>
      </div>
    );
  }
  return (
    <div
      role="row"
      data-row={item.id}
      style={{display: 'grid', gridTemplateColumns: '140px 1fr 120px 120px'}}>
      {renderCells(item).map(({key, node}) => (
        <div role="cell" key={key} style={cell}>
          {node}
        </div>
      ))}
    </div>
  );
}
