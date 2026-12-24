// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file morphFiles.ts
 * @input The text of a morph file, or a morph to write to one
 * @output Exports `readMorphFile`, `writeMorphFile`, `addMorphs`, `addUpload`, `fileNameOf`,
 *   `LIMITS` and `FORMAT_VERSION`
 * @position TopoIcon playground; the JSON format of freeform morphs
 *
 * A file holds one morph, or a list under `morphs`. Every field is checked. A
 * wrong morph is left out with a message, and the others are kept.
 */

import {MAX_FORMULA_LENGTH} from './formula';
import {formulaError, NO_CHANGE, type Formulas} from './freeform';
import type {Morph} from './morphs';

export const FORMAT_VERSION = 1;

export const LIMITS = {
  /** Bytes of one file. */
  fileSize: 100_000,
  /** Morphs that the page holds, over all files. */
  morphs: 50,
  name: 40,
  about: 200,
  formula: MAX_FORMULA_LENGTH,
} as const;

export interface NamedMorph extends Morph {
  name: string;
}

export interface ReadResult {
  morphs: NamedMorph[];
  /** One message for each problem. Each starts with the name of the file. */
  errors: string[];
}

type Fields = Readonly<Record<string, unknown>>;

const FORMULA_KEYS: ReadonlyArray<keyof Formulas> = [
  'width',
  'inner',
  'moveX',
  'moveY',
];
const MORPH_KEYS = ['name', 'about', 'amount', 'formulas'];

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Control characters and marks that change the direction of the text around them. */
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Bidi_Control}]/u;

const quoted = (text: string): string =>
  `“${text.length > LIMITS.name ? `${text.slice(0, LIMITS.name)}…` : text}”`;

function unknownFields(fields: Fields, known: readonly string[]): string[] {
  return Object.keys(fields)
    .filter(key => !known.includes(key))
    .map(key => `${quoted(key)} is not a field of this format`);
}

function textError(
  fields: Fields,
  key: string,
  longest: number,
  isRequired: boolean,
): string[] {
  const value = fields[key];
  if (typeof value !== 'string') {
    return [`${key} must be text`];
  }
  if (value.length > longest) {
    return [`${key} is longer than ${longest} characters`];
  }
  if (isRequired && value.trim() === '') {
    return [`${key} is empty`];
  }
  return HIDDEN_CHARACTERS.test(value)
    ? [`${key} has a line break or a hidden character`]
    : [];
}

function formulaErrors(formulas: unknown): string[] {
  if (!isFields(formulas)) {
    return ['formulas must be an object'];
  }
  return [
    ...unknownFields(formulas, FORMULA_KEYS).map(text => `formulas: ${text}`),
    ...FORMULA_KEYS.flatMap(key => {
      const value = formulas[key];
      const error =
        typeof value === 'string' ? formulaError(value) : 'must be text';
      return error === null ? [] : [`formulas.${key}: ${error}`];
    }),
  ];
}

function morphErrors(fields: Fields): string[] {
  const {amount, formulas} = fields;
  const isAmount = typeof amount === 'number' && amount >= 0 && amount <= 1;
  return [
    ...unknownFields(fields, MORPH_KEYS),
    ...textError(fields, 'name', LIMITS.name, true),
    ...textError(fields, 'about', LIMITS.about, false),
    ...(isAmount ? [] : ['amount must be a number from 0 to 1']),
    ...formulaErrors(formulas),
  ];
}

/** Turns fields without errors into a morph. */
function morphOf(fields: Fields): NamedMorph {
  const formulas = isFields(fields.formulas) ? fields.formulas : {};
  const text = (key: keyof Formulas): string =>
    String(formulas[key] ?? NO_CHANGE[key]);
  return {
    name: String(fields.name).trim(),
    about: String(fields.about).trim(),
    amount: Number(fields.amount),
    formulas: {
      width: text('width'),
      inner: text('inner'),
      moveX: text('moveX'),
      moveY: text('moveY'),
    },
  };
}

