// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file useEvaluation.ts
 * @output Exports `useEvaluation`: the evaluation of a library as it grows,
 *   and callbacks that stop it and go on
 * @position TopoIcon playground, evaluation; the link from the page to the
 *   workers. The results stay until the page is closed.
 */

import {startTransition, useCallback, useEffect, useRef, useState} from 'react';
import type {IconLibrary} from '../engine';
import type {SvgDrawing} from '../upload/readSvg';
import type {EvaluatedIcon} from './job';

const SHOW_EVERY = 200;

type Results = Map<string, EvaluatedIcon | null>;
const known = new WeakMap<IconLibrary['model'], Results>();

function resultsOf({model}: IconLibrary): Results {
  let results = known.get(model);
  if (!results) {
    known.set(model, (results = new Map()));
  }
  return results;
}

export interface EvaluationRun {
  status: 'waiting' | 'running' | 'stopped' | 'failed' | 'done';
  total: number;
  /** How many icons have an answer, also those that failed. */
  done: number;
  /** In the order in which they were ready. */
  icons: EvaluatedIcon[];
  /** The names of icons that could not be evaluated. */
  failed: string[];
  stop: () => void;
  /** Goes on after a stop or a failure. */
  resume: () => void;
}

/** Runs while there is a library. Null waits, for example for an upload. */
export function useEvaluation(
  library: IconLibrary | null,
  sources: ReadonlyMap<string, SvgDrawing> | null = null,
): EvaluationRun {
  const [shown, setShown] = useState<{
    model: IconLibrary['model'];
    status: EvaluationRun['status'];
    icons: EvaluatedIcon[];
    failed: string[];
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const current = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!library) {
      return;
    }
    const {model, names} = library;
    const results = resultsOf(library);
    const run = new AbortController();
    current.current = run;
    const show = (status: EvaluationRun['status']): void => {
      const entries = [...results];
      const next = {
        model,
        status,
        icons: entries.flatMap(([, evaluation]) => evaluation ?? []),
        failed: entries.flatMap(([name, evaluation]) =>
          evaluation ? [] : [name],
        ),
      };
      // Many new icons may be slow to draw. A click does not wait for them.
      startTransition(() => setShown(next));
    };
    let isFinished = false;
    const finish = (status: EvaluationRun['status']): void => {
      if (!run.signal.aborted) {
        isFinished = true;
        show(status);
      }
    };
    run.signal.addEventListener('abort', () => {
      if (!isFinished) {
        show('stopped');
      }
    });
    const open = names.filter(name => !results.has(name));
    if (!open.length) {
      show('done');
      return;
    }
    show('running');
    let shownAt = performance.now();
    import('./evaluateLibrary')
      .then(({evaluateLibrary}) =>
        evaluateLibrary(library, open, sources, run.signal, (name, result) => {
          results.set(name, result);
          if (performance.now() - shownAt > SHOW_EVERY) {
            shownAt = performance.now();
            show('running');
          }
        }),
      )
      .then(
        () => finish('done'),
        () => finish('failed'),
      );
    return () => run.abort();
  }, [library, sources, attempt]);

  const stop = useCallback(() => current.current?.abort(), []);
  const resume = useCallback(() => setAttempt(n => n + 1), []);

  const isCurrent = library !== null && shown?.model === library.model;
  const {status, icons, failed} =
    isCurrent && shown
      ? shown
      : {status: 'waiting' as const, icons: [], failed: []};
  return {
    status,
    total: library?.names.length ?? 0,
    done: icons.length + failed.length,
    icons,
    failed,
    stop,
    resume,
  };
}
