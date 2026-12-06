import { EXIF_TAG_NAMES, GPS_TAG_NAMES, TYPE_SIZES } from './tags.js';

const JPEG_SOI = 0xffd8;
const APP1_MARKER = 0xffe1;
const EXIF_IDENTIFIER = 0x45786966; // "Exif"

/**
 * Reads a File (or Blob) and returns its EXIF metadata, or null if the
 * image has no EXIF segment.
 * @param {File|Blob} file
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function getExifFromFile(file) {
  const buffer = await file.arrayBuffer();
  return parseExif(buffer);
}

/**
 * Parses EXIF metadata out of a JPEG ArrayBuffer.
 * @param {ArrayBuffer} buffer
 * @returns {Record<string, unknown> | null}
 */
export function parseExif(buffer) {
  const view = new DataView(buffer);

  if (view.getUint16(0) !== JPEG_SOI) {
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

function parseTiff(view, tiffOffset) {
  const byteOrderMark = view.getUint16(tiffOffset);
  const littleEndian = byteOrderMark === 0x4949; // "II"
  if (!littleEndian && byteOrderMark !== 0x4d4d) {
    // "MM"
    throw new Error('Invalid TIFF byte order marker');
  }

  const ifd0Offset = view.getUint32(tiffOffset + 4, littleEndian);
  const { tags } = readIFD(view, tiffOffset, tiffOffset + ifd0Offset, littleEndian, EXIF_TAG_NAMES);

  const result = { ...tags };

  if (typeof tags.ExifIFDPointer === 'number') {
    const exifIFD = readIFD(view, tiffOffset, tiffOffset + tags.ExifIFDPointer, littleEndian, EXIF_TAG_NAMES);
    Object.assign(result, exifIFD.tags);
  }

  if (typeof tags.GPSInfoIFDPointer === 'number') {
    const gpsIFD = readIFD(view, tiffOffset, tiffOffset + tags.GPSInfoIFDPointer, littleEndian, GPS_TAG_NAMES);
    result.gps = gpsIFD.tags;
  }

  delete result.ExifIFDPointer;
  delete result.GPSInfoIFDPointer;

  return result;
}

function readIFD(view, tiffOffset, ifdOffset, littleEndian, tagNames) {
  const entryCount = view.getUint16(ifdOffset, littleEndian);
  const tags = {};

  for (let i = 0; i < entryCount; i++) {
    const entryOffset = ifdOffset + 2 + i * 12;
    const tagId = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    const typeSize = TYPE_SIZES[type];
    if (!typeSize) continue; // unknown type, skip entry

    const valueByteLength = typeSize * count;
    const valueOffset =
      valueByteLength <= 4
        ? entryOffset + 8
        : tiffOffset + view.getUint32(entryOffset + 8, littleEndian);

    const name = tagNames[tagId];
    if (!name) continue;

    tags[name] = readValue(view, valueOffset, type, count, littleEndian);
  }

  return { tags };
}

function readValue(view, offset, type, count, littleEndian) {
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

function readRational(view, offset, littleEndian, signed) {
  const numerator = signed ? view.getInt32(offset, littleEndian) : view.getUint32(offset, littleEndian);
  const denominator = signed ? view.getInt32(offset + 4, littleEndian) : view.getUint32(offset + 4, littleEndian);
  return denominator === 0 ? 0 : numerator / denominator;
}

function readAscii(view, offset, count) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, count);
  let end = bytes.indexOf(0);
  if (end === -1) end = bytes.length;
  return new TextDecoder('ascii').decode(bytes.subarray(0, end));
}

function readComponents(count, getter) {
  if (count === 1) return getter(0);
  const values = [];
  for (let i = 0; i < count; i++) values.push(getter(i));
  return values;
}

/**
 * Converts a GPSLatitude/GPSLongitude [deg, min, sec] triple plus its
 * Ref ('N'/'S'/'E'/'W') into signed decimal degrees.
 * @param {number[]} dms
 * @param {string} ref
 * @returns {number}
 */
export function gpsToDecimal([degrees, minutes, seconds], ref) {
  const decimal = degrees + minutes / 60 + seconds / 3600;
  return ref === 'S' || ref === 'W' ? -decimal : decimal;
}
