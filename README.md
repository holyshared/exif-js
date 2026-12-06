# @holyshared/exif-js

[![CI](https://github.com/holyshared/exif-js/actions/workflows/ci.yml/badge.svg)](https://github.com/holyshared/exif-js/actions/workflows/ci.yml)

ブラウザの [`File`](https://developer.mozilla.org/ja/docs/Web/API/File) から、JPEG 画像の EXIF 情報を読み取る TypeScript ライブラリです。外部ライブラリには依存しません。

- `File` / `Blob` を渡すだけで、EXIF を解析した結果が返ります
- IFD0(メーカー・機種など)、Exif(露出・レンズなど)、GPS の主要タグに対応しています
- 型定義付きです。結果のタグ名がエディタで補完されます
- ブラウザと Node.js(`File` / `Blob` がある環境)の両方で動きます

## インストール

npm には未公開です。リポジトリを取得してビルドしてください。

```bash
git clone https://github.com/holyshared/exif-js.git
cd exif-js
pnpm install
pnpm run build
```

ビルド結果は `dist/` に出力されます。

## 使い方

### ファイル選択から EXIF を読む

```ts
import { getExifFromFile } from '@holyshared/exif-js';

const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;

input.addEventListener('change', async () => {
  const file = input.files?.[0];
  if (!file) return;

  const exif = await getExifFromFile(file);
  if (!exif) {
    console.log('EXIF がありません');
    return;
  }

  console.log(exif.Make, exif.Model); // 例: "Apple" "iPhone 15"
  console.log(exif.DateTimeOriginal); // 例: "2026:05:01 10:23:45"
});
```

### GPS 座標を 10 進数の度に変換する

GPS の緯度・経度は `[度, 分, 秒]` の配列で入っています。`gpsToDecimal` を使うと、地図などで扱いやすい 10 進数の度に変換できます。

```ts
import { getExifFromFile, gpsToDecimal } from '@holyshared/exif-js';

const exif = await getExifFromFile(file);
const gps = exif?.gps;

if (Array.isArray(gps?.GPSLatitude) && typeof gps.GPSLatitudeRef === 'string') {
  const latitude = gpsToDecimal(gps.GPSLatitude, gps.GPSLatitudeRef);
  console.log(latitude); // 例: 35.6 (南緯なら負の値)
}
```

## デモ

ブラウザで画像を選び、読み取った EXIF を確認できるデモページがあります。

```bash
pnpm install
pnpm run demo
```

表示された URL を開き、JPEG 画像を選ぶかドロップしてください。「サンプル画像で試す」ボタンを押すと、EXIF と GPS 情報を埋め込んだサンプル画像(`demo/public/sample.jpg`)で試せます。画像はブラウザの中だけで処理され、どこにも送信されません。

`pnpm run demo:build` を実行すると、静的ファイルとして `demo/dist/` に出力します。

## API

### `getExifFromFile(file: Blob): Promise<ExifData | null>`

`File`(または `Blob`)を読み込んで、EXIF 情報を返します。

- EXIF がない JPEG の場合は `null` を返します
- JPEG 以外のデータを渡すと、`Error('Not a valid JPEG file')` で失敗します

### `parseExif(buffer: ArrayBuffer): ExifData | null`

JPEG の `ArrayBuffer` を直接解析します。`getExifFromFile` と同じ結果を同期的に返します。

### `gpsToDecimal(dms: readonly number[], ref: string): number`

`[度, 分, 秒]` と方角(`'N'` / `'S'` / `'E'` / `'W'`)を、符号付きの 10 進数の度に変換します。`'S'` と `'W'` の場合は負の値になります。

### 戻り値の型

```ts
type ExifValue = string | number | number[];

type ExifData = Partial<Record<ExifTagName, ExifValue>> & {
  gps?: Partial<Record<GpsTagName, ExifValue>>;
};
```

画像に含まれていたタグだけが、タグ名をキーにして入ります。分数(RATIONAL)は計算済みの数値になり(例: `ExposureTime` が `1/200` なら `0.005`)、複数の値を持つタグは配列になります。

値の型は、画像に書き込まれている型に従います。壊れたファイルでは想定と違う型が入ることがあるので、使う前に `typeof` や `Array.isArray` で確認してください。

## 対応しているタグ

| 区分 | タグ |
| --- | --- |
| IFD0 | `Make`, `Model`, `Orientation`, `XResolution`, `YResolution`, `ResolutionUnit`, `Software`, `DateTime` |
| Exif | `ExposureTime`, `FNumber`, `ExposureProgram`, `ISOSpeedRatings`, `DateTimeOriginal`, `DateTimeDigitized`, `ShutterSpeedValue`, `ApertureValue`, `ExposureBiasValue`, `MaxApertureValue`, `SubjectDistance`, `MeteringMode`, `LightSource`, `Flash`, `FocalLength`, `PixelXDimension`, `PixelYDimension`, `ExposureMode`, `WhiteBalance`, `DigitalZoomRatio`, `FocalLengthIn35mmFilm`, `SceneCaptureType`, `LensSpecification`, `LensMake`, `LensModel` |
| GPS(`gps` の中) | `GPSVersionID`, `GPSLatitudeRef`, `GPSLatitude`, `GPSLongitudeRef`, `GPSLongitude`, `GPSAltitudeRef`, `GPSAltitude`, `GPSTimeStamp`, `GPSDateStamp` |

この表にないタグは結果に含まれません。

## 制限事項

- 対応している画像形式は JPEG のみです。PNG・HEIC・WebP などは扱えません
- サムネイル画像(IFD1)や MakerNote は読みません
- `Orientation` などの値は、EXIF に書かれている数値のまま返します(画像の回転などは行いません)

## 開発

Node.js(バージョンは `.node-version` を参照)と pnpm が必要です。

```bash
pnpm install
pnpm test           # テスト
pnpm run typecheck  # 型チェック
pnpm run build      # dist/ にビルド
pnpm run demo       # デモを起動
```

テストは `.ts` のまま、Node.js の型除去機能で実行します。

## ライセンス

[MIT](LICENSE)
