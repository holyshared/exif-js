import { EXIF_TAG_NAMES, GPS_TAG_NAMES, TYPE_SIZES } from './tags.ts';

const JPEG_SOI = 0xffd8;
const APP1_MARKER = 0xffe1;
const EXIF_IDENTIFIER = 0x45786966; // "Exif"

// JPEG segment layout: marker (2) + length (2) + payload.
// The length field counts itself and the payload, but not the marker.
const MARKER_SIZE = 2;
const SEGMENT_LENGTH_SIZE = 2;
const SEGMENT_HEADER_SIZE = MARKER_SIZE + SEGMENT_LENGTH_SIZE;

// Exif header layout: "Exif" (4) + two NUL bytes (2), followed by the TIFF header.
const EXIF_IDENTIFIER_SIZE = 4;
const EXIF_PADDING_SIZE = 2;
const EXIF_HEADER_SIZE = EXIF_IDENTIFIER_SIZE + EXIF_PADDING_SIZE;

// TIFF header layout: byte order (2) + magic number (2) + IFD0 offset (4).
const TIFF_IFD0_POINTER_OFFSET = 4;

// IFD layout: entry count (2) + entries (12 each).
const IFD_ENTRY_COUNT_SIZE = 2;
const IFD_ENTRY_SIZE = 12;

// IFD entry layout: tag (2) + type (2) + count (4) + value or pointer to it (4).
const ENTRY_TYPE_OFFSET = 2;
const ENTRY_COUNT_OFFSET = 4;
const ENTRY_VALUE_OFFSET = 8;
const ENTRY_INLINE_VALUE_SIZE = 4;

// Rational layout: numerator (4) + denominator (4).
const RATIONAL_DENOMINATOR_OFFSET = 4;

export type ExifValue = string | number | number[];

type TagNameOf<T> = T[keyof T];

export type ExifTagName = Exclude<TagNameOf<typeof EXIF_TAG_NAMES>, 'ExifIFDPointer' | 'GPSInfoIFDPointer'>;
export type GpsTagName = TagNameOf<typeof GPS_TAG_NAMES>;

export type GpsData = Partial<Record<GpsTagName, ExifValue>>;
export type ExifData = Partial<Record<ExifTagName, ExifValue>> & { gps?: GpsData };

type RawTags = Record<string, ExifValue>;

/**
 * Reads a Blob (such as a File) and returns its EXIF metadata, or null if the
 * image has no EXIF segment.
 */
export async function readExif(blob: Blob): Promise<ExifData | null> {
  const buffer = await blob.arrayBuffer();
  return parseExif(buffer);
}

/**
 * Parses EXIF metadata out of JPEG bytes, given as an ArrayBuffer or a
 * Uint8Array (including a Node.js Buffer).
 */
export function parseExif(data: ArrayBuffer | Uint8Array): ExifData | null {
  // A Uint8Array may cover only part of its buffer, as pooled Node.js Buffers do.
  const view = ArrayBuffer.isView(data)
    ? new DataView(data.buffer, data.byteOffset, data.byteLength)
    : new DataView(data);

  if (view.byteLength < MARKER_SIZE || view.getUint16(0) !== JPEG_SOI) {
    throw new Error('Not a valid JPEG file');
  }

  let offset = MARKER_SIZE;
  while (offset + SEGMENT_HEADER_SIZE <= view.byteLength) {
    const marker = view.getUint16(offset);
    // Any number of 0xFF fill bytes may precede a marker (JPEG spec B.1.1.2).
    if (marker === 0xffff) {
      offset += 1;
      continue;
    }
    // SOS (start of scan) or EOI: no more metadata segments follow.
    if (marker === 0xffda || marker === 0xffd9) break;
    // Markers outside APPn/metadata range (0xFFD0-0xFFD9 are standalone,
    // no length field) would otherwise desync the walk.
    if (marker < 0xff01 || marker > 0xfffe) break;

    const length = view.getUint16(offset + MARKER_SIZE);

    const segmentEnd = Math.min(offset + MARKER_SIZE + length, view.byteLength);

    if (marker === APP1_MARKER && offset + SEGMENT_HEADER_SIZE + EXIF_HEADER_SIZE <= segmentEnd) {
      const exifHeaderOffset = offset + SEGMENT_HEADER_SIZE;
      const hasExifIdentifier =
        view.getUint32(exifHeaderOffset) === EXIF_IDENTIFIER &&
        view.getUint16(exifHeaderOffset + EXIF_IDENTIFIER_SIZE) === 0x0000;

      if (hasExifIdentifier) {
        // End the view at the segment so that corrupted offsets cannot reach into the image data.
        return parseTiff(new DataView(view.buffer, view.byteOffset, segmentEnd), exifHeaderOffset + EXIF_HEADER_SIZE);
      }
    }

    offset += MARKER_SIZE + length;
  }

  return null;
}

function parseTiff(view: DataView, tiffOffset: number): ExifData {
  const byteOrderMark = view.getUint16(tiffOffset);
  const littleEndian = byteOrderMark === 0x4949; // "II"
  if (!littleEndian && byteOrderMark !== 0x4d4d) {
    // "MM"
    throw new Error('Invalid TIFF byte order marker');
  }

  const ifd0Offset = view.getUint32(tiffOffset + TIFF_IFD0_POINTER_OFFSET, littleEndian);
  const tags = readIFD(view, tiffOffset, tiffOffset + ifd0Offset, littleEndian, EXIF_TAG_NAMES) ?? {};

  const result: RawTags & { gps?: RawTags } = { ...tags };

  if (typeof tags.ExifIFDPointer === 'number') {
    Object.assign(result, readIFD(view, tiffOffset, tiffOffset + tags.ExifIFDPointer, littleEndian, EXIF_TAG_NAMES));
  }

  if (typeof tags.GPSInfoIFDPointer === 'number') {
    const gps = readIFD(view, tiffOffset, tiffOffset + tags.GPSInfoIFDPointer, littleEndian, GPS_TAG_NAMES);
    if (gps) result.gps = gps;
  }

  delete result.ExifIFDPointer;
  delete result.GPSInfoIFDPointer;

  // Keys can only come from the tag tables, so this narrows the key set, not the values.
  return result as ExifData;
}

