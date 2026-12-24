// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file DownloadAll.tsx
 * @input A library, the settings of the page and the licence of the icons
 * @output Exports `DownloadAll`: saves every icon as an SVG file, in one .zip
 * @position TopoIcon playground, download; above the icon grid. The browser
 *   makes the file, so no server sees it.
 */

import {useEffect, useRef, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/HStack';
import {Text} from '@astryxdesign/core/Text';
import type {IconLibrary, Settings} from '../engine';
import type {ShownLibraryId} from '../libraryInfo';
import {save} from '../upload/save';
import {exportLibrary} from './exportLibrary';

const MOST_NAMES = 5;

function missingText(names: readonly string[]): string {
  const shown = names.slice(0, MOST_NAMES).join(', ');
  const more = names.length - MOST_NAMES;
  return `Not in the file, because these settings leave nothing to draw: ${shown}${more > 0 ? ` and ${more} more` : ''}.`;
}

export function DownloadAll({
  library,
  libraryId,
  settings,
  license,
}: {
  library: IconLibrary;
  libraryId: ShownLibraryId;
  settings: Settings;
  license: string;
}) {
  const [done, setDone] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);

  const start = async () => {
    const current = new AbortController();
    run.current = current;
    setDone(0);
    setMessage('');
    try {
      const file = await exportLibrary(
        library,
        settings,
        // Uploaded icons keep a licence that this page does not know.
        libraryId === 'uploaded' ? null : license,
        current.signal,
        setDone,
      );
      if (file) {
        save(`topoicon-${libraryId}-svg.zip`, file.bytes, 'application/zip');
        setMessage(file.missing.length ? missingText(file.missing) : '');
      }
    } catch {
      setMessage('The file could not be made.');
    }
    setDone(null);
  };

  return (
    <HStack gap={2} align="center" wrap="wrap">
      {done === null ? (
        <Button label="Download all as SVG" size="sm" onClick={start} />
      ) : (
        <>
          <Button
            label="Cancel"
            size="sm"
            onClick={() => run.current?.abort()}
          />
          <Text type="supporting" color="secondary">
            {`${done} of ${library.names.length} icons`}
          </Text>
        </>
      )}
      <Text type="supporting" color="secondary" role="status">
        {message}
      </Text>
    </HStack>
  );
}
