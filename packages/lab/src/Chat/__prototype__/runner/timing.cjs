// Copyright (c) Meta Platforms, Inc. and affiliates.
/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
// node timing.cjs <build> <table|chat> <count> <engines> [repeats]
const {open, out} = require('./lib.cjs');
const [root, surface, count, engines, repeats = 3] = process.argv.slice(2);
const summary = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return [sorted[sorted.length >> 1], sorted[0], sorted.at(-1)];
};
(async () => {
  for (const engine of engines.split(',')) {
    const bench = await open(root);
    const {page, cdp, lab, metrics} = bench;
    const heap = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      await cdp.send('HeapProfiler.collectGarbage');
      return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576;
    };
    const cost = async (steps, run) => {
      const before = await metrics();
      await run();
      await lab('painted');
      const after = await metrics();
      return ((after.TaskDuration - before.TaskDuration) * 1000) / steps;
    };
    try {
      await lab('mount', {surface, engine, count: 50});
      const shown = [], commit = [], wheel = [], up = [], stream = [];
      let rows, opened, where, memory, idle;
      for (let i = 0; i < +repeats; i++) {
        await lab('clear');
        const empty = i === 0 ? await heap() : 0;
        const first = await lab('mount', {surface, engine, count: +count});
        shown.push(first.shown);
        commit.push(first.commit);
        opened = first.rows;
        if (i === 0) memory = (await heap()) - empty;
        if (surface === 'chat') {
          stream.push(
            await cost(20, () =>
              page.evaluate(async () => {
                for (let step = 0; step < 20; step++) {
                  lab.stream(' and a few more words');
                  await lab.painted();
                }
              }),
            ),
          );
        }
        await page.mouse.move(450, 300);
        // A jump also tells wiring that follows the end to stop following.
        if (surface === 'chat') await lab('jump', count / 2);
        else {
          const isNative = await page.evaluate(() => {
            const node = lab.scroller();
            if (node) node.scrollTop = node.scrollHeight / 2;
            return node != null;
          });
          if (!isNative) await page.mouse.wheel(0, count * 30);
        }
        await lab('wait', 400);
        for (const [delta, list] of [[240, wheel], [-240, up]]) {
          list.push(
            await cost(30, async () => {
              for (let step = 0; step < 30; step++) {
                await page.mouse.wheel(0, delta);
                await lab('painted');
              }
            }),
          );
        }
        const {first: at, mounted} = await lab('see');
        where = at;
        rows = mounted;
        idle = await cost(30, async () => {
          for (let step = 0; step < 30; step++) await lab('painted');
        });
      }
      out({surface, count: +count, engine, opened, rows, where, shown: summary(shown), commit: summary(commit), down: summary(wheel), up: summary(up), stream: stream.length ? summary(stream) : undefined, idle, memory, errors: bench.errors.slice(0, 2)});
    } catch (error) {
      out({surface, count: +count, engine, failed: error.message.slice(0, 200)});
    }
    await bench.close();
  }
})();
