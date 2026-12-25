// Copyright (c) Meta Platforms, Inc. and affiliates.

export interface Tree {
  size: number;
}
export interface Spec {
  core?: string;
  parts: Record<string, unknown>;
  needs: Record<string, unknown>[];
}
export function resolve(
  spec: Spec,
  options?: {present?: string[]; shared?: boolean},
): {trees: Tree[]; reasons: string[]; order: string[]};
export function shape(tree: Tree, order: string[]): string;
