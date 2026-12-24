// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file report.test.ts
 * @output Fails when a report loses data, runs a formula in a spreadsheet or
 *   opens a damaged file, and when a summary counts wrongly
 * @position TopoIcon playground, evaluation
 */

import {describe, expect, it} from 'vitest';
import type {Measures} from './measures';
import {rate} from './rating';
import {readReport, reportCsv, reportJson, reportOf} from './report';
import {ratingChanges, summaryOf} from './summary';

const MEASURES: Measures = {
  overlap: 0.99,
  missing: [],
  extra: [],
  reach: 1,
  unpaired: 0,
  isEulerRight: true,
  widthFound: 2,
  widthGiven: 2,
  strokeShare: 1,
  nodes: {end: 2, bend: 0, junction: 0, dot: 0, solid: 0},
  centreline: null,
  broken: [],
  sharpest: 1,
  jump: null,
  fillOverlap: null,
  bytes: 40,
};

const heavy = {
  parts: 0,
  holes: 1,
  isSpeck: false,
  isDrawing: true,
  change: 'heavy' as const,
};
const icons = [
  rate('good', MEASURES),
  rate('=1+1', {...MEASURES, broken: [heavy]}),
  rate('a "b", c', {...MEASURES, overlap: 0.5, fillOverlap: 0.95}),
];
const report = reportOf('Test', icons);

describe('report', () => {
  it('comes back the same from its JSON text', () => {
    expect(readReport(reportJson(report))).toEqual(report);
  });

  it('keeps a name from being a formula in a table', () => {
    const lines = reportCsv(report).split('\r\n');
    expect(lines[0]).toMatch(/^name,structure,changes,reasons,/);
    expect(lines[2]).toMatch(/^'=1\+1,right,breaks,gains a hole when heavy,/);
    expect(lines[3]).toMatch(/^"a ""b"", c",wrong,safe,/);
    expect(new Set(lines.slice(0, 2).map(l => l.split(',').length)).size).toBe(
      1,
    );
  });

  it('says why a file does not open', () => {
    const change = (edit: (file: ReturnType<typeof JSON.parse>) => void) => {
      const file = JSON.parse(reportJson(report));
      edit(file);
      return () => readReport(JSON.stringify(file));
    };
    expect(() => readReport('<svg/>')).toThrow('not a TopoIcon report');
    expect(change(file => (file.version = 2))).toThrow('version');
    expect(change(file => (file.icons[0].structure = 'x'))).toThrow('damaged');
    expect(change(file => (file.icons[0].bytes = '1'))).toThrow('damaged');
    expect(change(file => (file.icons[1].reasons[0].kind = 'x'))).toThrow(
      'damaged',
    );
    expect(change(file => delete file.icons[0].name)).toThrow('damaged');
    expect(change(file => (file.settings = null))).toThrow('damaged');
  });
});

describe('summaryOf', () => {
  it('counts ratings, measures, reasons and causes', () => {
    const summary = summaryOf(report.icons);
    expect(summary.structure).toEqual({
      wrong: 1,
      partly: 0,
      right: 2,
      solid: 0,
    });
    expect(summary.changes).toEqual({breaks: 1, limited: 0, safe: 2});
    expect(summary.causes).toEqual({drawing: 1, topoicon: 1});
    const shareOf = (label: string) =>
      summary.shares.find(share => share.label.startsWith(label));
    expect(shareOf('Redraw')).toMatchObject({passed: 2, total: 3});
    expect(shareOf('Filled')).toMatchObject({passed: 1, total: 1});
    expect(shareOf('Centreline')).toMatchObject({passed: 0, total: 0});
  });

  it('counts a reason once for each icon', () => {
    const twice = rate('icon', {
      ...MEASURES,
      broken: [heavy, {...heavy, change: 'light'}],
    });
    expect(summaryOf(reportOf('Test', [twice]).icons).reasons).toEqual([
      {kind: 'change', count: 1},
    ]);
  });
});

it('finds the icons that another report rates differently', () => {
  const later = reportOf('Later', [
    rate('good', MEASURES),
    rate('=1+1', MEASURES),
    rate('new', MEASURES),
  ]);
  const {shared, changed} = ratingChanges(report.icons, later.icons);
  expect(shared).toBe(2);
  expect(changed.map(({name}) => name)).toEqual(['=1+1']);
});
