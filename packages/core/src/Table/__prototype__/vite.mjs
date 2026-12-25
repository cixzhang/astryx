// Copyright (c) Meta Platforms, Inc. and affiliates.
/** Prototype build: the release fixture's compiler over the comparison pages. */
import path from 'node:path';
import {defineConfig, mergeConfig} from 'vite';
import release from '../__tests__/TableVirtualization.release.vite.mjs';
const here = path.resolve('packages/core/src/Table/__prototype__');
const page = process.env.PROTO_PAGE ?? 'bench';
export default defineConfig(() => {
  const config = mergeConfig(release, {
    root: here,
    define: {'process.env.NODE_ENV': JSON.stringify('production')},
    resolve: {
      alias: [
        {find: 'virtua', replacement: process.env.VIRTUA},
        {
          find: /^@astryxdesign\/core\/(.*)$/,
          replacement: path.resolve('packages/core/src') + '/$1',
        },
      ],
      dedupe: ['react', 'react-dom'],
    },
    base: './',
    build: {
      outDir: process.env.PROTO_OUT,
      emptyOutDir: true,
      chunkSizeWarningLimit: 5000,
    },
  });
  config.root = here;
  config.build.rollupOptions.input = path.join(here, `${page}.html`);
  return config;
});
