// Copyright (c) Meta Platforms, Inc. and affiliates.
const {open, r} = require('./lib.cjs');
const [, , root, engine, ...cs] = process.argv;
(async () => {
  const {p, close} = await open(root);
  for (const corpus of cs) {
    await p.evaluate(a => lab.mount(a), {engine: 'off', corpus, count: 2000});
    const truth = await p.evaluate(() => lab.truth());
    const m = await p.evaluate(a => lab.mount(a), {
      engine,
      corpus,
      count: 2000,
      virtuaOptions: JSON.parse(process.env.VO || '{}'),
    });
    const sh0 = await p.evaluate(() => lab.scroller().scrollHeight);
    const down = await p.evaluate(() => lab.walk(150, 60));
    const far = await p.evaluate(() => lab.far(0.6));
    const T = truth.at(-1),
      y = 0.6 * (T - 560);
    const want = truth.findIndex(t => t > y) - 1;
    const up = await p.evaluate(() => lab.walk(-150, 60));
    const fast = await p.evaluate(() => lab.walk(-700, 25));
    const near = await p.evaluate(() => lab.far(0.93));
    const cross = await p.evaluate(() => lab.walk(150, 36));
    const end = await p.evaluate(() => lab.far(1));
    const upEnd = await p.evaluate(() => lab.walk(-400, 30));
    console.log(
      r({
        engine,
        corpus,
        mountRows: m.rows,
        most: Math.max(...[down, up, fast, cross, upEnd].map(x => x.most)),
        jump: {
          down: down.jump,
          up: up.jump,
          fast: fast.jump,
          cross: cross.jump,
          upEnd: upEnd.jump,
        },
        lost: Math.max(...[down, up, cross, upEnd].map(x => x.lostRows)),
        slowest: Math.max(
          ...[down, up, fast, cross, upEnd].map(x => x.slowest),
        ),
        blank: Math.max(...[down, up, fast, cross, upEnd].map(x => x.blank)),
        farErr: far.row - want,
        farSettle: Math.max(far.settle, end.settle),
        endLast: end.last,
        endGap: end.gapToEnd,
        endBlank: end.blank,
        totalErrStart: sh0 / T - 1,
        drift: Math.max(down.drift, up.drift, cross.drift),
      }),
    );
  }
  await close();
})();
