// Copyright (c) Meta Platforms, Inc. and affiliates.
/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
const {chromium} = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
exports.TABLE = ['table-main', 'table-measured', 'infinity', 'measured', 'virtua', 'virtua-800', 'tanstack', 'tanstack-table', 'virtuoso', 'virtuoso-table', 'window', 'native'];
exports.CHAT = ['chat-main', 'chat-model', 'chat-engine', 'virtua', 'virtua-800', 'tanstack', 'virtuoso', 'window', 'native'];
exports.open = async (root, context = {}) => {
  const server = http
    .createServer((request, response) => {
      const file = path.join(root, request.url.split('?')[0]);
      fs.readFile(file, (error, body) => {
        response.writeHead(error ? 404 : 200, {'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream'});
        response.end(body);
      });
    })
    .listen(0);
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM, args: ['--disable-smooth-scrolling', '--js-flags=--expose-gc']});
  const page = await (await browser.newContext({viewport: {width: 1000, height: 700}, ...context})).newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message.slice(0, 200)));
  await page.goto(`http://localhost:${server.address().port}/bench.html`);
  await page.waitForFunction('window.lab');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  return {
    page,
    cdp,
    errors,
    lab: (name, ...args) => page.evaluate(([n, a]) => lab[n](...a), [name, args]),
    metrics: async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value])),
    close: async () => {
      await browser.close();
      server.close();
    },
  };
};
exports.out = value => console.log(JSON.stringify(value, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