/**
 * Reads the known tags of one IFD, skipping entries whose value lies outside
 * the view. Returns undefined if the IFD itself is out of range.
 */
function readIFD(
  view: DataView,
  tiffOffset: number,
  ifdOffset: number,
  littleEndian: boolean,
  tagNames: Readonly<Record<number, string>>,
): RawTags | undefined {
  if (ifdOffset + IFD_ENTRY_COUNT_SIZE > view.byteLength) return undefined;

  const entryCount = view.getUint16(ifdOffset, littleEndian);
  const tags: RawTags = {};

  for (let i = 0; i < entryCount; i++) {
    const entryOffset = ifdOffset + IFD_ENTRY_COUNT_SIZE + i * IFD_ENTRY_SIZE;
    if (entryOffset + IFD_ENTRY_SIZE > view.byteLength) break; // truncated IFD

    const tagId = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + ENTRY_TYPE_OFFSET, littleEndian);
    const count = view.getUint32(entryOffset + ENTRY_COUNT_OFFSET, littleEndian);
    const typeSize = TYPE_SIZES[type];
    if (!typeSize) continue; // unknown type, skip entry

    const name = tagNames[tagId];
    if (!name) continue;

    const valueByteLength = typeSize * count;
    const valueOffset =
      valueByteLength <= ENTRY_INLINE_VALUE_SIZE
        ? entryOffset + ENTRY_VALUE_OFFSET
        : tiffOffset + view.getUint32(entryOffset + ENTRY_VALUE_OFFSET, littleEndian);

    if (valueOffset + valueByteLength > view.byteLength) continue; // corrupted entry, skip it

    const value = readValue(view, valueOffset, type, count, littleEndian);
    if (value !== undefined) tags[name] = value;
  }

  return tags;
}

function readValue(
  view: DataView,
  offset: number,
  type: number,
  count: number,
  littleEndian: boolean,
): ExifValue | undefined {
  const typeSize = TYPE_SIZES[type];
  if (!typeSize) return undefined;

  switch (type) {
    case 1: // BYTE
    case 7: // UNDEFINED
      return readComponents(count, (i) => view.getUint8(offset + i));
    case 2: // ASCII
      return readAscii(view, offset, count);
    case 3: // SHORT
      return readComponents(count, (i) => view.getUint16(offset + i * typeSize, littleEndian));
    case 4: // LONG
      return readComponents(count, (i) => view.getUint32(offset + i * typeSize, littleEndian));
    case 5: // RATIONAL
      return readComponents(count, (i) => readRational(view, offset + i * typeSize, littleEndian, false));
    case 6: // SBYTE
      return readComponents(count, (i) => view.getInt8(offset + i));
    case 8: // SSHORT
      return readComponents(count, (i) => view.getInt16(offset + i * typeSize, littleEndian));
    case 9: // SLONG
      return readComponents(count, (i) => view.getInt32(offset + i * typeSize, littleEndian));
    case 10: // SRATIONAL
      return readComponents(count, (i) => readRational(view, offset + i * typeSize, littleEndian, true));
    case 11: // FLOAT
      return readComponents(count, (i) => view.getFloat32(offset + i * typeSize, littleEndian));
    case 12: // DOUBLE
      return readComponents(count, (i) => view.getFloat64(offset + i * typeSize, littleEndian));
    default:
      return undefined;
  }
}

function readRational(view: DataView, offset: number, littleEndian: boolean, signed: boolean): number {
  const numerator = signed ? view.getInt32(offset, littleEndian) : view.getUint32(offset, littleEndian);
  const denominatorOffset = offset + RATIONAL_DENOMINATOR_OFFSET;
  const denominator = signed
    ? view.getInt32(denominatorOffset, littleEndian)
    : view.getUint32(denominatorOffset, littleEndian);
  return denominator === 0 ? 0 : numerator / denominator;
}

function readAscii(view: DataView, offset: number, count: number): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, count);
  let end = bytes.indexOf(0);
  if (end === -1) end = bytes.length;
  // Copy, because browsers refuse to decode bytes backed by a SharedArrayBuffer.
  const text = bytes.slice(0, end);

  // EXIF specifies ASCII, but many tools write UTF-8. Fall back to
  // windows-1252 (a superset of ASCII) when the bytes are not valid UTF-8.
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(text);
  } catch {
    return new TextDecoder('windows-1252').decode(text);
  }
}

function readComponents(count: number, getter: (index: number) => number): number | number[] {
  if (count === 1) return getter(0);
  const values: number[] = [];
  for (let i = 0; i < count; i++) values.push(getter(i));
  return values;
}

/**
 * Converts a GPSLatitude/GPSLongitude [deg, min, sec] triple plus its
 * Ref ('N'/'S'/'E'/'W') into signed decimal degrees.
 */
export function gpsToDecimal(dms: readonly number[], ref: string): number {
  const [degrees = 0, minutes = 0, seconds = 0] = dms;
  const decimal = degrees + minutes / 60 + seconds / 3600;
  return ref === 'S' || ref === 'W' ? -decimal : decimal;
}
