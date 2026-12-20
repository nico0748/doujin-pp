// ============================================================
// 巡回順の決定（開路の巡回セールスマン問題）
//
// 距離行列 D 上で「スタート s から全地点を 1 回ずつ訪れ、ゴール g で終わる
// （g を決めないときはどこで終わってもよい）」順番を求める。
//   - 地点が少ないとき（EXACT_LIMIT 以下）: Held–Karp の動的計画法で厳密解
//       dp[S][j] = S を訪問済みで j にいるときの最小コスト   O(2^n · n^2)
//   - 多いとき: 最近傍法で初期解 → 2-opt と Or-opt で局所改善
// ============================================================

export type DistanceMatrix = number[][];

export const EXACT_LIMIT = 12;

export interface TourProblem {
  dist: DistanceMatrix;
  start: number;
  /** 終点。null ならどこで終わってもよい */
  end: number | null;
  /** 訪れる地点（start, end を含まない） */
  targets: number[];
}

/** 経路のコスト（start → order... → end） */
export function tourCost(p: TourProblem, order: number[]): number {
  let cost = 0;
  let cur = p.start;
  for (const t of order) {
    cost += p.dist[cur][t];
    cur = t;
  }
  if (p.end != null) cost += p.dist[cur][p.end];
  return cost;
}

/** 巡回順（targets の並べ替え）を返す */
export function solveTour(p: TourProblem): number[] {
  if (p.targets.length <= 1) return p.targets.slice();
  if (p.targets.length <= EXACT_LIMIT) return heldKarp(p);
  return heuristicTour(p);
}

/**
 * 近似解。性質の違う 2 つの初期解（最近傍法・最安挿入法）をそれぞれ
 * 2-opt / Or-opt で局所改善し、良い方を採る。局所最適に捕まる確率を下げるため。
 */
export function heuristicTour(p: TourProblem): number[] {
  const a = improve(p, nearestNeighbor(p));
  const b = improve(p, cheapestInsertion(p));
  return tourCost(p, a) <= tourCost(p, b) ? a : b;
}

/**
 * 最安挿入法: start（と end）だけの経路から始め、挿入による増分が最小になる
 * 地点・位置の組を 1 つずつ選んで差し込む。O(n^3)。
 */
export function cheapestInsertion(p: TourProblem): number[] {
  const VIRTUAL = -1;
  const dd = (a: number, b: number) => (a === VIRTUAL || b === VIRTUAL ? 0 : p.dist[a][b]);
  const seq = [p.start, p.end ?? VIRTUAL];
  const left = new Set(p.targets);
  while (left.size > 0) {
    let bestT = -1;
    let bestPos = 1;
    let bestInc = Infinity;
    for (const t of left) {
      for (let i = 0; i < seq.length - 1; i++) {
        const inc = dd(seq[i], t) + dd(t, seq[i + 1]) - dd(seq[i], seq[i + 1]);
        if (inc < bestInc) { bestInc = inc; bestT = t; bestPos = i + 1; }
      }
    }
    seq.splice(bestPos, 0, bestT);
    left.delete(bestT);
  }
  return seq.slice(1, -1);
}

/** Held–Karp の動的計画法による厳密解 */
export function heldKarp(p: TourProblem): number[] {
  const n = p.targets.length;
  const full = (1 << n) - 1;
  const size = 1 << n;
  const dp = new Float64Array(size * n).fill(Infinity);
  const parent = new Int8Array(size * n).fill(-1);
  const d = (i: number, j: number) => p.dist[p.targets[i]][p.targets[j]];

  for (let j = 0; j < n; j++) dp[(1 << j) * n + j] = p.dist[p.start][p.targets[j]];
  for (let s = 1; s <= full; s++) {
    for (let j = 0; j < n; j++) {
      if (!(s & (1 << j))) continue;
      const cur = dp[s * n + j];
      if (cur === Infinity) continue;
      for (let k = 0; k < n; k++) {
        if (s & (1 << k)) continue;
        const ns = s | (1 << k);
        const nc = cur + d(j, k);
        if (nc < dp[ns * n + k]) {
          dp[ns * n + k] = nc;
          parent[ns * n + k] = j;
        }
      }
    }
  }
  let bestJ = 0;
  let best = Infinity;
  for (let j = 0; j < n; j++) {
    const c = dp[full * n + j] + (p.end != null ? p.dist[p.targets[j]][p.end] : 0);
    if (c < best) { best = c; bestJ = j; }
  }
  const order: number[] = [];
  let s = full;
  let j = bestJ;
  while (j >= 0) {
    order.push(p.targets[j]);
    const pj = parent[s * n + j];
    s &= ~(1 << j);
    j = pj;
  }
  return order.reverse();
}

