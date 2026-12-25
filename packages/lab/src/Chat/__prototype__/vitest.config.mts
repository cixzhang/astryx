// Copyright (c) Meta Platforms, Inc. and affiliates.
/** Runs ChatVirtualizer's own tests, unchanged, against the prototype file CHAT_VARIANT names. */
import path from 'node:path';
import {mergeConfig} from 'vitest/config';
import root from '../../../../../vitest.config.mts';

const variant = path.resolve(
  `packages/lab/src/Chat/${process.env.CHAT_VARIANT}.tsx`,
);
export default mergeConfig(root, {
  root: path.resolve('.'),
  plugins: [
    {
      name: 'chat-variant',
      enforce: 'pre',
      resolveId: (id: string, from?: string) =>
        id === './ChatVirtualizer' && from?.includes('.test.')
          ? variant
          : undefined,
    },
  ],
});
