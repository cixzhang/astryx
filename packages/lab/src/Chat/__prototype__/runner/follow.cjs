// Copyright (c) Meta Platforms, Inc. and affiliates.
/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
/** node follow.cjs <build> <engine,...>: ten streams while following, and ten small scrolls away. */
const {open, out} = require('./lib.cjs');
const [, , root, engines] = process.argv;
(async () => {
  const t = await open(root);
  const {page, lab} = t;
  await page.mouse.move(450, 300);
  for (const engine of engines.split(',')) {
    const gaps = [];
    let kept = 0;
    let stuck = 0;
    for (let n = 0; n < 10; n++) {
      await lab('mount', {surface: 'chat', engine, count: 500});
      const stream = chunks =>
        page.evaluate(async c => {
          for (let i = 0; i < c; i++) {
            lab.stream(' streamed words');
            await lab.wait(20);
          }
        }, chunks);
      await lab('record');
      await stream(24);
      const step = await lab('stop');
      gaps.push(step.end);
      stuck += Math.abs((await lab('see')).lastGap) < 2 ? 1 : 0;
      const run = stream(16);
      await page.waitForTimeout(60);
      await page.mouse.wheel(0, -120);
      await run;
      await page.waitForTimeout(100);
      kept += (await lab('see')).lastGap > 60 ? 1 : 0;
    }
    out({engine, worstGap: gaps.sort((a, b) => a - b), stuck, scrollUpKept: kept});
  }
  await t.close();
})();
