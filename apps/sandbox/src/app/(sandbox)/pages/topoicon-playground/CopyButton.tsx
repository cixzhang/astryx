// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file CopyButton.tsx
 * @input A label and a callback that gives the text
 * @output Exports `CopyButton`, which copies the text and says so
 * @position TopoIcon playground; used for the SVG and the agent instructions
 */

import {useState} from 'react';
import {Button, type ButtonProps} from '@astryxdesign/core/Button';

export function CopyButton({
  label,
  variant,
  getText,
}: {
  label: string;
  variant?: ButtonProps['variant'];
  getText: () => string;
}) {
  const [result, setResult] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(getText());
      setResult('Copied');
    } catch {
      setResult('Copy blocked');
    }
    setTimeout(() => setResult(null), 1500);
  };
  return <Button label={result ?? label} variant={variant} onClick={copy} />;
}
