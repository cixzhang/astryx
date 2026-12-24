// Copyright (c) Meta Platforms, Inc. and affiliates.

'use client';

/**
 * @file MorphControls.tsx
 * @input The freeform morph on screen, or null, and a callback that changes it
 * @output Exports `MorphControls` and the `MorphView` that it edits
 * @position TopoIcon playground; the section above the samples
 */

import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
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
  addUpload,
  fileNameOf,
  LIMITS,
  NO_UPLOADS,
  readMorphFile,
  writeMorphFile,
  type ReadResult,
  type Uploads,
} from './morphFiles';
import {AS_IS, HAND_DRAWN, type Morph} from './morphs';

const NONE = 'None';
const OWN = 'Your own';
/** The name that a morph of your own gets in a file. */
const OWN_IN_FILE = 'My morph';
const RESERVED_NAMES = [NONE, OWN];

/** What the section holds while a morph is on. */
export interface MorphView {
  name: string;
  /** 0 to 100, as the slider shows it. */
  amount: number;
  /** The text of the fields, right or wrong. */
  text: Formulas;
  /** The last text of each field that was a formula. The icons use this. */
  working: Formulas;
  /** The name and the text that a file with this morph gets. */
  file: Pick<Morph, 'name' | 'about'>;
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

function viewOf({name, about, amount, formulas}: Morph): MorphView {
  return {
    name,
    amount: Math.round(amount * 100),
    text: formulas,
    working: formulas,
    file: {name, about},
  };
}

const OWN_FILE = {name: OWN_IN_FILE, about: ''};

/** A morph of your own starts from the one on screen. An upload keeps its name in the file. */
function ownFrom(current: MorphView | null): MorphView {
  if (!current) {
    return {...viewOf({...OWN_FILE, amount: 0.5, formulas: AS_IS}), name: OWN};
  }
  const isPreset = current.name === HAND_DRAWN.name;
  return {...current, name: OWN, file: isPreset ? OWN_FILE : current.file};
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
  uploads: {errors, notes},
  onUpload,
  toDownload,
}: {
  uploads: Uploads;
  onUpload: (files: ReadResult[]) => void;
  /** The morph to download, or null while a formula is wrong. */
  toDownload: Morph | null;
}) {
  const upload = async (files: File | File[] | null) =>
    onUpload(await Promise.all([files ?? []].flat().map(readFile)));
  return (
    <VStack gap={3}>
      <Grid columns={{minWidth: 240, repeat: 'fit'}} gap={4} align="start">
        <FileInput
          mode="dropzone"
          label="Upload morphs"
          description="JSON files. They stay until you reload the page."
          placeholder="Choose or drop morph files"
          accept=".json,application/json"
          isMultiple
          value={[]}
          onChange={upload}
          width="100%"
        />
        <VStack gap={2}>
          <Text type="label">Download</Text>
          <Text type="supporting" color="secondary" xstyle={styles.message}>
            {toDownload
              ? `Saves “${toDownload.name}” as ${fileNameOf(toDownload.name)}, to change it or share it.`
              : 'Correct the formulas first.'}
          </Text>
          <HStack gap={2} wrap="wrap">
            <Button
              label="Download morph"
              isDisabled={!toDownload}
              onClick={() => {
                if (toDownload) {
                  download(
                    fileNameOf(toDownload.name),
                    writeMorphFile(toDownload),
                  );
                }
              }}
            />
            <CopyButton
              label="Copy instructions for an agent"
              getText={() =>
                agentInstructions(
                  window.location.origin + window.location.pathname,
                )
              }
            />
          </HStack>
        </VStack>
      </Grid>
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
  const [uploads, setUploads] = useState(NO_UPLOADS);
  // Another upload can end while files are read, so each adds to this.
  const latestUploads = useRef(NO_UPLOADS);
  const [setAmount] = useState(
    () => (amount: number) =>
      onChange(current => current && {...current, amount}),
  );
  const isMoving = isPlaying && morph !== null;
  usePlay(isMoving, playFrom, setAmount);

  const show = (next: Morph) => {
    if (!morph) {
      // After Reset, the next morph waits for Play again.
      setIsPlaying(false);
    }
    onChange(viewOf(next));
  };
  const choose = (name: string) => {
    if (name === OWN) {
      if (!morph) {
        setIsPlaying(false);
      }
      setIsEditing(true);
      onChange(ownFrom);
      return;
    }
    const next = [HAND_DRAWN, ...uploads.morphs].find(m => m.name === name);
    if (next) {
      show(next);
    } else {
      setIsPlaying(false);
      onChange(null);
    }
  };
  const upload = (files: ReadResult[]) => {
    const next = addUpload(
      latestUploads.current,
      files,
      HAND_DRAWN,
      RESERVED_NAMES,
    );
    latestUploads.current = next;
    setUploads(next);
    if (next.first) {
      show(next.first);
    }
  };
  const edit = (key: keyof Formulas, value: string) =>
    onChange(
      current =>
        current && {
          ...ownFrom(current),
          text: {...current.text, [key]: value},
          working:
            formulaError(value) === null
              ? {...current.working, [key]: value}
              : current.working,
        },
    );

  const isWrong =
    morph !== null &&
    Object.values(morph.text).some(text => formulaError(text) !== null);
  // Without a morph on, Hand drawn is there to start from.
  const shown = morph
    ? {...morph.file, amount: morph.amount / 100, formulas: morph.text}
    : HAND_DRAWN;

  const help = [
    morph && (morph.name === OWN ? 'Your own formulas.' : morph.file.about),
    morph &&
      !isChangeable &&
      'The large icon stays as drawn, because its strokes could not be told apart.',
  ]
    .filter(Boolean)
    .join(' ');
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
        {[NONE, HAND_DRAWN.name, OWN].map(name => (
          <ToggleButton key={name} value={name} label={name} />
        ))}
      </ToggleButtonGroup>
      {uploads.morphs.length > 0 && (
        <VStack gap={1}>
          <Text type="label">Uploaded morphs</Text>
          <ToggleButtonGroup
            label="Uploaded morphs"
            value={morph?.name ?? NONE}
            onChange={next => choose(typeof next === 'string' ? next : NONE)}
            xstyle={styles.choices}>
            {uploads.morphs.map(({name}) => (
              <ToggleButton key={name} value={name} label={name} />
            ))}
          </ToggleButtonGroup>
        </VStack>
      )}
      {morph && (
        <Card>
          <VStack gap={4}>
            {help && (
              <Text as="p" display="block" xstyle={styles.message}>
                {help}
              </Text>
            )}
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
          </VStack>
        </Card>
      )}
      <MorphFiles
        uploads={uploads}
        onUpload={upload}
        toDownload={isWrong ? null : shown}
      />
    </VStack>
  );
}
