// Copyright (c) Meta Platforms, Inc. and affiliates.

import * as stylex from '@stylexjs/stylex';
import type {Meta, StoryObj} from '@storybook/react-vite';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHeader,
  TableHeaderCell,
  TableRow,
  type TableProps,
} from '@astryxdesign/core/Table';
import {Theme, defineTheme} from '@astryxdesign/core/theme';

const meta: Meta = {
  title: 'Core/TableRowBorders',
  parameters: {layout: 'padded'},
};

export default meta;

const GREEN = 'rgb(22, 163, 74)';

const styles = stylex.create({
  longhand: {
    borderBottomWidth: '3px',
    borderBottomStyle: 'solid',
    borderBottomColor: GREEN,
  },
  allSides: {
    borderWidth: '3px',
    borderStyle: 'solid',
    borderColor: GREEN,
  },
  cell: {
    borderWidth: '3px',
    borderStyle: 'solid',
    borderColor: GREEN,
  },
});

const rowTheme = defineTheme({
  name: 'story-table-row-border',
  components: {
    'table-row': {base: {borderBottom: `3px solid ${GREEN}`}},
  },
});

function Row({
  name,
  ...props
}: {name: string} & Omit<React.ComponentProps<typeof TableRow>, 'children'>) {
  return (
    <TableRow data-case={name} {...props}>
      <TableCell>{name}</TableCell>
      <TableCell>Middle</TableCell>
      <TableCell>End</TableCell>
    </TableRow>
  );
}

/**
 * Each way an app puts a border on a row, in children mode. The row's cells
 * draw it: the top and bottom on every cell, the sides on the first and last.
 * A cell's own border wins over its row's, and a table inside a cell takes
 * none of it. A border set on the row replaces the row divider, also in the
 * last row and with the `dividers` control at "none".
 */
export const RowBorders: StoryObj<Pick<TableProps<never>, 'dividers'>> = {
  args: {dividers: 'rows'},
  argTypes: {
    dividers: {control: 'select', options: ['rows', 'columns', 'grid', 'none']},
  },
  render: ({dividers}) => (
    <div data-testid="row-borders" style={{maxWidth: 640}}>
      <style>{`.row-border-class { border-bottom: 3px solid ${GREEN}; } [data-case="hover"]:hover { border-bottom: 3px solid ${GREEN}; }`}</style>
      <Table dividers={dividers}>
        <TableHeader>
          <TableRow
            isHeaderRow
            data-case="header"
            style={{borderBottom: `3px solid ${GREEN}`}}>
            <TableHeaderCell>Header</TableHeaderCell>
            <TableHeaderCell>Middle</TableHeaderCell>
            <TableHeaderCell>End</TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          <Row name="plain" />
          <Row name="xstyle" xstyle={[styles.longhand]} />
          <Row name="shorthand" xstyle={[styles.allSides]} />
          <Row name="className" className="row-border-class" />
          <Row name="style" style={{borderBottom: `3px solid ${GREEN}`}} />
          <Row name="top" style={{borderTop: `3px solid ${GREEN}`}} />
          <Row name="hover" />
          <TableRow data-case="cell">
            <TableCell xstyle={styles.cell}>cell</TableCell>
            <TableCell>Middle</TableCell>
            <TableCell>End</TableCell>
          </TableRow>
          <TableRow
            data-case="nested"
            style={{borderBottom: `3px solid ${GREEN}`}}>
            <TableCell>nested</TableCell>
            <TableCell colSpan={2}>
              <Table dividers="rows">
                <TableBody>
                  <Row name="inner" />
                  <Row name="inner last" />
                </TableBody>
              </Table>
            </TableCell>
          </TableRow>
          <tr data-case="tr">
            <TableCell>tr</TableCell>
            <TableCell>Middle</TableCell>
            <TableCell>End</TableCell>
          </tr>
          <tr
            data-case="tr border"
            style={{borderBottom: `3px solid ${GREEN}`}}>
            <TableCell>tr border</TableCell>
            <TableCell>Middle</TableCell>
            <TableCell>End</TableCell>
          </tr>
          <Row name="last" style={{borderBottom: `3px solid ${GREEN}`}} />
        </TableBody>
        <TableFooter>
          <Row name="footer" />
          <Row name="footer last" />
        </TableFooter>
      </Table>
    </div>
  ),
};

/** A theme's border on `table-row`, which every row's cells draw. */
export const ThemedRows: StoryObj = {
  render: () => (
    <Theme theme={rowTheme}>
      <div data-testid="themed-rows" style={{maxWidth: 640}}>
        <Table>
          <TableBody>
            <Row name="first" />
            <Row name="last" />
          </TableBody>
        </Table>
      </div>
    </Theme>
  ),
};

/**
 * A border on the `tbody`, which its last row draws; thin and colour-only
 * borders on a row; `border: 0` on a row; and a row span.
 */
export const SectionBorder: StoryObj = {
  render: () => (
    <div data-testid="section-border" style={{maxWidth: 640}}>
      <Table dividers="rows">
        <TableBody
          data-case="tbody"
          style={{borderBottom: `3px solid ${GREEN}`}}>
          <Row name="one pixel" style={{borderBottom: `1px solid ${GREEN}`}} />
          <Row name="colour only" style={{borderBottomColor: GREEN}} />
          <Row name="zero" style={{border: 0}} />
          <TableRow
            data-case="span start"
            style={{borderBottom: `3px solid ${GREEN}`}}>
            <TableCell rowSpan={2}>span start</TableCell>
            <TableCell>Middle</TableCell>
            <TableCell>End</TableCell>
          </TableRow>
          <TableRow data-case="span end" style={{border: `3px solid ${GREEN}`}}>
            <TableCell>Middle</TableCell>
            <TableCell>End</TableCell>
          </TableRow>
          <Row name="last" />
        </TableBody>
      </Table>
    </div>
  ),
};
