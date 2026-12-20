// ============================================================
// 巡回ルートの計画
//
//   1. スタート・ゴール・各サークルの位置を通路グラフに差し込む
//   2. 方針ごとの重みで、各地点から Dijkstra 法を走らせて距離行列を作る
//   3. 開路 TSP（重要度優先なら層ごと）で回る順番を決める
//   4. 区間ごとの経路を折れ線にし、歩行領域があれば平滑化する
// ============================================================

import type { BinaryImage, Point, WalkEdge, WalkGraph } from './types';
import { cloneGraph, insertPoi } from './graph';
import { GraphRouter, type EdgeWeight, type ShortestPathTree } from './shortestPath';
import { solveTiered, solveTour, type DistanceMatrix } from './tsp';
import { orthogonalPath, polylineLength, smoothPath } from './smooth';

export type RouteStrategy = 'shortest' | 'priority' | 'wideAisles';

export interface RouteStop {
  id: string;
  /** グラフ画像のピクセル座標 */
  x: number;
  y: number;
  /** 重要度。大きいほど先に回る（例: 金=3, 銀=2, 銅=1, 無印=0） */
  priority?: number;
}

export interface PlanOptions {
  strategy: RouteStrategy;
  /** 省略すると、最も短く回れるサークルから歩き始める（開始点も最適化する） */
  start?: Point | null;
  /** 省略すると最後のサークルで終わる */
  goal?: Point | null;
  stops: RouteStop[];
  /** 渡すと経路を歩行領域に沿って整形する */
  walk?: BinaryImage;
  /**
   * 経路の形。'orthogonal'（既定）は縦横の通路では縦横に動き、斜めの通路に沿うときだけ斜め。
   * 'free' は見通せる点同士を直線で結ぶ（広い場所で斜めに近道する）。
   */
  pathStyle?: 'orthogonal' | 'free';
  /** 広い通路優先の強さ（狭い通路の距離を最大で 1 + alpha 倍に見積もる） */
  alpha?: number;
  /** これ以上の幅の通路は割増なし（px, 直径）。省略時は全エッジの幅の 75 パーセンタイル */
  comfortableWidth?: number;
}

export interface RouteLeg {
  /** 'start' またはサークル id */
  from: string;
  /** サークル id または 'goal' */
  to: string;
  length: number;
  points: Point[];
}

export interface RoutePlan {
  strategy: RouteStrategy;
  order: string[];
  legs: RouteLeg[];
  totalLength: number;
  /** 通路グラフ上でスタートからたどり着けなかったサークル */
  unreachable: string[];
}

export const START_ID = 'start';
export const GOAL_ID = 'goal';

/**
 * 広い通路優先の重み。エッジに沿って
 *   w(e) = Σ len(区間) · (1 + α · max(0, W0 − 幅) / W0)
 * を積分する。狭い区間の長さだけが割増しされ、W0 以上の幅なら割増なし。
 */
export function wideAisleWeight(comfortableWidth: number, alpha: number): EdgeWeight {
  const cache = new WeakMap<WalkEdge, number>();
  const w0 = Math.max(1e-9, comfortableWidth);
  return (e: WalkEdge) => {
    const hit = cache.get(e);
    if (hit !== undefined) return hit;
    let cost = 0;
    for (let i = 1; i < e.path.length; i++) {
      const seg = Math.hypot(e.path[i].x - e.path[i - 1].x, e.path[i].y - e.path[i - 1].y);
      const width = Math.min(e.widths[i] ?? e.minWidth, e.widths[i - 1] ?? e.minWidth);
      cost += seg * (1 + (alpha * Math.max(0, w0 - width)) / w0);
    }
    cache.set(e, cost);
    return cost;
  };
}

export function percentile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[idx];
}

