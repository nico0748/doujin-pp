import type { UsageFeatureKey } from './api';

/** 管理画面「利用状況」の機能ごとの行（この順に並べる） */
export const USAGE_FEATURES: { key: UsageFeatureKey; label: string; hint: string }[] = [
  { key: 'circles', label: '買い物リストにサークルを登録', hint: 'サークルを 1 件以上登録した人' },
  { key: 'day', label: '日程を設定', hint: 'サークルに参加日（1 日目など）を付けた人' },
  { key: 'priority', label: '重要度を設定', hint: '銅・銀・金のどれかを付けた人' },
  { key: 'pins', label: '地図にピンを置いた', hint: '会場マップにサークルの位置を置いた人' },
  { key: 'venueMaps', label: '会場マップを取り込んだ', hint: 'マップ画像や PDF を取り込んだ人' },
  { key: 'myCircle', label: '自分のサークルを登録', hint: 'サークル参加の情報を入れた人' },
  { key: 'boards', label: '仲間ボードに参加', hint: 'ボードを作った人と参加した人' },
  { key: 'apiKeys', label: 'MCP・API キーを使った', hint: '有効なキーを直近 30 日に使った人' },
  { key: 'feedback', label: 'フィードバックを送った', hint: 'アプリ内フォームから送った人' },
];

/** 0 / 1,000 / 2,000 のような切りのいい目盛り。最後の目盛りは max 以上。 */
export function niceTicks(max: number, count = 4): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const stepInt = Math.max(1, Math.round(step));
  const ticks: number[] = [];
  for (let v = 0; ; v += stepInt) {
    ticks.push(v);
    if (v >= max) break;
  }
  return ticks;
}

/** 1,284 / 12.9K / 3.4M。10,000 未満はそのまま区切りを付ける。 */
export function formatCount(n: number): string {
  if (Math.abs(n) < 10_000) return n.toLocaleString('ja-JP');
  if (Math.abs(n) < 1_000_000) return `${trim1(n / 1000)}K`;
  return `${trim1(n / 1_000_000)}M`;
}

function trim1(v: number): string {
  return (Math.round(v * 10) / 10).toString();
}

export function percent(part: number, whole: number): string {
  if (whole <= 0) return '0%';
  return `${Math.round((part / whole) * 100)}%`;
}

/** '2026-12-20' → '12/20' */
export function shortDate(date: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(date);
  if (!m) return date;
  return `${Number(m[1])}/${Number(m[2])}`;
}

/** 1日目 東7 ポ-12a のような表示 */
export function usageSpaceLabel(s: { day: number | null; hall: string; block: string; number: string }): string {
  const space = [s.block, s.number].filter(Boolean).join('-');
  return [s.day ? `${s.day}日目` : '', s.hall, space].filter(Boolean).join(' ');
}
