// Copyright (c) Meta Platforms, Inc. and affiliates.
/**
 * @file bench.tsx
 * @input Mount, update and sampling requests from the measurement runner
 * @output `window.lab`, the page handle the runner drives
 * @position Prototype measurement page
 */
import {createRef} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import '../../../../core/src/reset.css';
import {BASE, makeItems, type Item, type Message, type Surface} from './corpus';
import {ENGINES, type ListHandle} from './engines';

interface Mount {
  surface: Surface;
  engine: string;
  count: number;
  isPage?: boolean;
  dir?: 'ltr' | 'rtl';
}
const host = document.getElementById('root') as HTMLElement;
const handle = createRef<ListHandle>();
let root = createRoot(host);
let config: Mount;
let items: Item[] = [];
let size = {width: 900, height: 560};

const render = () => {
  const Engine = ENGINES[config.surface][config.engine];
  root.render(
    <div
      dir={config.dir}
      style={
        config.isPage === true
          ? {width: size.width}
          : {...size, position: 'relative'}
      }>
      {config.isPage === true && (
        <header style={{height: 200, background: '#cde'}}>Page header</header>
      )}
      <Engine
        ref={handle}
        items={items}
        surface={config.surface}
        isPage={config.isPage}
      />
    </div>,
  );
};
/** Resolves after the next frame has painted. */
const painted = async () =>
  new Promise<void>(done =>
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => done();
      channel.port2.postMessage(0);
    }),
  );
const wait = async (ms: number) => new Promise(done => setTimeout(done, ms));
const area = () => {
  if (config.isPage === true) {
    const header = host.querySelector('header')?.getBoundingClientRect();
    return {top: Math.max(0, header?.bottom ?? 0), bottom: window.innerHeight};
  }
  const box = (host.firstElementChild as HTMLElement).getBoundingClientRect();
  return {top: box.top, bottom: box.bottom};
};
const scroller = () =>
  config.isPage === true
    ? (document.scrollingElement as HTMLElement)
    : (Array.from(host.querySelectorAll<HTMLElement>('div')).find(
        node =>
          node.scrollHeight > node.clientHeight + 1 &&
          /auto|scroll/.test(getComputedStyle(node).overflowY),
      ) as HTMLElement);
