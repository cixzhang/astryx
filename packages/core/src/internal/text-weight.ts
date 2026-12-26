// Copyright (c) Meta Platforms, Inc. and affiliates.
/**
 * @file text-weight.ts
 * @input The text weight that Text, Heading and Button share
 * @output `@astryxdesign/core/internal/text-weight`: useInheritedTextWeight
 *   and TextWeightToken, by name
 * @position An internal entry for Astryx's own packages, outside the public
 *   API and its compatibility promise. The `@astryx/no-core-internal-import`
 *   lint rule allows it only in Core and Lab.
 *
 * SYNC: When modified, update scripts/sync-exports.js.
 */
export {
  useInheritedTextWeight,
  type TextWeightToken,
} from '../Text/textWeightContext';
