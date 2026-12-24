// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file morphFiles.test.ts
 * @input Morph files, right and wrong, and the instructions for agents
 * @output Fails when a file is read wrongly, or when the instructions show
 *   something that the page does not accept or leave something out
 * @position TopoIcon playground; runs in the repository's node Vitest project
 */

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {agentInstructions, PATTERNS} from './agentInstructions';
import {FUNCTION_HELP, OPERATOR_NAMES} from './formula';
import {formulaError, VARIABLES} from './freeform';
import {
  addUpload,
  fileNameOf,
  LIMITS,
  NO_UPLOADS,
  readMorphFile,
  writeMorphFile,
  type Uploads,
} from './morphFiles';
import {AS_IS, HAND_DRAWN, type Morph} from './morphs';

const wave = {name: 'Wave', about: 'Waves.', amount: 0.5, formulas: AS_IS};
const add = (current: Uploads, morphs: Morph[]) =>
  addUpload(current, [{morphs, errors: []}], HAND_DRAWN, ['None']);
const file = (content: unknown) =>
  readMorphFile('a.json', JSON.stringify(content));

describe('morph files', () => {
  it('reads back what it writes', () => {
    for (const saved of [wave, HAND_DRAWN]) {
      expect(readMorphFile('a.json', writeMorphFile(saved))).toEqual({
        morphs: [saved],
        errors: [],
      });
    }
  });

  it('reads a list and keeps the right morphs next to wrong ones', () => {
    const wrong = {...wave, name: 'Bad', formulas: {...AS_IS, width: '1 +'}};
    expect(file({version: 1, morphs: [wave, wrong, 5]})).toEqual({
      morphs: [wave],
      errors: [
        'a.json, morph 2 “Bad”: formulas.width: The formula ends too early',
        'a.json, morph 3: this must be an object',
      ],
    });
  });

  it.each<[string, unknown, string]>([
    ['a list', [], 'the file must hold one JSON object'],
    ['null', null, 'the file must hold one JSON object'],
    ['no version', wave, 'version must be 1'],
    ['another version', {...wave, version: 2}, 'version must be 1'],
    ['no morphs', {version: 1, morphs: []}, 'at least one morph'],
    ['morphs as text', {version: 1, morphs: 'x'}, 'must be a list'],
    [
      'a field next to morphs',
      {version: 1, morphs: [wave], x: 1},
      '“x” is not',
    ],
    ['an unknown field', {version: 1, ...wave, x: 1}, '“x” is not a field'],
    ['a number as name', {version: 1, ...wave, name: 5}, 'name must be text'],
    ['an empty name', {version: 1, ...wave, name: ' '}, 'name is empty'],
    [
      'a long name',
      {version: 1, ...wave, name: 'x'.repeat(41)},
      'longer than 40',
    ],
    ['a line break', {version: 1, ...wave, name: 'a\nb'}, 'line break'],
    ['a direction mark', {version: 1, ...wave, name: 'a\u202Eb'}, 'hidden'],
    ['a long about', {version: 1, ...wave, about: 'x'.repeat(201)}, 'about is'],
    ['no about', {version: 1, ...wave, about: undefined}, 'about must be text'],
    ['amount as text', {version: 1, ...wave, amount: '1'}, 'amount must be'],
    ['a large amount', {version: 1, ...wave, amount: 2}, 'from 0 to 1'],
    ['no formulas', {version: 1, ...wave, formulas: null}, 'must be an object'],
    [
      'an unknown formula',
      {version: 1, ...wave, formulas: {...AS_IS, z: '1'}},
      'formulas: “z” is not a field',
    ],
    [
      'a number as formula',
      {version: 1, ...wave, formulas: {...AS_IS, inner: 0}},
      'formulas.inner: must be text',
    ],
    [
      'a long formula',
      {version: 1, ...wave, formulas: {...AS_IS, inner: '1+'.repeat(200)}},
      'formulas.inner: Use at most 300 characters',
    ],
    [
      'JavaScript',
      {version: 1, ...wave, formulas: {...AS_IS, moveX: 'alert(1)'}},
      'formulas.moveX: Unknown name “alert”',
    ],
    [
      'too many',
      {version: 1, morphs: Array.from({length: 51}, () => wave)},
      'more than 50',
    ],
  ])('refuses %s', (_, content, message) => {
    const {morphs, errors} = file(content);
    expect(morphs).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^a\.json/);
    expect(errors[0]).toContain(message);
  });

  it('refuses text that is not JSON, and large files', () => {
    expect(readMorphFile('a.json', '{').errors).toEqual([
      'a.json: this is not valid JSON',
    ]);
    const large = ' '.repeat(LIMITS.fileSize + 1);
    expect(readMorphFile('a.json', large).errors[0]).toContain('larger than');
  });

  it('shows the first morph of an upload', () => {
    const next = add(NO_UPLOADS, [wave, {...wave, name: 'Other'}]);
    expect(next.first).toEqual(wave);
    expect(next.notes).toEqual([]);
    expect(add(next, []).first).toBeNull();
  });

  it('numbers a name of the page, and one that comes twice', () => {
    const none = {...wave, name: 'none'};
    const {morphs, notes} = add(NO_UPLOADS, [wave, wave, none]);
    expect(morphs.map(m => m.name)).toEqual(['Wave', 'Wave 2', 'none 2']);
    expect(notes).toHaveLength(2);
  });

  it('puts a changed file in the place of the earlier one', () => {
    const before = add(NO_UPLOADS, [wave, {...wave, name: 'Other'}]);
    expect(add(before, [wave])).toEqual({...before, first: wave});
    const changed = {...wave, amount: 1};
    const after = add(before, [changed]);
    expect(after.morphs).toEqual([changed, before.morphs[1]]);
    expect(after.notes[0]).toContain('replaced');
  });

  it('takes Hand drawn back unchanged, and a changed one under one name', () => {
    const [saved] = readMorphFile('a.json', writeMorphFile(HAND_DRAWN)).morphs;
    expect(add(NO_UPLOADS, [saved])).toEqual({
      ...NO_UPLOADS,
      first: HAND_DRAWN,
    });
    const once = add(NO_UPLOADS, [{...saved, amount: 1}]);
    const twice = add(once, [{...saved, amount: 0.8}]);
    expect(twice.morphs).toEqual([
      {...saved, name: 'Hand drawn 2', amount: 0.8},
    ]);
  });

  it('stops at the limit, but still replaces', () => {
    const many = Array.from({length: LIMITS.morphs + 3}, (_, i) => ({
      ...wave,
      name: `m${i}`,
    }));
    const full = add(NO_UPLOADS, many);
    expect(full.morphs).toHaveLength(LIMITS.morphs);
    expect(full.notes[0]).toContain('3 not added');
    expect(add(full, [{...many[0], amount: 1}]).morphs[0].amount).toBe(1);
  });

  it('keeps a numbered name short enough to load again', () => {
    const plain = 'x'.repeat(LIMITS.name);
    const emoji = '😀'.repeat(LIMITS.name / 2);
    for (const name of [plain, emoji]) {
      const copies = Array.from({length: 12}, () => ({...wave, name}));
      const {morphs} = add(NO_UPLOADS, copies);
      expect(new Set(morphs.map(m => m.name)).size).toBe(12);
      for (const morph of morphs) {
        expect(morph.name.isWellFormed()).toBe(true);
        expect(readMorphFile('a.json', writeMorphFile(morph))).toEqual({
          morphs: [morph],
          errors: [],
        });
      }
    }
  });

  it('makes safe file names', () => {
    expect(fileNameOf('Hand drawn')).toBe('hand-drawn.json');
    expect(fileNameOf('../é/')).toBe('morph.json');
  });
});

