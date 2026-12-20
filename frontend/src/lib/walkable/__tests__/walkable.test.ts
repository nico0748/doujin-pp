import { describe, expect, it } from 'vitest';
import { DIAGONAL, diagonalMap, hallMap, Canvas } from './synthetic';
import { otsuThreshold, toGrayscale } from '../binarize';
import { distanceTransform } from '../distanceTransform';
import { thin } from '../skeleton';
import { extractWalkGraph, percentToGraph } from '../pipeline';
import { planRoute, traceRoute } from '../planRoute';
import { cheapestInsertion, heldKarp, heuristicTour, improve, nearestNeighbor, solveTiered, tourCost, type TourProblem } from '../tsp';
import { decodeGraph, decodeMask, encodeGraph, encodeMask, simplifyPolyline } from '../serialize';
import { lineOfSight, mergeCollinear, orthogonalPath } from '../smooth';
import { incidentEdges } from '../graph';
import type { BinaryImage, Point, WalkGraph } from '../types';

const OPTS = { textMaxSizeRatio: 0.03, seed: { x: 50, y: 36 } };

function at(img: BinaryImage, x: number, y: number): number {
  return img.data[y * img.width + x];
}

function isConnected(g: WalkGraph): boolean {
  if (g.nodes.length === 0) return false;
  const inc = incidentEdges(g);
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const v = stack.pop()!;
    for (const ei of inc[v]) {
      const e = g.edges[ei];
      const u = e.a === v ? e.b : e.a;
      if (!seen.has(u)) { seen.add(u); stack.push(u); }
    }
  }
  return seen.size === g.nodes.length;
}

/** 疑似乱数（テストを再現可能にするため） */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('2 値化', () => {
  it('大津の閾値は 2 つの山の間に来る', () => {
    const c = new Canvas(100, 100);
    c.fill(0, 0, 49, 99, 40);
    c.fill(50, 0, 99, 99, 220);
    const t = otsuThreshold(toGrayscale(c.toImage()));
    expect(t).toBeGreaterThanOrEqual(40);
    expect(t).toBeLessThan(220);
  });
});

describe('距離変換', () => {
  it('総当たりで求めた最寄りの 0 までの距離と一致する', () => {
    const r = rng(1);
    const w = 23;
    const h = 17;
    const data = new Uint8Array(w * h);
    for (let i = 0; i < data.length; i++) data[i] = r() < 0.85 ? 1 : 0;
    const dt = distanceTransform({ width: w, height: h, data });
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!data[y * w + x]) { expect(dt[y * w + x]).toBe(0); continue; }
        // 画像の外も壁として扱う
        let best = Math.min(x + 1, y + 1, w - x, h - y);
        for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
          if (!data[yy * w + xx]) best = Math.min(best, Math.hypot(xx - x, yy - y));
        }
        expect(dt[y * w + x]).toBeCloseTo(best, 4);
      }
    }
  });
});

describe('細線化', () => {
  it('太い帯は 1px 幅の線になる（2×2 の塊が残らない）', () => {
    const w = 60;
    const h = 30;
    const data = new Uint8Array(w * h);
    for (let y = 5; y < 25; y++) for (let x = 5; x < 55; x++) data[y * w + x] = 1;
    const sk = thin({ width: w, height: h, data });
    let count = 0;
    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w - 1; x++) {
        const p = y * w + x;
        count += sk.data[p];
        const block = sk.data[p] + sk.data[p + 1] + sk.data[p + w] + sk.data[p + w + 1];
        expect(block).toBeLessThan(4);
      }
    }
    expect(count).toBeGreaterThan(20);
  });
});

describe('歩行領域の抽出', () => {
  const result = extractWalkGraph(hallMap().toImage(), OPTS);

  it('通路は歩けて、島の中とホールの外は歩けない', () => {
    const { walk } = result;
    expect(at(walk, 200, 110)).toBe(1); // 島 1 と島 2 の間
    expect(at(walk, 30, 200)).toBe(1); // 左の縦通路
    expect(at(walk, 200, 70)).toBe(0); // 島 1 のスペースの中
    expect(at(walk, 200, 145)).toBe(0); // 島 2 のスペースの中
    expect(at(walk, 5, 5)).toBe(0); // ホールの外
  });

  it('通路上の文字は障害物として残らない', () => {
    expect(at(result.walk, 153, 109)).toBe(1); // glyph(150, 105) の内側
  });

  it('通路幅（距離変換）は横通路の中央で約 20px', () => {
    const c = result.clearance[110 * result.walk.width + 200];
    expect(c).toBeGreaterThan(15);
    expect(c).toBeLessThan(25);
  });

  it('通路グラフは 1 つにつながっていて、島を囲むループがある', () => {
    const g = result.graph;
    expect(isConnected(g)).toBe(true);
    // 横通路 2 本と縦通路 2 本の交差点（上下の通路は角なので次数 2 で消える）
    expect(g.nodes.length).toBeGreaterThanOrEqual(4);
    // 閉路の数 = E - V + 1（連結グラフ）。島 3 つを囲むので 3 以上
    expect(g.edges.length - g.nodes.length + 1).toBeGreaterThanOrEqual(3);
  });

  it('骨格は通路の中央付近を通る（エッジ上の点はすべて歩行領域）', () => {
    for (const e of result.graph.edges) {
      for (const p of e.path) expect(at(result.walk, Math.round(p.x), Math.round(p.y))).toBe(1);
    }
  });
});

