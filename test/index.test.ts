import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readExif, parseExif, gpsToDecimal } from '../src/index.ts';

// Builds a minimal JPEG containing a hand-assembled EXIF/TIFF APP1 segment,
// so the parser can be exercised without a real photo fixture.
function buildJpegWithExif(): Uint8Array<ArrayBuffer> {
  const TIFF_LENGTH = 106;
  const tiff = new Uint8Array(TIFF_LENGTH);
  const tv = new DataView(tiff.buffer);

  // TIFF header
  tiff.set([0x49, 0x49], 0); // "II" little-endian
  tv.setUint16(2, 0x002a, true);
  tv.setUint32(4, 8, true); // IFD0 offset

  // IFD0: Make, Model, ExifIFDPointer
  tv.setUint16(8, 3, true); // entry count

  tv.setUint16(10, 0x010f, true); // Make
  tv.setUint16(12, 2, true); // ASCII
  tv.setUint32(14, 5, true); // "Test\0"
  tv.setUint32(18, 50, true); // offset into data area

  tv.setUint16(22, 0x0110, true); // Model
  tv.setUint16(24, 2, true); // ASCII
  tv.setUint32(26, 5, true); // "Cam1\0"
  tv.setUint32(30, 55, true); // offset into data area

  tv.setUint16(34, 0x8769, true); // ExifIFDPointer
  tv.setUint16(36, 4, true); // LONG
  tv.setUint32(38, 1, true);
  tv.setUint32(42, 60, true); // fits inline: value is the sub-IFD offset

  tv.setUint32(46, 0, true); // no next IFD

  // IFD0 data area
  tiff.set([...'Test\0'].map((c) => c.charCodeAt(0)), 50);
  tiff.set([...'Cam1\0'].map((c) => c.charCodeAt(0)), 55);

  // Exif sub-IFD at offset 60: ExposureTime, FNumber
  tv.setUint16(60, 2, true); // entry count

  tv.setUint16(62, 0x829a, true); // ExposureTime
  tv.setUint16(64, 5, true); // RATIONAL
  tv.setUint32(66, 1, true);
  tv.setUint32(70, 90, true); // offset into data area

  tv.setUint16(74, 0x829d, true); // FNumber
  tv.setUint16(76, 5, true); // RATIONAL
  tv.setUint32(78, 1, true);
  tv.setUint32(82, 98, true); // offset into data area

  tv.setUint32(86, 0, true); // no next IFD

  // Exif sub-IFD data area: two rationals (num, den)
  tv.setUint32(90, 1, true);
  tv.setUint32(94, 200, true); // ExposureTime = 1/200
  tv.setUint32(98, 28, true);
  tv.setUint32(102, 10, true); // FNumber = 28/10

  const exifHeader = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]); // "Exif\0\0"
  const app1Length = 2 + exifHeader.length + tiff.length;

  const jpeg = new Uint8Array(2 + 4 + exifHeader.length + tiff.length + 2);
  const jv = new DataView(jpeg.buffer);
  jv.setUint16(0, 0xffd8); // SOI
  jv.setUint16(2, 0xffe1); // APP1
  jv.setUint16(4, app1Length);
  jpeg.set(exifHeader, 6);
  jpeg.set(tiff, 6 + exifHeader.length);
  jv.setUint16(6 + exifHeader.length + tiff.length, 0xffd9); // EOI

  return jpeg;
}

test('parseExif reads IFD0 and Exif sub-IFD tags from a buffer', () => {
  const jpeg = buildJpegWithExif();
  const exif = parseExif(jpeg.buffer);

  assert.ok(exif);
  assert.equal(exif.Make, 'Test');
  assert.equal(exif.Model, 'Cam1');
  assert.equal(exif.ExposureTime, 1 / 200);
  assert.equal(exif.FNumber, 2.8);
  assert.equal('ExifIFDPointer' in exif, false);
});

test('readExif parses a File built from the same bytes', async () => {
  const jpeg = buildJpegWithExif();
  const file = new File([jpeg], 'photo.jpg', { type: 'image/jpeg' });

  const exif = await readExif(file);

  assert.ok(exif);
  assert.equal(exif.Make, 'Test');
  assert.equal(exif.Model, 'Cam1');
});

test('parseExif returns null for a JPEG without EXIF', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]); // SOI then EOI only
  assert.equal(parseExif(jpeg.buffer), null);
});

test('parseExif rejects non-JPEG input', () => {
  const notJpeg = new Uint8Array([0x00, 0x00]);
  assert.throws(() => parseExif(notJpeg.buffer), /Not a valid JPEG file/);
});