describe('instructions for agents', () => {
  const text = agentInstructions('https://example.com/page/');

  it('show a file that the page accepts', () => {
    const [, block] = text.split('## File format\n\n');
    const json = block.slice(0, block.indexOf('\n}\n') + 2);
    expect(readMorphFile('example.json', json)).toEqual({
      morphs: [HAND_DRAWN],
      errors: [],
    });
  });

  it('show patterns that the parser accepts', () => {
    for (const [pattern] of PATTERNS) {
      expect(formulaError(pattern), pattern).toBeNull();
    }
  });

  it('name every variable, function and operator', () => {
    for (const [name, meaning] of Object.entries(VARIABLES)) {
      expect(text).toContain(`- ${name}: ${meaning}`);
    }
    for (const {call, meaning} of FUNCTION_HELP) {
      expect(text).toContain(`- ${call}: ${meaning}`);
    }
    for (const operator of OPERATOR_NAMES) {
      expect(text).toContain(operator);
    }
  });

  it('point to files that exist', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const links = [...text.matchAll(/https:\/\/github\.com\S+\/(\w+\.ts)/g)];
    expect(links.length).toBeGreaterThan(2);
    for (const [link, name] of links) {
      expect(fs.existsSync(path.join(here, name)), link).toBe(true);
      expect(here.replaceAll('\\', '/')).toContain(
        decodeURIComponent(link)
          .split('/blob/main/')[1]
          .replace(`/${name}`, ''),
      );
    }
  });
});
