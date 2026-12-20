// ============================================================
// 骨格 → 通路グラフ
//
// 骨格画素のうち交差数が 2 でないもの（端点・分岐点）をノード、
// ノード間をつなぐ画素列をエッジにする。隣り合うノード画素は 1 つのノードに
// まとめる（細線化後の分岐点は 2〜3 画素の塊になりやすいため）。
// ============================================================

import type { BinaryImage, Point, WalkEdge, WalkGraph, WalkNode } from './types';
import { crossingNumber } from './skeleton';

const N8_ORDERED = [
  // 4 近傍を先に試す（階段状の線で斜めに飛ばして画素を取り残さないため）
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
] as const;

export function buildGraph(skeleton: BinaryImage, clearance: Float32Array): WalkGraph {
  const { width: w, height: h, data } = skeleton;
  const isNodePixel = new Uint8Array(w * h);
  for (let p = 0; p < data.length; p++) {
    if (!data[p]) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) continue;
    if (crossingNumber(skeleton, p) !== 2) isNodePixel[p] = 1;
  }

  // ノード画素を 8 近傍でまとめる
  const cluster = new Int32Array(w * h).fill(-1);
  const nodes: WalkNode[] = [];
  const clusterPixels: number[][] = [];
  const stack: number[] = [];
  for (let p = 0; p < data.length; p++) {
    if (!isNodePixel[p] || cluster[p] !== -1) continue;
    const id = nodes.length;
    const pixels: number[] = [];
    stack.push(p);
    cluster[p] = id;
    while (stack.length) {
      const q = stack.pop()!;
      pixels.push(q);
      const qx = q % w;
      const qy = (q - qx) / w;
      for (const [dx, dy] of N8_ORDERED) {
        const r = (qy + dy) * w + (qx + dx);
        if (isNodePixel[r] && cluster[r] === -1) {
          cluster[r] = id;
          stack.push(r);
        }
      }
    }
    let sx = 0;
    let sy = 0;
    let maxC = 0;
    let ends = 0;
    for (const q of pixels) {
      const qx = q % w;
      sx += qx;
      sy += (q - qx) / w;
      if (clearance[q] > maxC) maxC = clearance[q];
      if (crossingNumber(skeleton, q) <= 1) ends++;
    }
    nodes.push({
      id,
      x: sx / pixels.length,
      y: sy / pixels.length,
      kind: pixels.length === 1 && ends === 1 ? 'end' : 'junction',
      clearance: maxC,
    });
    clusterPixels.push(pixels);
  }

  const visited = new Uint8Array(w * h);
  const edges: WalkEdge[] = [];

  const trace = (startNode: number, startPixel: number, first: number) => {
    const path: number[] = [startPixel, first];
    visited[first] = 1;
    let prev = startPixel;
    let cur = first;
    for (;;) {
      const cx = cur % w;
      const cy = (cur - cx) / w;
      let endNode = -1;
      let endPixel = -1;
      let next = -1;
      for (const [dx, dy] of N8_ORDERED) {
        const r = (cy + dy) * w + (cx + dx);
        if (r === prev || !data[r]) continue;
        if (isNodePixel[r]) {
          const c = cluster[r];
          // 出発したノードへすぐ戻るのはループではなく階段状の折り返しなので無視
          if (c === startNode && path.length <= 3) continue;
          if (endNode === -1) { endNode = c; endPixel = r; }
          continue;
        }
        if (!visited[r] && next === -1) next = r;
      }
      if (endNode !== -1) {
        path.push(endPixel);
        addEdge(startNode, endNode, path);
        return;
      }
      if (next === -1) {
        // 行き止まり（ノード画素にならなかった端）。ここを端点ノードにする。
        const id = nodes.length;
        const ex = cur % w;
        nodes.push({ id, x: ex, y: (cur - ex) / w, kind: 'end', clearance: clearance[cur] });
        addEdge(startNode, id, path);
        return;
      }
      visited[next] = 1;
      path.push(next);
      prev = cur;
      cur = next;
    }
  };

  const addEdge = (a: number, b: number, pixels: number[]) => {
    if (a === b && pixels.length < 8) return;
    const pts: Point[] = pixels.map(p => {
      const x = p % w;
      return { x, y: (p - x) / w };
    });
    edges.push(makeEdge(edges.length, a, b, pts, widthsAlong(pts, clearance, w)));
  };

  for (let id = 0; id < clusterPixels.length; id++) {
    for (const p of clusterPixels[id]) {
      const px = p % w;
      const py = (p - px) / w;
      for (const [dx, dy] of N8_ORDERED) {
        const q = (py + dy) * w + (px + dx);
        if (!data[q] || isNodePixel[q] || visited[q]) continue;
        trace(id, p, q);
      }
    }
  }

  // ノードを 1 つも含まない孤立したループ（枝のない島の周回路など）
  for (let p = 0; p < data.length; p++) {
    if (!data[p] || isNodePixel[p] || visited[p]) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) continue;
    const id = nodes.length;
    nodes.push({ id, x, y, kind: 'junction', clearance: clearance[p] });
    isNodePixel[p] = 1;
    cluster[p] = id;
    visited[p] = 1;
    for (const [dx, dy] of N8_ORDERED) {
      const q = (y + dy) * w + (x + dx);
      if (!data[q] || isNodePixel[q] || visited[q]) continue;
      trace(id, p, q);
      break;
    }
  }

  return { width: w, height: h, nodes, edges };
}

