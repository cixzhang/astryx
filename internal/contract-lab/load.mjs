// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file Loads the lab's contracts and checks that every reference resolves.
 * @input contracts/*.yaml, devices.json, and the contract blocks under docs/
 * @output `loadLab()`: one plain object both runners read; `problems(lab)`
 * @position A component's props, parts and offers come from its record's block,
 *   so the lab never restates them.
 */

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'yaml';
import {readBlocks} from '../../scripts/check-contracts.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const yaml = file =>
  parse(fs.readFileSync(path.join(DIR, 'contracts', file), 'utf8'), {
    uniqueKeys: true,
  });

export function loadLab() {
  const blocks = readBlocks();
  const pairing = blocks.find(b => b.kind === 'pairing').value;
  const components = {};
  const traces = {};
  for (const file of fs.readdirSync(path.join(DIR, 'contracts')).sort()) {
    const name = /^([A-Z]\w*)\.yaml$/.exec(file)?.[1];
    if (!name) continue;
    const own = yaml(file);
    const record = blocks.find(
      b => b.kind === 'component' && b.name === own.component,
    );
    if (!record)
      throw new Error(`${file}: no contract block for ${own.component}`);
    const defaults = {};
    for (const [prop, def] of Object.entries(record.value.props))
      if (def?.default !== undefined) defaults[prop] = def.default;
    components[own.component] = {
      ...own,
      props: Object.keys(record.value.props),
      parts: Object.keys(record.value.parts),
      defaults,
      offers: record.value.offers,
    };
    traces[own.component] = yaml(`${name}.traces.yaml`);
  }
  return {
    systems: yaml('systems.yaml'),
    behaviors: yaml('behaviors.yaml'),
    components,
    traces,
    pairing: {slots: pairing.slots, candidates: pairing.candidates},
    devices: JSON.parse(
      fs.readFileSync(path.join(DIR, 'devices.json'), 'utf8'),
    ),
  };
}

const CONDITIONS = [
  'set',
  'unset',
  'is',
  'min',
  'below',
  'all',
  'any',
  'not',
  'always',
];

/** Every source a condition, a conditional list or a plain binding reads. */
function reads(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value))
    return value.flatMap(arm => [
      ...(arm.when ? reads(arm.when) : []),
      arm.use,
    ]);
  const [[op, arg], ...rest] = Object.entries(value);
  if (rest.length || !CONDITIONS.includes(op))
    return [`unknown condition ${op}`];
  if (op === 'always') return [];
  if (op === 'all' || op === 'any') return arg.flatMap(reads);
  if (op === 'not') return reads(arg);
  return [Array.isArray(arg) ? arg[0] : arg];
}

/** Each reference that does not resolve, as one line. */
export function problems(lab) {
  const out = [];
  const {systems, behaviors, components, pairing} = lab;
  const emits = {};
  const hears = {};
  for (const [name, b] of Object.entries(behaviors)) {
    const {states, initial} = b.machine;
    emits[name] = new Set();
    hears[name] = new Set();
    const say = text => out.push(`behavior ${name}: ${text}`);
    if (!states[initial]) say(`initial state "${initial}" does not exist`);
    for (const list of Object.values(b.provides ?? {}))
      for (const st of list)
        if (!states[st]) say(`provides reads state "${st}"`);
    for (const t of Object.values(b.timers ?? {})) hears[name].add(t.fires);
    const source = s => {
      const [kind, id, field] = s.split('.');
      const ok =
        kind === 'port'
          ? b.ports.includes(id)
          : kind === 'event'
            ? true
            : kind === 'system'
              ? systems[id] && field === 'occupied'
              : false;
      if (!ok) say(`reads "${s}"`);
    };
    const action = a => {
      const [verb, arg] = a.split(/:(.*)/);
      if (verb === 'emit') emits[name].add(arg);
      if ((verb === 'start' || verb === 'stop') && !b.timers?.[arg])
        say(`uses timer "${arg}"`);
      if ((verb === 'join' || verb === 'leave') && !systems[arg])
        say(`uses system "${arg}"`);
      if (verb === 'call' && !b.ports.includes(arg.split('(')[0]))
        say(`calls "${arg}"`);
    };
    for (const t of Object.values(b.timers ?? {})) source(t.after);
    for (const st of Object.values(states)) {
      [...(st.entry ?? []), ...(st.exit ?? [])].forEach(action);
      for (const [event, arms] of Object.entries(st.on ?? {})) {
        hears[name].add(event);
        for (const arm of arms) {
          if (arm.when) reads(arm.when).forEach(source);
          if (arm.to && !states[arm.to]) say(`goes to state "${arm.to}"`);
          (arm.do ?? []).forEach(action);
        }
      }
    }
  }
  for (const [name, c] of Object.entries(components)) {
    const say = text => out.push(`component ${name}: ${text}`);
    const offered = Object.values(c.offers ?? {}).flat();
    const source = s => {
      const [kind, id, field] = s.split('.');
      const ok =
        s.startsWith('const:') ||
        (kind === 'prop' && c.props.includes(id)) ||
        (kind === 'let' && c.bindings?.[id] !== undefined) ||
        (kind === 'module' && c.uses[id] && behaviors[id].provides?.[field]);
      if (!ok) say(`reads "${s}"`);
    };
    Object.values(c.bindings ?? {})
      .flatMap(reads)
      .forEach(source);
    for (const [m, use] of Object.entries(c.uses)) {
      if (!behaviors[m]) {
        say(`uses behavior "${m}"`);
        continue;
      }
      for (const cand of use.for)
        if (!offered.includes(cand))
          say(`${m} serves "${cand}", which it does not offer`);
      for (const [port, value] of Object.entries(use.bind)) {
        if (!behaviors[m].ports.includes(port))
          say(`${m} has no port "${port}"`);
        reads(value).forEach(source);
      }
    }
    const wired = new Set();
    for (const [from, targets] of Object.entries(c.wires)) {
      const [who, event] = from.split('.');
      if (c.uses[who]) {
        wired.add(from);
        if (!emits[who].has(event))
          say(`wires "${from}", which ${who} never emits`);
      } else if (!c.parts.includes(who)) say(`wires "${from}" from no part`);
      for (const to of targets) {
        const [m, ev] = to.split('.');
        if (!c.uses[m]) say(`wires to "${to}"`);
        else if (!hears[m].has(ev))
          say(`wires to "${to}", which ${m} never hears`);
      }
    }
    for (const m of Object.keys(c.uses))
      for (const ev of emits[m] ?? [])
        if (!wired.has(`${m}.${ev}`)) say(`drops "${m}.${ev}"`);
    for (const [cand, value] of Object.entries(c.presents)) {
      if (!offered.includes(cand))
        say(`presents "${cand}", which it does not offer`);
      reads(value).forEach(source);
    }
    for (const cand of offered)
      if (!pairing.candidates[cand]) say(`offers "${cand}"`);
  }
  return out;
}

/** Offered candidates no behavior serves and no presentation covers. */
export function unserved(component) {
  const served = new Set([
    ...Object.values(component.uses).flatMap(u => u.for),
    ...Object.keys(component.presents),
  ]);
  return Object.values(component.offers)
    .flat()
    .filter(c => !served.has(c));
}
