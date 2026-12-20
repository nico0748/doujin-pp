import { describe, expect, it } from 'vitest';
import type { Circle, VenueMap } from '../../types';
import {
  buildSections,
  planSection,
  planStraight,
  prepareMap,
  legBetween,
  reorderForRoute,
  sectionLegs,
  routeToCsv,
  routeToText,
  sectionSequence,
} from '../routeBuilder';
import { encodeGraph, encodeMask, extractWalkGraph, graphToPercent } from '../walkable';
import { hallMap } from '../walkable/__tests__/synthetic';

let seq = 0;
function circle(p: Partial<Circle>): Circle {
  seq += 1;
  return {
    id: p.id ?? `c${seq}`,
    eventId: 'ev',
    name: p.name ?? `サークル${seq}`,
    author: '',
    hall: '東1',
    block: 'A',
    number: String(seq),
    order: seq,
    status: 'pending',
    createdAt: 0,
    updatedAt: 0,
    ...p,
  };
}

function venueMap(p: Partial<VenueMap>): VenueMap {
  return { id: p.id ?? `m-${p.hall}`, eventId: 'ev', hall: '東1', imageDataUrl: '', createdAt: 0, updatedAt: 0, ...p };
}

describe('区間分け', () => {
  it('買い物リストの順でホールを並べ、ピンのページで区間を分ける', () => {
    const maps = [
      venueMap({ id: 'p1', hall: '東2', page: 1 }),
      venueMap({ id: 'p2', hall: '東2', page: 2 }),
      venueMap({ id: 'w', hall: '東10' }),
    ].map(prepareMap);
    const cs = [
      circle({ hall: '東2' }),
      circle({ hall: '東10' }),
      circle({ hall: '東2', mapX: 10, mapY: 10, mapPage: 2 }),
      circle({ hall: '西1' }),
      circle({ hall: '東2' }),
    ];
    const secs = buildSections(cs, maps);
    expect(secs.map(s => `${s.hall}/${s.page}`)).toEqual(['東2/1', '東10/1', '東2/2', '西1/1']);
    expect(secs[0].circles.map(c => c.id)).toEqual([cs[0].id, cs[4].id]);
    expect(secs[2].circles.map(c => c.id)).toEqual([cs[2].id]);
    expect(secs[3].map).toBeNull();
  });

  it('マップのないホールは今の順番のまま、重要度優先なら重要度順', () => {
    const cs = [circle({ hall: '南', priority: 0 }), circle({ hall: '南', priority: 3 }), circle({ hall: '南', priority: 1 })];
    const [sec] = buildSections(cs, []);
    expect(planSection(sec, 'shortest').unplaced).toEqual(cs.map(c => c.id));
    const pri = planSection(sec, 'priority');
    expect(pri.method).toBe('none');
    expect(pri.unplaced).toEqual([cs[1].id, cs[2].id, cs[0].id]);
  });
});

describe('通路データのないマップ（縦横の距離）', () => {
  const stops = [
    { id: 'b', x: 50, y: 10 },
    { id: 'c', x: 90, y: 10 },
    { id: 'a', x: 10, y: 10 },
  ];

  it('スタート未指定なら端から回り、区間は縦横の L 字', () => {
    const r = planStraight(stops, 'shortest', null, null);
    expect([['a', 'b', 'c'], ['c', 'b', 'a']]).toContainEqual(r.order);
    expect(r.totalLength).toBeCloseTo(80);
    const withStart = planStraight([{ id: 'x', x: 40, y: 30 }], 'shortest', { x: 10, y: 10 }, null);
    expect(withStart.legs[0].points).toEqual([{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 30 }]);
    expect(withStart.totalLength).toBe(50);
  });

  it('重要度優先は金から先に回る', () => {
    const r = planStraight(
      [{ id: 'near', x: 20, y: 10, priority: 0 }, { id: 'gold', x: 90, y: 10, priority: 3 }],
      'priority', { x: 10, y: 10 }, null,
    );
    expect(r.order).toEqual(['gold', 'near']);
  });
});