export function makeEdge(
  id: number,
  a: number,
  b: number,
  path: Point[],
  widths: number[],
): WalkEdge {
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  }
  let minWidth = Infinity;
  let sumWidth = 0;
  for (const wv of widths) {
    if (wv < minWidth) minWidth = wv;
    sumWidth += wv;
  }
  return {
    id,
    a,
    b,
    length,
    minWidth: widths.length ? minWidth : 0,
    meanWidth: widths.length ? sumWidth / widths.length : 0,
    path,
    widths,
  };
}

/** 画素列の各点の通路幅（直径）を距離変換から読む */
export function widthsAlong(path: Point[], clearance: Float32Array, width: number): number[] {
  return path.map(p => 2 * clearance[Math.round(p.y) * width + Math.round(p.x)]);
}

/** ノードごとの接続エッジ一覧 */
export function incidentEdges(graph: WalkGraph): number[][] {
  const inc: number[][] = graph.nodes.map(() => []);
  for (const e of graph.edges) {
    inc[e.a].push(e.id);
    if (e.b !== e.a) inc[e.b].push(e.id);
  }
  return inc;
}

/** 削除済みのノード・エッジを詰めて id を振り直す */
function compact(graph: WalkGraph, aliveNodes: boolean[], aliveEdges: boolean[]): WalkGraph {
  const remap = new Int32Array(graph.nodes.length).fill(-1);
  const nodes: WalkNode[] = [];
  graph.nodes.forEach((n, i) => {
    if (!aliveNodes[i]) return;
    remap[i] = nodes.length;
    nodes.push({ ...n, id: nodes.length });
  });
  const edges: WalkEdge[] = [];
  graph.edges.forEach((e, i) => {
    if (!aliveEdges[i] || remap[e.a] < 0 || remap[e.b] < 0) return;
    edges.push({ ...e, id: edges.length, a: remap[e.a], b: remap[e.b] });
  });
  return { width: graph.width, height: graph.height, nodes, edges };
}

/**
 * ひげ（短い行き止まりの枝）を刈り込み、次数 2 のノードを消してエッジをつなぐ。
 *
 * 細線化は通路の角や壁の凹凸から短い枝を生やす。枝の長さが
 * 「付け根の通路半幅 × spurFactor + minSpur」より短ければ通路ではなく
 * ノイズとみなして消す。行き止まりの本物の通路は長いので残る。
 */