describe('ルート計画', () => {
  const result = extractWalkGraph(hallMap().toImage(), OPTS);
  const g = result.graph;

  it('島をはさんだ 2 点は島を回り込む経路になる', () => {
    const plan = planRoute(g, {
      strategy: 'shortest',
      start: { x: 200, y: 110 }, // 島 1 の下
      stops: [{ id: 'above', x: 200, y: 35 }], // 島 1 の上
    });
    expect(plan.order).toEqual(['above']);
    expect(plan.unreachable).toEqual([]);
    // 直線距離は 75px だが、島（x 60-340）の端まで回り込む必要がある
    expect(plan.totalLength).toBeGreaterThan(2 * 140);
    for (const p of plan.legs[0].points) expect(at(result.walk, Math.round(p.x), Math.round(p.y))).toBe(1);
  });

  it('平滑化した経路の各線分は壁を横切らない', () => {
    const plan = planRoute(g, {
      strategy: 'shortest',
      start: { x: 30, y: 30 },
      stops: [{ id: 'a', x: 370, y: 250 }, { id: 'b', x: 200, y: 180 }],
      walk: result.walk,
    });
    expect(plan.order.length).toBe(2);
    for (const leg of plan.legs) {
      for (let i = 1; i < leg.points.length; i++) {
        expect(lineOfSight(result.walk, leg.points[i - 1], leg.points[i])).toBe(true);
      }
    }
  });

  it('縦横の通路だけの会場では、経路は縦と横の線分だけになる（斜めに横切らない）', () => {
    const plan = planRoute(g, {
      strategy: 'shortest',
      start: { x: 30, y: 30 },
      stops: [{ id: 'a', x: 370, y: 250 }, { id: 'b', x: 200, y: 180 }, { id: 'c', x: 45, y: 260 }],
      walk: result.walk,
    });
    expect(plan.order.length).toBe(3);
    for (const leg of plan.legs) {
      for (let i = 1; i < leg.points.length; i++) {
        const a = leg.points[i - 1];
        const b = leg.points[i];
        expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeLessThan(1e-6);
      }
    }
  });

  it("pathStyle: 'free' なら見通しで斜めに近道できる", () => {
    const opts = {
      strategy: 'shortest' as const,
      start: { x: 30, y: 30 },
      stops: [{ id: 'a', x: 370, y: 250 }],
      walk: result.walk,
    };
    const free = planRoute(g, { ...opts, pathStyle: 'free' });
    const ortho = planRoute(g, opts);
    expect(free.totalLength).toBeLessThan(ortho.totalLength);
  });

  it('最短案は近い順に回り、ゴールを指定するとそこで終わる', () => {
    const plan = planRoute(g, {
      strategy: 'shortest',
      start: { x: 30, y: 110 },
      goal: { x: 370, y: 110 },
      stops: [
        { id: 'far', x: 300, y: 110 },
        { id: 'near', x: 100, y: 110 },
        { id: 'mid', x: 200, y: 110 },
      ],
    });
    expect(plan.order).toEqual(['near', 'mid', 'far']);
    expect(plan.legs[plan.legs.length - 1].to).toBe('goal');
  });

  it('スタート未指定なら端のサークルから歩き始め、往復しない', () => {
    const plan = planRoute(g, {
      strategy: 'shortest',
      stops: [
        { id: 'mid', x: 200, y: 110 },
        { id: 'far', x: 300, y: 110 },
        { id: 'near', x: 100, y: 110 },
      ],
    });
    expect([['near', 'mid', 'far'], ['far', 'mid', 'near']]).toContainEqual(plan.order);
    expect(plan.legs.length).toBe(2);
    expect(plan.legs[0].from).not.toBe('start');
    expect(plan.unreachable).toEqual([]);
    expect(plan.totalLength).toBeLessThan(260);
  });

  it('traceRoute は指定した順番のまま地点をつなぐ', () => {
    const legs = traceRoute(g, [
      { id: 'p', x: 300, y: 110 },
      { id: 'q', x: 100, y: 110 },
      { id: 'r', x: 200, y: 110 },
    ], { strategy: 'shortest', walk: result.walk });
    expect(legs.map(l => l.to)).toEqual(['q', 'r']);
    expect(legs[0].length).toBeGreaterThan(180);
  });

  it('重要度優先案は重要度の高いサークルを先に回る', () => {
    const plan = planRoute(g, {
      strategy: 'priority',
      start: { x: 30, y: 110 },
      stops: [
        { id: 'near-bronze', x: 100, y: 110, priority: 1 },
        { id: 'far-gold', x: 300, y: 250, priority: 3 },
        { id: 'mid-silver', x: 200, y: 180, priority: 2 },
      ],
    });
    expect(plan.order).toEqual(['far-gold', 'mid-silver', 'near-bronze']);
  });

  it('広い通路優先案は狭い近道より広い回り道を選ぶ', () => {
    // 左右の部屋を、上の狭い通路（6px）と下の広い通路（40px, 遠回り）でつなぐ
    const c = new Canvas(300, 200);
    c.fill(0, 0, 299, 199); // 全面を壁にして、歩ける所だけ白く抜く
    c.fill(10, 10, 80, 190, 255); // 左の部屋
    c.fill(220, 10, 290, 190, 255); // 右の部屋
    c.fill(80, 20, 220, 25, 255); // 上の狭い通路
    c.fill(80, 140, 220, 180, 255); // 下の広い通路
    const r = extractWalkGraph(c.toImage(), { seed: { x: 15, y: 50 }, minClearance: 1 });
    const start = { x: 45, y: 25 };
    const stop = { id: 'right', x: 255, y: 25 };
    const shortest = planRoute(r.graph, { strategy: 'shortest', start, stops: [stop] });
    const wide = planRoute(r.graph, { strategy: 'wideAisles', start, stops: [stop] });
    const maxY = (pts: Point[]) => Math.max(...pts.map(p => p.y));
    expect(maxY(shortest.legs[0].points)).toBeLessThan(100); // 上の近道
    expect(maxY(wide.legs[0].points)).toBeGreaterThan(130); // 下の広い通路
    expect(wide.totalLength).toBeGreaterThan(shortest.totalLength);
  });

  it('パーセント座標をグラフ座標に変換できる', () => {
    const p = percentToGraph(g, { x: 50, y: 50 });
    expect(p.x).toBeCloseTo((g.width - 1) / 2);
    expect(p.y).toBeCloseTo((g.height - 1) / 2);
  });
});

