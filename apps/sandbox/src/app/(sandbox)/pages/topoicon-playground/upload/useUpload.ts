// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file useUpload.ts
 * @output Exports `useUpload`: the progress of an upload, and callbacks that
 *   start and cancel one
 * @position TopoIcon playground upload; the only link from the page to the
 *   converter, which it loads with the first upload
 */

import {startTransition, useCallback, useEffect, useRef, useState} from 'react';
import type {UploadProgress} from './convertFiles';
import type {PickedFile} from './pickFiles';

const STARTING: UploadProgress = {
  status: 'converting',
  done: 0,
  total: 0,
  library: null,
  refused: [],
  fixedCorners: [],
  otherFiles: 0,
  leftOut: 0,
};

/** An upload without an icon does not take away the icons of the one before. */
export interface ShownProgress extends UploadProgress {
  /** Whether `library` and `fixedCorners` are of an earlier upload. */
  hasEarlierIcons: boolean;
}

interface ReadyIcons {
  run: AbortController;
  library: UploadProgress['library'];
  fixedCorners: string[];
}

export interface Upload {
  /** Null before the first upload. */
  progress: ShownProgress | null;
  start: (files: PickedFile[] | Promise<PickedFile[]>) => void;
  cancel: () => void;
}

export function useUpload(): Upload {
  const [progress, setProgress] = useState<ShownProgress | null>(null);
  const current = useRef<AbortController | null>(null);
  const ready = useRef<ReadyIcons | null>(null);

  // Stops the workers when the person leaves the page.
  useEffect(() => () => current.current?.abort(), []);

  const start = useCallback<Upload['start']>(async files => {
    current.current?.abort();
    const run = new AbortController();
    current.current = run;
    const isCurrent = (): boolean => current.current === run;
    const show = (next: UploadProgress): void => {
      const {library, fixedCorners} = next;
      if (library && (isCurrent() || ready.current?.run === run)) {
        ready.current = {run, library, fixedCorners};
      }
      const icons = ready.current;
      if (isCurrent()) {
        setProgress({
          ...next,
          library: icons?.library ?? null,
          fixedCorners: icons?.fixedCorners ?? [],
          hasEarlierIcons: icons !== null && icons.run !== run,
        });
      } else if (icons?.run === run) {
        // Another upload stopped this one, and has no icon yet.
        setProgress(
          shown =>
            shown && {
              ...shown,
              library: icons.library,
              fixedCorners: icons.fixedCorners,
            },
        );
      }
    };
    show(STARTING);
    try {
      const [{convertFiles}, picked] = await Promise.all([
        import('./convertFiles'),
        files,
      ]);
      await convertFiles(picked, run.signal, next => {
        // Many new icons may be slow to draw. A slider does not wait for them.
        startTransition(() => show(next));
      });
    } catch {
      if (isCurrent()) {
        show({...STARTING, status: 'failed'});
      }
    }
  }, []);

  const cancel = useCallback(() => current.current?.abort(), []);

  return {progress, start, cancel};
}