export function simplifyGraph(graph: WalkGraph, spurFactor = 1.5, minSpur = 3, iterations = 3): WalkGraph {
  let g = graph;
  for (let it = 0; it < iterations; it++) {
    const inc = incidentEdges(g);
    const aliveNodes = g.nodes.map(() => true);
    const aliveEdges = g.edges.map(() => true);
    let removed = 0;
    for (const n of g.nodes) {
      if (inc[n.id].length !== 1) continue;
      const e = g.edges[inc[n.id][0]];
      const other = e.a === n.id ? e.b : e.a;
      if (other === n.id) continue;
      if (inc[other].length < 3) continue; // 付け根が分岐点のものだけ（1 本道の端は残す）
      const limit = g.nodes[other].clearance * spurFactor + minSpur;
      if (e.length < limit) {
        aliveNodes[n.id] = false;
        aliveEdges[e.id] = false;
        removed++;
      }
    }
    g = mergeDegreeTwo(compact(g, aliveNodes, aliveEdges));
    if (removed === 0) break;
  }
  return g;
}

/** 次数 2（自己ループでない 2 本のエッジだけが付く）のノードを消して 2 本を 1 本にする */
export function mergeDegreeTwo(graph: WalkGraph): WalkGraph {
  const nodes = graph.nodes.map(n => ({ ...n }));
  let edges: (WalkEdge | null)[] = graph.edges.map(e => ({ ...e, path: e.path.slice(), widths: e.widths.slice() }));
  const aliveNodes = nodes.map(() => true);

  const incident = () => {
    const inc: number[][] = nodes.map(() => []);
    edges.forEach((e, i) => {
      if (!e) return;
      inc[e.a].push(i);
      if (e.b !== e.a) inc[e.b].push(i);
    });
    return inc;
  };

  let inc = incident();
  for (const n of nodes) {
    if (n.kind === 'poi') continue;
    const list = inc[n.id];
    if (list.length !== 2) continue;
    const [i1, i2] = list;
    const e1 = edges[i1]!;
    const e2 = edges[i2]!;
    if (e1.a === e1.b || e2.a === e2.b || i1 === i2) continue;
    // e1 を「x → n」、e2 を「n → y」の向きにそろえて連結
    const p1 = e1.b === n.id ? e1.path : e1.path.slice().reverse();
    const x = e1.b === n.id ? e1.a : e1.b;
    const w1 = e1.b === n.id ? e1.widths : e1.widths.slice().reverse();
    const p2 = e2.a === n.id ? e2.path : e2.path.slice().reverse();
    const w2 = e2.a === n.id ? e2.widths : e2.widths.slice().reverse();
    const y = e2.a === n.id ? e2.b : e2.a;
    const merged = makeEdge(i1, x, y, p1.concat(p2.slice(1)), w1.concat(w2.slice(1)));
    edges[i1] = merged;
    edges[i2] = null;
    aliveNodes[n.id] = false;
    inc = incident();
  }
  edges = edges.filter(Boolean);
  const aliveEdges = edges.map(() => true);
  return compact({ ...graph, nodes, edges: edges as WalkEdge[] }, aliveNodes, aliveEdges);
}

/** 指定ノードを含む連結成分だけを残す（省略時は総延長が最大の成分） */
export function keepComponent(graph: WalkGraph, nodeId?: number): WalkGraph {
  if (graph.nodes.length === 0) return graph;
  const inc = incidentEdges(graph);
  const comp = new Int32Array(graph.nodes.length).fill(-1);
  const lengths: number[] = [];
  for (const start of graph.nodes) {
    if (comp[start.id] !== -1) continue;
    const c = lengths.length;
    let len = 0;
    const stack = [start.id];
    comp[start.id] = c;
    while (stack.length) {
      const v = stack.pop()!;
      for (const ei of inc[v]) {
        const e = graph.edges[ei];
        if (e.a === v) len += e.length; // 各エッジを片側で 1 回だけ数える
        const u = e.a === v ? e.b : e.a;
        if (comp[u] === -1) { comp[u] = c; stack.push(u); }
      }
    }
    lengths.push(len);
  }
  let target = nodeId != null ? comp[nodeId] : -1;
  if (target < 0) target = lengths.indexOf(Math.max(...lengths));
  const aliveNodes = graph.nodes.map(n => comp[n.id] === target);
  const aliveEdges = graph.edges.map(e => comp[e.a] === target);
  return compact(graph, aliveNodes, aliveEdges);
}

