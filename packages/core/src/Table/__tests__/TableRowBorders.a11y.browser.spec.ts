// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file TableRowBorders.a11y.browser.spec.ts
 * @input Built TableRowBorders stories in a real browser
 * @output Browser evidence that a border set on a TableRow, by an app or a
 *   theme, and one set on a section are drawn, by the row's cells
 * @position Regression proof for the cells inheriting their row's borders:
 *   under separate borders a browser draws none on a `tr` or a `tbody`
 */

import {expect, test, type Page} from '@astryxdesign/a11y-spec/playwright';
import {
  DEFAULT_STORYBOOK_DIR,
  serveStorybook,
  type StaticServer,
} from '@astryxdesign/a11y-spec/storybook';

let storybook: StaticServer;
test.beforeAll(async () => {
  storybook = await serveStorybook(
    process.env.ASTRYX_STORYBOOK_DIR ?? DEFAULT_STORYBOOK_DIR,
  );
});
test.afterAll(async () => {
  await storybook?.close();
});

async function mount(page: Page, story: string, args = ''): Promise<void> {
  await page.goto(
    `${storybook.origin}/iframe.html?id=core-tablerowborders--${story}&viewMode=story${args}`,
  );
  await expect(page.locator('[data-case]').first()).toBeVisible();
}

/** The green pixels across each edge of a row, at its first and last cell. */
async function greenEdges(page: Page, name: string) {
  const box = await page.locator(`[data-case="${name}"]`).evaluate(row => {
    const r = row.getBoundingClientRect();
    return {left: r.left, right: r.right, top: r.top, bottom: r.bottom};
  });
  const shot = await page.screenshot({scale: 'css'});
  return page.evaluate(
    async ([b64, b]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${b64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context?.drawImage(image, 0, 0);
      const count = (x: number, y: number, dx: number, dy: number) => {
        let green = 0;
        for (let i = 0; i < 4; i++) {
          const [red, value] =
            context?.getImageData(
              Math.round(x) + i * dx,
              Math.round(y) + i * dy,
              1,
              1,
            ).data ?? [];
          green += value - red > 60 ? 1 : 0;
        }
        return green;
      };
      const middle = (b.top + b.bottom) / 2;
      const across = [b.left + 8, b.right - 8];
      return {
        top: across.map(x => count(x, b.top, 0, 1)),
        bottom: across.map(x => count(x, b.bottom - 4, 0, 1)),
        left: count(b.left, middle, 1, 0),
        right: count(b.right - 4, middle, 1, 0),
      };
    },
    [shot.toString('base64'), box] as const,
  );
}

const NONE = {top: [0, 0], bottom: [0, 0], left: 0, right: 0};
const BOTTOM = {...NONE, bottom: [3, 3]};
const ALL = {top: [3, 3], bottom: [3, 3], left: 3, right: 3};

for (const dividers of ['rows', 'columns', 'grid', 'none']) {
  test(`a border on a row is drawn across it, with dividers "${dividers}"`, async ({
    page,
  }) => {
    await mount(page, 'row-borders', `&args=dividers:${dividers}`);
    for (const [name, edges] of [
      ['plain', NONE],
      ['header', BOTTOM],
      ['xstyle', BOTTOM],
      ['shorthand', ALL],
      ['className', BOTTOM],
      ['style', BOTTOM],
      ['top', {...NONE, top: [3, 3]}],
      // A border on the last row wins over the last row having no divider.
      ['last', BOTTOM],
    ] as const) {
      expect(await greenEdges(page, name), name).toEqual(edges);
    }
  });
}

test('a border set while the row is hovered comes and goes with it', async ({
  page,
}) => {
  await mount(page, 'row-borders');
  expect(await greenEdges(page, 'hover')).toEqual(NONE);
  await page.locator('[data-case="hover"]').hover();
  expect(await greenEdges(page, 'hover')).toEqual(BOTTOM);
  await page.locator('[data-case="plain"]').hover();
  expect(await greenEdges(page, 'hover')).toEqual(NONE);
});

test("a row's side borders swap with the writing direction", async ({page}) => {
  await mount(page, 'row-borders');
  await page.addStyleTag({
    content: `[data-case="plain"] { border-inline-start: 3px solid rgb(22, 163, 74); }`,
  });
  expect(await greenEdges(page, 'plain')).toEqual({...NONE, left: 3});
  await page.getByTestId('row-borders').evaluate(box => {
    box.setAttribute('dir', 'rtl');
  });
  expect(await greenEdges(page, 'plain')).toEqual({...NONE, right: 3});
});

test("a table inside a cell takes none of its outer row's border", async ({
  page,
}) => {
  await mount(page, 'row-borders');
  expect((await greenEdges(page, 'nested')).bottom).toEqual([3, 3]);
  for (const name of ['inner', 'inner last']) {
    expect(await greenEdges(page, name), name).toEqual(NONE);
  }
});

test("a theme's border on table-row is drawn, on the last row too", async ({
  page,
}) => {
  await mount(page, 'themed-rows');
  expect(await greenEdges(page, 'first')).toEqual(BOTTOM);
  expect(await greenEdges(page, 'last')).toEqual(BOTTOM);
});

test("a border on the table's body is drawn, by the last row", async ({
  page,
}) => {
  await mount(page, 'section-border');
  expect(await greenEdges(page, 'last')).toEqual(BOTTOM);
  // A row's `border: 0` leaves no divider.
  await expect(page.locator('[data-case="zero"] > td').first()).toHaveCSS(
    'border-bottom-width',
    '0px',
  );
});

test('a border on a row reaches a cell that spans rows', async ({page}) => {
  await mount(page, 'section-border');
  expect((await greenEdges(page, 'span start')).bottom[1]).toBe(3);
  expect((await greenEdges(page, 'span end')).right).toBe(3);
});

for (const [section, first, last] of [
  ['thead', 'header', 'header'],
  ['tbody', 'plain', 'last'],
  ['tfoot', 'footer', 'footer last'],
]) {
  test(`a border on the ${section} is drawn around it`, async ({page}) => {
    await mount(page, 'row-borders');
    // The rows' own borders go: a row's wins over its section's.
    await page.evaluate(() => {
      for (const row of document.querySelectorAll<HTMLElement>('[data-case]')) {
        row.style.border = '';
      }
    });
    await page.addStyleTag({
      content: `[data-testid="row-borders"] ${section} { border: 3px solid rgb(22, 163, 74); }`,
    });
    const top = await greenEdges(page, first);
    expect([top.top, top.left, top.right]).toEqual([[3, 3], 3, 3]);
    const bottom = await greenEdges(page, last);
    expect([bottom.bottom, bottom.left, bottom.right]).toEqual([[3, 3], 3, 3]);
  });
}

test("a cell's own border wins over its row's", async ({page}) => {
  await mount(page, 'row-borders');
  await page.addStyleTag({
    content: `[data-case="style"] > td { border-bottom: 1px solid rgb(220, 38, 38); }`,
  });
  expect(await greenEdges(page, 'style')).toEqual(NONE);
});