test('gpsToDecimal converts a D/M/S triple with hemisphere sign', () => {
  assert.equal(gpsToDecimal([35, 36, 0], 'N'), 35.6);
  assert.equal(gpsToDecimal([35, 36, 0], 'S'), -35.6);
});

type Entry = [tag: number, type: number, count: number, value: number | Uint8Array];

const ASCII = 2;
const LONG = 4;
const MAKE: Entry = [0x010f, ASCII, 6, new TextEncoder().encode('Canon\0')];

// Builds a little-endian JPEG whose IFD0 holds the given entries. A numeric value
// is written as is into the value/offset field, so it can be a bogus offset.
function buildJpegWithEntries(entries: Entry[], { fillBytes = 0, trailing = 0 } = {}): ArrayBuffer {
  const dataOffset = 8 + 2 + entries.length * 12 + 4;
  const dataLength = entries.reduce((sum, [, , , value]) => sum + (typeof value === 'number' ? 0 : value.length), 0);
  const tiff = new Uint8Array(dataOffset + dataLength);
  const tv = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
  tv.setUint16(8, entries.length, true);

  let nextData = dataOffset;
  entries.forEach(([tag, type, count, value], i) => {
    const entry = 10 + i * 12;
    tv.setUint16(entry, tag, true);
    tv.setUint16(entry + 2, type, true);
    tv.setUint32(entry + 4, count, true);
    if (typeof value === 'number') {
      tv.setUint32(entry + 8, value, true);
    } else {
      tv.setUint32(entry + 8, nextData, true);
      tiff.set(value, nextData);
      nextData += value.length;
    }
  });

  const length = 2 + 6 + tiff.length;
  return new Uint8Array([
    0xff, 0xd8,
    ...new Array<number>(fillBytes).fill(0xff),
    0xff, 0xe1, length >> 8, length & 0xff,
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    ...tiff,
    0xff, 0xd9,
    ...new Array<number>(trailing).fill(0x41),
  ]).buffer;
}

test('parseExif skips a tag whose value is past the end of the file', () => {
  const jpeg = buildJpegWithEntries([[0x0110, ASCII, 20, 900_000], MAKE]);
  assert.deepEqual(parseExif(jpeg), { Make: 'Canon' });
});

test('parseExif skips a tag whose value is outside the EXIF segment but inside the file', () => {
  const jpeg = buildJpegWithEntries([[0x0110, ASCII, 20, 200], MAKE], { trailing: 1000 });
  assert.deepEqual(parseExif(jpeg), { Make: 'Canon' });
});

test('parseExif skips a tag with an oversized count', () => {
  const jpeg = buildJpegWithEntries([[0x0112, LONG, 0xffffffff, 8], MAKE]);
  assert.deepEqual(parseExif(jpeg), { Make: 'Canon' });
});

test('parseExif keeps IFD0 tags when the sub-IFD pointers are out of range', () => {
  const jpeg = buildJpegWithEntries([MAKE, [0x8769, LONG, 1, 900_000], [0x8825, LONG, 1, 900_000]]);
  assert.deepEqual(parseExif(jpeg), { Make: 'Canon' });
});

test('parseExif returns the readable tags of a file truncated inside the IFD', () => {
  const jpeg = buildJpegWithEntries([[0x0112, LONG, 1, 6], MAKE]);
  // SOI (2) + segment header (4) + Exif header (6) + TIFF header (8) + count (2) + one entry (12), then half an entry.
  assert.deepEqual(parseExif(jpeg.slice(0, 34 + 6)), { Orientation: 6 });
});

test('parseExif accepts fill bytes before a marker', () => {
  for (const fillBytes of [1, 2, 3]) {
    assert.deepEqual(parseExif(buildJpegWithEntries([MAKE], { fillBytes })), { Make: 'Canon' });
  }
});

test('parseExif decodes UTF-8 strings', () => {
  const value = new TextEncoder().encode('写真編集\0');
  assert.deepEqual(parseExif(buildJpegWithEntries([[0x0131, ASCII, value.length, value]])), { Software: '写真編集' });
});

test('parseExif falls back to windows-1252 for strings that are not valid UTF-8', () => {
  const value = new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x21, 0x00]); // "Café!" in windows-1252
  assert.deepEqual(parseExif(buildJpegWithEntries([[0x0131, ASCII, value.length, value]])), { Software: 'Café!' });
});

test('parseExif accepts a Uint8Array and a Buffer', () => {
  const jpeg = buildJpegWithEntries([MAKE]);
  assert.deepEqual(parseExif(new Uint8Array(jpeg)), { Make: 'Canon' });
  assert.deepEqual(parseExif(Buffer.from(jpeg)), { Make: 'Canon' });
});