/** 最近傍法: 今いる地点から一番近い未訪問地点へ進む */
export function nearestNeighbor(p: TourProblem): number[] {
  const left = new Set(p.targets);
  const order: number[] = [];
  let cur = p.start;
  while (left.size > 0) {
    let best = -1;
    let bestD = Infinity;
    for (const t of left) {
      const dd = p.dist[cur][t];
      if (dd < bestD || best === -1) { bestD = dd; best = t; }
    }
    order.push(best);
    left.delete(best);
    cur = best;
  }
  return order;
}

/**
 * 2-opt と Or-opt を改善がなくなるまで交互にかける。
 *   2-opt : 区間 [i, j] を反転する（交差した経路をほどく）
 *   Or-opt: 長さ 1〜3 の区間を別の位置へ移す（向きの反転も試す）
 * 距離は対称（無向グラフ上の最短距離）なので、変化量は前後の辺だけで O(1) で求まる。
 * 開路は「start … end」の列として扱い、end が null のときは
 * どの地点からも距離 0 の仮想終点を置いて同じ式で扱う。
 */
export function improve(p: TourProblem, initial: number[], maxRounds = 50): number[] {
  const VIRTUAL = -1;
  const dd = (a: number, b: number) => (a === VIRTUAL || b === VIRTUAL ? 0 : p.dist[a][b]);
  let s = [p.start, ...initial, p.end ?? VIRTUAL];
  const eps = 1e-9;

  for (let round = 0; round < maxRounds; round++) {
    let improved = false;
    const last = s.length - 1;

    // 2-opt: s[i..j] を反転（1 <= i < j <= last-1）
    for (let i = 1; i < last - 1; i++) {
      for (let j = i + 1; j < last; j++) {
        const delta = dd(s[i - 1], s[j]) + dd(s[i], s[j + 1]) - dd(s[i - 1], s[i]) - dd(s[j], s[j + 1]);
        if (delta < -eps) {
          const mid = s.slice(i, j + 1).reverse();
          s = s.slice(0, i).concat(mid, s.slice(j + 1));
          improved = true;
        }
      }
    }

    // Or-opt: s[i..i+L-1] を s[k] と s[k+1] の間へ
    for (let L = 1; L <= 3; L++) {
      for (let i = 1; i + L - 1 <= s.length - 2; i++) {
        const j = i + L - 1;
        const removeGain = dd(s[i - 1], s[i]) + dd(s[j], s[j + 1]) - dd(s[i - 1], s[j + 1]);
        let bestDelta = -eps;
        let bestK = -1;
        let bestRev = false;
        for (let k = 0; k < s.length - 1; k++) {
          if (k >= i - 1 && k <= j) continue;
          const base = dd(s[k], s[k + 1]);
          const fwd = dd(s[k], s[i]) + dd(s[j], s[k + 1]) - base - removeGain;
          const rev = dd(s[k], s[j]) + dd(s[i], s[k + 1]) - base - removeGain;
          if (fwd < bestDelta) { bestDelta = fwd; bestK = k; bestRev = false; }
          if (rev < bestDelta) { bestDelta = rev; bestK = k; bestRev = true; }
        }
        if (bestK >= 0) {
          const seg = s.slice(i, j + 1);
          if (bestRev) seg.reverse();
          const rest = s.slice(0, i).concat(s.slice(j + 1));
          // 区間を抜いた後の挿入位置（k は抜く前の添字）
          const k = bestK < i ? bestK : bestK - L;
          s = rest.slice(0, k + 1).concat(seg, rest.slice(k + 1));
          improved = true;
        }
      }
    }

    if (!improved) break;
  }
  return s.slice(1, -1);
}

/**
 * 層（重要度）ごとに順番を決める。tiers[0] を全部回ってから tiers[1] へ…。
 * 各層は「前の層の最後の地点」から始まる開路として解き、最後の層だけ end へ向かう。
 */
export function solveTiered(
  dist: DistanceMatrix,
  start: number,
  end: number | null,
  tiers: number[][],
): number[] {
  const nonEmpty = tiers.filter(t => t.length > 0);
  const order: number[] = [];
  let cur = start;
  nonEmpty.forEach((tier, i) => {
    const isLast = i === nonEmpty.length - 1;
    const part = solveTour({ dist, start: cur, end: isLast ? end : null, targets: tier });
    order.push(...part);
    if (part.length > 0) cur = part[part.length - 1];
  });
  return order;
}
