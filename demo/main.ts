import {
  getExifFromFile,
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
    title: '基本情報',
    tags: [
      'Make', 'Model', 'LensMake', 'LensModel', 'Software',
      'DateTimeOriginal', 'DateTimeDigitized', 'DateTime',
      'PixelXDimension', 'PixelYDimension', 'Orientation',
      'XResolution', 'YResolution', 'ResolutionUnit',
    ],
  },
  {
    title: '撮影設定',
    tags: [
      'ExposureTime', 'FNumber', 'ISOSpeedRatings', 'FocalLength', 'FocalLengthIn35mmFilm',
      'ExposureProgram', 'ExposureMode', 'ExposureBiasValue', 'ShutterSpeedValue',
      'ApertureValue', 'MaxApertureValue', 'MeteringMode', 'LightSource', 'Flash',
      'WhiteBalance', 'SceneCaptureType', 'DigitalZoomRatio', 'SubjectDistance', 'LensSpecification',
    ],
  },
];

const GPS_TAGS: GpsTagName[] = [
  'GPSLatitude', 'GPSLongitude', 'GPSAltitude', 'GPSDateStamp', 'GPSTimeStamp', 'GPSVersionID',
];

const LABELS: Record<TagName, string> = {
  Make: 'メーカー',
  Model: '機種',
  Orientation: '向き',
  XResolution: '水平解像度',
  YResolution: '垂直解像度',
  ResolutionUnit: '解像度の単位',
  Software: 'ソフトウェア',
  DateTime: '更新日時',
  ExposureTime: '露出時間',
  FNumber: 'F 値',
  ExposureProgram: '露出プログラム',
  ISOSpeedRatings: 'ISO 感度',
  DateTimeOriginal: '撮影日時',
  DateTimeDigitized: 'デジタル化日時',
  ShutterSpeedValue: 'シャッタースピード(APEX)',
  ApertureValue: '絞り値(APEX)',
  ExposureBiasValue: '露出補正',
  MaxApertureValue: '開放 F 値(APEX)',
  SubjectDistance: '被写体距離',
  MeteringMode: '測光方式',
  LightSource: '光源',
  Flash: 'フラッシュ',
  FocalLength: '焦点距離',
  PixelXDimension: '画像の幅',
  PixelYDimension: '画像の高さ',
  ExposureMode: '露出モード',
  WhiteBalance: 'ホワイトバランス',
  DigitalZoomRatio: 'デジタルズーム倍率',
  FocalLengthIn35mmFilm: '焦点距離(35mm 換算)',
  SceneCaptureType: '撮影シーン',
  LensSpecification: 'レンズ仕様',
  LensMake: 'レンズメーカー',
  LensModel: 'レンズ',
  GPSVersionID: 'GPS バージョン',
  GPSLatitudeRef: '緯度の方角',
  GPSLatitude: '緯度',
  GPSLongitudeRef: '経度の方角',
  GPSLongitude: '経度',
  GPSAltitudeRef: '高度の基準',
  GPSAltitude: '高度',
  GPSTimeStamp: 'GPS 時刻(UTC)',
  GPSDateStamp: 'GPS 日付',
};

const ENUMS: Partial<Record<TagName, Record<number, string>>> = {
  Orientation: {
    1: '標準', 2: '左右反転', 3: '180° 回転', 4: '上下反転',
    5: '左右反転 + 270° 回転', 6: '90° 回転', 7: '左右反転 + 90° 回転', 8: '270° 回転',
  },
  ResolutionUnit: { 1: 'なし', 2: 'インチ', 3: 'センチメートル' },
  ExposureProgram: {
    0: '未定義', 1: 'マニュアル', 2: 'ノーマルプログラム', 3: '絞り優先', 4: 'シャッター優先',
    5: 'クリエイティブ', 6: 'アクション', 7: 'ポートレート', 8: '風景',
  },
  MeteringMode: {
    0: '不明', 1: '平均', 2: '中央重点', 3: 'スポット', 4: 'マルチスポット', 5: '分割', 6: '部分', 255: 'その他',
  },
  LightSource: { 0: '不明', 1: '昼光', 2: '蛍光灯', 3: 'タングステン', 4: 'フラッシュ', 9: '晴天', 10: '曇天', 11: '日陰' },
  ExposureMode: { 0: '自動', 1: 'マニュアル', 2: 'オートブラケット' },
  WhiteBalance: { 0: '自動', 1: 'マニュアル' },
  SceneCaptureType: { 0: '標準', 1: '風景', 2: '人物', 3: '夜景' },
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
    return label ? `${label}(${value})` : String(value);
  }

  if (typeof value === 'number') {
    switch (tag) {
      case 'ExposureTime':
        return value > 0 && value < 1 ? `1/${Math.round(1 / value)} 秒` : `${round(value)} 秒`;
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
        return `${value & 1 ? '発光' : '発光なし'}(${value})`;
      case 'GPSAltitude':
        // Ref 1 means below sea level.
        return `${gps?.GPSAltitudeRef === 1 ? '-' : ''}${round(value, 1)} m`;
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
  const section = renderTable('位置情報(GPS)', pick(gps, GPS_TAGS), gps);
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
    const th = el('th', '10 進数の座標');
    th.scope = 'row';
    th.append(el('code', 'gpsToDecimal()'));
    tr.append(th, el('td', `${lat.toFixed(6)}, ${lng.toFixed(6)}`));
    table.append(tr);

    const link = el('a', 'OpenStreetMap で場所を開く');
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
  setStatus('読み取り中…');

  let exif: ExifData | null;
  try {
    exif = await getExifFromFile(file);
  } catch (error) {
    result.hidden = true;
    const message = error instanceof Error ? error.message : String(error);
    setStatus(
      message === 'Not a valid JPEG file'
        ? `「${name}」は JPEG 画像ではないため読み取れません。`
        : `「${name}」を読み取れませんでした(${message})。ファイルが壊れている可能性があります。`,
      true,
    );
    return;
  }

  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  previewImage.src = previewUrl;
  previewCaption.textContent = `${name}(${(file.size / 1024).toFixed(1)} KB)`;

  groupsContainer.replaceChildren();
  rawJson.textContent = JSON.stringify(exif, null, 2);
  result.hidden = false;

  if (!exif) {
    setStatus(`「${name}」には EXIF 情報がありません。`);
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

  setStatus(`「${name}」から ${countTags(exif)} 個のタグを読み取りました。`);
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
    setStatus(`サンプル画像を取得できませんでした(${error instanceof Error ? error.message : error})。`, true);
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