test('parseExif reads only the range a Uint8Array covers', () => {
  const jpeg = new Uint8Array(buildJpegWithEntries([MAKE]));
  const padded = new Uint8Array(jpeg.length + 200).fill(0x41);
  padded.set(jpeg, 101); // odd offset, with other bytes on both sides
  assert.deepEqual(parseExif(padded.subarray(101, 101 + jpeg.length)), { Make: 'Canon' });

  // The rest of the EXIF segment exists in the buffer, but lies outside the view.
  const truncated = padded.subarray(101, 101 + jpeg.length - 5);
  assert.deepEqual(parseExif(truncated), {});

  assert.throws(() => parseExif(padded.subarray(0, 50)), /Not a valid JPEG file/);
  assert.throws(() => parseExif(padded.subarray(101, 102)), /Not a valid JPEG file/);
});

const SHORT = 3;
const RATIONAL = 5;
const SRATIONAL = 10;

const ascii = (tag: number, text: string): Entry => {
  const value = new TextEncoder().encode(`${text}\0`);
  if (value.length > 4) return [tag, ASCII, value.length, value];
  // Values of up to 4 bytes are stored inline.
  const inline = new Uint8Array(4);
  inline.set(value);
  return [tag, ASCII, value.length, new DataView(inline.buffer).getUint32(0, true)];
};

const rational = (tag: number, numerator: number, denominator: number, type = RATIONAL): Entry => {
  const value = new Uint8Array(8);
  const view = new DataView(value.buffer);
  view.setInt32(0, numerator, true);
  view.setInt32(4, denominator, true);
  return [tag, type, 1, value];
};

test('parseExif reads the author, time offset and sub-second tags', () => {
  const jpeg = buildJpegWithEntries([
    ascii(0x010e, 'Sunset'),
    ascii(0x013b, 'Jane Doe'),
    ascii(0x8298, '(c) Jane Doe'),
    ascii(0x9010, '+09:00'),
    ascii(0x9011, '-03:30'),
    ascii(0x9012, '+00:00'),
    rational(0x9203, -5, 2, SRATIONAL),
    ascii(0x9290, '12'),
    ascii(0x9291, '05'),
    ascii(0x9292, '123456'),
    [0xa001, SHORT, 1, 1],
  ]);
  assert.deepEqual(parseExif(jpeg), {
    ImageDescription: 'Sunset',
    Artist: 'Jane Doe',
    Copyright: '(c) Jane Doe',
    OffsetTime: '+09:00',
    OffsetTimeOriginal: '-03:30',
    OffsetTimeDigitized: '+00:00',
    BrightnessValue: -2.5,
    SubSecTime: '12',
    SubSecTimeOriginal: '05',
    SubSecTimeDigitized: '123456',
    ColorSpace: 1,
  });
});

test('parseExif returns the photographer part of a two-part copyright', () => {
  assert.deepEqual(parseExif(buildJpegWithEntries([ascii(0x8298, 'Photographer\0Editor')])), { Copyright: 'Photographer' });
});

test('parseExif reads the GPS direction, speed and accuracy tags', () => {
  // The GPS IFD follows IFD0: header (8) + count (2) + one entry (12) + next IFD offset (4).
  const gpsOffset = 26;
  const gpsEntries: Entry[] = [
    ascii(0x000c, 'K'),
    rational(0x000d, 105, 10),
    ascii(0x0010, 'T'),
    rational(0x0011, 27050, 100),
    rational(0x001f, 9, 2),
  ];
  const gpsIfd = new Uint8Array(2 + gpsEntries.length * 12 + 4 + 3 * 8);
  const view = new DataView(gpsIfd.buffer);
  view.setUint16(0, gpsEntries.length, true);
  let nextData = 2 + gpsEntries.length * 12 + 4;
  gpsEntries.forEach(([tag, type, count, value], i) => {
    const entry = 2 + i * 12;
    view.setUint16(entry, tag, true);
    view.setUint16(entry + 2, type, true);
    view.setUint32(entry + 4, count, true);
    if (typeof value === 'number') {
      view.setUint32(entry + 8, value, true);
    } else {
      view.setUint32(entry + 8, gpsOffset + nextData, true);
      gpsIfd.set(value, nextData);
      nextData += value.length;
    }
  });

  // The builder places a byte-array value right after IFD0 and points the entry at it.
  assert.deepEqual(parseExif(buildJpegWithEntries([[0x8825, LONG, 1, gpsIfd]])), {
    gps: {
      GPSSpeedRef: 'K',
      GPSSpeed: 10.5,
      GPSImgDirectionRef: 'T',
      GPSImgDirection: 270.5,
      GPSHPositioningError: 4.5,
    },
  });
});
