import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence } from 'framer-motion';
import { clsx } from 'clsx';
import {
  ArrowDownToLine, ArrowLeft, ArrowUpFromLine, Check, ClipboardCopy, Crown, ListPlus, Pencil, PenLine, RefreshCw,
  Search, Settings, Share, Trash2, UserRound, X,
} from 'lucide-react';
import { ApiError, boardsApi, circlesApi, eventsApi } from '../lib/api';
import { boardErrorMessage } from '../lib/boardErrors';
import {
  BOARD_STATUS,
  circlesToEntries,
  entrySpace,
  filterEntries,
  formatCode,
  inviteText,
  memberLoad,
  patchEntry,
  progress,
  syncPlan,
  timeAgo,
  type BoardFilter,
} from '../lib/board';
import { applyCircleStatusChange } from '../lib/offlineMutations';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { BoardDetail, BoardEntry, BoardEntryInput, BoardEntryStatus, Circle } from '../types';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Dialog } from '../components/ui/Dialog';
import { DAY_OPTIONS } from '../lib/circlePriority';

const POLL_MS = 15_000;

// ── 自分のリストから追加 ─────────────────────────────────────

const AddFromListModal: React.FC<{
  board: BoardDetail;
  onAdd: (entries: BoardEntryInput[]) => void;
  onClose: () => void;
  busy: boolean;
}> = ({ board, onAdd, onClose, busy }) => {
  const { data: events = [] } = useQuery({ queryKey: ['events'], queryFn: eventsApi.list });
  const { data: circles = [] } = useQuery({ queryKey: ['circles'], queryFn: circlesApi.list });
  const [eventId, setEventId] = useState<string | null>(null);
  const currentEvent = eventId ?? events.find(e => e.name === board.name || (board.date && e.date === board.date))?.id ?? events[0]?.id ?? null;
  const onBoard = useMemo(() => new Set(board.entries.map(e => e.sourceCircleId).filter(Boolean)), [board.entries]);
  const candidates = circles
    .filter(c => (c.eventId ?? null) === currentEvent)
    .sort((a, b) => a.order - b.order);
  const [picked, setPicked] = useState<{ eventId: string | null; ids: Set<string> } | null>(null);
  // 既定は「まだ買っていない・ボードにまだ無い」サークル
  const selected = picked && picked.eventId === currentEvent
    ? picked.ids
    : new Set(candidates.filter(c => c.status === 'pending' && !onBoard.has(c.id)).map(c => c.id));
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setPicked({ eventId: currentEvent, ids: next });
  };

  return (
    <Dialog label="自分のリストから追加" onClose={onClose} className="max-w-lg max-h-[85vh] flex flex-col">
      <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
        <h2 className="font-semibold text-zinc-100">自分のリストから追加</h2>
        <button onClick={onClose} className="p-1 text-zinc-500 hover:text-zinc-200" aria-label="閉じる"><X className="w-5 h-5" /></button>
      </div>
      <div className="p-4 space-y-3 overflow-y-auto">
        {events.length > 1 && (
          <select
            value={currentEvent ?? ''}
            onChange={e => setEventId(e.target.value)}
            className="w-full h-10 rounded-xl border border-zinc-700 bg-zinc-800/50 px-3 text-sm text-zinc-100"
            aria-label="即売会"
          >
            {events.map(e => <option key={e.id} value={e.id} className="bg-zinc-900">{e.name}</option>)}
          </select>
        )}
        {candidates.length === 0 ? (
          <p className="text-sm text-zinc-500 py-6 text-center">この即売会の買い物リストにサークルがありません。</p>
        ) : (
          <ul className="divide-y divide-zinc-800 border border-zinc-800 rounded-xl">
            {candidates.map(c => (
              <li key={c.id}>
                <label className={clsx('flex items-center gap-3 px-3 py-2.5', onBoard.has(c.id) ? 'opacity-50' : 'cursor-pointer')}>
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    disabled={onBoard.has(c.id)}
                    onChange={() => toggle(c.id)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span className="text-xs text-zinc-500 w-24 flex-shrink-0 truncate">{entrySpace(c) || '—'}</span>
                  <span className="text-sm text-zinc-100 truncate flex-1">{c.name}</span>
                  {onBoard.has(c.id) ? <span className="text-[10px] text-zinc-500">追加済み</span>
                    : c.status !== 'pending' ? <span className="text-[10px] text-zinc-500">{c.status === 'bought' ? '購入済' : '完売'}</span> : null}
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="p-4 border-t border-zinc-800 flex items-center gap-2">
        <span className="flex-1 text-xs text-zinc-500">{selected.size} 件を選択中</span>
        <Button variant="ghost" size="sm" onClick={onClose}>やめる</Button>
        <Button
          size="sm"
          disabled={selected.size === 0}
          isLoading={busy}
          onClick={() => onAdd(circlesToEntries(candidates.filter(c => selected.has(c.id))))}
        >
          追加する
        </Button>
      </div>
    </Dialog>
  );
};

// ── 手入力で追加 ──────────────────────────────────────────

const AddManualForm: React.FC<{ onAdd: (e: BoardEntryInput) => void; busy: boolean; onCancel: () => void }> = ({ onAdd, busy, onCancel }) => {
  const [v, setV] = useState({ name: '', hall: '', block: '', number: '', day: null as number | null, note: '' });
  return (
    <form
      onSubmit={e => { e.preventDefault(); onAdd({ ...v, note: v.note || null }); }}
      className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-2"
    >
      <Input value={v.name} onChange={e => setV({ ...v, name: e.target.value })} placeholder="サークル名" maxLength={80} autoFocus aria-label="サークル名" />
      <div className="grid grid-cols-3 gap-2">
        <Input value={v.hall} onChange={e => setV({ ...v, hall: e.target.value })} placeholder="東7" maxLength={20} aria-label="ホール" />
        <Input value={v.block} onChange={e => setV({ ...v, block: e.target.value })} placeholder="ポ" maxLength={8} aria-label="ブロック" />
        <Input value={v.number} onChange={e => setV({ ...v, number: e.target.value })} placeholder="12a" maxLength={8} aria-label="番号" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[null, ...DAY_OPTIONS].map(d => (
          <button
            key={d ?? 'none'}
            type="button"
            onClick={() => setV({ ...v, day: d })}
            aria-pressed={v.day === d}
            className={clsx('px-2.5 py-1 text-xs rounded-full border', v.day === d ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400')}
          >
            {d ? `${d}日目` : '日程なし'}
          </button>
        ))}
      </div>
      <Input value={v.note} onChange={e => setV({ ...v, note: e.target.value })} placeholder="メモ（新刊2冊 など）" maxLength={200} aria-label="メモ" />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>やめる</Button>
        <Button type="submit" size="sm" disabled={!v.name.trim()} isLoading={busy}>追加</Button>
      </div>
    </form>
  );
};

// ── 1 サークル ─────────────────────────────────────────────

const EntryRow: React.FC<{
  entry: BoardEntry;
  board: BoardDetail;
  now: number;
  onStatus: (s: BoardEntryStatus) => void;
  onAssign: (memberId: string | null) => void;
  onDelete: () => void;
  /** オフラインなど、変更できないとき */
  readOnly: boolean;
}> = ({ entry, board, now, onStatus, onAssign, onDelete, readOnly }) => {
  const names = new Map(board.members.map(m => [m.id, m.nickname]));
  const updater = entry.updatedById ? names.get(entry.updatedById) ?? '抜けた人' : null;
  const canDelete = board.isOwner || entry.addedById === board.me;
  return (
    <li
      className={clsx(
        'p-3 flex items-start gap-3',
        entry.status === 'bought' && 'bg-emerald-500/5',
        entry.status === 'soldout' && 'bg-red-500/5',
      )}
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-xs font-semibold text-zinc-400 tabular-nums">
            {entry.day ? `${entry.day}日目 ` : ''}{entrySpace(entry) || 'スペース未定'}
          </span>
          <span className={clsx('text-sm font-medium', entry.status === 'pending' ? 'text-zinc-100' : 'text-zinc-400 line-through decoration-zinc-600')}>
            {entry.name}
          </span>
          {entry.author && <span className="text-xs text-zinc-500">{entry.author}</span>}
        </div>
        {entry.note && <p className="text-xs text-zinc-400 mt-0.5">{entry.note}</p>}
        <div className="flex items-center gap-2 mt-1.5 text-xs text-zinc-500 flex-wrap">
          <label className="flex items-center gap-1">
            <UserRound className="w-3.5 h-3.5" />
            <select
              value={entry.assigneeId ?? ''}
              onChange={e => onAssign(e.target.value || null)}
              disabled={readOnly}
              aria-label="担当"
              className={clsx('bg-transparent focus:outline-none', entry.assigneeId === board.me ? 'text-sky-300' : entry.assigneeId ? 'text-zinc-300' : 'text-zinc-500')}
            >
              <option value="" className="bg-zinc-900">担当なし</option>
              {board.members.map(m => (
                <option key={m.id} value={m.id} className="bg-zinc-900">{m.id === board.me ? `${m.nickname}（自分）` : m.nickname}</option>
              ))}
            </select>
          </label>
          {entry.status !== 'pending' && updater && (
            <span>{updater} ・ {timeAgo(entry.updatedAt, now)}</span>
          )}
          {canDelete && !readOnly && (
            <button onClick={onDelete} className="ml-auto text-zinc-600 hover:text-red-400" aria-label="ボードから外す">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1.5 flex-shrink-0">
        <button
          onClick={() => onStatus(entry.status === 'bought' ? 'pending' : 'bought')}
          disabled={readOnly}
          aria-pressed={entry.status === 'bought'}
          className={clsx(
            'flex items-center justify-center gap-1 w-20 h-8 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50',
            entry.status === 'bought' ? 'bg-emerald-500 border-emerald-500 text-zinc-950' : 'border-zinc-700 text-zinc-300 hover:border-emerald-500 hover:text-emerald-300',
          )}
        >
          <Check className="w-3.5 h-3.5" />買えた
        </button>
        <button
          onClick={() => onStatus(entry.status === 'soldout' ? 'pending' : 'soldout')}
          disabled={readOnly}
          aria-pressed={entry.status === 'soldout'}
          className={clsx(
            'flex items-center justify-center gap-1 w-20 h-8 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50',
            entry.status === 'soldout' ? 'bg-red-500 border-red-500 text-white' : 'border-zinc-700 text-zinc-400 hover:border-red-500 hover:text-red-300',
          )}
        >
          <X className="w-3.5 h-3.5" />完売
        </button>
      </div>
    </li>
  );
};

// ── ページ ────────────────────────────────────────────────

const BoardPage: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const key = ['board', id];

  const online = useOnlineStatus();
  const { data: board, error, isLoading, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: key,
    queryFn: () => boardsApi.get(id),
    refetchInterval: POLL_MS,
    retry: (count, e) => !(e instanceof ApiError && e.status === 404) && count < 1,
  });
  const { data: circles = [] } = useQuery({ queryKey: ['circles'], queryFn: circlesApi.list });

  // 「3分前」の表示用。描画中に Date.now() を呼ばない
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const flash = (tone: 'ok' | 'error', text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => setNotice(n => (n?.text === text ? null : n)), 3000);
  };
  const setBoard = (b: BoardDetail) => {
    queryClient.setQueryData(key, b);
    setNow(Date.now());
  };
  const fail = (e: unknown) => {
    flash('error', boardErrorMessage(e));
    queryClient.invalidateQueries({ queryKey: key });
  };

  const entryMutation = useMutation({
    mutationFn: (v: { entryId: string; status?: BoardEntryStatus; assigneeId?: string | null }) =>
      boardsApi.updateEntry(id, v.entryId, { status: v.status, assigneeId: v.assigneeId }),
    onMutate: v => {
      const cur = queryClient.getQueryData<BoardDetail>(key);
      if (cur) {
        const patch: Partial<BoardEntry> = {};
        if (v.status !== undefined) Object.assign(patch, { status: v.status, updatedById: cur.me, updatedAt: Date.now() });
        if (v.assigneeId !== undefined) patch.assigneeId = v.assigneeId;
        queryClient.setQueryData(key, patchEntry(cur, v.entryId, patch));
      }
    },
    onSuccess: setBoard,
    onError: fail,
  });
  const deleteEntryMutation = useMutation({ mutationFn: (entryId: string) => boardsApi.deleteEntry(id, entryId), onSuccess: setBoard, onError: fail });
  const addMutation = useMutation({
    mutationFn: (entries: BoardEntryInput[]) => boardsApi.addEntries(id, entries),
    onSuccess: r => {
      setBoard(r.board);
      setAdding(null);
      flash('ok', r.skipped > 0 ? `${r.added} 件追加しました（${r.skipped} 件は追加済みなどで飛ばしました）` : `${r.added} 件追加しました`);
    },
    onError: fail,
  });

  const [adding, setAdding] = useState<null | 'list' | 'manual'>(null);
  const [filter, setFilter] = useState<BoardFilter>({ status: 'all', assignee: 'all' });
  const [showSettings, setShowSettings] = useState(false);

  const visible = useMemo(() => (board ? filterEntries(board.entries, filter, board.me) : []), [board, filter]);
  const stats = useMemo(() => (board ? progress(board.entries) : null), [board]);
  const load = useMemo(() => (board ? memberLoad(board) : []), [board]);
  const days = useMemo(() => {
    if (!board) return [];
    const s = new Set(board.entries.map(e => e.day ?? null));
    return s.size > 1 ? [...s].sort((a, b) => (a ?? 99) - (b ?? 99)) : [];
  }, [board]);
  const plan = useMemo(() => (board ? syncPlan(board, circles) : { toList: [], toBoard: [] }), [board, circles]);

  const [syncing, setSyncing] = useState(false);
  const pushToList = async () => {
    setSyncing(true);
    try {
      for (const c of plan.toList) await applyCircleStatusChange(c.circle.id, c.to as Circle['status']);
      flash('ok', `自分のリストに ${plan.toList.length} 件反映しました`);
    } catch (e) {
      flash('error', boardErrorMessage(e));
    } finally {
      setSyncing(false);
    }
  };
  const pushToBoard = async () => {
    setSyncing(true);
    try {
      let last: BoardDetail | null = null;
      for (const c of plan.toBoard) last = await boardsApi.updateEntry(id, c.entry.id, { status: c.to });
      if (last) setBoard(last);
      flash('ok', `ボードに ${plan.toBoard.length} 件反映しました`);
    } catch (e) {
      fail(e);
    } finally {
      setSyncing(false);
    }
  };

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash('ok', done);
    } catch {
      flash('error', 'コピーできませんでした');
    }
  };
  const share = async () => {
    if (!board) return;
    const text = inviteText(board, window.location.origin);
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ text }); } catch { /* キャンセル */ }
    } else {
      await copy(text, '招待文をコピーしました');
    }
  };

  // 設定（名前変更・コード再発行・抜ける・削除）
  const [nickDraft, setNickDraft] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | 'leave' | 'delete' | 'code'>(null);
  const settingsMutation = useMutation({
    mutationFn: async (action: 'nick' | 'name' | 'code' | 'leave' | 'delete') => {
      if (action === 'nick') return boardsApi.setNickname(id, nickDraft ?? '');
      if (action === 'name') return boardsApi.update(id, { name: nameDraft ?? '' });
      if (action === 'code') return boardsApi.regenerateCode(id);
      if (action === 'leave') { await boardsApi.removeMember(id, board!.me); return null; }
      await boardsApi.delete(id);
      return null;
    },
    onSuccess: (b, action) => {
      setConfirm(null);
      if (b) {
        setBoard(b);
        setNickDraft(null);
        setNameDraft(null);
        flash('ok', action === 'code' ? '参加コードを作り直しました' : '変更しました');
      } else {
        queryClient.removeQueries({ queryKey: key });
        queryClient.invalidateQueries({ queryKey: ['boards'] });
        navigate('/shopping/boards');
      }
    },
    onError: fail,
  });
  const kickMutation = useMutation({
    mutationFn: (memberId: string) => boardsApi.removeMember(id, memberId),
    onSuccess: b => b && setBoard(b),
    onError: fail,
  });

  if (isLoading) return <div className="max-w-2xl mx-auto px-4 py-10 text-center text-sm text-zinc-500">読み込み中…</div>;
  if (!board) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div className="max-w-2xl mx-auto px-4 py-10 text-center space-y-4">
        <p className="text-sm text-zinc-400">{notFound ? 'ボードが見つからないか、参加していません。' : boardErrorMessage(error)}</p>
        <Button variant="outline" onClick={() => navigate('/shopping/boards')}>仲間ボードへ戻る</Button>
      </div>
    );
  }

  const me = board.members.find(m => m.id === board.me);
  const pct = stats && stats.total ? Math.round(((stats.bought + stats.soldout) / stats.total) * 100) : 0;

  return (
    <div className="max-w-2xl mx-auto px-4 py-4 pb-28 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => navigate('/shopping/boards')} className="flex items-center gap-1 text-zinc-400 hover:text-zinc-100">
          <ArrowLeft className="w-4 h-4" /><span className="text-sm">戻る</span>
        </button>
        <h1 className="text-base font-bold text-zinc-100 truncate">{board.name}</h1>
        <div className="flex items-center">
          <button onClick={() => refetch()} className="p-2 text-zinc-500 hover:text-zinc-200" aria-label="更新">
            <RefreshCw className={clsx('w-4 h-4', isFetching && 'animate-spin')} />
          </button>
          <button onClick={() => setShowSettings(s => !s)} className="p-2 text-zinc-500 hover:text-zinc-200" aria-label="設定" aria-expanded={showSettings}>
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {!online && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 text-sm text-amber-100">
          オフラインです。最後に取得した状態（{timeAgo(dataUpdatedAt, now)}）を表示しています。変更はつながってからできます。
        </div>
      )}

      {/* 招待 */}
      <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex items-center gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <div className="text-xs text-zinc-500">参加コード</div>
          <div className="font-mono text-2xl font-bold tracking-[0.2em] text-zinc-100">{formatCode(board.code)}</div>
        </div>
        <Button variant="outline" size="sm" onClick={() => copy(formatCode(board.code), 'コードをコピーしました')}>
          <ClipboardCopy className="w-4 h-4 mr-1" />コード
        </Button>
        <Button variant="outline" size="sm" onClick={share}>
          <Share className="w-4 h-4 mr-1" />招待
        </Button>
      </section>

      {/* 設定 */}
      {showSettings && (
        <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Input value={nickDraft ?? me?.nickname ?? ''} onChange={e => setNickDraft(e.target.value)} maxLength={30} aria-label="自分の名前" />
            <Button size="sm" variant="outline" disabled={!nickDraft?.trim() || nickDraft === me?.nickname} onClick={() => settingsMutation.mutate('nick')}>
              <PenLine className="w-4 h-4 mr-1" />名前を変える
            </Button>
          </div>
          {board.isOwner && (
            <div className="flex items-center gap-2">
              <Input value={nameDraft ?? board.name} onChange={e => setNameDraft(e.target.value)} maxLength={60} aria-label="ボードの名前" />
              <Button size="sm" variant="outline" disabled={!nameDraft?.trim() || nameDraft === board.name} onClick={() => settingsMutation.mutate('name')}>
                <Pencil className="w-4 h-4 mr-1" />ボード名
              </Button>
            </div>
          )}
          {confirm ? (
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <span className="text-zinc-300 flex-1">
                {confirm === 'leave' && 'このボードから抜けますか？（もう一度入るには参加コードが要ります）'}
                {confirm === 'delete' && 'ボードを消しますか？メンバー全員から見えなくなります。'}
                {confirm === 'code' && '参加コードを作り直しますか？古いコードでは参加できなくなります。'}
              </span>
              <Button size="sm" variant={confirm === 'code' ? 'default' : 'destructive'} onClick={() => settingsMutation.mutate(confirm)} isLoading={settingsMutation.isPending}>
                {confirm === 'leave' ? '抜ける' : confirm === 'delete' ? '消す' : '作り直す'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>やめる</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {board.isOwner ? (
                <>
                  <Button size="sm" variant="outline" onClick={() => setConfirm('code')}>参加コードを作り直す</Button>
                  <Button size="sm" variant="ghost" className="text-red-400" onClick={() => setConfirm('delete')}>ボードを消す</Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" className="text-red-400" onClick={() => setConfirm('leave')}>ボードから抜ける</Button>
              )}
            </div>
          )}
        </section>
      )}

      {/* メンバーと進み具合 */}
      <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
        {stats && (
          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>
                <span className="text-emerald-400 font-semibold">{stats.bought}</span> 買えた ・{' '}
                <span className="text-red-400 font-semibold">{stats.soldout}</span> 完売 ・ まだ {stats.pending}
              </span>
              <span>{pct}%</span>
            </div>
            <div className="mt-1.5 h-2 bg-zinc-800 rounded-full overflow-hidden flex">
              <div className="h-full bg-emerald-500" style={{ width: `${stats.total ? (stats.bought / stats.total) * 100 : 0}%` }} />
              <div className="h-full bg-red-500/80" style={{ width: `${stats.total ? (stats.soldout / stats.total) * 100 : 0}%` }} />
            </div>
          </div>
        )}
        <ul className="flex flex-wrap gap-2">
          {load.map(({ member, assigned, done }) => (
            <li
              key={member.id}
              className={clsx(
                'flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full border text-xs',
                member.id === board.me ? 'border-sky-500/50 text-sky-200' : 'border-zinc-700 text-zinc-300',
              )}
            >
              {member.isOwner && <Crown className="w-3 h-3 text-amber-400" aria-label="作った人" />}
              <button onClick={() => setFilter(f => ({ ...f, assignee: f.assignee === member.id ? 'all' : member.id }))} className="hover:underline">
                {member.nickname}{member.id === board.me && '（自分）'}
              </button>
              <span className="text-zinc-500 tabular-nums">{done}/{assigned}</span>
              {board.isOwner && !member.isOwner && (
                <button onClick={() => kickMutation.mutate(member.id)} className="p-0.5 text-zinc-600 hover:text-red-400" aria-label={`${member.nickname} を外す`}>
                  <X className="w-3 h-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* 自分のリストとの反映 */}
      {(plan.toList.length > 0 || plan.toBoard.length > 0) && (
        <section className="bg-sky-500/10 border border-sky-500/30 rounded-2xl p-3 space-y-2 text-sm">
          {plan.toList.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sky-100">ボードで買えた・完売になった自分のサークルが {plan.toList.length} 件あります。</span>
              <Button size="sm" variant="outline" onClick={pushToList} isLoading={syncing}>
                <ArrowDownToLine className="w-4 h-4 mr-1" />リストに反映
              </Button>
            </div>
          )}
          {plan.toBoard.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sky-100">自分のリストで買えた・完売のサークルが {plan.toBoard.length} 件、ボードではまだです。</span>
              <Button size="sm" variant="outline" onClick={pushToBoard} isLoading={syncing} disabled={!online}>
                <ArrowUpFromLine className="w-4 h-4 mr-1" />ボードに反映
              </Button>
            </div>
          )}
        </section>
      )}

      {/* 追加 */}
      {adding === 'manual' ? (
        <AddManualForm onAdd={e => addMutation.mutate([e])} busy={addMutation.isPending} onCancel={() => setAdding(null)} />
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" onClick={() => setAdding('list')} disabled={!online}>
            <ListPlus className="w-4 h-4 mr-1.5" />自分のリストから
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAdding('manual')} disabled={!online}>
            <PenLine className="w-4 h-4 mr-1.5" />手入力で追加
          </Button>
        </div>
      )}

      {/* 絞り込み */}
      {board.entries.length > 0 && (
        <section className="space-y-2">
          <div className="flex flex-wrap gap-1.5 items-center">
            {([{ key: 'all', label: 'すべて' }, ...BOARD_STATUS] as const).map(s => (
              <button
                key={s.key}
                onClick={() => setFilter(f => ({ ...f, status: s.key }))}
                aria-pressed={filter.status === s.key}
                className={clsx(
                  'px-2.5 py-1 text-xs rounded-full border',
                  filter.status === s.key ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                )}
              >
                {s.label}
              </button>
            ))}
            <select
              value={filter.assignee}
              onChange={e => setFilter(f => ({ ...f, assignee: e.target.value }))}
              aria-label="担当で絞る"
              className="ml-auto h-7 rounded-full border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-300"
            >
              <option value="all">担当: 全員</option>
              <option value="me">担当: 自分</option>
              <option value="none">担当なし</option>
              {board.members.filter(m => m.id !== board.me).map(m => <option key={m.id} value={m.id}>担当: {m.nickname}</option>)}
            </select>
          </div>
          {days.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {[undefined, ...days].map(d => (
                <button
                  key={d === undefined ? 'all' : d ?? 'none'}
                  onClick={() => setFilter(f => ({ ...f, day: d }))}
                  aria-pressed={filter.day === d}
                  className={clsx(
                    'px-2.5 py-1 text-xs rounded-full border',
                    filter.day === d ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  {d === undefined ? '全日程' : d === null ? '日程なし' : `${d}日目`}
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2 h-9 px-3 rounded-xl border border-zinc-800 bg-zinc-900">
            <Search className="w-4 h-4 text-zinc-600" />
            <input
              value={filter.query ?? ''}
              onChange={e => setFilter(f => ({ ...f, query: e.target.value }))}
              placeholder="サークル名・スペースで探す"
              className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
          </label>
        </section>
      )}

      {/* 一覧 */}
      {board.entries.length === 0 ? (
        <div className="text-center text-sm text-zinc-500 py-10 border border-dashed border-zinc-800 rounded-2xl">
          まだサークルがありません。自分のリストから追加するか、手入力で追加してください。
        </div>
      ) : visible.length === 0 ? (
        <p className="text-center text-sm text-zinc-500 py-6">条件に合うサークルはありません。</p>
      ) : (
        <ul className="bg-zinc-900 border border-zinc-800 rounded-2xl divide-y divide-zinc-800 overflow-hidden">
          {visible.map(e => (
            <EntryRow
              key={e.id}
              entry={e}
              board={board}
              now={now}
              onStatus={status => entryMutation.mutate({ entryId: e.id, status })}
              onAssign={assigneeId => entryMutation.mutate({ entryId: e.id, assigneeId })}
              onDelete={() => deleteEntryMutation.mutate(e.id)}
              readOnly={!online}
            />
          ))}
        </ul>
      )}
      <p className="text-xs text-zinc-600 text-center">15 秒ごとに自動で更新します。</p>

      <AnimatePresence>
        {adding === 'list' && (
          <AddFromListModal board={board} onAdd={entries => addMutation.mutate(entries)} onClose={() => setAdding(null)} busy={addMutation.isPending} />
        )}
      </AnimatePresence>

      {notice && (
        <div
          role="status"
          className={clsx(
            'fixed left-1/2 -translate-x-1/2 bottom-[calc(5rem+env(safe-area-inset-bottom))] sm:bottom-6 z-40 px-4 py-2 rounded-full text-sm shadow-lg',
            notice.tone === 'ok' ? 'bg-emerald-500 text-zinc-950' : 'bg-red-600 text-white',
          )}
        >
          {notice.text}
        </div>
      )}
    </div>
  );
};

export default BoardPage;
