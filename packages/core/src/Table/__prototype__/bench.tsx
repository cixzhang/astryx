// Copyright (c) Meta Platforms, Inc. and affiliates.
/**
 * @file bench.tsx
 * @input Mount and update requests from the measurement runner
 * @output `window.lab`, the page handle the runner drives
 * @position Prototype measurement page
 */
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import '../../reset.css';
import {
  EngineTable,
  makeRows,
  ROW_HEIGHT,
  VIEWPORT,
  type EngineTableProps,
  type Row,
} from './engines';

const host = document.getElementById('root') as HTMLElement;
let root = createRoot(host);
let props: EngineTableProps;
const render = () =>
  root.render(
    <div
      className={props.engine === 'off' ? 'off' : undefined}
      style={{
        height: VIEWPORT,
        width: 900,
        overflowY: props.engine === 'off' ? 'auto' : undefined,
      }}>
      <EngineTable {...props} />
    </div>,
  );
const afterPaint = async () =>
  new Promise<void>(done => requestAnimationFrame(() => setTimeout(done, 0)));
const scroller = () => {
  const nodes = Array.from(host.querySelectorAll<HTMLElement>('*'));
  return nodes.find(
    node =>
      node.scrollHeight > node.clientHeight + 1 &&
      /auto|scroll/.test(getComputedStyle(node).overflowY),
  ) as HTMLElement;
};
const rowNodes = () =>
  Array.from(
    host.querySelectorAll<HTMLElement>(
      props.engine === 'off' || isUnwindowed()
        ? 'tbody > tr:not([aria-hidden="true"])'
        : 'tbody > tr[aria-rowindex], [data-row]',
    ),
  );
const isUnwindowed = () =>
  host.querySelector('tbody') != null &&
  host.querySelector('tbody > tr[aria-rowindex]') == null;
