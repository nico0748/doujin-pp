import React, { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Info, Loader2, RefreshCw, Table2 } from 'lucide-react';
import { usageApi, type UsageOverview } from '../../lib/api';
import {
  USAGE_FEATURES, formatCount, niceTicks, percent, shortDate, usageSpaceLabel,
} from '../../lib/usageStats';

/**
 * 管理画面「利用状況」タブ。
 *
 * 行動ログは取らず、登録済みのデータ（サークル・マップ・ボードなど）を数えた結果だけを見せる。
 * グラフの色は index.css の .viz-root の変数（ダーク / ライトで別の値）。
 */
export const UsageTab: React.FC = () => {
  const queryClient = useQueryClient();
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['admin', 'usage'],
    queryFn: usageApi.overview,
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <div className="text-zinc-500 text-sm flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />集計中…
      </div>
    );
  }
  if (error || !data) {
    return <div className="text-red-400 text-sm">利用状況を取得できませんでした。</div>;
  }

  const totalUsers = data.totals.users;

  return (
    <div className="viz-root space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-zinc-500 flex items-start gap-1.5 max-w-xl">
          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          新しく行動ログは取らず、登録済みのデータを数えています。PDF 出力やルート作成のように端末の中だけで終わる操作は入っていません。
        </p>
        <button
          type="button"
          onClick={() => queryClient.invalidateQueries({ queryKey: ['admin', 'usage'] })}
          disabled={isFetching}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          {new Date(data.generatedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })} 時点
        </button>
      </div>

      <div className={`grid grid-cols-2 md:grid-cols-4 gap-3 transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        <StatTile label="登録ユーザー" value={formatCount(totalUsers)} />
        <StatTile
          label="直近 7 日に使った人"
          value={formatCount(data.active.d7)}
          sub={`登録ユーザーの ${percent(data.active.d7, totalUsers)}`}
        />
        <StatTile
          label="直近 30 日に使った人"
          value={formatCount(data.active.d30)}
          sub={`登録ユーザーの ${percent(data.active.d30, totalUsers)}`}
        />
        <StatTile
          label="登録サークル"
          value={formatCount(data.totals.circles)}
          sub={`即売会 ${formatCount(data.totals.events)} 件`}
        />
      </div>
      <p className="text-[11px] text-zinc-600 -mt-4">
        「使った人」は、買い物リスト・会場マップ・仲間ボードのどれかを追加・更新した人の数です。
      </p>

      <FeatureCard data={data} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="登録されたサークル（日ごと・直近 30 日）">
          <ColumnChart
            points={data.daily.map((d) => ({ date: d.date, value: d.newCircles }))}
            unit="件"
            label="日ごとに登録されたサークルの数"
          />
        </Card>
        <Card title="使い始めた人（日ごと・直近 30 日）">
          <ColumnChart
            points={data.daily.map((d) => ({ date: d.date, value: d.newUsers }))}
            unit="人"
            label="日ごとに登録したユーザーの数"
          />
        </Card>
      </div>

      <SpaceRanking spaceDates={data.spaceDates} />
    </div>
  );
};

// ── 部品 ─────────────────────────────────────────────────────────────────────

const StatTile: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
    <div className="text-xs text-zinc-500 mb-1">{label}</div>
    <div className="text-3xl font-semibold text-zinc-100">{value}</div>
    {sub && <div className="text-[11px] text-zinc-500 mt-1">{sub}</div>}
  </div>
);

const Card: React.FC<{ title: string; action?: React.ReactNode; children: React.ReactNode }> = ({
  title, action, children,
}) => (
  <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
    <div className="flex items-center justify-between gap-3 mb-4">
      <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
      {action}
    </div>
    {children}
  </section>
);

const ViewToggle: React.FC<{ table: boolean; onChange: (table: boolean) => void }> = ({ table, onChange }) => (
  <button
    type="button"
    onClick={() => onChange(!table)}
    className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
  >
    {table ? <BarChart3 className="w-3.5 h-3.5" /> : <Table2 className="w-3.5 h-3.5" />}
    {table ? 'グラフで見る' : '表で見る'}
  </button>
);

// ── 機能ごとの利用人数（メーターの列） ───────────────────────────────────────

const FeatureCard: React.FC<{ data: UsageOverview }> = ({ data }) => {
  const [table, setTable] = useState(false);
  const total = data.totals.users;
  return (
    <Card title="機能ごとの利用人数" action={<ViewToggle table={table} onChange={setTable} />}>
      {table ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-zinc-500">
              <th className="py-1 font-normal">機能</th>
              <th className="py-1 font-normal text-right">人数</th>
              <th className="py-1 font-normal text-right">登録ユーザーに対する割合</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {USAGE_FEATURES.map((f) => (
              <tr key={f.key} className="border-t border-zinc-800">
                <td className="py-1.5 text-zinc-300">{f.label}</td>
                <td className="py-1.5 text-right text-zinc-200">{data.features[f.key].toLocaleString('ja-JP')}</td>
                <td className="py-1.5 text-right text-zinc-400">{percent(data.features[f.key], total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ul className="space-y-3">
          {USAGE_FEATURES.map((f) => {
            const n = data.features[f.key];
            const ratio = total > 0 ? Math.min(1, n / total) : 0;
            return (
              <li
                key={f.key}
                title={`${f.hint}。登録ユーザーの ${percent(n, total)}`}
                className="grid grid-cols-[1fr_auto] sm:grid-cols-[13rem_1fr_4.5rem] items-center gap-x-3 gap-y-1"
              >
                <span className="text-sm text-zinc-300 truncate">{f.label}</span>
                <div
                  role="meter"
                  aria-label={f.label}
                  aria-valuemin={0}
                  aria-valuemax={total}
                  aria-valuenow={n}
                  aria-valuetext={`${n} 人（${percent(n, total)}）`}
                  className="h-2 rounded-full overflow-hidden col-span-2 sm:col-span-1 row-start-2 sm:row-start-auto"
                  style={{ background: 'var(--viz-track)' }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${ratio * 100}%`,
                      minWidth: n > 0 ? 4 : 0,
                      background: 'var(--viz-series)',
                    }}
                  />
                </div>
                <span className="text-sm text-zinc-200 text-right tabular-nums">{formatCount(n)} 人</span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-[11px] text-zinc-600 mt-4">バーの長さは登録ユーザー全体に対する割合です。行にカーソルを合わせると説明が出ます。</p>
    </Card>
  );
};

