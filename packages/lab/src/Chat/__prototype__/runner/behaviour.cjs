// Copyright (c) Meta Platforms, Inc. and affiliates.
/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
/** node behaviour.cjs <build> <table|chat> <engine,...> [count] */
const {open, out} = require('./lib.cjs');
const [, , root, surface, engines, count = '2000'] = process.argv;
(async () => {
  const t = await open(root);
  const {lab, page} = t;
  const mount = extra => lab('mount', {surface, engine, count: +count, ...extra});
  const wheel = async (delta, steps) => {
    await page.mouse.move(450, 300);
    const worst = {jump: 0, settled: 0, blank: 0, lost: 0};
    for (let i = 0; i < steps; i++) {
      await lab('record');
      await page.mouse.wheel(0, delta);
      await page.evaluate(async () => {
        for (let f = 0; f < 3; f++) await lab.painted();
      });
      const step = await lab('stop', delta);
      worst.jump = Math.max(worst.jump, step.jump);
      worst.settled = Math.max(worst.settled, step.settled ?? 0);
      worst.blank = Math.max(worst.blank, step.blank);
      worst.lost += step.isLost ? 1 : 0;
    }
    return worst;
  };
  const during = async (action, ms = 500, step = 0) => {
    await lab('record');
    await action();
    await page.waitForTimeout(ms);
    return lab('stop', step);
  };
  const stream = async chunks => {
    for (let i = 0; i < chunks; i++) {
      await lab('stream', ' streamed words');
      await page.waitForTimeout(25);
    }
  };
  let engine;
  for (engine of engines.split(',')) {
    const o = {surface, engine, count: +count};
    const run = async (name, scenario) => {
      try {
        o[name] = await scenario();
      } catch (error) {
        o[name] = {error: error.message.slice(0, 160)};
      }
    };
    await run('mount', () => mount());
    const middle = Math.floor(count * 0.6);
    if (surface === 'table') {
      await run('down', () => wheel(120, 20));
      await run('jump', () => lab('jump', middle));
      await run('up', () => wheel(-120, 30));
      await run('upLarge', () => wheel(-450, 12));
      await run('jumpEnd', async () => {
        await lab('jump', count - 1);
        await page.mouse.wheel(0, 50000);
        await page.waitForTimeout(400);
        return lab('see');
      });
      await run('upFromEnd', () => wheel(-120, 15));
      await run('focus', async () => {
        await mount();
        const had = await lab('focusVisible');
        await wheel(450, 6);
        return {had, kept: await lab('focusKept')};
      });
    } else {
      await run('open', () => lab('see'));
      await run('streamPinned', () => during(() => stream(30)));
      await run('resizeWidthPinned', () => during(() => lab('resize', {width: 520}), 400));
      await run('afterWidth', () => lab('see'));
      await run('resizeHeightPinned', () => during(() => lab('resize', {height: 320}), 400));
      await run('afterHeight', () => lab('see'));
      await run('imagesPinned', async () => {
        await mount();
        const step = await during(() => lab('loadImages'));
        return {...step, see: await lab('see')};
      });
      await mount();
      await run('nudge', async () => {
        await stream(5);
        await page.mouse.move(450, 300);
        await page.mouse.wheel(0, -120);
        await page.waitForTimeout(80);
        return during(() => stream(20));
      });
      await run('up', () => wheel(-120, 30));
      await run('upLarge', () => wheel(-450, 12));
      await run('streamReading', () => during(() => stream(20)));
      await run('appendReading', () => during(() => lab('append', 3)));
      await run('prependReading', () => during(() => lab('prepend', 50)));
      await run('imagesReading', () => during(() => lab('loadImages')));
      await run('resizeWidthReading', () => during(() => lab('resize', {width: 520})));
      await mount();
      await run('jump', () => lab('jump', middle));
      await run('prependAtTop', async () => {
        await lab('jump', 0);
        await page.mouse.wheel(0, -2000);
        await page.waitForTimeout(400);
        return during(() => lab('prepend', 50));
      });
      await run('focus', async () => {
        await mount();
        await page.mouse.wheel(0, -200);
        await page.waitForTimeout(200);
        const had = await lab('focusVisible');
        await wheel(-450, 6);
        return {had, kept: await lab('focusKept')};
      });
    }
    await run('rtl', async () => {
      await mount({dir: 'rtl'});
      return wheel(surface === 'chat' ? -120 : 120, 10);
    });
    if (!/table|infinity/.test(engine)) {
      await run('page', async () => {
        await mount({isPage: true});
        await page.evaluate(() => scrollTo(0, 40000));
        await page.waitForTimeout(300);
        const back = await wheel(-300, 10);
        return {...back, see: await lab('see')};
      });
    }
    o.errors = t.errors.splice(0);
    out(o);
  }
  await t.close();
})();
