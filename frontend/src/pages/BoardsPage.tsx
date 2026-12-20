import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Crown, LogIn, Plus, Users } from 'lucide-react';
import { boardsApi, eventsApi } from '../lib/api';
import { boardErrorMessage } from '../lib/boardErrors';
import type { BoardDetail } from '../types';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { ShoppingTabs } from '../components/shopping/ShoppingTabs';
import { useAuth } from '../contexts/AuthContext';

const BoardsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [params] = useSearchParams();
  const initialCode = params.get('code') ?? '';

  const { data: boards = [], isLoading } = useQuery({ queryKey: ['boards'], queryFn: boardsApi.list });
  const { data: events = [] } = useQuery({ queryKey: ['events'], queryFn: eventsApi.list });

  const [mode, setMode] = useState<'none' | 'create' | 'join'>(initialCode ? 'join' : 'none');
  const [name, setName] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const [code, setCode] = useState(initialCode);
  const [nick, setNick] = useState(user?.displayName ?? '');
  const [error, setError] = useState<string | null>(null);

  const open = (board: BoardDetail) => {
    queryClient.setQueryData(['board', board.id], board);
    queryClient.invalidateQueries({ queryKey: ['boards'] });
    navigate(`/shopping/boards/${board.id}`);
  };

  const createMutation = useMutation({
    mutationFn: () => boardsApi.create({ name: name.trim(), date, nickname: nick.trim() || undefined }),
    onSuccess: open,
    onError: e => setError(boardErrorMessage(e)),
  });
  const joinMutation = useMutation({
    mutationFn: () => boardsApi.join(code, nick.trim() || undefined),
    onSuccess: open,
    onError: e => setError(boardErrorMessage(e)),
  });

  const nicknameField = (
    <label className="block space-y-1.5">
      <span className="text-sm text-zinc-400">ボードでの名前</span>
      <Input value={nick} onChange={e => setNick(e.target.value)} placeholder="ニックネーム" maxLength={30} />
      <span className="block text-xs text-zinc-600">ボードのメンバーに見える名前です。あとで変えられます。</span>
    </label>
  );

  return (
    <div className="max-w-2xl mx-auto px-4 py-4 pb-24">
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-lg font-bold text-zinc-100">仲間ボード</h1>
      </div>
      <div className="mb-4">
        <ShoppingTabs />
      </div>

      <p className="text-sm text-zinc-400 mb-4">
        一緒に回る仲間と「誰がどこを買うか」「買えた・完売」を共有します。参加コードを知っている人だけが入れます。
      </p>

      <div className="grid grid-cols-2 gap-2 mb-4">
        <Button variant={mode === 'create' ? 'default' : 'outline'} onClick={() => { setMode(mode === 'create' ? 'none' : 'create'); setError(null); }}>
          <Plus className="w-4 h-4 mr-1.5" />ボードを作る
        </Button>
        <Button variant={mode === 'join' ? 'default' : 'outline'} onClick={() => { setMode(mode === 'join' ? 'none' : 'join'); setError(null); }}>
          <LogIn className="w-4 h-4 mr-1.5" />コードで参加
        </Button>
      </div>

      {mode === 'create' && (
        <form
          onSubmit={e => { e.preventDefault(); setError(null); createMutation.mutate(); }}
          className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3 mb-4"
        >
          <label className="block space-y-1.5">
            <span className="text-sm text-zinc-400">ボードの名前</span>
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="C107 みんなで回る" maxLength={60} autoFocus />
          </label>
          {events.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {events.slice(0, 6).map(ev => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => { setName(ev.name); setDate(ev.date ?? null); }}
                  className={clsx(
                    'px-2.5 py-1 text-xs rounded-full border transition-colors',
                    name === ev.name ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  {ev.name}
                </button>
              ))}
            </div>
          )}
          {nicknameField}
          {error && <p className="text-sm text-red-400">{error}</p>}
          <Button type="submit" className="w-full" disabled={!name.trim()} isLoading={createMutation.isPending}>作る</Button>
        </form>
      )}

      {mode === 'join' && (
        <form
          onSubmit={e => { e.preventDefault(); setError(null); joinMutation.mutate(); }}
          className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3 mb-4"
        >
          <label className="block space-y-1.5">
            <span className="text-sm text-zinc-400">参加コード</span>
            <Input
              value={code}
              onChange={e => setCode(e.target.value.toUpperCase())}
              placeholder="ABCD-2345"
              maxLength={12}
              autoCapitalize="characters"
              autoComplete="off"
              className="font-mono tracking-widest text-base"
              autoFocus={!initialCode}
            />
          </label>
          {nicknameField}
          {error && <p className="text-sm text-red-400">{error}</p>}
          <Button type="submit" className="w-full" disabled={code.replace(/[\s-]/g, '').length < 8} isLoading={joinMutation.isPending}>参加する</Button>
        </form>
      )}

      {isLoading ? (
        <p className="text-center text-sm text-zinc-500 py-8">読み込み中…</p>
      ) : boards.length === 0 ? (
        <div className="text-center text-sm text-zinc-500 py-10 border border-dashed border-zinc-800 rounded-2xl">
          <Users className="w-8 h-8 mx-auto mb-2 text-zinc-700" />
          まだボードがありません
        </div>
      ) : (
        <ul className="space-y-2">
          {boards.map(b => {
            const done = b.boughtCount + b.soldoutCount;
            const pct = b.entryCount ? Math.round((done / b.entryCount) * 100) : 0;
            return (
              <li key={b.id}>
                <Link
                  to={`/shopping/boards/${b.id}`}
                  className="block bg-zinc-900 border border-zinc-800 hover:border-zinc-700 rounded-2xl p-4 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {b.isOwner && <Crown className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" aria-label="作った人" />}
                        <span className="font-semibold text-zinc-100 truncate">{b.name}</span>
                      </div>
                      <div className="text-xs text-zinc-500 mt-0.5">
                        {b.date && <span className="mr-2">{b.date.replace(/-/g, '/')}</span>}
                        <Users className="inline w-3 h-3 mr-0.5 -mt-0.5" />{b.memberCount} 人
                      </div>
                    </div>
                    <div className="text-right text-xs text-zinc-400 flex-shrink-0">
                      <span className="text-emerald-400 font-semibold">{b.boughtCount}</span> 買えた
                      {b.soldoutCount > 0 && <> ・ <span className="text-red-400 font-semibold">{b.soldoutCount}</span> 完売</>}
                      <div className="text-zinc-600">{b.entryCount} サークル</div>
                    </div>
                  </div>
                  {b.entryCount > 0 && (
                    <div className="mt-3 h-1.5 bg-zinc-800 rounded-full overflow-hidden" aria-label={`${pct}% 完了`}>
                      <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default BoardsPage;
