import {
  readExif,
  gpsToDecimal,
  type ExifData,
  type ExifTagName,
  type ExifValue,
  type GpsData,
  type GpsTagName,
} from '../src/index.ts';

type TagName = ExifTagName | GpsTagName;

interface Group {
  title: string;
  tags: ExifTagName[];
}

const GROUPS: Group[] = [
  {
    title: 'Basic information',
    tags: [
      'Make', 'Model', 'LensMake', 'LensModel', 'Software',
      'ImageDescription', 'Artist', 'Copyright',
      'DateTimeOriginal', 'SubSecTimeOriginal', 'OffsetTimeOriginal',
      'DateTimeDigitized', 'SubSecTimeDigitized', 'OffsetTimeDigitized',
      'DateTime', 'SubSecTime', 'OffsetTime',
      'PixelXDimension', 'PixelYDimension', 'Orientation',
      'XResolution', 'YResolution', 'ResolutionUnit', 'ColorSpace',
    ],
  },
  {
    title: 'Shooting settings',
    tags: [
      'ExposureTime', 'FNumber', 'ISOSpeedRatings', 'FocalLength', 'FocalLengthIn35mmFilm',
      'ExposureProgram', 'ExposureMode', 'ExposureBiasValue', 'ShutterSpeedValue',
      'ApertureValue', 'MaxApertureValue', 'BrightnessValue', 'MeteringMode', 'LightSource', 'Flash',
      'WhiteBalance', 'SceneCaptureType', 'DigitalZoomRatio', 'SubjectDistance', 'LensSpecification',
    ],
  },
];

const GPS_TAGS: GpsTagName[] = [
  'GPSLatitude', 'GPSLongitude', 'GPSAltitude', 'GPSHPositioningError', 'GPSImgDirection', 'GPSSpeed',
  'GPSDateStamp', 'GPSTimeStamp', 'GPSVersionID',
];

const LABELS: Record<TagName, string> = {
  Make: 'Make',
  Model: 'Model',
  Orientation: 'Orientation',
  XResolution: 'Horizontal resolution',
  YResolution: 'Vertical resolution',
  ResolutionUnit: 'Resolution unit',
  Software: 'Software',
  DateTime: 'Modified',
  ExposureTime: 'Exposure time',
  FNumber: 'F-number',
  ExposureProgram: 'Exposure program',
  ISOSpeedRatings: 'ISO speed',
  DateTimeOriginal: 'Date taken',
  DateTimeDigitized: 'Date digitized',
  ShutterSpeedValue: 'Shutter speed (APEX)',
  ApertureValue: 'Aperture (APEX)',
  ExposureBiasValue: 'Exposure compensation',
  MaxApertureValue: 'Max aperture (APEX)',
  SubjectDistance: 'Subject distance',
  MeteringMode: 'Metering mode',
  LightSource: 'Light source',
  Flash: 'Flash',
  FocalLength: 'Focal length',
  PixelXDimension: 'Image width',
  PixelYDimension: 'Image height',
  ExposureMode: 'Exposure mode',
  WhiteBalance: 'White balance',
  DigitalZoomRatio: 'Digital zoom ratio',
  FocalLengthIn35mmFilm: 'Focal length (35mm equivalent)',
  SceneCaptureType: 'Scene type',
  LensSpecification: 'Lens specification',
  LensMake: 'Lens make',
  LensModel: 'Lens',
  ImageDescription: 'Description',
  Artist: 'Artist',
  Copyright: 'Copyright',
  OffsetTime: 'Modified (UTC offset)',
  OffsetTimeOriginal: 'Date taken (UTC offset)',
  OffsetTimeDigitized: 'Date digitized (UTC offset)',
  SubSecTime: 'Modified (fractional seconds)',
  SubSecTimeOriginal: 'Date taken (fractional seconds)',
  SubSecTimeDigitized: 'Date digitized (fractional seconds)',
  BrightnessValue: 'Brightness (APEX)',
  ColorSpace: 'Color space',
  GPSVersionID: 'GPS version',
  GPSLatitudeRef: 'Latitude direction',
  GPSLatitude: 'Latitude',
  GPSLongitudeRef: 'Longitude direction',
  GPSLongitude: 'Longitude',
  GPSAltitudeRef: 'Altitude reference',
  GPSAltitude: 'Altitude',
  GPSTimeStamp: 'GPS time (UTC)',
  GPSDateStamp: 'GPS date',
  GPSHPositioningError: 'Horizontal positioning error',
  GPSImgDirectionRef: 'Image direction reference',
  GPSImgDirection: 'Image direction',
  GPSSpeedRef: 'Speed unit',
  GPSSpeed: 'Speed',
};

