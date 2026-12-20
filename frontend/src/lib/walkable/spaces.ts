// ============================================================
// スペース（サークルの机）区切りの抽出
//
// 会場マップの島は、外枠と区切り線で 1 スペースずつ閉じた小さな矩形に
// 分かれている。この「線で閉じた小さな空き領域」を 1 つずつ取り出し、
// 隣り合うものを島にまとめ、島の中で番号順（外周を回る順）に並べる。
//
//   1. 前処理（2 値化・文字除去）は歩行領域の抽出と共通
//   2. 空き領域の 4 近傍連結成分のうち、閉じた小さな領域を候補にする
//   3. 面積・矩形らしさ・縦横比で絞り込む
//   4. 外接矩形が線の太さ程度のすき間で接するものを Union-Find で島にまとめる
//   5. 主成分分析で島の長軸を求め、列ごとに並べて外周を回る順にする
//   6. 4 辺のうち通路に最も接している辺を「通路側」とし、その中点を入口点にする
// ============================================================

import type { BinaryImage, Point, RgbaImage } from './types';
import { DEFAULT_OPTIONS, preprocessInk, type ExtractOptions } from './pipeline';
import { labelComponents } from './regions';

export type Side = 'top' | 'bottom' | 'left' | 'right';

export interface SpaceCell {
  id: number;
  islandId: number;
  /** 外接矩形（グラフ画像のピクセル座標、両端を含む） */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 重心 */
  cx: number;
  cy: number;
  area: number;
  /** 通路に面した辺。通路に接していなければ null */
  side: Side | null;
  /** 通路側の辺の中点を少し外に出した点。ルート計算の地点に使う */
  anchor: Point;
}

export interface Island {
  id: number;
  /** 外周を回る順に並べたスペース id */
  cellIds: number[];
  cx: number;
  cy: number;
  /** 島の長軸の単位ベクトル（+x 寄りに向きをそろえる） */
  axis: Point;
  /** 列の数（背中合わせの島は 2、壁沿いは 1） */
  rows: number;
}

export interface SpaceExtractOptions extends ExtractOptions {
  /** 候補の面積の下限（px, 縮小後） */
  minCellArea?: number;
  /** 外接矩形に対する面積の比の下限（矩形らしさ） */
  minRectangularity?: number;
  /** 縦横比の上限 */
  maxAspect?: number;
  /** 中央値に対する面積の許容範囲 [下限倍, 上限倍] */
  areaRange?: [number, number];
  /** 同じ島とみなす外接矩形のすき間（px, 縮小後） */
  adjacencyGap?: number;
}

export interface SpaceExtractResult {
  scale: number;
  width: number;
  height: number;
  cells: SpaceCell[];
  islands: Island[];
  stats: { candidates: number; cells: number; islands: number; millis: number };
}

const SPACE_DEFAULTS = {
  minCellArea: 12,
  minRectangularity: 0.6,
  maxAspect: 6,
  areaRange: [0.25, 4] as [number, number],
  adjacencyGap: 4,
};

class UnionFind {
  private parent: Int32Array;
  constructor(n: number) {
    this.parent = new Int32Array(n);
    for (let i = 0; i < n; i++) this.parent[i] = i;
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** 2 つのスペースが島の中で隣り合っているか（線をはさんで接している） */
export function adjacent(a: SpaceCell, b: SpaceCell, gap: number): boolean {
  const gapX = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1) - 1;
  const gapY = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1) - 1;
  const overlapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
  const overlapY = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1;
  const ha = a.y1 - a.y0 + 1;
  const hb = b.y1 - b.y0 + 1;
  const wa = a.x1 - a.x0 + 1;
  const wb = b.x1 - b.x0 + 1;
  const sideBySide = gapX >= 0 && gapX <= gap && overlapY >= 0.5 * Math.min(ha, hb);
  const stacked = gapY >= 0 && gapY <= gap && overlapX >= 0.5 * Math.min(wa, wb);
  return sideBySide || stacked;
}

export function extractSpaces(image: RgbaImage, options: SpaceExtractOptions = {}): SpaceExtractResult {
  const { ink, scale } = preprocessInk(image, options);
  return extractSpacesFromInk(ink, scale, options);
}

