// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file Compares structures the lab works out with the elements Core renders.
 * @input internal/contract-lab/structure/cases.yaml and resolve.mjs
 * @output One test per case that names a Core shape
 * @position Keeps each case's `core` shape true, and fixes where the resolver
 *   agrees with Core and where it finds fewer elements.
 */

import fs from 'node:fs';
import path from 'node:path';
import {cleanup, render} from '@testing-library/react';
import {parse} from 'yaml';
import {afterEach, describe, expect, it} from 'vitest';
import {
  resolve,
  shape,
  type Spec,
} from '../../../../internal/contract-lab/structure/resolve.mjs';
import {Banner} from '../Banner/Banner';
import {Button} from '../Button/Button';
import {Switch} from '../Switch/Switch';
import {TextInput} from '../TextInput/TextInput';
import {Tooltip} from '../Tooltip/Tooltip';

const cases: Record<string, Spec> = parse(
  fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      '../../../../internal/contract-lab/structure/cases.yaml',
    ),
    'utf8',
  ),
);
const ignore = () => {};
const rendered = {
  'Tooltip on text': <Tooltip content="hint">word</Tooltip>,
  'Tooltip on a button': (
    <Tooltip content="hint">
      <button type="button" data-part="trigger" />
    </Tooltip>
  ),
  'Button with an icon': <Button label="label" icon={<svg />} />,
  Banner: <Banner status="info" title="title" description="description" />,
  'Text input': (
    <TextInput
      label="label"
      description="description"
      value=""
      onChange={ignore}
    />
  ),
  Switch: (
    <Switch
      label="label"
      description="description"
      value={false}
      onChange={ignore}
    />
  ),
};
const elementParts: [string, string][] = [
  ['[data-part]', 'trigger'],
  ['svg', 'icon'],
  ['input', 'control'],
  ['[role="status"]', 'announcer'],
  ['.astryx-switch-thumb', 'thumb'],
];

function shapeOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent?.trim() ?? '';
  }
  const element = node as Element;
  if (element.matches('template, [hidden]')) {
    return '';
  }
  const part = elementParts.find(([selector]) => element.matches(selector));
  // An Astryx Icon and its glyph are one part here.
  if (element.matches('.astryx-icon')) {
    return 'icon';
  }
  return part?.[1] ?? `[${shapesIn(element)}]`;
}
const shapesIn = (element: Element): string =>
  [...element.childNodes].map(shapeOf).filter(Boolean).join(' ');

afterEach(cleanup);

describe('structure worked out from needs', () => {
  it.each(Object.entries(rendered))('%s: Core shape', (name, element) => {
    const {container} = render(element);
    expect(shapesIn(container)).toBe(cases[name].core);
  });

  it.each([
    ['Tooltip on text', 0],
    ['Tooltip on a button', 0],
    ['Button with an icon', 0],
    ['Banner', 0],
    ['Text input', 3],
    ['Switch', 3],
  ] as const)('%s: Core has %i more elements', (name, extra) => {
    const {trees, order} = resolve(cases[name]);
    const core = cases[name].core ?? '';
    expect(core.split('[').length - 1 - trees[0].size).toBe(extra);
    if (extra === 0) {
      expect(trees.map(tree => shape(tree, order))).toContain(core);
    }
  });
});
