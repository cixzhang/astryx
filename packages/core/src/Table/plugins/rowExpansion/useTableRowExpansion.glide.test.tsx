// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file useTableRowExpansion.glide.test.tsx
 * @input useTableRowExpansion with and without an `animatedLayout` handle, a
 *   stubbed layout, recorded Web Animations
 * @output Verifies that opening a row's panel glides the rows after it with
 *   a handle (the chevron on the same motion) and changes nothing without one
 *   (`spec:AST-105` FR1, FR2)
 * @position Table row-expansion adoption of the size-change module
 */

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useRef, useState} from 'react';
import {Table} from '../../Table';
import {pixel} from '../../columnUtils';
import type {TableColumn} from '../../types';
import {useTableRowExpansion} from './useTableRowExpansion';
import {useAnimatedLayout} from '../../../hooks/useAnimatedLayout';

type Row = {id: string; name: string};
const rows: Row[] = [
  {id: 'a', name: 'Alpha'},
  {id: 'b', name: 'Bravo'},
  {id: 'c', name: 'Charlie'},
];
const columns: TableColumn<Row>[] = [
  {key: 'name', header: 'Name', width: pixel(200)},
];

let animated: Element[] = [];
const originalAnimate = Element.prototype.animate;

beforeEach(() => {
  animated = [];
  Element.prototype.animate = function animate(this: Element) {
    animated.push(this);
    return {
      cancel() {},
      addEventListener() {},
      finished: Promise.resolve(),
    } as unknown as Animation;
  };
});

afterEach(() => {
  Element.prototype.animate = originalAnimate;
  vi.restoreAllMocks();
});

function ExpandableTable({
  withHandle,
  dividers,
}: {
  withHandle: boolean;
  dividers?: 'rows' | 'columns' | 'grid';
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const animatedLayout = useAnimatedLayout({containerRef});
  const [expandedKeys, setExpandedKeys] = useState(() => new Set<string>());
  const expansion = useTableRowExpansion<Row>({
    expandedKeys,
    onToggle: key =>
      setExpandedKeys(previous => {
        const next = new Set(previous);
        if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
        }
        return next;
      }),
    getRowKey: row => row.id,
    renderExpanded: row => <p>Details for {row.name}</p>,
    animatedLayout: withHandle ? animatedLayout : undefined,
  });
  return (
    <div ref={containerRef} data-testid="area">
      <Table
        data={rows}
        columns={columns}
        idKey="id"
        dividers={dividers}
        plugins={{rowExpansion: expansion}}
      />
    </div>
  );
}

/** The area, and the row after the first, report a layout; it moves down. */
function stubGeometry() {
  vi.spyOn(screen.getByTestId('area'), 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 400, 600),
  );
  const next = document.querySelector('tr[data-expansion-key="b"]')!;
  let reads = 0;
  vi.spyOn(next, 'getBoundingClientRect').mockImplementation(() => {
    reads += 1;
    // The first read is the measurement before the panel opens.
    return new DOMRect(0, reads === 1 ? 40 : 120, 400, 40);
  });
  return next;
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('useTableRowExpansion adopts animatedLayout (spec:AST-105 FR1, FR2)', () => {
  it('glides the rows after an opening panel, with a handle', async () => {
    const user = userEvent.setup();
    render(<ExpandableTable withHandle />);
    const next = stubGeometry();
    await user.click(screen.getAllByRole('button', {name: /expand/i})[0]);
    await flush();
    expect(animated).toContain(next);
    // The chevron turns on the glide's motion.
    expect(
      document
        .querySelector<HTMLElement>('[data-expansion-toggle] > *')
        ?.style.getPropertyValue('transition-timing-function'),
    ).toBe('cubic-bezier(0.24, 1, 0.4, 1)');
  });

  it.each(['columns', 'grid'] as const)(
    'changes everything at once with %s dividers, even with a handle (Table FR15)',
    async dividers => {
      const user = userEvent.setup();
      render(<ExpandableTable withHandle dividers={dividers} />);
      stubGeometry();
      await user.click(screen.getAllByRole('button', {name: /expand/i})[0]);
      await flush();
      // No glide, no panel entrance, and the chevron keeps the theme's turn.
      expect(animated).toEqual([]);
      expect(
        document
          .querySelector<HTMLElement>('[data-expansion-toggle] > *')
          ?.style.getPropertyValue('transition-timing-function'),
      ).toBe('');
    },
  );

  it.each(['columns', 'grid'] as const)(
    'takes the move curve off a chevron when the table turns to %s dividers',
    async dividers => {
      const user = userEvent.setup();
      const {rerender} = render(<ExpandableTable withHandle dividers="rows" />);
      stubGeometry();
      await user.click(screen.getAllByRole('button', {name: /expand/i})[0]);
      await flush();
      const glyph = document.querySelector<HTMLElement>(
        '[data-expansion-toggle] > *',
      );
      expect(glyph?.style.getPropertyValue('transition-timing-function')).toBe(
        'cubic-bezier(0.24, 1, 0.4, 1)',
      );
      rerender(<ExpandableTable withHandle dividers={dividers} />);
      expect(glyph?.style.getPropertyValue('transition-timing-function')).toBe(
        '',
      );
    },
  );

  it('changes nothing without a handle', async () => {
    const user = userEvent.setup();
    render(<ExpandableTable withHandle={false} />);
    stubGeometry();
    await user.click(screen.getAllByRole('button', {name: /expand/i})[0]);
    await flush();
    expect(animated).toEqual([]);
  });
});
