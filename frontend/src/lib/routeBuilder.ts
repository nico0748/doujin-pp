// ============================================================
// 巡回ルート作成（ルート作成画面のロジック）
//
//   サークル → ホール・ページごとの区間に分ける
//   区間ごとに「位置」を決める
//     1. 会場マップの島ラベルがあれば ブロック＋番号 → スペースの通路側入口点
//     2. なければ置いたピンの位置
//   通路グラフがある区間は planRoute（Dijkstra＋開路 TSP）、
//   ない区間はピン間のマンハッタン距離（縦横移動）で同じ TSP を解く。
// ============================================================

import type { Circle, VenueMap } from '../types';
import {
  buildSpaceIndex,
  decodeGraph,
  decodeMask,
  decodeSpaces,
  graphToPercent,
  percentToGraph,
  planRoute,
  traceRoute,
  type BinaryImage,
  type Point,
  type RouteLeg,
  type RouteStrategy,
  type SpaceIndex,
  type WalkGraph,
} from './walkable';
import { solveTiered, solveTour, type DistanceMatrix } from './walkable/tsp';
import { priorityLevel, sortByPriority } from './circlePriority';

export type { RouteStrategy } from './walkable';

export const STRATEGIES: { value: RouteStrategy; label: string; description: string }[] = [
  { value: 'shortest', label: '最短', description: '歩く距離が最短' },
  { value: 'priority', label: '重要度優先', description: '金→銀→銅→無印' },
  { value: 'wideAisles', label: '広い通路', description: '狭い通路を避ける' },
];

export const ROUTE_STRATEGY_KEY = 'doujin_pp_route_strategy';
/** 会場マップ id → スタート・ゴール。端末ごとに localStorage に保存する */
export const ROUTE_POINTS_KEY = 'doujin_pp_route_points';

export function loadRoutePoints(): Record<string, RoutePoints> {
  try {
    const raw = localStorage.getItem(ROUTE_POINTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, RoutePoints>) : {};
  } catch {
    return {};
  }
}

/** マップ上のスタート・ゴール（パーセント座標 0〜100） */
export interface RoutePoints {
  start?: Point | null;
  goal?: Point | null;
}

// ── 会場マップの準備 ───────────────────────────────────────────────

export interface PreparedMap {
  map: VenueMap;
  /** 位置・経路の座標系。通路データがあれば抽出時の画像サイズ、なければ 0〜100 */
  width: number;
  height: number;
  graph: WalkGraph | null;
  walk: BinaryImage | null;
  index: SpaceIndex | null;
}

export function prepareMap(map: VenueMap): PreparedMap {
  const wd = map.walkData;
  if (!wd) return { map, width: 101, height: 101, graph: null, walk: null, index: null };
  try {
    const graph = decodeGraph(wd.graph);
    const walk = decodeMask(wd.mask);
    let index: SpaceIndex | null = null;
    if (wd.spaces && wd.labels && Object.keys(wd.labels).length > 0) {
      const { cells, islands } = decodeSpaces(wd.spaces);
      index = buildSpaceIndex(cells, islands, wd.labels);
    }
    return { map, width: wd.width, height: wd.height, graph: graph.edges.length > 0 ? graph : null, walk, index };
  } catch {
    return { map, width: 101, height: 101, graph: null, walk: null, index: null };
  }
}

export type LocateSource = 'space' | 'pin';

export interface Located {
  /** 区間の座標系（PreparedMap.width/height）での位置 */
  x: number;
  y: number;
  source: LocateSource;
}

export function locateCircle(pm: PreparedMap, circle: Circle): Located | null {
  if (pm.index) {
    const loc = pm.index.locate(circle.block, circle.number);
    if (loc) return { x: loc.anchor.x, y: loc.anchor.y, source: 'space' };
  }
  if (circle.mapX != null && circle.mapY != null && (circle.mapPage ?? 1) === (pm.map.page ?? 1)) {
    const p = percentToGraph(pm, { x: circle.mapX, y: circle.mapY });
    return { ...p, source: 'pin' };
  }
  return null;
}

// ── 区間分け ─────────────────────────────────────────────────────

export interface Section {
  key: string;
  hall: string;
  page: number;
  map: PreparedMap | null;
  circles: Circle[];
}