const ENUMS: Partial<Record<TagName, Record<number, string>>> = {
  Orientation: {
    1: 'Normal', 2: 'Mirrored horizontally', 3: 'Rotated 180°', 4: 'Mirrored vertically',
    5: 'Mirrored horizontally + rotated 270°', 6: 'Rotated 90°', 7: 'Mirrored horizontally + rotated 90°', 8: 'Rotated 270°',
  },
  ResolutionUnit: { 1: 'None', 2: 'Inches', 3: 'Centimeters' },
  ExposureProgram: {
    0: 'Not defined', 1: 'Manual', 2: 'Normal program', 3: 'Aperture priority', 4: 'Shutter priority',
    5: 'Creative', 6: 'Action', 7: 'Portrait', 8: 'Landscape',
  },
  MeteringMode: {
    0: 'Unknown', 1: 'Average', 2: 'Center-weighted average', 3: 'Spot', 4: 'Multi-spot', 5: 'Pattern', 6: 'Partial', 255: 'Other',
  },
  LightSource: { 0: 'Unknown', 1: 'Daylight', 2: 'Fluorescent', 3: 'Tungsten', 4: 'Flash', 9: 'Fine weather', 10: 'Cloudy', 11: 'Shade' },
  ExposureMode: { 0: 'Auto', 1: 'Manual', 2: 'Auto bracket' },
  WhiteBalance: { 0: 'Auto', 1: 'Manual' },
  ColorSpace: { 1: 'sRGB', 65535: 'Uncalibrated' },
  SceneCaptureType: { 0: 'Standard', 1: 'Landscape', 2: 'Portrait', 3: 'Night scene' },
};

const round = (value: number, digits = 4): string => String(Number(value.toFixed(digits)));

function formatDms(value: ExifValue, ref: ExifValue | undefined): string {
  if (!Array.isArray(value)) return String(value);
  const [d = 0, m = 0, s = 0] = value;
  return `${round(d)}° ${round(m)}′ ${round(s, 2)}″ ${typeof ref === 'string' ? ref : ''}`.trim();
}

