import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getExifFromFile, parseExif, gpsToDecimal } from '../src/index.ts';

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

test('getExifFromFile parses a File built from the same bytes', async () => {
  const jpeg = buildJpegWithExif();
  const file = new File([jpeg], 'photo.jpg', { type: 'image/jpeg' });

  const exif = await getExifFromFile(file);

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
