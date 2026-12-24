// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file formula.ts
 * @input The text of a formula and the names that it may use
 * @output Exports `compile`, which gives a function from values to a number,
 *   `FUNCTION_HELP`, `OPERATOR_NAMES` and `MAX_FORMULA_LENGTH`
 * @position TopoIcon playground; the small language of the freeform morphs
 *
 * A formula never runs as JavaScript. The parser knows numbers, the given
 * names, the functions below, + - * /, comparisons, &&, || and a ? b : c.
 * True is 1 and false is 0.
 */

/** The values of the names, by name. */
export type Scope = Record<string, number>;
export type Formula = (scope: Scope) => number;

type NumberFunction = (...values: number[]) => number;
type Operator = (a: number, b: number) => number;

export const MAX_FORMULA_LENGTH = 300;
const TINY = 1e-9;
const RADIANS = Math.PI / 180;

const clamp = (x: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, x));

/** A number from 0 to 1 that looks random and is the same every time. */
function random(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** A smooth wave from -1 to 1 through random heights at the whole numbers. */
function noise(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return (random(i) * (1 - u) + random(i + 1) * u) * 2 - 1;
}

/** 0 up to `from`, 1 after `to`, and an S-curve between them. */
function smooth(from: number, to: number, x: number): number {
  const t = clamp((x - from) / (to - from || TINY), 0, 1);
  return t * t * (3 - 2 * t);
}

interface KnownFunction {
  name: string;
  /** The names of the values it takes. */
  values: readonly string[];
  meaning: string;
  run: NumberFunction;
}

const FUNCTIONS: readonly KnownFunction[] = [
  {name: 'abs', values: ['x'], meaning: 'x without its sign', run: Math.abs},
  {
    name: 'sqrt',
    values: ['x'],
    meaning: 'square root, 0 below 0',
    run: x => Math.sqrt(Math.max(0, x)),
  },
  {
    name: 'round',
    values: ['x'],
    meaning: 'nearest whole number',
    run: Math.round,
  },
  {
    name: 'floor',
    values: ['x'],
    meaning: 'whole number at or below x',
    run: Math.floor,
  },
  {name: 'sign', values: ['x'], meaning: '-1, 0 or 1', run: Math.sign},
  {
    name: 'sin',
    values: ['angle'],
    meaning: 'sine of an angle in degrees',
    run: x => Math.sin(x * RADIANS),
  },
  {
    name: 'cos',
    values: ['angle'],
    meaning: 'cosine of an angle in degrees',
    run: x => Math.cos(x * RADIANS),
  },
  {name: 'min', values: ['a', 'b'], meaning: 'the smaller one', run: Math.min},
  {name: 'max', values: ['a', 'b'], meaning: 'the larger one', run: Math.max},
  {
    name: 'mod',
    values: ['a', 'b'],
    meaning: 'rest of a / b, never negative when b is positive',
    run: (a, b) => ((a % b) + b) % b,
  },
  {
    name: 'clamp',
    values: ['x', 'low', 'high'],
    meaning: 'x kept between low and high',
    run: clamp,
  },
  {
    name: 'mix',
    values: ['a', 'b', 't'],
    meaning: 'a when t is 0, b when t is 1, and evenly between',
    run: (a, b, t) => a + (b - a) * t,
  },
  {
    name: 'smooth',
    values: ['from', 'to', 'x'],
    meaning: '0 up to from, 1 after to, and an S-curve between',
    run: smooth,
  },
  {
    name: 'noise',
    values: ['x'],
    meaning: 'smooth random wave from -1 to 1, the same every time',
    run: noise,
  },
  {
    name: 'random',
    values: ['x'],
    meaning:
      'a number from 0 to 1 that jumps with every x, the same every time',
    run: random,
  },
];

/** How to call each function and what it gives. */
export const FUNCTION_HELP = FUNCTIONS.map(({name, values, meaning}) => ({
  name,
  call: `${name}(${values.join(', ')})`,
  meaning,
}));

/** Each operator with its precedence. A higher one binds tighter. */
const OPERATORS = new Map<string, readonly [number, Operator]>([
  ['||', [1, (a, b) => (a || b ? 1 : 0)]],
  ['&&', [2, (a, b) => (a && b ? 1 : 0)]],
  ['<', [3, (a, b) => (a < b ? 1 : 0)]],
  ['>', [3, (a, b) => (a > b ? 1 : 0)]],
  ['<=', [3, (a, b) => (a <= b ? 1 : 0)]],
  ['>=', [3, (a, b) => (a >= b ? 1 : 0)]],
  ['+', [4, (a, b) => a + b]],
  ['-', [4, (a, b) => a - b]],
  ['*', [5, (a, b) => a * b]],
  ['/', [5, (a, b) => a / (b || TINY)]],
]);

export const OPERATOR_NAMES: readonly string[] = [...OPERATORS.keys()];

const TOKEN = /\d*\.?\d+|[A-Za-z]\w*|<=|>=|&&|\|\||\S/g;

/** Reads a formula. Throws an Error with a message for the person who typed it. */
export function compile(source: string, names: readonly string[]): Formula {
  if (source.length > MAX_FORMULA_LENGTH) {
    throw new Error(`Use at most ${MAX_FORMULA_LENGTH} characters`);
  }
  const tokens = source.match(TOKEN) ?? [];
  let at = 0;

  const expect = (token: string): void => {
    if (tokens[at] !== token) {
      throw new Error(
        at < tokens.length
          ? `Expected “${token}” before “${tokens[at]}”`
          : `Expected “${token}” at the end`,
      );
    }
    at++;
  };

  function call({name, values: {length: count}, run}: KnownFunction): Formula {
    expect('(');
    const values = [choice()];
    while (tokens[at] === ',') {
      at++;
      values.push(choice());
    }
    expect(')');
    if (values.length !== count) {
      throw new Error(`${name} takes ${count} value${count > 1 ? 's' : ''}`);
    }
    return scope => run(...values.map(value => value(scope)));
  }

  function atom(): Formula {
    const token = tokens[at++];
    if (token === undefined) {
      throw new Error('The formula ends too early');
    }
    if (token === '-') {
      const value = atom();
      return scope => -value(scope);
    }
    if (token === '(') {
      const value = choice();
      expect(')');
      return value;
    }
    if (/\d/.test(token[0]) || /^\.\d/.test(token)) {
      const value = Number(token);
      return () => value;
    }
    const known = FUNCTIONS.find(({name}) => name === token);
    if (known) {
      return call(known);
    }
    if (names.includes(token)) {
      return scope => scope[token];
    }
    throw new Error(
      /^[A-Za-z]/.test(token)
        ? `Unknown name “${token}”`
        : `Unexpected “${token}”`,
    );
  }

  function operation(lowest: number): Formula {
    let value = atom();
    for (;;) {
      const operator = OPERATORS.get(tokens[at]);
      if (!operator || operator[0] < lowest) {
        return value;
      }
      at++;
      const [level, apply] = operator;
      const left = value;
      const right = operation(level + 1);
      value = scope => apply(left(scope), right(scope));
    }
  }

  function choice(): Formula {
    const test = operation(1);
    if (tokens[at] !== '?') {
      return test;
    }
    at++;
    const yes = choice();
    expect(':');
    const no = choice();
    return scope => (test(scope) ? yes(scope) : no(scope));
  }

  const formula = choice();
  if (at < tokens.length) {
    throw new Error(`Unexpected “${tokens[at]}”`);
  }
  return formula;
}
