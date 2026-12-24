// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file save.ts
 * @output Exports `save`: gives a person a file that the browser made
 * @position TopoIcon playground; no server sees the file
 */

export function save(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The download starts after this task.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
