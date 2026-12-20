// ============================================================
// 保存用のシリアライズ
//
// 歩行マスクは「0 の連続長, 1 の連続長, …」のランレングスに圧縮する。
// 会場マップのマスクは大きな塊が多いので、1200px 四方でも数 KB 程度に収まる。
// ============================================================

import type { BinaryImage, Point, WalkGraph } from './types';
import type { Island, SpaceCell } from './spaces';
import type { IslandLabels } from './labels';
import { makeEdge } from './graph';

export interface EncodedMask {
  width: number;
  height: number;
  /** 0 から始まるランレングス（先頭が 1 のときは最初の値が 0 になる） */
  runs: number[];
}

export function encodeMask(mask: BinaryImage): EncodedMask {
  const runs: number[] = [];
  let current = 0;
  let count = 0;
  for (let i = 0; i < mask.data.length; i++) {
    const v = mask.data[i] ? 1 : 0;
    if (v === current) {
      count++;
    } else {
      runs.push(count);
      current = v;
      count = 1;
    }
  }
  runs.push(count);
  return { width: mask.width, height: mask.height, runs };
}

export function decodeMask(enc: EncodedMask): BinaryImage {
  const data = new Uint8Array(enc.width * enc.height);
  let pos = 0;
  let v = 0;
  for (const run of enc.runs) {
    if (v === 1) data.fill(1, pos, pos + run);
    pos += run;
    v ^= 1;
  }
  if (pos !== data.length) throw new Error('マスクの長さが画像サイズと一致しません');
  return { width: enc.width, height: enc.height, data };
}

/** 保存用の通路グラフ。エッジの画素列は折れ線に間引いて小さくする。 */
export interface EncodedGraph {
  width: number;
  height: number;
  /** [x, y, clearance, kind(0=junction,1=end,2=poi)] の平坦な配列 */
  nodes: number[];
  /** 各エッジ: [a, b, length, x0, y0, w0, x1, y1, w1, ...]（w は通路幅） */
  edges: number[][];
}

const KIND_CODE = { junction: 0, end: 1, poi: 2 } as const;
const KIND_NAME = ['junction', 'end', 'poi'] as const;

export function encodeGraph(graph: WalkGraph, tolerance = 1): EncodedGraph {
  const nodes: number[] = [];
  for (const n of graph.nodes) {
    nodes.push(round1(n.x), round1(n.y), round1(n.clearance), KIND_CODE[n.kind]);
  }
  const edges = graph.edges.map(e => {
    // 幅も 3 次元目として間引くことで、狭くなる場所の点を残す
    const pts = simplifyPolyline(e.path.map((p, i) => ({ x: p.x, y: p.y, w: e.widths[i] ?? 0 })), tolerance);
    const flat: number[] = [e.a, e.b, round1(e.length)];
    for (const p of pts) flat.push(round1(p.x), round1(p.y), round1(p.w));
    return flat;
  });
  return { width: graph.width, height: graph.height, nodes, edges };
}

export function decodeGraph(enc: EncodedGraph): WalkGraph {
  const nodes = [];
  for (let i = 0; i < enc.nodes.length; i += 4) {
    nodes.push({
      id: i / 4,
      x: enc.nodes[i],
      y: enc.nodes[i + 1],
      clearance: enc.nodes[i + 2],
      kind: KIND_NAME[enc.nodes[i + 3]] ?? 'junction',
    });
  }
  const edges = enc.edges.map((flat, id) => {
    const path = [];
    const widths: number[] = [];
    for (let i = 3; i < flat.length; i += 3) {
      path.push({ x: flat[i], y: flat[i + 1] });
      widths.push(flat[i + 2]);
    }
    const e = makeEdge(id, flat[0], flat[1], path, widths);
    e.length = flat[2]; // 間引く前の長さを使う
    return e;
  });
  return { width: enc.width, height: enc.height, nodes, edges };
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Ramer–Douglas–Peucker 法で折れ線を間引く（端点は必ず残す）。
 * 点が w を持つときは (x, y, w) の 3 次元で距離を測る。
 */
export function simplifyPolyline<T extends { x: number; y: number; w?: number }>(points: T[], tolerance: number): T[] {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const a = points[s];
    const b = points[e];
    const ax = a.x, ay = a.y, aw = a.w ?? 0;
    const vx = b.x - ax, vy = b.y - ay, vw = (b.w ?? 0) - aw;
    const len2 = vx * vx + vy * vy + vw * vw;
    let maxD = -1;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const p = points[i];
      const px = p.x - ax, py = p.y - ay, pw = (p.w ?? 0) - aw;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * vx + py * vy + pw * vw) / len2));
      const dx = px - vx * t, dy = py - vy * t, dw = pw - vw * t;
      const d = Math.sqrt(dx * dx + dy * dy + dw * dw);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tolerance && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// ── スペース ─────────────────────────────────────────────────────────────

