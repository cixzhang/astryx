// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file Works out a component's structure from its parts and their needs.
 * @input A case: ordered `parts`, and `needs` that each want one element
 *   around some of them
 * @output `resolve()`: every smallest tree, or the reason there is none
 * @position Nothing here is authored structure. An element exists only because
 *   a need asked for it and no other element could answer.
 */

/** When needs clash, the later in this list gives way. */
const RANK = ['device', 'semantic', 'behavior', 'visual'];
/** ::before and ::after. */
const PAINT_LAYERS = 2;

const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const within = (a, b) => a.every(x => b.includes(x));
const crosses = (a, b) =>
  a.some(x => b.includes(x)) && !within(a, b) && !within(b, a);

function clash(a, b, shared) {
  if (a.tag && b.tag) return true;
  if (!shared && a.owner !== b.owner) return true;
  return Object.keys(a.css ?? {}).some(
    k => b.css?.[k] !== undefined && b.css[k] !== a.css[k],
  );
}

function fits(group, shared) {
  const layers = group.reduce((n, d) => n + (d.layers ?? 0), 0);
  return (
    layers <= PAINT_LAYERS &&
    group.every((a, i) => group.slice(i + 1).every(b => !clash(a, b, shared)))
  );
}

/** Every way to share the fewest elements among needs for one box. */
function smallest(needs, shared) {
  let best = [];
  const visit = (i, groups) => {
    if (best.length && groups.length > best[0].length) return;
    if (i === needs.length) {
      if (best.length && groups.length < best[0].length) best = [];
      best.push(groups.map(g => [...g]));
      return;
    }
    for (let k = 0; k <= groups.length; k++) {
      const next = groups.map(g => [...g]);
      if (k === groups.length) next.push([needs[i]]);
      else next[k].push(needs[i]);
      if (fits(next[k], shared)) visit(i + 1, next);
    }
  };
  visit(0, []);
  return best;
}

function* orders(list) {
  if (list.length < 2) yield list;
  for (let i = 0; i < list.length; i++)
    for (const rest of orders(list.filter((_, k) => k !== i)))
      if (list.length > 1) yield [list[i], ...rest];
}

function* product(lists) {
  if (!lists.length) yield [];
  else
    for (const first of lists[0])
      for (const rest of product(lists.slice(1))) yield [first, ...rest];
}

/** One tree: elements from outermost to innermost, each `{box, needs}`. */
function broken(elements, parts) {
  for (const [i, el] of elements.entries()) {
    const above = elements.slice(0, i).filter(e => within(el.box, e.box));
    for (const need of el.needs) {
      if (need.unclipped && above.some(e => e.needs.some(n => n.clips)))
        return `${need.id} is clipped`;
      if (
        need.inside &&
        !above.some(e => e.needs.some(n => n.id === need.inside))
      )
        return `${need.id} is not inside ${need.inside}`;
      if (need.directIn) {
        const boxed = above.filter(e => !e.needs.every(n => n.boxless));
        if (!boxed.at(-1)?.needs.some(n => n.id === need.directIn))
          return `${need.id} is not directly in ${need.directIn}`;
      }
    }
  }
  for (const [name, part] of Object.entries(parts)) {
    if (!part.directIn) continue;
    const above = elements.filter(
      e => e.box.includes(name) && !e.needs.every(n => n.boxless),
    );
    if (!above.at(-1)?.needs.some(n => n.id === part.directIn))
      return `${name} is not directly in ${part.directIn}`;
  }
  return null;
}

/**
 * `present` drops absent parts. `shared: false` keeps each owner's elements
 * apart, as separate components must.
 */
