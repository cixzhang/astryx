// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file exportLibrary.ts
 * @input A library and the settings of the page
 * @output Exports `exportLibrary`: every icon as an SVG file, in one .zip
 * @position TopoIcon playground, download; used by DownloadAll.tsx
 *
 * One icon takes a few milliseconds. The work stops often, so that the page
 * stays usable. It needs no worker, which would have to open the library again.
 */

import type {IconLibrary, Settings} from '../engine';
import {fileNames} from './fileNames';
import {svgFile} from './svgFile';
import {zip} from './zip';

/** Milliseconds of work before the page gets a turn. */
const SLICE = 10;

export interface LibraryExport {
  bytes: Uint8Array<ArrayBuffer>;
  /** The icons that are not in the file: the settings leave nothing of them. */
  missing: string[];
}

/** Gives the page a turn. A browser slows down timers of a hidden page, not messages. */
const rest = (): Promise<void> =>
  new Promise(resolve => {
    const {port1, port2} = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** Gives null when `signal` stops it. */
export async function exportLibrary(
  library: IconLibrary,
  settings: Settings,
  license: string | null,
  signal: AbortSignal,
  onProgress: (done: number) => void,
): Promise<LibraryExport | null> {
  // An uploaded library can grow while this runs.
  const names = [...library.names];
  const files = fileNames(names, '.svg');
  const entries = license ? [{name: 'LICENSE.txt', text: license}] : [];
  const missing: string[] = [];
  let started = performance.now();
  for (const [i, name] of names.entries()) {
    const text = svgFile(library, name, settings);
    if (text) {
      entries.push({name: files[i], text});
    } else {
      missing.push(name);
    }
    if (performance.now() - started > SLICE) {
      onProgress(i + 1);
      await rest();
      if (signal.aborted) {
        return null;
      }
      started = performance.now();
    }
  }
  return {bytes: zip(entries, new Date()), missing};
}