const rowNodes = (): [number, Element][] => {
  const nodes: [number, Element][] = [];
  for (const node of host.querySelectorAll('[data-row]')) {
    nodes.push([Number(node.getAttribute('data-row')?.slice(4)), node]);
  }
  if (nodes.length === 0) {
    for (const row of host.querySelectorAll('tbody > tr')) {
      const label = /Order (\d+)/.exec(row.textContent ?? '');
      if (label != null) {
        nodes.push([Number(label[1]), row]);
      }
    }
  }
  return nodes;
};
const visible = () => {
  const {top, bottom} = area();
  const origin = config.isPage === true ? 0 : top;
  const rows = new Map<number, number>();
  let covered = 0;
  for (const [row, node] of rowNodes()) {
    const rect = node.getBoundingClientRect();
    if (rect.bottom > top && rect.top < bottom) {
      rows.set(row, rect.top - origin);
      covered += Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
    }
  }
  const lastRow = BASE + lastIndex();
  const last = rowNodes().find(([row]) => row === lastRow)?.[1];
  return {
    rows,
    blank: Math.max(0, bottom - top - covered),
    /** How far the end of the last row is from the end of the view. */
    endGap:
      last == null ? Infinity : last.getBoundingClientRect().bottom - bottom,
  };
};
const lastIndex = () => Number((items.at(-1) as Item).id.slice(4)) - BASE;
let samples: ReturnType<typeof visible>[] | undefined;
const lab = {
  painted,
  wait,
  scroller,
  async mount(next: Mount) {
    flushSync(() => root.unmount());
    host.textContent = '';
    window.scrollTo(0, 0);
    root = createRoot(host);
    config = next;
    size = {width: 900, height: 560};
    window.imagesLoaded = false;
    items = makeItems(next.surface, next.count);
    await painted();
    await painted();
    const start = performance.now();
    flushSync(render);
    const commit = performance.now() - start;
    // Shown: the first painted frame with no blank area where it should open.
    // Positions past 10 million pixels round to whole pixels.
    // Astryx tables keep their 57px header inside the measured area.
    const isShown = () => {
      const {rows, blank, endGap} = visible();
      return (
        rows.size > 0 &&
        blank < (/^(infinity|table-)/.test(next.engine) ? 60 : 3) &&
        (next.surface === 'chat' && next.isPage !== true
          ? Math.abs(endGap) < 2
          : rows.has(BASE))
      );
    };
    let frames = 0;
    do {
      await painted();
      frames++;
    } while (!isShown() && frames < 60);
    const shown = performance.now() - start;
    await wait(300);
    return {commit, shown, frames, rows: rowNodes().length};
  },
  clear() {
    flushSync(() => root.unmount());
    host.textContent = '';
    items = [];
    root = createRoot(host);
  },
  see() {
    const {rows, blank} = visible();
    const numbers = [...rows.keys()].sort((a, b) => a - b);
    const last = numbers.at(-1) ?? NaN;
    const lastNode = rowNodes().find(([row]) => row === last)?.[1];
    return {
      first: numbers[0] - BASE,
      last: last - BASE,
      firstTop: rows.get(numbers[0]) ?? NaN,
      lastGap:
        lastNode == null
          ? NaN
          : lastNode.getBoundingClientRect().bottom - area().bottom,
      blank,
      count: items.length,
      mounted: rowNodes().length,
    };
  },
  /** Records what is on screen after every painted frame, until `stop`. */
  record() {
    const mine: NonNullable<typeof samples> = [visible()];
    samples = mine;
    void (async () => {
      while (samples === mine) {
        await painted();
        if (samples === mine) {
          mine.push(visible());
        }
      }
    })();
  },
  /** The largest move of a row between painted frames that `step` does not explain. */
  stop(step = 0) {
    const mine = samples ?? [];
    samples = undefined;
    let jump = 0;
    let blank = 0;
    let isLost = false;
    const topRow = [...(mine[0]?.rows ?? [])].sort((a, b) => a[1] - b[1])[0];
    let anchor = 0;
    let end = 0;
    for (const {rows, endGap} of mine) {
      const top = topRow === undefined ? undefined : rows.get(topRow[0]);
      anchor = Math.max(
        anchor,
        top === undefined ? Infinity : Math.abs(top - topRow[1] + step),
      );
      end = Math.max(end, Math.abs(endGap));
    }
    for (let i = 1; i < mine.length; i++) {
      blank = Math.max(blank, mine[i].blank);
      let shared = 0;
      for (const [row, top] of mine[i].rows) {
        const before = mine[i - 1].rows.get(row);
        if (before !== undefined) {
          shared++;
          const move = top - before;
          jump = Math.max(
            jump,
            Math.min(Math.abs(move), Math.abs(move + step)),
          );
        }
      }
      isLost ||= shared === 0 && mine[i].rows.size > 0;
    }
    const start = mine[0]?.rows;
    const final = mine.at(-1)?.rows;
    // Total distance the content moved, summed from the rows each pair shares.
    let travel = 0;
    let back = 0;
    for (let i = 1; i < mine.length; i++) {
      for (const [row, top] of mine[i].rows) {
        const before = mine[i - 1].rows.get(row);
        if (before !== undefined) {
          travel += top - before;
          back = Math.max(back, before - top);
          break;
        }
      }
    }
    let settled = 0;
    let common = 0;
    for (const [row, top] of final ?? []) {
      const before = start?.get(row);
      if (before !== undefined) {
        common++;
        settled = Math.max(settled, Math.abs(top - before + step));
      }
    }
    return {
      jump,
      travel,
      /** The largest move against a drag that pulls the content down. */
      back,
      blank,
      isLost,
      /** The worst move of the row that was first in view. */
      anchor,
      /** The worst distance from the end of the last row to the end of the view. */
      end,
      settled: common === 0 ? null : settled,
      frames: mine.length,
    };
  },
  async jump(index: number) {
    handle.current?.jump(index);
    await painted();
    const soon = visible().rows.get(BASE + index);
    await wait(500);
    const late = visible().rows.get(BASE + index);
    return {soon: soon ?? null, late: late ?? null};
  },
  prepend(count: number) {
    const first = Number(items[0].id.slice(4));
    items = [...makeItems(config.surface, count, first - count), ...items];
    render();
  },
  append(count: number) {
    const last = Number((items.at(-1) as Item).id.slice(4));
    items = [...items, ...makeItems(config.surface, count, last + 1)];
    render();
  },
  /** Grows the last message, as a streamed reply does. */
  stream(text: string) {
    const last = items.at(-1) as Message;
    items = [...items.slice(0, -1), {...last, text: last.text + text}];
    render();
  },
  loadImages() {
    window.imagesLoaded = true;
    window.dispatchEvent(new Event('images'));
  },
  resize(next: Partial<typeof size>) {
    size = {...size, ...next};
    render();
  },
  focusVisible() {
    const {top, bottom} = area();
    const button = Array.from(host.querySelectorAll('button')).find(node => {
      const rect = node.getBoundingClientRect();
      return rect.top > top + 60 && rect.bottom < bottom;
    });
    button?.focus({preventScroll: true});
    Object.assign(window, {focused: button});
    return document.activeElement === button;
  },
  focusKept() {
    const button = (window as unknown as {focused?: HTMLElement}).focused;
    return button?.isConnected === true && document.activeElement === button;
  },
};
export type Lab = typeof lab;
Object.assign(window, {lab, ENGINES});
