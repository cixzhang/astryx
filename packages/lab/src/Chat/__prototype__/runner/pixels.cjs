// Copyright (c) Meta Platforms, Inc. and affiliates.
/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
/**
 * node pixels.cjs <build> <table|chat> <engine,...>
 * Reads row positions from painted pixels: each row carries a strip in a
 * colour that encodes its number, and the screencast delivers each frame.
 */
const {open, out} = require('./lib.cjs');
const [, , root, surface, engines] = process.argv;
(async () => {
  const t = await open(root);
  const {page, cdp, lab} = t;
  await page.addStyleTag({content: '[data-row]{position:relative} [data-row]::before{content:"";position:absolute;inset:0 auto 0 0;width:12px;background:var(--strip)}'});
  await page.evaluate(() => {
    const paint = node => {
      const row = Number(node.getAttribute('data-row').slice(4)) - 1000000;
      node.style.setProperty('--strip', `rgb(${32 * (row >> 6)},${4 * (row & 63)},200)`);
    };
    new MutationObserver(() => {
      for (const node of document.querySelectorAll('[data-row]')) paint(node);
    }).observe(document.getElementById('root'), {childList: true, subtree: true});
  });
  const decoder = await page.context().newPage();
  await page.bringToFront();
  let frames = [];
  cdp.on('Page.screencastFrame', frame => {
    frames.push(frame.data);
    cdp.send('Page.screencastFrameAck', {sessionId: frame.sessionId}).catch(() => {});
  });
  const decode = data =>
    decoder.evaluate(async base64 => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d', {willReadFrequently: true});
      context.drawImage(image, 0, 0);
      const {data} = context.getImageData(5, 0, 1, 560);
      const tops = {};
      let last = -1;
      for (let y = 0; y < 560; y++) {
        const [r, g, b] = data.subarray(y * 4, y * 4 + 3);
        const row = b > 190 && b < 210 ? Math.round(r / 32) * 64 + Math.round(g / 4) : -1;
        if (row !== last && row >= 0) tops[row] = y;
        last = row;
      }
      return tops;
    }, data);
  for (const engine of engines.split(',')) {
    await lab('mount', {surface, engine, count: 500});
    await lab('jump', 300);
    await page.waitForTimeout(200);
    await page.mouse.move(450, 300);
    await cdp.send('Page.startScreencast', {format: 'png', everyNthFrame: 1});
    await page.waitForTimeout(150);
    const steps = [];
    for (let i = 0; i < 24; i++) {
      const from = frames.length;
      await page.mouse.wheel(0, i < 14 ? -120 : -400);
      await page.waitForTimeout(110);
      steps.push([from, frames.length, i < 14 ? 120 : 400]);
    }
    await cdp.send('Page.stopScreencast');
    const seen = await Promise.all(frames.map(decode));
    frames = [];
    const worst = {120: 0, 400: 0};
    let compared = 0;
    for (const [from, to, step] of steps) {
      for (let i = Math.max(1, from); i < to; i++) {
        // The top row is cut by the edge, so its painted top is not its own.
        for (const row of Object.keys(seen[i])) {
          const now = seen[i][row];
          const before = seen[i - 1][row];
          if (now > 0 && before > 0) {
            compared++;
            worst[step] = Math.max(worst[step], Math.min(Math.abs(now - before), Math.abs(now - before - step)));
          }
        }
      }
    }
    out({surface, engine, painted: worst, frames: seen.length, compared});
  }
  await t.close();
})();
