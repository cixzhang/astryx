// Copyright (c) Meta Platforms, Inc. and affiliates.
/**
 * @file demo.tsx
 * @input Two chosen engines and one shared set of rows
 * @output The engines side by side, with the actions the measurements use
 * @position Prototype demo page
 */
import {createRef, useEffect, useRef, useState, type RefObject} from 'react';
import {createRoot} from 'react-dom/client';
import '../../../../core/src/reset.css';
import {BASE, makeItems, type Item, type Message, type Surface} from './corpus';
import {ENGINES, type ListHandle} from './engines';

const NAMES: Record<string, string> = {
  'table-main': 'Table on main',
  'table-measured': 'Table, measured prototype',
  infinity: 'TableInfinity',
  measured: 'Measured engine, plain rows',
  'chat-main': 'ChatVirtualizer on main',
  'chat-model': 'Chat, shared size model',
  'chat-engine': 'Chat, full shared engine',
  virtua: 'virtua',
  'virtua-800': 'virtua, 800px buffer',
  tanstack: 'TanStack Virtual',
  'tanstack-table': 'TanStack Virtual, real table',
  virtuoso: 'react-virtuoso',
  'virtuoso-table': 'react-virtuoso, real table',
  window: 'react-window',
  native: 'content-visibility, no windowing',
};
/** These mount every row, which stops the browser for seconds at 100,000. */
const MOUNTS_ALL = ['table-main', 'native'];

/** Resolves after the next frame has painted. */
const painted = async () =>
  new Promise<void>(done =>
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => done();
      channel.port2.postMessage(0);
    }),
  );
const rowsOf = (pane: HTMLElement) =>
  Array.from(
    pane.querySelectorAll<HTMLElement>('[data-row], tbody > tr'),
  ).filter(
    row => row.dataset.row != null || /Order \d/.test(row.textContent ?? ''),
  );
const scrollerOf = (pane: HTMLElement) =>
  Array.from(pane.querySelectorAll<HTMLElement>('div')).find(
    node =>
      node.scrollHeight > node.clientHeight + 1 &&
      /auto|scroll/.test(getComputedStyle(node).overflowY),
  );

/** Scrolls up in fixed steps and returns the worst move the step does not explain. */
const scrollUp = async (pane: HTMLElement, step: number, count: number) => {
  const area = scrollerOf(pane);
  if (area == null) {
    return undefined;
  }
  let worst = 0;
  const tops = () => {
    const box = pane.getBoundingClientRect();
    return new Map(
      rowsOf(pane).flatMap((row): [Node, number][] => {
        const rect = row.getBoundingClientRect();
        return rect.bottom > box.top && rect.top < box.bottom
          ? [[row, rect.top - box.top]]
          : [];
      }),
    );
  };
  for (let i = 0; i < count; i++) {
    let before = tops();
    let expected = Math.min(step, area.scrollTop);
    area.scrollTop -= step;
    for (let wait = 0; wait < 6; wait++) {
      await painted();
      const after = tops();
      for (const [row, top] of after) {
        const last = before.get(row);
        if (last !== undefined) {
          worst = Math.max(worst, Math.abs(top - last - expected));
        }
      }
      before = after;
      expected = 0;
    }
  }
  return worst;
};

function Pane({
  surface,
  engine,
  onEngine,
  items,
  count,
  isNarrow,
  handle,
  box,
  jump,
}: {
  surface: Surface;
  engine: string;
  onEngine: (engine: string) => void;
  items: Item[];
  count: number;
  isNarrow: boolean;
  handle: RefObject<ListHandle | null>;
  box: RefObject<HTMLDivElement | null>;
  jump?: string;
}) {
  const [mounted, setMounted] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setMounted(box.current == null ? 0 : rowsOf(box.current).length),
      250,
    );
    return () => clearInterval(timer);
  }, [box]);
  const Engine = ENGINES[surface][engine];
  return (
    <section className="pane">
      <select
        aria-label="Engine"
        value={engine}
        onChange={event => onEngine(event.target.value)}>
        {Object.keys(ENGINES[surface]).map(name => (
          <option
            key={name}
            value={name}
            disabled={count > 2000 && MOUNTS_ALL.includes(name)}>
            {NAMES[name]}
          </option>
        ))}
      </select>
      <p className="live">
        <span>
          <b>{mounted.toLocaleString()}</b> rows mounted
        </span>
        <span>
          <b>{jump ?? 'not run'}</b> worst jump, scrolling up
        </span>
      </p>
      <div className="sideways">
        <div
          ref={box}
          className="view"
          style={{
            width: isNarrow ? '70%' : '100%',
            minWidth:
              engine === 'infinity' ? 860 : surface === 'table' ? 540 : 0,
          }}>
          <Engine
            key={`${engine}-${count}`}
            ref={handle}
            items={items}
            surface={surface}
          />
        </div>
      </div>
    </section>
  );
}

const START = {
  table: ['table-measured', 'virtua'],
  chat: ['chat-model', 'chat-engine'],
};
const REPLY =
  ' we checked the parcel again and it left the depot this morning so it should arrive before the weekend'.split(
    /(?= )/,
  );

