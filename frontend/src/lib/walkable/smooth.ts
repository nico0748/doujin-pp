// ============================================================
// 経路の整形
//
//   orthogonalPath … 縦横の通路は縦横に、斜めの通路だけ斜めに（ルートの既定）
//   smoothPath     … string pulling（見通せる点同士を直線で結ぶ。斜めに近道する）
//
// 骨格に沿った経路は通路の中央をなぞるため、広いエリアでも中央線に沿って
// 遠回りに見える。歩行領域の中で見通せる（線分が壁に触れない）点同士を
// 直線で結び直し、人が実際に歩く線に近づける。
// ============================================================

import type { BinaryImage, Point } from './types';
import { simplifyPolyline } from './serialize';

/** a から b への線分上の画素がすべて歩行領域なら true（Bresenham） */
export function lineOfSight(walk: BinaryImage, a: Point, b: Point): boolean {
  let x0 = Math.round(a.x);
  let y0 = Math.round(a.y);
  const x1 = Math.round(b.x);
  const y1 = Math.round(b.y);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (x0 < 0 || y0 < 0 || x0 >= walk.width || y0 >= walk.height) return false;
    if (!walk.data[y0 * walk.width + x0]) return false;
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/**
 * 貪欲な string pulling。今の基点から見通せる最も遠い点まで一気に進む。
 * 見通しは単調ではない（途中で見えなくなっても先で見えることがある）ので、
 * 最初に見えなくなった点の手前を次の基点にする保守的な方式にしている。
 */
export function smoothPath(walk: BinaryImage, points: Point[]): Point[] {
  if (points.length <= 2) return points.slice();
  const out: Point[] = [points[0]];
  let anchor = 0;
  while (anchor < points.length - 1) {
    let next = anchor + 1;
    while (next + 1 < points.length && lineOfSight(walk, points[anchor], points[next + 1])) next++;
    out.push(points[next]);
    anchor = next;
  }
  return out;
}

// ── 縦横（直交）経路 ─────────────────────────────────────────────
//
// 会場の通路はほとんどが縦か横。string pulling は広い場所で斜めに近道するが、
// 実際の会場では斜めに横切ることはまずない。そこで骨格（通路の中央線）をなぞった
// 経路を次のように整える。
//
//   1. Douglas–Peucker で中央線の細かな揺れを消し、曲がり角だけを残す
//   2. 縦横に近い線分（±tan⁻¹(axisSlope)）はぴったり縦・横にそろえる
//      （ずれは次の線分が吸収する）
//   3. 斜めの線分は L 字（横→縦 / 縦→横）に置き換えられるか試す。
//      L 字の両辺が歩行領域に収まるなら「斜めの通路ではない」ので L 字にする。
//      収まらない＝角が壁にかかるなら、それは斜めの通路そのものなので斜めのまま。
//   4. 一直線に並んだ点・長さ 0 の線分を消す
//
// 骨格の角（L 字に曲がる通路の内側）には中心線の性質上 45° の短い線分が
// できるが、これも 3 で直角の曲がり角に戻る。

export interface OrthogonalOptions {
  /** Douglas–Peucker の許容誤差（px） */
  tolerance?: number;
  /** |短辺/長辺| がこれ以下なら縦・横とみなす（既定 tan 15°） */
  axisSlope?: number;
}

type Axis = 'h' | 'v' | null;

function axisOf(a: Point, b: Point, slope: number): Axis {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  if (dx === 0 && dy === 0) return null;
  if (dy <= dx * slope) return 'h';
  if (dx <= dy * slope) return 'v';
  return null;
}

/**
 * a から b へ縦横で行く。prefer の向きを先に試し、両辺とも歩けるなら L 字の点列
 * （角と b）を返す。どちらの L 字も壁にかかるなら null。
 */
function lShape(walk: BinaryImage, a: Point, b: Point, prefer: Axis): Point[] | null {
  const hFirst = { x: b.x, y: a.y };
  const vFirst = { x: a.x, y: b.y };
  const order = prefer === 'v' ? [vFirst, hFirst] : [hFirst, vFirst];
  for (const c of order) {
    if (lineOfSight(walk, a, c) && lineOfSight(walk, c, b)) return [c, b];
  }
  return null;
}

export function orthogonalPath(walk: BinaryImage, points: Point[], options: OrthogonalOptions = {}): Point[] {
  if (points.length < 2) return points.slice();
  const tolerance = options.tolerance ?? 1.5;
  const slope = options.axisSlope ?? Math.tan((15 * Math.PI) / 180);
  const pts = simplifyPolyline(points, tolerance);
  const last = pts[pts.length - 1];

  const out: Point[] = [{ x: pts[0].x, y: pts[0].y }];
  let cur = out[0];
  let prevAxis: Axis = null;
  const push = (p: Point) => {
    out.push(p);
    cur = p;
  };

  for (let i = 1; i < pts.length; i++) {
    const q = pts[i];
    const isLast = i === pts.length - 1;
    const axis = axisOf(cur, q, slope);
    if (axis && !isLast) {
      // そろえた終点（ずれは次の線分へ持ち越す）
      const snapped = axis === 'h' ? { x: q.x, y: cur.y } : { x: cur.x, y: q.y };
      if (lineOfSight(walk, cur, snapped)) {
        push(snapped);
        prevAxis = axis;
        continue;
      }
      push({ x: q.x, y: q.y });
      prevAxis = null;
      continue;
    }
    if (axis && isLast) {
      // 終点は正確に。わずかなずれは L 字の小さな段で吸収
      const tail = lShape(walk, cur, q, axis);
      if (tail) {
        tail.forEach(push);
        prevAxis = axis;
      } else {
        push({ x: q.x, y: q.y });
      }
      continue;
    }
    // 斜め
    const l = lShape(walk, cur, q, prevAxis);
    if (l) {
      l.forEach(push);
      prevAxis = axisOf(out[out.length - 2], cur, slope);
    } else {
      push({ x: q.x, y: q.y });
      prevAxis = null;
    }
  }
  if (cur.x !== last.x || cur.y !== last.y) push({ x: last.x, y: last.y });
  return mergeCollinear(out);
}

/** 長さ 0 の線分と、同じ縦線・横線上に続く中間点を取り除く */
export function mergeCollinear(points: Point[], eps = 1e-6): Point[] {
  const dedup: Point[] = [];
  for (const p of points) {
    const q = dedup[dedup.length - 1];
    if (!q || Math.abs(q.x - p.x) > eps || Math.abs(q.y - p.y) > eps) dedup.push(p);
  }
  if (dedup.length <= 2) return dedup;
  const out: Point[] = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1];
    const b = dedup[i];
    const c = dedup[i + 1];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (Math.abs(cross) <= eps && dot >= 0) continue; // 同じ向きに一直線
    out.push(b);
  }
  out.push(dedup[dedup.length - 1]);
  return out;
}

/** 折れ線の長さ */
export function polylineLength(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return len;
}
