// Copyright (c) Meta Platforms, Inc. and affiliates.
const {open, r} = require('./lib.cjs');
const [, , root, engine] = process.argv;
(async () => {
  const {p, close} = await open(root);
  const mount = o =>
    p.evaluate(a => lab.mount(a), {engine, corpus: 'mixed', count: 2000, ...o});
  const mid = async () => {
    await p.evaluate(() => lab.far(0.5));
    await p.evaluate(() => lab.walk(90, 8));
  };
  const out = (n, o) => console.log(engine, n, r(o));
  for (const corpus of ['uniform', 'custom', 'mixed']) {
    await mount({corpus});
    await mid();
    out(
      'text200 ' + corpus,
      await p.evaluate(() =>
        lab.shift(() => {
          document.documentElement.style.fontSize = '200%';
        }),
      ),
    );
    out('  walk at 200% ' + corpus, await p.evaluate(() => lab.walk(-150, 20)));
    await p.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
  }
  await mount({noteWidth: 480});
  await mid();
  out(
    'column narrower',
    await p.evaluate(() => lab.shift(() => lab.update({noteWidth: 180}))),
  );
  out('  walk', await p.evaluate(() => lab.walk(-150, 20)));
  await mount({});
  await mid();
  out('prepend50', await p.evaluate(() => lab.shift(() => lab.prepend(50))));
  out('append50', await p.evaluate(() => lab.shift(() => lab.append(50))));
  await mount({});
  await mid();
  out(
    'focus',
    await p.evaluate(async () => {
      const a = lab.scroller().getBoundingClientRect();
      const b = [...document.querySelectorAll('button')].find(x => {
        const q = x.getBoundingClientRect();
        return q.top > a.top + 100 && q.bottom < a.bottom;
      });
      b.focus();
      const l = b.getAttribute('aria-label') || b.textContent;
      await lab.walk(150, 60);
      const kept = document.activeElement === b && b.isConnected;
      const w = lab.rowCount();
      const back = await lab.walk(-150, 60);
      const q = b.getBoundingClientRect();
      return {
        l,
        kept,
        rowsWhileAway: w,
        backJump: back.jump,
        backInView: q.top > a.top && q.bottom < a.bottom,
        still: document.activeElement === b,
      };
    }),
  );
  await mount({});
  await mid();
  out(
    'late growth above viewport (image load)',
    await p.evaluate(() =>
      lab.shift(() => {
        const top = lab.scroller().getBoundingClientRect().top;
        const els = [
          ...document.querySelectorAll('tbody > tr[aria-rowindex],[data-row]'),
        ].filter(x => x.getBoundingClientRect().bottom < top);
        const x = els.at(-1);
        if (!x) return;
        const c =
          x.children[1].querySelector('[data-proto-clip]') || x.children[1];
        const d = document.createElement('div');
        d.style.height = '120px';
        c.append(d);
      }),
    ),
  );
  if (!['chat', 'virtua'].includes(engine)) {
    await mount({isSticky: true});
    await mid();
    out('sticky', await p.evaluate(() => lab.walk(-150, 20)));
    await mount({isExpandable: true});
    await mid();
    out(
      'expand in view',
      await p.evaluate(() =>
        lab.shift(() => {
          const a = lab.scroller().getBoundingClientRect();
          [...document.querySelectorAll('tbody button[aria-expanded]')]
            .find(x => x.getBoundingClientRect().top > a.top + 200)
            .click();
        }),
      ),
    );
    out(
      '  rows walk past open panel',
      await p.evaluate(() => lab.walk(150, 20)),
    );
    out('  back up', await p.evaluate(() => lab.walk(-150, 40)));
  }
  await close();
})();
