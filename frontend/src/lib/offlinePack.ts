// ============================================================
// オフライン準備（当日の朝に保存）の純粋関数
//
// 会場では電波が届かないことが多いので、出かける前に
//   買い物リスト・頒布物・即売会・会場マップ（歩行領域を含む）・仲間ボード
// をまとめて取り直して端末に保存し、お品書きや表紙の画像も Cache Storage に入れておく。
// 保存先は既存の PWA の仕組み（React Query の IndexedDB 永続化と Service Worker のキャッシュ）。
// ============================================================

import type { Circle, CircleItem, DoujinEvent } from '../types';

export const PACK_META_KEY = 'doujin_pp_offline_pack';
/** Service Worker（vite.config.ts）と同じ名前のキャッシュに画像を入れる */
export const PACK_IMAGE_CACHE = 'doujin-pp-pack-images-v1';
/** 画像は多すぎると容量を圧迫するので上限を設ける */
export const PACK_IMAGE_LIMIT = 200;
/** これより古い保存は「古い」と表示する（IndexedDB の保持期間と同じ 7 日） */
export const PACK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface PackMeta {
  savedAt: number;
  counts: { events: number; circles: number; items: number; maps: number; boards: number };
  images: { saved: number; failed: number; skipped: number };
  /** navigator.storage.persist() が通ったか（通らないとブラウザに消されることがある） */
  persisted: boolean | null;
}

export function readPackMeta(storage: Pick<Storage, 'getItem'> = localStorage): PackMeta | null {
  try {
    const raw = storage.getItem(PACK_META_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as PackMeta;
    return typeof v?.savedAt === 'number' ? v : null;
  } catch {
    return null;
  }
}

export function writePackMeta(meta: PackMeta, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(PACK_META_KEY, JSON.stringify(meta));
  } catch {
    // 容量オーバーなどで書けなくても保存自体は済んでいるので黙る
  }
}

/** お品書き・表紙の画像 URL（http/https のみ、重複なし、上限つき）。買う予定のものを先に */
export function collectImageUrls(circles: Circle[], items: CircleItem[], limit = PACK_IMAGE_LIMIT): { urls: string[]; skipped: number } {
  const pendingCircle = new Set(circles.filter(c => c.status === 'pending').map(c => c.id));
  const ordered: string[] = [];
  const push = (u: string | null | undefined) => {
    if (!u || !/^https?:\/\//i.test(u)) return;
    ordered.push(u);
  };
  for (const c of circles) if (c.status === 'pending') push(c.menuImageUrl);
  for (const i of items) if (pendingCircle.has(i.circleId) && i.status === 'pending') push(i.coverUrl);
  for (const c of circles) if (c.status !== 'pending') push(c.menuImageUrl);
  for (const i of items) if (!pendingCircle.has(i.circleId) || i.status !== 'pending') push(i.coverUrl);
  const unique = [...new Set(ordered)];
  return { urls: unique.slice(0, limit), skipped: Math.max(0, unique.length - limit) };
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 「今日 7:12」「昨日 22:05」「12/29 22:05」 */
export function savedAtLabel(savedAt: number, now: number): string {
  const d = new Date(savedAt);
  const n = new Date(now);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 864e5);
  if (diff === 0) return `今日 ${hm}`;
  if (diff === 1) return `昨日 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function ymd(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 近い即売会（今日〜2 日後に始まる、または今日が会期中）があるのに今日まだ保存していなければ
 * 保存を促す。会期は最長 4 日とみなす。
 */
export function packReminder(events: Pick<DoujinEvent, 'name' | 'date'>[], meta: PackMeta | null, now: number): { event: string; when: string } | null {
  const today = ymd(now);
  const savedToday = meta ? ymd(meta.savedAt) === today : false;
  if (savedToday) return null;
  const start = new Date(`${today}T00:00:00`).getTime();
  for (const e of events) {
    if (!e.date) continue;
    const t = new Date(`${e.date}T00:00:00`).getTime();
    if (Number.isNaN(t)) continue;
    const days = Math.round((t - start) / 864e5);
    if (days >= -3 && days <= 0) return { event: e.name, when: '今日' };
    if (days === 1) return { event: e.name, when: '明日' };
    if (days === 2) return { event: e.name, when: 'あさって' };
  }
  return null;
}

export function isPackStale(meta: PackMeta | null, now: number): boolean {
  return !meta || now - meta.savedAt > PACK_MAX_AGE_MS;
}
