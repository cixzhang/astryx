// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file MorphControls.tsx
 * @input The freeform morph on screen, or null, and a callback that changes it
 * @output Exports `MorphControls` and the `MorphView` that it edits
 * @position TopoIcon playground; the section above the samples
 */

import {useEffect, useState, type Dispatch, type SetStateAction} from 'react';
import * as stylex from '@stylexjs/stylex';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Grid} from '@astryxdesign/core/Grid';
import {HStack} from '@astryxdesign/core/HStack';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Slider} from '@astryxdesign/core/Slider';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {ToggleButton, ToggleButtonGroup} from '@astryxdesign/core/ToggleButton';
import {VStack} from '@astryxdesign/core/VStack';
import {agentInstructions} from './agentInstructions';
import {CopyButton} from './CopyButton';
import {FUNCTION_HELP} from './formula';
import {formulaError, VARIABLES, type Formulas} from './freeform';
import {
  addMorphs,
  fileNameOf,
  LIMITS,
  readMorphFile,
  writeMorphFile,
  type NamedMorph,
  type ReadResult,
} from './morphFiles';
import {AS_IS, MORPHS, type Morph} from './morphs';

const NONE = 'None';
const OWN = 'Your own';
/** The name that a morph of your own gets in a file. */
const OWN_IN_FILE = 'My morph';
const PRESET_NAMES = Object.keys(MORPHS);
const RESERVED_NAMES = [NONE, OWN, ...PRESET_NAMES];

/** What the section holds while a morph is on. */
export interface MorphView {
  name: string;
  /** 0 to 100, as the slider shows it. */
  amount: number;
  /** The text of the fields, right or wrong. */
  text: Formulas;
  /** The last text of each field that was a formula. The icons use this. */
  working: Formulas;
}

const FIELDS: ReadonlyArray<readonly [keyof Formulas, string, string]> = [
  ['width', 'Stroke width', '1 is as drawn, 0 hides the line'],
  ['inner', 'Clear line inside', 'Share of the stroke, 0 for none'],
  ['moveX', 'Move across', 'Grid units, right is positive'],
  ['moveY', 'Move down', 'Grid units, down is positive'],
];

const styles = stylex.create({
  choices: {flexWrap: 'wrap'},
  amount: {flexGrow: 1, minWidth: 0},
  message: {overflowWrap: 'anywhere'},
});

// -------------------------------------------------------------------- play

/** Time for one way there and back, in ms. */
const PERIOD = 5000;
/** The movement is this much steeper than a plain way there and back, so it rests at both ends. */
const SLOPE = 2.6;
const REST = 0.15;

/** The amount, 0 to 1, at a moment from 0 to 1 of the period. */
function amountAt(moment: number): number {
  const way = Math.min(moment, 1 - moment) * SLOPE - REST;
  return Math.min(1, Math.max(0, way));
}

/** The moment on the way up that has an amount from 0 to 1. */
const momentOf = (amount: number): number => (amount + REST) / SLOPE;

/** While it plays, moves the amount up and down from where it was. */
function usePlay(
  isPlaying: boolean,
  from: number,
  onAmount: (amount: number) => void,
): void {
  useEffect(() => {
    if (!isPlaying) {
      return;
    }
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now - momentOf(from) * PERIOD;
      const moment = ((now - start) / PERIOD) % 1;
      onAmount(Math.round(amountAt(moment) * 100));
      frame = requestAnimationFrame(tick);
    };
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, from, onAmount]);
}

// ----------------------------------------------------------------- section

function findMorph(
  name: string,
  uploaded: readonly NamedMorph[],
): Morph | undefined {
  return PRESET_NAMES.includes(name)
    ? MORPHS[name]
    : uploaded.find(morph => morph.name === name);
}

function viewOf(
  name: string,
  morph: Morph | undefined,
  current: MorphView | null,
): MorphView {
  if (morph) {
    const {formulas, amount} = morph;
    return {
      name,
      amount: Math.round(amount * 100),
      text: formulas,
      working: formulas,
    };
  }
  // A morph of your own starts from the one on screen.
  return current
    ? {...current, name}
    : {name, amount: 50, text: AS_IS, working: AS_IS};
}

