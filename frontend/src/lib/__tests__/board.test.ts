import { describe, expect, it } from 'vitest';
import type { BoardDetail, BoardEntry, Circle } from '../../types';
import {
  circlesToEntries, entrySpace, filterEntries, formatCode, inviteText, memberLoad, patchEntry, progress, syncPlan, timeAgo,
} from '../board';

const entry = (over: Partial<BoardEntry>): BoardEntry => ({
  id: 'e', name: 'サークル', author: '', hall: '東7', block: 'ポ', number: '12a', day: 2, note: null,
  status: 'pending', assigneeId: null, addedById: 'm1', updatedById: null, sourceCircleId: null,
  createdAt: 0, updatedAt: 0, ...over,
});
const circle = (over: Partial<Circle>): Circle => ({
  id: 'c', name: 'サークル', author: '', hall: '東7', block: 'ポ', number: '12a', order: 1, status: 'pending',
  createdAt: 0, updatedAt: 0, ...over,
});

const board: BoardDetail = {
  id: 'b', name: 'C107 みんなで', code: 'ABCD2345', date: '2025-12-30', isOwner: true, me: 'm1',
  members: [
    { id: 'm1', nickname: 'Alice', isOwner: true, joinedAt: 0 },
    { id: 'm2', nickname: 'ボブ', isOwner: false, joinedAt: 0 },
  ],
  entries: [
    entry({ id: 'e1', name: '夜更かし工房', assigneeId: 'm1', status: 'bought', sourceCircleId: 'c1' }),
    entry({ id: 'e2', name: '月の庭', assigneeId: 'm2', day: 1, block: 'あ', number: '01' }),
    entry({ id: 'e3', name: '星の地図', status: 'soldout', day: null, sourceCircleId: 'c3' }),
    entry({ id: 'e4', name: '朝焼け', sourceCircleId: 'c4' }),
  ],
  createdAt: 0, updatedAt: 0,
};

describe('仲間ボード', () => {
  it('表示用の文字列', () => {
    expect(entrySpace({ hall: '東7', block: 'ポ', number: '12a' })).toBe('東7 ポ-12a');
    expect(entrySpace({ hall: '', block: 'A', number: '' })).toBe('A');
    expect(formatCode('ABCD2345')).toBe('ABCD-2345');
    expect(inviteText(board, 'https://doujin-pp.com')).toBe(
      '同人++の仲間ボード「C107 みんなで」に参加してね。\n参加コード: ABCD-2345\nhttps://doujin-pp.com/shopping/boards?code=ABCD2345',
    );
  });

  it('絞り込み', () => {
    const ids = (f: Parameters<typeof filterEntries>[1]) => filterEntries(board.entries, f, 'm1').map(e => e.id);
    expect(ids({ status: 'all', assignee: 'all' })).toEqual(['e1', 'e2', 'e3', 'e4']);
    expect(ids({ status: 'pending', assignee: 'all' })).toEqual(['e2', 'e4']);
    expect(ids({ status: 'all', assignee: 'me' })).toEqual(['e1']);
    expect(ids({ status: 'all', assignee: 'none' })).toEqual(['e3', 'e4']);
    expect(ids({ status: 'all', assignee: 'm2' })).toEqual(['e2']);
    expect(ids({ status: 'all', assignee: 'all', day: null })).toEqual(['e3']);
    expect(ids({ status: 'all', assignee: 'all', day: 1 })).toEqual(['e2']);
    expect(ids({ status: 'all', assignee: 'all', query: 'あ-01' })).toEqual(['e2']);
  });

  it('進み具合と担当', () => {
    expect(progress(board.entries)).toEqual({ total: 4, bought: 1, soldout: 1, pending: 2 });
    expect(memberLoad(board).map(x => [x.member.nickname, x.assigned, x.done])).toEqual([['Alice', 1, 1], ['ボブ', 1, 0]]);
  });

  it('自分のリストとの食い違いは「まだ」の側だけを進める', () => {
    const circles = [
      circle({ id: 'c1', status: 'pending' }), // ボードで買えた → リストへ
      circle({ id: 'c3', status: 'bought' }), // 両方済み（完売と買えた）→ 触らない
      circle({ id: 'c4', status: 'soldout' }), // リストで完売 → ボードへ
    ];
    const plan = syncPlan(board, circles);
    expect(plan.toList.map(c => [c.entry.id, c.to])).toEqual([['e1', 'bought']]);
    expect(plan.toBoard.map(c => [c.entry.id, c.to])).toEqual([['e4', 'soldout']]);
  });

  it('リストのサークルを追加用に変換・楽観的更新・時刻', () => {
    expect(circlesToEntries([circle({ id: 'c9', name: 'X', day: 3 })])).toEqual([
      { name: 'X', author: '', hall: '東7', block: 'ポ', number: '12a', day: 3, sourceCircleId: 'c9' },
    ]);
    const next = patchEntry(board, 'e2', { status: 'bought' });
    expect(next.entries[1].status).toBe('bought');
    expect(board.entries[1].status).toBe('pending');
    expect(timeAgo(0, 30_000)).toBe('たった今');
    expect(timeAgo(0, 5 * 60_000)).toBe('5分前');
    expect(timeAgo(0, 3 * 3600_000)).toBe('3時間前');
  });
});
