// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file Route lock tests (spec:AST-026 IR5).
 * @input Minimal route contracts, a two-package registry, and the real lock.
 * @output Which route changes pass, which fail, and what a release records.
 * @position Node test lane for ShadCN compatibility.
 */

import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {generateShadcnRegistry} from '../../apps/docsite/scripts/generate-shadcn-registry.mjs';
import {
  compareRouteLock,
  serializeRouteLock,
} from '../../apps/docsite/scripts/shadcn-route-lock.mjs';

const item = (route, aliases = [], canaryOnly = false) => ({
  name: route.replaceAll('/', '-'),
  path: route,
  aliases,
  canaryOnly,
});
const CLEAN = {broken: [], unrecorded: []};

describe('compareRouteLock', () => {
  const locked = [item('components/button'), item('components/card')];

  it('passes an unchanged catalog', () => {
    expect(compareRouteLock(locked, locked)).toEqual(CLEAN);
  });

  it('passes a new stable route and reports it', () => {
    expect(
      compareRouteLock([...locked, item('components/ruby')], locked),
    ).toEqual({broken: [], unrecorded: ['components/ruby']});
  });

  it('fails a removed route', () => {
    expect(compareRouteLock([locked[0]], locked).broken).toEqual([
      'components/card',
    ]);
  });

  it('fails a rename that drops the old path, and passes one that keeps it', () => {
    expect(
      compareRouteLock([locked[0], item('components/panel')], locked).broken,
    ).toEqual(['components/card']);
    expect(
      compareRouteLock(
        [locked[0], item('components/panel', ['components/card'])],
        locked,
      ),
    ).toEqual({broken: [], unrecorded: ['components/panel']});
  });

  it('fails a dropped alias, or one another item took over', () => {
    const renamed = [item('components/panel', ['components/card'])];
    expect(
      compareRouteLock([item('components/panel')], renamed).broken,
    ).toEqual(['components/card']);
    expect(
      compareRouteLock(
        [item('components/panel'), item('components/card')],
        renamed,
      ).broken,
    ).toEqual(['components/card']);
  });

  it('ignores canary-only routes, and fails a stable route that becomes one', () => {
    const lab = item('components/lab/ruby', [], true);
    expect(compareRouteLock([...locked, lab], locked)).toEqual(CLEAN);
    expect(
      compareRouteLock([locked[0], item('components/card', [], true)], locked)
        .broken,
    ).toEqual(['components/card']);
  });

  it('lets production leave out an unpublished item, but not only some of its routes', () => {
    const renamed = [item('components/panel', ['components/card'])];
    const production = {allowSubset: true};
    expect(compareRouteLock([], renamed, production)).toEqual(CLEAN);
    expect(
      compareRouteLock([item('components/panel')], renamed, production).broken,
    ).toEqual(['components/card']);
  });
});

describe('the recorded lock', () => {
  it('records stable routes only', () => {
    const text = serializeRouteLock([
      item('components/button'),
      item('components/lab/ruby', [], true),
    ]);
    expect(JSON.parse(text)).toEqual({
      version: 1,
      items: [
        {name: 'components-button', path: 'components/button', aliases: []},
      ],
    });
  });

  it('holds no route of a canary-only package', () => {
    const {items} = JSON.parse(
      readFileSync(path.join(import.meta.dirname, 'routes.lock.json'), 'utf8'),
    );
    expect(items.length).toBeGreaterThan(0);
    expect(
      items.filter(({path: route}) =>
        /^(components|hooks)\/(lab|charts|vega)\//.test(route),
      ),
    ).toEqual([]);
  });
});

it('marks an item canary-only when it installs Lab or demonstrates a Lab component', () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'astryx-route-lock-'));
  const component = (name, packageName) => ({
    name,
    displayName: name,
    description: name,
    importPath: `${packageName}/${name}`,
  });
  const block = (name, exampleFor, source) => ({
    name,
    dirName: name,
    description: name,
    category: 'Example',
    exampleFor,
    isShowcase: false,
    componentsUsed: [],
    source,
  });
  const core = "import {Button} from '@astryxdesign/core/Button';\n";
  const lab = "import {Ruby} from '@astryxdesign/lab';\n";
  try {
    const {contracts} = generateShadcnRegistry({
      outDir,
      packages: [
        {
          name: '@astryxdesign/cli',
          version: '0.6.0',
          packageExports: {'.': './i.js'},
        },
        {
          name: '@astryxdesign/core',
          version: '0.6.0',
          packageExports: {'.': './i.js', './Button': './b.js'},
        },
        {
          name: '@astryxdesign/lab',
          version: '0.6.0',
          canaryOnly: true,
          packageExports: {'.': './i.js', './Ruby': './r.js'},
        },
      ],
      allComponents: {
        '@astryxdesign/core': [component('Button', '@astryxdesign/core')],
        '@astryxdesign/lab': [component('Ruby', '@astryxdesign/lab')],
      },
      blocks: [
        block('Stable', 'Button', `${core}export default () => <Button />;`),
        block('Needs Lab', 'Button', `${lab}export default () => <Ruby />;`),
        block('Of Lab', 'Ruby', `${core}export default () => <Button />;`),
      ],
      templates: [],
      cliRoot: path.resolve(import.meta.dirname, '../../packages/cli'),
      dependencyTag: 'canary',
    });
    expect(
      Object.fromEntries(contracts.map(c => [c.path, c.canaryOnly])),
    ).toEqual({
      'components/button': false,
      'components/lab/ruby': true,
      'examples/button/stable': false,
      'examples/button/needs-lab': true,
      'examples/ruby/of-lab': true,
    });
  } finally {
    rmSync(outDir, {recursive: true, force: true});
  }
});
