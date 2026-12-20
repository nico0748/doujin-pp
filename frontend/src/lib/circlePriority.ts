// サークルの重要度（無印・銅・銀・金）と参加日。
// 重要度はルートの「重要度優先」で大きいほど先に回る。
import type { Circle } from '../types';

export interface PriorityLevel {
  value: number;
  label: string;
  /** バッジの色。無印は null */
  hex: string | null;
}

export const PRIORITY_LEVELS: PriorityLevel[] = [
  { value: 0, label: '無印', hex: null },
  { value: 1, label: '銅', hex: '#b87333' },
  { value: 2, label: '銀', hex: '#a8b2bd' },
  { value: 3, label: '金', hex: '#e3b23c' },
];

export const MAX_PRIORITY = 3;

export function priorityLevel(value: number | null | undefined): PriorityLevel {
  return PRIORITY_LEVELS[Math.min(MAX_PRIORITY, Math.max(0, value ?? 0))] ?? PRIORITY_LEVELS[0];
}

/** 参加日の選択肢（即売会は長くても 4 日程度） */
export const DAY_OPTIONS = [1, 2, 3, 4];

export function dayLabel(day: number | null | undefined): string {
  return day ? `${day}日目` : '日程未設定';
}

/**
 * 重要度の高い順に並べ替えた結果を返す。同じ重要度の中は今の並び順（order）を保つ。
 * 戻り値は「新しい並びのサークル」。order の振り直しは呼び出し側で行う。
 */
export function sortByPriority(circles: Circle[]): Circle[] {
  return circles
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (b.c.priority ?? 0) - (a.c.priority ?? 0) || a.c.order - b.c.order || a.i - b.i)
    .map(x => x.c);
}