/** 前処理済みのインク画像からスペースを抽出する（歩行領域の抽出と前処理を共有するため） */
export function extractSpacesFromInk(ink: BinaryImage, scale: number, options: SpaceExtractOptions = {}): SpaceExtractResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const o = { ...DEFAULT_OPTIONS, ...SPACE_DEFAULTS, ...options };
  const { width: w, height: h } = ink;

  // 1. 空き領域の連結成分
  const { labels, components } = labelComponents(ink, 0, 4);
  let largest = 0;
  for (const c of components) if (c.area > largest) largest = c.area;

  // 閉じていない大きな空き領域（通路、またはホールの外）
  const isOpen = components.map(c => c.area >= largest * o.enclosedRatio);
  // 「通路側」判定用: 最大の空き領域と、画像の端に触れない大きな空き領域。
  // 端に触れる領域はたいていホールの外側の余白なので、壁沿いのスペースの
  // 壁の向こうを通路と誤認しないよう除く。
  const isAisleRegion = components.map((c, i) =>
    isOpen[i] && (c.area === largest || !(c.minX === 0 || c.minY === 0 || c.maxX === w - 1 || c.maxY === h - 1)));

  // 2〜3. 候補の絞り込み
  const candidateIds: number[] = [];
  components.forEach((c, i) => {
    if (isOpen[i]) return;
    if (c.area < o.minCellArea) return;
    if (c.minX === 0 || c.minY === 0 || c.maxX === w - 1 || c.maxY === h - 1) return;
    const bw = c.maxX - c.minX + 1;
    const bh = c.maxY - c.minY + 1;
    if (c.area / (bw * bh) < o.minRectangularity) return;
    if (Math.max(bw, bh) / Math.min(bw, bh) > o.maxAspect) return;
    candidateIds.push(i);
  });
  const med = median(candidateIds.map(i => components[i].area));
  const kept = candidateIds.filter(i => {
    const a = components[i].area;
    return a >= med * o.areaRange[0] && a <= med * o.areaRange[1];
  });

  // 重心
  const sumX = new Float64Array(components.length);
  const sumY = new Float64Array(components.length);
  const keptSet = new Int32Array(components.length).fill(-1);
  kept.forEach((ci, idx) => { keptSet[ci] = idx; });
  for (let p = 0; p < labels.length; p++) {
    const l = labels[p];
    if (l < 0 || keptSet[l] < 0) continue;
    const x = p % w;
    sumX[l] += x;
    sumY[l] += (p - x) / w;
  }

  const cells: SpaceCell[] = kept.map((ci, idx) => {
    const c = components[ci];
    return {
      id: idx,
      islandId: -1,
      x0: c.minX,
      y0: c.minY,
      x1: c.maxX,
      y1: c.maxY,
      cx: sumX[ci] / c.area,
      cy: sumY[ci] / c.area,
      area: c.area,
      side: null,
      anchor: { x: sumX[ci] / c.area, y: sumY[ci] / c.area },
    };
  });

  // 4. 島へのまとめ
  const uf = new UnionFind(cells.length);
  const order = cells.map((_, i) => i).sort((a, b) => cells[a].x0 - cells[b].x0);
  for (let ii = 0; ii < order.length; ii++) {
    const a = cells[order[ii]];
    for (let jj = ii + 1; jj < order.length; jj++) {
      const b = cells[order[jj]];
      if (b.x0 > a.x1 + o.adjacencyGap + 1) break; // x0 の昇順なので以降は離れている
      const ratio = Math.max(a.area, b.area) / Math.min(a.area, b.area);
      if (ratio > 2.5) continue;
      if (adjacent(a, b, o.adjacencyGap)) uf.union(a.id, b.id);
    }
  }
  const groups = new Map<number, number[]>();
  for (const c of cells) {
    const r = uf.find(c.id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(c.id);
  }

  // 5. 島ごとの並び順
  const islands: Island[] = [];
  for (const ids of groups.values()) {
    const island = orderIsland(islands.length, ids.map(i => cells[i]));
    for (const id of island.cellIds) cells[id].islandId = island.id;
    islands.push(island);
  }
  // 島の番号を左上から読み順に振り直す（結果を安定させるため）
  islands.sort((a, b) => (Math.abs(a.cy - b.cy) > 1e-6 ? a.cy - b.cy : a.cx - b.cx));
  islands.forEach((isl, i) => {
    isl.id = i;
    for (const id of isl.cellIds) cells[id].islandId = i;
  });

  // 6. 通路側の辺と入口点
  const probe = Math.max(2, o.closeRadius + 2);
  // 島の長軸に直交する向き（島の「正面」）。端のスペースで辺の接し方が同点のとき正面を優先する。
  const facing = (c: SpaceCell, side: Side): number => {
    const isl = islands[c.islandId];
    if (!isl) return 0;
    const normal = { x: -isl.axis.y, y: isl.axis.x };
    const dir = side === 'top' ? { x: 0, y: -1 } : side === 'bottom' ? { x: 0, y: 1 } : side === 'left' ? { x: -1, y: 0 } : { x: 1, y: 0 };
    return Math.abs(dir.x * normal.x + dir.y * normal.y);
  };
  for (const c of cells) {
    const counts: Record<Side, number> = { top: 0, bottom: 0, left: 0, right: 0 };
    const isAisle = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      const l = labels[y * w + x];
      return l >= 0 && isAisleRegion[l];
    };
    for (let x = c.x0; x <= c.x1; x++) {
      for (let d = 1; d <= probe + 2; d++) {
        if (isAisle(x, c.y0 - d)) { counts.top++; break; }
      }
      for (let d = 1; d <= probe + 2; d++) {
        if (isAisle(x, c.y1 + d)) { counts.bottom++; break; }
      }
    }
    for (let y = c.y0; y <= c.y1; y++) {
      for (let d = 1; d <= probe + 2; d++) {
        if (isAisle(c.x0 - d, y)) { counts.left++; break; }
      }
      for (let d = 1; d <= probe + 2; d++) {
        if (isAisle(c.x1 + d, y)) { counts.right++; break; }
      }
    }
    // 辺の長さで割って「接している割合」で比べる
    const ratios: [Side, number][] = [
      ['top', counts.top / (c.x1 - c.x0 + 1)],
      ['bottom', counts.bottom / (c.x1 - c.x0 + 1)],
      ['left', counts.left / (c.y1 - c.y0 + 1)],
      ['right', counts.right / (c.y1 - c.y0 + 1)],
    ];
    const score = (r: [Side, number]) => r[1] + (r[1] > 0 ? 0.25 * facing(c, r[0]) : 0);
    ratios.sort((a, b) => score(b) - score(a));
    if (ratios[0][1] >= 0.3) {
      c.side = ratios[0][0];
      const off = probe + 1;
      const mx = (c.x0 + c.x1) / 2;
      const my = (c.y0 + c.y1) / 2;
      c.anchor =
        c.side === 'top' ? { x: mx, y: c.y0 - off }
        : c.side === 'bottom' ? { x: mx, y: c.y1 + off }
        : c.side === 'left' ? { x: c.x0 - off, y: my }
        : { x: c.x1 + off, y: my };
    }
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    scale,
    width: w,
    height: h,
    cells,
    islands,
    stats: {
      candidates: candidateIds.length,
      cells: cells.length,
      islands: islands.length,
      millis: Math.round(t1 - t0),
    },
  };
}

