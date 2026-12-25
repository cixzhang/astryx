// Copyright (c) Meta Platforms, Inc. and affiliates.
/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
// node race.cjs <build> <engines>: a list update that lands with a reader's first scroll after a jump
const {open, out} = require('./lib.cjs');
const [root, engines] = process.argv.slice(2);
(async () => {
  for (const engine of engines.split(',')) {
    const {page, lab, close} = await open(root);
    const moved = {script: [], wheel: []};
    for (const mode of ['script', 'wheel']) {
      for (let i = 0; i < 6; i++) {
        await lab('mount', {surface: 'chat', engine, count: 2000});
        await lab('jump', 1000);
        await lab('wait', 400);
        await page.mouse.move(450, 300);
        await page.evaluate(isScript => {
          lab.record();
          if (isScript) {
            lab.scroller().scrollTop -= 450;
            lab.stream(' more');
          } else {
            let step = 0;
            const timer = setInterval(() => (step++ < 60 ? lab.stream(' x') : clearInterval(timer)), 3);
          }
        }, mode === 'script');
        if (mode === 'wheel') await page.mouse.wheel(0, -450);
        await lab('wait', 350);
        moved[mode].push((await lab('stop')).settled);
      }
    }
    out({engine, moved});
    await close();
  }
})();
