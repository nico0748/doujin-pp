import React, { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Check, ImagePlus, Send, X } from 'lucide-react';
import { ApiError, feedbackApi, type FeedbackCategory } from '../lib/api';
import { fileToJpegDataUrl } from '../lib/imageResize';
import { Button } from './ui/Button';

const CATEGORIES: { key: FeedbackCategory; label: string }[] = [
  { key: 'bug', label: '不具合' },
  { key: 'request', label: '要望' },
  { key: 'other', label: 'その他' },
];

/** どの画面のことか（送った画面ではなく、困った画面を選んでもらう） */
const AREAS: { path: string | null; label: string }[] = [
  { path: null, label: '選ばない' },
  { path: '/shopping', label: '買い物リスト' },
  { path: '/shopping/route', label: '巡回ルート' },
  { path: '/shopping/nav', label: 'ナビ' },
  { path: '/map', label: 'MAP・通路の抽出' },
  { path: '/shopping/boards', label: '仲間ボード' },
  { path: '/shopping/my-circle', label: '自分のサークル' },
  { path: '/', label: '蔵書' },
];

const MAX_MESSAGE = 2000;

function errorText(e: unknown): string {
  const code = e instanceof ApiError ? (e.payload as { error?: string } | null)?.error : null;
  if (code === 'too_many_requests') return '短い時間にたくさん送られています。しばらくしてからもう一度どうぞ。';
  if (code === 'image_too_large') return '画像が大きすぎます。別の画像にしてください。';
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'オフラインです。つながってから送ってください。';
  return '送れませんでした。時間をおいてもう一度どうぞ。';
}

/** アプリ内フィードバック。スクリーンショットを 1 枚まで添付できる */
export const FeedbackForm: React.FC = () => {
  const [category, setCategory] = useState<FeedbackCategory>('bug');
  const [area, setArea] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const send = useMutation({
    mutationFn: () => feedbackApi.send({
      category,
      message: message.trim(),
      pagePath: area,
      imageDataUrl: image,
      appVersion: `${import.meta.env.MODE}:${import.meta.env.VITE_BUILD_ID ?? 'dev'}`,
    }),
    onSuccess: () => {
      setSent(true);
      setMessage('');
      setImage(null);
      setError(null);
    },
    onError: e => setError(errorText(e)),
  });

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setImageBusy(true);
    setError(null);
    try {
      // スクショの文字が読める大きさは残しつつ、1 MB 前後に収める
      setImage(await fileToJpegDataUrl(file, 1280, 0.82));
    } catch {
      setError('画像を読み込めませんでした。');
    } finally {
      setImageBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  if (sent) {
    return (
      <div className="px-4 py-6 text-center space-y-3">
        <Check className="w-8 h-8 mx-auto text-emerald-400" />
        <p className="text-sm text-zinc-200">送りました。ありがとうございます。</p>
        <Button variant="ghost" size="sm" onClick={() => setSent(false)}>もう 1 件送る</Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={e => { e.preventDefault(); setError(null); send.mutate(); }}
      className="px-4 py-4 space-y-3"
    >
      <div className="flex gap-1.5" role="group" aria-label="種類">
        {CATEGORIES.map(c => (
          <button
            key={c.key}
            type="button"
            onClick={() => setCategory(c.key)}
            aria-pressed={category === c.key}
            className={clsx(
              'px-3 py-1 text-xs rounded-full border transition-colors',
              category === c.key ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <span className="text-zinc-400 flex-shrink-0">どの画面？</span>
        <select
          value={area ?? ''}
          onChange={e => setArea(e.target.value || null)}
          className="flex-1 h-9 rounded-lg border border-zinc-700 bg-zinc-800/50 px-2 text-sm text-zinc-100"
        >
          {AREAS.map(a => <option key={a.label} value={a.path ?? ''} className="bg-zinc-900">{a.label}</option>)}
        </select>
      </label>
      <div>
        <textarea
          value={message}
          onChange={e => setMessage(e.target.value)}
          rows={5}
          maxLength={MAX_MESSAGE}
          placeholder={category === 'bug' ? '何をしたら、どうなったか（期待していた動きも）を書いてください。' : 'ご意見・ご要望をどうぞ。'}
          aria-label="内容"
          className="w-full rounded-xl border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
        />
        <div className="text-right text-[11px] text-zinc-600 tabular-nums">{message.length}/{MAX_MESSAGE}</div>
      </div>
      <div className="flex items-center gap-3">
        {image ? (
          <div className="relative">
            <img src={image} alt="添付したスクリーンショット" className="h-20 rounded-lg border border-zinc-700 object-contain bg-zinc-950" />
            <button
              type="button"
              onClick={() => setImage(null)}
              className="absolute -top-2 -right-2 p-0.5 rounded-full bg-zinc-800 border border-zinc-600 text-zinc-300 hover:text-red-400"
              aria-label="画像を外す"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} isLoading={imageBusy}>
            <ImagePlus className="w-4 h-4 mr-1.5" />スクリーンショットを添付
          </Button>
        )}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => pick(e.target.files?.[0])} />
        <span className="text-xs text-zinc-600">1 枚まで。個人情報が写っていないか確かめてください。</span>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <Button type="submit" className="w-full" disabled={!message.trim()} isLoading={send.isPending}>
        <Send className="w-4 h-4 mr-1.5" />送る
      </Button>
      <p className="text-[11px] text-zinc-600">内容・画像・端末の種類（ブラウザ名）が運営に届きます。返信が必要なときはアカウントのメールアドレスにご連絡することがあります。</p>
    </form>
  );
};