function FormulaFields({
  text,
  onChange,
}: {
  text: Formulas;
  onChange: (key: keyof Formulas, value: string) => void;
}) {
  return (
    <VStack gap={4} paddingBlockStart={3}>
      <Grid columns={{minWidth: 240, repeat: 'fit'}} gap={4} align="start">
        {FIELDS.map(([key, label, description]) => {
          const error = formulaError(text[key]);
          return (
            <TextInput
              key={key}
              label={label}
              description={description}
              value={text[key]}
              width="100%"
              status={
                error === null ? undefined : {type: 'error', message: error}
              }
              onChange={value => onChange(key, value)}
            />
          );
        })}
      </Grid>
      <Text type="supporting" color="secondary" as="p" display="block">
        A field with an error keeps your text, and the icons keep its last
        formula that worked.
      </Text>
      <MetadataList title={<Text type="label">Names you can use</Text>}>
        {Object.entries(VARIABLES).map(([name, meaning]) => (
          <MetadataListItem key={name} label={name}>
            <Text type="supporting" color="secondary">
              {meaning}
            </Text>
          </MetadataListItem>
        ))}
      </MetadataList>
      <Text type="supporting" color="secondary" as="p" display="block">
        {`Lengths are in units of the 24 unit grid and angles in degrees. Functions: ${FUNCTION_HELP.map(({call}) => call).join(', ')}. A condition works too, such as end < 2 ? 1.5 : 1.`}
      </Text>
    </VStack>
  );
}

// ------------------------------------------------------------------- files

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads the address after the click, so it goes a little later.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readFile(file: File): Promise<ReadResult> {
  if (file.size > LIMITS.fileSize) {
    const limit = `${LIMITS.fileSize / 1000} KB`;
    return {
      morphs: [],
      errors: [`${file.name}: the file is larger than ${limit}`],
    };
  }
  try {
    return readMorphFile(file.name, await file.text());
  } catch {
    return {morphs: [], errors: [`${file.name}: the file could not be read`]};
  }
}

/** Errors and notes on screen at once. The rest are counted. */
const MAX_MESSAGES = 8;

function UploadResult({
  title,
  status,
  messages,
}: {
  title: string;
  status: 'error' | 'info';
  messages: readonly string[];
}) {
  if (messages.length === 0) {
    return null;
  }
  const more = messages.length - MAX_MESSAGES;
  return (
    <Banner
      status={status}
      title={title}
      description={
        <VStack gap={1}>
          {messages.slice(0, MAX_MESSAGES).map((message, i) => (
            <Text key={i} type="supporting" xstyle={styles.message}>
              {message}
            </Text>
          ))}
          {more > 0 && <Text type="supporting">{`And ${more} more.`}</Text>}
        </VStack>
      }
    />
  );
}

function MorphFiles({
  uploaded,
  onUpload,
}: {
  uploaded: readonly NamedMorph[];
  onUpload: (morphs: NamedMorph[]) => void;
}) {
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [notes, setNotes] = useState<readonly string[]>([]);
  const upload = async (files: File | File[] | null) => {
    const results = await Promise.all([files ?? []].flat().map(readFile));
    const added = addMorphs(
      uploaded,
      results.flatMap(({morphs}) => morphs),
      RESERVED_NAMES,
    );
    onUpload(added.morphs);
    setErrors(results.flatMap(result => result.errors));
    setNotes(added.notes);
  };
  return (
    <VStack gap={3}>
      <FileInput
        label="Upload morphs"
        description="JSON files with one or more morphs. They stay until you reload the page."
        placeholder="Choose morph files"
        accept=".json,application/json"
        isMultiple
        value={[]}
        onChange={upload}
        width="100%"
      />
      <UploadResult
        status="error"
        title="Some morphs were not added"
        messages={errors}
      />
      <UploadResult
        status="info"
        title="About the morphs you added"
        messages={notes}
      />
      <HStack>
        <CopyButton
          label="Copy instructions for an agent"
          getText={() =>
            agentInstructions(window.location.origin + window.location.pathname)
          }
        />
      </HStack>
    </VStack>
  );
}

// ----------------------------------------------------------------- section