export function planRoute(baseGraph: WalkGraph, options: PlanOptions): RoutePlan {
  const graph = cloneGraph(baseGraph);
  const empty: RoutePlan = { strategy: options.strategy, order: [], legs: [], totalLength: 0, unreachable: options.stops.map(s => s.id) };
  if (graph.edges.length === 0) return empty;

  const freeStart = !options.start;
  const startNode = options.start ? insertPoi(graph, options.start) : null;
  if (!freeStart && startNode == null) return empty;
  const stopNodes = options.stops.map(s => insertPoi(graph, s));
  const goalNode = options.goal ? insertPoi(graph, options.goal) : null;

  const router = new GraphRouter(graph);
  const weight = weightFor(baseGraph, options);

  // 行列の添字: 0 = スタート, 1..k = サークル, k+1 = ゴール
  const k = options.stops.length;
  const nodeOf = (i: number): number | null =>
    i === 0 ? startNode : i <= k ? stopNodes[i - 1] : goalNode;
  const trees: (ShortestPathTree | null)[] = [];
  for (let i = 0; i <= k; i++) {
    const n = nodeOf(i);
    trees.push(n == null ? null : router.shortestPathTree(n, weight));
  }
  const size = k + 2;
  const dist: DistanceMatrix = Array.from({ length: size }, () => new Array(size).fill(Infinity));
  if (freeStart) {
    // 仮想スタート: 最も重要度の高いサークル（同じなら先頭）と同じ連結成分の
    // サークルすべてへ距離 0。開路 TSP の始点選びを解に含める。
    let anchor = -1;
    for (let i = 1; i <= k; i++) {
      if (stopNodes[i - 1] == null) continue;
      if (anchor < 0 || (options.stops[i - 1].priority ?? 0) > (options.stops[anchor - 1].priority ?? 0)) anchor = i;
    }
    const t = anchor > 0 ? trees[anchor] : null;
    if (t) {
      for (let j = 1; j < size; j++) {
        const n = nodeOf(j);
        if (n != null && Number.isFinite(t.dist[n])) {
          dist[0][j] = 0;
          dist[j][0] = 0;
        }
      }
    }
  }
  for (let i = freeStart ? 1 : 0; i <= k; i++) {
    const t = trees[i];
    if (!t) continue;
    for (let j = 0; j < size; j++) {
      const n = nodeOf(j);
      if (n == null) continue;
      dist[i][j] = t.dist[n];
      dist[j][i] = t.dist[n];
    }
  }

  const reachable: number[] = [];
  const unreachable: string[] = [];
  for (let i = 1; i <= k; i++) {
    if (Number.isFinite(dist[0][i])) reachable.push(i);
    else unreachable.push(options.stops[i - 1].id);
  }
  const endIdx = goalNode != null && Number.isFinite(dist[0][k + 1]) ? k + 1 : null;

  let orderIdx: number[];
  if (options.strategy === 'priority') {
    const levels = Array.from(new Set(reachable.map(i => options.stops[i - 1].priority ?? 0))).sort((a, b) => b - a);
    const tiers = levels.map(l => reachable.filter(i => (options.stops[i - 1].priority ?? 0) === l));
    orderIdx = solveTiered(dist, 0, endIdx, tiers);
  } else {
    orderIdx = solveTour({ dist, start: 0, end: endIdx, targets: reachable });
  }

  const seq = [0, ...orderIdx, ...(endIdx != null ? [endIdx] : [])];
  const idOf = (i: number) => (i === 0 ? START_ID : i <= k ? options.stops[i - 1].id : GOAL_ID);
  const legs: RouteLeg[] = [];
  let totalLength = 0;
  // 仮想スタートからの区間は歩かない
  for (let s = freeStart ? 1 : 0; s + 1 < seq.length; s++) {
    const from = seq[s];
    const to = seq[s + 1];
    const tree = trees[from]!;
    const toNode = nodeOf(to)!;
    const { points, length } = shapeLeg(router.polylineTo(tree, toNode), options);
    legs.push({ from: idOf(from), to: idOf(to), length, points });
    totalLength += length;
  }

  return {
    strategy: options.strategy,
    order: orderIdx.map(i => options.stops[i - 1].id),
    legs,
    totalLength,
    unreachable,
  };
}

function weightFor(baseGraph: WalkGraph, options: Pick<PlanOptions, 'strategy' | 'alpha' | 'comfortableWidth'>): EdgeWeight {
  if (options.strategy !== 'wideAisles') return e => e.length;
  const w0 = options.comfortableWidth ?? percentile(baseGraph.edges.flatMap(e => e.widths), 0.75);
  return wideAisleWeight(w0, options.alpha ?? 3);
}

function shapeLeg(raw: { points: Point[]; length: number }, options: Pick<PlanOptions, 'walk' | 'pathStyle'>): { points: Point[]; length: number } {
  if (!options.walk) return raw;
  const points = options.pathStyle === 'free'
    ? smoothPath(options.walk, raw.points)
    : orthogonalPath(options.walk, raw.points);
  return { points, length: polylineLength(points) };
}

export type TraceOptions = Pick<PlanOptions, 'strategy' | 'walk' | 'pathStyle' | 'alpha' | 'comfortableWidth'>;

/**
 * 決まった順番の地点を、通路に沿って順につなぐ（手で並べ替えたルートやナビの 1 区間の線を引く）。
 * 通路でつながっていない区間は返さない。
 */
export function traceRoute(
  baseGraph: WalkGraph,
  stops: { id: string; x: number; y: number }[],
  options: TraceOptions = { strategy: 'shortest' },
): RouteLeg[] {
  if (stops.length < 2 || baseGraph.edges.length === 0) return [];
  const graph = cloneGraph(baseGraph);
  const nodes = stops.map(s => insertPoi(graph, s));
  const router = new GraphRouter(graph);
  const weight = weightFor(baseGraph, options);
  const trees = new Map<number, ShortestPathTree>();
  const legs: RouteLeg[] = [];
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    if (a == null || b == null) continue;
    let tree = trees.get(a);
    if (!tree) {
      tree = router.shortestPathTree(a, weight);
      trees.set(a, tree);
    }
    if (!Number.isFinite(tree.dist[b])) continue;
    const { points, length } = shapeLeg(router.polylineTo(tree, b), options);
    legs.push({ from: stops[i].id, to: stops[i + 1].id, length, points });
  }
  return legs;
}
