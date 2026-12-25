// Copyright (c) Meta Platforms, Inc. and affiliates.
const {open, r} = require('./lib.cjs');
const [, , root, count, corpora, reps, ...engines] = process.argv;
const med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
(async () => {
  const {p, close} = await open(root);
  const c = await p.context().newCDPSession(p);
  await c.send('Performance.enable');
  const met = async () =>
    Object.fromEntries(
      (await c.send('Performance.getMetrics')).metrics.map(m => [
        m.name,
        m.value,
      ]),
    );
  for (const corpus of corpora.split(','))
    for (const engine of engines) {
      const a = {engine, corpus, count: +count};
      await p.evaluate(a => lab.mount(a), a);
      const commit = [],
        painted = [];
      let rows;
      for (let i = 0; i < +reps; i++) {
        const m = await p.evaluate(a => lab.mount(a), a);
        commit.push(m.commit);
        painted.push(m.painted);
        rows = m.rows;
      }
      const o = {
        engine,
        corpus,
        count: +count,
        commit: med(commit),
        painted: med(painted),
        rows,
      };
      for (const rate of [1, 4]) {
        await c.send('Emulation.setCPUThrottlingRate', {rate});
        const t = [];
        const l = [];
        for (let k = 0; k < 3; k++) {
          const m0 = await met();
          await p.evaluate(d => lab.run(d, 60), k % 2 ? -120 : 120);
          const m1 = await met();
          t.push(((m1.TaskDuration - m0.TaskDuration) * 1000) / 60);
          l.push(
            ((m1.LayoutDuration +
              m1.RecalcStyleDuration -
              m0.LayoutDuration -
              m0.RecalcStyleDuration) *
              1000) /
              60,
          );
        }
        o['step' + rate + 'x'] = med(t);
        o['layout' + rate + 'x'] = med(l);
      }
      await c.send('Emulation.setCPUThrottlingRate', {rate: 1});
      console.log(r(o));
    }
  await close();
})();
