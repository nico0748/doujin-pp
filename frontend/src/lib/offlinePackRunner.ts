// オフライン準備の実行部分（API・Cache Storage・StorageManager を触る）。
// 純粋な部分は offlinePack.ts。

import type { QueryClient } from '@tanstack/react-query';
import { boardsApi, circleItemsApi, circlesApi, eventsApi, venueMapsApi } from './api';
import {
  PACK_IMAGE_CACHE,
  collectImageUrls,
  writePackMeta,
  type PackMeta,
} from './offlinePack';

export interface PackProgress {
  step: 'data' | 'boards' | 'images' | 'done';
  done: number;
  total: number;
}

/** ブラウザに「この端末の保存データを勝手に消さないで」と頼む。返り値は許可されたか */
async function requestPersist(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

async function cacheImage(cache: Cache, url: string): Promise<boolean> {
  if (await cache.match(url)) return true;
  try {
    // CORS を許すサーバーなら普通に取る。だめなら no-cors（中身は読めないが <img> には使える）
    let res: Response;
    try {
      res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    } catch {
      res = await fetch(url, { mode: 'no-cors', credentials: 'omit' });
    }
    if (res.type !== 'opaque' && !res.ok) return false;
    await cache.put(url, res);
    return true;
  } catch {
    return false;
  }
}

/**
 * 当日に使うデータをまとめて取り直して保存する。
 * React Query のキャッシュに入れれば、既存の IndexedDB 永続化がそのまま端末に書き出す。
 */
export async function saveOfflinePack(queryClient: QueryClient, onProgress?: (p: PackProgress) => void): Promise<PackMeta> {
  const fetchFresh = <T,>(queryKey: unknown[], queryFn: () => Promise<T>) =>
    queryClient.fetchQuery({ queryKey, queryFn, staleTime: 0 });

  const persisted = await requestPersist();

  const dataSteps = 5;
  onProgress?.({ step: 'data', done: 0, total: dataSteps });
  const events = await fetchFresh(['events'], eventsApi.list);
  onProgress?.({ step: 'data', done: 1, total: dataSteps });
  const circles = await fetchFresh(['circles'], circlesApi.list);
  onProgress?.({ step: 'data', done: 2, total: dataSteps });
  const items = await fetchFresh(['circleItems'], circleItemsApi.list);
  onProgress?.({ step: 'data', done: 3, total: dataSteps });
  const maps = await fetchFresh(['venueMaps'], venueMapsApi.list);
  onProgress?.({ step: 'data', done: 4, total: dataSteps });
  // 仲間ボードは無くても困らないので、失敗しても先へ進む
  const boards = await fetchFresh(['boards'], boardsApi.list).catch(() => []);
  onProgress?.({ step: 'data', done: 5, total: dataSteps });

  for (let i = 0; i < boards.length; i++) {
    onProgress?.({ step: 'boards', done: i, total: boards.length });
    await fetchFresh(['board', boards[i].id], () => boardsApi.get(boards[i].id)).catch(() => null);
  }

  const { urls, skipped } = collectImageUrls(circles, items);
  let saved = 0;
  let failed = 0;
  if (typeof caches !== 'undefined' && urls.length > 0) {
    const cache = await caches.open(PACK_IMAGE_CACHE);
    // 同時に 6 本まで
    let next = 0;
    const worker = async () => {
      while (next < urls.length) {
        const url = urls[next++];
        if (await cacheImage(cache, url)) saved++;
        else failed++;
        onProgress?.({ step: 'images', done: saved + failed, total: urls.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, urls.length) }, worker));
  }

  const meta: PackMeta = {
    savedAt: Date.now(),
    counts: { events: events.length, circles: circles.length, items: items.length, maps: maps.length, boards: boards.length },
    images: { saved, failed, skipped },
    persisted,
  };
  writePackMeta(meta);
  onProgress?.({ step: 'done', done: 1, total: 1 });
  return meta;
}

export async function storageEstimate(): Promise<{ usage: number | null; quota: number | null; persisted: boolean | null }> {
  try {
    const est = await navigator.storage?.estimate?.();
    const persisted = (await navigator.storage?.persisted?.()) ?? null;
    return { usage: est?.usage ?? null, quota: est?.quota ?? null, persisted };
  } catch {
    return { usage: null, quota: null, persisted: null };
  }
}
