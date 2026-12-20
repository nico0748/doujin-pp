// ============================================================
// 会場マップ画像 → 歩行領域 → 通路グラフ  の一連の処理
//
//   1. グレースケール化・縮小
//   2. 2 値化（大津 / Sauvola）
//   3. クロージングで線の切れ目をふさぐ
//   4. 通路上の文字など小さなインク成分を消す
//   5. 線で閉じた小さな領域（机・スペース）を障害物として塗る
//   6. seed を含む空き領域を歩行領域とする
//   7. 距離変換で通路幅を求め、狭すぎる隙間を除く
//   8. 細線化 → グラフ化 → ひげ刈り → 連結成分の選択
// ============================================================

import type { BinaryImage, Point, RgbaImage, WalkGraph } from './types';
import { binarizeGlobal, binarizeSauvola, downscaleGray, otsuThreshold, toGrayscale } from './binarize';
import { close, fillEnclosedRegions, removeSmallInk, selectRegion } from './regions';
import { distanceTransform } from './distanceTransform';
import { thin } from './skeleton';
import { buildGraph, keepComponent, nearestOnGraph, simplifyGraph } from './graph';

export interface ExtractOptions {
  /** 処理する画像の長辺（px）。大きいほど細かいが遅い。 */
  maxDimension?: number;
  /** 2 値化の方式。印刷物・PDF 由来なら otsu、写真やスキャンなら sauvola。 */
  binarization?: 'otsu' | 'sauvola';
  /** otsu のときに閾値を直接指定する（0〜255）。省略時は自動。 */
  threshold?: number;
  /** 線の切れ目をふさぐクロージングの半径（px, 縮小後） */
  closeRadius?: number;
  /** 文字とみなして消すインク成分の大きさ（長辺に対する比率） */
  textMaxSizeRatio?: number;
  /** 最大の空き領域に対してこの比率より小さい閉領域を障害物にする */
  enclosedRatio?: number;
  /** これより狭い（壁までの距離が小さい）隙間は通れないものとする（px, 縮小後） */
  minClearance?: number;
  /** 歩ける場所の 1 点（元画像に対するパーセント座標 0〜100）。省略時は最大の領域。 */
  seed?: Point;
  /** ひげ刈りの強さ（付け根の通路半幅に対する倍率） */
  spurFactor?: number;
}

export interface ExtractResult {
  /** 元画像 → グラフ画像の倍率（グラフ座標 = 元座標 × scale） */
  scale: number;
  sourceWidth: number;
  sourceHeight: number;
  /** 2 値化後のインク（デバッグ表示・スペース抽出用） */
  ink: BinaryImage;
  /** 歩行領域 */
  walk: BinaryImage;
  /** 歩行領域の各画素から壁までの距離（px, 縮小後） */
  clearance: Float32Array;
  graph: WalkGraph;
  stats: {
    threshold: number | null;
    walkPixels: number;
    skeletonPixels: number;
    nodes: number;
    edges: number;
    millis: number;
  };
}

export const DEFAULT_OPTIONS: Required<Omit<ExtractOptions, 'seed' | 'threshold'>> = {
  maxDimension: 1200,
  binarization: 'otsu',
  closeRadius: 1,
  textMaxSizeRatio: 0.012,
  enclosedRatio: 0.05,
  minClearance: 1.5,
  spurFactor: 1.5,
};

/** パーセント座標（0〜100）→ グラフ画像のピクセル座標 */
export function percentToGraph(graph: { width: number; height: number }, p: Point): Point {
  return { x: (p.x / 100) * (graph.width - 1), y: (p.y / 100) * (graph.height - 1) };
}

/** グラフ画像のピクセル座標 → パーセント座標（0〜100） */
export function graphToPercent(graph: { width: number; height: number }, p: Point): Point {
  return { x: (p.x / Math.max(1, graph.width - 1)) * 100, y: (p.y / Math.max(1, graph.height - 1)) * 100 };
}

/** インク画像を作る（2 値化〜文字除去まで）。スペース抽出と共通の前処理。 */
export function preprocessInk(
  image: RgbaImage,
  options: ExtractOptions = {},
): { ink: BinaryImage; scale: number; threshold: number | null } {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const { image: gray, scale } = downscaleGray(toGrayscale(image), o.maxDimension);
  let threshold: number | null = null;
  let ink: BinaryImage;
  if (o.binarization === 'sauvola') {
    const win = Math.max(15, Math.round(Math.max(gray.width, gray.height) / 40) | 1);
    ink = binarizeSauvola(gray, win);
  } else {
    threshold = options.threshold ?? otsuThreshold(gray);
    ink = binarizeGlobal(gray, threshold);
  }
  ink = close(ink, o.closeRadius);
  const textMax = Math.max(3, Math.round(o.textMaxSizeRatio * Math.max(gray.width, gray.height)));
  ink = removeSmallInk(ink, textMax);
  return { ink, scale, threshold };
}

export function extractWalkGraph(image: RgbaImage, options: ExtractOptions = {}): ExtractResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const o = { ...DEFAULT_OPTIONS, ...options };
  const { ink, scale, threshold } = preprocessInk(image, o);
  const size = { width: ink.width, height: ink.height };
  const seed = options.seed ? percentToGraph(size, options.seed) : undefined;

  const free = fillEnclosedRegions(ink, o.enclosedRatio);
  const region = selectRegion(free, seed);
  const built = graphFromWalk(region, options);

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    scale,
    sourceWidth: image.width,
    sourceHeight: image.height,
    ink,
    ...built,
    stats: { ...built.stats, threshold, millis: Math.round(t1 - t0) },
  };
}

/**
 * 歩行領域（手で修正したものでもよい）から通路グラフを作る。
 * 距離変換 → 狭い隙間の除外 → 細線化 → グラフ化 → ひげ刈り → 連結成分の選択。
 */
export function graphFromWalk(
  region: BinaryImage,
  options: ExtractOptions = {},
): Pick<ExtractResult, 'walk' | 'clearance' | 'graph'> & { stats: Omit<ExtractResult['stats'], 'threshold'> } {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const o = { ...DEFAULT_OPTIONS, ...options };
  const size = { width: region.width, height: region.height };
  const seed = options.seed ? percentToGraph(size, options.seed) : undefined;

  let walk = region;
  const clearance = distanceTransform(walk);
  if (o.minClearance > 0) {
    const narrowed = new Uint8Array(walk.data.length);
    for (let i = 0; i < narrowed.length; i++) narrowed[i] = clearance[i] >= o.minClearance ? 1 : 0;
    walk = selectRegion({ ...size, data: narrowed }, seed);
  }

  const skeleton = thin(walk);
  let skeletonPixels = 0;
  for (let i = 0; i < skeleton.data.length; i++) skeletonPixels += skeleton.data[i];

  let graph = buildGraph(skeleton, clearance);
  graph = simplifyGraph(graph, o.spurFactor);
  if (seed && graph.edges.length > 0) {
    const snap = nearestOnGraph(graph, seed);
    graph = keepComponent(graph, snap ? graph.edges[snap.edge].a : undefined);
  } else {
    graph = keepComponent(graph);
  }

  let walkPixels = 0;
  for (let i = 0; i < walk.data.length; i++) walkPixels += walk.data[i];
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    walk,
    clearance,
    graph,
    stats: {
      walkPixels,
      skeletonPixels,
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      millis: Math.round(t1 - t0),
    },
  };
}
