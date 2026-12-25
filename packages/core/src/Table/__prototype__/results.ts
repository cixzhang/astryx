// Copyright (c) Meta Platforms, Inc. and affiliates.
/**
 * @file results.ts
 * @input Recorded measurement runs
 * @output Result tables for the demo page
 * @position Static prototype data
 */
interface ResultTable {
  head: string[];
  rows: string[][];
}
const ENGINES = [
  'Today',
  'PR 11785',
  'Enforced height',
  'Measured height',
  'ChatVirtualizer',
  'virtua',
];
export const RESULTS: ResultTable = {
  head: ['Notes of different lengths, 2,000 rows', ...ENGINES],
  rows: [
    ['Rows mounted, most', '2,000', '2,000', '19', '17', '34', '12'],
    ['Time to show', '656 ms', '571 ms', '28 ms', '26 ms', '26 ms', '27 ms'],
    [
      'Work per scroll step',
      '7.9 ms',
      '7.6 ms',
      '3.8 ms',
      '3.7 to 4.1 ms',
      '4.1 ms',
      '2.2 ms',
    ],
    [
      'Same, CPU slowed 4 times',
      '46 ms',
      '44 ms',
      '23 ms',
      '18 to 22 ms',
      '18 ms',
      '10 ms',
    ],
    [
      'Biggest jump, large scroll steps',
      '0 px',
      '0 px',
      '0 px',
      '1.2 px',
      '0.7 px',
      '144 px (0 with an 800 px buffer)',
    ],
    [
      'Scrollbar length change while scrolling',
      '0%',
      '0%',
      '0%',
      '0.4%',
      '0.5%',
      '2.3%',
    ],
    ['Jump to 60%: rows off target', '1', '1', '1', '2', '3', '16'],
    [
      '100,000 rows: time to show',
      '47 s',
      'not run',
      '98 ms',
      '120 ms',
      '200 ms',
      '25 ms',
    ],
    [
      '100,000 rows: work per scroll step',
      'not run',
      'not run',
      '4.5 ms',
      '4.4 ms',
      '43 ms',
      '2.2 ms',
    ],
    [
      'Engine size, min and gzip',
      '2.06 kB',
      '2.06 kB',
      '2.06 kB',
      '2.17 kB',
      '5.12 kB',
      '4.14 kB',
    ],
  ],
};
export const SCENARIOS: ResultTable = {
  head: ['What happens when', ...ENGINES],
  rows: [
    [
      'One tall row scrolls near',
      'All rows already mounted',
      'Skips 102 rows, 515 ms freeze',
      'Row is cut off',
      'Stays put',
      'Stays put',
      'Stays put',
    ],
    [
      'Text grows to 200%',
      'All rows mounted',
      'All rows mounted, place lost',
      'Stays windowed',
      'Stays windowed',
      'Stays windowed; later 171 px jumps on equal rows',
      'Stays windowed; later jumps up to 432 px',
    ],
    [
      'Note column narrows',
      'All rows mounted',
      'Renders all rows, place lost',
      'Stays put, more text cut off',
      'Moves 1.6 px',
      'Stays put; later 216 px jumps',
      'Stays put; later jumps up to 504 px',
    ],
    [
      '50 rows added above',
      'All rows mounted',
      'All rows mounted, place lost',
      'Stays put',
      'Moves 0.3 px',
      'Moves 0.2 px',
      'Place lost in this wiring',
    ],
    [
      'Content above the view grows late',
      'Not run',
      'Renders all rows',
      'Cut off',
      'Stays put',
      'Stays put',
      'Not confirmed',
    ],
    [
      'Focused row scrolls away',
      'Kept',
      'Kept',
      'Kept',
      'Kept',
      'Kept',
      'Lost unless wired up',
    ],
    [
      'A row opens a detail panel',
      'Renders all rows',
      'Renders all rows',
      'Renders all rows',
      'Stays windowed',
      'Not a table',
      'Not a table',
    ],
  ],
};
