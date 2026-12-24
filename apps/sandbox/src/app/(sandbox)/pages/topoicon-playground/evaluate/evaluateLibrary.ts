// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file evaluateLibrary.ts
 * @input An icon library, and the SVG files of its icons where there are some
 * @output Exports `evaluateLibrary`, which evaluates icons in workers and
 *   reports each one when it is ready
 * @position TopoIcon playground, evaluation; used by useEvaluation.ts
 */

import type {IconLibrary} from '../engine';
import type {SvgDrawing} from '../upload/readSvg';
import {workerPool} from '../upload/workerPool';
import {jobOf, type EvaluationJob} from './job';
import type {Evaluation} from './rating';

const MOST_WORKERS = 4;
/** Milliseconds for one icon. */
const TIME_LIMIT = 20_000;

/** Gives null for an icon that cannot be evaluated. */
export async function evaluateLibrary(
  library: IconLibrary,
  names: readonly string[],
  sources: ReadonlyMap<string, SvgDrawing> | null,
  signal: AbortSignal,
  onIcon: (name: string, evaluation: Evaluation | null) => void,
): Promise<void> {
  if (signal.aborted) {
    return;
  }
  const pool = workerPool<EvaluationJob, Evaluation>(
    () =>
      new Worker(new URL('./evaluate.worker.ts', import.meta.url), {
        type: 'module',
      }),
    Math.min(MOST_WORKERS, navigator.hardwareConcurrency || 2),
    TIME_LIMIT,
  );
  signal.addEventListener('abort', pool.close);
  try {
    await Promise.all(
      names.map(async name => {
        const job = jobOf(library, name, sources?.get(name));
        const outcome = job && (await pool.run(job));
        if (!signal.aborted) {
          onIcon(name, outcome && 'result' in outcome ? outcome.result : null);
        }
      }),
    );
  } finally {
    signal.removeEventListener('abort', pool.close);
    pool.close();
  }
}
