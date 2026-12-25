// Copyright (c) Meta Platforms, Inc. and affiliates.
const {chromium} = require('playwright');
const http = require('http'),
  fs = require('fs'),
  path = require('path');
exports.open = async (root, opts = {}) => {
  const srv = http
    .createServer((q, r) => {
      const f = path.join(root, q.url.split('?')[0]);
      fs.readFile(f, (e, b) => {
        if (e) {
          r.writeHead(404);
          return r.end();
        }
        r.writeHead(200, {
          'content-type':
            {
              '.html': 'text/html',
              '.js': 'text/javascript',
              '.css': 'text/css',
            }[path.extname(f)] || 'application/octet-stream',
        });
        r.end(b);
      });
    })
    .listen(0);
  const br = await chromium.launch(opts.launch);
  const p = await br.newPage({viewport: {width: 1000, height: 700}});
  p.errors = [];
  p.on('pageerror', e => p.errors.push(e.message.slice(0, 300)));
  p.url0 = `http://localhost:${srv.address().port}`;
  await p.goto(p.url0 + '/bench.html');
  await p.waitForFunction('window.lab');
  return {
    p,
    close: async () => {
      if (p.errors.length) console.log('ERRORS', p.errors.length, p.errors[0]);
      await br.close();
      srv.close();
    },
  };
};
exports.r = o =>
  JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v));