/**
 * 島の中のスペースを外周を回る順に並べる。
 *
 * スペース中心の共分散行列の固有ベクトルで長軸 u を求め、
 * それに直交する v 方向の位置で列に分ける。
 *   - 1 列（壁沿い）: u の昇順
 *   - 2 列（背中合わせ）: v が小さい列を u の昇順 → 大きい列を u の降順（U 字）
 *   - 3 列以上やいびつな形: 重心まわりの角度順
 */
export function orderIsland(id: number, cells: SpaceCell[]): Island {
  const n = cells.length;
  let cx = 0;
  let cy = 0;
  for (const c of cells) { cx += c.cx; cy += c.cy; }
  cx /= n;
  cy /= n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const c of cells) {
    const dx = c.cx - cx;
    const dy = c.cy - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  let axis: Point;
  if (n === 1) {
    const c = cells[0];
    axis = c.x1 - c.x0 >= c.y1 - c.y0 ? { x: 1, y: 0 } : { x: 0, y: 1 };
  } else {
    // 2×2 対称行列の最大固有値の固有ベクトル
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    axis = { x: Math.cos(theta), y: Math.sin(theta) };
  }
  // 向きをそろえる: 主に横向きなら +x、縦向きなら +y を正にする
  if (Math.abs(axis.x) >= Math.abs(axis.y) ? axis.x < 0 : axis.y < 0) axis = { x: -axis.x, y: -axis.y };
  const normal = { x: -axis.y, y: axis.x };

  const proj = cells.map(c => ({
    c,
    u: (c.cx - cx) * axis.x + (c.cy - cy) * axis.y,
    v: (c.cx - cx) * normal.x + (c.cy - cy) * normal.y,
  }));
  // 列の判定: v 方向に並べ、スペースの v 方向の厚みの半分を超える段差で区切る
  const thickness = median(cells.map(c => Math.abs(normal.x) * (c.x1 - c.x0 + 1) + Math.abs(normal.y) * (c.y1 - c.y0 + 1)));
  const byV = proj.slice().sort((a, b) => a.v - b.v);
  const rowsList: (typeof proj)[] = [[byV[0]]];
  for (let i = 1; i < byV.length; i++) {
    if (byV[i].v - byV[i - 1].v > thickness * 0.5) rowsList.push([]);
    rowsList[rowsList.length - 1].push(byV[i]);
  }

  let ordered: typeof proj;
  if (rowsList.length === 1) {
    ordered = proj.slice().sort((a, b) => a.u - b.u);
  } else if (rowsList.length === 2) {
    const [r0, r1] = rowsList;
    ordered = r0.slice().sort((a, b) => a.u - b.u).concat(r1.slice().sort((a, b) => b.u - a.u));
  } else {
    // 角度は「v が小さい側の u が最小の端」から始まるように回す
    const ang = (p: (typeof proj)[number]) => {
      const a = Math.atan2(p.v, p.u); // (-π, π]
      return a < -Math.PI / 2 ? a + 2 * Math.PI : a;
    };
    ordered = proj.slice().sort((a, b) => ang(a) - ang(b));
    const startIdx = ordered.reduce((best, p, i) => (p.v < 0 && p.u < ordered[best].u ? i : best), 0);
    ordered = ordered.slice(startIdx).concat(ordered.slice(0, startIdx));
  }

  return {
    id,
    cellIds: ordered.map(p => p.c.id),
    cx,
    cy,
    axis,
    rows: rowsList.length,
  };
}

