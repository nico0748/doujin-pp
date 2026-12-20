// ============================================================
// 仲間ボードの表示・同期まわりの純粋関数
// ============================================================

import type { BoardDetail, BoardEntry, BoardEntryInput, BoardEntryStatus, Circle } from '../types';

export const BOARD_STATUS: { key: BoardEntryStatus; label: string; tone: string }[] = [
  { key: 'pending', label: 'まだ', tone: 'text-zinc-400' },
  { key: 'bought', label: '買えた', tone: 'text-emerald-400' },
  { key: 'soldout', label: '完売', tone: 'text-red-400' },
];

export function statusLabel(s: BoardEntryStatus): string {
  return BOARD_STATUS.find(x => x.key === s)?.label ?? s;
}

/** 東7 ポ-12a */
export function entrySpace(e: Pick<BoardEntry, 'hall' | 'block' | 'number'>): string {
  const bn = e.block && e.number ? `${e.block}-${e.number}` : `${e.block}${e.number}`;
  return [e.hall, bn].filter(Boolean).join(' ');
}

/** ABCD-EFGH */
export function formatCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function inviteUrl(code: string, origin: string): string {
  return `${origin}/shopping/boards?code=${encodeURIComponent(code)}`;
}

export function inviteText(board: Pick<BoardDetail, 'name' | 'code'>, origin: string): string {
  return [
    `同人++の仲間ボード「${board.name}」に参加してね。`,
    `参加コード: ${formatCode(board.code)}`,
    inviteUrl(board.code, origin),
  ].join('\n');
}

export interface BoardFilter {
  status: BoardEntryStatus | 'all';
  /** 担当で絞る。'me' = 自分、'none' = 担当なし、それ以外は BoardMember.id */
  assignee: 'all' | 'me' | 'none' | string;
  /** undefined = 全日程、null = 日程なし */
  day?: number | null;
  query?: string;
}

export function filterEntries(entries: BoardEntry[], f: BoardFilter, me: string): BoardEntry[] {
  const q = f.query?.trim().normalize('NFKC').toLowerCase();
  return entries.filter(e => {
    if (f.status !== 'all' && e.status !== f.status) return false;
    if (f.assignee === 'me' && e.assigneeId !== me) return false;
    if (f.assignee === 'none' && e.assigneeId !== null) return false;
    if (f.assignee !== 'all' && f.assignee !== 'me' && f.assignee !== 'none' && e.assigneeId !== f.assignee) return false;
    if (f.day !== undefined && (e.day ?? null) !== f.day) return false;
    if (q) {
      const hay = `${e.name} ${e.author} ${entrySpace(e)} ${e.note ?? ''}`.normalize('NFKC').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function progress(entries: BoardEntry[]) {
  const bought = entries.filter(e => e.status === 'bought').length;
  const soldout = entries.filter(e => e.status === 'soldout').length;
  return { total: entries.length, bought, soldout, pending: entries.length - bought - soldout };
}

/** メンバーごとの担当数と、そのうち片付いた（買えた・完売）数 */
export function memberLoad(board: Pick<BoardDetail, 'members' | 'entries'>) {
  return board.members.map(m => {
    const mine = board.entries.filter(e => e.assigneeId === m.id);
    return { member: m, assigned: mine.length, done: mine.filter(e => e.status !== 'pending').length };
  });
}

/** 自分の買い物リストのサークルをボードに追加する形へ */
export function circlesToEntries(circles: Circle[]): BoardEntryInput[] {
  return circles.map(c => ({
    name: c.name,
    author: c.author,
    hall: c.hall,
    block: c.block,
    number: c.number,
    day: c.day ?? null,
    sourceCircleId: c.id,
  }));
}

export interface SyncChange {
  entry: BoardEntry;
  circle: Circle;
  to: BoardEntryStatus;
}

/**
 * ボードと自分の買い物リストの食い違い。どちらも「まだ」の側だけを進める
 * （買えた・完売を「まだ」に戻すことはしない。取り消しは手で行う）。
 *   toList:  ボードで買えた／完売 → 自分のリストではまだ
 *   toBoard: 自分のリストで買えた／完売 → ボードではまだ
 */
export function syncPlan(board: Pick<BoardDetail, 'entries'>, circles: Circle[]): { toList: SyncChange[]; toBoard: SyncChange[] } {
  const byId = new Map(circles.map(c => [c.id, c]));
  const toList: SyncChange[] = [];
  const toBoard: SyncChange[] = [];
  for (const entry of board.entries) {
    const circle = entry.sourceCircleId ? byId.get(entry.sourceCircleId) : undefined;
    if (!circle) continue;
    if (entry.status !== 'pending' && circle.status === 'pending') toList.push({ entry, circle, to: entry.status });
    else if (entry.status === 'pending' && circle.status !== 'pending') toBoard.push({ entry, circle, to: circle.status });
  }
  return { toList, toBoard };
}

/** 「3分前」など。now は呼び出し側から渡す（描画中に Date.now() を呼ばないため） */
export function timeAgo(t: number, now: number): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'たった今';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}分前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}時間前`;
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 楽観的更新: ボードの 1 件を書き換えたコピー */
export function patchEntry(board: BoardDetail, entryId: string, patch: Partial<BoardEntry>): BoardDetail {
  return { ...board, entries: board.entries.map(e => (e.id === entryId ? { ...e, ...patch } : e)) };
}