export function sectionKey(hall: string, page: number): string {
  return `${hall}\u0000${page}`;
}

const collator = new Intl.Collator('ja', { numeric: true });

/**
 * サークルをホール・マップのページごとに分ける。
 * 島ラベルで位置が分かるページを優先し、次にピンのページ、どちらもなければ 1 ページ目。
 * 区間の並びは今の買い物リストの順番（各区間で最も前にいるサークル）に従う。
 */
export function buildSections(circles: Circle[], maps: PreparedMap[]): Section[] {
  const byKey = new Map<string, Section>();
  const mapsOfHall = new Map<string, PreparedMap[]>();
  for (const pm of maps) {
    const list = mapsOfHall.get(pm.map.hall) ?? [];
    list.push(pm);
    mapsOfHall.set(pm.map.hall, list);
  }
  for (const list of mapsOfHall.values()) list.sort((a, b) => (a.map.page ?? 1) - (b.map.page ?? 1));

  for (const c of circles) {
    const hallMaps = mapsOfHall.get(c.hall) ?? [];
    let pm = hallMaps.find(m => m.index?.locate(c.block, c.number));
    if (!pm && c.mapX != null) pm = hallMaps.find(m => (m.map.page ?? 1) === (c.mapPage ?? 1));
    if (!pm) pm = hallMaps[0];
    const page = pm ? pm.map.page ?? 1 : 1;
    const key = sectionKey(c.hall, page);
    let sec = byKey.get(key);
    if (!sec) {
      sec = { key, hall: c.hall, page, map: pm ?? null, circles: [] };
      byKey.set(key, sec);
    }
    sec.circles.push(c);
  }

  // ホールの順番は、今の買い物リストで先に来るサークルがいるホールから
  const first = (s: Section) => Math.min(...s.circles.map(c => c.order));
  return [...byKey.values()].sort((a, b) =>
    first(a) - first(b) || collator.compare(a.hall, b.hall) || a.page - b.page);
}

// ── 区間ごとの計画 ─────────────────────────────────────────────────

export type SectionMethod = 'graph' | 'straight' | 'none';

export interface SectionPlan {
  key: string;
  method: SectionMethod;
  /** 回る順（位置が分かったサークル） */
  order: string[];
  /** 通路でつながっていなかったサークル */
  unreachable: string[];
  /** 位置が分からなかったサークル（ラベルもピンもない） */
  unplaced: string[];
  /** 区間の座標系での経路。直線距離のときは地点を結ぶ線分 */
  legs: RouteLeg[];
  totalLength: number;
  located: Record<string, Located>;
}

function keepOrder(circles: Circle[], strategy: RouteStrategy): Circle[] {
  const sorted = [...circles].sort((a, b) => a.order - b.order);
  return strategy === 'priority' ? sortByPriority(sorted) : sorted;
}

export function planSection(section: Section, strategy: RouteStrategy, points: RoutePoints = {}): SectionPlan {
  const pm = section.map;
  const base: SectionPlan = {
    key: section.key, method: 'none', order: [], unreachable: [], unplaced: [], legs: [], totalLength: 0, located: {},
  };
  if (!pm) {
    return { ...base, unplaced: keepOrder(section.circles, strategy).map(c => c.id) };
  }

  const placed: Circle[] = [];
  const unplacedCircles: Circle[] = [];
  for (const c of section.circles) {
    const loc = locateCircle(pm, c);
    if (loc) {
      base.located[c.id] = loc;
      placed.push(c);
    } else {
      unplacedCircles.push(c);
    }
  }
  // 同じ位置の重複はそのまま扱う（TSP 上は距離 0）
  const stops = keepOrder(placed, strategy).map(c => ({
    id: c.id,
    x: base.located[c.id].x,
    y: base.located[c.id].y,
    priority: c.priority ?? 0,
  }));
  const unplaced = keepOrder(unplacedCircles, strategy).map(c => c.id);
  const start = points.start ? percentToGraph(pm, points.start) : null;
  const goal = points.goal ? percentToGraph(pm, points.goal) : null;

  if (stops.length === 0) return { ...base, method: pm.graph ? 'graph' : 'straight', unplaced };

  if (pm.graph) {
    const plan = planRoute(pm.graph, {
      strategy, start, goal, stops, walk: pm.walk ?? undefined,
    });
    return {
      ...base,
      method: 'graph',
      order: plan.order,
      unreachable: plan.unreachable,
      unplaced,
      legs: plan.legs,
      totalLength: plan.totalLength,
    };
  }

  const straight = planStraight(stops, strategy, start, goal);
  return { ...base, method: 'straight', unplaced, ...straight };
}