export interface SnapResult {
  edge: number;
  /** 吸着した線分の始点の添字（path[segment] → path[segment + 1]） */
  segment: number;
  /** 線分上の位置（0〜1） */
  t: number;
  point: Point;
  distance: number;
}

/** p に最も近いエッジ上の点を探す（各エッジの折れ線の線分へ垂線を下ろす） */
export function nearestOnGraph(graph: WalkGraph, p: Point): SnapResult | null {
  let best: SnapResult | null = null;
  for (const e of graph.edges) {
    const path = e.path;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const len2 = vx * vx + vy * vy;
      let t = len2 === 0 ? 0 : ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
      t = Math.max(0, Math.min(1, t));
      const qx = a.x + vx * t;
      const qy = a.y + vy * t;
      const d = (qx - p.x) * (qx - p.x) + (qy - p.y) * (qy - p.y);
      if (!best || d < best.distance) best = { edge: e.id, segment: i, t, point: { x: qx, y: qy }, distance: d };
    }
  }
  if (best) best.distance = Math.sqrt(best.distance);
  return best;
}

/**
 * 地点（サークル・入口など）をグラフに差し込み、そのノード id を返す。
 * 最寄りのエッジ上の点でエッジを 2 本に分け、分割点を地点ノードにする。
 * graph は破壊的に変更する（呼び出し側で複製してから使う）。
 */
export function insertPoi(graph: WalkGraph, p: Point): number | null {
  const snap = nearestOnGraph(graph, p);
  if (!snap) return null;
  const e = graph.edges[snap.edge];
  const id = graph.nodes.length;
  graph.nodes.push({
    id,
    x: snap.point.x,
    y: snap.point.y,
    kind: 'poi',
    clearance: (e.meanWidth || 0) / 2,
  });

  const lastSeg = e.path.length - 2;
  const atStart = snap.segment === 0 && snap.t <= 1e-9;
  const atEnd = snap.segment === lastSeg && snap.t >= 1 - 1e-9;
  if (atStart || atEnd || e.path.length < 2) {
    // ちょうどノードの位置。長さ 0 のエッジでつなぐ。
    const at = atEnd ? e.b : e.a;
    const wv = atEnd ? e.widths[e.widths.length - 1] : e.widths[0];
    graph.edges.push(makeEdge(graph.edges.length, at, id, [snap.point, snap.point], [wv, wv]));
    return id;
  }
  const s = snap.segment;
  const wSnap = e.widths[s] + (e.widths[s + 1] - e.widths[s]) * snap.t;
  const first = e.path.slice(0, s + 1).concat([snap.point]);
  const second = [snap.point].concat(e.path.slice(s + 1));
  const e1 = makeEdge(e.id, e.a, id, first, e.widths.slice(0, s + 1).concat([wSnap]));
  const e2 = makeEdge(graph.edges.length, id, e.b, second, [wSnap].concat(e.widths.slice(s + 1)));
  graph.edges[e.id] = e1;
  graph.edges.push(e2);
  return id;
}

/** グラフを深くコピーする（insertPoi で元のグラフを壊さないため） */
export function cloneGraph(graph: WalkGraph): WalkGraph {
  return {
    width: graph.width,
    height: graph.height,
    nodes: graph.nodes.map(n => ({ ...n })),
    edges: graph.edges.map(e => ({ ...e, path: e.path.slice(), widths: e.widths.slice() })),
  };
}
