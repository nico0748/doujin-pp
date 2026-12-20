import { describe, expect, it } from 'vitest';
import { Canvas, hallMap } from './synthetic';
import { adjacent, extractSpaces, halfAnchor, numberIsland, orderIsland, type SpaceCell } from '../spaces';
import { extractWalkGraph } from '../pipeline';
import { planRoute } from '../planRoute';

const OPTS = { textMaxSizeRatio: 0.03 };

describe('スペース区切りの抽出', () => {
  const result = extractSpaces(hallMap().toImage(), OPTS);

  it('3 つの島（14 列 × 2）のスペース 84 個を取り出す', () => {
    expect(result.cells.length).toBe(84);
    expect(result.islands.length).toBe(3);
    for (const isl of result.islands) {
      expect(isl.cellIds.length).toBe(28);
      expect(isl.rows).toBe(2);
      expect(Math.abs(isl.axis.x)).toBeGreaterThan(0.99); // 横長の島
    }
  });

  it('島の番号は上から順', () => {
    const ys = result.islands.map(i => i.cy);
    expect(ys[0]).toBeLessThan(ys[1]);
    expect(ys[1]).toBeLessThan(ys[2]);
  });

  it('スペースの大きさは格子の 1 マス（線の内側）', () => {
    for (const c of result.cells) {
      expect(c.x1 - c.x0 + 1).toBeGreaterThanOrEqual(15);
      expect(c.x1 - c.x0 + 1).toBeLessThanOrEqual(20);
      expect(c.y1 - c.y0 + 1).toBeGreaterThanOrEqual(10);
      expect(c.y1 - c.y0 + 1).toBeLessThanOrEqual(15);
    }
  });

  it('島の中は U 字に並ぶ（上の列を左→右、下の列を右→左）', () => {
    const isl = result.islands[0];
    const cells = isl.cellIds.map(id => result.cells[id]);
    const upper = cells.slice(0, 14);
    const lower = cells.slice(14);
    for (const c of upper) expect(c.cy).toBeLessThan(75);
    for (const c of lower) expect(c.cy).toBeGreaterThan(75);
    for (let i = 1; i < 14; i++) {
      expect(upper[i].cx).toBeGreaterThan(upper[i - 1].cx);
      expect(lower[i].cx).toBeLessThan(lower[i - 1].cx);
    }
  });

  it('通路側の辺は、上の列が top、下の列が bottom', () => {
    const isl = result.islands[1];
    const cells = isl.cellIds.map(id => result.cells[id]);
    for (const c of cells.slice(0, 14)) expect(c.side).toBe('top');
    for (const c of cells.slice(14)) expect(c.side).toBe('bottom');
  });

  it('入口点は歩行領域の中にあり、そこを地点にしてルートが引ける', () => {
    const walk = extractWalkGraph(hallMap().toImage(), { ...OPTS, seed: { x: 50, y: 36 } });
    for (const c of result.cells) {
      const x = Math.round(c.anchor.x);
      const y = Math.round(c.anchor.y);
      expect(walk.walk.data[y * walk.walk.width + x]).toBe(1);
    }
    const isl = result.islands[0];
    const stops = [isl.cellIds[0], isl.cellIds[20]].map(id => ({
      id: String(id), x: result.cells[id].anchor.x, y: result.cells[id].anchor.y,
    }));
    const plan = planRoute(walk.graph, { strategy: 'shortest', start: { x: 30, y: 30 }, stops });
    expect(plan.unreachable).toEqual([]);
    expect(plan.order.length).toBe(2);
  });
});

