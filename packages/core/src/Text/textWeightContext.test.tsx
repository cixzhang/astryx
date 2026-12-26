// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file textWeightContext.test.tsx
 * @input Text, Heading, Button, Popover and the internal/text-weight entry
 * @output Proof that each component shares the token its own styles use, that
 *   the nearest one wins, and that a layer resets the value
 * @position Unit tests of textWeightContext.ts
 */

import {act, useState} from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {Button} from '../Button/Button';
import {
  Heading,
  type HeadingLevel,
  type HeadingProps,
} from '../Heading/Heading';
import {useInheritedTextWeight} from '../internal/text-weight';
import {Popover} from '../Popover/Popover';
import {defaultWeightByTypeStyles, weightStyles} from './text.stylex';
import {Text, type TextProps, type TextType} from './Text';

declare module '../Heading/index' {
  interface HeadingTypeMap {
    'test-custom': true;
  }
}

function Probe({id = 'probe'}: {id?: string}) {
  return <i data-testid={id}>{useInheritedTextWeight() ?? 'none'}</i>;
}

const shared = (id = 'probe') => screen.getByTestId(id).textContent;

const textTypes = (
  Object.keys(
    defaultWeightByTypeStyles,
  ) as (keyof typeof defaultWeightByTypeStyles)[]
).filter(type => type !== 'inherit');
const weights = Object.keys(weightStyles) as (keyof typeof weightStyles)[];
const levels: HeadingLevel[] = [1, 2, 3, 4, 5, 6];
const displayTypes = ['display-1', 'display-2', 'display-3'] as const;

const textCases: [Omit<TextProps, 'children'>, string][] = [
  ...textTypes.map((type): [Omit<TextProps, 'children'>, string] => [
    {type},
    `--text-${type}-weight`,
  ]),
  ...weights.map((weight): [Omit<TextProps, 'children'>, string] => [
    {type: 'large', weight},
    `--font-weight-${weight}`,
  ]),
  [{type: 'test-custom' as TextType}, '--text-body-weight'],
  [{type: 'inherit', weight: 'bold'}, '--font-weight-bold'],
];
const headingCases: [Omit<HeadingProps, 'children'>, string][] = [
  ...levels.map((level): [Omit<HeadingProps, 'children'>, string] => [
    {level},
    `--text-heading-${level}-weight`,
  ]),
  ...displayTypes.map((type): [Omit<HeadingProps, 'children'>, string] => [
    {level: 1, type},
    `--text-${type}-weight`,
  ]),
  ...weights.map((weight): [Omit<HeadingProps, 'children'>, string] => [
    {level: 2, type: 'display-1', weight},
    `--font-weight-${weight}`,
  ]),
  [{level: 3, type: 'test-custom'}, '--text-heading-3-weight'],
];

function expectSharedAndPainted(token: string) {
  expect(shared()).toBe(token);
  expect(getComputedStyle(screen.getByTestId('host')).fontWeight).toBe(
    `var(${token})`,
  );
}

describe('text weight context', () => {
  it.each(textCases)('Text %o shares its own weight token', (props, token) => {
    render(
      <Text {...props} data-testid="host">
        <Probe />
      </Text>,
    );
    expectSharedAndPainted(token);
  });

  it.each(headingCases)(
    'Heading %o shares its own weight token',
    (props, token) => {
      render(
        <Heading {...props} data-testid="host">
          <Probe />
        </Heading>,
      );
      expectSharedAndPainted(token);
    },
  );

  it('Button shares its own weight token', () => {
    render(
      <Button label="Save" data-testid="host">
        <Probe />
      </Button>,
    );
    expectSharedAndPainted('--font-weight-medium');
  });

  it('is null with no provider and in Text that inherits from none', () => {
    render(
      <>
        <Probe id="alone" />
        <Text type="inherit">
          <Probe id="inherit" />
        </Text>
      </>,
    );
    expect(shared('alone')).toBe('none');
    expect(shared('inherit')).toBe('none');
  });

  it('keeps the outer value through Text that inherits, and follows it', () => {
    const tree = (level: HeadingLevel) => (
      <Heading level={level}>
        <Text type="inherit">
          <Probe />
        </Text>
      </Heading>
    );
    const {rerender} = render(tree(1));
    expect(shared()).toBe('--text-heading-1-weight');
    rerender(tree(4));
    expect(shared()).toBe('--text-heading-4-weight');
  });

  it('takes the nearest text', () => {
    render(
      <Heading level={1}>
        <Probe id="heading" />
        <Text type="supporting">
          <Probe id="text" />
          <Text weight="bold">
            <Probe id="nested" />
          </Text>
        </Text>
      </Heading>,
    );
    expect(shared('heading')).toBe('--text-heading-1-weight');
    expect(shared('text')).toBe('--text-supporting-weight');
    expect(shared('nested')).toBe('--font-weight-bold');
  });

  it("reaches Button's icon and end content", () => {
    render(
      <Button
        label="Save"
        icon={<Probe id="icon" />}
        endContent={<Probe id="end" />}
      />,
    );
    expect(shared('icon')).toBe('--font-weight-medium');
    expect(shared('end')).toBe('--font-weight-medium');
  });

  it('resets in a popover inside a heading', async () => {
    render(
      <Heading level={1}>
        <Popover
          label="Details"
          content={
            <>
              <Probe id="layer" />
              <Text type="label">
                <Probe id="layer-text" />
              </Text>
            </>
          }>
          <button type="button">
            <Probe id="trigger" />
          </button>
        </Popover>
      </Heading>,
    );
    expect(shared('trigger')).toBe('--text-heading-1-weight');
    fireEvent.click(screen.getByTestId('trigger'));
    expect((await screen.findByTestId('layer')).textContent).toBe('none');
    expect(shared('layer-text')).toBe('--text-label-weight');
  });

  it('keeps children mounted when the type or weight changes', () => {
    function Counter() {
      const [count, setCount] = useState(0);
      return (
        <button type="button" onClick={() => setCount(count + 1)}>
          {count}
        </button>
      );
    }
    const {rerender} = render(
      <Text type="inherit">
        <Counter />
      </Text>,
    );
    fireEvent.click(screen.getByRole('button'));
    rerender(
      <Text type="label" weight="bold">
        <Counter />
      </Text>,
    );
    expect(screen.getByRole('button')).toHaveTextContent('1');
  });

  it('renders on the server and hydrates without a mismatch', async () => {
    const tree = (
      <Heading level={2}>
        <Text type="inherit">
          <Probe />
        </Text>
      </Heading>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(tree);
    const probe = container.querySelector('[data-testid="probe"]');
    expect(probe?.textContent).toBe('--text-heading-2-weight');
    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, tree, {onRecoverableError}),
    );
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="probe"]')).toBe(probe);
    await act(async () => root.unmount());
  });
});
