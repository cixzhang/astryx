// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file The ShadCN registry's route lock: which install routes must keep working.
 * @input Generated route contracts and the recorded lock.
 * @output Broken and unrecorded routes, and the lock a release records.
 * @position Read by generate-data.mjs (spec:AST-026 IR5).
 *
 * The lock holds routes a stable release can serve. An item that needs a
 * canary-only package, such as Lab, is unstable by design and never locked.
 * A new stable route passes and is recorded by the next release; a locked
 * route may only move when the item that replaces it keeps it as an alias.
 */

const routesOf = ({path, aliases}) => [path, ...aliases];

/**
 * Compares generated contracts with the lock. `allowSubset` is for the
 * production catalog, which leaves out items whose packages have no release
 * yet: an absent item passes there, one that lost only some routes does not.
 */
export function compareRouteLock(
  contracts,
  locked,
  {allowSubset = false} = {},
) {
  // Every served route, a canary-only item's included, so a stable route
  // taken over by an item in Lab is not mistaken for a kept one.
  const servedBy = new Map(
    contracts.flatMap(contract =>
      routesOf(contract).map(route => [route, contract]),
    ),
  );
  const broken = [];
  for (const item of locked) {
    const routes = routesOf(item);
    const owners = routes.map(route => servedBy.get(route));
    if (allowSubset && owners.every(owner => owner == null)) continue;
    // Old routes must reach one item: a route now answered by a different
    // item installs something else.
    const owner = servedBy.get(item.path) ?? owners.find(Boolean);
    for (const [index, route] of routes.entries()) {
      if (
        owners[index] == null ||
        owners[index] !== owner ||
        owners[index].canaryOnly
      ) {
        broken.push(route);
      }
    }
  }
  const lockedRoutes = new Set(locked.flatMap(routesOf));
  const unrecorded = contracts
    .filter(contract => !contract.canaryOnly)
    .flatMap(routesOf)
    .filter(route => !lockedRoutes.has(route));
  return {broken, unrecorded};
}

/** The lock's file text for the stable contracts. */
export function serializeRouteLock(contracts) {
  const items = contracts
    .filter(contract => !contract.canaryOnly)
    .map(({name, path, aliases}) => ({name, path, aliases}));
  return `${JSON.stringify({version: 1, items}, null, 2)}\n`;
}