describe('巡回順（開路 TSP）', () => {
  function randomProblem(n: number, seed: number, withEnd: boolean): TourProblem {
    const r = rng(seed);
    const pts = Array.from({ length: n + 2 }, () => ({ x: r() * 100, y: r() * 100 }));
    const dist = pts.map(a => pts.map(b => Math.hypot(a.x - b.x, a.y - b.y)));
    return {
      dist,
      start: 0,
      end: withEnd ? n + 1 : null,
      targets: Array.from({ length: n }, (_, i) => i + 1),
    };
  }

  function bruteForce(p: TourProblem): number {
    let best = Infinity;
    const permute = (rest: number[], acc: number[]) => {
      if (rest.length === 0) { best = Math.min(best, tourCost(p, acc)); return; }
      rest.forEach((t, i) => permute(rest.filter((_, j) => j !== i), [...acc, t]));
    };
    permute(p.targets, []);
    return best;
  }

  it('Held–Karp は総当たりと同じ最小コストを返す', () => {
    for (let seed = 1; seed <= 5; seed++) {
      for (const withEnd of [false, true]) {
        const p = randomProblem(7, seed, withEnd);
        const order = heldKarp(p);
        expect(order.slice().sort((a, b) => a - b)).toEqual(p.targets);
        expect(tourCost(p, order)).toBeCloseTo(bruteForce(p), 6);
      }
    }
  });

  it('2-opt / Or-opt は初期解を悪くせず、近似解は最適解の 5% 以内に収まる', () => {
    for (let seed = 10; seed < 20; seed++) {
      const p = randomProblem(8, seed, seed % 2 === 0);
      for (const init of [nearestNeighbor(p), cheapestInsertion(p)]) {
        const better = improve(p, init);
        expect(better.slice().sort((a, b) => a - b)).toEqual(p.targets);
        expect(tourCost(p, better)).toBeLessThanOrEqual(tourCost(p, init) + 1e-9);
      }
      expect(tourCost(p, heuristicTour(p))).toBeLessThanOrEqual(bruteForce(p) * 1.05);
    }
  });

  it('大きな問題（120 地点）でも全地点を 1 回ずつ訪れる', () => {
    const p = randomProblem(120, 99, false);
    const order = improve(p, nearestNeighbor(p));
    expect(new Set(order).size).toBe(120);
    expect(tourCost(p, order)).toBeLessThan(tourCost(p, nearestNeighbor(p)) + 1e-9);
  });

  it('層ごとの解は層の順番を守る', () => {
    const p = randomProblem(9, 3, false);
    const tiers = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
    const order = solveTiered(p.dist, 0, null, tiers);
    expect(order.slice(0, 3).sort()).toEqual([1, 2, 3]);
    expect(order.slice(3, 6).sort()).toEqual([4, 5, 6]);
    expect(order.slice(6).sort()).toEqual([7, 8, 9]);
  });
});

