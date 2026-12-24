// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file fileNames.ts
 * @input Icon names, which can come from the files of any person
 * @output Exports `fileNames`: a file name for each, safe on every system
 * @position TopoIcon playground, download; used by exportLibrary.ts
 */

/** Leaves room for a number and the ending. File systems stop at 255 bytes. */
const MOST_BYTES = 200;

/** Windows reserves these, also with an ending. */
const RESERVED =
  /^(?:con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i;

function safeName(name: string): string {
  // \p{C} has control characters, lone surrogates and marks that turn text around.
  let safe = name
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}<>:"/\\|?*]+/gu, '-')
    .replace(/^[\s.]+/, '');
  const encoder = new TextEncoder();
  while (encoder.encode(safe).length > MOST_BYTES) {
    safe = [...safe].slice(0, -1).join('');
  }
  safe = safe.replace(/[\s.]+$/, '');
  if (!safe) {
    return 'icon';
  }
  const [stem] = safe.split('.');
  return RESERVED.test(stem.trim()) ? `icon-${safe}` : safe;
}

/** The names differ in more than case, as Windows and macOS need. */
export function fileNames(names: readonly string[], ending: string): string[] {
  const taken = new Set<string>();
  const keyOf = (name: string): string => name.toUpperCase().toLowerCase();
  return names.map(name => {
    const safe = safeName(name);
    let unique = safe;
    for (let n = 2; taken.has(keyOf(unique)); n++) {
      unique = `${safe}-${n}`;
    }
    taken.add(keyOf(unique));
    return unique + ending;
  });
}