function formatValue(tag: TagName, value: ExifValue, gps: GpsData | undefined): string {
  const enumLabels = ENUMS[tag];
  if (enumLabels && typeof value === 'number') {
    const label = enumLabels[value];
    return label ? `${label} (${value})` : String(value);
  }

  if (typeof value === 'number') {
    switch (tag) {
      case 'ExposureTime':
        return value > 0 && value < 1 ? `1/${Math.round(1 / value)} s` : `${round(value)} s`;
      case 'FNumber':
        return `f/${round(value, 1)}`;
      case 'FocalLength':
      case 'FocalLengthIn35mmFilm':
        return `${round(value, 1)} mm`;
      case 'ExposureBiasValue':
        return `${value > 0 ? '+' : ''}${round(value, 2)} EV`;
      case 'SubjectDistance':
        return `${round(value, 2)} m`;
      case 'PixelXDimension':
      case 'PixelYDimension':
        return `${value} px`;
      case 'Flash':
        return `${value & 1 ? 'Fired' : 'Did not fire'} (${value})`;
      case 'GPSAltitude':
        // Ref 1 means below sea level.
        return `${gps?.GPSAltitudeRef === 1 ? '-' : ''}${round(value, 1)} m`;
      case 'GPSHPositioningError':
        return `${round(value, 1)} m`;
      case 'GPSImgDirection': {
        const north = { T: ' (true north)', M: ' (magnetic north)' }[String(gps?.GPSImgDirectionRef)] ?? '';
        return `${round(value, 1)}°${north}`;
      }
      case 'GPSSpeed': {
        const unit = { K: ' km/h', M: ' mph', N: ' knots' }[String(gps?.GPSSpeedRef)] ?? '';
        return `${round(value, 1)}${unit}`;
      }
      default:
        return round(value);
    }
  }

  if (typeof value === 'string') {
    // EXIF dates are "YYYY:MM:DD HH:MM:SS"; show the date part with slashes.
    if (/^\d{4}:\d{2}:\d{2}/.test(value)) return value.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1/$2/$3');
    return value;
  }

  switch (tag) {
    case 'GPSLatitude':
      return formatDms(value, gps?.GPSLatitudeRef);
    case 'GPSLongitude':
      return formatDms(value, gps?.GPSLongitudeRef);
    case 'GPSTimeStamp':
      return value.map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
    case 'GPSVersionID':
      return value.join('.');
    default:
      return value.map((v) => round(v)).join(', ');
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderTable(
  title: string,
  rows: Array<[TagName, ExifValue]>,
  gps: GpsData | undefined,
): HTMLElement | null {
  if (rows.length === 0) return null;

  const section = el('section');
  section.className = 'group';
  section.append(el('h2', title));

  const table = el('table');
  for (const [tag, value] of rows) {
    const tr = el('tr');
    const th = el('th', LABELS[tag]);
    th.scope = 'row';
    th.append(el('code', tag));
    tr.append(th, el('td', formatValue(tag, value, gps)));
    table.append(tr);
  }
  section.append(table);
  return section;
}

function pick<T extends string>(source: Partial<Record<T, ExifValue>>, tags: T[]): Array<[T, ExifValue]> {
  const rows: Array<[T, ExifValue]> = [];
  for (const tag of tags) {
    const value = source[tag];
    if (value !== undefined) rows.push([tag, value]);
  }
  return rows;
}

function renderGps(gps: GpsData): HTMLElement | null {
  const section = renderTable('Location (GPS)', pick(gps, GPS_TAGS), gps);
  if (!section) return null;

  const { GPSLatitude, GPSLatitudeRef, GPSLongitude, GPSLongitudeRef } = gps;
  if (
    Array.isArray(GPSLatitude) && typeof GPSLatitudeRef === 'string' &&
    Array.isArray(GPSLongitude) && typeof GPSLongitudeRef === 'string'
  ) {
    const lat = gpsToDecimal(GPSLatitude, GPSLatitudeRef);
    const lng = gpsToDecimal(GPSLongitude, GPSLongitudeRef);

    const table = section.querySelector('table')!;
    const tr = el('tr');
    const th = el('th', 'Decimal coordinates');
    th.scope = 'row';
    th.append(el('code', 'gpsToDecimal()'));
    tr.append(th, el('td', `${lat.toFixed(6)}, ${lng.toFixed(6)}`));
    table.append(tr);

    const link = el('a', 'Open location in OpenStreetMap');
    link.className = 'map-link';
    link.href = `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=16/${lat.toFixed(6)}/${lng.toFixed(6)}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    section.append(link);
  }

  return section;
}

function countTags(exif: ExifData): number {
  const { gps, ...rest } = exif;
  return Object.keys(rest).length + (gps ? Object.keys(gps).length : 0);
}

const dropZone = document.querySelector<HTMLDivElement>('#drop')!;
const fileInput = document.querySelector<HTMLInputElement>('#file-input')!;
const sampleButton = document.querySelector<HTMLButtonElement>('#sample-button')!;
const statusLine = document.querySelector<HTMLParagraphElement>('#status')!;
const result = document.querySelector<HTMLDivElement>('#result')!;
const previewImage = document.querySelector<HTMLImageElement>('#preview-image')!;
const previewCaption = document.querySelector<HTMLElement>('#preview-caption')!;
const groupsContainer = document.querySelector<HTMLDivElement>('#groups')!;
const rawJson = document.querySelector<HTMLPreElement>('#raw-json')!;

let previewUrl: string | null = null;

function setStatus(message: string, isError = false): void {
  statusLine.textContent = message;
  statusLine.classList.toggle('error', isError);
}

async function showExif(file: Blob, name: string): Promise<void> {
  setStatus('Reading…');

  let exif: ExifData | null;
  try {
    exif = await readExif(file);
  } catch (error) {
    result.hidden = true;
    const message = error instanceof Error ? error.message : String(error);
    setStatus(
      message === 'Not a valid JPEG file'
        ? `Cannot read "${name}" because it is not a JPEG image.`
        : `Could not read "${name}" (${message}). The file may be corrupted.`,
      true,
    );
    return;
  }

  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  previewImage.src = previewUrl;
  previewCaption.textContent = `${name} (${(file.size / 1024).toFixed(1)} KB)`;

  groupsContainer.replaceChildren();
  rawJson.textContent = JSON.stringify(exif, null, 2);
  result.hidden = false;

  if (!exif) {
    setStatus(`"${name}" has no EXIF data.`);
    return;
  }

  for (const group of GROUPS) {
    const section = renderTable(group.title, pick(exif, group.tags), exif.gps);
    if (section) groupsContainer.append(section);
  }
  if (exif.gps) {
    const section = renderGps(exif.gps);
    if (section) groupsContainer.append(section);
  }

  setStatus(`Read ${countTags(exif)} tags from "${name}".`);
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void showExif(file, file.name);
  fileInput.value = '';
});

sampleButton.addEventListener('click', async () => {
  try {
    const response = await fetch('sample.jpg');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await showExif(await response.blob(), 'sample.jpg');
  } catch (error) {
    setStatus(`Could not load the sample image (${error instanceof Error ? error.message : error}).`, true);
  }
});

dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropZone.classList.add('dragging');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragging'));
dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('dragging');
  const file = event.dataTransfer?.files[0];
  if (file) void showExif(file, file.name);
});