/**
 * 通路データがないマップ用。会場の通路は基本的に縦横なので、地点間の距離は
 * マンハッタン距離（縦の移動 + 横の移動）とし、経路も L 字で結ぶ。
 */
export function planStraight(
  stops: { id: string; x: number; y: number; priority?: number }[],
  strategy: RouteStrategy,
  start: Point | null,
  goal: Point | null,
): { order: string[]; legs: RouteLeg[]; totalLength: number } {
  const k = stops.length;
  const pts: (Point | null)[] = [start, ...stops.map(s => ({ x: s.x, y: s.y })), goal];
  const size = k + 2;
  const dist: DistanceMatrix = Array.from({ length: size }, () => new Array(size).fill(Infinity));
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size; j++) {
      const a = pts[i];
      const b = pts[j];
      if (!start && (i === 0 || j === 0)) dist[i][j] = 0; // スタート未指定: 仮想スタートから距離 0
      else if (a && b) dist[i][j] = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    }
  }
  const targets = stops.map((_, i) => i + 1);
  const end = goal ? k + 1 : null;
  const orderIdx = strategy === 'priority'
    ? solveTiered(dist, 0, end, [...new Set(stops.map(s => s.priority ?? 0))].sort((a, b) => b - a)
      .map(l => targets.filter(t => (stops[t - 1].priority ?? 0) === l)))
    : solveTour({ dist, start: 0, end, targets });

  const seq = [...(start ? [0] : []), ...orderIdx, ...(end != null ? [end] : [])];
  const idOf = (i: number) => (i === 0 ? 'start' : i <= k ? stops[i - 1].id : 'goal');
  const legs: RouteLeg[] = [];
  let totalLength = 0;
  for (let s = 0; s + 1 < seq.length; s++) {
    const a = pts[seq[s]]!;
    const b = pts[seq[s + 1]]!;
    const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const points = lPath(a, b);
    legs.push({ from: idOf(seq[s]), to: idOf(seq[s + 1]), length, points });
    totalLength += length;
  }
  return { order: orderIdx.map(i => stops[i - 1].id), legs, totalLength };
}

/** 縦横の L 字（横 → 縦） */
export function lPath(a: Point, b: Point): Point[] {
  return a.x === b.x || a.y === b.y ? [a, b] : [a, { x: b.x, y: a.y }, b];
}

/**
 * 手で並べ替えた順番（seq）の線を引く。計算した順番のままなら計画の線をそのまま使う。
 * 位置不明・通路未接続のサークルは飛ばす。
 */
export function sectionLegs(
  pm: PreparedMap | null,
  plan: SectionPlan,
  seq: string[],
  strategy: RouteStrategy,
  points: RoutePoints = {},
): RouteLeg[] {
  if (!pm) return [];
  const skip = new Set([...plan.unplaced, ...plan.unreachable]);
  const ids = seq.filter(id => !skip.has(id) && plan.located[id]);
  if (ids.length === plan.order.length && ids.every((id, i) => id === plan.order[i])) return plan.legs;

  const stops: { id: string; x: number; y: number }[] = [];
  if (points.start) stops.push({ id: 'start', ...percentToGraph(pm, points.start) });
  for (const id of ids) stops.push({ id, x: plan.located[id].x, y: plan.located[id].y });
  if (points.goal) stops.push({ id: 'goal', ...percentToGraph(pm, points.goal) });

  if (pm.graph) return traceRoute(pm.graph, stops, { strategy, walk: pm.walk ?? undefined });
  const legs: RouteLeg[] = [];
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = { x: stops[i].x, y: stops[i].y };
    const b = { x: stops[i + 1].x, y: stops[i + 1].y };
    legs.push({ from: stops[i].id, to: stops[i + 1].id, length: Math.abs(a.x - b.x) + Math.abs(a.y - b.y), points: lPath(a, b) });
  }
  return legs;
}

