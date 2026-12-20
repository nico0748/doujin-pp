import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import {
  ArrowLeft, ClipboardCopy, Download, ImagePlus, Plus, Send, Share, Trash2, X,
} from 'lucide-react';
import { eventsApi } from '../lib/api';
import type { DoujinEvent } from '../types';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { DAY_OPTIONS } from '../lib/circlePriority';
import {
  IMAGE_HEIGHT,
  IMAGE_WIDTH,
  MY_CIRCLE_ITEM_TYPES,
  MY_CIRCLE_THEMES,
  X_MAX_WEIGHTED,
  buildAnnouncementText,
  cleanMyCircle,
  drawAnnouncementImage,
  emptyMyCircle,
  eventShortName,
  fileToCutDataUrl,
  loadImage,
  xWeightedLength,
  type MyCircle,
  type MyCircleItem,
  type MyCircleItemType,
} from '../lib/myCircle';

const MAX_ITEMS = 20;

function openXIntent(text: string) {
  const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('画像を作れませんでした'))), 'image/png');
  });
}

function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60) || 'circle';
}

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block space-y-1.5">
    <span className="text-sm text-zinc-400">{label}</span>
    {children}
    {hint && <span className="block text-xs text-zinc-600">{hint}</span>}
  </label>
);

const MyCirclePage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { data: events = [], isLoading } = useQuery({ queryKey: ['events'], queryFn: eventsApi.list });

  const eventId = params.get('eventId');
  const event: DoujinEvent | undefined = events.find(e => e.id === eventId) ?? (eventId ? undefined : events[0]);

  // 編集中の内容。即売会を切り替えたら保存済みの内容から始め直す。
  const [draftState, setDraftState] = useState<{ eventId: string; mc: MyCircle } | null>(null);
  const saved = useMemo(() => (event ? event.myCircle ?? null : null), [event]);
  const draft: MyCircle | null = event
    ? draftState?.eventId === event.id ? draftState.mc : saved ?? emptyMyCircle(event)
    : null;
  const dirty = !!event && draftState?.eventId === event.id
    && JSON.stringify(cleanMyCircle(draftState.mc)) !== JSON.stringify(saved ? cleanMyCircle(saved) : cleanMyCircle(emptyMyCircle(event)));

  const update = (patch: Partial<MyCircle>) => {
    if (!event || !draft) return;
    setDraftState({ eventId: event.id, mc: { ...draft, ...patch } });
  };
  const updateItem = (i: number, patch: Partial<MyCircleItem>) => {
    if (!draft) return;
    update({ items: draft.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  };

  // サークルカットの読み込み
  const [cut, setCut] = useState<{ src: string; img: HTMLImageElement } | null>(null);
  const cutSrc = draft?.cutImage ?? null;
  useEffect(() => {
    if (!cutSrc) return;
    let alive = true;
    loadImage(cutSrc).then(img => { if (alive) setCut({ src: cutSrc, img }); }).catch(() => {});
    return () => { alive = false; };
  }, [cutSrc]);
  const cutImg = cut && cut.src === cutSrc ? cut.img : null;

  // プレビューを描く
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !draft || !event) return;
    drawAnnouncementImage(ctx, draft, event, cutImg);
  }, [draft, event, cutImg]);

  const text = draft && event ? buildAnnouncementText({ ...draft, name: draft.name || 'サークル名' }, event) : '';
  const weighted = xWeightedLength(text);

  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const flash = (tone: 'ok' | 'error', t: string) => {
    setNotice({ tone, text: t });
    window.setTimeout(() => setNotice(n => (n?.text === t ? null : n)), 2500);
  };

  const fileRef = useRef<HTMLInputElement>(null);
  const [cutBusy, setCutBusy] = useState(false);
  const onPickCut = async (file: File | undefined) => {
    if (!file) return;
    setCutBusy(true);
    try {
      update({ cutImage: await fileToCutDataUrl(file) });
    } catch (e) {
      flash('error', e instanceof Error ? e.message : '画像を読み込めませんでした');
    } finally {
      setCutBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const saveMutation = useMutation({
    mutationFn: (mc: MyCircle | null) => eventsApi.update(event!.id, { myCircle: mc }),
    onSuccess: (updated) => {
      queryClient.setQueryData<DoujinEvent[]>(['events'], prev => prev?.map(e => (e.id === updated.id ? updated : e)));
      queryClient.invalidateQueries({ queryKey: ['events'] });
      setDraftState(null);
      flash('ok', updated.myCircle ? '保存しました' : '自分のサークルを消しました');
    },
    onError: (e) => flash('error', e instanceof Error ? e.message : '保存できませんでした'),
  });
  const [confirmRemove, setConfirmRemove] = useState(false);

  const fileBase = draft && event ? safeFileName(`${eventShortName(event.name)}_${draft.name || 'circle'}`) : 'circle';

  const downloadImage = async () => {
    if (!canvasRef.current) return;
    const blob = await canvasToPng(canvasRef.current);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileBase}_告知.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
      flash('ok', '告知文をコピーしました');
    } catch {
      flash('error', 'コピーできませんでした');
    }
  };

  // スマホなら画像と文章をまとめて X アプリなどに渡せる
  const canShareFiles = typeof navigator !== 'undefined' && typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [new File([''], 'a.png', { type: 'image/png' })] });
  const shareAll = async () => {
    if (!canvasRef.current) return;
    try {
      const blob = await canvasToPng(canvasRef.current);
      await navigator.share({ files: [new File([blob], `${fileBase}_告知.png`, { type: 'image/png' })], text });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      flash('error', '共有できませんでした');
    }
  };

  if (isLoading) {
    return <div className="max-w-2xl mx-auto px-4 py-10 text-center text-sm text-zinc-500">読み込み中…</div>;
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-4 pb-32 space-y-4">
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate('/shopping')}
          className="flex items-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="text-sm">戻る</span>
        </button>
        <h1 className="text-base font-bold text-zinc-100">自分のサークル</h1>
        <span className="w-12" />
      </div>

      {events.length === 0 || !event || !draft ? (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 text-center text-sm text-zinc-400">
          {events.length === 0 ? '先に買い物リストで即売会を追加してください。' : '即売会が見つかりません。'}
        </div>
      ) : (
        <>
          <label className="flex items-center gap-3 bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-3">
            <span className="text-sm text-zinc-400 flex-shrink-0">即売会</span>
            <select
              value={event.id}
              onChange={e => { setParams({ eventId: e.target.value }, { replace: true }); setConfirmRemove(false); }}
              className="flex-1 min-w-0 bg-transparent text-sm text-zinc-100 focus:outline-none"
            >
              {events.map(e => <option key={e.id} value={e.id} className="bg-zinc-900">{e.name}</option>)}
            </select>
          </label>

          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-4 space-y-4 lg:space-y-0">
            {/* ── プレビュー ── */}
            <section className="space-y-3 lg:sticky lg:top-4 lg:self-start">
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-200">告知画像</h2>
                  <span className="text-xs text-zinc-600">{IMAGE_WIDTH}×{IMAGE_HEIGHT}</span>
                </div>
                <canvas
                  ref={canvasRef}
                  width={IMAGE_WIDTH}
                  height={IMAGE_HEIGHT}
                  className="w-full h-auto rounded-lg border border-zinc-800"
                  aria-label="告知画像のプレビュー"
                />
              </div>

              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-200">告知文</h2>
                  <span className={clsx('text-xs tabular-nums', weighted > X_MAX_WEIGHTED ? 'text-red-400' : 'text-zinc-500')}>
                    {weighted}/{X_MAX_WEIGHTED}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap break-words text-sm text-zinc-200 bg-zinc-950/60 rounded-lg p-3 font-sans leading-relaxed">{text}</pre>
                {weighted > X_MAX_WEIGHTED && (
                  <p className="text-xs text-red-400">X の上限を超えています。頒布物かひとことを減らしてください。</p>
                )}
                <p className="text-xs text-zinc-600">この書式なら、見た人が同人++の「X告知から」でそのまま買い物リストに入れられます。</p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="sm" onClick={downloadImage}>
                  <Download className="w-4 h-4 mr-1.5" />画像を保存
                </Button>
                <Button variant="outline" size="sm" onClick={copyText}>
                  <ClipboardCopy className="w-4 h-4 mr-1.5" />文章をコピー
                </Button>
                {canShareFiles && (
                  <Button variant="outline" size="sm" onClick={shareAll}>
                    <Share className="w-4 h-4 mr-1.5" />画像と文章を共有
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => openXIntent(text)} className={canShareFiles ? '' : 'col-span-2'}>
                  <Send className="w-4 h-4 mr-1.5" />X で投稿
                </Button>
              </div>
              <p className="text-xs text-zinc-600">「X で投稿」は文章だけが入ります。保存した画像を投稿画面で添付してください。</p>
            </section>

            {/* ── 入力 ── */}
            <section className="space-y-4">
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
                <Field label="サークル名（必須）">
                  <Input value={draft.name} onChange={e => update({ name: e.target.value })} placeholder="夜更かし工房" maxLength={80} />
                </Field>
                <Field label="ペンネーム">
                  <Input value={draft.penName ?? ''} onChange={e => update({ penName: e.target.value })} placeholder="ねむ" maxLength={80} />
                </Field>
                <div className="space-y-1.5">
                  <span className="text-sm text-zinc-400">スペース</span>
                  <div className="grid grid-cols-[1fr_0.8fr_1fr] gap-2">
                    <Input aria-label="ホール" value={draft.hall ?? ''} onChange={e => update({ hall: e.target.value })} placeholder="東7" maxLength={20} />
                    <Input aria-label="ブロック" value={draft.block ?? ''} onChange={e => update({ block: e.target.value })} placeholder="ポ" maxLength={4} />
                    <Input aria-label="番号" value={draft.number ?? ''} onChange={e => update({ number: e.target.value })} placeholder="12a" maxLength={8} />
                  </div>
                  <span className="block text-xs text-zinc-600">ホール・ブロック・番号（a/b まで）。コミケ以外は分かる所だけで大丈夫です。</span>
                </div>
                <div className="space-y-1.5">
                  <span className="text-sm text-zinc-400">参加日</span>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="参加日">
                    {[null, ...DAY_OPTIONS].map(d => (
                      <button
                        key={d ?? 'none'}
                        type="button"
                        onClick={() => update({ day: d })}
                        aria-pressed={draft.day === d}
                        className={clsx(
                          'px-2.5 py-1 text-xs rounded-full border transition-colors',
                          draft.day === d ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                        )}
                      >
                        {d ? `${d}日目` : '未設定'}
                      </button>
                    ))}
                  </div>
                  {!event.date && draft.day && (
                    <span className="block text-xs text-zinc-600">即売会の開催日を入れると、告知に日付と曜日が入ります。</span>
                  )}
                </div>
              </div>

              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-200">サークルカット</h2>
                  {draft.cutImage && (
                    <button onClick={() => update({ cutImage: null })} className="text-xs text-zinc-500 hover:text-red-400">外す</button>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {draft.cutImage ? (
                    <img src={draft.cutImage} alt="サークルカット" className="w-20 h-28 object-contain bg-white rounded border border-zinc-700" />
                  ) : (
                    <div className="w-20 h-28 rounded border border-dashed border-zinc-700 flex items-center justify-center text-zinc-600">
                      <ImagePlus className="w-5 h-5" />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} isLoading={cutBusy}>
                      <ImagePlus className="w-4 h-4 mr-1.5" />{draft.cutImage ? '画像を変える' : '画像を選ぶ'}
                    </Button>
                    <p className="text-xs text-zinc-600">縦長（コミケのカットと同じ比率）がきれいに収まります。長辺 640px に縮めて保存します。</p>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={e => onPickCut(e.target.files?.[0])}
                  />
                </div>
              </div>

              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
                <h2 className="text-sm font-semibold text-zinc-200">頒布物</h2>
                {draft.items.length === 0 && <p className="text-xs text-zinc-600">新刊・既刊・グッズを追加すると告知と画像に載ります。</p>}
                <ul className="space-y-2">
                  {draft.items.map((it, i) => (
                    <li key={i} className="grid grid-cols-[auto_1fr_auto] gap-2 items-start bg-zinc-950/40 rounded-xl p-2">
                      <select
                        aria-label="種類"
                        value={it.type}
                        onChange={e => updateItem(i, { type: e.target.value as MyCircleItemType })}
                        className="h-10 rounded-xl border border-zinc-700 bg-zinc-800/50 px-2 text-sm text-zinc-100"
                      >
                        {MY_CIRCLE_ITEM_TYPES.map(t => <option key={t.key} value={t.key} className="bg-zinc-900">{t.label}</option>)}
                      </select>
                      <div className="space-y-2 min-w-0">
                        <Input aria-label="タイトル" value={it.title} onChange={e => updateItem(i, { title: e.target.value })} placeholder="タイトル" maxLength={80} />
                        <div className="grid grid-cols-2 gap-2">
                          <Input aria-label="仕様" value={it.spec ?? ''} onChange={e => updateItem(i, { spec: e.target.value })} placeholder="B5/24P" maxLength={40} />
                          <Input
                            aria-label="価格"
                            inputMode="numeric"
                            value={it.price ?? ''}
                            onChange={e => {
                              const v = e.target.value.normalize('NFKC').replace(/[^\d]/g, '');
                              updateItem(i, { price: v === '' ? null : Number(v) });
                            }}
                            placeholder="価格（円）"
                          />
                        </div>
                      </div>
                      <button
                        onClick={() => update({ items: draft.items.filter((_, j) => j !== i) })}
                        className="p-2 text-zinc-600 hover:text-red-400"
                        aria-label="この頒布物を消す"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
                {draft.items.length < MAX_ITEMS && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => update({ items: [...draft.items, { type: draft.items.length === 0 ? 'shinkan' : 'kikan', title: '', spec: null, price: null }] })}
                  >
                    <Plus className="w-4 h-4 mr-1" />頒布物を追加
                  </Button>
                )}
              </div>

              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
                <Field label="ひとこと" hint="告知文の最後と画像の下に入ります。">
                  <textarea
                    value={draft.message ?? ''}
                    onChange={e => update({ message: e.target.value })}
                    rows={2}
                    maxLength={200}
                    placeholder="よろしくお願いします！"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-800/50 px-4 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
                  />
                </Field>
                <Field label="ハッシュタグ" hint="空白で区切ります。# は付けなくても大丈夫です。">
                  <Input value={draft.hashtags ?? ''} onChange={e => update({ hashtags: e.target.value })} placeholder="#C107 #新刊" maxLength={120} />
                </Field>
                <div className="space-y-1.5">
                  <span className="text-sm text-zinc-400">画像の色</span>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="画像の色">
                    {MY_CIRCLE_THEMES.map(t => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => update({ theme: t.key })}
                        aria-pressed={draft.theme === t.key}
                        className={clsx(
                          'flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full border transition-colors',
                          draft.theme === t.key ? 'border-zinc-100 text-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                        )}
                      >
                        <span className="w-3 h-3 rounded-full border border-white/20" style={{ background: t.key === 'zinc' ? t.bg : t.accent }} aria-hidden />
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {saved && (
                <div className="flex justify-end">
                  {confirmRemove ? (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-zinc-400">この即売会の「自分のサークル」を消しますか？</span>
                      <Button variant="destructive" size="sm" onClick={() => { setConfirmRemove(false); saveMutation.mutate(null); }}>消す</Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(false)}>やめる</Button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmRemove(true)} className="flex items-center gap-1 text-xs text-zinc-500 hover:text-red-400">
                      <Trash2 className="w-3.5 h-3.5" />自分のサークルを消す
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* 保存バー */}
          <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] sm:bottom-0 z-30 bg-zinc-950/95 backdrop-blur border-t border-zinc-800">
            <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
              <span className={clsx('flex-1 text-xs', notice?.tone === 'error' ? 'text-red-400' : notice ? 'text-emerald-400' : 'text-zinc-500')}>
                {notice?.text ?? (dirty ? '保存していない変更があります' : saved ? '保存済み' : 'まだ保存していません')}
              </span>
              {dirty && (
                <Button variant="ghost" size="sm" onClick={() => setDraftState(null)}>元に戻す</Button>
              )}
              <Button
                size="sm"
                onClick={() => saveMutation.mutate(cleanMyCircle(draft))}
                disabled={!draft.name.trim() || (!dirty && !!saved)}
                isLoading={saveMutation.isPending}
              >
                保存
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default MyCirclePage;