export function MorphControls({
  morph,
  isChangeable,
  onChange,
}: {
  morph: MorphView | null;
  /** Whether the large icon has centrelines that a morph can use. */
  isChangeable: boolean;
  onChange: Dispatch<SetStateAction<MorphView | null>>;
}) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [playFrom, setPlayFrom] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const [uploaded, setUploaded] = useState<readonly NamedMorph[]>([]);
  const [setAmount] = useState(
    () => (amount: number) =>
      onChange(current => current && {...current, amount}),
  );
  const isMoving = isPlaying && morph !== null;
  usePlay(isMoving, playFrom, setAmount);

  const choose = (name: string) => {
    if (name === NONE) {
      setIsPlaying(false);
      onChange(null);
      return;
    }
    if (!morph) {
      // After Reset, the next morph waits for Play again.
      setIsPlaying(false);
    }
    if (name === OWN) {
      setIsEditing(true);
    }
    onChange(current => viewOf(name, findMorph(name, uploaded), current));
  };
  const edit = (key: keyof Formulas, value: string) =>
    onChange(
      current =>
        current && {
          ...current,
          name: OWN,
          text: {...current.text, [key]: value},
          working:
            formulaError(value) === null
              ? {...current.working, [key]: value}
              : current.working,
        },
    );

  const hasError =
    morph !== null &&
    Object.values(morph.text).some(text => formulaError(text) !== null);
  const save = () => {
    if (morph) {
      const name = morph.name === OWN ? OWN_IN_FILE : morph.name;
      const about = findMorph(morph.name, uploaded)?.about ?? '';
      const amount = morph.amount / 100;
      const file = {name, about, amount, formulas: morph.text};
      download(fileNameOf(name), writeMorphFile(file));
    }
  };

  const help = [
    morph && (findMorph(morph.name, uploaded)?.about ?? 'Your own formulas.'),
    morph &&
      !isChangeable &&
      'The large icon stays as drawn, because its strokes could not be told apart.',
  ];
  return (
    <VStack gap={3}>
      <Heading level={2}>Freeform morphs</Heading>
      <Text type="supporting" color="secondary" as="p" display="block">
        Four formulas change the strokes along their centrelines. They come on
        top of the style and the sliders, and are off by default.
      </Text>
      <ToggleButtonGroup
        label="Freeform morphs"
        value={morph?.name ?? NONE}
        onChange={next => choose(typeof next === 'string' ? next : NONE)}
        xstyle={styles.choices}>
        {[NONE, ...PRESET_NAMES, OWN].map(name => (
          <ToggleButton key={name} value={name} label={name} />
        ))}
      </ToggleButtonGroup>
      {uploaded.length > 0 && (
        <VStack gap={1}>
          <Text type="label">Uploaded morphs</Text>
          <ToggleButtonGroup
            label="Uploaded morphs"
            value={morph?.name ?? NONE}
            onChange={next => choose(typeof next === 'string' ? next : NONE)}
            xstyle={styles.choices}>
            {uploaded.map(({name}) => (
              <ToggleButton key={name} value={name} label={name} />
            ))}
          </ToggleButtonGroup>
        </VStack>
      )}
      {morph && (
        <Card>
          <VStack gap={4}>
            <Text as="p" display="block">
              {help.filter(Boolean).join(' ')}
            </Text>
            <HStack gap={4} align="end">
              <VStack xstyle={styles.amount}>
                <Slider
                  label="Amount"
                  value={morph.amount}
                  min={0}
                  max={100}
                  valueDisplay="text"
                  formatValue={n => `${n}%`}
                  onChange={(amount: number) => {
                    setIsPlaying(false);
                    setAmount(amount);
                  }}
                />
              </VStack>
              <Button
                label={isPlaying ? 'Pause' : 'Play'}
                onClick={() => {
                  setPlayFrom(morph.amount / 100);
                  setIsPlaying(!isPlaying);
                }}
              />
            </HStack>
            <Collapsible
              trigger="Edit the formulas"
              isOpen={isEditing}
              onOpenChange={setIsEditing}>
              <FormulaFields text={morph.text} onChange={edit} />
            </Collapsible>
            <HStack gap={3} align="center" wrap="wrap">
              <Button
                label="Download this morph"
                isDisabled={hasError}
                onClick={save}
              />
              {hasError && (
                <Text type="supporting" color="secondary">
                  Correct the formulas first.
                </Text>
              )}
            </HStack>
          </VStack>
        </Card>
      )}
      <MorphFiles uploaded={uploaded} onUpload={setUploaded} />
    </VStack>
  );
}