function Demo() {
  const [surface, setSurface] = useState<Surface>('chat');
  const [engines, setEngines] = useState(START);
  const [count, setCount] = useState(2000);
  const [items, setItems] = useState(() => makeItems('chat', 2000));
  const [isStreaming, setStreaming] = useState(false);
  const [isNarrow, setNarrow] = useState(false);
  const [jumps, setJumps] = useState<(string | undefined)[]>([]);
  const [isBusy, setBusy] = useState(false);
  const handles = useRef([createRef<ListHandle>(), createRef<ListHandle>()]);
  const boxes = useRef([
    createRef<HTMLDivElement>(),
    createRef<HTMLDivElement>(),
  ]);

  useEffect(() => {
    if (!isStreaming) {
      return;
    }
    let word = 0;
    const timer = setInterval(() => {
      const text = REPLY[word++ % REPLY.length];
      setItems(now => {
        const last = now.at(-1) as Message;
        return [...now.slice(0, -1), {...last, text: last.text + text}];
      });
    }, 60);
    return () => clearInterval(timer);
  }, [isStreaming]);

  const show = (nextSurface: Surface, nextCount: number) => {
    window.imagesLoaded = false;
    setStreaming(false);
    setJumps([]);
    setSurface(nextSurface);
    setCount(nextCount);
    setItems(makeItems(nextSurface, nextCount));
    if (nextCount > 2000) {
      setEngines(now => ({
        ...now,
        [nextSurface]: now[nextSurface].map((name, i) =>
          MOUNTS_ALL.includes(name) ? START[nextSurface][i] : name,
        ),
      }));
    }
  };
  const add = (size: number, isBefore: boolean) =>
    setItems(now => {
      const edge = Number(
        (isBefore ? now[0] : (now.at(-1) as Item)).id.slice(4),
      );
      return isBefore
        ? [...makeItems(surface, size, edge - size), ...now]
        : [...now, ...makeItems(surface, size, edge + 1)];
    });
  const jumpTo = (index: number) =>
    handles.current.forEach(handle => handle.current?.jump(index));
  const runJumps = async () => {
    setBusy(true);
    setStreaming(false);
    jumpTo(Math.floor(items.length / 2));
    await new Promise(done => setTimeout(done, 600));
    const found: (string | undefined)[] = [];
    for (const box of boxes.current) {
      const worst =
        box.current == null ? undefined : await scrollUp(box.current, 450, 25);
      found.push(
        worst === undefined ? 'n/a (own scrolling)' : `${worst.toFixed(1)}px`,
      );
    }
    setJumps(found);
    setBusy(false);
  };

  return (
    <>
      <div className="controls">
        <fieldset>
          <legend>Content</legend>
          {(['chat', 'table'] as const).map(name => (
            <button
              key={name}
              type="button"
              aria-pressed={surface === name}
              disabled={isBusy}
              onClick={() => show(name, count)}>
              {name === 'chat' ? 'Chat' : 'Table'}
            </button>
          ))}
        </fieldset>
        <fieldset>
          <legend>Rows</legend>
          {[2000, 100000].map(size => (
            <button
              key={size}
              type="button"
              aria-pressed={count === size}
              disabled={isBusy}
              onClick={() => show(surface, size)}>
              {size.toLocaleString()}
            </button>
          ))}
        </fieldset>
        <fieldset disabled={isBusy}>
          <legend>Do this to both</legend>
          <button
            type="button"
            className="main"
            onClick={() => void runJumps()}>
            {isBusy ? 'Scrolling…' : 'Scroll up in big steps'}
          </button>
          <button
            type="button"
            onClick={() => jumpTo(Math.floor(items.length / 3))}>
            Jump to an item
          </button>
          <button type="button" onClick={() => add(50, true)}>
            Add 50 above
          </button>
          <button type="button" onClick={() => add(1, false)}>
            Add 1 below
          </button>
          {surface === 'chat' && (
            <>
              <button
                type="button"
                aria-pressed={isStreaming}
                onClick={() => setStreaming(!isStreaming)}>
                Stream a reply
              </button>
              <button
                type="button"
                onClick={() => {
                  window.imagesLoaded = true;
                  window.dispatchEvent(new Event('images'));
                }}>
                Load late images
              </button>
            </>
          )}
          <button
            type="button"
            aria-pressed={isNarrow}
            onClick={() => setNarrow(!isNarrow)}>
            Narrow the view
          </button>
        </fieldset>
      </div>
      <div className="panes">
        {engines[surface].map((engine, i) => (
          <Pane
            key={`${surface}-${i}`}
            surface={surface}
            engine={engine}
            onEngine={next => {
              setJumps([]);
              setEngines(now => ({
                ...now,
                [surface]: now[surface].map((old, n) => (n === i ? next : old)),
              }));
            }}
            items={items}
            count={count}
            isNarrow={isNarrow}
            handle={handles.current[i]}
            box={boxes.current[i]}
            jump={jumps[i]}
          />
        ))}
      </div>
      <p className="note">
        Items {(Number(items[0].id.slice(4)) - BASE).toLocaleString()} to{' '}
        {(Number((items.at(-1) as Item).id.slice(4)) - BASE).toLocaleString()},
        the same objects in both panes. A scripted scroll in your browser gives
        the jump here; the results below use real wheel input.
      </p>
    </>
  );
}
createRoot(document.getElementById('demo') as HTMLElement).render(<Demo />);
