// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file Runs contracts: systems, behaviors, and the components they compose.
 * @input The object `loadLab()` returns and a device's facts
 * @output `createWorld()`: mounted components that react to events, time,
 *   prop changes and device changes
 * @position The JavaScript half of a pair; runner/src/lib.rs is the same
 *   runner in Rust. Neither names a component or a behavior.
 */

const isSet = v => v !== undefined && v !== null && v !== false && v !== '';

function evaluate(cond, read) {
  const [[op, arg]] = Object.entries(cond);
  switch (op) {
    case 'always':
      return true;
    case 'set':
      return isSet(read(arg));
    case 'unset':
      return !isSet(read(arg));
    case 'is':
      return String(read(arg[0])) === String(arg[1]);
    case 'min':
      return read(arg[0]) >= arg[1];
    case 'below':
      return read(arg[0]) < arg[1];
    case 'all':
      return arg.every(c => evaluate(c, read));
    case 'any':
      return arg.some(c => evaluate(c, read));
    case 'not':
      return !evaluate(arg, read);
    default:
      throw new Error(`unknown condition ${op}`);
  }
}

function constant(source) {
  const text = source.slice('const:'.length);
  if (text === 'true' || text === 'false') return text === 'true';
  return Number.isNaN(Number(text)) ? text : Number(text);
}

/** A binding is a source, a condition, or a list of `{when, use}` arms. */
function bound(value, read) {
  if (typeof value === 'string')
    return value.startsWith('const:') ? constant(value) : read(value);
  if (!Array.isArray(value)) return evaluate(value, read);
  const arm = value.find(a => !a.when || evaluate(a.when, read));
  return arm && bound(arm.use, read);
}

/** The candidates a device can drive: all of them, or the best one. */
export function resolve(lab, component, facts) {
  const read = s => facts[s.slice('device.'.length)];
  const picks = {};
  for (const [slot, offered] of Object.entries(component.offers)) {
    const {candidates, slots} = lab.pairing;
    const fits = offered
      .filter(c => evaluate(candidates[c].needs, read))
      .sort((a, b) => (candidates[b].fit ?? 0) - (candidates[a].fit ?? 0));
    picks[slot] = slots[slot] === 'union' ? fits : fits.slice(0, 1);
  }
  return picks;
}

