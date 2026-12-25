// Copyright (c) Meta Platforms, Inc. and affiliates.
const {open, r} = require('./lib.cjs');
const [, , root, engine, corpus] = process.argv;
(async () => {
  const {p, close} = await open(root);
  const m = await p.evaluate(a => lab.mount(a), {
    engine,
    corpus,
    count: 100000,
  });
  const h = await p.evaluate(() => [
    lab.scroller().scrollHeight,
    lab.scroller().clientHeight,
  ]);
  const w = await p.evaluate(() => lab.walk(150, 30));
  const mid = await p.evaluate(() => lab.far(0.5));
  const up = await p.evaluate(() => lab.walk(-150, 30));
  const end = await p.evaluate(() => lab.far(1));
  const h2 = await p.evaluate(() => lab.scroller().scrollHeight);
  const ue = await p.evaluate(() => lab.walk(-150, 30));
  console.log(
    r({
      engine,
      corpus,
      commit: m.commit,
      painted: m.painted,
      rows: m.rows,
      h,
      h2,
      jumps: [w.jump, up.jump, ue.jump],
      mid: mid.row,
      endLast: end.last,
      endGap: end.gapToEnd,
      blank: Math.max(w.blank, up.blank, end.blank, ue.blank),
    }),
  );
  await close();
})();