// ── 日ごとの縦棒グラフ ───────────────────────────────────────────────────────

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      setWidth(Math.floor(entries[0].contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** '2026-12-20' → '12/20（日）'。日付の文字列は日本時間の暦日なので UTC として曜日を取る。 */
function dateWithWeekday(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return Number.isNaN(day) ? date : `${shortDate(date)}（${WEEKDAYS[day]}）`;
}

function columnPath(x: number, w: number, top: number, base: number): string {
  const h = base - top;
  const r = Math.min(4, w / 2, h);
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`;
}

const ColumnChart: React.FC<{ points: { date: string; value: number }[]; unit: string; label: string }> = ({
  points, unit, label,
}) => {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);

  const max = Math.max(0, ...points.map((p) => p.value));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const margin = { left: 36, right: 6, top: 18, bottom: 22 };
  const plotH = 140;
  const height = margin.top + plotH + margin.bottom;
  const plotW = Math.max(0, width - margin.left - margin.right);
  const slot = points.length > 0 ? plotW / points.length : 0;
  const barW = Math.min(24, Math.max(2, slot * 0.62));
  const y = (v: number) => margin.top + plotH - (top > 0 ? (v / top) * plotH : 0);
  const base = margin.top + plotH;
  const maxIndex = max > 0 ? points.findIndex((p) => p.value === max) : -1;
  const lastIndex = points.length - 1;
  const total = points.reduce((a, p) => a + p.value, 0);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActive((i) => Math.max(0, (i ?? lastIndex) - 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActive((i) => Math.min(lastIndex, (i ?? lastIndex) + 1));
    }
  };

  const activePoint = active !== null ? points[active] : null;
  const tipLeft = active !== null ? margin.left + slot * active + slot / 2 : 0;

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-zinc-500 tabular-nums">30 日の合計 {total.toLocaleString('ja-JP')} {unit}</span>
        <ViewToggle table={table} onChange={setTable} />
      </div>
      {table ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-zinc-500">
              <th className="py-1 font-normal">日付</th>
              <th className="py-1 font-normal text-right">{unit === '人' ? '人数' : '件数'}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {[...points].reverse().map((p) => (
              <tr key={p.date} className="border-t border-zinc-800">
                <td className="py-1 text-zinc-400">{dateWithWeekday(p.date)}</td>
                <td className="py-1 text-right text-zinc-200">{p.value.toLocaleString('ja-JP')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div ref={wrapRef} className="relative" style={{ height }}>
          {width > 0 && (
            <svg
              width={width}
              height={height}
              role="img"
              aria-label={`${label}。直近 30 日の合計 ${total} ${unit}。左右キーで日ごとの値を読めます。`}
              tabIndex={0}
              onKeyDown={onKeyDown}
              onFocus={() => setActive((i) => i ?? lastIndex)}
              onBlur={() => setActive(null)}
              onPointerLeave={() => setActive(null)}
              className="block outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 rounded"
            >
              <g className="text-zinc-500" fontSize={11}>
                {ticks.map((t) => (
                  <g key={t}>
                    <line
                      x1={margin.left}
                      x2={width - margin.right}
                      y1={y(t) + 0.5}
                      y2={y(t) + 0.5}
                      stroke="var(--viz-grid)"
                      strokeWidth={1}
                    />
                    <text
                      x={margin.left - 6}
                      y={y(t)}
                      dy="0.32em"
                      textAnchor="end"
                      fill="currentColor"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatCount(t)}
                    </text>
                  </g>
                ))}
                {points.map((p, i) =>
                  (lastIndex - i) % 7 === 0 ? (
                    <text
                      key={p.date}
                      // 右端のラベルは見切れないよう、プロットの右端に揃える
                      x={i === lastIndex ? width - margin.right : margin.left + slot * i + slot / 2}
                      y={height - 6}
                      textAnchor={i === lastIndex ? 'end' : 'middle'}
                      fill="currentColor"
                    >
                      {shortDate(p.date)}
                    </text>
                  ) : null,
                )}
              </g>
              {points.map((p, i) => {
                const x = margin.left + slot * i + (slot - barW) / 2;
                return p.value > 0 ? (
                  <path
                    key={p.date}
                    d={columnPath(x, barW, y(p.value), base)}
                    fill="var(--viz-series)"
                    style={{ filter: active === i ? 'brightness(1.25)' : undefined }}
                  />
                ) : null;
              })}
              {maxIndex >= 0 && (
                <text
                  x={
                    maxIndex === lastIndex
                      ? width - margin.right
                      : margin.left + slot * maxIndex + slot / 2
                  }
                  y={y(max) - 5}
                  textAnchor={maxIndex === lastIndex ? 'end' : 'middle'}
                  fontSize={11}
                  className="text-zinc-300"
                  fill="currentColor"
                >
                  {formatCount(max)}
                </text>
              )}
              {points.map((p, i) => (
                <rect
                  key={`hit-${p.date}`}
                  x={margin.left + slot * i}
                  y={margin.top - 10}
                  width={slot}
                  height={plotH + 10}
                  fill="transparent"
                  onPointerEnter={() => setActive(i)}
                  onPointerMove={() => setActive(i)}
                />
              ))}
            </svg>
          )}
          {activePoint && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-zinc-700 bg-zinc-950/95 px-2.5 py-1.5 text-xs shadow-lg whitespace-nowrap"
              style={{
                left: Math.min(Math.max(tipLeft, 56), Math.max(56, width - 56)),
                top: 0,
              }}
            >
              <div className="font-semibold text-zinc-100 tabular-nums">
                {activePoint.value.toLocaleString('ja-JP')} {unit}
              </div>
              <div className="text-zinc-500">{dateWithWeekday(activePoint.date)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ── スペースごとの登録人数 ───────────────────────────────────────────────────

const MIN_OPTIONS = [2, 3, 5, 10];

const SpaceRanking: React.FC<{ spaceDates: UsageOverview['spaceDates'] }> = ({ spaceDates }) => {
  const [date, setDate] = useState(spaceDates[0]?.date ?? '');
  const [minUsers, setMinUsers] = useState(2);
  const selected = date || spaceDates[0]?.date || '';
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['admin', 'usage', 'spaces', selected, minUsers],
    queryFn: () => usageApi.spaces(selected, minUsers),
    enabled: !!selected,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const maxUsers = Math.max(1, ...(data?.spaces.map((s) => s.users) ?? [1]));

  return (
    <Card title="スペースごとの登録人数">
      {spaceDates.length === 0 ? (
        <p className="text-sm text-zinc-500">開催日が入った即売会がまだありません。</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 mb-4">
            <label className="text-xs text-zinc-500 flex flex-col gap-1">
              開催日
              <select
                value={selected}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-zinc-200"
              >
                {spaceDates.map((d) => (
                  <option key={d.date} value={d.date}>
                    {d.date} {d.name}（{d.users.toLocaleString('ja-JP')} 人）
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-zinc-500 flex flex-col gap-1">
              表示する人数
              <select
                value={minUsers}
                onChange={(e) => setMinUsers(Number(e.target.value))}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-zinc-200"
              >
                {MIN_OPTIONS.map((n) => (
                  <option key={n} value={n}>{n} 人以上</option>
                ))}
              </select>
            </label>
            {data && (
              <span className="text-xs text-zinc-500 pb-2 tabular-nums">
                この日の登録 {data.users.toLocaleString('ja-JP')} 人・{data.circles.toLocaleString('ja-JP')} サークル
              </span>
            )}
          </div>

          {isLoading ? (
            <div className="text-zinc-500 text-sm flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />集計中…
            </div>
          ) : error || !data ? (
            <p className="text-sm text-red-400">スペースの集計を取得できませんでした。</p>
          ) : data.spaces.length === 0 ? (
            <p className="text-sm text-zinc-500">この日に {data.minUsers} 人以上が登録したスペースはまだありません。</p>
          ) : (
            <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-zinc-500">
                    <th className="py-1 pr-2 font-normal w-8 text-right">#</th>
                    <th className="py-1 pr-3 font-normal">スペース</th>
                    <th className="py-1 pr-3 font-normal hidden sm:table-cell">サークル名</th>
                    <th className="py-1 font-normal">登録した人</th>
                  </tr>
                </thead>
                <tbody>
                  {data.spaces.map((s, i) => (
                    <tr key={`${s.day}-${s.hall}-${s.block}-${s.number}`} className="border-t border-zinc-800 align-middle">
                      <td className="py-1.5 pr-2 text-right text-xs text-zinc-500 tabular-nums">{i + 1}</td>
                      <td className="py-1.5 pr-3 text-zinc-200 whitespace-nowrap">
                        {usageSpaceLabel(s)}
                        <div className="sm:hidden text-xs text-zinc-500 truncate max-w-[10rem]">{s.name}</div>
                      </td>
                      <td className="py-1.5 pr-3 text-zinc-400 hidden sm:table-cell max-w-[14rem] truncate">{s.name}</td>
                      <td className="py-1.5 w-[45%]">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2.5">
                            <div
                              className="h-full rounded-r"
                              style={{
                                width: `${(s.users / maxUsers) * 100}%`,
                                minWidth: 4,
                                background: 'var(--viz-series)',
                              }}
                            />
                          </div>
                          <span className="text-zinc-200 tabular-nums text-right w-12 shrink-0">{s.users.toLocaleString('ja-JP')} 人</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.truncated && (
                <p className="text-[11px] text-amber-300 mt-2">登録が多いため、先頭 20 万件までで数えています。</p>
              )}
            </div>
          )}
          <p className="text-[11px] text-zinc-600 mt-4">
            同じ開催日に同じスペースを登録した人の数です（同じ人の重複は 1 人）。表記ゆれ（東７ / 東7ホールなど）はそろえて数え、名前はいちばん多い書き方を出します。
            1 人だけが登録したスペースは出しません。
          </p>
        </>
      )}
    </Card>
  );
};
