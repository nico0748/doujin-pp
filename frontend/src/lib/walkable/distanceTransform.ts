// ============================================================
// 厳密ユークリッド距離変換（Felzenszwalb & Huttenlocher, 2012）
//
// 各画素から最寄りの「0 の画素」（壁・机）までのユークリッド距離を求める。
// 1 次元の下側包絡線（放物線の集合）を行・列の 2 パスで計算するので O(N)。
// 歩ける画素の値＝そこから壁までの距離＝通路の半幅になる。
// ============================================================

import type { BinaryImage } from './types';

const INF = 1e20;

/** 1 次元の 2 乗距離変換。f はサンプル値（0 か INF）、結果を d に書く。 */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

/**
 * region の 1 の画素について、最寄りの 0 の画素までの距離を返す（0 の画素は 0）。
 * 画像の外側は壁とみなす（会場マップの端を通路として扱わないため）。
 */
export function distanceTransform(region: BinaryImage): Float32Array {
  // 画像の外を壁にするため、1px の枠を足して計算する。
  const w = region.width + 2;
  const h = region.height + 2;
  const grid = new Float64Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inside = x > 0 && y > 0 && x < w - 1 && y < h - 1
        && region.data[(y - 1) * region.width + (x - 1)] === 1;
      grid[y * w + x] = inside ? INF : 0;
    }
  }
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);

  // 列方向
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  // 行方向
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
  }

  const out = new Float32Array(region.width * region.height);
  for (let y = 0; y < region.height; y++) {
    for (let x = 0; x < region.width; x++) {
      out[y * region.width + x] = Math.sqrt(grid[(y + 1) * w + (x + 1)]);
    }
  }
  return out;
}
