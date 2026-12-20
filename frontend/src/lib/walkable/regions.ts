// ============================================================
// 連結成分・モルフォロジー処理
// ============================================================

import type { BinaryImage, Point } from './types';

export interface ComponentInfo {
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Components {
  /** 画素ごとの成分番号。対象外の画素は -1。 */
  labels: Int32Array;
  components: ComponentInfo[];
}

const N4 = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
] as const;
const N8 = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
] as const;

/**
 * value と等しい画素の連結成分にラベルを付ける（反復的な塗りつぶしで O(N)）。
 * インク（線）は斜めにつながるので 8 近傍、空き領域は線の斜めのすき間を
 * すり抜けないよう 4 近傍で数えるのが基本。
 */
export function labelComponents(img: BinaryImage, value: 0 | 1, connectivity: 4 | 8): Components {
  const { width: w, height: h, data } = img;
  const labels = new Int32Array(w * h).fill(-1);
  const components: ComponentInfo[] = [];
  const stack = new Int32Array(w * h);
  const nbrs = connectivity === 4 ? N4 : N8;

  for (let start = 0; start < data.length; start++) {
    if (data[start] !== value || labels[start] !== -1) continue;
    const id = components.length;
    const info: ComponentInfo = { area: 0, minX: w, minY: h, maxX: -1, maxY: -1 };
    let top = 0;
    stack[top++] = start;
    labels[start] = id;
    while (top > 0) {
      const p = stack[--top];
      const x = p % w;
      const y = (p - x) / w;
      info.area++;
      if (x < info.minX) info.minX = x;
      if (x > info.maxX) info.maxX = x;
      if (y < info.minY) info.minY = y;
      if (y > info.maxY) info.maxY = y;
      for (const [dx, dy] of nbrs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (data[q] === value && labels[q] === -1) {
          labels[q] = id;
          stack[top++] = q;
        }
      }
    }
    components.push(info);
  }
  return { labels, components };
}

/**
 * 外接矩形の長辺が maxSize 以下のインク成分を消す。
 * 通路上の文字（通路名・矢印・番号）を障害物として残さないための処理。
 * 机の外枠や壁は線がつながった大きな成分なので残る。
 */
export function removeSmallInk(ink: BinaryImage, maxSize: number): BinaryImage {
  const { labels, components } = labelComponents(ink, 1, 8);
  const drop = components.map(c => Math.max(c.maxX - c.minX, c.maxY - c.minY) + 1 <= maxSize);
  const out = new Uint8Array(ink.data.length);
  for (let i = 0; i < out.length; i++) {
    out[i] = ink.data[i] === 1 && !drop[labels[i]] ? 1 : 0;
  }
  return { width: ink.width, height: ink.height, data: out };
}

/** 正方形の構造要素（一辺 2r+1）で膨張する。行方向・列方向に分けて O(N·r)。 */
export function dilate(img: BinaryImage, r: number): BinaryImage {
  if (r <= 0) return img;
  return separableFilter(img, r, true);
}

/** 正方形の構造要素（一辺 2r+1）で収縮する。画像の外側は 1 とみなす。 */
export function erode(img: BinaryImage, r: number): BinaryImage {
  if (r <= 0) return img;
  return separableFilter(img, r, false);
}

/** クロージング（膨張→収縮）。机の外枠の小さな切れ目をふさぐ。 */
export function close(img: BinaryImage, r: number): BinaryImage {
  return erode(dilate(img, r), r);
}

function separableFilter(img: BinaryImage, r: number, isMax: boolean): BinaryImage {
  const { width: w, height: h } = img;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const hit = isMax ? 1 : 0;
  const outside = isMax ? 0 : 1;
  // 横方向
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let v = isMax ? 0 : 1;
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        const s = nx < 0 || nx >= w ? outside : img.data[row + nx];
        if (s === hit) { v = hit; break; }
      }
      tmp[row + x] = v;
    }
  }
  // 縦方向
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = isMax ? 0 : 1;
      for (let dy = -r; dy <= r; dy++) {
        const ny = y + dy;
        const s = ny < 0 || ny >= h ? outside : tmp[ny * w + x];
        if (s === hit) { v = hit; break; }
      }
      out[y * w + x] = v;
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * インク以外（空き領域）を 4 近傍で連結成分に分け、
 * 最大の空き領域の minRatio 倍より小さい閉領域を「障害物」として塗りつぶす。
 *
 * 机（島）やスペースの枠は線で閉じた小さな領域なので塗りつぶされ、
 * 通路は互いにつながった大きな領域なので残る。ホール全体が外壁で
 * 閉じていても、外周から塗る方式と違って通路ごと消えることがない。
 *
 * 戻り値は「空き（歩ける候補）= 1」の画像。
 */
export function fillEnclosedRegions(ink: BinaryImage, minRatio: number): BinaryImage {
  const { labels, components } = labelComponents(ink, 0, 4);
  let largest = 0;
  for (const c of components) if (c.area > largest) largest = c.area;
  const keep = components.map(c => c.area >= largest * minRatio);
  const out = new Uint8Array(ink.data.length);
  for (let i = 0; i < out.length; i++) {
    out[i] = ink.data[i] === 0 && keep[labels[i]] ? 1 : 0;
  }
  return { width: ink.width, height: ink.height, data: out };
}

/**
 * seed を含む連結成分（4 近傍）だけを残す。seed が領域外のときは
 * seed に最も近い領域画素の成分を使う。seed 省略時は最大の成分。
 */
export function selectRegion(free: BinaryImage, seed?: Point): BinaryImage {
  const { labels, components } = labelComponents(free, 1, 4);
  if (components.length === 0) return free;
  let target = -1;
  if (seed) {
    const p = nearestSetPixel(free, seed);
    if (p) target = labels[p.y * free.width + p.x];
  }
  if (target < 0) {
    let best = -1;
    components.forEach((c, i) => {
      if (c.area > best) { best = c.area; target = i; }
    });
  }
  const out = new Uint8Array(free.data.length);
  for (let i = 0; i < out.length; i++) out[i] = labels[i] === target ? 1 : 0;
  return { width: free.width, height: free.height, data: out };
}

/** 立っている画素のうち p に最も近いものを、正方形の輪を広げながら探す。 */
export function nearestSetPixel(img: BinaryImage, p: Point): Point | null {
  const { width: w, height: h, data } = img;
  const cx = Math.min(w - 1, Math.max(0, Math.round(p.x)));
  const cy = Math.min(h - 1, Math.max(0, Math.round(p.y)));
  if (data[cy * w + cx]) return { x: cx, y: cy };
  const maxR = Math.max(w, h);
  let best: Point | null = null;
  let bestD = Infinity;
  for (let r = 1; r <= maxR; r++) {
    // 輪の上だけを調べる。見つかった後も、輪の内接円より遠くなるまでは続ける。
    if (best && r > Math.sqrt(bestD) + 1) break;
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= h) continue;
      const step = dy === -r || dy === r ? 1 : 2 * r;
      for (let dx = -r; dx <= r; dx += step) {
        const x = cx + dx;
        if (x < 0 || x >= w) continue;
        if (!data[y * w + x]) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = { x, y }; }
      }
    }
  }
  return best;
}
