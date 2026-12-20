// ============================================================
// 経路の平滑化（string pulling）
//
// 骨格に沿った経路は通路の中央をなぞるため、広いエリアでも中央線に沿って
// 遠回りに見える。歩行領域の中で見通せる（線分が壁に触れない）点同士を
// 直線で結び直し、人が実際に歩く線に近づける。
// ============================================================

import type { BinaryImage, Point } from './types';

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

/** 折れ線の長さ */
export function polylineLength(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return len;
}