/** Row number to painted top, for rows inside the viewport. */
const visible = () => {
  const area = scroller().getBoundingClientRect();
  const map = new Map<number, number>();
  let covered = area.top;
  for (const node of rowNodes()) {
    const rect = node.getBoundingClientRect();
    if (rect.bottom > area.top && rect.top < area.bottom) {
      const label = node.getAttribute('data-row') ?? node.cells0();
      map.set(Number(label.replace(/\D+/g, '')), rect.top - area.top);
      covered = Math.max(covered, rect.bottom);
    }
  }
  for (const row of host.querySelectorAll(
    'tbody > tr:not([aria-hidden="true"])',
  )) {
    covered = Math.max(
      covered,
      Math.min(area.bottom, row.getBoundingClientRect().bottom),
    );
  }
  return {map, blank: Math.max(0, area.bottom - covered)};
};
declare global {
  interface HTMLElement {
    cells0(): string;
  }
}
HTMLElement.prototype.cells0 = function (this: HTMLTableRowElement) {
  return (
    Array.from(this.cells).find(cell =>
      /^Order \d/.test(cell.textContent ?? ''),
    )?.textContent ?? ''
  );
};
const update = async (next: Partial<EngineTableProps>) => {
  props = {...props, ...next};
  flushSync(render);
  await afterPaint();
};
const minimum = document.createElement('style');
minimum.textContent = `.off tbody > tr { height: ${ROW_HEIGHT}px }`;
document.head.append(minimum);
const lab = {
  async mount(next: Omit<EngineTableProps, 'rows'> & {count: number}) {
    flushSync(() => root.unmount());
    host.textContent = '';
    root = createRoot(host);
    props = {...next, rows: makeRows(next.corpus, next.count, 1000000)};
    await afterPaint();
    const start = performance.now();
    flushSync(render);
    const commit = performance.now() - start;
    await afterPaint();
    await afterPaint();
    const painted = performance.now() - start;
    await new Promise(done => setTimeout(done, 100));
    return {commit, painted, rows: rowNodes().length};
  },
  update,
  afterPaint,
  scroller,
  visible: () => {
    const {map, blank} = visible();
    return {rows: [...map], blank};
  },
  rowCount: () => rowNodes().length,
  truth() {
    const nodes = rowNodes();
    const origin = nodes[0].getBoundingClientRect().top;
    return nodes
      .map(node => node.getBoundingClientRect().top - origin)
      .concat(nodes[nodes.length - 1].getBoundingClientRect().bottom - origin);
  },
  prepend: async (count: number) =>
    update({
      rows: [...makeRows(props.corpus, count, 1000000 - count), ...props.rows],
    }),
  append: async (count: number) =>
    update({
      rows: [
        ...props.rows,
        ...makeRows(props.corpus, count, 1000000 + props.rows.length),
      ],
    }),
  /** Scrolls by `delta` each frame and compares painted rows between frames. */
  async far(fraction: number) {
    const area = scroller();
    area.scrollTop = fraction * (area.scrollHeight - area.clientHeight);
    await afterPaint();
    await afterPaint();
    const first = visible();
    await new Promise(done => setTimeout(done, 400));
    const later = visible();
    let settle = 0;
    for (const [row, top] of later.map) {
      settle = Math.max(settle, Math.abs(top - (first.map.get(row) ?? top)));
    }
    const top = Math.min(...later.map.keys());
    return {
      row: top - 1000000,
      last: Math.max(...later.map.keys()) - 1000000,
      settle,
      blank: later.blank,
      firstBlank: first.blank,
      gapToEnd: area.scrollHeight - area.clientHeight - area.scrollTop,
      rows: rowNodes().length,
    };
  },
  async walk(delta: number, steps: number) {
    const area = scroller();
    let before = visible();
    let jump = 0;
    let jumps = 0;
    let lostRows = 0;
    let blank = 0;
    let most = 0;
    let slowest = 0;
    const heights = [area.scrollHeight];
    for (let step = 0; step < steps; step++) {
      const start = performance.now();
      area.scrollBy({top: delta, behavior: 'instant'});
      await afterPaint();
      slowest = Math.max(slowest, performance.now() - start);
      const after = visible();
      let moved = 0;
      for (const [row, top] of after.map) {
        const old = before.map.get(row);
        if (old !== undefined) {
          moved = Math.max(moved, Math.abs(top - old + delta));
        }
      }
      jump = Math.max(jump, moved);
      if (![...after.map.keys()].some(row => before.map.has(row))) {
        lostRows = Math.max(
          lostRows,
          Math.abs(
            Math.min(...after.map.keys()) - Math.min(...before.map.keys()),
          ),
        );
      }
      jumps += moved > 1 ? 1 : 0;
      blank = Math.max(blank, after.blank);
      most = Math.max(most, rowNodes().length);
      heights.push(area.scrollHeight);
      before = after;
    }
    return {
      jump,
      jumps,
      lostRows,
      blank,
      most,
      slowest,
      drift: (Math.max(...heights) - Math.min(...heights)) / heights[0],
    };
  },
  /** The largest move of a row that stays visible across an update. */
  async shift(change: () => unknown) {
    const before = visible();
    await change();
    await afterPaint();
    const soon = visible();
    await new Promise(done => setTimeout(done, 400));
    const late = visible();
    const first = [...before.map].sort((a, b) => a[1] - b[1]);
    const anchor = first.find(([, top]) => top >= 0) ?? first[0];
    const move = (map: Map<number, number>) => {
      const top = map.get(anchor[0]);
      return top === undefined ? null : top - anchor[1];
    };
    return {
      anchorMoved: move(soon.map),
      anchorMovedLater: move(late.map),
      firstRow: [Math.min(...before.map.keys()), Math.min(...late.map.keys())],
      rows: rowNodes().length,
      blank: Math.max(soon.blank, late.blank),
    };
  },
  /** Scrolls with no reads of its own, for a timing sample. */
  async run(delta: number, steps: number) {
    const area = scroller();
    for (let step = 0; step < steps; step++) {
      area.scrollTop += delta;
      await new Promise(requestAnimationFrame);
    }
  },
};
export type Lab = typeof lab;
Object.assign(window, {lab});
export type {Row};
