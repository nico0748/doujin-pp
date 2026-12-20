// ============================================================
// グレースケール化・縮小・2 値化
//
// 会場マップは「白地に黒線と文字」が基本なので、暗い画素を「インク」（線・文字・机）
// として 1 に、明るい画素を 0 にする。
// ============================================================

import type { BinaryImage, RgbaImage } from './types';

export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** RGBA → 輝度（ITU-R BT.601）。透明な画素は白として扱う。 */
export function toGrayscale(img: RgbaImage): GrayImage {
  const { width, height, data } = img;
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const a = data[p + 3] / 255;
    const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    out[i] = Math.round(lum * a + 255 * (1 - a));
  }
  return { width, height, data: out };
}

/**
 * 面積平均で縮小する。長辺が maxDimension 以下ならそのまま返す。
 * 線の太さが 1px を割ると途切れるので、ニアレストではなく面積平均にして
 * 細い線を「薄いグレー」として残す（その後の閾値処理で拾える）。
 */
export function downscaleGray(img: GrayImage, maxDimension: number): { image: GrayImage; scale: number } {
  const longSide = Math.max(img.width, img.height);
  if (longSide <= maxDimension) return { image: img, scale: 1 };
  const scale = maxDimension / longSide;
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const out = new Uint8Array(w * h);
  const sx = img.width / w;
  const sy = img.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let sum = 0;
      let min = 255;
      for (let yy = y0; yy < y1; yy++) {
        const row = yy * img.width;
        for (let xx = x0; xx < x1; xx++) {
          const v = img.data[row + xx];
          sum += v;
          if (v < min) min = v;
        }
      }
      const mean = sum / ((y1 - y0) * (x1 - x0));
      // 平均だけだと細線が背景に溶けるので、最小値（最も暗い画素）側に寄せる。
      out[y * w + x] = Math.round((mean + min) / 2);
    }
  }
  return { image: { width: w, height: h, data: out }, scale: w / img.width };
}

/** 大津の方法でクラス間分散が最大になる閾値を返す（0〜255）。 */
export function otsuThreshold(gray: GrayImage): number {
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.data.length; i++) hist[gray.data[i]]++;
  const total = gray.data.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let best = 0;
  let bestT = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      bestT = t;
    }
  }
  return bestT;
}

/** 大域閾値で 2 値化する。輝度が閾値以下の画素をインク（1）にする。 */
export function binarizeGlobal(gray: GrayImage, threshold: number): BinaryImage {
  const out = new Uint8Array(gray.data.length);
  for (let i = 0; i < out.length; i++) out[i] = gray.data[i] <= threshold ? 1 : 0;
  return { width: gray.width, height: gray.height, data: out };
}

/**
 * Sauvola 法による局所閾値の 2 値化。
 *   T(x, y) = m(x, y) * (1 + k * (s(x, y) / R - 1))
 * m, s は窓内の平均と標準偏差。積分画像を使うので窓の大きさによらず O(N)。
 * 写真やスキャンで照明ムラがあるマップ向け。
 */
export function binarizeSauvola(
  gray: GrayImage,
  window = 25,
  k = 0.2,
  r = 128,
): BinaryImage {
  const { width: w, height: h, data } = gray;
  const iw = w + 1;
  const sum = new Float64Array(iw * (h + 1));
  const sq = new Float64Array(iw * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    let rowSq = 0;
    for (let x = 0; x < w; x++) {
      const v = data[y * w + x];
      rowSum += v;
      rowSq += v * v;
      const idx = (y + 1) * iw + (x + 1);
      sum[idx] = sum[idx - iw] + rowSum;
      sq[idx] = sq[idx - iw] + rowSq;
    }
  }
  const half = Math.max(1, Math.floor(window / 2));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(h, y + half + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(w, x + half + 1);
      const n = (y1 - y0) * (x1 - x0);
      const a = y0 * iw + x0;
      const b = y0 * iw + x1;
      const c = y1 * iw + x0;
      const d = y1 * iw + x1;
      const s1 = sum[d] - sum[b] - sum[c] + sum[a];
      const s2 = sq[d] - sq[b] - sq[c] + sq[a];
      const mean = s1 / n;
      const variance = Math.max(0, s2 / n - mean * mean);
      const t = mean * (1 + k * (Math.sqrt(variance) / r - 1));
      out[y * w + x] = data[y * w + x] <= t ? 1 : 0;
    }
  }
  return { width: w, height: h, data: out };
}
