import { EXIF_TAG_NAMES, GPS_TAG_NAMES, TYPE_SIZES } from './tags.ts';

const JPEG_SOI = 0xffd8;
const APP1_MARKER = 0xffe1;
const EXIF_IDENTIFIER = 0x45786966; // "Exif"

export type ExifValue = string | number | number[];

type TagNameOf<T> = T[keyof T];

export type ExifTagName = Exclude<TagNameOf<typeof EXIF_TAG_NAMES>, 'ExifIFDPointer' | 'GPSInfoIFDPointer'>;
export type GpsTagName = TagNameOf<typeof GPS_TAG_NAMES>;

export type GpsData = Partial<Record<GpsTagName, ExifValue>>;
export type ExifData = Partial<Record<ExifTagName, ExifValue>> & { gps?: GpsData };

type RawTags = Record<string, ExifValue>;

/**
 * Reads a File (or any Blob) and returns its EXIF metadata, or null if the
 * image has no EXIF segment.
 */
export async function getExifFromFile(file: Blob): Promise<ExifData | null> {
  const buffer = await file.arrayBuffer();
  return parseExif(buffer);
}

/**
 * Parses EXIF metadata out of a JPEG ArrayBuffer.
 */
export function parseExif(buffer: ArrayBuffer): ExifData | null {
  const view = new DataView(buffer);

  if (view.byteLength < 2 || view.getUint16(0) !== JPEG_SOI) {
    throw new Error('Not a valid JPEG file');
  }

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    // SOS (start of scan) or EOI: no more metadata segments follow.
    if (marker === 0xffda || marker === 0xffd9) break;
    // Markers outside APPn/metadata range (0xFFD0-0xFFD9 are standalone,
    // no length field) would otherwise desync the walk.
    if (marker < 0xff01 || marker > 0xfffe) break;

    const length = view.getUint16(offset + 2);

    if (marker === APP1_MARKER && offset + 4 + 6 <= view.byteLength) {
      const exifHeaderOffset = offset + 4;
      const hasExifIdentifier =
        view.getUint32(exifHeaderOffset) === EXIF_IDENTIFIER &&
        view.getUint16(exifHeaderOffset + 4) === 0x0000;

      if (hasExifIdentifier) {
        return parseTiff(view, exifHeaderOffset + 6);
      }
    }

    offset += 2 + length;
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

  const ifd0Offset = view.getUint32(tiffOffset + 4, littleEndian);
  const tags = readIFD(view, tiffOffset, tiffOffset + ifd0Offset, littleEndian, EXIF_TAG_NAMES);

  const result: RawTags & { gps?: RawTags } = { ...tags };

  if (typeof tags.ExifIFDPointer === 'number') {
    Object.assign(result, readIFD(view, tiffOffset, tiffOffset + tags.ExifIFDPointer, littleEndian, EXIF_TAG_NAMES));
  }

  if (typeof tags.GPSInfoIFDPointer === 'number') {
    result.gps = readIFD(view, tiffOffset, tiffOffset + tags.GPSInfoIFDPointer, littleEndian, GPS_TAG_NAMES);
  }

  delete result.ExifIFDPointer;
  delete result.GPSInfoIFDPointer;

  // Keys can only come from the tag tables, so this narrows the key set, not the values.
  return result as ExifData;
}

function readIFD(
  view: DataView,
  tiffOffset: number,
  ifdOffset: number,
  littleEndian: boolean,
  tagNames: Readonly<Record<number, string>>,
): RawTags {
  const entryCount = view.getUint16(ifdOffset, littleEndian);
  const tags: RawTags = {};

  for (let i = 0; i < entryCount; i++) {
    const entryOffset = ifdOffset + 2 + i * 12;
    const tagId = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    const typeSize = TYPE_SIZES[type];
    if (!typeSize) continue; // unknown type, skip entry

    const name = tagNames[tagId];
    if (!name) continue;

    const valueByteLength = typeSize * count;
    const valueOffset =
      valueByteLength <= 4
        ? entryOffset + 8
        : tiffOffset + view.getUint32(entryOffset + 8, littleEndian);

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
  switch (type) {
    case 1: // BYTE
    case 7: // UNDEFINED
      return readComponents(count, (i) => view.getUint8(offset + i));
    case 2: // ASCII
      return readAscii(view, offset, count);
    case 3: // SHORT
      return readComponents(count, (i) => view.getUint16(offset + i * 2, littleEndian));
    case 4: // LONG
      return readComponents(count, (i) => view.getUint32(offset + i * 4, littleEndian));
    case 5: // RATIONAL
      return readComponents(count, (i) => readRational(view, offset + i * 8, littleEndian, false));
    case 6: // SBYTE
      return readComponents(count, (i) => view.getInt8(offset + i));
    case 8: // SSHORT
      return readComponents(count, (i) => view.getInt16(offset + i * 2, littleEndian));
    case 9: // SLONG
      return readComponents(count, (i) => view.getInt32(offset + i * 4, littleEndian));
    case 10: // SRATIONAL
      return readComponents(count, (i) => readRational(view, offset + i * 8, littleEndian, true));
    case 11: // FLOAT
      return readComponents(count, (i) => view.getFloat32(offset + i * 4, littleEndian));
    case 12: // DOUBLE
      return readComponents(count, (i) => view.getFloat64(offset + i * 8, littleEndian));
    default:
      return undefined;
  }
}

function readRational(view: DataView, offset: number, littleEndian: boolean, signed: boolean): number {
  const numerator = signed ? view.getInt32(offset, littleEndian) : view.getUint32(offset, littleEndian);
  const denominator = signed ? view.getInt32(offset + 4, littleEndian) : view.getUint32(offset + 4, littleEndian);
  return denominator === 0 ? 0 : numerator / denominator;
}

function readAscii(view: DataView, offset: number, count: number): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, count);
  let end = bytes.indexOf(0);
  if (end === -1) end = bytes.length;
  return new TextDecoder('ascii').decode(bytes.subarray(0, end));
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
