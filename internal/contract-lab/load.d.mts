// Copyright (c) Meta Platforms, Inc. and affiliates.

import type {Trace} from './runner.mjs';

export interface Lab {
  traces: Record<string, Trace[]>;
}

export function loadLab(): Lab;
