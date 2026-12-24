// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file download.test.tsx
 * @output Fails when a downloaded icon differs from the page, or when other
 *   programs cannot open the .zip
 * @position TopoIcon playground, download
 */

import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {AS_DRAWN, openLibrary, type Settings} from '../engine';
import {IconDrawing} from '../IconDrawing';
import {
  LIBRARY_IDS,
  MODEL_FILES,
  STROKE_WIDTH,
  type LibraryId,
} from '../libraryInfo';
import {exportLibrary} from './exportLibrary';
import {fileNames} from './fileNames';
import {svgFile} from './svgFile';
import {zip} from './zip';

// This test project does not compile StyleX, and the test reads no style.
vi.mock('@stylexjs/stylex', async importOriginal => ({
  ...(await importOriginal<object>()),
  create: (styles: Record<string, unknown>) =>
    Object.fromEntries(Object.keys(styles).map(key => [key, {$$css: true}])),
}));

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file: string): Buffer =>
  fs.readFileSync(path.join(here, '..', file));
const libraryOf = (id: LibraryId) =>
  openLibrary(
    new Uint8Array(read(MODEL_FILES[id])),
    STROKE_WIDTH[id],
    JSON.parse(read(`data/${id}.shapes.json`).toString()),
  );

const LOOKS: Record<string, Partial<Settings>> = {
  'as drawn': {},
  heavy: {weight: 800, sharpness: 0.6, squareEnds: 1},
  'thin duotone': {style: 'duotone', weight: 300, sharpness: -0.5},
  'pixel duotone': {style: 'duotone', isPixel: true, grid: 24},
  'small filled': {style: 'filled', size: 16, isThickenedWhenSmall: true},
};

const PYTHON = `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    print(json.dumps([[i.filename, z.read(i).decode(), i.date_time] for i in z.infolist()]))
`;
const hasPython = spawnSync('python3', ['--version']).status === 0;

/** Opens a .zip with the reader of Python. */
function unzip(bytes: Uint8Array): Array<[string, string, number[]]> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'topoicon-zip-'));
  try {
    const file = path.join(folder, 'icons.zip');
    fs.writeFileSync(file, bytes);
    const env = {...process.env, PYTHONIOENCODING: 'utf-8'};
    return JSON.parse(
      execFileSync('python3', ['-I', '-c', PYTHON, file], {
        env,
        maxBuffer: 1e8,
      }).toString(),
    );
  } finally {
    fs.rmSync(folder, {recursive: true});
  }
}

const pathsOf = (svg: string): string[] =>
  Array.from(svg.matchAll(/ d="([^"]*)"/g), match => match[1]);

describe('svgFile', () => {
  it.each(Object.entries(LOOKS))('draws what the page draws: %s', (_, look) => {
    const settings = {...AS_DRAWN, ...look};
    for (const id of LIBRARY_IDS) {
      const library = libraryOf(id);
      for (const name of library.names.slice(0, 25)) {
        const file = svgFile(library, name, settings) ?? '';
        const page = renderToStaticMarkup(
          <IconDrawing
            library={library}
            name={name}
            settings={settings}
            size={settings.size}
          />,
        );
        expect(pathsOf(file), name).toEqual(pathsOf(page));
        expect(file.includes('crispEdges')).toBe(page.includes('crispEdges'));
        expect(file).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
        expect(file).toContain('viewBox="0 0 24 24"');
        expect(file).not.toMatch(/class|style|var\(|url\(/);
        const colors = Array.from(
          file.matchAll(/(?:fill|stroke)="([^"]*)"/g),
          match => match[1],
        );
        expect(new Set(colors)).toEqual(new Set(['currentColor']));
      }
    }
  });

  it('makes the second colour see-through', () => {
    const settings = {...AS_DRAWN, style: 'duotone'} as const;
    const library = libraryOf('lucide');
    expect(svgFile(library, 'house', settings)).toContain('opacity="0.3"');
    expect(svgFile(library, 'house', AS_DRAWN)).not.toContain('opacity');
  });
});

describe('fileNames', () => {
  it('gives safe names', () => {
    const cases = {
      'arrow-left': 'arrow-left.svg',
      '../../etc/passwd': '-..-etc-passwd.svg',
      'a/b\\c:d': 'a-b-c-d.svg',
      '..': 'icon.svg',
      '': 'icon.svg',
      '.hidden': 'hidden.svg',
      'ends. . ': 'ends.svg',
      con: 'icon-con.svg',
      'LPT1.old': 'icon-LPT1.old.svg',
      'nul .x': 'icon-nul .x.svg',
      console: 'console.svg',
      'gpj\u202ecod': 'gpj-cod.svg',
      'line\nbreak\0': 'line-break-.svg',
      'half \ud83d': 'half -.svg',
      'e\u0301toile ★ 日本': '\u00e9toile ★ 日本.svg',
    };
    for (const [name, file] of Object.entries(cases)) {
      expect(fileNames([name], '.svg')).toEqual([file]);
    }
  });

  it('keeps names short and different', () => {
    const names = fileNames(
      ['a', 'A', 'a-2', 'a', 'a/', 'a-', '日'.repeat(300), '日'.repeat(301)],
      '.svg',
    );
    expect(names.slice(0, 6)).toEqual([
      'a.svg',
      'A-2.svg',
      'a-2-2.svg',
      'a-3.svg',
      'a-.svg',
      'a--2.svg',
    ]);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(Buffer.byteLength(name)).toBeLessThan(256);
    }
  });
});

describe.skipIf(!hasPython)('zip', () => {
  it('opens in another program', () => {
    const files = [
      {name: 'LICENSE.txt', text: 'MIT ©\n'},
      {name: '日本 ★.svg', text: '<svg/>'},
      {name: 'empty', text: ''},
    ];
    const made = new Date(2026, 11, 24, 21, 58, 31);
    expect(unzip(zip(files, made))).toEqual(
      files.map(({name, text}) => [name, text, [2026, 12, 24, 21, 58, 30]]),
    );
    expect(unzip(zip([], made))).toEqual([]);
  });

  it('has every icon of a library and its licence', async () => {
    const library = libraryOf('phosphor');
    const settings = {...AS_DRAWN, weight: 700};
    const progress: number[] = [];
    const file = await exportLibrary(
      library,
      settings,
      'The licence',
      new AbortController().signal,
      done => progress.push(done),
    );
    expect(file?.missing).toEqual([]);
    const [license, ...icons] = unzip(file?.bytes ?? new Uint8Array());
    expect(license.slice(0, 2)).toEqual(['LICENSE.txt', 'The licence']);
    expect(icons.map(([name, text]) => [name, text])).toEqual(
      library.names.map(name => [
        `${name}.svg`,
        svgFile(library, name, settings),
      ]),
    );
    expect(progress.length).toBeGreaterThan(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });
});

it('stops when it is cancelled', async () => {
  const run = new AbortController();
  const file = await exportLibrary(
    libraryOf('lucide'),
    AS_DRAWN,
    null,
    run.signal,
    () => run.abort(),
  );
  expect(file).toBeNull();
});
