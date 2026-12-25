// Copyright (c) Meta Platforms, Inc. and affiliates.
import {expect, it, vi} from 'vitest';
import {renderToString} from 'react-dom/server';
import {hydrateRoot} from 'react-dom/client';
import {act} from 'react';
import {useMemo} from 'react';
import {Table} from '../Table';
import {ROWS_CAPABILITY, ROWS_WINDOWING} from '../tableColumnWindowing';
import {PROTOTYPE_WINDOWING} from '../plugins/virtualization/useTableMeasuredWindow';

const data = Array.from({length: 2000}, (_, i) => ({
  id: `r${i}`,
  name: `n${i}`,
}));
function Page() {
  const virtualization = useMemo(
    () =>
      ({
        [ROWS_CAPABILITY]: {rowHeight: 56, initialViewportHeight: 560},
        [ROWS_WINDOWING]: PROTOTYPE_WINDOWING.measured,
      }) as never,
    [],
  );
  return (
    <Table
      aria-label="x"
      data={data}
      columns={[{key: 'name', renderCell: row => <b>{String(row.name)}</b>}]}
      idKey="id"
      virtualization={virtualization}
    />
  );
}
it('sends a bounded first window and hydrates without a mismatch', async () => {
  const html = renderToString(<Page />);
  expect(html.match(/aria-rowindex/g)?.length).toBe(15);
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const onRecoverableError = vi.fn();
  await act(async () => {
    hydrateRoot(host, <Page />, {onRecoverableError});
  });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
});
