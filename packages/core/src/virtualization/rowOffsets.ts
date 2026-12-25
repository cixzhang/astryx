// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file rowOffsets.ts
 * @input A row count, an estimated height and measured heights
 * @output Row start offsets and the row at an offset, in O(log n)
 * @position Size model of the private list-windowing module
 */
export interface RowOffsets {
  readonly count: number;
  /** The height of an unmeasured row, for each row type. */
  readonly estimates: number[];
  size: (index: number) => number | undefined;
  set: (index: number, size: number) => void;
  /** The start of a row; `count` gives the total extent. */
  offset: (index: number) => number;
  /** The last row that starts at or before `offset`. */
  indexAt: (offset: number) => number;
  mean: () => number | undefined;
}

/**
 * Fenwick trees over measured heights and over unmeasured rows of each type,
 * so a new estimate moves every unmeasured row of its type at once.
 */
export function createRowOffsets(
  count: number,
  estimates: number[],
  typeOf?: (index: number) => number,
): RowOffsets {
  const sums = new Float64Array(count + 1);
  const unmeasured = estimates.map(() => new Int32Array(count + 1));
  const sizes = new Map<number, number>();
  const topStep = count > 0 ? 1 << (31 - Math.clz32(count)) : 0;
  let total = 0;
  for (let node = 1; node <= count; node++) {
    unmeasured[typeOf?.(node - 1) ?? 0][node]++;
    const parent = node + (node & -node);
    if (parent <= count) {
      for (const tree of unmeasured) {
        tree[parent] += tree[node];
      }
    }
  }
  const spanOf = (node: number): number => {
    let span = sums[node];
    for (let type = 0; type < estimates.length; type++) {
      span += unmeasured[type][node] * estimates[type];
    }
    return span;
  };
  return {
    count,
    estimates,
    size: index => sizes.get(index),
    set(index, size) {
      const previous = sizes.get(index);
      const delta = size - (previous ?? 0);
      const tree = unmeasured[typeOf?.(index) ?? 0];
      sizes.set(index, size);
      total += delta;
      for (let node = index + 1; node <= count; node += node & -node) {
        sums[node] += delta;
        tree[node] -= previous === undefined ? 1 : 0;
      }
    },
    offset(index) {
      let sum = 0;
      for (let node = index; node > 0; node -= node & -node) {
        sum += spanOf(node);
      }
      return sum;
    },
    indexAt(offset) {
      let index = 0;
      let rest = offset;
      for (let step = topStep; step > 0; step >>= 1) {
        const next = index + step;
        if (next <= count) {
          const span = spanOf(next);
          if (span <= rest) {
            index = next;
            rest -= span;
          }
        }
      }
      return Math.max(0, Math.min(count - 1, index));
    },
    mean: () => (sizes.size === 0 ? undefined : total / sizes.size),
  };
}