export interface NumberingOptions {
  /** 1 番にするスペースの、island.cellIds 内での位置 */
  startIndex: number;
  /** true なら cellIds の順、false なら逆回り */
  forward: boolean;
  /** 最初の番号（既定 1） */
  firstNumber?: number;
}

/**
 * 島のスペースに番号を振る。外周を回る順なので、どこを 1 番にしてどちら回りに
 * 数えるかを決めれば番号が一意に決まる（コミケの島の付番と同じ考え方）。
 * 戻り値は 番号 → スペース id。
 */
export function numberIsland(island: Island, opts: NumberingOptions): Map<number, number> {
  const ids = island.cellIds;
  const n = ids.length;
  const first = opts.firstNumber ?? 1;
  const out = new Map<number, number>();
  for (let k = 0; k < n; k++) {
    const idx = opts.forward
      ? (opts.startIndex + k) % n
      : (opts.startIndex - k + n * 2) % n;
    out.set(first + k, ids[idx]);
  }
  return out;
}

/**
 * スペースの中の a / b の位置。通路側の辺を 2 等分し、数える向き（next に向かう側が b）
 * で a と b を決める。next が無ければ辺の左（上）側を a とする。
 */
export function halfAnchor(cell: SpaceCell, half: 'a' | 'b', next?: SpaceCell): Point {
  const horizontalEdge = cell.side === 'top' || cell.side === 'bottom' || cell.side === null;
  const along = horizontalEdge ? { x: 1, y: 0 } : { x: 0, y: 1 };
  let sign = 1;
  if (next) {
    const dx = next.cx - cell.cx;
    const dy = next.cy - cell.cy;
    sign = dx * along.x + dy * along.y >= 0 ? 1 : -1;
  }
  const len = horizontalEdge ? cell.x1 - cell.x0 + 1 : cell.y1 - cell.y0 + 1;
  const offset = (len / 4) * (half === 'a' ? -sign : sign);
  return { x: cell.anchor.x + along.x * offset, y: cell.anchor.y + along.y * offset };
}

/** スペースの外接矩形を使ったマスク（デバッグ・オーバーレイ表示用） */
export function cellsToMask(result: SpaceExtractResult): BinaryImage {
  const data = new Uint8Array(result.width * result.height);
  for (const c of result.cells) {
    for (let y = c.y0; y <= c.y1; y++) data.fill(1, y * result.width + c.x0, y * result.width + c.x1 + 1);
  }
  return { width: result.width, height: result.height, data };
}
