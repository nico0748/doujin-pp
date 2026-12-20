import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ClipboardCopy, Download, FileText, Flag, Map as MapIcon, Maximize2, Navigation, RotateCcw, X,
} from 'lucide-react';
import { RouteMapView, type RouteMapStop } from '../components/map/RouteMapView';
import { circleItemsApi, circlesApi, eventsApi, venueMapsApi } from '../lib/api';
import type { PdfLayout } from '../lib/routePdf';
import type { Circle } from '../types';
import { Button } from '../components/ui/Button';
import { DAY_OPTIONS, priorityLevel } from '../lib/circlePriority';
import {
  ROUTE_POINTS_KEY,
  ROUTE_STRATEGY_KEY,
  STRATEGIES,
  buildSections,
  loadRoutePoints,
  lengthInMapWidths,
  moveItem,
  planSection,
  prepareMap,
  reorderForRoute,
  sectionLegs,
  routeToCsv,
  routeToText,
  sectionSequence,
  type PreparedMap,
  type RoutePoints,
  type RouteRow,
  type RouteStrategy,
  type Section,
  type SectionPlan,
} from '../lib/routeBuilder';
import type { Point, RouteLeg } from '../lib/walkable';


const METHOD_LABEL: Record<SectionPlan['method'], string> = {
  graph: '通路に沿って計算',
  straight: 'ピンの位置から計算（通路未抽出）',
  none: '会場マップなし',
};

const RouteBuilderPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: events = [] } = useQuery({ queryKey: ['events'], queryFn: eventsApi.list });
  const { data: circles = [], isLoading } = useQuery({ queryKey: ['circles'], queryFn: circlesApi.list });
  const { data: venueMaps = [] } = useQuery({ queryKey: ['venueMaps'], queryFn: venueMapsApi.list });
  const { data: circleItems = [] } = useQuery({ queryKey: ['circleItems'], queryFn: circleItemsApi.list });

  const eventId = searchParams.get('eventId') ?? events[0]?.id ?? null;
  const event = events.find(e => e.id === eventId) ?? null;

  const [day, setDay] = useState<number | null>(null);
  const [includeUndated, setIncludeUndated] = useState(true);
  const [strategy, setStrategy] = useState<RouteStrategy>(
    () => (localStorage.getItem(ROUTE_STRATEGY_KEY) as RouteStrategy | null) ?? 'shortest',
  );
  const [points, setPoints] = useState<Record<string, RoutePoints>>(loadRoutePoints);
  const [sectionOrder, setSectionOrder] = useState<string[] | null>(null);
  const [manual, setManual] = useState<{ baseKey: string; seq: Record<string, string[]> }>({ baseKey: '', seq: {} });
  const [pickerKey, setPickerKey] = useState<string | null>(null);
  const [fullKey, setFullKey] = useState<string | null>(null);
  const [hiddenMaps, setHiddenMaps] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [pdfMenu, setPdfMenu] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => { localStorage.setItem(ROUTE_STRATEGY_KEY, strategy); }, [strategy]);
  useEffect(() => { localStorage.setItem(ROUTE_POINTS_KEY, JSON.stringify(points)); }, [points]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(t);
  }, [notice]);

  // ── 対象のサークルと会場マップ ─────────────────────────────────
  const eventCircles = useMemo(() => circles.filter(c => c.eventId === (eventId ?? undefined)), [circles, eventId]);
  const pending = useMemo(() => eventCircles.filter(c => c.status === 'pending'), [eventCircles]);
  const scopeCircles = useMemo(
    () => pending.filter(c => day == null || c.day === day || (includeUndated && c.day == null)),
    [pending, day, includeUndated],
  );
  const dayCounts = useMemo(() => {
    const m = new Map<number, number>();
    for (const c of pending) if (c.day != null) m.set(c.day, (m.get(c.day) ?? 0) + 1);
    return m;
  }, [pending]);
  const dayChoices = useMemo(
    () => [...new Set([...DAY_OPTIONS.filter(d => dayCounts.has(d)), ...dayCounts.keys()])].sort((a, b) => a - b),
    [dayCounts],
  );

  const prepared = useMemo(
    () => venueMaps.filter(m => m.eventId === (eventId ?? undefined)).map(prepareMap),
    [venueMaps, eventId],
  );

  const sections = useMemo(() => buildSections(scopeCircles, prepared), [scopeCircles, prepared]);
  const plans = useMemo(() => {
    const m = new Map<string, SectionPlan>();
    for (const s of sections) m.set(s.key, planSection(s, strategy, s.map ? points[s.map.map.id] : undefined));
    return m;
  }, [sections, strategy, points]);

  // 条件が変わったら手動の並べ替えは捨てる
  const baseKey = useMemo(
    () => [strategy, JSON.stringify(points), day, includeUndated, scopeCircles.map(c => c.id).sort().join(',')].join('|'),
    [strategy, points, day, includeUndated, scopeCircles],
  );
  const seqOf = (s: Section): string[] => {
    const auto = sectionSequence(plans.get(s.key)!);
    const edited = manual.baseKey === baseKey ? manual.seq[s.key] : undefined;
    if (!edited) return auto;
    const valid = new Set(auto);
    const kept = edited.filter(id => valid.has(id));
    return [...kept, ...auto.filter(id => !kept.includes(id))];
  };

  const orderedSections = useMemo(() => {
    if (!sectionOrder) return sections;
    const rank = (k: string) => {
      const i = sectionOrder.indexOf(k);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...sections].sort((a, b) => rank(a.key) - rank(b.key));
  }, [sections, sectionOrder]);

  const circleById = useMemo(() => new Map(circles.map(c => [c.id, c])), [circles]);

  const rows: RouteRow[] = orderedSections.flatMap(s => {
    const plan = plans.get(s.key)!;
    const unreachable = new Set(plan.unreachable);
    const unplaced = new Set(plan.unplaced);
    return seqOf(s).map(id => ({
      circle: circleById.get(id)!,
      hall: s.hall,
      state: unplaced.has(id) ? 'unplaced' as const : unreachable.has(id) ? 'unreachable' as const : 'ok' as const,
    })).filter(r => r.circle);
  });

  const numberOf = new Map(rows.map((r, i) => [r.circle.id, i + 1]));

  /** 区間の地図表示用（今の並び順の線と番号） */
  const mapViewOf = (s: Section): { pm: PreparedMap; legs: RouteLeg[]; stops: RouteMapStop[]; pts: RoutePoints } | null => {
    if (!s.map) return null;
    const plan = plans.get(s.key)!;
    const pts = points[s.map.map.id] ?? {};
    const seq = seqOf(s);
    const legs = sectionLegs(s.map, plan, seq, strategy, pts);
    const stops: RouteMapStop[] = seq
      .filter(id => plan.located[id])
      .map(id => ({
        id,
        x: plan.located[id].x,
        y: plan.located[id].y,
        label: String(numberOf.get(id) ?? ''),
        tone: plan.unreachable.includes(id) ? 'warn' as const : 'normal' as const,
      }));
    return { pm: s.map, legs, stops, pts };
  };

  // ── 操作 ─────────────────────────────────────────────────────
  const moveCircle = (s: Section, index: number, delta: number) => {
    const seq = moveItem(seqOf(s), index, delta);
    setManual(m => ({ baseKey, seq: { ...(m.baseKey === baseKey ? m.seq : {}), [s.key]: seq } }));
  };
  const moveSection = (index: number, delta: number) => {
    setSectionOrder(moveItem(orderedSections.map(s => s.key), index, delta));
  };
  const resetManual = () => {
    setManual({ baseKey: '', seq: {} });
    setSectionOrder(null);
  };
  const manualEdited = (manual.baseKey === baseKey && Object.keys(manual.seq).length > 0) || sectionOrder != null;

  const title = `${event?.name ?? ''}${day ? ` ${day}日目` : ''} 巡回ルート（${STRATEGIES.find(s => s.value === strategy)?.label}）`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(routeToText(title, rows));
      setNotice('ルートをコピーしました');
    } catch {
      setNotice('コピーできませんでした');
    }
  };

  const handlePdf = async (layout: PdfLayout) => {
    setPdfMenu(false);
    setPdfBusy(true);
    try {
      // PDF 作成は使うときだけ読み込む
      const { buildRoutePdf, summarizeItems } = await import('../lib/routePdf');
      const sections = orderedSections.flatMap(s => {
        const view = mapViewOf(s);
        if (!view || view.stops.length === 0) return [];
        const page = view.pm.map.page ?? 1;
        return [{
          title: `${s.hall || 'ホール未設定'}${page > 1 ? ` ${page}ページ目` : ''}`,
          imageUrl: view.pm.map.imageDataUrl,
          width: view.pm.width,
          height: view.pm.height,
          legs: view.legs,
          stops: view.stops.map(st => ({ x: st.x, y: st.y, label: st.label, warn: st.tone === 'warn' })),
          start: view.pts.start,
          goal: view.pts.goal,
        }];
      });
      const pdfRows = rows.map((r, i) => {
        const p = priorityLevel(r.circle.priority);
        return {
          n: i + 1,
          hall: r.hall,
          space: [r.circle.block, r.circle.number].filter(Boolean).join('-'),
          name: r.circle.name,
          author: r.circle.author,
          priority: p.hex ? { label: p.label, hex: p.hex } : null,
          day: r.circle.day ?? null,
          note: r.state === 'unplaced' ? '位置未設定' : r.state === 'unreachable' ? '通路未接続' : '',
          items: summarizeItems(circleItems.filter(it => it.circleId === r.circle.id && it.status === 'pending')),
        };
      });
      const bytes = await buildRoutePdf({
        title,
        subtitle: `${rows.length} サークル ・ ${new Date().toLocaleDateString('ja-JP')} 作成`,
        layout,
        sections,
        rows: pdfRows,
      });
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(event?.name ?? 'route').replace(/[\\/:*?"<>|]/g, '_')}${day ? `_${day}日目` : ''}_ルート${layout === 'landscape' ? '_横1枚' : ''}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'PDF を作れませんでした');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleCsv = () => {
    const blob = new Blob([routeToCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(event?.name ?? 'route').replace(/[\\/:*?"<>|]/g, '_')}${day ? `_${day}日目` : ''}_ルート.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSave = async () => {
    if (rows.length === 0) return;
    setSaving(true);
    try {
      const changes = reorderForRoute(eventCircles, rows.map(r => r.circle.id));
      const now = Date.now();
      await Promise.all(changes.map(c => circlesApi.update(c.id, { order: c.order, updatedAt: now })));
      await queryClient.invalidateQueries({ queryKey: ['circles'] });
      navigate(`/shopping/nav?eventId=${eventId}`);
    } catch {
      setNotice('保存できませんでした。通信状態を確認してください');
    } finally {
      setSaving(false);
    }
  };

  const setPoint = (mapId: string, kind: 'start' | 'goal', p: Point | null) => {
    setPoints(prev => ({ ...prev, [mapId]: { ...prev[mapId], [kind]: p } }));
  };

  if (isLoading) {
    return <div className="flex items-center justify-center min-h-[60vh] text-zinc-400">読み込み中…</div>;
  }

  let rowNumber = 0;

  return (
    <div className="max-w-2xl mx-auto px-4 py-4 pb-28 space-y-4">
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate('/shopping')}
          className="flex items-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="text-sm">戻る</span>
        </button>
        <h1 className="text-base font-bold text-zinc-100">巡回ルートを作る</h1>
        <span className="w-12" />
      </div>

      {/* 範囲 */}
      <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
        <label className="flex items-center gap-3">
          <span className="text-sm text-zinc-400 w-14 flex-shrink-0">即売会</span>
          <select
            value={eventId ?? ''}
            onChange={e => {
              setSearchParams({ eventId: e.target.value });
              setDay(null);
              resetManual();
            }}
            className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100"
          >
            {events.map(ev => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
          </select>
        </label>
        {dayChoices.length > 0 && (
          <div className="flex items-center gap-3">
            <span className="text-sm text-zinc-400 w-14 flex-shrink-0">日程</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {[null, ...dayChoices].map(d => (
                <button
                  key={d ?? 'all'}
                  type="button"
                  onClick={() => setDay(d)}
                  aria-pressed={day === d}
                  className={clsx(
                    'px-2.5 py-1 text-xs rounded-full border transition-colors',
                    day === d ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  {d ? `${d}日目（${dayCounts.get(d)}）` : '全日程'}
                </button>
              ))}
              {day != null && (
                <label className="flex items-center gap-1.5 text-xs text-zinc-400 ml-1">
                  <input type="checkbox" checked={includeUndated} onChange={e => setIncludeUndated(e.target.checked)} />
                  日程未設定も含める
                </label>
              )}
            </div>
          </div>
        )}
        <div className="flex items-start gap-3">
          <span className="text-sm text-zinc-400 w-14 flex-shrink-0 pt-1.5">方針</span>
          <div className="grid grid-cols-3 gap-1.5 flex-1" role="radiogroup" aria-label="ルートの方針">
            {STRATEGIES.map(s => (
              <button
                key={s.value}
                type="button"
                role="radio"
                aria-checked={strategy === s.value}
                onClick={() => setStrategy(s.value)}
                className={clsx(
                  'rounded-lg border px-2 py-1.5 text-left transition-colors',
                  strategy === s.value ? 'border-emerald-500 bg-emerald-500/10' : 'border-zinc-700 hover:border-zinc-500',
                )}
              >
                <div className={clsx('text-sm font-medium', strategy === s.value ? 'text-emerald-400' : 'text-zinc-200')}>{s.label}</div>
                <div className="text-[11px] leading-tight text-zinc-500 mt-0.5">{s.description}</div>
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-zinc-500">
          未購入のサークル {scopeCircles.length} 件が対象です。ホールごとに回る順番を計算し、ホールの順番は ↑↓ で入れ替えられます。
        </p>
      </section>

      {scopeCircles.length === 0 && (
        <div className="text-center text-sm text-zinc-500 py-10">対象のサークルがありません。</div>
      )}

      {/* ホールごとのルート */}
      {orderedSections.map((s, si) => {
        const plan = plans.get(s.key)!;
        const seq = seqOf(s);
        const pts = s.map ? points[s.map.map.id] : undefined;
        const widths = lengthInMapWidths(plan, s.map);
        return (
          <section key={s.key} className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800">
              <div className="flex-1 min-w-0">
                <div className="font-bold text-zinc-100">
                  {s.hall || 'ホール未設定'}
                  {s.map && (s.map.map.page ?? 1) > 1 && <span className="text-zinc-500 font-normal text-sm"> {s.map.map.page}ページ目</span>}
                </div>
                <div className="text-xs text-zinc-500">
                  {METHOD_LABEL[plan.method]}
                  {plan.order.length > 1 && widths > 0 && ` ・ 歩く距離 マップ幅の約 ${widths.toFixed(1)} 倍`}
                </div>
              </div>
              {s.map && (
                <button
                  type="button"
                  aria-pressed={!hiddenMaps.has(s.key)}
                  onClick={() => setHiddenMaps(prev => {
                    const next = new Set(prev);
                    if (next.has(s.key)) next.delete(s.key); else next.add(s.key);
                    return next;
                  })}
                  className={clsx(
                    'p-1.5 rounded-lg border transition-colors',
                    hiddenMaps.has(s.key) ? 'border-zinc-700 text-zinc-500' : 'border-zinc-600 text-zinc-200',
                  )}
                  title="地図でルートを見る"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                </button>
              )}
              {s.map && (
                <button
                  type="button"
                  onClick={() => setPickerKey(s.key)}
                  className={clsx(
                    'flex items-center gap-1 px-2 py-1 text-xs rounded-lg border transition-colors',
                    pts?.start || pts?.goal ? 'border-emerald-700 text-emerald-400' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  <Flag className="w-3.5 h-3.5" />
                  {pts?.start || pts?.goal ? 'スタート・ゴール設定済み' : 'スタート・ゴール'}
                </button>
              )}
              {orderedSections.length > 1 && (
                <div className="flex flex-col">
                  <button type="button" aria-label="このホールを前へ" disabled={si === 0} onClick={() => moveSection(si, -1)} className="p-0.5 text-zinc-500 hover:text-zinc-200 disabled:opacity-30">
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label="このホールを後ろへ" disabled={si === orderedSections.length - 1} onClick={() => moveSection(si, 1)} className="p-0.5 text-zinc-500 hover:text-zinc-200 disabled:opacity-30">
                    <ArrowDown className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
            {s.map && !hiddenMaps.has(s.key) && (() => {
              const view = mapViewOf(s)!;
              return (
                <div className="relative border-b border-zinc-800 bg-zinc-950 max-h-[60vh] overflow-auto">
                  <RouteMapView
                    imageUrl={view.pm.map.imageDataUrl}
                    alt={`${s.hall}の巡回ルート`}
                    width={view.pm.width}
                    height={view.pm.height}
                    legs={view.legs}
                    stops={view.stops}
                    start={view.pts.start}
                    goal={view.pts.goal}
                  />
                  <button
                    type="button"
                    onClick={() => setFullKey(s.key)}
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-zinc-900/80 text-zinc-200 hover:bg-zinc-800"
                    aria-label="地図を大きく表示"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })()}
            <ol className="divide-y divide-zinc-800/70">
              {seq.map((id, i) => {
                const c = circleById.get(id);
                if (!c) return null;
                rowNumber += 1;
                const state = plan.unplaced.includes(id) ? 'unplaced' : plan.unreachable.includes(id) ? 'unreachable' : 'ok';
                return (
                  <RouteRowItem
                    key={id}
                    n={rowNumber}
                    circle={c}
                    state={state}
                    pinFallback={!!s.map?.index && plan.located[id]?.source === 'pin'}
                    canUp={i > 0}
                    canDown={i < seq.length - 1}
                    onUp={() => moveCircle(s, i, -1)}
                    onDown={() => moveCircle(s, i, 1)}
                  />
                );
              })}
            </ol>
          </section>
        );
      })}

      {scopeCircles.length > 0 && (
        <p className="text-xs text-zinc-500 leading-relaxed">
          位置は、会場マップの島にブロック名・番号を付けていればスペースの通路側、なければ置いたピンから決まります。
          どちらもないサークルは「位置未設定」として最後に並びます。<Link to="/map" className="text-emerald-500 hover:underline">マップ</Link>でピンを置くか、歩行領域エディタで島に番号を付けてください。
        </p>
      )}

      {/* 操作 */}
      {rows.length > 0 && (
        <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] sm:bottom-0 inset-x-0 z-30 px-4 pb-3 pointer-events-none">
          <div className="max-w-2xl mx-auto bg-zinc-900/95 backdrop-blur border border-zinc-700 rounded-2xl p-2 flex items-center gap-1.5 pointer-events-auto">
            <button type="button" onClick={handleCopy} className="flex items-center gap-1 px-2.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800 rounded-lg">
              <ClipboardCopy className="w-4 h-4" />コピー
            </button>
            <button type="button" onClick={handleCsv} className="flex items-center gap-1 px-2.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800 rounded-lg">
              <Download className="w-4 h-4" />CSV
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setPdfMenu(v => !v)}
                disabled={pdfBusy}
                aria-expanded={pdfMenu}
                className="flex items-center gap-1 px-2.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800 rounded-lg disabled:opacity-50"
              >
                <FileText className="w-4 h-4" />{pdfBusy ? '作成中…' : 'PDF'}
              </button>
              {pdfMenu && (
                <div className="absolute bottom-full mb-2 left-0 w-56 bg-zinc-900 border border-zinc-700 rounded-xl shadow-xl p-1" role="menu">
                  <button type="button" role="menuitem" onClick={() => handlePdf('separate')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-zinc-800">
                    <div className="text-sm text-zinc-100">地図とリストを別ページ</div>
                    <div className="text-[11px] text-zinc-500">ホールごとの地図 ＋ A4 縦のリスト</div>
                  </button>
                  <button type="button" role="menuitem" onClick={() => handlePdf('landscape')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-zinc-800">
                    <div className="text-sm text-zinc-100">A4 横 1 枚</div>
                    <div className="text-[11px] text-zinc-500">左に地図、右にリスト</div>
                  </button>
                </div>
              )}
            </div>
            {manualEdited && (
              <button type="button" onClick={resetManual} className="flex items-center gap-1 px-2.5 py-2 text-xs text-zinc-400 hover:bg-zinc-800 rounded-lg" title="手動の並べ替えを取り消す">
                <RotateCcw className="w-4 h-4" />戻す
              </button>
            )}
            <Button className="ml-auto h-10" onClick={handleSave} disabled={saving}>
              <Navigation className="w-4 h-4 mr-1.5" />
              {saving ? '保存中…' : 'この順番でナビ開始'}
            </Button>
          </div>
        </div>
      )}

      {notice && (
        <div role="status" className="fixed bottom-40 sm:bottom-24 left-1/2 -translate-x-1/2 z-40 bg-zinc-100 text-zinc-900 text-sm px-4 py-2 rounded-full shadow-lg">
          {notice}
        </div>
      )}

      {(() => {
        const s = orderedSections.find(x => x.key === pickerKey);
        const view = s ? mapViewOf(s) : null;
        if (!s || !view) return null;
        return (
          <RoutePointPicker
            view={view}
            hall={s.hall}
            onChange={(kind, p) => setPoint(view.pm.map.id, kind, p)}
            onClose={() => setPickerKey(null)}
          />
        );
      })()}

      {(() => {
        const s = orderedSections.find(x => x.key === fullKey);
        const view = s ? mapViewOf(s) : null;
        if (!s || !view) return null;
        return createPortal(
          <div className="fixed inset-0 z-50 bg-black/90 flex flex-col" role="dialog" aria-modal="true" aria-label={`${s.hall}の巡回ルート`}>
            <div className="flex items-center gap-2 p-3 bg-zinc-900 border-b border-zinc-800">
              <span className="font-bold text-zinc-100">{s.hall}</span>
              <span className="text-xs text-zinc-500">番号の順に回ります</span>
              <button type="button" onClick={() => setFullKey(null)} className="ml-auto p-2 text-zinc-400 hover:text-zinc-100" aria-label="閉じる">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3">
              <RouteMapView
                className="min-w-[900px]"
                imageUrl={view.pm.map.imageDataUrl}
                alt={`${s.hall}の巡回ルート`}
                width={view.pm.width}
                height={view.pm.height}
                legs={view.legs}
                stops={view.stops}
                start={view.pts.start}
                goal={view.pts.goal}
              />
            </div>
          </div>,
          document.body,
        );
      })()}
    </div>
  );
};

// ── 1 行 ───────────────────────────────────────────────────────

const RouteRowItem: React.FC<{
  n: number;
  circle: Circle;
  state: 'ok' | 'unreachable' | 'unplaced';
  /** 島ラベルのあるマップなのに番号が見つからず、ピンで代用した */
  pinFallback: boolean;
  canUp: boolean;
  canDown: boolean;
  onUp: () => void;
  onDown: () => void;
}> = ({ n, circle, state, pinFallback, canUp, canDown, onUp, onDown }) => {
  const p = priorityLevel(circle.priority);
  const space = [circle.block, circle.number].filter(Boolean).join('-');
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <span className={clsx(
        'w-7 h-7 flex-shrink-0 rounded-full text-xs font-bold flex items-center justify-center',
        state === 'ok' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400',
      )}>
        {n}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          {space && <span className="font-mono text-sm text-zinc-300">{space}</span>}
          {p.hex && (
            <span className="px-1.5 py-px text-[10px] font-bold rounded" style={{ backgroundColor: `${p.hex}33`, color: p.hex }}>
              {p.label}
            </span>
          )}
          {circle.day != null && <span className="text-[10px] text-zinc-500">{circle.day}日目</span>}
        </div>
        <div className="text-sm text-zinc-100 truncate">{circle.name}</div>
        {state !== 'ok' ? (
          <div className="flex items-center gap-1 text-[11px] text-amber-400">
            <AlertTriangle className="w-3 h-3" />
            {state === 'unplaced' ? '位置未設定（ピンも島の番号もありません）' : '通路がつながっていません'}
          </div>
        ) : pinFallback ? (
          <div className="text-[11px] text-zinc-500">島の番号に見つからないためピンの位置で計算</div>
        ) : null}
      </div>
      <div className="flex flex-col">
        <button type="button" aria-label="前へ" disabled={!canUp} onClick={onUp} className="p-0.5 text-zinc-500 hover:text-zinc-200 disabled:opacity-30">
          <ArrowUp className="w-4 h-4" />
        </button>
        <button type="button" aria-label="後ろへ" disabled={!canDown} onClick={onDown} className="p-0.5 text-zinc-500 hover:text-zinc-200 disabled:opacity-30">
          <ArrowDown className="w-4 h-4" />
        </button>
      </div>
    </li>
  );
};

// ── スタート・ゴールの指定 ──────────────────────────────────────────

const RoutePointPicker: React.FC<{
  view: { pm: PreparedMap; legs: RouteLeg[]; stops: RouteMapStop[]; pts: RoutePoints };
  hall: string;
  onChange: (kind: 'start' | 'goal', p: Point | null) => void;
  onClose: () => void;
}> = ({ view, hall, onChange, onClose }) => {
  const points = view.pts;
  const [mode, setMode] = useState<'start' | 'goal'>(points.start ? 'goal' : 'start');

  const handlePick = (p: Point) => {
    onChange(mode, p);
    if (mode === 'start' && !points.goal) setMode('goal');
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/80 flex flex-col" role="dialog" aria-modal="true" aria-label="スタートとゴールを指定">
      <div className="flex items-center gap-2 p-3 bg-zinc-900 border-b border-zinc-800">
        <div className="flex rounded-lg border border-zinc-700 overflow-hidden" role="radiogroup">
          {(['start', 'goal'] as const).map(k => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={mode === k}
              onClick={() => setMode(k)}
              className={clsx('px-3 py-1.5 text-sm', mode === k ? (k === 'start' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white') : 'text-zinc-400')}
            >
              {k === 'start' ? 'スタート' : 'ゴール'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => onChange(mode, null)}
          disabled={!points[mode]}
          className="px-2.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-30"
        >
          {mode === 'start' ? 'スタート' : 'ゴール'}を外す
        </button>
        <span className="hidden sm:block text-xs text-zinc-500 flex-1">地図をタップして位置を指定します。スタートがなければ最も効率のよいサークルから、ゴールがなければ最後のサークルで終わります。</span>
        <button type="button" onClick={onClose} className="ml-auto p-2 text-zinc-400 hover:text-zinc-100" aria-label="閉じる">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 overflow-auto p-3">
        <RouteMapView
          className="min-w-full"
          imageUrl={view.pm.map.imageDataUrl}
          alt={`${hall}の会場マップ`}
          width={view.pm.width}
          height={view.pm.height}
          legs={view.legs}
          stops={view.stops}
          start={points.start}
          goal={points.goal}
          onImageClick={handlePick}
        />
      </div>
    </div>,
    document.body,
  );
};

export default RouteBuilderPage;