export function resolve(spec, {present, shared = true} = {}) {
  const parts = Object.fromEntries(
    Object.entries(spec.parts).filter(([p]) => !present || present.includes(p)),
  );
  const order = Object.keys(parts);
  const wanted = spec.needs
    .map(n => ({
      ...n,
      boxes: (n.anyOf ?? [n.box])
        .map(b => order.filter(p => b.includes(p)))
        .filter(b => b.length && !(n.group && b.length < 2)),
    }))
    .filter(n => n.boxes.length);

  let best = [];
  const reasons = new Set();
  const attempt = needs => {
    // Clashing boxes: the lower ranked need answers another way, or it fails.
    const links = [];
    let live = needs;
    for (;;) {
      let loser;
      const gaps = live.find(
        n =>
          order.indexOf(n.box.at(-1)) - order.indexOf(n.box[0]) >= n.box.length,
      );
      const pair = live
        .flatMap((a, i) => live.slice(i + 1).map(b => [a, b]))
        .find(([a, b]) => crosses(a.box, b.box));
      if (gaps) loser = gaps;
      else if (pair)
        loser = pair.sort(
          (a, b) =>
            Number(Boolean(b.instead)) - Number(Boolean(a.instead)) ||
            RANK.indexOf(b.by) - RANK.indexOf(a.by),
        )[0];
      else break;
      if (!loser.instead) {
        reasons.add(
          gaps
            ? `${gaps.id} wants parts that are not next to each other`
            : `${pair[0].id} and ${pair[1].id} overlap, and neither contains the other`,
        );
        return;
      }
      links.push(`${loser.id}: ${loser.instead}`);
      live = live.filter(n => n !== loser);
    }
    const boxes = [];
    for (const n of live)
      if (!boxes.some(b => same(b, n.box))) boxes.push(n.box);
    boxes.sort((a, b) => b.length - a.length);
    const choices = boxes.map(box => {
      const at = live.filter(n => same(n.box, box));
      const part = box.length === 1 ? parts[box[0]] : undefined;
      // A part that is itself an element answers what it can carry.
      const carried = part?.element && part.carries;
      const options = [];
      for (const groups of smallest(at, shared)) {
        for (const chain of orders(groups)) {
          const els = chain.map(g => ({box, needs: g}));
          const last = chain.at(-1);
          if (carried && last.every(n => !n.tag && !n.layers))
            els.at(-1).self = true;
          options.push(els);
        }
      }
      const cost = els => els.filter(e => !e.self).length;
      const low = Math.min(...options.map(cost));
      return options.filter(o => cost(o) === low);
    });
    for (const tree of product(choices)) {
      const elements = tree.flat();
      const why = broken(elements, parts);
      if (why) {
        reasons.add(why);
        continue;
      }
      const size = elements.filter(e => !e.self).length;
      if (!best.length || size < best[0].size) best = [];
      if (!best.length || size === best[0].size)
        best.push({size, elements, links});
    }
  };
  for (const boxes of product(wanted.map(n => n.boxes)))
    attempt(wanted.map((n, i) => ({...n, box: boxes[i]})));
  return {trees: best, reasons: best.length ? [] : [...reasons], order};
}

/** A tree as text: `[[icon] [label]]`, parts named and elements bracketed. */
export function shape({elements}, order) {
  const real = elements.filter(e => !e.self);
  const draw = (list, box) => {
    const out = [];
    for (let i = 0; i < box.length;) {
      const el = list.find(e => e.box[0] === box[i] && within(e.box, box));
      if (!el) {
        out.push(box[i++]);
        continue;
      }
      out.push(
        `[${draw(
          list.filter(e => e !== el),
          el.box,
        )}]`,
      );
      i += el.box.length;
    }
    return out.join(' ');
  };
  return draw(real, order);
}

/**
 * Parts with a different number of elements around them. A renderer rebuilds
 * these, and what they hold (focus, typed text, scroll) is lost.
 */
export function rebuilt(a, b, parts) {
  const depth = (tree, part) =>
    tree.elements.filter(e => !e.self && e.box.includes(part)).length;
  return parts.filter(p => depth(a, p) !== depth(b, p));
}
