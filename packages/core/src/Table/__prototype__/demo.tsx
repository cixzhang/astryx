// Copyright (c) Meta Platforms, Inc. and affiliates.
'use client';
/**
 * @file demo.tsx
 * @input Reader choices of engine, data and changes
 * @output Two live tables to scroll, their live numbers, and measured results
 * @position Prototype demo page for the windowing decision
 */
import {useEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../reset.css';
import {EngineTable, makeRows, type Corpus, type Engine} from './engines';
import {RESULTS, SCENARIOS} from './results';

const ENGINES: Record<Exclude<Engine, 'off'>, string> = {
  baseline: 'Today',
  custom: 'Pull request 11785',
  clip: 'Enforced height (clips)',
  measured: 'Measured height',
  chat: 'ChatVirtualizer approach',
  virtua: 'virtua library',
};
const DATA: Partial<Record<Corpus, string>> = {
  mixed: 'Notes of different lengths',
  tall: 'One tall row, at order 1900',
  custom: 'Custom cells, equal heights',
  uniform: 'Plain text, equal heights',
};

function Pane({
  id,
  initial,
  settings,
}: {
  id: string;
  initial: Exclude<Engine, 'off'>;
  settings: {
    corpus: Corpus;
    count: number;
    before: number;
    noteWidth?: number;
    kind: string;
    jump: number;
  };
}) {
  const [engine, setEngine] = useState(initial);
  const view = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(0);
  const {corpus, count, before, noteWidth, kind, jump} = settings;
  const rows = useMemo(
    () =>
      makeRows(corpus, count + before, 1000000 - before).map((row, index) => ({
        ...row,
        name:
          index < before ? `New ${before - index}` : `Order ${index - before}`,
      })),
    [corpus, count, before],
  );
  // Syncs the row count with rows the engines mount outside React's view here.
  useEffect(() => {
    const timer = setInterval(
      () =>
        setMounted(
          view.current?.querySelectorAll(
            'tbody > tr:not([aria-hidden="true"]), [data-row]',
          ).length ?? 0,
        ),
      250,
    );
    return () => clearInterval(timer);
  }, []);
  // Syncs the scroll position with the page's jump button.
  useEffect(() => {
    if (jump === 0) {
      return;
    }
    const area = Array.from(
      view.current?.querySelectorAll<HTMLElement>('*') ?? [],
    ).find(
      node =>
        node.scrollHeight > node.clientHeight + 1 &&
        /auto|scroll/.test(getComputedStyle(node).overflowY),
    );
    if (area != null) {
      area.scrollTop = (1885 / 2000) * area.scrollHeight;
    }
  }, [jump]);
  const isTable = engine !== 'chat' && engine !== 'virtua';
  return (
    <section className="pane" aria-label={`Table ${id}`}>
      <label>
        Approach
        <select
          id={`engine-${id}`}
          value={engine}
          onChange={event =>
            setEngine(event.target.value as Exclude<Engine, 'off'>)
          }>
          {Object.entries(ENGINES).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="view" ref={view}>
        <EngineTable
          key={`${engine}:${corpus}:${count}:${kind}`}
          engine={engine}
          corpus={corpus}
          rows={rows}
          noteWidth={noteWidth}
          isCompact={isTable}
          isExpandable={isTable && kind === 'detail'}
          isGrouped={isTable && kind === 'grouped'}
        />
      </div>
      <dl className="stats">
        <div>
          <dt>Rows mounted</dt>
          <dd className={mounted > 200 ? 'bad' : undefined}>{mounted}</dd>
        </div>
      </dl>
    </section>
  );
}

/** The longest gap between two frames since the last reset. */
function LongestFrame() {
  const [longest, setLongest] = useState(0);
  // Syncs the number with the browser's frame clock.
  useEffect(() => {
    let last = performance.now();
    let id = requestAnimationFrame(function tick(now) {
      const gap = document.hidden ? 0 : Math.round(now - last);
      last = now;
      setLongest(previous => Math.max(previous, gap));
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <>
      <span>
        Longest frame on this page:{' '}
        <b className={longest > 100 ? 'bad' : undefined}>{longest} ms</b>
      </span>
      <button type="button" onClick={() => setLongest(0)}>
        Reset
      </button>
    </>
  );
}

function Demo() {
  const [corpus, setCorpus] = useState<Corpus>('mixed');
  const [count, setCount] = useState(2000);
  const [kind, setKind] = useState('flat');
  const [before, setBefore] = useState(0);
  const [isNarrow, setIsNarrow] = useState(false);
  const [isLarge, setIsLarge] = useState(false);
  const [jump, setJump] = useState(0);
  const [show, setShow] = useState('both');
  const settings = {
    corpus,
    count,
    before,
    kind,
    jump,
    noteWidth: isNarrow ? 130 : undefined,
  };
  return (
    <main>
      <h1>Scroll both tables and compare</h1>
      <p>
        Each table holds the same sample orders. Pick an approach for each side,
        then scroll, drag the scrollbar, or press End. This is a prototype for a
        design decision; the sample data is made up.
      </p>
      <div className="bar">
        <label>
          Data
          <select
            id="data"
            value={corpus}
            onChange={event => setCorpus(event.target.value as Corpus)}>
            {Object.entries(DATA).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Rows
          <select
            id="count"
            value={count}
            onChange={event => setCount(Number(event.target.value))}>
            <option value={2000}>2,000</option>
            <option value={10000}>10,000 (Today stalls for seconds)</option>
          </select>
        </label>
        <label>
          Row type
          <select
            id="kind"
            value={kind}
            onChange={event => setKind(event.target.value)}>
            <option value="flat">Flat</option>
            <option value="detail">Expandable (Astryx tables)</option>
            <option value="grouped">Grouped (Astryx tables)</option>
          </select>
        </label>
        <label>
          Show
          <select
            id="show"
            value={show}
            onChange={event => setShow(event.target.value)}>
            <option value="both">Both tables</option>
            <option value="a">First table only</option>
            <option value="b">Second table only</option>
          </select>
        </label>
        <button type="button" onClick={() => setBefore(value => value + 50)}>
          Add 50 rows above
        </button>
        <button
          type="button"
          onClick={() => {
            setCorpus('tall');
            setTimeout(() => setJump(value => value + 1), 300);
          }}>
          Go near the tall row
        </button>
        <label className="check">
          <input
            id="narrow"
            type="checkbox"
            checked={isNarrow}
            onChange={event => setIsNarrow(event.target.checked)}
          />
          Narrow the note column
        </label>
        <label className="check">
          <input
            id="large"
            type="checkbox"
            checked={isLarge}
            onChange={event => {
              setIsLarge(event.target.checked);
              document.documentElement.style.fontSize = event.target.checked
                ? '200%'
                : '';
            }}
          />
          200% text
        </label>
      </div>
      <div className="panes">
        {show !== 'b' && <Pane id="a" initial="baseline" settings={settings} />}
        {show !== 'a' && <Pane id="b" initial="measured" settings={settings} />}
      </div>
      <div className="bar frame">
        <LongestFrame />
      </div>
      <p className="soft">
        Both tables share one browser thread, so a stall in one also stalls the
        other. Show one table to time it alone.
      </p>
      <h2>Measured results</h2>
      <p className="soft">
        Production build, Chromium 159, one 4-core Linux machine.
        ChatVirtualizer and virtua draw plain blocks, not table elements, so
        their times leave out Table&rsquo;s own work.
      </p>
      {[RESULTS, SCENARIOS].map(table => (
        <div className="scroll" key={table.head[0]}>
          <table className="res">
            <thead>
              <tr>
                {table.head.map(name => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map(([name, ...values]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {values.map((value, index) => (
                    <td key={table.head[index + 1]}>{value}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </main>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(<Demo />);
