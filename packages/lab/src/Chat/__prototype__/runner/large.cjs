// Copyright (c) Meta Platforms, Inc. and affiliates.
/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
// node large.cjs <build> <table|chat> <engines>: opening, jumps and wheel moves at 100,000 rows
const {open, out} = require('./lib.cjs');
const [root, surface, engines] = process.argv.slice(2);
const COUNT = 100000;
(async () => {
  for (const engine of engines.split(',')) {
    const {page, lab, close} = await open(root);
    try {
      await lab('mount', {surface, engine, count: COUNT});
      const {first, last, lastGap, mounted} = await lab('see');
      const height = await page.evaluate(() => lab.scroller()?.scrollHeight ?? null);
      const jumps = [];
      for (const index of [50000, 99900, 20]) jumps.push(await lab('jump', index));
      await lab('jump', 50000);
      await lab('wait', 300);
      await page.mouse.move(450, 300);
      const wheel = [];
      for (const delta of [240, -120, -450]) {
        let worst = 0;
        for (let step = 0; step < 15; step++) {
          await lab('record');
          await page.mouse.wheel(0, delta);
          for (let i = 0; i < 4; i++) await lab('painted');
          const {jump, isLost} = await lab('stop', delta);
          worst = Math.max(worst, isLost ? Infinity : jump);
        }
        wheel.push(worst === Infinity ? 'lost' : worst);
      }
      out({surface, engine, first, last, lastGap, mounted, height, jumps: jumps.map(j => [j.soon, j.late]), wheel});
    } catch (error) {
      out({surface, engine, failed: error.message.slice(0, 200)});
    }
    await close();
  }
})();