describe('通路グラフのあるマップ', () => {
  const extracted = extractWalkGraph(hallMap().toImage(), { textMaxSizeRatio: 0.03, seed: { x: 50, y: 36 } });
  const g = extracted.graph;
  const map = venueMap({
    id: 'hall',
    walkData: {
      version: 1, width: g.width, height: g.height, options: {},
      mask: encodeMask(extracted.walk), graph: encodeGraph(g), createdAt: 0,
    },
  });
  const pin = (x: number, y: number) => {
    const p = graphToPercent(g, { x, y });
    return { mapX: p.x, mapY: p.y, mapPage: 1 };
  };

  it('ピンの位置から通路に沿って回り、経路は縦横だけ', () => {
    const pm = prepareMap(map);
    expect(pm.graph).not.toBeNull();
    const cs = [circle({ ...pin(300, 110) }), circle({ ...pin(100, 110) }), circle({ ...pin(200, 110) }), circle({})];
    const [sec] = buildSections(cs, [pm]);
    const plan = planSection(sec, 'shortest', { start: graphToPercent(g, { x: 30, y: 110 }) });
    expect(plan.method).toBe('graph');
    expect(plan.order).toEqual([cs[1].id, cs[2].id, cs[0].id]);
    expect(plan.unplaced).toEqual([cs[3].id]);
    expect(sectionSequence(plan)).toEqual([cs[1].id, cs[2].id, cs[0].id, cs[3].id]);
    for (const leg of plan.legs) {
      for (let i = 1; i < leg.points.length; i++) {
        const a = leg.points[i - 1];
        const b = leg.points[i];
        expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeLessThan(1e-6);
      }
    }
  });
});

describe('地図に引く線', () => {
  const extracted = extractWalkGraph(hallMap().toImage(), { textMaxSizeRatio: 0.03, seed: { x: 50, y: 36 } });
  const g = extracted.graph;
  const pm = prepareMap(venueMap({
    id: 'hall2',
    walkData: {
      version: 1, width: g.width, height: g.height, options: {},
      mask: encodeMask(extracted.walk), graph: encodeGraph(g), createdAt: 0,
    },
  }));
  const pin = (x: number, y: number) => {
    const p = graphToPercent(g, { x, y });
    return { mapX: p.x, mapY: p.y, mapPage: 1 };
  };
  const cs = [circle({ ...pin(100, 110) }), circle({ ...pin(200, 110) }), circle({ ...pin(300, 110) })];
  const [sec] = buildSections(cs, [pm]);
  const plan = planSection(sec, 'shortest');

  it('計算どおりの順番なら計画の線をそのまま使う', () => {
    expect(sectionLegs(pm, plan, sectionSequence(plan), 'shortest')).toBe(plan.legs);
  });

  it('手で並べ替えたら、その順番どおりに通路に沿って線を引き直す', () => {
    const manual = [cs[2].id, cs[0].id, cs[1].id];
    const legs = sectionLegs(pm, plan, manual, 'shortest');
    expect(legs.map(l => [l.from, l.to])).toEqual([[cs[2].id, cs[0].id], [cs[0].id, cs[1].id]]);
    for (const leg of legs) {
      for (const p of leg.points) expect(extracted.walk.data[Math.round(p.y) * g.width + Math.round(p.x)]).toBe(1);
    }
    expect(legs[0].length).toBeGreaterThan(190);
  });

  it('ナビの 1 区間は前のサークルから次のサークルへ', () => {
    const legs = legBetween(pm, { x: 100, y: 110 }, { x: 300, y: 110 });
    expect(legs).toHaveLength(1);
    expect(legs[0].length).toBeCloseTo(200, -1);
    const noGraph = legBetween(prepareMap(venueMap({ id: 'x' })), { x: 10, y: 10 }, { x: 40, y: 30 });
    expect(noGraph[0].points).toEqual([{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 30 }]);
  });
});

describe('保存と書き出し', () => {
  it('ルートのサークルを先頭から番号付けし、残りは今の順で後ろへ', () => {
    const cs = [circle({ order: 1 }), circle({ order: 2 }), circle({ order: 3 }), circle({ order: 4 })];
    const changes = reorderForRoute(cs, [cs[2].id, cs[0].id]);
    const order = new Map(cs.map(c => [c.id, c.order]));
    for (const ch of changes) order.set(ch.id, ch.order);
    expect([...order.entries()].sort((a, b) => a[1] - b[1]).map(e => e[0])).toEqual([cs[2].id, cs[0].id, cs[1].id, cs[3].id]);
    expect(changes.find(c => c.id === cs[3].id)).toBeUndefined(); // 変わらない行は更新しない
  });

  it('テキストはホールごとに見出しを付け、CSV は BOM 付きでカンマを囲む', () => {
    const a = circle({ hall: '東1', block: 'A', number: '01a', name: 'あ,い', priority: 3 });
    const b = circle({ hall: '東2', block: 'B', number: '02', name: 'う' });
    const rows = [
      { circle: a, hall: '東1', state: 'ok' as const },
      { circle: b, hall: '東2', state: 'unplaced' as const },
    ];
    const text = routeToText('C107 巡回ルート', rows);
    expect(text).toContain('■ 東1\n1. A-01a あ,い（金）');
    expect(text).toContain('■ 東2\n2. B-02 う（位置未設定）');
    const csv = routeToCsv(rows);
    expect(csv.startsWith('\ufeff順番,ホール')).toBe(true);
    expect(csv).toContain('1,東1,A,01a,"あ,い",,,金,');
  });
});
