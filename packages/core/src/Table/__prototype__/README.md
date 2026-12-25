# Table row windowing prototype

Not for merge. It compares ways to window Table rows on one data set.

- `../../virtualization/rowOffsets.ts` and `useMeasuredListWindow.ts`: rows at measured heights.
- `../plugins/virtualization/useTableMeasuredWindow.ts`: Table's adapter, and the switch between modes.
- `engines.tsx`: the fixture. `bench.html` is the measurement page. `demo.html` is the page to scroll.

Install `virtua` outside the repository, then build from the repository root:

```
VIRTUA=<path to virtua> PROTO_OUT=<output folder> PROTO_PAGE=demo npx vite build --config packages/core/src/Table/__prototype__/vite.mjs
```
