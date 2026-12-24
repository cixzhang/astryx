// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file Plays the lab's Tooltip traces on the shipped Core Tooltip.
 * @input contracts/Tooltip.traces.yaml, through the lab.s loader
 * @output One test per trace; `core` skips one and `gap` expects it to fail
 * @position Holds the contract to what ships. A trace that fails here is a
 *   wrong contract or a Core bug, never a reason to loosen the trace.
 */

import {act, cleanup, fireEvent, render} from '@testing-library/react';
import {Tooltip} from './Tooltip';
import {__resetInteractionModalityForTest} from '../utils/interactionModality';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {loadLab} from '../../../../internal/contract-lab/load.mjs';
import {
  createWorld,
  play,
  type Props,
  type World,
} from '../../../../internal/contract-lab/runner.mjs';

const lab = loadLab();
const shown = new Set<Element>();
const proto = HTMLElement.prototype;
const {matches} = proto;
const original = {show: proto.showPopover, hide: proto.hidePopover};
let focusVisible = false;

beforeEach(() => {
  vi.useFakeTimers();
  __resetInteractionModalityForTest();
  shown.clear();
  proto.showPopover = function () {
    shown.add(this);
  };
  proto.hidePopover = function () {
    shown.delete(this);
  };
  proto.matches = function (this: HTMLElement, selector: string) {
    if (selector === ':popover-open') {
      return shown.has(this);
    }
    if (selector === ':focus-visible') {
      return focusVisible;
    }
    return matches.call(this, selector);
  } as typeof matches;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  proto.matches = matches;
  proto.showPopover = original.show;
  proto.hidePopover = original.hide;
});

type Payload = {visible?: boolean; composing?: boolean; acts?: boolean};

/** The same methods a contract world has, over rendered tooltips. */
function coreWorld(acts: boolean): World {
  const mounted = new Map<string, {props: Props; calls: boolean[]}>();
  const Trigger = acts ? 'button' : 'span';
  const view = render(<p />);
  const draw = () =>
    view.rerender(
      <>
        {[...mounted].map(([id, {props, calls}]) => (
          <Tooltip
            key={id}
            {...props}
            content={`${id} hint`}
            onOpenChange={open => calls.push(open)}>
            <Trigger data-testid={id}>{id}</Trigger>
          </Tooltip>
        ))}
        <p data-testid="elsewhere">Elsewhere</p>
      </>,
    );
  const surface = (id: string) =>
    [...document.querySelectorAll('[popover]')].find(
      el => el.textContent === `${id} hint`,
    );
  const finger = {pointerType: 'touch'};
  const mouse = {pointerType: 'mouse'};
  const tap = (el: Element) => {
    fireEvent.pointerEnter(el, finger);
    fireEvent.pointerDown(el, finger);
    fireEvent.pointerUp(el, finger);
    fireEvent.mouseEnter(el);
    fireEvent.click(el);
  };
  const gestures: Record<string, (el: Element, p: Payload) => void> = {
    enter: el => fireEvent.mouseEnter(el),
    move: el => fireEvent.pointerMove(el, mouse),
    leave: el => fireEvent.mouseLeave(el),
    press: el => {
      fireEvent.pointerDown(el, mouse);
      fireEvent.pointerUp(el, mouse);
      fireEvent.click(el);
    },
    tap,
    'focus-in': (el, p) => {
      focusVisible = p.visible === true;
      if (focusVisible) {
        fireEvent.keyDown(document, {key: 'Tab'});
      }
      fireEvent.focusIn(el);
    },
    'focus-out': el => fireEvent.focusOut(el),
  };
  return {
    mount(id: string, _component: string, props: Props) {
      mounted.set(id, {props, calls: []});
      draw();
    },
    send(target: string, payload: Payload = {}) {
      const [id, part, event] = target.split('.');
      if (target === 'page.dismiss-key') {
        fireEvent.keyDown(document, {
          key: 'Escape',
          isComposing: payload.composing,
        });
      } else if (target === 'page.outside-press') {
        tap(view.getByTestId('elsewhere'));
      } else {
        const el = part === 'surface' ? surface(id) : view.getByTestId(id);
        if (!el) {
          throw new Error(`${id} has no ${part}`);
        }
        gestures[event](el, payload);
      }
    },
    wait: async (ms: number) =>
      act(async () => vi.advanceTimersByTimeAsync(ms)),
    set(id: string, props: Props) {
      const m = mounted.get(id)!;
      m.props = {...m.props, ...props};
      draw();
    },
    view(id: string) {
      const el = surface(id);
      return {
        open: el !== undefined && shown.has(el),
        calls: mounted.get(id)!.calls,
      };
    },
  };
}

