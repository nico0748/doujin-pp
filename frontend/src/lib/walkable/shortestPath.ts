// ============================================================
// Dijkstra 法（二分ヒープ）
// ============================================================

import type { Point, WalkEdge, WalkGraph } from './types';
import { incidentEdges } from './graph';

/** 最小ヒープ（優先度付きキュー）。同じ頂点を重複して入れ、取り出し時に古いものを捨てる方式。 */
class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];

  get size(): number { return this.keys.length; }

  push(key: number, val: number): void {
    const k = this.keys;
    const v = this.vals;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (k[parent] <= key) break;
      k[i] = k[parent];
      v[i] = v[parent];
      i = parent;
    }
    k[i] = key;
    v[i] = val;
  }

  pop(): [number, number] {
    const k = this.keys;
    const v = this.vals;
    const topK = k[0];
    const topV = v[0];
    const lastK = k.pop()!;
    const lastV = v.pop()!;
    const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && k[r] < k[l] ? r : l;
        if (k[c] >= lastK) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return [topK, topV];
  }
}

export type EdgeWeight = (edge: WalkEdge) => number;

export interface ShortestPathTree {
  source: number;
  dist: Float64Array;
  /** 各ノードに至る直前のエッジ id（source と未到達は -1） */
  prevEdge: Int32Array;
}

/** 隣接リストを前計算して使い回すためのラッパー */
export class GraphRouter {
  readonly graph: WalkGraph;
  private readonly inc: number[][];

  constructor(graph: WalkGraph) {
    this.graph = graph;
    this.inc = incidentEdges(graph);
  }

  /** source から全ノードへの最短距離木 */
  shortestPathTree(source: number, weight: EdgeWeight): ShortestPathTree {
    const n = this.graph.nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prevEdge = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const heap = new MinHeap();
    dist[source] = 0;
    heap.push(0, source);
    while (heap.size > 0) {
      const [d, v] = heap.pop();
      if (done[v]) continue;
      done[v] = 1;
      for (const ei of this.inc[v]) {
        const e = this.graph.edges[ei];
        const u = e.a === v ? e.b : e.a;
        if (done[u]) continue;
        const nd = d + weight(e);
        if (nd < dist[u]) {
          dist[u] = nd;
          prevEdge[u] = ei;
          heap.push(nd, u);
        }
      }
    }
    return { source, dist, prevEdge };
  }

  /** 最短距離木から target までのエッジ列を source 側から並べて返す */
  edgesTo(tree: ShortestPathTree, target: number): { edge: WalkEdge; forward: boolean }[] {
    const out: { edge: WalkEdge; forward: boolean }[] = [];
    if (!Number.isFinite(tree.dist[target])) return out;
    let v = target;
    while (v !== tree.source) {
      const e = this.graph.edges[tree.prevEdge[v]];
      const from = e.a === v ? e.b : e.a;
      out.push({ edge: e, forward: e.b === v });
      v = from;
    }
    return out.reverse();
  }

  /** target までの経路を画素の折れ線として返す（実際の長さも合わせて返す） */
  polylineTo(tree: ShortestPathTree, target: number): { points: Point[]; length: number } {
    const points: Point[] = [];
    let length = 0;
    const src = this.graph.nodes[tree.source];
    points.push({ x: src.x, y: src.y });
    for (const { edge, forward } of this.edgesTo(tree, target)) {
      const path = forward ? edge.path : edge.path.slice().reverse();
      for (let i = 1; i < path.length; i++) points.push(path[i]);
      length += edge.length;
    }
    return { points, length };
  }
}
