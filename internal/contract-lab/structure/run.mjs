// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file Resolves every structure case, then disturbs each one.
 * @input cases.yaml and resolve.mjs
 * @output A printed report
 * @position `node internal/contract-lab/structure/run.mjs`
 */

import fs from 'node:fs';
import {parse} from 'yaml';
import {rebuilt, resolve, shape} from './resolve.mjs';

const cases = parse(
  fs.readFileSync(new URL('cases.yaml', import.meta.url), 'utf8'),
);
const print = (r, indent = '  ') => {
  if (!r.trees.length) return r.reasons.map(x => `${indent}none: ${x}`);
  return [
    `${indent}${r.trees[0].size} elements, ${r.trees.length} equal answer(s)`,
    ...[...new Set(r.trees.map(t => shape(t, r.order)))].map(
      s => `${indent}${s}`,
    ),
    ...r.trees[0].links.map(l => `${indent}by reference, ${l}`),
  ];
};
const subsets = list =>
  list.reduce((all, x) => [...all, ...all.map(s => [...s, x])], [[]]);

const taste = {edits: 0, unchanged: 0, local: 0, rebuilds: 0, impossible: 0};
for (const [name, spec] of Object.entries(cases)) {
  console.log(`\n${name}`);
  const parts = Object.keys(spec.parts);

  if (spec.devices) {
    const [a, b] = Object.entries(spec.devices).map(([device, present]) => {
      const r = resolve(
        {...spec, needs: spec.needs.filter(n => !n.on || n.on === device)},
        {present},
      );
      console.log(`  ${device}:\n${print(r, '    ').join('\n')}`);
      return {r, present};
    });
    const kept = a.present.filter(p => b.present.includes(p));
    console.log(
      `  changing device rebuilds: ${rebuilt(a.r.trees[0], b.r.trees[0], kept).join(', ') || 'nothing'}`,
    );
    continue;
  }
  if (spec.optional) {
    const always = parts.filter(p => !spec.optional.includes(p));
    const states = subsets(spec.optional).map(extra => {
      const present = parts.filter(
        p => always.includes(p) || extra.includes(p),
      );
      return {present, tree: resolve(spec, {present}).trees[0]};
    });
    console.log(
      `  resolved per state: ${new Set(states.map(s => always.map(p => s.tree.elements.filter(e => !e.self && e.box.includes(p)).length).join())).size} structures over ${states.length} states, ${Math.min(...states.map(s => s.tree.size))} to ${Math.max(...states.map(s => s.tree.size))} elements`,
    );
    const lost = {};
    for (const from of states)
      for (const extra of spec.optional.filter(
        x => !from.present.includes(x),
      )) {
        const to = states.find(
          s =>
            s.present.length === from.present.length + 1 &&
            [...from.present, extra].every(p => s.present.includes(p)),
        );
        for (const p of rebuilt(from.tree, to.tree, from.present))
          (lost[`${extra} appears, ${p} is rebuilt`] ??= []).push(1);
      }
    for (const [what, n] of Object.entries(lost))
      console.log(
        `    ${what} (${n.length} of ${2 ** (spec.optional.length - 1)} states)`,
      );
    console.log('  resolved once for every state:');
  }
  for (const shared of spec.needs.some(n => n.owner) ? [true, false] : [true]) {
    const r = resolve(spec, {shared});
    if (!shared) console.log('  components kept apart:');
    console.log(print(r).join('\n'));
    if (!shared || !r.trees.length) continue;
    for (const need of spec.needs.filter(n => n.by === 'visual')) {
      const next = resolve({
        ...spec,
        needs: spec.needs.filter(n => n !== need),
      });
      taste.edits++;
      if (!next.trees.length) {
        taste.impossible++;
        console.log(`  without ${need.id}: ${next.reasons[0]}`);
        continue;
      }
      const n = rebuilt(r.trees[0], next.trees[0], parts).length;
      if (n === 0) taste.unchanged++;
      else if (n === parts.length) taste.rebuilds++;
      else taste.local++;
    }
  }
}
console.log(
  `\nRemoving one visual need, ${taste.edits} times: ${taste.unchanged} rebuild nothing, ${taste.local} rebuild some parts, ${taste.rebuilds} rebuild every part, ${taste.impossible} leave no structure`,
);
