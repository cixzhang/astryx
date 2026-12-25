// Copyright (c) Meta Platforms, Inc. and affiliates.
/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
/** node touch.cjs <build> <table|chat> <engine,...>: a flick and a slow drag into unseen rows. */
const {open, out} = require('./lib.cjs');
const [, , root, surface, engines, warm] = process.argv;
(async () => {
  const t = await open(root, {hasTouch: true, isMobile: true});
  const {page, cdp, lab} = t;
  /** A finger moves down by `distance` at `speed` px/s, then lifts. */
  const gesture = async (distance, speed) => {
    const steps = Math.round((distance / speed) * 60);
    const start = Date.now() / 1000;
    const sent = [];
    const touch = (type, y, step) =>
      sent.push(cdp.send('Input.dispatchTouchEvent', {type, touchPoints: y == null ? [] : [{x: 450, y}], timestamp: start + step / 60}));
    touch('touchStart', 120, 0);
    for (let i = 1; i <= steps; i++) {
      await new Promise(done => setTimeout(done, start * 1000 + (i * 1000) / 60 - Date.now()));
      touch('touchMove', 120 + (distance * i) / steps, i);
    }
    touch('touchEnd', undefined, steps + 0.2);
    await Promise.all(sent);
  };
  for (const engine of engines.split(',')) {
    const flick = [];
    const drag = [];
    for (let n = 0; n < 4; n++) {
      await lab('mount', {surface, engine, count: 2000});
      await lab('jump', 1200);
      await page.waitForTimeout(200);
      // Warm: the rows the flick crosses are measured already.
      if (warm === 'warm') {
        await gesture(360, 1200);
        await page.waitForTimeout(700);
        await gesture(360, 1200);
        await page.waitForTimeout(700);
        await lab('jump', 1200);
        await page.waitForTimeout(300);
      }
      await lab('record');
      await gesture(360, 2600);
      await page.waitForTimeout(1500);
      const a = await lab('stop');
      flick.push([a.travel, a.back]);
      if (warm === 'warm') continue;
      await lab('record');
      await gesture(380, 400);
      await page.waitForTimeout(300);
      const b = await lab('stop');
      drag.push([b.travel, b.back]);
    }
    out({surface, engine, warm, pointer: await page.evaluate(() => matchMedia('(pointer: coarse)').matches), flick, drag});
  }
  await t.close();
})();
