import { describe, expect, it } from 'vitest';
import { formatCount, niceTicks, percent, shortDate, usageSpaceLabel, USAGE_FEATURES } from '../usageStats';

describe('niceTicks', () => {
  it('切りのいい刻みで max を覆う', () => {
    expect(niceTicks(37)).toEqual([0, 10, 20, 30, 40]);
    expect(niceTicks(4)).toEqual([0, 1, 2, 3, 4]);
    expect(niceTicks(1200)).toEqual([0, 500, 1000, 1500]);
  });
  it('0 や小さい値でも目盛りが 2 本以上ある', () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(1)).toEqual([0, 1]);
    expect(niceTicks(2)).toEqual([0, 1, 2]);
  });
});

describe('formatCount', () => {
  it('1 万未満は区切りのみ、それ以上は K / M', () => {
    expect(formatCount(1284)).toBe('1,284');
    expect(formatCount(12_900)).toBe('12.9K');
    expect(formatCount(3_400_000)).toBe('3.4M');
  });
});

describe('percent / shortDate / usageSpaceLabel', () => {
  it('割合は整数に丸め、全体 0 は 0%', () => {
    expect(percent(1, 3)).toBe('33%');
    expect(percent(3, 0)).toBe('0%');
  });
  it('月日を短く', () => {
    expect(shortDate('2026-01-05')).toBe('1/5');
    expect(shortDate('不明')).toBe('不明');
  });
  it('スペース表示', () => {
    expect(usageSpaceLabel({ day: 1, hall: '東7', block: 'ポ', number: '12a' })).toBe('1日目 東7 ポ-12a');
    expect(usageSpaceLabel({ day: null, hall: '', block: 'A', number: '' })).toBe('A');
  });
  it('機能の行はサーバーのキーと重複しない', () => {
    const keys = USAGE_FEATURES.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(9);
  });
});