/** Reads a morph file. It never throws. */
export function readMorphFile(fileName: string, text: string): ReadResult {
  const fail = (message: string): ReadResult => ({
    morphs: [],
    errors: [`${fileName}: ${message}`],
  });
  if (text.length > LIMITS.fileSize) {
    return fail(`the file is larger than ${LIMITS.fileSize / 1000} KB`);
  }
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    return fail('this is not valid JSON');
  }
  if (!isFields(content)) {
    return fail('the file must hold one JSON object');
  }
  const {version, ...rest} = content;
  if (version !== FORMAT_VERSION) {
    return fail(`version must be ${FORMAT_VERSION}`);
  }
  let list: readonly unknown[] = [rest];
  if ('morphs' in rest) {
    const [extra] = unknownFields(rest, ['morphs']);
    if (extra) {
      return fail(extra);
    }
    if (!Array.isArray(rest.morphs) || rest.morphs.length === 0) {
      return fail('morphs must be a list with at least one morph');
    }
    list = rest.morphs;
  }
  if (list.length > LIMITS.morphs) {
    return fail(`the file has more than ${LIMITS.morphs} morphs`);
  }
  const result: ReadResult = {morphs: [], errors: []};
  list.forEach((item, i) => {
    const fields = isFields(item) ? item : null;
    const errors = fields ? morphErrors(fields) : ['this must be an object'];
    const name =
      typeof fields?.name === 'string' ? ` ${quoted(fields.name)}` : '';
    const place = list.length > 1 ? `, morph ${i + 1}${name}` : '';
    result.errors.push(...errors.map(error => `${fileName}${place}: ${error}`));
    if (fields && errors.length === 0) {
      result.morphs.push(morphOf(fields));
    }
  });
  return result;
}

/** A name with a number after it, shortened so that a file can hold it. */
function numbered(name: string, number: number): string {
  const suffix = ` ${number}`;
  // Whole characters go, so that no half of a surrogate pair is left.
  const characters = Array.from(name);
  while (characters.join('').length + suffix.length > LIMITS.name) {
    characters.pop();
  }
  return characters.join('').trimEnd() + suffix;
}

/** Adds morphs to a list. A name that is taken gets a number. */
export function addMorphs(
  current: readonly NamedMorph[],
  added: readonly NamedMorph[],
  reserved: readonly string[],
): {morphs: NamedMorph[]; notes: string[]} {
  const morphs = [...current];
  const notes: string[] = [];
  const taken = new Set(
    [...reserved, ...current.map(({name}) => name)].map(n => n.toLowerCase()),
  );
  const room = Math.max(0, LIMITS.morphs - current.length);
  for (const morph of added.slice(0, room)) {
    let {name} = morph;
    for (let i = 2; taken.has(name.toLowerCase()); i++) {
      name = numbered(morph.name, i);
    }
    if (name !== morph.name) {
      notes.push(
        `“${morph.name}” is now “${name}”, because the name is taken.`,
      );
    }
    taken.add(name.toLowerCase());
    morphs.push({...morph, name});
  }
  if (added.length > room) {
    notes.push(
      `${added.length - room} not added: the page holds at most ${LIMITS.morphs} morphs.`,
    );
  }
  return {morphs, notes};
}

/** The uploaded morphs, and what there is to say about the latest upload. */
export interface Uploads {
  morphs: readonly NamedMorph[];
  errors: readonly string[];
  notes: readonly string[];
}

/** Adds the files of one upload to the uploads so far. */
export function addUpload(
  current: Uploads,
  files: readonly ReadResult[],
  reserved: readonly string[],
): Uploads {
  return {
    ...addMorphs(
      current.morphs,
      files.flatMap(({morphs}) => morphs),
      reserved,
    ),
    errors: files.flatMap(({errors}) => errors),
  };
}

/** The text of a file with one morph. */
export function writeMorphFile({
  name,
  about,
  amount,
  formulas: {width, inner, moveX, moveY},
}: NamedMorph): string {
  const content = {
    version: FORMAT_VERSION,
    name,
    about,
    amount,
    formulas: {width, inner, moveX, moveY},
  };
  return `${JSON.stringify(content, null, 2)}\n`;
}

export function fileNameOf(name: string): string {
  const words = name.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return `${words.join('-') || 'morph'}.json`;
}
