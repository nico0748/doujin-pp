import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { clsx } from 'clsx';
import { ChevronDown, ChevronUp, CloudDownload, HardDrive, WifiOff } from 'lucide-react';
import type { DoujinEvent } from '../../types';
import { Button } from '../ui/Button';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import {
  formatBytes,
  isPackStale,
  packReminder,
  readPackMeta,
  savedAtLabel,
  type PackMeta,
} from '../../lib/offlinePack';
import type { PackProgress } from '../../lib/offlinePackRunner';

const STEP_LABEL: Record<PackProgress['step'], string> = {
  data: 'リスト・地図を保存中',
  boards: '仲間ボードを保存中',
  images: 'お品書き・表紙の画像を保存中',
  done: '保存しました',
};

/**
 * 「オフライン準備」: 会場で電波がなくても使えるよう、当日のデータをまとめて端末に保存する。
 * 近い即売会があって今日まだ保存していなければ目立たせる。
 */
export const OfflinePackCard: React.FC<{ events: DoujinEvent[] }> = ({ events }) => {
  const queryClient = useQueryClient();
  const online = useOnlineStatus();
  const [meta, setMeta] = useState<PackMeta | null>(() => readPackMeta());
  const [now, setNow] = useState(() => Date.now());
  const [progress, setProgress] = useState<PackProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [storage, setStorage] = useState<{ usage: number | null; quota: number | null; persisted: boolean | null } | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    import('../../lib/offlinePackRunner').then(m => m.storageEstimate()).then(s => { if (alive) setStorage(s); });
    return () => { alive = false; };
  }, [open, meta]);

  const reminder = packReminder(events, meta, now);
  const stale = isPackStale(meta, now);
  const busy = progress !== null && progress.step !== 'done';

  const save = async () => {
    setError(null);
    setProgress({ step: 'data', done: 0, total: 1 });
    try {
      const { saveOfflinePack } = await import('../../lib/offlinePackRunner');
      const m = await saveOfflinePack(queryClient, setProgress);
      setMeta(m);
      setNow(Date.now());
    } catch {
      setError(online ? '保存できませんでした。時間をおいてもう一度どうぞ。' : 'オフラインです。電波のある所で保存してください。');
      setProgress(null);
    }
  };

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <section
      className={clsx(
        'rounded-xl border mb-4 overflow-hidden',
        reminder ? 'border-amber-500/40 bg-amber-500/10' : 'border-zinc-800 bg-zinc-900',
      )}
      aria-label="オフライン準備"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        {online ? <HardDrive className="w-4 h-4 text-zinc-400 flex-shrink-0" /> : <WifiOff className="w-4 h-4 text-amber-400 flex-shrink-0" />}
        <div className="flex-1 min-w-0 text-sm">
          {busy && progress ? (
            <span className="text-zinc-200">{STEP_LABEL[progress.step]}…{progress.step === 'images' && ` ${progress.done}/${progress.total}`}</span>
          ) : reminder ? (
            <span className="text-amber-100">{reminder.when}は {reminder.event}。電波のある今のうちに保存しておきましょう。</span>
          ) : meta ? (
            <span className={stale ? 'text-amber-200' : 'text-zinc-300'}>
              オフライン用に保存済み（{savedAtLabel(meta.savedAt, now)}）{stale && '・古くなっています'}
            </span>
          ) : (
            <span className="text-zinc-400">会場で電波がなくても使えるよう、リスト・地図・ルートを端末に保存できます。</span>
          )}
          {error && <span className="block text-xs text-red-400 mt-0.5">{error}</span>}
        </div>
        <Button size="sm" variant={reminder || !meta ? 'default' : 'outline'} onClick={save} disabled={!online || busy} isLoading={busy}>
          <CloudDownload className="w-4 h-4 mr-1" />{meta ? '更新' : '保存'}
        </Button>
        <button onClick={() => setOpen(o => !o)} className="p-1 text-zinc-500 hover:text-zinc-200" aria-label="詳しく" aria-expanded={open}>
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </div>
      {busy && (
        <div className="h-1 bg-zinc-800">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
      {open && (
        <div className="px-4 pb-3 pt-1 text-xs text-zinc-400 space-y-1.5 border-t border-zinc-800/80">
          <p>
            保存すると、電波がなくても買い物リスト・頒布物・会場マップ（歩ける所の設定を含む）・巡回ルート・ナビ・仲間ボード（最後に取得した状態）が開けます。
            「買った」「完売」の記録はオフラインでも残り、つながったときに送られます（仲間ボードの変更はオンラインのときだけ）。
          </p>
          {meta && (
            <p className="text-zinc-500">
              前回: 即売会 {meta.counts.events}・サークル {meta.counts.circles}・頒布物 {meta.counts.items}・地図 {meta.counts.maps}
              {meta.counts.boards > 0 && `・仲間ボード ${meta.counts.boards}`}、画像 {meta.images.saved} 枚
              {meta.images.failed > 0 && `（${meta.images.failed} 枚は取得できず）`}
              {meta.images.skipped > 0 && `（多すぎるため ${meta.images.skipped} 枚は省略）`}
            </p>
          )}
          {storage && (
            <p className="text-zinc-500">
              この端末の使用量 {formatBytes(storage.usage)}{storage.quota ? ` / ${formatBytes(storage.quota)}` : ''}
              {storage.persisted === false && '。ブラウザが容量不足のときに消すことがあります（ホーム画面に追加すると消えにくくなります）'}
            </p>
          )}
          <p className="text-zinc-600">
            保存した内容は 7 日間残ります。当日の朝にもう一度「更新」すると最新になります。
            準備から当日までの流れは<Link to="/guide/route" className="text-emerald-400 hover:underline">巡回ガイド</Link>へ。
          </p>
        </div>
      )}
    </section>
  );
};
