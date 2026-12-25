// Copyright (c) Meta Platforms, Inc. and affiliates.
/** Prototype build: the Table release fixture's compiler over these pages, with the compared libraries read from LIBS. */
import path from 'node:path';
import {defineConfig, mergeConfig} from 'vite';
import release from '../../../../core/src/Table/__tests__/TableVirtualization.release.vite.mjs';
const here = path.resolve('packages/lab/src/Chat/__prototype__');
const page = process.env.PROTO_PAGE ?? 'bench';
const lib = name => ({
  find: name,
  replacement: path.join(process.env.LIBS, 'node_modules', name),
});
export default defineConfig(() => {
  const config = mergeConfig(release, {
    define: {'process.env.NODE_ENV': JSON.stringify('production')},
    resolve: {
      alias: [
        lib('virtua'),
        lib('@tanstack/react-virtual'),
        lib('react-virtuoso'),
        lib('react-window'),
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
