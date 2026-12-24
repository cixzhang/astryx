// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file Checks the contracts, plays every trace, and writes the lab for Rust.
 * @input load.mjs and runner.mjs
 * @output __generated__/lab.json; one line per problem; exit 1 on any
 * @position `node internal/contract-lab/build.mjs`
 */

import fs from 'node:fs';
import {loadLab, problems, unserved} from './load.mjs';
import {createWorld, play} from './runner.mjs';

const lab = loadLab();
const failures = problems(lab);
for (const [name, traces] of Object.entries(lab.traces)) {
  let passed = 0;
  for (const trace of traces) {
    const diffs = await play(trace, name, createWorld(lab, trace.device));
    if (diffs.length)
      failures.push(...diffs.map(d => `${name}, ${trace.name}: ${d}`));
    else passed++;
  }
  console.log(`${name}: ${passed} of ${traces.length} traces pass`);
  for (const {name: trace, gap} of traces)
    if (gap) console.log(`  Core gap: ${trace} (${gap})`);
  console.log(
    `  offered, with no behavior: ${unserved(lab.components[name]).join(', ') || 'none'}`,
  );
}
for (const f of failures) console.error(f);
const out = new URL('__generated__/', import.meta.url);
fs.mkdirSync(out, {recursive: true});
fs.writeFileSync(new URL('lab.json', out), JSON.stringify(lab));
process.exit(failures.length ? 1 : 0);
