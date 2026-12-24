// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file zip.ts
 * @input Files with names
 * @output Exports `zip`: the bytes of a .zip that stores the files as they are
 * @position TopoIcon playground, download; used by exportLibrary.ts
 *
 * It does not compress, and has no zip64, so both counts below are limits of
 * the format.
 */

const MOST_FILES = 0xffff;
const MOST_BYTES = 0xffffffff;

const VERSION = 20;
/** Says that the names are UTF-8. */
const UTF8 = 0x0800;

const CRC_TABLE = Uint32Array.from({length: 256}, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value;
});

function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

/** Little-endian numbers, each with its size in bytes. */
function record(
  fields: ReadonlyArray<readonly [size: 2 | 4, value: number]>,
): Uint8Array {
  const view = new DataView(
    new ArrayBuffer(fields.reduce((total, [size]) => total + size, 0)),
  );
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) {
      view.setUint16(at, value, true);
    } else {
      view.setUint32(at, value, true);
    }
    at += size;
  }
  return new Uint8Array(view.buffer);
}

function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const size = parts.reduce((total, part) => total + part.length, 0);
  if (size > MOST_BYTES) {
    throw new RangeError('The files are too large for a .zip');
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

export interface ZipEntry {
  name: string;
  text: string;
}

export function zip(
  entries: readonly ZipEntry[],
  made: Date,
): Uint8Array<ArrayBuffer> {
  if (entries.length > MOST_FILES) {
    throw new RangeError('There are too many files for a .zip');
  }
  const encoder = new TextEncoder();
  // The format starts in 1980 and counts seconds in twos.
  const time =
    (made.getHours() << 11) |
    (made.getMinutes() << 5) |
    (made.getSeconds() >> 1);
  const date =
    (Math.max(0, made.getFullYear() - 1980) << 9) |
    ((made.getMonth() + 1) << 5) |
    made.getDate();
  const files: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const bytes = encoder.encode(entry.text);
    const shared = [
      [2, VERSION],
      [2, UTF8],
      [2, 0], // stored
      [2, time],
      [2, date],
      [4, crc32(bytes)],
      [4, bytes.length],
      [4, bytes.length],
      [2, name.length],
      [2, 0], // extra field
    ] as const;
    files.push(record([[4, 0x04034b50], ...shared]), name, bytes);
    directory.push(
      record([
        [4, 0x02014b50],
        [2, VERSION],
        ...shared,
        [2, 0], // comment
        [2, 0], // disk
        [2, 0], // internal attributes
        [4, 0], // external attributes
        [4, offset],
      ]),
      name,
    );
    offset += 30 + name.length + bytes.length;
  }
  const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
  const end = record([
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, entries.length],
    [2, entries.length],
    [4, directorySize],
    [4, offset],
    [2, 0],
  ]);
  return join([...files, ...directory, end]);
}
