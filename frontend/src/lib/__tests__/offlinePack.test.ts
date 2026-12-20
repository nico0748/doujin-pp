import { describe, expect, it } from 'vitest';
import type { Circle, CircleItem } from '../../types';
import {
  collectImageUrls, formatBytes, isPackStale, packReminder, readPackMeta, savedAtLabel, writePackMeta, PACK_MAX_AGE_MS, type PackMeta,
} from '../offlinePack';

const circle = (id: string, status: Circle['status'], menuImageUrl?: string): Circle => ({
  id, name: id, author: '', hall: '', block: '', number: '', order: 0, status, menuImageUrl, createdAt: 0, updatedAt: 0,
});
const item = (circleId: string, coverUrl?: string, status: CircleItem['status'] = 'pending') => ({
  id: `${circleId}-i`, circleId, title: 't', type: 'shinkan', price: 0, quantity: 1, coverUrl, status, onlineStatus: 'unchecked',
}) as CircleItem;

describe('オフライン準備', () => {
  it('画像は買う予定のものを先に、重複・http 以外を除いて上限まで', () => {
    const circles = [
      circle('done', 'bought', 'https://img/done.jpg'),
      circle('a', 'pending', 'https://img/a.jpg'),
      circle('b', 'pending', 'data:image/png;base64,xx'),
      circle('c', 'pending', 'https://img/a.jpg'),
    ];
    const items = [item('a', 'https://img/a-cover.jpg'), item('done', 'https://img/done-cover.jpg'), item('b', 'javascript:alert(1)')];
    expect(collectImageUrls(circles, items).urls).toEqual([
      'https://img/a.jpg', 'https://img/a-cover.jpg', 'https://img/done.jpg', 'https://img/done-cover.jpg',
    ]);
    expect(collectImageUrls(circles, items, 2)).toEqual({ urls: ['https://img/a.jpg', 'https://img/a-cover.jpg'], skipped: 2 });
  });

  it('保存情報の読み書き', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readPackMeta(s)).toBeNull();
    const meta: PackMeta = { savedAt: 1, counts: { events: 1, circles: 2, items: 3, maps: 4, boards: 0 }, images: { saved: 1, failed: 0, skipped: 0 }, persisted: true };
    writePackMeta(meta, s);
    expect(readPackMeta(s)).toEqual(meta);
    store.set('doujin_pp_offline_pack', '{broken');
    expect(readPackMeta(s)).toBeNull();
  });

  it('表示用の文字列', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(undefined)).toBe('—');
    const now = new Date(2025, 11, 31, 8, 0).getTime();
    expect(savedAtLabel(new Date(2025, 11, 31, 7, 5).getTime(), now)).toBe('今日 7:05');
    expect(savedAtLabel(new Date(2025, 11, 30, 22, 30).getTime(), now)).toBe('昨日 22:30');
    expect(savedAtLabel(new Date(2025, 11, 28, 9, 0).getTime(), now)).toBe('12/28 9:00');
  });

  it('近い即売会があって今日まだ保存していなければ促す', () => {
    const now = new Date(2025, 11, 30, 6, 30).getTime();
    const events = [{ name: '過去', date: '2025-08-16' }, { name: 'C107', date: '2025-12-31' }];
    expect(packReminder(events, null, now)).toEqual({ event: 'C107', when: '明日' });
    expect(packReminder([{ name: 'C107', date: '2025-12-30' }], null, now)).toEqual({ event: 'C107', when: '今日' });
    // 会期中（2 日目）
    expect(packReminder([{ name: 'C107', date: '2025-12-29' }], null, now)).toEqual({ event: 'C107', when: '今日' });
    expect(packReminder([{ name: '先', date: '2026-01-10' }], null, now)).toBeNull();
    const savedToday = { savedAt: new Date(2025, 11, 30, 6, 0).getTime() } as PackMeta;
    expect(packReminder(events, savedToday, now)).toBeNull();
    const savedYesterday = { savedAt: new Date(2025, 11, 29, 23, 0).getTime() } as PackMeta;
    expect(packReminder(events, savedYesterday, now)).toEqual({ event: 'C107', when: '明日' });
  });

  it('古さの判定', () => {
    expect(isPackStale(null, 0)).toBe(true);
    expect(isPackStale({ savedAt: 0 } as PackMeta, PACK_MAX_AGE_MS - 1)).toBe(false);
    expect(isPackStale({ savedAt: 0 } as PackMeta, PACK_MAX_AGE_MS + 1)).toBe(true);
  });
});
