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
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Grid} from '@astryxdesign/core/Grid';
import {HStack} from '@astryxdesign/core/HStack';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Slider} from '@astryxdesign/core/Slider';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {ToggleButton, ToggleButtonGroup} from '@astryxdesign/core/ToggleButton';
import {VStack} from '@astryxdesign/core/VStack';
import {FUNCTION_NAMES} from './formula';
import {formulaError, VARIABLES, type Formulas} from './freeform';
import {AS_IS, MORPHS} from './morphs';

const NONE = 'None';
const OWN = 'Your own';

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

function morphNamed(name: string, current: MorphView | null): MorphView {
  const morph = MORPHS[name];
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
        {`Lengths are in units of the 24 unit grid and angles in degrees. Functions: ${FUNCTION_NAMES.join(', ')}. A condition works too, such as end < 2 ? 1.5 : 1.`}
      </Text>
    </VStack>
  );
}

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
    onChange(current => morphNamed(name, current));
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

  const help = [
    morph && (MORPHS[morph.name]?.about ?? 'Your own formulas.'),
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
        {[NONE, ...Object.keys(MORPHS), OWN].map(name => (
          <ToggleButton key={name} value={name} label={name} />
        ))}
      </ToggleButtonGroup>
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
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
