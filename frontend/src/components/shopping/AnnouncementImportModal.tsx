import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { DayPriorityFields } from './DayPriorityFields';
import { parseAnnouncement, type AnnouncementItem } from '../../lib/announcementParse';
import type { Circle, DoujinEvent } from '../../types';

export interface AnnouncementCircle {
  name: string;
  author: string;
  hall: string;
  block: string;
  number: string;
  day: number | null;
  priority: number;
  xUrl?: string;
}

interface Props {
  event: DoujinEvent;
  existing: Circle[];
  onSubmit: (circle: AnnouncementCircle, items: AnnouncementItem[]) => Promise<void>;
  onClose: () => void;
}

type Field = 'name' | 'author' | 'hall' | 'block' | 'number' | 'xUrl';

const PLACEHOLDER = `【C107】12/31(水) 2日目 東"ポ"12a「夜更かし工房」にて
新刊『星の地図』500円、既刊『月の庭』300円 頒布します！
https://x.com/yofukashi/status/…`;

/**
 * X の参加告知ポストを貼り付けて 1 サークルを登録する。
 * 読み取った値はすべて下のフォームに入り、直してから登録できる。
 */
export const AnnouncementImportModal: React.FC<Props> = ({ event, existing, onSubmit, onClose }) => {
  const [text, setText] = useState('');
  const parsed = useMemo(() => parseAnnouncement(text, event.date), [text, event.date]);

  // 手で直した値（なければ読み取った値）
  const [edits, setEdits] = useState<Partial<Record<Field, string>>>({});
  const [dayEdit, setDayEdit] = useState<{ value: number | null } | null>(null);
  const [priority, setPriority] = useState(0);
  const [itemEdits, setItemEdits] = useState<AnnouncementItem[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read: Record<Field, string> = {
    name: parsed.name, author: '', hall: parsed.hall, block: parsed.block, number: parsed.number, xUrl: parsed.xUrl ?? '',
  };
  const value = (f: Field): string => edits[f] ?? read[f];
  const day = dayEdit ? dayEdit.value : parsed.day;
  const items = itemEdits ?? parsed.items;
  const setField = (f: Field) => (e: React.ChangeEvent<HTMLInputElement>) => setEdits(prev => ({ ...prev, [f]: e.target.value }));
  const setItems = (fn: (items: AnnouncementItem[]) => AnnouncementItem[]) => setItemEdits(fn(items));

  const handleTextChange = (t: string) => {
    setText(t);
    // 本文を貼り替えたら、手で直した値は読み直した値に戻す
    setEdits({});
    setDayEdit(null);
    setItemEdits(null);
  };

  const sameSpace = value('block') && value('number')
    ? existing.find(c => c.block.normalize('NFKC') === value('block').normalize('NFKC')
      && c.number.normalize('NFKC').toLowerCase() === value('number').normalize('NFKC').toLowerCase()
      && (!value('hall') || !c.hall || c.hall === value('hall')))
    : undefined;

  const canSubmit = value('name').trim().length > 0 && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(
        {
          name: value('name').trim(),
          author: value('author').trim(),
          hall: value('hall').trim(),
          block: value('block').trim(),
          number: value('number').trim(),
          day,
          priority,
          xUrl: value('xUrl').trim() || undefined,
        },
        items.filter(i => i.title.trim()),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '登録できませんでした');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog label="X の告知から登録" onClose={onClose} className="max-w-lg p-5 max-h-[92dvh] flex flex-col">
      <div className="mb-3">
        <h2 className="text-lg font-bold text-zinc-100">X の告知から登録</h2>
        <p className="text-xs text-zinc-500">参加告知のポスト本文（URL も一緒に）を貼り付けると、スペース・日程・サークル名・頒布物を読み取ります。</p>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
        <textarea
          value={text}
          onChange={e => handleTextChange(e.target.value)}
          placeholder={PLACEHOLDER}
          rows={5}
          aria-label="告知ポストの本文"
          className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
        />

        {text.trim() && (
          <div className="space-y-3 rounded-lg border border-zinc-800 p-3">
            <div className="text-xs text-zinc-500">
              読み取り結果（直せます）
              {parsed.event && <span className="ml-1 text-zinc-400">・{parsed.event}</span>}
              {parsed.dayHint && day == null && <span className="ml-1 text-amber-400">・本文の日付「{parsed.dayHint}」から日程を決められませんでした</span>}
            </div>
            <label className="block">
              <span className="block text-xs text-zinc-400 mb-1">サークル名 *</span>
              <Input value={value('name')} onChange={setField('name')} placeholder="サークル名" />
            </label>
            <label className="block">
              <span className="block text-xs text-zinc-400 mb-1">作者名</span>
              <Input value={value('author')} onChange={setField('author')} placeholder="作者名" />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="block text-xs text-zinc-400 mb-1">ホール</span>
                <Input value={value('hall')} onChange={setField('hall')} placeholder="東7" />
              </label>
              <label className="block">
                <span className="block text-xs text-zinc-400 mb-1">ブロック</span>
                <Input value={value('block')} onChange={setField('block')} placeholder="A" />
              </label>
              <label className="block">
                <span className="block text-xs text-zinc-400 mb-1">番号</span>
                <Input value={value('number')} onChange={setField('number')} placeholder="01a" />
              </label>
            </div>
            {sameSpace && (
              <p className="flex items-center gap-1 text-xs text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" />同じスペースに「{sameSpace.name}」が登録済みです
              </p>
            )}
            <DayPriorityFields day={day} priority={priority} onDayChange={d => setDayEdit({ value: d })} onPriorityChange={setPriority} />
            <label className="block">
              <span className="block text-xs text-zinc-400 mb-1">X</span>
              <Input value={value('xUrl')} onChange={setField('xUrl')} placeholder="https://x.com/…" />
            </label>

            <div>
              <div className="text-xs text-zinc-400 mb-1">頒布物</div>
              <div className="space-y-1.5">
                {items.map((item, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <select
                      value={item.type === 'shinkan' || item.type === 'kikan' ? item.type : 'other'}
                      onChange={e => setItems(list => list.map((it, j) => (j === i ? { ...it, type: e.target.value === 'other' ? 'グッズ' : e.target.value } : it)))}
                      aria-label="種別"
                      className="bg-zinc-800 border border-zinc-700 rounded-md px-1.5 py-1.5 text-xs text-zinc-100"
                    >
                      <option value="shinkan">新刊</option>
                      <option value="kikan">既刊</option>
                      <option value="other">その他</option>
                    </select>
                    <Input
                      className="flex-1 h-8 text-sm"
                      value={item.title}
                      onChange={e => setItems(list => list.map((it, j) => (j === i ? { ...it, title: e.target.value } : it)))}
                      aria-label="タイトル"
                    />
                    <Input
                      className="w-20 h-8 text-sm"
                      inputMode="numeric"
                      value={item.price ?? ''}
                      onChange={e => {
                        const v = e.target.value.replace(/[^\d]/g, '');
                        setItems(list => list.map((it, j) => (j === i ? { ...it, price: v ? Number(v) : null } : it)));
                      }}
                      placeholder="円"
                      aria-label="価格"
                    />
                    <button type="button" onClick={() => setItems(list => list.filter((_, j) => j !== i))} className="p-1.5 text-zinc-500 hover:text-red-400" aria-label="削除">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setItems(list => [...list, { title: '', price: null, type: 'shinkan' }])}
                  className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300"
                >
                  <Plus className="w-3.5 h-3.5" />頒布物を追加
                </button>
              </div>
            </div>
          </div>
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>

      <div className="flex gap-2 pt-3">
        <Button type="button" variant="outline" className="flex-1" onClick={onClose}>キャンセル</Button>
        <Button type="button" className="flex-1" onClick={handleSubmit} disabled={!canSubmit}>
          {submitting ? '登録中…' : 'このサークルを登録'}
        </Button>
      </div>
    </Dialog>
  );
};
