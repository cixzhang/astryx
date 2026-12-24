// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file job.test.ts
 * @output Fails when a worker gets another icon than the page shows
 * @position TopoIcon playground, evaluation
 */

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {openLibrary} from '../engine';
import {
  LIBRARY_IDS,
  MODEL_FILES,
  STROKE_WIDTH,
  type LibraryId,
} from '../libraryInfo';
import {givenWidth} from '../skeleton';
import {jobOf, runJob} from './job';
import {measureIcon} from './measures';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file: string): Buffer =>
  fs.readFileSync(path.join(here, '..', file));

const libraryOf = (id: LibraryId) =>
  openLibrary(
    new Uint8Array(read(MODEL_FILES[id])),
    STROKE_WIDTH[id],
    JSON.parse(read(`data/${id}.shapes.json`).toString()),
  );

describe('runJob', () => {
  it.each(LIBRARY_IDS)('measures an icon of %s as the page does', id => {
    const library = libraryOf(id);
    for (const name of library.names.slice(0, 6)) {
      const job = jobOf(library, name);
      if (!job) {
        throw new Error(`${name} has no outline`);
      }
      const {measures, picture} = runJob(structuredClone(job));
      const strokeWidth = givenWidth(library, name);
      const direct = measureIcon(library, name, {strokeWidth, lines: null});
      // The file keeps its drawing in another unit, so its size can differ.
      expect({...measures, bytes: 0}).toEqual({...direct.measures, bytes: 0});
      expect(measures.overlap).toBeGreaterThan(0.9);
      expect(`${picture?.lines}${picture?.solids}`).toMatch(/^M/);
    }
  });
});
