// Copyright (c) Meta Platforms, Inc. and affiliates.

import type {Lab} from './load.mjs';

export type Props = Record<string, unknown>;
type Step = string | Record<string, unknown>;

export interface Trace {
  name: string;
  device: string;
  core?: string;
  gap?: string;
  props?: Record<string, Props>;
  steps: Step[];
}

export interface World {
  mount(id: string, component: string, props?: Props): void;
  send(target: string, payload?: Record<string, unknown>): void;
  wait(ms: number): unknown;
  set(id: string, props: Props): void;
  device?(name: string): void;
  view(id: string): {open: boolean; presentation?: string; calls: unknown[]};
}

export function createWorld(lab: Lab, device: string): World;
export function play(
  trace: Trace,
  component: string,
  world: World,
): Promise<string[]>;