describe('保存形式', () => {
  it('マスクのランレングスは元に戻る', () => {
    const r = rng(7);
    const data = new Uint8Array(50 * 40);
    for (let i = 0; i < data.length; i++) data[i] = r() < 0.5 ? 1 : 0;
    data[0] = 1;
    const mask = { width: 50, height: 40, data };
    expect(decodeMask(encodeMask(mask)).data).toEqual(data);
  });

  it('通路グラフは保存・復元しても同じ経路長になる', () => {
    const result = extractWalkGraph(hallMap().toImage(), OPTS);
    const restored = decodeGraph(encodeGraph(result.graph));
    expect(restored.nodes.length).toBe(result.graph.nodes.length);
    expect(restored.edges.length).toBe(result.graph.edges.length);
    const opts = { strategy: 'shortest' as const, start: { x: 30, y: 30 }, stops: [{ id: 'x', x: 370, y: 250 }] };
    const a = planRoute(result.graph, opts).totalLength;
    const b = planRoute(restored, opts).totalLength;
    expect(Math.abs(a - b) / a).toBeLessThan(0.05);
  });

  it('Douglas–Peucker は直線上の点を間引く', () => {
    const pts = Array.from({ length: 20 }, (_, i) => ({ x: i, y: 0 }));
    expect(simplifyPolyline(pts, 0.5)).toEqual([{ x: 0, y: 0 }, { x: 19, y: 0 }]);
  });
});

describe('縦横の経路整形', () => {
  it('斜めの通路では通路に沿って斜めに進み、部屋の中は縦横に動く', () => {
    const result = extractWalkGraph(diagonalMap().toImage(), { textMaxSizeRatio: 0.03, seed: { x: 15, y: 15 } });
    const plan = planRoute(result.graph, {
      strategy: 'shortest',
      start: { x: 40, y: 40 },
      stops: [{ id: 'b', x: 360, y: 260 }],
      walk: result.walk,
    });
    expect(plan.unreachable).toEqual([]);
    const pts = plan.legs[0].points;
    const { a, b } = DIAGONAL;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const distToCorridor = (p: { x: number; y: number }) => {
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len)));
      return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
    };
    let diagonalLength = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1];
      const q = pts[i];
      expect(lineOfSight(result.walk, p, q)).toBe(true);
      const dx = Math.abs(q.x - p.x);
      const dy = Math.abs(q.y - p.y);
      if (Math.min(dx, dy) < 1e-6) continue;
      // 斜めの線分は斜めの通路の中だけ
      expect(distToCorridor({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })).toBeLessThan(14);
      diagonalLength += Math.hypot(dx, dy);
    }
    expect(diagonalLength).toBeGreaterThan(0.7 * len);
  });

  it('広い場所の斜めの線分は L 字に置き換わる', () => {
    const walk = { width: 100, height: 100, data: new Uint8Array(100 * 100).fill(1) };
    const out = orthogonalPath(walk, [{ x: 10, y: 10 }, { x: 80, y: 60 }]);
    expect(out).toEqual([{ x: 10, y: 10 }, { x: 80, y: 10 }, { x: 80, y: 60 }]);
  });

  it('一直線に並んだ点と重複点を取り除く', () => {
    expect(mergeCollinear([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 4 }]))
      .toEqual([{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 4 }]);
  });
});