export function createWorld(lab, device) {
  let facts = lab.devices[device];
  let now = 0;
  let sequence = 0;
  let timers = [];
  const queue = [];
  const mounted = new Map();
  const members = Object.fromEntries(
    Object.keys(lab.systems).map(s => [s, []]),
  );

  const readFrom = inst => source => {
    const [kind, id, field] = source.split('.');
    if (kind === 'prop') return inst.props[id];
    if (kind === 'let')
      return bound(inst.contract.bindings[id], readFrom(inst));
    if (kind !== 'module') return undefined;
    const m = inst.modules[id];
    return m.active && lab.behaviors[id].provides[field].includes(m.state);
  };
  const port = (inst, name, id) => {
    const value = inst.contract.uses[name].bind[id];
    return value === undefined ? undefined : bound(value, readFrom(inst));
  };
  const occupied = (system, inst) => members[system].some(m => m.inst !== inst);

  function act(inst, name, action) {
    const [verb, arg] = action.split(/:(.*)/);
    if (verb === 'emit') {
      wire(inst, `${name}.${arg}`);
    } else if (verb === 'start' || verb === 'stop') {
      timers = timers.filter(
        t => !(t.inst === inst && t.name === name && t.id === arg),
      );
      if (verb === 'start') {
        const {after, fires} = lab.behaviors[name].timers[arg];
        const ms = port(inst, name, after.split('.')[1]);
        timers.push({
          inst,
          name,
          id: arg,
          at: now + ms,
          order: sequence++,
          fires,
        });
      }
    } else if (verb === 'call') {
      inst.calls.push(constant(`const:${/\((.*)\)/.exec(arg)[1]}`));
    } else if (verb === 'join' || verb === 'leave') {
      const {room = Infinity, evicts} = lab.systems[arg];
      members[arg] = members[arg].filter(m => m.inst !== inst);
      if (verb === 'join') {
        while (members[arg].length >= room) {
          const out = members[arg].shift();
          queue.push([out.inst, out.name, evicts, {}]);
        }
        members[arg].push({inst, name});
      }
    } else {
      inst.effects.push(action);
    }
  }

  function wire(inst, from, payload = {}) {
    for (const to of inst.contract.wires[from] ?? []) {
      const [name, event] = to.split('.');
      queue.push([inst, name, event, payload]);
    }
  }

  function step(inst, name, event, payload) {
    const m = inst.modules[name];
    if (!m.active) return;
    const {states} = lab.behaviors[name].machine;
    const read = source => {
      const [kind, id] = source.split('.');
      if (kind === 'port') return port(inst, name, id);
      if (kind === 'event') return payload[id];
      return occupied(id, inst);
    };
    const arm = states[m.state].on?.[event]?.find(
      a => !a.when || evaluate(a.when, read),
    );
    if (!arm) return;
    const from = states[m.state];
    const moves = arm.to !== undefined && arm.to !== m.state;
    if (moves) m.state = arm.to;
    for (const a of [
      ...(moves ? (from.exit ?? []) : []),
      ...(arm.do ?? []),
      ...(moves ? (states[arm.to].entry ?? []) : []),
    ])
      act(inst, name, a);
  }

  function settle() {
    for (let turns = 0; queue.length; turns++) {
      if (turns > 1000) throw new Error('the wiring never settles');
      step(...queue.shift());
    }
  }

  /** Starts what the device now drives before it ends what it no longer does. */
  function reconcile(inst) {
    const picks = resolve(lab, inst.contract, facts);
    const picked = Object.values(picks).flat();
    inst.presentation = Object.keys(inst.contract.presents).find(c =>
      picked.includes(c),
    );
    const uses = Object.entries(inst.contract.uses);
    const wanted = name =>
      inst.contract.uses[name].for.some(c => picked.includes(c));
    for (const [name] of uses)
      if (wanted(name) && !inst.modules[name].active)
        inst.modules[name] = {
          active: true,
          state: lab.behaviors[name].machine.initial,
        };
    const ended = uses
      .map(([n]) => n)
      .filter(n => inst.modules[n].active && !wanted(n));
    for (const name of ended) queue.push([inst, name, 'detach', {}]);
    settle();
    for (const name of ended) {
      inst.modules[name].active = false;
      timers = timers.filter(t => !(t.inst === inst && t.name === name));
    }
  }

  return {
    mount(id, component, props = {}) {
      const contract = lab.components[component];
      const inst = {
        contract,
        props: {...contract.defaults, ...props},
        calls: [],
        effects: [],
      };
      inst.modules = Object.fromEntries(
        Object.keys(contract.uses).map(n => [n, {active: false}]),
      );
      mounted.set(id, inst);
      reconcile(inst);
      for (const name of Object.keys(contract.uses))
        queue.push([inst, name, 'mount', {}]);
      settle();
    },
    /** `a.trigger.enter` for a part, `page.dismiss-key` for the page. */
    send(target, payload = {}) {
      const [id, part, event] = target.split('.');
      const sender = mounted.get(id);
      const key = sender ? `*.${event}` : part;
      for (const [system, {routes}] of Object.entries(lab.systems)) {
        const route = routes?.[key];
        if (
          !route ||
          (route.unless &&
            evaluate(route.unless, s => payload[s.split('.')[1]]))
        )
          continue;
        let heard = members[system];
        if (route.to === 'top') heard = heard.slice(-1);
        if (route.to === 'others') heard = heard.filter(m => m.inst !== sender);
        for (const {inst, name} of heard)
          queue.push([inst, name, route.as ?? part, payload]);
      }
      if (sender) wire(sender, `${part}.${event}`, payload);
      settle();
    },
    wait(ms) {
      const end = now + ms;
      for (;;) {
        const next = timers
          .filter(t => t.at <= end)
          .sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (!next) break;
        timers = timers.filter(t => t !== next);
        now = next.at;
        queue.push([next.inst, next.name, next.fires, {}]);
        settle();
      }
      now = end;
    },
    set(id, props) {
      const inst = mounted.get(id);
      Object.assign(inst.props, props);
      for (const [name, {bind}] of Object.entries(inst.contract.uses))
        for (const p of Object.keys(bind))
          queue.push([inst, name, `port:${p}`, {}]);
      settle();
    },
    device(name) {
      facts = lab.devices[name];
      for (const inst of mounted.values()) reconcile(inst);
    },
    view(id) {
      const inst = mounted.get(id);
      const shown =
        inst.presentation &&
        bound(inst.contract.presents[inst.presentation], readFrom(inst));
      return {
        open: shown === true,
        presentation: inst.presentation,
        calls: [...inst.calls],
      };
    },
  };
}

/** Plays one trace on anything with a world's methods. Returns differences. */
export async function play(trace, component, world) {
  const out = [];
  const props = trace.props ?? {a: {}};
  for (const [id, p] of Object.entries(props))
    await world.mount(id, component, p);
  for (const [i, s] of trace.steps.entries()) {
    if (typeof s === 'string') await world.send(s);
    else if (s.do) {
      const {do: target, ...payload} = s;
      await world.send(target, payload);
    } else if (s.wait) await world.wait(s.wait);
    else if (s.set)
      for (const [id, p] of Object.entries(s.set)) await world.set(id, p);
    else if (s.device) await world.device(s.device);
    else {
      const wants = {
        open: s.expect,
        presentation: s.presentation,
        calls: s.calls,
      };
      for (const [field, by] of Object.entries(wants))
        for (const [id, want] of Object.entries(by ?? {})) {
          const seen = (await world.view(id))[field];
          const got = field === 'open' ? (seen ? 'open' : 'closed') : seen;
          if (JSON.stringify(got) !== JSON.stringify(want))
            out.push(
              `step ${i + 1}, ${id} ${field}: wanted ${JSON.stringify(want)}, got ${JSON.stringify(got)}`,
            );
        }
    }
  }
  return out;
}