/** ナビ用: 1 区間（前に回ったサークル or スタート → 次のサークル）の線 */
export function legBetween(pm: PreparedMap, from: Point, to: Point): RouteLeg[] {
  const stops = [{ id: 'from', ...from }, { id: 'to', ...to }];
  if (pm.graph) return traceRoute(pm.graph, stops, { strategy: 'shortest', walk: pm.walk ?? undefined });
  return [{ from: 'from', to: 'to', length: Math.abs(from.x - to.x) + Math.abs(from.y - to.y), points: lPath(from, to) }];
}

/** 区間の距離を「マップ幅の何倍か」で表す（会場の縮尺が分からないため） */
export function lengthInMapWidths(plan: SectionPlan, pm: PreparedMap | null): number {
  if (!pm) return 0;
  return plan.totalLength / Math.max(1, pm.width - 1);
}

export function locatedToPercent(pm: PreparedMap, loc: Located): Point {
  return graphToPercent(pm, loc);
}

// ── 並べ替え・保存 ─────────────────────────────────────────────────

/** 区間内の表示順（回る順 → つながっていない → 位置不明） */
export function sectionSequence(plan: SectionPlan): string[] {
  return [...plan.order, ...plan.unreachable, ...plan.unplaced];
}

export function moveItem<T>(list: T[], index: number, delta: number): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/**
 * ルートの順番を order に反映する。ルートに含めたサークルを 1, 2, … とし、
 * それ以外（他の日程・購入済みなど）は今の並びのまま後ろに続ける。
 * 変わるサークルだけを返す。
 */
export function reorderForRoute(eventCircles: Circle[], routeIds: string[]): { id: string; order: number }[] {
  const inRoute = new Set(routeIds);
  const rest = [...eventCircles].filter(c => !inRoute.has(c.id)).sort((a, b) => a.order - b.order);
  const byId = new Map(eventCircles.map(c => [c.id, c]));
  const next = [...routeIds.filter(id => byId.has(id)), ...rest.map(c => c.id)];
  const changes: { id: string; order: number }[] = [];
  next.forEach((id, i) => {
    if (byId.get(id)!.order !== i + 1) changes.push({ id, order: i + 1 });
  });
  return changes;
}

// ── 書き出し ─────────────────────────────────────────────────────

export interface RouteRow {
  circle: Circle;
  hall: string;
  /** 'ok' | 'unreachable'（通路でつながっていない） | 'unplaced'（位置不明） */
  state: 'ok' | 'unreachable' | 'unplaced';
}

export function spaceLabel(c: Circle): string {
  return [c.hall, [c.block, c.number].filter(Boolean).join('-')].filter(Boolean).join(' ');
}

export function routeToText(title: string, rows: RouteRow[]): string {
  const lines = [title];
  let hall: string | null = null;
  rows.forEach((r, i) => {
    if (r.hall !== hall) {
      hall = r.hall;
      lines.push('', `■ ${hall || 'ホール未設定'}`);
    }
    const p = priorityLevel(r.circle.priority);
    const tags = [p.value > 0 ? p.label : null, r.state === 'unplaced' ? '位置未設定' : r.state === 'unreachable' ? '通路未接続' : null]
      .filter(Boolean).join('・');
    const space = [r.circle.block, r.circle.number].filter(Boolean).join('-');
    lines.push(`${i + 1}. ${space ? `${space} ` : ''}${r.circle.name}${r.circle.author ? ` / ${r.circle.author}` : ''}${tags ? `（${tags}）` : ''}`);
  });
  return lines.join('\n');
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function routeToCsv(rows: RouteRow[]): string {
  const header = ['順番', 'ホール', 'ブロック', '番号', 'サークル名', '作家', '参加日', '重要度', '備考'];
  const body = rows.map((r, i) => [
    i + 1,
    r.hall,
    r.circle.block,
    r.circle.number,
    r.circle.name,
    r.circle.author,
    r.circle.day ?? '',
    priorityLevel(r.circle.priority).label,
    r.state === 'unplaced' ? '位置未設定' : r.state === 'unreachable' ? '通路未接続' : '',
  ].map(csvCell).join(','));
  // Excel で文字化けしないよう BOM を付ける
  return '\ufeff' + [header.join(','), ...body].join('\r\n');
}
