# @holyshared/exif-js

[![CI](https://github.com/holyshared/exif-js/actions/workflows/ci.yml/badge.svg)](https://github.com/holyshared/exif-js/actions/workflows/ci.yml)

A TypeScript library that reads EXIF data from JPEG images, in browsers and Node.js. It has no external dependencies.

- Pass a [`File`](https://developer.mozilla.org/en-US/docs/Web/API/File), `Blob`, `ArrayBuffer`, `Uint8Array` or Node.js `Buffer` and get the parsed EXIF data back
- Supports the main IFD0 (make, model, copyright, etc.), Exif (exposure, lens, time zone, etc.), and GPS tags
- Ships with type definitions, so tag names in the result are autocompleted in your editor

## Installation

```bash
npm install @holyshared/exif-js
```

The package is published as ES modules only.

## Usage

### Read EXIF from a selected file

```ts
import { readExif } from '@holyshared/exif-js';

const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;

input.addEventListener('change', async () => {
  const file = input.files?.[0];
  if (!file) return;

  const exif = await readExif(file);
  if (!exif) {
    console.log('No EXIF data');
    return;
  }

  console.log(exif.Make, exif.Model); // e.g. "Apple" "iPhone 15"
  console.log(exif.DateTimeOriginal); // e.g. "2026:05:01 10:23:45"
});
```

### Read EXIF from a file in Node.js

Pass a `Buffer` directly to `parseExif`. There is no need to take its `.buffer`.

```ts
import { readFile } from 'node:fs/promises';
import { parseExif } from '@holyshared/exif-js';

const exif = parseExif(await readFile('photo.jpg'));
```

### Get the exact time a photo was taken

`DateTimeOriginal` has no time zone. When the image also has `OffsetTimeOriginal`, combine the two to get a `Date`.

```ts
const { DateTimeOriginal: taken, OffsetTimeOriginal: offset } = exif;

if (typeof taken === 'string' && typeof offset === 'string') {
  // "2026:05:01 10:23:45" and "+09:00" -> "2026-05-01T10:23:45+09:00"
  const [date = '', time = ''] = taken.split(' ');
  const takenAt = new Date(`${date.replaceAll(':', '-')}T${time}${offset}`);
  console.log(takenAt.toISOString()); // e.g. "2026-05-01T01:23:45.000Z"
}
```

### Convert GPS coordinates to decimal degrees

GPS latitude and longitude are stored as `[degrees, minutes, seconds]` arrays. Use `gpsToDecimal` to convert them to decimal degrees, which are easier to use with maps.

```ts
import { readExif, gpsToDecimal } from '@holyshared/exif-js';

const exif = await readExif(file);
const gps = exif?.gps;

if (Array.isArray(gps?.GPSLatitude) && typeof gps.GPSLatitudeRef === 'string') {
  const latitude = gpsToDecimal(gps.GPSLatitude, gps.GPSLatitudeRef);
  console.log(latitude); // e.g. 35.6 (negative for southern latitudes)
}
```

## Demo

A demo page lets you pick an image in the browser and inspect the EXIF data read from it.

```bash
pnpm install
pnpm run demo
```

Open the URL shown, then choose or drop a JPEG image. Click "Try the sample image" to use a sample image with embedded EXIF and GPS data (`demo/public/sample.jpg`). Images are processed entirely in the browser and are never uploaded anywhere.

Run `pnpm run demo:build` to output the demo as static files to `demo/dist/`.

## API

### `readExif(blob: Blob): Promise<ExifData | null>`

Reads a `Blob` (such as a `File`) and returns its EXIF data.

- Returns `null` for a JPEG without EXIF data
- Rejects with `Error('Not a valid JPEG file')` when given non-JPEG data
- Rejects with an error when the EXIF header itself is corrupted, such as `Error('Invalid TIFF byte order marker')`

### `parseExif(data: ArrayBuffer | Uint8Array): ExifData | null`

Parses JPEG bytes directly, from an `ArrayBuffer` or a `Uint8Array` (including a Node.js `Buffer`). Returns the same result as `readExif`, synchronously, and throws in the cases where `readExif` rejects.

### `gpsToDecimal(dms: readonly number[], ref: string): number`

Converts `[degrees, minutes, seconds]` and a direction (`'N'` / `'S'` / `'E'` / `'W'`) to signed decimal degrees. `'S'` and `'W'` produce negative values.

### Return type

```ts
type ExifValue = string | number | number[];

type ExifData = Partial<Record<ExifTagName, ExifValue>> & {
  gps?: Partial<Record<GpsTagName, ExifValue>>;
};
```

Only the tags present in the image are included, keyed by tag name. Fractions (RATIONAL) are converted to numbers (e.g. an `ExposureTime` of `1/200` becomes `0.005`), and tags with multiple values become arrays. A fraction with a denominator of 0 becomes `0`.

Corrupted tags whose value lies outside the EXIF segment are skipped, and the remaining tags are still returned. Strings are decoded as UTF-8, falling back to windows-1252 when they are not valid UTF-8.

`OffsetTime*` holds the UTC offset of the matching `DateTime*` tag (e.g. `"+09:00"`). `SubSecTime*` holds its fractional seconds as a string of digits, so `"05"` means 0.05 seconds. If `Copyright` holds separate photographer and editor notices, only the photographer's is returned.

Value types follow the types written in the image. A corrupted file may contain unexpected types, so check with `typeof` or `Array.isArray` before using a value.

## Supported tags

| Group | Tags |
| --- | --- |
| IFD0 | `ImageDescription`, `Make`, `Model`, `Orientation`, `XResolution`, `YResolution`, `ResolutionUnit`, `Software`, `DateTime`, `Artist`, `Copyright` |
| Exif | `ExposureTime`, `FNumber`, `ExposureProgram`, `ISOSpeedRatings`, `DateTimeOriginal`, `DateTimeDigitized`, `OffsetTime`, `OffsetTimeOriginal`, `OffsetTimeDigitized`, `SubSecTime`, `SubSecTimeOriginal`, `SubSecTimeDigitized`, `ShutterSpeedValue`, `ApertureValue`, `BrightnessValue`, `ExposureBiasValue`, `MaxApertureValue`, `SubjectDistance`, `MeteringMode`, `LightSource`, `Flash`, `FocalLength`, `ColorSpace`, `PixelXDimension`, `PixelYDimension`, `ExposureMode`, `WhiteBalance`, `DigitalZoomRatio`, `FocalLengthIn35mmFilm`, `SceneCaptureType`, `LensSpecification`, `LensMake`, `LensModel` |
| GPS (under `gps`) | `GPSVersionID`, `GPSLatitudeRef`, `GPSLatitude`, `GPSLongitudeRef`, `GPSLongitude`, `GPSAltitudeRef`, `GPSAltitude`, `GPSTimeStamp`, `GPSSpeedRef`, `GPSSpeed`, `GPSImgDirectionRef`, `GPSImgDirection`, `GPSDateStamp`, `GPSHPositioningError` |

Tags not listed here are not included in the result.

## Limitations

- Only JPEG is supported. PNG, HEIC, WebP and other formats are not
- `readExif` loads the whole file into memory
- The thumbnail image (IFD1) and MakerNote are not read
- Values such as `Orientation` are returned as the raw numbers stored in EXIF (images are not rotated)

## Development

Requires Node.js (see `.node-version` for the version) and pnpm.

```bash
pnpm install
pnpm test           # run tests
pnpm run typecheck  # type check
pnpm run build      # build to dist/
pnpm run demo       # start the demo
```

Tests run directly from `.ts` files using Node.js type stripping.

## License

[MIT](LICENSE)
