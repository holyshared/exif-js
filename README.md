# @holyshared/exif-js

[![CI](https://github.com/holyshared/exif-js/actions/workflows/ci.yml/badge.svg)](https://github.com/holyshared/exif-js/actions/workflows/ci.yml)

A TypeScript library that reads EXIF data from JPEG images in a browser [`File`](https://developer.mozilla.org/en-US/docs/Web/API/File). It has no external dependencies.

- Pass a `File` or `Blob` and get the parsed EXIF data back
- Supports the main IFD0 (make, model, etc.), Exif (exposure, lens, etc.), and GPS tags
- Ships with type definitions, so tag names in the result are autocompleted in your editor
- Works in both browsers and Node.js (any environment with `File` / `Blob`)

## Installation

The package is not published to npm yet. Clone the repository and build it.

```bash
git clone https://github.com/holyshared/exif-js.git
cd exif-js
pnpm install
pnpm run build
```

The build output goes to `dist/`.

## Usage

### Read EXIF from a selected file

```ts
import { getExifFromFile } from '@holyshared/exif-js';

const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;

input.addEventListener('change', async () => {
  const file = input.files?.[0];
  if (!file) return;

  const exif = await getExifFromFile(file);
  if (!exif) {
    console.log('No EXIF data');
    return;
  }

  console.log(exif.Make, exif.Model); // e.g. "Apple" "iPhone 15"
  console.log(exif.DateTimeOriginal); // e.g. "2026:05:01 10:23:45"
});
```

### Convert GPS coordinates to decimal degrees

GPS latitude and longitude are stored as `[degrees, minutes, seconds]` arrays. Use `gpsToDecimal` to convert them to decimal degrees, which are easier to use with maps.

```ts
import { getExifFromFile, gpsToDecimal } from '@holyshared/exif-js';

const exif = await getExifFromFile(file);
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

### `getExifFromFile(file: Blob): Promise<ExifData | null>`

Reads a `File` (or `Blob`) and returns its EXIF data.

- Returns `null` for a JPEG without EXIF data
- Rejects with `Error('Not a valid JPEG file')` when given non-JPEG data

### `parseExif(buffer: ArrayBuffer): ExifData | null`

Parses a JPEG `ArrayBuffer` directly. Returns the same result as `getExifFromFile`, synchronously.

### `gpsToDecimal(dms: readonly number[], ref: string): number`

Converts `[degrees, minutes, seconds]` and a direction (`'N'` / `'S'` / `'E'` / `'W'`) to signed decimal degrees. `'S'` and `'W'` produce negative values.

### Return type

```ts
type ExifValue = string | number | number[];

type ExifData = Partial<Record<ExifTagName, ExifValue>> & {
  gps?: Partial<Record<GpsTagName, ExifValue>>;
};
```

Only the tags present in the image are included, keyed by tag name. Fractions (RATIONAL) are converted to numbers (e.g. an `ExposureTime` of `1/200` becomes `0.005`), and tags with multiple values become arrays.

Value types follow the types written in the image. A corrupted file may contain unexpected types, so check with `typeof` or `Array.isArray` before using a value.

## Supported tags

| Group | Tags |
| --- | --- |
| IFD0 | `Make`, `Model`, `Orientation`, `XResolution`, `YResolution`, `ResolutionUnit`, `Software`, `DateTime` |
| Exif | `ExposureTime`, `FNumber`, `ExposureProgram`, `ISOSpeedRatings`, `DateTimeOriginal`, `DateTimeDigitized`, `ShutterSpeedValue`, `ApertureValue`, `ExposureBiasValue`, `MaxApertureValue`, `SubjectDistance`, `MeteringMode`, `LightSource`, `Flash`, `FocalLength`, `PixelXDimension`, `PixelYDimension`, `ExposureMode`, `WhiteBalance`, `DigitalZoomRatio`, `FocalLengthIn35mmFilm`, `SceneCaptureType`, `LensSpecification`, `LensMake`, `LensModel` |
| GPS (under `gps`) | `GPSVersionID`, `GPSLatitudeRef`, `GPSLatitude`, `GPSLongitudeRef`, `GPSLongitude`, `GPSAltitudeRef`, `GPSAltitude`, `GPSTimeStamp`, `GPSDateStamp` |

Tags not listed here are not included in the result.

## Limitations

- Only JPEG is supported. PNG, HEIC, WebP and other formats are not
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