describe('Tooltip contract', () => {
  for (const trace of lab.traces.Tooltip) {
    const acts = JSON.stringify(trace.steps).includes('"acts":true');
    it('contract: ' + trace.name, async () => {
      expect(
        await play(trace, 'Tooltip', createWorld(lab, trace.device)),
      ).toEqual([]);
    });
    const run = trace.core ? it.skip : trace.gap ? it.fails : it;
    run('Core: ' + trace.name, async () => {
      expect(await play(trace, 'Tooltip', coreWorld(acts))).toEqual([]);
    });
  }

  // Two tooltips skip Escape: that is the gap the traces record.
  for (const [device, ids, props] of [
    ['desktop', ['a'], {}],
    ['desktop', ['a'], {delay: 0, hideDelay: 50}],
    ['desktop', ['a', 'b'], {}],
    ['phone', ['a', 'b'], {}],
  ] as [string, string[], Props][]) {
    it(`Core and the contract agree on random use: ${device}, ${ids.length}, ${JSON.stringify(props)}`, async () => {
      for (let seed = 1; seed <= 60; seed++) {
        cleanup();
        vi.clearAllTimers();
        shown.clear();
        __resetInteractionModalityForTest();
        const core = coreWorld(false);
        const contract = createWorld(lab, device);
        for (const world of [core, contract]) {
          for (const id of ids) {
            world.mount(id, 'Tooltip', props);
          }
        }
        const done: unknown[] = [];
        for (const step of randomSteps(seed, device, ids)) {
          done.push(step);
          for (const world of [core, contract]) {
            if (typeof step === 'number') {
              await world.wait(step);
            } else {
              world.send(step, {visible: true});
            }
          }
          const seen = (world: World) =>
            ids.map(id => [world.view(id).open, [...world.view(id).calls]]);
          expect({done, seen: seen(core)}).toEqual({
            done,
            seen: seen(contract),
          });
        }
      }
    });
  }
});

/** Events in an order one pointer, one focus or one finger could cause. */
function randomSteps(seed: number, device: string, ids: string[]) {
  let state = seed * 7919;
  const pick = <T,>(from: T[]): T => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return from[Math.floor((state / 2 ** 32) * from.length)];
  };
  const steps: (string | number)[] = [];
  let over: string | undefined;
  let focused: string | undefined;
  for (let n = 0; n < 12; n++) {
    const next: (string | number)[] = [pick([20, 99, 100, 150, 200, 250])];
    if (ids.length === 1) {
      next.push('page.dismiss-key');
    }
    if (device === 'phone') {
      next.push('page.outside-press', ...ids.map(id => `${id}.trigger.tap`));
    } else {
      if (over) {
        next.push(`${over}.trigger.leave`, `${over}.trigger.press`);
      } else {
        next.push(...ids.map(id => `${id}.trigger.enter`));
      }
      if (focused) {
        next.push(`${focused}.trigger.focus-out`);
      } else {
        next.push(...ids.map(id => `${id}.trigger.focus-in`));
      }
    }
    const step = pick(next);
    steps.push(step);
    if (typeof step === 'number') {
      continue;
    }
    const [id, , event] = step.split('.');
    if (event === 'enter') {
      over = id;
      steps.push(`${id}.trigger.move`);
    } else if (event === 'leave') {
      over = undefined;
    } else if (event === 'focus-in') {
      focused = id;
    } else if (event === 'focus-out') {
      focused = undefined;
    }
  }
  return [...steps, 500];
}
