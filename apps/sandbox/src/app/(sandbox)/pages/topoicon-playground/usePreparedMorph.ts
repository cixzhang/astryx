// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file usePreparedMorph.ts
 * @input A library, the settings of its small icons without a morph, and the
 *   freeform morph on screen
 * @output Exports `usePreparedMorph`: the settings that the small icons can
 *   show now, and whether better ones are on the way
 * @position TopoIcon playground; between Playground.tsx and engine.ts
 *
 * The first morph of an icon needs its centrelines, which can take longer than
 * a frame. React ends a background render at once when it takes too long, and
 * the page would stop for that time. So this does the slow work before, in
 * short turns, and engine.ts keeps the results.
 */

import {useEffect, useMemo, useState} from 'react';
import {
  buildIcon,
  type Freeform,
  type IconLibrary,
  type Settings,
} from './engine';
import {AS_IS} from './morphs';

/** The page can answer a person after this much work, in ms. */
const TURN = 10;
/** The slow work is the same for all formulas that change something. */
const ANY_MORPH: Freeform = {formulas: {...AS_IS, moveX: '1'}, amount: 0};

interface Prepared {
  library: IconLibrary;
  plain: Settings;
}

const pause = (): Promise<void> => new Promise(done => setTimeout(done, 0));

export function usePreparedMorph(
  library: IconLibrary,
  plain: Settings,
  freeform: Freeform | null,
): {settings: Settings; isWorking: boolean} {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const isOn = freeform !== null;

  useEffect(() => {
    if (!isOn) {
      setPrepared(null);
      return;
    }
    let isCurrent = true;
    const prepare = async () => {
      let since = performance.now();
      for (const name of library.names) {
        if (performance.now() - since > TURN) {
          await pause();
          since = performance.now();
        }
        if (!isCurrent) {
          return;
        }
        buildIcon(library, name, {...plain, freeform: ANY_MORPH});
      }
      setPrepared({library, plain});
    };
    void prepare();
    return () => {
      isCurrent = false;
    };
  }, [library, plain, isOn]);

  // Until the new settings are ready, the icons keep the ones before. Another
  // library has none, so it starts without the morph.
  const known =
    isOn && prepared?.library.model === library.model ? prepared : null;
  const base = known?.plain ?? plain;
  const isMorphed = known !== null;
  const settings = useMemo(
    () => ({...base, freeform: isMorphed ? freeform : null}),
    [base, isMorphed, freeform],
  );
  return {
    settings,
    isWorking: isOn && (known?.library !== library || known.plain !== plain),
  };
}
