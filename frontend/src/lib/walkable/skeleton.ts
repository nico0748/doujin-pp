// ============================================================
// 細線化（Zhang–Suen, 1984）
//
// 歩行領域を 1px 幅の中心線（骨格）まで削る。骨格は通路のほぼ中央を通り、
// 島を囲むループ・通路の交差点を保ったまま画素数が大幅に減るので、
// これをグラフにして経路探索する。
//
// 近傍の番号:
//   P9 P2 P3
//   P8 P1 P4
//   P7 P6 P5
// ============================================================

import type { BinaryImage } from './types';

/**
 * Zhang–Suen 細線化。画素の削除候補を「まだ残っている前景画素」のリストに
 * 絞り、パスごとに詰め直すので、通路幅を W とすると O(N + W·前景) 程度で済む。
 */
export function thin(region: BinaryImage): BinaryImage {
  const { width: w, height: h } = region;
  const img = new Uint8Array(region.data);
  // 画像の縁の画素は近傍を取れないので最初から消しておく（距離変換でも壁扱い）。
  for (let x = 0; x < w; x++) { img[x] = 0; img[(h - 1) * w + x] = 0; }
  for (let y = 0; y < h; y++) { img[y * w] = 0; img[y * w + w - 1] = 0; }

  let fg: number[] = [];
  for (let i = 0; i < img.length; i++) if (img[i]) fg.push(i);

  const toDelete: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      toDelete.length = 0;
      for (const p of fg) {
        const p2 = img[p - w];
        const p3 = img[p - w + 1];
        const p4 = img[p + 1];
        const p5 = img[p + w + 1];
        const p6 = img[p + w];
        const p7 = img[p + w - 1];
        const p8 = img[p - 1];
        const p9 = img[p - w - 1];
        const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (b < 2 || b > 6) continue;
        const a =
          (p2 === 0 && p3 === 1 ? 1 : 0) + (p3 === 0 && p4 === 1 ? 1 : 0) +
          (p4 === 0 && p5 === 1 ? 1 : 0) + (p5 === 0 && p6 === 1 ? 1 : 0) +
          (p6 === 0 && p7 === 1 ? 1 : 0) + (p7 === 0 && p8 === 1 ? 1 : 0) +
          (p8 === 0 && p9 === 1 ? 1 : 0) + (p9 === 0 && p2 === 1 ? 1 : 0);
        if (a !== 1) continue;
        if (pass === 0) {
          if (p2 * p4 * p6 !== 0) continue;
          if (p4 * p6 * p8 !== 0) continue;
        } else {
          if (p2 * p4 * p8 !== 0) continue;
          if (p2 * p6 * p8 !== 0) continue;
        }
        toDelete.push(p);
      }
      if (toDelete.length > 0) {
        changed = true;
        for (const p of toDelete) img[p] = 0;
        fg = fg.filter(p => img[p] === 1);
      }
    }
  }
  return { width: w, height: h, data: img };
}

/** 8 近傍で立っている画素の数 */
export function neighborCount(img: BinaryImage, p: number): number {
  const w = img.width;
  const d = img.data;
  return d[p - w - 1] + d[p - w] + d[p - w + 1] + d[p - 1] + d[p + 1] + d[p + w - 1] + d[p + w] + d[p + w + 1];
}

/**
 * 交差数（crossing number）: 近傍を一周したときの 0→1 の切り替わり回数。
 * 1 = 端点、2 = 線の途中、3 以上 = 分岐点。
 * 単純な近傍数だと階段状の斜め線で分岐と誤判定するので、こちらでノードを判定する。
 */
export function crossingNumber(img: BinaryImage, p: number): number {
  const w = img.width;
  const d = img.data;
  const ring = [d[p - w], d[p - w + 1], d[p + 1], d[p + w + 1], d[p + w], d[p + w - 1], d[p - 1], d[p - w - 1]];
  let c = 0;
  for (let i = 0; i < 8; i++) if (ring[i] === 0 && ring[(i + 1) % 8] === 1) c++;
  return c;
}
