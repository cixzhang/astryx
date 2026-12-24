// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file page.tsx
 * @position Sandbox page: TopoIcon playground. Sliders and switches change
 *   the size, weight, corners, line ends, fill, second colour and pixel grid
 *   of every icon in one of three open icon libraries at once, with the Lab
 *   TopoIcon code. A second view evaluates how well TopoIcon reads each icon.
 *   A person can add SVG files of their own, which stay in the browser.
 */

import {Activity, useEffect, useRef, useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Center} from '@astryxdesign/core/Center';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {VStack} from '@astryxdesign/core/VStack';
import {DEFAULT_VIEW, type View} from './Controls';
import type {Settings} from './engine';
import {EvaluateView} from './evaluate/EvaluateView';
import {loadLibrary, type LoadedLibrary} from './libraries';
import {
  FALLBACK_ICON,
  type LibraryId,
  type ShownLibraryId,
} from './libraryInfo';
import {Playground, type ChosenIcon} from './Playground';
import {UploadPanel} from './upload/UploadPanel';
import {useUpload} from './upload/useUpload';

const FIRST_LIBRARY: LibraryId = 'lucide';
const UPLOADED_LICENSE =
  'These are your files. They keep the licence that they came with.';

export default function TopoIconPlaygroundPage() {
  const [loaded, setLoaded] = useState<LoadedLibrary | null>(null);
  const [wanted, setWanted] = useState<{id: LibraryId}>({id: FIRST_LIBRARY});
  const [failed, setFailed] = useState<LibraryId | null>(null);

  const upload = useUpload();
  const [prefersUploaded, setPrefersUploaded] = useState(false);
  const uploaded = upload.progress?.library ?? null;
  const start = (files: Parameters<typeof upload.start>[0]) => {
    setPrefersUploaded(true);
    upload.start(files);
  };
  const changeLibrary = (id: ShownLibraryId) => {
    setPrefersUploaded(id === 'uploaded');
    if (id !== 'uploaded') {
      setWanted({id});
    }
  };

  const [mode, setMode] = useState('morph');
  const [hasEvaluated, setHasEvaluated] = useState(false);
  const top = useRef<HTMLElement>(null);
  const changeMode = (next: string) => {
    setMode(next);
    setHasEvaluated(hasEvaluated || next === 'evaluate');
  };
  // Here, so the settings stay while the other view shows.
  const [view, setView] = useState(DEFAULT_VIEW);
  const [chosen, setChosen] = useState<ChosenIcon>({
    name: FALLBACK_ICON,
    from: FIRST_LIBRARY,
  });
  const shown =
    prefersUploaded && uploaded
      ? {
          libraryId: 'uploaded' as const,
          library: uploaded,
          license: UPLOADED_LICENSE,
        }
      : loaded && {
          libraryId: loaded.id,
          library: loaded.library,
          license: loaded.license,
        };
  const openInMorph = (name: string, settings: Settings) => {
    if (!shown) {
      return;
    }
    const {sharpness, squareEnds} = settings;
    const next: View = {
      ...DEFAULT_VIEW,
      ...settings,
      sharpness: Math.round(sharpness * 100),
      squareEnds: Math.round(squareEnds * 100),
      endsFollowCorners: Math.max(0, sharpness) === squareEnds,
      hasOriginal: true,
    };
    setView(next);
    setChosen({name, from: shown.libraryId});
    changeMode('morph');
    top.current?.scrollIntoView();
  };

  // The icon data is fetched only here, so no other page pays for it. The
  // library on screen stays until the next one is ready.
  useEffect(() => {
    let isCurrent = true;
    loadLibrary(wanted.id).then(
      next => {
        if (isCurrent) {
          setLoaded(next);
          setFailed(null);
        }
      },
      () => {
        if (isCurrent) {
          setFailed(wanted.id);
        }
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [wanted]);

  const uploadPanel = <UploadPanel upload={{...upload, start}} />;
  return (
    <VStack ref={top}>
      {failed && (
        <Banner
          status="error"
          container="section"
          title="The icons did not load"
          description="Check the connection and try again."
          endContent={
            <Button label="Try again" onClick={() => setWanted({id: failed})} />
          }
        />
      )}
      {shown ? (
        <>
          <TabList value={mode} onChange={changeMode} hasDivider>
            <Tab value="morph" label="Morph" />
            <Tab value="evaluate" label="Evaluate" />
          </TabList>
          {hasEvaluated && (
            // Keeps the filters while the other view shows, and stops the work.
            <Activity mode={mode === 'evaluate' ? 'visible' : 'hidden'}>
              <EvaluateView
                libraryId={shown.libraryId}
                library={shown.library}
                uploaded={uploaded}
                isConverting={upload.progress?.status === 'converting'}
                uploadPanel={uploadPanel}
                onLibraryChange={changeLibrary}
                onOpenInMorph={openInMorph}
              />
            </Activity>
          )}
          {mode === 'morph' && (
            <Playground
              {...shown}
              hasUploaded={uploaded !== null}
              uploadPanel={uploadPanel}
              onLibraryChange={changeLibrary}
              view={view}
              onViewChange={setView}
              chosen={chosen}
              onChoose={setChosen}
            />
          )}
        </>
      ) : (
        !failed && (
          <Center height="50dvh">
            <Spinner label="Loading the TopoIcon playground" />
          </Center>
        )
      )}
    </VStack>
  );
}