/** 保存用のスペース・島。cells は [x0, y0, x1, y1, side(0-4), anchorX, anchorY] を 7 個ずつ並べたもの */
export interface EncodedSpaces {
  cells: number[];
  islands: { cellIds: number[]; axis: [number, number]; rows: number }[];
}

const SIDE_CODE: Record<string, number> = { top: 1, bottom: 2, left: 3, right: 4 };
const SIDE_NAME = [null, 'top', 'bottom', 'left', 'right'] as const;

export function encodeSpaces(cells: SpaceCell[], islands: Island[]): EncodedSpaces {
  const flat: number[] = [];
  for (const c of cells) {
    flat.push(c.x0, c.y0, c.x1, c.y1, c.side ? SIDE_CODE[c.side] : 0, round1(c.anchor.x), round1(c.anchor.y));
  }
  return {
    cells: flat,
    islands: islands.map(i => ({
      cellIds: i.cellIds.slice(),
      axis: [Math.round(i.axis.x * 1000) / 1000, Math.round(i.axis.y * 1000) / 1000],
      rows: i.rows,
    })),
  };
}

export function decodeSpaces(enc: EncodedSpaces): { cells: SpaceCell[]; islands: Island[] } {
  const cells: SpaceCell[] = [];
  for (let i = 0; i < enc.cells.length; i += 7) {
    const [x0, y0, x1, y1, side, ax, ay] = enc.cells.slice(i, i + 7);
    cells.push({
      id: i / 7,
      islandId: -1,
      x0, y0, x1, y1,
      cx: (x0 + x1) / 2,
      cy: (y0 + y1) / 2,
      area: (x1 - x0 + 1) * (y1 - y0 + 1),
      side: SIDE_NAME[side] ?? null,
      anchor: { x: ax, y: ay },
    });
  }
  const islands: Island[] = enc.islands.map((isl, id) => {
    let cx = 0;
    let cy = 0;
    for (const cid of isl.cellIds) {
      cells[cid].islandId = id;
      cx += cells[cid].cx;
      cy += cells[cid].cy;
    }
    const n = Math.max(1, isl.cellIds.length);
    return { id, cellIds: isl.cellIds.slice(), cx: cx / n, cy: cy / n, axis: { x: isl.axis[0], y: isl.axis[1] }, rows: isl.rows };
  });
  return { cells, islands };
}

// ── 会場マップに保存する一式 ────────────────────────────────────────────────

/** VenueMap.walkData に保存する形。画像を差し替えたら作り直す。 */
export interface VenueWalkData {
  version: 1;
  /** 抽出に使った画像（縮小後）の大きさ。マスク・グラフ・スペースはこの座標系 */
  width: number;
  height: number;
  /** 歩ける場所として指定した点（パーセント座標） */
  seed?: Point;
  options: Record<string, unknown>;
  mask: EncodedMask;
  graph: EncodedGraph;
  spaces?: EncodedSpaces;
  /** 島 id → ブロック名・番号の付け方 */
  labels?: IslandLabels;
  /** 手で修正したか */
  edited?: boolean;
  createdAt: number;
}