describe('壁沿いのスペース', () => {
  it('1 列の島は長軸の順に並び、通路側は内側', () => {
    const c = new Canvas(400, 200);
    c.outline(10, 10, 390, 190, 2);
    // 上の壁に沿って 10 スペース（y 11-30）。下側だけ線で閉じる
    c.fill(100, 30, 300, 30);
    for (let x = 100; x <= 300; x += 20) c.fill(x, 12, x, 30);
    const r = extractSpaces(c.toImage(), OPTS);
    expect(r.cells.length).toBe(10);
    expect(r.islands.length).toBe(1);
    const isl = r.islands[0];
    expect(isl.rows).toBe(1);
    const xs = isl.cellIds.map(id => r.cells[id].cx);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1]);
    for (const id of isl.cellIds) expect(r.cells[id].side).toBe('bottom');
  });

  it('縦長の島は縦向きの軸になる', () => {
    const c = new Canvas(300, 400);
    c.outline(10, 10, 290, 390, 2);
    // 縦に 8 スペース × 2 列
    c.outline(120, 60, 180, 300);
    c.fill(150, 60, 150, 300);
    for (let y = 90; y < 300; y += 30) c.fill(120, y, 180, y);
    const r = extractSpaces(c.toImage(), OPTS);
    expect(r.cells.length).toBe(16);
    expect(r.islands.length).toBe(1);
    expect(Math.abs(r.islands[0].axis.y)).toBeGreaterThan(0.99);
    expect(r.islands[0].rows).toBe(2);
    const sides = new Set(r.cells.map(cell => cell.side));
    expect(sides).toEqual(new Set(['left', 'right']));
  });
});

describe('番号付け', () => {
  const cell = (id: number, x: number, y: number): SpaceCell => ({
    id, islandId: 0, x0: x, y0: y, x1: x + 9, y1: y + 9, cx: x + 4.5, cy: y + 4.5, area: 100,
    side: 'top', anchor: { x: x + 4.5, y: y - 3 },
  });

  it('開始位置と向きから番号 → スペースが決まる', () => {
    const cells = [cell(0, 0, 0), cell(1, 12, 0), cell(2, 24, 0), cell(3, 24, 12), cell(4, 12, 12), cell(5, 0, 12)];
    const isl = orderIsland(0, cells);
    expect(isl.cellIds).toEqual([0, 1, 2, 3, 4, 5]);
    const fwd = numberIsland(isl, { startIndex: 0, forward: true });
    expect([...fwd.entries()]).toEqual([[1, 0], [2, 1], [3, 2], [4, 3], [5, 4], [6, 5]]);
    const back = numberIsland(isl, { startIndex: 2, forward: false, firstNumber: 10 });
    expect([...back.entries()]).toEqual([[10, 2], [11, 1], [12, 0], [13, 5], [14, 4], [15, 3]]);
  });

  it('a は数える向きの手前側、b は先の側', () => {
    const a = cell(0, 0, 0);
    const next = cell(1, 12, 0);
    expect(halfAnchor(a, 'a', next).x).toBeLessThan(a.anchor.x);
    expect(halfAnchor(a, 'b', next).x).toBeGreaterThan(a.anchor.x);
    const prev = cell(2, -12, 0);
    expect(halfAnchor(a, 'a', prev).x).toBeGreaterThan(a.anchor.x);
  });

  it('線をはさんで接するスペースは隣り合い、通路をはさむと隣り合わない', () => {
    expect(adjacent(cell(0, 0, 0), cell(1, 11, 0), 4)).toBe(true);
    expect(adjacent(cell(0, 0, 0), cell(1, 0, 11), 4)).toBe(true);
    expect(adjacent(cell(0, 0, 0), cell(1, 30, 0), 4)).toBe(false);
    expect(adjacent(cell(0, 0, 0), cell(1, 11, 11), 4)).toBe(false); // 斜め
  });
});

describe('スペースの保存形式', () => {
  it('保存・復元しても島の並び順・通路側・入口点が保たれる', async () => {
    const { encodeSpaces, decodeSpaces } = await import('../serialize');
    const r = extractSpaces(hallMap().toImage(), OPTS);
    const back = decodeSpaces(encodeSpaces(r.cells, r.islands));
    expect(back.cells.length).toBe(r.cells.length);
    expect(back.islands.map(i => i.cellIds)).toEqual(r.islands.map(i => i.cellIds));
    back.cells.forEach((c, i) => {
      expect(c.side).toBe(r.cells[i].side);
      expect(c.islandId).toBe(r.cells[i].islandId);
      expect(c.anchor.x).toBeCloseTo(r.cells[i].anchor.x, 0);
    });
  });
});
